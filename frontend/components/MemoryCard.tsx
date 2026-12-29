"use client";

import { useState } from "react";
import { Trash2, Loader2, ChevronRight } from "lucide-react";
import type { MemoryVerdict } from "@/lib/types";
import { CheckBadge, KindBadge, TrustMeter } from "./badges";

export function MemoryCard({
  v,
  onForget,
  onSelect,
  canForget,
}: {
  v: MemoryVerdict;
  onForget?: (id: string) => Promise<void>;
  onSelect?: (v: MemoryVerdict) => void;
  canForget: boolean;
}) {
  const [forgetting, setForgetting] = useState(false);
  const blocked = !v.passed;

  return (
    <div
      className={`group relative animate-fade-up rounded-xl border p-4 transition-colors ${
        onSelect ? "cursor-pointer" : ""
      } ${
        blocked
          ? "border-block-border/70 bg-block-dim/40 hover:bg-block-dim/60"
          : "border-ink-700 bg-ink-850/60 hover:border-pass-border/60"
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CheckBadge check={v.block_check ?? "all"} passed={v.passed} />
          <KindBadge kind={v.kind} />
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          Trust <TrustMeter value={v.trust_score} />
        </div>
      </div>

      <p className={`text-sm leading-snug ${blocked ? "text-slate-300" : "text-slate-200"}`}>{v.text}</p>

      {v.subject && (
        <p className="mt-1.5 font-mono text-xs text-slate-400">
          subject: {v.subject}
          {v.created_at ? ` · ${v.created_at}` : ""}
        </p>
      )}

      {blocked && v.block_reason && (
        <div className="mt-3 rounded-lg border border-block-border/50 bg-ink-950/50 px-3 py-2 text-xs leading-relaxed text-block/90">
          {v.block_reason}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {blocked && onForget ? (
          <button
            onClick={async () => {
              setForgetting(true);
              try {
                await onForget(v.memory_id);
              } finally {
                setForgetting(false);
              }
            }}
            disabled={forgetting || !canForget}
            className="relative z-10 inline-flex items-center gap-1.5 rounded-md border border-ink-700 bg-ink-800 px-2.5 py-2 text-xs font-medium text-slate-400 transition-colors hover:border-block-border hover:text-block disabled:opacity-50"
            title={
              canForget
                ? "Forget this memory in Cognee (graph + vector). Governance: the forget() verb."
                : "Read-only demo mode. Open Account & keys to set up your workspace."
            }
          >
            {forgetting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            Forget
          </button>
        ) : (
          <span />
        )}
        {onSelect && (
          <button
            onClick={() => onSelect(v)}
            aria-label={`Details for ${v.text}`}
            className="inline-flex items-center gap-1 py-2 text-xs text-firewall-400 after:absolute after:inset-0 after:rounded-xl hover:text-sky-200"
          >
            Details · {v.evidence_event_ids?.length ?? 0} {v.evidence_event_ids?.length === 1 ? "event" : "events"} <ChevronRight size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
