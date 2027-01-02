import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import type { Contact } from "@/lib/types";

const EMPTY_CONTACTS: Contact[] = [];

export function useContacts(workspaceId: number | null) {
  const qc = useQueryClient();

  const { data: contacts = EMPTY_CONTACTS, isLoading } = useQuery<Contact[]>({
    queryKey: ["crm-contacts", workspaceId],
    queryFn: () => api.get("/crm/contacts", { params: { workspace_id: workspaceId } }).then((r) => r.data),
    enabled: !!workspaceId,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["crm-contacts", workspaceId] });

  const createContact = useMutation({
    mutationFn: (data: { full_name: string; phone?: string; email?: string; company?: string; notes?: string }) =>
      api.post("/crm/contacts", { workspace_id: workspaceId, ...data }).then((r) => r.data as Contact),
    onSuccess: invalidate,
  });

  const updateContact = useMutation({
    mutationFn: ({ id, ...data }: { id: number } & Partial<Omit<Contact, "id" | "workspace_id">>) =>
      api.put(`/crm/contacts/${id}`, data).then((r) => r.data as Contact),
    onSuccess: invalidate,
  });

  const deleteContact = useMutation({
    mutationFn: (id: number) => api.delete(`/crm/contacts/${id}`),
    onSuccess: invalidate,
  });

  return { contacts, isLoading, createContact, updateContact, deleteContact };
}
