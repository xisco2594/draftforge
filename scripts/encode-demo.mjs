#!/usr/bin/env node
/**
 * Encodes the silent, captioned demo video from the frames written by: node scripts/capture-demo.mjs --frames <dir>
 * Usage: node scripts/encode-demo.mjs --frames <dir> [--out docs/demo/draftforge-demo.mp4] [--font /path/to/font.ttf]
 * Needs ffmpeg (with drawtext) on PATH. Captions come from docs/demo/storyboard.json and are drawn by ffmpeg ONLY in the video:
 * they are overlays, not part of the app. Afterwards review the video and run: node scripts/media-manifest.mjs --write
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const frames = resolve(arg("--frames", "demo-frames"));
const out = resolve(arg("--out", "docs/demo/draftforge-demo.mp4"));
const font = arg("--font", ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/segoeui.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf"].find((p) => existsSync(p)) ?? "");
const storyboard = JSON.parse(readFileSync(resolve("docs/demo/storyboard.json"), "utf8"));
if (!font) {
  console.error("encode: no font found; pass --font <ttf>");
  process.exit(2);
}
const tmp = mkdtempSync(join(tmpdir(), "df-encode-"));
const inputs = [];
const filters = [];
storyboard.frames.forEach((f, i) => {
  const png = join(frames, `${f.id}.png`);
  if (!existsSync(png)) {
    console.error(`encode: missing frame ${png}`);
    process.exit(2);
  }
  const txt = join(tmp, `c${i}.txt`);
  writeFileSync(txt, f.caption);
  inputs.push("-loop", "1", "-t", String(f.seconds), "-framerate", "25", "-i", png);
  const esc = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:");
  filters.push(`[${i}:v]scale=1920:1080,format=yuv420p,drawtext=expansion=none:fontfile='${esc(font)}':textfile='${esc(txt)}':fontcolor=white:fontsize=38:box=1:boxcolor=black@0.72:boxborderw=20:x=(w-text_w)/2:y=h-120[v${i}]`);
});
const concat = storyboard.frames.map((_, i) => `[v${i}]`).join("") + `concat=n=${storyboard.frames.length}:v=1:a=0,format=yuv420p[v]`;
mkdirSync(resolve(out, ".."), { recursive: true });
const res = spawnSync("ffmpeg", ["-y", ...inputs, "-filter_complex", [...filters, concat].join(";"), "-map", "[v]", "-r", "25", "-c:v", "libx264", "-crf", "23", "-preset", "medium", "-movflags", "+faststart", out], { stdio: "inherit" });
if (res.status !== 0) process.exit(res.status ?? 1);
console.log(`encode: wrote ${out}`);
