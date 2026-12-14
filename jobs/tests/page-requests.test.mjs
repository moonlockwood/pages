// Never hammer anything, watched at run time: each page that uses sources.json is
// opened in headless Edge, muted, for two minutes, and every request made by it and
// by every worker it starts (dedicated, shared or service) is recorded. The test
// fails if any goes anywhere but a stream line's host, the site's own files (its
// code, type and map geometry are in vendor/), or the data branch. No CDN: a
// blocker or a browser's protections can refuse one, and the page goes blank. A
// request to anywhere else is blocked before it leaves the machine, so a page that
// would poll a source is caught without polling it.
//
// One more test proves the watch: a broken page, written to a folder of its own for
// the test and never served with the pages, starts a dedicated, a shared and a
// service worker, and each asks an unregistered host. All three must be caught.
//
//     node --test jobs/tests/
//
// Needs Microsoft Edge (EDGE names it if it is not in the usual place).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

function serve(root = ROOT) {
  const server = createServer((request, response) => {
    const path = normalize(join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    const file = path.endsWith('\\') || path.endsWith('/') ? join(path, 'index.html') : path;
    if (!file.startsWith(root) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** One DevTools connection to the browser: send(method, params, session) and on(method, fn(params, session)). */
async function devtools(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  const handlers = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)?.(message), waiting.delete(message.id);
    else handlers.get(message.method)?.(message.params, message.sessionId);
  };
  return {
    send: (method, params = {}, sessionId) => new Promise((resolve) => (waiting.set(++id, resolve), socket.send(JSON.stringify({ id, method, params, sessionId })))),
    on: (method, fn) => handlers.set(method, fn),
    close: () => socket.close(),
  };
}

/**
 * Watch one page and everything it starts. The browser attaches to every target
 * as it is made, paused before it runs: the page, and any dedicated, shared or
 * service worker (and a worker's own workers). Each one's requests are
 * intercepted before it is let run (a dedicated worker's through its page), so
 * a worker that would poll a source is caught as surely as the page.
 */
async function watch(page, { root = ROOT, ms = WATCH_MS } = {}) {
  const server = await serve(root);
  const own = `http://127.0.0.1:${server.address().port}/`; // the site's own files, any page's
  const profile = mkdtempSync(join(tmpdir(), 'page-requests-'));
  const edge = spawn(EDGE, [
    '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', `--user-data-dir=${profile}`,
    '--disable-extensions', '--disable-component-extensions-with-background-pages', // the browser's own workers are not the page's
    '--remote-debugging-port=0', 'about:blank',
  ], { stdio: 'ignore' });
  const asked = [];
  const outside = [];
  const targets = new Map(); // session: target type
  try {
    let port = null;
    for (let i = 0; i < 100 && !port; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const file = join(profile, 'DevToolsActivePort');
      if (existsSync(file)) port = readFileSync(file, 'utf8').split('\n')[0].trim() || null;
    }
    assert.ok(port, 'Edge did not open its DevTools port');
    const browser = await devtools((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
    const record = (url, how) => {
      asked.push(url);
      if (!allowed(url, own)) outside.push(`${how} ${url}`);
    };
    let pageSession = null;
    const attached = new Promise((resolve) => {
      browser.on('Target.attachedToTarget', async ({ sessionId, targetInfo }) => {
        targets.set(sessionId, targetInfo.type);
        const send = (method, params) => browser.send(method, params, sessionId);
        // interception first, while it waits; a dedicated worker has no Fetch of its own: its page's carries its requests
        await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
        send('Runtime.runIfWaitingForDebugger');
        send('Network.enable');
        if (targetInfo.type === 'page' && !pageSession) resolve((pageSession = sessionId));
      });
    });
    browser.on('Fetch.requestPaused', ({ requestId, request }, session) => {
      record(request.url, request.method);
      if (allowed(request.url, own)) browser.send('Fetch.continueRequest', { requestId }, session);
      else browser.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, session);
    });
    browser.on('Network.webSocketCreated', ({ url }) => record(url, 'WebSocket'));
    await browser.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await browser.send('Page.navigate', { url: `${own}${page}/` }, await attached);
    await new Promise((r) => setTimeout(r, ms));
    await browser.send('Browser.close');
    browser.close();
  } finally {
    await new Promise((resolve) => (edge.exitCode != null ? resolve() : edge.once('exit', resolve)));
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  return { asked, outside, workers: [...targets.values()].filter((t) => t !== 'page') };
}

for (const page of PAGES) {
  test(`${page} asks only streams, the site's own files and the data branch`, { timeout: WATCH_MS + 60_000 }, async () => {
    const { asked, outside, workers } = await watch(page);
    const hosts = [...new Set(asked.map((u) => new URL(u).host))].sort();
    console.log(`${page}: ${asked.length} requests over ${WATCH_MS / 1000} s, ${workers.length ? `workers watched: ${workers.join(', ')}` : 'no worker'}, to ${hosts.join(', ')}`);
    assert.ok(asked.length > 0, 'the page asked nothing: it did not load');
    assert.deepEqual([...new Set(outside)], [], `${page} asked outside sources.json`);
  });
}

// the broken copy: written for the test into a folder of its own, never served with the pages
const BROKEN = {
  'index.html': "<!doctype html><title>a page whose workers poll</title><script>new Worker('dedicated.js'); new SharedWorker('shared.js'); navigator.serviceWorker.register('service.js');</script>",
  'dedicated.js': "fetch('https://dedicated.unregistered.invalid/poll').catch(() => {});",
  'shared.js': "fetch('https://shared.unregistered.invalid/poll').catch(() => {});",
  'service.js': "fetch('https://service.unregistered.invalid/poll').catch(() => {});",
};
test('a page whose workers ask an unregistered host is caught', { timeout: 60_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'broken-page-'));
  try {
    mkdirSync(join(root, 'broken'));
    for (const [name, text] of Object.entries(BROKEN)) writeFileSync(join(root, 'broken', name), text);
    const { outside } = await watch('broken', { root, ms: 8000 });
    const hosts = [...new Set(outside.map((o) => new URL(o.split(' ').pop()).host))].sort();
    console.log(`broken copy: caught ${hosts.join(', ') || 'nothing'}`);
    assert.deepEqual(hosts, ['dedicated.unregistered.invalid', 'service.unregistered.invalid', 'shared.unregistered.invalid']);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
