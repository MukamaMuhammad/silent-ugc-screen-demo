#!/usr/bin/env node
/**
 * Mode A — Record a live desktop (PC) or mobile (phone) web app into a silent 1080x1920 UGC demo
 * with an oversized Screen Studio cursor (~84px at 1080w), velocity tilt, tactile click squash,
 * dual-contrast click rings, and smooth Screen Studio focus zooms.
 *
 * - Mobile mode (--mode mobile): full-bleed 432x768 -> 1080x1920 casual phone recording.
 * - Desktop mode (--mode desktop): captures real 1280x800 @ 2x Retina PC screen and composites
 *   onto 1080x1920 so zoom=1.0 shows the FULL DESKTOP VIEW (rounded PC window on clean backdrop)
 *   and zoom=1.8..2.3 smoothly zooms straight into active cards, then zooms back out to full
 *   desktop on transitions!
 *
 * Usage:
 *   node scripts/record_live_demo.mjs --scenario my_desktop.json --out out.mp4 --mode desktop
 *   node scripts/record_live_demo.mjs --scenario my_mobile.json --out out.mp4 --mode mobile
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
const mode = cli.mode || scenario.mode || 'mobile';
const isDesktop = mode === 'desktop';
const url = scenario.url;
const urlBarText = scenario.urlBar ?? new URL(url).host + new URL(url).pathname.replace(/\/$/, '');
const cursorSizeOutPx = scenario.cursorSizePx || 84;

// Mobile: 432x768 @1x with CDP clip scale -> 1080x1920
// Desktop: 1280x800 @2x Retina (2560x1600) composited onto 1080x1920 for Full-Desktop (zoom=1.0) <-> Deep-Zoom (zoom=2.0+)
const VIEWPORT = isDesktop
  ? { width: scenario.viewportWidth || 1280, height: scenario.viewportHeight || 800 }
  : { width: 432, height: 768 };

const browser = await chromium.launch({
  executablePath: findChromeExecutable(),
  headless: true,
  args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--font-render-hinting=none'],
});

const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: isDesktop ? 2 : 1,
  permissions: ['clipboard-read', 'clipboard-write'],
});

const page = await context.newPage();
const cdp = await context.newCDPSession(page);

await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
await page.waitForTimeout(400);

// Inject Screen Studio cursor & ring onto mobile page; for desktop, compositor renders screen-space cursor
// at exact adaptive Screen Studio size so it stays razor-sharp at both 1.0x Full Desktop and 2.2x Zoom!
const CURSOR_MOBILE_CSS = Math.round(cursorSizeOutPx * (432 / OUT_W));
const RING_MOBILE_CSS = Math.round(128 * (432 / OUT_W));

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
        width: ${cursorPx}px; height: ${cursorPx}px;
        margin-left: ${-Math.round(cursorPx * 0.14)}px;
        margin-top: ${-Math.round(cursorPx * 0.09)}px;
        pointer-events: none; z-index: 2147483647;
        transform-origin: ${Math.round(cursorPx * 0.14)}px ${Math.round(cursorPx * 0.09)}px;
        filter: drop-shadow(0 ${Math.round(cursorPx * 0.13)}px ${Math.round(cursorPx * 0.25)}px rgba(0, 0, 0, 0.36));
        opacity: 0;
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

    if (isMobile) {
      if (urlBar) {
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
    }
  },
  {
    cursorSvg: SCREEN_STUDIO_CURSOR_SVG,
    cursorPx: CURSOR_MOBILE_CSS,
    ringPx: RING_MOBILE_CSS,
    urlBar: scenario.urlBar ?? null,
    isMobile: !isDesktop,
  }
);

// For Desktop mode, create a fast GPU compositor tab (1080x1920) that renders:
// - Clean subtle casual Screen Studio desktop wallpaper background
// - Full rounded PC browser window (1016x678 at zoom=1.0) with subtle window chrome & shadow
// - Smooth continuous zoom from 1.0 (Full Desktop View) -> 2.15+ (Deep Focus Zoom) -> 1.0 (Full Desktop!)
// - Crisp adaptive 84px Screen Studio cursor + dual-contrast click rings
let compPage = null;
let compCdp = null;
if (isDesktop) {
  const compCtx = await browser.newContext({ viewport: { width: OUT_W, height: OUT_H }, deviceScaleFactor: 1 });
  compPage = await compCtx.newPage();
  compCdp = await compCtx.newCDPSession(compPage);
  const bgStyle = scenario.desktopBackground || 'linear-gradient(155deg, #E8ECE6 0%, #DFE6DE 48%, #EBF0E8 100%)';

  await compPage.setContent(`<!DOCTYPE html>
<html>
<head>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1080px; height: 1920px; overflow: hidden; background: ${bgStyle}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  #stage {
    position: relative; width: 1080px; height: 1920px; overflow: hidden;
    background: ${bgStyle};
  }
  /* Soft organic radial studio light */
  #stage::before {
    content: ""; position: absolute; inset: 0;
    background:
      radial-gradient(circle at 22% 18%, rgba(255,255,255,0.65), transparent 46%),
      radial-gradient(circle at 82% 82%, rgba(16, 86, 62, 0.08), transparent 50%);
    pointer-events: none;
  }
  #cam {
    position: absolute; inset: 0; width: 1080px; height: 1920px;
    transform-origin: 0 0; will-change: transform;
  }
  /* Full PC Browser Window centered at zoom=1.0 */
  #pc-window {
    position: absolute;
    left: 32px;
    top: 604px;
    width: 1016px;
    border-radius: 20px;
    overflow: hidden;
    background: #FFFFFF;
    box-shadow: 0 34px 85px rgba(14, 34, 26, 0.20), 0 6px 20px rgba(14, 34, 26, 0.10), 0 0 0 1.5px rgba(15, 40, 30, 0.08);
  }
  #pc-chrome {
    height: 40px;
    background: #F4F5F2;
    border-bottom: 1px solid rgba(15, 40, 30, 0.08);
    display: flex; align-items: center; padding: 0 16px; gap: 8px;
    position: relative;
  }
  .dot { width: 11px; height: 11px; border-radius: 50%; }
  .d1 { background: #FF5F56; }
  .d2 { background: #FFBD2E; }
  .d3 { background: #27C93F; }
  #pc-url {
    position: absolute; left: 50%; transform: translateX(-50%);
    background: rgba(15, 45, 34, 0.06);
    border-radius: 8px; padding: 4px 18px;
    font-size: 13px; font-weight: 500; color: #364740;
  }
  #pc-img {
    display: block;
    width: 1016px;
    height: ${Math.round(1016 * (VIEWPORT.height / VIEWPORT.width))}px;
    object-fit: cover;
    image-rendering: -webkit-optimize-contrast;
  }
  #cursor {
    position: absolute; left: 0; top: 0;
    width: ${cursorSizeOutPx}px; height: ${cursorSizeOutPx}px;
    margin-left: ${-Math.round(cursorSizeOutPx * 0.14)}px;
    margin-top: ${-Math.round(cursorSizeOutPx * 0.09)}px;
    transform-origin: ${Math.round(cursorSizeOutPx * 0.14)}px ${Math.round(cursorSizeOutPx * 0.09)}px;
    filter: drop-shadow(0 11px 22px rgba(0,0,0,0.36));
    pointer-events: none; z-index: 999; opacity: 0;
  }
  #cursor svg { width: 100%; height: 100%; display: block; }
  #ring-layer { position: absolute; inset: 0; pointer-events: none; z-index: 998; overflow: hidden; }
  .ring {
    position: absolute; width: 128px; height: 128px; margin-left: -64px; margin-top: -64px;
    border-radius: 50%;
    border: 4.5px solid rgba(255,255,255,0.95);
    box-shadow: 0 0 0 3.5px rgba(15,76,58,0.75);
    background: rgba(22,163,74,0.16);
  }
</style>
</head>
<body>
<div id="stage">
  <div id="cam">
    <div id="pc-window">
      <div id="pc-chrome">
        <div class="dot d1"></div><div class="dot d2"></div><div class="dot d3"></div>
        <div id="pc-url">🔒 ${urlBarText}</div>
      </div>
      <img id="pc-img" />
    </div>
  </div>
  <div id="ring-layer"></div>
  <div id="cursor">${SCREEN_STUDIO_CURSOR_SVG}</div>
</div>
<script>
  const WIN_X = 32;
  const WIN_Y = 604 + 40; // top of browser content area
  const WIN_W = 1016;
  const WIN_H = ${Math.round(1016 * (VIEWPORT.height / VIEWPORT.width))};
  const VW = ${VIEWPORT.width};
  const VH = ${VIEWPORT.height};

  const camEl = document.getElementById('cam');
  const imgEl = document.getElementById('pc-img');
  const curEl = document.getElementById('cursor');
  const ringLayer = document.getElementById('ring-layer');

  window.renderComposite = async ({ b64, cam, cur, ripples }) => {
    await new Promise((resolve) => {
      imgEl.onload = resolve;
      imgEl.src = 'data:image/jpeg;base64,' + b64;
    });

    // Map desktop focus point (cam.fx, cam.fy) in [0..VW, 0..VH] to stage coords inside #pc-window
    const focusStageX = WIN_X + (cam.fx / VW) * WIN_W;
    const focusStageY = WIN_Y + (cam.fy / VH) * WIN_H;

    // Smooth blend: at zoom=1.0 -> centered (tx=0, ty=0); as zoom increases -> smoothly centers focus point!
    const z = cam.zoom;
    const blend = Math.min(1, Math.max(0, (z - 1.0) / 0.35));
    const targetTx = 540 - focusStageX * z;
    const targetTy = 960 - focusStageY * z;
    // Clamp slightly so zoomed view keeps content filled cleanly inside 1080x1920
    const clampedTx = Math.min(0, Math.max(1080 - 1080 * z, targetTx));
    const clampedTy = Math.min(0, Math.max(1920 - 1920 * z, targetTy));

    const tx = clampedTx * blend;
    const ty = clampedTy * blend;
    camEl.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) scale(' + z.toFixed(4) + ')';

    // Map desktop cursor coords -> final screen coords (with adaptive Screen Studio size: 0.72x at full desktop, 1.0x when zoomed!)
    const curStageX = WIN_X + (cur.x / VW) * WIN_W;
    const curStageY = WIN_Y + (cur.y / VH) * WIN_H;
    const sx = curStageX * z + tx;
    const sy = curStageY * z + ty;
    const adaptiveScale = (0.74 + 0.26 * Math.min(1, (z - 1.0) / 1.0)) * cur.scale;

    curEl.style.opacity = cur.visible ? '1' : '0';
    curEl.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) rotate(' + cur.tiltDeg.toFixed(2) + 'deg) scale(' + adaptiveScale.toFixed(3) + ')';

    ringLayer.innerHTML = ripples.map((r) => {
      const rx = (WIN_X + (r.x / VW) * WIN_W) * z + tx;
      const ry = (WIN_Y + (r.y / VH) * WIN_H) * z + ty;
      return '<div class="ring" style="left:' + rx.toFixed(1) + 'px;top:' + ry.toFixed(1) + 'px;transform:scale(' + r.scale.toFixed(3) + ');opacity:' + r.opacity.toFixed(3) + '"></div>';
    }).join('');
  };
</script>
</body>
</html>`);
}

const encoder = createSilentMp4Encoder(cli.out, { fps: FPS, crf: 15 });

// Camera & Screen Studio cursor state
const cam = {
  zoom: scenario.initialZoom || 1.0,
  fx: scenario.initialFocusX ?? VIEWPORT.width / 2,
  fy: scenario.initialFocusY ?? VIEWPORT.height / 2,
};
const cursor = {
  x: cam.fx + 90,
  y: cam.fy + 140,
  visible: false,
  scale: 1.0,
  tiltDeg: 0,
};
let ripples = [];
let frameCount = 0;

function stepRipples() {
  ripples = ripples.filter((r) => r.frame <= 12);
  const active = ripples.map((r) => {
    const p = outCubic(r.frame / 12);
    return { x: r.x, y: r.y, scale: p, opacity: Math.max(0, 1 - r.frame / 12) };
  });
  for (const r of ripples) r.frame++;
  return active;
}

async function captureFrame() {
  const activeRipples = stepRipples();

  if (isDesktop) {
    // Capture crisp 2x Retina desktop viewport (2560x1600) and composite onto 1080x1920 Full-Desktop/Zoom stage
    const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
    await compPage.evaluate(
      (payload) => window.renderComposite(payload),
      { b64: shot.data, cam, cur: cursor, ripples: activeRipples }
    );
    const compShot = await compCdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
    await encoder.writeFrame(Buffer.from(compShot.data, 'base64'));
  } else {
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

    const scrollY = await page.evaluate(() => window.scrollY);
    const w = 432 / cam.zoom;
    const h = 768 / cam.zoom;
    const x = clamp(cam.fx - w / 2, 0, 432 - w);
    const localY = clamp(cam.fy - h / 2, 0, 768 - h);
    const scale = OUT_W / w;

    const res = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 95,
      clip: { x, y: scrollY + localY, width: w, height: h, scale },
    });
    await encoder.writeFrame(Buffer.from(res.data, 'base64'));
  }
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
    cursor.tiltDeg = clamp(dx * 0.55, -8.5, 8.5) * (1 - Math.pow(t, 3));
    await captureFrame();
  }
  cursor.tiltDeg = 0;
}

async function clickAt(tx, ty, onPress, travelFrames = 22, hesitateFrames = 8) {
  await moveCursorTo(tx, ty, travelFrames);
  await holdFrames(hesitateFrames);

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

async function focusPush(zoom, fx, fy, frames = 28) {
  const s = { ...cam };
  const tx = fx ?? s.fx;
  const ty = fy ?? s.fy;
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
            fx: step.camera.fx ?? (isDesktop ? box.x + box.width / 2 : cam.fx),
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
        step.frames ?? (step.zoom > cam.zoom ? 28 : 24)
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
        step.travelFrames ?? 20,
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
