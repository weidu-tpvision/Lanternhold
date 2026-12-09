# Lanternhold (`maze_runner`) 游戏引擎架构与 3D 渲染实现指南

本文档面向正在学习 3D 游戏开发的开发者，结合本项目（`maze_runner`）的真实源码，系统拆解一个现代 Web 3D 第一人称射击（FPS）游戏的**游戏引擎架构**与 **3D 渲染管线**是如何从零搭建起来的。

> **核心特色**：本项目基于 **TypeScript + Vite + Three.js（WebGL）**，实现了**零外部 3D 模型、零外部贴图、零外部音频**的全程序化（Procedural）方案——所有几何体、PBR 贴图、光照、粒子特效和音效均由代码实时生成。

---

## 目录

1. [整体游戏引擎架构](#1-整体游戏引擎架构)
2. [游戏主循环：固定步长模拟 vs 逐帧渲染](#2-游戏主循环固定步长模拟-vs-逐帧渲染)
3. [核心引擎子系统（与渲染解耦）](#3-核心引擎子系统与渲染解耦)
   - [3.1 2.5D 物理碰撞与贴墙滑动](#31-25d-物理碰撞与贴墙滑动)
   - [3.2 3D 射线检测（Hitscan 射击与视线判定）](#32-3d-射线检测hitscan-射击与视线判定)
   - [3.3 零 GC 的 2D A* 寻路网格](#33-零-gc-的-2d-a-寻路网格)
   - [3.4 输入系统、UI 叠加层与程序化音频](#34-输入系统ui-叠加层与程序化音频)
4. [3D 渲染管线详解](#4-3d-渲染管线详解)
   - [4.1 每帧渲染流程全景](#41-每帧渲染流程全景)
   - [4.2 WebGLRenderer 初始化与色彩管理](#42-webglrenderer-初始化与色彩管理)
   - [4.3 光照系统与环境反射（IBL）](#43-光照系统与环境反射ibl)
   - [4.4 阴影生成原理：实时阴影贴图与假接触阴影](#44-阴影生成原理实时阴影贴图与假接触阴影)
   - [4.5 全程序化几何建模（Procedural Geometry）](#45-全程序化几何建模procedural-geometry)
   - [4.6 程序化 PBR 纹理与 Sobel 法线贴图生成](#46-程序化-pbr-纹理与-sobel-法线贴图生成)
   - [4.7 GPU 批处理优化：InstancedMesh](#47-gpu-批处理优化instancedmesh)
   - [4.8 HDR 后处理管线与亮度阈值泛光（UnrealBloomPass）](#48-hdr-后处理管线与亮度阈值泛光unrealbloompass)
   - [4.9 FPS 经典技巧：双场景 Viewmodel 防穿模渲染](#49-fps-经典技巧双场景-viewmodel-防穿模渲染)
   - [4.10 视觉特效（VFX）与混合模式](#410-视觉特效vfx与混合模式)
   - [4.11 WebGL 显存管理与资源回收](#411-webgl-显存管理与资源回收)
5. [源码导读与 3D 开发进阶学习路线](#5-源码导读与-3d-开发进阶学习路线)

---

## 1. 整体游戏引擎架构

很多初学者容易把“游戏逻辑”和“3D 渲染对象（如 `THREE.Mesh`）”强耦合在一起。本项目采用了一个非常经典的**分层解耦架构**——将**纯数学/逻辑层（Engine-Agnostic）**与 **Three.js 表现层**分离：

```mermaid
flowchart TB
    Main["web/src/main.ts\n挂载 #game-canvas 与 #ui-root"] --> Game["web/src/Game.ts\n引擎中枢（主循环 / 状态机 / 协调各子系统）"]

    subgraph Logic ["纯逻辑与数学层（不依赖 Three.js，可直接跑单元测试）"]
        Balance["web/src/config/balance.ts\n全局数值与模拟步长"]
        Physics["web/src/physics/\ncollision.ts / raycast.ts / navgrid.ts"]
        GameState["web/src/game/\nRunState / Encounter / WeaponHeat / Settings"]
    end

    subgraph Render ["Three.js 3D 表现层"]
        Level["web/src/level/\nLanternholdLevel.ts / ProceduralTextures.ts"]
        Entities["web/src/entities/\nPlayer.ts / Enemy.ts / Interactables.ts"]
        VFX["web/src/vfx/Effects.ts\n光束 / 星芒 / 弹丸 / 火花"]
    end

    subgraph IO ["外设、界面与音频层"]
        UI["web/src/ui/\nHudAndMenus.ts / Minimap.ts"]
        Audio["web/src/audio/SoundEngine.ts\nWeb Audio API 合成器"]
    end

    Game --> Logic
    Game --> Render
    Game --> IO
```

### 为什么这样分层？
1. **可测试性**：`web/src/physics/` 和 `web/src/game/` 不依赖浏览器 DOM 或 WebGL 上下文，可以在 `web/tests/` 下用 Vitest 毫秒级运行碰撞、射线、A* 寻路、武器过热等单元测试。
2. **可移植性**：即使将来把渲染引擎从 Three.js 换成 Babylon.js 或 WebGPU，物理、关卡数据（`LanternholdData.ts`）和游戏规则都可以原封不动复用。

---

## 2. 游戏主循环：固定步长模拟 vs 逐帧渲染

代码位置：`web/src/Game.ts`（`loop()` 与 `stepSimulation()`）、`web/src/config/balance.ts`（`SIMULATION`）

不同玩家的显示器刷新率不同（60Hz、120Hz、144Hz），如果直接用 `requestAnimationFrame` 的帧间隔 `dt` 去更新移动和碰撞，高刷屏和卡顿时的物理表现就会不一致（甚至穿墙）。

本项目采用了游戏引擎标准的 **Fix Your Timestep（固定时间步长累加器）** 模式：

```ts
// web/src/config/balance.ts
export const SIMULATION = {
  fixedStepSeconds: 1 / 60,     // 逻辑固定以 60 Hz 步进
  maxFrameDeltaSeconds: 0.1,    // 单帧最大时间间隔钳位，防止切后台回来瞬间瞬移
};
```

每帧在 `Game.loop(timestamp)` 中的执行顺序：
1. **计算并钳位 `clampedDt`**：限制在 `[0, 0.1]` 秒之间，避免浏览器切标签页导致巨幅时间跳跃。
2. **累加器驱动固定步长更新**：
   ```ts
   this.accumulator += clampedDt;
   while (this.accumulator >= SIMULATION.fixedStepSeconds && this.mode === 'playing') {
     this.stepSimulation(SIMULATION.fixedStepSeconds, input);
     this.accumulator -= SIMULATION.fixedStepSeconds;
   }
   ```
   在 `stepSimulation()` 中按确定顺序更新：玩家移动与射击 → 医疗包 → 门/封印/NPC → 敌人 AI → 弹丸碰撞 → 胜负判定 → 特效与氛围动画。
3. **更新 HUD 与 2D 小地图**：将当前状态同步给 DOM HUD 和小地图 Canvas。
4. **执行 3D 渲染**：无论本帧跑了 0 次、1 次还是 2 次物理步进，每帧只向 GPU 提交一次渲染。

> **高刷屏位姿插值。** 固定步模拟结束后，`Game.loop()` 确认模式仍为 `playing`，再用 `alpha = accumulator / fixedStepSeconds` 插值玩家相机位移与武器晃动、敌人位姿与最短弧朝向，以及能量球弹丸位置。鼠标视角 `yaw`/`pitch` 仍即时响应。如果本帧通关，`triggerVictory()` 设置的庭院镜头会一直保留到胜利回顾。

---

## 3. 核心引擎子系统（与渲染解耦）

### 3.1 2.5D 物理碰撞与贴墙滑动

代码位置：`web/src/physics/collision.ts`

由于本项目是平层地牢结构，无需引入笨重的 3D 刚体物理引擎（如 Rapier/Ammo.js），而是用轻量、确定性的 **2D XZ 平面碰撞** 实现流畅的 FPS 手感：
- **静态墙体/柱子/门**：用轴对齐包围盒 `BoxCollider2D`（`minX, maxX, minZ, maxZ, height, active`）表示。门打开时只需将 `active = false` 即可瞬间关闭碰撞。
- **角色与敌人**：用 `CircleCollider2D`（圆心 `(x, z)` + `radius`）表示。
- **迭代推离（Iterative Depenetration）**：`resolveCircleVsAABBs()` 最多迭代 4 次，找到圆心到每个 AABB 的最近点，将角色沿法线方向推出穿透深度。这种算法天然支持**贴墙顺滑滑动（Wall Sliding）**，不会卡在墙角。
- **视觉与碰撞微调**：对于八角形立柱（`LanternholdLevel.ts`），碰撞盒宽度主动收紧为 `wall.width * 0.82`，贴合八角形内切圆，避免玩家或子弹撞到“空气墙”。

### 3.2 3D 射线检测（Hitscan 射击与视线判定）

代码位置：`web/src/physics/raycast.ts`

玩家的灯笼步枪属于 **Hitscan（即时命中）** 武器：开火瞬间从摄像机沿准星方向发射一条 3D 射线，而不是物理飞行子弹。
- **射线 vs 墙体（3D Slab 算法）**：`rayVsBox3D()` 计算射线与 X/Y/Z 三组平行平面的交点区间 `[tMin, tMax]`，快速求得最近命中距离；`raycastWorld()` 同时检测地面（`y = 0`）、天花板（`y = 4.6`）和所有激活的 `BoxCollider2D`。
- **射线 vs 敌人受击框**：`rayVsCylinderY()` 将敌人抽象为竖直圆柱体 `CylinderHurtbox`（`x, z, radius, minY, maxY`），比逐三角形检测快几个数量级，且可以刻意将受击半径设得比视觉略宽（如 Prowler `hurtboxRadius = 0.68m`），提升射击爽快感。
- **2D 连续扫掠检测**：敌人的远程能量球（`OrbProjectile`）使用 `sweepSegmentVsWalls2D` / `sweepSegmentVsCircle2D` 检测上一帧到本帧的线段，防止高速弹丸发生“隧穿（Tunneling）”穿墙。

### 3.3 零 GC 的 2D A* 寻路网格

代码位置：`web/src/physics/navgrid.ts`

在 JavaScript/TypeScript 游戏中，高频寻路如果每次都 `new Map()` / `new Set()` 会频繁触发垃圾回收（GC）导致掉帧。`NavGrid` 展示了非常专业的高性能写法：
- **启动时烘焙（Bake）**：将关卡按 `cellSize = 0.75m` 划分为二维网格，并将静态墙体向外膨胀 `agentRadius`（0.5m）标记为 `blocked: Uint8Array`，确保敌人拐弯不蹭墙。
- **TypedArray + 时间戳复用（Zero-Allocation Search）**：预分配 `gScore`、`fScore`（`Float32Array`）、`cameFrom`（`Int32Array`）以及 `gStamp / openStamp / closedStamp`（`Uint32Array`）。每次寻路只需 `this.searchStamp++`，无需清空数组或创建新对象。

### 3.4 输入系统、UI 叠加层与程序化音频

- **指针锁定（Pointer Lock）**：点击开始游戏后调用 `canvas.requestPointerLock()` 隐藏系统鼠标，通过 `mousemove` 的 `movementX / movementY` 驱动相机的偏航角（`yaw`）和俯仰角（`pitch`，并限制在 `±82°` 内防止万向节翻转）。
- **相机欧拉角顺序**：`camera.rotation.order = 'YXZ'`（`web/src/entities/Player.ts`）。**这是 FPS 相机的关键细节**：必须先绕世界 Y 轴左右转头（Yaw），再绕本地 X 轴上下抬头（Pitch），否则抬头后再转头画面会歪斜。
- **UI 与小地图**：`web/src/ui/HudAndMenus.ts` 和 `web/src/ui/Minimap.ts` 覆盖在 WebGL `<canvas>` 之上的 `#ui-root` 中，利用 DOM/CSS 渲染准星、血条、武器热量槽、菜单，以及用独立 2D Canvas 绘制实时小地图。
- **Web Audio API 合成器**：`web/src/audio/SoundEngine.ts` 利用振荡器（`OscillatorNode`）、白噪声缓冲（`AudioBuffer`）和包络增益（`GainNode`）实时合成枪声、受击声、开门声等全部音效。

---

## 4. 3D 渲染管线详解

### 4.1 每帧渲染流程全景

本项目最值得学习的渲染设计之一，是**将主世界后处理与第一人称武器渲染分为两个独立阶段**：

```mermaid
flowchart LR
    Clear["1. renderer.clear()\n清空颜色、深度、模板缓冲"] --> Pass1["2. RenderPass\n将主 scene + 主 camera\n渲染到 HDR 离屏缓冲"]
    Pass1 --> Pass2["3. UnrealBloomPass\n提取亮度 > 1.08 的像素\n做多级高斯模糊并叠加"]
    Pass2 --> Pass3["4. OutputPass\nACES 色调映射 + sRGB 转换"]
    Pass3 --> Pass4["5. RoomColorGradePass\n分区分离色调 + 柔和暗角\n输出到主画布"]
    Pass4 --> ClearDepth["6. renderer.clearDepth()\n仅清空深度缓冲\n保留已画好的背景画面"]
    ClearDepth --> Viewmodel["7. renderer.render(\nviewmodelScene,\nviewmodelCamera)\n叠画第一人称手臂与步枪"]
```

对应的核心代码在 `web/src/Game.ts`（`Game.loop()` 末尾的渲染阶段）：

```ts
this.renderer.clear();
this.composer.render();
if (this.mode !== 'epilogue' && this.mode !== 'won') {
  this.renderer.clearDepth();
  this.renderer.render(this.player.viewmodelScene, this.player.viewmodelCamera);
}
```

### 4.2 WebGLRenderer 初始化与色彩管理

代码位置：`web/src/Game.ts`（`Game` 构造函数中的 `WebGLRenderer` 与 `Scene` 初始化）

| 配置项 | 本项目取值 | 作用与原理 |
| :--- | :--- | :--- |
| `antialias` | `true`（默认画布）+ `EffectComposer` `samples: 4` | 默认画布与 `EffectComposer` 半浮点离屏目标均开启 4× 硬件 MSAA，使主世界低多边形边缘与第一人称武器同步抗锯齿 [渲染目标采样数](https://threejs.org/docs/pages/RenderTarget.html#samples) |
| `powerPreference` | `'high-performance'` | 提示浏览器优先使用独立显卡（双显卡笔记本很关键） |
| `setPixelRatio` | `Math.min(devicePixelRatio, 2)` | 兼容 Retina 高分屏，同时封顶 2x 防止 3x/4x 屏像素量暴增导致帧率暴跌 |
| `autoClear` | `false` | 关闭自动清屏，才能手动控制“先画主世界 → 清深度 → 叠画武器” |
| `shadowMap.type` | `THREE.PCFSoftShadowMap` | 百分比渐近滤波（PCF）软阴影，柔化阴影边缘像素块 |
| `toneMapping` | `THREE.ACESFilmicToneMapping` | 电影级色调映射，将 HDR 高亮值平滑压缩到 `[0, 1]`，高光更有层次不死白 |
| `toneMappingExposure` | `1.04` | 整体曝光微调 |
| `scene.fog` | `new THREE.FogExp2(0x212638, 0.014)` | 指数平方雾，远处墙体自然融入深蓝夜色背景 `0x212638`，增强空间层次 |

### 4.3 光照系统与环境反射（IBL）

实时游戏使用**光栅化（Rasterization）**，通过多层光源和环境反射营造立体感。固定机位路径追踪实验可通过独立页面体验。 [路径追踪实验](./RENDERING_AND_ENGINE_UPGRADE_GUIDE.md#4-固定机位路径追踪实验)

1. **程序化环境贴图（IBL - Image-Based Lighting）**（`web/src/Game.ts` `Game` 构造函数中的 `PMREMGenerator` 初始化）：
   - 使用 `PMREMGenerator` 将 Three.js 内置的 `RoomEnvironment` 烘焙为预滤波环境反射贴图，赋给 `scene.environment`（强度 `0.16`）和 `viewmodelScene.environment`（强度 `0.20`）。
   - 这样即使在暗处，金属黄铜、水晶和石材也能反射出柔和的环境高光，不会变成死黑。
2. **基础环境光组合**（`web/src/level/LanternholdLevel.ts` `buildLanternholdLevel()` 光照阶段）：
   - `HemisphereLight(0xa8c2eb, 0x454d66, 0.72)`：模拟天空冷蓝光从上往下照、地面深蓝灰反射光从下往上照，天然拉开模型上下明暗对比。
   - `AmbientLight(0x90a8d4, 0.14)`：极微弱的底光托底。
3. **分区局部点光源与空间混合间接光（`LightProbe`）**（`web/src/level/LanternholdLevel.ts` `addLight()`、`web/src/level/RoomIndirectLight.ts`）：
   - 全关卡按区域氛围布置了十余盏带距离衰减（`distance` + `decay: 1.45`）的 `PointLight`：中央大厅暖黄灯笼、蓄水池冷青光、熔炉橙红火光、金库紫光、室外庭院天光。
   - 配合单个 `THREE.LightProbe` 在运行期按所在房间平滑混合球谐系数（L0/L1），为墙面和地面补充区域彩色漫反射（GI 近似）。
   - 间接光和后处理共用相机位置分区。庭院分区限于出口外侧（`x < -14.5`、`|z| ≤ 3`），蓄水池西缘继续使用 Cistern 配色。

### 4.4 阴影生成原理：实时阴影贴图与假接触阴影

代码位置：`web/src/Game.ts`（`Game` 构造函数）、`web/src/level/LanternholdLevel.ts`（`addSculptedPillar()`、`addFloorEdgeAO()`、`addLight()`）、`web/src/level/ProceduralTextures.ts`（`createContactShadowTexture()` 与 `createEdgeAOTexture()`）

在没有光线追踪（Ray Tracing）的光栅化引擎里，GPU 渲染一个像素时并不知道“光源和这个点之间有没有其他物体挡住”。为了做出真实且流畅的阴影，本项目结合了**实时阴影贴图（Shadow Mapping）**和**静态假接触阴影（Fake AO / Contact Shadow）**两种经典方案。

#### 1. 实时动态阴影：点光源 Shadow Mapping + PCF 软化

在 `Game.ts` 中启用了阴影贴图与柔和滤波：
```ts
this.renderer.shadowMap.enabled = true;
this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
```

实时阴影的生成分为**两个渲染阶段（Two-Pass）**：

```mermaid
flowchart LR
    subgraph Pass1 ["阶段一：光源视角深度 Pass（Shadow Pass）"]
        L["点光源（中央灯笼 / 金库主灯）\n向 ±X, ±Y, ±Z 6个方向渲染"] --> Cast["所有 castShadow = true 的物体\n（墙体、石柱、木梁等）"]
        Cast --> Atlas["将六个视图写入 2D 阴影图集\n每个视图的目标尺寸为 1024×1024"]
    end

    subgraph Pass2 ["阶段二：玩家相机主渲染 Pass（Main Pass）"]
        Cam["渲染 receiveShadow = true 的像素\n（地面、墙面、石柱）"] --> Compare["在图集中采样\n比较实际距离与记录的深度"]
        Compare -->|"实际距离 > 记录深度"| Shadow["判定被遮挡 → 落入阴影\nPCF 采样周围像素柔化边缘"]
        Compare -->|"实际距离 ≤ 记录深度"| Lit["未被遮挡 → 正常受光照亮"]
    end

    Atlas --> Compare
```

项目中针对点光源阴影做了非常细致的质量与性能调优（`LanternholdLevel.ts` 中的 `addLight()`）：

| 参数 | 本项目取值 | 作用与底层原理 |
| :--- | :--- | :--- |
| `castShadow` 数量与按需更新 | **全图仅 2 盏**（中央灯笼 + 金库主灯），每盏灯开启 `shadow.autoUpdate = false` 按需刷新 | 每盏点光源在更新阴影时绘制六个方向。本项目保持两盏灯的 `castShadow = true`（避免运行期切换触发着色器重编译），关闭装饰墙石（`instancedStones`）的冗余阴影投射，并由 `Game.updateShadowCasting()` 仅在可见房间内有门移动或敌人活动时单独标记 `shadow.needsUpdate = true`，清场后零阴影 Pass 开销 [r174 点光源阴影实现](https://github.com/mrdoob/three.js/blob/r174/src/lights/PointLightShadow.js) |
| `shadow.mapSize` | `1024 × 1024` | 每个视图的请求尺寸。WebGL 渲染器根据设备允许的最大纹理尺寸限制图集 |
| `PCFSoftShadowMap` + `shadow.radius` | `2.5` | **百分比渐近滤波（PCF）**：不只查单个深度像素，而是采样周围一圈求平均，消除锯齿感得到柔和半影边缘 |
| `shadow.bias` | `-0.002` | 深度微偏移，防止因浮点精度误差导致物体自己遮挡自己，产生条纹状的**阴影痤疮（Shadow Acne）** |
| `shadow.normalBias` | `0.04` | 沿表面法线方向微偏移采样点，进一步消除斜角墙面与石块接缝处的自阴影瑕疵 |

#### 2. 静态接触阴影：假环境光遮蔽（Fake AO / Contact Shadow）

实时阴影贴图受限于分辨率，很难在“柱子紧贴地面”或“墙角缝隙”处表现出细腻的暗部过渡，而开启实时屏幕空间环境光遮蔽（SSAO）在 WebGL 上又太耗性能。因此本项目在地面贴了极低成本的**半透明渐变贴片**：
- **柱底接触阴影**：`createContactShadowTexture()` 用 2D Canvas 绘制径向黑色透明渐变，贴在每根石柱底部 `y = 0.022` 处（`LanternholdLevel.ts` `addSculptedPillar()`）。
- **墙角地面 AO 条带**：`createEdgeAOTexture()` 绘制线性渐变暗条，沿大厅和金库墙根铺设（`LanternholdLevel.ts` `addFloorEdgeAO()`）。
- **关键材质配置**：`transparent: true` + `depthWrite: false`（关闭深度写入，防止透明贴片错误遮挡其他物体）。

> **概念辨析（给 3D 初学者）**：本项目虽然有 `web/src/physics/raycast.ts`，但那是用于开枪判定和视线的数学 **Raycasting（射线检测）**，与渲染领域的 **Ray Tracing（光线追踪）** 完全不同；本项目的光照与阴影 100% 由光栅化管线完成。

### 4.5 全程序化几何建模（Procedural Geometry）

本项目没有加载任何外部 3D 模型文件，所有物体都通过 Three.js 几何体组合与数学变形生成，配合材质的 **`flatShading: true`**（平面着色，同一三角面共享面法线而非插值顶点法线），形成鲜明的绘本风低多边形（Low-Poly）美术风格：

- **手凿地牢石块**（`createDungeonStoneVariant()` in `LanternholdLevel.ts`）：
  1. 用确定性伪随机数（PRNG）生成略微不规则的 8 边形轮廓 `THREE.Shape`。
  2. 用 `THREE.ExtrudeGeometry` 挤出带倒角（`bevelEnabled: true`）的立体石块。
  3. 直接遍历 `geo.attributes.position` 顶点缓冲区，对前表面顶点施加微小倾斜扰动，再调用 `geo.computeVertexNormals()` 重算法线，使每块石头都像人工凿切的一样反射出不同角度的光。
- **八角形叠鼓石柱**（`addSculptedPillar()` in `LanternholdLevel.ts`）：用 8 边 `CylinderGeometry` 堆叠底座、5 层石鼓、凹槽接缝和柱头，交替微调明暗色调。
- **第一人称灯笼步枪**（`createLanternRifleViewModel()` in `Player.ts`）：用自定义倒角截面 `chamferedSection()` 配合 `BoxGeometry`、`CylinderGeometry`、`OctahedronGeometry` 拼出枪身、黄铜箍、木托、水晶能量核以及低多边形袖口与手掌。

### 4.6 程序化 PBR 纹理与 Sobel 法线贴图生成

代码位置：`web/src/level/ProceduralTextures.ts`

为了让木梁、木门等表面在没有外部图片的情况下依然拥有 PBR（基于物理的渲染）立体质感，项目在启动时利用隐藏的 HTML5 2D `<canvas>` 绘制了三张配套贴图（`BrickTextureSet`）：

1. **反照率贴图（`map` / Albedo）**：绘制基础颜色与木纹/门板接缝，注意必须显式设置 `tex.colorSpace = THREE.SRGBColorSpace`。
2. **粗糙度贴图（`roughnessMap`）**：灰度图，数值越暗越光滑（例如门上的铁箍区域设为 `#707070` 比木板 `#b4b4b4` 更具金属反光），保持线性色彩空间。
3. **法线贴图（`normalMap`）**：先在 Canvas 上画一张灰度**高度图（Heightmap）**，然后 `heightCanvasToNormalTexture()` 对每个像素运行 **3×3 Sobel 梯度卷积算子**，计算水平和垂直方向的高度斜率 `(dx, dy)`，归一化得到切线空间法线向量 `(-dx, dy, 1)` 并编码到 RGB `[0, 255]` 中：
   ```ts
   const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
   const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
   const dz = 1.0;
   const invLen = 1 / Math.hypot(dx, dy, dz);
   dst[idx]     = Math.round((-dx * invLen * 0.5 + 0.5) * 255); // R -> X
   dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);  // G -> Y
   dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);  // B -> Z
   ```
   此外开启了 `tex.anisotropy = 4`（各向异性过滤），防止斜视角看木梁时纹理模糊。

### 4.7 GPU 批处理优化：InstancedMesh

代码位置：`web/src/level/LanternholdLevel.ts`（`InstancedMesh` 墙石、地板石板与熔炉火星构建逻辑）

在 WebGL 中，性能瓶颈往往不是三角形数量，而是 CPU 向 GPU 发送绘制指令的次数（**Draw Calls**）。全关卡墙面上装饰了**上千块**立体凸起的石头，如果每块石头都是一个 `THREE.Mesh`，就会产生上千次 Draw Call，直接拖垮帧率。

本项目通过 **`THREE.InstancedMesh`（硬件实例化渲染）** 完美解决：
1. 只创建 **4 种**手凿石块几何体变体（`VARIANT_COUNT = 4`）。
2. 遍历所有墙面，把每块石头的位移、旋转、缩放烘焙成 `Matrix4`，再给每块石头赋予略微不同的岩石偏色 `THREE.Color`。
3. 为 4 种变体各创建一个 `InstancedMesh`，通过 `setMatrixAt(i, matrix)` 和 `setColorAt(i, color)` 一次性上传给 GPU。
4. **效果**：上千块形态各异、角度微倾、明暗有别的 3D 墙石，最终只需 **4 次 Draw Call** 就能全部绘制完成！大厅地板石板（`hubSlabs`）和熔炉飘升的火星（`forgeSparks`）也采用了同样的实例化机制。

### 4.8 HDR 后处理管线与亮度阈值泛光（UnrealBloomPass）

代码位置：`web/src/Game.ts`（`Game` 构造函数中的 `EffectComposer` 管线配置）

如果普通材质也泛光，整个画面会雾蒙蒙发白。本项目的做法是利用 **HDR 亮度阈值** 实现“选择性发光”：
- **Pass 1：`RenderPass(scene, camera)`** —— 将主场景渲染到支持浮点/半浮点的离屏渲染目标（RenderTarget）中，允许像素颜色亮度超过 `1.0`。
- **Pass 2 的 `UnrealBloomPass`** 使用 `strength: 0.22`、`radius: 0.42` 和 `threshold: 1.08`。它按色调映射前的线性 HDR 像素亮度筛选泛光，因此结果取决于颜色、光照、材质和混合。调试时用画面对比确认发光物体与明亮反射的表现。 [r174 亮度高通着色器](https://github.com/mrdoob/three.js/blob/r174/examples/jsm/shaders/LuminosityHighPassShader.js)
- **Pass 3：`OutputPass()`** —— 负责最终的 ACES 色调映射和线性空间到 sRGB 屏幕色彩空间的转换。

### 4.9 FPS 经典技巧：双场景 Viewmodel 防穿模渲染

代码位置：`web/src/entities/Player.ts`（`Player` 构造函数中的 `viewmodelScene` 与 `viewmodelCamera`）、`web/src/Game.ts`（`Game.loop()` 渲染阶段）

**问题**：在第一人称游戏中，玩家手里拿着 1 米长的步枪，当玩家贴着墙面站立时，枪管在 3D 空间里会伸进墙体内部，导致画面上枪被墙“切掉一半”（穿模）。

**本项目的解决方案（业界标准做法）**：
1. 维护两个独立的场景和相机：
   - **主世界**：`scene` + `player.camera`（近裁剪面 `near = 0.08`，远裁剪面 `far = 120`）。
   - **第一人称武器层**：`player.viewmodelScene` + `player.viewmodelCamera`（近裁剪面 `near = 0.02`，远裁剪面 `far = 5`，精度极高防止近处 Z-Fighting）。
2. 为 `viewmodelScene` 单独配置了一套精致的三点打光（半球光 + 主方向光 + 轮廓边缘光 + 武器水晶微光），保证无论玩家走到多暗的角落，手中的步枪始终清晰立体、有材质对比。
3. 每帧先画完主世界，调用 **`renderer.clearDepth()`** 只清空深度缓冲（Z-Buffer）而不清空颜色缓冲，再渲染 `viewmodelScene`。这样武器永远绘制在主世界像素之上，绝对不会穿墙。
4. **渲染路径差异**：由于 `viewmodelScene` 是在 `composer.render()` 之后直接渲染到默认画布缓冲的，它**有意跳过**了主世界的 `UnrealBloomPass`（保证枪身与准星附近始终锐利不发糊），并直接享受画布的硬件 MSAA（而主世界是否抗锯齿则取决于 `EffectComposer` 离屏目标的 `samples` 配置）。
5. 作为锦上添花，`Player` 还会用射线检测前方墙体距离，计算 `wallTuckOffset` 让贴墙时枪身轻微后缩，增强真实物理反馈。

### 4.10 视觉特效（VFX）与混合模式

代码位置：`web/src/vfx/Effects.ts`

- **能量光束（Bolt Tracer）**：在枪口与命中点之间计算中点 `mid` 和四元数朝向 `Quaternion.setFromUnitVectors((0,1,0), dir)`，放置两层嵌套圆柱体：
  - 内核使用 `MeshBasicMaterial`，颜色 `0xffd044` 乘以 `1.45` 提高线性亮度。
  - 外晕：`THREE.AdditiveBlending`（加法混合，颜色叠加变亮模拟发光气体）+ `depthWrite: false`。
- **命中星芒与火花**：在命中点生成 5 个交叉旋转的拉长八面体构成 3D 星芒闪光，同时发射带重力下坠和衰减缩放的菱形火花粒子。
- **几何体复用**：所有特效共享预先创建好的 `sparkGeo`、`boltCoreGeo`、`boltHaloGeo`、`orbGeo`，避免每次开火重新分配 GPU 顶点缓冲区。

### 4.11 WebGL 显存管理与资源回收

代码位置：`web/src/Game.ts`（`Game.dispose()` 与 `disposeObject3D()`）

JavaScript 的垃圾回收器**不会自动释放 GPU 显存**（`BufferGeometry`、`Material`、`Texture`、`WebGLRenderTarget`）。如果玩家反复点击“重新开始”而不清理，浏览器显存会持续泄漏直至 WebGL Context Lost 崩溃。

本项目的处理规范非常值得学习：
- `disposeObject3D(root)`：遍历场景树，去重收集所有 `BufferGeometry` 和 `Material`，并对 `InstancedMesh` 和 `Light` 显式调用 `.dispose()`。
- **纹理跨局缓存**：在 `LanternholdLevel.ts` 中，程序化生成的木纹和 AO 贴图保存在模块级 `cachedLevelTextures` 中跨局复用，因此 `disposeObject3D` 刻意不销毁这些共享纹理，避免重开时重复用 Canvas 跑 Sobel 滤波。
- 整个 `Game.dispose()` 销毁时，按顺序取消 `requestAnimationFrame`、中止事件监听（`AbortController`）、退出指针锁定、释放 `EffectComposer` 及其所有 Pass、`envRenderTarget` 和 `WebGLRenderer`。

---

## 5. 源码导读与 3D 开发进阶学习路线

如果你想按“由浅入深”的顺序读透这套代码并动手改造，推荐按以下顺序阅读和实验：

1. **第一步：看懂“最小 3D 场景与主循环”**
   - 阅读 `web/src/main.ts` → `web/src/Game.ts`（`Game` 构造函数与 `Game.loop()`）。
   - *动手练习*：试着调整 `UnrealBloomPass` 的 `strength` 和 `threshold`，或者修改 `FogExp2` 的颜色和浓度，观察画面变化。
2. **第二步：理解 FPS 相机与双场景防穿模**
   - 阅读 `web/src/entities/Player.ts`（`Player` 构造函数与 `createLanternRifleViewModel()`）。
   - *动手练习*：临时注释掉 `Game.ts` 中的 `this.renderer.clearDepth()`，贴近墙面看看步枪穿模是什么现象。
3. **第三步：掌握程序化纹理与法线贴图**
   - 阅读 `web/src/level/ProceduralTextures.ts`。
   - *动手练习*：调整 `heightCanvasToNormalTexture` 的 `strength` 参数，观察木梁和门板凹凸感的变化。
4. **第四步：学习批处理与性能优化**
   - 阅读 `web/src/level/LanternholdLevel.ts` 中 `createDungeonStoneVariant` 和 `InstancedMesh` 的构建逻辑，以及底部光源阴影设置。
   - *动手练习*：在浏览器控制台打印 `renderer.info.render.calls`，直观感受 `InstancedMesh` 省下了多少 Draw Calls。
5. **第五步：学习引擎解耦与纯数学物理**
   - 阅读 `web/src/physics/collision.ts`、`web/src/physics/raycast.ts`、`web/src/physics/navgrid.ts`，并查看 `web/tests/physics/` 下的测试用例。
