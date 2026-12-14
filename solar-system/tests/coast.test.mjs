// The 1:10m coast is 3 MB and the Earth's finer pictures 4 MB: each is asked for only when the camera is close enough
// to need it, never at load.
// Opens the page in headless Edge, muted, served from this clone, and records every request, the coast
// worker's included. The data branch is allowed through; nothing else leaves the machine.
//
//     node --test solar-system/tests/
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
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const DATA = 'https://raw.githubusercontent.com/moonlockwood/pages/data/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  const server = createServer((request, response) => {
    const path = normalize(join(ROOT, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    const file = path.endsWith('\\') || path.endsWith('/') ? join(path, 'index.html') : path;
    if (!file.startsWith(ROOT) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** The coast files and the Earth's pictures the page asks for in `ms`, opened at `hash` on a 1920 x 1080 stage. */
async function coastsAsked(hash, ms) {
  const server = await serve();
  const own = `http://127.0.0.1:${server.address().port}/`;
  const profile = mkdtempSync(join(tmpdir(), 'coast-'));
  const edge = spawn(EDGE, ['--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  const asked = [];
  try {
    let port = null;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(100);
      const file = join(profile, 'DevToolsActivePort');
      if (existsSync(file)) port = readFileSync(file, 'utf8').split('\n')[0].trim() || null;
    }
    assert.ok(port, 'Edge did not open its DevTools port');
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
    let id = 0;
    const send = (method, params = {}, sessionId) => socket.send(JSON.stringify({ id: ++id, method, params, sessionId }));
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.method === 'Target.attachedToTarget') { // the coast's worker: watch it too, and block what it may not ask
        const sid = m.params.sessionId;
        send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sid);
        send('Runtime.runIfWaitingForDebugger', {}, sid);
      }
      if (m.method === 'Fetch.requestPaused') {
        const url = m.params.request.url;
        asked.push(url);
        const ok = url.startsWith(own) || url.startsWith(DATA) || url.startsWith('data:');
        send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId: m.params.requestId } : { requestId: m.params.requestId, errorReason: 'BlockedByClient' }, m.sessionId);
      }
    };
    send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    send('Page.navigate', { url: `${own}solar-system/${hash}` });
    await sleep(ms);
    send('Browser.close');
    socket.close();
  } finally {
    await new Promise((resolve) => (edge.exitCode != null ? resolve() : edge.once('exit', resolve)));
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  return asked.map((u) => u.match(/land-(\w+)\.json/)?.[1] || u.match(/earth-(\w+-\d+)\.jpg/)?.[1]).filter(Boolean);
}

test('at load the 1:110m coast and the smaller pictures are asked, and never the 1:10m or the finer pictures', { timeout: 60_000 }, async () => {
  const files = await coastsAsked('', 15_000);
  assert.ok(files.includes('110m'), `the coast did not load: ${files}`);
  assert.ok(files.includes('day-2048') && files.includes('lights-2048'), `the pictures did not load: ${files}`);
  assert.ok(!files.includes('10m'), `the 1:10m coast was asked at load: ${files}`);
  assert.ok(!files.some((f) => f.endsWith('-8192')), `a finer picture was asked at load: ${files}`);
});

test('close to the Earth, the 1:10m coast and the finer pictures are asked', { timeout: 60_000 }, async () => {
  const files = await coastsAsked('#c=399&d=10500', 15_000);
  assert.ok(files.includes('10m'), `the 1:10m coast was not asked close in: ${files}`);
  assert.ok(files.includes('day-8192') && files.includes('lights-8192'), `the finer pictures were not asked close in: ${files}`);
});
