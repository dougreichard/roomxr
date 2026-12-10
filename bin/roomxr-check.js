#!/usr/bin/env node
// roomxr-check: open a page in a headless emulated Meta Quest 3, enter VR, and check it runs.
//
//   npx roomxr-check http://localhost:8080/ [--mode=ar|vr] [--room=sunlit_living_room] [--drive=driver.js]
//                    [--start="expression"] [--secs=5] [--shot=view.png] [--head=0,1.6,0] [--look=0,-10] [--show]
//
// Passes (exit 0) when the session starts, the kit keeps drawing frames for --secs, the page throws no errors,
// and the driver (if any) reports pass. The page must create a RoomKit (it sets window.__roomkit). Prints one
// JSON line with the result, frame count and the kit's perf numbers. Needs `npm i -D iwer`.
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../testing/headset.js';

const argv = process.argv.slice(2);
const flag = (k, d) => { const a = argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const nums = (k) => flag(k) ? flag(k).split(',').map(Number) : undefined;
const url = argv.find(a => !a.startsWith('--'));
if (!url) { console.error('usage: roomxr-check <url> [--mode=ar|vr] [--room=NAME] [--drive=FILE] [--start=EXPR] [--secs=N] [--shot=FILE]'); process.exit(2); }

const chrome = await launch({ headless: !argv.includes('--show'), port: Number(flag('port', 9333)) });
const out = { url, pass: false };
try {
  const hs = await chrome.headset(url, { mode: flag('mode', 'ar'), room: flag('room'), head: nums('head'), look: nums('look') });
  out.entered = await hs.enter(flag('start'));
  if (!out.entered) throw new Error('never entered VR (no RoomKit drawing frames)');
  const f0 = await hs.evaluate('__roomkit.frames');
  if (flag('drive')) {
    await hs.drive(fs.readFileSync(path.resolve(flag('drive')), 'utf8'));
    out.drive = await hs.result(Number(flag('secs', 30)) * 1000);
  } else await new Promise(r => setTimeout(r, Number(flag('secs', 5)) * 1000));
  out.frames = (await hs.evaluate('__roomkit.frames')) - f0;
  out.perf = await hs.evaluate('(({ calls, tris, tex, geo, peakCalls }) => ({ calls, tris, tex, geo, peakCalls }))(__roomkit.perf ?? {})');
  out.errors = await hs.errors();
  if (flag('shot')) await hs.shot(flag('shot'));
  out.pass = out.frames > 30 && !out.errors.length && (!flag('drive') || !!out.drive?.pass);
} catch (e) {
  out.error = String(e?.message || e);
} finally {
  console.log(`ROOMXR ${out.pass ? 'PASS' : 'FAIL'} ${JSON.stringify(out)}`);
  await chrome.close();
  process.exit(out.pass ? 0 : 1);
}
