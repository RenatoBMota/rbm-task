import fs from "fs/promises";
import express from "express";
import qrcode from "qrcode";
import axios from "axios";
import pino from "pino";
import { Boom } from "@hapi/boom";
import baileys, {
  useMultiFileAuthState, DisconnectReason, jidNormalizedUser, toNumber, proto, downloadMediaMessage,
} from "@whiskeysockets/baileys";

const makeWASocket = baileys.default ?? baileys;
const REVOKE_TYPE = proto.Message.ProtocolMessage.Type.REVOKE;

// A "delete for everyone" shows up as a protocolMessage pointing at the
// original message's key, not as a message of its own - extractText()
// already returns "" for it, so it's never stored as a message itself, but
// that alone doesn't remove whatever was already stored for the message it
// targets. ("Delete for me" never reaches any linked device, Baileys
// included - WhatsApp doesn't sync that action at all, by design.)
function revokedMessageId(msg) {
  const protocolMsg = msg.message?.protocolMessage;
  if (protocolMsg?.type === REVOKE_TYPE && protocolMsg.key?.id) return protocolMsg.key.id;
  return null;
}

const MEDIA_MESSAGE_KEYS = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"];

// A disappearing message, a "view once" photo/video, and a document sent
// with its own caption are all delivered as a thin wrapper around the real
// content (wrapper.message), not the content itself - unwrap every layer so
// none of these end up looking like an empty message.
const MESSAGE_WRAPPER_KEYS = [
  "ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "documentWithCaptionMessage",
];

function unwrapMessageContent(content, depth = 0) {
  if (!content || depth > 5) return content;
  for (const key of MESSAGE_WRAPPER_KEYS) {
    const wrapped = content[key]?.message;
    if (wrapped) return unwrapMessageContent(wrapped, depth + 1);
  }
  return content;
}

// Pulls out the one media node a message can carry, whichever type it is -
// null for a plain-text (or unsupported) message.
function extractMediaInfo(msg) {
  const content = unwrapMessageContent(msg.message);
  if (!content) return null;
  for (const key of MEDIA_MESSAGE_KEYS) {
    const node = content[key];
    if (node) {
      const kind = key.slice(0, -"Message".length).toLowerCase();
      return {
        kind,
        mimetype: node.mimetype || null,
        caption: node.caption || null,
        fileName: node.fileName || null,
        fileLength: node.fileLength ? toNumber(node.fileLength) : 0,
        isVoiceNote: kind === "audio" && !!node.ptt,
      };
    }
  }
  return null;
}

// The jid that actually sent a message: the participant inside a group, or
// the other side of the conversation in a 1:1 chat.
function senderJidFor(msg) {
  return msg.key.participant || msg.key.remoteJid;
}

function rememberSenderName(session, msg) {
  if (msg.pushName && !msg.key.fromMe) {
    session.senderNames.set(senderJidFor(msg), msg.pushName);
  }
}

function resolveSenderName(session, chatJid, msg, fromMe) {
  if (fromMe) return "Você";
  if (msg.pushName) return msg.pushName;
  if (chatJid.endsWith("@g.us")) {
    // A group has many possible senders - fall back to whichever pushName
    // we've last seen from this specific participant.
    return session.senderNames.get(senderJidFor(msg)) || "Desconhecido";
  }
  // A 1:1 chat has exactly one possible sender: the chat itself, already
  // named via contacts/pushName/@lid resolution - no reason to ever show
  // "Desconhecido" here just because this one message lacks its own pushName.
  return session.chats.get(chatJid) || "Desconhecido";
}

function mediaPlaceholderText(mediaInfo) {
  switch (mediaInfo.kind) {
    case "image": return "📷 Imagem";
    case "video": return "🎥 Vídeo";
    case "sticker": return "🖼️ Figurinha";
    case "audio": return mediaInfo.isVoiceNote ? "🎤 Mensagem de voz" : "🎵 Áudio";
    case "document": return mediaInfo.fileName ? `📄 ${mediaInfo.fileName}` : "📄 Documento";
    default: return "[mídia]";
  }
}

const PORT = process.env.PORT || 4000;
const SESSIONS_DIR = process.env.SESSIONS_DIR || "/app/sessions";
const BACKEND_URL = process.env.BACKEND_URL || "http://backend:8000";
const WEBHOOK_SECRET = process.env.WHATSAPP_WEBHOOK_SECRET || "";
const AVATAR_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
// A resume attempt that never reaches "open" this many times in a row means
// the stored credentials are dead (phone unlinked the device, WhatsApp
// revoked the session, etc.) - past this point retrying is pointless, since
// it'll fail with the exact same error forever, requiring someone to notice
// and manually wipe the session's files on the server to get a fresh QR.
const MAX_RESUME_FAILURES = 3;

const logger = pino({ level: process.env.LOG_LEVEL || "warn" });

/** userId (string) -> { sock, status, qr, phone, chats: Map<jid, name> } */
const sessions = new Map();
/** userId (string) -> consecutive resume failures since the last successful connection */
const resumeFailureCounts = new Map();

async function clearSessionFiles(key) {
  await fs.rm(`${SESSIONS_DIR}/${key}`, { recursive: true, force: true }).catch((err) => {
    logger.warn({ key, err: err.message }, "failed to clear session files");
  });
}

function getSession(userId) {
  return sessions.get(String(userId));
}

function chatDisplayName(jid, pushName) {
  if (jid.endsWith("@g.us")) return pushName || jid.split("@")[0];
  return pushName || jid.split("@")[0];
}

function hasRealName(session, jid) {
  const current = session.chats.get(jid);
  return !!current && current !== chatDisplayName(jid);
}

// A real name always overwrites whatever's stored (including the raw-JID
// fallback set by an earlier, name-less sync); without a name, only fill in
// the fallback if the chat has no entry at all yet.
function setChatName(session, jid, name) {
  if (!jid) return;
  if (name) {
    session.chats.set(jid, name);
  } else if (!session.chats.has(jid)) {
    session.chats.set(jid, chatDisplayName(jid));
  }
}

// groups.upsert only fires reactively for groups WhatsApp happens to push an
// update for - most groups never get a subject that way. Query it directly.
async function resolveGroupName(sock, session, jid) {
  if (!jid || !jid.endsWith("@g.us") || hasRealName(session, jid)) return;
  try {
    const meta = await sock.groupMetadata(jid);
    if (meta?.subject) setChatName(session, jid, meta.subject);
  } catch (err) {
    logger.warn({ err: err.message, jid }, "failed to fetch group metadata");
  }
}

async function backfillGroupNames(sock, session, jids) {
  for (const jid of jids) {
    await resolveGroupName(sock, session, jid);
  }
}

// Profile pictures are only fetched lazily, per jid, when the frontend asks
// for one (an open conversation or a chat actually scrolled into view) -
// never eagerly for an entire chat list, to avoid hammering WhatsApp with
// hundreds of lookups on every sync. A short cache keeps repeated requests
// (e.g. the UI polling while a chat is open) from re-querying every time.
// A missing/unavailable photo (no photo set, or the contact restricts who
// can see it) is a normal, silent outcome here, not a failure to log.
async function getAvatarUrl(sock, session, jid) {
  const cached = session.avatarCache.get(jid);
  if (cached && Date.now() - cached.fetchedAt < AVATAR_CACHE_TTL_MS) {
    return cached.url;
  }
  let url = null;
  try {
    url = await sock.profilePictureUrl(jid, "preview");
  } catch {
    url = null;
  }
  session.avatarCache.set(jid, { url, fetchedAt: Date.now() });
  return url;
}

// WhatsApp is migrating 1:1 identities to an opaque "@lid" address in
// parallel with the phone-number "@s.whatsapp.net" one, and can deliver the
// same conversation under both - Baileys sees them as two unrelated chats.
// Resolve @lid back to the phone-number jid so messages land in the one real
// chat instead of a duplicate. sock.onWhatsApp() looks like the obvious way
// to do this but Baileys 7.x explicitly refuses @lid input there ("LIDs are
// not supported with onWhatsApp"); the actual mapping it keeps internally
// (synced from WhatsApp's own history-sync payload, used to migrate signal
// sessions) is queryable via signalRepository.lidMapping instead.
async function resolveCanonicalJid(sock, session, jid) {
  if (!jid || !jid.endsWith("@lid")) return jid;
  if (session.lidToPhone.has(jid)) return session.lidToPhone.get(jid);
  let resolved = jid;
  try {
    const pn = await sock.signalRepository.lidMapping.getPNForLID(jid);
    if (pn) resolved = jidNormalizedUser(pn);
  } catch (err) {
    logger.warn({ err: err.message, jid }, "failed to resolve @lid to a phone-number jid");
  }
  session.lidToPhone.set(jid, resolved);
  return resolved;
}

async function forwardMessage(userId, chatJid, chatName, sender, text, timestamp, fromMe, waMessageId) {
  if (!text) return;
  try {
    await axios.post(
      `${BACKEND_URL}/api/v1/whatsapp/webhook/message`,
      {
        user_id: Number(userId),
        chat_jid: chatJid,
        chat_name: chatName,
        sender,
        text,
        timestamp,
        from_me: fromMe,
        wa_message_id: waMessageId,
      },
      { headers: { "X-Webhook-Secret": WEBHOOK_SECRET }, timeout: 10000 }
    );
  } catch (err) {
    logger.error({ err: err.message }, "failed to forward message to backend");
  }
}

// Downloads and decrypts the media (WhatsApp media is never plaintext on the
// wire) and forwards it as base64 alongside the rest of the message. Oversize
// media and download failures both degrade to a plain text placeholder
// instead of losing the message outright - better to see "📄 orçamento.pdf"
// with no attachment than nothing at all.
async function forwardMediaMessage(sock, userId, chatJid, chatName, sender, msg, mediaInfo, timestamp, fromMe, waMessageId) {
  const captionOrPlaceholder = mediaInfo.caption || mediaPlaceholderText(mediaInfo);

  if (mediaInfo.fileLength > MAX_MEDIA_BYTES) {
    logger.warn({ waMessageId, fileLength: mediaInfo.fileLength }, "skipping oversized media (declared size)");
    return forwardMessage(userId, chatJid, chatName, sender, captionOrPlaceholder, timestamp, fromMe, waMessageId);
  }

  try {
    const buffer = await downloadMediaMessage(msg, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
    if (buffer.length > MAX_MEDIA_BYTES) {
      logger.warn({ waMessageId, length: buffer.length }, "skipping oversized media (downloaded size)");
      return forwardMessage(userId, chatJid, chatName, sender, captionOrPlaceholder, timestamp, fromMe, waMessageId);
    }
    await axios.post(
      `${BACKEND_URL}/api/v1/whatsapp/webhook/message`,
      {
        user_id: Number(userId),
        chat_jid: chatJid,
        chat_name: chatName,
        sender,
        text: mediaInfo.caption || "",
        timestamp,
        from_me: fromMe,
        wa_message_id: waMessageId,
        media_type: mediaInfo.kind,
        media_mime_type: mediaInfo.mimetype,
        media_filename: mediaInfo.fileName,
        media_data_base64: buffer.toString("base64"),
      },
      { headers: { "X-Webhook-Secret": WEBHOOK_SECRET }, timeout: 30000 }
    );
  } catch (err) {
    logger.error({ err: err.message, waMessageId }, "failed to download/forward media message");
    await forwardMessage(userId, chatJid, chatName, sender, captionOrPlaceholder, timestamp, fromMe, waMessageId);
  }
}

// Baileys reports WhatsApp's own delivery/read receipts as numeric statuses
// (proto.WebMessageInfo.Status): 2 = sent to server, 3 = delivered to the
// device, 4+ = read/played - map that straight onto the WhatsApp Web ticks.
function statusLabel(numericStatus) {
  if (numericStatus >= 4) return "read";
  if (numericStatus === 3) return "delivered";
  if (numericStatus === 2) return "sent";
  return null;
}

async function forwardMessageStatus(userId, waMessageId, label) {
  if (!label) return;
  try {
    await axios.post(
      `${BACKEND_URL}/api/v1/whatsapp/webhook/messages/status`,
      { user_id: Number(userId), wa_message_id: waMessageId, status: label },
      { headers: { "X-Webhook-Secret": WEBHOOK_SECRET }, timeout: 10000 }
    );
  } catch (err) {
    logger.error({ err: err.message }, "failed to forward message status to backend");
  }
}

async function forwardMessageRevoke(userId, waMessageId) {
  try {
    await axios.post(
      `${BACKEND_URL}/api/v1/whatsapp/webhook/messages/revoke`,
      { user_id: Number(userId), wa_message_id: waMessageId },
      { headers: { "X-Webhook-Secret": WEBHOOK_SECRET }, timeout: 10000 }
    );
  } catch (err) {
    logger.error({ err: err.message }, "failed to forward message revoke to backend");
  }
}

async function forwardMessagesBulk(userId, entries) {
  if (entries.length === 0) return;
  try {
    await axios.post(
      `${BACKEND_URL}/api/v1/whatsapp/webhook/messages/bulk`,
      entries.map((e) => ({ user_id: Number(userId), ...e })),
      { headers: { "X-Webhook-Secret": WEBHOOK_SECRET }, timeout: 30000 }
    );
  } catch (err) {
    logger.error({ err: err.message }, "failed to forward historical messages to backend");
  }
}

function extractText(msg) {
  const content = unwrapMessageContent(msg.message);
  return content?.conversation || content?.extendedTextMessage?.text || "";
}

async function startSession(userId) {
  const key = String(userId);
  const existing = sessions.get(key);
  // Also guard "connecting": a second concurrent socket sharing the same
  // auth-state files makes WhatsApp see two devices authenticating as one
  // and kill the session with a "device_removed" conflict.
  if (existing && (existing.status === "connected" || existing.status === "connecting" || existing.status === "qr_pending")) {
    return existing;
  }

  const session = {
    sock: null,
    status: "connecting",
    qr: null,
    phone: null,
    chats: new Map(),
    sentMessageIds: new Set(),
    lidToPhone: new Map(),
    avatarCache: new Map(),
    // Last known pushName per sender jid (the participant inside a group, or
    // the other side of a 1:1 chat) - a pushName only rides on the specific
    // message that happened to carry it, so without this a group member's
    // name shows up as "Desconhecido" on every message that didn't.
    senderNames: new Map(),
  };
  sessions.set(key, session);

  const { state, saveCreds } = await useMultiFileAuthState(`${SESSIONS_DIR}/${key}`);
  // Without syncFullHistory, Baileys never requests the existing chat list
  // from WhatsApp on pairing - messaging-history.set simply never fires and
  // the sidebar only ever picks up chats that receive a message afterwards.
  const sock = makeWASocket({ auth: state, logger, printQRInTerminal: false, syncFullHistory: true });
  session.sock = sock;

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      session.status = "qr_pending";
      session.qr = await qrcode.toDataURL(qr);
    }

    if (connection === "open") {
      session.status = "connected";
      session.qr = null;
      session.phone = sock.user?.id?.split(":")[0] ?? null;
      resumeFailureCounts.delete(key);
      console.log(`[wa:${key}] connected as ${session.phone}`);
    }

    if (connection === "close") {
      const statusCode = lastDisconnect?.error instanceof Boom ? lastDisconnect.error.output?.statusCode : null;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      session.status = "disconnected";
      session.qr = null;

      if (loggedOut) {
        sessions.delete(key);
        resumeFailureCounts.delete(key);
        await clearSessionFiles(key);
        return;
      }

      // Not a clean "logged out" - but if the credentials on disk are dead
      // (phone unlinked this device, WhatsApp revoked it, etc.) every resume
      // attempt fails with the same generic error, not specifically
      // DisconnectReason.loggedOut, so it would otherwise retry forever.
      const failures = (resumeFailureCounts.get(key) || 0) + 1;
      resumeFailureCounts.set(key, failures);
      if (failures >= MAX_RESUME_FAILURES) {
        logger.warn(
          { key, failures, statusCode },
          "giving up resuming what looks like a dead session - clearing it for a fresh QR pairing"
        );
        sessions.delete(key);
        resumeFailureCounts.delete(key);
        await clearSessionFiles(key);
        return;
      }
      startSession(key).catch((err) => logger.error({ err: err.message }, "reconnect failed"));
    }
  });

  sock.ev.on("chats.upsert", (chats) => {
    console.log(`[wa:${key}] chats.upsert: ${chats.length} chat(s)`);
    for (const chat of chats) {
      setChatName(session, chat.id, chat.name);
    }
  });

  // The bulk list of a user's existing conversations arrives here (not via
  // chats.upsert, which only fires for individual chat updates) right after
  // the QR scan, as WhatsApp syncs recent chat history to this device. Names
  // are frequently missing from this first batch - they trickle in later via
  // contacts.upsert / groups.upsert, which are allowed to overwrite the
  // raw-JID fallback set here. This same event also carries each chat's
  // recent message history (only with syncFullHistory enabled), which is
  // what lets opened conversations show past messages instead of starting
  // empty from the moment of connecting.
  sock.ev.on("messaging-history.set", async ({ chats, contacts, messages }) => {
    console.log(
      `[wa:${key}] messaging-history.set: ${chats?.length ?? 0} chat(s), ${contacts?.length ?? 0} contact(s), ${messages?.length ?? 0} message(s)`
    );
    const nameByJid = new Map((contacts || []).map((c) => [c.id, c.name || c.notify]));

    // 1:1 chats rarely get a name via `contacts` - WhatsApp doesn't share the
    // phone's contact book with a linked device, only push names, which show
    // up reliably as the sender's pushName on their own historical messages.
    const pushNameByJid = new Map();
    for (const msg of messages || []) {
      const jid = msg.key?.remoteJid;
      if (jid && !msg.key.fromMe && !jid.endsWith("@g.us") && msg.pushName && !pushNameByJid.has(jid)) {
        pushNameByJid.set(jid, msg.pushName);
      }
    }

    for (const chat of chats || []) {
      const canonicalJid = await resolveCanonicalJid(sock, session, chat.id);
      setChatName(session, canonicalJid, chat.name || nameByJid.get(chat.id) || pushNameByJid.get(chat.id));
    }
    for (const [jid, name] of pushNameByJid) {
      const canonicalJid = await resolveCanonicalJid(sock, session, jid);
      setChatName(session, canonicalJid, name);
    }

    // Resolve group subjects before building the entries below - chat_name
    // there is read from session.chats and stored permanently per message, so
    // doing this backfill afterwards (as a fire-and-forget) would already be
    // too late: every historical message of a not-yet-named group would be
    // saved with the raw-JID fallback forever, with no later correction.
    const groupJids = (chats || []).map((c) => c.id).filter((id) => id?.endsWith("@g.us"));
    await backfillGroupNames(sock, session, groupJids).catch((err) =>
      logger.warn({ err: err.message }, "group name backfill failed")
    );

    // "Delete for everyone" can land anywhere in this same historical batch,
    // including after the message it targets - scan the full list up front
    // so a since-deleted message never gets stored in the first place.
    const revokedIds = new Set();
    for (const msg of messages || []) {
      const revokedId = revokedMessageId(msg);
      if (revokedId) revokedIds.add(revokedId);
    }

    const entries = [];
    for (const msg of (messages || []).slice(0, 5000)) {
      if (!msg.message || !msg.key.remoteJid) continue;
      if (msg.key.id && revokedIds.has(msg.key.id)) continue;

      const mediaInfo = extractMediaInfo(msg);
      const text = extractText(msg);
      if (!text && !mediaInfo) continue;

      // Merge WhatsApp's @lid-addressed copy of a 1:1 conversation into the
      // same phone-number-based chat instead of a duplicate.
      const chatJid = await resolveCanonicalJid(sock, session, msg.key.remoteJid);
      const fromMe = !!msg.key.fromMe;
      const chatName = session.chats.get(chatJid) || chatDisplayName(chatJid);
      rememberSenderName(session, msg);
      const sender = resolveSenderName(session, chatJid, msg, fromMe);
      const timestamp = toNumber(msg.messageTimestamp);

      if (mediaInfo) {
        // Sent on its own (not batched) - each one needs its own download,
        // and a multi-megabyte batch of them would make one giant historical
        // request fragile. Sequential by design, same as the group backfill.
        await forwardMediaMessage(sock, key, chatJid, chatName, sender, msg, mediaInfo, timestamp, fromMe, msg.key.id);
        continue;
      }

      entries.push({
        chat_jid: chatJid,
        chat_name: chatName,
        sender,
        text,
        timestamp,
        from_me: fromMe,
      });
    }
    forwardMessagesBulk(key, entries);
  });

  sock.ev.on("contacts.upsert", (contacts) => {
    for (const contact of contacts) {
      setChatName(session, contact.id, contact.name || contact.notify);
    }
  });

  sock.ev.on("contacts.update", (contacts) => {
    for (const contact of contacts) {
      setChatName(session, contact.id, contact.name || contact.notify);
    }
  });

  sock.ev.on("groups.upsert", (groups) => {
    for (const group of groups) {
      setChatName(session, group.id, group.subject);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    for (const msg of messages) {
      if (!msg.message || !msg.key.remoteJid) continue;
      // Messages we sent through POST /send are stored synchronously there
      // already - skip WhatsApp's own echo of them to avoid duplicates.
      if (msg.key.id && session.sentMessageIds.has(msg.key.id)) {
        session.sentMessageIds.delete(msg.key.id);
        continue;
      }

      const revokedId = revokedMessageId(msg);
      if (revokedId) {
        await forwardMessageRevoke(key, revokedId);
        continue;
      }

      const mediaInfo = extractMediaInfo(msg);
      const text = extractText(msg);
      if (!text && !mediaInfo) continue;

      // Merge WhatsApp's @lid-addressed copy of a 1:1 conversation into the
      // same phone-number-based chat instead of a duplicate.
      const chatJid = await resolveCanonicalJid(sock, session, msg.key.remoteJid);
      const fromMe = !!msg.key.fromMe;
      // A sender's pushName is a real name only for 1:1 chats - for groups
      // it's just who's talking, not the group's name.
      const realChatName = !chatJid.endsWith("@g.us") && !fromMe ? msg.pushName : undefined;
      setChatName(session, chatJid, realChatName);
      if (chatJid.endsWith("@g.us") && !hasRealName(session, chatJid)) {
        // Awaited: forwardMessage below reads session.chats right after and
        // stores it permanently - a fire-and-forget fetch here would lose the
        // race for this (often the group's very first synced) message.
        await resolveGroupName(sock, session, chatJid).catch(() => {});
      }
      rememberSenderName(session, msg);
      const sender = resolveSenderName(session, chatJid, msg, fromMe);
      const chatName = session.chats.get(chatJid);
      const timestamp = toNumber(msg.messageTimestamp);

      if (mediaInfo) {
        await forwardMediaMessage(sock, key, chatJid, chatName, sender, msg, mediaInfo, timestamp, fromMe, msg.key.id);
      } else {
        await forwardMessage(key, chatJid, chatName, sender, text, timestamp, fromMe, msg.key.id);
      }
    }
  });

  sock.ev.on("messages.update", (updates) => {
    for (const update of updates) {
      const numericStatus = update.update?.status;
      const waMessageId = update.key?.id;
      if (typeof numericStatus !== "number" || !waMessageId) continue;
      const label = statusLabel(numericStatus);
      if (label) forwardMessageStatus(key, waMessageId, label);
    }
  });

  return session;
}

const app = express();
app.use(express.json());

app.post("/connect/:userId", async (req, res) => {
  try {
    await startSession(req.params.userId);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err: err.message }, "connect failed");
    res.status(500).json({ error: "failed to start session" });
  }
});

app.get("/status/:userId", (req, res) => {
  const session = getSession(req.params.userId);
  if (!session) return res.json({ status: "disconnected", phone: null });
  res.json({ status: session.status, phone: session.phone });
});

app.get("/qr/:userId", (req, res) => {
  const session = getSession(req.params.userId);
  res.json({ qr: session?.qr ?? null });
});

app.get("/chats/:userId", (req, res) => {
  const session = getSession(req.params.userId);
  if (!session) return res.json({ chats: [] });
  const chats = Array.from(session.chats.entries()).map(([jid, name]) => ({ jid, name }));
  res.json({ chats });
});

app.get("/avatar/:userId/:jid", async (req, res) => {
  const session = getSession(req.params.userId);
  if (!session?.sock || session.status !== "connected") {
    return res.json({ url: null });
  }
  const jid = decodeURIComponent(req.params.jid);
  const url = await getAvatarUrl(session.sock, session, jid);
  res.json({ url });
});

app.delete("/chats/:userId/:jid", (req, res) => {
  const session = getSession(req.params.userId);
  session?.chats.delete(decodeURIComponent(req.params.jid));
  res.json({ ok: true });
});

// Shared by the chat UI's own "send message" feature and CRM campaign
// dispatch - both just need a message delivered and reflected back into
// the chat history, so one implementation serves both.
app.post("/send/:userId", async (req, res) => {
  const session = getSession(req.params.userId);
  const { jid, text } = req.body || {};
  if (!session?.sock || session.status !== "connected") {
    return res.status(409).json({ error: "session not connected" });
  }
  if (!jid || !text) {
    return res.status(400).json({ error: "jid and text are required" });
  }
  try {
    const sent = await session.sock.sendMessage(jid, { text });
    if (sent?.key?.id) session.sentMessageIds.add(sent.key.id);
    const chatName = session.chats.get(jid) || chatDisplayName(jid);
    await forwardMessage(req.params.userId, jid, chatName, "Você", text, Math.floor(Date.now() / 1000), true, sent?.key?.id);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err: err.message }, "send message failed");
    res.status(502).json({ error: "failed to send message" });
  }
});

app.post("/disconnect/:userId", async (req, res) => {
  const key = req.params.userId;
  const session = getSession(key);
  if (session?.sock) {
    try {
      await session.sock.logout();
    } catch (err) {
      logger.warn({ err: err.message }, "logout error (ignoring)");
    }
  }
  sessions.delete(key);
  resumeFailureCounts.delete(key);
  // Disconnecting here is a deliberate choice to end this session for good,
  // not a network blip - clear the stored credentials now instead of
  // waiting on WhatsApp's own close event to report a clean "logged out"
  // reason (which it doesn't always do), so the very next "Conectar" always
  // starts a fresh QR pairing instead of retrying a dead session.
  await clearSessionFiles(key);
  res.json({ ok: true });
});

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.listen(PORT, () => {
  logger.info(`whatsapp-service listening on ${PORT}`);
});
