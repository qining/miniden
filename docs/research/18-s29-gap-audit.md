# 18 · S29 缺口审计：功能 / UX / 易用性（10 个视角 · 20 条 · 逐条独立验证）

> 触发：用户 2026-11-28：「都搞定了吗？应该直接 push to main branch。然后没完。再来一轮 feature gap, user experience, usability gaps hunt。然后组织力量解决问题。」
> 对象：HEAD `f1461a4`（S28d 复核第 3 轮收尾）构建出的 `dist/app.html`，即公开入口，示例户型「2室1卫 · 通用户型」。`dist/planner.html`（个人入口）只在本机看；它的 3D 在无头环境里会超时（已接受的环境问题），所以 3D 一律在公开入口上测。
> 判据：ADR-0006。帮房主回答「放哪 / 放不放得下 / 看起来怎样 / 买什么」；「快」指 time-to-insight；只做到决策级精度，不画施工图；运行时零 AI、零网络，单文件离线。
> 范围：research/17 里仍待做的 S28e / S28f / S28g、POÄNG（§3.10）和 §4 延后的条目**不重报**；只做两件事：① 核实它们在当前版本上是否仍成立、严重度要不要变（写成 `RECHECK-` 条目）；② 检查 S28a–d 的改动有没有引入回退。
> 方法：
> 1. 10 个视角各自用 CDP 真实点击、键盘、滚轮、文件选择器走一遍，得到约 110 条原始发现；
> 2. 同一根因合并、去掉已知待做项，按「最多 20 条」保留 20 条；
> 3. 4 个验证组（data / 3d / edit / content）各自写探针独立复现，改定严重度；
> 4. 按验证结论定 S29 计划，并把 S28e / f / g 一起重新排序。
> 证据：探针在 `/tmp/s29/<视角>/`（不入库），截图在 `work/ux/shots/s29/<视角>/`（gitignore，只在本机）。下文路径都相对仓库根。本次审计只读，除本文外没有改任何入库文件。
> 隐私：个人户型只写「也有同类问题」，不写房间数、尺寸和布局。

## 0. 摘要

S28a–d 做完以后，第一印象（取景、缩放、字号、暗色主题、对话框、toast）和多标签页、导入闸门都稳了，复核没发现它们有实质回退。这一轮最大的缺口有三类：

1. **存档还有一条会静默丢掉整份户型的链（P0）**。
   - 台面「深 / 高」输入不夹值，填 150 cm 深或负数高，就会写出 validate 不通过的文档（S29-01）。
   - 刷新时 loadDoc 读不动：内置户型直接 `STORE.remove`，不提示、不留备份；自包含户型显示空白却挂着「已保存」（S29-02）。
   - localStorage 镜像写失败时旧副本不删，IDB 一降级就拿旧副本回写（S29-03，条件苛刻，P2）。
   - 实测：示例户型套了整屋配色、画了台面，把「深」填成 150 后刷新，所有改动消失，页面没有任何提示。
2. **装修用量又出了会让人少买 / 多买的数字（P1）**。
   - 天花颜色完全不进涂料用量（S29-04）。
   - 整屋配色「试一套再换一套」时，上一套的强调墙留在 3D 和用量里（RECHECK-S28-15，P2→P1）。
3. **3D 和改户型的基本可用性（P1）**。
   - 3D 俯瞰默认机位下，近墙挡住贴墙的家具和台面，也没有矮墙 / 剖切（S29-06）。
   - 3D 里选中家具，画布零像素变化（S29-07）。
   - fpLookOut 判据写成 `t<1`，S28-06 的室内首帧取景和「拍效果图」的自动转向实际都没生效（S29-08）。
   - 画墙画到一半按 Esc 丢掉整条链，⌘Z 还连带撤掉上一步（S29-09）。
   - 导入的照片底图描完墙后永远显示、还会被导出，不能隐藏 / 删除（S29-12）。

已知待做项复核：S28-18（冷启动首次进俯瞰冻住约 9.5 s）、S28-51（撤销甩相机、材质预览全量重建）、S28-17（几何泄漏有新的触发源：增删 / 改色家具）都仍成立且证据更重；S28-17 建议从「延后」提进 S28e。S28-07 / 10 / 11 / 12 / 13 仍成立，严重度不变。S28-50 仍成立；S28d 的 labelScaleUI 让拖动时的强制布局翻倍，但耗时差在误差内，不算实质回退。

| | 汇总时 | 验证后 |
|---|---|---|
| P0 | 1 | **1**（S29-01） |
| P1 | 13 | **10** |
| P2 | 6 | **9**（S29-03 / 10 / 11 / 13 由 P1 降下来） |
| 撤销 | — | 0 |
| 验证结论 | — | confirmed 14 · partially 6 · 没有结论（待复核）0 |

**计划**：7 个包，bug 在前、大功能在后；S28e / f / g 保留原 id，按复核结论增补条目：

| 顺序 | 包 | 内容 | 条目 |
|---|---|---|---|
| 1 | **S29a** | 存档安全链：数值夹值、读不动不删档、sanitize 与 validate 对齐、LS 旧副本 | S29-01（P0）· S29-02 · S29-03 |
| 2 | **S29b** | 装修用量与整屋配色口径：天花计入、换方案清强调墙、同名行 | S29-04 · RECHECK-S28-15 · S29-05 |
| 3 | **S29c** | 小 bug 集：fpLookOut、画墙 Esc / ⌘Z、台面碰撞与缓存、示例户型数据、三个模型 | S29-08 · S29-09 · S29-10 · S29-16 · S29-13 · S29-14 · S29-15 |
| 4 | **S28e** | 3D 性能与相机（原包 + 复核增补：S28-17 提进来、配色卡悬停冻结、labelScaleUI） | RECHECK-S28-18 · S28-19 · RECHECK-S28-51 · S28-17 · RECHECK-S28-50 · S28-54 |
| 5 | **S29d** | 3D 看得清：矮墙 / 剖切、选中反馈 | S29-06 · S29-07 |
| 6 | **S28f** | 交付物、清单与摆家具的表达力（原包 + 复核细节） | S28-10 · S28-11 · S28-12 · S28-07 · S28-13 · S28-48 · S28-59 |
| 7 | **S28g** | 改户型基本功 + 导入底图管理 + 墙围合即成房间 | S28-15 余项 · S28-32 · S28-33 · S28-23 · S28-42 · S29-12 · S29-11 |

**POÄNG（S28-20）仍不进包**，全部包完成后按 research/17 §3.10 单独重建；方案经核对仍准确，只是行号整体偏移约 +830（现在 app.html:16528 / 1624）。

---

## 1. 方法

### 1.1 十个视角

| 视角 | 看什么 | 进入合并后条目的 id |
|---|---|---|
| bug-code（读代码找 bug） | 代码路径、边界条件、口径不一致 | BUG-01、BUG-02 |
| bug-play（实际操作找 bug） | 主路径上的真实点击序列 | BUG-01~04、RECHECK-S28-15 / 51 / 33-42 / 44 |
| data（数据与存储） | 存档、导入导出、用量数字 | DATA-01~07、RECHECK-01 |
| perf（性能） | 首次编译、泄漏、拖动成本（M2 + Metal） | PERF-01 / 02、RECHECK-S28-17 / 18 / 19 / 50 / 51 / 54 |
| feature（功能缺口） | 对照房主的实际任务 | FEAT-01 |
| ux-path（主路径走查） | 新用户从欢迎卡走到清单 | UXP-01~04 / 07、RECHECK-02 / 06 |
| ux-edit（改户型走查） | 画墙、导入、标定 | UXE-01~03、RECHECK-01 / 03 / 04 |
| ui（视觉与规范） | 计算样式、读像素 | UI-01 / 02、RECHECK-01 |
| a11y（无障碍与兼容） | 键盘、读屏、窄屏、区域设置 | （全部降为附注，见 §4.3） |
| models（模型） | 对照实拍与尺寸图 | MODEL-IDASEN / KIDDIECOUCH / MICROMINI、RECHECK-MODELS-DEFERRED |

### 1.2 合并与定级

- **合并**：同一根因合成一条，来源 id 写在每条下面。
- **去重**：research/17 里仍待做的条目不单列；只有拿到「比 research/17 §2 记的更严重」的新证据时写成 `RECHECK-`。
- **上限**：最多 20 条。被上限挤掉的 P2 打磨列在 §4.3，下一轮可以直接取。
- **定级**：P0 = 挡住核心任务 / 丢数据 / 崩溃 / 会误导购买的错误数字；P1 = 大多数用户会碰到的明显摩擦或缺失能力；P2 = 打磨。

### 1.3 独立验证

每个验证组拿到条目后**自己写探针**（不复用发现者的脚本），用真实输入复现，核对行号，给出 verdict（confirmed / partially）和验证后的严重度。

| 验证组 | 条目 | 探针目录 | 截图目录 |
|---|---|---|---|
| data | S29-01 / 02 / 03 / 04 / 05、RECHECK-S28-15 | `/tmp/s29/vdata/` | — |
| 3d | S29-06 / 07 / 08、RECHECK-S28-18 / 51 / 50 | `/tmp/s29/3dv/` | `work/ux/shots/s29/3dv/` |
| edit | S29-09 / 10 / 11 / 12 | `/tmp/s29/edit-verify/` | `work/ux/shots/s29/edit-verify/` |
| content | S29-13 / 14 / 15 / 16 | （页面内探针） | `work/ux/shots/s29/content/` |

验证后严重度有变化的条目：

- 从 P1 降到 P2：S29-03（要同时满足 LS 镜像失败和 IDB 写失败两个条件）、S29-10（台面是醒目的黑块，看得见；缓存过期只在少见路径上）、S29-11（装修左栏有引导，能力存在，只是要逐间点；S28-61 的新证据不比 research/17 记的更严重）、S29-13（链接打开就能看出颜色不对）。
- 从 P2 升到 P1：RECHECK-S28-15（换方案是整屋配色的主路径）。
- 撤销：无。

### 1.4 环境与局限

- macOS + M2，无头 Chrome。GL 两种口径：SwiftShader（和 CI 一致）、`--use-angle=metal --enable-gpu`（真显卡，性能条目用它）。
- **测量陷阱（再次确认）**：macOS Metal 的系统着色器缓存跨 user-data-dir 保留，同一场景第二次跑首次进俯瞰只剩约 0.8 s。冷编译必须用没跑过的灯数或 nonce define。
- 触控板 / 触屏只能用 CDP 合成事件；WebKit / Firefox 本轮没测。

### 1.5 已接受、不重报

- materials 规格的 5 条偏差（home-v2 §S27 末尾）；
- 个人入口 3D 在无头环境超时；
- 个人户型床角插进窗墙（用户决定保留）；
- research/15 §4、research/16 §4、research/17 §4.5 / §4.6 的「不做 / 已接受」清单；
- research/17 §4.2 延后的 27 条，除非有新证据（本轮只有 S28-17 拿到了，见 RECHECK-S28-51）。

---

## 2. 逐条发现（按验证后的严重度排列）

每条的格式：结论 → 复现 → 证据 → 验证结论 → 建议修法。行号对应 HEAD `f1461a4` 的 app.html（27,765 行）。

### 2.1 P0（1 条）

#### S29-01 · 台面「深 / 高」输入不夹值：写出 validate 不通过的文档，刷新后内置户型的改动被静默删除、自画户型变空白

- **来源**：data:DATA-01。类别：bug。工作量：S。
- **结论**：`#runDepth` / `#runTopH` 的 onchange（app.html:23472-23477）和画台面入口（7322）只做 `(+v||60)/30.48`，没有范围检查；input 上的 max=120 / 250（992-993）对手动输入不起作用，而且 topH 的 250 cm≈8.2 ft 本身就超过 schema 上限（project.ts:742-746：depth≤4 ft、topH≤8 ft）。finish.ts 的 RUN_RULES（328-334）也没有 depth / topH 的修正规则。对照：窗台高有 winHeightsErr 守着（4080）。
- **复现**：dist/app.html → 用示例户型开始 → 装修里套一套整屋配色 → 改户型「画台面」画一段 → 选中，「深」输入 150 回车 → 控制台 `validate(DOC)` 报 `runs[0].depth 超过合理柜体深度（4.92 ft）`，右上角仍是「已保存」→ 刷新：墙色、地面全回到默认，`STORE.get(DOC_KEY)===null`，没有任何 toast。另一条：新建空白户型，画墙和台面，台面高填 -90 → 刷新后画面空白，状态仍是「已保存」；这份户型导出的备份也会被导入闸门拒收。
- **证据**：`/tmp/s29/data/R1.js`（depth=4.92 → 刷新后 rooms.wallColor 全为 null，存档键不存在）、`/tmp/s29/data/R2.js`（topH=-2.95 → unreadable=true、墙 0 段）；截图 `work/ux/shots/s29/data/run-topH-negative-unreadable.png`。
- **验证（confirmed，P0）**：验证组自写探针 `/tmp/s29/vdata/run.mjs + b.js` 独立复现：套奶油风 → pushUserRun → 选中、#runDepth 填 150 并触发 change → validate 报错 → 刷新后存档键为 null，5 个房间 wallColor 全是 null，runs=0，无提示。UI 一步就能触发，丢的是整份户型上的所有改动，维持 P0。根因和 S29-02 的「静默删档」是同一条链，两边要一起修。
- **建议修法**：
  1. 两个输入的 onchange 和画台面入口都按 schema 范围夹值或拒收，并用 wMsg 提示；input 的 max 和 schema 对齐（topH≤243 cm）。
  2. finish.ts RUN_RULES 加 depth / topH 的 fix 规则，让已经写坏的存档在 sanitize 阶段被修好。
  3. vitest：所有数值输入走完 onchange 后 `validate(DOC)` 为空（遍历型断言，防止下一个输入框重演）。

### 2.2 P1（10 条）

#### S29-02 · 存档读不动时：内置户型静默删档，自包含户型显示空白却挂着「已保存」；sanitize 与 validate 规则不一致

- **来源**：data:DATA-02、DATA-05。类别：data。工作量：M。
- **结论**：loadDoc（app.html:2431-2441）在 `usable(d)` 为假时，内置户型直接 `STORE.remove(DOC_KEY)`，没有 toast 也不留备份；自包含户型只置 docArchiveUnreadable，要等第一次保存被拦时才提示（2879-2885）。sanitize 修不掉、validate 却拒收的字段至少有两类：窗 `tilt + hand:'pair'`（WINDOW_RULES 认 pair，finish.ts:304；project.ts:832 拒收）；非顶层楼层的 floorMat（sanitizeDoc 对 levels[i] 只跑 walkContent，不跑 DOC_RULES，finish.ts:425-430）。反过来，未知材质 id（`tile.mat='nopeTile'`）只验格式（matOk 只查 1–40 字符，finish.ts:69），会被照收并出现在清单里。
- **复现**：示例户型套配色 → 控制台把存档里第一扇窗改成 `style:'tilt', hand:'pair'` 写回 → 刷新：墙色全没了，存档键为 null，无提示。另：导出完整备份，把某房间 tile.mat 改成 'nopeTile' → 从备份恢复 → 清单里出现「墙砖 · nopeTile · 39.6 m²」。
- **证据**：`/tmp/s29/data/V1.js`、`V2.js`、`B1.js`；src/schema/finish.ts:63-69、120、416-432；截图 `work/ux/shots/s29/data/bad-import-3d.png`。
- **验证（partially，P1）**：静默删档和 sanitize / validate 不一致都成立（代码 + S29-01 的实测）。但 UI 产生不了 tilt+pair（applyWinStyleKey 只给 tilt 写 l / r，app.html:23571），楼层 floorMat 坏值、未知材质 id 也只能来自手改的存档或备份。目前 UI 上真能走到的触发路径只有 S29-01。即便如此，「读不动就删档且不提示」这个机制本身是数据安全问题：以后 validate 每多一条规则都可能重演，所以留 P1。未知材质 id 进清单算 P2 子项。
- **建议修法**：读不动的存档一律保留——把原始 JSON 移到 `planner_doc_bad:<pid>`，显示持久提示条，给「下载原始存档 / 丢掉坏字段后继续」两个选项；WINDOW_RULES 的 hand 规则看 style（tilt 时丢掉 pair）；sanitize 对 levels[i] 也跑 floorMat 规则；未知材质 id 以注入白名单的方式拒收（P2 子项）。

#### S29-04 · 装修用量完全不算天花：设了天花颜色（含整屋配色写入的 ceil='wall'）也不进涂料用量

- **来源**：bug-play:BUG-02、data:DATA-07。类别：data。工作量：S。
- **结论**：decoUsageLevel（app.html:25581-25616）只遍历 roomPaintRuns 的墙段，从不读 `r.ceil`；整屋配色（25394）会写 ceil。materials.md:1284 的用量公式也只按墙面积算，d.5 的类别里没有天花——规格遗漏，不在已接受的 5 条偏差里。
- **复现**：示例户型 → 装修 → 整屋配色「奶油风」套用 → 读 `decoUsage()` 涂料行 → 把所有房间 `r.ceil` 设成 '#4f604f' → 再读：结果完全相同。
- **证据**：`/tmp/s29/bug-play/t24.mjs`、`/tmp/s29/data/L1.js`；截图 `work/ux/shots/s29/bug-play/ceiling_not_in_usage.png`。
- **验证（confirmed，P1）**：`/tmp/s29/vdata/a.js` 第二段：套奶油风后涂料行「象牙白 29 L · 2 遍 · 141.9 m²」；把 ceil 全改成 '#4f604f' 再读，JSON 完全相同（same:true），没有天花行。少买的比例取决于户型（天花≈套内面积）；依据只写墙面积，用户不容易察觉。
- **建议修法**：对 `r.ceil` 非空的房间按 roomArea(r) 计入涂料：ceil='wall' 时并进该房间墙色那一行，其他颜色单列「天花」行；依据写「墙 x m² + 天花 y m²」；CSV 和复制清单同步；同步更新 materials.md 的公式。

#### RECHECK-S28-15 · 复核 S28-15（P2→P1）：先套带强调墙的方案、再用「覆盖所有设置」换方案，旧强调墙留在 3D 和用量里

- **来源**：bug-play:RECHECK-S28-15。类别：bug。工作量：S。
- **结论**：applyScheme 的 over 模式（app.html:25391-25398）只删 `r.wallPaper`，强调墙只在 `sc.accent` 存在时才写，从不清 `faces[].wall`。6 套方案里 vintage / coastal 两套带强调墙，「试一套再换一套」是整屋配色的主路径，不是 S28-15 原先记的「用户手动设单面墙」的冷门场景。
- **复现**：装修 → 整屋配色 → 深色复古套用 → 日式原木，方式选「覆盖所有设置」套用 → 读 effRooms() 里卧室的 faces、读 decoUsage()；或切 3D 俯瞰看墨绿墙。
- **证据**：`/tmp/s29/bug-play/t45.mjs`、`t41.mjs`；截图 `work/ux/shots/s29/bug-play/accent_survives_overwrite.png`。
- **验证（confirmed，P1）**：`/tmp/s29/vdata/a.js` 第一段：over 模式先套 vintage 再套 japan 后，卧室1 / 卧室2 的 faces 仍是 `{wall:{color:'#4f604f'}}`；decoUsage 里仍有「涂料 · 墨绿 · 卧室1 上墙、卧室2 上墙 · 6 L · 28.3 m²」。残留的墨绿进 3D、进采购用量（多出 6 L 漆）。同意升 P1，可先于 S28g 单独修。
- **建议修法**：over 模式下清掉范围内房间 faces[] 的 wall / tile / wains / base（空 face 一并删），再按新方案写强调墙；dry 计数同步。S28-15 的其余子项（挪墙时迁移 faces、matUsed 读单面墙）仍留在 S28g。

#### S29-06 · 3D 俯瞰做不到矮墙 / 剖切：缺省机位下，离镜头最近的外墙挡住贴墙的家具和整条厨房台面

- **来源**：feature:FEAT-01、ux-path:UXP-02。类别：feature。工作量：M。
- **结论**：3D 俯瞰没有降墙、剖切、自动淡化朝向相机的墙这类能力：grep `cutaway|wallFade|矮墙|降墙` 为 0 处；「场景 ▾」只有灯光、时间、窗外；maxPolarAngle=π/2−0.02（app.html:8933、26033）。
- **复现**：示例户型 → 加 KIVIK，放到 y≈28.3 贴南墙 → `setView('doll')` 截图：沙发看不见 → 打开「☀ 场景 ▾」，没有墙高相关的开关。
- **证据**：`work/ux/shots/s29/ux-path/49-doll-near-wall-hidden.png`、`22-doll-1440.png`、`36-scene-menu.png`；`work/ux/shots/s29/feature/06-doll-low.png` vs `05-doll.png`。
- **验证（confirmed，P1）**：`/tmp/s29/3dv/p2.mjs`：墙包围盒 0..40 × 0..30，`addItem('kivik3')` 放在 (30, 28.3)，默认机位 cam=(21.49, 42.79, 52.21)；从相机朝沙发中心发射线，第一个命中的是 45.1 ft 外的南墙，不是 furnGroup。截图 `work/ux/shots/s29/3dv/kivik_south.png`：检视面板显示「KIVIK 三人沙发」已选中，画布上完全看不到。转相机能临时绕开，但默认俯瞰总有一面近墙挡着贴墙的家具和台面——这是俯瞰的主用途，按 time-to-insight 维持 P1。
- **建议修法**：「场景 ▾」加三档「全高 / 矮墙（约 90 cm）/ 自动剖切」：对法线朝向相机、位于相机和目标点之间的墙段缩放 y，门窗跟着隐藏；只在运行时生效，不进文档、不进 calib。

#### S29-07 · 3D 里选中家具后画布零像素变化，完全没有选中反馈

- **来源**：ui:UI-01、ui:RECHECK-01（S28-63）。类别：ux。工作量：M。
- **结论**：3D 里点中家具，`selUids()` 和 `#pTitle` 都会更新，但画布没有任何变化。3D 描边（pick3DHiSync，app.html:26441）只在 `decoPick3DOn()` 时画，家具只有 2D 的 `.selBox`（5289）。比 research/17 S28-63 记的「房间选中弱」更严重：是「没有」，不是「弱」。
- **复现**：示例户型 → `addItem('ps2026-tbl-0')` → `setView('doll')` → Esc → 真实点击点中桌子 → 比较前后截图，读 `selUids()`。
- **证据**：`/tmp/s29/ui/s8.json`；`work/ux/shots/s29/ui/1280_3d_furn_nosel.png`、`1280_3d_furn_clicksel.png`、`zoom_3d_sel_no_outline_1280.png`。
- **验证（confirmed，P1）**：`/tmp/s29/3dv/sel.mjs`：CDP 真实点击桌子投影中心 (694, 375) 后 `selUids()=[1]`、`#pTitle='PS 2026 折叠桌 · 松木/透明漆'`、`three.pickHi=null`；前后截图（`work/ux/shots/s29/3dv/sel_before.png` / `sel_after.png`）差值 >30 的 10270 个像素全部落在右侧检视面板（包围框 (1024,102)-(1264,385)），画布区零变化。3D 提示条写着「拖家具 = 移动 · Shift+点 = 多选」，但选中、多选都没有画面反馈。
- **建议修法**：复用 pick3DHi 的描边管线给选中家具画固定屏幕宽度的描边，或画地面占地框；颜色 #4c8dff；多选每件都画；不进 calib。

#### S29-08 · fpLookOut 只认 1 ft 以内的墙，室内视角永远朝 +z：S28-06 的首帧取景和「拍效果图」的自动转向都没生效

- **来源**：bug-code:BUG-01、ux-path:UXP-07。类别：bug。工作量：S。
- **结论**：fpLookOut（app.html:8825-8840）里射线方向是单位向量，t 是距离（ft），判据却写成 `t>0.05&&t<1&&…`（8836），所以 24 个方向全都停在初值 40，并列取 k=0，返回 (0, 1)。两个调用方都受影响：setCamMode('fp') 首次落点（26014），fpFaceLongest（5715，拍效果图 23079 的 ptLookOutPending 走这里）。
- **复现**：示例户型 → 控制台依次跑 `fpLookOut(10,5)`、`fpLookOut(40,20)`、`fpLookOut(...fpHomePos())`，都返回 [0,1] → `setView('fp')` 后读 `three.fpYaw`，为 0。
- **证据**：`/tmp/s29/bug-code/p3.js`、`p4.js`（按正确判据算出的最长方向是 k=5）、`/tmp/s29/ux-path/p15.mjs`；截图 `work/ux/shots/s29/bug-code/fp-lookout.png`、`work/ux/shots/s29/ux-path/24-fp-with-sofa-1280.png` vs `25-fp-empty-1280.png`。
- **验证（confirmed，P1）**：独立复现：三个站位都返回 {x:0,y:0,z:1}，`setView('fp')` 后 fpYaw=0、fpDir=(0,0,1)；去掉 `t<1` 后 home 点最佳方向是 k=5（截图 `work/ux/shots/s29/3dv/fp.png`）。这也说明 S28d 复核时 S28-06 的室内首帧取景验收没有真正覆盖到 fpLookOut 的输出。
- **建议修法**：去掉 `t<1`，初值 40 改成户型包围盒对角线长；t_walledit 加断言：示例户型 `fpLookOut(fpHomePos())` ≠ (0,1)。「进室内对准选中家具」属于附带功能建议，延后（§4.2）。

#### RECHECK-S28-18 · 复核 S28-18（P1，证据更重）：50 件 + 灯冷启动首次进俯瞰冻住约 9.5 s；首次悬停整屋配色卡再冻 0.75–0.9 s

- **来源**：perf:RECHECK-S28-18、PERF-01、RECHECK-S28-54、RECHECK-S28-19；ux-path:RECHECK-02。类别：perf。工作量：L（即 S28e）。
- **结论**：Metal M2 冷着色器缓存下，首次进俯瞰的长任务是 [427, 4047, 3965, 332] ms，其中 installMirrorProbes（app.html:10154，由 10339 的 setTimeout 触发）单项约 4 s；首次切室内再冻 4.1–4.7 s；撤掉一盏 LAUTERS（目录灯具）program 从 44 涨到 71，首帧 2.8 s。**S28e 原验收没覆盖的新触发源**：3D 里首次悬停整屋配色卡，第一张 905 ms（新增 4 个 program），第二张 433 ms。无头 SwiftShader 下点「3D 俯瞰」阻塞 12.5 s（`/tmp/s29/ux-path/p14`）。fpStep 仍按帧算步长（26610）。
- **复现**：`node /tmp/s29/perf/first3d.mjs 50 <没跑过的灯数>`；`node /tmp/s29/perf/prog.mjs`；`node /tmp/s29/perf/pick4.mjs`。
- **证据**：`/tmp/s29/perf/first3d.mjs`、`v3d.mjs`、`pick4.mjs`、`prog.mjs`、`progcold.mjs`。
- **验证（confirmed，P1）**：`/tmp/s29/3dv/p5.mjs`（`--use-angle=metal`）：50 件 + 7 盏灯首次 setView('doll') 长任务 [435, 4871, 4168, 235] ms，installMirrorProbes 4168 ms；同样 7 盏灯再跑一次只剩 [411, 224, 168]（测量陷阱成立）；换没跑过的 11 盏灯：[410, 4936, 4589, 211]。悬停配色卡、删目录灯具后重编两项没有独立复测，不影响整条严重度。
- **建议修法**：按 S28e 做；验收补两条（见 §3.6）：首次悬停配色卡 ≤0.3 s；冷编译测量必须用 nonce define 或没跑过的灯数，并在 AGENTS §11 记下。

#### RECHECK-S28-51 · 复核 S28-51 / S28-17（P1）：3D 撤销仍甩相机；材质预览全量重建（含隐藏的 2D）；几何泄漏有新触发源（增删 / 改色家具）

- **来源**：perf:RECHECK-S28-51、RECHECK-S28-17；bug-play:RECHECK-S28-51。类别：perf。工作量：M。
- **结论**：restoreState 末尾 `setView(state.view)` → setCamMode（app.html:3068 → 23078 → dollFrame），撤销后相机回到缺省机位。matPreviewRedraw（23896）每次预览都 build2D + 3D 重建，2D 隐藏时也画：20 次墙色预览共 40 次 buildStatic3D、40 次 build2D；150 件时整屋配色每次预览同步阻塞 52 ms。disposeOwned（20999）只释放带 mergedOwned / owned 标记的几何：3D 里增删家具 20 次 geometries 324→447，改色 20 次再涨到 527。增删 / 改色家具这条触发源，S28-51 的材质快路径消不掉——research/17 §4.2 把 S28-17 延后的理由（「快路径落地后主要触发源就没了」）不再成立。
- **复现**：`node /tmp/s29/perf/undo.mjs 50`；`node /tmp/s29/perf/deco.mjs 150 scheme doll 12`；`node /tmp/s29/perf/leak.mjs`。
- **证据**：`/tmp/s29/perf/undo.mjs`、`deco.mjs`、`deco2.mjs`、`leak.mjs`；`/tmp/s29/bug-play/t22.mjs`。
- **验证（confirmed，P1）**：`/tmp/s29/3dv/p3.mjs`：俯瞰里把相机挪到 (5, 30, 60) → pushUndo、挪家具 → undoStep()，相机回到 (21.49, 42.79, 52.21)。`/tmp/s29/3dv/p4.mjs`：25 件类型各异的家具，geometries 163 → 增删 20 次 200 → 改色 20 次 237（单用 KIVIK 不涨，只有部分模型漏）。matPreviewRedraw 无条件 build2D 只核对了代码。「52 ms」「40 次」两个读数没复测。
- **建议修法**：撤销 / 重做不再调 setCamMode；只换材质的预览走快路径，2D 隐藏时只打脏标记；disposeOwned 改成默认释放丢弃子树里的全部几何，共享几何打 `userData.shared` 跳过；t_3d 门禁：增删 / 改色家具 20 次后 geometries 不涨。**S28-17 从延后提进 S28e。**

#### S29-09 · 画墙 / 台面画到一半时，Esc 静默丢掉整条没收口的链；⌘Z 连带撤掉上一步已提交的操作，重做也找不回这条链

- **来源**：ux-edit:UXE-03、RECHECK-04；bug-play:BUG-01、RECHECK-S28-33-42。类别：bug。工作量：S。
- **结论**：Esc 分支（app.html:5883）在 drawPts 非空时直接清空，不走 commitPendingDraw（8119；QA Q01 只覆盖换工具 / 完成 / 换分区）；可按钮上写的是「完成 Esc」（#wDone），点按钮会提交（23705）。⌘Z 走 undoStep（3071）→ restoreState → invalidateEditLayer（2530-2531），清掉 drawPts 并撤掉上一步。代码注释 F1 写明 Esc 本意是「取消正在画的」，但和按钮文字矛盾。research/17 和 home-v2 里没有这条记录，是新问题。
- **复现**：新建空白户型 → 画墙 → 连点 4 个点不闭合 → Esc：drawPts=0、effWalls=0 → ⌘Z：回到上一份户型。另：先画并提交 1 段墙，再连点 3 个点，⌘Z → walls 少 1、drawPts=0；⌘⇧Z 只回来旧的那段。
- **证据**：`/tmp/s29/bug-play/t8.mjs`、`t19.mjs`、`t31.mjs`；`/tmp/s29/ux-edit/t21`、`t32`；截图 `work/ux/shots/s29/bug-play/esc_chain_before.png`、`esc_chain_after.png`、`work/ux/shots/s29/ux-edit/21-cmdz-middraw.png`。
- **验证（confirmed，P1）**：`/tmp/s29/edit-verify/t1.mjs`（真实鼠标 + 真实 keyDown）：A 空白户型点 4 下（drawPts=3、walls=0）→ Esc：drawPts=0、walls=0、undoRing 仍是 1 → ⌘Z：PLAN_ID 从新空白户型回到示例 2wheky（walls=23）。B 示例户型画 1 段回车（walls 23→24）→ 再点 3 个点 → ⌘Z：walls=23、drawPts=0 → ⌘⇧Z：walls=24、链找不回。截图 `work/ux/shots/s29/edit-verify/A1-chain.png`、`A2-afterEsc.png`。空白 / 导入户型描整圈外墙时丢一整条链，还连带撤掉上一步（最坏情况跳回别的户型），保留 P1。S28-33 / S28-42 是 S28g 已知项，本轮没重测。
- **建议修法**：Esc 在墙链 drawPts≥2、多边形 ≥3 时走 commitPendingDraw()（和按钮一致）；⌘Z 在链非空时只撤最后一个点（等同 Backspace），链为空才走全局撤销；快捷键表同步。

#### S29-12 · 导入的照片底图在描完墙后永远显示（摆家具、装修、导出 PNG 里都有），不能隐藏、调淡或删除；导入后引导卡挡在底图中央

- **来源**：ux-edit:UXE-01、RECHECK-03；ux-path:RECHECK-06、UXP-04。类别：ux。工作量：M。
- **结论**：`docImported()&&DOC.baseImage` 时无条件画 opacity 0.62 的 `<image>`（app.html:4399-4403），不看 showUnderlay 和当前模式；showTrace 为真就画 `#trace`（4550-4556）。底图 ▾ 里没有隐藏 / 透明度 / 删除 / 重新标定。export2DClone（27648）只去掉 fitHide 文字，底图和 #trace 一起导出。emptyCardUI（23234-23236）不看 DOC.baseImage，导入后引导卡仍在底图中央，文案还是「或者导入一张户型图」。对导入户型点「叠原户型图对照」，setUnderlay（26711-26713）弹「导入的户型没有这张图」，和画面矛盾。
- **复现**：文件 → 导入户型图 → 标两点、填 12.19 → 导入（卡片挡在底图中央）→ 画外墙描 4 段 → 完成：摆家具里仍有扫描图 → 底图 ▾：找不到隐藏 / 删除。
- **证据**：截图 `work/ux/shots/s29/ux-edit/20f-traced-furn.png`、`20e-underlay-menu.png`、`20a-calib-clicked.png`；`work/ux/shots/s29/ux-path/45-after-img-import.png`、`44-import-calib-1280.png`；`/tmp/s29/ux-edit/t20`、`/tmp/s29/ux-path/p30`、`p31`。
- **验证（partially，P1）**：`/tmp/s29/edit-verify/t8.mjs`（合成户型图，经 DOM.setFileInputFiles 走真实导入）：导入后 image opacity=0.62、#trace 存在、#emptyCard display=flex 挡在正中、文案仍是「或者导入一张户型图照着描」（`E1-after-import.png`）；描完回摆家具，image 和 #trace 都在（`E2-furn-after-trace.png`）；底图 ▾ 只有 5 项。与原报告不符的两处：① 绿色识别线**能**关——「画墙时吸附图上的墙线」取消勾选后 #trace 消失，只是名字讲的是吸附，用户想不到；② 重新标定是 S28g 已知项（S28-23）。底图不能隐藏 / 删除、被导出、引导卡挡图、提示矛盾都确认。比例 1219 不防呆（27077 只查 d>0）属 S28-23，P2 子项。
- **建议修法**：底图 ▾ 加「显示底图」开关、透明度滑块、「删除底图…」（进撤销）；#trace 只在改户型画墙时显示；export2DClone 去掉 #trace 和底图（或跟随「显示底图」）；「叠原户型图对照」对导入户型改为切换底图显示；有底图时引导卡改「照着底图描外墙」并挪到角落（和 S28-23 的验收合并）。

### 2.3 P2（9 条）

#### S29-03 · localStorage 镜像写失败时旧副本仍留着：IndexedDB 一降级，刷新就用旧副本盖掉更新的存档；状态灯不反映异步写失败

- **来源**：data:DATA-03、DATA-04。类别：data。工作量：S。
- **结论**：src/storage/store.ts:552-566 的 set() 在 LS 写失败或超过 mirrorLimit（1.5 MB，293）时只调 `markAhead(k,false)`，不删 LS 旧值；flush 时 IDB 写失败就 markDegraded（374-377、520-523）；下次 warmPass（457-475）在 degraded 时用 LS 旧值并写回 IDB，把较新的 IDB 副本也盖掉。saveGeoImpl 的 ok 只看 STORE.set 有没有同步抛错（app.html:2888-2889），set 从不抛，flush 失败不回调 UI。
- **复现 / 证据**：`/tmp/s29/data/Q1.js`、`Q2.js`、`Q3.js`：A 两边写成 → LS 配额满、B 只进 IDB → IDB 写失败一次 → 刷新：wallColor=#aa0000（A，B 丢失），状态仍「已保存」。
- **验证（partially，P1→P2）**：按代码推演成立，没有做运行时注入复测。要同时满足 LS 镜像失败（配额满或文档 >1.5 MB）和之后 IDB 至少写失败一次，Chrome 下少见；但真触发时把旧副本回写进 IDB，不可逆。修法成本很低，和 S29-01 / 02 同一处代码，顺手做。
- **建议修法**：镜像写失败或被跳过时 `removeItem(k)`；降级回退只在 `ahead.has(k)` 时才信 LS；store 加 onFlushFail 回调 → saveStateUI(false)；vitest 覆盖三步序列。

#### S29-05 · 装修用量口径：踢脚线「跟地面 / 跟墙」按颜色拆成两行却同名；CSV 没有单位列（S28-48 仍成立）

- **来源**：bug-play:BUG-03、BUG-04；data:DATA-06、RECHECK-01。类别：data。工作量：S。
- **结论**：decoUsageLevel 按实际 hex 分行（app.html:25607），名字却用相对色 BASE_NAME（24644）。套 japan 后有两行同名「踢脚线 · 跟地面 · 6 cm」（#b28c60 63 m / #beb6aa 14.6 m）；套 cream 加强调墙后有两行「跟墙 · 10 cm」。CSV 里分不出颜色。
- **证据**：`/tmp/s29/bug-play/t42.mjs`、`t32.mjs`；`/tmp/s29/data/D1.js`、`L1.js`、`C1.js`；截图 `work/ux/shots/s29/bug-play/baseboard_dup_rows.png`。
- **验证（partially，P2）**：同名行成立（`/tmp/s29/vdata/a.js`）。公制 / 英制覆盖率差（同一面积英制约多 16%）是 materials.md:1284 本来就写的两套口径，按规格实现，**不算实现 bug**，统一口径的工作已在 S28-48 的验收里（S28f），要改得同时改 materials.md。CSV 单位列和楼层列属于已知的 S28-48，只确认仍成立。
- **建议修法**：跟随类颜色名写成「跟地面（自然橡木色）」，用 paintName / floorPreset.name 取实际颜色名。

#### RECHECK-S28-50 · 复核 S28-50（P2）：拖动成本没变（150 件中位约 28 ms）；拖墙每帧重画全部家具；labelScaleUI 让强制布局翻倍但耗时不变

- **来源**：perf:RECHECK-S28-50、PERF-02。类别：perf。工作量：M（在 S28e 内）。
- **结论**：150 件 2D 拖动中位 25–28 ms，itemSpec（app.html:1892）是 `catalogAll().find` 线性查找，每次 move 调约 2000 次；3D 俯瞰拖动时 drawFurniture 在隐藏的 SVG 上被调 89 次（共 2054 ms）；改户型拖墙走 build2Dlight → build2D（8590），drawFurniture 占 862 / 924 ms。S28d 的 labelScaleUI → fitBlockLabels（5314、3579、3600）读写交错，LayoutCount 翻倍。
- **证据**：`/tmp/s29/perf/drag2d.mjs`、`dragprof.mjs`、`walldrag.mjs`、`lvdrag.mjs`。
- **验证（partially，P2）**：`/tmp/s29/3dv/p6.mjs`（真实拖动 40 次 move，SwiftShader）：50 件中位 9.7 ms、约 700 次 catalogAll/move；150 件中位 27.8 / p95 33 ms、约 2065 次/move。LayoutCount 50 件 206 vs 关掉 labelScaleUI 后 124，150 件 247 vs 165；但耗时 9.7 vs 9.5、27.8 vs 27.4 ms，在误差内。**「S28d 让拖动变慢」不成立**，只算打磨；拖墙那一项看代码成立、没测。
- **建议修法**：并入 S28e 的 S28-50：id→spec Map（带版本号）；SVG 隐藏时只打脏标记；拖墙时复用 #furn 节点；拖动中跳过 fitBlockLabels，松手再整套跑，fitBlockLabels 内部先批量读再批量写。

#### S29-10 · fixedObstacles 不收「台面」结构块：沙发压在台面上不报红；缓存键漏了 solids / hidden，删掉台面后吊柜障碍还在

- **来源**：ux-path:UXP-01；bug-code:BUG-02；bug-play:RECHECK-S28-44。类别：bug。工作量：S。
- **结论**：fixedObstacles()（app.html:5099-5139）只收 effFixtures / kitchenPseudoRuns / effRuns / ISL / planOf('kitchen')，不收 counterSolids()（25883）；墙体障碍只认两种 fill（4978）。缓存键（5101）只有 fixtures / runs / level / PLAN_ID / kitchenLook / CEIL_H，不含 DOC.solids / DOC.hidden。
- **复现**：示例户型 → addItem KIVIK，x=32、y=28.2 → `furnWhy.get(uid)` 为 []，画面无红框。另：`DOC.kitchenLook.upper={h:70}` → 把 s1、s2 加进 hidden.solids → `fixedObstacles().length` 仍是 7。
- **证据**：`/tmp/s29/ux-path/p24.mjs`、`p4`；`/tmp/s29/bug-code/p2.js`；`/tmp/s29/bug-play/t12.mjs`；截图 `work/ux/shots/s29/ux-path/07-drag-onto-counter-1440.png`、`35-sofa-on-counter-3d.png`。
- **验证（confirmed，P1→P2）**：`/tmp/s29/edit-verify/t3.mjs`：counterSolids s1=[37.8..40]×[2..12]、s2=[24..40]×[27.8..30]；KIVIK 在 (32, 28.2) / (32, 28.0) / (32, 27.6)、旋转 90° 放 (38, 9) 都是 []；对照压马桶时 why=['inWall','onFixture']。截图 `work/ux/shots/s29/edit-verify/B2-kivik-32-28.2.png`。`/tmp/s29/edit-verify/t5.mjs`：删掉 s1、s2 后 fixedObstacles 仍 7 条，`_fixObs=null` 后变 4 条。降 P2：台面在 2D 是醒目的黑块，用户看得见；缓存过期只在少见路径上、刷新后消失；不丢数据、不影响购买数字。镜柜 z 写死（S28-44）没单独测。
- **建议修法**：把 counterSolids() 多边形按 `{z0:0, z1:2.95, counter:true}` 加进障碍（椅子、凳子豁免）；缓存键加 DOC.solids / DOC.hidden / DOC.walls / DOC.plan；t_planbuild 加「沙发压台面 → onFixture」。

#### S29-11 · 墙围合后不会自动识别房间；内置户型隔墙后 2D 标签 / 面积和装修读数对不上

- **来源**：ux-edit:UXE-02、RECHECK-01（S28-61）。类别：feature。工作量：M。
- **结论**：空白户型画 16×12 ft 外框加一道隔墙后 rooms=0，摆家具 2D 里没有房间文字，`applyScheme('nordic','all','fill',true)` 返回 rooms:0，要用房间范围工具逐间点。示例户型横向隔开客厅后，2D 标签仍是常量「客厅 610×853 cm」。
- **证据**：`/tmp/s29/ux-edit/t4`、`t25`、`t29`、`t14`；截图 `work/ux/shots/s29/ux-edit/04-blank-furn.png`、`25b-deco-norooms.png`、`29-split-living.png`、`29b-split-living-furn.png`、`14b-furn-after.png`。
- **验证（partially，P1→P2）**：`/tmp/s29/edit-verify/t6.mjs`：rooms=0 成立，但装修左栏明确写着「还没有识别出房间。在平面图上点一块被墙围起来的地方……」（`C3-deco-after-walls.png`），「房间范围」的 tooltip 也写了，能力存在，只是要逐间点。`/tmp/s29/edit-verify/t7.mjs`：下半块被认成原有的 r5「厨房」（`D2-deco-bottom.png`），不是新区域继承邻居名字。内置户型标签用常量就是已知的 S28-61，新证据没比 research/17 记的更严重，不支持升 P1。空白户型「画完墙不自动成房间」按 P2 效率问题记，归 S28g「画房间」一起做。
- **建议修法**：墙链提交 / 导入完成后，对新围合出来的面自动跑 pickRoomAt 轮廓识别，命名「房间 N」，与这次画墙同一步撤销。内置户型标签实时化（S28-61）仍延后。

#### S29-13 · IDÅSEN 升降桌的台面色和腿色装反；两个配色共用黑色款的产品链接

- **来源**：models:MODEL-IDASEN。类别：model。工作量：S。
- **结论**：app.html:1581-1582：idasen-desk-0 color #2A2A2C / color2 #4C4F52；idasen-desk-1 color #6E4B33（棕）/ color2 #4C4F52；两个 url 都是 `...idasen-desk-sit-stand-black-dark-gray-s79280998/`。MODELS['idasen-desk']（14446-14449）里 frame=C.M(C.col)、top=C.M(C.col2||C.col)，所以 -1 渲染成深灰台面配棕色钢架；-0 也反了，只是不显眼。
- **证据**：截图 `work/ux/shots/s29/models/idasen-desk-1.png`、`idasen-desk-0.png`。
- **验证（confirmed，P1→P2）**：代码无歧义。两款同价，链接打开就能看出颜色不对，真买错的可能性不大，降 P2。
- **建议修法**：台面读 col、框架读 col2，颜色值按「台面 / 框架」重填；-1 换棕色款商品号，查不到就在 note 写明链接是黑色款。走 add-catalog-item skill 的验证关卡。

#### S29-14 · Kiddie Couch 的三角靠背建在前沿，和 2D 图例前后相反

- **来源**：models:MODEL-KIDDIECOUCH。类别：model。工作量：S。
- **结论**：app.html:18518-18521 的 prof 取 px −30.5…−40.8，用 'zy' 挤出后 world z=−px，落在 +30.5…+40.8（前沿）；2D 的 playCouch 图例（4664）把深色条画在 −df/2（后面）。全目录座椅和床里只有这一件高处顶点 z 质心为正。9 个配色共用模型，全部受影响。
- **证据**：截图 `work/ux/shots/s29/models/kiddiecouch-0.png`、`orient_couches_2d_vs_3d.png`、`kiddiecouch_vs_kivik_doll.png`；实拍 `work/ref/kiddiecouch/01_main.png`。
- **验证（confirmed，P2）**：高于 80% H 的顶点 z 均值：kiddiecouch-0 +31.9 cm、对照 kivik3 −30.7 cm。只是外观前后反了，不影响尺寸和占地。
- **建议修法**：prof 的 px 取反（或 z 镜像）；t_3d 全目录加「座椅类高处顶点 z 质心 < 0」断言。

#### S29-15 · Micro Mini 滑板车的踏板和后挡泥罩是退化网格，现有的 finite 门禁抓不到

- **来源**：models:MODEL-MICROMINI、RECHECK-MODELS-DEFERRED。类别：bug。工作量：S。
- **结论**：app.html:19835 的 dk 和 19839-19840 的 fa 都 map 成 `new T.Vector3(...)`，但 C.ext（21070）读 p[0] / p[1]（对 Vector3 是 undefined），形状退化成一个点；这两组坐标也没经过 cm()。NaN 数为 0，catalog-all-finite 检测不到。research/17 延后的其余模型条目（S28-37、S28-70~78）仍成立，行号整体 +约 830。
- **证据**：截图 `work/ux/shots/s29/models/micro-mini-blue.png`、`micro-mini-blue_big.png`；实拍 `work/ref/micromini/mm1.png`；全目录退化网格扫描只命中 micro-mini 和 stall。
- **验证（confirmed，P2）**：furn3D('micro-mini-blue') 在 x −8…2 cm、|z|<6 cm（踏板区）一个顶点都没有；所有 mesh NaN=0；整件 Box3 的 x 分量读出 null（有非有限值，未深究）。「后轮悬空」没单独核实。
- **建议修法**：dk / fa 改成 `[[cm(x),cm(y)],…]`；门禁加 catalog-all-nondegenerate（在几何合并之前检查，或按区域查顶点）。

#### S29-16 · 示例户型的第一印象数据：两块台面在 2D 画成纯黑块；入户门门扇扫进台面；「厨房 488×122 cm」标的是台面条

- **来源**：ui:UI-02、ux-path:UXP-03。类别：data。工作量：S。
- **结论**：effFixed() 两块台面 fill 为 undefined，app.html:4428 原样当 polygon fill，2D 画成 (0,0,0) 纯黑，和墙同色，「台面」字对比度约 3.5:1；3D 里却是浅色台面。effDoors() 的 d4（x 23.35–25.65，y=30，向室内开）门扇扫进 s2（x 24–40，y 27.8–30）。r5「厨房」wd16 dp4，标「488 cm × 122 cm」。
- **证据**：截图 `work/ux/shots/s29/ui/1280_furn2d.png`、`1920_build_wall.png`、`1280_furn_doll.png`；`work/ux/shots/s29/ux-path/33-deco-counter-1440.png`、`51-exported-png.png`；`work/ux/shots/s29/content/sample_2d.png`、`door_counter_crop.png`。
- **验证（confirmed，P2）**：三处都复现；不挡核心任务。
- **建议修法**：2D 固定件没有 fill 时按台面材质取色（和 3D 同一色源），标签用 labelInkOn()——**只改非 calib 分支**；示例数据挪开入户门或台面起点；厨房房间去掉尺寸标注或改名「开放式厨房」。注意示例户型数据是公开入口的，不碰个人户型。

### 2.4 已知待做项复核（不单列）

| 条目 | 结论 |
|---|---|
| S28-07 搜索 | 仍成立，严重度不变（P1）。新细节：搜「沙发」时同款单椅排在前面 → 进 S28f 验收 |
| S28-10 出图 | 仍成立（P1）。新细节：导出失败走原生 alert；导出图带选中手柄；导入户型的底图和 #trace 会一起导出（S29-12）→ 进 S28f 验收 |
| S28-11 / 12 / 13 | 仍成立，严重度不变 |
| S28-17 几何泄漏 | 有新触发源（增删 / 改色家具），延后理由失效 → 提进 S28e（见 RECHECK-S28-51） |
| S28-18 / 51 / 50 | 见上面三条 RECHECK |
| S28-61 内置户型标签 | 新场景（隔墙）但不比 research/17 记的更严重，仍延后（见 S29-11） |
| S28-37、S28-70~78 模型 | 仍成立，行号 +约 830；仍延后到模型专项 |
| S28-20 POÄNG | research/17 §3.10 方案经核对仍准确，行号移到 app.html:16528 / 1624；仍在全部包完成后做 |

### 2.5 S28a–d 回退检查

- **确认的轻微回退**：labelScaleUI 进了 drawFurniture，拖动时强制布局翻倍（50 件 LayoutCount 183→363）。发现者测到 p95 9.3→12.8 ms，验证组复测耗时差在误差内，按 P2 并进 RECHECK-S28-50。
- **确认没有回退**：S28d 的首帧取景（俯瞰 / 2D；室内首帧取景见 S29-08——是 S28-06 本身没生效，不是回退）、滚轮缩放、2D 字号、对话框、toast、暗色对比度；S28b 的导出导入往返、多标签页；S28a 的整屋配色撤销 / 重做。

### 2.6 待复核

无。20 条全部有验证结论。

---

## 3. 计划与分包

### 3.1 怎么挑「本轮必须做」

- **只用验证后保留的条目**：20 条全部是 confirmed / partially，没有被撤销的，也没有待复核的。
- **P0 全部做**：S29-01。
- **P1 全部做**（10 条）：逐条对照 ADR-0006，都服务于「放哪 / 看起来怎样 / 买什么 / 别丢我的户型」，不涉及施工图、参数化或 AI。S29-06 的矮墙 / 剖切只是运行时视图开关，不进文档。
- **P2 挑 9 条全部做**，因为都满足「S 级」或「和 P0 / P1 同一处代码」：S29-03（同 S29-01 / 02 存档链）、S29-05（同 S29-04 用量代码）、RECHECK-S28-50（本来就在 S28e）、S29-10 / 13 / 14 / 15 / 16（各自 S 级）、S29-11（归入 S28g「画房间」，增量很小）。
- **S28e / S28f / S28g 原条目保留**，按复核结论增删（§3.6–§3.8）。
- **POÄNG（S28-20）不进包**，全部包完成后单独做。

### 3.2 分包总览（按执行顺序）

| 顺序 | 包 | 一句话 | 为什么排在这里 | 主要风险 |
|---|---|---|---|---|
| 1 | **S29a** | 户型不会被静默丢掉 | 唯一的 P0 + 丢数据链；个人入口的真实户型也在这条链上；都在存档 / sanitize 一段，持久化红线一次查完 | architecture §3.3 的持久化红线；sanitize 不能把合法旧档拒掉；「保留坏档」的提示条要能被个人入口正常走通 |
| 2 | **S29b** | 装修用量不再少算 / 多算 | 会误导购买的数字；S28f 的清单 / CSV 要用这里的数字，所以排在 S28f 前 | 改 materials.md 的公式；over 模式清 faces 要和 S28g 的 faces 迁移不冲突 |
| 3 | **S29c** | 一批已确认的小 bug | 都是 S 级、彼此独立；S29-08 改的 fpLookOut 是 S28e 室内首帧和 S29d 的前置；S29-09 是 S28g 画墙交互的前置 | 示例户型数据改动会让 ui-gate 的 2d 基线变；fixedObstacles 加台面后旧断言的冲突计数会变 |
| 4 | **S28e** | 3D 流畅：首次不冻、帧率够、撤销不甩相机、不泄漏 | 3D 主路径的 P1；S29d 加的描边 / 剖切材质会受光源池和 program 预编译影响，要先把 program 数管住 | 灯数是 shader define；材质快路径逐像素一致；Metal 数字不进 CI |
| 5 | **S29d** | 3D 看得清：近墙不挡、选中有反馈 | 依赖 S28e 的 program 管理和快路径（剖切只改 transform，不触发全量重建） | 新描边 / 剖切不能进 calib 和 ui-gate 黄金态以外的意外差异；剖切与 3D 点选、拍效果图的交互 |
| 6 | **S28f** | 交付物：出图 / 打印、能回答「花多少钱」的清单、已有家具、原地替换、搜得到 | 新功能，依赖 S29b 的用量口径和 S29a 的新字段校验 | 新字段进撤销、方案复制、导入导出和 validate（S29a 的「数值不夹值」教训）；不能滑向参数化家具 |
| 7 | **S28g** | 改户型基本功 + 导入底图管理 + 墙围合即成房间 | 工作量最大、离 calib 最近，放最后；S29-12 的底图管理和 S28-23 的重新标定是同一块 UI，合并做 | 连通墙改变 E22 / E24 一批断言口径；内置户型门洞分段；calib md5 |

### 3.3 S29a · 存档安全链

- **条目**：S29-01（P0）、S29-02（P1）、S29-03（P2）。
- **理由**：唯一的 P0；三条叠在一起，个人入口的真实户型可能整份丢失。先修入口（夹值），再修兜底（读不动不删、sanitize 修得动），最后修存储层的旧副本。
- **验收**：
  - **S29-01**：
    - bench：#runDepth 填 150 / −10 / 0、#runTopH 填 300 / −90 并触发 change 后，`validate(DOC)` 为空，wMsg 显示允许范围；画台面入口同样夹值。
    - input 的 max 和 schema 对齐（topH 上限 ≤ 8 ft）。
    - finish.ts RUN_RULES 有 depth / topH 的 fix 规则：vitest 喂 depth=4.92 / topH=−2.95 的存档，sanitize 后 validate 为空。
    - vitest 遍历型断言：所有带 onchange 的数值输入（墙长、墙厚、窗台、台面……）各喂一个超范围值，validate 都为空。
  - **S29-02**：
    - 构造一份 validate 不过的存档后刷新：`STORE.get(DOC_KEY)` 不为 null，或原始 JSON 存在 `planner_doc_bad:<pid>`；页面出现持久提示条，带「下载原始存档 / 丢掉坏字段后继续」两个按钮；状态灯不显示「已保存」。
    - 内置户型、自包含户型两条路径各一条 bench。
    - vitest：`tilt+hand:'pair'` 的窗、levels[1].floorMat 坏值经 sanitize 后 validate 为空。
    - P2 子项：未知材质 id（'nopeTile'）在导入时被丢弃并在导入报告里说明，不进清单。
  - **S29-03**：
    - vitest 三步序列（A 两边写成 → LS 写失败、B 只进 IDB → IDB 写失败 → 重建 store）：读回的是 B 或明确报错，绝不是 A。
    - LS 镜像被跳过（>1.5 MB）后，LS 里不再有该键的旧值。
    - flush 失败后 1 s 内状态灯变为未保存（bench 注入 IDB put 失败）。
  - **门禁**：§3.10 通用门禁；个人入口手动走一遍「刷新后户型还在」（只在本机看）。
- **风险**：持久化红线（architecture §3.3）；坏档提示条在个人入口也要能用；「丢掉坏字段后继续」必须走 sanitize + validate 双检，不能写回又一份坏档。

### 3.4 S29b · 装修用量与整屋配色口径

- **条目**：S29-04（P1）、RECHECK-S28-15（P1）、S29-05（P2，只做同名行）。
- **理由**：两条会误导购买的用量数字；S28f 的清单状态 / CSV 建立在这些行之上，所以排在 S28f 之前。RECHECK-S28-15 只做「over 模式清 faces」，S28-15 的其余子项（挪墙迁移、matUsed）仍在 S28g。
- **验收**：
  - **S29-04**：示例户型套奶油风（ceil='wall'）后，涂料行面积 = 墙面积 + 天花面积（±0.5 m²），依据写成「墙 x m² + 天花 y m²」；把一个房间 ceil 设成 '#4f604f'，decoUsage() 新增一行「天花」；ceil 为空的房间不计；CSV / 复制清单同步；materials.md 公式同步更新。
  - **RECHECK-S28-15**：over 模式先套 vintage 再套 japan 后，范围内所有房间 faces[] 无 wall / tile / wains / base 残留（空 face 被删），decoUsage() 不再出现「墨绿」；dry 预览的计数与实际一致；撤销一步回到 vintage 状态（faces 复原）。fill 模式行为不变。
  - **S29-05**：套 japan 后 decoUsage() 里没有两行同名；踢脚线行名形如「跟地面（自然橡木色）」；CSV 能区分颜色。
  - **门禁**：§3.10；t_planbuild 加上述断言。
- **风险**：改 materials.md 的公式要和 home-v2 §S27 的偏差清单对照，不要误改已接受的 5 条；over 模式清 faces 要限定在 scope 内的房间。

### 3.5 S29c · 小 bug 集

- **条目**：S29-08（P1）、S29-09（P1）、S29-10、S29-16、S29-13、S29-14、S29-15（P2）。
- **理由**：都是 S 级、根因清楚。S29-08 是一行修复，修好后 S28-06 的室内首帧取景才真正生效，也是 S28e / S29d 室内相关验收的前置；S29-09 修好画墙中的 Esc / ⌘Z，是 S28g 画墙交互（键入长度、画房间）的前置。三个模型条目走 add-catalog-item skill 的验证关卡，一并做。
- **验收**：
  - **S29-08**：t_walledit 断言示例户型 `fpLookOut(...fpHomePos())` ≠ (0,1)，并等于按包围盒对角线算出的最长方向（k=5）；`setView('fp')` 后 `three.fpYaw≠0`；「拍效果图」进入后朝向与 fpLookOut 一致。
  - **S29-09**（真实 keyDown，CDP）：空白户型点 4 个点后按 Esc → effWalls=3、undoRing+1；画多边形 ≥3 点按 Esc → 提交；链非空时 ⌘Z 只撤最后一个点、已提交的墙数不变；链为空时 ⌘Z 走全局撤销；快捷键表文案同步。
  - **S29-10**：t_planbuild：KIVIK 放 (32, 28.2) → furnWhy 含 'onFixture'；椅子 / 凳子放台面边缘不报；设吊柜后删 s1、s2 → `fixedObstacles().length` 立即变为 4（不手动清缓存）。
  - **S29-16**：`effFixed()` 的台面在 2D 的填充色不是 #000，与 3D 台面同一色源；「台面」字对比度 ≥ 4.5:1；入户门门扇不与任何结构块相交；厨房不再标「488×122」。calib md5 不变（只改非 calib 分支）。
  - **S29-13**：idasen-desk-1 的 3D 台面为棕色、框架为深灰；-0 台面为黑色；-1 的 url 换成棕色款或 note 注明。
  - **S29-14**：t_3d 全目录循环断言：座椅类（sofa / chair / couch）高处顶点 z 质心 < 0；kiddiecouch 9 个配色全部通过。
  - **S29-15**：踏板区（x −8…2 cm、|z|<6 cm）有顶点；整件 Box3 有限；新门禁 catalog-all-nondegenerate（合并前检查，bbox 不能有两维为 0）通过，同时报出 stall（如确认是同类问题一并修）。
  - **门禁**：§3.10；ui-gate 的 2d 那张因 S29-16 变化时显式重拍，写明差异包围盒。
- **风险**：S29-16 改示例户型数据会动 ui-gate 基线和一批断言里的门 / 台面坐标；S29-10 加台面障碍后，已有 bench 里贴台面放置的家具可能开始报冲突，要逐条核对。

### 3.6 S28e · 3D 性能与相机（保留原包，按复核增补）

- **条目**：RECHECK-S28-18（即 S28-18，P1）、S28-19（P1）、RECHECK-S28-51（即 S28-51，P1）、**S28-17（由延后提进来）**、RECHECK-S28-50（即 S28-50，P2）、S28-54（P2）。
- **理由**：3D 主路径的流畅度；research/17 §3.7 的原理由不变。复核新增三点：① S28-17 的几何泄漏有增删 / 改色家具这个新触发源，快路径消不掉，必须一起修；② 首次悬停整屋配色卡冻 0.9 s，原验收没覆盖；③ S28d 的 labelScaleUI 让拖动强制布局翻倍，顺手在 S28-50 里改掉。
- **验收**：research/17 §3.7 的全部验收保留，另加：
  - **配色卡悬停**：3D 开着时首次悬停整屋配色卡，阻塞 ≤ 0.3 s，新编译 program ≤ 1 个（Metal 冷缓存口径）。
  - **S28-17**：t_3d 门禁：25 件不同类型家具，在 3D 里增删 20 次、改色 20 次后，`renderer.info.memory.geometries` 不涨（±2）；共享几何打 `userData.shared` 后不被误释放（增删后再加同款，几何非空）。
  - **S28-50 增补**：拖动中不调 fitBlockLabels，松手后调一次；50 件拖动 LayoutCount 回到 ≤ 200（原来 363）。
  - **测量口径**：冷编译一律用 nonce define 或没跑过的灯数；AGENTS §11 记下「Metal 系统着色器缓存跨 user-data-dir 保留」。
  - **门禁**：§3.10；ui-gate 3d / fp / night 如有差异，必须定位到灯光或雾的改动再显式重拍。
- **风险**：research/17 §3.7 原风险全部保留；disposeOwned 反转判据可能误删共享几何（用 shared 标记 + 门禁兜住）；撤销不再切视图后，靠 setView 顺带刷新的界面要单独刷新。

### 3.7 S29d · 3D 看得清：矮墙 / 剖切、选中反馈

- **条目**：S29-06（P1）、S29-07（P1）。
- **理由**：3D 俯瞰的主用途是「看我家摆出来什么样」，近墙挡住贴墙家具和台面、选中了看不出来，直接打断 time-to-insight。排在 S28e 后：剖切要走只改 transform 的快路径（不触发全量重建），描边材质要进 S28e 的 program 管理，否则会再引入首次编译卡顿。
- **验收**：
  - **S29-06**：
    - 「场景 ▾」有「全高 / 矮墙 / 自动剖切」三档，选择存偏好，不进 DOC（`validate` 不变、导出 JSON 不含该字段）。
    - bench：示例户型 KIVIK 放 (30, 28.3)，自动剖切档下从默认机位朝沙发中心发射线，第一个命中的是 furnGroup；矮墙档下所有墙段顶点 y ≤ 90 cm + 墙基，门窗洞随之隐藏。
    - 切换档位不触发 buildStatic3D 全量重建（staticGroup 子对象 uuid 不变），阻塞 ≤ 50 ms。
    - calib md5 不变；ui-gate 黄金态默认档为「全高」，基线不变。
  - **S29-07**：
    - CDP 真实点击 3D 里的家具后，画布区前后截图差值 >30 的像素 > 0，且集中在被选家具的投影包围框内；Shift+点第二件后两件都有描边；Esc 后描边消失。
    - 2D 的 .selBox 行为不变；拍效果图 / 导出 3D 画面里不出现描边。
  - **门禁**：§3.10；新描边 / 剖切首次出现时新编译 program ≤ 2 个。
- **风险**：剖切与 3D 点选、拖家具（射线命中缩短的墙）、拍效果图（应强制全高）的交互；多层户型下层墙的剖切口径；描边在暗色主题和浅色地面上都要看得见。

### 3.8 S28f · 交付物、清单与摆家具的表达力（保留原包，按复核增补）

- **条目**：S28-10、S28-11、S28-12、S28-07（P1）；S28-13、S28-48、S28-59（P2）。原包不变。
- **理由**：research/17 §3.8 不变；依赖 S29b 的用量口径（天花行、同名行修好后再加状态 / 房间列）和 S29a 的「新字段先过 validate」原则。
- **验收**：research/17 §3.8 全部保留，另加复核细节：
  - **S28-07**：搜「沙发」时，前 5 条结果里分类为沙发的条目排在单椅之前。
  - **S28-10**：导出失败走 toast，全文不再有导出相关的 `alert(`；导出图（PNG 和打印页）里没有选中手柄、.selBox、#trace，导入户型的照片底图跟随「显示底图」开关（S29-12）。
  - **S28-48**：覆盖率统一的同时更新 materials.md（S29-05 的结论：两套口径是规格写的，改要同时改规格）；天花行（S29-04）也进 CSV。
  - **新字段**（状态 / 预算 / 房间 / 自定义尺寸）：vitest 断言每个新数值字段的输入走完 onchange 后 validate 为空（沿用 S29a 的遍历型断言）。
  - **门禁**：§3.10；E2E 新增「打印预览」「已有家具不计价」两条流程。
- **风险**：research/17 §3.8 原风险全部保留；体积（§3.11）。

### 3.9 S28g · 改户型基本功 + 导入底图管理 + 墙围合即成房间

- **条目**：S28-32、S28-33、S28-23（P1）；S28-15 余项（挪墙迁移 faces、matUsed 读单面墙）、S28-42（P2）；**新增** S29-12（P1）、S29-11（P2）。
- **理由**：research/17 §3.9 不变。S29-12 的底图显示 / 删除和 S28-23 的重新标定、引导卡文案是同一块 UI（底图 ▾ + 空状态卡），合并做；S29-11 的「墙围合自动识别房间」和 S28-33 的「画房间」共用轮廓识别。S29-09（画墙中 Esc / ⌘Z）已在 S29c 修好，是本包键入长度、画房间交互的前提。
- **验收**：research/17 §3.9 全部保留（S28-15 的「覆盖所有设置不残留」已在 S29b 做完，这里只验挪墙迁移和 matUsed），另加：
  - **S29-12**：
    - 底图 ▾ 有「显示底图」开关和透明度滑块（偏好或 DOC 可选字段，二选一后写进 validate）；有「删除底图…」，删后 `DOC.baseImage` 为空，一步撤销可恢复。
    - 离开改户型后 #trace 不画（摆家具 / 装修 DOM 里没有 #trace）。
    - export2DClone 导出的 SVG / PNG 里没有 #trace；底图跟随「显示底图」开关。
    - 导入户型点「叠原户型图对照」不再弹「没有这张图」，而是切换底图显示。
    - 有底图时空状态卡文案为「照着底图描外墙」，位置不覆盖底图中心（卡片包围盒不含画布中心点）。
  - **S29-11**：空白户型真实点击画 16×12 ft 闭合矩形加一道隔墙并完成 → `effRooms().length===2`，名字「房间 1 / 房间 2」，面积和墙位一致（±0.1 m²）；撤销一步，墙和房间一起消失；`applyScheme('nordic','all','fill',true)` 返回 rooms:2；内置户型不受影响（calib md5 不变）。
  - **门禁**：§3.10；calib md5 不变；ui-gate：工具条 / 底图菜单变了时 2d 那张显式重拍。
- **风险**：research/17 §3.9 原风险全部保留；自动识别房间不能在内置户型上生成重复房间；底图 opacity 偏好与 S28-21（地板不盖底图）的修复要一起回归。

### 3.10 每包通用门禁

沿用 research/17 §3.11：

1. **先证明 bug 存在**：先写会失败的 bench / vitest 再修（AGENTS §5.1.1）；交互类用真实 CDP 键鼠，不能只赋值或派发合成事件。
2. **构建和测试**：语法检查 → `node build.mjs` → run-bench（t_planbuild ×3、t_3d ×3、t_walledit ×2、t_pt ×3）→ vitest → E2E（公开入口和源文件；个人入口碰 WebGL 的流程超时是已知环境问题）。
3. **校准和截图**：calib md5 仍是 `1ac26921871db50ef1c055674c10e6e7`；ui-gate 8/8，需要重拍时显式重拍并写明差异包围盒；`npm run size:check`。
4. **视觉检查**：1280 / 1440 / 1920 三种宽度截图放大目检。
5. **复核**：每包至少一轮独立 QA / UX 复核；本包 P0 / P1 修完才进下一包。**新增**：复核要读输出值本身，不能只看「函数被调用了」——S29-08 说明 S28-06 的验收漏过了 fpLookOut 恒返回 (0,1)。
6. **兼容约束**：新字段一律可选，**并且有 schema 范围和 sanitize 规则**（S29-01 的教训）；旧档外观不变；新视觉元素不进 calib 视图。

### 3.11 体积估算

| 包 | 估算 |
|---|---|
| S29a | 4–8 KB（夹值、坏档提示条、sanitize 规则） |
| S29b | 2–4 KB |
| S29c | 3–6 KB |
| S28e | 5–10 KB |
| S29d | 6–12 KB（剖切、描边） |
| S28f | 30–50 KB |
| S28g | 30–45 KB（含底图管理、自动识别房间） |
| **合计** | **约 +80–135 KB** |

现状：app.html 2,107,192 B，预算 2,150,000（用了 98.0%，只剩约 43 KB）；dist/app.html 5,001,069 B，预算 5,170,000（96.7%，余约 169 KB）。**预算装不下**。按用户口径（功能和性能优先于包体预算），在 S29d 或 S28f 开工时显式上调，并在提交说明里写明理由。

---

## 4. 不做 / 延后及理由

### 4.1 放在包外、排在收尾阶段

| 条目 | 理由 |
|---|---|
| S28-20 POÄNG | 用户要求全部缺口做完后再修；research/17 §3.10 的方案经核对仍准确（行号 +约 830，现在 app.html:16528 / 1624）。**本轮会做**，只是不进包 |

### 4.2 包内延后的子项

| 条目 | 本轮做 | 延后的子项 | 理由 |
|---|---|---|---|
| S29-02 | 保留坏档、提示条、tilt+pair 与楼层 floorMat 规则 | 房间名限长 | 只来自手改文件，危害小 |
| S29-05 | 同名行改名 | 覆盖率统一 | 已在 S28-48（S28f）里，要同时改 materials.md |
| S29-06 | 三档墙高 | 「显示家具」勾选 | 可选；先看剖切做完后的需要 |
| S29-08 | 修判据 | 进室内时站到选中家具前方、朝向它；2D 提示条「双击地面 = 站在这里看」 | 是功能增量，不是 bug |
| S29-10 | 台面障碍、缓存键 | 镜柜 z 区间改用 mz + mirrorDims（S28-44） | S28-44 仍延后，场景很窄 |
| S29-11 | 墙围合自动识别房间 | 内置户型 2D 标签实时化（S28-61） | 牵涉 calib 分支，新证据不比 research/17 更严重 |

### 4.3 因 20 条上限丢掉或降为附注的 P2（下一轮可取）

| 主题 | 内容 | 视角 |
|---|---|---|
| 空状态 | 空白户型凭空出现一块地板；装修页没有空状态；初始视野太小 | ux-path / ui |
| 取景 | 窄窗 / 手机首帧按 0 宽画布取景；窗口缩放后 3D 不重新取景 | ui / a11y |
| a11y | 键盘放不进家具（S28-38 余项）；欢迎卡不是对话框；toast 的 live region 晚创建 | a11y |
| i18n | 中文字面量增长到 2,256 条（E11 仍是 todo） | a11y |
| 2D 标签 | 2D 家具名只取第一个词 | ui |
| 摆家具 | 窗帘不进清单；家具不能镜像；多选不能对齐 | feature |
| 模型 | TRONES 只建了一台；Hide & Seek、巴士游乐组合形体不对；灯具 2D 图例；S28-77 偏色范围变大 | models |

### 4.4 仍延后（沿用 research/17 §4.2，复核没有新证据）

research/17 §4.2 的 27 条中，除 S28-17（提进 S28e）外其余 26 条维持延后，包括 S28-14 目录偏科、S28-24 使用空间、S28-27 IDB 不可用、S28-35 DXF 拼图、S28-37 / 70~78 模型、S28-43 / 44 / 45、S28-55 / 56 / 57、S28-58 i18n、S28-61、S28-62、S28-63（被 S29-07 部分覆盖：家具选中反馈本轮做；统一选中色规格仍延后）、S28-80、S28-82。

### 4.5 仍是 todo（不在本轮）

E11 i18n、E12 PWA、S8 ML 识别（v2+）。

### 4.6 不做（调性，沿用）

- research/15 §4、research/16 §4、research/17 §4.5 的全部内容：品牌色号、SKU、照片贴图、用户上传材质、AI 配色、铺贴排版与损耗精算、施工图级细节、参数化家具、AI 自动布置、把响应式改版当默认。
- **S29-06 的剖切**只是查看用的视图开关，不做剖面图、不出施工立面。

### 4.7 已接受、不重报

见 §1.5。

---

## 5. 本次审计没覆盖到的

- **运行时注入未复测**：S29-03 的三步序列由验证组按代码推演，没有做运行时注入复现；S29-02 的 V1 / V2 / B1 由发现者实测、验证组只核对了代码。
- **未独立复测的读数**：RECHECK-S28-18 的配色卡悬停 0.9 s、删目录灯具重编 program；RECHECK-S28-51 的「150 件 52 ms」「40 次 buildStatic3D」；RECHECK-S28-50 的拖墙成本；S29-15 的「后轮悬空」；S29-10 的镜柜 z 区间。
- **个人入口**：数据链（S29-01~03）只在公开入口复现；个人入口走的是同一份 loadDoc，推断同样受影响，没有在个人入口上实际触发（避免动真实户型）。
- **真机输入**：触控板、触屏仍只用 CDP 合成事件。
- **浏览器**：WebKit、Firefox 本轮没测。
- **读屏实测**：没开 VoiceOver。
- **多层**：S29-04 / RECHECK-S28-15 只在单层示例户型上测；多层下天花计入和 over 模式清 faces 的范围要在实现时补测。
- **S28e / S28f / S28g 的新功能本身**：还不存在，无从审计；各包完成后按 §3.10 第 5 条复核。
- **长时间会话、光追画质、导入的多样性、安全（innerHTML 全量遍历）**：沿用 research/17 §5 的未覆盖项，本轮没有推进。

---

## 附录 · 条目总表（验证后）

| key | 标题（简） | 类别 | 汇总时 | 验证结论 | 验证后 | 包 |
|---|---|---|---|---|---|---|
| S29-01 | 台面深 / 高不夹值 → 存档被删 | bug | P0 | confirmed | **P0** | S29a |
| S29-02 | 读不动静默删档；sanitize / validate 不一致 | data | P1 | partially | P1 | S29a |
| S29-03 | LS 旧副本回写 IDB | data | P1 | partially | P2 | S29a |
| S29-04 | 天花不进涂料用量 | data | P1 | confirmed | P1 | S29b |
| RECHECK-S28-15 | 换方案残留强调墙 | bug | P1 | confirmed | P1 | S29b |
| S29-05 | 踢脚线同名行 | data | P2 | partially | P2 | S29b |
| S29-08 | fpLookOut 恒朝 +z | bug | P1 | confirmed | P1 | S29c |
| S29-09 | 画墙中 Esc 丢链、⌘Z 连撤 | bug | P1 | confirmed | P1 | S29c |
| S29-10 | 台面不算障碍；缓存键 | bug | P1 | confirmed | P2 | S29c |
| S29-16 | 示例户型黑台面 / 门扇 / 厨房标注 | data | P2 | confirmed | P2 | S29c |
| S29-13 | IDÅSEN 颜色装反 | model | P1 | confirmed | P2 | S29c |
| S29-14 | Kiddie Couch 靠背前后反 | model | P2 | confirmed | P2 | S29c |
| S29-15 | Micro Mini 退化网格 | bug | P2 | confirmed | P2 | S29c |
| RECHECK-S28-18 | 首次进 3D 冻 9.5 s；配色卡悬停 | perf | P1 | confirmed | P1 | S28e |
| RECHECK-S28-51 | 撤销甩相机；全量重建；泄漏（含 S28-17） | perf | P1 | confirmed | P1 | S28e |
| RECHECK-S28-50 | 拖动成本；labelScaleUI | perf | P2 | partially | P2 | S28e |
| S29-06 | 俯瞰无矮墙 / 剖切 | feature | P1 | confirmed | P1 | S29d |
| S29-07 | 3D 选中无反馈 | ux | P1 | confirmed | P1 | S29d |
| S29-12 | 底图不能隐藏 / 删除、被导出、引导卡挡图 | ux | P1 | partially | P1 | S28g |
| S29-11 | 墙围合不自动成房间 | feature | P1 | partially | P2 | S28g |
