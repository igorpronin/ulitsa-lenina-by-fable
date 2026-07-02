# STATUS — working memory

Durable notes for resuming across sessions. Newest phase state at top,
open issues right below, then decisions and diagnosis log.

## Current state (2026-07-02)

**Phase 2 COMPLETE.** Town layout generated and rendered; QA all green.

- `src/town/layout.ts` — pure-data plan generator (no three.js): jittered
  axis-aligned street grid (~10 roads), Lenin street snapped to ~0 on a random
  axis (wider road + sidewalks), non-overlapping asphalt partition (segments +
  intersection rects — zero z-fighting by construction), blocks → sidewalk
  strips, curb runs, and lots (building/courtyard/garages/park/square) via
  per-block forked streams. Central square (plaza) on Lenin nearest center.
  seed 1979: 36 blocks, 158 lots, extent 430 m (floor is 300).
- `src/town/surfaces.ts` — merged meshes, ~7 draw calls total: asphalt,
  sidewalks (y=0.15), curbs (real 15 cm geometry, tops 0.155), block dirt
  (y=0.12), plaza, puddles (fresnel-to-sky shader blobs, fog-aware), faded
  road markings (dashed centerline + zebras on Lenin, opacity 0.32).
- `src/gfx/textures.ts` — tileable canvas textures at boot: asphalt (mottle,
  patches, cracks, tar seams, speckle), concrete tiles (per-tile tone, grout
  jitter, chips), packed dirt, plain concrete. 3×3 wrapped drawing for
  tileability. `src/gfx/macro.ts` — onBeforeCompile world-space value-noise
  brightness injection breaks tiling (the "old ground" look).
- QA now: layout invariants (extent/lenin/square/roads/lots via
  `__ulitsa.stats`), pixel rules per bookmark (lenin/square/overhead),
  same-seed determinism (0 px diff), different-seed divergence (22.5% > 5%).
- `?debug=1` overlay: lot rects color-coded by kind + road centerlines.

**Next: Phase 3 — building generator** (khrushchyovka, brezhnevka, admin w/
columns, Gastronom, kiosks, garages, ЖБИ fences; per-instance variation;
consumes plan lots).

## Open issues

- (none blocking)
- Frame still a touch dark/sepia vs "weak tea" target; final grade in Phase 6.
- Plaza grout lines read slightly too contrasty from eye level — polish later.
- Puddles OK from street level; revisit with drizzle in Phase 6 (found: giant
  brown blobs at first — fixed by radius 0.5–1.8, stretch ≤1.7, sky-mix floor
  0.45).
- Lot subdivision can leave small unassigned corner gaps inside blocks (they
  render as courtyard dirt — visually fine, revisit only if buildings look
  sparse).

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
