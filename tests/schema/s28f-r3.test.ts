/* S28f-1 复核第 3 轮（home-v2 §S29 S28f-1 复核第 3 轮）：
   1) S28f-1-R3-04：三处一致在 BMP 以外的字（emoji）上 —— S28f 两份 schema（furnitureSchema / layoutsSchema）里的字符串长度
      sanitize / validate 一律按码点算（JSON Schema 的 maxLength 就是按码点），截断按码点截、不把代理对劈开：
      自定义条目的名字 / 分类 / 链接 / 备注 / 图片地址、已摆家具的 lv、方案名（含重名时自动加的「 (2)」）；
   2) S28f-1-R3-02：预算「还剩 / 超出 / 正好用完」的判定与显示同一个精度（界面上的金额取整：差额取整后是 0 = 正好用完，不说「超出 0」）；
   3) S28f-1-R3-03：导入时方案层被洗掉的（坏预算、lay 里认不出的键）也计数，并入「N 处设置认不出」（budgetUnknown / layoutsUnknown）；
   4) R3ADV-05：一件都不在有名字的房间里（空白户型）= 清单导出不分房间：CSV 没有房间小计、房间列空着，文本不挂「（未分房间）」——
      与清单页签（不出房间标签、不出按房间小计）同一个判据。 */
import { describe, expect, it } from 'vitest';
import * as F from '../../src/schema/finish';
import * as L from '../../src/storage/layouts';
import * as S from '../../src/catalog/shopping';

type Rec = Record<string, any>;

/* JSON Schema 求值器（同 s28f-r2.test.ts），字符串长度按码点算（draft-07：maxLength / minLength 数的是字符 = 码点，不是 UTF-16 码元） */
const cps = (s: string) => [...s].length;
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
    if (s.minLength !== undefined && cps(v) < s.minLength) return false;
    if (s.maxLength !== undefined && cps(v) > s.maxLength) return false;
    if (s.pattern && !new RegExp(s.pattern).test(v)) return false;
    return true;
  }
  if (s.type === 'array') {
    if (!Array.isArray(v)) return false;
    if (s.minItems !== undefined && v.length < s.minItems) return false;
    if (s.maxItems !== undefined && v.length > s.maxItems) return false;
    if (s.items) return v.every((x) => schemaOk(s.items as Rec, x));
    return true;
  }
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    for (const k of (s.required as string[]) || []) if (!(k in (v as Rec))) return false;
    for (const [k, sub] of Object.entries((s.properties as Rec) || {}))
      if ((v as Rec)[k] !== undefined && !schemaOk(sub as Rec, (v as Rec)[k])) return false;
    if (s.additionalProperties === false) {
      for (const k of Object.keys(v as Rec)) if (!(s.properties && k in s.properties)) return false;
    } else if (s.additionalProperties && typeof s.additionalProperties === 'object')
      for (const [k, x] of Object.entries(v as Rec))
        if (!(s.properties && k in s.properties) && !schemaOk(s.additionalProperties as Rec, x)) return false;
    return true;
  }
  return true;
}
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
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
/* 没有落单的代理（高代理后面跟着低代理、低代理前面是高代理） */
const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

const FS = F.furnitureSchema() as Rec;
const ENTRY_S = FS.properties.customCat.items as Rec;
const ITEM_S = FS.properties.items.items as Rec;
const LAY_S = L.layoutsSchema() as Rec;
const SOFA = '\u{1F6CB}'; // 🛋：BMP 以外，一个码点 = 两个 UTF-16 码元

const ent = (over: Rec): Rec => ({
  id: 'custom_1',
  cat: '沙发 / 单椅',
  name: '我家的沙发',
  w: 200,
  d: 90,
  h: 80,
  color: '#8a7d6b',
  kind: 'sofa',
  img: null,
  ...over,
});

describe('S28f-1-R3-04 三处一致：长度按码点（emoji）', () => {
  const rows: [string, Rec][] = [
    ['名字 140 个 emoji（280 个码元）', { name: SOFA.repeat(140) }],
    ['名字 a + 80 个 emoji（审查者那一组）', { name: 'a' + SOFA.repeat(80) }],
    ['名字 141 个 emoji', { name: SOFA.repeat(141) }],
    ['名字 140 个汉字（对照：BMP 里码点 = 码元）', { name: '名'.repeat(140) }],
    ['分类 31 个 emoji（审查者那一组）', { cat: SOFA.repeat(31) }],
    ['分类 60 个 emoji', { cat: SOFA.repeat(60) }],
    ['分类 61 个 emoji', { cat: SOFA.repeat(61) }],
    ['链接 2000 个码点', { url: 'https://a.b/' + SOFA.repeat(2000 - 12) }],
    ['链接 2001 个码点', { url: 'https://a.b/' + SOFA.repeat(2001 - 12) }],
    ['备注 400 个 emoji', { note: SOFA.repeat(400) }],
    ['备注 401 个 emoji', { note: SOFA.repeat(401) }],
    ['图片相对路径 8192 个码点', { img: 'img/' + SOFA.repeat(8188) }],
    ['图片相对路径 8193 个码点', { img: 'img/' + SOFA.repeat(8189) }],
  ];
  for (const [what, over] of rows)
    it('自定义条目 · ' + what + '：sanitize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收', () => {
      const raw = ent(over);
      const fix = { n: 0 };
      const s = F.sanitizeCustomEntry(raw, fix);
      const kept = !!s && fix.n === 0 && same(s, raw);
      const vOk = F.validateCustomEntry(raw).length === 0;
      const sOk = schemaOk(ENTRY_S, raw);
      expect({ kept, vOk }).toEqual({ kept: sOk, vOk: sOk });
      /* 旧版内嵌件（items[].custom）同一条规则 */
      const { id: _id, ...inline } = raw;
      const it = { uid: 1, x: 1, y: 1, custom: inline };
      const si = F.sanitizeItems([it]);
      const keptI = si.fixed === 0 && same(si.list[0], it);
      const vI = F.validateItems([it]).length === 0;
      const sI = schemaOk(ITEM_S, it);
      expect({ keptI, vI }).toEqual({ keptI: sI, vI: sI });
    });
  it('期望值本身：140 个 emoji 的名字收、141 个不收（码点口径）', () => {
    expect(schemaOk(ENTRY_S, ent({ name: SOFA.repeat(140) }))).toBe(true);
    expect(schemaOk(ENTRY_S, ent({ name: SOFA.repeat(141) }))).toBe(false);
  });
  for (const [what, lv, ok] of [
    ['lv 64 个 emoji', SOFA.repeat(64), true],
    ['lv 65 个 emoji', SOFA.repeat(65), false],
  ] as [string, string, boolean][])
    it('已摆家具 · ' + what, () => {
      const it = { uid: 1, x: 1, y: 1, lv };
      const si = F.sanitizeItems([it]);
      const kept = si.fixed === 0 && same(si.list[0], it);
      expect({ kept, v: F.validateItems([it]).length === 0, s: schemaOk(ITEM_S, it) }).toEqual({
        kept: ok,
        v: ok,
        s: ok,
      });
    });
  for (const [what, name, ok] of [
    ['方案名 25 个 emoji（审查者那一组）', SOFA.repeat(25), true],
    ['方案名 40 个 emoji', SOFA.repeat(40), true],
    ['方案名 41 个 emoji', SOFA.repeat(41), false],
  ] as [string, string, boolean][])
    it('方案 · ' + what + '：normalize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收', () => {
      const lay = {
        v: 1,
        cur: 'L1',
        seq: 3,
        list: [
          { id: 'L1', name: '方案 1' },
          { id: 'L2', name },
        ],
        other: { L2: [] },
      };
      const kept = same(L.serializeLayouts(L.normalizeLayouts(lay)), lay);
      expect({ kept, v: L.validateLayouts(lay).length === 0, s: schemaOk(LAY_S, lay) }).toEqual({
        kept: ok,
        v: ok,
        s: ok,
      });
      expect(L.cleanName(name) === name).toBe(ok);
    });

  it('截断按码点、不劈开代理对：洗出来的名字 / 分类过 validate', () => {
    const s = F.sanitizeCustomEntry(ent({ name: 'a' + SOFA.repeat(200), cat: SOFA.repeat(90) }))! as Rec;
    expect(cps(s.name)).toBe(F.CUSTOM_NAME_MAX);
    expect(cps(s.cat)).toBe(F.CUSTOM_CAT_MAX);
    expect(wellFormed(s.name) && wellFormed(s.cat)).toBe(true);
    expect(F.validateCustomEntry(s)).toEqual([]);
    expect(schemaOk(ENTRY_S, s)).toBe(true);
    /* 表单「添加」走同一条清洗 */
    expect(F.cleanCustomName('a' + SOFA.repeat(200))).toBe(s.name);
    /* 截在 emoji 和空白交界处：截完再去尾部空白，仍然 well-formed */
    const t = F.cleanCustomName(SOFA.repeat(139) + ' ' + SOFA.repeat(5))!;
    expect(cps(t)).toBe(139);
    expect(wellFormed(t)).toBe(true);
  });
  it('重名时自动加「 (2)」：按码点截、不劈开代理对、首尾没有空白（过 validate）', () => {
    const nm = SOFA.repeat(40);
    let set = L.normalizeLayouts({ v: 1, cur: 'L1', seq: 2, list: [{ id: 'L1', name: nm }], other: {} });
    const mv = L.addLayout(set, [], { name: nm, items: [] })!;
    set = mv.set;
    const got = set.list[1].name;
    expect(got).not.toBe(nm);
    expect(wellFormed(got)).toBe(true);
    expect(cps(got)).toBeLessThanOrEqual(L.NAME_MAX);
    expect(L.cleanName(got)).toBe(got);
    expect(L.validateLayouts(L.serializeLayouts(set))).toEqual([]);
    /* 截掉开头之后打头的是空格（「a b c …」这种名字）：去掉，不留一个 validate 不收的名字 */
    const sp = 'abc ' + 'd'.repeat(35); // 39 个字 + 「 (2)」= 43 → 留后 40 个：打头的正好是那个空格
    let s2 = L.normalizeLayouts({ v: 1, cur: 'L1', seq: 2, list: [{ id: 'L1', name: sp }], other: {} });
    s2 = L.addLayout(s2, [], { name: sp, items: [] })!.set;
    expect(L.cleanName(s2.list[1].name)).toBe(s2.list[1].name);
  });
});

describe('S28f-1-R3-02 预算的还剩 / 超出：判定与显示同一个精度', () => {
  it('差额取整后是 0 = 正好用完（不是「超出 0」/「还剩 0」）', () => {
    expect(L.budgetGap(371, 371.22).state).toBe('even'); // 审查者：CA$ 下合计 ≈371.22，照芯片上的 371 填预算
    expect(L.budgetGap(268.6, 269).state).toBe('even'); // 审查者：US$ 下预算 268.6、合计 269
    expect(L.budgetGap(17, 16.99).state).toBe('even');
    expect(L.budgetGap(100, 100).state).toBe('even');
  });
  it('差额取整后不是 0：照旧还剩 / 超出（显示的金额就是取整后的那个数）', () => {
    expect(L.budgetGap(100, 100.5)).toEqual({ state: 'over', amount: 0.5 });
    expect(L.budgetGap(100, 99.5)).toEqual({ state: 'left', amount: 0.5 });
    expect(L.budgetGap(2000, 249).state).toBe('left');
    expect(L.budgetGap(100, 249)).toEqual({ state: 'over', amount: 149 });
  });
  it('不变式：state = even ⇔ Math.round(|差额|) = 0（与界面上 fmtMoney 的取整同一个口径）', () => {
    for (let i = 0; i < 2000; i++) {
      const b = Math.round(Math.random() * 50000) / 100,
        s = Math.round(Math.random() * 50000) / 100;
      const g = L.budgetGap(b, s);
      const r = Math.round(Math.abs(b - s));
      expect(g.state === 'even').toBe(r === 0);
      if (r !== 0) expect(g.state).toBe(b - s < 0 ? 'over' : 'left');
    }
  });
});

describe('S28f-1-R3-03 导入时方案层被洗掉的也计数', () => {
  it('budgetUnknown：文件里的预算认不出 / 带了认不出的键 = 1 处；没有 = 0', () => {
    expect(L.budgetUnknown(undefined)).toBe(0);
    expect(L.budgetUnknown(null)).toBe(0);
    expect(L.budgetUnknown({ v: 5000, cur: 'usd' })).toBe(0);
    expect(L.budgetUnknown({ v: -5, cur: 'usd' })).toBe(1); // 审查者 p9
    expect(L.budgetUnknown({ v: 5000, cur: 'eur' })).toBe(1);
    expect(L.budgetUnknown('5000')).toBe(1);
    expect(L.budgetUnknown({ v: 5000, cur: 'usd', x: 1 })).toBe(1);
  });
  it('layoutsUnknown = validateLayouts 报的条数（other 里每一件家具自己的问题不算：那些由 sanitizeItems 计）', () => {
    const ok = {
      v: 1,
      cur: 'L1',
      seq: 3,
      list: [
        { id: 'L1', name: '方案 1' },
        { id: 'L2', name: '方案 2' },
      ],
      other: { L2: [] },
    };
    expect(L.layoutsUnknown(undefined)).toBe(0);
    expect(L.layoutsUnknown(ok)).toBe(0);
    /* 审查者 p15 的两种改法 */
    const a = JSON.parse(JSON.stringify(ok));
    a.list[0].budget = { v: -1, cur: 'usd' };
    expect(L.layoutsUnknown(a)).toBe(1);
    const b = JSON.parse(JSON.stringify(ok));
    b.foo = 1;
    b.list[0].bar = 1;
    b.list[1].budget = { v: 100, cur: 'usd', x: 1 };
    expect(L.layoutsUnknown(b)).toBe(3);
    for (const raw of [a, b]) expect(L.layoutsUnknown(raw)).toBe(L.validateLayouts(raw).length);
    /* other 里不是对象的那一件：sanitizeItems 已经计过（dropped），这里不重复算 */
    const c = JSON.parse(JSON.stringify(ok));
    c.other.L2 = [{ uid: 1, x: 1, y: 1 }, 7];
    expect(L.validateLayouts(c).length).toBe(1);
    expect(L.layoutsUnknown(c)).toBe(0);
    /* 整个 lay 认不出 = 1 处 */
    expect(L.layoutsUnknown('坏的')).toBe(1);
  });
});

describe('R3ADV-05 一件都不在有名字的房间里：导出不分房间（与清单页签同一个判据）', () => {
  const base = (over: Partial<S.ShopInput> = {}): S.ShopInput => ({
    kind: 'buy',
    key: 'kivik-3',
    level: '',
    levelOrder: 0,
    cat: '沙发 / 单椅',
    catOrder: 3,
    name: 'KIVIK 三人沙发',
    dims: { w: 228, d: 95, h: 83 },
    url: '',
    price: { v: 899, exact: true },
    room: '未分房间', // app.html 给的就是这个字（ROOM_NONE）
    roomOrder: 9999,
    ...over,
  });
  const money = (v: number) => 'US$' + v.toFixed(2);
  it('「未分房间」这个名字由 shopping.ts 给（界面和导出同一个字）', () => {
    expect(S.ROOM_NONE).toBe('未分房间');
  });
  it('空白户型：CSV 没有房间小计、房间列空着；复制的文本里不挂「（未分房间）」', () => {
    const l = S.buildShoppingList([
      base({ status: 'own' }),
      base({ key: 'lack', name: 'LACK 边几', price: { v: 24.99, exact: true } }),
      base({ key: 'vitt', name: 'VITTSJÖ 边桌', price: { v: 39.99, exact: true }, status: 'maybe' }),
    ]);
    expect(l.rooms).toEqual([]);
    expect(l.rows.every((r) => r.room === '')).toBe(true);
    const csv = S.shoppingCSV(l, { currency: 'US$' });
    expect(csv).not.toMatch(/房间小计/);
    expect(csv).not.toMatch(/未分房间/);
    const txt = S.shoppingText(l, { title: '清单', money });
    expect(txt).not.toMatch(/未分房间/);
    expect(l.total).toBeCloseTo(24.99, 9);
  });
  it('对照：有一件在有名字的房间里 = 照旧分房间（不在任何房间里的那件写「未分房间」、也小计）', () => {
    const l = S.buildShoppingList([
      base({ room: '客厅', roomOrder: 0 }),
      base({ key: 'lack', name: 'LACK 边几', price: { v: 24.99, exact: true } }),
    ]);
    expect(l.rooms.map((r) => r.room)).toEqual(['客厅', '未分房间']);
    expect(S.shoppingCSV(l, { currency: 'US$' })).toMatch(/"未分房间","小计"/);
  });
});
