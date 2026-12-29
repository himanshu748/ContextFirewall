import { useRef, useState } from "react";
import { SearchX } from "lucide-react";
import type { CheckName, MemoryVerdict, PackResponse } from "@/lib/types";
import { CHECK_META } from "./badges";
import { PackPanel } from "./PackPanel";
import { MemoryCard } from "./MemoryCard";

const checks: CheckName[] = ["staleness", "contradiction", "secret", "evidence"];
type Filter = "All" | "Blocked" | "Approved";

export function AuditResults({ pack, task, canWrite, onForget, onSelect }: {
  pack: PackResponse;
  task: string;
  canWrite: boolean;
  onForget: (id: string) => Promise<void>;
  onSelect: (v: MemoryVerdict) => void;
}) {
  const [filter, setFilter] = useState<Filter>("All");
  const verdicts = useRef<HTMLHeadingElement>(null);
  const audit = pack.audit;
  const candidates = audit?.candidates ?? [];
  const blocked = candidates.filter(c => !c.passed);
  const approved = candidates.filter(c => c.passed);
  const groups = { All: [...blocked, ...approved], Blocked: blocked, Approved: approved };

  return (
    <section className="audit-results space-y-4">
      <div role="status" className="text-sm leading-relaxed text-slate-300">
        <span className={task.trim() === pack.query ? "same-task max-[1149px]:sr-only" : undefined}>
          <span className="eyebrow mr-3">Results for</span>{pack.query}
        </span>
        {audit && !candidates.length && (
          <div className="mt-4 flex gap-4 border-y border-white/10 py-6">
            <SearchX className="shrink-0 text-sky-200" />
            <div>
              <h2 className="text-lg font-medium text-white">No matching memories</h2>
              <p>Try a broader task or use a project name from a recorded session.</p>
            </div>
          </div>
        )}
        {blocked.length > 0 && !approved.length && <p className="mt-2 text-block">All matches were blocked. Review the reasons before trying another task.</p>}
        {!audit && <p>Individual audit details are unavailable.</p>}
      </div>
      {!!candidates.length && (
        <button
          className="verdict-jump"
          onClick={() => {
            verdicts.current?.focus({ preventScroll: true });
            verdicts.current?.scrollIntoView({ block: "start" });
          }}
        >
          <span className="text-pass">{approved.length} approved</span>
          <span className="text-block">{blocked.length} blocked</span>
          <span className="ml-auto">Verdicts ↓</span>
        </button>
      )}
      <div className={candidates.length ? "result-columns" : ""}>
        <PackPanel pack={pack} />
        {!!candidates.length && (
          <div className="min-w-0">
            <div className="section-title">
              <h2 ref={verdicts} tabIndex={-1} className="scroll-mt-6">Memory verdicts</h2>
              <span className="font-mono text-xs text-slate-400">{candidates.length} reviewed</span>
            </div>
            <div role="group" aria-label="Filter memories" className="filters">
              {(Object.keys(groups) as Filter[]).map(key => (
                <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>
                  {key} <span>{groups[key].length}</span>
                </button>
              ))}
            </div>
            <details className="border-b border-white/10 py-2 text-xs text-slate-400">
              <summary className="w-fit cursor-pointer py-2 hover:text-white">Blocked by check</summary>
              <div className="grid grid-cols-2 gap-3 py-3">
                {checks.map(k => {
                  const { icon: Icon, label } = CHECK_META[k];
                  return (
                    <span className="flex items-center gap-2" key={k}>
                      <Icon size={14} />{label} {blocked.filter(c => c.block_check === k).length}
                    </span>
                  );
                })}
              </div>
            </details>
            {groups[filter].map(v => (
              <MemoryCard key={v.memory_id} v={v} onSelect={onSelect} onForget={v.passed ? undefined : onForget} canForget={canWrite} />
            ))}
            {!groups[filter].length && (
              <p className="py-6 text-sm text-slate-400">
                No {filter.toLowerCase()} memories in this audit.{" "}
                <button className="text-sky-200 underline" onClick={() => setFilter("All")}>Show all</button>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
