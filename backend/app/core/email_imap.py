import imaplib
import smtplib
import email as email_lib
from email.header import decode_header
from email.message import EmailMessage as MimeEmailMessage
from email.utils import parsedate_to_datetime, parseaddr
from datetime import datetime, timezone
from app.core import crypto

_TIMEOUT = 15
_MAX_MESSAGES_PER_POLL = 200
_SNIPPET_MAX_LENGTH = 5000


class EmailConnectionError(Exception):
    pass


def _decode(value: str | None) -> str:
    if not value:
        return ""
    parts = decode_header(value)
    decoded = ""
    for text, charset in parts:
        if isinstance(text, bytes):
            decoded += text.decode(charset or "utf-8", errors="replace")
        else:
            decoded += text
    return decoded


def _extract_body(msg) -> str:
    if msg.is_multipart():
        plain = None
        html = None
        for part in msg.walk():
            content_type = part.get_content_type()
            disposition = str(part.get("Content-Disposition") or "")
            if "attachment" in disposition:
                continue
            if content_type == "text/plain" and plain is None:
                plain = part.get_payload(decode=True)
            elif content_type == "text/html" and html is None:
                html = part.get_payload(decode=True)
        raw = plain or html
    else:
        raw = msg.get_payload(decode=True)
    if not raw:
        return ""
    text = raw.decode(msg.get_content_charset() or "utf-8", errors="replace")
    return text.strip()[:_SNIPPET_MAX_LENGTH]


def _parse_message(uid: int, msg) -> dict:
    from_name, from_address = parseaddr(_decode(msg.get("From")))
    try:
        received_at = parsedate_to_datetime(msg.get("Date"))
        if received_at.tzinfo is None:
            received_at = received_at.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        received_at = datetime.now(timezone.utc)
    return {
        "uid": uid,
        "from_name": from_name or None,
        "from_address": from_address or "desconhecido",
        "subject": _decode(msg.get("Subject")) or "(sem assunto)",
        "snippet": _extract_body(msg),
        "received_at": received_at,
    }


def _connect_imap(host: str, port: int, use_ssl: bool, username: str, password: str) -> imaplib.IMAP4:
    try:
        conn = imaplib.IMAP4_SSL(host, port, timeout=_TIMEOUT) if use_ssl else imaplib.IMAP4(host, port, timeout=_TIMEOUT)
        conn.login(username, password)
        return conn
    except (imaplib.IMAP4.error, OSError) as exc:
        raise EmailConnectionError(f"Falha ao conectar ao IMAP: {exc}") from exc


def test_connection(imap_host: str, imap_port: int, imap_use_ssl: bool, username: str, password: str) -> None:
    conn = _connect_imap(imap_host, imap_port, imap_use_ssl, username, password)
    try:
        conn.select("INBOX", readonly=True)
    finally:
        try:
            conn.logout()
        except Exception:
            pass


def fetch_new_messages(account) -> tuple[list[dict], int | None]:
    password = crypto.decrypt(account.password_encrypted)
    conn = _connect_imap(account.imap_host, account.imap_port, account.imap_use_ssl, account.username, password)
    try:
        conn.select("INBOX", readonly=True)
        status, data = conn.uid("search", None, "ALL")
        if status != "OK" or not data or not data[0]:
            return [], account.last_uid
        all_uids = sorted(int(x) for x in data[0].split())
        new_uids = [u for u in all_uids if u > (account.last_uid or 0)][-_MAX_MESSAGES_PER_POLL:]
        entries = []
        for uid in new_uids:
            status, msg_data = conn.uid("fetch", str(uid), "(RFC822)")
            if status != "OK" or not msg_data or not msg_data[0] or not isinstance(msg_data[0], tuple):
                continue
            msg = email_lib.message_from_bytes(msg_data[0][1])
            entries.append(_parse_message(uid, msg))
        highest_uid = new_uids[-1] if new_uids else account.last_uid
        return entries, highest_uid
    finally:
        try:
            conn.logout()
        except Exception:
            pass


def send_via_account(account, to: str, subject: str, body: str) -> None:
    password = crypto.decrypt(account.password_encrypted)
    message = MimeEmailMessage()
    message["Subject"] = subject
    from_label = f"{account.display_name} <{account.username}>" if account.display_name else account.username
    message["From"] = from_label
    message["To"] = to
    message.set_content(body)

    try:
        if account.smtp_encryption == "ssl_tls":
            with smtplib.SMTP_SSL(account.smtp_host, account.smtp_port, timeout=_TIMEOUT) as server:
                server.login(account.username, password)
                server.send_message(message)
        else:
            with smtplib.SMTP(account.smtp_host, account.smtp_port, timeout=_TIMEOUT) as server:
                if account.smtp_encryption == "starttls":
                    server.starttls()
                server.login(account.username, password)
                server.send_message(message)
    except (smtplib.SMTPException, OSError) as exc:
        raise EmailConnectionError(f"Falha ao enviar e-mail: {exc}") from exc
