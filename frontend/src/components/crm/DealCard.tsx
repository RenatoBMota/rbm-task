"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { clsx } from "clsx";
import { Building2 } from "lucide-react";
import type { Deal } from "@/lib/types";

export function DealCard({
  deal,
  contactName,
  onClick,
}: {
  deal: Deal;
  contactName: string;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: deal.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onClick}
      className={clsx(
        "card p-3 cursor-pointer hover:shadow-md transition-shadow",
        deal.stage === "won" && "border-l-4 border-l-emerald-500",
        deal.stage === "lost" && "border-l-4 border-l-red-400 opacity-70"
      )}
    >
      <p className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-snug">{deal.title}</p>
      <p className="text-xs text-slate-500 flex items-center gap-1 mt-1.5">
        <Building2 size={12} /> {contactName}
      </p>
      <div className="flex items-center justify-between mt-2">
        <span className="text-xs font-semibold text-primary-600">
          R$ {deal.value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
        </span>
        {deal.expected_close_date && (
          <span className="text-xs text-slate-400">
            {new Date(deal.expected_close_date).toLocaleDateString("pt-BR")}
          </span>
        )}
      </div>
    </div>
  );
}
