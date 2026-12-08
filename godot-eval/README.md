# Lanternhold — Godot 4 Evaluation (Option B: Hub Lighting & Walkthrough)

This standalone Godot 4.7 project lives on the `experiment/godot4-eval` branch so we can evaluate Godot 4's Vulkan **Forward+** renderer, 3D physics, and visual editor workflow side-by-side against our Three.js WebGL 2 / WebGPU build.

## Open in the Godot 4 Editor

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot-eval -e
```

Or run the playable walkthrough directly:

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot-eval
```

## Controls & Live Effect Toggles

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` / Arrows | Move (6.0 m/s walk) |
| `Shift` | Sprint (9.0 m/s) |
| Mouse | Look (click window to re-capture cursor) |
| `Esc` | Release mouse cursor |
| `F1` | Toggle **SDFGI** (real-time Signed Distance Field Global Illumination) |
| `F2` | Toggle **VolumetricFog** (real 3D volumetric haze around lantern & torches) |
| `F3` | Toggle **SSAO** (real screen-space ambient occlusion) |
| `F4` | Toggle **4× MSAA** |

## What to Explore in the Editor

1. **`scenes/Hub.tscn` (Scene Tree):** Click `WorldEnvironment` → `Environment` in the Inspector to tweak `SDFGI`, `VolumetricFog`, `SSAO`, `Glow`, and `ACES` tonemapping live in the 3D viewport.
2. **`HubLanternLight` (`OmniLight3D`):** Drag it around in the 3D viewport or adjust `Light Energy`, `Shadow Blur`, and `Volumetric Fog Energy` to see shadows and bounce light update in real time.
3. **`scripts/HubBuilder.gd` (`@tool`):** Uses Godot's `@tool` annotation so procedural meshes and `StaticBody3D` colliders render directly inside the editor viewport.
4. **`scripts/Player.gd` (`CharacterBody3D`):** Uses Godot's built-in 3D capsule collision and `move_and_slide()` with Lanternhold's exact constants from `src/config/balance.ts`.

## Intel Arc 140T 1080p Benchmark Snapshot

Captured via:
```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot_console.exe" --path godot-eval --resolution 1920x1080 -- --capture=C:/Users/wei.du/WorkAtTPVision/test/maze_runner/benchmark-results/godot4-hub.png
```

- **Renderer:** Vulkan 1.4.348 Forward+ on Intel Arc 140T (16 GB)
- **Settings:** 1920×1080, 4× MSAA, 4096 soft shadow atlas, **SDFGI + VolumetricFog + SSAO + Glow + ACES all ON**
- **Frame time (120 frames):** **p50 = 11.11 ms / p95 = 11.62 ms** (~87–90 FPS)
- **Three.js WebGPU comparison:** Hub 4× MSAA GPU p50 = **8.72 ms** (without real-time SDFGI, SSAO, or 3D volumetric fog)

## Next (Milestone 2 / Option A)

- Add the **Lantern Rifle** viewmodel (separate `SubViewport` / camera layer), `RayCast3D` hitscan, bolt tracer, and heat bar.
- Add the **Hub Prowler** with a baked `NavigationRegion3D` + `NavigationAgent3D` (replacing our custom 2D A* grid) and melee telegraph/flip-defeat state machine.
