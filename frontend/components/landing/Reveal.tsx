"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Leaves server-rendered content visible. Once hydrated, off-screen content
 * can fade in on approach, with a timer as a fallback for a stalled observer.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [animationClass, setAnimationClass] = useState<"" | "reveal-pending" | "reveal-in">("");

  useEffect(() => {
    const el = ref.current;
    if (
      !el ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      el.getBoundingClientRect().top < window.innerHeight
    ) return;

    const reveal = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      setAnimationClass("reveal-in");
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reveal();
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    );
    const timeout = window.setTimeout(reveal, 900);
    observer.observe(el);
    setAnimationClass("reveal-pending");
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal ${animationClass} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}
