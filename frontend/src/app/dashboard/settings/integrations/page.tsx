"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Mail, ArrowRight, ChevronDown, Loader2, Unplug } from "lucide-react";
import { clsx } from "clsx";
import api from "@/lib/api";
import type { WhatsAppStatus, EmailAccount, SmtpEncryption } from "@/lib/types";

const STATUS_LABEL: Record<WhatsAppStatus["status"], string> = {
  connected: "Conectado",
  connecting: "Conectando…",
  qr_pending: "Aguardando QR Code",
  disconnected: "Desconectado",
};

const EMAIL_STATUS_LABEL: Record<EmailAccount["status"], string> = {
  connected: "Conectado",
  disconnected: "Não configurado",
  error: "Erro de conexão",
};

function extractErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return msg || fallback;
}

const SMTP_ENCRYPTION_LABEL: Record<SmtpEncryption, string> = {
  none: "Nenhuma",
  starttls: "STARTTLS",
  ssl_tls: "SSL/TLS",
};

const EMPTY_FORM = {
  imap_host: "imap.locaweb.com.br",
  imap_port: 993,
  imap_use_ssl: true,
  smtp_host: "smtp.locaweb.com.br",
  smtp_port: 587,
  smtp_encryption: "starttls" as SmtpEncryption,
  username: "",
  password: "",
  display_name: "",
};

export default function IntegrationsPage() {
  const qc = useQueryClient();
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState("");

  const { data: status } = useQuery<WhatsAppStatus>({
    queryKey: ["whatsapp-status"],
    queryFn: () => api.get("/whatsapp/status").then((r) => r.data),
    refetchInterval: 10000,
  });

  const { data: emailAccount, isLoading: emailLoading } = useQuery<EmailAccount | null>({
    queryKey: ["email-account"],
    queryFn: () => api.get("/email/account").then((r) => r.data),
  });

  const saveEmail = useMutation({
    mutationFn: () => api.put("/email/account", form),
    onSuccess: () => {
      setError("");
      setShowEmailForm(false);
      setForm(EMPTY_FORM);
      qc.invalidateQueries({ queryKey: ["email-account"] });
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível conectar a essa conta de e-mail.")),
  });

  const disconnectEmail = useMutation({
    mutationFn: () => api.delete("/email/account"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email-account"] }),
  });

  const connected = status?.status === "connected";
  const emailConnected = emailAccount?.status === "connected";

  function openForm() {
    setError("");
    if (emailAccount) {
      setForm((prev) => ({
        ...prev,
        imap_host: emailAccount.imap_host,
        imap_port: emailAccount.imap_port,
        imap_use_ssl: emailAccount.imap_use_ssl,
        smtp_host: emailAccount.smtp_host,
        smtp_port: emailAccount.smtp_port,
        smtp_encryption: emailAccount.smtp_encryption,
        username: emailAccount.username,
        display_name: emailAccount.display_name || "",
      }));
    }
    setShowEmailForm((v) => !v);
  }

  return (
    <div className="space-y-4">
      <Link
        href="/dashboard/whatsapp"
        className="card p-5 flex items-center gap-4 hover:border-primary-300 dark:hover:border-primary-700 transition-colors group"
      >
        <div className="w-11 h-11 rounded-xl bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400 flex items-center justify-center flex-shrink-0">
          <MessageCircle size={22} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-800 dark:text-slate-100">WhatsApp</p>
          <p className="text-sm text-slate-500 truncate">
            {connected && status?.phone_number
              ? `Conectado como ${status.phone_number}`
              : status
              ? STATUS_LABEL[status.status]
              : "Verificando status…"}
          </p>
        </div>
        <span
          className={clsx(
            "text-xs font-medium px-2 py-1 rounded-full flex-shrink-0",
            connected
              ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400"
              : "bg-surface-100 dark:bg-surface-800 text-slate-500"
          )}
        >
          {status ? STATUS_LABEL[status.status] : "…"}
        </span>
        <ArrowRight size={18} className="text-slate-300 group-hover:text-primary-500 transition-colors flex-shrink-0" />
      </Link>

      <div className="card overflow-hidden">
        <button type="button" onClick={openForm} className="w-full p-5 flex items-center gap-4 text-left hover:bg-surface-50 dark:hover:bg-slate-800/40 transition-colors">
          <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
            <Mail size={22} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-slate-800 dark:text-slate-100">E-mail (Locaweb)</p>
            <p className="text-sm text-slate-500 truncate">
              {emailLoading
                ? "Verificando status…"
                : emailConnected
                ? `Conectado como ${emailAccount?.username}`
                : emailAccount?.status === "error"
                ? emailAccount.last_error || "Erro de conexão"
                : "Leia sua caixa de entrada e transforme e-mails em tarefas, como no WhatsApp."}
            </p>
          </div>
          {emailAccount && (
            <span
              className={clsx(
                "text-xs font-medium px-2 py-1 rounded-full flex-shrink-0",
                emailConnected
                  ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400"
                  : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              )}
            >
              {EMAIL_STATUS_LABEL[emailAccount.status]}
            </span>
          )}
          <ChevronDown size={18} className={clsx("text-slate-300 transition-transform flex-shrink-0", showEmailForm && "rotate-180")} />
        </button>

        {showEmailForm && (
          <div className="px-5 pb-5 pt-1 border-t border-surface-100 dark:border-slate-800 space-y-3">
            {error && <p className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 rounded-lg px-3 py-2">{error}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Nome de usuário (e-mail completo)</label>
                <input
                  className="input w-full"
                  placeholder="voce@seudominio.com.br"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Senha</label>
                <input
                  type="password"
                  className="input w-full"
                  placeholder={emailAccount ? "Já cadastrada. Deixe em branco para manter." : ""}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Servidor IMAP (recebimento)</label>
                <div className="flex gap-2">
                  <input
                    className="input flex-1"
                    value={form.imap_host}
                    onChange={(e) => setForm({ ...form, imap_host: e.target.value })}
                  />
                  <input
                    type="number"
                    className="input w-20"
                    value={form.imap_port}
                    onChange={(e) => setForm({ ...form, imap_port: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Criptografia IMAP</label>
                <select
                  className="input w-full"
                  value={form.imap_use_ssl ? "ssl_tls" : "none"}
                  onChange={(e) => setForm({ ...form, imap_use_ssl: e.target.value === "ssl_tls" })}
                >
                  <option value="ssl_tls">SSL/TLS</option>
                  <option value="none">Nenhuma</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Servidor SMTP (envio)</label>
                <div className="flex gap-2">
                  <input
                    className="input flex-1"
                    value={form.smtp_host}
                    onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                  />
                  <input
                    type="number"
                    className="input w-20"
                    value={form.smtp_port}
                    onChange={(e) => setForm({ ...form, smtp_port: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Criptografia SMTP</label>
                <select
                  className="input w-full"
                  value={form.smtp_encryption}
                  onChange={(e) => setForm({ ...form, smtp_encryption: e.target.value as SmtpEncryption })}
                >
                  {(Object.keys(SMTP_ENCRYPTION_LABEL) as SmtpEncryption[]).map((key) => (
                    <option key={key} value={key}>
                      {SMTP_ENCRYPTION_LABEL[key]}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Porta 465 costuma usar SSL/TLS · porta 587 costuma usar STARTTLS
                </p>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Nome de exibição (opcional)</label>
                <input
                  className="input w-full"
                  placeholder="Renato Mota"
                  value={form.display_name}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {emailAccount ? (
                <button
                  type="button"
                  className="text-red-500 hover:text-red-600 text-sm flex items-center gap-1.5"
                  disabled={disconnectEmail.isPending}
                  onClick={() => disconnectEmail.mutate()}
                >
                  <Unplug size={14} /> Desconectar
                </button>
              ) : (
                <span />
              )}
              <button
                className="btn-primary text-sm flex items-center gap-1.5"
                disabled={!form.username.trim() || (!emailAccount && !form.password.trim()) || saveEmail.isPending}
                onClick={() => saveEmail.mutate()}
              >
                {saveEmail.isPending ? <Loader2 size={14} className="animate-spin" /> : null}
                Testar e salvar
              </button>
            </div>
          </div>
        )}

        {emailConnected && !showEmailForm && (
          <div className="px-5 pb-4 -mt-1">
            <Link href="/dashboard/email" className="text-primary-600 text-sm font-medium hover:underline">
              Abrir caixa de entrada →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
