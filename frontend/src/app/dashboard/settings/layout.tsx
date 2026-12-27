"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, Plug, Tag, Zap } from "lucide-react";
import { clsx } from "clsx";
import { useAuthStore } from "@/store/auth";

const TABS = [
  { href: "/dashboard/settings/general", label: "Geral", icon: Building2 },
  { href: "/dashboard/settings/integrations", label: "Integrações", icon: Plug },
  { href: "/dashboard/settings/labels", label: "Etiquetas", icon: Tag },
];

const ADMIN_TABS = [{ href: "/dashboard/settings/automations", label: "Automações", icon: Zap }];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuthStore();
  const tabs = user?.role === "admin" ? [...TABS, ...ADMIN_TABS] : TABS;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Configurações</h1>
        <p className="text-slate-500 mt-1 text-sm">Área de trabalho, integrações e preferências do sistema.</p>
      </div>

      <div className="flex gap-1 border-b border-surface-200 dark:border-slate-800 mb-6 overflow-x-auto">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={clsx(
                "flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors",
                active
                  ? "border-primary-600 text-primary-600"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              <Icon size={16} />
              {label}
            </Link>
          );
        })}
      </div>

      {children}
    </div>
  );
}
