#!/usr/bin/env node
/**
 * Mode A — Record a live desktop or mobile web app into a silent 1080x1920 UGC demo
 * with an oversized Screen Studio cursor (~80px at 1080w), velocity tilt, tactile clicks,
 * dual-contrast 64px click rings, and vector-sharp CDP focus pushes.
 *
 * Usage:
 *   node scripts/record_live_demo.mjs --scenario examples/live_mobile_scenario.json --out out.mp4
 *   node scripts/record_live_demo.mjs --scenario my_desktop.json --out out.mp4 --mode desktop
 */
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';
import {
  OUT_W,
  OUT_H,
  FPS,
  clamp,
  lerp,
  outCubic,
  inOutCubic,
  findChromeExecutable,
  SCREEN_STUDIO_CURSOR_SVG,
  createSilentMp4Encoder,
  prependResultHook,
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
if (!cli.scenario || !cli.out) {
  console.error('Usage: node record_live_demo.mjs --scenario <scenario.json> --out <output.mp4> [--mode mobile|desktop]');
  process.exit(1);
}

const scenario = JSON.parse(fs.readFileSync(cli.scenario, 'utf8'));
const mode = cli.mode || scenario.mode || 'mobile'; // 'mobile' | 'desktop'
const url = scenario.url;
const urlBarText = scenario.urlBar ?? null; // e.g. "veridency.com/citation-checker" or null to hide
const cursorSizeOutPx = scenario.cursorSizePx || 82; // Screen Studio oversized cursor @ 1080w

// Mobile renders at 432x768 (1:2.5 -> 1080x1920).
// Desktop renders at 1280x1080 and crops a vertical 9:16 window (607x1080 -> 1080x1920, ~1.78x magnified so desktop cards fit cleanly with text >= 34px!).
const VIEWPORT = mode === 'desktop'
  ? { width: scenario.viewportWidth || 1280, height: scenario.viewportHeight || 1080 }
  : { width: 432, height: 768 };
const BASE_CROP_W = mode === 'desktop' ? Math.round((VIEWPORT.height * OUT_W) / OUT_H) : 432;
const BASE_CROP_H = mode === 'desktop' ? VIEWPORT.height : 768;

// Convert Screen Studio cursor height (82px at 1080w) into viewport CSS px
const CURSOR_CSS_PX = Math.round(cursorSizeOutPx * (BASE_CROP_W / OUT_W));
const RING_CSS_PX = Math.round(128 * (BASE_CROP_W / OUT_W)); // 64px radius @ 1080w

const browser = await chromium.launch({
  executablePath: findChromeExecutable(),
  headless: true,
  args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--font-render-hinting=none'],
});

const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 1,
  permissions: ['clipboard-read', 'clipboard-write'],
});

const page = await context.newPage();
const cdp = await context.newCDPSession(page);

await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
await page.waitForTimeout(400);

// Inject oversized Screen Studio cursor + dual-contrast click ring + optional clean mobile URL bar
await page.evaluate(
  ({ cursorSvg, cursorPx, ringPx, urlBar, isMobile }) => {
    const style = document.createElement('style');
    style.id = '__silent_ugc_style';
    style.textContent = `
      ::-webkit-scrollbar { display: none !important; }
      * { scrollbar-width: none !important; }
      html { scroll-behavior: auto !important; }
      ${
        urlBar && isMobile
          ? `
        body { padding-top: 40px !important; }
        header { top: 40px !important; background-color: rgba(248, 249, 246, 0.96) !important; }
      `
          : ''
      }
      #__ss_topbar {
        position: fixed;
        top: 0; left: 0; width: 100%; height: 40px;
        background: rgba(248, 249, 246, 0.98);
        border-bottom: 1px solid rgba(15, 45, 34, 0.08);
        display: flex; align-items: center; justify-content: center;
        z-index: 2147483640; pointer-events: none;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #__ss_urlpill {
        background: rgba(15, 45, 34, 0.06);
        border-radius: 999px;
        padding: 4px 14px;
        font-size: 11.5px; font-weight: 500; color: #1f2d27;
        display: flex; align-items: center; gap: 6px;
      }
      #__ss_cursor {
        position: fixed;
        left: 0; top: 0;
        width: ${cursorPx}px;
        height: ${cursorPx}px;
        margin-left: ${-Math.round(cursorPx * 0.14)}px;
        margin-top: ${-Math.round(cursorPx * 0.09)}px;
        pointer-events: none;
        z-index: 2147483647;
        transform-origin: ${Math.round(cursorPx * 0.14)}px ${Math.round(cursorPx * 0.09)}px;
        filter: drop-shadow(0 ${Math.round(cursorPx * 0.13)}px ${Math.round(cursorPx * 0.25)}px rgba(0, 0, 0, 0.36));
        opacity: 0;
        will-change: transform, opacity;
      }
      #__ss_cursor svg { width: 100%; height: 100%; display: block; }
      #__ss_ring_layer {
        position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; overflow: hidden;
      }
      .ss-ring {
        position: fixed;
        width: ${ringPx}px; height: ${ringPx}px;
        margin-left: ${-ringPx / 2}px; margin-top: ${-ringPx / 2}px;
        border-radius: 50%;
        border: 2.5px solid rgba(255, 255, 255, 0.95);
        box-shadow: 0 0 0 2px rgba(15, 76, 58, 0.72), inset 0 0 0 1.5px rgba(15, 76, 58, 0.5);
        background: rgba(22, 163, 74, 0.14);
        pointer-events: none;
      }
    `;
    document.head.appendChild(style);

    if (urlBar && isMobile) {
      const topbar = document.createElement('div');
      topbar.id = '__ss_topbar';
      topbar.innerHTML = `<div id="__ss_urlpill">🔒 <span>${urlBar}</span></div>`;
      document.body.appendChild(topbar);
    }

    const ringLayer = document.createElement('div');
    ringLayer.id = '__ss_ring_layer';
    document.body.appendChild(ringLayer);

    const cur = document.createElement('div');
    cur.id = '__ss_cursor';
    cur.innerHTML = cursorSvg;
    document.body.appendChild(cur);
  },
  {
    cursorSvg: SCREEN_STUDIO_CURSOR_SVG,
    cursorPx: CURSOR_CSS_PX,
    ringPx: RING_CSS_PX,
    urlBar: urlBarText,
    isMobile: mode === 'mobile',
  }
);

const encoder = createSilentMp4Encoder(cli.out, { fps: FPS, crf: 15 });

// Camera & Screen Studio cursor state
const cam = {
  zoom: scenario.initialZoom || 1.0,
  fx: scenario.initialFocusX ?? VIEWPORT.width / 2,
  fy: scenario.initialFocusY ?? VIEWPORT.height / 2,
};
const cursor = {
  x: cam.fx + 90,
  y: cam.fy + 160,
  visible: false,
  scale: 1.0,
  tiltDeg: 0,
};
let ripples = [];
let frameCount = 0;

async function syncOverlay() {
  ripples = ripples.filter((r) => r.frame <= 12);
  const activeRipples = ripples.map((r) => {
    const p = outCubic(r.frame / 12);
    return { x: r.x, y: r.y, scale: p, opacity: Math.max(0, 1 - r.frame / 12) };
  });
  for (const r of ripples) r.frame++;

  await page.evaluate(
    ({ cur, list }) => {
      const el = document.getElementById('__ss_cursor');
      if (el) {
        el.style.opacity = cur.visible ? '1' : '0';
        el.style.transform = `translate3d(${cur.x.toFixed(1)}px, ${cur.y.toFixed(1)}px, 0) rotate(${cur.tiltDeg.toFixed(2)}deg) scale(${cur.scale.toFixed(3)})`;
      }
      const layer = document.getElementById('__ss_ring_layer');
      if (layer) {
        layer.innerHTML = list
          .map(
            (r) =>
              `<div class="ss-ring" style="left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;transform:scale(${r.scale.toFixed(3)});opacity:${r.opacity.toFixed(3)}"></div>`
          )
          .join('');
      }
    },
    { cur: cursor, list: activeRipples }
  );
}

async function captureFrame() {
  await syncOverlay();
  const scrollY = await page.evaluate(() => window.scrollY);
  const w = BASE_CROP_W / cam.zoom;
  const h = BASE_CROP_H / cam.zoom;
  const x = clamp(cam.fx - w / 2, 0, VIEWPORT.width - w);
  const localY = clamp(cam.fy - h / 2, 0, VIEWPORT.height - h);
  const scale = OUT_W / w;

  const res = await cdp.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 95,
    clip: { x, y: scrollY + localY, width: w, height: h, scale },
  });
  await encoder.writeFrame(Buffer.from(res.data, 'base64'));
  frameCount++;
}

async function holdFrames(n) {
  for (let i = 0; i < Math.max(1, n); i++) await captureFrame();
}

async function moveCursorTo(tx, ty, frames = 22) {
  cursor.visible = true;
  const sx = cursor.x;
  const sy = cursor.y;
  let prevX = sx;
  for (let i = 1; i <= frames; i++) {
    const t = i / frames;
    cursor.x = lerp(sx, tx, outCubic(t));
    cursor.y = lerp(sy, ty, inOutCubic(t));
    const dx = cursor.x - prevX;
    prevX = cursor.x;
    // Screen Studio subtle velocity tilt (dampens cleanly to 0 on arrival)
    cursor.tiltDeg = clamp(dx * 0.55, -8.5, 8.5) * (1 - Math.pow(t, 3));
    await captureFrame();
  }
  cursor.tiltDeg = 0;
}

async function clickAt(tx, ty, onPress, travelFrames = 22, hesitateFrames = 8) {
  await moveCursorTo(tx, ty, travelFrames);
  // Pre-click hesitation (6-10f still -> reads as deliberate human decision)
  await holdFrames(hesitateFrames);

  // 4f press squash -> fire real DOM click on press frame -> 6f spring release + 12f ring
  ripples.push({ x: tx, y: ty, frame: 0 });
  for (let f = 1; f <= 4; f++) {
    cursor.scale = lerp(1.0, 0.80, f / 4);
    if (f === 1 && onPress) await onPress();
    await captureFrame();
  }
  for (let f = 1; f <= 6; f++) {
    const p = f / 6;
    cursor.scale = p < 0.65 ? lerp(0.80, 1.04, p / 0.65) : lerp(1.04, 1.0, (p - 0.65) / 0.35);
    await captureFrame();
  }
  cursor.scale = 1.0;
}

async function smoothScroll(targetY, frames = 22, camEnd = null) {
  const startY = await page.evaluate(() => window.scrollY);
  const startCam = { ...cam };
  for (let i = 1; i <= frames; i++) {
    const p = inOutCubic(i / frames);
    await page.evaluate((ny) => window.scrollTo(0, ny), lerp(startY, targetY, p));
    if (camEnd) {
      cam.zoom = lerp(startCam.zoom, camEnd.zoom ?? startCam.zoom, p);
      cam.fx = lerp(startCam.fx, camEnd.fx ?? startCam.fx, p);
      cam.fy = lerp(startCam.fy, camEnd.fy ?? startCam.fy, p);
    }
    await captureFrame();
  }
}

async function focusPush(zoom, fx, fy, frames = 30) {
  const s = { ...cam };
  const tx = fx ?? s.fx;
  const ty = fy ?? s.fy;
  // Cursor stays completely motionless during focus pushes!
  for (let i = 1; i <= frames; i++) {
    const p = inOutCubic(i / frames);
    cam.zoom = lerp(s.zoom, zoom, p);
    cam.fx = lerp(s.fx, tx, p);
    cam.fy = lerp(s.fy, ty, p);
    await captureFrame();
  }
}

function getLocator(step) {
  if (step.role) return page.getByRole(step.role, { name: new RegExp(step.name, 'i') }).first();
  if (step.text) return page.locator(`text=${step.text}`).first();
  return page.locator(step.selector).first();
}

// Execute scenario steps
let hookTimestampSec = null;
for (const step of scenario.steps || []) {
  switch (step.action) {
    case 'markPayoff':
      hookTimestampSec = frameCount / FPS;
      break;
    case 'hold':
      await holdFrames(Math.round((step.seconds ?? 0.5) * FPS));
      break;
    case 'hideCursor':
      cursor.visible = false;
      break;
    case 'scroll':
      await smoothScroll(step.y, Math.round((step.seconds ?? 0.7) * FPS), step.camera || null);
      break;
    case 'scrollTo': {
      const loc = getLocator(step);
      const curY = await page.evaluate(() => window.scrollY);
      const box = await loc.boundingBox();
      if (!box) throw new Error(`Element not found for scrollTo: ${JSON.stringify(step)}`);
      const targetY = Math.max(0, curY + box.y - (step.viewportY ?? 220));
      const camEnd = step.camera
        ? {
            zoom: step.camera.zoom,
            fx: step.camera.fx ?? (mode === 'desktop' ? box.x + box.width / 2 : cam.fx),
            fy: step.camera.fy ?? cam.fy,
          }
        : null;
      await smoothScroll(targetY, Math.round((step.seconds ?? 0.75) * FPS), camEnd);
      break;
    }
    case 'zoom':
      await focusPush(
        step.zoom ?? 1.0,
        step.fx,
        step.fy,
        step.frames ?? (step.zoom > cam.zoom ? 30 : 24)
      );
      break;
    case 'click': {
      const loc = getLocator(step);
      const box = await loc.boundingBox();
      if (!box) throw new Error(`Element not found for click: ${JSON.stringify(step)}`);
      const cx = box.x + box.width * (step.anchorX ?? 0.5);
      const cy = box.y + box.height * (step.anchorY ?? 0.5);
      await clickAt(
        cx,
        cy,
        async () => { await loc.click(); },
        step.travelFrames ?? 22,
        step.hesitateFrames ?? 8
      );
      break;
    }
    case 'type': {
      const loc = getLocator(step);
      const text = step.value || '';
      const charsPerStep = step.charsPerFrame ?? 1;
      const framesPerChar = step.framesPerChar ?? 2;
      for (let i = charsPerStep; i <= text.length; i += charsPerStep) {
        await loc.fill(text.slice(0, i));
        await holdFrames(framesPerChar);
      }
      await loc.fill(text);
      await holdFrames(4);
      break;
    }
    case 'pasteLines': {
      const loc = getLocator(step);
      let acc = '';
      for (const line of step.lines || []) {
        acc = acc ? `${acc}\n${line}` : line;
        await loc.fill(acc);
        await holdFrames(step.framesPerLine ?? 5);
      }
      break;
    }
    case 'select': {
      const loc = getLocator(step);
      const box = await loc.boundingBox();
      if (box) {
        await clickAt(
          box.x + box.width / 2,
          box.y + box.height / 2,
          async () => { await loc.selectOption({ label: step.label }); },
          step.travelFrames ?? 18,
          step.hesitateFrames ?? 7
        );
      }
      break;
    }
    case 'key':
      await page.keyboard.press(step.key);
      await holdFrames(step.afterFrames ?? 6);
      break;
    case 'waitFor': {
      // Wait silently in background so no dead spinner frames (>15f) pollute the recording!
      if (step.showLoadingFrames) await holdFrames(Math.min(15, step.showLoadingFrames));
      const loc = getLocator(step);
      await loc.waitFor({ state: 'visible', timeout: step.timeoutMs ?? 25000 });
      await page.waitForTimeout(180);
      break;
    }
    default:
      throw new Error(`Unknown scenario action: ${step.action}`);
  }
}

await encoder.close();
await browser.close();

// Optional Result-First Frame-0 Hook splice
const hookDur = cli['result-hook']
  ? Number(cli['result-hook']) || 1.2
  : scenario.resultHookSeconds || 0;
if (hookDur > 0) {
  const startSec = hookTimestampSec ?? Math.max(0, frameCount / FPS - hookDur - 0.8);
  await prependResultHook(cli.out, startSec, hookDur);
}

const stats = fs.statSync(cli.out);
console.log(
  `Done: ${path.basename(cli.out)} | mode=${mode} | cursor=${cursorSizeOutPx}px | silent (-an) | ${(stats.size / (1024 * 1024)).toFixed(2)} MB`
);
