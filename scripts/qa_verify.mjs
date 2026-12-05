#!/usr/bin/env node
/**
 * Mandatory QA & Technical Verification for silent-ugc-screen-demo.
 * - Verifies 0 audio streams (hard fail if any audio stream is present!)
 * - Verifies 1080x1920, H.264, yuv420p, 30 fps
 * - Extracts Frame 0, Frame 45, and a 1 fps contact sheet for visual inspection
 *
 * Usage:
 *   node scripts/qa_verify.mjs --video output.mp4 --out qa_dir
 */
import fs from 'fs';
import path from 'path';
import { runBin } from './browser_utils.mjs';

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
if (!cli.video) {
  console.error('Usage: node qa_verify.mjs --video <video.mp4> [--out <qa_dir>]');
  process.exit(1);
}

const videoPath = path.resolve(cli.video);
const outDir = path.resolve(cli.out || path.join(path.dirname(videoPath), 'qa'));
fs.mkdirSync(outDir, { recursive: true });

const probeRes = await runBin('ffprobe', [
  '-v', 'error',
  '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,pix_fmt,color_range:format=duration,size',
  '-of', 'json',
  videoPath,
]);
const data = JSON.parse(probeRes.stdout);
const vStreams = data.streams.filter((s) => s.codec_type === 'video');
const aStreams = data.streams.filter((s) => s.codec_type === 'audio');
const v = vStreams[0];
const dur = parseFloat(data.format.duration);

const checks = [
  { name: 'Zero audio streams (strictly silent)', ok: aStreams.length === 0, detail: `audio_streams=${aStreams.length}` },
  { name: 'Resolution 1080x1920 (9:16)', ok: v && v.width === 1080 && v.height === 1920, detail: `${v?.width}x${v?.height}` },
  { name: 'Codec H.264 + yuv420p', ok: v && v.codec_name === 'h264' && v.pix_fmt === 'yuv420p', detail: `${v?.codec_name} / ${v?.pix_fmt}` },
  { name: 'Frame rate 30/1 fps', ok: v && v.r_frame_rate === '30/1', detail: `r=${v?.r_frame_rate}, avg=${v?.avg_frame_rate}` },
];

console.log(`\nQA Report for ${path.basename(videoPath)} (${dur.toFixed(2)}s, ${(Number(data.format.size) / (1024 * 1024)).toFixed(2)} MB):`);
let failed = false;
for (const c of checks) {
  console.log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.name} (${c.detail})`);
  if (!c.ok) failed = true;
}

// Extract Frame 0 (Hook), Frame 45 (Empty start), and 1 fps contact sheet
await runBin('ffmpeg', ['-y', '-i', videoPath, '-vf', "select='eq(n,0)'", '-vframes', '1', path.join(outDir, 'frame_000.jpg')]);
if (dur >= 1.6) {
  await runBin('ffmpeg', ['-y', '-i', videoPath, '-vf', "select='eq(n,45)'", '-vframes', '1', path.join(outDir, 'frame_045.jpg')]);
}

const cols = 5;
const rows = Math.max(1, Math.ceil(Math.ceil(dur) / cols));
await runBin('ffmpeg', [
  '-y', '-i', videoPath,
  '-vf', `fps=1,scale=270:480,tile=${cols}x${rows}`,
  path.join(outDir, 'contact_1fps.png'),
]);

console.log(`Saved QA frames & 1 fps contact sheet to: ${outDir}`);
if (failed) process.exit(1);
