#!/usr/bin/env node
/**
 * Captures the README screenshots from the BUILT app (dist/) with headless Chrome, on the synthetic pack only.
 * Usage: npm run build && node scripts/capture-demo.mjs [--out docs/screens] [--only edge,pool] [--list]
 * Then LOOK at the images, and pin them with: node scripts/media-manifest.mjs --write
 * Mobile shots use real device-metrics emulation over the DevTools protocol (headless Chrome refuses windows narrower than ~500 px).
 * Scenarios come from ?demo=... (src/app/demo.ts), so every shot is reproducible; nothing is injected into the page.
 * Video frames: node scripts/capture-demo.mjs --frames <dir> writes one 1920x1080 viewport PNG per storyboard entry
 * (docs/demo/storyboard.json); node scripts/encode-demo.mjs --frames <dir> turns them into the captioned MP4 with ffmpeg.
 * The captioned demo video (docs/demo/draftforge-demo.mp4) is encoded from the --frames output by scripts/encode-demo.mjs.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { findChrome, openPage, serveDir } from "./chrome-lib.mjs";

/** name, path (query + hash), viewport. Full page height is measured and captured. */
export const SHOTS = [
  { name: "board-game2-locks", path: "/?demo=game2-locks#/board", w: 1440, mobile: false },
  { name: "pool", path: "/?demo=pool-alert#/pool", w: 1440, mobile: false },
  { name: "tendencies-evidence", path: "/#/tendencies", w: 1440, mobile: false },
  { name: "whatif-insufficient", path: "/?demo=whatif-insufficient#/whatif", w: 1440, mobile: false },
  { name: "edge", path: "/?demo=edge-midgame#/edge", w: 1440, mobile: false },
  { name: "report", path: "/#/report", w: 1440, mobile: false },
  { name: "mobile-board", path: "/?demo=game2-locks#/board", w: 390, mobile: true },
  { name: "mobile-edge", path: "/?demo=edge-midgame#/edge", w: 390, mobile: true },
];

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
if (argv.includes("--list")) {
  for (const s of SHOTS) console.log(`${s.name}  ${s.path}  width ${s.w}${s.mobile ? " (mobile emulation)" : ""}`);
  process.exit(0);
}
const framesDir = arg("--frames", "");
const out = resolve(arg("--out", "docs/screens"));
const only = arg("--only", "")?.split(",").filter(Boolean) ?? [];
const dist = resolve("dist");
if (!existsSync(join(dist, "index.html"))) {
  console.error("capture: dist/ not found. Run: npm run build");
  process.exit(2);
}
const chrome = findChrome();
if (!chrome) {
  console.error("capture: no Chrome/Chromium/Edge found (set DRAFTFORGE_CHROME)");
  process.exit(2);
}
const server = await serveDir(dist);
if (framesDir) {
  const frames = resolve(framesDir);
  mkdirSync(frames, { recursive: true });
  const storyboard = JSON.parse(readFileSync(resolve("docs/demo/storyboard.json"), "utf8"));
  try {
    for (const f of storyboard.frames) {
      const page = await openPage(chrome, server.url + f.path, { width: 1920, height: 1080, mobile: false });
      try {
        const file = join(frames, `${f.id}.png`);
        await page.viewport(file, f.scrollY ?? 0);
        console.log(`frame ${file}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await server.close();
  }
  process.exit(0);
}
mkdirSync(out, { recursive: true });
try {
  for (const s of SHOTS.filter((x) => only.length === 0 || only.includes(x.name))) {
    const file = join(out, `${s.name}.png`);
    const page = await openPage(chrome, server.url + s.path, { width: s.w, height: s.mobile ? 844 : 900, mobile: s.mobile });
    try {
      const size = await page.screenshot(file);
      console.log(`captured ${file}  (${size.width}x${size.height})`);
    } finally {
      await page.close();
    }
  }
} finally {
  await server.close();
}
