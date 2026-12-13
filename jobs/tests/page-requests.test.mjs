// Never hammer anything, watched at run time: each page that uses sources.json is
// opened in headless Edge, muted, for two minutes, and every request it makes is
// recorded. The test fails if any goes anywhere but a stream line's host, the
// site's own files (its code, type and map geometry are in vendor/), or the data
// branch. No CDN: a blocker or a browser's protections can refuse one, and the page
// goes blank. A request to anywhere else is blocked before it leaves the machine,
// so a page that would poll a source is caught without polling it.
//
//     node --test jobs/tests/
//
// Needs Microsoft Edge (EDGE names it if it is not in the usual place).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REGISTRY = JSON.parse(readFileSync(join(ROOT, 'sources.json'), 'utf8'));
const PAGES = [...new Set(REGISTRY.sources.flatMap((line) => line.pages))].sort();
const WATCH_MS = 2 * 60 * 1000;
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const streamHosts = new Set(REGISTRY.sources.filter((l) => l.kind === 'stream').flatMap((l) => l.endpoint.map((e) => new URL(e).host)));
const DATA = 'https://raw.githubusercontent.com/moonlockwood/pages/data/';

/** Whether a page may ask this address: a stream's host, the site's own files, the data branch. */
export function allowed(url, own) {
  const u = new URL(url);
  if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
  if (url.startsWith(own)) return true;
  if (streamHosts.has(u.host)) return true;
  return url.startsWith(DATA);
}

function serve() {
  const server = createServer((request, response) => {
    const path = normalize(join(ROOT, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    const file = path.endsWith('\\') || path.endsWith('/') ? join(path, 'index.html') : path;
    if (!file.startsWith(ROOT) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** One DevTools connection: send(method, params) and on(method, fn). */
async function devtools(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  const handlers = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)?.(message), waiting.delete(message.id);
    else handlers.get(message.method)?.(message.params);
  };
  return {
    send: (method, params = {}) => new Promise((resolve) => (waiting.set(++id, resolve), socket.send(JSON.stringify({ id, method, params })))),
    on: (method, fn) => handlers.set(method, fn),
    close: () => socket.close(),
  };
}

async function watch(page) {
  const server = await serve();
  const own = `http://127.0.0.1:${server.address().port}/`; // the site's own files, any page's
  const profile = mkdtempSync(join(tmpdir(), 'page-requests-'));
  const edge = spawn(EDGE, [
    '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', `--user-data-dir=${profile}`,
    '--remote-debugging-port=0', 'about:blank',
  ], { stdio: 'ignore' });
  const asked = [];
  const outside = [];
  try {
    let port = null;
    for (let i = 0; i < 100 && !port; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const file = join(profile, 'DevToolsActivePort');
      if (existsSync(file)) port = readFileSync(file, 'utf8').split('\n')[0].trim() || null;
    }
    assert.ok(port, 'Edge did not open its DevTools port');
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    const tab = await devtools(target.webSocketDebuggerUrl);
    const record = (url, how) => {
      asked.push(url);
      if (!allowed(url, own)) outside.push(`${how} ${url}`);
    };
    tab.on('Fetch.requestPaused', ({ requestId, request }) => {
      record(request.url, request.method);
      if (allowed(request.url, own)) tab.send('Fetch.continueRequest', { requestId });
      else tab.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    });
    tab.on('Network.webSocketCreated', ({ url }) => record(url, 'WebSocket'));
    await tab.send('Network.enable');
    await tab.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await tab.send('Page.navigate', { url: `${own}${page}/` });
    await new Promise((r) => setTimeout(r, WATCH_MS));
    const browser = await devtools((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
    await browser.send('Browser.close');
    tab.close();
    browser.close();
  } finally {
    await new Promise((resolve) => (edge.exitCode != null ? resolve() : edge.once('exit', resolve)));
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  return { asked, outside };
}

for (const page of PAGES) {
  test(`${page} asks only streams, the site's own files and the data branch`, { timeout: WATCH_MS + 60_000 }, async () => {
    const { asked, outside } = await watch(page);
    const hosts = [...new Set(asked.map((u) => new URL(u).host))].sort();
    console.log(`${page}: ${asked.length} requests over ${WATCH_MS / 1000} s, to ${hosts.join(', ')}`);
    assert.ok(asked.length > 0, 'the page asked nothing: it did not load');
    assert.deepEqual([...new Set(outside)], [], `${page} asked outside sources.json`);
  });
}
