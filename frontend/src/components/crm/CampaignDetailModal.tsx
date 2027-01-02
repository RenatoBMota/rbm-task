"use client";

import type { ElementType } from "react";
import { CheckCircle2, XCircle, Clock, SlashIcon } from "lucide-react";
import { useCampaignDetail } from "@/hooks/useCampaigns";
import { CAMPAIGN_STATUS_LABELS } from "@/lib/types";
import type { Contact, RecipientStatus } from "@/lib/types";

const STATUS_ICON: Record<RecipientStatus, ElementType> = {
  pending: Clock,
  sent: CheckCircle2,
  failed: XCircle,
  skipped: SlashIcon,
};

const STATUS_COLOR: Record<RecipientStatus, string> = {
  pending: "text-slate-400",
  sent: "text-emerald-500",
  failed: "text-red-500",
  skipped: "text-slate-300",
};

export function CampaignDetailModal({
  campaignId,
  contacts,
  onClose,
}: {
  campaignId: number;
  contacts: Contact[];
  onClose: () => void;
}) {
  const { data: campaign, isLoading } = useCampaignDetail(campaignId);
  const contactName = (id: number) => contacts.find((c) => c.id === id)?.full_name ?? `Contato #${id}`;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-16 px-4 overflow-y-auto" onClick={onClose}>
      <div
        className="bg-white dark:bg-surface-900 w-full max-w-lg rounded-xl shadow-xl border border-surface-200 dark:border-slate-700 p-5 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading || !campaign ? (
          <p className="text-sm text-slate-400">Carregando...</p>
        ) : (
          <>
            <div className="mb-3">
              <h2 className="font-semibold">{campaign.name}</h2>
              <p className="text-sm text-slate-500">{CAMPAIGN_STATUS_LABELS[campaign.status]}</p>
            </div>
            <div className="flex gap-3 text-sm mb-4">
              <span className="text-emerald-600">{campaign.sent_count} enviada(s)</span>
              <span className="text-red-500">{campaign.failed_count} falha(s)</span>
              <span className="text-slate-400">{campaign.pending_count} pendente(s)</span>
            </div>
            <div className="border border-surface-200 dark:border-slate-700 rounded-lg max-h-72 overflow-y-auto divide-y divide-surface-100 dark:divide-slate-800">
              {campaign.recipients.map((r) => {
                const Icon = STATUS_ICON[r.status];
                return (
                  <div key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <Icon size={14} className={STATUS_COLOR[r.status]} />
                    <span className="flex-1">{contactName(r.contact_id)}</span>
                    {r.error && <span className="text-xs text-red-400 max-w-[50%] truncate" title={r.error}>{r.error}</span>}
                  </div>
                );
              })}
            </div>
          </>
        )}
        <div className="flex items-center justify-end mt-5">
          <button onClick={onClose} className="btn-secondary">
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
