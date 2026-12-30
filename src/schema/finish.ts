/* =====================================================================
   src/schema/finish.ts — S26 / S27 装修字段的「一张表」（S28-25）

   为什么有这一份：S26 / S27 给房间、单面墙、门窗、洁具、台面、户型自带厨房加了二十多个可选字段，
   validate 只校验了其中几个（房间的 poly / floor / wallColor / base / ceil / wains）。
   导入一份手改过 / 别人发来的文件，faces 缺一个端点、五金色是个陌生的名字、吊柜高度是个字符串，
   validate 一个都不报：文件被收下、存进存档，然后在 faceOf / 检视面板 / 吊柜几何里抛错或变成 NaN，
   之后每次打开这份户型都崩。

   口径（研究 17 §2 S28-25 修法 ①⑥）：
     · **可选字段坏了就丢掉这个字段，不拒收整份文档**（拒收旧存档 = 删用户数据）；
     · validate 与 sanitize 读同一张表：sanitizeDoc 之后 validate 必然通过这些字段（vitest 用三百多组「属性 × 坏值」守着）；
     · 只认应用里真的会写出来的形状与枚举（缺省值 = 不写这个字段 = 旧档外观），陌生的值按「坏」处理。

   纯模块：禁 import three / document（R7）。
   ===================================================================== */

export type FinishIssue = { path: string; message: string };

/** S27b：踢脚线颜色键 / 墙裙样式 / 地面铺法（房间与单面墙共用） */
export const BASE_KEYS = ['wall', 'white', 'door', 'black', 'floor', 'wains'] as const;
export const WAINS_STYLES = ['panel', 'bead', 'batten'] as const;
export const FLOOR_LAYS = ['s', 'b2', 'b3'] as const;
/** S27c：五金色 */
export const HW_IDS = ['chrome', 'nickel', 'black', 'brass', 'bronze'] as const;
/** S26b：墙砖高度 */
export const TILE_HEIGHTS = ['full', 'h120', 'splash', 'shower'] as const;
/** S26e：门板 / 门把手（S27c）/ 窗格 / 橱柜门板 / 台面 */
export const DOOR_PANELS = ['flat', 'lines', 'vgroove', 'shaker', 'six', 'glass', 'glassGrid'] as const;
/** 门扇高（ft）：缺省 6.7（6'8"）；渲染时再压到天花下 */
export const DOOR_H_FT = [5, 12] as const;
export const DOOR_HANDLES = ['lever', 'knob', 'flush'] as const;
export const MUNTINS = ['none', 'cross', 'prairie', 'colonial'] as const;
export const RUN_PANELS = ['flat', 'shaker', 'handleless'] as const;
export const RUN_TOPS = ['', 'quartzWhite', 'marble', 'blackMatte', 'concrete', 'wood', 'steel'] as const;
/** 厨房构件（台面 / 橱柜里放的模块，scene-b3）：高柜顶到哪 / 高柜里嵌什么 / 嵌入式冰箱的门 / 烟机形式 / 瀑布边在哪一头（a = 起点、b = 终点） */
export const RUN_MOD_TO = ['upper', 'ceil'] as const;
export const RUN_OVENS = ['single', 'double', 'micro', 'combo'] as const;
export const RUN_FACES = ['steel', 'panel'] as const;
export const RUN_HOODS = ['chimney', 'under', 'micro'] as const;
export const RUN_FALLS = ['a', 'b', 'both'] as const;
/** S26d：洁具形式（洗手台 / 马桶 / 淋浴 / 浴缸的并集）；S27c：镜子形状 / 淋浴玻璃 / 边框 / 座圈 / 浴缸淋浴屏 */
export const FIXTURE_FORMS = [
  'cabinet',
  'vessel',
  'under',
  'pedestal',
  'wall',
  'two',
  'one',
  'square',
  'rect',
  'neo',
  'quad',
  'screen',
  'alcove',
  'free',
] as const;
export const MIRROR_SHAPES = ['rect', 'round', 'arch', 'cab'] as const;
export const FX_GLASS = ['frost'] as const;
export const FX_FRAMES = ['none', 'black', 'chrome'] as const;
export const FX_BOWLS = ['elong'] as const;
export const FX_SCREENS = ['half'] as const;
/** S21 / S26e：窗帘款式（与 project.ts 的 CurtainStyle 同一份） */
export const CURTAIN_STYLE_IDS = ['drape', 'sheer', 'drapeSheer', 'roller', 'blindWood', 'blindAlu', 'roman'] as const;

type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
export const hexOk = (v: unknown): boolean => isStr(v) && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);
const inList = (list: readonly unknown[]) => (v: unknown) => list.includes(v);
const isPt = (v: unknown) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
/** 门 / 柜门颜色：#hex 或 'wood:<木种>'（S26e：胡桃 = 原来的 wood:true）；门的 '' = 缺省白 */
const woodOrHex = (v: unknown) => hexOk(v) || (isStr(v) && /^wood:[a-z]{2,16}$/.test(v));
const paperOk = (v: unknown) => isStr(v) && /^paper:\w{1,40}:\d$/.test(v);
const matOk = (v: unknown) => isStr(v) && v.length >= 1 && v.length <= 40;

/* ---- S27b：踢脚线 / 天花 / 墙裙（房间与单面墙共用：单面墙的 base / wains 还可以是 null = 这面不装） ---- */
/* 返回 [子路径, 说明]（'' = 整个对象不对）；null = 合法 */
function baseFault(b: unknown): [string, string] | null {
  if (!isObj(b)) return ['', '踢脚线必须是 {c, h, st?}'];
  if (!((BASE_KEYS as readonly unknown[]).includes(b.c) || hexOk(b.c)))
    return ['.c', '踢脚线颜色必须是 wall / white / door / black / floor / wains 或 #hex'];
  if (!isNum(b.h) || b.h < 2 || b.h > 30) return ['.h', '踢脚线高必须是 2–30 cm'];
  if (b.st !== undefined && b.st !== 'flat' && b.st !== 'profile') return ['.st', '踢脚线样式必须是 flat / profile'];
  return null;
}
function wainsFault(w: unknown): [string, string] | null {
  if (!isObj(w)) return ['', '墙裙必须是 {st, h, c}'];
  if (!(WAINS_STYLES as readonly unknown[]).includes(w.st)) return ['.st', '墙裙样式必须是 panel / bead / batten'];
  if (!isNum(w.h) || w.h < 30 || w.h > 200) return ['.h', '墙裙高必须是 30–200 cm'];
  if (!hexOk(w.c)) return ['.c', '墙裙颜色必须是 #hex'];
  return null;
}
const baseIssue = (b: unknown): string | null => (baseFault(b) || [0, null])[1] as string | null;
const wainsIssue = (w: unknown): string | null => (wainsFault(w) || [0, null])[1] as string | null;

/** S27b：踢脚线 / 天花 / 墙裙的校验（房间与单面墙共用：单面墙的 base / wains 还可以是 null = 这面不装） */
export function checkRoomFinishS27(
  e: Record<string, unknown>,
  at: string,
  fail: (path: string, msg: string) => void,
  _hexOk?: (v: unknown) => boolean
): void {
  if (e.base !== undefined && e.base !== null) {
    const m = baseFault(e.base);
    if (m) fail(`${at}.base${m[0]}`, m[1]);
  }
  if (e.ceil !== undefined && !(e.ceil === 'wall' || hexOk(e.ceil))) fail(`${at}.ceil`, '天花颜色必须是 wall 或 #hex');
  if (e.wains !== undefined && e.wains !== null) {
    const m = wainsFault(e.wains);
    if (m) fail(`${at}.wains${m[0]}`, m[1]);
  }
}

/* ---------------------------------------------------------------------
   字段表：每一条 = 「这个键在不在、在的话合不合法」。
   fix = 只修子字段（返回修好的值，或 undefined = 整个丢掉）；没有 fix = 不合法就整个丢掉。
   s27 = 这条 validate 以前没校验（S26 / S27 新字段）：validate 报它；其余几条 validate 本来就报，sanitize 也修。
   ------------------------------------------------------------------- */
type Rule = {
  key: string;
  /** o = 字段所在的那个对象（S29-02：窗的 hand 要看 style —— 内开内倒没有对开） */
  ok: (v: unknown, o?: Rec) => boolean;
  msg: string;
  /** 修子字段：返回 [修好的值 | undefined, 丢掉的子路径说明] */
  fix?: (v: unknown, at: string, drop: (path: string, msg: string) => void) => unknown;
  /** validate 以前没管（S26 / S27 新字段）→ validate 报它 */
  fresh?: boolean;
};

/* 子对象的修法：只留合法的子字段；关键子字段坏了 → 整个丢掉 */
function fixTile(v: unknown, at: string, drop: (p: string, m: string) => void, allowNull: boolean): unknown {
  if (v === null && allowNull) return null;
  if (!isObj(v) || !(isStr(v.mat) && /^[A-Za-z0-9_-]{1,40}$/.test(v.mat))) {
    drop(at, '墙砖必须是 {mat, h?, lay?}');
    return undefined;
  }
  const o: Rec = { ...v };
  if (o.h !== undefined && !(TILE_HEIGHTS as readonly unknown[]).includes(o.h)) {
    drop(at + '.h', '墙砖高度必须是 full / h120 / splash / shower');
    delete o.h;
  }
  for (const k of ['lay', 'grout'])
    if (o[k] !== undefined && !(isStr(o[k]) && /^\w{1,12}$/.test(o[k] as string))) {
      drop(`${at}.${k}`, `${k} 必须是短文本`);
      delete o[k];
    }
  return o;
}
function tileOk(v: unknown, allowNull: boolean): boolean {
  let bad = false;
  const r = fixTile(v, '', () => (bad = true), allowNull);
  return !bad && r !== undefined;
}
function fixFaces(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!Array.isArray(v)) {
    drop(at, '单面墙设置必须是数组');
    return undefined;
  }
  const out: Rec[] = [];
  v.forEach((f, i) => {
    const p = `${at}[${i}]`;
    if (!isObj(f) || !isPt(f.a) || !isPt(f.b)) {
      drop(p, '单面墙必须有两端 a / b = [x, y]（ft）');
      return;
    }
    const o: Rec = { ...f };
    if (o.wall !== undefined) {
      const w = o.wall;
      if (!(isObj(w) && ((w.color !== undefined && hexOk(w.color)) || (w.paper !== undefined && paperOk(w.paper))))) {
        drop(p + '.wall', '这面墙的墙面必须是 {color:#hex} 或 {paper:"paper:图案:色组"}');
        delete o.wall;
      }
    }
    if (o.tile !== undefined) {
      const t = fixTile(o.tile, p + '.tile', drop, true);
      if (t === undefined) delete o.tile;
      else o.tile = t;
    }
    if (o.base !== undefined && o.base !== null && baseIssue(o.base)) {
      drop(p + '.base', baseIssue(o.base) as string);
      delete o.base;
    }
    if (o.wains !== undefined && o.wains !== null && wainsIssue(o.wains)) {
      drop(p + '.wains', wainsIssue(o.wains) as string);
      delete o.wains;
    }
    out.push(o);
  });
  return out.length ? out : undefined;
}
function facesOk(v: unknown): boolean {
  let bad = false;
  const r = fixFaces(v, '', () => (bad = true));
  return !bad && r !== undefined;
}
function fixUpper(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!isObj(v) || !isNum(v.h) || v.h < 0 || v.h > 200) {
    drop(at, '吊柜必须是 {h: 0–200 cm, gap?, c?}');
    return undefined;
  }
  const o: Rec = { ...v };
  if (o.gap !== undefined && !(isNum(o.gap) && o.gap >= 0 && o.gap <= 200)) {
    drop(at + '.gap', '吊柜离台面必须是 0–200 cm');
    delete o.gap;
  }
  if (o.c !== undefined && !(o.c === 'same' || hexOk(o.c))) {
    drop(at + '.c', '吊柜颜色必须是 same 或 #hex');
    delete o.c;
  }
  return o;
}
const upperOk = (v: unknown) => {
  let bad = false;
  return fixUpper(v, '', () => (bad = true)) !== undefined && !bad;
};
function fixFloor(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!isObj(v) || !matOk(v.mat)) {
    drop(at, 'floor 必须是 {mat, angle?, lay?}');
    return undefined;
  }
  const o: Rec = { ...v };
  if (o.angle !== undefined && !isNum(o.angle)) {
    drop(at + '.angle', '铺贴方向必须是数（度）');
    delete o.angle;
  }
  if (o.lay !== undefined && !(FLOOR_LAYS as readonly unknown[]).includes(o.lay)) {
    drop(at + '.lay', '铺法必须是 s / b2 / b3');
    delete o.lay;
  }
  return o;
}
const floorOk = (v: unknown) => {
  let bad = false;
  return fixFloor(v, '', () => (bad = true)) !== undefined && !bad;
};
function fixCurtain(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!isObj(v) || !(CURTAIN_STYLE_IDS as readonly unknown[]).includes(v.style) || !hexOk(v.color)) {
    drop(at, '窗帘必须是 {style, color:#hex, side?}');
    return undefined;
  }
  const o: Rec = { ...v };
  if (o.side !== undefined && o.side !== 1 && o.side !== -1) {
    drop(at + '.side', 'side 必须是 1 或 -1');
    delete o.side;
  }
  if (o.solo !== undefined && typeof o.solo !== 'boolean') {
    drop(at + '.solo', 'solo 必须是 true / false');
    delete o.solo;
  }
  return o;
}
const curtainOk = (v: unknown) => {
  let bad = false;
  return fixCurtain(v, '', () => (bad = true)) !== undefined && !bad;
};
function fixKitchenLook(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!isObj(v)) {
    drop(at, 'kitchenLook 必须是对象');
    return undefined;
  }
  const o: Rec = { ...v };
  applyRules(o, KITCHEN_RULES, at, drop, true);
  return Object.keys(o).length ? o : undefined;
}

const HW: Rule = { key: 'hw', ok: inList(HW_IDS), msg: '五金色必须是 ' + HW_IDS.join(' / '), fresh: true };
const POLY: Rule = {
  key: 'poly',
  ok: (p) => Array.isArray(p) && p.length >= 3 && p.every(isPt),
  msg: 'poly 必须是 ≥3 个 [x, y]（ft）',
};

/** 栏杆款式：竖条（缺省）/ 玻璃 / 不要 */
export const RAILS = ['bars', 'glass', 'none'] as const;
const RAIL: Rule = { key: 'rail', ok: inList(RAILS), msg: '栏杆款式必须是 ' + RAILS.join(' / '), fresh: true };
export const ROOM_RULES: Rule[] = [
  POLY,
  { key: 'void', ok: (v) => typeof v === 'boolean', msg: '挑空必须是 true / false', fresh: true },
  RAIL,
  { key: 'merged', ok: inList(['kept', 'gone']), msg: 'merged 必须是 kept / gone', fresh: true },
  { key: 'floor', ok: floorOk, msg: 'floor 必须是 {mat, angle?, lay?}', fix: fixFloor },
  { key: 'wallColor', ok: hexOk, msg: '墙色必须是 #rgb / #rrggbb' },
  { key: 'wallPaper', ok: paperOk, msg: '墙纸必须是 "paper:图案:色组"', fresh: true },
  {
    key: 'tile',
    ok: (v) => tileOk(v, false),
    msg: '墙砖必须是 {mat, h?, lay?}',
    fix: (v, at, d) => fixTile(v, at, d, false),
    fresh: true,
  },
  {
    key: 'faces',
    ok: facesOk,
    msg: '单面墙设置必须是 [{a, b, wall?, tile?, base?, wains?}]',
    fix: fixFaces,
    fresh: true,
  },
  { key: 'base', ok: (v) => v === null || !baseIssue(v), msg: '踢脚线必须是 {c, h, st?}' },
  { key: 'ceil', ok: (v) => v === 'wall' || hexOk(v), msg: '天花颜色必须是 wall 或 #hex' },
  { key: 'wains', ok: (v) => v === null || !wainsIssue(v), msg: '墙裙必须是 {st, h, c}' },
  HW,
];
export const DOOR_RULES: Rule[] = [
  { key: 'color', ok: (v) => v === '' || woodOrHex(v), msg: '门的颜色必须是 #hex 或 wood:<木种>', fresh: true },
  { key: 'panel', ok: inList(DOOR_PANELS), msg: '门板必须是 ' + DOOR_PANELS.join(' / '), fresh: true },
  { key: 'h', ok: (v) => isNum(v) && v >= DOOR_H_FT[0] && v <= DOOR_H_FT[1], msg: '门高必须在 5–12 ft', fresh: true },
  { key: 'shut', ok: (v) => typeof v === 'boolean', msg: '3D 里关着必须是 true / false', fresh: true },
  { key: 'handle', ok: inList(DOOR_HANDLES), msg: '门把手必须是 ' + DOOR_HANDLES.join(' / '), fresh: true },
  HW,
  /* S28-41 (b)：「加门」在实墙上开出来的那截门洞（墙段 id）；删门时一起封上。只是关联记录：指向不存在的墙段不算错（删门时自己核对） */
  {
    key: 'hole',
    ok: (v) => isStr(v) && v.length > 0 && v.length <= 64,
    msg: 'hole 必须是门洞墙段的 id（字符串）',
    fresh: true,
  },
];
export const WINDOW_RULES: Rule[] = [
  { key: 'muntin', ok: inList(MUNTINS), msg: '窗格必须是 ' + MUNTINS.join(' / '), fresh: true },
  { key: 'curtain', ok: curtainOk, msg: '窗帘必须是 {style, color:#hex, side?}', fix: fixCurtain },
  { key: 'panes', ok: inList([2, 3, 4]), msg: '推拉窗扇数只能是 2 / 3 / 4' },
  /* S29-02：validate 拒「内开内倒 + 对开」（project.ts），这里同一条：tilt 时 pair 丢掉（回到缺省开启侧），不让整份存档读不动 */
  {
    key: 'hand',
    ok: (v, o) => inList(['l', 'r', 'pair'])(v) && !(v === 'pair' && o?.style === 'tilt'),
    msg: '开启侧必须是 l / r / pair（内开内倒没有对开）',
  },
  { key: 'frost', ok: (v) => typeof v === 'boolean', msg: 'frost 必须是 true / false' },
];
export const FIXTURE_RULES: Rule[] = [
  { key: 'rot', ok: isNum, msg: 'rot 必须是数（度）' },
  { key: 'form', ok: inList(FIXTURE_FORMS), msg: '洁具形式认不出', fresh: true },
  { key: 'wcm', ok: (v) => isNum(v) && v >= 20 && v <= 400, msg: '洗手台宽必须是 20–400 cm', fresh: true },
  { key: 'size', ok: (v) => isStr(v) && /^\d{2,3}x\d{2,3}$/.test(v), msg: '尺寸档必须是 "宽x深"（cm）', fresh: true },
  { key: 'mount', ok: inList(['hang']), msg: '安装方式只能是 hang', fresh: true },
  { key: 'cab', ok: woodOrHex, msg: '柜色必须是 #hex', fresh: true },
  { key: 'glass', ok: inList(FX_GLASS), msg: '玻璃只能是 frost', fresh: true },
  { key: 'frame', ok: inList(FX_FRAMES), msg: '边框必须是 none / black / chrome', fresh: true },
  { key: 'bowl', ok: inList(FX_BOWLS), msg: '座圈只能是 elong', fresh: true },
  { key: 'screen', ok: inList(FX_SCREENS), msg: '淋浴屏只能是 half', fresh: true },
  { key: 'shape', ok: inList(MIRROR_SHAPES), msg: '镜子形状必须是 ' + MIRROR_SHAPES.join(' / '), fresh: true },
  {
    key: 'msize',
    ok: (v) => isStr(v) && /^(\d{2,3}x\d{2,3}|d\d{2,3}|\d{2,3})$/.test(v),
    msg: '镜子尺寸档认不出',
    fresh: true,
  },
  { key: 'mz', ok: (v) => isNum(v) && v >= 40 && v <= 200, msg: '镜子离地必须是 40–200 cm', fresh: true },
  HW,
];
/** S29-01：台面深 / 台面高的允许范围（cm）。界面的输入框、画台面入口、sanitize 用同一份；
    上限与 validate 对齐（project.ts：depth ≤ 4ft = 121.9cm、topH ≤ 8ft = 243.8cm）。 */
export const RUN_DEPTH_CM = [15, 120] as const;
export const RUN_TOPH_CM = [50, 243] as const;
/* 已经写坏的旧存档（以前输入框不夹值：150cm / -90cm 都写得进去）：数值夹回范围，不是数就回到缺省（60 / 90cm）。
   ok 与 validate 的判据逐字一致（> 0 且 ≤ 4 / 8 ft）：合法的旧值（比如 4ft 深）一个字节不动 */
const ft2 = (v: number) => Math.round(v * 100) / 100;
const runNum = (max: number, rng: readonly [number, number], dflt: number): Pick<Rule, 'ok' | 'fix'> => ({
  ok: (v) => isNum(v) && v > 0 && v <= max,
  fix: (v, at, drop) => {
    const lo = rng[0] / 30.48,
      hi = rng[1] / 30.48;
    const nv = isNum(v) ? ft2(Math.min(hi, Math.max(lo, v))) : ft2(dflt / 30.48);
    drop(at, `超出允许范围（${rng[0]}–${rng[1]} cm），已改成 ${Math.round(nv * 30.48)} cm`);
    return nv;
  },
});
const KITCHEN_RULES: Rule[] = [
  { key: 'door', ok: woodOrHex, msg: '柜门颜色必须是 #hex', fresh: true },
  { key: 'panel', ok: inList(RUN_PANELS), msg: '柜门门板必须是 ' + RUN_PANELS.join(' / '), fresh: true },
  { key: 'top', ok: inList(RUN_TOPS), msg: '台面材质认不出', fresh: true },
  { key: 'upper', ok: upperOk, msg: '吊柜必须是 {h: 0–200 cm, gap?, c?}', fix: fixUpper, fresh: true },
  HW,
];
/* 模块上的可选字段（at / type / w 归 validate：坏了整份报；这几个只管外观，写坏了去掉那个字段 = 回到缺省） */
const RUN_MOD_FIELDS: Array<[string, (v: unknown) => boolean, string]> = [
  ['to', inList(RUN_MOD_TO), '高柜顶只能是 ' + RUN_MOD_TO.join(' / ')],
  ['oven', inList(RUN_OVENS), '嵌入式烤箱只能是 ' + RUN_OVENS.join(' / ')],
  ['face', inList(RUN_FACES), '冰箱门只能是 ' + RUN_FACES.join(' / ')],
  ['hood', inList(RUN_HOODS), '烟机形式只能是 ' + RUN_HOODS.join(' / ')],
  ['over', (v) => typeof v === 'boolean', '冰箱上方的短吊柜只能是 true / false'],
];
const badModField = (m: unknown) => isObj(m) && RUN_MOD_FIELDS.some(([k, ok]) => m[k] !== undefined && !ok(m[k]));
const MODULES_RULE: Rule = {
  key: 'modules',
  ok: (v) => !Array.isArray(v) || !v.some(badModField),
  msg: '',
  fix: (v, at, drop) =>
    (v as unknown[]).map((m, i) => {
      if (!badModField(m)) return m;
      const o: Rec = { ...(m as Rec) };
      for (const [k, ok, msg] of RUN_MOD_FIELDS)
        if (o[k] !== undefined && !ok(o[k])) {
          drop(`${at}[${i}].${k}`, msg);
          delete o[k];
        }
      return o;
    }),
  fresh: true,
};
/* 台面 = 户型自带厨房的外观字段 + 自己的几何数值（depth / topH / h：validate 本来就报，不标 fresh，免得重复报） */
export const RUN_RULES: Rule[] = [
  ...KITCHEN_RULES,
  { key: 'fall', ok: inList(RUN_FALLS), msg: '瀑布边只能是 ' + RUN_FALLS.join(' / '), fresh: true },
  MODULES_RULE,
  { key: 'side', ok: (v) => v === 1 || v === -1, msg: '台面朝向必须是 1 / -1', fresh: true },
  { key: 'depth', msg: '台面深度超出范围', ...runNum(4, RUN_DEPTH_CM, 60) },
  { key: 'topH', msg: '台面高超出范围', ...runNum(8, RUN_TOPH_CM, 90) },
  { key: 'h', ok: (v) => isNum(v) && v > 0, msg: '柜体高必须是正数（ft）' },
];
const FLOORMAT_RULE: Rule = { key: 'floorMat', ok: matOk, msg: '整层地板预设名必须是 1–40 字符的文本' };
/* S28g：底图透明度（baseImage.opacity，0.05–1）—— 写坏了只修这个字段：数就夹进范围，不是数就丢掉；别的 baseImage 字段归 validate（必填，坏了整份读不动是 S7 的口径）。
   fresh 不设：validate 自己报 opacity（project.ts），这里只负责洗 */
export const BASEIMG_OPACITY = [0.05, 1] as const;
const baseImgOpOk = (v: unknown) =>
  v === undefined || (typeof v === 'number' && v >= BASEIMG_OPACITY[0] && v <= BASEIMG_OPACITY[1]);
function fixBaseImage(v: unknown, at: string, drop: (p: string, m: string) => void): unknown {
  if (!isObj(v)) return v;
  const o: Rec = { ...v };
  for (const k of ['opacity', 'fade'] as const) {
    const op = o[k];
    if (baseImgOpOk(op)) continue;
    if (typeof op === 'number' && Number.isFinite(op)) {
      const c = Math.min(BASEIMG_OPACITY[1], Math.max(BASEIMG_OPACITY[0], op));
      drop(`${at}.${k}`, `底图透明度 ${op} 超出 ${BASEIMG_OPACITY[0]}–${BASEIMG_OPACITY[1]}，已按 ${c}`);
      o[k] = c;
    } else {
      drop(`${at}.${k}`, '底图透明度必须是数，已去掉（按缺省显示）');
      delete o[k];
    }
  }
  return o;
}
const BASEIMG_RULE: Rule = {
  key: 'baseImage',
  ok: (v) => !isObj(v) || (baseImgOpOk(v.opacity) && baseImgOpOk(v.fade)),
  msg: '底图透明度必须是 0.05–1 的数',
  fix: fixBaseImage,
};
/* 住在几楼（env.floor，1–60 的整数）：写坏了只修这个字段 —— 数就取整、夹进范围，不是数就丢掉（= 自动）；preset / mode 归 validate */
export const ENV_FLOOR = [1, 60] as const;
const envFloorOk = (v: unknown) =>
  v === undefined || (Number.isInteger(v) && (v as number) >= ENV_FLOOR[0] && (v as number) <= ENV_FLOOR[1]);
const ENV_RULE: Rule = {
  key: 'env',
  ok: (v) => !isObj(v) || envFloorOk(v.floor),
  msg: '住在几楼必须是 1–60 的整数',
  fix: (v, at, drop) => {
    const o: Rec = { ...(v as Rec) };
    if (typeof o.floor === 'number' && Number.isFinite(o.floor)) {
      const c = Math.min(ENV_FLOOR[1], Math.max(ENV_FLOOR[0], Math.round(o.floor)));
      drop(`${at}.floor`, `住在几楼 ${o.floor} 不是 ${ENV_FLOOR[0]}–${ENV_FLOOR[1]} 的整数，已按 ${c}`);
      o.floor = c;
    } else {
      drop(`${at}.floor`, '住在几楼必须是整数，已去掉（按自动）');
      delete o.floor;
    }
    return o;
  },
};
/* 存下来的室内机位（doc.views，可选；不写 = 一个都没存）。x / y = 站位（ft，平面坐标），yaw / pitch = 朝向（度；yaw 0 = 朝 +y、90 = 朝 +x），
   fov = 视野（度），lv = 站在哪一层（没有楼层的户型不写），night = 夜里存的（只有 true 一种写法）。
   坏了的字段：能补缺省就补，没有坐标 / 朝向的整条丢掉；多于上限的丢掉后面的 */
export const VIEWS_MAX = 24;
export const VIEW_NAME_MAX = 30;
export const VIEW_FOV = [20, 110] as const;
export const VIEW_PITCH = 75;
const VIEW_KEYS = ['id', 'name', 'x', 'y', 'yaw', 'pitch', 'fov', 'lv', 'night'];
const VIEW_FAULTS: Array<[string, (v: Rec) => boolean, string]> = [
  ['id', (v) => isStr(v.id) && ID_RE.test(v.id), '机位 id 不合法'],
  ['name', (v) => strOk(v.name, VIEW_NAME_MAX), '机位名必须是 1–' + VIEW_NAME_MAX + ' 字的文本'],
  ['x', (v) => isNum(v.x) && Math.abs(v.x) <= 1e4, '机位没有合法的坐标'],
  ['y', (v) => isNum(v.y) && Math.abs(v.y) <= 1e4, '机位没有合法的坐标'],
  ['yaw', (v) => isNum(v.yaw) && Math.abs(v.yaw) <= 360, '机位朝向必须是 ±360 度以内的数'],
  ['pitch', (v) => isNum(v.pitch) && Math.abs(v.pitch) <= VIEW_PITCH, '机位俯仰必须在 ±' + VIEW_PITCH + ' 度以内'],
  ['fov', (v) => isNum(v.fov) && v.fov >= VIEW_FOV[0] && v.fov <= VIEW_FOV[1], '机位视野必须在 20–110 度之间'],
  ['lv', (v) => v.lv === undefined || (strOk(v.lv, 64) && v.lv !== ''), '机位所在楼层认不出'],
  ['night', (v) => v.night === undefined || v.night === true, 'night 只认 true；不写 = 白天'],
];
function walkViews(v: unknown, at: string, drop: (p: string, m: string) => void): Rec[] | undefined {
  if (!Array.isArray(v)) {
    drop(at, '机位列表必须是数组');
    return undefined;
  }
  const out: Rec[] = [];
  const ids = new Set<string>();
  v.forEach((raw, i) => {
    const p = `${at}[${i}]`;
    if (!isObj(raw)) {
      drop(p, '机位不是对象');
      return;
    }
    const bad = VIEW_FAULTS.filter((f) => !f[1](raw));
    for (const f of bad) drop(`${p}.${f[0]}`, f[2]);
    for (const k of Object.keys(raw)) if (!VIEW_KEYS.includes(k)) drop(`${p}.${k}`, '机位里认不出的键');
    if (bad.some((f) => ['x', 'y', 'yaw'].includes(f[0]))) return;
    if (out.length >= VIEWS_MAX) {
      drop(p, `最多存 ${VIEWS_MAX} 个机位`);
      return;
    }
    const o: Rec = {};
    for (const k of VIEW_KEYS) if (raw[k] !== undefined && !bad.some((f) => f[0] === k)) o[k] = raw[k];
    if (o.id !== undefined && ids.has(o.id as string)) {
      drop(`${p}.id`, '机位 id 重复');
      delete o.id;
    }
    if (o.id === undefined) {
      let n = 1;
      while (ids.has('v' + n) || v.some((e) => isObj(e) && e.id === 'v' + n)) n++;
      o.id = 'v' + n;
    }
    ids.add(o.id as string);
    if (o.name === undefined) o.name = '机位 ' + (out.length + 1);
    if (o.pitch === undefined) o.pitch = 0;
    if (o.fov === undefined) o.fov = 68;
    out.push(o);
  });
  return out.length ? out : undefined;
}
const VIEWS_RULE: Rule = {
  key: 'views',
  ok: (v) => {
    let n = 0;
    const r = walkViews(v, '', () => n++);
    return n === 0 && !!r;
  },
  msg: '机位列表是空的：一个都没存时不写这个字段',
  fix: (v, at, drop) => {
    if (Array.isArray(v) && !v.length) drop(at, '机位列表是空的：一个都没存时不写这个字段');
    return walkViews(v, at, drop);
  },
  fresh: true,
};
/** S29-02 / S28g：非当前层的外壳里能放的文档级字段只有 floorMat 与这一层的 baseImage（LEVEL_KEYS）；kitchenLook 只在顶层 */
const LEVEL_DOC_RULES: Rule[] = [FLOORMAT_RULE, BASEIMG_RULE];
const DOC_RULES: Rule[] = [
  FLOORMAT_RULE,
  BASEIMG_RULE,
  ENV_RULE,
  VIEWS_RULE,
  {
    key: 'kitchenLook',
    ok: (v) => isObj(v) && issuesOf(v, KITCHEN_RULES).length === 0,
    msg: '',
    fix: fixKitchenLook,
    fresh: true,
  },
];

function issuesOf(o: Rec, rules: Rule[]): string[] {
  const out: string[] = [];
  for (const r of rules) if (o[r.key] !== undefined && !r.ok(o[r.key], o)) out.push(r.key);
  return out;
}

function applyRules(
  o: Rec,
  rules: Rule[],
  at: string,
  drop: (path: string, msg: string) => void,
  fix: boolean,
  onlyFresh = false
): void {
  for (const r of rules) {
    if (onlyFresh && !r.fresh) continue;
    const v = o[r.key];
    if (v === undefined || r.ok(v, o)) continue;
    const p = `${at}.${r.key}`;
    if (!fix) {
      if (r.key === 'kitchenLook' && isObj(v)) {
        applyRules(v, KITCHEN_RULES, p, drop, false, false);
        continue;
      }
      if (r.fix) r.fix(v, p, drop);
      else drop(p, r.msg);
      continue;
    }
    if (r.fix) {
      const nv = r.fix(v, p, drop);
      if (nv === undefined) delete o[r.key];
      else o[r.key] = nv;
    } else {
      drop(p, r.msg);
      delete o[r.key];
    }
  }
}

const ENTITY_RULES: Array<[string, Rule[]]> = [
  ['rooms', ROOM_RULES],
  ['doors', DOOR_RULES],
  ['windows', WINDOW_RULES],
  ['fixtures', FIXTURE_RULES],
  ['runs', RUN_RULES],
  ['stairs', [RAIL]],
];

function walkContent(c: Rec, at: string, drop: (p: string, m: string) => void, fix: boolean, onlyFresh: boolean): void {
  for (const [k, rules] of ENTITY_RULES) {
    const arr = c[k];
    if (!Array.isArray(arr)) continue;
    arr.forEach((e, i) => {
      if (isObj(e)) applyRules(e, rules, `${at}${k}[${i}]`, drop, fix, onlyFresh);
    });
  }
}

/** validate 用：只报 S26 / S27 新字段（其余几条 validate 自己报，不重复）；当前层在顶层，别的楼层由 validate 逐层递归。 */
export function finishIssues(doc: unknown): FinishIssue[] {
  const out: FinishIssue[] = [];
  if (!isObj(doc)) return out;
  const drop = (path: string, message: string) => out.push({ path, message });
  walkContent(doc, '', drop, false, true);
  applyRules(doc, DOC_RULES, '', drop, false, true);
  return out.map((e) => ({ path: e.path.replace(/^\./, ''), message: e.message }));
}

/** 洗一份文档（就地改）：可选的装修 / 外观字段坏了就丢掉（只丢那个字段或那一面墙），返回丢了哪些。
    当前层在顶层，别的楼层在 levels[i] 里（ADR-0007），都洗。不认识的键、必填字段一律不碰（那是 validate 的事）。 */
export function sanitizeDoc(doc: unknown): FinishIssue[] {
  const out: FinishIssue[] = [];
  if (!isObj(doc)) return out;
  const drop = (path: string, message: string) => out.push({ path: path.replace(/^\./, ''), message });
  walkContent(doc, '', drop, true, false);
  applyRules(doc, DOC_RULES, '', drop, true, false);
  if (Array.isArray(doc.levels))
    doc.levels.forEach((lv, i) => {
      if (!isObj(lv) || lv.id === doc.level) return;
      walkContent(lv, `levels[${i}].`, drop, true, false);
      applyRules(lv, LEVEL_DOC_RULES, `levels[${i}]`, drop, true, false); // S29-02：以前别的层只洗内容，坏 floorMat 让整份存档读不动
    });
  return out;
}

/* =====================================================================
   自定义目录 / 已摆家具（S28-25 ③）：customCat 和 items 来自存档、完整备份、导入方案三条路，
   以前原样 concat：null 让 catalogAll 崩、名字里的 <img onerror> 被拼进 innerHTML 执行。
   这里逐条洗：字符串限长、尺寸限范围、颜色必须 #hex、链接必须 http(s)、丢掉 null。
   ===================================================================== */
/* 存档里自定义条目的宽 / 深 / 高的范围 = 目录条目的范围（src/catalog/schema.ts 的 ENTRY_MIN_CM–ENTRY_MAX_CM，vitest 核对两边相等）：
   目录里本来就有 1cm 厚的地毯、2.5cm 深的挂画。S28f-1 复核第 1 轮 R1-04 / F2：以前这里是 5cm，「做一件我家的同款」把 MORUM 地毯夹成 5cm 厚、
   PJÄTTERYD 挂画夹成 5cm 深，检视面板也填不回去。 */
export const CUSTOM_MIN_CM = 1;
export const CUSTOM_MAX_CM = 1200;
/* 用户**填**的（「＋ 加一件目录里没有的」表单、检视面板的尺寸框）仍从 5cm 起（bug 猎 #41：一个笔误 0.1cm 的件看不见、点不中、删不掉）；
   同款那一维的原件本来就比 5cm 薄时，从原件那一维起（customCmFromInput 的 minCm） */
export const CUSTOM_INPUT_MIN_CM = 5;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const KIND_RE = /^[a-z][A-Za-z0-9]{0,31}$/;
/* 名字 / 分类：首尾不许有空白（sanitize 去掉首尾空白、validate 报，JSON Schema 用这个 pattern；中间可以有换行） */
const TRIMMED_PATTERN = '^\\S([\\s\\S]*\\S)?$';

/* S28-11（research/17 §2.2）：每件家具的状态 —— 要买（缺省，不写）/ 已有 / 候选。
   缺省不写 ⇒ 旧存档一个字节不变、外观不变；只有这两个值是合法的（别的值 sanitize 丢掉、validate 报出来）。 */
export const ITEM_STATUS = ['own', 'maybe'] as const;
export type ItemStatus = (typeof ITEM_STATUS)[number];
export const itemStatusOk = (v: unknown): v is ItemStatus => v === 'own' || v === 'maybe';

/** 自己填的价（可选；没有 = 用目录价）：v = 金额，cur = 填的时候的币种 */
export const ITEM_PRICE_MAX = 1e6;
export const itemPriceOk = (p: unknown): boolean =>
  isObj(p) &&
  isNum(p.v) &&
  p.v > 0 &&
  p.v < ITEM_PRICE_MAX &&
  (p.cur === 'usd' || p.cur === 'cad') &&
  Object.keys(p).length === 2;

/* S28-12：「做一件我家的同款」从目录件拷过来的外观参数（kind / model 照旧，见 sanitizeCustomEntry）——
   只是让同款长得和原件一样；界面上能改的只有宽 / 深 / 高与「长得像」（不做部件配置 = 不做参数化家具，ADR-0006 §5）。 */
export const SEAT_CM: readonly [number, number] = [5, 300];
const WOOD_RE = /^[a-z]{2,16}$/;
const seatOk = (v: unknown): v is number => isNum(v) && v >= SEAT_CM[0] && v <= SEAT_CM[1];
/* S28f-1 复核第 1 轮 R1-03：同款还要带上原件的光参数与缺省离地 —— 落地灯的同款以前亮度 6000 → 800lm、色温 4000 → 3000K、
   「色温 / 亮度」两行控件也没了；电视 / 挂画的同款从目录卡片再摆一件会落在地上。范围：色温 1000–10000K、亮度 1–100000lm、
   缺省离地 0–300cm（= 目录条目的 z，src/catalog/schema.ts）；dimmable 只认 true（不写 = 不可调光） */
export const ENTRY_CCT_K: readonly [number, number] = [1000, 10000];
export const ENTRY_LUM: readonly [number, number] = [1, 100000];
export const ENTRY_Z_CM: readonly [number, number] = [0, 300];
const inRange = (v: unknown, r: readonly [number, number]): v is number => isNum(v) && v >= r[0] && v <= r[1];
/* R1-04：同款记下原件的目录尺寸（base = {w, d, h}）—— 3D 用原件的模型按原件的尺寸建、再按「填的 ÷ 原件」缩放：尺寸没改 = 与原件逐顶点相同。
   复核第 2 轮 R2-03：base 只认 w / d / h 三个键（多出来的键 sanitize 丢掉并计一处、validate 报、JSON Schema 不收） */
const BASE_DIM_KEYS = ['w', 'd', 'h'] as const;
const baseNumsOk = (v: unknown): v is Rec =>
  isObj(v) && BASE_DIM_KEYS.every((k) => isNum(v[k]) && v[k] >= CUSTOM_MIN_CM && v[k] <= CUSTOM_MAX_CM);
const baseOk = (v: unknown): v is Rec =>
  baseNumsOk(v) && Object.keys(v).every((k) => (BASE_DIM_KEYS as readonly string[]).includes(k));
/* 复核第 2 轮 R2-03 / N3：自定义条目认得的键（customCat 里的条目另有 id；旧版内嵌在家具上的 custom 没有 id）。
   别的键：sanitize 丢掉并计一处「认不出」⇔ validate 报 ⇔ JSON Schema 不收（additionalProperties: false）；值是 undefined 的键 = 没有（JSON 写不出来） */
export const ENTRY_KEYS = [
  'cat',
  'name',
  'w',
  'd',
  'h',
  'color',
  'kind',
  'price',
  'priceCA',
  'url',
  'img',
  'note',
  'model',
  'color2',
  'wood',
  'seatH',
  'seat',
  'glassShelf',
  'spShelves',
  'cct',
  'lum',
  'dimmable',
  'z',
  'base',
] as const;
const ENTRY_KEY_SET = new Set<string>(ENTRY_KEYS);
const unknownKeys = (raw: Rec, withId: boolean): string[] =>
  Object.keys(raw).filter((k) => raw[k] !== undefined && !ENTRY_KEY_SET.has(k) && !(withId && k === 'id'));
/* 名字 / 分类的上限（sanitize 截、validate 报、JSON Schema 的 maxLength；表单的名字框 #cfName maxlength 同一个数） */
export const CUSTOM_NAME_MAX = 140;
export const CUSTOM_CAT_MAX = 60;
/* S28f-1 复核第 3 轮 R3-04：家具存档（furnitureSchema）里的字符串长度一律按码点数 —— BMP 以外的字（emoji）算 1 个，不是 2 个 UTF-16 码元，
   与 JSON Schema 的 maxLength 同一个口径；截断按码点截，不把代理对劈开（以前 slice 按码元：名字截在 emoji 中间，留下一个落单的高代理，
   140 个 emoji 的名字 sanitize 截成 70 个、validate 报超长、JSON Schema 却收下）。表单 / 方案名输入框的 maxlength 按码元数，比这里严，不冲突 */
const isHiSur = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLoSur = (c: number) => c >= 0xdc00 && c <= 0xdfff;
/** 码点数（落单的代理各算 1 个，与 [...s].length 相同） */
export function cpLen(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++, n++)
    if (isHiSur(s.charCodeAt(i)) && i + 1 < s.length && isLoSur(s.charCodeAt(i + 1))) i++;
  return n;
}
/** 不超过 max 个码点（码元数 ≤ max 时一定不超过：1.5MB 的 data: 图片不用逐字数） */
export const cpFits = (s: string, max: number): boolean => s.length <= max || (s.length <= 2 * max && cpLen(s) <= max);
/** 前 max 个码点 */
export function cpSlice(s: string, max: number): string {
  if (s.length <= max) return s;
  let i = 0;
  for (let n = 0; n < max && i < s.length; n++)
    i += isHiSur(s.charCodeAt(i)) && i + 1 < s.length && isLoSur(s.charCodeAt(i + 1)) ? 2 : 1;
  return s.slice(0, i);
}
const clampCm = (v: unknown, dflt: number | null): number | null => {
  if (!isNum(v)) return dflt;
  return Math.min(CUSTOM_MAX_CM, Math.max(CUSTOM_MIN_CM, v));
};
/* 复核第 2 轮 ADV2-06：截完再去掉尾部空白（截在空格 / 换行上时，留下的尾巴 validate 不收 —— sanitize 出来的东西必须过 validate）。
   复核第 3 轮 R3-04：按码点截（cpSlice） */
const shortStr = (v: unknown, max: number): string | null => {
  if (!isStr(v)) return null;
  const t = v.trim();
  return t ? cpSlice(t, max).trimEnd() : null;
};
/** 自定义家具的名字：表单「添加」与存档读回来同一条清洗规则（去首尾空白、截到 CUSTOM_NAME_MAX 再去尾部空白；空 = null） */
export const cleanCustomName = (v: unknown): string | null => shortStr(v, CUSTOM_NAME_MAX);

/** 自定义家具的图片地址（S28b 复核 R1-01）：用户在「自定义家具」里填的值与存档里读回来的值用同一条规则（#cfAdd 也调它）。
    放行 http(s) / file / blob / data:image 与相对路径（sofa.png、img/sofa.png）；括号、引号、空格都是合法网址里会有的（维基百科的文件名常见括号）——
    不靠拒收防注入，渲染端（app.html cssUrl）一律加引号并转义。只丢真正的坏值：别的协议（javascript: 等）、尖括号、控制字符、
    超长（data: 图上限 1.5MB = 存储镜像上限量级；其余 8KB）。 */
export function imgOk(v: unknown): v is string {
  if (!isStr(v) || !v) return false;
  if (!cpFits(v, /^data:/i.test(v) ? 1500000 : 8192)) return false; // 复核第 3 轮 R3-04：按码点
  if (/[<>\u0000-\u001f\u007f]/.test(v)) return false;
  /* 带协议的只认这几种；不带协议的是相对路径（与 app.html 同一个文件夹里的 sofa.png 也算） */
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return /^(https?:|file:|data:image\/|blob:)/i.test(v);
  return true;
}

/** 一条自定义目录条目：认不出 id / 宽深 → null（丢掉）；其余字段洗成合法值或删掉。
    S28b 复核第 2 轮 N1：fix（可选）记下「整条留着、但被删掉 / 夹值 / 换成缺省」的字段数 —— 文件里有这个字段、而洗完的值和它不一样才算一处
    （缺省补上的不算：没写颜色就用缺省色不是「认不出」）。名字 / 分类只是去掉首尾空格不算。 */
export function sanitizeCustomEntry(raw: unknown, fix?: { n: number }): Rec | null {
  if (!isObj(raw) || !isStr(raw.id) || !ID_RE.test(raw.id)) return null;
  const w = clampCm(raw.w, null),
    d = clampCm(raw.d, null);
  if (w === null || d === null) return null;
  const o: Rec = {
    id: raw.id,
    cat: shortStr(raw.cat, CUSTOM_CAT_MAX) || '自定义',
    name: shortStr(raw.name, CUSTOM_NAME_MAX) || '自定义家具',
    w,
    d,
    h: clampCm(raw.h, 75) as number,
    color: hexOk(raw.color) ? raw.color : '#8a7d6b',
    kind: isStr(raw.kind) && /^[a-z][A-Za-z0-9]{0,31}$/.test(raw.kind) ? raw.kind : 'box',
  };
  for (const k of ['price', 'priceCA'])
    if (isNum(raw[k]) && (raw[k] as number) >= 0 && (raw[k] as number) < 1e6) o[k] = raw[k];
  if (isStr(raw.url) && /^https?:\/\//i.test(raw.url) && cpFits(raw.url, 2000)) o.url = raw.url;
  o.img = imgOk(raw.img) ? raw.img : null;
  if (isStr(raw.note) && cpFits(raw.note, 400)) o.note = raw.note;
  if (isStr(raw.model) && ID_RE.test(raw.model)) o.model = raw.model;
  /* S28-12：同款的外观参数（认不出就丢，不连坐整条） */
  if (hexOk(raw.color2)) o.color2 = raw.color2;
  if (isStr(raw.wood) && WOOD_RE.test(raw.wood)) o.wood = raw.wood;
  for (const k of ['seatH', 'seat']) if (seatOk(raw[k])) o[k] = raw[k];
  if (raw.glassShelf === true) o.glassShelf = true;
  if (raw.spShelves === 1) o.spShelves = 1;
  /* R1-03 / R1-04：同款的光参数、缺省离地、原件尺寸 */
  if (inRange(raw.cct, ENTRY_CCT_K)) o.cct = raw.cct;
  if (inRange(raw.lum, ENTRY_LUM)) o.lum = raw.lum;
  if (raw.dimmable === true) o.dimmable = true;
  if (inRange(raw.z, ENTRY_Z_CM)) o.z = raw.z;
  if (baseNumsOk(raw.base)) o.base = { w: raw.base.w, d: raw.base.d, h: raw.base.h }; // 多出来的键丢掉、三个尺寸留着（复核第 2 轮 R2-03）
  if (fix) {
    const has = (k: string) => raw[k] !== undefined && raw[k] !== null && raw[k] !== '';
    for (const k of [
      'w',
      'd',
      'h',
      'color',
      'kind',
      'price',
      'priceCA',
      'url',
      'img',
      'note',
      'model',
      'color2',
      'wood',
      'seatH',
      'seat',
      'glassShelf',
      'spShelves',
      'cct',
      'lum',
      'dimmable',
      'z',
    ])
      if (has(k) && o[k] !== raw[k]) fix.n++;
    /* 复核第 2 轮 R2-03：base 逐个比 w / d / h（以前按 JSON.stringify 比：只是键序不同也算一处「认不出」），多出来的键算一处 */
    if (
      has('base') &&
      !(baseOk(raw.base) && o.base && BASE_DIM_KEYS.every((k) => (o.base as Rec)[k] === (raw.base as Rec)[k]))
    )
      fix.n++;
    fix.n += unknownKeys(raw, true).length;
    for (const k of ['cat', 'name'] as const) {
      const v = raw[k];
      if (has(k) && (!isStr(v) || !v.trim() || v.trim() !== o[k])) fix.n++;
    }
  }
  return o;
}

/** S28-12：「宽 / 深 / 高」一个框的输入（检视面板里自定义件的尺寸，onchange 走这里）→ cm。
    unit = 界面长度单位（cm / in：英尺单位下按英寸填，与「离地」同一个口径）；取到 0.1cm；
    超出 CUSTOM_MIN_CM–CUSTOM_MAX_CM / 不是数 = 拒收并说清（与 #cfAdd 同一个范围）。vitest 的遍历断言喂坏值走的就是这一条。 */
export function customCmFromInput(
  raw: unknown,
  unit: 'cm' | 'in',
  minCm: number = CUSTOM_INPUT_MIN_CM
): { ok: true; cm: number } | { ok: false; why: string } {
  /* 复核第 1 轮 R1-04：下限 = minCm（同款那一维原件比 5cm 薄时传原件那一维），只能落在存档下限与 5cm 之间 */
  const min = Math.min(CUSTOM_INPUT_MIN_CM, Math.max(CUSTOM_MIN_CM, isNum(minCm) ? minCm : CUSTOM_INPUT_MIN_CM));
  const t = raw == null ? '' : String(raw).trim();
  const n = t ? Number(t) : NaN;
  const lo = unit === 'in' ? Math.ceil((min / 2.54) * 10) / 10 : min;
  const hi = unit === 'in' ? Math.floor((CUSTOM_MAX_CM / 2.54) * 10) / 10 : CUSTOM_MAX_CM;
  const why = '宽 / 深 / 高要在 ' + lo + '–' + hi + (unit === 'in' ? ' 英寸' : ' cm') + ' 之间';
  if (!Number.isFinite(n)) return { ok: false, why };
  /* 英寸留 3 位小数：先取整到毫米的话 36.25″ 读回来是 36.3″ */
  const cm = unit === 'in' ? Math.round(n * 2.54 * 1000) / 1000 : Math.round(n * 10) / 10;
  if (!(cm >= min && cm <= CUSTOM_MAX_CM)) return { ok: false, why };
  return { ok: true, cm };
}

/** 自定义目录：丢掉 null / 认不出的、同 id 只留第一条。返回 {list, dropped, fixed}（fixed = 整条留着但洗掉 / 夹值的字段数，N1）。 */
export function sanitizeCustomCat(raw: unknown): { list: Rec[]; dropped: number; fixed: number } {
  const arr = Array.isArray(raw) ? raw : [];
  const list: Rec[] = [];
  const seen = new Set<string>();
  let fixed = 0;
  for (const c of arr) {
    const fix = { n: 0 };
    const e = sanitizeCustomEntry(c, fix);
    if (!e || seen.has(e.id as string)) continue;
    seen.add(e.id as string);
    list.push(e);
    fixed += fix.n;
  }
  return { list, dropped: arr.length - list.length, fixed };
}

/** 已摆的家具：没有坐标的丢掉（放不回图上）；uid 坏了 / 重复就重新编一个（不丢这件，也不算「认不出」：编号是内部的）；
    ref 必须是合法 id，custom 走自定义条目的洗法，颜色必须 #hex。fixed = 被删掉 / 改写的字段数（N1）。 */
export function sanitizeItems(raw: unknown): { list: Rec[]; dropped: number; fixed: number } {
  const arr = Array.isArray(raw) ? raw : [];
  const list: Rec[] = [];
  const used = new Set<number>();
  const renumber: Rec[] = [];
  const fix = { n: 0 };
  for (const it of arr) {
    if (!isObj(it) || !isNum(it.x) || !isNum(it.y)) continue;
    const o: Rec = { ...it };
    if (!isNum(o.uid) || used.has(o.uid as number)) renumber.push(o);
    else used.add(o.uid as number);
    if (o.ref !== undefined && !(isStr(o.ref) && ID_RE.test(o.ref))) {
      delete o.ref;
      fix.n++;
    }
    if (o.custom !== undefined) {
      /* 复核第 2 轮 R2-03：旧版内嵌件没有 id —— 带了 id 是一个认不出的键（丢掉、计一处）；以前拿它当条目 id，认不出时整件 custom 被丢掉 */
      const c = isObj(o.custom) ? sanitizeCustomEntry({ ...o.custom, id: 'custom' }, fix) : null;
      if (c && isObj(o.custom) && o.custom.id !== undefined) fix.n++;
      if (c) {
        delete c.id;
        o.custom = c;
      } else {
        delete o.custom;
        fix.n++;
      }
    }
    if (o.color !== undefined && !hexOk(o.color)) {
      delete o.color;
      fix.n++;
    }
    if (o.rot !== undefined && !isNum(o.rot)) {
      o.rot = 0;
      fix.n++;
    }
    if (o.lv !== undefined && !(isStr(o.lv) && cpFits(o.lv, 64))) {
      delete o.lv;
      fix.n++;
    }
    if (o.st !== undefined && !itemStatusOk(o.st)) {
      delete o.st; // S28-11：认不出的状态 = 要买（缺省），这件照收
      fix.n++;
    }
    if (o.paid !== undefined && o.paid !== true) {
      delete o.paid; // 已买只有 true 一种写法
      fix.n++;
    }
    if (o.flip !== undefined && o.flip !== true) {
      delete o.flip; // 左右翻转只有 true 一种写法；没翻 = 不写
      fix.n++;
    }
    if (o.myPrice !== undefined && !itemPriceOk(o.myPrice)) {
      delete o.myPrice; // 认不出的价 = 用目录价，这件照收
      fix.n++;
    }
    list.push(o);
  }
  let next = Math.max(0, ...used) + 1;
  for (const o of renumber) o.uid = next++;
  return { list, dropped: arr.length - list.length, fixed: fix.n };
}

/* ---------------------------------------------------------------------
   S28f：家具存档（items / customCat）的 validate —— 与上面两个 sanitize、下面的 furnitureSchema 读同一组规则：
   validate 报出来的 = sanitize 会改掉 / 丢掉的（缺省值补上不算：没写颜色就用缺省色、没写高就用 75cm 不是「坏」）。
   用处：界面上每个改家具 / 自定义目录 / 预算的数值框走完 onchange 后，存档必须仍过这一关（bench 第 72 节遍历）。
   --------------------------------------------------------------------- */
const strOk = (v: unknown, max: number): boolean => isStr(v) && v.trim() === v && v.length > 0 && cpFits(v, max);
const cmOk = (v: unknown): boolean => isNum(v) && v >= CUSTOM_MIN_CM && v <= CUSTOM_MAX_CM;
const moneyOk = (v: unknown): boolean => isNum(v) && v >= 0 && v < 1e6;

/** 一条自定义目录条目（也用在旧件内嵌的 custom 上：那时没有 id，传 needId=false） */
export function validateCustomEntry(raw: unknown, path = 'customCat[0]', needId = true): FinishIssue[] {
  const out: FinishIssue[] = [];
  const bad = (k: string, message: string) => out.push({ path: path + (k ? '.' + k : ''), message });
  if (!isObj(raw)) {
    bad('', '不是对象');
    return out;
  }
  if (needId && !(isStr(raw.id) && ID_RE.test(raw.id))) bad('id', 'id 认不出');
  for (const k of ['w', 'd']) if (!cmOk(raw[k])) bad(k, '要在 ' + CUSTOM_MIN_CM + '–' + CUSTOM_MAX_CM + ' cm 之间');
  if (raw.h !== undefined && !cmOk(raw.h)) bad('h', '要在 ' + CUSTOM_MIN_CM + '–' + CUSTOM_MAX_CM + ' cm 之间');
  if (raw.cat !== undefined && !strOk(raw.cat, CUSTOM_CAT_MAX)) bad('cat', '分类名空 / 超长');
  if (raw.name !== undefined && !strOk(raw.name, CUSTOM_NAME_MAX)) bad('name', '名字空 / 超长');
  if (raw.color !== undefined && !hexOk(raw.color)) bad('color', '颜色不是 #hex');
  if (raw.kind !== undefined && !(isStr(raw.kind) && KIND_RE.test(raw.kind))) bad('kind', 'kind 认不出');
  for (const k of ['price', 'priceCA'])
    if (raw[k] !== undefined && !moneyOk(raw[k])) bad(k, '价格要在 0–1,000,000 之间');
  if (raw.url !== undefined && !(isStr(raw.url) && /^https?:\/\//i.test(raw.url) && cpFits(raw.url, 2000)))
    bad('url', '链接只认 http(s)');
  if (raw.img !== undefined && raw.img !== null && !imgOk(raw.img)) bad('img', '图片地址认不出');
  if (raw.note !== undefined && !(isStr(raw.note) && cpFits(raw.note, 400))) bad('note', '备注不是文字 / 超长');
  if (raw.model !== undefined && !(isStr(raw.model) && ID_RE.test(raw.model))) bad('model', 'model 认不出');
  if (raw.color2 !== undefined && !hexOk(raw.color2)) bad('color2', '颜色不是 #hex');
  if (raw.wood !== undefined && !(isStr(raw.wood) && WOOD_RE.test(raw.wood))) bad('wood', '木种认不出');
  for (const k of ['seatH', 'seat'])
    if (raw[k] !== undefined && !seatOk(raw[k])) bad(k, '座高要在 ' + SEAT_CM[0] + '–' + SEAT_CM[1] + ' cm 之间');
  if (raw.glassShelf !== undefined && raw.glassShelf !== true) bad('glassShelf', '只认 true');
  if (raw.spShelves !== undefined && raw.spShelves !== 1) bad('spShelves', '只认 1');
  if (raw.cct !== undefined && !inRange(raw.cct, ENTRY_CCT_K))
    bad('cct', '色温要在 ' + ENTRY_CCT_K[0] + '–' + ENTRY_CCT_K[1] + 'K 之间');
  if (raw.lum !== undefined && !inRange(raw.lum, ENTRY_LUM))
    bad('lum', '亮度要在 ' + ENTRY_LUM[0] + '–' + ENTRY_LUM[1] + 'lm 之间');
  if (raw.dimmable !== undefined && raw.dimmable !== true) bad('dimmable', '只认 true');
  if (raw.z !== undefined && !inRange(raw.z, ENTRY_Z_CM))
    bad('z', '缺省离地要在 ' + ENTRY_Z_CM[0] + '–' + ENTRY_Z_CM[1] + ' cm 之间');
  if (raw.base !== undefined && !baseOk(raw.base))
    bad('base', '原件尺寸要是 {w, d, h}（' + CUSTOM_MIN_CM + '–' + CUSTOM_MAX_CM + ' cm，没有别的键）');
  for (const k of unknownKeys(raw, needId)) bad(k, '认不出的字段（读进来时会被丢掉）');
  return out;
}

/** 自定义目录：不是数组 / 某条坏了 / 同 id 两条（sanitize 只留第一条）都报 */
export function validateCustomCat(raw: unknown, base = 'customCat'): FinishIssue[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [{ path: base, message: '不是数组' }];
  const out: FinishIssue[] = [];
  const seen = new Set<string>();
  raw.forEach((c, i) => {
    const p = base + '[' + i + ']';
    out.push(...validateCustomEntry(c, p));
    if (isObj(c) && isStr(c.id)) {
      if (seen.has(c.id)) out.push({ path: p + '.id', message: 'id 重复（只留第一条）' });
      seen.add(c.id);
    }
  });
  return out;
}

/** 已摆的家具（某一套方案的 items）：sanitizeItems 会丢掉 / 改写的都报（含 S28-11 的状态） */
export function validateItems(raw: unknown, base = 'items'): FinishIssue[] {
  if (!Array.isArray(raw)) return [{ path: base, message: '不是数组' }];
  const out: FinishIssue[] = [];
  const uids = new Set<number>();
  raw.forEach((it, i) => {
    const p = base + '[' + i + ']';
    if (!isObj(it)) {
      out.push({ path: p, message: '不是对象' });
      return;
    }
    if (!isNum(it.x) || !isNum(it.y)) out.push({ path: p, message: '没有坐标' });
    if (!isNum(it.uid)) out.push({ path: p + '.uid', message: '编号不是数' });
    else if (uids.has(it.uid)) out.push({ path: p + '.uid', message: '编号重复' });
    else uids.add(it.uid);
    if (it.ref !== undefined && !(isStr(it.ref) && ID_RE.test(it.ref)))
      out.push({ path: p + '.ref', message: 'ref 认不出' });
    if (it.custom !== undefined) out.push(...validateCustomEntry(it.custom, p + '.custom', false));
    if (it.color !== undefined && !hexOk(it.color)) out.push({ path: p + '.color', message: '颜色不是 #hex' });
    if (it.rot !== undefined && !isNum(it.rot)) out.push({ path: p + '.rot', message: '角度不是数' });
    if (it.lv !== undefined && !(isStr(it.lv) && cpFits(it.lv, 64)))
      out.push({ path: p + '.lv', message: '楼层认不出' });
    if (it.st !== undefined && !itemStatusOk(it.st))
      out.push({ path: p + '.st', message: '状态只认 own（已有）/ maybe（候选）；不写 = 要买' });
    if (it.paid !== undefined && it.paid !== true)
      out.push({ path: p + '.paid', message: '已买只认 true；不写 = 还没买' });
    if (it.flip !== undefined && it.flip !== true)
      out.push({ path: p + '.flip', message: '左右翻转只认 true；不写 = 没翻' });
    if (it.myPrice !== undefined && !itemPriceOk(it.myPrice))
      out.push({ path: p + '.myPrice', message: '自己填的价要是 {v: 大于 0, cur: usd | cad}' });
  });
  return out;
}

/** S28f：家具存档的 JSON Schema（items + customCat；方案 lay 的那一段在 src/storage/layouts.ts 的 layoutsSchema）。
    与上面 validate / sanitize 读同一组常量。 */
export function furnitureSchema(): Record<string, unknown> {
  const CM = { type: 'number', minimum: CUSTOM_MIN_CM, maximum: CUSTOM_MAX_CM };
  const MONEY = { type: 'number', minimum: 0, exclusiveMaximum: 1e6 };
  const ID = { type: 'string', pattern: ID_RE.source };
  const SEAT = { type: 'number', minimum: SEAT_CM[0], maximum: SEAT_CM[1] };
  const IMG_BAD = '<>\\u0000-\\u001f\\u007f';
  const entryProps = {
    cat: { type: 'string', minLength: 1, maxLength: CUSTOM_CAT_MAX, pattern: TRIMMED_PATTERN },
    name: { type: 'string', minLength: 1, maxLength: CUSTOM_NAME_MAX, pattern: TRIMMED_PATTERN },
    w: CM,
    d: CM,
    h: CM,
    color: S_HEX,
    kind: { type: 'string', pattern: KIND_RE.source },
    price: MONEY,
    priceCA: MONEY,
    url: { type: 'string', pattern: '^[Hh][Tt][Tt][Pp][Ss]?://', maxLength: 2000 },
    /* 与 imgOk 同一口径（复核第 1 轮 ADV1-11）：data:image/ 最长 1.5MB；带协议的只认 http(s) / file / blob；不带协议的 = 相对路径；不许尖括号 / 控制字符 */
    img: {
      anyOf: [
        { type: 'null' },
        { type: 'string', maxLength: 1500000, pattern: '^[Dd][Aa][Tt][Aa]:[Ii][Mm][Aa][Gg][Ee]/[^' + IMG_BAD + ']*$' },
        {
          type: 'string',
          minLength: 1,
          maxLength: 8192,
          pattern:
            '^(?:(?:[Hh][Tt][Tt][Pp][Ss]?|[Ff][Ii][Ll][Ee]|[Bb][Ll][Oo][Bb]):[^' +
            IMG_BAD +
            ']*|(?![A-Za-z][A-Za-z0-9+.-]*:)[^' +
            IMG_BAD +
            ']+)$',
        },
      ],
    },
    note: { type: 'string', maxLength: 400 },
    model: ID,
    color2: S_HEX,
    wood: { type: 'string', pattern: WOOD_RE.source },
    seatH: SEAT,
    seat: SEAT,
    glassShelf: { const: true },
    spShelves: { const: 1 },
    cct: { type: 'number', minimum: ENTRY_CCT_K[0], maximum: ENTRY_CCT_K[1] },
    lum: { type: 'number', minimum: ENTRY_LUM[0], maximum: ENTRY_LUM[1] },
    dimmable: { const: true },
    z: { type: 'number', minimum: ENTRY_Z_CM[0], maximum: ENTRY_Z_CM[1] },
    base: {
      type: 'object',
      required: ['w', 'd', 'h'],
      properties: { w: CM, d: CM, h: CM },
      additionalProperties: false,
    },
  };
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'MiniDen furniture archive (items + customCat)',
    description:
      'JSON Schema（draft-07）写不出来的跨字段规则由 validateItems / validateCustomCat 报、sanitizeItems / sanitizeCustomCat 改：' +
      'items[].uid 不许重复（重复的重新编号）；customCat[].id 不许重复（只留第一条）。' +
      '自定义条目（customCat[] 与 items[].custom）和 base 只认列出来的键（additionalProperties: false）：别的键 sanitize 丢掉并计一处、validate 报；' +
      'items[] 本身的其他键原样保留（sanitize 不动、validate 不报）。' +
      '字符串长度（maxLength）按码点数，sanitize 按码点截（emoji 算 1 个字，不劈开代理对）',
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['uid', 'x', 'y'],
          properties: {
            uid: { type: 'number' },
            ref: ID,
            custom: { type: 'object', required: ['w', 'd'], properties: entryProps, additionalProperties: false },
            x: { type: 'number' },
            y: { type: 'number' },
            rot: { type: 'number' },
            color: S_HEX,
            lv: { type: 'string', maxLength: 64 },
            st: { enum: ITEM_STATUS.slice() },
            flip: { const: true },
            paid: { const: true },
            myPrice: {
              type: 'object',
              required: ['v', 'cur'],
              additionalProperties: false,
              properties: {
                v: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: ITEM_PRICE_MAX },
                cur: { enum: ['usd', 'cad'] },
              },
            },
          },
        },
      },
      customCat: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'w', 'd'],
          properties: { id: ID, ...entryProps },
          additionalProperties: false,
        },
      },
    },
  };
}

/* =====================================================================
   JSON Schema 片段（projectSchema 用）：与上面的字段表读同一组常量，改一处两边一起变。
   ===================================================================== */
const HEX_PATTERN = '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$';
const S_HEX = { type: 'string', pattern: HEX_PATTERN };
const S_WOOD_OR_HEX = { type: 'string', pattern: '^(#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})|wood:[a-z]{2,16})$' };
const S_BASE = {
  type: 'object',
  required: ['c', 'h'],
  properties: {
    c: { anyOf: [{ enum: BASE_KEYS.slice() }, S_HEX] },
    h: { type: 'number', minimum: 2, maximum: 30 },
    st: { enum: ['flat', 'profile'] },
  },
};
const S_WAINS = {
  type: 'object',
  required: ['st', 'h', 'c'],
  properties: { st: { enum: WAINS_STYLES.slice() }, h: { type: 'number', minimum: 30, maximum: 200 }, c: S_HEX },
};
const S_TILE = {
  type: 'object',
  required: ['mat'],
  properties: {
    mat: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' },
    h: { enum: TILE_HEIGHTS.slice() },
    lay: { type: 'string', pattern: '^\\w{1,12}$' },
    grout: { type: 'string', pattern: '^\\w{1,12}$' },
  },
};
const S_PT = { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } };
const S_PAPER = { type: 'string', pattern: '^paper:\\w{1,40}:\\d$' };
const S_UPPER = {
  type: 'object',
  required: ['h'],
  properties: {
    h: { type: 'number', minimum: 0, maximum: 200 },
    gap: { type: 'number', minimum: 0, maximum: 200 },
    c: { anyOf: [{ const: 'same' }, S_HEX] },
  },
};
const S_HW = { enum: HW_IDS.slice() };
const S_RUN_LOOK = {
  door: S_WOOD_OR_HEX,
  panel: { enum: RUN_PANELS.slice() },
  top: { enum: RUN_TOPS.slice() },
  upper: S_UPPER,
  hw: S_HW,
};

export function finishSchemaProps(): Record<string, Record<string, unknown>> {
  return {
    room: {
      void: { type: 'boolean' },
      rail: { enum: RAILS.slice() },
      merged: { enum: ['kept', 'gone'] },
      floor: {
        type: 'object',
        required: ['mat'],
        properties: {
          mat: { type: 'string', minLength: 1, maxLength: 40 },
          angle: { type: 'number' },
          lay: { enum: FLOOR_LAYS.slice() },
        },
      },
      wallPaper: S_PAPER,
      tile: S_TILE,
      faces: {
        type: 'array',
        items: {
          type: 'object',
          required: ['a', 'b'],
          properties: {
            a: S_PT,
            b: S_PT,
            wall: {
              anyOf: [
                { type: 'object', required: ['color'], properties: { color: S_HEX } },
                { type: 'object', required: ['paper'], properties: { paper: S_PAPER } },
              ],
            },
            tile: { anyOf: [{ type: 'null' }, S_TILE] },
            base: { anyOf: [{ type: 'null' }, S_BASE] },
            wains: { anyOf: [{ type: 'null' }, S_WAINS] },
          },
        },
      },
      base: { anyOf: [{ type: 'null' }, S_BASE] },
      ceil: { anyOf: [{ const: 'wall' }, S_HEX] },
      wains: { anyOf: [{ type: 'null' }, S_WAINS] },
      hw: S_HW,
    },
    door: {
      color: { anyOf: [{ const: '' }, S_WOOD_OR_HEX] },
      panel: { enum: DOOR_PANELS.slice() },
      h: { type: 'number', minimum: DOOR_H_FT[0], maximum: DOOR_H_FT[1] },
      shut: { type: 'boolean' },
      handle: { enum: DOOR_HANDLES.slice() },
      hw: S_HW,
      hole: { type: 'string', minLength: 1, maxLength: 64 },
    },
    window: { muntin: { enum: MUNTINS.slice() } },
    fixture: {
      form: { enum: FIXTURE_FORMS.slice() },
      wcm: { type: 'number', minimum: 20, maximum: 400 },
      size: { type: 'string', pattern: '^\\d{2,3}x\\d{2,3}$' },
      mount: { enum: ['hang'] },
      cab: S_WOOD_OR_HEX,
      glass: { enum: FX_GLASS.slice() },
      frame: { enum: FX_FRAMES.slice() },
      bowl: { enum: FX_BOWLS.slice() },
      screen: { enum: FX_SCREENS.slice() },
      shape: { enum: MIRROR_SHAPES.slice() },
      msize: { type: 'string', pattern: '^(\\d{2,3}x\\d{2,3}|d\\d{2,3}|\\d{2,3})$' },
      mz: { type: 'number', minimum: 40, maximum: 200 },
      hw: S_HW,
    },
    run: { ...S_RUN_LOOK, side: { enum: [1, -1] }, fall: { enum: RUN_FALLS.slice() } },
    kitchenLook: { type: 'object', properties: S_RUN_LOOK },
    views: {
      type: 'array',
      minItems: 1,
      maxItems: VIEWS_MAX,
      items: {
        type: 'object',
        required: ['id', 'name', 'x', 'y', 'yaw', 'pitch', 'fov'],
        properties: {
          id: { type: 'string', pattern: ID_RE.source },
          name: { type: 'string', minLength: 1, maxLength: VIEW_NAME_MAX, pattern: TRIMMED_PATTERN },
          x: { type: 'number', minimum: -1e4, maximum: 1e4 },
          y: { type: 'number', minimum: -1e4, maximum: 1e4 },
          yaw: { type: 'number', minimum: -360, maximum: 360 },
          pitch: { type: 'number', minimum: -VIEW_PITCH, maximum: VIEW_PITCH },
          fov: { type: 'number', minimum: VIEW_FOV[0], maximum: VIEW_FOV[1] },
          lv: { type: 'string', minLength: 1, maxLength: 64 },
          night: { const: true },
        },
        additionalProperties: false,
      },
    },
  };
}
