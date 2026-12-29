"use client";

import { Search, Loader2 } from "lucide-react";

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
    <div>
      <label htmlFor="audit-task" className="text-sm font-semibold text-slate-200">
        Agent task
      </label>
      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="mt-2 flex flex-col gap-2 rounded-xl border border-slate-500 bg-ink-950 p-2 focus-within:border-firewall-400 sm:flex-row sm:items-center"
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
          rows={2}
          className="min-h-14 min-w-0 flex-1 resize-y max-h-52 [field-sizing:content] rounded-md bg-transparent px-2 py-1 text-base leading-6 text-slate-100 placeholder:text-slate-400 sm:text-sm"
        />
        <button
          type="submit"
          disabled={loading || !q.trim()}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-firewall-400 px-5 text-sm font-semibold text-ink-950 transition-colors hover:bg-sky-300 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {loading ? "Auditing…" : "Run firewall"}
        </button>
      </form>
      <details className="mt-2 text-sm">
        <summary className="w-fit cursor-pointer py-2 text-firewall-400 hover:text-sky-200">
          Run a sample task
        </summary>
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          {chips.map((d) => (
            <button
              key={d}
              disabled={loading}
              onClick={() => { setQ(d); onRun(d); }}
              className="rounded-lg border border-ink-600 bg-ink-850 px-3 py-2.5 text-left text-slate-300 transition-colors hover:border-firewall-400 disabled:opacity-60"
            >
              {d}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
