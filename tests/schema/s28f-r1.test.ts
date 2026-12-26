/* S28f-1 复核第 1 轮（home-v2 §S29 S28f-1 复核第 1 轮）：
   1) R1-03：「做一件我家的同款」把原件的光参数（lum / cct / dimmable）与缺省离地（z）一起带上 —— 这四个字段在自定义条目上
      三处一致（sanitize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收）；
   2) R1-04 / F2 / ADV1-04：同款记下原件的目录尺寸 base（3D = 原件的模型按「填的 ÷ 原件」缩放），存档里的宽深高下限 = 目录条目的下限
      （1cm：目录里本来就有 1cm 厚的地毯、2.5cm 深的挂画 —— 以前同款被夹到 5cm）；用户填的仍从 5cm 起，同款那一维的原件更薄时从原件起；
   3) ADV1-11：furnitureSchema / layoutsSchema 在老字段上也与 validate / sanitize 同一口径（名字首尾空白、图片地址、v / seq）；
      JSON Schema 写不出来的跨字段规则（cur 在列表里、seq 大于列表里最大的编号、编号 / id 不重复）在 schema 的 description 里写明，
      validate 照样报、sanitize / normalize 照样改。 */
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_INPUT_MIN_CM,
  CUSTOM_MAX_CM,
  CUSTOM_MIN_CM,
  ENTRY_CCT_K,
  ENTRY_LUM,
  ENTRY_Z_CM,
  customCmFromInput,
  furnitureSchema,
  sanitizeCustomEntry,
  sanitizeItems,
  validateCustomEntry,
  validateItems,
} from '../../src/schema/finish';
import { layoutsSchema, normalizeLayouts, serializeLayouts, validateLayouts } from '../../src/storage/layouts';
import { ENTRY_MAX_CM, ENTRY_MIN_CM } from '../../src/catalog/schema';

type Rec = Record<string, any>;

/* JSON Schema 叶子规则的最小求值器（同 s28f-fields.test.ts；本仓库不装 ajv） */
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
    if (s.additionalProperties && typeof s.additionalProperties === 'object')
      for (const [k, x] of Object.entries(v as Rec))
        if (!(s.properties && k in s.properties) && !schemaOk(s.additionalProperties as Rec, x)) return false;
    return true;
  }
  return true;
}

const FS = furnitureSchema() as Rec;
const ENTRY_S = FS.properties.customCat.items as Rec;
const ITEM_S = FS.properties.items.items as Rec;
const LAY_S = layoutsSchema() as Rec;

const baseEntry = (): Rec => ({
  id: 'custom_1',
  cat: '落地灯',
  name: 'VIDJA 落地灯（我家的）',
  w: 40,
  d: 40,
  h: 138,
  color: '#f2efe8',
  kind: 'lamp',
  img: null,
  model: 'vidja',
});

describe('R1-04 / F2：存档里的宽深高与目录条目同一个范围；用户填的从 5cm 起', () => {
  it('CUSTOM_MIN_CM / CUSTOM_MAX_CM = 目录条目的 ENTRY_MIN_CM / ENTRY_MAX_CM；填的下限 5cm', () => {
    expect([CUSTOM_MIN_CM, CUSTOM_MAX_CM]).toEqual([ENTRY_MIN_CM, ENTRY_MAX_CM]);
    expect(CUSTOM_INPUT_MIN_CM).toBe(5);
  });
  /* 目录里最薄的几件（MORUM 地毯高 1、PJÄTTERYD 挂画深 2.5、WK 爬行垫高 4）：同款的尺寸一个不改 */
  it.each([
    ['h', 1],
    ['d', 2.5],
    ['h', 4],
    ['w', 1],
  ])('同款 %s = %j cm 原样留着（不夹到 5cm）', (k, v) => {
    const e = { ...baseEntry(), [k]: v, base: { w: 40, d: 40, h: 138, [k]: v } };
    const s = sanitizeCustomEntry(e)!;
    expect([s[k], validateCustomEntry(e).length, schemaOk(ENTRY_S, e)]).toEqual([v, 0, true]);
  });
  it('填的：普通自定义件 4.9cm 拒、5cm 收；同款那一维原件 1cm 时 1cm 收、0.9cm 拒；英寸同一口径', () => {
    expect(customCmFromInput('4.9', 'cm').ok).toBe(false);
    expect(customCmFromInput('5', 'cm').ok).toBe(true);
    expect(customCmFromInput('1', 'cm', 1)).toEqual({ ok: true, cm: 1 });
    expect(customCmFromInput('0.9', 'cm', 1).ok).toBe(false);
    expect(customCmFromInput('2.5', 'cm', 2.5)).toEqual({ ok: true, cm: 2.5 });
    expect(customCmFromInput('0.4', 'in', 1)).toEqual({ ok: true, cm: 1.016 }); // s30：英寸不再先取整到毫米（36.25″ 以前读回 36.3″）；cm 照旧一位小数
    for (const v of [36, 36.25, 25.5, 12.75]) {
      const r = customCmFromInput(String(v), 'in');
      expect(r.ok && Math.round((r.cm / 2.54) * 1000) / 1000).toBe(v);
    }
    expect(customCmFromInput('91.44', 'cm')).toEqual({ ok: true, cm: 91.4 });
    /* minCm 只能往下放到存档的下限、不能往上抬过 5cm：传 50 也照 5cm 算 */
    expect(customCmFromInput('6', 'cm', 50).ok).toBe(true);
    expect(customCmFromInput('0.5', 'cm', 0.2).ok).toBe(false);
    const r = customCmFromInput('0.5', 'cm', 1);
    expect(r.ok === false && /1–1200/.test(r.why)).toBe(true);
  });
});

describe('R1-03 / R1-04：同款带上的字段三处一致（lum / cct / dimmable / z / base）', () => {
  const vals: [string, unknown, boolean][] = [
    ['lum', 6000, true],
    ['lum', 16000, true],
    ['lum', 100000, true],
    ['lum', 100001, false],
    ['lum', 0, false],
    ['lum', -800, false],
    ['lum', '800', false],
    ['cct', 4000, true],
    ['cct', 1000, true],
    ['cct', 999, false],
    ['cct', 10001, false],
    ['cct', Number.NaN, false],
    ['dimmable', true, true],
    ['dimmable', false, false],
    ['dimmable', 'yes', false],
    ['z', 110, true],
    ['z', 0, true],
    ['z', 300, true],
    ['z', 300.1, false],
    ['z', -1, false],
    ['base', { w: 230, d: 160, h: 1 }, true],
    ['base', { w: 40, d: 40, h: 138 }, true],
    ['base', { w: 230, d: 160 }, false],
    ['base', { w: 0.5, d: 160, h: 1 }, false],
    ['base', { w: 230, d: 160, h: '1' }, false],
    ['base', [230, 160, 1], false],
    ['base', null, false],
  ];
  it('范围（写死的期望）：色温 1000–10000K、亮度 1–100000lm、缺省离地 0–300cm（与目录条目的 z 同一个范围）', () => {
    expect([ENTRY_CCT_K, ENTRY_LUM, ENTRY_Z_CM]).toEqual([
      [1000, 10000],
      [1, 100000],
      [0, 300],
    ]);
  });
  it.each(vals)('%s = %j', (k, v, ok) => {
    const e = { ...baseEntry(), [k]: v };
    const s = sanitizeCustomEntry(e)!;
    const kept = JSON.stringify(s[k]) === JSON.stringify(v) && s[k] !== undefined;
    expect([kept, validateCustomEntry(e).length === 0, schemaOk(ENTRY_S, e)]).toEqual([ok, ok, ok]);
  });
  it('认不出的只丢这个字段、整条照收；N 处设置认不出照样计数', () => {
    const fix = { n: 0 };
    const s = sanitizeCustomEntry({ ...baseEntry(), lum: -1, cct: 'warm', z: 999, base: { w: 1 } }, fix)!;
    expect(s && s.id).toBe('custom_1');
    expect(['lum', 'cct', 'z', 'base'].filter((k) => k in s)).toEqual([]);
    expect(fix.n).toBe(4);
    const fix2 = { n: 0 };
    sanitizeCustomEntry(
      { ...baseEntry(), lum: 6000, cct: 4000, dimmable: true, z: 110, base: { w: 40, d: 40, h: 138 } },
      fix2
    );
    expect(fix2.n).toBe(0);
  });
});

describe('ADV1-11：老字段上 furnitureSchema 与 validate / sanitize 同一口径', () => {
  const entryVals: [string, unknown, boolean][] = [
    ['name', 'VIDJA', true],
    ['name', ' VIDJA', false],
    ['name', 'VIDJA ', false],
    ['name', '两个\n字', true],
    ['name', '   ', false],
    ['cat', '落地灯', true],
    ['cat', '落地灯 ', false],
    ['cat', '', false],
    ['img', 'https://example.com/a(1).png', true],
    ['img', 'sofa.png', true],
    ['img', 'file:///Users/x/a.png', true],
    ['img', 'data:image/png;base64,AAAA', true],
    ['img', 'DATA:IMAGE/png;base64,AAAA', true],
    ['img', 'javascript:alert(1)', false],
    ['img', 'data:text/html,<b>', false],
    ['img', 'a<b.png', false],
    ['img', 'a\u0007b.png', false],
    ['img', 'x'.repeat(8193), false],
    ['img', 'data:image/png;base64,' + 'A'.repeat(9000), true],
    ['img', '', false],
  ];
  const lab = (v: unknown) =>
    typeof v === 'string' && v.length > 40
      ? JSON.stringify(v.slice(0, 24)) + '…（' + v.length + ' 字）'
      : JSON.stringify(v);
  it.each(entryVals.map(([k, v, ok]) => [k, lab(v), v, ok] as const))('自定义条目 %s = %s', (k, _l, v, ok) => {
    const e = { ...baseEntry(), [k]: v };
    const s = sanitizeCustomEntry(e)!;
    const kept = s[k] === v;
    expect([kept, validateCustomEntry(e).length === 0, schemaOk(ENTRY_S, e)]).toEqual([ok, ok, ok]);
  });
  it('旧版内嵌件 custom 的名字也是同一条（schema 的 items[].custom）', () => {
    const it0 = { uid: 1, x: 1, y: 1, rot: 0, custom: { name: ' 旧盒子', w: 80, d: 40, h: 90 } };
    expect([validateItems([it0]).length > 0, schemaOk(ITEM_S, it0)]).toEqual([true, false]);
    expect((sanitizeItems([it0]).list[0].custom as Rec).name).toBe('旧盒子');
  });

  const lay = (patch: Rec): Rec => ({
    v: 1,
    cur: 'L1',
    seq: 3,
    list: [
      { id: 'L1', name: '方案 1' },
      { id: 'L2', name: '方案 2' },
    ],
    other: { L2: [] },
    ...patch,
  });
  /* normalize → serialize 之后跟原样一样 = 「留着」 */
  const keptLay = (raw: Rec) => JSON.stringify(serializeLayouts(normalizeLayouts(raw))) === JSON.stringify(raw);
  const layVals: [string, Rec, boolean][] = [
    ['原样', {}, true],
    [
      '名字首空格',
      {
        list: [
          { id: 'L1', name: ' 方案 1' },
          { id: 'L2', name: '方案 2' },
        ],
      },
      false,
    ],
    [
      '名字尾空格',
      {
        list: [
          { id: 'L1', name: '方案 1' },
          { id: 'L2', name: '方案 2 ' },
        ],
      },
      false,
    ],
    ['v = 2', { v: 2 }, false],
    ['seq = 1', { seq: 1 }, false],
    ['seq = 3.5', { seq: 3.5 }, false],
    ['seq = "3"', { seq: '3' }, false],
    ['seq = 9', { seq: 9 }, true],
  ];
  it.each(layVals)('方案 lay：%s', (_n, patch, ok) => {
    const raw = lay(patch);
    expect([keptLay(raw), validateLayouts(raw).length === 0, schemaOk(LAY_S, raw)]).toEqual([ok, ok, ok]);
  });

  /* JSON Schema（draft-07）写不出来的跨字段规则：validate 照样报、normalize / sanitize 照样改，schema 的 description 里写明 */
  it('跨字段规则：cur 不在列表里 / seq 不大于列表里最大的编号 / 方案 id 重复 —— validate 报、normalize 改、schema 写明', () => {
    for (const patch of [
      { cur: 'L7' },
      { seq: 2 },
      {
        list: [
          { id: 'L1', name: '方案 1' },
          { id: 'L1', name: '方案 2' },
        ],
      },
    ]) {
      const raw = lay(patch);
      expect(validateLayouts(raw).length > 0).toBe(true);
      expect(keptLay(raw)).toBe(false);
    }
    expect(String(LAY_S.description)).toMatch(/cur/);
    expect(String(LAY_S.description)).toMatch(/seq/);
  });
  it('跨字段规则：家具编号重复 / 自定义条目 id 重复 —— validate 报、sanitize 改、schema 写明', () => {
    const items = [
      { uid: 1, ref: 'a', x: 1, y: 1 },
      { uid: 1, ref: 'b', x: 2, y: 2 },
    ];
    expect(validateItems(items).length > 0).toBe(true);
    expect(sanitizeItems(items).list.map((i) => i.uid)).toEqual([1, 2]);
    expect(String(FS.description)).toMatch(/uid/);
    expect(String(FS.description)).toMatch(/id/);
  });
});
