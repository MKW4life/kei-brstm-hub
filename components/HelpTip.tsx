"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

export default function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number>(undefined);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const isOpen = position !== null;

  const cancelClose = useCallback(() => window.clearTimeout(closeTimer.current), []);
  const close = useCallback(() => {
    cancelClose();
    setPosition(null);
  }, [cancelClose]);

  const show = useCallback(() => {
    cancelClose();
    const anchor = button.current?.getBoundingClientRect();
    if (!anchor || anchor.bottom < 0 || anchor.top > window.innerHeight) {
      close();
      return;
    }
    const viewportWidth = document.documentElement.clientWidth;
    const width = Math.min(328, viewportWidth - 24);
    setPosition({
      width,
      left: Math.max(12, Math.min(anchor.left, viewportWidth - width - 12)),
      ...(anchor.top > window.innerHeight / 2
        ? { bottom: window.innerHeight - anchor.top }
        : { top: anchor.bottom }),
    });
  }, [cancelClose, close]);

  useEffect(() => {
    if (!isOpen) return;
    function dismissOutside(event: Event) {
      const target = event.target;
      if (target instanceof Node && !button.current?.contains(target) && !tooltip.current?.contains(target)) close();
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    }
    window.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("keydown", dismissOnEscape, true);
    window.addEventListener("resize", show);
    window.addEventListener("scroll", show, true);
    return () => {
      window.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("keydown", dismissOnEscape, true);
      window.removeEventListener("resize", show);
      window.removeEventListener("scroll", show, true);
      cancelClose();
    };
  }, [cancelClose, close, isOpen, show]);

  function scheduleClose(event: PointerEvent) {
    if (event.pointerType !== "mouse" || button.current?.matches(":focus-visible")) return;
    cancelClose();
    closeTimer.current = window.setTimeout(close, 120);
  }

  return (
    <div className="helpTip">
      <button type="button" className="helpTipButton" ref={button} aria-label={label} aria-describedby={id}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") show(); }}
        onPointerLeave={scheduleClose} onFocus={show} onBlur={close} onClick={show}>
        <span aria-hidden="true">?</span>
      </button>
      {position ? createPortal(
        <div className="helpTipPopup" role="tooltip" id={id} ref={tooltip} style={position}
          onPointerEnter={cancelClose} onPointerLeave={scheduleClose}>
          {children}
        </div>,
        document.body,
      ) : <div id={id} role="tooltip" hidden>{children}</div>}
    </div>
  );
}
