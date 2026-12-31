"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { confirmCopy } from "@/lib/confirm";

// Portal to <body> so the modal escapes scroll boxes and absolutely-positioned overlays.
export default function ConfirmButton({
  onConfirm, className, title, children, confirmLabel = "Ya, hapus", note, confirmTitle, tone,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const cancelRef = useRef(null);
  const headingId = useId();
  const noteId = useId();
  const { heading, tone: resolvedTone } = confirmCopy({ confirmTitle, title, confirmLabel, tone });

  function close() {
    setOpen(false);
    // Return focus to the trigger if it is still on the page
    requestAnimationFrame(() => triggerRef.current?.focus?.());
  }

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keeps outside-click listeners (Chat menu, HelpTip, ChartFrame) and parent onClick handlers from reacting
  const stop = (e) => e.stopPropagation();

  return (
    <>
      <button type="button" ref={triggerRef} className={className} title={title} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={stop} onTouchStart={stop} onPointerDown={stop}
          onClick={(e) => { stop(e); if (e.target === e.currentTarget) close(); }}
        >
          <div
            className="confirm-modal" role="alertdialog" aria-modal="true"
            aria-labelledby={headingId} aria-describedby={note ? noteId : undefined}
          >
            <h2 id={headingId} className="confirm-modal-title">{heading}</h2>
            {note && <p id={noteId} className="confirm-modal-note">{note}</p>}
            <div className="confirm-modal-actions">
              <button type="button" ref={cancelRef} className="confirm-modal-cancel" onClick={close}>Batal</button>
              <button
                type="button" className={`confirm-modal-confirm ${resolvedTone}`}
                onClick={() => { setOpen(false); onConfirm(); }}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
