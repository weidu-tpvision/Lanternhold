# Lanternhold — Godot 4 Edition

A complete, standalone Godot 4.7 implementation of **Lanternhold** powered by **Vulkan Forward+**, 3D physics, baked full-fortress 3D navigation, custom spatial shaders, GPU particles, 3D spatialized audio, and gamepad support. It lives alongside the [Three.js browser version](../README.md).

## Play or Open in the Godot 4 Editor

**Run the exported Windows standalone build (no Godot install needed):**

```powershell
.\godot\builds\windows\Lanternhold.exe
```

**Run directly from the Godot 4 CLI:**

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot
```

**Open in the Godot 4 Editor:**

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot.exe" --path godot -e
```

## Export Standalone Windows `.exe`

With the Godot 4.7.2 export templates installed, build a single-file `godot/builds/windows/Lanternhold.exe` (with `.pck` embedded):

```powershell
& "C:\Users\wei.du\AppData\Local\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\godot_console.exe" --headless --path godot --export-release "Windows Desktop" builds/windows/Lanternhold.exe
```

## Controls (Keyboard + Mouse & Gamepad)

| Action | Keyboard / Mouse | Gamepad |
| --- | --- | --- |
| Move | `W` `A` `S` `D` / Arrows / Mouse Wheel (forward/back) | Left Stick |
| Sprint | Hold `Shift` | `L3` |
| Look | Mouse | Right Stick |
| Fire Lantern Rifle | Hold Left Mouse Button / `Space` | `RT` |
| Interact (Seals / Mara) | `E` | `X` / `Square` |
| Toggle Minimap | `M` | `Select` / `Back` |
| Pause & Settings | `Esc` | — |
| Quick Retry / Reset | `R` (Vault checkpoint if armed; `Shift+R` full reset) | — |
| Live Forward+ Toggles | `F1` SDFGI · `F2` VolFog · `F3` SSAO · `F4` 4× MSAA | — |

## What's Inside

- **Full 6-Zone Fortress (`scenes/Fortress.tscn`, `scripts/FortressBuilder.gd`):**
  - **Central Hub**, **Blue Cistern** (custom animated water shader `shaders/cistern_water.gdshader`), **Amber Forge** (`GPUParticles3D` rising embers), **Wing Connector**, **Vault**, **Service Passage**, and **Outdoor Victory Courtyard** (twilight `ProceduralSkyMaterial` sky).
  - Full-fortress baked 3D `NavigationMesh` and distance-faded per-room `OmniLight3D` lighting.
- **Complete Progression & Interactables (`scripts/interactables/`, `scripts/FortressController.gd`):**
  - 5 `Tween`-animated sliding `DoorGate`s, Blue & Amber `SealPedestal`s with `GPUParticles3D` activation bursts, 3 `Area3D` `MedkitPickup`s, and Princess Mara's 4-sided iron `MaraCell` with illuminated escape lanterns.
- **All 8 Enemies & Vault Guardian Boss (`scripts/Prowler.gd`, `scripts/enemies/`):**
  - **Prowlers** (melee NavMesh pursuers), **Spitters** (charge-ring telegraph + glowing `SpitterOrb` projectiles), and the **Vault Guardian** boss (lit floor charge-path telegraph, wall/pillar crash stun, `Area3D` back-crystal weak point for `2.2×` damage, and live boss health bar).
  - Blood-free flip defeat + `DefeatBurst` starlight `GPUParticles3D`.
- **No-Clip Viewmodel, 3D Audio & Complete UI (`scripts/ui/`, `scripts/core/`):**
  - Self-contained `Player.tscn` with dedicated `SubViewport` Lantern Rifle, optional camera shake, and gamepad vibration haptics.
  - Procedural in-memory `AudioStreamWAV` synthesizer (`SoundSynth.gd`) with 2D weapon/UI audio and 3D spatialized `AudioStreamPlayer3D` enemy/world cues.
  - Title Screen, Pause & Settings menu (persisted in `user://settings.cfg`), Try Again (with Vault Checkpoint Retry), Victory Recap (with saved personal best in `user://records.cfg`), and toggleable 2D `Minimap`.
