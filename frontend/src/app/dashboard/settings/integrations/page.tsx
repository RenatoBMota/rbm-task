"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Mail, ArrowRight, Clock } from "lucide-react";
import { clsx } from "clsx";
import api from "@/lib/api";
import type { WhatsAppStatus } from "@/lib/types";

const STATUS_LABEL: Record<WhatsAppStatus["status"], string> = {
  connected: "Conectado",
  connecting: "Conectando…",
  qr_pending: "Aguardando QR Code",
  disconnected: "Desconectado",
};

export default function IntegrationsPage() {
  const { data: status } = useQuery<WhatsAppStatus>({
    queryKey: ["whatsapp-status"],
    queryFn: () => api.get("/whatsapp/status").then((r) => r.data),
    refetchInterval: 10000,
  });

  const connected = status?.status === "connected";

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

      <div className="card p-5 flex items-center gap-4 opacity-70">
        <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
          <Mail size={22} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-800 dark:text-slate-100">E-mail (Locaweb)</p>
          <p className="text-sm text-slate-500">Leia sua caixa de entrada e transforme e-mails em tarefas, como no WhatsApp.</p>
        </div>
        <span className="text-xs font-medium px-2 py-1 rounded-full bg-surface-100 dark:bg-surface-800 text-slate-500 flex items-center gap-1 flex-shrink-0">
          <Clock size={12} /> Em breve
        </span>
      </div>
    </div>
  );
}
