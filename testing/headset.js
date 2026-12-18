// A headless Meta Quest 3 for tests: headless Chrome with Meta's WebXR emulator (IWER) installed before the
// page's own code runs, driven over the Chrome DevTools Protocol. No browser automation library needed: Node 22
// has fetch and WebSocket built in.
//
//   import { launch } from 'roomxr/testing';
//   const chrome = await launch();
//   const hs = await chrome.headset('http://localhost:8080/', { mode: 'vr' });
//   await hs.enter();                       // clicks your Enter VR button (or runs your start expression)
//   console.log(await hs.evaluate('__roomkit.frames'));
//   await hs.shot('view.png');
//   await chrome.close();
//
// Needs the `iwer` package (and, for a furnished passthrough room, `@iwer/sem` and `esbuild`) installed next
// to your project. Chrome comes from $CHROME or the usual install path.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const WIN = process.platform === 'win32';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const req = createRequire(path.join(process.cwd(), 'noop.js'));   // resolve the emulator from the caller's project

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const c = WIN ? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return c.find(p => fs.existsSync(p)) ?? c[0];
}

function iwerSource() {
  try { return fs.readFileSync(req.resolve('iwer/build/iwer.min.js'), 'utf8'); }
  catch { throw new Error('roomxr/testing needs the emulator: npm i -D iwer'); }
}

/** @iwer/sem bundled into one browser module (once per version), plus a little server for it and its rooms. */
async function roomServer(port) {
  let semDir;
  try { semDir = path.dirname(req.resolve('@iwer/sem/package.json')); }
  catch { throw new Error('a room needs the synthetic environments: npm i -D @iwer/sem esbuild'); }
  const ver = JSON.parse(fs.readFileSync(path.join(semDir, 'package.json'), 'utf8')).version;
  const cache = path.join(os.tmpdir(), 'roomxr-sem'), out = path.join(cache, `sem-${ver}.js`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(cache, { recursive: true });
    const shim = path.join(cache, 'iwer-shim.js');
    fs.writeFileSync(shim, 'const I = globalThis.IWER; export const { XRRigidTransform, XRSemanticLabels, NativePlane, NativeMesh } = I; export default I;');
    const esbuild = await import(pathToFileURL(req.resolve('esbuild')).href);
    await esbuild.build({ entryPoints: [path.join(semDir, 'build/es/index.js')], bundle: true, format: 'esm', platform: 'browser', outfile: out,
      alias: { iwer: shim }, define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' }, logLevel: 'error', minify: true });
  }
  const srv = http.createServer((q, res) => {
    const u = decodeURIComponent((q.url ?? '/').split('?')[0]);
    let body = null;
    try {
      if (u === '/sem.js') body = fs.readFileSync(out, 'utf8');
      else if (/^\/(rooms|captures)\/[\w.-]+$/.test(u)) body = fs.readFileSync(path.join(semDir, u.slice(1)), 'utf8');
    } catch { body = null; }
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (body === null) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', u.endsWith('.json') ? 'application/json' : 'text/javascript');
    res.end(body);
  });
  await new Promise(r => srv.listen(port, r));
  return srv;
}

/** Page script: an emulated Quest 3 replaces navigator.xr, the head at `head`, looking `look` (yaw, pitch degrees). */
function deviceScript({ head = [0, 1.6, 0], look = [0, -10], mode = 'ar', roomPort, room }) {
  const [hx, hy, hz] = head, [yaw, pitch] = look;
  return `(() => {
    const d = new IWER.XRDevice(IWER.metaQuest3);
    d.installRuntime({ forceInstall: true });   // headless Chrome has a native navigator.xr with no device
    d.stereoEnabled = false; d.fovy = 1.4;
    d.position.set(${hx}, ${hy}, ${hz});
    const y = ${yaw} * Math.PI / 360, p = ${pitch} * Math.PI / 360;
    d.quaternion.set(Math.cos(y) * Math.sin(p), Math.sin(y) * Math.cos(p), -Math.sin(y) * Math.sin(p), Math.cos(y) * Math.cos(p));
    window.__xrdev = d;
    ${room ? `window.__xrroom = import('http://localhost:${roomPort}/sem.js').then(async m => { d.installSEM(m.SyntheticEnvironmentModule); await d.sem.loadDefaultEnvironment(${JSON.stringify(room)}); })
      .catch(e => window.__errs.push('room: ' + (e?.message || e)));
    const rs = navigator.xr.requestSession.bind(navigator.xr);   // the room must be in before a session starts
    navigator.xr.requestSession = async (...a) => { await window.__xrroom; return rs(...a); };` : ''}
    ${mode === 'vr' ? `const iss = navigator.xr.isSessionSupported.bind(navigator.xr);   // a headset without passthrough
    navigator.xr.isSessionSupported = async (m) => m === 'immersive-ar' ? false : iss(m);` : ''}
  })();`;
}

const ERRS = `window.__errs=[];addEventListener('error',e=>__errs.push(e.message+' @'+e.filename+':'+e.lineno));addEventListener('unhandledrejection',e=>__errs.push('rejection: '+(e.reason?.message||e.reason)));`;

/**
 * Start headless Chrome.
 * @param {object} [o]
 * @param {number} [o.port] DevTools port (default 9333); the room server uses port + 1
 * @param {string} [o.chrome] Chrome binary
 * @param {boolean} [o.headless] false shows the window
 */
export async function launch(o = {}) {
  const port = o.port ?? 9333;
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'roomxr-chrome-'));
  const proc = spawn(o.chrome ?? findChrome(), [...(o.headless === false ? [] : ['--headless=new']), `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`,
    '--hide-scrollbars', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore', detached: !WIN });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { await fetch(`http://localhost:${port}/json/version`); up = true; } catch { /* starting */ } }
  if (!up) throw new Error('Chrome did not start (set $CHROME to its path)');
  const servers = [];
  const close = async () => {
    for (const s of servers) s.close();
    try { if (WIN) execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-proc.pid, 'SIGKILL'); } catch { try { proc.kill(); } catch { /* gone */ } }
    await sleep(300);
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome may still hold files */ }
  };

  /** A new tab over CDP. */
  async function tab(w = 1280, h = 720) {
    const t = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let seq = 0;
    const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
    const cdp = (method, params = {}) => new Promise(r => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.enable');
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: ERRS });
    const evaluate = async (expression, userGesture = false) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
      return r.result?.result?.value;
    };
    const shot = async (file) => fs.writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    return { cdp, evaluate, shot, close: () => ws.close() };
  }

  /**
   * Open a page as the emulated headset.
   * @param {string} url
   * @param {object} [h]
   * @param {'ar'|'vr'} [h.mode] 'vr' hides passthrough support (default 'ar')
   * @param {number[]} [h.head] head position [x, y, z] (default standing at the origin)
   * @param {number[]} [h.look] [yaw, pitch] degrees
   * @param {string} [h.room] furnished passthrough room from @iwer/sem, e.g. 'sunlit_living_room'
   */
  async function headset(url, h = {}) {
    let roomPort;
    if (h.room) { roomPort = port + 1; servers.push(await roomServer(roomPort)); }
    const t = await tab(h.width, h.height);
    for (const src of [iwerSource(), deviceScript({ ...h, roomPort })]) await t.cdp('Page.addScriptToEvaluateOnNewDocument', { source: src });
    // The emulator draws the session into the page canvas; show it even if the page hides it in VR.
    await t.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: 'canvas { display: block !important; }' })));` });
    await t.cdp('Page.navigate', { url });
    for (let i = 0; i < 40 && (await t.evaluate('document.readyState').catch(() => '')) !== 'complete'; i++) await sleep(250);
    return {
      ...t,
      /** Page errors so far. */
      errors: () => t.evaluate('window.__errs || []'),
      /** Enter VR: run `start` (a page expression) as a user gesture, or click the first enabled button that
       *  says VR / AR / Enter / Start. Resolves true once the kit draws frames (window.__roomkit). */
      async enter(start, ms = 15000) {
        for (let i = 0; i < 40; i++) {   // the page may still be checking for VR support
          const ready = await t.evaluate(start ? 'true' : `[...document.querySelectorAll('button')].some(b => !b.disabled && /\\b(VR|AR|enter|start)\\b/i.test(b.textContent))`);
          if (ready) break;
          await sleep(250);
        }
        await t.evaluate(start ?? `(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && /\\b(VR|AR|enter|start)\\b/i.test(b.textContent)); b?.click(); return !!b; })()`, true);
        const until = Date.now() + ms;
        while (Date.now() < until) {
          if (await t.evaluate('!!window.__roomkit?.presenting && (window.__roomkit.frames ?? 0) > 5')) return true;
          await sleep(250);
        }
        return false;
      },
      /** Load the scripted-wearer helpers (window.H), then a driver script that sets H.result. */
      async drive(source) {
        const pre = fs.readFileSync(new URL('./driver.js', import.meta.url), 'utf8');
        await t.evaluate(pre + ';\n' + source + ';\ntrue');
      },
      /** Poll H.result() until it passes or `ms` runs out; returns the last result. */
      async result(ms = 30000) {
        const until = Date.now() + ms;
        let r;
        do {
          r = await t.evaluate(`(() => { try { return window.H ? H.result() : { pass: false, why: 'no driver loaded' }; } catch (e) { return { pass: false, why: String(e) }; } })()`);
          if (r?.pass || r?.done) return r;
          await sleep(500);
        } while (Date.now() < until);
        return r;
      },
    };
  }

  return { port, tab, headset, close };
}
