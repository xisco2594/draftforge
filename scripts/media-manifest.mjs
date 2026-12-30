#!/usr/bin/env node
/**
 * Pins every file under docs/screens, docs/screenshots and docs/demo in docs/media-manifest.json (sha256 + size).
 * Usage: node scripts/media-manifest.mjs           check only (exit 1 on any difference)
 *        node scripts/media-manifest.mjs --write   rewrite the manifest AFTER you have looked at the media
 * Pinning is change control, not content recognition: a human must confirm that the media shows only the synthetic pack.
 */
import { statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { MEDIA_MANIFEST, listMediaFiles, mediaManifestViolations, sha256File } from "./guard-rules.mjs";

const argv = process.argv.slice(2);
const i = argv.indexOf("--root");
const root = resolve(i >= 0 && argv[i + 1] ? argv[i + 1] : process.cwd());

if (argv.includes("--write")) {
  const files = {};
  for (const rel of listMediaFiles(root)) {
    const abs = join(root, rel);
    files[rel] = { sha256: sha256File(abs), bytes: statSync(abs).size };
  }
  const doc = {
    note: "Reviewed media: every file below was captured from the built app on the 100% synthetic pack (fictional champions and teams, generated glyphs). Regenerate with scripts/media-manifest.mjs --write only after reviewing the new media.",
    files,
  };
  writeFileSync(join(root, MEDIA_MANIFEST), JSON.stringify(doc, null, 2) + "\n");
  console.log(`media-manifest: wrote ${Object.keys(files).length} entries to ${MEDIA_MANIFEST}`);
} else {
  const v = mediaManifestViolations(root);
  if (v.length > 0) {
    console.error(`media-manifest: FAIL (${v.length})`);
    for (const x of v) console.error(`  - ${x}`);
    process.exit(1);
  }
  console.log(`media-manifest: OK (${listMediaFiles(root).length} media files match ${MEDIA_MANIFEST})`);
}
