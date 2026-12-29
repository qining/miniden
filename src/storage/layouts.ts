/* =====================================================================
   src/storage/layouts.ts — 方案（S24c，research/13 U8；纯函数层）

   为什么需要它：一份户型原先只有一套家具摆法。想比较「沙发靠窗 / 沙发靠墙」两种，
   只能导出布局文件再导回来，或者新建一份户型从头摆。

   口径：
     · 户型几何（墙 / 门窗 / 洁具 / 楼层 …）只有一份，所有方案共用 —— 改墙，所有方案都跟着；
     · 每套方案各有自己的家具（坐标都落在同一份几何上）、采购清单、撤销记录。

   存放：都在这份户型的家具存档里（planner_v1:<planId>）——
       { geo, items, customCat, unit, lay? }
     items = **当前方案**的家具（与 S24c 之前的格式逐字一致：旧版本读到的就是当前这一套）；
     lay   = { v:1, cur, seq, list:[{id,name,budget?}], other:{ <id>: items[] } }（other 不含 cur）。
   只有一套、而且还是缺省的「方案 1」（也没设预算）时不写 lay ⇒ 存档与 S24c 之前逐字节相同。
   S28f（S28-11）：预算存在方案里（list[i].budget = {v, cur}）—— 每套方案各有各的预算；按填的那个币种存，
   另一个币种下由界面按汇率折算（标 ≈）。可选字段：坏了只丢预算（normalizeLayouts），其余照收。
   为什么不拆成每套一个键：整图缩放 / 移动这一层 / 删楼层要同时改所有方案的家具 ——
   一个键 = 一次写，要么全成要么全不成；家具存档是 KB 级，十几套也远低于镜像上限。

   id 只增不复用（seq）：撤销记录按方案 id 存，删掉的方案的 id 若被新方案复用，
   旧记录就会套到新方案上。

   纯度：不碰存储 / DOM（R7）。家具数组对这一层是不透明的，只做浅校验。
   ===================================================================== */

export const LAYOUTS_SCHEMA = 1;
/** 一份户型最多几套方案。上限的理由：所有方案都在同一个存档键里，且这个键要镜像进 localStorage。 */
export const MAX_LAYOUTS = 12;
export const DEFAULT_LAYOUT_ID = 'L1';
export const NAME_MAX = 40;

export const layoutName = (n: number): string => '方案 ' + n;

/** S28-11：这套方案的预算。v = 金额（> 0、≤ BUDGET_MAX），cur = 填的时候的币种 */
export interface LayoutBudget {
  v: number;
  cur: 'usd' | 'cad';
  /** 税率（%，可选；没有 = 按不含税比）：预算与「合计 ×（1 + 税率）」比 */
  tax?: number;
}

export interface LayoutMeta {
  id: string;
  name: string;
  /** S28-11：可选；没有 = 不限 */
  budget?: LayoutBudget;
}

/** 预算上限：一千万（任何币种）。再大的多半是笔误（多打了几个 0），拒收比让芯片显示「还剩 9,999,999,000」好 */
export const BUDGET_MAX = 10_000_000;
export const BUDGET_CURS: readonly LayoutBudget['cur'][] = ['usd', 'cad'];

/** 税率上限（%）与判据：> 0、≤ 30；认不出 = 当作没填（预算照收） */
export const TAX_MAX = 30;
export const taxOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= TAX_MAX;

/** 预算的唯一判据（normalize / validate / JSON Schema 读同一组常量）：认不出 = null */
export function cleanBudget(v: unknown): LayoutBudget | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const n = o.v;
  if (typeof n !== 'number' || !Number.isFinite(n) || !(n > 0) || n > BUDGET_MAX) return null;
  if (o.cur !== 'usd' && o.cur !== 'cad') return null;
  return taxOk(o.tax) ? { v: n, cur: o.cur, tax: o.tax } : { v: n, cur: o.cur };
}

export interface LayoutSet {
  cur: string;
  /** 下一个新方案的编号（id = 'L' + seq）；只增不减 */
  seq: number;
  list: LayoutMeta[];
  /** 非当前方案的家具（当前方案的家具在调用方手里） */
  other: Record<string, unknown[]>;
}

/** 调用方拿回来的结果：新的方案集 + 切换之后「当前方案」的家具 */
export interface LayoutMove {
  set: LayoutSet;
  items: unknown[];
}

const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(v);
/* S28f-1 复核第 3 轮 R3-04：方案名的长度按码点数（emoji 算 1 个字），与 layoutsSchema 的 maxLength 同一个口径
   （与 src/schema/finish.ts 的 cpLen 同一种数法；两个包各自编译，不互相 import）。以前按 UTF-16 码元：25 个 emoji 的方案名
   normalize 整套丢掉、validate 报超长，JSON Schema 却收下 */
const cpLen = (s: string): number => [...s].length;
export const cleanName = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length > 0 && (s.length <= NAME_MAX || cpLen(s) <= NAME_MAX) ? s : null;
};
const itemsOf = (v: unknown): unknown[] =>
  Array.isArray(v) ? v.filter((x) => !!x && typeof x === 'object' && !Array.isArray(x)) : [];
const idNum = (id: string): number => {
  const m = /^L(\d{1,9})$/.exec(id);
  return m ? +m[1] : 0;
};

export function defaultLayouts(): LayoutSet {
  return { cur: DEFAULT_LAYOUT_ID, seq: 2, list: [{ id: DEFAULT_LAYOUT_ID, name: layoutName(1) }], other: {} };
}

/** 解析存档里的 lay。坏数据不抛错：认不出就当「只有缺省一套」——存档里的 items 永远属于当前方案，
   所以最坏也只是「别的方案没读出来」，当前这套一件不丢。 */
export function normalizeLayouts(raw: unknown): LayoutSet {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultLayouts();
  const o = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const list: LayoutMeta[] = [];
  for (const e of Array.isArray(o.list) ? (o.list as unknown[]) : []) {
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    const name = cleanName(r.name);
    if (!isId(r.id) || !name || seen.has(r.id)) continue;
    seen.add(r.id);
    const b = cleanBudget(r.budget); // S28-11：预算坏了只丢预算，方案照收
    list.push(b ? { id: r.id, name, budget: b } : { id: r.id, name });
    if (list.length >= MAX_LAYOUTS) break;
  }
  let cur = isId(o.cur) ? o.cur : '';
  if (!list.length) return defaultLayouts();
  /* 当前方案不在列表里（手改过的存档）：items 照样属于它 —— 补一条，而不是把 items 安到别的方案头上 */
  if (!seen.has(cur)) {
    if (!cur) cur = 'L' + (Math.max(0, ...list.map((l) => idNum(l.id))) + 1);
    list.unshift({ id: cur, name: uniqueName(list, layoutName(1)) });
    if (list.length > MAX_LAYOUTS) list.length = MAX_LAYOUTS;
  }
  const other: Record<string, unknown[]> = {};
  const src =
    o.other && typeof o.other === 'object' && !Array.isArray(o.other) ? (o.other as Record<string, unknown>) : {};
  for (const l of list) if (l.id !== cur) other[l.id] = itemsOf(src[l.id]);
  const maxN = Math.max(0, ...list.map((l) => idNum(l.id)));
  const seq = Math.max(typeof o.seq === 'number' && Number.isFinite(o.seq) ? Math.floor(o.seq) : 0, maxN + 1, 2);
  return { cur, seq, list, other };
}

/** 是不是「只有缺省的方案 1」（这时存档里不写 lay，与 S24c 之前逐字节相同）。设了预算的不算（S28-11：不写 lay 预算就丢了） */
export function isDefaultLayouts(set: LayoutSet): boolean {
  return (
    set.list.length === 1 &&
    set.list[0].id === DEFAULT_LAYOUT_ID &&
    set.list[0].name === layoutName(1) &&
    !set.list[0].budget
  );
}

/** 存档里的 lay 字段；null = 不写 */
export function serializeLayouts(set: LayoutSet): Record<string, unknown> | null {
  if (isDefaultLayouts(set)) return null;
  const other: Record<string, unknown[]> = {};
  for (const l of set.list) if (l.id !== set.cur) other[l.id] = set.other[l.id] || [];
  return {
    v: LAYOUTS_SCHEMA,
    cur: set.cur,
    seq: set.seq,
    list: set.list.map((l) =>
      l.budget ? { id: l.id, name: l.name, budget: { ...l.budget } } : { id: l.id, name: l.name }
    ),
    other,
  };
}

export function layoutById(set: LayoutSet, id: string): LayoutMeta | null {
  return set.list.find((l) => l.id === id) ?? null;
}

/** 某一套方案的家具（当前那套由调用方传进来） */
export function layoutItems(set: LayoutSet, curItems: unknown[], id: string): unknown[] {
  if (id === set.cur) return curItems;
  return set.other[id] || [];
}

/* 复核第 3 轮 R3-04：重名时加「 (2)」后超长 → 留后 NAME_MAX 个码点（不劈开代理对），截完打头是空白就去掉（不然 validate 不收） */
function uniqueName(list: LayoutMeta[], want: string): string {
  const taken = new Set(list.map((l) => l.name));
  if (!taken.has(want)) return want;
  for (let k = 2; k < 1000; k++) {
    const full = [...(want + ' (' + k + ')')];
    const s = full.slice(-NAME_MAX).join('').trimStart();
    if (!taken.has(s)) return s;
  }
  return want;
}

/** 新方案的缺省名字：「方案 N」里最小的没被占用的 N */
export function nextLayoutName(set: LayoutSet): string {
  const taken = new Set(set.list.map((l) => l.name));
  for (let n = 1; n <= MAX_LAYOUTS + 1; n++) if (!taken.has(layoutName(n))) return layoutName(n);
  return uniqueName(set.list, layoutName(set.list.length + 1));
}

/** 新建一套方案并切过去。items = 新方案的家具（复制当前 = 调用方传一份深拷贝；空白 = []）。满了返回 null。
    S28-11：budget = 新方案的预算（复制当前方案 / 导入带预算的方案文件时传；认不出就不带） */
export function addLayout(
  set: LayoutSet,
  curItems: unknown[],
  opt: { name?: string; items: unknown[]; budget?: unknown }
): LayoutMove | null {
  if (set.list.length >= MAX_LAYOUTS) return null;
  const id = 'L' + set.seq;
  const name = uniqueName(set.list, cleanName(opt.name) || nextLayoutName(set));
  const other = { ...set.other, [set.cur]: curItems };
  delete other[id];
  const b = cleanBudget(opt.budget);
  return {
    set: { cur: id, seq: set.seq + 1, list: [...set.list, b ? { id, name, budget: b } : { id, name }], other },
    items: itemsOf(opt.items),
  };
}

/** 切到另一套方案。id 不存在 / 就是当前 → null。 */
export function switchLayout(set: LayoutSet, curItems: unknown[], id: string): LayoutMove | null {
  if (id === set.cur || !layoutById(set, id)) return null;
  const other = { ...set.other, [set.cur]: curItems };
  const items = other[id] || [];
  delete other[id];
  return { set: { ...set, cur: id, other }, items };
}

/** 删一套方案。最后一套不可删（null）。删的是当前方案 → 切到它前面那套（没有就后面那套）。 */
export function removeLayout(set: LayoutSet, curItems: unknown[], id: string): LayoutMove | null {
  const i = set.list.findIndex((l) => l.id === id);
  if (i < 0 || set.list.length <= 1) return null;
  const list = set.list.filter((l) => l.id !== id);
  const other = { ...set.other };
  delete other[id];
  if (id !== set.cur) return { set: { ...set, list, other }, items: curItems };
  const next = list[Math.max(0, i - 1)];
  const items = other[next.id] || [];
  delete other[next.id];
  return { set: { ...set, cur: next.id, list, other }, items };
}

/** 改名。名字空 / 超长 / 与别的方案重名 → null（调用方说出原因）。 */
export function renameLayout(set: LayoutSet, id: string, name: string): LayoutSet | null {
  const n = cleanName(name);
  if (!n || !layoutById(set, id)) return null;
  if (set.list.some((l) => l.id !== id && l.name === n)) return null;
  return { ...set, list: set.list.map((l) => (l.id === id ? { ...l, name: n } : l)) };
}

/** S28-11：清单顶部「预算」框的输入（onchange 走这里）→ 预算。空 = 清掉（不限）；不是数 / ≤ 0 / 超过上限 = 拒收并说清。
    金额取到分；cur = 现在的币种（填的是哪个币种就按哪个存）。vitest 的遍历断言喂坏值走的就是这一条。 */
export function budgetFromInput(
  raw: unknown,
  cur: LayoutBudget['cur']
): { ok: true; budget: LayoutBudget | null } | { ok: false; why: string } {
  const t = raw == null ? '' : String(raw).trim();
  if (!t) return { ok: true, budget: null };
  const n = Number(t);
  if (!Number.isFinite(n) || !(n > 0)) return { ok: false, why: '预算要填大于 0 的数（空着 = 不限）' };
  if (n > BUDGET_MAX)
    return { ok: false, why: '预算最多 ' + BUDGET_MAX.toLocaleString('en-US') + '（多打了几个 0？）' };
  if (cur !== 'usd' && cur !== 'cad') return { ok: false, why: '币种认不出' };
  const v = Math.round(n * 100) / 100; // 取到分：0.004 这种取整后是 0，照样拒收（不然写进去的是一个 validate 不收的 0）
  if (!(v > 0)) return { ok: false, why: '预算要填大于 0 的数（空着 = 不限）' };
  return { ok: true, budget: { v, cur } };
}

/** S28f-1 复核第 3 轮 R3-02：预算还剩 / 超出 / 正好用完 —— 判定与显示同一个精度：界面上的金额取整（fmtMoney 的 Math.round），
    差额取整后是 0 = 正好用完（以前按分判超出、按整数显示：照芯片上的合计填预算，芯片说「超出 ≈CA$0」还标红）。amount = 差额的绝对值（调用方取整显示） */
export function budgetGap(budget: number, sum: number): { state: 'left' | 'over' | 'even'; amount: number } {
  const d = budget - sum;
  if (Math.round(Math.abs(d)) === 0) return { state: 'even', amount: Math.abs(d) };
  return { state: d < 0 ? 'over' : 'left', amount: Math.abs(d) };
}

/** S28f-1 复核第 3 轮 R3-03：方案文件里的预算读进来时被洗掉的处数（导入时并进「N 处设置认不出」）：没有 = 0；认不出（整个丢掉）= 1；
    认得出、但带了认不出的键（洗掉那几个键）= 1 */
export function budgetUnknown(raw: unknown): number {
  if (raw === undefined || raw === null) return 0;
  const b = cleanBudget(raw);
  if (!b) return 1;
  const o = raw as Record<string, unknown>;
  return extraKeys(o, BUDGET_KEYS).length || (o.tax !== undefined && !taxOk(o.tax)) ? 1 : 0;
}

/** S28-11：设 / 清一套方案的预算。budget = null → 清掉；认不出的预算 / 没有这套方案 → null（调用方说出原因） */
export function setLayoutBudget(set: LayoutSet, id: string, budget: unknown): LayoutSet | null {
  if (!layoutById(set, id)) return null;
  const b = budget === null ? null : cleanBudget(budget);
  if (budget !== null && !b) return null;
  return {
    ...set,
    list: set.list.map((l) => {
      if (l.id !== id) return l;
      const { budget: _old, ...rest } = l;
      return b ? { ...rest, budget: b } : rest;
    }),
  };
}

export interface LayoutIssue {
  path: string;
  message: string;
}

/* 复核第 2 轮 R2-03 / N3：normalizeLayouts → serializeLayouts 只留这些键（别的键丢掉）—— validate 报、JSON Schema 不收（additionalProperties: false） */
const LAY_KEYS = ['v', 'cur', 'seq', 'list', 'other'];
const LAY_ENTRY_KEYS = ['id', 'name', 'budget'];
const BUDGET_KEYS = ['v', 'cur', 'tax'];
const extraKeys = (o: Record<string, unknown>, keys: string[]): string[] =>
  Object.keys(o).filter((k) => o[k] !== undefined && !keys.includes(k));

/** S28f：存档里的 lay 有没有 normalizeLayouts 会改掉 / 丢掉的东西（validate 一侧；与 normalize、layoutsSchema 读同一组常量）。
    不在场（undefined / null）= 只有缺省一套，合法。 */
export function validateLayouts(raw: unknown): LayoutIssue[] {
  const out: LayoutIssue[] = [];
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) return [{ path: 'lay', message: '不是对象' }];
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.list) || !o.list.length) return [{ path: 'lay.list', message: '没有方案列表' }];
  for (const k of extraKeys(o, LAY_KEYS)) out.push({ path: 'lay.' + k, message: '认不出的字段（读进来时会被丢掉）' });
  if (o.list.length > MAX_LAYOUTS) out.push({ path: 'lay.list', message: '超过 ' + MAX_LAYOUTS + ' 套' });
  const seen = new Set<string>();
  (o.list as unknown[]).forEach((e, i) => {
    const p = 'lay.list[' + i + ']';
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      out.push({ path: p, message: '不是对象' });
      return;
    }
    const r = e as Record<string, unknown>;
    if (!isId(r.id)) out.push({ path: p + '.id', message: 'id 认不出' });
    else if (seen.has(r.id)) out.push({ path: p + '.id', message: 'id 重复' });
    else seen.add(r.id);
    if (!cleanName(r.name) || r.name !== cleanName(r.name))
      out.push({ path: p + '.name', message: '名字空 / 超长 / 首尾有空格' });
    if (r.budget !== undefined && !cleanBudget(r.budget))
      out.push({ path: p + '.budget', message: '预算要是 {v: 0–' + BUDGET_MAX + ', cur: usd | cad}' });
    else if (r.budget !== undefined) {
      const bd = r.budget as Record<string, unknown>;
      if (bd.tax !== undefined && !taxOk(bd.tax))
        out.push({ path: p + '.budget.tax', message: '税率要大于 0、不超过 ' + TAX_MAX });
      for (const k of extraKeys(bd, BUDGET_KEYS))
        out.push({ path: p + '.budget.' + k, message: '认不出的字段（读进来时会被丢掉）' });
    }
    for (const k of extraKeys(r, LAY_ENTRY_KEYS))
      out.push({ path: p + '.' + k, message: '认不出的字段（读进来时会被丢掉）' });
  });
  if (!isId(o.cur) || !seen.has(o.cur)) out.push({ path: 'lay.cur', message: '当前方案不在列表里' });
  /* S28f-1 复核第 1 轮 ADV1-11：v / seq 也是 normalize 会改掉的（serialize 一律写 v = LAYOUTS_SCHEMA；seq 取整、至少比列表里最大的编号大 1、至少 2） */
  if (o.v !== undefined && o.v !== LAYOUTS_SCHEMA) out.push({ path: 'lay.v', message: '版本只认 ' + LAYOUTS_SCHEMA });
  if (o.seq !== undefined) {
    const maxN = Math.max(0, ...[...seen].map(idNum));
    if (!(typeof o.seq === 'number' && Number.isInteger(o.seq) && o.seq >= Math.max(2, maxN + 1)))
      out.push({ path: 'lay.seq', message: '下一个编号要是整数、≥ 2 且大于列表里最大的编号（' + maxN + '）' });
  }
  if (o.other !== undefined && (!o.other || typeof o.other !== 'object' || Array.isArray(o.other)))
    out.push({ path: 'lay.other', message: '不是对象' });
  else if (o.other)
    for (const [k, v] of Object.entries(o.other as Record<string, unknown>)) {
      if (!Array.isArray(v)) {
        out.push({ path: 'lay.other.' + k, message: '不是数组' });
        continue;
      }
      /* 复核第 2 轮 N3：normalize 只留列表里别的方案的那几份（当前方案的家具在存档的 items 里）、每份里只留对象（itemsOf） */
      if (!seen.has(k) || k === o.cur)
        out.push({
          path: 'lay.other.' + k,
          message: k === o.cur ? '当前方案的家具在 items 里，不在 other 里' : '列表里没有这套方案',
        });
      v.forEach((x, i) => {
        if (!x || typeof x !== 'object' || Array.isArray(x))
          out.push({ path: 'lay.other.' + k + '[' + i + ']', message: '不是对象' });
      });
    }
  return out;
}

/** S28f-1 复核第 3 轮 R3-03：完整备份里的 lay 读进来时 normalizeLayouts 会改掉 / 丢掉的处数（导入时并进「N 处设置认不出」）——
    就是 validateLayouts 报的条数，只是 other 里每一件家具自己不是对象的那几条不算（调用方用 sanitizeItems 洗那几份家具时已经计过） */
export function layoutsUnknown(raw: unknown): number {
  return validateLayouts(raw).filter((x) => !/^lay\.other\.[^.[]+\[\d+\]$/.test(x.path)).length;
}

/** S28f：lay 的 JSON Schema（与 validateLayouts / cleanBudget 读同一组常量） */
export function layoutsSchema(): Record<string, unknown> {
  return {
    type: 'object',
    description:
      'JSON Schema（draft-07）写不出来的跨字段规则由 validateLayouts 报、normalizeLayouts 改：cur 必须是 list 里的一个 id（不在就补一套）；' +
      'seq 要大于 list 里最大的编号（L<n>，小了就抬上去）；list[].id 不许重复（只留第一套）；' +
      'other 的键只能是 list 里当前方案以外的 id（别的丢掉）。lay / list[] / budget 只认列出来的键（additionalProperties: false）。' +
      '方案名的长度（maxLength）按码点数（emoji 算 1 个字）',
    required: ['cur', 'list'],
    additionalProperties: false,
    properties: {
      v: { const: LAYOUTS_SCHEMA },
      cur: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,24}$' },
      seq: { type: 'integer', minimum: 2 },
      list: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_LAYOUTS,
        items: {
          type: 'object',
          required: ['id', 'name'],
          additionalProperties: false,
          properties: {
            id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,24}$' },
            name: { type: 'string', minLength: 1, maxLength: NAME_MAX, pattern: '^\\S([\\s\\S]*\\S)?$' },
            budget: {
              type: 'object',
              required: ['v', 'cur'],
              additionalProperties: false,
              properties: {
                v: { type: 'number', exclusiveMinimum: 0, maximum: BUDGET_MAX },
                cur: { enum: BUDGET_CURS.slice() },
                tax: { type: 'number', exclusiveMinimum: 0, maximum: TAX_MAX },
              },
            },
          },
        },
      },
      other: { type: 'object', additionalProperties: { type: 'array', items: { type: 'object' } } },
    },
  };
}
