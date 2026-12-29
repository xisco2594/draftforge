import { useMemo, useRef, useState } from "react";
import { buildReportModel, reportToHtml, reportToJson, reportToMarkdown } from "../../report/matchPrep.ts";
import { downloadText, openHtmlInNewTab } from "../download.ts";
import { Card, PreviewPre } from "../kit.tsx";
import { useStore } from "../store.tsx";

type Tab = "md" | "html" | "json";

export function ReportView() {
  const { state } = useStore();
  const [tab, setTab] = useState<Tab>("md");
  const [generatedOn, setGeneratedOn] = useState(() => `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
  const frame = useRef<HTMLIFrameElement>(null);
  const model = useMemo(() => buildReportModel(state, generatedOn), [state, generatedOn]);
  const md = useMemo(() => reportToMarkdown(model), [model]);
  const html = useMemo(() => reportToHtml(model), [model]);
  const json = useMemo(() => reportToJson(model), [model]);
  const base = `draftforge-match-prep-${state.series.seriesId}`;
  return (
    <div className="stack">
      <Card
        title="Match-Prep Report"
        actions={
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={() => downloadText(`${base}.md`, "text/markdown", md)}>
              Download Markdown (.md)
            </button>
            <button type="button" className="btn" onClick={() => downloadText(`${base}.html`, "text/html", html)}>
              Download HTML
            </button>
            <button type="button" className="btn" onClick={() => downloadText(`${base}.json`, "application/json", json)}>
              Download JSON
            </button>
            <button type="button" className="btn" onClick={() => openHtmlInNewTab(html)}>
              Open printable HTML
            </button>
            <button type="button" className="btn" onClick={() => frame.current?.contentWindow?.print()} disabled={tab !== "html"} title="Switch to the HTML preview first">
              Print / save as PDF
            </button>
            <button type="button" className="btn" onClick={() => setGeneratedOn(`${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`)}>
              Refresh
            </button>
          </div>
        }
      >
        <p className="muted">
          Export report: download Markdown first, then switch to Printable HTML if you need a print layout. The report is built from the current series, the pool state, the rival tendencies (with n and 95% Wilson intervals and evidence series ids), the selected what-if ban and the Draft Edge breakdown. Everything is generated in your browser.
        </p>
        <div className="tabs" role="tablist" aria-label="Report preview format">
          {(
            [
              ["md", "Markdown"],
              ["html", "Printable HTML"],
              ["json", "JSON"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === "md" && (
          <PreviewPre testId="report-md" label="Markdown report preview">
            {md}
          </PreviewPre>
        )}
        {tab === "json" && (
          <PreviewPre testId="report-json" label="JSON report preview">
            {json}
          </PreviewPre>
        )}
        {tab === "html" && <iframe ref={frame} className="preview-frame" title="Printable report preview" sandbox="allow-same-origin allow-modals" srcDoc={html} />}
      </Card>
    </div>
  );
}
