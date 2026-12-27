"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Loader2, Unplug, Sparkles, Send, ArrowLeft, FolderOpen, Trash2, Search, Check, CheckCheck, FileText, Download } from "lucide-react";
import { clsx } from "clsx";
import api from "@/lib/api";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import type { WhatsAppStatus, WhatsAppChatSummary, WhatsAppMessage, TaskSuggestion } from "@/lib/types";

const EMPTY_CHATS: WhatsAppChatSummary[] = [];
const EMPTY_MESSAGES: WhatsAppMessage[] = [];
const SUGGESTIONS_KEY = "whatsapp_suggestions";

function initials(name: string): string {
  const letters = name.match(/\p{L}+/gu) || [];
  return letters
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (isSameDay(date, today)) return "Hoje";
  if (isSameDay(date, yesterday)) return "Ontem";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: date.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
  });
}

function DeliveryTicks({ status }: { status: WhatsAppMessage["delivery_status"] }) {
  if (status === "read") return <CheckCheck size={14} className="text-sky-500 shrink-0" />;
  if (status === "delivered") return <CheckCheck size={14} className="text-slate-400 shrink-0" />;
  return <Check size={14} className="text-slate-400 shrink-0" />;
}

// Only starts fetching once the element actually scrolls into view, so a
// long chat list never fires hundreds of avatar lookups at once.
function useInView<T extends HTMLElement>(rootMargin = "150px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView || !ref.current) return;
    const el = ref.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView, rootMargin]);
  return [ref, inView] as const;
}

function ChatAvatar({
  jid,
  name,
  size,
  bgClassName = "bg-[#075e54]",
}: {
  jid: string;
  name: string;
  size: number;
  bgClassName?: string;
}) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const [failed, setFailed] = useState(false);

  const { data } = useQuery<{ url: string | null }>({
    queryKey: ["whatsapp-avatar", jid],
    queryFn: () => api.get("/whatsapp/avatar", { params: { chat_jid: jid } }).then((r) => r.data),
    enabled: inView,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
  });

  const showImage = inView && !!data?.url && !failed;

  return (
    <div
      ref={ref}
      style={{ width: size, height: size }}
      className={clsx(
        "rounded-full flex items-center justify-center text-white font-semibold shrink-0 overflow-hidden",
        !showImage && bgClassName
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={data!.url!} alt="" className="w-full h-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <span style={{ fontSize: size * 0.4 }}>{initials(name)}</span>
      )}
    </div>
  );
}

function MessageMedia({ msg }: { msg: WhatsAppMessage }) {
  if (!msg.media_type || !msg.media_url) return null;

  if (msg.media_type === "image" || msg.media_type === "sticker") {
    return (
      <a href={msg.media_url} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={msg.media_url} alt="" className="rounded-lg max-w-full max-h-72 object-contain mb-1" />
      </a>
    );
  }
  if (msg.media_type === "video") {
    return <video controls src={msg.media_url} className="rounded-lg max-w-full max-h-72 mb-1" />;
  }
  if (msg.media_type === "audio") {
    return <audio controls src={msg.media_url} className="mb-1" style={{ maxWidth: 260 }} />;
  }
  return (
    <a
      href={msg.media_url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 bg-black/5 dark:bg-white/10 rounded-lg px-3 py-2 mb-1 hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
    >
      <FileText size={20} className="shrink-0 text-slate-500" />
      <span className="text-sm text-slate-700 dark:text-slate-200 truncate">{msg.media_filename || "Documento"}</span>
      <Download size={16} className="shrink-0 text-slate-400 ml-auto" />
    </a>
  );
}

function extractErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return msg || fallback;
}

export default function WhatsAppPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { currentWorkspaceId } = useWorkspaces();
  const [error, setError] = useState("");
  const [selectedChat, setSelectedChat] = useState<WhatsAppChatSummary | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [chatToDelete, setChatToDelete] = useState<WhatsAppChatSummary | null>(null);
  const [chatSearch, setChatSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: status } = useQuery<WhatsAppStatus>({
    queryKey: ["whatsapp-status"],
    queryFn: () => api.get("/whatsapp/status").then((r) => r.data),
    refetchInterval: (query) => {
      const current = query.state.data?.status;
      return current === "connecting" || current === "qr_pending" ? 2000 : false;
    },
  });

  const { data: qr } = useQuery<{ qr: string | null }>({
    queryKey: ["whatsapp-qr"],
    queryFn: () => api.get("/whatsapp/qr").then((r) => r.data),
    enabled: status?.status === "connecting" || status?.status === "qr_pending",
    refetchInterval: 3000,
  });

  const { data: chats = EMPTY_CHATS } = useQuery<WhatsAppChatSummary[]>({
    queryKey: ["whatsapp-chats"],
    queryFn: () => api.get("/whatsapp/chats").then((r) => r.data),
    enabled: status?.status === "connected",
    refetchInterval: status?.status === "connected" ? 4000 : false,
  });

  const { data: messages = EMPTY_MESSAGES } = useQuery<WhatsAppMessage[]>({
    queryKey: ["whatsapp-messages", selectedChat?.jid],
    queryFn: () => api.get("/whatsapp/messages", { params: { chat_jid: selectedChat!.jid } }).then((r) => r.data),
    enabled: status?.status === "connected" && !!selectedChat,
    refetchInterval: status?.status === "connected" && selectedChat ? 3000 : false,
  });

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [selectedChat?.jid]);

  const connectMutation = useMutation({
    mutationFn: () => api.post("/whatsapp/connect"),
    onSuccess: () => {
      setError("");
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível conectar ao WhatsApp.")),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api.post("/whatsapp/disconnect"),
    onSuccess: () => {
      setError("");
      setSelectedChat(null);
      setMobileShowThread(false);
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
      qc.removeQueries({ queryKey: ["whatsapp-chats"] });
      qc.removeQueries({ queryKey: ["whatsapp-messages"] });
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível desconectar o WhatsApp.")),
  });

  const deleteChatMutation = useMutation({
    mutationFn: (jid: string) => api.delete("/whatsapp/chats", { params: { chat_jid: jid } }),
    onSuccess: (_res, jid) => {
      setError("");
      setChatToDelete(null);
      if (selectedChat?.jid === jid) {
        setSelectedChat(null);
        setMobileShowThread(false);
      }
      qc.setQueryData<WhatsAppChatSummary[]>(["whatsapp-chats"], (prev) => prev?.filter((c) => c.jid !== jid));
      qc.removeQueries({ queryKey: ["whatsapp-messages", jid] });
    },
    onError: (err: unknown) => {
      setChatToDelete(null);
      setError(extractErrorMessage(err, "Não foi possível apagar essa conversa."));
    },
  });

  const sendMutation = useMutation({
    mutationFn: (text: string) => api.post("/whatsapp/send", { chat_jid: selectedChat!.jid, text }),
    onSuccess: () => {
      setError("");
      setDraft("");
      qc.invalidateQueries({ queryKey: ["whatsapp-messages", selectedChat?.jid] });
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível enviar a mensagem.")),
  });

  const analyzeMutation = useMutation({
    mutationFn: () =>
      api
        .post<TaskSuggestion[]>("/whatsapp/analyze", {
          workspace_id: currentWorkspaceId,
          message_ids: Array.from(selectedIds),
        })
        .then((r) => r.data),
    onSuccess: (suggestions) => {
      setError("");
      sessionStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(suggestions));
      qc.invalidateQueries({ queryKey: ["whatsapp-chats"] });
      qc.invalidateQueries({ queryKey: ["whatsapp-messages", selectedChat?.jid] });
      router.push("/dashboard/ai-tasks");
    },
    onError: (err: unknown) =>
      setError(extractErrorMessage(err, "Não foi possível analisar as mensagens selecionadas.")),
  });

  const sortedChats = useMemo(
    () =>
      [...chats].sort((a, b) => {
        const at = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
        const bt = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
        return bt - at;
      }),
    [chats]
  );

  const visibleChats = useMemo(() => {
    const query = chatSearch.trim().toLowerCase();
    if (!query) return sortedChats;
    return sortedChats.filter(
      (chat) =>
        chat.name.toLowerCase().includes(query) || chat.last_message_text?.toLowerCase().includes(query)
    );
  }, [sortedChats, chatSearch]);

  function toggleMessage(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openChat(chat: WhatsAppChatSummary) {
    setSelectedChat(chat);
    setMobileShowThread(true);
    qc.setQueryData<WhatsAppChatSummary[]>(["whatsapp-chats"], (prev) =>
      prev?.map((c) => (c.jid === chat.jid ? { ...c, unread_count: 0 } : c))
    );
  }

  const errorBanner = error ? (
    <div className="card p-3 mb-4 flex items-center justify-between text-sm text-red-600 bg-red-50">
      <span>{error}</span>
      <button onClick={() => setError("")} className="text-red-400 hover:text-red-600 text-xs font-medium">
        Fechar
      </button>
    </div>
  ) : null;

  if (!status || status.status === "disconnected") {
    return (
      <div>
        <PageHeader />
        {errorBanner}
        <div className="card p-8 flex flex-col items-center gap-3 text-center">
          <MessageCircle size={32} className="text-green-600" />
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-sm">
            Conecte seu WhatsApp para ler suas conversas, responder e transformar mensagens em tarefas com IA.
          </p>
          <button
            className="btn-primary text-sm flex items-center gap-1.5 mt-1"
            disabled={connectMutation.isPending}
            onClick={() => connectMutation.mutate()}
          >
            {connectMutation.isPending ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <MessageCircle size={14} />
            )}
            Conectar WhatsApp
          </button>
        </div>
      </div>
    );
  }

  if (status.status === "connecting" || status.status === "qr_pending") {
    return (
      <div>
        <PageHeader />
        {errorBanner}
        <div className="card p-8 flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Abra o WhatsApp no celular → Aparelhos conectados → Conectar um aparelho, e escaneie o código abaixo
          </p>
          {qr?.qr ? (
            <img src={qr.qr} alt="QR code do WhatsApp" className="w-56 h-56 rounded-lg border border-surface-200" />
          ) : (
            <div className="w-56 h-56 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs text-center px-4">
              <Loader2 size={24} className="animate-spin" />
              Gerando código... isso pode levar alguns segundos
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader onDisconnect={() => disconnectMutation.mutate()} />
      {errorBanner}

      <div className="card overflow-hidden flex" style={{ height: "calc(100vh - 220px)", minHeight: 480 }}>
        <div
          className={clsx(
            "w-full lg:w-80 flex-shrink-0 border-r border-surface-200 dark:border-slate-700 flex flex-col",
            mobileShowThread ? "hidden lg:flex" : "flex"
          )}
        >
          <div className="p-2.5 border-b border-surface-100 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                className="input w-full pl-8 py-1.5 text-sm"
                placeholder="Buscar conversa ou mensagem"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
          {sortedChats.length === 0 ? (
            <p className="text-slate-400 text-sm p-4 flex items-center gap-2">
              <Loader2 size={14} className="animate-spin" /> Aguardando conversas...
            </p>
          ) : visibleChats.length === 0 ? (
            <p className="text-slate-400 text-sm p-4">Nenhuma conversa encontrada para &ldquo;{chatSearch}&rdquo;.</p>
          ) : (
            visibleChats.map((chat) => (
              <div
                key={chat.jid}
                role="button"
                tabIndex={0}
                onClick={() => openChat(chat)}
                onKeyDown={(e) => e.key === "Enter" && openChat(chat)}
                className={clsx(
                  "group w-full flex items-center gap-3 px-4 py-3 text-left border-b border-surface-100 dark:border-slate-800 hover:bg-surface-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer",
                  selectedChat?.jid === chat.jid && "bg-surface-50 dark:bg-slate-800"
                )}
              >
                <ChatAvatar jid={chat.jid} name={chat.name} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">{chat.name}</span>
                    {chat.last_message_at && (
                      <span className="text-[10px] text-slate-400 shrink-0">{formatTime(chat.last_message_at)}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {chat.last_message_text || "Sem mensagens ainda"}
                    </span>
                    {chat.unread_count > 0 && (
                      <span className="bg-green-600 text-white text-[10px] font-semibold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center shrink-0">
                        {chat.unread_count}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setChatToDelete(chat);
                  }}
                  className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 p-1 shrink-0 transition-opacity"
                  title="Apagar conversa"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
          </div>
        </div>

        <div className={clsx("flex-1 flex flex-col min-w-0", !mobileShowThread && "hidden lg:flex")}>
          {!selectedChat ? (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
              Selecione uma conversa para começar
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 px-4 py-3 bg-[#075e54] text-white shrink-0">
                <button className="lg:hidden text-white/80" onClick={() => setMobileShowThread(false)}>
                  <ArrowLeft size={18} />
                </button>
                <ChatAvatar jid={selectedChat.jid} name={selectedChat.name} size={36} bgClassName="bg-white/15" />
                <span className="text-sm font-semibold truncate">{selectedChat.name}</span>
              </div>

              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2 bg-[#e5ddd5] dark:bg-slate-900"
                style={{ backgroundImage: "radial-gradient(rgba(0,0,0,0.04) 1px, transparent 1px)", backgroundSize: "16px 16px" }}
              >
                {messages.length === 0 ? (
                  <p className="m-auto text-slate-500 text-sm">Nenhuma mensagem ainda nessa conversa.</p>
                ) : (
                  messages.map((msg, index) => {
                    const prev = messages[index - 1];
                    const showDateSeparator =
                      !prev || !isSameDay(new Date(prev.whatsapp_timestamp), new Date(msg.whatsapp_timestamp));
                    return (
                    <div key={msg.id}>
                    {showDateSeparator && (
                      <div className="flex justify-center my-2">
                        <span className="bg-white/90 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 text-[11px] font-medium px-2.5 py-1 rounded-lg shadow-sm">
                          {formatDateSeparator(msg.whatsapp_timestamp)}
                        </span>
                      </div>
                    )}
                    <div className={clsx("flex items-end gap-2", msg.is_from_me && "justify-end")}>
                      {!msg.is_from_me && (
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-primary-600 mb-1 shrink-0"
                          checked={selectedIds.has(msg.id)}
                          onChange={() => toggleMessage(msg.id)}
                          title="Selecionar para criar tarefa"
                        />
                      )}
                      <div
                        className={clsx(
                          "max-w-[75%] rounded-lg px-3 py-1.5 shadow-sm text-sm",
                          msg.is_from_me
                            ? "bg-[#dcf8c6] dark:bg-green-700/40"
                            : selectedIds.has(msg.id)
                              ? "bg-white dark:bg-slate-700 ring-2 ring-primary-500"
                              : "bg-white dark:bg-slate-700"
                        )}
                      >
                        {!msg.is_from_me && (
                          <div className="text-xs font-semibold text-[#075e54] dark:text-green-400">
                            {msg.sender_name}
                          </div>
                        )}
                        <MessageMedia msg={msg} />
                        {msg.text && (
                          <div className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                            {msg.text}
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-1 mt-0.5">
                          <span className="text-[10px] text-slate-400">{formatTime(msg.whatsapp_timestamp)}</span>
                          {msg.is_from_me && <DeliveryTicks status={msg.delivery_status} />}
                        </div>
                      </div>
                    </div>
                    </div>
                    );
                  })
                )}
              </div>

              {selectedIds.size > 0 && (
                <div className="flex items-center justify-between gap-2 px-4 py-2 bg-primary-50 dark:bg-primary-600/10 border-t border-surface-200 dark:border-slate-700 shrink-0">
                  <span className="text-xs text-primary-700 dark:text-primary-400 font-medium">
                    {selectedIds.size} mensagem(ns) selecionada(s)
                  </span>
                  <button
                    className="btn-primary text-sm flex items-center gap-1.5"
                    disabled={!currentWorkspaceId || analyzeMutation.isPending}
                    onClick={() => analyzeMutation.mutate()}
                  >
                    {analyzeMutation.isPending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Sparkles size={14} />
                    )}
                    Criar tarefas com IA
                  </button>
                </div>
              )}

              <form
                className="flex items-center gap-2 px-3 py-2.5 bg-surface-50 dark:bg-slate-800 border-t border-surface-200 dark:border-slate-700 shrink-0"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) sendMutation.mutate(draft.trim());
                }}
              >
                <input
                  className="input flex-1 py-2"
                  placeholder="Digite uma mensagem..."
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={sendMutation.isPending}
                />
                <button
                  type="submit"
                  className="btn-primary p-2.5"
                  disabled={!draft.trim() || sendMutation.isPending}
                  title="Enviar"
                >
                  {sendMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {!currentWorkspaceId && (
        <p className="text-slate-400 text-sm mt-4 flex items-center gap-1.5">
          <FolderOpen size={14} /> Selecione uma área de trabalho para criar tarefas a partir das mensagens.
        </p>
      )}

      {chatToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card p-5 max-w-sm w-full">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Apagar a conversa com <strong>{chatToDelete.name}</strong>? As mensagens serão removidas do TASK — o
              WhatsApp no seu celular não é afetado. Ela volta a aparecer se chegar uma mensagem nova.
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button
                className="btn-secondary text-sm"
                disabled={deleteChatMutation.isPending}
                onClick={() => setChatToDelete(null)}
              >
                Cancelar
              </button>
              <button
                className="bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-60"
                disabled={deleteChatMutation.isPending}
                onClick={() => deleteChatMutation.mutate(chatToDelete.jid)}
              >
                {deleteChatMutation.isPending ? "Apagando..." : "Apagar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PageHeader({ onDisconnect }: { onDisconnect?: () => void }) {
  return (
    <div className="mb-5 flex items-center justify-between">
      <div>
        <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <MessageCircle size={22} className="text-green-600" /> WhatsApp
        </h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Leia suas conversas, responda e escolha mensagens para virar tarefa com IA
        </p>
      </div>
      {onDisconnect && (
        <button
          className="text-slate-400 hover:text-red-500 p-2"
          title="Desconectar WhatsApp"
          onClick={onDisconnect}
        >
          <Unplug size={18} />
        </button>
      )}
    </div>
  );
}
