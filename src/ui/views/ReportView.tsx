import { useMemo, useRef, useState } from "react";
import { buildReportModel, reportToHtml, reportToJson, reportToMarkdown, type ReportModel } from "../../report/matchPrep.ts";
import { downloadText, openHtmlInNewTab } from "../download.ts";
import { Card, PreviewPre, ScrollRegion, TableScroll } from "../kit.tsx";
import { useStore } from "../store.tsx";

type Tab = "preview" | "md" | "html" | "json";

function ReportPreview({ model }: { model: ReportModel }) {
  return (
    <ScrollRegion label="Report preview" className="report-preview" testId="report-preview">
      <h3 className="report-preview-title">{model.title}</h3>
      <ul className="report-meta">
        {model.meta.map(([k, v]) => (
          <li key={k}>
            <strong>{k}:</strong> {v}
          </li>
        ))}
      </ul>
      {model.sections.map((section) => (
        <section key={section.heading} className="report-section">
          <h3>{section.heading}</h3>
          {(section.paragraphs ?? []).map((p, i) => (
            <p key={`${section.heading}-p-${i}`}>{p}</p>
          ))}
          {section.table && (
            <TableScroll label={section.heading}>
              <table className="data">
                <thead>
                  <tr>
                    {section.table.head.map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row, i) => (
                    <tr key={`${section.heading}-${i}`}>
                      {row.map((cell, j) => (
                        <td key={`${i}-${j}`}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {(section.bullets ?? []).length > 0 && (
            <ul>
              {(section.bullets ?? []).map((b, i) => (
                <li key={`${section.heading}-b-${i}`}>{b}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="muted small">{model.legal}</p>
    </ScrollRegion>
  );
}

export function ReportView() {
  const { state } = useStore();
  const [tab, setTab] = useState<Tab>("preview");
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
          Export report: review the rendered preview, then download Markdown, HTML or JSON. The report is built from the current series, the pool state, the rival tendencies (with n and 95% Wilson intervals and evidence series ids), the selected what-if ban and the Draft Edge breakdown. Everything is generated in your browser.
        </p>
        <div className="tabs" role="tablist" aria-label="Report preview format">
          {(
            [
              ["preview", "Preview"],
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
        {tab === "preview" && <ReportPreview model={model} />}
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
