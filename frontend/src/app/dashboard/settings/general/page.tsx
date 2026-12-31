"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Trash2, Shield, AlertTriangle } from "lucide-react";
import { clsx } from "clsx";
import api from "@/lib/api";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import type { WorkspaceMember, WorkspaceRole } from "@/lib/types";

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Membro",
};

function extractErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return msg || fallback;
}

export default function WorkspaceSettingsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { workspaces, currentWorkspace, currentWorkspaceId } = useWorkspaces();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("member");
  const [deleteTargetId, setDeleteTargetId] = useState<number | "">("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const { data: members = [] } = useQuery<WorkspaceMember[]>({
    queryKey: ["workspace-members", currentWorkspaceId],
    queryFn: () => api.get(`/workspaces/${currentWorkspaceId}/members`).then((r) => r.data),
    enabled: !!currentWorkspaceId,
  });

  const addMember = useMutation({
    mutationFn: () => api.post(`/workspaces/${currentWorkspaceId}/members`, { email, role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["workspace-members", currentWorkspaceId] });
      setEmail("");
    },
  });

  const changeRole = useMutation({
    mutationFn: ({ memberId, role }: { memberId: number; role: WorkspaceRole }) =>
      api.put(`/workspaces/${currentWorkspaceId}/members/${memberId}`, { role }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workspace-members", currentWorkspaceId] }),
  });

  const removeMember = useMutation({
    mutationFn: (memberId: number) =>
      api.delete(`/workspaces/${currentWorkspaceId}/members/${memberId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workspace-members", currentWorkspaceId] }),
  });

  const deleteWorkspace = useMutation({
    mutationFn: (id: number) => api.delete(`/workspaces/${id}`),
    onSuccess: (_data, deletedId) => {
      setShowDeleteConfirm(false);
      setDeleteTargetId("");
      qc.invalidateQueries({ queryKey: ["workspaces"] });
      if (deletedId === currentWorkspaceId) router.replace("/dashboard");
    },
  });

  const canManage = currentWorkspace?.my_role === "owner" || currentWorkspace?.my_role === "admin";
  const isOwner = currentWorkspace?.my_role === "owner";
  const otherOwnedWorkspaces = workspaces.filter((w) => w.my_role === "owner" && w.id !== currentWorkspaceId);
  const deleteTarget = otherOwnedWorkspaces.find((w) => w.id === deleteTargetId) || null;

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{currentWorkspace?.name}</h2>
        <p className="text-slate-500 mt-1 text-sm">Membros e permissões desta área de trabalho.</p>
      </div>

      {canManage && (
        <div className="card p-6 mb-6">
          <h2 className="font-semibold mb-4 flex items-center gap-2">
            <UserPlus size={16} /> Convidar membro
          </h2>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="E-mail do usuário já cadastrado"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select
              className="input w-40"
              value={role}
              onChange={(e) => setRole(e.target.value as WorkspaceRole)}
            >
              <option value="member">Membro</option>
              <option value="admin">Admin</option>
            </select>
            <button
              className="btn-primary"
              disabled={!email.trim() || addMember.isPending}
              onClick={() => addMember.mutate()}
            >
              Adicionar
            </button>
          </div>
          {addMember.isError && (
            <p className="text-sm text-red-600 mt-2">Usuário não encontrado (precisa já ter uma conta no TASK R PRO).</p>
          )}
        </div>
      )}

      <div className="card p-6">
        <h2 className="font-semibold mb-4">Membros ({members.length})</h2>
        <div className="space-y-2">
          {members.map((m) => (
            <div key={m.id} className="flex items-center gap-3 py-2 border-b border-surface-100 dark:border-slate-800 last:border-0">
              <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-sm font-semibold flex-shrink-0">
                {m.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{m.full_name}</p>
                <p className="text-xs text-slate-400 truncate">{m.email}</p>
              </div>
              {canManage && m.role !== "owner" ? (
                <select
                  className="input w-32 text-sm py-1"
                  value={m.role}
                  onChange={(e) => changeRole.mutate({ memberId: m.id, role: e.target.value as WorkspaceRole })}
                >
                  <option value="member">Membro</option>
                  <option value="admin">Admin</option>
                </select>
              ) : (
                <span
                  className={clsx(
                    "text-xs font-medium px-2 py-1 rounded-full flex items-center gap-1",
                    m.role === "owner" ? "bg-primary-100 text-primary-700" : "bg-surface-100 dark:bg-surface-800 text-slate-600 dark:text-slate-400"
                  )}
                >
                  <Shield size={12} /> {ROLE_LABELS[m.role]}
                </span>
              )}
              {canManage && m.role !== "owner" && (
                <button
                  onClick={() => removeMember.mutate(m.id)}
                  className="text-slate-300 hover:text-red-500 p-1"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {isOwner && (
        <div className="card p-6 mt-6 border-red-200 dark:border-red-900/40">
          <h2 className="font-semibold mb-1 flex items-center gap-2 text-red-600 dark:text-red-400">
            <AlertTriangle size={16} /> Zona de perigo
          </h2>
          <p className="text-sm text-slate-500 mb-4">
            Exclui uma área de trabalho (de outra que não a atual) e tudo dentro dela — projetos, tarefas, quadros, e
            outros dados. Essa ação não pode ser desfeita.
          </p>
          {otherOwnedWorkspaces.length === 0 ? (
            <p className="text-xs text-slate-400">
              Você só tem esta área de trabalho — crie outra para poder excluir alguma.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="input w-56 text-sm"
                value={deleteTargetId}
                onChange={(e) => setDeleteTargetId(e.target.value ? Number(e.target.value) : "")}
              >
                <option value="">Escolha uma área de trabalho</option>
                {otherOwnedWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <button
                className="text-red-600 hover:text-red-700 text-sm font-medium flex items-center gap-1.5 disabled:opacity-40 disabled:hover:text-red-600"
                disabled={!deleteTargetId}
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={15} /> Excluir
              </button>
            </div>
          )}
        </div>
      )}

      {showDeleteConfirm && deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card p-5 max-w-sm w-full">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">Excluir área de trabalho</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Isso vai apagar <strong>{deleteTarget.name}</strong> e tudo dentro dela, permanentemente. Tem certeza?
            </p>
            {deleteWorkspace.isError && (
              <p className="text-sm text-red-600 mt-2">
                {extractErrorMessage(deleteWorkspace.error, "Não foi possível excluir. Tente novamente.")}
              </p>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button
                className="btn-secondary text-sm"
                disabled={deleteWorkspace.isPending}
                onClick={() => setShowDeleteConfirm(false)}
              >
                Cancelar
              </button>
              <button
                className="bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-60"
                disabled={deleteWorkspace.isPending}
                onClick={() => deleteWorkspace.mutate(deleteTarget.id)}
              >
                {deleteWorkspace.isPending ? "Excluindo..." : "Excluir definitivamente"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
