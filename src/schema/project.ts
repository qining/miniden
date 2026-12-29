/* =====================================================================
   src/schema/project.ts — Project 文档（schema v1，ADR-0005）

   把「内置户型」从常量硬编码 + 索引覆盖（USERGEO）重构成 id 寻址的
   JSON 文档。设计文档：docs/design/floorplan-input-and-eng-audit.md §3.2。

   关键决策（与 design §3.2 草图的差异，均已记入该文档）：
   - 链缺口（原 'g' 窗段 / 'd' 门洞段）**不是** wall 实体，而是独立的
     window / door 实体：v1 里窗段与门段和墙段一一平铺（每个原数组
     位置由 chainIndex 冻结），S2「选墙放窗」时才把父墙合并、窗/门改
     用 wallId+pos 定位。这样迁移保持逐字节无损（docToLegacy 能精确
     复原渲染层消费的旧线格式）。
   - door 带自己的 leaf span（geom），内置门与门洞段端点略有出入
     （入户门 0.2px 内缩）时必须各自保留：leaf = geom，链缺口 = gapGeom。
   - solids 取代 design 的 columns（柱是 solids.column=true）；
     fixtures（卫浴洁具）与 rooms 也入文档。
   - 单位：存储一律 ft；units 是显示偏好。

   纯模块：禁 import three / document（R7）。
   ===================================================================== */

import type { Geom, Pt, Seg } from './primitives';
import {
  FLOOR_LAYS,
  RUN_FACES,
  RUN_HOODS,
  RUN_MOD_TO,
  RUN_OVENS,
  checkRoomFinishS27,
  finishIssues,
  finishSchemaProps,
  sanitizeDoc,
} from './finish';

export type WallKind = 'wall' | 'thin' | 'opening' | 'passage'; // opening=门洞(t:'d')，passage=开口(t:'o')，thin=细线(t:'i')
/** 窗的开启方式。S22b 加：hung 提拉（北美单 / 双提拉，上下两扇）· tilt 内开内倒（中国 / 欧洲常见，单扇） */
export type WindowStyle = 'fixed' | 'slide' | 'casement' | 'awning' | 'hung' | 'tilt';
export const WINDOW_STYLES: WindowStyle[] = ['fixed', 'slide', 'casement', 'awning', 'hung', 'tilt'];
/** S22b：平开 / 内开内倒的开启侧（站在室内看：l = 铰链在左、r = 铰链在右；pair = 对开，只有平开有；缺省 = 平开对开、内开内倒左） */
export type WindowHand = 'l' | 'r' | 'pair';
export const WINDOW_HANDS: WindowHand[] = ['l', 'r', 'pair'];
export type DoorKind = 'swing' | 'double' | 'slide' | 'bifold' | 'garage';
/** S26d：vanity = 洗手台（台柜 + 洗手盆合成一件，form / wcm / mount / cab 可选）；counter / basin 是旧式分开放的两件，照读照画 */
export type FixtureType = 'counter' | 'basin' | 'toilet' | 'tub' | 'shower' | 'mirror' | 'vanity';
export const FIXTURE_TYPES: FixtureType[] = ['counter', 'basin', 'toilet', 'tub', 'shower', 'mirror', 'vanity'];
export type EntitySrc = 'builtin' | 'user';

export interface Wall {
  id: string;
  kind: WallKind;
  geom: Geom; // seg / arc（墙是一维链）
  thick?: number; // ft；缺省 = 渲染层默认（墙 6.5px / 细线 3.5px / 窗 3.5px，按 S 换算）
  src?: EntitySrc;
  chainIndex?: number; // 原 WALLS 数组下标（迁移无损用；用户实体缺省）
  userIndex?: number; // 原 USERGEO 数组下标（用户实体；投影 _i 用）
  wdPx?: number; // 原 wd（图纸 px，人录值如 3/3.5/6.5/8）：无损回投影用；S3 渲染层重做后移除
}

export interface Window {
  id: string;
  geom: Geom; // 精确跨度（原 'g' 段端点）——投影/量尺寸用
  wallId?: string | null; // 所属父墙（v1: 相邻共线墙段；S2: 合并后的长墙）
  pos: number; // 0..1，沿父墙（v1 恒 0.5；S2 起为真语义）
  width: number; // ft
  sill: number; // ft（窗台高；fullHeight = 0）
  head: number; // ft（过梁顶高；fullHeight = 层高）
  style: WindowStyle; // fixed/slide/casement/awning/hung/tilt（落地不走 style，用 fullHeight）
  /** S22b：推拉窗几扇（缺省 2） */
  panes?: 2 | 3 | 4;
  /** S22b：平开 / 内开内倒的开启侧（见 WindowHand） */
  hand?: WindowHand;
  /** S22b：磨砂玻璃（卫生间常用；缺省 = 透明） */
  frost?: boolean;
  fullHeight?: boolean; // 落地（sill=0 / head=层高）；legacy 的 fc 标志
  frame: string; // 框色
  glass: number; // 玻璃不透明度 0..1
  steel?: boolean; // 钢梁带（西北斜墙，legacy 标记）
  src?: EntitySrc;
  chainIndex?: number;
  userIndex?: number;
  thick?: number; // ft（物理厚度；wdPx/sc 换算）
  wdPx?: number; // 原 wd（图纸 px）：无损回投影用
  /** S21：窗帘（缺省 = 没有）；side = 挂在窗的哪一侧（相对 geom 的左法线：+1 / -1），缺省 = 应用按室内侧推断 */
  curtain?: Curtain;
}

/** S21 窗帘款式：drape 落地帘（两侧收拢的双幅）· sheer 纱帘（整幅半透）· drapeSheer 落地帘 + 纱帘 · roller 卷帘（盖住上半截玻璃） */
/** S26e：+ blindWood 木百叶 · blindAlu 铝百叶 · roman 罗马帘 */
export type CurtainStyle = 'drape' | 'sheer' | 'drapeSheer' | 'roller' | 'blindWood' | 'blindAlu' | 'roman';
export const CURTAIN_STYLES: CurtainStyle[] = [
  'drape',
  'sheer',
  'drapeSheer',
  'roller',
  'blindWood',
  'blindAlu',
  'roman',
];
export interface Curtain {
  style: CurtainStyle;
  color: string; // #hex
  side?: 1 | -1;
  solo?: boolean; // true = 不和旁边的窗共用一副帘（缺省：同墙相邻、款式颜色一样的自动并成一副）
}

export interface Door {
  id: string;
  geom: Geom; // leaf span（原 DR 端点）
  gapGeom?: Geom; // 链缺口（原 'd' 段端点）；无洞门（bifold 挂在实心块上）缺省
  wallId?: string | null;
  pos: number; // 0..1（v1 恒 0.5）
  width: number; // ft（= gap 或 leaf 长度，S2 起为真语义）
  kind: DoorKind;
  hinge?: 0 | 1;
  side?: 1 | -1;
  dark?: boolean; // 深木色（入户门）
  shut?: boolean; // 3D 里关着（平开 / 双开；缺省 = 开着 45°）
  h?: number; // 门扇高 ft（5–12；缺省 6.7 = 6'8"）；洞口上沿 = h + 0.1
  /** S28-41 (b)：「加门」在实墙上开出来的那截门洞（walls[] 里的 id）；删门时门洞还是原样就一起封上。缺省 = 旧档 / 门洞不是它开的 */
  hole?: string;
  src?: EntitySrc;
  chainIndex?: number;
  userIndex?: number;
}

export interface Solid {
  id: string;
  name?: string;
  geom: Geom; // v1: poly；圆形柱 = fullCircle arc（S3 起）
  fill: string;
  noCal?: boolean;
  column?: boolean;
  ovWrapped?: boolean; // 迁移兼容：legacy effFixed 把 ovP 覆盖的 poly 存成 {poly:pts} 对象（非数组）；
  // 文档 geom 恒为真多边形，此标记仅让 docToLegacy 复刻旧行为。S3 渲染层重做后移除
  src?: EntitySrc;
  chainIndex?: number; // 原 FIXED 数组下标
  userIndex?: number; // 原 USERGEO.polys 下标
}

/* S28-03：分区线 —— 开放空间（客厅 + 厨房一整块、中间没有墙）里画的一条线，只在「识别房间范围」时当边界：
   不进 docToLegacy 投影（墙线 / 碰撞 / 3D 都不用它），校准视图不画。纯增量可选字段。 */
export interface Divider {
  id: string;
  geom: Seg; // ft（只收直线段）
  src?: 'user';
}

export interface Room {
  id: string;
  label: string;
  pos: Pt;
  wd?: number; // ft
  dp?: number; // ft
  d?: string; // #calib 专用原始字符串（必须保留，校准字节不变）
  rot?: number;
  small?: boolean;
  chainIndex?: number; // 原 LABELS 数组下标
  /** S16：房间轮廓（ft，「房间」工具点一下自动识别出来的）；缺省 = 只有名字的标签 */
  poly?: Pt[];
  /** S16：这个房间的地板（预设 id + 铺贴方向，度） */
  floor?: RoomFloor;
  /** S16：用户在「房间」工具里新建的（内置 / 导入的房间缺省） */
  src?: 'user';
  /** S21：墙面颜色（#hex；只影响 3D：这个房间围合的墙面刷这个色）；缺省 = 原来的白墙 */
  wallColor?: string;
  /** S27b：踢脚线；缺省 = 没有（旧档外观不变） */
  base?: RoomBase;
  /** S27b：天花颜色：#hex 或 'wall'（跟墙色走）；缺省 = 原来的白天花 */
  ceil?: string;
  /** 挑空：这块没有楼板、下一层对应位置没有天花（只在二层及以上生效）；rail = 临空边的栏杆款式（缺省竖条） */
  void?: boolean;
  /** 拆墙合并过的户型自带房间：gone = 并进了隔壁（没有范围时不画名字），kept = 留下的那间（写实际面积，不写原来的名义宽深）；缺省 = 没合并过 */
  merged?: 'kept' | 'gone';
  rail?: 'bars' | 'glass' | 'none';
  /** S27b：墙裙（护墙板），与墙砖二选一 */
  wains?: Wainscot;
}

/** S27b 踢脚线：c = 'wall' | 'white' | 'door' | 'black' | 'floor' | 'wains' | #hex；h = 高（cm）；st = 样式 */
export interface RoomBase {
  c: string;
  h: number;
  st?: 'flat' | 'profile';
}

/** S27b 墙裙：st = 平板方框 / 竖条 V 缝 / 竖条压条；h = 高（cm）；c = 颜色 */
export interface Wainscot {
  st: 'panel' | 'bead' | 'batten';
  h: number;
  c: string;
}

/* S28-25：装修字段的常量与校验搬到 finish.ts（validate / sanitize / projectSchema 读同一张表），这里原样转出 */
export { BASE_KEYS, WAINS_STYLES, FLOOR_LAYS, checkRoomFinishS27 } from './finish';

export interface RoomFloor {
  mat: string;
  angle?: number;
  /** S27b（S09 改口径）：铺法 s = 直铺、b2 = 1/2 错缝、b3 = 1/3 错缝；缺省 = 预设自带的铺法 */
  lay?: (typeof FLOOR_LAYS)[number];
}

export interface Fixture {
  id: string;
  t: FixtureType;
  x1: number;
  y1: number;
  x2: number;
  y2: number; // ft（包围盒，rot=0 时即轴对齐矩形）
  dir?: string; // 马桶朝向
  fa?: string; // 镜面/浴缸朝向
  open?: string; // 淋浴开口方向
  rot?: number; // 度：绕占地中心旋转（0/缺省 = 轴对齐；S6 洁具工具用）
  src?: 'user'; // 用户放置的洁具（内置 = 缺省/chainIndex 存在）；S6 删除权限用
  chainIndex?: number;
}

/* tall = 高柜（储物 / 食品柜）· oven = 高柜里嵌烤箱 / 微波炉 · fridgeIn = 嵌入式冰箱 —— 三样落地到顶、把台面断开；
   hood = 抽油烟机（挂在台面上方，让吊柜让位）。哪些是高的、怎么画在 app.html（RUN_TALL / runTallTop / upperPieces） */
export type RunModule = 'sink' | 'cooktop' | 'fridge' | 'dishwasher' | 'open' | 'tall' | 'oven' | 'fridgeIn' | 'hood';
const RUN_MODULES: RunModule[] = [
  'sink',
  'cooktop',
  'fridge',
  'dishwasher',
  'open',
  'tall',
  'oven',
  'fridgeIn',
  'hood',
];
export interface RunModuleEnt {
  at: number; // 沿 path 的距离（ft）
  type: RunModule;
  w?: number; // ft
  to?: 'upper' | 'ceil'; // tall / oven / fridgeIn / 带短吊柜的 fridge：顶到吊柜顶（缺省）/ 到天花
  oven?: 'single' | 'double' | 'micro' | 'combo'; // type=oven（缺省 single）；combo = 上微波炉下烤箱
  face?: 'steel' | 'panel'; // type=fridgeIn（缺省 steel）；panel = 与柜门同一种面板
  hood?: 'chimney' | 'under' | 'micro'; // type=hood（缺省 chimney）
  over?: boolean; // type=fridge：冰箱上方装一段短吊柜
}

/* S12：台面/柜体 run（厨房台面、浴室柜、中岛）——用户自己画的一条沿墙折线。
   以前厨房柜体是 AI 从图纸读出来后硬编码的，用户改不了。现在它是文档实体：
   path = 柜体前沿折线（靠墙那一侧），柜体向户型内侧伸出 depth；
   topH = 台面高（厨房 base 80+3cm、中岛 90cm、浴室柜 74cm），h = 柜体高（缺省 = topH）。
   纯增量可选字段：不进 docToLegacy 投影（投影键集冻结），消费端走 effRuns()。 */
export interface Run {
  id: string;
  path: Pt[]; // ft（≥2 点，靠墙侧前沿）
  depth: number; // ft（柜体深度，从 path 向户型内侧）
  topH: number; // ft（台面高）
  h?: number; // ft（柜体高；缺省 = topH）
  side?: 1 | -1; // 柜体在 path 前进方向的哪一侧（法线 = (-dy, dx) × side）；缺省 = 应用按贴着的墙 / 地板轮廓推断
  modules?: RunModuleEnt[];
  fall?: 'a' | 'b' | 'both'; // 瀑布边：台面从这一头（a = path 起点、b = 终点）一直垂到地
  src?: EntitySrc;
  userIndex?: number;
}

/* S14：电源插座 —— 挂在墙面 / 台面挡水墙 / 台柜上的点状实体（用户放置，无内置）。
   位置的事实来源是「相对宿主」：host/hostId + at（沿宿主的距离，ft）+ side（哪一面）+ dh（离宿主台面的高）。
   (x, y, rot, h) 是由宿主派生出来的缓存（安装面上的那一点 / 面板正面朝向 0=+x 90=+y / 中心离地高），
   宿主找不到时（导入的文档宿主 id 对不上）就用缓存，插座留在原地。
   这样拖台柜、改台面高、整图重标定时插座自己跟着走（不用每条路径各写一遍跟随）。
   side：墙 = ±1（哪一面墙皮）；台面 = 0 挡水墙 / 1 柜体正面（中岛）；台柜 = 0..3（局部 -y/+x/+y/-x 边）。
   纯增量可选字段：不进 docToLegacy 投影。 */
/* S15：点位家族（用户 2026-10-22：同轴 / 网线口；洗衣机烘干机上下水、通风管道口、油烟机管道口）。
   类型表是 schema 的数据：校验（能装在哪 / 最多几联）与界面（名称 / 缺省高度 / 面板尺寸 / 算不算被挡住）读同一份。 */
export type OutletKind =
  | 'std'
  | 'usb'
  | 'gfci'
  | 'w240'
  | 'switch'
  | 'coax'
  | 'lan'
  | 'supply'
  | 'drain'
  | 'floorDrain'
  | 'gas'
  | 'supplyVent'
  | 'returnVent'
  | 'dryerVent'
  | 'hood'
  | 'exhaust';
/** wall = 墙皮（at/side/h）· run = 台面（at/side/dh）· fx = 台柜（at/side/dh）· floor / ceiling = 平面坐标（x/y/rot 是事实来源） */
export type OutletHost = 'wall' | 'run' | 'fx' | 'floor' | 'ceiling';
const OUTLET_HOSTS: OutletHost[] = ['wall', 'run', 'fx', 'floor', 'ceiling'];
export type PointCat = 'power' | 'data' | 'water' | 'gas' | 'air';
export interface PointKindDef {
  name: string;
  cat: PointCat;
  /** 允许的安装面；第一个是「自动」模式在房间中间点下时的落点优先级参考 */
  hosts: OutletHost[];
  /** 装在墙上时的缺省离地高（cm）；地面 = 0、天花 = 层高，不读这个数 */
  h: number;
  /** 面板 / 管口尺寸（cm，宽 × 高；圆形 = 直径 × 直径） */
  plate: [number, number];
  round?: boolean;
  /** 最多几联（缺省 1） */
  gang?: number;
  /** 被不使用它的家具盖住时要不要高亮（上下水 / 燃气 / 排风口前面站着家电是正确的摆法，不算） */
  blocks: boolean;
}
export const POINT_KINDS: Record<OutletKind, PointKindDef> = {
  std: {
    name: '普通插座',
    cat: 'power',
    hosts: ['wall', 'run', 'fx'],
    h: 30,
    plate: [7, 11.5],
    gang: 3,
    blocks: true,
  },
  usb: {
    name: 'USB 插座',
    cat: 'power',
    hosts: ['wall', 'run', 'fx'],
    h: 30,
    plate: [7, 11.5],
    gang: 3,
    blocks: true,
  },
  gfci: {
    name: '防水插座（GFCI）',
    cat: 'power',
    hosts: ['wall', 'run', 'fx'],
    h: 30,
    plate: [7, 11.5],
    gang: 3,
    blocks: true,
  },
  w240: {
    name: '240V 大功率插座',
    cat: 'power',
    hosts: ['wall'],
    h: 76,
    plate: [10, 12],
    blocks: true,
  },
  switch: {
    name: '开关',
    cat: 'power',
    hosts: ['wall'],
    h: 120,
    plate: [7, 11.5],
    gang: 3,
    blocks: true,
  },
  coax: {
    name: '同轴（有线电视）',
    cat: 'data',
    hosts: ['wall', 'run'],
    h: 30,
    plate: [7, 11.5],
    gang: 2,
    blocks: true,
  },
  lan: {
    name: '网线口（RJ45）',
    cat: 'data',
    hosts: ['wall', 'run'],
    h: 30,
    plate: [7, 11.5],
    gang: 2,
    blocks: true,
  },
  supply: {
    name: '上水（冷热水阀）',
    cat: 'water',
    hosts: ['wall'],
    h: 110,
    plate: [20, 15],
    blocks: false,
  },
  drain: {
    name: '下水（排水口）',
    cat: 'water',
    hosts: ['wall'],
    h: 95,
    plate: [5, 5],
    round: true,
    blocks: false,
  },
  floorDrain: {
    name: '地漏',
    cat: 'water',
    hosts: ['floor'],
    h: 0,
    plate: [10, 10],
    blocks: false,
  },
  gas: {
    name: '燃气口',
    cat: 'gas',
    hosts: ['wall'],
    h: 30,
    plate: [8, 8],
    blocks: false,
  },
  supplyVent: {
    name: '送风口',
    cat: 'air',
    hosts: ['floor', 'wall', 'ceiling'],
    h: 30,
    plate: [25, 10],
    blocks: true,
  },
  returnVent: {
    name: '回风口',
    cat: 'air',
    hosts: ['wall', 'floor', 'ceiling'],
    h: 30,
    plate: [50, 30],
    blocks: true,
  },
  dryerVent: {
    name: '烘干机排风口',
    cat: 'air',
    hosts: ['wall'],
    h: 40,
    plate: [10, 10],
    round: true,
    blocks: false,
  },
  hood: {
    name: '油烟机排风口',
    cat: 'air',
    hosts: ['wall', 'ceiling'],
    h: 210,
    plate: [15, 15],
    round: true,
    blocks: false,
  },
  exhaust: {
    name: '排风扇',
    cat: 'air',
    hosts: ['ceiling', 'wall'],
    h: 200,
    plate: [25, 25],
    blocks: false,
  },
};
export const OUTLET_KINDS = Object.keys(POINT_KINDS) as OutletKind[];
export const OUTLET_MAX_H = 12; // ft：比任何天花都高就是笔误（ceilingH 缺省 8.8ft）
export interface Outlet {
  id: string;
  x: number;
  y: number; // ft
  rot: number; // 度：面板正面朝向
  h: number; // ft：面板中心离地高
  kind: OutletKind;
  n?: number; // 联数 1..3（缺省 1）
  host?: OutletHost;
  hostId?: string;
  at?: number; // ft：沿宿主（墙段 / 台面 path / 台柜那条边）的距离
  side?: number; // 见上
  dh?: number; // ft：台面 / 台柜宿主时离台面的高（h = 台面高 + dh）
  src?: 'user';
}

/* S17（ADR-0007）：楼梯 —— 属于它起步的那一层，升到上一层。中心线 2–4 个点（直跑 / L 形 / U 形），宽 w（ft）；
   踏步数缺省按层间高差 / 17.5cm 取整（steps 给了就用它）。 */
export interface Stair {
  id: string;
  path: Pt[];
  w: number;
  steps?: number;
  src?: 'user';
  rail?: 'bars' | 'glass' | 'none'; // 临空侧与楼梯口的栏杆（缺省竖条）
}

/* S17（ADR-0007）：楼层。当前层的内容在文档顶层；其余层的内容在各自的 levels[i] 里（LEVEL_KEYS 这些键）。 */
export const LEVEL_KEYS = [
  'walls',
  'windows',
  'doors',
  'solids',
  'rooms',
  'fixtures',
  'runs',
  'outlets',
  'stairs',
  'dividers',
  'floorOutline',
  'baseImage',
  'patio',
  'hidden',
  'ceilingH',
  'floorMat',
] as const;
export type LevelKey = (typeof LEVEL_KEYS)[number];
export interface Level {
  id: string;
  name: string;
  /** ft：这一层地面相对地面层（标高 0）的高度 */
  elev: number;
  /** ft：这一层地面下的楼板厚（缺省 1ft） */
  slab?: number;
  walls?: Wall[];
  windows?: Window[];
  doors?: Door[];
  solids?: Solid[];
  rooms?: Room[];
  fixtures?: Fixture[];
  runs?: Run[];
  outlets?: Outlet[];
  stairs?: Stair[];
  dividers?: Divider[];
  floorOutline?: Pt[];
  baseImage?: BaseImage;
  patio?: { geom: Geom } | null;
  hidden?: ProjectDoc['hidden'];
  ceilingH?: number;
  floorMat?: string;
}

export interface EnvState {
  preset: string; // 环境预设（R3：seattle-city / …）
  mode: 'day' | 'night';
  /** 住在几楼（1–ENV_FLOOR_MAX 的整数）：窗外景按这一层的眼高投影。不写 = 自动（旧档的画面一个像素不变；多层户型贴着地面） */
  floor?: number;
}
export const ENV_FLOOR_MAX = 60;

/* S7：用户底图（扫描件/照片/扫描 PDF 页）——描摹通道的参考层。
   data = JPEG dataURL（降采样 ≤2048px、体积 ≤2MB，localStorage 可容）；
   mPerPx = 标定后的米/像素（两点标定或手动）；(ox,oy) = 图像左上角的文档坐标（ft，y 下）；
   rot = 顺时针 90° 步进（手机照片常见横拍）。
   纯增补可选字段：旧文档无此字段 = 无底图，不 bump DOC_DATA_VERSION（
   导入户型文档不能因版本 bump 被丢弃重迁移）。 */
export interface BaseImage {
  data: string; // data:image/jpeg;base64,…
  w: number; // 解码后像素宽
  h: number;
  mPerPx: number; // 米/像素（>0）
  ox: number; // ft
  oy: number; // ft
  rot?: 0 | 90 | 180 | 270; // 默认 0
  opacity?: number; // S28g：显示时的不透明度 0.05–1（缺省 0.62；底图 ▾ 的透明度滑块）
  fade?: number; // 描完图以后（有墙、不在改户型里）的不透明度 0.05–1；没有 = 一直按 opacity（旧文档）。新导入的底图写 0.2
}

/* S11b：户型专属构件 / 参考的快照（纯增量可选字段，不进 docToLegacy 投影）。
   这些是「只有某一份户型才有」的东西：标题、参考照片、校准底图、落地窗带、
   阳台补板、中岛轮廓与标注、厨房构件。以前它们只存在于 plan JSON（= 内置户型的种子），
   所以导出/导入的文档拿到别的机器上会丢。现在它们随文档走，消费端一律走 planOf()。 */
export interface KitchenPart {
  m: 'cab' | 'top' | 'steel' | 'chrome' | 'seam' | 'black'; // 材质档
  box?: [number, number, number]; // ft（BoxGeometry 尺寸）
  cyl?: [number, number]; // ft（半径, 高）
  seg?: number; // 圆柱细分（缺省 10，与原硬编码一致）
  p: [number, number, number]; // ft（mesh position = 中心）
  rz?: 90; // 绕 z 转 90°（横放的杆）
  sh?: boolean; // castShadow
  rc?: boolean; // receiveShadow
}

export interface PlanExtras {
  roomSummary?: string;
  refPhoto?: string; // 只能带路径：浏览器无法把本地文件读进 JSON
  calib?: { img: string; w: number; h: number }; // w/h 是图纸 px（不是文件分辨率）
  windowBand?: number[][]; // 图纸 px 折线
  patioPatch?: number[][]; // 图纸 px 三角形
  islLabel?: { p: number[]; w: number; d: number; calib: string };
  isl?: { a: number[]; b: number[]; e: number[]; cp2: number[]; d: number[] }; // 图纸 px
  kitchen?: KitchenPart[];
  inner?: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    wd?: number;
  }>; // 图纸 px（内部示意墙：投影范围外的特例，不经 effWalls）
}

/** 存下来的室内机位（只在文档顶层；规则与洗法在 finish.ts 的 VIEWS_RULE） */
export interface SavedView {
  id: string;
  name: string;
  x: number; // ft
  y: number;
  yaw: number; // 度：0 = 朝 +y（平面图往下），90 = 朝 +x
  pitch: number; // 度：往上为正
  fov: number; // 度（竖直视野）
  lv?: string; // 站在哪一层；没有楼层的户型不写
  night?: true; // 夜里存的
}

export interface ProjectDoc {
  schema: 1;
  name: string;
  units: 'ft' | 'cm'; // 显示单位（存储恒为 ft）
  ceilingH: number; // ft（酷家乐「生成后必设」）
  northRotation: number; // 度（酷家乐「生成后校验」）
  sc?: number; // 图纸 px/ft（仅迁移自 legacy 底图的户型有；导入户型无）
  dataV?: number; // 内置数据版本（常量集变动时 bump；载入时不符 → 丢弃用户文档重新迁移）
  walls: Wall[];
  windows: Window[];
  doors: Door[];
  solids: Solid[];
  patio: { geom: Geom } | null;
  rooms: Room[];
  fixtures: Fixture[];
  runs?: Run[]; // S12：台面/柜体 run（纯增量可选字段，不进投影）
  outlets?: Outlet[]; // S14：电源插座（纯增量可选字段，不进投影）
  floorMat?: string; // S16：整层的缺省地板（预设 id；缺省 = 应用自己的默认木地板）
  /** S26：户型自带的厨房（plan.kitchen + 中岛）的外观：柜门颜色 / 台面材质（缺省 = 原样） */
  kitchenLook?: { door?: string; top?: string };
  stairs?: Stair[]; // S17：当前层的楼梯（纯增量可选字段，不进投影）
  dividers?: Divider[]; // S28-03：当前层的分区线（纯增量可选字段，不进投影）
  levels?: Level[]; // S17（ADR-0007）：楼层表；缺 = 单层（与以前逐字节一致）
  level?: string; // S17：当前层 id（它的内容就是文档顶层这些数组）
  env: EnvState;
  views?: SavedView[]; // 存下来的室内机位（纯增量可选字段；不写 = 没存）
  baseImage?: BaseImage; // S7：用户底图（可选）
  floorOutline?: Pt[][]; // S11：地板轮廓（ft 多边形，导出/导入往返用）。纯增量可选字段，不进 docToLegacy 投影
  plan?: PlanExtras; // S11b：户型专属构件/参考快照（同上，不进投影）
  hidden: {
    walls: string[];
    windows: string[];
    doors: string[];
    solids: string[];
  };
}

/* ---------------------------------------------------------------------
   id 生成
   ------------------------------------------------------------------- */

const ID_PREFIX: Record<string, string> = {
  wall: 'w',
  window: 'n',
  door: 'd',
  solid: 's',
  room: 'r',
  fixture: 'f',
  run: 'rn',
  outlet: 'ol',
  stair: 'st',
  divider: 'z',
};

/** 下一个未占用的稳定 id（w01, w02, …）。 */
export function nextId(
  doc: Pick<
    ProjectDoc,
    'walls' | 'windows' | 'doors' | 'solids' | 'rooms' | 'fixtures' | 'runs' | 'outlets' | 'stairs' | 'dividers'
  >,
  kind: keyof typeof ID_PREFIX
): string {
  const p = ID_PREFIX[kind];
  const list =
    (kind === 'wall'
      ? doc.walls
      : kind === 'window'
        ? doc.windows
        : kind === 'door'
          ? doc.doors
          : kind === 'solid'
            ? doc.solids
            : kind === 'room'
              ? doc.rooms
              : kind === 'fixture'
                ? doc.fixtures
                : kind === 'outlet'
                  ? doc.outlets
                  : kind === 'stair'
                    ? doc.stairs
                    : kind === 'divider'
                      ? doc.dividers
                      : doc.runs) ?? [];
  let n = list.length + 1;
  const used = new Set(list.map((e) => e.id));
  /* 墙 ↔ 窗互转在两个数组之间搬实体、保留 id（换成窗的那段墙还叫「w…」）：这两类的 id 要一起避开，
     否则换走的正好是编号最大的那段墙时，下一段新墙拿到同一个 id，两个实体按 id 互相遮挡（E19 轮㊷） */
  if (kind === 'wall') for (const e of doc.windows ?? []) used.add(e.id);
  if (kind === 'window') for (const e of doc.walls ?? []) used.add(e.id);
  while (used.has(`${p}${String(n).padStart(2, '0')}`)) n++;
  return `${p}${String(n).padStart(2, '0')}`;
}

/** 全新空白文档（新户型的起点；S5/S6 导入也从这个壳开始填）。 */
export function blankDoc(name = '未命名户型'): ProjectDoc {
  return {
    schema: 1,
    name,
    units: 'cm',
    ceilingH: 8.8,
    northRotation: 0,
    walls: [],
    windows: [],
    doors: [],
    solids: [],
    patio: null,
    rooms: [],
    fixtures: [],
    runs: [],
    env: { preset: 'seattle-city', mode: 'day' },
    hidden: { walls: [], windows: [], doors: [], solids: [] },
  };
}

/* ---------------------------------------------------------------------
   validate —— 载入时跑（ADR-0005）。返回错误列表，空 = 有效。
   ------------------------------------------------------------------- */

export type ValidationError = { path: string; message: string };

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function isStr(v: unknown): v is string {
  return typeof v === 'string';
}

export function validate(doc: unknown): ValidationError[] {
  const errs: ValidationError[] = [];
  const fail = (path: string, message: string) => errs.push({ path, message });
  if (typeof doc !== 'object' || doc === null) return (fail('doc', '不是对象'), errs);
  const d = doc as Record<string, unknown>;

  if (d.schema !== 1) fail('schema', `必须是 1，实际 ${String(d.schema)}`);
  if (!isStr(d.name)) fail('name', '必须是字符串');
  if (d.units !== 'ft' && d.units !== 'cm') fail('units', '必须是 ft|cm');
  if (!isNum(d.ceilingH) || d.ceilingH <= 0) fail('ceilingH', '必须是正数（ft）');
  if (!isNum(d.northRotation)) fail('northRotation', '必须是数（度）');

  const checkEntities = (arr: unknown, path: string, ids: string[]) => {
    if (!Array.isArray(arr)) {
      fail(path, '必须是数组');
      return;
    }
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i] as Record<string, unknown>;
      if (typeof e !== 'object' || e === null) {
        fail(`${path}[${i}]`, '不是对象');
        continue;
      }
      if (!isStr(e.id) || !e.id) {
        fail(`${path}[${i}].id`, 'id 必须是非空字符串');
        continue;
      }
      if (ids.includes(e.id)) fail(`${path}[${i}].id`, `重复 id ${e.id}`);
      ids.push(e.id);
      if (e.geom && typeof e.geom !== 'object') fail(`${path}[${i}].geom`, 'geom 必须是原语对象');
    }
  };

  const wallIds: string[] = [];
  checkEntities(d.walls, 'walls', wallIds);
  checkEntities(d.windows, 'windows', []);
  checkEntities(d.doors, 'doors', []);
  checkEntities(d.solids, 'solids', []);
  checkEntities(d.rooms, 'rooms', []);
  checkEntities(d.fixtures, 'fixtures', []);
  // S16：房间轮廓 + 地板（纯增量可选字段）。地板预设名只验「是一段短文本」：
  // 预设表在应用里（带程序化贴图），认不出的名字由消费端退回缺省地板并如实提示
  const matOk = (v: unknown) => isStr(v) && v.length >= 1 && v.length <= 40;
  const hexOk = (v: unknown) => isStr(v) && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);
  if (Array.isArray(d.rooms)) {
    (d.rooms as Array<Record<string, unknown>>).forEach((e, i) => {
      if (typeof e !== 'object' || e === null) return;
      if (e.poly !== undefined) {
        const p = e.poly;
        if (!Array.isArray(p) || p.length < 3) fail(`rooms[${i}].poly`, 'poly 必须是 ≥3 个 [x, y]（ft）');
        else
          p.forEach((q, j) => {
            if (!Array.isArray(q) || q.length !== 2 || !isNum(q[0]) || !isNum(q[1]))
              fail(`rooms[${i}].poly[${j}]`, '必须是 [x, y]（ft）');
          });
      }
      if (e.floor !== undefined) {
        const f = e.floor as Record<string, unknown> | null;
        if (typeof f !== 'object' || f === null) fail(`rooms[${i}].floor`, 'floor 必须是 {mat, angle?}');
        else {
          if (!matOk(f.mat)) fail(`rooms[${i}].floor.mat`, '地板预设名必须是 1–40 字符的文本');
          if (f.angle !== undefined && !isNum(f.angle)) fail(`rooms[${i}].floor.angle`, '铺贴方向必须是数（度）');
          if (f.lay !== undefined && !(FLOOR_LAYS as readonly unknown[]).includes(f.lay))
            fail(`rooms[${i}].floor.lay`, '铺法必须是 s / b2 / b3');
        }
      }
      if (e.wallColor !== undefined && !hexOk(e.wallColor)) fail(`rooms[${i}].wallColor`, '墙色必须是 #rgb / #rrggbb');
      checkRoomFinishS27(e, `rooms[${i}]`, fail, hexOk);
    });
  }
  if (d.floorMat !== undefined && !matOk(d.floorMat)) fail('floorMat', '整层地板预设名必须是 1–40 字符的文本');
  if (d.runs !== undefined) checkEntities(d.runs, 'runs', []); // S12：纯增量可选字段，旧文档无此字段 = 无 run

  // 台面/柜体 run（S12）：前沿折线 + 深度 + 台面高
  if (Array.isArray(d.runs)) {
    (d.runs as Array<Record<string, unknown>>).forEach((e, i) => {
      const p = e.path;
      if (!Array.isArray(p) || p.length < 2) fail(`runs[${i}].path`, 'path 必须是 ≥2 个 [x, y]（ft）');
      else
        p.forEach((q, j) => {
          if (!Array.isArray(q) || q.length !== 2 || !isNum(q[0]) || !isNum(q[1]))
            fail(`runs[${i}].path[${j}]`, '必须是 [x, y]（ft）');
        });
      for (const k of ['depth', 'topH', 'h']) {
        if (e[k] !== undefined && (!isNum(e[k]) || (e[k] as number) <= 0))
          fail(`runs[${i}].${k}`, `${k} 必须是正数（ft）`);
      }
      if (e.depth !== undefined && (e.depth as number) > 4)
        fail(`runs[${i}].depth`, `depth 超过合理柜体深度（${e.depth} ft）`);
      if (e.topH !== undefined && (e.topH as number) > 8)
        fail(`runs[${i}].topH`, `topH 超过合理台面高（${e.topH} ft）`);
      if (e.modules !== undefined) {
        if (!Array.isArray(e.modules)) {
          fail(`runs[${i}].modules`, '必须是数组');
          return;
        }
        (e.modules as Array<Record<string, unknown>>).forEach((m, j) => {
          if (typeof m !== 'object' || m === null) {
            fail(`runs[${i}].modules[${j}]`, '不是对象');
            return;
          }
          if (!isNum(m.at) || (m.at as number) < 0)
            fail(`runs[${i}].modules[${j}].at`, 'at 必须是 ≥0 的数（沿 path 的 ft）');
          if (RUN_MODULES.indexOf(m.type as RunModule) < 0)
            fail(`runs[${i}].modules[${j}].type`, `type 非法: ${String(m.type)}`);
          if (m.w !== undefined && (!isNum(m.w) || (m.w as number) <= 0))
            fail(`runs[${i}].modules[${j}].w`, 'w 必须是正数（ft）');
        });
      }
    });
  }

  // 电源插座（S14）：消费端按 kind / host 分支，未知值会渲成隐形件 → 在入口拒
  if (d.outlets !== undefined) checkEntities(d.outlets, 'outlets', []);
  if (Array.isArray(d.outlets)) {
    (d.outlets as Array<Record<string, unknown>>).forEach((e, i) => {
      if (typeof e !== 'object' || e === null) return;
      for (const k of ['x', 'y', 'rot']) if (!isNum(e[k])) fail(`outlets[${i}].${k}`, `${k} 必须是数`);
      // 地面安装面的点位 h = 0；其余安装面的面板不能埋进地里
      const onFloor = e.host === 'floor';
      if (!isNum(e.h) || (e.h as number) < 0 || (!onFloor && (e.h as number) <= 0) || (e.h as number) > OUTLET_MAX_H)
        fail(`outlets[${i}].h`, `h 必须是 ${onFloor ? '[0' : '(0'}, ${OUTLET_MAX_H}] ft 的离地高度`);
      const def = OUTLET_KINDS.indexOf(e.kind as OutletKind) >= 0 ? POINT_KINDS[e.kind as OutletKind] : null;
      if (!def) fail(`outlets[${i}].kind`, `非法点位类型: ${String(e.kind)}`);
      const gang = def ? (def.gang ?? 1) : 3;
      if (e.n !== undefined && (!Number.isInteger(e.n) || (e.n as number) < 1 || (e.n as number) > gang))
        fail(`outlets[${i}].n`, `联数必须是 1–${gang} 的整数`);
      if (e.host !== undefined && OUTLET_HOSTS.indexOf(e.host as OutletHost) < 0)
        fail(`outlets[${i}].host`, `非法安装面: ${String(e.host)}`);
      else if (e.host !== undefined && def && def.hosts.indexOf(e.host as OutletHost) < 0)
        fail(`outlets[${i}].host`, `${def.name}不能装在${String(e.host)}上（可装：${def.hosts.join(' / ')}）`);
      if (e.hostId !== undefined && !isStr(e.hostId)) fail(`outlets[${i}].hostId`, 'hostId 必须是字符串');
      if (e.at !== undefined && (!isNum(e.at) || (e.at as number) < 0))
        fail(`outlets[${i}].at`, 'at 必须是 ≥0 的数（ft）');
      if (e.side !== undefined && (!Number.isInteger(e.side) || (e.side as number) < -1 || (e.side as number) > 3))
        fail(`outlets[${i}].side`, 'side 必须是 -1..3 的整数');
      if (e.dh !== undefined && (!isNum(e.dh) || Math.abs(e.dh as number) > OUTLET_MAX_H))
        fail(`outlets[${i}].dh`, `dh 必须是 |dh| ≤ ${OUTLET_MAX_H} 的数（ft）`);
    });
  }

  // 洁具字段（矩形四角 + 旋转）
  if (Array.isArray(d.fixtures)) {
    (d.fixtures as Array<Record<string, unknown>>).forEach((e, i) => {
      // t 必须合法：消费端（2D drawFixtures / 3D 洁具建模）按 t 分支，未知 t 渲成隐形件
      if (FIXTURE_TYPES.indexOf(e.t as FixtureType) < 0) fail(`fixtures[${i}].t`, `非法洁具类型: ${String(e.t)}`);
      for (const k of ['x1', 'y1', 'x2', 'y2']) {
        if (e[k] !== undefined && !isNum(e[k])) fail(`fixtures[${i}].${k}`, `${k} 必须是数（ft）`);
      }
      if (e.rot !== undefined && !isNum(e.rot)) fail(`fixtures[${i}].rot`, 'rot 必须是数（度）');
    });
  }

  // 引用完整性
  for (const [k, arr] of [
    ['windows', d.windows],
    ['doors', d.doors],
  ] as const) {
    if (!Array.isArray(arr)) continue;
    arr.forEach((e, i) => {
      const w = e as Record<string, unknown>;
      if (w.wallId != null && !isStr(w.wallId)) fail(`${k}[${i}].wallId`, 'wallId 必须是 id 字符串');
      if (w.wallId && !wallIds.includes(w.wallId as string))
        fail(`${k}[${i}].wallId`, `引用不存在的墙 ${String(w.wallId)}`);
      if (!isNum(w.pos) || w.pos < 0 || w.pos > 1) fail(`${k}[${i}].pos`, 'pos 必须在 0..1');
      if (!isNum(w.width) || w.width <= 0) fail(`${k}[${i}].width`, 'width 必须是正数');
      if (k === 'windows') {
        if (!isNum(w.sill) || w.sill < 0) fail(`windows[${i}].sill`, 'sill 必须 ≥0');
        if (!isNum(w.head) || w.head < 0) fail(`windows[${i}].head`, 'head 必须 ≥0');
        if (isNum(w.sill) && isNum(w.head) && w.sill >= w.head) fail(`windows[${i}]`, 'sill 必须 < head');
        const st = w.style;
        if (!WINDOW_STYLES.includes(st as WindowStyle)) fail(`windows[${i}].style`, `style 非法: ${String(st)}`);
        if (w.panes !== undefined && w.panes !== 2 && w.panes !== 3 && w.panes !== 4)
          fail(`windows[${i}].panes`, '推拉窗扇数只能是 2 / 3 / 4');
        if (w.hand !== undefined && !WINDOW_HANDS.includes(w.hand as WindowHand))
          fail(`windows[${i}].hand`, `开启侧非法: ${String(w.hand)}（l / r / pair）`);
        if (w.hand === 'pair' && st === 'tilt') fail(`windows[${i}].hand`, '内开内倒是单扇，没有对开');
        if (w.frost !== undefined && typeof w.frost !== 'boolean')
          fail(`windows[${i}].frost`, 'frost 必须是 true / false');
        if (w.glass != null && (!isNum(w.glass) || (w.glass as number) < 0 || (w.glass as number) > 1))
          fail(`windows[${i}].glass`, 'glass 必须在 0..1');
        if (w.curtain !== undefined) {
          const c = w.curtain as Record<string, unknown> | null;
          if (typeof c !== 'object' || c === null)
            fail(`windows[${i}].curtain`, 'curtain 必须是 {style, color, side?}');
          else {
            if (!CURTAIN_STYLES.includes(c.style as CurtainStyle))
              fail(`windows[${i}].curtain.style`, `窗帘款式非法: ${String(c.style)}`);
            if (!isStr(c.color) || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c.color))
              fail(`windows[${i}].curtain.color`, '窗帘颜色必须是 #rgb / #rrggbb');
            if (c.side !== undefined && c.side !== 1 && c.side !== -1)
              fail(`windows[${i}].curtain.side`, 'side 必须是 1 或 -1');
          }
        }
      } else {
        const dk = w.kind;
        if (dk !== 'swing' && dk !== 'double' && dk !== 'slide' && dk !== 'bifold' && dk !== 'garage')
          fail(`doors[${i}].kind`, `kind 非法: ${String(dk)}`);
      }
    });
  }

  if (d.patio != null) {
    const p = d.patio as Record<string, unknown>;
    if (typeof p.geom !== 'object' || p.geom === null) fail('patio.geom', 'geom 必须是原语对象');
  }

  const env = d.env as Record<string, unknown> | undefined;
  if (typeof env !== 'object' || env === null) fail('env', 'env 必须是对象');
  else {
    if (!isStr(env.preset)) fail('env.preset', '必须是字符串');
    if (env.mode !== 'day' && env.mode !== 'night') fail('env.mode', '必须是 day|night');
    if (
      env.floor !== undefined &&
      !(Number.isInteger(env.floor) && (env.floor as number) >= 1 && (env.floor as number) <= ENV_FLOOR_MAX)
    )
      fail('env.floor', `住在几楼必须是 1–${ENV_FLOOR_MAX} 的整数`);
  }

  // S7：用户底图（可选）
  if (d.baseImage != null) {
    const bi = d.baseImage as Record<string, unknown>;
    if (typeof bi !== 'object' || bi === null) fail('baseImage', '必须是对象');
    else {
      if (typeof bi.data !== 'string' || bi.data.length < 22) fail('baseImage.data', '必须是 dataURL 字符串');
      if (!isNum(bi.w) || (bi.w as number) < 8) fail('baseImage.w', '必须是 ≥8 的像素宽');
      if (!isNum(bi.h) || (bi.h as number) < 8) fail('baseImage.h', '必须是 ≥8 的像素高');
      if (!isNum(bi.mPerPx) || (bi.mPerPx as number) <= 0) fail('baseImage.mPerPx', '必须是正数（米/像素）');
      if (!isNum(bi.ox)) fail('baseImage.ox', '必须是数（ft）');
      if (!isNum(bi.oy)) fail('baseImage.oy', '必须是数（ft）');
      if (bi.rot !== undefined && bi.rot !== 0 && bi.rot !== 90 && bi.rot !== 180 && bi.rot !== 270)
        fail('baseImage.rot', '必须是 0|90|180|270');
      if (
        bi.opacity !== undefined &&
        (!isNum(bi.opacity) || (bi.opacity as number) < 0.05 || (bi.opacity as number) > 1)
      )
        fail('baseImage.opacity', '必须是 0.05–1 的数（S28g 底图透明度）');
      if (bi.fade !== undefined && (!isNum(bi.fade) || (bi.fade as number) < 0.05 || (bi.fade as number) > 1))
        fail('baseImage.fade', '必须是 0.05–1 的数（描完图以后的底图透明度）');
    }
  }

  // S11：地板轮廓（可选，纯增量字段 —— docToLegacy 不投影它）
  if (d.floorOutline !== undefined) {
    if (!Array.isArray(d.floorOutline)) fail('floorOutline', '必须是点数组');
    else {
      if (d.floorOutline.length < 3) fail('floorOutline', '至少 3 个点');
      d.floorOutline.forEach((p, i) => {
        if (!Array.isArray(p) || p.length !== 2 || !isNum(p[0]) || !isNum(p[1]))
          fail(`floorOutline[${i}]`, '必须是 [x, y]（ft）');
      });
    }
  }

  // S11b：户型专属构件快照（可选，纯增量字段 —— docToLegacy 不投影它）
  if (d.plan !== undefined) {
    if (typeof d.plan !== 'object' || d.plan === null || Array.isArray(d.plan)) fail('plan', '必须是对象');
    else {
      const pl = d.plan as Record<string, unknown>;
      for (const k of ['roomSummary', 'refPhoto'])
        if (pl[k] !== undefined && !isStr(pl[k])) fail(`plan.${k}`, '必须是字符串');
      if (pl.calib !== undefined) {
        const c = pl.calib as Record<string, unknown>;
        if (typeof c !== 'object' || c === null) fail('plan.calib', '必须是对象');
        else {
          if (!isStr(c.img)) fail('plan.calib.img', '必须是字符串（图纸底图路径）');
          if (!isNum(c.w) || (c.w as number) <= 0) fail('plan.calib.w', '必须是正数（图纸 px）');
          if (!isNum(c.h) || (c.h as number) <= 0) fail('plan.calib.h', '必须是正数（图纸 px）');
        }
      }
      const pt = (v: unknown, path: string) => {
        if (!Array.isArray(v) || v.length !== 2 || v.some((q) => !isNum(q))) fail(path, '必须是 [x, y]（图纸 px）');
      };
      const pts = (v: unknown, path: string, n?: number) => {
        if (!Array.isArray(v)) {
          fail(path, '必须是点数组');
          return;
        }
        v.forEach((p, i) => {
          if (!Array.isArray(p) || (n && p.length !== n) || p.some((q) => !isNum(q)))
            fail(`${path}[${i}]`, n ? `必须是 [${Array(n).fill('x').join(', ')}]（图纸 px）` : '必须是数字点');
        });
      };
      if (pl.windowBand !== undefined) pts(pl.windowBand, 'plan.windowBand', 2);
      if (pl.patioPatch !== undefined) pts(pl.patioPatch, 'plan.patioPatch', 2);
      if (pl.islLabel !== undefined) {
        const L = pl.islLabel as Record<string, unknown>;
        if (typeof L !== 'object' || L === null) fail('plan.islLabel', '必须是对象');
        else {
          pt(L.p, 'plan.islLabel.p');
          if (!isNum(L.w)) fail('plan.islLabel.w', '必须是数');
          if (!isNum(L.d)) fail('plan.islLabel.d', '必须是数');
          if (!isStr(L.calib)) fail('plan.islLabel.calib', '必须是字符串');
        }
      }
      if (pl.isl !== undefined) {
        const I = pl.isl as Record<string, unknown>;
        if (typeof I !== 'object' || I === null) fail('plan.isl', '必须是对象');
        else for (const k of ['a', 'b', 'e', 'cp2', 'd']) pt(I[k], `plan.isl.${k}`);
      }
      if (pl.inner !== undefined) {
        if (!Array.isArray(pl.inner)) fail('plan.inner', '必须是数组');
        else
          pl.inner.forEach((s, i) => {
            const sg = s as Record<string, unknown>;
            if (typeof sg !== 'object' || sg === null) {
              fail(`plan.inner[${i}]`, '不是对象');
              return;
            }
            for (const k of ['x1', 'y1', 'x2', 'y2'])
              if (!isNum(sg[k])) fail(`plan.inner[${i}].${k}`, '必须是数（图纸 px）');
            if (sg.wd !== undefined && !isNum(sg.wd)) fail(`plan.inner[${i}].wd`, '必须是数');
          });
      }
      if (pl.kitchen !== undefined) {
        if (!Array.isArray(pl.kitchen)) fail('plan.kitchen', '必须是数组');
        else
          pl.kitchen.forEach((e, i) => {
            const kp = e as Record<string, unknown>;
            if (typeof kp !== 'object' || kp === null) {
              fail(`plan.kitchen[${i}]`, '不是对象');
              return;
            }
            if (['cab', 'top', 'steel', 'chrome', 'seam', 'black'].indexOf(kp.m as string) < 0)
              fail(`plan.kitchen[${i}].m`, `材质档非法: ${String(kp.m)}`);
            if (!kp.box && !kp.cyl) fail(`plan.kitchen[${i}]`, '必须有 box 或 cyl');
            if (kp.box && !(Array.isArray(kp.box) && kp.box.length === 3 && kp.box.every((q) => isNum(q))))
              fail(`plan.kitchen[${i}].box`, '必须是 [w, h, d]（ft）');
            if (kp.cyl && !(Array.isArray(kp.cyl) && kp.cyl.length === 2 && kp.cyl.every((q) => isNum(q))))
              fail(`plan.kitchen[${i}].cyl`, '必须是 [r, len]（ft）');
            if (kp.seg !== undefined && (!isNum(kp.seg) || (kp.seg as number) < 3))
              fail(`plan.kitchen[${i}].seg`, '必须是 ≥3 的细分');
            if (!(Array.isArray(kp.p) && kp.p.length === 3 && kp.p.every((q) => isNum(q))))
              fail(`plan.kitchen[${i}].p`, '必须是 [x, y, z]（ft）');
          });
      }
    }
  }

  const hidden = d.hidden as Record<string, unknown> | undefined;
  if (typeof hidden !== 'object' || hidden === null) fail('hidden', 'hidden 必须是对象');
  else {
    for (const k of ['walls', 'windows', 'doors', 'solids']) {
      if (!Array.isArray(hidden[k]) || !hidden[k].every(isStr)) fail(`hidden.${k}`, '必须是 id 字符串数组');
    }
  }
  // S17：楼梯（中心线 2–4 点 = 直跑 / L / U；宽 1–10ft；踏步数可选）
  if (d.stairs !== undefined) checkEntities(d.stairs, 'stairs', []);
  if (Array.isArray(d.stairs)) {
    (d.stairs as Array<Record<string, unknown>>).forEach((e, i) => {
      if (typeof e !== 'object' || e === null) return;
      const p = e.path;
      if (!Array.isArray(p) || p.length < 2 || p.length > 4)
        fail(`stairs[${i}].path`, '中心线必须是 2–4 个 [x, y]（ft）');
      else
        p.forEach((q, j) => {
          if (!Array.isArray(q) || q.length !== 2 || !isNum(q[0]) || !isNum(q[1]))
            fail(`stairs[${i}].path[${j}]`, '必须是 [x, y]（ft）');
        });
      if (!isNum(e.w) || (e.w as number) < 1 || (e.w as number) > 10) fail(`stairs[${i}].w`, '楼梯宽必须在 1–10ft');
      if (e.steps !== undefined && (!Number.isInteger(e.steps) || (e.steps as number) < 2 || (e.steps as number) > 40))
        fail(`stairs[${i}].steps`, '踏步数必须是 2–40 的整数');
    });
  }

  // S28-03：分区线（纯增量可选字段）。只收直线段、坐标是有限数：坏线段在识别房间时会让栅格泛洪漏掉 / 卡住
  if (d.dividers !== undefined) checkEntities(d.dividers, 'dividers', []);
  if (Array.isArray(d.dividers)) {
    (d.dividers as Array<Record<string, unknown>>).forEach((e, i) => {
      if (typeof e !== 'object' || e === null) return;
      const g = e.geom as Record<string, unknown> | undefined;
      if (!g || typeof g !== 'object' || g.t !== 'seg' || !['x1', 'y1', 'x2', 'y2'].every((k) => isNum(g[k])))
        fail(`dividers[${i}].geom`, '分区线必须是直线段 {t:"seg", x1, y1, x2, y2}（ft，有限数）');
      if (e.src !== undefined && e.src !== 'user') fail(`dividers[${i}].src`, 'src 只能是 "user"');
    });
  }

  // S17（ADR-0007）：楼层。当前层的内容在顶层（已经按上面的规则校验过）；其余层逐层用同一套规则校验
  if (d.levels !== undefined) {
    if (!Array.isArray(d.levels) || !d.levels.length) fail('levels', 'levels 必须是非空数组');
    else {
      const ids: string[] = [];
      (d.levels as Array<Record<string, unknown>>).forEach((lv, i) => {
        if (typeof lv !== 'object' || lv === null) {
          fail(`levels[${i}]`, '不是对象');
          return;
        }
        if (!isStr(lv.id) || !lv.id) fail(`levels[${i}].id`, 'id 必须是非空字符串');
        else if (ids.includes(lv.id)) fail(`levels[${i}].id`, `重复的楼层 id ${lv.id}`);
        else ids.push(lv.id);
        if (!isStr(lv.name) || lv.name.length > 40) fail(`levels[${i}].name`, '楼层名必须是 ≤40 字符的文本');
        if (!isNum(lv.elev)) fail(`levels[${i}].elev`, 'elev 必须是数（ft）');
        if (lv.slab !== undefined && (!isNum(lv.slab) || (lv.slab as number) < 0 || (lv.slab as number) > 5))
          fail(`levels[${i}].slab`, '楼板厚必须在 0–5ft');
        if (lv.id === d.level) {
          if (LEVEL_KEYS.some((k) => k in lv)) fail(`levels[${i}]`, '当前层的内容应该在文档顶层，外壳里不许再放内容');
          return;
        }
        const synth: Record<string, unknown> = { ...d };
        delete synth.levels;
        delete synth.level;
        for (const k of LEVEL_KEYS) delete synth[k];
        Object.assign(synth, {
          walls: [],
          windows: [],
          doors: [],
          solids: [],
          rooms: [],
          fixtures: [],
          patio: null,
          hidden: { walls: [], windows: [], doors: [], solids: [] },
          ceilingH: d.ceilingH,
        });
        for (const k of LEVEL_KEYS) if (lv[k] !== undefined) synth[k] = lv[k];
        for (const e of validate(synth)) fail(`levels[${i}].${e.path}`, e.message);
      });
      if (!isStr(d.level) || !ids.includes(d.level)) fail('level', '当前层必须是 levels 里的某一层');
    }
  } else if (d.level !== undefined) fail('level', '没有 levels 却给了 level');

  // S28-25：S26 / S27 的装修与外观字段（faces / 墙纸 / 墙砖 / 五金 / 门板 / 窗格 / 洁具形式 / 台面 / 吊柜 / 户型自带厨房）。
  // 与 sanitizeDoc 同一张表：导入闸门与 loadDoc 先洗、再判断，所以这些坏值只会让 validate 报、不会让整份存档被拒
  for (const e of finishIssues(d)) fail(e.path, e.message);

  return errs;
}

/** 门 / 窗的 wallId 指向已经不在 walls 里的墙 → 置空；返回改了几处。
 *  wallId 只有导入管线会写（DXF / PDF 的门窗指向相邻的墙段）；编辑层删墙、墙整段换成窗、删窗时并墙都会把墙移出 walls 数组，
 *  留下的悬空引用会让 validate 判整份文档坏掉 → loadDoc 刷新后不采用这份存档（S22a #91）。
 *  wallId 只是「它挨着哪段墙」的提示，置空不丢几何。逐层处理（ADR-0007：其余层的内容在 levels[i]，当前层在顶层）。 */
export function dropDanglingWallRefs(doc: unknown): number {
  if (typeof doc !== 'object' || doc === null) return 0;
  let n = 0;
  const fix = (c: Record<string, unknown>) => {
    const walls = Array.isArray(c.walls) ? (c.walls as unknown[]) : [];
    const ids = new Set(walls.map((w) => (w && typeof w === 'object' ? (w as Record<string, unknown>).id : undefined)));
    for (const k of ['windows', 'doors'] as const) {
      const arr = c[k];
      if (!Array.isArray(arr)) continue;
      for (const e of arr as unknown[]) {
        if (!e || typeof e !== 'object') continue;
        const r = e as Record<string, unknown>;
        if (typeof r.wallId === 'string' && r.wallId && !ids.has(r.wallId)) {
          r.wallId = null;
          n++;
        }
      }
    }
  };
  const d = doc as Record<string, unknown>;
  fix(d);
  if (Array.isArray(d.levels))
    for (const lv of d.levels as unknown[])
      if (lv && typeof lv === 'object' && LEVEL_KEYS.some((k) => k in (lv as Record<string, unknown>)))
        fix(lv as Record<string, unknown>);
  return n;
}

/** S29-02：「丢掉坏字段后继续」。存档读不动（sanitize 修不掉、validate 又拒收）时，用户可以选择去掉坏的那几处接着用。
 *  口径：按 validate 指出的路径一处一处去掉，每次只动一处，而且这一步必须让 validate 的错误数变少才留下（否则撤回、换下一种）：
 *    ① 只删那个字段（可选字段坏了 → 构件还在）；
 *    ② 删它所在的那个构件（数组里的一项；从最里层往外，别的楼层里的墙只删那段墙，不删整层）；
 *    ③ 顶层那一键换回空白文档的缺省值（walls 不是数组 → []、env 坏了 → 缺省环境），空白文档里没有这一键就删掉。
 *  所以不会越删越多，也不会写回又一份坏档：返回 ok=true 时 validate(doc) 必然为空。就地修改 doc。 */
export function repairDoc(doc: unknown): { ok: boolean; dropped: string[] } {
  const dropped: string[] = [];
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return { ok: false, dropped };
  const d = doc as Record<string, unknown>;
  const defaults = blankDoc() as unknown as Record<string, unknown>;
  const clean = () => {
    dropDanglingWallRefs(d);
    for (const e of sanitizeDoc(d)) dropped.push(e.path);
  };
  const toks = (path: string): Array<string | number> =>
    path
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .filter((t) => t !== '')
      .map((t) => (/^\d+$/.test(t) ? +t : t));
  /* 删掉 toks 指的那一处：数组里的一项 splice，对象的键 delete；只有一段 = 顶层键 → 缺省值 */
  const drop = (ts: Array<string | number>): boolean => {
    let cur: unknown = d;
    for (let i = 0; i < ts.length - 1; i++) {
      if (typeof cur !== 'object' || cur === null) return false;
      cur = (cur as Record<string | number, unknown>)[ts[i]];
    }
    const last = ts[ts.length - 1];
    if (typeof cur !== 'object' || cur === null) return false;
    if (Array.isArray(cur)) {
      if (typeof last !== 'number' || last >= cur.length) return false;
      cur.splice(last, 1);
      return true;
    }
    const o = cur as Record<string, unknown>;
    if (ts.length === 1 && typeof last === 'string' && last in defaults) {
      o[last] = JSON.parse(JSON.stringify(defaults[last]));
      return true;
    }
    if (!(String(last) in o)) return false;
    delete o[String(last)];
    return true;
  };
  clean();
  for (let guard = 0; guard < 400; guard++) {
    const errs = validate(d);
    if (!errs.length) return { ok: true, dropped };
    const ts = toks(errs[0].path);
    if (!ts.length || ts[0] === 'doc') return { ok: false, dropped };
    /* 候选：整条路径 → 每个以数组下标结尾的前缀（由里往外）→ 顶层键 */
    const cands: Array<Array<string | number>> = [ts];
    for (let i = ts.length - 1; i >= 1; i--) if (typeof ts[i] === 'number') cands.push(ts.slice(0, i + 1));
    if (ts.length > 1) cands.push(ts.slice(0, 1));
    let done = false;
    for (const c of cands) {
      const snap = JSON.stringify(d);
      if (drop(c)) {
        dropDanglingWallRefs(d);
        if (validate(d).length < errs.length) {
          dropped.push(
            c
              .map((t) => (typeof t === 'number' ? `[${t}]` : `.${t}`))
              .join('')
              .replace(/^\./, '')
          );
          done = true;
          break;
        }
      }
      /* 没让错误变少：撤回（就地还原，调用方手里的引用不变） */
      const back = JSON.parse(snap) as Record<string, unknown>;
      for (const k of Object.keys(d)) delete d[k];
      Object.assign(d, back);
    }
    if (!done) return { ok: false, dropped };
  }
  return { ok: validate(d).length === 0, dropped };
}

/** 几何字段形状检查。validate() 只验「geom 是个对象」，这里验它内部字段：
 *  缺字段 / NaN 会让 expand() 产出 NaN，整个构件在 2D/3D 里消失而且不报错。
 *
 *  只用于**导入闸门**（户型文档导入 / DXF·PDF 导入确认）：
 *  loadDoc 的 usable() 不调它——把已有存档判坏等于 removeItem 删用户数据。 */
export function checkGeoms(doc: unknown): ValidationError[] {
  const errs: ValidationError[] = [];
  const fail = (path: string, message: string) => errs.push({ path, message });
  if (typeof doc !== 'object' || doc === null) return (fail('doc', '不是对象'), errs);
  const d = doc as Record<string, unknown>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const one = (g: unknown, path: string) => {
    if (typeof g !== 'object' || g === null) return fail(path, 'geom 必须是原语对象');
    const e = g as Record<string, unknown>;
    if (e.t === 'seg') {
      for (const k of ['x1', 'y1', 'x2', 'y2']) if (!num(e[k])) fail(`${path}.${k}`, `${k} 必须是有限数（ft）`);
    } else if (e.t === 'arc') {
      for (const k of ['cx', 'cy', 'a0', 'a1']) if (!num(e[k])) fail(`${path}.${k}`, `${k} 必须是有限数`);
      if (!num(e.r) || (e.r as number) <= 0) fail(`${path}.r`, 'r 必须是正数（ft）');
      if (e.dir !== 1 && e.dir !== -1) fail(`${path}.dir`, 'dir 必须是 1 或 −1');
    } else if (e.t === 'poly') {
      const p = e.pts;
      if (!Array.isArray(p) || p.length < 2) return fail(`${path}.pts`, 'pts 必须是 ≥2 个 [x, y]');
      p.forEach((q, j) => {
        if (!Array.isArray(q) || q.length !== 2 || !num(q[0]) || !num(q[1]))
          fail(`${path}.pts[${j}]`, '必须是 [x, y]（ft）');
      });
    } else {
      fail(`${path}.t`, `geom.t 必须是 seg|arc|poly，实际 ${String(e.t)}`);
    }
  };
  for (const k of ['walls', 'windows', 'doors', 'solids', 'dividers'] as const) {
    const arr = d[k];
    if (!Array.isArray(arr)) continue;
    arr.forEach((raw, i) => {
      if (typeof raw !== 'object' || raw === null) return;
      const e = raw as Record<string, unknown>;
      if (e.geom === undefined) return fail(`${k}[${i}].geom`, 'geom 必填');
      one(e.geom, `${k}[${i}].geom`);
      if (k === 'doors' && e.gapGeom !== undefined) one(e.gapGeom, `doors[${i}].gapGeom`);
    });
  }
  if (d.patio != null && typeof d.patio === 'object') {
    const p = d.patio as Record<string, unknown>;
    if (p.geom !== undefined) one(p.geom, 'patio.geom');
  }
  return errs;
}

export function projectSchema(): object {
  const FIN = finishSchemaProps();
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'MiniDen Project (schema v1)',
    type: 'object',
    required: [
      'schema',
      'name',
      'units',
      'ceilingH',
      'northRotation',
      'walls',
      'windows',
      'doors',
      'solids',
      'rooms',
      'fixtures',
      'env',
      'hidden',
    ],
    properties: {
      schema: { const: 1 },
      name: { type: 'string' },
      units: { enum: ['ft', 'cm'] },
      ceilingH: { type: 'number', exclusiveMinimum: 0 },
      northRotation: { type: 'number' },
      sc: { type: 'number', exclusiveMinimum: 0 },
      dataV: { type: 'number', minimum: 1 },
      walls: { type: 'array', items: { $ref: '#/definitions/wall' } },
      windows: { type: 'array', items: { $ref: '#/definitions/window' } },
      doors: { type: 'array', items: { $ref: '#/definitions/door' } },
      solids: { type: 'array', items: { $ref: '#/definitions/solid' } },
      patio: {
        oneOf: [
          { type: 'null' },
          {
            type: 'object',
            required: ['geom'],
            properties: { geom: { $ref: '#/definitions/geom' } },
          },
        ],
      },
      rooms: { type: 'array', items: { $ref: '#/definitions/room' } },
      fixtures: { type: 'array', items: { $ref: '#/definitions/fixture' } },
      runs: { type: 'array', items: { $ref: '#/definitions/run' } },
      outlets: { type: 'array', items: { $ref: '#/definitions/outlet' } },
      floorMat: { type: 'string', minLength: 1, maxLength: 40 },
      views: FIN.views, // 存下来的室内机位
      kitchenLook: FIN.kitchenLook, // S26 M02 / S27e：户型自带厨房的柜门 / 台面 / 吊柜 / 拉手
      floorAuto: { type: 'boolean' }, // S28-49：地板轮廓跟着墙走（自己画的户型；导入时丢掉导出那一刻的 floorOutline）
      stairs: { type: 'array', items: { $ref: '#/definitions/stair' } },
      dividers: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'geom'],
          properties: {
            id: { type: 'string', minLength: 1 },
            geom: { $ref: '#/definitions/geom' },
            src: { enum: ['user'] },
          },
        },
      },
      levels: { type: 'array', minItems: 1, items: { $ref: '#/definitions/level' } },
      level: { type: 'string' },
      env: {
        type: 'object',
        required: ['preset', 'mode'],
        properties: {
          preset: { type: 'string' },
          mode: { enum: ['day', 'night'] },
          floor: { type: 'integer', minimum: 1, maximum: ENV_FLOOR_MAX },
        },
      },
      floorOutline: {
        type: 'array',
        minItems: 3,
        items: {
          type: 'array',
          minItems: 2,
          maxItems: 2,
          items: { type: 'number' },
        },
      },
      plan: {
        type: 'object',
        properties: {
          roomSummary: { type: 'string' },
          refPhoto: { type: 'string' },
          calib: {
            type: 'object',
            required: ['img', 'w', 'h'],
            properties: {
              img: { type: 'string' },
              w: { type: 'number', exclusiveMinimum: 0 },
              h: { type: 'number', exclusiveMinimum: 0 },
            },
          },
          windowBand: {
            type: 'array',
            items: {
              type: 'array',
              minItems: 2,
              maxItems: 2,
              items: { type: 'number' },
            },
          },
          patioPatch: {
            type: 'array',
            minItems: 3,
            items: {
              type: 'array',
              minItems: 2,
              maxItems: 2,
              items: { type: 'number' },
            },
          },
          islLabel: {
            type: 'object',
            required: ['p', 'w', 'd', 'calib'],
            properties: {
              p: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
              w: { type: 'number' },
              d: { type: 'number' },
              calib: { type: 'string' },
            },
          },
          isl: {
            type: 'object',
            required: ['a', 'b', 'e', 'cp2', 'd'],
            properties: {
              a: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
              b: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
              e: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
              cp2: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
              d: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number' },
              },
            },
          },
          kitchen: {
            type: 'array',
            items: {
              type: 'object',
              required: ['m', 'p'],
              properties: {
                m: { enum: ['cab', 'top', 'steel', 'chrome', 'seam', 'black'] },
                box: {
                  type: 'array',
                  minItems: 3,
                  maxItems: 3,
                  items: { type: 'number' },
                },
                cyl: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 2,
                  items: { type: 'number' },
                },
                seg: { type: 'integer', minimum: 3 },
                p: {
                  type: 'array',
                  minItems: 3,
                  maxItems: 3,
                  items: { type: 'number' },
                },
                rz: { enum: [90] },
                sh: { type: 'boolean' },
                rc: { type: 'boolean' },
              },
            },
          },
          inner: {
            type: 'array',
            items: {
              type: 'object',
              required: ['x1', 'y1', 'x2', 'y2'],
              properties: {
                x1: { type: 'number' },
                y1: { type: 'number' },
                x2: { type: 'number' },
                y2: { type: 'number' },
                wd: { type: 'number' },
              },
            },
          },
        },
      },
      baseImage: {
        type: 'object',
        required: ['data', 'w', 'h', 'mPerPx', 'ox', 'oy'],
        properties: {
          data: { type: 'string' },
          w: { type: 'integer', minimum: 8 },
          h: { type: 'integer', minimum: 8 },
          mPerPx: { type: 'number', exclusiveMinimum: 0 },
          ox: { type: 'number' },
          oy: { type: 'number' },
          rot: { enum: [0, 90, 180, 270] },
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
          fade: { type: 'number', minimum: 0.05, maximum: 1 },
        },
      },
      hidden: {
        type: 'object',
        properties: {
          walls: { type: 'array', items: { type: 'string' } },
          windows: { type: 'array', items: { type: 'string' } },
          doors: { type: 'array', items: { type: 'string' } },
          solids: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    definitions: {
      geom: {
        oneOf: [
          {
            type: 'object',
            required: ['t', 'x1', 'y1', 'x2', 'y2'],
            properties: {
              t: { const: 'seg' },
              x1: { type: 'number' },
              y1: { type: 'number' },
              x2: { type: 'number' },
              y2: { type: 'number' },
            },
          },
          {
            type: 'object',
            required: ['t', 'cx', 'cy', 'r', 'a0', 'a1', 'dir'],
            properties: {
              t: { const: 'arc' },
              cx: { type: 'number' },
              cy: { type: 'number' },
              r: { type: 'number', exclusiveMinimum: 0 },
              a0: { type: 'number' },
              a1: { type: 'number' },
              dir: { enum: [1, -1] },
            },
          },
          {
            type: 'object',
            required: ['t', 'pts'],
            properties: {
              t: { const: 'poly' },
              pts: {
                type: 'array',
                minItems: 3,
                items: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 2,
                  items: { type: 'number' },
                },
              },
            },
          },
        ],
      },
      wall: {
        type: 'object',
        required: ['id', 'kind', 'geom'],
        properties: {
          id: { type: 'string' },
          kind: { enum: ['wall', 'thin', 'opening', 'passage'] },
          geom: { $ref: '#/definitions/geom' },
          thick: { type: 'number', exclusiveMinimum: 0 },
        },
      },
      window: {
        type: 'object',
        required: ['id', 'geom', 'pos', 'width', 'sill', 'head', 'style', 'frame', 'glass'],
        properties: {
          id: { type: 'string' },
          geom: { $ref: '#/definitions/geom' },
          wallId: { type: ['string', 'null'] },
          pos: { type: 'number', minimum: 0, maximum: 1 },
          width: { type: 'number', exclusiveMinimum: 0 },
          sill: { type: 'number', minimum: 0 },
          head: { type: 'number', minimum: 0 },
          style: { enum: WINDOW_STYLES.slice() },
          panes: { enum: [2, 3, 4] },
          hand: { enum: WINDOW_HANDS.slice() },
          frost: { type: 'boolean' },
          fullHeight: { type: 'boolean' },
          frame: { type: 'string' },
          glass: { type: 'number', minimum: 0, maximum: 1 },
          steel: { type: 'boolean' },
          ...FIN.window,
          curtain: {
            type: 'object',
            required: ['style', 'color'],
            properties: {
              style: { enum: CURTAIN_STYLES.slice() },
              color: { type: 'string', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
              side: { enum: [1, -1] },
              solo: { type: 'boolean' },
            },
          },
        },
      },
      door: {
        type: 'object',
        required: ['id', 'geom', 'pos', 'width', 'kind'],
        properties: {
          id: { type: 'string' },
          geom: { $ref: '#/definitions/geom' },
          gapGeom: { $ref: '#/definitions/geom' },
          wallId: { type: ['string', 'null'] },
          pos: { type: 'number', minimum: 0, maximum: 1 },
          width: { type: 'number', exclusiveMinimum: 0 },
          kind: { enum: ['swing', 'double', 'slide', 'bifold', 'garage'] },
          hinge: { enum: [0, 1] },
          side: { enum: [1, -1] },
          dark: { type: 'boolean' },
          ...FIN.door,
        },
      },
      solid: {
        type: 'object',
        required: ['id', 'geom', 'fill'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          geom: { $ref: '#/definitions/geom' },
          fill: { type: 'string' },
          noCal: { type: 'boolean' },
          column: { type: 'boolean' },
        },
      },
      room: {
        type: 'object',
        required: ['id', 'label', 'pos'],
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          pos: {
            type: 'array',
            minItems: 2,
            maxItems: 2,
            items: { type: 'number' },
          },
          wd: { type: 'number' },
          dp: { type: 'number' },
          d: { type: 'string' },
          rot: { type: 'number' },
          small: { type: 'boolean' },
          poly: {
            type: 'array',
            minItems: 3,
            items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
          },
          src: { enum: ['user'] },
          wallColor: { type: 'string', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
          ...FIN.room, // S16 floor（S27b 加 lay）+ S26 / S27 的墙纸 / 墙砖 / 单面墙 / 踢脚线 / 天花 / 墙裙 / 五金（finish.ts）
        },
      },
      fixture: {
        type: 'object',
        required: ['id', 't', 'x1', 'y1', 'x2', 'y2'],
        properties: {
          id: { type: 'string' },
          t: { enum: FIXTURE_TYPES.slice() },
          x1: { type: 'number' },
          y1: { type: 'number' },
          x2: { type: 'number' },
          y2: { type: 'number' },
          dir: { type: 'string' },
          fa: { type: 'string' },
          open: { type: 'string' },
          rot: { type: 'number' },
          src: { enum: ['user'] },
          ...FIN.fixture,
        },
      },
      run: {
        type: 'object',
        required: ['id', 'path', 'depth', 'topH'],
        properties: {
          id: { type: 'string' },
          path: {
            type: 'array',
            minItems: 2,
            items: {
              type: 'array',
              minItems: 2,
              maxItems: 2,
              items: { type: 'number' },
            },
          },
          depth: { type: 'number', exclusiveMinimum: 0 },
          topH: { type: 'number', exclusiveMinimum: 0 },
          h: { type: 'number', exclusiveMinimum: 0 },
          modules: {
            type: 'array',
            items: {
              type: 'object',
              required: ['at', 'type'],
              properties: {
                at: { type: 'number', minimum: 0 },
                type: { enum: RUN_MODULES.slice() },
                w: { type: 'number', exclusiveMinimum: 0 },
                to: { enum: RUN_MOD_TO.slice() },
                oven: { enum: RUN_OVENS.slice() },
                face: { enum: RUN_FACES.slice() },
                hood: { enum: RUN_HOODS.slice() },
                over: { type: 'boolean' },
              },
            },
          },
          src: { enum: ['builtin', 'user'] },
          userIndex: { type: 'integer' },
          ...FIN.run,
        },
      },
      stair: {
        type: 'object',
        required: ['id', 'path', 'w'],
        properties: {
          id: { type: 'string' },
          path: {
            type: 'array',
            minItems: 2,
            maxItems: 4,
            items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
          },
          w: { type: 'number', minimum: 1, maximum: 10 },
          rail: { enum: ['bars', 'glass', 'none'] },
          steps: { type: 'integer', minimum: 2, maximum: 40 },
          src: { enum: ['user'] },
        },
      },
      level: {
        type: 'object',
        required: ['id', 'name', 'elev'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string', maxLength: 40 },
          elev: { type: 'number' },
          slab: { type: 'number', minimum: 0, maximum: 5 },
        },
      },
      outlet: {
        type: 'object',
        required: ['id', 'x', 'y', 'rot', 'h', 'kind'],
        properties: {
          id: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          rot: { type: 'number' },
          h: { type: 'number', minimum: 0, maximum: OUTLET_MAX_H },
          kind: { enum: OUTLET_KINDS },
          n: { type: 'integer', minimum: 1, maximum: 3 },
          host: { enum: OUTLET_HOSTS },
          hostId: { type: 'string' },
          at: { type: 'number', minimum: 0 },
          side: { type: 'integer', minimum: -1, maximum: 3 },
          dh: { type: 'number', minimum: -OUTLET_MAX_H, maximum: OUTLET_MAX_H },
          src: { enum: ['user'] },
        },
      },
    },
  };
}
