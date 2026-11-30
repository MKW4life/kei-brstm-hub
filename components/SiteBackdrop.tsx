"use client";

import { useEffect, useRef } from "react";

export default function SiteBackdrop() {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = backdrop.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number | null = null;
    const update = () => {
      frame = null;
      const y = reduced.matches ? 0 : window.scrollY;
      layer?.style.setProperty("--light-shift", `${Math.sin(y / 650) * 72}px`);
      layer?.style.setProperty("--grid-shift", `${(y * .30) % 150}px`);
    };
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    reduced.addEventListener("change", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      reduced.removeEventListener("change", schedule);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);
  return <div ref={backdrop} className="siteBackdrop" aria-hidden="true" />;
}
