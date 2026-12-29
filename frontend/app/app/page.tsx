"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldCheck, ShieldX, Loader2, Circle, Upload } from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { getActiveApiKey } from "@/lib/activeKey";
import type {
  CheckName,
  GraphResponse,
  HealthResponse,
  PackResponse,
  SessionSummary,
  TimelineEvent,
  MemoryVerdict,
} from "@/lib/types";
import { Sidebar, type ConsoleView } from "@/components/Sidebar";
import { Overview } from "@/components/Overview";
import { ConnectView } from "@/components/ConnectView";
import { AccountView } from "@/components/AccountView";
import { RulesView } from "@/components/RulesView";
import { AuditTask } from "@/components/AuditTask";
import "./console.css";
import { MemoryCard } from "@/components/MemoryCard";
import { MemoryDrawer } from "@/components/MemoryDrawer";
import { IngestModal } from "@/components/IngestModal";
import { PackPanel } from "@/components/PackPanel";
import { Timeline } from "@/components/Timeline";
import { GraphView } from "@/components/GraphView";
import { CHECK_META } from "@/components/badges";
import { AuthProvider, useAuth } from "@/lib/auth";

const DEFAULT_QUERY = "What should a new agent know before working on taskflow-api?";
const CHECK_ORDER: CheckName[] = ["staleness", "contradiction", "secret", "evidence"];
const TITLES: Record<ConsoleView, string> = {
  overview: "Overview",
  connect: "Connect agent",
  firewall: "Firewall",
  rules: "Coding rules",
  replay: "Session replay",
  graph: "Knowledge graph",
  account: "Account & keys",
};

export default function Console() {
  return (
    <AuthProvider>
      <ConsoleInner />
    </AuthProvider>
  );
}

function ConsoleInner() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [view, setView] = useState<ConsoleView>("overview");
  const [checking, setChecking] = useState(true);
  const [task, setTask] = useState(DEFAULT_QUERY);
  const [failure, setFailure] = useState<{ task: string; message: string } | null>(null);
  const latestRun = useRef(0);
  const main = useRef<HTMLElement>(null);
  const navigate = (target: ConsoleView) => {
    setView(target);
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pack, setPack] = useState<PackResponse | null>(null);
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const graphLoadingRef = useRef(false);
  const [queries, setQueries] = useState<string[]>([]);
  const [selected, setSelected] = useState<MemoryVerdict | null>(null);
  const [ingestOpen, setIngestOpen] = useState(false);
  const { activeKey } = useAuth();
  const canWrite = !!activeKey;

  const audit = pack?.audit ?? null;

  // memory_id -> verdict, so the knowledge graph can ring Memory nodes by firewall outcome
  const verdictMap = useMemo(() => {
    const m: Record<string, { passed: boolean }> = {};
    audit?.candidates.forEach((c) => {
      m[c.memory_id] = { passed: c.passed };
    });
    return m;
  }, [audit]);


  const writeGateMessage =
    "Read-only demo mode. Open Account & keys, sign in, and create an API key to write to your namespace.";

  const writeErrorMessage = useCallback((e: unknown, fallback: string) => {
    if (e instanceof ApiError) {
      if (e.status === 401) {
        return getActiveApiKey()
          ? "Your saved API key is invalid or revoked. Open Account & keys to replace it."
          : writeGateMessage;
      }
      if (e.status === 503 && getActiveApiKey()) {
        return "Your API key cannot be verified right now. Try again later; no demo data was substituted.";
      }
      return e.body || fallback;
    }
    if (e instanceof Error) return e.message || fallback;
    return fallback;
  }, []);

  const inspectMemory = useCallback(
    (memoryId: string) => {
      const v = audit?.candidates.find((c) => c.memory_id === memoryId) ?? null;
      if (v) setSelected(v);
    },
    [audit],
  );

  const run = useCallback(async (q: string) => {
    const runId = ++latestRun.current;
    setFailure(null);
    setLoading(true);
    setError(null);
    try {
      const result = await api.pack(q);
      if (runId === latestRun.current) setPack(result);
    } catch (e: unknown) {
      if (runId === latestRun.current) {
        setFailure({ task: q, message: writeErrorMessage(e, "Request failed.") });
      }
    } finally {
      if (runId === latestRun.current) setLoading(false);
    }
  }, [writeErrorMessage]);

  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
    } catch {
      setHealth(null);
    }
  }, []);

  // The backend is a Hugging Face Space that sleeps when idle; the first request
  // after a cold start can take ~30-60s. Retry health on mount so the console
  // wakes the Space and recovers automatically instead of getting stuck "offline".
  useEffect(() => {
    let cancelled = false;
    (async () => {
      api.demoQueries().then((d) => setQueries(d.queries)).catch(() => {});
      const delays = [0, 3000, 5000, 8000, 12000, 15000];
      for (let i = 0; i < delays.length; i++) {
        if (cancelled) return;
        if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
        const h = await api.health().catch(() => null);
        if (cancelled) return;
        if (h && h.status === "ok") {
          setHealth(h);
          setChecking(false);
          if (!latestRun.current && (h.counts?.Memory ?? 0) > 0) run(DEFAULT_QUERY);
          return;
        }
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [run]);

  useEffect(() => {
    if (view === "replay" && events === null) {
      api
        .sessions()
        .then((s) => {
          if (s[0]) {
            setSession(s[0]);
            api.timeline(s[0].session_id).then((t) => setEvents(t.events)).catch(() => setEvents([]));
          } else {
            setEvents([]);
          }
        })
        .catch(() => setEvents([]));
    }
    if (view === "graph" && graph === null && !graphLoadingRef.current) {
      // The graph query over Neo4j is slow on a cold backend; retry once before
      // surfacing an empty graph so a single transient timeout doesn't look broken.
      graphLoadingRef.current = true;
      api
        .graph(450)
        .catch(() => api.graph(450))
        .then(setGraph)
        .catch(() => setGraph({ nodes: [], edges: [] }))
        .finally(() => {
          graphLoadingRef.current = false;
        });
    }
  }, [view, events, graph]);

  const seed = async () => {
    setSeeding(true);
    setError(null);
    try {
      await api.demoSeed();
      await refreshHealth();
      setGraph(null);
      graphLoadingRef.current = false;
      setEvents(null);
      run(DEFAULT_QUERY);
    } catch (e: any) {
      setError(writeErrorMessage(e, "Reload sample project failed."));
    } finally {
      setSeeding(false);
    }
  };

  const onForget = async (id: string) => {
    setError(null);
    try {
      const res = await api.forget(id, "rejected via firewall console");
      if (res.status === "forbidden") {
        setError(res.message || writeGateMessage);
        return;
      }
      await refreshHealth();
      if (pack) run(pack.query);
    } catch (e: any) {
      setError(writeErrorMessage(e, "Forget failed."));
    }
  };

  const onIngested = () => {
    setIngestOpen(false);
    setGraph(null);
    graphLoadingRef.current = false;
    setEvents(null);
    refreshHealth();
    setView("firewall");
    run(DEFAULT_QUERY);
  };

  const showResult = pack && !loading && !failure;
  const blocked = audit?.candidates.filter((c) => !c.passed) ?? [];
  const passed = audit?.candidates.filter((c) => c.passed) ?? [];
  const online = !!health && health.status === "ok";

  return (
    <div className="console flex min-h-screen flex-col lg:flex-row">
      <Sidebar view={view} setView={navigate} checking={checking} health={health} onSeed={seed} seeding={seeding} />

      <div className="min-w-0 flex-1">
        {/* topbar */}
        <div className="z-20 flex flex-wrap items-center justify-between gap-2 lg:sticky lg:top-0 border-b border-ink-800 bg-ink-950/70 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-slate-200">
            {TITLES[view]}
            {!canWrite && <span className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1 text-xs font-medium text-slate-300">Read-only demo</span>}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIngestOpen(true)}
              disabled={!canWrite}
              title={!canWrite ? writeGateMessage : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-850 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-ink-600 hover:text-slate-100 disabled:opacity-50 max-sm:disabled:hidden"
            >
              <Upload className="h-3.5 w-3.5" /> Ingest session
            </button>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Circle className={`h-2 w-2 ${online ? "fill-pass text-pass" : checking ? "text-slate-400" : "fill-block text-block"}`} />
              {online ? "Cognee live" : checking ? "Connecting…" : "Unavailable"}
            </div>
          </div>
        </div>

        <main ref={main} tabIndex={-1} aria-label={TITLES[view]} className="mx-auto max-w-6xl space-y-5 px-3 py-4 pb-24 sm:px-6 sm:py-7 lg:px-10">
          {(view === "overview" || view === "firewall") && (
            <AuditTask
              overview={view === "overview"}
              q={task}
              setQ={setTask}
              queries={queries}
              loading={loading}
              onRun={(q) => {
                if (view === "overview") navigate("firewall");
                run(q);
              }}
            />
          )}
          {error && (
            <div role="alert" className="rounded-lg border border-block-border bg-block-dim px-4 py-3 text-sm text-block">
              {error}
            </div>
          )}
          {failure && (view === "overview" || view === "firewall") && (
            <div role="alert" className="rounded-lg border border-block-border bg-block-dim px-4 py-3 text-sm text-block">
              <p className="mb-1 font-semibold">Could not audit “{failure.task}”</p>
              {failure.message}
              <button
                className="mt-2 block py-1 font-semibold underline"
                onClick={() => {
                  setTask(failure.task);
                  run(failure.task);
                }}
              >
                Retry audit
              </button>
            </div>
          )}

          {view === "overview" && <Overview health={health} audit={showResult ? audit : null} loading={loading} onView={navigate} onIngest={() => setIngestOpen(true)} canWrite={canWrite} />}

          {view === "connect" && <ConnectView online={online} />}

          {view === "account" && <AccountView />}

          {view === "rules" && <RulesView />}

          {view === "firewall" && (
            <div className="space-y-4">
              {loading && (
                <div role="status" className="flex items-center gap-3 rounded-xl border border-ink-600 p-5 text-sm text-slate-300">
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-firewall-400" />
                  Checking recalled memories. The first audit may take a minute.
                </div>
              )}
              {!loading && !failure && !pack && (
                <p className="rounded-xl border border-dashed border-ink-600 p-6 text-sm text-slate-300">
                  Run your first task or pick a sample to see what your agent would receive.
                </p>
              )}
              {showResult && (
                <p role="status" className="text-sm text-slate-300">
                  <strong>Results for </strong>“{pack.query}”
                  {audit && !audit.candidates.length && " · No matching memories. Try a broader task."}
                  {audit && !!audit.blocked_count && !audit.passed_count && " · All matches were blocked. Review the reasons below."}
                  {!audit && " · Individual audit details are unavailable."}
                </p>
              )}
              {showResult && audit && !!audit.candidates.length && (
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-pass-border/60 bg-pass-dim/50 px-3 py-1.5 font-medium text-pass">
                    <ShieldCheck className="h-4 w-4" /> {audit.passed_count} approved
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-block-border/60 bg-block-dim/50 px-3 py-1.5 font-medium text-block">
                    <ShieldX className="h-4 w-4" /> {audit.blocked_count} blocked
                  </span>
                </div>
              )}

              {showResult && <PackPanel pack={pack} />}

              {showResult && audit && !!audit.candidates.length && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-400">Blocked by check</span>
                  {CHECK_ORDER.map((k) => {
                    const meta = CHECK_META[k];
                    const n = audit.candidates.filter((c) => !c.passed && c.block_check === k).length;
                    const Icon = meta.icon;
                    return (
                      <span
                        key={k}
                        title={`${meta.label}: ${n} blocked`}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                          n
                            ? "border-block-border/60 bg-block-dim/40 text-block"
                            : "border-ink-700 bg-ink-850/50 text-slate-500"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" /> {meta.label} <span className="font-mono">{n}</span>
                      </span>
                    );
                  })}
                </div>
              )}

              {showResult && blocked.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-block">
                    Blocked at the firewall
                  </h3>
                  <div className="grid gap-3 md:grid-cols-2">
                    {blocked.map((v) => (
                      <MemoryCard key={v.memory_id} v={v} onForget={onForget} onSelect={setSelected} canForget={canWrite} />
                    ))}
                  </div>
                </div>
              )}

              {showResult && passed.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-pass">
                    Approved memories
                  </h3>
                  <div className="grid gap-3 md:grid-cols-2">
                    {passed.map((v) => (
                      <MemoryCard key={v.memory_id} v={v} onSelect={setSelected} canForget={canWrite} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {view === "replay" && (
            <div className="space-y-4">
              {session && (
                <div className="rounded-xl border border-ink-700 bg-ink-900/40 p-5">
                  <div className="text-sm font-medium text-slate-200">{session.task}</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-slate-500">
                    <span className="font-mono">{session.session_id}</span>
                    {session.agent && <span>agent: {session.agent}</span>}
                    <span>{session.event_count} events</span>
                  </div>
                </div>
              )}
              <div className="rounded-xl border border-ink-700 bg-ink-900/40 p-6">
                {events === null ? (
                  <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading recorded session…
                  </div>
                ) : (
                  <Timeline events={events} />
                )}
              </div>
            </div>
          )}

          {view === "graph" && (
            <div>
              {graph === null ? (
                <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading Cognee knowledge graph…
                </div>
              ) : (
                <GraphView data={graph} verdicts={verdictMap} onInspectMemory={inspectMemory} />
              )}
            </div>
          )}
        </main>
      </div>

      <MemoryDrawer
        verdict={selected}
        onClose={() => setSelected(null)}
        onForget={onForget}
        canForget={canWrite}
        onJumpToEvidence={() => {
          setSelected(null);
          navigate("replay");
        }}
      />

      <IngestModal open={ingestOpen} onClose={() => setIngestOpen(false)} onIngested={onIngested} canWrite={canWrite} />
    </div>
  );
}
