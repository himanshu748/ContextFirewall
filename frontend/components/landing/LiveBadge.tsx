"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

type BackendStatus =
  | { kind: "checking" }
  | { kind: "unavailable" }
  | { kind: "available"; count: number | null };

export function LiveBadge() {
  const [status, setStatus] = useState<BackendStatus>({ kind: "checking" });
  const request = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    if (request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setStatus({ kind: "checking" });
    const timeout = window.setTimeout(() => controller.abort(), 10_000);

    try {
      const health = await api.health(controller.signal);
      if (request.current !== controller) return;

      if (health.status !== "ok") {
        setStatus({ kind: "unavailable" });
        return;
      }
      // A readable graph reports _edges even when the demo has no Memory nodes.
      const count = health.counts?.Memory ?? (typeof health.counts?._edges === "number" ? 0 : null);
      setStatus({ kind: "available", count });
    } catch {
      if (request.current === controller) setStatus({ kind: "unavailable" });
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    void check();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [check]);

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/60 px-3 py-1 text-xs text-slate-400">
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${
          status.kind === "available" ? "bg-pass motion-safe:animate-pulse" :
          status.kind === "unavailable" ? "bg-block" : "bg-slate-600"
        }`}
      />
      <span role="status">
        {status.kind === "checking" && "Checking backend…"}
        {status.kind === "unavailable" && "Backend unavailable"}
        {status.kind === "available" && (
          <>
            Cognee live
            {status.count !== null && (
              <> · <span className="font-mono text-slate-200">{status.count}</span> stored demo memories</>
            )}
          </>
        )}
      </span>
      {status.kind === "unavailable" && (
        <button type="button" className="text-slate-200 underline hover:text-white" onClick={() => void check()}>
          Retry
        </button>
      )}
    </span>
  );
}
