"use client";

import { useEffect, useMemo, useState } from "react";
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
import { Plus, Users, Building2, Mail, Phone, Megaphone, X } from "lucide-react";
import { clsx } from "clsx";
import { useWorkspaces } from "@/hooks/useWorkspaces";
import { useContacts } from "@/hooks/useContacts";
import { useDeals } from "@/hooks/useDeals";
import { useCampaigns } from "@/hooks/useCampaigns";
import { DEAL_STAGES, CAMPAIGN_STATUS_LABELS } from "@/lib/types";
import type { Contact, Deal, DealStage, Campaign } from "@/lib/types";
import { DealColumn } from "@/components/crm/DealColumn";
import { DealCard } from "@/components/crm/DealCard";
import { ContactModal } from "@/components/crm/ContactModal";
import { DealModal } from "@/components/crm/DealModal";
import { CampaignModal } from "@/components/crm/CampaignModal";
import { CampaignDetailModal } from "@/components/crm/CampaignDetailModal";
import { CrmRecapPanel } from "@/components/crm/CrmRecapPanel";

const CAMPAIGN_STATUS_BADGE: Record<Campaign["status"], string> = {
  scheduled: "bg-blue-50 text-blue-600",
  sending: "bg-amber-50 text-amber-600",
  completed: "bg-emerald-50 text-emerald-600",
  cancelled: "bg-slate-100 text-slate-500",
};

function groupByStage(deals: Deal[]): Record<DealStage, Deal[]> {
  const grouped = Object.fromEntries(DEAL_STAGES.map((s) => [s.value, [] as Deal[]])) as Record<
    DealStage,
    Deal[]
  >;
  for (const deal of deals) {
    grouped[deal.stage]?.push(deal);
  }
  for (const stage of Object.keys(grouped) as DealStage[]) {
    grouped[stage].sort((a, b) => a.position - b.position);
  }
  return grouped;
}

type Tab = "pipeline" | "contacts" | "campaigns" | "report";

export default function CrmPage() {
  const { currentWorkspaceId } = useWorkspaces();
  const [tab, setTab] = useState<Tab>("pipeline");

  const { contacts } = useContacts(currentWorkspaceId);
  const { deals, moveDeal } = useDeals(currentWorkspaceId);
  const { campaigns, cancelCampaign, deleteCampaign } = useCampaigns(currentWorkspaceId);

  const contactsById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const [columns, setColumns] = useState<Record<DealStage, Deal[]>>(groupByStage([]));
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [addDealStage, setAddDealStage] = useState<DealStage | null>(null);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [addingCampaign, setAddingCampaign] = useState(false);
  const [viewingCampaignId, setViewingCampaignId] = useState<number | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    setColumns(groupByStage(deals));
  }, [deals]);

  const findColumnOf = (id: number | string): DealStage | undefined =>
    (Object.keys(columns) as DealStage[]).find((stage) => columns[stage].some((d) => d.id === id));

  const collisionDetection: CollisionDetection = (args) => {
    const pointerCollisions = pointerWithin(args);
    return pointerCollisions.length > 0 ? pointerCollisions : rectIntersection(args);
  };

  const handleDragStart = (event: DragStartEvent) => {
    const deal = deals.find((d) => d.id === event.active.id);
    setActiveDeal(deal ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDeal(null);
    if (!over) return;

    const activeId = active.id as number;
    const sourceStage = findColumnOf(activeId);
    if (!sourceStage) return;

    const isOverColumn = DEAL_STAGES.some((s) => s.value === over.id);
    const targetStage = isOverColumn ? (over.id as DealStage) : findColumnOf(over.id as number);
    if (!targetStage) return;

    const sourceItems = [...columns[sourceStage]];
    const activeIndex = sourceItems.findIndex((d) => d.id === activeId);
    const [movedDeal] = sourceItems.splice(activeIndex, 1);

    const targetItems = sourceStage === targetStage ? sourceItems : [...columns[targetStage]];
    const overIndex = isOverColumn ? targetItems.length : targetItems.findIndex((d) => d.id === over.id);
    const insertIndex = overIndex === -1 ? targetItems.length : overIndex;
    targetItems.splice(insertIndex, 0, { ...movedDeal, stage: targetStage });

    setColumns((prev) => ({
      ...prev,
      [sourceStage]: sourceStage === targetStage ? targetItems : sourceItems,
      [targetStage]: targetItems,
    }));

    moveDeal.mutate({ id: activeId, stage: targetStage, position: insertIndex });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">CRM</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab("pipeline")}
            className={clsx(
              "px-3 py-1.5 rounded-lg text-sm font-medium",
              tab === "pipeline" ? "bg-primary-600 text-white" : "text-slate-500 hover:bg-surface-100"
            )}
          >
            Funil
          </button>
          <button
            onClick={() => setTab("contacts")}
            className={clsx(
              "px-3 py-1.5 rounded-lg text-sm font-medium",
              tab === "contacts" ? "bg-primary-600 text-white" : "text-slate-500 hover:bg-surface-100"
            )}
          >
            Contatos
          </button>
          <button
            onClick={() => setTab("campaigns")}
            className={clsx(
              "px-3 py-1.5 rounded-lg text-sm font-medium",
              tab === "campaigns" ? "bg-primary-600 text-white" : "text-slate-500 hover:bg-surface-100"
            )}
          >
            Campanhas
          </button>
          <button
            onClick={() => setTab("report")}
            className={clsx(
              "px-3 py-1.5 rounded-lg text-sm font-medium",
              tab === "report" ? "bg-primary-600 text-white" : "text-slate-500 hover:bg-surface-100"
            )}
          >
            Relatório
          </button>
        </div>
      </div>

      {tab === "pipeline" ? (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="flex gap-4 overflow-x-auto pb-4">
            {DEAL_STAGES.map(({ value, label }) => (
              <DealColumn
                key={value}
                stage={value}
                label={label}
                deals={columns[value]}
                contactsById={contactsById}
                onCardClick={(id) => setEditingDeal(deals.find((d) => d.id === id) ?? null)}
                onAddClick={() => setAddDealStage(value)}
              />
            ))}
          </div>
          <DragOverlay>
            {activeDeal && (
              <DealCard
                deal={activeDeal}
                contactName={contactsById.get(activeDeal.contact_id)?.full_name ?? "?"}
                onClick={() => {}}
              />
            )}
          </DragOverlay>
        </DndContext>
      ) : tab === "report" ? (
        currentWorkspaceId && <CrmRecapPanel workspaceId={currentWorkspaceId} />
      ) : tab === "campaigns" ? (
        <div className="card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">Campanhas ({campaigns.length})</h2>
            <button className="btn-primary flex items-center gap-2" onClick={() => setAddingCampaign(true)}>
              <Plus size={16} /> Nova campanha
            </button>
          </div>
          {campaigns.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <Megaphone size={40} className="mx-auto mb-3 opacity-30" />
              <p>Nenhuma campanha ainda.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center gap-4 py-3 px-2 border-b border-surface-100 dark:border-slate-800 last:border-0"
                >
                  <div
                    className="flex-1 min-w-0 cursor-pointer"
                    onClick={() => setViewingCampaignId(c.id)}
                  >
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{c.name}</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {c.sent_count}/{c.total_count} enviada(s)
                      {c.failed_count > 0 && ` · ${c.failed_count} falha(s)`}
                    </p>
                  </div>
                  <span className={clsx("text-xs px-2 py-0.5 rounded-full flex-shrink-0", CAMPAIGN_STATUS_BADGE[c.status])}>
                    {CAMPAIGN_STATUS_LABELS[c.status]}
                  </span>
                  {(c.status === "scheduled" || c.status === "sending") && (
                    <button
                      title="Cancelar campanha"
                      onClick={() => cancelCampaign.mutate(c.id)}
                      className="text-slate-300 hover:text-red-500 p-1"
                    >
                      <X size={16} />
                    </button>
                  )}
                  {(c.status === "completed" || c.status === "cancelled") && (
                    <button
                      title="Excluir campanha"
                      onClick={() => deleteCampaign.mutate(c.id)}
                      className="text-xs text-slate-400 hover:text-red-500"
                    >
                      Excluir
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">Contatos ({contacts.length})</h2>
            <button className="btn-primary flex items-center gap-2" onClick={() => setAddingContact(true)}>
              <Plus size={16} /> Novo contato
            </button>
          </div>
          {contacts.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <Users size={40} className="mx-auto mb-3 opacity-30" />
              <p>Nenhum contato ainda.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {contacts.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setEditingContact(c)}
                  className="flex items-center gap-4 py-3 px-2 border-b border-surface-100 dark:border-slate-800 last:border-0 cursor-pointer hover:bg-surface-50 hover:dark:bg-surface-800 rounded-lg"
                >
                  <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-sm font-semibold flex-shrink-0">
                    {c.full_name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{c.full_name}</p>
                    <div className="flex items-center gap-3 text-xs text-slate-400 mt-0.5">
                      {c.company && (
                        <span className="flex items-center gap-1">
                          <Building2 size={11} /> {c.company}
                        </span>
                      )}
                      {c.phone && (
                        <span className="flex items-center gap-1">
                          <Phone size={11} /> {c.phone}
                        </span>
                      )}
                      {c.email && (
                        <span className="flex items-center gap-1">
                          <Mail size={11} /> {c.email}
                        </span>
                      )}
                    </div>
                  </div>
                  {c.source === "whatsapp" && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 flex-shrink-0">
                      WhatsApp
                    </span>
                  )}
                  {c.opted_out && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 flex-shrink-0">
                      Opt-out
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {addingContact && currentWorkspaceId && (
        <ContactModal workspaceId={currentWorkspaceId} contact={null} onClose={() => setAddingContact(false)} />
      )}
      {editingContact && currentWorkspaceId && (
        <ContactModal workspaceId={currentWorkspaceId} contact={editingContact} onClose={() => setEditingContact(null)} />
      )}
      {addDealStage && currentWorkspaceId && (
        <DealModal
          workspaceId={currentWorkspaceId}
          deal={null}
          contacts={contacts}
          defaultStage={addDealStage}
          onClose={() => setAddDealStage(null)}
        />
      )}
      {editingDeal && currentWorkspaceId && (
        <DealModal
          workspaceId={currentWorkspaceId}
          deal={editingDeal}
          contacts={contacts}
          onClose={() => setEditingDeal(null)}
        />
      )}
      {addingCampaign && currentWorkspaceId && (
        <CampaignModal workspaceId={currentWorkspaceId} contacts={contacts} onClose={() => setAddingCampaign(false)} />
      )}
      {viewingCampaignId && (
        <CampaignDetailModal
          campaignId={viewingCampaignId}
          contacts={contacts}
          onClose={() => setViewingCampaignId(null)}
        />
      )}
    </div>
  );
}
