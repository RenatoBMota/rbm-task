"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useContacts } from "@/hooks/useContacts";
import type { Contact } from "@/lib/types";

export function ContactModal({
  workspaceId,
  contact,
  onClose,
}: {
  workspaceId: number;
  contact: Contact | null;
  onClose: () => void;
}) {
  const { createContact, updateContact, deleteContact } = useContacts(workspaceId);
  const [fullName, setFullName] = useState(contact?.full_name ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [company, setCompany] = useState(contact?.company ?? "");
  const [notes, setNotes] = useState(contact?.notes ?? "");
  const [optedOut, setOptedOut] = useState(contact?.opted_out ?? false);

  const save = () => {
    if (!fullName.trim()) return;
    const data = {
      full_name: fullName.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      company: company.trim() || undefined,
      notes: notes.trim() || undefined,
      ...(contact ? { opted_out: optedOut } : {}),
    };
    if (contact) {
      updateContact.mutate({ id: contact.id, ...data }, { onSuccess: onClose });
    } else {
      createContact.mutate(data, { onSuccess: onClose });
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-24 px-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-surface-900 w-full max-w-md rounded-xl shadow-xl border border-surface-200 dark:border-slate-700 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-semibold mb-4">{contact ? "Editar contato" : "Novo contato"}</h2>
        <div className="space-y-3">
          <input
            autoFocus
            className="input w-full"
            placeholder="Nome completo"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder="Telefone (WhatsApp)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder="E-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder="Empresa"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
          <textarea
            className="input w-full"
            rows={3}
            placeholder="Notas"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {contact && (
            <label className="flex items-center gap-2 text-sm text-slate-500">
              <input type="checkbox" checked={optedOut} onChange={(e) => setOptedOut(e.target.checked)} />
              Não enviar campanhas de disparo em massa para este contato
            </label>
          )}
        </div>
        <div className="flex items-center justify-between mt-5">
          {contact ? (
            <button
              onClick={() => deleteContact.mutate(contact.id, { onSuccess: onClose })}
              className="text-red-500 hover:text-red-600 text-sm flex items-center gap-1.5"
            >
              <Trash2 size={14} /> Excluir
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn-secondary">
              Cancelar
            </button>
            <button
              onClick={save}
              disabled={!fullName.trim() || createContact.isPending || updateContact.isPending}
              className="btn-primary"
            >
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
