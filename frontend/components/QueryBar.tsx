"use client";

import { ArrowUpRight, ChevronDown, Loader2, CornerDownLeft, TextCursorInput } from "lucide-react";

// Fallback chips if the backend's /demo/queries is unavailable. Kept in sync
// with the bundled sample session (taskflow-api).
const FALLBACK_QUERIES = [
  "What should a new agent know before working on taskflow-api?",
  "How do I deploy taskflow-api safely?",
  "Do JWT access tokens expire in taskflow-api?",
  "How is the public API rate-limited?",
];

export function QueryBar({
  onRun, loading, q, setQ, queries,
}: {
  onRun: (q: string) => void;
  loading: boolean;
  q: string;
  setQ: (value: string) => void;
  queries: string[];
}) {
  const chips = queries.length ? queries : FALLBACK_QUERIES;
  const submit = () => {
    if (!loading && q.trim()) onRun(q.trim());
  };

  return (
    <div className="composer">
      <label htmlFor="audit-task" className="inline-flex items-center gap-2 text-xs font-medium text-slate-300">
        <TextCursorInput size={15} className="text-firewall-400" /> Agent task
      </label>
      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <textarea
          id="audit-task"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Describe what your agent needs to do"
          rows={1}
          className="min-h-10 min-w-0 flex-1 resize-y max-h-52 max-sm:min-h-14 [field-sizing:content] rounded-md bg-transparent py-1 text-base leading-6 text-slate-100 placeholder:text-slate-400 xl:text-lg"
        />
        <button
          type="submit"
          disabled={loading || !q.trim()}
          className="run-task inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-200 px-5 text-sm font-semibold text-ink-950 transition-colors hover:bg-sky-300 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight size={18} />}
          {loading ? "Auditing…" : "Run firewall"}
        </button>
      </form>
      <div className="mt-2 flex items-start justify-between gap-2 border-t border-white/10 pt-1">
        <details className="group flex-1 text-xs">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-2 py-2 text-slate-300 hover:text-white">
            Run a sample task <ChevronDown className="transition-transform group-open:rotate-180" size={14} />
          </summary>
          <div className="grid gap-2 pt-1 sm:grid-cols-2">
            {chips.map((d) => (
              <button
                key={d}
                disabled={loading}
                onClick={(event) => {
                  const menu = event.currentTarget.closest("details");
                  if (menu) {
                    menu.open = false;
                    menu.querySelector("summary")?.focus();
                  }
                  setQ(d);
                  onRun(d);
                }}
                className="rounded-lg border border-ink-600 bg-ink-850 px-3 py-2.5 text-left text-slate-300 transition-colors hover:border-firewall-400 disabled:opacity-60"
              >
                {d}
              </button>
            ))}
          </div>
        </details>
        <span aria-hidden className="hidden items-center gap-2 py-2 font-mono text-[11px] text-slate-400 sm:flex">
          Enter to run <CornerDownLeft size={12} />
        </span>
      </div>
    </div>
  );
}
