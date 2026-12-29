/* S28f-1（research/17 §3.8 · research/18 §3.8）：新字段的三处一致 + 遍历型断言 + 旧档不变。
   新字段：家具的状态 st（要买 = 不写 / own 已有 / maybe 候选）、方案的预算 lay.list[i].budget、自定义件的宽深高（检视面板能改了）
   与「长得像」（kind）、同款拷过来的外观参数（color2 / wood / seatH / seat / glassShelf / spShelves）。
   1) 三处一致：同一个值，sanitize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收（每个字段一张表）；
   2) 遍历型：界面上每个新的数值框（预算、自定义件的宽 / 深 / 高）的 onchange 逻辑（budgetFromInput / customCmFromInput）
      喂超范围 / 不是数的值，走完之后存档的 validate 仍为空（真正在页面上喂值的那一半在 t_planbuild 第 72 节）；
   3) 旧档：没有这些字段的存档洗过之后内容不变、validate 为空。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CUSTOM_MAX_CM,
  CUSTOM_MIN_CM,
  ITEM_STATUS,
  customCmFromInput,
  furnitureSchema,
  sanitizeCustomCat,
  sanitizeCustomEntry,
  sanitizeItems,
  validateCustomCat,
  validateCustomEntry,
  validateItems,
} from '../../src/schema/finish';
import {
  budgetFromInput,
  cleanBudget,
  defaultLayouts,
  layoutsSchema,
  normalizeLayouts,
  serializeLayouts,
  setLayoutBudget,
  validateLayouts,
} from '../../src/storage/layouts';
import { KNOWN_KINDS } from '../../src/catalog/schema';

type Rec = Record<string, any>;

/* JSON Schema 叶子规则的最小求值器（本仓库不装 ajv）：只认这几个字段用到的关键字 */
function schemaOk(s: Rec, v: unknown): boolean {
  if (s.anyOf) return (s.anyOf as Rec[]).some((x) => schemaOk(x, v));
  if ('const' in s) return v === s.const;
  if (s.enum) return (s.enum as unknown[]).includes(v);
  if (s.type === 'null') return v === null;
  if (s.type === 'number' || s.type === 'integer') {
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (s.type === 'integer' && !Number.isInteger(v)) return false;
    if (s.minimum !== undefined && v < s.minimum) return false;
    if (s.maximum !== undefined && v > s.maximum) return false;
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) return false;
    if (s.exclusiveMaximum !== undefined && v >= s.exclusiveMaximum) return false;
    return true;
  }
  if (s.type === 'string') {
    if (typeof v !== 'string') return false;
    if (s.minLength !== undefined && [...v].length < s.minLength) return false; // 按码点（draft-07 的口径；复核第 3 轮 R3-04）
    if (s.maxLength !== undefined && [...v].length > s.maxLength) return false;
    if (s.pattern && !new RegExp(s.pattern).test(v)) return false;
    return true;
  }
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    for (const k of (s.required as string[]) || []) if (!(k in (v as Rec))) return false;
    for (const [k, sub] of Object.entries((s.properties as Rec) || {}))
      if ((v as Rec)[k] !== undefined && !schemaOk(sub as Rec, (v as Rec)[k])) return false;
    return true;
  }
  return true;
}

const FS = furnitureSchema() as Rec;
const ITEM_S = FS.properties.items.items as Rec;
const ENTRY_S = FS.properties.customCat.items as Rec;
const LAY_S = layoutsSchema() as Rec;
const BUDGET_S = LAY_S.properties.list.items.properties.budget as Rec;

const baseItem = (): Rec => ({ uid: 1, ref: 'kivik-3', x: 3, y: 4, rot: 0 });
const baseEntry = (): Rec => ({
  id: 'custom_1',
  cat: '自定义',
  name: '我家的旧沙发',
  w: 210,
  d: 92,
  h: 85,
  color: '#8a7d6b',
  kind: 'sofa',
  img: null,
});

describe('三处一致：家具的状态 st', () => {
  it('JSON Schema 的枚举 = ITEM_STATUS', () => {
    expect(ITEM_S.properties.st.enum).toEqual([...ITEM_STATUS]);
    expect(ITEM_S.required).not.toContain('st');
  });
  it.each([['own'], ['maybe'], ['buy'], ['OWN'], [''], [1], [null], [true], [{}]])('st = %j', (v) => {
    const it0 = { ...baseItem(), st: v };
    const s = sanitizeItems([it0]).list[0];
    const kept = s.st === v;
    const valid = validateItems([it0]).length === 0;
    const schema = schemaOk(ITEM_S, it0);
    expect([kept, valid, schema]).toEqual([kept, kept, kept]);
    expect(kept).toBe(v === 'own' || v === 'maybe');
  });
});

describe('三处一致：自己填的价 myPrice', () => {
  it.each([
    [{ v: 500, cur: 'cad' }, true],
    [{ v: 0.5, cur: 'usd' }, true],
    [{ v: 0, cur: 'usd' }, false],
    [{ v: -3, cur: 'usd' }, false],
    [{ v: 1e6, cur: 'usd' }, false],
    [{ v: 5, cur: 'eur' }, false],
    [{ v: 5, cur: 'usd', x: 1 }, false],
    [{ v: '5', cur: 'usd' }, false],
    [500, false],
    [null, false],
  ])('myPrice = %j → %s', (v, ok) => {
    const it0 = { ...baseItem(), myPrice: v };
    const r = sanitizeItems([it0]);
    expect(r.list).toHaveLength(1);
    expect('myPrice' in r.list[0]).toBe(ok);
    expect(r.fixed).toBe(ok ? 0 : 1);
    expect(validateItems([it0]).length === 0).toBe(ok);
    if (!(v && typeof v === 'object' && 'x' in v)) expect(schemaOk(ITEM_S, it0)).toBe(ok); // 测试里的小校验器不查嵌套的多余键
  });
});

describe('三处一致：左右翻转 flip', () => {
  it.each([[true], [false], [1], ['true'], [null], [{}]])('flip = %j', (v) => {
    const it0 = { ...baseItem(), flip: v };
    const r = sanitizeItems([it0]);
    const kept = r.list[0].flip === v;
    expect([kept, validateItems([it0]).length === 0, schemaOk(ITEM_S, it0)]).toEqual([
      v === true,
      v === true,
      v === true,
    ]);
    expect(r.fixed).toBe(v === true ? 0 : 1);
    expect('flip' in r.list[0]).toBe(v === true);
  });
  it('没写 = 没翻：旧件洗过之后一个键都不多', () => {
    expect(sanitizeItems([baseItem()]).list[0]).toEqual(baseItem());
    expect(ITEM_S.required).not.toContain('flip');
  });
});

describe('三处一致：自定义件的宽 / 深 / 高与「长得像」', () => {
  const cmVals = [
    CUSTOM_MIN_CM,
    CUSTOM_MAX_CM,
    75.5,
    CUSTOM_MIN_CM - 0.1,
    CUSTOM_MAX_CM + 0.1,
    0,
    -5,
    99999,
    '100',
    null,
    Number.NaN,
  ];
  for (const k of ['w', 'd', 'h'])
    it.each(cmVals.map((v) => [v]))(k + ' = %j', (v) => {
      const e = { ...baseEntry(), [k]: v };
      const s = sanitizeCustomEntry(e);
      const kept = !!s && s[k] === v;
      const valid = validateCustomEntry(e).length === 0;
      const schema = schemaOk(ENTRY_S, e);
      expect([valid, schema]).toEqual([kept, kept]);
      expect(kept).toBe(typeof v === 'number' && v >= CUSTOM_MIN_CM && v <= CUSTOM_MAX_CM);
    });
  it.each([['sofa'], ['sofaL'], ['tableRound'], ['box'], ['Sofa'], ['1x'], [''], ['a'.repeat(33)], [3]])(
    'kind = %j',
    (v) => {
      const e = { ...baseEntry(), kind: v };
      const s = sanitizeCustomEntry(e)!;
      const kept = s.kind === v;
      expect([validateCustomEntry(e).length === 0, schemaOk(ENTRY_S, e)]).toEqual([kept, kept]);
    }
  );
  const extra: [string, unknown, boolean][] = [
    ['color2', '#222222', true],
    ['color2', 'red', false],
    ['wood', 'oak', true],
    ['wood', 'Oak!', false],
    ['seatH', 44, true],
    ['seatH', 0, false],
    ['seatH', 400, false],
    ['seat', 62, true],
    ['seat', '62', false],
    ['glassShelf', true, true],
    ['glassShelf', 'yes', false],
    ['spShelves', 1, true],
    ['spShelves', 2, false],
    ['model', 'kivik-3', true],
    ['model', '../x', false],
  ];
  it.each(extra)('同款外观参数 %s = %j', (k, v, ok) => {
    const e = { ...baseEntry(), [k]: v };
    const s = sanitizeCustomEntry(e)!;
    expect([s[k] === v, validateCustomEntry(e).length === 0, schemaOk(ENTRY_S, e)]).toEqual([ok, ok, ok]);
  });
});

describe('三处一致：方案的预算', () => {
  const vals: unknown[] = [
    { v: 1500, cur: 'usd' },
    { v: 0.01, cur: 'cad' },
    { v: 1e7, cur: 'usd' },
    { v: 1e7 + 1, cur: 'usd' },
    { v: 0, cur: 'usd' },
    { v: -3, cur: 'cad' },
    { v: '300', cur: 'usd' },
    { v: 300, cur: 'eur' },
    { v: 300 },
    300,
    null,
  ];
  it.each(vals.map((v) => [v]))('budget = %j', (b) => {
    const raw = { v: 1, cur: 'L1', seq: 2, list: [{ id: 'L1', name: '方案 1', budget: b }], other: {} };
    const kept = JSON.stringify(normalizeLayouts(raw).list[0].budget) === JSON.stringify(b);
    expect([validateLayouts(raw).length === 0, schemaOk(BUDGET_S, b), !!cleanBudget(b)]).toEqual([kept, kept, kept]);
  });
});

/* ---------- 遍历型：界面上每个新的数值框，onchange 的逻辑喂坏值之后存档仍过 validate ---------- */
const BAD: unknown[] = [
  '',
  ' ',
  '0',
  '-5',
  '-0.01',
  '99999999999',
  '1e9',
  'abc',
  'NaN',
  'Infinity',
  '12abc',
  '5',
  '1200',
  '4.9',
  '1200.1',
  '0.0001',
  '700',
];
/* 页面上的框 id → 它的 onchange 做的事（纯函数那一半） + 走完之后要查的存档 */
const S28F_NUM_INPUTS: Record<string, (raw: unknown, unit: 'cm' | 'in') => Rec> = {
  plBudgetIn: (raw) => {
    let lay = defaultLayouts();
    const r = budgetFromInput(raw, 'usd');
    if (r.ok) lay = setLayoutBudget(lay, lay.cur, r.budget)!;
    return { lay: serializeLayouts(lay), items: [baseItem()], customCat: [] };
  },
  ...Object.fromEntries(
    (['pW', 'pD', 'pH'] as const).map((id) => [
      id,
      (raw: unknown, unit: 'cm' | 'in') => {
        const e = baseEntry();
        const r = customCmFromInput(raw, unit);
        if (r.ok) e[({ pW: 'w', pD: 'd', pH: 'h' } as const)[id]] = r.cm;
        return { lay: null, items: [{ ...baseItem(), ref: e.id }], customCat: [e] };
      },
    ])
  ),
};
const archIssues = (a: Rec) => [
  ...validateItems(a.items),
  ...validateCustomCat(a.customCat),
  ...validateLayouts(a.lay),
];

describe('遍历：新的数值框喂坏值之后，家具存档的 validate 为空', () => {
  for (const [id, feed] of Object.entries(S28F_NUM_INPUTS))
    for (const unit of ['cm', 'in'] as const)
      it(`#${id}（${unit}）`, () => {
        const bad = BAD.map((v) => [v, archIssues(feed(v, unit))] as const).filter(([, e]) => e.length);
        expect(bad).toEqual([]);
      });
  it('合法值真的写进去了（遍历不是空转）', () => {
    expect(S28F_NUM_INPUTS.plBudgetIn('1500', 'cm').lay.list[0].budget).toEqual({ v: 1500, cur: 'usd' });
    expect(S28F_NUM_INPUTS.pW('230', 'cm').customCat[0].w).toBe(230);
    expect(S28F_NUM_INPUTS.pH('36', 'in').customCat[0].h).toBeCloseTo(91.4, 1);
    expect(customCmFromInput('2', 'in').ok).toBe(true); // 下限 5cm：2″ = 5.08cm 收、1.9″ = 4.83cm 拒
    expect(customCmFromInput('1.9', 'in').ok).toBe(false);
    expect(budgetFromInput('0.004', 'usd').ok).toBe(false); // 取到分之后是 0：拒收（遍历先抓到的就是这一条）
  });

  const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
  const bench = readFileSync(new URL('../../bench/t_planbuild.js', import.meta.url), 'utf8');
  it.each(Object.keys(S28F_NUM_INPUTS))(
    '#%s 是 app.html 里的数字框，并且在 bench 的 S28F_NUM_INPUTS 遍历表里',
    (id) => {
      expect(
        new RegExp(
          '<input\\b[^>]*id="' + id + '"[^>]*type="number"|<input\\b[^>]*type="number"[^>]*id="' + id + '"'
        ).test(html)
      ).toBe(true);
      const m = /S28F_NUM_INPUTS\s*=\s*\{([\s\S]*?)\n\s*\};/.exec(bench);
      expect(m && new RegExp('(^|\\n)\\s*' + id + '\\s*:').test(m[1])).toBe(true);
    }
  );
});

/* ---------- 「长得像」下拉：13 项，都是有通用建模的 kind（加上 box = 其他） ---------- */
describe('S28-12 「长得像」下拉', () => {
  const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
  const sel = /<select id="cfKind"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  const opts = sel
    ? [...sel[1].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]])
    : [];
  it('13 项，名字与 research/17 §2.2 一致，最后一项「其他（盒子）」= box', () => {
    expect(opts.map((o) => o[1])).toEqual([
      '沙发',
      '转角沙发',
      '床',
      '餐桌',
      '圆桌',
      '书桌',
      '椅子',
      '扶手椅',
      '柜子',
      '书架',
      '电视柜',
      '茶几',
      '其他（盒子）',
    ]);
    expect(opts[12][0]).toBe('box');
  });
  it('每一项都是目录里认得的 kind（走通用回退建模与 2D 图例）', () => {
    for (const [v] of opts.slice(0, 12)) expect(KNOWN_KINDS).toContain(v);
  });
});

/* ---------- 旧档：没有新字段的存档洗过之后内容不变、validate 为空（外观不变的数据前提） ---------- */
describe('旧档不变', () => {
  const sortKeys = (o: unknown): unknown =>
    Array.isArray(o)
      ? o.map(sortKeys)
      : o && typeof o === 'object'
        ? Object.fromEntries(
            Object.keys(o as Rec)
              .sort()
              .map((k) => [k, sortKeys((o as Rec)[k])])
          )
        : o;
  const oldArch = {
    geo: 3,
    items: [
      { uid: 1, ref: 'kivik-3', x: 10, y: 12, rot: 90 },
      { uid: 2, ref: 'custom_1700000000000', x: 4, y: 5, rot: 0, color: '#334455' },
      { uid: 3, custom: { name: '旧版内嵌件', w: 80, d: 40, h: 90, color: '#888888' }, x: 8, y: 8, rot: 0 },
    ],
    customCat: [
      {
        id: 'custom_1700000000000',
        cat: '自定义',
        name: '我家的柜子',
        w: 120,
        d: 40,
        h: 200,
        color: '#8a7d6b',
        kind: 'box',
        img: null,
        price: 0,
      },
    ],
    unit: 'cm',
  };
  it('sanitize 之后内容一个不差（键序不计；旧版内嵌件只补上界面本来就按它画的缺省值）', () => {
    const a = JSON.parse(JSON.stringify(oldArch));
    const items = sanitizeItems(a.items).list as Rec[];
    expect(sortKeys(items.slice(0, 2))).toEqual(sortKeys(oldArch.items.slice(0, 2)));
    /* 旧版内嵌件（S28-25 起就是这样洗的）：补的是 cat / kind / img 的缺省值 = 渲染端本来就按这些值画（kind 缺省 = box） */
    expect(sortKeys(items[2])).toEqual(
      sortKeys({ ...oldArch.items[2], custom: { ...oldArch.items[2].custom, cat: '自定义', kind: 'box', img: null } })
    );
    expect(items.every((i) => !('st' in i))).toBe(true);
    expect(sortKeys(sanitizeCustomCat(a.customCat).list)).toEqual(sortKeys(oldArch.customCat));
  });
  it('validate 为空；没有 lay = 只有缺省一套', () => {
    expect(validateItems(oldArch.items)).toEqual([]);
    expect(validateCustomCat(oldArch.customCat)).toEqual([]);
    expect(validateLayouts(undefined)).toEqual([]);
    expect(serializeLayouts(normalizeLayouts(undefined))).toBeNull();
  });
});
