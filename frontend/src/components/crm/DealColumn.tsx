"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus } from "lucide-react";
import { clsx } from "clsx";
import { DealCard } from "./DealCard";
import type { Contact, Deal, DealStage } from "@/lib/types";

export function DealColumn({
  stage,
  label,
  deals,
  contactsById,
  onCardClick,
  onAddClick,
}: {
  stage: DealStage;
  label: string;
  deals: Deal[];
  contactsById: Map<number, Contact>;
  onCardClick: (dealId: number) => void;
  onAddClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const totalValue = deals.reduce((sum, d) => sum + d.value, 0);

  return (
    <div ref={setNodeRef} className="flex flex-col w-72 flex-shrink-0">
      <div className="flex items-center justify-between mb-1 px-1">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</h3>
        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-surface-100 text-slate-500">
          {deals.length}
        </span>
      </div>
      <p className="text-xs text-slate-400 px-1 mb-3">
        R$ {totalValue.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
      </p>
      <div
        className={clsx(
          "flex-1 space-y-2 min-h-[120px] rounded-lg p-2 transition-colors",
          isOver ? "bg-primary-50" : "bg-transparent"
        )}
      >
        <SortableContext items={deals.map((d) => d.id)} strategy={verticalListSortingStrategy}>
          {deals.map((deal) => (
            <DealCard
              key={deal.id}
              deal={deal}
              contactName={contactsById.get(deal.contact_id)?.full_name ?? "?"}
              onClick={() => onCardClick(deal.id)}
            />
          ))}
        </SortableContext>
      </div>
      <button
        onClick={onAddClick}
        className="mt-2 flex items-center gap-1.5 text-xs text-slate-400 hover:text-primary-600 hover:bg-surface-50 hover:dark:bg-surface-800 px-2 py-1.5 rounded-md w-full transition-colors"
      >
        <Plus size={14} /> Adicionar negócio
      </button>
    </div>
  );
}
