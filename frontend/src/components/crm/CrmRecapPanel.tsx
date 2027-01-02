"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trophy, XCircle, TrendingUp } from "lucide-react";
import { clsx } from "clsx";
import { format } from "date-fns";
import api from "@/lib/api";
import { StatTile } from "@/components/ui/StatTile";
import { DEAL_STAGES } from "@/lib/types";
import type { CrmRecap, RecapPeriod } from "@/lib/types";

const PERIOD_OPTIONS: { value: RecapPeriod; label: string }[] = [
  { value: "daily", label: "Diário" },
  { value: "weekly", label: "Semanal" },
  { value: "monthly", label: "Mensal" },
];

export function CrmRecapPanel({ workspaceId }: { workspaceId: number }) {
  const [period, setPeriod] = useState<RecapPeriod>("weekly");

  const { data: recap } = useQuery<CrmRecap>({
    queryKey: ["crm-recap", workspaceId, period],
    queryFn: () => api.get(`/reports/workspaces/${workspaceId}/crm-recap`, { params: { period } }).then((r) => r.data),
  });

  const maxStageValue = recap ? Math.max(1, ...recap.pipeline_by_stage.map((s) => s.value)) : 1;

  return (
    <div className="card">
      <div className="panel-header flex-wrap gap-2">
        <span className="font-semibold text-slate-900 dark:text-white">Relatório de CRM</span>
        <div className="flex rounded-lg border border-surface-200 dark:border-slate-700 overflow-hidden text-sm">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={clsx(
                "px-3 py-1.5",
                period === opt.value
                  ? "bg-primary-600 text-white"
                  : "text-slate-500 dark:text-slate-400 hover:bg-surface-50 dark:hover:bg-surface-800"
              )}
              onClick={() => setPeriod(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {!recap ? (
        <p className="text-slate-400 text-sm p-4">Carregando...</p>
      ) : (
        <div className="p-4">
          <p className="text-xs text-slate-400 mb-3">
            {format(new Date(recap.period_start), "dd/MM/yyyy HH:mm")} — {format(new Date(recap.period_end), "dd/MM/yyyy HH:mm")}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <StatTile label="Negócios criados" value={recap.deals_created} icon={Plus} tone="neutral" />
            <StatTile
              label="Ganhos"
              value={recap.deals_won}
              icon={Trophy}
              tone="good"
              delta={recap.won_delta}
              deltaLabel="vs período anterior"
            />
            <StatTile label="Perdidos" value={recap.deals_lost} icon={XCircle} tone={recap.deals_lost > 0 ? "warning" : "neutral"} />
            <StatTile label="Taxa de conversão" value={`${recap.conversion_rate}%`} icon={TrendingUp} tone="neutral" />
          </div>
          <p className="text-sm text-slate-500 mb-4">
            Valor ganho no período: <span className="font-semibold text-slate-800 dark:text-slate-100">
              R$ {recap.won_value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
            </span>
          </p>

          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Funil atual</h3>
          <div className="space-y-2">
            {recap.pipeline_by_stage.map((row) => {
              const label = DEAL_STAGES.find((s) => s.value === row.stage)?.label ?? row.stage;
              return (
                <div key={row.stage} className="flex items-center gap-3 text-sm">
                  <span className="w-28 text-slate-500 dark:text-slate-400 flex-shrink-0">{label}</span>
                  <div className="flex-1 h-2 bg-surface-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary-500 rounded-full"
                      style={{ width: `${(row.value / maxStageValue) * 100}%` }}
                    />
                  </div>
                  <span className="w-10 text-right text-slate-400 tabular-nums">{row.count}</span>
                  <span className="w-28 text-right text-slate-500 dark:text-slate-400 tabular-nums">
                    R$ {row.value.toLocaleString("pt-BR", { minimumFractionDigits: 0 })}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
