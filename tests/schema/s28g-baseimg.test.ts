/* S28g（S29-12）：底图透明度 baseImage.opacity —— 新字段的三处一致：sanitize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收；
   坏值 sanitize 修好（夹进范围 / 丢掉）后 validate 一个错都不报；旧档（没有这个字段）洗完一个字节不变。 */
import { describe, expect, it } from 'vitest';
import { blankDoc, validate, projectSchema } from '../../src/schema/project';
import { sanitizeDoc, BASEIMG_OPACITY } from '../../src/schema/finish';

type Rec = Record<string, any>;
const bi = (extra: Rec = {}) => ({
  data: 'data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAA',
  w: 64,
  h: 48,
  mPerPx: 0.01,
  ox: 0,
  oy: 0,
  ...extra,
});
const doc = (extra: Rec = {}): Rec => {
  const d = blankDoc('底图') as unknown as Rec;
  d.baseImage = bi(extra);
  return d;
};
const paths = (d: Rec) => validate(d as never).map((e) => e.path);

describe('baseImage.opacity', () => {
  it('合法：0.05 / 0.62 / 1 —— validate 不报、sanitize 不改', () => {
    for (const v of [0.05, 0.3, 0.62, 1]) {
      const d = doc({ opacity: v });
      const before = JSON.stringify(d);
      expect(sanitizeDoc(d)).toEqual([]);
      expect(JSON.stringify(d)).toBe(before);
      expect(paths(d)).not.toContain('baseImage.opacity');
    }
  });
  it('不写 = 缺省（旧档）：洗完一个字节不变、validate 不报', () => {
    const d = doc();
    const before = JSON.stringify(d);
    expect(sanitizeDoc(d)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
    expect(paths(d)).toEqual([]);
  });
  it('坏值：validate 报 baseImage.opacity；sanitize 夹进范围（数）或丢掉（不是数），洗完 validate 不报', () => {
    for (const [v, want] of [
      [0, BASEIMG_OPACITY[0]],
      [-1, BASEIMG_OPACITY[0]],
      [1.5, 1],
      [99, 1],
    ] as Array<[number, number]>) {
      const d = doc({ opacity: v });
      expect(paths(d)).toContain('baseImage.opacity');
      const issues = sanitizeDoc(d);
      expect(issues.some((i) => i.path === 'baseImage.opacity')).toBe(true);
      expect(d.baseImage.opacity).toBe(want);
      expect(paths(d)).toEqual([]);
    }
    for (const v of ['0.5', null, NaN, {}, true]) {
      const d = doc({ opacity: v });
      expect(paths(d)).toContain('baseImage.opacity');
      sanitizeDoc(d);
      expect('opacity' in d.baseImage).toBe(false);
      expect(paths(d)).toEqual([]);
    }
  });
  it('别的楼层的底图同样洗（levels[i].baseImage）', () => {
    const d = doc();
    d.levels = [
      { id: d.level || 'lv1', name: '一层', elev: 0 },
      { id: 'lv2', name: '二层', elev: 9, baseImage: bi({ opacity: 7 }) },
    ];
    d.level = d.levels[0].id;
    sanitizeDoc(d);
    expect(d.levels[1].baseImage.opacity).toBe(1);
  });
  it('fade（描完图以后的透明度）：与 opacity 同一口径，坏值只修它自己', () => {
    const ok = doc({ opacity: 0.5, fade: 0.2 });
    expect(sanitizeDoc(ok)).toEqual([]);
    expect(paths(ok)).toEqual([]);
    const d = doc({ opacity: 0.5, fade: 9 });
    expect(paths(d)).toEqual(['baseImage.fade']);
    expect(sanitizeDoc(d).map((i) => i.path)).toEqual(['baseImage.fade']);
    expect(d.baseImage).toMatchObject({ opacity: 0.5, fade: 1 });
    const bad = doc({ fade: 'x' });
    sanitizeDoc(bad);
    expect('fade' in bad.baseImage).toBe(false);
    expect(paths(bad)).toEqual([]);
  });
  it('JSON Schema 收 0.05–1 的数', () => {
    const s = projectSchema() as Rec;
    const b = (s.properties && s.properties.baseImage) || (s.definitions && s.definitions.baseImage);
    expect(b).toBeTruthy();
    expect(b.properties.opacity).toEqual({ type: 'number', minimum: BASEIMG_OPACITY[0], maximum: BASEIMG_OPACITY[1] });
    expect(b.required).not.toContain('opacity');
    expect(b.properties.fade).toEqual(b.properties.opacity);
    expect(b.required).not.toContain('fade');
  });
});
