import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

export const OUT_W = 1080;
export const OUT_H = 1920;
export const FPS = 30;

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const outCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const inOutCubic = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/**
 * Find installed Chrome/Edge executable across Windows, macOS, and Linux
 * so playwright-core works immediately without downloading 200MB browsers.
 */
export function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
        ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined; // fallback to Playwright's bundled browser if installed
}

/**
 * Oversized Screen Studio-style pointer arrow SVG (80px tall at 1080w).
 * Bold obsidian fill, crisp thick white outline, deep soft ambient drop shadow.
 */
export const SCREEN_STUDIO_CURSOR_SVG = `
<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M5.5 3.5L5.5 29.2L12.4 22.8L17.1 32.5L21.3 30.5L16.6 20.8L25.8 20.8L5.5 3.5Z"
        fill="#0B0F0E" stroke="#FFFFFF" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>
</svg>
`;

/**
 * Spawn an FFmpeg silent (-an) H.264 High yuv420p (bt709) pipe encoder.
 * Audio is strictly forbidden (-an) per silent-ugc-screen-demo rules.
 */
export function createSilentMp4Encoder(outputPath, { fps = FPS, crf = 15 } = {}) {
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  const proc = spawn(
    'ffmpeg',
    [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps),
      '-i', '-',
      '-an',
      '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p',
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level', '4.2',
      '-crf', String(crf),
      '-preset', 'medium',
      '-color_range', 'tv',
      '-colorspace', 'bt709',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-r', String(fps),
      '-movflags', '+faststart',
      outputPath,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] }
  );

  let stderr = '';
  proc.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  return {
    proc,
    async writeFrame(jpegBuf) {
      if (!proc.stdin.write(jpegBuf)) {
        await new Promise((resolve) => proc.stdin.once('drain', resolve));
      }
    },
    async close() {
      proc.stdin.end();
      const code = await new Promise((resolve) => proc.on('close', resolve));
      if (code !== 0) {
        throw new Error(`FFmpeg failed (exit ${code}):\n${stderr.slice(-1200)}`);
      }
    },
  };
}

/**
 * Run an arbitrary ffmpeg/ffprobe command and return stdout.
 */
export function runBin(bin, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('close', (code) => {
      if (code !== 0) reject(new Error(`${bin} exited ${code}:\n${err.slice(-1200)}`));
      else resolve({ stdout: out, stderr: err });
    });
  });
}

/**
 * Prepend a Result-First Hook (0..durationSec with subtle +3.5% creep + hard cut)
 * by sampling the payoff timestamp from the rendered silent video.
 */
export async function prependResultHook(videoPath, hookStartSec, hookDurationSec = 1.2) {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath, path.extname(videoPath));
  const hookClip = path.join(dir, `__tmp_hook_${base}.mp4`);
  const merged = path.join(dir, `__tmp_merged_${base}.mp4`);
  const listFile = path.join(dir, `__tmp_list_${base}.txt`);

  // Extract payoff slice with subtle +3.5% slow creep, silent (-an), exact 1080x1920 30fps
  const frames = Math.round(hookDurationSec * FPS);
  await runBin('ffmpeg', [
    '-y',
    '-ss', String(hookStartSec),
    '-t', String(hookDurationSec),
    '-i', videoPath,
    '-an',
    '-vf', `zoompan=z='1+0.035*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${OUT_W}x${OUT_H}:fps=${FPS},format=yuv420p`,
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level', '4.2',
    '-crf', '15',
    '-color_range', 'tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-r', String(FPS),
    hookClip,
  ]);

  fs.writeFileSync(
    listFile,
    `file '${hookClip.replace(/\\/g, '/')}'\nfile '${videoPath.replace(/\\/g, '/')}'\n`
  );

  await runBin('ffmpeg', [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', listFile,
    '-an',
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level', '4.2',
    '-crf', '15',
    '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-r', String(FPS),
    '-movflags', '+faststart',
    merged,
  ]);

  fs.renameSync(merged, videoPath);
  for (const tmp of [hookClip, listFile]) {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
