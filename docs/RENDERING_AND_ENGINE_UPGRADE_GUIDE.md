# 游戏引擎与 3D 渲染进阶升级指南（从 WebGL 光栅化到 RTX 3070 光线追踪）

本文中的 npm 命令均从 `web/` 目录运行。

本文档承接 [GAME_ENGINE_AND_3D_RENDERING.md](./GAME_ENGINE_AND_3D_RENDERING.md)。Lanternhold 的下一项渲染里程碑是在现有 Three.js / WebGL 2 管线中验证一项可测量的画面改进，同时保留低多边形绘本风格、区域灯光辨识度和战斗提示的可读性。WebGPU、路径追踪和原生引擎各有独立的实验目标。

---

## 1. 升级路线全景图

```mermaid
flowchart LR
    S0["原基线\nThree.js + WebGL 2"] --> S1["里程碑 1（已完成）\n默认 4× MSAA + 点光源阴影按需更新\n（GTAO 暂缓）"]
    S1 --> S1B["里程碑 2（已完成）\n程序化体积光束（God Rays）\nGLSL 丁达尔光柱 + 视线柔和衰减"]
    S1B --> S1C["里程碑 3（已完成）\n蓄水池平面水面倒影（Reflector）\n+ 渲染位姿插值（高刷屏平滑）"]
    S1C --> S1D["里程碑 4（已完成）\n分区电影调色（ColorGradePass）\n+ 空间混合间接光（LightProbe GI）"]
    S1D --> S2["WebGPU 原型（已完成）\nTSL 后处理与材质 + 点光源阴影修复\n+ WebGL 2 自动回退与实测对比"]
    S0 --> S3["路径追踪实验（已完成）\n固定机位 Hub / Cistern 对比\nthree-gpu-pathtracer 0.0.23"]
    S0 -.-> S4["原生移植决策\n基于游戏需求评估 Godot 4"]
```

---

## 2. Lanternhold 的 WebGL 2 画质计划

### 2.1 里程碑 1（已完成：基线测量、MSAA 与阴影优化）

1. **基线与 A/B 测量工具链已落地。** 新增 [web/scripts/benchmark-milestone1.mjs](../web/scripts/benchmark-milestone1.mjs)（`npm run benchmark:m1`）与 [web/src/game/RenderBenchmark.ts](../web/src/game/RenderBenchmark.ts)，支持通过 URL 参数（`?render=baseline|msaa|gtao&dpr=1`）在 **1920 × 1080、1× 渲染比例** 下生成同机位 Hub / Vault 战斗截图，并在正常浏览器 `requestAnimationFrame` 循环中记录预热后的中位数（p50）、第 95 百分位数（p95）与超 16.7 ms 帧占比。
2. **Intel Arc 140T（16 GB）首轮实测结论：**
   - **原始基线（无世界 MSAA）**：金库战斗中位数 **8.40 ms**（~119 FPS），p95 **16.80 ms**。
   - **世界渲染目标 4× MSAA（`samples: 4`）**：明显消除木梁、灯笼铜框、石柱与墙石的低多边形锯齿，零视觉瑕疵，金库战斗稳定 **16.60 ms / p95 17.00 ms**（~60 FPS）。
   - **GTAO（关闭柱脚与墙根假 AO 贴片）**：虽增强了石缝与柱脚暗部，但在 `flatShading` 场景的 Prowler 与 Vault Guardian 脚前地面出现了明显的**横向暗纹伪影**，且金库战斗 p95 升至 **25.10 ms**（73.4% 帧超过 16.7 ms）。
3. **最终落地决策：**
   - **默认启用 4× 世界 MSAA**：`EffectComposer` 默认使用 `HalfFloatType` + `samples: 4` 离屏目标（保留 `?render=baseline` 与 `?render=gtao` 供后续对比）。
   - **落地两项零画质损失的阴影优化**：关闭装饰性墙石（`instancedStones`）的冗余阴影投射（保留墙体 `coreMesh` 投射与石块 `receiveShadow`），并将两盏点光源改为**逐光源 `shadow.autoUpdate = false`** + `Game.updateShadowCasting()` 按可见房间与门/敌人活动状态按需刷新，避免运行期切换 `castShadow` 引发着色器重编译，并将 4× MSAA 相对基线的帧时间增量进一步收窄至 **+0.50 ms**（无头低功耗档位同条件复测）。
   - **暂缓启用 `GTAOPass`**：后续如需再评估，可在 RTX 3070 复测或调整半分辨率与法线/厚度参数以消除地面暗纹后再验证。

#### 2.1.1 里程碑 1 后续复测

默认保留 4× 世界 MSAA 和原有泛光。绘制场景时继续进行深度测试，后处理通过颜色缓冲区读取抗锯齿后的画面，因此可以跳过将多重采样深度缓冲区解析到单采样缓冲区的步骤。门的最后一次移动、敌人生成或消失都会使相关阴影贴图失效。灯光影响范围离开相机视锥时保留待更新状态，重新进入视锥后再刷新。

Intel Arc 140T（16 GB）、无头 Edge、1920 × 1080、1× 渲染比例。两种设置均使用 4× 世界 MSAA 和相同的阴影逻辑，每项 GPU 耗时取两轮试验的中位数平均值。

| 场景 | 开启深度解析 | 跳过深度解析 | GPU 耗时降幅 |
| --- | ---: | ---: | ---: |
| Hub | 13.0 ms | 10.9 ms | 2.0 ms（16%） |
| Vault | 11.2 ms | 8.8 ms | 2.4 ms（21%） |

浏览器帧间隔 p95 仍约为 17 ms。跳过深度解析减少了 GPU 工作量，测试未单独量化阴影缓存修复的性能收益。2× MSAA 节省约 0.1–0.3 ms，但 Hub 截图中的细边缘锯齿略明显。将泛光内部渲染比例减半节省约 0.4–0.6 ms。贴地敌人接触阴影仍可通过 `?floorContactShadows=1` 试用。

随后复查 `report.json` 发现，金库点光源 24 m 影响球覆盖到了中央大厅，导致大厅战斗期间在金库门紧闭时仍每帧触发金库 6 面体阴影刷新（`409/409`）。在 `Game.updateShadowCasting()` 中补充封门遮挡判断（当 `doors.vault` 与 `doors.service` 均完全关闭且玩家位于金库外部时延迟刷新金库阴影）后，同机两轮 `msaa` 复测结果：

- **Hub**：金库阴影刷新由 **409 降至 0**，单帧绘制调用由 **718 降至 523（−27%）**，GPU 耗时进一步降至 **p50 10.37 ms / p95 11.49 ms**（较此前 10.99 / 12.76 ms 再降 0.62 / 1.27 ms）。
- **Vault**：阴影刷新保持正常（`0/395`），GPU 耗时 **p50 8.60 ms / p95 9.67 ms**，无回归。

构建后运行 `npm run benchmark:m1 -- --trials=2 msaa depth-resolve` 可复测深度解析。工具将截图和 JSON 写入 `web/benchmark-results/milestone1-followup/`，并记录整帧绘制调用、逐灯阴影刷新次数、浏览器帧间隔，以及设备支持时的 GPU 耗时。

### 2.2 里程碑 2（已完成：程序化体积光束 / God Rays）

1. **实现方案**：新增 [web/src/vfx/VolumetricLight.ts](../web/src/vfx/VolumetricLight.ts)，用自定义 GLSL `ShaderMaterial` 构建无端盖圆锥光柱（`FrontSide` + `AdditiveBlending` + `depthWrite: false`，不投射/接收阴影），具备：
   - **菲涅尔边缘柔化**（`pow(abs(dot(N, V)), uEdgePower)`）消除圆锥硬轮廓；
   - **垂直亮度衰减**：光源端使用 `1.0 - smoothstep(0.90, 1.0, vUv.y)` 淡出。GLSL 的 `smoothstep` 要求第一个边界值小于第二个边界值；
   - **相机近距衰减**：`smoothstep(0.9, 2.8, vViewDist)` 按相机到光柱表面片元的距离减弱亮度。光柱只渲染正面，视点进入锥体时仍可能看到光束突然消失；
   - **程序化丁达尔条纹与微尘漂浮**，在 `stepAtmosphere()` 中随 `uTime` 缓动，并将线性亮度控制在 `UnrealBloomPass` 阈值（`1.08`）以下避免过曝发雾。
2. **场景部署**：在 [web/src/level/LanternholdLevel.ts](../web/src/level/LanternholdLevel.ts) 中按区域氛围布置 6 处主题光柱——中央大厅吊灯（暖金）、金库主光（紫罗兰）、Mara 牢笼天光（冷青白）、熔炉火塘（上升橙焰）、蓄水池水潭（冷青）与庭院出口门廊（斜射天光）；支持通过 `?volumetric=0` 关闭用于 A/B 对比。
3. **Intel Arc 140T（16 GB）两轮 A/B 复测**（`npm run benchmark:m1 -- --trials=2 msaa volumetric-off`，无头 Edge，1920 × 1080，1× 渲染比例）。下列数据采集于光源端淡出修正之前。

| 场景 | 关闭体积光（`volumetric-off`） | 开启体积光（默认 `msaa`） | GPU 耗时增量（p50 / p95） |
| --- | ---: | ---: | ---: |
| Hub（p50 / p95） | 10.41 ms / 11.33 ms（523 calls） | 10.49 ms / 11.56 ms（527 calls） | +0.08 ms / +0.23 ms（+4 calls） |
| Vault（p50 / p95） | 8.84 ms / 10.13 ms | 8.92 ms / 10.67 ms | +0.08 ms / +0.54 ms |

Vault 各轮次的阴影刷新次数不同，表中的差值反映整帧 GPU 耗时变化。仅凭这两轮测试无法精确量化光柱的独立开销。

### 2.3 里程碑 3（已完成：蓄水池平面水面倒影与高刷屏位姿插值）

1. **蓄水池局部平面反射（`Reflector`）**：在 [web/src/level/LanternholdLevel.ts](../web/src/level/LanternholdLevel.ts) 的蓄水池水潭下方加入 `512×512` `Reflector` 平面反射层，上方叠加半透明青色水面与动态涟漪环，可清晰倒映蓄水池石墙、发光蓝色封印水晶与头顶体积光束。
   - **零全局开销设计**：`updateWaterReflections(playerX, playerZ)` 仅在玩家进入或接近蓄水池侧翼（`z > 6.5 && x < 3.0`）时启用反射 Pass，大厅、熔炉与金库场景保持零额外渲染开销；`Game.disposeObject3D()` 显式调用 `reflector.dispose()` 释放内部 `WebGLRenderTarget`。
   - 支持通过 `?reflections=0|1`（默认开启）进行 A/B 切换。
2. **高刷屏渲染位姿插值。** 模拟步结束后，游戏仍处于 `playing` 模式时才使用 `alpha = accumulator / fixedStepSeconds` 插值相邻模拟步的位姿。敌人朝向按最短弧插值，鼠标视角即时响应。通关当帧进入 `epilogue` 后，庭院镜头由结局脚本控制。 [游戏循环](../web/src/Game.ts)

### 2.4 里程碑 4（已完成：分区电影调色与空间混合间接光 GI）

1. **分区电影调色（[web/src/vfx/ColorGradePass.ts](../web/src/vfx/ColorGradePass.ts)）**：作为轻量 `ShaderPass` 放置在 `OutputPass` 之后（作用于 ACES 色调映射 + sRGB 编码后的 `[0, 1]` 显示色彩空间），根据玩家所在区域（[web/src/level/RoomZones.ts](../web/src/level/RoomZones.ts)：Hub、Cistern、Forge、Vault、Courtyard）平滑过渡暗部/高光分离色调、微调对比度与饱和度，并叠加柔和暗角。由于第一人称步枪在 `composer.render()` 之后单独清深度绘制，武器亮度与锐度完全不受暗角或色调偏移影响。支持 `?colorGrade=0|1`。
2. **分区空间混合间接光（[web/src/level/RoomIndirectLight.ts](../web/src/level/RoomIndirectLight.ts)）**：鉴于 Three.js r174 会把场景中多个 `LightProbe` 全局叠加，本项目在场景中仅保留**单个 `THREE.LightProbe`**（强度 `0.28`），在 `Game.loop()` 中按相机位置显式平滑插值 9 阶球谐系数（L0/L1 天花板、地面与墙面彩色漫反射），在出生点与金库存档点恢复时即时对齐（`snap = true`）。支持 `?gi=0|1`。

调色着色器直接使用十六进制配色的 sRGB 分量作为乘数，与 `OutputPass` 的显示编码一致。`LightProbe` 配色在线性 sRGB 空间参与光照计算。两种效果使用同一套分区，庭院限制在出口外侧（`x < -14.5`、`|z| ≤ 3`），蓄水池西缘保持 Cistern 配色。

3. **Intel Arc 140T（16 GB）修正后的两轮 A/B 复测**（`npm run benchmark:m1 -- --trials=2 msaa m4-off`，无头 Edge，1920 × 1080，1× 渲染比例）。表中 p50 和 p95 分别取两轮的平均值，增量按舍入前的数值计算。

| 场景 | 关闭 M4（`m4-off`） | 开启 M4（默认 `msaa`） | GPU 耗时增量（p50 / p95） |
| --- | ---: | ---: | ---: |
| Hub（p50 / p95） | 10.42 ms / 11.57 ms | 11.77 ms / 13.34 ms | +1.35 ms / +1.77 ms |
| Vault（p50 / p95） | 8.99 ms / 11.51 ms | 10.34 ms / 12.21 ms | +1.35 ms / +0.71 ms |

各轮整帧 GPU 耗时 p95 低于 16.67 ms，个别帧超过预算。浏览器帧间隔 p95 为 16.8–17.0 ms。Vault 的 p95 在两轮之间波动较大，表中增量反映两种效果合计的整帧差异。至此，Lanternhold 的经典 WebGL 2 核心画质路线（M1–M4）已全部收官，后续进阶重点转向 WebGPU 原型（`S2`）或 RTX 3070 原生图形实验（`S4`）。

### 2.5 可选延伸实验（WebGL 2）

| 升级项 | 解决什么痛点 | 核心原理 | 在本项目中的落地方式 |
| :--- | :--- | :--- | :--- |
| **全屏 SSR**（屏幕空间反射） | 若未来除蓄水池外还有更多大面积反光表面 | 在屏幕深度缓冲上做步进射线追踪，反射当前帧中可见的物体 | 蓄水池已由 `Reflector` 局部解决；仅在未来有全局反光需求时再评估 `SSRPass` |
| **几何细节与材质升级** | 摆脱纯程序化低多边形，走向外部高精度 PBR 资产 | 引入 **glTF / GLB** 模型（支持 Draco 压缩）、**Parallax Occlusion Mapping（视差遮蔽贴图）** | 使用 `GLTFLoader` 加载资产，扩展 `MeshStandardMaterial` |

---

## 3. WebGPU 原型与按需引擎升级

当性能分析确认渲染提交、粒子计算或其他具体需求超出现有管线的能力时，再评估对应的后端或引擎改动。

### 3.1 渲染后端升级：WebGL 2 → WebGPU（已完成：`S2`）
- **实现落地**：新增 [web/src/vfx/WebGPURenderPipeline.ts](../web/src/vfx/WebGPURenderPipeline.ts) 与 [web/src/vfx/WebGPULevelEffects.ts](../web/src/vfx/WebGPULevelEffects.ts)，通过 `?backend=webgpu` 启用硬件 `WebGPURenderer` + **TSL（Three.js Shading Language）** 后处理（4× MSAA、选择性泛光、ACES 色调映射、分区调色、独立武器层、体积光柱与蓄水池平面倒影），不可用时自动回退至 WebGL 2。
- **r174 兼容性修复**：
  - `FragmentLightProbeNode`：在片元阶段使用导数法线计算 `LightProbe` 球谐间接光，修复 `flatShading` 表面顶点法线插值偏差。
  - [`WebGPUPointLightShadowR174.ts`](../web/src/vfx/WebGPUPointLightShadowR174.ts)：Three.js r174 的 `ShadowNode.setupShadow()` 用点光源到片元的三维偏移向量采样阴影颜色纹理，而该纹理需要图集 UV。错误位置的颜色 alpha 会削弱或抹除投影。对不透明物体直接使用深度比较结果 `mix(1, shadowNode, shadowIntensity)`，恢复大厅与金库的点光源投影。基准脚本会检查 Hub 固定机位下敌人投影内外的地面亮度差。
- **Intel Arc 140T（16 GB）两轮 A/B 实测**（`npm run benchmark:m1 -- --trials=2 msaa webgpu webgpu-baseline`，无头 Edge，1920 × 1080，1× 渲染比例，p50 / p95 取两轮均值）：

WebGPU 现在用一对 GPU 队列时间戳包围整帧渲染，覆盖场景、阴影、武器和后处理。旧数据使用 Three.js r174 的逐渲染上下文计时，同一上下文只保留最后一组时间戳，因此每盏点光源的六个阴影面只计入最后一面。下表使用新计时器重测，耗时还可能受驱动调度和阴影刷新次数影响。

| 场景 | WebGL 2（`msaa`，4× MSAA） | WebGPU（`webgpu`，4× MSAA） | WebGPU 基线（`webgpu-baseline`，无 MSAA） |
| --- | ---: | ---: | ---: |
| Hub GPU 耗时（p50 / p95） | 11.85 ms / 13.01 ms | 13.57 ms / 15.73 ms | 13.14 ms / 17.04 ms |
| Vault GPU 耗时（p50 / p95） | 10.04 ms / 12.35 ms | 12.46 ms / 16.45 ms | 11.31 ms / 14.36 ms |

- **本机结果**：在 Intel Arc 140T 的这两轮测试中，WebGPU 4× MSAA 的整帧 GPU 耗时中位数在 Hub 和 Vault 均高于 WebGL 2。WebGPU 4× MSAA 的浏览器帧间隔 p95 在 Hub 为 16.8–17.0 ms，在 Vault 为 16.8–24.6 ms。后续可按需利用 **Compute Shader** 探索 GPU 粒子模拟、群聚 AI 或视锥剔除。 [Three.js WebGPU 后处理文档](https://threejs.org/manual/pages/webgpu-postprocessing.html)

### 3.2 引擎核心子系统升级
1. **空间划分加速（Spatial Partitioning）**：
   - 目前碰撞和射线检测是遍历所有 `colliders` 数组（复杂度 $O(N)$）。
   - 当碰撞查询成为热点时，先给现有 AABB 加空间哈希或包围盒索引，测量代表性场景的候选数量。需要三角网格射线求交时，可以单独评估 `three-mesh-bvh`。
2. **完整 3D 物理引擎与骨骼动画**：
   - 当需要斜坡、跳跃、布娃娃（Ragdoll）或可破坏箱子时，接入基于 WebAssembly 的 **Rapier3D** 或 **Jolt Physics**。
   - 角色动作从代码驱动的简单旋转升级为 **Skeletal Animation（骨骼蒙皮动画）+ 动画状态机/混合树**。
3. **ECS 架构与多线程**：
   - 当实体数量上千时，可将面向对象（OOP）重构为 **ECS（Entity-Component-System，如 `bitECS`）** 提升 CPU 缓存命中率。
   - 使用 **Web Worker + SharedArrayBuffer** 将物理模拟、A* 寻路移出主线程，避免渲染卡顿。

---

## 4. 固定机位路径追踪实验

**光栅化**是“把三角形拍扁到屏幕再近似算光影”，而**光线追踪（Ray Tracing） / 路径追踪（Path Tracing）**是从相机反向发射光线，模拟真实物理的**多次弹射、反射、折射、软阴影与全局光照（Global Illumination）**。

- **已完成固定机位实验（`S3`）**：新增独立页面 [pathtracer.html](../web/pathtracer.html) / [web/src/pathtracer.ts](../web/src/pathtracer.ts) 与自动对比脚本 [web/scripts/capture-pathtracer.mjs](../web/scripts/capture-pathtracer.mjs)（`npm run capture:pathtracer`），验证版本组合为 **`three@0.174.0` + `three-gpu-pathtracer@0.0.23` + `three-mesh-bvh@0.8.0`**，可在同一固定 Hub / Cistern 机位一键切换 **WebGL 2 光栅化** 与 **4 弹射路径追踪（MIS）**。
  - **采样与截图。** 页面默认累积 64 个样本。设置 `?samples=1` 可在首个完整样本显示后停止采样。构建后运行 `npm run capture:pathtracer -- 48`，使用本机 Chrome 或 Edge 将截图和耗时报告保存到 `web/benchmark-results/pathtracer/`。脚本默认采集 48 个样本，样本数须为正整数。若页面在 90 秒内未就绪或未达到采样目标，脚本退出并返回错误，当前截图与本次报告均不会写入。
  - **Intel Arc 140T（16 GB）、无头 Edge、1280 × 720、48 采样实测收敛耗时**：**Hub 44.2 s**、**Cistern 35.2 s**。路径追踪准确呈现了灯笼青铜骨架的真实几何投影、蓄水池石池阴影与蓝色封印的物理镜面倒影，同时也直观验证了无降噪器时 48 spp 仍有明显蒙特卡洛噪点。
- **实时玩法评估**：相机移动或场景更新会重置渐进采样。只有在移动中验证清晰度、延时和战斗帧时间后，才考虑把路径追踪纳入实时玩法。 [路径追踪 API](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/src/webgpu/API.md)
- **为什么浏览器还不能直接调用硬件 RT Core？**
  - 目前浏览器标准（WebGL / WebGPU v1）尚未开放底层硬件光线追踪 API（DXR / Vulkan RT），所以 Web 端路径追踪是用 Compute/Fragment Shader 在通用着色器核心上“软跑” BVH 求交；要彻底释放 RTX 3070 的专用光追硬件，就需要进入原生桌面引擎。

---

## 5. 原生图形实验（硬件光追与 AI 渲染）

Lanternhold 的原生移植方向以 [游戏设计文档](./GAME_DESIGN.md#future-upgrade-path-godot-4) 中的 Godot 4 决策为准。UE5、Unity、Vulkan 和 DX12 可各自用于图形实验。只有明确了游戏所需的能力和移植成本，才重新评估项目的引擎选型。

你手头的 **NVIDIA RTX 3070（Ampere 架构）** 是一张非常适合学习现代实时渲染和光线追踪的显卡，它具备三类核心硬件单元和软件生态：

### 5.1 RTX 3070 的核心渲染硬件能力
1. **第 2 代 RT Core（光线追踪核心）**：
   - 专门用硬件电路加速 **BVH 遍历** 与 **光线-三角形求交**，比纯着色器软算快数倍至十几倍，让实时光线追踪（阴影、反射、全局光照、环境光遮蔽）成为可能。
2. **第 3 代 Tensor Core（AI 张量计算核心）**：
   - 专门用于高速矩阵乘加运算（FP16 / BF16 / INT8），负责实时运行深度学习渲染模型（超分辨率、AI 降噪、神经材质压缩）。
3. **DirectX 12 Ultimate 现代光栅化管线**：
   - **Mesh Shaders（网格着色器）**：用类似 Compute Shader 的灵活方式替代传统顶点管线，实现高效细粒度几何剔除（如 UE5 Nanite）。
   - **Variable Rate Shading（VRS，可变速率着色）**：对画面边缘或暗部降低着色精度，把算力集中在视线中心。

### 5.2 AI 深度学习 + 光线追踪（Neural Rendering）
传统路径追踪每像素需要发射成百上千条光线才能消除噪点，根本无法实时运行。现代 NVIDIA 技术通过 **AI 神经网络** 彻底改变了游戏规则：

| 技术 / 模型 | 开源/获取方式 | 核心作用 |
| :--- | :--- | :--- |
| **DLSS Super Resolution** | 通过 NVIDIA SDK / 驱动集成（UE5、Unity 开箱即用） | 先以较低分辨率渲染（例如 1080p），再用 Tensor Core 上的深度学习模型实时重建为高分辨率（4K），大幅提高帧率 |
| **DLSS 3.5 Ray Reconstruction（光线重建）** | NVIDIA SDK / 驱动支持（**RTX 3070 完整支持**） | 用统一训练的 AI 神经网络替代传统手工编写的降噪器（Denoiser），从极少量光追样本（1~2 spp）中预测出锐利、无拖影、物理准确的反射与全局光照 |
| **NVIDIA NRD（Real-Time Denoisers）** | **开源（GitHub）** | 工业级时空降噪库，如果你用 Vulkan / DX12 自研光追引擎，可直接集成它来抹平路径追踪噪点 |
| **NVIDIA RTX Remix** | **运行时开源** + Omniverse 创作套件（需 RTX 驱动） | 能拦截老游戏的渲染调用，自动用 **全路径追踪 + AI PBR 材质生成 + DLSS** 重制低多边形经典游戏 |

---

## 6. 本机硬件评估（Intel Arc 140T vs. RTX 3070）与底层 API 选型

### 6.1 你现有两台设备的显卡分工

用 Intel Arc 140T 笔记本建立 WebGL 基线，再用 RTX 3070 复测并探索更高开销的图形效果。

| 实验 | Intel Arc 140T | NVIDIA RTX 3070 |
| :--- | :--- | :--- |
| **WebGL 2** | 建立 1080p 基线并测试 GTAO 成本 | 同条件复测 |
| **WebGPU 原型** | 验证目标浏览器和驱动的初始化与回退 | 在相同场景比较两种后端 |
| **路径追踪** | 从低分辨率固定机位测起 | 对比采样数、分辨率和收敛时间 |
| **原生图形** | 查询当前驱动实际暴露的 DXR 或 Vulkan 特性 | 评估硬件光追和 DLSS 实验的画面与性能 |

### 6.2 底层图形 API 选型：Vulkan vs. DirectX 12

当你进阶到原生 C++ / Rust 编写自定义渲染器并直接调用硬件光追时，面临两大现代底层 API 的选择：

| 维度 | Vulkan（**推荐优先学习**） | DirectX 12（DX12） |
| :--- | :--- | :--- |
| **跨平台能力** | **全平台通用**（Windows、Linux、Android，macOS 可通过 MoltenVK 转译） | **微软生态独占**（仅限 Windows 与 Xbox） |
| **与 WebGPU 的契合度** | **高度相近**（管线对象、Command Buffer、显式同步概念一脉相承，从 WebGPU 过渡最顺滑） | 概念同样相近，但 API 风格偏 Windows COM 接口 |
| **硬件光追支持** | `VK_KHR_ray_tracing_pipeline`（同时支持 Intel Arc 140T 与 NVIDIA RTX 3070） | DXR（DirectX Raytracing，同样支持两张显卡） |
| **生态与调试工具** | RenderDoc、Khronos 官方文档与开源教程生态庞大 | RenderDoc + 微软官方 PIX（Windows 下调试体验极佳） |

**选型建议**：
  - **首选 Vulkan**：跨平台且和 WebGPU 理念最接近，学会一次就能通吃桌面端、移动端与现代 Web 图形学。
  - **次选 DirectX 12**：如果明确只做 Windows / Xbox 游戏开发，或者想深度结合微软 PIX 调试器与部分首发 DX12 的 NVIDIA 特性，DX12 也是顶级选择。
