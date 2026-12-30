#!/usr/bin/env node
/**
 * Dump document.body.textContent for the 7 app views from a built dist/.
 * Usage: node scripts/textcontent-views.mjs <dist-dir> <out-dir>
 * textContent is used on purpose: innerText would apply CSS text-transform.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { findChrome, openPage, serveDir } from "./chrome-lib.mjs";

const dist = resolve(process.argv[2] || "dist");
const out = resolve(process.argv[3] || "/tmp/df-textcontent");
const views = [
  ["board", "/#/board"],
  ["pool", "/#/pool"],
  ["tendencies", "/#/tendencies"],
  ["whatif", "/#/whatif"],
  ["edge", "/#/edge"],
  ["report", "/#/report"],
  ["data", "/#/data"],
];

const chrome = findChrome();
if (!chrome) {
  console.error("textcontent-views: no Chrome found");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const server = await serveDir(dist);
try {
  for (const [name, path] of views) {
    const page = await openPage(chrome, server.url + path, { width: 1920, height: 1080, mobile: false, settleMs: 800 });
    const text = await page.evaluate("document.body.textContent");
    writeFileSync(`${out}/${name}.txt`, text);
    console.log(`${name}\t${text.length}`);
    await page.close();
  }
} finally {
  await server.close();
}
