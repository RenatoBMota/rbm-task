import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import type { Deal, DealStage } from "@/lib/types";

const EMPTY_DEALS: Deal[] = [];

export function useDeals(workspaceId: number | null) {
  const qc = useQueryClient();

  const { data: deals = EMPTY_DEALS, isLoading } = useQuery<Deal[]>({
    queryKey: ["crm-deals", workspaceId],
    queryFn: () => api.get("/crm/deals", { params: { workspace_id: workspaceId } }).then((r) => r.data),
    enabled: !!workspaceId,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["crm-deals", workspaceId] });

  const createDeal = useMutation({
    mutationFn: (data: { contact_id: number; title: string; value?: number; expected_close_date?: string | null }) =>
      api.post("/crm/deals", { workspace_id: workspaceId, ...data }).then((r) => r.data as Deal),
    onSuccess: invalidate,
  });

  const updateDeal = useMutation({
    mutationFn: ({ id, ...data }: { id: number } & Partial<Pick<Deal, "title" | "value" | "expected_close_date" | "stage">>) =>
      api.put(`/crm/deals/${id}`, data).then((r) => r.data as Deal),
    onSuccess: invalidate,
  });

  const moveDeal = useMutation({
    mutationFn: ({ id, stage, position }: { id: number; stage: DealStage; position: number }) =>
      api.patch(`/crm/deals/${id}/move`, { stage, position }).then((r) => r.data as Deal),
    onSuccess: invalidate,
  });

  const deleteDeal = useMutation({
    mutationFn: (id: number) => api.delete(`/crm/deals/${id}`),
    onSuccess: invalidate,
  });

  return { deals, isLoading, createDeal, updateDeal, moveDeal, deleteDeal };
}
