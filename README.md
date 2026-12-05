# silent-ugc-screen-demo

An agent skill for creating **silent, reusable, organic 9:16 vertical screen-demo videos** for YouTube Shorts, TikTok, and Instagram Reels — modeled after casual PC/phone screen recordings enhanced with **Screen Studio–style oversized cursor choreography and smooth focus zooms**.

## Highlights
- **Real Original Footage Only:** Records your actual live desktop or mobile web app (`record_live_demo.mjs`) **or** enhances an already-made desktop/mobile screen recording (`enhance_recording.mjs`) — no fake UI mockups.
- **Desktop & Mobile Support:** Full-bleed mobile (`432×768 → 1080×1920`) and smart magnified desktop crop-and-pan (`1280×800 → 1080×1920`, zero letterboxing).
- **Oversized Screen Studio Cursor (`80–84 px` at 1080w):** Crisp white-outlined pointer, layered drop shadow, velocity-driven tilt, `8f` pre-click hesitation, `4f/6f` click squash, and dual-contrast `64 px` expanding click rings.
- **Strictly Silent & Caption-Free (`-an`):** Zero audio streams (verified by `qa_verify.mjs`) and zero baked-in captions, subtitles, or text overlays — so every demo can be reused cleanly across dozens of Shorts with different voiceovers, captions, and trending sounds.
- **Always Asks First:** Automatically asks whether you already have a recording or want a fresh capture, and whether to use the Desktop (PC) or Mobile (phone) version.

## Requirements
- **Node.js 18+**
- **FFmpeg & FFprobe** on `PATH`
- **Google Chrome** or **Microsoft Edge** installed locally (auto-detected by `playwright-core`)

## Quick Install

Install dependencies inside the skill directory:
```bash
npm install
```

### Mode A — Self-Record a Live App (Mobile or Desktop)
```bash
node scripts/record_live_demo.mjs --scenario examples/live_mobile_scenario.json --out output/demo.mp4 --mode mobile
node scripts/record_live_demo.mjs --scenario examples/live_desktop_scenario.json --out output/demo_pc.mp4 --mode desktop
```

### Mode B — Enhance an Existing PC or Phone Recording
```bash
node scripts/enhance_recording.mjs --spec examples/enhance_desktop_spec.json --out output/enhanced.mp4
```

### Mandatory QA Check (Zero Audio + Specs + 1 fps Contact Sheet)
```bash
node scripts/qa_verify.mjs --video output/demo.mp4 --out output/qa
```

## Structure
```text
silent-ugc-screen-demo/
├── SKILL.md                          # Agent instructions & workflow
├── references/craft-guide.md         # Cursor physics, PC/mobile framing & beat sheets
├── scripts/
│   ├── browser_utils.mjs             # Cross-platform Chrome finder, Screen Studio cursor SVG & FFmpeg -an pipe
│   ├── record_live_demo.mjs          # Mode A: Live desktop/mobile self-recorder
│   ├── enhance_recording.mjs         # Mode B: Existing PC/phone recording enhancer
│   └── qa_verify.mjs                 # Zero-audio, resolution, FPS & 1 fps contact sheet verifier
├── examples/
│   ├── live_mobile_scenario.json
│   ├── live_desktop_scenario.json
│   └── enhance_desktop_spec.json
├── NOTICE.md
└── LICENSE
```

## Attribution
Inspired by [`ugc-screen-demo`](https://github.com/haxzie/genmotion) from `haxzie/genmotion`. See [NOTICE.md](./NOTICE.md) for details.
