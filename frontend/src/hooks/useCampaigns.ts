import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import type { Campaign, CampaignDetail } from "@/lib/types";

const EMPTY_CAMPAIGNS: Campaign[] = [];

export function useCampaigns(workspaceId: number | null) {
  const qc = useQueryClient();

  const { data: campaigns = EMPTY_CAMPAIGNS, isLoading } = useQuery<Campaign[]>({
    queryKey: ["crm-campaigns", workspaceId],
    queryFn: () => api.get("/crm/campaigns", { params: { workspace_id: workspaceId } }).then((r) => r.data),
    enabled: !!workspaceId,
    refetchInterval: 10000,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["crm-campaigns", workspaceId] });

  const createCampaign = useMutation({
    mutationFn: (data: {
      name: string;
      message_template: string;
      contact_ids: number[];
      rate_limit_seconds?: number;
      scheduled_at?: string | null;
    }) => api.post("/crm/campaigns", { workspace_id: workspaceId, ...data }).then((r) => r.data as Campaign),
    onSuccess: invalidate,
  });

  const cancelCampaign = useMutation({
    mutationFn: (id: number) => api.post(`/crm/campaigns/${id}/cancel`).then((r) => r.data as Campaign),
    onSuccess: invalidate,
  });

  const deleteCampaign = useMutation({
    mutationFn: (id: number) => api.delete(`/crm/campaigns/${id}`),
    onSuccess: invalidate,
  });

  return { campaigns, isLoading, createCampaign, cancelCampaign, deleteCampaign };
}

export function useCampaignDetail(campaignId: number | null) {
  return useQuery<CampaignDetail>({
    queryKey: ["crm-campaign-detail", campaignId],
    queryFn: () => api.get(`/crm/campaigns/${campaignId}`).then((r) => r.data),
    enabled: !!campaignId,
    refetchInterval: 5000,
  });
}
