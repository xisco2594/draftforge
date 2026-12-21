#!/usr/bin/env node
/**
 * Smoke test of the BUILT app (dist/): serves dist/ locally, loads every route in headless Chrome and checks, for each one,
 * that the right view is mounted, there is exactly one h1 and one main landmark, the Riot legal notice is on the page,
 * the document title follows the route, and the browser console shows no errors. It also loads each ?demo= scenario.
 * Static checks (assets resolve, bundle carries the notice) run even without a browser.
 * Usage: npm run build && npm run smoke       (set SMOKE_REQUIRE_BROWSER=1 to fail when no Chrome is found, as CI does)
 *        DRAFTFORGE_CHROME=/path/to/chrome overrides browser discovery.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { findChrome, openPage, runChrome, serveDir } from "./chrome-lib.mjs";

const ROUTES = [
  ["board", "Series Board"],
  ["pool", "Pool Pressure"],
  ["tendencies", "Tendencies"],
  ["whatif", "What-if Ban"],
  ["edge", "Draft Edge"],
  ["report", "Match-Prep Report"],
  ["data", "Data & Import"],
];
const DEMOS = ["game2-locks", "edge-midgame", "pool-alert", "whatif-insufficient"];
const LEGAL_SNIPPET = "isn't endorsed by Riot Games";

const dist = resolve(process.cwd(), "dist");
const failures = [];
const note = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " - " + detail : ""}`);
  if (!ok) failures.push(label + (detail ? ": " + detail : ""));
};

if (!existsSync(join(dist, "index.html"))) {
  console.error("smoke: dist/index.html not found. Run: npm run build");
  process.exit(2);
}

const server = await serveDir(dist);
try {
  // Static checks (no browser)
  const index = await (await fetch(server.url + "/")).text();
  const assets = [...index.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
  note(assets.length >= 2, "index.html references its js and css assets with relative paths (base './')", assets.join(", "));
  for (const a of assets) {
    const res = await fetch(server.url + "/" + a.replace(/^\.\//, ""));
    note(res.status === 200, `asset ${a} is served (200)`, String(res.status));
  }
  const js = readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dist, "assets", f), "utf8")).join("\n");
  note(js.includes(LEGAL_SNIPPET), "built bundle contains the official Riot legal notice");
  note(!/<img/i.test(index), "index.html has no <img> (glyphs are generated in code)");

  const chrome = findChrome();
  if (!chrome) {
    if (process.env.SMOKE_REQUIRE_BROWSER === "1") note(false, "a Chrome/Chromium/Edge binary is available", "set DRAFTFORGE_CHROME");
    else console.warn("WARN  no Chrome/Chromium/Edge found: browser checks SKIPPED (set DRAFTFORGE_CHROME or SMOKE_REQUIRE_BROWSER=1 to require them)");
  } else {
    console.log(`browser: ${chrome}`);
    const load = async (path) => {
      const { stdout, stderr } = await runChrome(chrome, ["--virtual-time-budget=6000", "--dump-dom", "--enable-logging=stderr", "--v=0"], server.url + path);
      const consoleErrors = stderr.split(/\r?\n/).filter((l) => /:ERROR:CONSOLE|Uncaught|Failed to load resource/.test(l));
      return { dom: stdout, consoleErrors };
    };
    for (const [id, label] of ROUTES) {
      const { dom, consoleErrors } = await load(`/#/${id}`);
      const ok =
        dom.includes(`data-route="${id}"`) &&
        (dom.match(/<h1[ >]/g) ?? []).length === 1 &&
        (dom.match(/<main[ >]/g) ?? []).length === 1 &&
        dom.includes('data-testid="riot-legal-footer"') &&
        dom.includes(LEGAL_SNIPPET) &&
        dom.includes(`<title>${label.replace("&", "&amp;")} - DraftForge</title>`);
      note(ok, `route #/${id} renders (view, h1, main, legal notice, title "${label} - DraftForge")`);
      note(consoleErrors.length === 0, `route #/${id} has no console errors`, consoleErrors.slice(0, 2).join(" | "));
    }
    for (const demo of DEMOS) {
      const { dom, consoleErrors } = await load(`/?demo=${demo}#/board`);
      note(dom.includes(`Demo scenario &quot;${demo}&quot;`) || dom.includes(`Demo scenario "${demo}"`), `?demo=${demo} loads its scenario`);
      note(consoleErrors.length === 0, `?demo=${demo} has no console errors`, consoleErrors.slice(0, 2).join(" | "));
    }
    // Responsive: no horizontal page overflow and a sane tap-target size at phone and desktop widths, on every route.
    for (const [width, mobile] of [[390, true], [1440, false]]) {
      for (const [id] of ROUTES) {
        const page = await openPage(chrome, `${server.url}/?demo=game2-locks#/${id}`, { width, height: 844, mobile });
        try {
          const m = await page.evaluate(`(() => { const de = document.documentElement; const btn = [...document.querySelectorAll("a.nav-link,button.btn")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0); return { sw: de.scrollWidth, cw: de.clientWidth, minTap: btn.length ? Math.min(...btn.map((r) => Math.min(r.width, r.height))) : 99 }; })()`);
          note(m.sw <= m.cw + 1, `#/${id} at ${width}px: no horizontal page overflow`, `scrollWidth ${m.sw} vs ${m.cw}`);
          note(m.minTap >= 32, `#/${id} at ${width}px: buttons and nav links are at least 32 px tall`, `smallest ${Math.round(m.minTap)} px`);
          note(page.consoleErrors.length === 0, `#/${id} at ${width}px: no runtime errors`, page.consoleErrors.slice(0, 1).join(" | "));
        } finally {
          await page.close();
        }
      }
    }
    const edge = await load("/?demo=edge-midgame#/edge");
    note(/Heuristic edge index \(not a win probability\)/.test(edge.dom) && !/win probability:|Win probability<\/|probability = /.test(edge.dom), "Draft Edge view labels the number as a heuristic index, not a probability");
  }
} finally {
  await server.close();
}

if (failures.length > 0) {
  console.error(`\nsmoke: FAIL (${failures.length})`);
  process.exit(1);
}
console.log("\nsmoke: OK");
