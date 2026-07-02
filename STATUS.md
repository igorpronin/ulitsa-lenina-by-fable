# STATUS — working memory

Durable notes for resuming across sessions. Newest phase state at top,
open issues right below, then decisions and diagnosis log.

## Current state (2026-07-02)

**Phase 1 COMPLETE.** Scaffold + QA loop proven.

- Vite + TS strict (`noUncheckedIndexedAccess` etc.) + three.js (r178), zero `any`.
- `npm run dev` works; `npm run qa` builds, boots headless Chromium, screenshots,
  runs pixel checks + determinism diff. **All checks pass.**
- World so far: gradient overcast sky dome (shader, dithered), 800 m placeholder
  ground plane with seeded vertex tonal variation, hemi+dir overcast lighting,
  gentle distance haze (Fog 120–750 m, far plane 1200 — not a cover-up),
  pointer-lock fly camera (WASD/QE/Shift).

**Next: Phase 2 — town layout generator** (street grid w/ central Lenin Street,
asphalt/curb/pavement surfaces with wear, block subdivision into lots).

## Open issues

- (none blocking)
- Phase-1 frame is still a touch dark/sepia vs the "weak tea" target; final
  grade is a Phase 6 job — revisit palette then.
- Different-seed *visual divergence* check is a stub until Phase 2 puts seeded
  content on screen (currently both seeds render identically, expected).

## Architecture decisions

- **RNG:** mulberry32 streams wrapped in `Rand`, with `fork(label)` deriving
  independent child streams via FNV-1a hash — forks never consume from the
  parent stream, so subsystems can't reshuffle each other's randomness when
  code is added/reordered. Root stream = `new Rand(seed)`; every subsystem
  gets `root.fork('name')`.
- **Determinism for QA:** `?freeze=<seconds>` pins the animation clock; all
  generation is seed-only. Same seed + freeze ⇒ pixel-identical frames.
- **`preserveDrawingBuffer: true`** on the renderer. Found the hard way:
  headless Chromium screenshots of a WebGL canvas without it intermittently
  capture the blank page background (diagnosed 2026-07-02: run 1 of the
  determinism pair was a flat #8a8a84 frame = CSS body background, all 1.44M
  px differing). Cost is negligible on desktop; QA now tests the shipped path.
- **QA harness:** `tools/qa.mjs` spawns `vite preview --host 127.0.0.1`
  (localhost-only binding resolves to ::1 and node fetch of 127.0.0.1 fails —
  second Phase-1 bug found). In-page hooks at `window.__ulitsa`
  (ready/seed/frameCount/setCamera). Shots + `qa-report.json` land in `shots/`
  (gitignored).
- **Thresholds** (tools/qa.mjs LIMITS): crushed(luma<8) ≤0.2%, blown(luma>250)
  ≤0.2%, meanSat ≤0.28, vivid(sat>0.5) ≤2%, meanLuma in [60, 205].
- Sky = big BackSide sphere w/ view-dir gradient shader + screen-space hash
  dither (grey gradients band badly without it), `pos.xyww` far-plane pin.
- Default seed 1979, default time-of-day 15.5 (?T=), camera FOV 62.

## Measurements

- Boot frame (seed 1979, 1600×900): meanLuma 96.5, range [52, 206],
  meanSat 0.135, crushed 0%, blown 0%. Determinism diff: 0 px.
- Build: ~480 kB js (121 kB gzip), tsc clean.

## Palette (phase-1 values, will evolve in Phase 6)

- Sky zenith `#9aa0a3`, horizon `#c8c2b3`, ground-haze band `#a29d90`
- Fog `#b7b1a2`; ground base `#7d786c`
- Hemi light sky `#c5c8c1` / ground `#6e6a61` @ 2.1; sun `#cfc4ae` @ 0.6,
  low from (-40, 28, -25)
