"use client";

import {
  Database,
  ShieldCheck,
  ShieldX,
  Network,
  Activity,
  Boxes,
  ArrowRight,
  Upload,
  ArrowUpRight,
  type LucideIcon,
} from "lucide-react";
import type { AuditResponse, HealthResponse } from "@/lib/types";
import type { ConsoleView } from "./Sidebar";

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-white/10 py-3">
      <span className="flex items-center gap-2 text-sm text-slate-300">
        <Icon size={16} className="text-slate-400" /> {label}
      </span>
      <span className="font-mono text-sm text-slate-100">{value}</span>
    </div>
  );
}

export function Overview({
  health,
  audit,
  onView,
  onIngest,
  canWrite,
  loading,
}: {
  health: HealthResponse | null;
  audit: AuditResponse | null;
  onView: (v: ConsoleView) => void;
  onIngest: () => void;
  canWrite: boolean;
  loading: boolean;
}) {
  const c = health?.counts ?? {};
  const p = (health?.profile ?? {}) as Record<string, unknown>;
  const str = (k: string) => (p[k] != null ? String(p[k]) : "-");

  return (
    <div className="space-y-6">
      <div className="grid gap-8 pt-4 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-12">
        <section className="min-w-0">
          <div className="section-title">
            <h2>Latest audit</h2>
            <button onClick={() => onView("firewall")} className="text-action">
              {audit ? "Review results" : "Open firewall"} <ArrowRight size={16} />
            </button>
          </div>
          {loading ? <p role="status" className="py-6 text-slate-300">Checking recalled memories…</p> : audit ? (
            <>
              <p className="mt-4 text-lg leading-snug tracking-tight text-slate-100">{audit.query}</p>
              {audit.candidates.length ? (
                <>
                  <div className="my-5 flex h-7 gap-1" aria-hidden>
                    {audit.passed_count > 0 && <div className="stripes text-pass" style={{ flex: audit.passed_count }} />}
                    {audit.blocked_count > 0 && <div className="stripes text-block" style={{ flex: audit.blocked_count }} />}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium">
                    <span className="inline-flex items-center gap-2 text-pass"><ShieldCheck size={17} />{audit.passed_count} approved</span>
                    <span className="inline-flex items-center gap-2 text-block"><ShieldX size={17} />{audit.blocked_count} blocked</span>
                    <span className="font-mono text-xs text-slate-400 sm:ml-auto">{audit.candidates.length} reviewed</span>
                  </div>
                </>
              ) : <p className="mt-3 text-sm text-slate-400">No matches. Try a project name or workflow in your task.</p>}
            </>
          ) : (
            <div className="py-5">
              <p className="text-lg font-medium">Start your first audit</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Choose a sample task above or write your own. Each match will show a verdict, the checks behind it and any recorded evidence.
              </p>
            </div>
          )}
        </section>
        <section>
          <div className="section-title">
            <h2>Demo graph</h2>
            <button onClick={() => onView("graph")} className="text-action">
              Explore graph <ArrowUpRight size={16} />
            </button>
          </div>
          <Stat icon={Database} label="Memories" value={c.Memory ?? "—"} />
          <Stat icon={Boxes} label="Entities" value={c.Entity ?? "—"} />
          <Stat icon={Activity} label="Events" value={c.SessionEvent ?? "—"} />
          <Stat icon={Network} label="Edges" value={c._edges ?? "—"} />
        </section>
      </div>

      <details className="space-y-3">
        <summary className="cursor-pointer py-2 text-sm text-slate-300">Infrastructure and memory lifecycle</summary>
        {/* infrastructure */}
        <div className="rounded-xl border border-ink-700 bg-ink-900/40 p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Cognee infrastructure
          </div>
          <div className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="text-slate-500">Graph</span>{" "}
              <span className="font-mono text-slate-200">{str("graph_provider")}</span>
            </div>
            <div>
              <span className="text-slate-500">Relational</span>{" "}
              <span className="font-mono text-slate-200">{str("relational_provider")}</span>
            </div>
            <div>
              <span className="text-slate-500">Vector</span>{" "}
              <span className="font-mono text-slate-200">{str("vector_provider")}</span>
            </div>
            <div>
              <span className="text-slate-500">Embeddings</span>{" "}
              <span className="font-mono text-slate-200">{str("embedding_dimensions")}</span>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <span className="text-slate-500">LLM</span>{" "}
              <span className="font-mono text-slate-200">{str("llm_model")}</span>
            </div>
          </div>
        </div>

        {/* lifecycle */}
        <div className="rounded-xl border border-ink-700 bg-ink-900/40 p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Cognee memory lifecycle
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["remember", "Sessions become nodes in the graph."],
              ["recall", "Relevant memories are retrieved per task."],
              ["improve", "Durable coding rules are distilled (memify)."],
              ["forget", "Unsafe or stale memories are removed."],
            ].map(([verb, desc]) => (
              <div key={verb} className="rounded-lg border border-ink-800 bg-ink-950/40 p-3">
                <div className="font-mono text-sm font-semibold text-firewall-400">{verb}()</div>
                <div className="mt-1 text-xs leading-relaxed text-slate-400">{desc}</div>
              </div>
            ))}
          </div>
        </div>

      </details>
      <div className="flex flex-wrap gap-3">
        <button
          onClick={() => onView(canWrite ? "connect" : "account")}
          className="text-action"
        >
          {canWrite ? "Connect agent" : "Sign in to add your own data"}
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>
        <button
          onClick={onIngest}
          disabled={!canWrite}
          title={!canWrite ? "Read-only demo mode. Open Account & keys to set up your workspace." : undefined}
          className={`inline-flex items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-ink-600 hover:text-slate-100 ${!canWrite ? "opacity-60" : ""}`}
        >
          <Upload className="h-4 w-4" /> Ingest your own session
        </button>
      </div>
    </div>
  );
}
