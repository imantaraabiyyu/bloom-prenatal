"use client";
import { useEffect, useRef, useState } from "react";
import { tooltipLeft } from "@/lib/chart";

const TOOLTIP_WIDTH = 230;

// Scrollable SVG chart with a sticky Y axis and an optional per-column tooltip.
// children may be a function (activeIndex) => SVG nodes, so a chart can highlight the active column.
export default function ChartFrame({
  width, height, padL, ticks = [], columns = [], plotTop = 0, plotBottom = height, renderTooltip, children,
}) {
  const frameRef = useRef(null);
  const [active, setActive] = useState(null);

  useEffect(() => {
    if (active == null) return;
    function onDown(e) {
      if (frameRef.current && !frameRef.current.contains(e.target)) setActive(null);
    }
    function onKey(e) {
      if (e.key === "Escape") setActive(null);
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [active]);

  // Drop a stale index when the data shrinks (e.g. a meal day deleted)
  useEffect(() => {
    if (active != null && active >= columns.length) setActive(null);
  }, [active, columns.length]);

  const step = columns.length > 1 ? columns[1] - columns[0] : width - padL;
  const tooltip = renderTooltip && active != null && active < columns.length ? renderTooltip(active) : null;
  const anchorX = active != null ? columns[active] : 0;

  return (
    <div className="trend-svg-wrap">
      <div
        className="chart-frame" ref={frameRef} style={{ width, height }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}
      >
        <svg className="chart-yaxis" width={padL} height={height} aria-hidden="true">
          {ticks.map((t) => (
            <text key={t.y} x={padL - 8} y={t.y + 4} textAnchor="end" className="chart-tick">{t.label}</text>
          ))}
        </svg>
        <svg className="chart-plot" width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ marginLeft: -padL }}>
          {typeof children === "function" ? children(active) : children}
          {active != null && renderTooltip && (
            <line className="chart-guide" x1={anchorX} x2={anchorX} y1={plotTop} y2={plotBottom} />
          )}
          {renderTooltip && columns.map((x, i) => {
            const left = Math.max(padL, x - step / 2);
            const right = Math.min(width, x + step / 2);
            const title = renderTooltip(i).title;
            return (
              <rect
                key={i} className="chart-col" x={left} y={plotTop} width={Math.max(0, right - left)} height={Math.max(0, plotBottom - plotTop)}
                role="button" tabIndex={0} aria-label={`Lihat nilai ${title}`} aria-pressed={active === i}
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setActive(i); }}
                onClick={() => setActive((cur) => (cur === i ? null : i))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive((cur) => (cur === i ? null : i)); }
                }}
              />
            );
          })}
        </svg>
        {tooltip && (
          <div
            className="chart-tooltip" role="status"
            style={{ left: tooltipLeft(anchorX, width, TOOLTIP_WIDTH), width: TOOLTIP_WIDTH, maxHeight: Math.max(80, height - 16) }}
          >
            <div className="chart-tooltip-title">{tooltip.title}</div>
            {tooltip.rows.map((r) => (
              <div className="chart-tooltip-row" key={r.key || r.label}>
                <span className="chart-tooltip-dot" style={{ background: r.color }} />
                <span className="chart-tooltip-label">{r.label}</span>
                <span className="chart-tooltip-value">{r.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
