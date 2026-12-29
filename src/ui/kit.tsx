import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RIOT_LEGAL_NOTICE } from "../legal.ts";
import type { Champion } from "../engine/types.ts";
import type { WilsonEstimate } from "../engine/types.ts";
import { renderChampionGlyphSvg } from "../synth/index.ts";

/** Generated geometric champion glyph (escaped SVG built in code by src/synth/glyph.ts). */
export function Glyph({
  champion,
  size = 36,
  decorative = false,
  className,
}: {
  champion: Pick<Champion, "id" | "name" | "primaryRole">;
  size?: number;
  /** Hide from assistive tech when the champion name is already rendered next to the glyph (avoids announcing it twice). */
  decorative?: boolean;
  className?: string;
}) {
  const svg = useMemo(() => renderChampionGlyphSvg(champion, size), [champion, size]);
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated in code by renderChampionGlyphSvg and every user-supplied string (champion name) goes through escapeXml in src/synth/glyph.ts.
  const classes = ["glyph", "glyph-art", className].filter(Boolean).join(" ");
  return <span className={classes} style={{ width: size, height: size }} aria-hidden={decorative ? true : undefined} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Bar({
  value,
  max = 1,
  tone = "cyan",
  label,
  against,
}: {
  value: number;
  max?: number;
  tone?: "cyan" | "amber" | "red" | "green";
  label: string;
  /** Colour of the remaining track, for a two-sided comparison (value vs. the rest) such as Blue vs. Red. */
  against?: "amber";
}) {
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={against ? `bar bar-vs-${against}` : "bar"} role="img" aria-label={label}>
      <div className={`bar-fill tone-${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Diverging bar: positive favours Blue (cyan, right), negative favours Red (amber, left). */
export function DivergingBar({ value, scale, label }: { value: number; scale: number; label: string }) {
  const pct = scale <= 0 ? 0 : Math.min(50, (Math.abs(value) / scale) * 50);
  return (
    <div className="dbar" role="img" aria-label={label}>
      <div className="dbar-axis" />
      <div
        className={value >= 0 ? "dbar-fill dbar-blue" : "dbar-fill dbar-red"}
        style={value >= 0 ? { left: "50%", width: `${pct}%` } : { right: "50%", width: `${pct}%` }}
      />
    </div>
  );
}

/** 95% Wilson interval drawn on a 0..1 track with a marker at the observed proportion. */
export function WilsonRange({ est }: { est: WilsonEstimate }) {
  const lo = Math.max(0, est.lower) * 100;
  const hi = Math.min(1, est.upper) * 100;
  return (
    <div
      className={est.insufficientSample ? "wilson low-n" : "wilson"}
      role="img"
      aria-label={`Observed ${(est.proportion * 100).toFixed(1)} percent, 95 percent Wilson interval ${lo.toFixed(1)} to ${hi.toFixed(1)} percent, n equals ${est.total}`}
    >
      <div className="wilson-range" style={{ left: `${lo}%`, width: `${Math.max(1, hi - lo)}%` }} />
      <div className="wilson-mark" style={{ left: `${est.proportion * 100}%` }} />
    </div>
  );
}

export function fmtPct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

/** True while the element actually scrolls (content wider/taller than the box). Re-measured after every render and on resize. */
function useOverflows<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  });
  return [ref, overflows] as const;
}

/**
 * Horizontal scroll container for wide tables. It joins the tab order only while it really scrolls, so keyboard users can
 * scroll it without a mouse (WCAG 2.1.1, axe scrollable-region-focusable) and are not given dead tab stops otherwise.
 */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  const [ref, scrolls] = useOverflows<HTMLElement>();
  return (
    <section ref={ref} className="table-scroll" aria-label={label} tabIndex={scrolls ? 0 : undefined}>
      {children}
    </section>
  );
}

/** Scrollable <pre> preview (report Markdown / JSON): focusable and named for the same reason as TableScroll. */
export function PreviewPre({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  const [ref, scrolls] = useOverflows<HTMLPreElement>();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a scrollable <pre> needs a named region role; there is no semantic element for it.
    <pre ref={ref} className="preview" data-testid={testId} tabIndex={scrolls ? 0 : undefined} role="region" aria-label={label}>
      {children}
    </pre>
  );
}

/** Scrollable report preview: same keyboard contract as PreviewPre. */
export function ScrollRegion({
  label,
  className,
  testId,
  children,
}: {
  label: string;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const [ref, scrolls] = useOverflows<HTMLElement>();
  return (
    <article ref={ref} className={className} data-testid={testId} tabIndex={scrolls ? 0 : undefined} role="region" aria-label={label}>
      {children}
    </article>
  );
}

export function Badge({ tone, children }: { tone: "cyan" | "amber" | "red" | "green" | "grey"; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Official Riot notice. Rendered by the app shell, so it appears in every view. */
export function LegalFooter() {
  return (
    <footer className="legal-footer" data-testid="riot-legal-footer">
      <p>{RIOT_LEGAL_NOTICE}</p>
      <p className="muted">
        DraftForge is an independent open-source project (MIT). The public demo uses 100% synthetic, fictional champions and teams with
        generated geometric glyphs; imported data never leaves your browser.
      </p>
    </footer>
  );
}
