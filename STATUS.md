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

**Phase 3 COMPLETE.** Buildings up; QA green (incl. new render-load checks).

- `src/town/buildings.ts`: 7 archetypes — khrushchyovka (3–5 fl), brezhnevka
  (7–9 fl + roof machine room), admin (columns/portico/flagpole, faces the
  square), shop w/ Cyrillic sign band (ГАСТРОНОМ/ПРОДУКТЫ/…), 2-fl brick
  house, garage rows, ЖБИ diamond-slab fences. seed 1979: 111 buildings,
  5099 windows, 30 draw calls, 98k tris total.
- Local-frame emit architecture: each archetype builds at origin facing -z;
  `Emit` transforms into world space, buckets geometry per material, merges.
  Per-instance: storeys, length, window spacing/size, tint (vertex colors ×
  near-grey textures), balcony columns (open/glazed), lit windows.
- Facade-cell texture trick: 1 texture tile = 1 facade cell (ws × fh); UV
  u=(x-ox)/ws so panel seams + under-window stains align with the window
  grid by construction (`CELL_WINDOW` shared constant).
- All windows = ONE mesh + ShaderMaterial: per-quad attributes (lit, seed,
  frameTone) → frame/glass/curtains/lit variation in-shader.
- Contact-shadow quads ground the buildings (no shadow maps — overcast).
- `litFraction` from ?T: afternoon 0.065, evening 0.4, night 0.55.
- Colliders (AABBs) collected for Phase 7.
- New tools: `tools/shoot.mjs` (ad-hoc posed screenshots), `tools/inspect.mjs`
  (dump stats/bookmarks). QA now also checks buildings ≥25, archetypes ≥6,
  windows ≥1500, drawCalls ≤120, tris ≤2.5M, + 'courtyard' bookmark.

**Phase 4 COMPLETE.** 22 prop types, 330 props; QA green.

- `src/town/props.ts` + `src/gfx/propart.ts`. Types: lamppost, telephone
  pole, sagging wires (catenary LineSegments w/ aSway attr for Phase-5 wind),
  bench, urn, kiosk (СОЮЗПЕЧАТЬ/МОРОЖЕНОЕ/…), Zhiguli-ish parked car, Lenin
  statue (faces street on the square), Doska Pochyota (canvas portraits),
  propaganda banner (СЛАВА ТРУДУ etc.) + mosaic mural on blank gables (from
  buildings.gables), bus stop (concrete + canopy), rocket, carousel, swing
  (seat rods for phase-5 sway: buckets swingChain/swingSeat), sandbox +
  mushroom, carpet rack (+carpet art), laundry poles + lines + cloth quads,
  pipe fence, manholes, pigeons.
- Placement from plan: lamps follow roads (both sides on Lenin), tel poles
  opposite side w/ wires between (skip >60 m spans), playground in biggest
  courtyard, square gets statue/honor board/benches/kiosk/pigeons, cars at
  curbs of minor roads, laundry+carpet racks in courtyards.
- Shared emit module `src/town/emit.ts` (refactored out of buildings.ts):
  Emit class + buildBuckets + tintGeometry; buildings.ts exports GableSpot[].
- Render load seed 1979: 53 draw calls, 127k tris (cap: 120 / 2.5M).
- New bookmarks: 'statue', 'playground'. QA: propTypes ≥15, propCount ≥120.

**Phase 5 COMPLETE.** 534 trees, 4294 tufts, 73 bushes; wind everywhere.

- `src/gfx/wind.ts` — ONE wind system: `aWind` float attribute (sway meters)
  + injected vertex chunk (2-band sine + world-pos phase), uTime uniform from
  engine time → ?freeze pins it (deterministic QA intact). Drives foliage,
  grass tufts, laundry cloth, swing seats/chains, wires (LineBasicMaterial
  takes onBeforeCompile fine).
- `src/town/vegetation.ts` — poplars (stacked elongated noise-displaced
  icosahedron blobs, 3–6 per crown) + birches (white dashed bark tex, droopy
  blobs); street trees on the strip behind sidewalks (jittered spacing, 25%
  skip, obstacle-avoid vs building+prop colliders), courtyard/park groves,
  flat grass-patch fans + crossed-quad tufts (green/dry), curb weeds, plinth
  weeds, bushes. Per-vertex tint + top-lightening on foliage.
- QA: trees ≥80, tufts ≥800, and a WIND MOTION check (no-freeze page, two
  frames 700 ms apart must differ >0.1% — measured 2.0%).
- Render load: 63 calls, 326k tris. Still fine for iGPU.

**Phase 6 COMPLETE.** Clouds, daylight system, filmic grade, drizzle.

- `src/world/daylight.ts` — keyframed hour palette (night/dawn/day/dusk):
  sky colors, hemi/sun, fog, litFraction, sun glow; ?T drives everything.
  Default 15.5 = the tuned grey afternoon. Sun path low (high latitude).
- `src/world/sky.ts` — 2-layer drifting FBM cloud deck (projected on the
  dome, horizon squash), dim sun smudge through thin cloud, dither.
- `src/gfx/post.ts` — GradePass: scene → MSAA(4) linear target → fullscreen
  grade: manual linear→sRGB, S-curve (0.45 mix) + lifted floor (+0.042),
  warm-cool split toning, 10% desat, vignette, luminance-weighted animated
  grain, clamp [0.03, 0.985] (guard rails for the pixel rules).
- `src/world/rain.ts` — ?rain=1 drizzle: 900 wrap-around line streaks
  following the camera, wind-slanted, subtle (visible at native res).
- Windows/puddles take daylight-derived tints (windowSky, puddleSky).

**PIPELINE LESSON (important):** before the post pass, custom ShaderMaterial
output skipped three's sRGB encode (displayed raw); the grade now renders to
a LINEAR target and encodes in-shader. Custom-shader constants tuned before
Phase 6 (window frame/glass) had compensated for the missing encode and came
out too bright — retuned (frame = paint²·0.42, glass scatter 0.5+0.32).
THREE.Color uniforms are linear and round-trip correctly.

**Phase 7 COMPLETE.** First-person walker, collision, guided walk.

- `src/controls/walker.ts`. First-person (chosen: strongest immersion for an
  atmosphere piece; no fake human from primitives at screen center).
- Capsule r=0.35 vs AABBs (buildings+props+trees+ЖБИ fences — fences now
  push collider rects too) on an 8 m spatial hash, 2-pass push-out incl.
  center-inside-box case. Ground height from plan partition lookup (sidewalk
  0.15 > plaza 0.132 > block 0.12 > road 0 > field −0.03); steps ≤0.28 m
  climbable (curbs!), taller = wall. Vertical spring (k=10dt) so curbs thunk.
- Head-bob driven by DISTANCE WALKED (stops when you stop): y |sin|·4.2 cm,
  sway 2 cm, roll 0.006 rad, eased by speed. Walk 2.0 m/s, shift 3.6.
- Keys 1–6 teleport to bookmarks; G = guided walk (1.25 m/s along Lenin
  sidewalk, out-and-back, sinusoidal gaze wander, any input exits).
- ?fly=1 keeps the debug fly camera. setCamera (QA) detaches walking.
- QA: in-page selfTest (heights, push-out) + BEHAVIORAL test: Playwright
  holds W for 9 s → moved 16.9 m; min distance to statue center 1.67 m
  (pedestal 1.3 + radius 0.35 — blocked exactly); eye 1.77 m. All green.

**Phase 8 COMPLETE — build is presentable.** All 8 phases done, QA green.

- Perf: `tools/perf.mjs` @1920×1080 through ANGLE Metal: locked 60 fps
  (median 16.7 ms = vsync, p95 18.1). Load: 63 draw calls, 326k tris,
  MSAA dropped 4×→2× on the post target to protect the iGPU budget
  (grain masks the difference). DPR capped at 1.5.
- Banned-outcomes audit: fog 120–750 m vs far plane 1200 & town 430 m (not
  a cover); per-instance buildings/trees (verified across seeds 7/42/123);
  crushed/blown enforced by grade clamp + QA sampling every bookmark; muted
  palette enforced; no modern objects anywhere; movement clip-tested.
- Fixed: honor board was oversized w/ short white legs (read as floating
  slabs from behind, found on seed 123) — resized, legs full height.
- README (public, honest about the experiment), MIT LICENSE, package.json
  metadata. Deliverable state reached: `npm install && npm run dev`.

## Remaining for the human (can't judge from stills)

1. Does walking FEEL right (bob amplitude, step at curbs, speeds)?
2. Does motion read (wind, guided walk pacing, cloud drift)?
3. Does the mood land at ?T defaults and dusk?

## Open issues

- Headless Chromium occasionally composites a BLANK canvas frame despite
  preserveDrawingBuffer + frame waits (seen 2026-07-02 in shoot.mjs; grey
  frame = CSS body bg). Both qa.mjs and shoot.mjs now detect + retry (blank
  detection: luma range / png byte size). Keep an eye on it.
- Vivid-pixel metric counts only sat>0.5 AND luma>70 — dark browns (doors)
  are perceptually muted; raw (max-min)/max over-flags them.
- Wall textures had to be exaggerated (3px seams, stronger drips) to survive
  mipmapping at street distance — check again after the Phase 6 grade.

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
