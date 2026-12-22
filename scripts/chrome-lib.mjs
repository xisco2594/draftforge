/**
 * Shared helpers for scripts/smoke-demo.mjs and scripts/capture-demo.mjs: locate Chrome/Chromium/Edge, serve dist/ over
 * local HTTP (module scripts do not load from file://) and run headless Chrome. No npm dependency: it drives the browser's own CLI.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

export function findChrome() {
  const candidates = [
    process.env.DRAFTFORGE_CHROME,
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".mp4": "video/mp4", ".png": "image/png" };

/** Serves a built folder (dist/) on 127.0.0.1 with an ephemeral port. Returns { url, close }. */
export function serveDir(dir) {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
    if (path === "/favicon.ico") {
      res.writeHead(204).end();
      return;
    }
    const file = normalize(join(root, path === "/" ? "index.html" : path));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      ok({ url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

/** Runs headless Chrome with the given extra args and URL; resolves { code, stdout, stderr }. */
export function runChrome(chrome, args, url, timeoutMs = 60_000) {
  return new Promise((ok, fail) => {
    const profile = join(process.env.TEMP ?? process.env.TMPDIR ?? "/tmp", `draftforge-chrome-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
    const child = spawn(
      chrome,
      ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions", "--mute-audio", `--user-data-dir=${profile}`, ...args, url],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`chrome timed out after ${timeoutMs} ms for ${url}`));
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      ok({ code, stdout, stderr });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      fail(e);
    });
  });
}

/**
 * Drives headless Chrome over the DevTools protocol (Node 22 global WebSocket, no dependency) so a page can be opened at an
 * exact viewport (headless Chrome refuses window widths below ~500 px) and measured. Returns { evaluate, screenshot, close }.
 */
export async function openPage(chrome, url, { width = 1440, height = 900, mobile = false, settleMs = 1500 } = {}) {
  const profile = join(process.env.TEMP ?? process.env.TMPDIR ?? "/tmp", `draftforge-cdp-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  const child = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--mute-audio", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  const wsUrl = await new Promise((ok, fail) => {
    let buf = "";
    const timer = setTimeout(() => fail(new Error("chrome did not report a DevTools endpoint")), 20_000);
    child.stderr.on("data", (d) => {
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) {
        clearTimeout(timer);
        ok(m[1]);
      }
    });
    child.on("error", fail);
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => {
    ws.onopen = ok;
    ws.onerror = () => fail(new Error("DevTools websocket failed"));
  });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { ok, fail } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? fail(new Error(JSON.stringify(msg.error))) : ok(msg.result);
    } else if (msg.method) listeners.forEach((l) => { l(msg); });
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, fail) => {
      const n = ++id;
      pending.set(n, { ok, fail });
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  await call("Page.enable");
  await call("Runtime.enable");
  const consoleErrors = [];
  listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") consoleErrors.push(m.params.exceptionDetails?.exception?.description ?? "exception");
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  });
  await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const loaded = new Promise((ok) => listeners.push((m) => m.sessionId === sessionId && m.method === "Page.loadEventFired" && ok()));
  await call("Page.navigate", { url });
  await loaded;
  await new Promise((r) => setTimeout(r, settleMs));
  const evaluate = async (expression) => {
    const r = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  };
  return {
    evaluate,
    consoleErrors,
    async screenshot(file) {
      const m = await call("Page.getLayoutMetrics");
      const h = Math.ceil(m.cssContentSize?.height ?? m.contentSize.height);
      await call("Emulation.setDeviceMetricsOverride", { width, height: h, deviceScaleFactor: 1, mobile });
      await new Promise((r) => setTimeout(r, 300));
      const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      writeFileSync(file, Buffer.from(data, "base64"));
      return { width, height: h };
    },
    /** Screenshot of exactly the current viewport (what a viewer of the demo video sees), after optionally scrolling to scrollY. */
    async viewport(file, scrollY = 0) {
      await evaluate(`window.scrollTo(0, ${Number(scrollY)})`);
      await new Promise((r) => setTimeout(r, 400));
      const { data } = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(file, Buffer.from(data, "base64"));
      return { width, height };
    },
    async close() {
      try {
        await send("Browser.close");
      } catch {
        /* already closing */
      }
      ws.close();
      child.kill();
    },
  };
}
