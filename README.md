# Lanternhold

Lanternhold is a single-player first-person adventure. Explore a storybook fortress, activate the Blue and Amber seals, defeat the Vault Guardian, and guide Princess Mara to safety.

| Web edition | Godot 4 edition |
| --- | --- |
| ![Web edition combat in the Hub](assets/hub-gameplay.png) | ![Godot edition combat in the Hub](assets/hub-godot4-demo.png) |
| Three.js, TypeScript, and Vite. Runs in a desktop browser. | Godot 4.7.2 with Vulkan Forward+. Runs in the editor or as a Windows standalone build. |
| [Controls, builds, and rendering tools](web/README.md) | [Controls, editor setup, and Windows export](godot/README.md) |

## Run locally

**Web** requires Node.js 22+ and a desktop browser with WebGL 2 and Pointer Lock. From the repository root, run the following and open the URL Vite prints.

```sh
cd web
npm ci
npm run dev
```

**Godot** requires Godot 4.7.2 on your PATH. From the repository root, run the following command. To edit the game, open `godot/project.godot` in the Godot editor.

```sh
godot --path godot
```

## Repository layout

| Path | Contents |
| --- | --- |
| [`web/`](web/) | Browser game, Vite build, Vitest suite, and capture tools. The production bundle is written to `web/dist/`. |
| [`godot/`](godot/) | Godot project, scenes, scripts, shaders, and headless gameplay smoke test. |
| [`docs/`](docs/) | [Game design](docs/GAME_DESIGN.md), architecture, and rendering notes. |
| [`assets/`](assets/) | Documentation screenshots and concept art. |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Separate checks for Web and Godot. |
