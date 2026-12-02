# Lanternhold — Next Steps

*Last updated: 2026-12-02*

Lanternhold is a hands-on project for learning game development from design through implementation and playtesting. The playable game gives us a way to test design decisions and document what each experiment teaches.

## Current Baseline (Completed)

All items from the code-review polish pass and structural cleanup are complete and committed on `main`:

- `fb21a7e` — Mouse wheel forward/backward movement control
- `c426e69` — Deterministic 60 Hz `WheelMoveController`, unit tests (`WheelMove.test.ts`), and updated controls docs
- `3eb73d8` — Sibling enemy-vs-enemy collision separation, refresh-rate-independent camera shake, simulation-authoritative `VaultGuardian` weak-point hit detection, and hit-flash reset on defeat
- `3454bbb` — Pooled bolt tracers and impact sparks in `EffectsManager`, dirty-checked HUD DOM updates, hidden-minimap guard, cached interactable wall occluders, and reused `EnemyStepContext`
- `594bf15` — Extracted `InputController` and `RenderPipeline` from `Game.ts` (1,281 → ~670 lines), unified `rebuildRun()` / `rebuildFromVaultCheckpoint()`, shared `WORLD_MAP_BOUNDS` / `ROOM_BOUNDS` with `Minimap`, and added a master `GainNode` + `DynamicsCompressorNode` bus in `SoundEngine`
- `05aa3b6` — Added Biome (`@biomejs/biome`) linting and formatting (`npm run check`, `check:fix`, `lint`, `format`) and wired `npm run check` into `.github/workflows/ci.yml`

**Verification baseline:** `npm run check`, `npm run typecheck`, `npm test` (84 tests / 21 files), and `npm run build` all pass cleanly.

---

## First Action Tomorrow

1. **Push `main` to `origin`** so GitHub Actions runs the updated CI pipeline (Biome `check` + `typecheck` + `test` + `build`):
   ```bash
   git push origin main
   ```
2. *(Optional quick cleanup)* Resolve the remaining non-blocking Biome warnings in `src/` (e.g., `Math.SQRT2` in `src/physics/navgrid.ts`, replacing `!` non-null assertions in `src/level/ProceduralTextures.ts` and `src/pathtracer.ts` with explicit guards) if you want zero warnings in `npm run check`.

---

## Open playtest note — Mouse-look comfort on a large display

Repeated runs felt good overall. Mouse turns on the large screen caused mild dizziness, while keyboard movement felt fine. The production-build browser smoke test verified Pointer Lock, relative mouse events, Escape, Resume, and pause on capture loss. The comfort issue still needs a comparison on the affected display.

### What Lanternhold does today

- Keyboard input moves the player through the level with speed and collision limits. Mouse input rotates the camera for aiming. Immediate response helps aiming, while sensitivity controls how far the camera turns for a given mouse movement. Higher sensitivity can shorten a wide turn and make precise corrections harder.
- Dynamic FOV is based on the window's aspect ratio. Above 16:9 it lowers the vertical FOV to keep the horizontal view roughly as wide as at 16:9, limiting extra peripheral stretching. A larger 16:9 screen uses the same in-game FOV as a smaller 16:9 screen. Screen size and viewing distance affect how much of the player's vision the image fills. The game applies the FOV adjustment at startup, on resize, and when the FOV setting changes. It applies mouse sensitivity separately. [Player camera](../src/entities/Player.ts)
- The default vertical FOV is **78°** and mouse sensitivity is **1.0×**. Camera shake and motion effects are off by default. The mouse-look filter already rejects large pointer spikes and smooths ordinary deltas. [Defaults](../src/config/balance.ts) · [Settings](../src/game/Settings.ts) · [Mouse-look filter](../src/game/MouseLookFilter.ts)

### Compare one change at a time

1. On the affected screen, repeat the same quick turns in the Hub at **78°** and **72°**, keeping mouse sensitivity fixed.
2. At a fixed FOV, compare the usual sensitivity with **0.75×**. Check both how the turn feels and how easily the crosshair lands on a target.
3. If turns still feel uncomfortable, try a smaller window at the same aspect ratio and note whether frame pacing also changes. Discomfort during a smooth turn points toward testing view and sensitivity settings. Visible jumps during steady mouse movement point toward checking frame intervals and mouse deltas.

Fortnite provides FOV sliders and a motion-blur toggle. GTA V offers first- and third-person views and a first-person auto-level toggle. The Xbox guidelines also cover adjustable horizontal and vertical look sensitivity and options for head bob, weapon sway, and camera shake. [Fortnite FOV](https://www.epicgames.com/help/c-34254770/c-37371353/a17762816) · [Fortnite motion blur](https://www.epicgames.com/help/c-34254770/c-33726977/a16825931) · [GTA V camera views](https://support.rockstargames.com/articles/4SLMPiZCrVUVcuL71dBD29/changing-camera-perspective-to-1st-person-in-gtav) · [GTA V auto-level](https://support.rockstargames.com/articles/VwB3r6tbVAvoZQfSWGG0I/gtav-title-update-1-19-ps3-xbox-360-1-05-ps4-xbox-one) · [Xbox motion accessibility guidelines](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117)

---

## Next Major Milestone — Choose a Track

WebGL 2 Milestones 1–4 and the fixed-camera path-tracer experiment (`S3`) are complete (see [RENDERING_AND_ENGINE_UPGRADE_GUIDE.md](./RENDERING_AND_ENGINE_UPGRADE_GUIDE.md)). Pick one of the three tracks below depending on your priority:

### Track A: WebGPU + TSL Prototype (`S2`) — *Graphics / Engine*

**Goal:** Validate `WebGPURenderer` and Three.js Shading Language (TSL) post-processing on a dedicated branch, verify automatic WebGL fallback, and benchmark against the M1–M4 WebGL 2 baseline.

**Concrete steps:**
1. Create a feature branch: `git checkout -b webgpu-prototype`.
2. Check Three.js `three/webgpu` and `three/tsl` exports in the installed `three@^0.174.0` (or evaluate upgrading to the latest Three.js release if needed for stable `WebGPURenderer` + `PostProcessing` nodes).
3. Build a WebGPU-capable variant of `src/vfx/RenderPipeline.ts` (thanks to the extraction in `594bf15`, `Game.ts` stays decoupled):
   - Async `await renderer.init()` during startup (`src/main.ts`).
   - Port the post-processing chain (`ScaledBloomPass`, ACES tone mapping, `RoomColorGradePass`) to TSL `PostProcessing` nodes.
   - Port `src/vfx/VolumetricLight.ts` custom GLSL shader to TSL (or verify shader compatibility).
   - Verify the separate depth-cleared viewmodel pass (`player.viewmodelScene`).
4. Verify WebGL fallback when WebGPU is unavailable or disabled.
5. Run `npm run benchmark:m1` (or an equivalent Hub/Vault comparison) to compare CPU/GPU frame times, draw calls, and visual parity against the M1–M4 WebGL 2 baseline, and record results in `docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md`.

---

### Track B: RTX 3070 Benchmark & Godot 4 Evaluation (`S4`) — *Hardware / Native Port*

**Goal:** Measure desktop GPU headroom on the NVIDIA RTX 3070 and decide whether to start a native Godot 4 port (or hardware ray-tracing experiments).

**Concrete steps:**
1. On the RTX 3070 machine, build and run the existing benchmarks:
   ```bash
   npm run build
   npm run benchmark:m1 -- --trials=2 msaa m4-off gtao
   npm run capture:pathtracer -- 48
   ```
2. Record p50/p95 GPU times (including whether `GTAOPass` is viable at 1080p/1440p on RTX 3070 and how fast 48 spp path tracing converges vs. Intel Arc 140T) in `docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md`.
3. Evaluate Godot 4 port scope using the already engine-agnostic modules (`src/config/balance.ts`, `src/physics/`, `src/game/RunState.ts`, `src/level/LanternholdData.ts`) as the spec for the port.

---

### Track C: Gameplay & Content Expansion — *Playable Depth*

**Goal:** Deepen the core adventure loop and replayability while keeping the 10-year-old-friendly readability.

**Candidate features (pick 1–2 per PR):**
1. **Gamepad support**: Add `navigator.getGamepads()` polling directly inside `src/game/InputController.ts` (left stick move, right stick look, triggers fire, face buttons interact/sprint/map).
2. **Dash / Lantern Burst ability**: Short-cooldown movement dash or alternate-fire knockback pulse integrated with `WeaponHeat` and `Player.step()`.
3. **Speedrun HUD & split timer**: Optional live run timer toggle in Settings, per-room splits (Hub, Cistern, Forge, Vault, Escape), and split comparison against personal best in `RunRecap.ts`.
4. **New enemy archetype or wing**: Add a shield-bearing or leaping enemy in `src/entities/Enemy.ts`, or a bonus challenge room connected to the Hub.
5. **External low-poly glTF/GLB props**: Introduce `GLTFLoader` for hero props (Lantern Rifle, Mara, Guardian) if moving beyond procedural meshes.
