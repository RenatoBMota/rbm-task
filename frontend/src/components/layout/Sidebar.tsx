"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, FolderOpen, CheckSquare, KanbanSquare, Calendar, BarChart3, LogOut, GanttChartSquare, Users2, FileBarChart, Target, Sparkles, MessageCircle, Mail, Settings, Contact } from "lucide-react";
import { useAuthStore } from "@/store/auth";
import { WorkspaceSwitcher } from "@/components/workspace/WorkspaceSwitcher";
import { clsx } from "clsx";

const navGroups: { label: string | null; items: { href: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { label: null, items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "Planejamento",
    items: [
      { href: "/dashboard/okr", label: "OKRs", icon: Target },
      { href: "/dashboard/crm", label: "CRM", icon: Contact },
      { href: "/dashboard/projects", label: "Projetos", icon: FolderOpen },
      { href: "/dashboard/tasks", label: "Tarefas", icon: CheckSquare },
      { href: "/dashboard/ai-tasks", label: "Tarefas por IA", icon: Sparkles },
    ],
  },
  {
    label: "Execução",
    items: [
      { href: "/dashboard/kanban", label: "Kanban", icon: KanbanSquare },
      { href: "/dashboard/gantt", label: "Gantt", icon: GanttChartSquare },
      { href: "/dashboard/calendar", label: "Calendário", icon: Calendar },
      { href: "/dashboard/resources", label: "Recursos", icon: Users2 },
    ],
  },
  {
    label: "Comunicação",
    items: [
      { href: "/dashboard/whatsapp", label: "WhatsApp", icon: MessageCircle },
      { href: "/dashboard/email", label: "E-mail", icon: Mail },
    ],
  },
  {
    label: "Análise",
    items: [
      { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/dashboard/reports", label: "Relatórios", icon: FileBarChart },
    ],
  },
];

const settingsNavItem = { href: "/dashboard/settings", label: "Configurações", icon: Settings };

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof LayoutDashboard; active: boolean }) {
  return (
    <Link
      href={href}
      className={clsx(
        "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
        active ? "bg-primary-600 text-white" : "text-slate-400 hover:text-white hover:bg-slate-700"
      )}
    >
      <Icon size={18} />
      {label}
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();

  return (
    <aside className="hidden lg:flex w-60 min-h-screen bg-surface-950 flex-col flex-shrink-0">
      <div className="px-6 py-5 border-b border-slate-700 flex items-center gap-2.5">
        <img src="/logo-icon.png" alt="" className="w-9 h-9 flex-shrink-0" />
        <div className="min-w-0">
          <h1 className="text-white font-bold text-lg tracking-wide leading-tight">TASK R PRO</h1>
          <p className="text-slate-400 text-[10px] leading-tight mt-0.5">
            Gerenciador de Tarefas · Projetos · Produtividade
          </p>
        </div>
      </div>

      <WorkspaceSwitcher />

      <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.label ?? "root"} className="space-y-1">
            {group.label && (
              <p className="px-3 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.label}
              </p>
            )}
            {group.items.map((item) => (
              <NavLink key={item.href} {...item} active={isActive(pathname, item.href)} />
            ))}
          </div>
        ))}
      </nav>

      <div className="px-3 py-2 border-t border-slate-700">
        <NavLink {...settingsNavItem} active={isActive(pathname, settingsNavItem.href)} />
      </div>

      <div className="px-4 py-4 border-t border-slate-700">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-8 h-8 rounded-full bg-primary-600 flex items-center justify-center text-white text-sm font-semibold">
            {user?.full_name?.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white text-sm font-medium truncate">{user?.full_name}</p>
            <p className="text-slate-400 text-xs truncate">{user?.email}</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="flex items-center gap-2 text-slate-400 hover:text-white text-sm w-full px-2 py-1.5 rounded-lg hover:bg-slate-700 transition-colors"
        >
          <LogOut size={16} />
          Sair
        </button>
      </div>
    </aside>
  );
}
