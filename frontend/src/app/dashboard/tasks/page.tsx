"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, CheckCircle2, Circle, Trash2, X } from "lucide-react";
import api from "@/lib/api";
import { clsx } from "clsx";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import { QuickAddTaskModal } from "@/components/tasks/QuickAddTaskModal";
import { TaskDetailModal } from "@/components/tasks/TaskDetailModal";
import type { Project } from "@/lib/types";

interface Task {
  id: number;
  title: string;
  description: string | null;
  priority: "P1" | "P2" | "P3" | "P4";
  status: string;
  due_date: string | null;
  start_date: string | null;
  is_completed: boolean;
  project_id: number | null;
}

const EMPTY_PROJECTS: Project[] = [];
const EMPTY_TASKS: Task[] = [];
const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
// High enough that a single workspace's pending or completed tasks never get
// silently truncated — this list shows everything matching the filters, not
// just the first page of them.
const LIST_LIMIT = 2000;

const priorityColors: Record<string, string> = {
  P1: "bg-red-100 text-red-700 border-red-200",
  P2: "bg-orange-100 text-orange-700 border-orange-200",
  P3: "bg-blue-100 text-blue-700 border-blue-200",
  P4: "bg-slate-100 text-slate-600 dark:text-slate-400 border-slate-200",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR");
}

type QuickFilter = "atrasadas" | "hoje" | "amanha";

const QUICK_FILTERS: { key: QuickFilter; label: string }[] = [
  { key: "atrasadas", label: "Atrasado" },
  { key: "hoje", label: "Hoje" },
  { key: "amanha", label: "Amanhã" },
];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function quickFilterRange(filter: QuickFilter): { after?: string; before?: string } {
  const today = startOfDay(new Date());
  if (filter === "atrasadas") {
    return { before: new Date(today.getTime() - 1).toISOString() };
  }
  const offset = filter === "hoje" ? 0 : 1;
  const start = new Date(today);
  start.setDate(start.getDate() + offset);
  const end = new Date(start.getTime() + 86400000 - 1);
  return { after: start.toISOString(), before: end.toISOString() };
}

export default function TasksPage() {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [priorityFilter, setPriorityFilter] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter | null>("hoje");
  const { currentWorkspaceId } = useWorkspaces();

  const hasCustomRange = !!dueFrom || !!dueTo;
  const hasFilters = !!priorityFilter || hasCustomRange;

  function selectQuickFilter(filter: QuickFilter) {
    setQuickFilter(filter);
    setDueFrom("");
    setDueTo("");
  }

  function updateCustomRange(next: { from?: string; to?: string }) {
    setQuickFilter(null);
    if (next.from !== undefined) setDueFrom(next.from);
    if (next.to !== undefined) setDueTo(next.to);
  }

  const { data: projects = EMPTY_PROJECTS } = useQuery<Project[]>({
    queryKey: ["projects", currentWorkspaceId],
    queryFn: () => api.get("/projects", { params: { workspace_id: currentWorkspaceId } }).then((r) => r.data),
    enabled: !!currentWorkspaceId,
  });

  const activeRange = quickFilter
    ? quickFilterRange(quickFilter)
    : {
        after: dueFrom ? new Date(`${dueFrom}T00:00:00`).toISOString() : undefined,
        before: dueTo ? new Date(`${dueTo}T23:59:59`).toISOString() : undefined,
      };

  const byPriority = (tasks: Task[]) =>
    priorityFilter ? tasks.filter((t) => t.priority === priorityFilter) : tasks;

  const { data: rawPending = EMPTY_TASKS, isLoading: pendingLoading } = useQuery<Task[]>({
    queryKey: ["tasks", "pending", currentWorkspaceId, quickFilter, dueFrom, dueTo],
    queryFn: () => {
      // "Hoje"/"Atrasado" hit the same endpoints the Dashboard's cards use
      // (rather than a plain date-range filter) so both screens agree on
      // what's "today" - including a task that started earlier but isn't
      // overdue yet - and a task is never double-counted as both.
      if (quickFilter === "hoje") {
        return api.get("/tasks/today", { params: { workspace_id: currentWorkspaceId } }).then((r) => r.data);
      }
      if (quickFilter === "atrasadas") {
        return api.get("/tasks/overdue", { params: { workspace_id: currentWorkspaceId } }).then((r) => r.data);
      }
      return api
        .get("/tasks", {
          params: {
            workspace_id: currentWorkspaceId,
            is_completed: false,
            ref_after: activeRange.after,
            ref_before: activeRange.before,
            limit: LIST_LIMIT,
          },
        })
        .then((r) => r.data);
    },
    enabled: !!currentWorkspaceId,
  });

  const { data: rawCompleted = EMPTY_TASKS, isLoading: completedLoading } = useQuery<Task[]>({
    queryKey: ["tasks", "completed", currentWorkspaceId, quickFilter, dueFrom, dueTo],
    queryFn: () =>
      api
        .get("/tasks", {
          params: {
            workspace_id: currentWorkspaceId,
            is_completed: true,
            ref_after: activeRange.after,
            ref_before: activeRange.before,
            limit: LIST_LIMIT,
          },
        })
        .then((r) => r.data),
    enabled: !!currentWorkspaceId,
  });

  const pending = byPriority(rawPending);
  const completed = byPriority(rawCompleted);
  const isLoading = pendingLoading || completedLoading;

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_completed }: { id: number; is_completed: boolean }) =>
      api.put(`/tasks/${id}`, { is_completed }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/tasks/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Tarefas</h1>
        <button className="btn-primary flex items-center gap-2" onClick={() => setShowModal(true)}>
          <Plus size={18} /> Nova Tarefa
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {QUICK_FILTERS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => selectQuickFilter(key)}
            className={clsx(
              "px-3 py-1.5 rounded-full text-sm font-medium border transition-colors",
              quickFilter === key
                ? key === "atrasadas"
                  ? "bg-red-600 border-red-600 text-white"
                  : "bg-primary-600 border-primary-600 text-white"
                : "border-surface-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-primary-300"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <select
          className="input py-1.5 text-sm w-36"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
        >
          <option value="">Toda prioridade</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          type="date"
          className="input py-1.5 text-sm"
          value={dueFrom}
          onChange={(e) => updateCustomRange({ from: e.target.value })}
          title="Data de início (ou prazo, se não tiver início)"
        />
        <span className="text-slate-400 text-sm">até</span>
        <input
          type="date"
          className="input py-1.5 text-sm"
          value={dueTo}
          onChange={(e) => updateCustomRange({ to: e.target.value })}
          title="Data final"
        />
        {hasFilters && (
          <button
            className="text-slate-400 hover:text-red-500 text-xs font-medium flex items-center gap-1"
            onClick={() => {
              setPriorityFilter("");
              setDueFrom("");
              setDueTo("");
              setQuickFilter("hoje");
            }}
          >
            <X size={13} /> Limpar filtros
          </button>
        )}
      </div>

      {showModal && (
        <QuickAddTaskModal
          projects={projects}
          workspaceId={currentWorkspaceId}
          onClose={() => {
            setShowModal(false);
            qc.invalidateQueries({ queryKey: ["tasks"] });
          }}
        />
      )}

      {isLoading ? (
        <p className="text-slate-400">Carregando...</p>
      ) : pending.length === 0 && completed.length === 0 ? (
        <p className="text-slate-400 text-sm">
          {quickFilter === "atrasadas"
            ? "Nenhuma tarefa atrasada. 🎉"
            : "Nenhuma tarefa encontrada para esses filtros."}
        </p>
      ) : (
        <div className="space-y-6">
          {pending.length > 0 && (
            <TaskGroup
              title={`Pendentes (${pending.length})`}
              tasks={pending}
              overdue={quickFilter === "atrasadas"}
              onToggle={(id) => toggleMutation.mutate({ id, is_completed: true })}
              onDelete={(id) => deleteMutation.mutate(id)}
              onSelect={setSelectedTaskId}
            />
          )}
          {completed.length > 0 && (
            <TaskGroup
              title={`Concluídas (${completed.length})`}
              tasks={completed}
              onToggle={(id) => toggleMutation.mutate({ id, is_completed: false })}
              onDelete={(id) => deleteMutation.mutate(id)}
              onSelect={setSelectedTaskId}
              dimmed
            />
          )}
        </div>
      )}

      {selectedTaskId && (
        <TaskDetailModal taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} />
      )}
    </div>
  );
}

function TaskGroup({
  title,
  tasks,
  onToggle,
  onDelete,
  onSelect,
  dimmed,
  overdue,
}: {
  title: string;
  tasks: Task[];
  onToggle: (id: number) => void;
  onDelete: (id: number) => void;
  onSelect: (id: number) => void;
  dimmed?: boolean;
  overdue?: boolean;
}) {
  return (
    <div>
      <h2
        className={clsx(
          "text-xs font-semibold uppercase tracking-wide mb-2",
          overdue ? "text-red-500" : dimmed ? "text-slate-400" : "text-slate-500 dark:text-slate-400"
        )}
      >
        {title}
      </h2>
      <div className="space-y-2">
        {tasks.map((t) => (
          <div
            key={t.id}
            onClick={() => onSelect(t.id)}
            className={clsx(
              "card flex items-center gap-3 px-4 py-3 transition-all cursor-pointer hover:border-primary-200",
              dimmed && "opacity-60"
            )}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggle(t.id);
              }}
              className="text-slate-400 hover:text-primary-600 transition-colors flex-shrink-0"
            >
              {t.is_completed ? (
                <CheckCircle2 size={20} className="text-green-500" />
              ) : (
                <Circle size={20} />
              )}
            </button>
            <span
              className={clsx(
                "text-xs font-medium px-2 py-0.5 rounded-full border",
                priorityColors[t.priority]
              )}
            >
              {t.priority}
            </span>
            <span className={clsx("flex-1 text-sm", t.is_completed && "line-through text-slate-400")}>
              {t.title}
            </span>
            {t.project_id === null && (
              <span className="text-xs font-normal px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 flex-shrink-0">
                📅 Agenda diária
              </span>
            )}
            {(t.start_date || t.due_date) && (
              <span className="text-xs text-slate-400 whitespace-nowrap">
                {t.start_date && <>▶ {formatDate(t.start_date)}</>}
                {t.start_date && t.due_date && " · "}
                {t.due_date && <>⚑ {formatDate(t.due_date)}</>}
              </span>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(t.id);
              }}
              className="text-slate-300 hover:text-red-500 transition-colors p-1"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
