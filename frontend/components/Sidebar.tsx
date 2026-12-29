"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  Menu,
  X,
  LayoutDashboard,
  ScanSearch,
  Sparkles,
  History,
  GitGraph,
  Github,
  Circle,
  Loader2,
  Database,
  FolderGit2,
  Plug,
  CircleUser,
  LogIn,
  type LucideIcon,
} from "lucide-react";
import type { HealthResponse } from "@/lib/types";
import { useAuth } from "@/lib/auth";

export type ConsoleView = "overview" | "connect" | "firewall" | "rules" | "replay" | "graph" | "account";

const NAV: { id: ConsoleView; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "connect", label: "Connect agent", icon: Plug },
  { id: "firewall", label: "Firewall", icon: ScanSearch },
  { id: "rules", label: "Coding rules", icon: Sparkles },
  { id: "replay", label: "Session replay", icon: History },
  { id: "graph", label: "Knowledge graph", icon: GitGraph },
  { id: "account", label: "Account & keys", icon: CircleUser },
];

export function Sidebar({
  view,
  setView,
  health,
  checking,
  onSeed,
  seeding,
}: {
  view: ConsoleView;
  setView: (v: ConsoleView) => void;
  checking: boolean;
  health: HealthResponse | null;
  onSeed: () => void;
  seeding: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  function navigate(id: ConsoleView) {
    setOpen(false);
    setView(id);
  }
  const online = !!health && health.status === "ok";
  const mem = health?.counts?.Memory ?? "—";
  const { user, profile, activeKey } = useAuth();

  return (
    <aside onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        toggle.current?.focus();
      }
    }} className="z-30 flex shrink-0 flex-col border-b border-ink-800 bg-[#0e1017] lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:overflow-y-auto lg:border-b-0 lg:border-r">
      {/* brand */}
      <div className="flex items-center gap-2.5 px-5 py-4 lg:h-16">
        <Link
          href="/" aria-label="ContextFirewall home"
          className="flex h-8 w-8 items-center justify-center text-sky-200"
        >
          <svg viewBox="0 0 32 32" fill="none" aria-hidden>
            <path d="M16 2 29 7v8c0 7-7 12-13 15C10 27 3 22 3 15V7Z" stroke="currentColor" strokeWidth="2"/>
            {[9, 13, 17, 21].map(x => <path key={x} d={`M${x} 9v${14 - Math.abs(15-x)}`} stroke="currentColor" strokeWidth="2"/>)}
          </svg>
        </Link>
        <div>
          <div className="text-base font-semibold tracking-tight text-slate-100">ContextFirewall</div>
        </div>
        <button
          ref={toggle}
          className="ml-auto rounded-lg border border-ink-600 p-2.5 lg:hidden"
          aria-label="Menu"
          aria-expanded={open}
          aria-controls="console-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>

      </div>

      <div id="console-nav" className={`${open ? "flex" : "hidden"} flex-1 flex-col lg:flex`}>
        {/* active project */}
        <div className="px-4 py-5">
          <div className="flex items-center gap-2 border-y border-white/10 px-2 py-4">
            <FolderGit2 className="h-4 w-4 shrink-0 text-firewall-400" />
            <div className="min-w-0">
              <div className="truncate font-mono text-xs text-slate-200">{activeKey ? "Personal workspace" : "taskflow-api"}</div>
              <div className="mt-1 text-xs text-slate-400">{activeKey ? "Key active" : "Read-only demo"}</div>
            </div>
          </div>
        </div>

        {/* nav */}
        <nav aria-label="Workspace" className="flex flex-1 flex-col gap-1 px-3 pb-3">
          <span className="eyebrow mb-2 px-3">Workspace</span>
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-current={view === id ? "page" : undefined}
              onClick={() => navigate(id)}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-3 text-[13px] transition-colors ${
                view === id
                  ? "bg-[#202b3c] text-sky-200 font-medium"
                  : "text-slate-400 hover:bg-ink-850 hover:text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" /> {label}
            </button>
          ))}
        </nav>

        {/* footer */}
        <div className="border-t border-ink-800 px-4 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Circle className={`h-2 w-2 ${online ? "fill-pass text-pass" : checking ? "text-slate-400" : "fill-block text-block"}`} />
            {online ? (
              <span>
                Cognee live · <span className="font-mono text-slate-400">{mem}</span> demo memories
              </span>
            ) : (
              <span>{checking ? "Connecting…" : "Backend unavailable"}</span>
            )}
          </div>
          <button
            onClick={() => navigate("account")}
            className="mt-3 w-full rounded-xl border border-ink-700 bg-ink-900/50 p-3 text-left transition-colors hover:border-ink-600"
          >
            {user ? (
              <>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
                  <CircleUser className="h-3.5 w-3.5 text-firewall-400" />
                  <span className="truncate">{profile?.email ?? user.email}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  ns <span className="font-mono text-slate-400">{profile?.namespace ?? "…"}</span>
                  {" · "}
                  {activeKey ? (
                    <span className="text-pass">key active</span>
                  ) : (
                    <span className="text-slate-500">no active key</span>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-1.5 text-xs font-medium text-sky-200">
                <LogIn className="h-3.5 w-3.5" /> Sign in to workspace
              </div>
            )}
          </button>
          <button
            onClick={() => { setOpen(false); onSeed(); }}
            disabled={seeding}
            title="Reload the bundled sample taskflow-api session into the demo namespace."
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-ink-700 bg-ink-850 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-ink-600 hover:text-slate-100 disabled:opacity-60"
          >
            {seeding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Database className="h-3.5 w-3.5" />}
            Reload sample project
          </button>
          <a
            href="https://github.com/himanshu748/ContextFirewall"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] text-slate-500 transition-colors hover:text-slate-300"
          >
            <Github className="h-3.5 w-3.5" /> Source on GitHub
          </a>
        </div>
      </div>
    </aside>
  );
}
