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
    <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3 sm:p-4">
      <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500">
        <Icon className="h-3.5 w-3.5 text-firewall-400" /> {label}
      </div>
      <div className="mt-2 font-mono text-2xl font-semibold text-slate-100">{value}</div>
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
    <div className="space-y-7">
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Latest audit</h2>
          <button onClick={() => onView("firewall")} className="inline-flex items-center gap-2 py-2 text-sm font-medium text-firewall-400 hover:text-sky-200">
            {audit ? "Review results" : "Open firewall"} <ArrowRight size={16} />
          </button>
        </div>
        <div className="rounded-xl border border-ink-600 bg-ink-900 p-5">
          {loading ? <p role="status">Checking recalled memories…</p> : audit ? (
            <>
              <p className="text-sm text-slate-200">{audit.query}</p>
              {audit.candidates.length ? (
                <>
                  <div className="my-4 flex h-2 gap-1" aria-hidden>
                    {audit.passed_count > 0 && <div className="rounded-full bg-pass" style={{ flex: audit.passed_count }} />}
                    {audit.blocked_count > 0 && <div className="rounded-full bg-block" style={{ flex: audit.blocked_count }} />}
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
                    <span className="inline-flex items-center gap-2 text-pass"><ShieldCheck size={17} />{audit.passed_count} approved</span>
                    <span className="inline-flex items-center gap-2 text-block"><ShieldX size={17} />{audit.blocked_count} blocked</span>
                    <span className="text-slate-400 sm:ml-auto">{audit.candidates.length} reviewed</span>
                  </div>
                </>
              ) : <p className="mt-2 text-sm text-slate-400">No matches. Try a broader task.</p>}
            </>
          ) : <p className="text-sm text-slate-400">No audit details yet. Run a task above to review individual memories.</p>}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Demo knowledge graph</h2>
          <button onClick={() => onView("graph")} className="inline-flex items-center gap-2 py-2 text-sm text-firewall-400">
            Explore graph <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat icon={Database} label="Memories" value={c.Memory ?? "—"} />
          <Stat icon={Boxes} label="Entities" value={c.Entity ?? "—"} />
          <Stat icon={Activity} label="Events" value={c.SessionEvent ?? "—"} />
          <Stat icon={Network} label="Edges" value={c._edges ?? "—"} />
        </div>
      </section>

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
          className="group inline-flex items-center gap-2 rounded-lg bg-firewall-500 px-4 py-2.5 text-sm font-semibold text-ink-950 transition-colors hover:bg-firewall-400"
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
