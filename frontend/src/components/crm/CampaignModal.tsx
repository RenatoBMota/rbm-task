"use client";

import { useState } from "react";
import { useCampaigns } from "@/hooks/useCampaigns";
import { MIN_CAMPAIGN_RATE_LIMIT_SECONDS } from "@/lib/types";
import type { Contact } from "@/lib/types";

export function CampaignModal({
  workspaceId,
  contacts,
  onClose,
}: {
  workspaceId: number;
  contacts: Contact[];
  onClose: () => void;
}) {
  const { createCampaign } = useCampaigns(workspaceId);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [rateLimit, setRateLimit] = useState(20);
  const [scheduleAt, setScheduleAt] = useState("");

  const eligible = contacts.filter((c) => !c.opted_out && (c.phone || c.whatsapp_jid));
  const toggle = (id: number) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  const toggleAll = () => {
    setSelected(selected.size === eligible.length ? new Set() : new Set(eligible.map((c) => c.id)));
  };

  const canSave = name.trim() && template.trim() && selected.size > 0 && rateLimit >= MIN_CAMPAIGN_RATE_LIMIT_SECONDS;

  const save = () => {
    if (!canSave) return;
    createCampaign.mutate(
      {
        name: name.trim(),
        message_template: template.trim(),
        contact_ids: Array.from(selected),
        rate_limit_seconds: rateLimit,
        scheduled_at: scheduleAt ? new Date(scheduleAt).toISOString() : null,
      },
      { onSuccess: onClose }
    );
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-16 px-4 overflow-y-auto" onClick={onClose}>
      <div
        className="bg-white dark:bg-surface-900 w-full max-w-lg rounded-xl shadow-xl border border-surface-200 dark:border-slate-700 p-5 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-semibold mb-4">Nova campanha de disparo</h2>
        <div className="space-y-3">
          <input
            autoFocus
            className="input w-full"
            placeholder="Nome da campanha"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <textarea
            className="input w-full min-h-[90px]"
            placeholder="Mensagem. Use {{nome}}, {{empresa}} ou {{email}} para personalizar."
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          />

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-sm text-slate-500">Destinatários ({selected.size} selecionado(s))</span>
              <button type="button" onClick={toggleAll} className="text-xs text-primary-600 hover:underline">
                {selected.size === eligible.length ? "Limpar seleção" : "Selecionar todos"}
              </button>
            </div>
            <div className="border border-surface-200 dark:border-slate-700 rounded-lg max-h-48 overflow-y-auto divide-y divide-surface-100 dark:divide-slate-800">
              {eligible.length === 0 && (
                <p className="text-sm text-slate-400 p-3">
                  Nenhum contato com telefone disponível (contatos sem opt-out).
                </p>
              )}
              {eligible.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-surface-50 dark:hover:bg-slate-800"
                >
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                  <span className="flex-1">{c.full_name}</span>
                  <span className="text-slate-400 text-xs">{c.phone}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 block mb-1">Intervalo entre envios (segundos)</label>
              <input
                type="number"
                min={MIN_CAMPAIGN_RATE_LIMIT_SECONDS}
                className="input w-full"
                value={rateLimit}
                onChange={(e) => setRateLimit(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="text-xs text-slate-500 block mb-1">Agendar para (opcional)</label>
              <input
                type="datetime-local"
                className="input w-full"
                value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Mínimo de {MIN_CAMPAIGN_RATE_LIMIT_SECONDS}s entre mensagens para reduzir o risco de bloqueio do número.
            Sem data, o envio começa assim que possível, um por vez.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 mt-5">
          <button onClick={onClose} className="btn-secondary">
            Cancelar
          </button>
          <button onClick={save} disabled={!canSave || createCampaign.isPending} className="btn-primary">
            Criar campanha
          </button>
        </div>
      </div>
    </div>
  );
}
