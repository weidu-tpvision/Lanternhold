# Lanternhold — Next Steps

*Last updated: 2026-12-09*

Lanternhold is a hands-on project for learning game development from design through implementation and playtesting. The playable game gives us a way to test design decisions and document what each experiment teaches.

## Current Baseline (Completed)

All items from the code-review polish pass, structural cleanup, WebGL 2 Milestones 1–4, fixed-camera path-tracer experiment (`S3`), and WebGPU + TSL prototype (`S2`) are complete on `main`:

- `fb21a7e` / `c426e69` — Deterministic 60 Hz mouse-wheel forward/backward movement (`WheelMoveController`), unit tests, and controls docs
- `3eb73d8` / `3454bbb` — Enemy separation, refresh-rate-independent shake, simulation-authoritative weak-point hits, pooled VFX, dirty-checked HUD, and cached occluders
- `594bf15` — Extracted `InputController` and `RenderPipeline` from `Game.ts`, shared map bounds with `Minimap`, and added a master `GainNode` + `DynamicsCompressorNode` bus in `SoundEngine`
- `05aa3b6` — Added Biome (`@biomejs/biome`) linting/formatting and wired `npm run check` into CI
- `cac76c8` / `54c4667` / `cc1e66a` / `39d633a` — Opt-in `?backend=webgpu` renderer (`WebGPURenderPipeline.ts`, `WebGPULevelEffects.ts`) with TSL post-processing, automatic WebGL 2 fallback, and side-by-side comparison docs
- **WebGPU point-light shadows and benchmarking (2026-12-08)** — Isolated the Three.js r174 shadow workaround in `WebGPUPointLightShadowR174.ts`, added a Hub cast-shadow check, and measured full-frame GPU time at 1080p on Intel Arc 140T. [Rendering and engine upgrade guide](./RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#31-渲染后端升级webgl-2--webgpu已完成s2)

---

## Quick Maintenance (Optional)

- Resolve any remaining non-blocking Biome warnings in `web/src/` (e.g., `Math.SQRT2` in `web/src/physics/navgrid.ts`, replacing `!` non-null assertions in `web/src/level/ProceduralTextures.ts` and `web/src/pathtracer.ts` with explicit guards) if you want zero warnings in `npm run check`.
- Decide whether to merge or archive the `experiment/cistern-blender-arch` branch (optional Blender stone arch experiment in the Cistern).

---

## Playtest note — Mouse-look comfort on a large display (Root Cause Found!)

Repeated runs felt good at 1080p, while maximizing the window on a large 4K/high-DPI screen caused mild dizziness. Adding the live FPS info overlay revealed the root cause: maximizing to 4K dropped both the Godot 4 and Three.js versions to **~20 FPS** on the Intel Arc 140T (4× the pixel count with 4× MSAA).

**Fix applied to both engines:**
- **Godot 4:** Auto 1080p 3D resolution scaling with built-in **AMD FSR** (`Settings.render_scale = 0.0` Auto mode, plus manual `50%`–`100%` presets in Pause & Settings), keeping the HUD native 4K while 3D stays at 60–80+ FPS.
- **Three.js Web (WebGL 2 & WebGPU):** `computeEffectivePixelRatio()` caps the internal 3D drawing buffer height to `1080` physical pixels on startup and resize while keeping the HTML HUD native 4K (benchmarks using explicit `?dpr=` overrides remain unaffected).

### Browser mouse-look smoothing experiment

We compared two builds of the same Three.js Hub using a real mouse. The only code change was the smoothing default. The baseline used a 12 ms exponential filter, and the comparison used 0 ms. The tester preferred 0 ms. This was a subjective comparison on one setup. A separate test would be needed to measure mouse-to-display latency.

The browser build now defaults to 0 ms. Each accepted mouse delta is applied in full on the next game frame, and the filter still rejects bogus pointer-lock jumps. Optional smoothing remains available in code for testing uneven motion caused by differences between mouse polling and display refresh. [Mouse-look filter](../web/src/game/MouseLookFilter.ts)

### What Lanternhold does today

- Keyboard input moves the player through the level with speed and collision limits. Mouse input rotates the camera for aiming. Immediate response helps aiming, while sensitivity controls how far the camera turns for a given mouse movement. Higher sensitivity can shorten a wide turn and make precise corrections harder.
- Dynamic FOV is based on the window's aspect ratio. Above 16:9 it lowers the vertical FOV to keep the horizontal view roughly as wide as at 16:9, limiting extra peripheral stretching. A larger 16:9 screen uses the same in-game FOV as a smaller 16:9 screen. Screen size and viewing distance affect how much of the player's vision the image fills. The game applies the FOV adjustment at startup, on resize, and when the FOV setting changes. It applies mouse sensitivity separately. [Player camera](../web/src/entities/Player.ts)
- The default vertical FOV is **78°** and mouse sensitivity is **1.0×**. Camera shake and motion effects are off by default. [Defaults](../web/src/config/balance.ts) · [Settings](../web/src/game/Settings.ts)

### Compare one change at a time

1. On the affected screen, repeat the same quick turns in the Hub at **78°** and **72°**, keeping mouse sensitivity fixed.
2. At a fixed FOV, compare the usual sensitivity with **0.75×**. Check both how the turn feels and how easily the crosshair lands on a target.
3. If turns still feel uncomfortable, try a smaller window at the same aspect ratio and note whether frame pacing also changes. Discomfort during a smooth turn points toward testing view and sensitivity settings. Visible jumps during steady mouse movement point toward checking frame intervals and mouse deltas.

Fortnite provides FOV sliders and a motion-blur toggle. GTA V offers first- and third-person views and a first-person auto-level toggle. The Xbox guidelines also cover adjustable horizontal and vertical look sensitivity and options for head bob, weapon sway, and camera shake. [Fortnite FOV](https://www.epicgames.com/help/c-34254770/c-37371353/a17762816) · [Fortnite motion blur](https://www.epicgames.com/help/c-34254770/c-33726977/a16825931) · [GTA V camera views](https://support.rockstargames.com/articles/4SLMPiZCrVUVcuL71dBD29/changing-camera-perspective-to-1st-person-in-gtav) · [GTA V auto-level](https://support.rockstargames.com/articles/VwB3r6tbVAvoZQfSWGG0I/gtav-title-update-1-19-ps3-xbox-360-1-05-ps4-xbox-one) · [Xbox motion accessibility guidelines](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117)

---

## Next Major Milestone — Choose a Track

WebGL 2 Milestones 1–4, the WebGPU + TSL prototype (`S2`), and the fixed-camera path-tracer experiment (`S3`) are complete (see [RENDERING_AND_ENGINE_UPGRADE_GUIDE.md](./RENDERING_AND_ENGINE_UPGRADE_GUIDE.md)). Pick one of the two remaining tracks below depending on your priority:

### Track B: RTX 3070 Benchmark & Godot 4 Evaluation (`S4`) — *Hardware / Native Port*

**Goal:** Measure desktop GPU headroom on the NVIDIA RTX 3070 and decide whether to start a native Godot 4 port (or hardware ray-tracing experiments).

**Concrete steps:**
1. On the RTX 3070 machine, build and run the existing benchmarks:
   ```bash
   cd web
   npm run build
   npm run benchmark:m1 -- --trials=2 msaa m4-off gtao
   npm run capture:pathtracer -- 48
   ```
2. Record p50/p95 GPU times (including whether `GTAOPass` is viable at 1080p/1440p on RTX 3070 and how fast 48 spp path tracing converges vs. Intel Arc 140T) in `docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md`.
3. Evaluate Godot 4 port scope using the already engine-agnostic modules (`web/src/config/balance.ts`, `web/src/physics/`, `web/src/game/RunState.ts`, `web/src/level/LanternholdData.ts`) as the spec for the port.

---

### Track C: Gameplay & Content Expansion — *Playable Depth*

**Goal:** Deepen the core adventure loop and replayability while keeping the 10-year-old-friendly readability.

**Candidate features (pick 1–2 per PR):**
1. **Gamepad support**: Add `navigator.getGamepads()` polling directly inside `web/src/game/InputController.ts` (left stick move, right stick look, triggers fire, face buttons interact/sprint/map).
2. **Dash / Lantern Burst ability**: Short-cooldown movement dash or alternate-fire knockback pulse integrated with `WeaponHeat` and `Player.step()`.
3. **Speedrun HUD & split timer**: Optional live run timer toggle in Settings, per-room splits (Hub, Cistern, Forge, Vault, Escape), and split comparison against personal best in `RunRecap.ts`.
4. **New enemy archetype or wing**: Add a shield-bearing or leaping enemy in `web/src/entities/Enemy.ts`, or a bonus challenge room connected to the Hub.
5. **External low-poly glTF/GLB props**: Introduce `GLTFLoader` for hero props (Lantern Rifle, Mara, Guardian) if moving beyond procedural meshes.
