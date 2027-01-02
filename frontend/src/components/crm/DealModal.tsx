"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useDeals } from "@/hooks/useDeals";
import { DEAL_STAGES } from "@/lib/types";
import type { Contact, Deal, DealStage } from "@/lib/types";

export function DealModal({
  workspaceId,
  deal,
  contacts,
  defaultContactId,
  defaultStage,
  onClose,
}: {
  workspaceId: number;
  deal: Deal | null;
  contacts: Contact[];
  defaultContactId?: number | null;
  defaultStage?: DealStage;
  onClose: () => void;
}) {
  const { createDeal, updateDeal, deleteDeal } = useDeals(workspaceId);
  const [title, setTitle] = useState(deal?.title ?? "");
  const [contactId, setContactId] = useState<number | null>(
    deal?.contact_id ?? defaultContactId ?? contacts[0]?.id ?? null
  );
  const [value, setValue] = useState(deal?.value ?? 0);
  const [closeDate, setCloseDate] = useState(deal?.expected_close_date?.slice(0, 10) ?? "");
  const [stage, setStage] = useState<DealStage>(deal?.stage ?? defaultStage ?? "new");

  const save = () => {
    if (!title.trim() || !contactId) return;
    const expected_close_date = closeDate ? new Date(closeDate).toISOString() : null;
    if (deal) {
      updateDeal.mutate({ id: deal.id, title: title.trim(), value, expected_close_date, stage }, { onSuccess: onClose });
    } else {
      createDeal.mutate(
        { contact_id: contactId, title: title.trim(), value, expected_close_date },
        { onSuccess: onClose }
      );
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-24 px-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-surface-900 w-full max-w-md rounded-xl shadow-xl border border-surface-200 dark:border-slate-700 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-semibold mb-4">{deal ? "Editar negócio" : "Novo negócio"}</h2>
        <div className="space-y-3">
          <input
            autoFocus
            className="input w-full"
            placeholder="Título do negócio"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select
            className="input w-full"
            value={contactId ?? ""}
            onChange={(e) => setContactId(Number(e.target.value))}
            disabled={!!deal}
          >
            {contacts.length === 0 && <option value="">Cadastre um contato primeiro</option>}
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            step={0.01}
            className="input w-full"
            placeholder="Valor (R$)"
            value={value || ""}
            onChange={(e) => setValue(Number(e.target.value))}
          />
          <input
            type="date"
            className="input w-full"
            value={closeDate}
            onChange={(e) => setCloseDate(e.target.value)}
          />
          {deal && (
            <select className="input w-full" value={stage} onChange={(e) => setStage(e.target.value as DealStage)}>
              {DEAL_STAGES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center justify-between mt-5">
          {deal ? (
            <button
              onClick={() => deleteDeal.mutate(deal.id, { onSuccess: onClose })}
              className="text-red-500 hover:text-red-600 text-sm flex items-center gap-1.5"
            >
              <Trash2 size={14} /> Excluir
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn-secondary">
              Cancelar
            </button>
            <button
              onClick={save}
              disabled={!title.trim() || !contactId || createDeal.isPending || updateDeal.isPending}
              className="btn-primary"
            >
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
