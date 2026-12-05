# Craft Guide: Casual Original Recordings, Screen Studio Cursor & Framing

All frame budgets assume **30 fps** on a **1080×1920** vertical canvas (`9:16`), **strictly silent (`-an`)**.

---

## 1. The Casual Organic Screen-Recording Aesthetic

The highest-converting organic UGC software clips look like **a real person casually recording their own PC or phone** — NOT a polished corporate motion-graphics ad:

- **Keep the real product untouched:** Use the genuine live website/app or the user's raw recording. Never replace the product with synthetic mockups or floating 3D laptop scenes on flashy gradients.
- **Let the UI breathe naturally:** Authentic scrolling, real cursor movement, real typing/pasting, and real live results build immediate viewer trust.
- **Add only the Screen Studio upgrades that aid mobile readability:**
  1. **Oversized Screen Studio cursor** so viewers can track every tap/click effortlessly on a phone screen.
  2. **Smooth focus zooms & pans** onto the exact part of the screen that changes.
  3. **Tight dead-time cuts** so viewers never sit through boring 4-second loading spinners.
  4. **Optional result-first Frame-0 hook** (`1.2s` real payoff clip → hard cut to start) to stop the scroll immediately.

---

## 2. Screen Studio Oversized Cursor Specification

Standard OS cursors (`24–32 px`) disappear after YouTube Shorts / TikTok compression. Use an oversized Screen Studio–grade pointer:

| Property | Spec (at `1080×1920`) |
|---|---|
| **Height** | **80–84 px** (range: `76–88 px`) — roughly 2× larger than standard OS pointers |
| **Design** | Rounded macOS-style obsidian pointer (`#0B0F0E`), thick crisp white stroke (`2.8–3.2 px`), soft ambient drop shadow (`0 11px 22px rgba(0,0,0,0.36)`) |
| **Travel** | `16–24f` (`x: outCubic`, `y: inOutCubic`) for a natural decelerating arc (`9–12f` for adjacent controls) |
| **Velocity Tilt** | Subtle horizontal lean (`±6°–8.5°`) while moving, smoothly settling back to `0°` on arrival |
| **Hesitation** | `6–10f` completely still before every click (reads as natural human decision) |
| **Click Press** | `4f` squash (`scale 1.0 → 0.80`), `6f` spring bounce back (`0.80 → 1.04 → 1.0`) |
| **Click Ring** | Expanding `0 → 64 px` radius over `12f outCubic`, dual-contrast white + dark-accent border so it pops on both light and dark UIs |
| **Rest Rule** | Cursor rests while the viewer reads and **never moves during a pure focus zoom** |
| **Typing Cadence** | `2f/char` compressed reveal (or snappy line-by-line paste every `5f`) so silent demos stay crisp |

---

## 3. Desktop (PC) vs Mobile (Phone) Framing

### Desktop / PC Recordings (`16:9` / `16:10` / `1280×800` / `1920×1080`)
- **Default (`crop-fill` — Organic Casual PC Look):** Crop into the active working area and magnify **`1.8×–2.4×`** to fill `1080×1920` cleanly (zero black letterbox bars!). Keep desktop body text **`≥ 34 px`** at 1080 wide, and smoothly pan horizontally/vertically as the user moves from input to output.
- **Alternative (`studio-card` — Wide Dashboards Only):** Use only when a full-width horizontal table/timeline must be seen at once; keep the background clean and neutral (`#F4F5F0`), then smoothly push `1.5×–2.0×` into the action region.

### Mobile / Phone Recordings (`9:16` / `432×768` / iOS & Android Captures)
- **Default (`crop-fill` — Native Casual Phone Recording):** Full-bleed `1080×1920` edge-to-edge capture of the real mobile UI, with optional minimal mobile address bar (`🔒 domain.com/path`) at the top.
- Keep mobile focus pushes restrained (**`1.10×–1.20×`**) so full-width mobile cards never clip text off the left or right edge.

---

## 4. Shorts / Reels / TikTok Safe Zones (`1080×1920`)

Keep key buttons, inputs, and payoff cards inside:
- **Top:** `≥ 150 px` clear
- **Bottom:** `≥ 260 px` clear (caption/title bar area)
- **Right:** `≥ 100 px` clear (like/comment/share buttons)
- **Left:** `≥ 48 px`

---

## 5. Beat Sheets (30 fps, Silent Reusable Clips)

### Standard 12–15s Clip (`360–450f`)
1. **Optional Result-First Hook (`0–35f` / `1.2s`):** Real payoff frames from the recording with `+3.5%` slow creep → hard cut at `f 36` to the start.
2. **Start + Input (`36–135f`):** Casual cursor glide (`22f`), `8f` hesitation, click, realistic typing/pasting.
3. **Action + Focus Zoom (`136–210f`):** Cursor clicks primary CTA (`4f/6f` squash + `64px` ring); cut any live loading wait `> 15f`; smooth `30f inOutCubic` zoom onto the result.
4. **Payoff + Pull-Back (`210–360f+`):** Hold the key result long enough to read comfortably (`max(30, 9 × words + 15)` frames), optionally click one satisfying secondary action (Copy / Export / Switch style), and pull back smoothly over `24f`.

### Hard Quality Rules
- **No audio streams (`-an`)** — verified via `ffprobe`.
- **No dead waits `> 15f` (`0.5 s`)**.
- **No `90f` (`3.0 s`) stretch without a visible change or camera move**.
- **Self-explanatory on mute** — viewers immediately grasp what the app does without voiceover or captions.
