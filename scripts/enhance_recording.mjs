#!/usr/bin/env node
/**
 * Mode B — Enhance an already-made desktop or mobile screen recording into a silent
 * 1080x1920 organic UGC demo with Screen Studio focus pushes, dead-time trimming,
 * result-first hook, and optional oversized Screen Studio cursor + click rings.
 *
 * Usage:
 *   node scripts/enhance_recording.mjs --spec examples/enhance_desktop_spec.json --out out.mp4
 */
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  OUT_W,
  OUT_H,
  FPS,
  findChromeExecutable,
  SCREEN_STUDIO_CURSOR_SVG,
  createSilentMp4Encoder,
  runBin,
} from './browser_utils.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k] = true;
      else { args[k] = next; i++; }
    }
  }
  return args;
}

const cli = parseArgs(process.argv);
if (!cli.spec || !cli.out) {
  console.error('Usage: node enhance_recording.mjs --spec <spec.json> --out <output.mp4>');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(cli.spec, 'utf8'));
const inputPath = path.resolve(spec.input);
if (!fs.existsSync(inputPath)) {
  throw new Error(`Input recording not found: ${inputPath}`);
}

// Probe source recording dimensions & duration
const probeRes = await runBin('ffprobe', [
  '-v', 'error',
  '-select_streams', 'v:0',
  '-show_entries', 'stream=width,height:format=duration',
  '-of', 'json',
  inputPath,
]);
const probe = JSON.parse(probeRes.stdout);
const srcW = probe.streams[0].width;
const srcH = probe.streams[0].height;
const srcDur = parseFloat(probe.format.duration);
const sourceType = spec.sourceType || (srcW > srcH ? 'desktop' : 'mobile');
const presentation = spec.presentation || 'crop-fill'; // 'crop-fill' | 'studio-card' | 'phone-frame'

// Build seek-safe silent master (intra-friendly keyframes every 10 frames for instant exact seeks!)
const tmpDir = path.join(path.dirname(path.resolve(cli.out)), '__enhance_tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const seekSafePath = path.join(tmpDir, 'seek_safe.mp4');

await runBin('ffmpeg', [
  '-y',
  '-i', inputPath,
  '-an',
  '-c:v', 'libx264',
  '-pix_fmt', 'yuv420p',
  '-g', '10',
  '-keyint_min', '10',
  '-crf', '14',
  '-preset', 'fast',
  '-r', String(FPS),
  seekSafePath,
]);

// Build timeline frame map: each output frame -> { srcTime, isHook, hookProgress }
const segments = spec.segments && spec.segments.length ? spec.segments : [{ start: 0, end: srcDur }];
const timeline = [];

if (spec.resultHook) {
  const hookDur = spec.resultHook.durationSec ?? 1.2;
  const hookStart = spec.resultHook.startSec ?? Math.max(0, srcDur - hookDur - 0.5);
  const hookFrames = Math.round(hookDur * FPS);
  for (let i = 0; i < hookFrames; i++) {
    timeline.push({
      srcTime: Math.min(srcDur - 0.04, hookStart + i / FPS),
      isHook: true,
      hookT: i / Math.max(1, hookFrames - 1),
    });
  }
}

for (const seg of segments) {
  const speed = seg.speed || 1.0;
  const segDur = Math.max(0, (seg.end ?? srcDur) - (seg.start ?? 0)) / speed;
  const nFrames = Math.round(segDur * FPS);
  for (let i = 0; i < nFrames; i++) {
    timeline.push({
      srcTime: Math.min(srcDur - 0.04, (seg.start ?? 0) + (i / FPS) * speed),
      isHook: false,
      hookT: 0,
    });
  }
}

// Generate deterministic compositor HTML page
const compositorHtml = path.join(tmpDir, 'compositor.html');
const cursorSize = spec.cursorSizePx || 82;
const bgColor = spec.background || '#F4F5F0';

fs.writeFileSync(
  compositorHtml,
  `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1080px; height: 1920px; overflow: hidden; background: ${bgColor}; }
  #stage { position: relative; width: 1080px; height: 1920px; overflow: hidden; background: ${bgColor}; }
  #cam { position: absolute; inset: 0; width: 1080px; height: 1920px; transform-origin: 0 0; }
  #frame-wrap {
    position: absolute;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }
  #vid { display: block; object-fit: cover; }
  #cursor {
    position: absolute; left: 0; top: 0;
    width: ${cursorSize}px; height: ${cursorSize}px;
    margin-left: ${-Math.round(cursorSize * 0.14)}px;
    margin-top: ${-Math.round(cursorSize * 0.09)}px;
    transform-origin: ${Math.round(cursorSize * 0.14)}px ${Math.round(cursorSize * 0.09)}px;
    filter: drop-shadow(0 11px 22px rgba(0, 0, 0, 0.36));
    pointer-events: none; z-index: 99; opacity: 0;
  }
  #cursor svg { width: 100%; height: 100%; display: block; }
  #ring {
    position: absolute; width: 128px; height: 128px; margin-left: -64px; margin-top: -64px;
    border-radius: 50%;
    border: 4.5px solid rgba(255,255,255,0.95);
    box-shadow: 0 0 0 3.5px rgba(15,76,58,0.75);
    background: rgba(22,163,74,0.16);
    pointer-events: none; z-index: 98; opacity: 0;
  }
</style>
</head>
<body>
<div id="stage">
  <div id="cam">
    <div id="frame-wrap">
      <video id="vid" muted playsinline preload="auto"></video>
    </div>
  </div>
  <div id="ring"></div>
  <div id="cursor">${SCREEN_STUDIO_CURSOR_SVG}</div>
</div>
<script>
  const SPEC = ${JSON.stringify({
    srcW,
    srcH,
    sourceType,
    presentation,
    baseCropX: spec.baseCropX ?? 0.5, // normalized 0..1 horizontal center for desktop crop-fill
    baseZoom: spec.baseZoom ?? (sourceType === 'desktop' && presentation === 'crop-fill' ? 1.0 : 1.0),
    focusPushes: spec.focusPushes || [],
    cursorEvents: spec.cursorEvents || [],
    fps: FPS,
  })};

  const vid = document.getElementById('vid');
  const wrap = document.getElementById('frame-wrap');
  const cam = document.getElementById('cam');
  const curEl = document.getElementById('cursor');
  const ringEl = document.getElementById('ring');

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const outCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const inOutCubic = (t) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x+2,3)/2; };

  // Layout video frame according to sourceType + presentation
  if (SPEC.presentation === 'studio-card') {
    const cardW = 984;
    const cardH = Math.round(cardW * (SPEC.srcH / SPEC.srcW));
    wrap.style.left = Math.round((1080 - cardW) / 2) + 'px';
    wrap.style.top = Math.round((1920 - cardH) / 2) + 'px';
    wrap.style.width = cardW + 'px';
    wrap.style.height = cardH + 'px';
    wrap.style.borderRadius = '30px';
    wrap.style.boxShadow = '0 32px 80px rgba(10, 26, 20, 0.22), 0 0 0 2px rgba(0,0,0,0.08)';
    vid.style.width = '100%';
    vid.style.height = '100%';
  } else if (SPEC.presentation === 'phone-frame') {
    const cardH = 1600;
    const cardW = Math.round(cardH * (SPEC.srcW / SPEC.srcH));
    wrap.style.left = Math.round((1080 - cardW) / 2) + 'px';
    wrap.style.top = Math.round((1920 - cardH) / 2) + 'px';
    wrap.style.width = cardW + 'px';
    wrap.style.height = cardH + 'px';
    wrap.style.borderRadius = '64px';
    wrap.style.border = '14px solid #141917';
    wrap.style.boxShadow = '0 36px 90px rgba(0, 0, 0, 0.28)';
    vid.style.width = '100%';
    vid.style.height = '100%';
  } else {
    // Full-bleed crop-fill (1080x1920 edge-to-edge, never letterboxed!)
    wrap.style.left = '0px';
    wrap.style.top = '0px';
    wrap.style.width = '1080px';
    wrap.style.height = '1920px';
    vid.style.width = '1080px';
    vid.style.height = '1920px';
    vid.style.objectPosition = (SPEC.baseCropX * 100).toFixed(1) + '% 50%';
  }

  window.loadVideo = (src) => new Promise((resolve, reject) => {
    vid.onloadeddata = () => resolve();
    vid.onerror = (e) => reject(e);
    vid.src = src;
  });

  window.seekAndRender = async (outFrame, item) => {
    await new Promise((resolve) => {
      if (Math.abs(vid.currentTime - item.srcTime) < 0.004) return resolve();
      const onSeeked = () => { vid.removeEventListener('seeked', onSeeked); resolve(); };
      vid.addEventListener('seeked', onSeeked);
      vid.currentTime = item.srcTime;
    });

    const outSec = outFrame / SPEC.fps;
    let zoom = SPEC.baseZoom;
    let fx = 540;
    let fy = 960;

    if (item.isHook) {
      zoom = lerp(SPEC.baseZoom, SPEC.baseZoom * 1.035, item.hookT);
    } else {
      for (const p of SPEC.focusPushes) {
        const pushIn = p.pushSec ?? 1.0; // 30f
        const hold = p.holdSec ?? 1.5;
        const rel = p.releaseSec ?? 0.8; // 24f
        const t0 = p.atSec;
        const t1 = t0 + pushIn;
        const t2 = t1 + hold;
        const t3 = t2 + rel;
        if (outSec >= t0 && outSec <= t3) {
          let k = 1;
          if (outSec < t1) k = inOutCubic((outSec - t0) / pushIn);
          else if (outSec > t2) k = 1 - inOutCubic((outSec - t2) / rel);
          zoom = lerp(SPEC.baseZoom, p.zoom ?? 1.45, k);
          fx = lerp(540, (p.fx ?? 0.5) * 1080, k);
          fy = lerp(960, (p.fy ?? 0.5) * 1920, k);
        }
      }
    }

    const tx = clamp(540 - fx * zoom, 1080 - 1080 * zoom, 0);
    const ty = clamp(960 - fy * zoom, 1920 - 1920 * zoom, 0);
    cam.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) scale(' + zoom.toFixed(4) + ')';

    // Optional oversized Screen Studio cursor overlay from spec.cursorEvents
    ringEl.style.opacity = '0';
    curEl.style.opacity = '0';
    if (!item.isHook && SPEC.cursorEvents.length) {
      let cx = 820, cy = 1350, vis = false, sc = 1, tilt = 0;
      for (let i = 0; i < SPEC.cursorEvents.length; i++) {
        const ev = SPEC.cursorEvents[i];
        const prev = i > 0 ? SPEC.cursorEvents[i - 1] : { x: 820, y: 1350 };
        const travelF = ev.travelFrames ?? 22;
        const startF = Math.round(ev.atSec * SPEC.fps) - travelF - (ev.hesitateFrames ?? 8);
        const arrF = startF + travelF;
        const pressF = Math.round(ev.atSec * SPEC.fps);
        if (outFrame >= startF) {
          vis = true;
          if (outFrame < arrF) {
            const p = (outFrame - startF) / travelF;
            const prevP = Math.max(0, (outFrame - 1 - startF) / travelF);
            cx = lerp(prev.x, ev.x, outCubic(p));
            cy = lerp(prev.y, ev.y, inOutCubic(p));
            const dx = cx - lerp(prev.x, ev.x, outCubic(prevP));
            tilt = clamp(dx * 0.5, -8.5, 8.5) * (1 - p * p * p);
          } else {
            cx = ev.x; cy = ev.y; tilt = 0;
            const dt = outFrame - pressF;
            if (ev.click !== false && dt >= 0 && dt <= 10) {
              sc = dt <= 4 ? lerp(1, 0.80, dt / 4) : lerp(0.80, 1, (dt - 4) / 6);
            }
            if (ev.click !== false && dt >= 0 && dt <= 12) {
              const rp = outCubic(dt / 12);
              const sx = cx * zoom + tx;
              const sy = cy * zoom + ty;
              ringEl.style.opacity = String(Math.max(0, 1 - dt / 12).toFixed(3));
              ringEl.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) scale(' + rp.toFixed(3) + ')';
            }
          }
        }
      }
      if (vis) {
        const sx = cx * zoom + tx;
        const sy = cy * zoom + ty;
        curEl.style.opacity = '1';
        curEl.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) rotate(' + tilt.toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
      }
    }
  };
</script>
</body>
</html>`
);

const browser = await chromium.launch({
  executablePath: findChromeExecutable(),
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files'],
});
const context = await browser.newContext({ viewport: { width: OUT_W, height: OUT_H }, deviceScaleFactor: 1 });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);

await page.goto(pathToFileURL(compositorHtml).href, { waitUntil: 'load' });
await page.evaluate((src) => window.loadVideo(src), pathToFileURL(seekSafePath).href);

const encoder = createSilentMp4Encoder(cli.out, { fps: FPS, crf: 15 });
for (let f = 0; f < timeline.length; f++) {
  await page.evaluate(({ frame, item }) => window.seekAndRender(frame, item), { frame: f, item: timeline[f] });
  const res = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
  await encoder.writeFrame(Buffer.from(res.data, 'base64'));
}

await encoder.close();
await browser.close();
fs.rmSync(tmpDir, { recursive: true, force: true });

const stats = fs.statSync(cli.out);
console.log(
  `Enhanced ${path.basename(cli.out)} | source=${sourceType} (${srcW}x${srcH}) | ${timeline.length}f (${(timeline.length / FPS).toFixed(2)}s) | silent (-an) | ${(stats.size / (1024 * 1024)).toFixed(2)} MB`
);
