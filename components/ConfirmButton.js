"use client";
import { useState } from "react";

// Inline swap, not a popover: some delete buttons sit inside absolutely-positioned overlays.
export default function ConfirmButton({ onConfirm, className, title, children, confirmLabel = "Ya, hapus", note }) {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <span className="confirm-inline">
        {note && <span className="confirm-inline-note">{note}</span>}
        <button type="button" className="confirm-inline-yes" onClick={() => { setConfirming(false); onConfirm(); }}>
          {confirmLabel}
        </button>
        <button type="button" className="confirm-inline-cancel" onClick={() => setConfirming(false)}>Batal</button>
      </span>
    );
  }

  return (
    <button type="button" className={className} title={title} onClick={() => setConfirming(true)}>
      {children}
    </button>
  );
}
