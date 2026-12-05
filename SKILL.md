---
name: silent-ugc-screen-demo
description: >-
  Create silent, organic, reusable 9:16 vertical screen-demo videos for YouTube Shorts,
  TikTok, and Reels from real desktop (PC) or mobile screen recordings — never fake UI
  mockups. Supports self-recording a live web app/site directly or enhancing an already-made
  PC or phone recording with an oversized Screen Studio-style cursor, smooth focus zooms,
  tight dead-time cuts, and strictly zero audio (-an).
---

# Silent UGC Screen Demo (Real Original Recordings)

Create authentic, **100% silent**, reusable vertical (`1080×1920`, `30 fps`, `H.264 yuv420p`) screen-demo clips that look like someone **casually screen-recorded their own PC or phone** — elevated only with **Screen Studio–style oversized cursor choreography, smooth focus zooms/pans, and tight pacing**.

**Never rebuild fake/synthetic UI mockups.** Always use the **real, original app or website** (either recorded live by this skill or supplied as an existing desktop/mobile screen recording) so the clip feels genuinely organic on social feeds.

---

## Ask First (Always Confirm Before Starting)

Before recording or editing anything, **ALWAYS ask the user** (only skip a question if they already answered it explicitly in their request):

1. **Existing recording or fresh capture?** — *"Do you already have a screen recording you want me to enhance, or should I screen-record the app/website fresh?"* (If they have one, ask for the file path.)
2. **Desktop (PC) or Mobile (phone) version?** — *"Should this use the desktop (PC) version or the mobile (phone) version?"*
3. **Target URL / single feature (if recording fresh):** — *"Which URL and single feature/action should I show?"*

---

## Core Defaults (Non-Negotiable Unless Overridden)

| Setting | Default |
|---|---|
| **Footage Authenticity** | **100% real original UI** — live browser capture of the real app or the user's existing PC/phone recording. No fake rebuilt mockups, no heavy corporate gradients or motion-graphics frames. |
| **Sound / Audio** | **STRICTLY NO SOUND (`-an`, 0 audio streams)**. Strip source audio on existing recordings; never add voiceover, SFX, or music. |
| **Captions / Overlay Text** | **STRICTLY NO CAPTIONS OR TEXT OVERLAYS**. Never add subtitles, hook banners, CTA text, or floating text callouts — keep the screen 100% clean so the clip can be reused across any Short/Reel/TikTok. |
| **Canvas** | `1080×1920` (9:16 vertical), `30 fps`, `H.264 High`, `yuv420p`, `bt709`, `+faststart` |
| **Cursor** | **Oversized Screen Studio cursor (`76–88 px` tall at 1080 wide)** with crisp thick white outline, soft shadow, subtle velocity tilt (`±8°`), pre-click hesitation (`6–10f`), tactile click squash (`scale 0.80`), and high-contrast `64 px` expanding click ring |
| **Focus Zooms** | Smooth `inOutCubic` Screen Studio zooms (`30f` push in on the click/payoff, hold while read, `24f` pull-back). Never clip key text horizontally; keep important text `≥ 34 px` at `1080 px` wide |
| **Pacing** | **One satisfying feature per clip** (`10–15 s` default; trim dead loading waits `> 15f` / `0.5s`); optional **Result-First Hook** (`f 0–35` real payoff preview with `+3.5%` creep → hard cut to start) |

Read [references/craft-guide.md](./references/craft-guide.md) for desktop vs mobile framing, Screen Studio cursor physics, Shorts safe zones, and beat sheets.

---

## Two Input Modes (Desktop or Mobile)

### Mode A — Self-Record a Live App / Website (`scripts/record_live_demo.mjs`)
Use when the user provides a live URL (`https://...` or `http://localhost:...`) or asks you to record the demo directly.

1. Pick `--mode mobile` (records the real mobile web view at `432×768` → `1080×1920`, casual phone screen-recording look) or `--mode desktop` (records the real PC browser at `1280×800 @ 2× Retina`, **starting in Full Desktop view** cleanly framed inside `1080×1920`, smoothly **zooming in (`1.9×–2.2×`)** onto active clicks/typing/results, and **zooming back out to Full Desktop (`1.0×`)** on key transitions before zooming back in!).
2. Write a short scenario JSON (see [examples/live_mobile_scenario.json](./examples/live_mobile_scenario.json) and [examples/live_desktop_scenario.json](./examples/live_desktop_scenario.json)) covering **one satisfying user flow**:
   - Real organic inputs (`type` / `pasteLines` / `click` / `select`)
   - Real live API/app responses (`waitFor` pauses capture silently while waiting so dead spinners `> 15f` never enter the video)
   - Smooth `scroll` / `scrollTo` and Screen Studio `zoom` pushes onto the payoff
   - Optional `markPayoff` + `resultHookSeconds: 1.2` to splice a result-first Frame-0 hook using real frames from the recording
3. Run:
   ```bash
   node scripts/record_live_demo.mjs --scenario path/to/scenario.json --out output/demo.mp4 --mode mobile
   ```

### Mode B — Enhance an Already-Made Recording (`scripts/enhance_recording.mjs`)
Use when the user already recorded a `.mp4`, `.mov`, or `.webm` on their PC (desktop) or phone (mobile).

1. Inspect the source file first (`ffprobe` + 1 fps contact sheet via [scripts/qa_verify.mjs](./scripts/qa_verify.mjs)) to find exact timestamps for dead waits, clicks, and the payoff moment.
2. Create an edit spec JSON (see [examples/enhance_desktop_spec.json](./examples/enhance_desktop_spec.json)) defining:
   - `input`: path to the user's original recording
   - `sourceType`: `"desktop"` or `"mobile"`
   - `presentation`: `"crop-fill"` (default — full-bleed organic 9:16 crop-and-pan, zero black bars!) or `"studio-card"` (optional rounded desktop card if showing full-width horizontal layouts)
   - `segments`: keep intervals that trim out dead loading pauses `> 0.5s`
   - `resultHook`: optional `{ startSec, durationSec: 1.2 }` real payoff flash at Frame 0
   - `focusPushes`: Screen Studio zoom/pan moves (`pushSec: 1.0`, `holdSec`, `releaseSec: 0.8`)
   - `cursorEvents`: optional oversized Screen Studio cursor (`82 px`) + click rings synced to real clicks in the recording
3. Run:
   ```bash
   node scripts/enhance_recording.mjs --spec path/to/spec.json --out output/demo_enhanced.mp4
   ```

---

## Step-by-Step Execution

1. **Lock the One Satisfying Action**: Summarize the demo in one sentence (*"Paste references → Veridency flags wrong years and retracted papers"*). One feature per clip.
2. **Select Mode (Live Record vs Existing Recording) & Device (Desktop vs Mobile)**: Always preserve the original, casual screen-recorded feel of the real product.
3. **Plan Beats (`VIDEO.md`)**: Map start state, click frames, zoom targets, and payoff hold (`≥ 2×` longer than any opening hook).
4. **Render Silent Master (`-an`)**: Output `1080×1920`, `30 fps`, `H.264 High`, `yuv420p` (`bt709`), `+faststart`, **0 audio streams**.
5. **Run Mandatory QA Verification**:
   ```bash
   node scripts/qa_verify.mjs --video output/demo.mp4 --out output/qa
   ```
   Inspect `contact_1fps.png`, `frame_000.jpg`, and `frame_045.jpg` visually before delivering:
   - [ ] **Zero audio streams** (`audio_streams === 0`, strictly no sound)
   - [ ] **Zero captions or text overlays** (no subtitles, hook banners, or baked-in text)
   - [ ] **1080×1920, H.264, yuv420p, 30/1 fps**
   - [ ] **100% original real UI** (looks like a genuine casual PC or phone screen recording)
   - [ ] **Oversized Screen Studio cursor (`76–88 px`)** arcs cleanly, hesitates before clicking, squashes on press, and fires a crisp click ring
   - [ ] **Smooth focus zooms** keep all key text `≥ 34 px` with zero awkward edge clipping
   - [ ] **No dead waits `> 15f`** and understandable completely muted

---

## Setup

Requires **Node.js 18+** and **FFmpeg/FFprobe** on `PATH`. Uses your locally installed Chrome or Edge automatically:
```bash
npm install playwright-core
```
