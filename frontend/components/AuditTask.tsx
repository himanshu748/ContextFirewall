import { ShieldHalf } from "lucide-react";
import { QueryBar } from "./QueryBar";
import type { ComponentProps } from "react";

// A schematic of recall going through the firewall, independent of result counts.
function FirewallMark() {
  return (
    <div aria-hidden className="relative hidden w-64 shrink-0 items-center justify-center md:flex">
      <svg viewBox="0 0 256 96" fill="none" className="w-full">
        {[-2, -1, 0, 1, 2].map((i) => (
          <g key={i}>
            <path d={`M12 ${48 + i * 20} C76 ${48 + i * 20},66 48,116 48`} stroke="#28678f" />
            <circle cx="12" cy={48 + i * 20} r="3" fill="#38bdf8" />
          </g>
        ))}
        {[-1, 0, 1].map((i) => (
          <g key={i}>
            <path d={`M140 48 C190 48,180 ${48 + i * 24},244 ${48 + i * 24}`} stroke="#277d73" />
            <circle cx="244" cy={48 + i * 24} r="3" fill="#34d399" />
          </g>
        ))}
        <circle cx="128" cy="48" r="42" stroke="#28678f" strokeDasharray="2 5" />
        <circle cx="128" cy="48" r="32" stroke="#38bdf8" fill="#10324a" />
      </svg>
      <ShieldHalf className="absolute text-firewall-400" size={32} />
    </div>
  );
}

export function AuditTask({ overview, ...props }: ComponentProps<typeof QueryBar> & { overview: boolean }) {
  return (
    <section className="task-panel rounded-2xl border border-ink-600 p-4 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            {overview ? "What should your agent know?" : "Memory audit"}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">
            {overview
              ? "Describe a task to check recalled memories. Review the verdicts and copy the trusted context pack into your agent."
              : "The firewall checks each recalled memory. Only approved memories can enter the trusted context pack."}
          </p>
        </div>
        {overview && <FirewallMark />}
      </div>
      <QueryBar {...props} />
    </section>
  );
}
