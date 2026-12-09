# Lanternhold — Godot 4 Evaluation (Option A: Full Hub Vertical Slice)

This standalone Godot 4.7 project lives on the `experiment/godot4-eval` branch so we can evaluate Godot 4's Vulkan **Forward+** renderer, 3D physics, baked 3D NavMesh AI, signals, and visual editor workflow side-by-side against our Three.js WebGL 2 / WebGPU build.

## Open in the Godot 4 Editor

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot-eval -e
```

Or run the playable Hub combat slice directly:

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot-eval
```

## Export Standalone Windows `.exe` (No Godot Install Needed)

With the Godot 4.7.2 export templates installed, build a single-file `builds/windows/Lanternhold.exe` (with `.pck` embedded):

```powershell
New-Item -ItemType Directory -Force -Path godot-eval/builds/windows | Out-Null
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot_console.exe" --headless --path godot-eval --export-release "Windows Desktop" builds/windows/Lanternhold.exe
```

## Controls & Live Effect Toggles

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` / Arrows | Move (6.0 m/s walk) |
| `Shift` | Sprint (9.0 m/s) |
| Mouse | Look (click window to re-capture cursor) |
| Left Mouse Button / `Space` | Fire Lantern Rifle (hold for auto-fire; watch heat bar) |
| `R` | Respawn Prowler & reset health/heat |
| `Esc` | Release mouse cursor |
| `F1` | Toggle **SDFGI** (real-time Signed Distance Field Global Illumination) |
| `F2` | Toggle **VolumetricFog** (real 3D volumetric haze around lantern & torches) |
| `F3` | Toggle **SSAO** (real screen-space ambient occlusion) |
| `F4` | Toggle **4× MSAA** for the world and rifle viewmodel |

## What's Inside (Option A Systems to Explore)

1. **`scenes/Hub.tscn` (Scene Tree):**
   - `WorldEnvironment`: live `SDFGI`, `VolumetricFog`, `SSAO`, `Glow`, and `ACES` tonemapping.
   - `HubNavRegion` (`NavigationRegion3D`) + `HubGeometry` (`scripts/HubBuilder.gd` with `@tool`): builds the Central Hub in both the Editor viewport and at runtime, then bakes Godot's built-in 3D `NavigationMesh` around the walls and pillars.
   - `Prowler` (`CharacterBody3D`, `scripts/Prowler.gd`): uses `NavigationAgent3D` for 3D NavMesh pathfinding, implements `patrol → chase → windup → recovery → defeated` (with raised-arms telegraph and blood-free flip defeat), and emits Godot signals (`damaged`, `defeated`, `melee_hit_player`).
   - `ViewmodelLayer` (`CanvasLayer` → `SubViewport` with `own_world_3d = true`): renders `LanternRifle` (`scripts/LanternRifle.gd`) on a dedicated transparent viewport so the rifle never clips into walls and doesn't re-run `SDFGI`/`VolumetricFog`.
   - `SoundSynth` (`scripts/SoundSynth.gd`): procedural in-memory `AudioStreamWAV` sound effects (rifle fire, hit confirm, overheat, windup, damage, defeat chord).
   - `PerfHud` (`scripts/PerfHud.gd`): crosshair + gold hit-confirm tick, health bar, red damage flash, rifle heat bar, objective pill, and `F1`–`F4` toggles.

## Intel Arc 140T 1080p Benchmark Snapshot

Captured via:
```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot_console.exe" --path godot-eval --resolution 1920x1080 -- --capture=C:/Users/wei.du/WorkAtTPVision/test/maze_runner/benchmark-results/godot4-hub-combat.png
```

- **Renderer:** Vulkan 1.4.348 Forward+ on Intel Arc 140T (16 GB)
- **Settings:** 1920×1080, 4× MSAA, 4096 soft shadow atlas, **SDFGI + VolumetricFog + SSAO + Glow + ACES all ON** + `SubViewport` viewmodel + Prowler + baked 3D NavMesh
- **Frame time (120 frames):** **p50 = 12.12 ms / p95 = 12.50 ms** (~80–83 FPS; walkthrough without combat SubViewport was `10.61 ms` p50)
- **Playtest note.** The Godot Hub felt more comfortable during the large-display playtest. The Godot controller applies received mouse deltas directly. [Godot player controller](scripts/Player.gd) · [Browser smoothing experiment](../docs/NEXT_STEPS.md#browser-mouse-look-smoothing-experiment)
