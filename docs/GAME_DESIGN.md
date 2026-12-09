# Lanternhold · Game design and implementation proposal

**Status:** Revised for final review. Core direction, visual style, scoring, and browser-based Three.js stack are agreed. Implementation begins once you approve this updated plan.

## 1. The game

Lanternhold is a single-player, real-time 3D first-person adventure for a 10-year-old audience, playable directly in a desktop web browser. You sprint through a stylized storybook fortress maze, defeat the monsters guarding two magic seals, and free Princess Mara. She opens a shortcut back to the entrance. Defeating monsters earns stars and unlocks the way forward. Once the final encounter is cleared, crossing the exit with Mara wins the game.

The first release target is one complete level, aimed at **5–10 minutes on a first successful run** (with room to add optional side-alcove skirmishes during playtesting if we want a longer 10–15 minute run). Keep the pace lively with quick movement, spacious turns, and short encounters. Monsters signal attacks with a readable motion and sound. When the player takes damage, flash the screen red briefly. When a monster is defeated, it flips once and disappears. Keep all combat effects blood-free. On player defeat, fade out to a “Try again” screen.

### Visual style

- **Stylized, chunky low-poly storybook fortress.** Build environments, props, and characters from clean, readable geometric shapes with crisp silhouettes and warm, inviting lighting rather than heavy realistic textures.
- **Landmark-driven palettes.** Give each major space a strong color and lighting identity—warm golden lantern light in the central hub, cool shimmering blue in the cistern, and glowing amber in the forge—so players orient themselves naturally.

### What should make it fun

- **Move while fighting.** Strafe around a monster, use cover against projectiles, and choose which target to defeat first. Required encounters should give the player space to dodge and recover.
- **Learn a place.** The blue cistern, amber forge, and central lantern give players reference points. Paths loop back to places they recognize, and the two seals are reachable in either order.
- **Finish with an escape.** Once freed, Mara opens the service passage and lights the route from a protected walkway. The last encounter opens the exit gate. Crossing the threshold wins immediately and shows both characters outside together.

## 2. Playable level

### Route and encounter layout

```text
                     Vault and Mara
                     |               |
           Seal gate |               | Service passage (opens on rescue)
                     |               |
Entrance and exit -- Hub ------------+
                     | |
                     | +---- Forge (amber seal)
                     |         |
                     +---- Cistern (blue seal)
```

| Area | What the player does | Design purpose |
| --- | --- | --- |
| Entrance and hub | Defeat one isolated melee monster to open access to the wings. See the exit and the vault gate with two empty seal sockets. | Establish the destination and teach combat in a spacious room. |
| Cistern | Defeat two Prowlers around the central basin to enable the blue seal. A side alcove holds a medkit. | Teach strafing and give the player space to circle during a fight. |
| Forge | Use pillars to dodge a Spitter's orbs and defeat it and the Prowler to enable the amber seal. | Teach projectile dodging and using cover. |
| Wing connector | Take a side passage directly between wings. Each end previews the other wing's landmark. | Reward exploration and support either seal order. |
| Vault | Go through the seal gate and defeat the larger Prowler guarding Mara's cell. There is room to circle it and a medkit is visible from the entry. | Offer a higher-value fight, then let the player free Mara. |
| Escape | Follow Mara's lanterns through the service passage. Defeat a Prowler and Spitter that arrive from visible alcoves. When the exit gate opens, run through it. | Reuse a familiar space and give the player a clear finish line after the final fight. |

Both seals and the cell use the same interact control once their assigned monsters are defeated. Keep room to run, circle, or retreat during fights. Alternate corridors still lead through the same progression checks. Locked objectives use plain prompts such as “Defeat the monsters to activate the blue seal.” Keep the final gate closed until Mara is free and both escape monsters are defeated. Her walkway and the ending animation show her escaping with the player without an escort timer.

Use a flat floor for the first level, with ceilings, pillars, alcoves, and other height variation in the scenery. Start with roughly 3.5 m-wide standard corridors and wider encounter rooms. Give important junctions a view of a landmark or distinctive signage. Use symbols and shapes alongside colors on the seals and their sockets. Keep optional dead ends short and reward them with a visible pickup. Test the level without a minimap first and add one only if players continue getting lost after signage and sightlines improve.

### Controls and combat

| Action | Initial input | Behavior |
| --- | --- | --- |
| Move and look | WASD and mouse (Pointer Lock) | Quick acceleration and stopping, normalized diagonal movement, and separate horizontal body yaw and vertical camera pitch. |
| Sprint | Hold Shift | Faster movement with no stamina meter. Sprint slows to normal movement while firing. |
| Fire | Hold left mouse button or Space | The Lantern Rifle fires an instant hitscan shot paired with a fast visible energy-bolt tracer from muzzle to impact. Holding fire overheats it after a short burst, with a clear cooldown indicator. |
| Interact | E | Activate a seal or free Mara when close and facing the object. A short prompt shows what to do. |
| Pause | Esc (or pointer lock exit) | Pause to free the cursor, resume, restart the run, or change settings. |

Use a wide first-person view with adjustable field of view and mouse sensitivity. Default to a steady camera and provide toggles for camera shake and motion effects. The HUD needs health, weapon heat, a crosshair with a subtle hit-confirm tick, and a short current objective such as “Find the blue seal.” In addition to the HUD heat bar, show heat near the crosshair (a subtle arc) and via a glowing crystal/barrel on the rifle model so younger players immediately see why firing pauses on overheat. Show a small star notification when a monster is defeated. Use sound and animation together for enemy telegraphs. On a damaging hit, show one brief translucent red screen flash that fades smoothly.

### Starting balance values

| System | Starting values and intent |
| --- | --- |
| Player | 100 health, 6 m/s movement, 9 m/s sprint. Medkits restore 30 HP up to the cap and stay available if touched at full health. |
| Lantern Rifle | 25 damage per hit, one shot every 0.22 s. Each shot adds 15 heat out of 100, with cooling beginning 0.35 s after the last shot. A shot that reaches the cap still fires (7 shots = 175 max damage per burst). Overheat locks firing for about 1.4 s with an audio/visual cooldown cue and clears heat when it ends. Tune the passive cooling rate first, starting near 45 heat/s. |
| Prowler | 75 HP, 4.5 m/s chase, and a 0.8 s audible windup before its 15-damage melee attack. Three rifle hits defeat it and earn one star. Give it a slightly generous hurtbox for approachable aiming. |
| Spitter | 50 HP. Telegraphs for about 1 s, then fires a visible orb at roughly 6 m/s for 10 damage. Stops to shoot and moves toward a clear firing position if it loses sight of the player. Two rifle hits defeat it and earn one star. |
| Vault guardian | Reuse the Prowler with 125 HP, a larger silhouette, and the same recognizable windup. Five rifle hits defeat it and earn three stars. |

Give both enemy attacks a visible recovery window. Have enemies respond to direct damage by investigating the player's last position, then return to a local patrol if they lose contact. Design for at most two engaged enemies at once and keep safe room transitions outside pursuit areas. Treat weapon heat as a short breather between bursts and check during playtests whether younger players find the crosshair/rifle heat cues easy to read.

### Run flow and scope

`Clear the hub → clear both wings and activate their seals → defeat the guardian → free Mara → clear the exit encounter → cross the exit → victory`

Start with a title screen, pause menu, retry screen, and a victory screen that celebrates the rescue and shows the stars earned from defeating monsters. Stars are kept as a straightforward run score on the victory screen, and gates check their assigned encounters directly. On defeat, the player can restart the run. Once the vertical slice works, add one checkpoint at the vault entrance. A checkpoint retry starts with both seals active, the vault encounter reset, the escape inactive, and the player's health and heat restored. Retain stars earned before the checkpoint and clear stars earned on the failed attempt so the same monster cannot be scored twice. Keep separate actions for retrying the checkpoint and restarting the whole run.

The first level needs one weapon, two enemy behaviors, one guardian variant, one rescue, and one escape. Defer additional levels, procedural mazes, multiplayer, mobile/touch or gamepad support, a character inventory, custom cinematics, and a persistent save system. Start with chunky greybox geometry, procedural/primitive stylized meshes, simple particle/tracer effects, and synthesized Web Audio scratch sounds. Give the three major spaces distinctive lighting and shapes before adding extra decorative detail.

## 3. Implementation plan

### Engine and project structure

**Chosen stack:** **Three.js + TypeScript + Vite**, targeting any modern desktop web browser (Chrome, Edge, Firefox, Safari) with keyboard, mouse, and WebGL 2. Produces a self-contained static bundle (`web/dist/`) that runs anywhere with zero installation.

| Module | Responsibility |
| --- | --- |
| `web/src/main.ts` & `web/src/Game.ts` | Own the Three.js renderer, fixed-timestep simulation loop, pause/pointer-lock lifecycle, and transitions between title, play, retry, and victory. Rebuild the level state cleanly for retry or restart. |
| `web/src/level/LanternholdLevel.ts` | Define level layout, chunky stylized geometry, landmark lighting, wall colliders, 2D navigation grid, pickups, seals, doors, Mara's walkway, escape trigger, and spawn markers. Bind each gate or interaction to an explicit encounter ID. |
| `web/src/game/Encounter.ts` | Track assigned enemies and emit one cleared event after every enemy is defeated. Register escape enemies before spawning them so delayed arrivals cannot open the exit early. |
| `web/src/game/RunState.ts` | Own seal IDs (in a `Set`), run phase, stars, and checkpoint snapshot. Validate legal transitions and notify the HUD and level doors when objectives or stars change. Scoped to the current run. |
| `web/src/entities/Player.ts` | Own first-person camera rig, horizontal yaw / vertical pitch, circle-vs-wall sliding movement, health, interaction targeting, and Lantern Rifle heat/firing logic. |
| `web/src/entities/Enemy.ts` (`Prowler`, `Spitter`) | Share health, generous hurtbox, hit flash, and defeat flip animation. Each subclass owns its attack telegraph, movement, and patrol/chase/recovery state machine. Configure the Vault Guardian via a stat preset on `Prowler`. |
| `web/src/entities/Interactables.ts` | Reusable classes for `Seal`, `Door`, `Pickup`, `MaraCell`, and `OrbProjectile`. Store dependencies such as seal/encounter IDs on each instance. |
| `web/src/audio/SoundEngine.ts` | Lightweight Web Audio API synthesizer for laser bolts, hit confirms, overheat hiss, enemy telegraphs, pickup chimes, and door/seal feedback—no external audio asset pipeline required for v1. |
| `web/src/ui/HudAndMenus.ts` | HTML/CSS overlay for HUD (health, heat bar + crosshair heat arc, hit-confirm tick, objective text, star toast, interact prompt, capped red damage flash) and Title / Pause / Retry / Victory / Settings screens. |

### Movement, combat, and navigation

1. **Simulation loop & movement:** Run game logic on a fixed 60 Hz timestep accumulator (with clamped frame delta so tab-switching never causes huge jumps). Use the browser Pointer Lock API for mouse look, with separate yaw and clamped pitch. Because the first level has a flat floor, resolve player movement using fast 2D XZ circle-vs-AABB wall collision with smooth sliding—rock-solid at corners and impossible to clip through walls.
2. **Shooting & interaction:** Resolve accepted rifle shots in the simulation step with a camera-center raycast against both solid level geometry and slightly generous enemy hurtboxes so the nearest hit decides whether the shot damages a target or sparks against cover. Spawn a fast visible energy-bolt tracer from the rifle barrel to the hit point, play firing audio, and trigger a crosshair hit-confirm tick on enemy hits. Use a second, short center ray (obstructed by walls) for `E` interactables.
3. **Navigation:** Generate a lightweight 2D A* navigation grid directly from the level's floor/wall blueprint. Keep enemy pursuit bounded to each enemy's encounter zone and keep locked doors outside enemy patrol routes so doors block movement without rebuilding the grid at runtime. Refresh chase paths on a short timer or after meaningful player movement.
4. **Enemy combat & projectiles:** Implement enemy states for `patrol`, `chase`, `windup`, `recovery`, and `defeated`. Re-check melee range and line of sight when a Prowler's swing lands. Move Spitter orbs in the fixed step with a swept segment-vs-wall/player collision check so orbs cannot tunnel through pillars, despawning on impact or timeout. At zero HP, disable enemy movement, attacks, and collision immediately; play a single flip animation on the mesh, then remove it from the scene. Emit one defeat event for encounter progress and star credit upon entering `defeated`.

### Objectives, checkpoints, and UI

- Model run phases as `exploring`, `vault_open`, `escaping`, `won`, and `lost`. Clearing a wing encounter enables its seal. Activating both unique seals opens the vault gate. Clearing the guardian enables Mara's cell interaction. Freeing Mara opens the service passage, starts her scripted walk along the protected walkway (lighting lanterns as she goes), and triggers the escape encounter once. Clearing the escape encounter opens the exit gate. A player exit zone beyond the gate triggers victory when a living player crosses during `escaping` with the gate open.
- Store activated seal IDs in a `Set` so repeat interactions cannot double-count. Consume enemy defeat events once per enemy and update stars and encounter state independently. Within each simulation step, resolve a valid exit crossing before applying damage from that step. Drive the red HUD flash from actual damage applied, refreshing the fade with capped opacity so hits never stack into an opaque screen.
- For checkpoint retry, rebuild the level into the vault-entry configuration: hub and both wings cleared with both seals active, pre-vault pickups disabled, health full, heat zero, and stars restored to the checkpoint snapshot. Arm the checkpoint once when the player crosses the vault threshold and show a brief HUD notification.
- Build menus and HUD with clean HTML/CSS overlays over the WebGL canvas. Listen to `pointerlockchange` and window `blur` so pressing `Esc` or switching tabs cleanly pauses the simulation and timers, and guard mouse-down firing so clicking UI buttons or re-locking the pointer never fires a stray shot. Persist settings (mouse sensitivity, FOV, volume, motion/shake toggle) in `localStorage`, separate from run state.

## 4. Build order and acceptance checks

| Milestone | Work | Done when |
| --- | --- | --- |
| 1. Movement and browser build | Scaffold Vite + Three.js + TypeScript project, input/Pointer Lock, test room, sliding collision, pause menu, and production build (`npm run build` from `web/`). | Dev and static production builds launch cleanly in the browser. Running, sprinting, looking, and tight corner turns feel responsive, and the player cannot clip through walls. |
| 2. Combat room | Add Lantern Rifle (hitscan + visible bolt tracer + crosshair/barrel heat), health, medkit, Prowler, Spitter, and Web Audio cues. | Both enemy attacks are clearly telegraphed and dodgeable. Damage flashes red briefly, hit confirms feel crisp, defeated monsters flip once and vanish, shots/orbs stop on walls, medkits clamp cleanly, and overheat recovers reliably. |
| 3. Complete greybox run | Build hub, cistern, forge, wing connector, vault, Mara's walkway, and escape route. Connect HUD, stars, retry, and victory screen. | Complete the run in both seal orders. Leaving a monster alive keeps its objective locked even when approaching via the wing connector. Each defeat awards stars once. Final defeat opens the exit gate, and crossing wins immediately. |
| 4. Checkpoint and playtest | Add vault checkpoint retry, tune encounter timing/pacing, strengthen landmark readability, and playtest with target-age feedback. | Restarting before the vault resets the full run. Retrying from the vault restores seals, encounters, and pre-vault stars accurately. Players understand what opens each gate and can recover after taking hits. |
| 5. Stylized polish and deployable bundle | Refine chunky storybook geometry, landmark lighting, enemy silhouettes, weapon feedback, sound effects, menus, and victory scene. | Exercise win, defeat, checkpoint retry, full restart, pause, focus loss, and settings in the built bundle. Hold a steady 60 FPS at 1080p in a standard desktop browser during the busiest encounter. |

During playtests, record run time, where players hesitate or backtrack, and which encounters cause repeated retries. Ask what players thought opened each gate. If an encounter feels too intense, increase warning time, widen the fighting space, or stagger enemy attacks.

For rendering changes, compare a fixed Hub combat view and a repeatable Vault fight on the existing WebGL 2 build. Use a fixed 1080p output and render scale, record median and 95th-percentile frame times, and check enemy silhouettes, attack cues, and landmark lighting in motion. The first experiment compares GTAO with the existing contact shadows. See the [rendering upgrade guide](./RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#21-下一项里程碑).

## 5. Agreed decisions

1. **Engine & platform (v1):** Browser-based **Three.js + TypeScript + Vite** (desktop keyboard + mouse with Pointer Lock) so the game runs anywhere via a standard web browser with no engine install.
2. **Visual style:** **Stylized/chunky low-poly storybook fortress** built from crisp geometric shapes and distinct landmark lighting (warm hub, blue cistern, amber forge).
3. **Stars:** Kept as a straightforward **run score on the victory screen** for v1 (no extra rating tiers or reward shop yet).

### Future upgrade path (Godot 4)

Once the browser v1 proves out the fun, pacing, and level flow, **Godot 4 (GDScript)** is the planned upgrade path if we want a fuller game-engine experience—such as multi-floor 3D levels, visual scene editing, built-in 3D physics and navmesh baking, skeletal character animations, richer lighting/shaders, and native Windows/macOS/Linux builds.

To make a future migration smooth, v1 will keep **pure gameplay state, balance constants, and level layout data** cleanly decoupled from Three.js rendering and browser DOM code.
