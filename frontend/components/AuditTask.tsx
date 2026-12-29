import { memo, type ComponentProps } from "react";
import { QueryBar } from "./QueryBar";

// Decorative field lines converge at the four checks. No simulated telemetry.
const Signal = memo(function Signal() {
  return (
    <svg aria-hidden viewBox="0 -16 480 280" className="signal" fill="none">
      <defs>
        <linearGradient id="field" x1="0" x2="1">
          <stop stopColor="#6666ff" stopOpacity="0" />
          <stop offset=".21" stopColor="#8372ff" />
          <stop offset=".52" stopColor="#9acbff" />
          <stop offset=".72" stopColor="#57f3eb" />
          <stop offset="1" stopColor="#33cfff" stopOpacity="0" />
        </linearGradient>
        <pattern id="pins" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r=".7" fill="#9cbcff" opacity=".4" />
        </pattern>
      </defs>
      <rect x="32" y="24" width="416" height="208" fill="url(#pins)" />
      <path d="M24 128H456 M248 8V248" stroke="#7995c0" strokeDasharray="2 6" opacity=".6" />
      <g stroke="url(#field)" strokeWidth=".9">
        {Array.from({ length: 60 }, (_, i) => {
          const t = i / 59;
          const entry = 128 + 86 * Math.sin(t * Math.PI * 2);
          return (
            <path key={i} opacity={0.42 + 0.55 * t}
              d={`M0 ${entry} C85 ${entry}, 96 ${-142 + 496 * t}, 248 ${117 + 22 * t}
                S388 ${28 + 194 * t}, 480 ${148 - 40 * t}`} />
          );
        })}
      </g>
      <g transform="translate(248 128) rotate(19)">
        {Array.from({ length: 14 }, (_, i) => (
          <ellipse key={i} cx={i * 2 - 13} rx="36" ry="102" stroke="#a9c5ff" opacity={i === 13 ? 1 : .18} />
        ))}
        <circle cy="-102" cx="13" r="4" fill="#eefaff" />
        <circle cy="102" cx="13" r="4" fill="#eefaff" />
      </g>
      <circle className="signal-core" cx="248" cy="128" r="8" fill="#fff" />
    </svg>
  );
});

export function AuditTask({ overview, ...props }: ComponentProps<typeof QueryBar> & { overview: boolean }) {
  return (
    <section className={overview ? "task-panel intro" : "task-panel"}>
      <div className="task-heading">
        <div className="relative z-10">
          <div className="eyebrow flex items-center gap-2">
            <span className="signal-bars" aria-hidden />
            {overview ? "Agent memory" : "Firewall"}
          </div>
          <h1>{overview ? <>What should your<br />agent <em>remember?</em></> : <>Memory <em>audit</em></>}</h1>
          <p className="max-w-md text-sm leading-relaxed text-slate-300">
            {overview
              ? "Start with a task. Review what the firewall blocks, then pass the approved context to your agent."
              : "Check recalled memories before sharing them with your agent."}
          </p>
        </div>
        <Signal />
      </div>
      <QueryBar {...props} />
    </section>
  );
}
