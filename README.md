# Lanternhold

![Live gameplay showing a Lantern Rifle hit on a Prowler in the Hub](./assets/hub-gameplay.png)

A single-player, real-time 3D first-person adventure built for the browser with **Three.js**, **TypeScript**, and **Vite**.

The repository also includes a standalone Godot 4 version of the Hub combat slice. See the [Godot project README](./godot-eval/README.md) for editor, play, and Windows export instructions.

Sprint through a stylized storybook fortress maze, defeat the monsters guarding two magic seals (the Blue Cistern and the Amber Forge), rescue Princess Mara, and race through the illuminated escape passage to victory—all with lively movement, readable enemy telegraphs, and blood-free combat designed to be approachable for a 10-year-old audience.

### Visual Progress & Target Concept

The Hub uses cool slate stone, staggered flagstones, and a warm pool of light beneath the central lantern. The live capture uses the default 4× world MSAA and shows the Prowler raising its arms as a Lantern Rifle shot lands, with the purple Vault gate behind it.

| Live Hub Gameplay (Three.js) | AI Concept Reference |
| :---: | :---: |
| ![Prowler hit in the updated Hub](./assets/hub-gameplay.png) | ![AI concept for the Hub and Lantern Rifle](./assets/demo.jpg) |

### Godot 4 Hub Demo

![The Lantern Rifle hits a Prowler beneath the central lantern in the Godot 4 Hub](./assets/hub-godot4-demo.png)

---

## Current Status

| Milestone | Scope | Status |
| --- | --- | --- |
| **1. Movement & browser build** | Vite + Three.js + TypeScript scaffold, Pointer Lock look, WASD + Shift sprint, 2D XZ sliding collision, stylized test arena, Pause/Settings menu, production build | Done |
| **2. Combat room** | Lantern Rifle (hitscan + visible bolt tracer + heat/overheat), medkits, Prowler, Spitter, Web Audio cues | Done |
| **3. Complete greybox run** | Hub, Cistern, Forge, wing connector, Vault, Mara's escape route, stars & victory screen | Done |
| **4. Checkpoint & playtest** | Vault checkpoint retry, encounter tuning, landmark sightlines, toggleable minimap, playtest polish | Done |
| **5. Stylized polish & bundle** | Refined chunky storybook props, lighting, boss silhouette, muzzle flash, outdoor victory scene & deployable static bundle | Done |

---

## Controls

| Action | Input |
| --- | --- |
| Move | `W` `A` `S` `D`, Arrow keys, or Mouse Wheel (forward/back) |
| Sprint | Hold `Shift` (no stamina bar) |
| Look | Mouse (Pointer Lock) |
| Fire | Hold Left Mouse Button or `Space` |
| Interact | `E` |
| Toggle Minimap | `M` |
| Pause & Settings | `Esc` |

- **Blue Cistern.** Circle the basin to take on the two Prowlers from different sides.
- **Amber Forge.** The Spitter's charge ring flashes just before it fires. Use a pillar to break its line of sight and cool the rifle while the Prowler closes in.
- **Vault.** Step inside to damage the Guardian. Dodge out of its lit charge path and aim at the back crystal when it crashes into stone.
- **Escape.** Follow Mara's lanterns through the service passage. Sprint between pieces of cover to reach the Spitter, then return to the Hub for the final guard.

The victory recap shows active elapsed time, damage taken, Guardian weak-point hits, and stars earned. Retrying from the Vault checkpoint rolls back time and combat stats to the checkpoint snapshot. Your fastest clear is saved in this browser. The elapsed-time update starts a fresh personal-best record.

---

## Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) 22+ (with `npm`)
- A modern desktop browser with WebGL 2 and Pointer Lock support (Chrome, Edge, Firefox, Safari)

### Install & Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`) and click **Enter Lanternhold**.

### Other Scripts

```bash
npm run typecheck   # Run TypeScript compiler checks (tsc --noEmit)
npm test            # Run unit tests (Vitest)
npm run build       # Build static production bundle to dist/
npm run preview     # Preview the production bundle locally
npm run screenshot -- assets/hub-gameplay.png  # Refresh the README capture after building
npm run benchmark:m1 # Compare 1920x1080 Hub and Vault rendering profiles
npm run capture:pathtracer -- 48 # Capture fixed-camera raster and path-traced views after building
```

The benchmark uses a local Chrome or Edge installation and writes screenshots and repeated frame-time results to `benchmark-results/milestone1-followup/`. To compare two profiles, run `npm run benchmark:m1 -- --trials=2 msaa msaa2` after building.

### WebGL 2 and WebGPU

**WebGL 2** brings the OpenGL ES 3.0 rendering model to the browser. It works well for conventional 3D rendering and has mature browser and engine support. **WebGPU** follows the style of modern APIs such as Vulkan, Metal, and Direct3D 12, with explicit pipelines, render passes, and command submission. It also supports compute shaders for tasks such as particle simulation and image processing. [Khronos WebGL overview](https://www.khronos.org/webgl/) · [Chrome's WebGL-to-WebGPU guide](https://developer.chrome.com/docs/web-platform/webgpu/from-webgl-to-webgpu)

Both backends can render the same scene with nearly identical results when they use equivalent algorithms and settings. The scene supplies geometry, materials, lights, and a camera. Each renderer turns those inputs into pixels, so differences in shader code, shadow filtering, bloom, antialiasing, or tone mapping can change the final image. For example, two shadow filters can draw noticeably different edges from the same light and geometry.

| WebGL 2 | WebGPU |
| :---: | :---: |
| ![WebGL 2 Hub combat frame with a long enemy shadow across the floor](./assets/hub-webgl2-comparison.jpg) | ![WebGPU Hub combat frame with matching enemy and pillar shadows across the floor](./assets/hub-webgpu-comparison.jpg) |

Hub benchmark captures from Edge/Chrome on Windows with an Intel Arc 140T at 1080p and 4× MSAA. The Three.js r174 workaround in `WebGPUPointLightShadowR174.ts` restores the enemy and pillar cast shadows on WebGPU. The [rendering guide](./docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#31-渲染后端升级webgl-2--webgpu已完成s2) records the full-frame GPU comparison.

Open the game with `?backend=webgpu` to try hardware WebGPU with automatic WebGL 2 fallback. The renderer badge shows the active backend. WebGPU uses 4× MSAA when requested at 2 or more samples, and uses contact AO when a GTAO preset is selected unless `fakeAO=0` is set. Run `npm run benchmark:m1 -- --trials=1 webgpu webgpu-baseline` to check both WebGPU modes. Set `BROWSER_PATH` to Chrome's executable to select Chrome explicitly. The WebGPU benchmarks require the requested backend, check the scene and rifle in both combat frames, and verify the enemy's cast shadow in the scripted Hub frame.

At 1080p on an Intel Arc 140T, skipping the multisampled depth resolve saved **2.0 ms (16%)** of median GPU time in the Hub and **2.4 ms (21%)** in the Vault while retaining 4× world MSAA; deferring sealed-Vault shadow refreshes while outside the Vault cut Hub draw calls by **27%** (`718 → 523`) and brought Hub GPU time down to **10.4 ms median / 11.5 ms p95**. The 95th-percentile browser frame interval stayed near 17 ms. [Rendering benchmark details](./docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#211-里程碑-1-后续复测)

For in-game comparisons, add `?msaa=2`, `?bloomScale=0.5`, `?floorContactShadows=1`, `?volumetric=0`, `?reflections=0`, `?colorGrade=0`, or `?gi=0` to the game URL. Volumetric light shafts, Cistern planar water reflections, room-aware filmic color grading, and spatially blended per-room indirect lighting (`LightProbe`) are all on by default. The contact-shadow option keeps enemy decals on the floor during animation.

### Path-tracing demo

Open `/pathtracer.html` on the dev or preview server to switch between raster and path-traced renders from fixed Hub and Cistern cameras. Try `/pathtracer.html?view=cistern&samples=1` to see the first complete path-traced sample. The demo defaults to 64 samples.

After building, `npm run capture:pathtracer -- 48` uses local Chrome or Edge to write screenshots and a timing report to `benchmark-results/pathtracer/`. The sample count must be a positive integer and defaults to 48. If a view fails to become ready or reach its target within 90 seconds, the command exits with an error before saving that screenshot or writing a new report. [Rendering experiment details](./docs/RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#4-固定机位路径追踪实验)

### Deploy Anywhere

Running `npm run build` outputs a self-contained static bundle in `dist/` (using relative paths via `base: './'`). You can host `dist/` on GitHub Pages, Netlify, Cloudflare Pages, Vercel, or any static web server with zero backend setup.

---

## Project Structure

```text
.
├── assets/
│   ├── hub-gameplay.png        # Live Hub combat screenshot
│   └── demo.jpg                # AI-generated visual target concept
├── scripts/
│   └── capture-screenshot.mjs  # Headless browser WebGL screenshot capture tool
├── tests/
│   ├── game/                   # RunState & WeaponHeat unit tests
│   └── physics/                # Collision, NavGrid & Raycast unit tests
├── index.html                  # Browser entry page
├── vite.config.js              # Vite build & dev config
└── src/
    ├── main.ts                 # App entry point
    ├── Game.ts                 # Three.js renderer, HDR bloom composer, 60 Hz loop, Pointer Lock
    ├── style.css               # HUD, minimap & storybook menu styling
    ├── config/
    │   └── balance.ts          # Engine-agnostic player, rifle, enemy & simulation constants
    ├── physics/
    │   ├── collision.ts        # Substepped 2D XZ circle-vs-AABB sliding collision solver
    │   ├── raycast.ts          # 3D ray-vs-AABB/cylinder hitscan & swept projectile checks
    │   └── navgrid.ts          # 2D A* navigation grid generated from level colliders
    ├── game/
    │   ├── Encounter.ts        # Encounter tracking with pre-registration for delayed spawns
    │   ├── RunState.ts         # Run phases, seal Set, stars & Vault checkpoint snapshot/restore
    │   ├── WeaponHeat.ts       # Lantern Rifle fire cadence, cooling & overheat lock
    │   └── Settings.ts         # localStorage-backed user preferences (FOV, sensitivity, volume, motion)
    ├── entities/
    │   ├── Player.ts           # First-person camera rig, movement, 3/4 Lantern Rifle viewmodel
    │   ├── Enemy.ts            # Prowler, Vault Guardian & Spitter state machines + flip defeat
    │   └── Interactables.ts    # DoorGate, SealPedestal, MaraCell & escape route guide
    ├── level/
    │   ├── LanternholdData.ts  # Static fortress walls, enemy/medkit spawns & Mara escape route
    │   ├── LanternholdLevel.ts # Procedural 3D fortress assembly, instanced stones, columns & lights
    │   └── ProceduralTextures.ts # Canvas2D stone, wood, door & contact-AO texture generators
    ├── audio/
    │   └── SoundEngine.ts      # Procedural Web Audio API sound synthesizer
    ├── vfx/
    │   └── Effects.ts          # Tapered bolt tracers, starburst impacts, Spitter orbs & medkits
    └── ui/
        ├── HudAndMenus.ts      # Title, Pause/Settings, Try Again, Victory screens & HUD
        └── Minimap.ts          # Toggleable (M) top-left 2D canvas minimap
```

---

## Architecture Notes

- **Fixed-timestep simulation.** Game logic runs at 60 Hz with clamped frame deltas. During gameplay, the renderer interpolates camera movement, enemy poses, and projectiles between simulation ticks. The epilogue keeps its scripted courtyard camera.
- **Engine-agnostic core:** Balance constants, settings, and collision/gameplay logic are kept decoupled from Three.js rendering and DOM code so the game stays easy to test and cleanly supports a potential future upgrade to **Godot 4**.
