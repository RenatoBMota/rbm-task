"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Loader2, Sparkles, Send, Settings, X } from "lucide-react";
import { clsx } from "clsx";
import api from "@/lib/api";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import type { EmailAccount, EmailMessage, TaskSuggestion } from "@/lib/types";

const EMPTY_MESSAGES: EmailMessage[] = [];
const SUGGESTIONS_KEY = "whatsapp_suggestions";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function extractErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return msg || fallback;
}

export default function EmailPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { currentWorkspaceId } = useWorkspaces();
  const [error, setError] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [showCompose, setShowCompose] = useState(false);
  const [compose, setCompose] = useState({ to: "", subject: "", body: "" });

  const { data: account, isLoading: accountLoading } = useQuery<EmailAccount | null>({
    queryKey: ["email-account"],
    queryFn: () => api.get("/email/account").then((r) => r.data),
  });

  const connected = account?.status === "connected";

  const { data: messages = EMPTY_MESSAGES, isLoading: messagesLoading } = useQuery<EmailMessage[]>({
    queryKey: ["email-messages"],
    queryFn: () => api.get("/email/messages").then((r) => r.data),
    enabled: connected,
    refetchInterval: connected ? 60000 : false,
  });

  const sortedMessages = useMemo(
    () => [...messages].sort((a, b) => new Date(b.received_at).getTime() - new Date(a.received_at).getTime()),
    [messages]
  );

  const sendMutation = useMutation({
    mutationFn: () => api.post("/email/send", compose),
    onSuccess: () => {
      setError("");
      setShowCompose(false);
      setCompose({ to: "", subject: "", body: "" });
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível enviar o e-mail.")),
  });

  const analyzeMutation = useMutation({
    mutationFn: () =>
      api
        .post<TaskSuggestion[]>("/email/analyze", {
          workspace_id: currentWorkspaceId,
          message_ids: Array.from(selectedIds),
        })
        .then((r) => r.data),
    onSuccess: (suggestions) => {
      setError("");
      sessionStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(suggestions));
      qc.invalidateQueries({ queryKey: ["email-messages"] });
      router.push("/dashboard/ai-tasks");
    },
    onError: (err: unknown) => setError(extractErrorMessage(err, "Não foi possível analisar os e-mails selecionados.")),
  });

  function toggleMessage(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const errorBanner = error ? (
    <div className="card p-3 mb-4 flex items-center justify-between text-sm text-red-600 bg-red-50">
      <span>{error}</span>
      <button onClick={() => setError("")} className="text-red-400 hover:text-red-600 text-xs font-medium">
        Fechar
      </button>
    </div>
  ) : null;

  if (accountLoading) {
    return (
      <div>
        <PageHeader />
        <div className="card p-8 flex items-center justify-center text-slate-400">
          <Loader2 size={20} className="animate-spin" />
        </div>
      </div>
    );
  }

  if (!connected) {
    return (
      <div>
        <PageHeader />
        {errorBanner}
        <div className="card p-8 flex flex-col items-center gap-3 text-center">
          <Mail size={32} className="text-amber-600" />
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-sm">
            {account?.status === "error"
              ? `Não foi possível conectar: ${account.last_error}`
              : "Configure sua conta de e-mail para ler sua caixa de entrada e transformar mensagens em tarefas com IA."}
          </p>
          <Link href="/dashboard/settings/integrations" className="btn-primary text-sm flex items-center gap-1.5 mt-1">
            <Settings size={14} /> Configurar e-mail
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader onCompose={() => setShowCompose(true)} />
      {errorBanner}

      <div className="card overflow-hidden">
        {messagesLoading ? (
          <p className="text-slate-400 text-sm p-6 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Carregando mensagens...
          </p>
        ) : sortedMessages.length === 0 ? (
          <p className="text-slate-400 text-sm p-8 text-center">Nenhum e-mail na caixa de entrada ainda.</p>
        ) : (
          sortedMessages.map((msg) => (
            <label
              key={msg.id}
              className={clsx(
                "flex items-start gap-3 px-4 py-3 border-b border-surface-100 dark:border-slate-800 last:border-0 cursor-pointer hover:bg-surface-50 dark:hover:bg-slate-800/40 transition-colors",
                selectedIds.has(msg.id) && "bg-primary-50 dark:bg-primary-600/10"
              )}
            >
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary-600 mt-1 shrink-0"
                checked={selectedIds.has(msg.id)}
                onChange={() => toggleMessage(msg.id)}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={clsx("text-sm truncate", !msg.is_read ? "font-semibold text-slate-900 dark:text-white" : "font-medium text-slate-700 dark:text-slate-300")}>
                    {msg.from_name || msg.from_address}
                  </span>
                  <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(msg.received_at)}</span>
                </div>
                <p className={clsx("text-sm truncate", !msg.is_read ? "text-slate-800 dark:text-slate-100" : "text-slate-500")}>
                  {msg.subject}
                </p>
                <p className="text-xs text-slate-400 truncate">{msg.snippet}</p>
              </div>
            </label>
          ))
        )}
      </div>

      {selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 lg:left-[calc(50%+120px)] card px-4 py-2.5 flex items-center gap-3 shadow-lg z-30">
          <span className="text-xs text-primary-700 dark:text-primary-400 font-medium">
            {selectedIds.size} e-mail(s) selecionado(s)
          </span>
          <button
            className="btn-primary text-sm flex items-center gap-1.5"
            disabled={!currentWorkspaceId || analyzeMutation.isPending}
            onClick={() => analyzeMutation.mutate()}
          >
            {analyzeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            Criar tarefas com IA
          </button>
        </div>
      )}

      {showCompose && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card p-5 max-w-lg w-full">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-slate-800 dark:text-slate-100">Nova mensagem</h2>
              <button onClick={() => setShowCompose(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-2.5">
              <input
                className="input w-full"
                placeholder="Para"
                value={compose.to}
                onChange={(e) => setCompose({ ...compose, to: e.target.value })}
              />
              <input
                className="input w-full"
                placeholder="Assunto"
                value={compose.subject}
                onChange={(e) => setCompose({ ...compose, subject: e.target.value })}
              />
              <textarea
                className="input w-full resize-none"
                rows={6}
                placeholder="Mensagem"
                value={compose.body}
                onChange={(e) => setCompose({ ...compose, body: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button className="btn-secondary text-sm" onClick={() => setShowCompose(false)}>
                Cancelar
              </button>
              <button
                className="btn-primary text-sm flex items-center gap-1.5"
                disabled={!compose.to.trim() || !compose.subject.trim() || !compose.body.trim() || sendMutation.isPending}
                onClick={() => sendMutation.mutate()}
              >
                {sendMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Enviar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PageHeader({ onCompose }: { onCompose?: () => void }) {
  return (
    <div className="mb-5 flex items-center justify-between">
      <div>
        <h1 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Mail size={22} className="text-amber-600" /> E-mail
        </h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Leia sua caixa de entrada e escolha mensagens para virar tarefa com IA
        </p>
      </div>
      {onCompose && (
        <button className="btn-primary text-sm flex items-center gap-1.5" onClick={onCompose}>
          <Send size={14} /> Nova mensagem
        </button>
      )}
    </div>
  );
}
