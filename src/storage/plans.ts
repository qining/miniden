/* =====================================================================
   src/storage/plans.ts — 多户型注册表（E26，纯函数层）

   为什么需要它：一份浏览器里原先只有一份户型的存档 —— 存档键是
   `planner_doc_v1:<内置户型指纹>`，而「导入户型」把导入的文档写进**同一个键**。
   结果：导入你自己的图纸会覆盖你对内置户型的编辑（只能「重置内置」回到出厂几何，
   用户改动找不回来）。想同时保留「这套内置户型」和「我自己那套」做不到。

   注册表 = 一份小 JSON（永远镜像进 localStorage，KB 级）：
     { v:1, active:"<planId>", plans:[ {id,name,origin,createdAt,updatedAt,counts} ] }

   planId 口径（关键：**内置户型的 id 就是原来的户型指纹**）：
     · 内置户型  → 内置 PLAN 的指纹（与 PLAN_FP 完全相同）
       ⇒ 现有用户的存档键一个都不变，不需要任何迁移，也不会因为换键而「家具凭空消失」。
     · 自包含户型（新建空白 / 导入）→ 创建时生成的稳定 id（p + 时间 + 随机）
   文档键 = planner_doc_v1:<planId>，家具键 = planner_v1:<planId>。

   纯度：不 import three / document（R7）。注册表的读写走调用方传进来的 get/set。
   ===================================================================== */

export const PLANS_KEY = 'planner_plans_v1';
export const PLANS_SCHEMA = 1;
/** 户型份数上限（新建 / 导入 / 恢复 / 复制的入口闸门）。
    上限存在的理由：注册表永远镜像进 localStorage（它必须能在 warm 完成前同步读到），
    无上限就会变成「几百个空户型」把 LS 预算吃掉。
    S28-28：到上限时**拒绝新建并告诉用户先删一份**，不再悄悄淘汰最久没用的那份
    （以前 upsertPlan 每次都 trim：常试导入的人攒到 24 份，再导一次，最早认真画的那份就没了，存档还成了孤儿）。 */
export const MAX_PLANS = 24;
/** 只在读到一份畸形的大注册表时才裁（手改 / 两个标签页各自新建叠加到远超上限）：界面本身造不出这么多份。 */
export const MAX_PLANS_HARD = 64;
/** S28-04：每份户型的修订号键（只存 localStorage：几个字节，所有标签页同步读得到；不进主存） */
export const revKeyFor = (id: string): string => 'planner_rev_v1:' + id;

export type PlanOrigin = 'builtin' | 'imported' | 'blank';

export interface PlanCounts {
  walls: number;
  doors: number;
  fixtures: number;
  items: number;
}

export interface PlanMeta {
  id: string;
  name: string;
  origin: PlanOrigin;
  createdAt: number;
  updatedAt: number;
  counts?: PlanCounts;
}

export interface PlanRegistry {
  v: number;
  active: string;
  plans: PlanMeta[];
}

export const docKeyFor = (id: string): string => 'planner_doc_v1:' + id;
export const itemsKeyFor = (id: string): string => 'planner_v1:' + id;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 120;
const isOrigin = (v: unknown): v is PlanOrigin => v === 'builtin' || v === 'imported' || v === 'blank';
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readCounts(v: unknown): PlanCounts | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
  return { walls: n(o.walls), doors: n(o.doors), fixtures: n(o.fixtures), items: n(o.items) };
}

function readPlan(v: unknown): PlanMeta | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!isId(o.id) || !isName(o.name) || !isOrigin(o.origin)) return null;
  const createdAt = isTime(o.createdAt) ? o.createdAt : 0;
  const p: PlanMeta = {
    id: o.id,
    name: o.name,
    origin: o.origin,
    createdAt,
    updatedAt: isTime(o.updatedAt) ? o.updatedAt : createdAt,
  };
  const c = readCounts(o.counts);
  if (c) p.counts = c;
  return p;
}

/** 内置户型在注册表里的条目（不存在时补一个）。内置条目永远存在：
    它是「出厂户型」的入口，删掉它等于让用户回不到出厂状态。 */
function ensureBuiltin(reg: PlanRegistry, builtinId: string, builtinName: string): PlanRegistry {
  if (!isId(builtinId)) return reg;
  if (reg.plans.some((p) => p.id === builtinId)) return reg;
  return {
    ...reg,
    plans: [{ id: builtinId, name: builtinName, origin: 'builtin', createdAt: 0, updatedAt: 0 }, ...reg.plans],
  };
}

/** 解析注册表。坏数据不抛错 —— 返回一份只含内置户型的干净注册表。
   （注册表坏了不能把用户拖进「打不开」：内置户型永远可用。） */
export function normalizeRegistry(raw: unknown, builtinId: string, builtinName = '内置户型'): PlanRegistry {
  let plans: PlanMeta[] = [];
  let active = '';
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    if (Array.isArray(o.plans)) plans = (o.plans as unknown[]).map(readPlan).filter((p): p is PlanMeta => p !== null);
    if (isId(o.active)) active = o.active;
  }
  // 去重（后出现的覆盖先出现的）+ 顺序稳定
  const byId = new Map<string, PlanMeta>();
  for (const p of plans) byId.set(p.id, p);
  plans = Array.from(byId.values());
  const reg: PlanRegistry = { v: PLANS_SCHEMA, active, plans };
  const withBuiltin = ensureBuiltin(reg, builtinId, builtinName);
  if (!withBuiltin.plans.some((p) => p.id === withBuiltin.active)) {
    withBuiltin.active = isId(builtinId) ? builtinId : (withBuiltin.plans[0]?.id ?? '');
  }
  return trimRegistry(withBuiltin);
}

/** 畸形注册表的兜底裁剪（超过 MAX_PLANS_HARD 才动）：淘汰最旧的非内置、非当前户型。内置与当前永远保留。
    正常路径不经过这里 —— 新建 / 导入在入口按 MAX_PLANS 拒收（planLimitHit）。 */
export function trimRegistry(reg: PlanRegistry): PlanRegistry {
  const MAX = MAX_PLANS_HARD;
  if (reg.plans.length <= MAX) return reg;
  const keep = new Set<string>([reg.active]);
  for (const p of reg.plans) if (p.origin === 'builtin') keep.add(p.id);
  const droppable = reg.plans.filter((p) => !keep.has(p.id)).sort((a, b) => a.updatedAt - b.updatedAt);
  const drop = new Set(droppable.slice(0, reg.plans.length - MAX).map((p) => p.id));
  return { ...reg, plans: reg.plans.filter((p) => !drop.has(p.id)) };
}

export function serializeRegistry(reg: PlanRegistry): string {
  return JSON.stringify({ v: PLANS_SCHEMA, active: reg.active, plans: reg.plans });
}

export function planById(reg: PlanRegistry, id: string): PlanMeta | null {
  return reg.plans.find((p) => p.id === id) ?? null;
}

/** 注册表里是否已有这个 id（调用方据此决定「新建」还是「覆盖」）。 */
export function hasPlan(reg: PlanRegistry, id: string): boolean {
  return reg.plans.some((p) => p.id === id);
}

/** 新增或更新一条户型，并把它设为当前。已存在的条目保留 createdAt 与原 origin。 */
export function upsertPlan(
  reg: PlanRegistry,
  meta: { id: string; name: string; origin: PlanOrigin; now: number; counts?: PlanCounts }
): PlanRegistry {
  if (!isId(meta.id) || !isName(meta.name)) return reg;
  const prev = planById(reg, meta.id);
  const next: PlanMeta = {
    id: meta.id,
    name: meta.name,
    origin: prev ? prev.origin : meta.origin,
    createdAt: prev ? prev.createdAt : meta.now,
    updatedAt: meta.now,
  };
  if (meta.counts) next.counts = meta.counts;
  const plans = prev ? reg.plans.map((p) => (p.id === meta.id ? next : p)) : [...reg.plans, next];
  return { ...reg, active: meta.id, plans }; // S28-28：不在这里淘汰（调用方先用 planLimitHit 拒收）
}

/** S28-28：再加一份会不会超上限（已有的 id 不占新名额）。 */
export function planLimitHit(reg: PlanRegistry, id?: string): boolean {
  if (id && hasPlan(reg, id)) return false;
  return reg.plans.length >= MAX_PLANS;
}

/** S28-28：缺省名 = 同前缀里最大的编号 + 1（以前用「这种户型有几份 + 1」：删掉 / 淘汰过之后会重名）。 */
export function nextPlanName(reg: PlanRegistry, prefix: string): string {
  let max = 0;
  const re = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' (\\d{1,6})$');
  for (const p of reg.plans) {
    const m = re.exec(p.name);
    if (m) max = Math.max(max, +m[1]);
  }
  return prefix + ' ' + (max + 1);
}

/** S28-04：注册表的三方合并。注册表是整份写的：两个标签页各自拿着一份内存里的注册表，
    后写的那页会把前一页新建的户型从列表里抹掉（存档成了孤儿）。写之前先读一遍存储里的那份：
      base = 这一页上次读到 / 写下的那份，mine = 这一页现在的，disk = 存储里现在的。
    规则（按 id）：两边都有 → 我改过（与 base 不同）用我的，否则用存储里的；
                  只有我有 → base 里也有 = 别的页删了 → 删；base 里没有 = 我新建的 → 留；
                  只有存储里有 → base 里有 = 我删了 → 删；base 里没有 = 别的页新建的 → 留。
    active 用我的（「这一页正在看哪份」）；我的 active 被别的页删掉时退回内置。 */
export function mergeRegistry(base: PlanRegistry, mine: PlanRegistry, disk: PlanRegistry): PlanRegistry {
  const key = (p: PlanMeta | null | undefined) => (p ? JSON.stringify(p) : '');
  const bIds = new Map(base.plans.map((p) => [p.id, p]));
  const mIds = new Map(mine.plans.map((p) => [p.id, p]));
  const dIds = new Map(disk.plans.map((p) => [p.id, p]));
  const out: PlanMeta[] = [];
  const seen = new Set<string>();
  for (const p of mine.plans) {
    seen.add(p.id);
    const d = dIds.get(p.id);
    if (d) out.push(key(p) === key(bIds.get(p.id)) ? d : p);
    else if (!bIds.has(p.id) || p.origin === 'builtin') out.push(p);
  }
  for (const d of disk.plans) {
    if (seen.has(d.id)) continue;
    if (!bIds.has(d.id) && !mIds.has(d.id)) out.push(d);
  }
  let active = mine.active;
  if (!out.some((p) => p.id === active)) {
    const b = out.find((p) => p.origin === 'builtin') || out[0];
    active = b ? b.id : '';
  }
  return { v: PLANS_SCHEMA, active, plans: out };
}

/** S28b 复核第 2 轮 R2-01：撤销 / 重做时注册表怎么回去。快照里的注册表是拍快照那一刻这一页的视角 ——
    整份采用它，就把之后别的标签页新建的户型从列表里抹掉（存档成了孤儿）、别的页改的名字也被改回去。
    撤销环里跨户型的只有「新建空白 / 导入 / 恢复 / 复制」这一类（切户型、删户型、改名都不进撤销环），
    所以只把这一步真正涉及的成员变化套到当前注册表上，其余条目一律保持当前值：
      · from 不在快照里（撤销新建）→ 从当前注册表里去掉 from（内置不去）；
      · to 不在当前注册表里、而 from 在快照里（重做新建）→ 把快照里 to 那一条加回来；
        撤销方向上 to 不见了 = 别的标签页删了它 → 不复活；
      · active = to（在的话）；名字 / 计数 / 时间都用当前的。
    from === to（同一份户型里的撤销）= 注册表除 active 外原样不动。
    复核第 3 轮 R3-01：keepFrom = 撤销新建时 from 已被别的标签页写过（调用方按修订号判断）→ 不去掉 from、只切 active ——
    共享注册表里去掉它，那边正在编辑的户型就从列表里消失、改动成了孤儿。 */
export function undoRegistry(
  cur: PlanRegistry,
  snap: PlanRegistry,
  from: string,
  to: string,
  keepFrom = false
): PlanRegistry {
  let plans = cur.plans;
  if (from !== to) {
    const fromP = planById(cur, from);
    if (!keepFrom && !hasPlan(snap, from) && fromP && fromP.origin !== 'builtin')
      plans = plans.filter((p) => p.id !== from);
    const toSnap = planById(snap, to);
    if (!plans.some((p) => p.id === to) && toSnap && hasPlan(snap, from)) plans = [...plans, toSnap];
  }
  let active = plans.some((p) => p.id === to) ? to : cur.active;
  if (!plans.some((p) => p.id === active)) {
    const b = plans.find((p) => p.origin === 'builtin') || plans[0];
    active = b ? b.id : '';
  }
  return { v: PLANS_SCHEMA, active, plans };
}

/** 只更新时间/计数（切回去看一眼也算「最近用过」）。 */
export function touchPlan(
  reg: PlanRegistry,
  id: string,
  patch: { now?: number; counts?: PlanCounts; name?: string }
): PlanRegistry {
  const p = planById(reg, id);
  if (!p) return reg;
  const next: PlanMeta = { ...p };
  if (patch.now !== undefined) next.updatedAt = patch.now;
  if (patch.counts) next.counts = patch.counts;
  if (patch.name !== undefined && isName(patch.name)) next.name = patch.name;
  return { ...reg, plans: reg.plans.map((x) => (x.id === id ? next : x)) };
}

export function setActive(reg: PlanRegistry, id: string): PlanRegistry {
  if (!hasPlan(reg, id)) return reg;
  return { ...reg, active: id };
}

/** 删除一条户型。内置不可删（出厂入口）；最后一份不可删（删完界面上没有户型可用）。
   删的是当前户型时 active 自动落到内置（没内置就落到剩下的任意一份）。返回 null = 拒绝。 */
export function removePlan(reg: PlanRegistry, id: string): PlanRegistry | null {
  const p = planById(reg, id);
  if (!p) return null;
  if (p.origin === 'builtin') return null;
  if (reg.plans.length <= 1) return null;
  const plans = reg.plans.filter((x) => x.id !== id);
  let active = reg.active;
  if (active === id) {
    const fallback = plans.find((x) => x.origin === 'builtin') || plans[0];
    active = fallback ? fallback.id : '';
  }
  return { ...reg, active, plans };
}

export function renamePlan(reg: PlanRegistry, id: string, name: string): PlanRegistry | null {
  if (!hasPlan(reg, id)) return null;
  if (!isName(name)) return null;
  return { ...reg, plans: reg.plans.map((p) => (p.id === id ? { ...p, name } : p)) };
}

/** 自包含户型的稳定 id。rand 由调用方注入（0..1），便于单测确定性。 */
export function newPlanId(now: number, rand: () => number): string {
  const r = Math.floor(rand() * 1e9).toString(36);
  return 'p' + now.toString(36) + r;
}

/** 列表展示顺序：内置在最前，其余按最近使用倒序。 */
export function sortedPlans(reg: PlanRegistry): PlanMeta[] {
  return [...reg.plans].sort((a, b) => {
    if (a.origin === 'builtin' && b.origin !== 'builtin') return -1;
    if (b.origin === 'builtin' && a.origin !== 'builtin') return 1;
    return b.updatedAt - a.updatedAt;
  });
}
