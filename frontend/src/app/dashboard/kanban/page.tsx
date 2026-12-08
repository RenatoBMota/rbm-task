"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Plus, X } from "lucide-react";
import api from "@/lib/api";
import { TASK_STATUSES } from "@/lib/types";
import type { Task, TaskStatus, Project } from "@/lib/types";
import { KanbanColumn } from "@/components/kanban/KanbanColumn";
import { KanbanCard } from "@/components/kanban/KanbanCard";
import { TaskDetailModal } from "@/components/tasks/TaskDetailModal";
import { QuickAddTaskModal } from "@/components/tasks/QuickAddTaskModal";
import { useWorkspaces } from "@/hooks/useWorkspaces";

const EMPTY_PROJECTS: Project[] = [];
const EMPTY_TASKS: Task[] = [];

function groupByStatus(tasks: Task[]): Record<TaskStatus, Task[]> {
  const grouped = Object.fromEntries(TASK_STATUSES.map((s) => [s.value, [] as Task[]])) as Record<
    TaskStatus,
    Task[]
  >;
  for (const task of tasks) {
    grouped[task.status]?.push(task);
  }
  for (const status of Object.keys(grouped) as TaskStatus[]) {
    grouped[status].sort((a, b) => a.position - b.position);
  }
  return grouped;
}

const AGENDA = "agenda" as const;
type BoardSelection = number | typeof AGENDA | null;

export default function KanbanPage() {
  const qc = useQueryClient();
  const [projectId, setProjectId] = useState<BoardSelection>(null);
  const [columns, setColumns] = useState<Record<TaskStatus, Task[]>>(groupByStatus([]));
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [quickAddStatus, setQuickAddStatus] = useState<TaskStatus | null>(null);
  const [moveError, setMoveError] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const { currentWorkspaceId } = useWorkspaces();

  const { data: projects = EMPTY_PROJECTS, isSuccess: projectsLoaded } = useQuery<Project[]>({
    queryKey: ["projects", currentWorkspaceId],
    queryFn: () => api.get("/projects", { params: { workspace_id: currentWorkspaceId } }).then((r) => r.data),
    enabled: !!currentWorkspaceId,
  });

  useEffect(() => {
    setProjectId(null);
  }, [currentWorkspaceId]);

  useEffect(() => {
    if (projectId !== null || !projectsLoaded) return;
    setProjectId(projects.length > 0 ? projects[0].id : AGENDA);
  }, [projects, projectId, projectsLoaded]);

  const { data: tasks = EMPTY_TASKS } = useQuery<Task[]>({
    queryKey: ["tasks", "board", projectId, currentWorkspaceId],
    queryFn: () =>
      api
        .get("/tasks/board", {
          params: projectId === AGENDA ? { workspace_id: currentWorkspaceId } : { project_id: projectId },
        })
        .then((r) => r.data),
    enabled: projectId !== null && (projectId !== AGENDA || !!currentWorkspaceId),
  });

  useEffect(() => {
    setColumns(groupByStatus(tasks));
  }, [tasks]);

  const moveMutation = useMutation({
    mutationFn: ({ id, status, position }: { id: number; status: TaskStatus; position: number }) =>
      api.patch(`/tasks/${id}/move`, { status, position }),
    onSuccess: () => setMoveError(""),
    onError: (error: unknown) => {
      const msg = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMoveError(msg || "Não foi possível mover a tarefa.");
      // A failed move can refetch data that's structurally identical to what's already
      // cached, so React Query keeps the same reference and the sync effect never re-fires.
      // Revert the optimistic local state directly from the still-correct source data.
      setColumns(groupByStatus(tasks));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks", "board", projectId] }),
  });

  const findColumnOf = (id: number | string): TaskStatus | undefined => {
    return (Object.keys(columns) as TaskStatus[]).find((status) =>
      columns[status].some((t) => t.id === id)
    );
  };

  const handleDragStart = (event: DragStartEvent) => {
    const task = tasks.find((t) => t.id === event.active.id);
    setActiveTask(task ?? null);
  };

  // pointerWithin (containment) rather than closestCorners (corner-distance): a flex-stretched
  // empty column sitting next to a tall one has far-away corners, which closestCorners weighs
  // against it even when the pointer is literally inside its bounds. Falls back to
  // rectIntersection for the rare case the pointer briefly lands outside every droppable.
  const collisionDetection: CollisionDetection = (args) => {
    const pointerCollisions = pointerWithin(args);
    return pointerCollisions.length > 0 ? pointerCollisions : rectIntersection(args);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTask(null);
    if (!over) return;

    const activeId = active.id as number;
    const sourceStatus = findColumnOf(activeId);
    if (!sourceStatus) return;

    const isOverColumn = TASK_STATUSES.some((s) => s.value === over.id);
    const targetStatus = isOverColumn ? (over.id as TaskStatus) : findColumnOf(over.id as number);
    if (!targetStatus) return;

    const sourceItems = [...columns[sourceStatus]];
    const activeIndex = sourceItems.findIndex((t) => t.id === activeId);
    const [movedTask] = sourceItems.splice(activeIndex, 1);

    const targetItems = sourceStatus === targetStatus ? sourceItems : [...columns[targetStatus]];
    const overIndex = isOverColumn
      ? targetItems.length
      : targetItems.findIndex((t) => t.id === over.id);
    const insertIndex = overIndex === -1 ? targetItems.length : overIndex;
    targetItems.splice(insertIndex, 0, { ...movedTask, status: targetStatus });

    setColumns((prev) => ({
      ...prev,
      [sourceStatus]: sourceStatus === targetStatus ? targetItems : sourceItems,
      [targetStatus]: targetItems,
    }));

    moveMutation.mutate({ id: activeId, status: targetStatus, position: insertIndex });
  };

  const hasFilters = !!priorityFilter || !!dueFrom || !!dueTo;
  const passesFilter = (task: Task) => {
    if (priorityFilter && task.priority !== priorityFilter) return false;
    // Reference date: start date when the task has one (when work on it
    // begins), falling back to due date - same rule as "Hoje" and the
    // Tarefas page filters.
    const refDate = task.start_date || task.due_date;
    if (dueFrom && (!refDate || refDate < `${dueFrom}T00:00:00`)) return false;
    if (dueTo && (!refDate || refDate > `${dueTo}T23:59:59`)) return false;
    return true;
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Kanban</h1>
        <div className="flex items-center gap-3">
          <select
            className="input w-56"
            value={projectId ?? ""}
            onChange={(e) => setProjectId(e.target.value === AGENDA ? AGENDA : Number(e.target.value))}
          >
            {projectId === null && <option value="">Carregando...</option>}
            <option value={AGENDA}>📅 Agenda diária (sem projeto)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {projectId !== null && (
            <button
              className="btn-primary flex items-center gap-2"
              onClick={() => setQuickAddStatus("todo")}
            >
              <Plus size={18} /> Nova Tarefa
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <select
          className="input py-1.5 text-sm w-36"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
        >
          <option value="">Toda prioridade</option>
          <option value="P1">P1</option>
          <option value="P2">P2</option>
          <option value="P3">P3</option>
          <option value="P4">P4</option>
        </select>
        <input
          type="date"
          className="input py-1.5 text-sm"
          value={dueFrom}
          onChange={(e) => setDueFrom(e.target.value)}
          title="Data de início"
        />
        <span className="text-slate-400 text-sm">até</span>
        <input
          type="date"
          className="input py-1.5 text-sm"
          value={dueTo}
          onChange={(e) => setDueTo(e.target.value)}
          title="Data final"
        />
        {hasFilters && (
          <button
            className="text-slate-400 hover:text-red-500 text-xs font-medium flex items-center gap-1"
            onClick={() => {
              setPriorityFilter("");
              setDueFrom("");
              setDueTo("");
            }}
          >
            <X size={13} /> Limpar filtros
          </button>
        )}
      </div>

      {moveError && (
        <div className="mb-4 flex items-center justify-between text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">
          <span>{moveError}</span>
          <button onClick={() => setMoveError("")} className="text-red-400 hover:text-red-600 text-xs font-medium">
            Fechar
          </button>
        </div>
      )}

      {projectId === null ? (
        <p className="text-slate-400">Selecione um projeto ou a Agenda diária para usar o quadro Kanban.</p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="flex gap-4 overflow-x-auto pb-4">
            {TASK_STATUSES.map(({ value, label }) => (
              <KanbanColumn
                key={value}
                status={value}
                label={label}
                tasks={hasFilters ? columns[value].filter(passesFilter) : columns[value]}
                onCardClick={setSelectedTaskId}
                onAddClick={() => setQuickAddStatus(value)}
              />
            ))}
          </div>
          <DragOverlay>
            {activeTask && <KanbanCard task={activeTask} onClick={() => {}} />}
          </DragOverlay>
        </DndContext>
      )}

      {selectedTaskId && (
        <TaskDetailModal taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} />
      )}

      {quickAddStatus && (
        <QuickAddTaskModal
          projects={projects}
          defaultProjectId={typeof projectId === "number" ? projectId : null}
          defaultStatus={quickAddStatus}
          workspaceId={currentWorkspaceId}
          onClose={() => setQuickAddStatus(null)}
        />
      )}
    </div>
  );
}
