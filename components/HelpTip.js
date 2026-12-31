"use client";
import { useEffect, useRef, useState } from "react";

// Closes on outside tap via mousedown+touchstart, same as the chat page's attach menu.
export default function HelpTip({ children, label = "Info" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [open]);

  return (
    <span className="help-tip" ref={ref}>
      <button
        type="button"
        className="help-tip-trigger"
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        title={label}
      >
        ?
      </button>
      {open && <span className="help-tip-bubble">{children}</span>}
    </span>
  );
}
