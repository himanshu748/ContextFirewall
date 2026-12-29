"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ShieldCheck, Unlock, Copy, Check, Download, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import type { PackResponse } from "@/lib/types";
import { API_BASE } from "@/lib/api";

export function PackPanel({ pack }: { pack: PackResponse | null }) {
  const [copy, setCopy] = useState<"idle" | "pending" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copy !== "copied") return;
    const timer = setTimeout(() => setCopy("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copy]);
  const [showApi, setShowApi] = useState(false);
  if (!pack) return null;

  const hasContent = !!pack.pack_markdown.trim();
  const download = () => {
    const blob = new Blob([pack.pack_markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "trusted-context-pack.md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const curl = `curl -s -X POST ${API_BASE}/pack \\\n  -H 'content-type: application/json' \\\n  -d '{"query": ${JSON.stringify(pack.query)}}'`;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {/* Gated trusted pack */}
      <div className="min-w-0 rounded-xl border border-pass-border bg-pass-dim/40 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium text-pass">
            <ShieldCheck className="h-4 w-4" /> Trusted context pack
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={download}
              disabled={!hasContent}
              aria-label="Download Markdown"
              className="inline-flex items-center gap-2 rounded-lg border border-ink-600 bg-ink-850 px-3 py-2.5 text-xs text-slate-200 hover:border-pass disabled:opacity-50"
            >
              <Download className="h-3 w-3" /> .md
            </button>
            <button
              disabled={!hasContent || copy === "pending"}
              onClick={async () => {
                setCopy("pending");
                try {
                  await navigator.clipboard.writeText(pack.pack_markdown);
                  setCopy("copied");
                } catch {
                  setCopy("failed");
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-pass px-3 py-2.5 text-xs font-semibold text-ink-950 hover:bg-emerald-300 disabled:opacity-50"
            >
              {copy === "copied" ? <Check size={14} /> : <Copy size={14} />}
              <span aria-live="polite">{copy === "copied" ? "Copied" : copy === "pending" ? "Copying…" : "Copy pack"}</span>
            </button>
          </div>
        </div>
        {copy === "failed" && <p role="alert" className="mb-3 text-sm text-warn">Copy failed. Select the text or download the Markdown file.</p>}
        {!hasContent && <p className="text-sm text-slate-300">No context text was returned for this task.</p>}
        <div className="pack-md max-h-[420px] overflow-auto pr-1">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{pack.pack_markdown}</ReactMarkdown>
        </div>
        <button
          aria-expanded={showApi}
          onClick={() => setShowApi((s) => !s)}
          className="mt-3 inline-flex items-center gap-1.5 py-2 text-xs text-slate-500 transition-colors hover:text-slate-300"
        >
          <Terminal className="h-3 w-3" /> {showApi ? "Hide API call" : "Use via API"}
        </button>
        {showApi && (
          <pre className="mt-2 overflow-x-auto rounded-lg border border-ink-800 bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-slate-400">
            {curl}
          </pre>
        )}
      </div>

      {/* Raw recall */}
      <div className="min-w-0 rounded-xl border border-ink-600 bg-ink-900 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-200">
          <Unlock className="h-4 w-4 text-warn" /> Raw recall

        </div>
        <div className="max-h-[420px] overflow-auto whitespace-pre-wrap text-[13px] leading-relaxed text-slate-400">
          {pack.recall_answer?.trim() || "No raw answer was returned."}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          This answer comes before the firewall checks and may include blocked information.
        </p>
      </div>
    </div>
  );
}
