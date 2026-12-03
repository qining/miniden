/* S28f-1 复核第 2 轮（home-v2 §S29 S28f-1 复核第 2 轮）：
   1) R2-03 / N3：三处一致补上「认不出的键」—— 自定义条目（customCat 与旧版内嵌件 custom）、同款的 base、方案的 budget / 列表项 / lay 顶层：
      sanitize / normalize 丢掉（自定义条目还计一处「认不出」）⇔ validate 报 ⇔ JSON Schema 不收（additionalProperties:false）；
      base 只是键序不同 = 原样（不计「认不出」：以前按 JSON.stringify 比，键序一变就算一处）；
      lay.other 的键要是列表里别的方案（normalize 只留这些）、里面每一项要是对象（itemsOf 只留对象）—— 跨字段，validate 报、description 写明；
   2) ADV2-06：名字 / 分类截在空白上 —— 截完再去掉尾部空白（sanitize 出来的东西 validate 一定收）；表单的名字框 maxlength = 存档上限 140，
      「添加」走同一条清洗规则（cleanCustomName）；
   3) 不变式：sanitize 的输出过 validate、再洗一次不变（幂等）；normalize → serialize 的输出过 validateLayouts。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as F from '../../src/schema/finish';
import { layoutsSchema, normalizeLayouts, serializeLayouts, validateLayouts } from '../../src/storage/layouts';

type Rec = Record<string, any>;

/* JSON Schema 求值器（同 s28f-r1.test.ts，另认 additionalProperties: false —— draft-07：properties 以外的键一律不收） */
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

/* 键序不计的「同一个值」 */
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

const FS = F.furnitureSchema() as Rec;
const ENTRY_S = FS.properties.customCat.items as Rec;
const ITEM_S = FS.properties.items.items as Rec;
const LAY_S = layoutsSchema() as Rec;

const baseEntry = (): Rec => ({
  id: 'custom_1',
  cat: '沙发 / 单椅',
  name: 'KIVIK 三人沙发（我家的）',
  w: 228,
  d: 95,
  h: 83,
  color: '#8a7d6b',
  kind: 'sofa',
  img: null,
  model: 'kivik-3',
  base: { w: 228, d: 95, h: 83 },
});

describe('R2-03 / N3：自定义条目里认不出的键 —— sanitize 丢掉并计一处 ⇔ validate 报 ⇔ JSON Schema 不收', () => {
  const rows: [string, Rec, boolean, number][] = [
    /* [说明, 补丁, 三处都「原样 / 不报 / 收」, sanitize 计几处] */
    ['全是认得的键（对照）', {}, true, 0],
    ['顶层多一个 foo', { foo: 1 }, false, 1],
    ['顶层多两个（foo / bar）', { foo: 1, bar: 'x' }, false, 2],
    ['base 多一个 x', { base: { w: 228, d: 95, h: 83, x: 1 } }, false, 1],
    ['base 只是键序不同', { base: { h: 83, w: 228, d: 95 } }, true, 0],
    ['base 键序不同 + 多一个键', { base: { d: 95, x: 0, h: 83, w: 228 } }, false, 1],
  ];
  it.each(rows)('%s', (_n, patch, ok, nFix) => {
    const e = { ...baseEntry(), ...patch };
    const fix = { n: 0 };
    const s = F.sanitizeCustomEntry(e, fix)!;
    const kept = same(s, e);
    expect([kept, F.validateCustomEntry(e).length === 0, schemaOk(ENTRY_S, e)]).toEqual([ok, ok, ok]);
    expect(fix.n).toBe(nFix);
    /* 洗出来的那条三处都收 */
    expect([F.validateCustomEntry(s), schemaOk(ENTRY_S, s)]).toEqual([[], true]);
  });
  it('validate 报的路径指到那个键', () => {
    expect(F.validateCustomEntry({ ...baseEntry(), foo: 1 }).map((x) => x.path)).toEqual(['customCat[0].foo']);
    expect(F.validateCustomEntry({ ...baseEntry(), base: { w: 228, d: 95, h: 83, x: 1 } }).map((x) => x.path)).toEqual([
      'customCat[0].base',
    ]);
  });
  it('值是 undefined 的键 = 没有这个键（JSON 里写不出来；三处都不算它）', () => {
    const e = { ...baseEntry(), foo: undefined };
    const fix = { n: 0 };
    F.sanitizeCustomEntry(e, fix);
    expect([fix.n, F.validateCustomEntry(e)]).toEqual([0, []]);
  });
});

describe('R2-03 / N3：旧版内嵌件 custom 里认不出的键（含 id：内嵌件没有 id）', () => {
  const it0 = (custom: Rec): Rec => ({ uid: 1, x: 2, y: 3, rot: 0, custom });
  const plain = { name: '旧盒子', cat: '自定义', w: 80, d: 40, h: 90, color: '#888888', kind: 'box', img: null };
  const rows: [string, Rec, boolean][] = [
    ['全是认得的键（对照）', plain, true],
    ['多一个 foo', { ...plain, foo: 1 }, false],
    ['带了 id', { ...plain, id: 'custom_9' }, false],
    ['带了一个认不出的 id（以前整件 custom 被丢掉）', { ...plain, id: '!!' }, false],
  ];
  it.each(rows)('%s', (_n, custom, ok) => {
    const raw = it0(custom);
    const r = F.sanitizeItems([raw]);
    const out = r.list[0] as Rec;
    expect([same(out, raw), F.validateItems([raw]).length === 0, schemaOk(ITEM_S, raw)]).toEqual([ok, ok, ok]);
    expect(r.fixed).toBe(ok ? 0 : 1);
    /* 内嵌件本身留着（只丢那个键） */
    expect(out.custom && out.custom.name).toBe('旧盒子');
    expect([F.validateItems(r.list), schemaOk(ITEM_S, out)]).toEqual([[], true]);
  });
});

describe('R2-03 / N3：方案 lay 里认不出的键 —— normalize 丢掉 ⇔ validate 报 ⇔ JSON Schema 不收', () => {
  const lay = (patch: Rec): Rec => ({
    v: 1,
    cur: 'L1',
    seq: 3,
    list: [
      { id: 'L1', name: '方案 1', budget: { v: 1500, cur: 'usd' } },
      { id: 'L2', name: '方案 2' },
    ],
    other: { L2: [{ uid: 1, ref: 'kivik-3', x: 1, y: 1, rot: 0 }] },
    ...patch,
  });
  const kept = (raw: Rec) => same(serializeLayouts(normalizeLayouts(raw)), raw);
  const rows: [string, Rec, boolean][] = [
    ['全是认得的键（对照）', {}, true],
    [
      'budget 多一个 x',
      {
        list: [
          { id: 'L1', name: '方案 1', budget: { v: 1500, cur: 'usd', x: 1 } },
          { id: 'L2', name: '方案 2' },
        ],
      },
      false,
    ],
    [
      'budget 只是键序不同',
      {
        list: [
          { id: 'L1', name: '方案 1', budget: { cur: 'usd', v: 1500 } },
          { id: 'L2', name: '方案 2' },
        ],
      },
      true,
    ],
    [
      '列表项多一个 foo',
      {
        list: [
          { id: 'L1', name: '方案 1', foo: true },
          { id: 'L2', name: '方案 2' },
        ],
      },
      false,
    ],
    ['顶层多一个 foo', { foo: 1 }, false],
  ];
  it.each(rows)('%s', (_n, patch, ok) => {
    const raw = lay(patch);
    expect([kept(raw), validateLayouts(raw).length === 0, schemaOk(LAY_S, raw)]).toEqual([ok, ok, ok]);
    expect(validateLayouts(serializeLayouts(normalizeLayouts(raw)))).toEqual([]);
  });
  /* JSON Schema 写不出来的（跨字段）：other 的键要是列表里别的方案；normalize 只留这些 —— validate 报、description 写明 */
  const cross: [string, Rec][] = [
    ['other 里有列表里没有的方案', { other: { L2: [], L9: [] } }],
    ['other 里有当前方案', { other: { L1: [], L2: [] } }],
  ];
  it.each(cross)('%s：validate 报、normalize 改', (_n, patch) => {
    const raw = lay(patch);
    expect([kept(raw), validateLayouts(raw).length > 0]).toEqual([false, true]);
  });
  it('other 里不是对象的一项（null / 数字 / 数组）：normalize 丢掉 ⇔ validate 报 ⇔ JSON Schema 不收', () => {
    for (const bad of [null, 3, [1]]) {
      const raw = lay({ other: { L2: [bad, { uid: 1, ref: 'kivik-3', x: 1, y: 1, rot: 0 }] } });
      expect([kept(raw), validateLayouts(raw).length > 0, schemaOk(LAY_S, raw)]).toEqual([false, true, false]);
    }
  });
  it('description 写明 other 的键这条跨字段规则', () => {
    expect(String(LAY_S.description)).toMatch(/other/);
  });
});

describe('ADV2-06：名字 / 分类截在空白上 —— 截完再去尾部空白', () => {
  const NAME_MAX = 140,
    CAT_MAX = 60;
  const rows: [string, Rec, Rec][] = [
    ['名字第 140 字是空格', { name: 'x'.repeat(139) + ' y' }, { name: 'x'.repeat(139) }],
    ['名字 138 字后跟三个空格再一个字', { name: 'a'.repeat(138) + '   b' }, { name: 'a'.repeat(138) }],
    ['名字截在换行上', { name: 'n'.repeat(139) + '\nz' }, { name: 'n'.repeat(139) }],
    ['分类第 60 字是空格', { cat: 'c'.repeat(59) + ' d' }, { cat: 'c'.repeat(59) }],
    ['名字正好 140 字（对照）', { name: 'k'.repeat(140) }, { name: 'k'.repeat(140) }],
  ];
  it.each(rows)('%s', (_n, patch, want) => {
    const e = { ...baseEntry(), ...patch };
    const s = F.sanitizeCustomEntry(e)!;
    for (const k of Object.keys(want)) expect(s[k]).toBe(want[k]);
    expect([F.validateCustomEntry(s), schemaOk(ENTRY_S, s)]).toEqual([[], true]);
  });
  it('上限常量：名字 140、分类 60（与 validate / JSON Schema 同一组）', () => {
    expect([F.CUSTOM_NAME_MAX, F.CUSTOM_CAT_MAX]).toEqual([NAME_MAX, CAT_MAX]);
    expect([ENTRY_S.properties.name.maxLength, ENTRY_S.properties.cat.maxLength]).toEqual([NAME_MAX, CAT_MAX]);
  });
  it('表单「添加」走同一条清洗规则 cleanCustomName：去首尾空白、截到 140 再去尾部空白、空 = null', () => {
    expect(typeof F.cleanCustomName).toBe('function');
    expect(F.cleanCustomName('  我家的沙发  ')).toBe('我家的沙发');
    expect(F.cleanCustomName('y'.repeat(139) + ' zzz')).toBe('y'.repeat(139));
    expect(F.cleanCustomName('w'.repeat(143))).toBe('w'.repeat(140));
    expect([F.cleanCustomName('   '), F.cleanCustomName(''), F.cleanCustomName(3)]).toEqual([null, null, null]);
  });
  it('app.html 的名字框 #cfName 有 maxlength = 140（真键盘打不出超长的名字）', () => {
    const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
    const m = /<input\b[^>]*id="cfName"[^>]*>/.exec(html);
    expect(m && /maxlength="(\d+)"/.exec(m[0])?.[1]).toBe(String(NAME_MAX));
  });
});

describe('不变式：sanitize 的输出过 validate、再洗一次不变；normalize → serialize 的输出过 validateLayouts', () => {
  const weird: unknown[] = [
    { ...baseEntry(), foo: 1, base: { h: 83, w: 228, d: 95, x: 2 } },
    { ...baseEntry(), name: ' 前后有空格 ', cat: 'x'.repeat(59) + ' y' },
    { ...baseEntry(), name: 'z'.repeat(139) + '\t' + 'q'.repeat(9), lum: -1, cct: 'warm', dimmable: 'yes', z: 999 },
    { ...baseEntry(), w: 0.2, d: 99999, h: '3', color: 'red', kind: 'Sofa!', url: 'javascript:1', img: '<x>' },
    { id: 'custom_2', w: 50, d: 50, name: '   ', cat: '' },
    { id: 'custom_3', w: 50, d: 50, seat: 62, seatH: 0, glassShelf: 'y', spShelves: 2, model: '../x', wood: 'Oak' },
  ];
  it.each(weird.map((w, i) => [i, w]))('自定义条目 #%d', (_i, raw) => {
    const s1 = F.sanitizeCustomEntry(raw)!;
    expect(s1).not.toBeNull();
    expect(F.validateCustomEntry(s1)).toEqual([]);
    expect(schemaOk(ENTRY_S, s1)).toBe(true);
    expect(F.sanitizeCustomEntry(s1)).toEqual(s1);
    const fix = { n: 0 };
    F.sanitizeCustomEntry(s1, fix);
    expect(fix.n).toBe(0);
  });
  it('家具（含内嵌件）', () => {
    const raw = [
      { uid: 1, x: 1, y: 1, rot: 'x', st: 'buy', custom: { name: ' a ', w: 80, d: 40, foo: 1, id: '!!' } },
      { uid: 1, x: 2, y: 2, ref: '../bad', color: 'red', lv: 3 },
      { uid: 'u', x: 3, y: 3, st: 'own' },
    ];
    const s1 = F.sanitizeItems(raw).list;
    expect(F.validateItems(s1)).toEqual([]);
    expect(s1.every((x) => schemaOk(ITEM_S, x))).toBe(true);
    expect(F.sanitizeItems(s1)).toEqual({ list: s1, dropped: 0, fixed: 0 });
  });
  it('方案 lay', () => {
    const raw = {
      v: 7,
      foo: 1,
      cur: 'L2',
      seq: 1.5,
      list: [
        { id: 'L1', name: ' 方案 1', budget: { v: -1, cur: 'usd' }, bar: 2 },
        { id: 'L2', name: '方案 2', budget: { cur: 'cad', v: 99, x: 1 } },
        { id: 'L1', name: '重复' },
      ],
      other: { L1: [null, { uid: 1, x: 1, y: 1 }], L2: [], L7: [] },
    };
    const out = serializeLayouts(normalizeLayouts(raw));
    expect(validateLayouts(out)).toEqual([]);
    expect(schemaOk(LAY_S, out)).toBe(true);
    expect(serializeLayouts(normalizeLayouts(out))).toEqual(out);
  });
});
