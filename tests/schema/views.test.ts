/* 存下来的室内机位 doc.views：sanitize 原样留着 ⇔ validate 不报；坏字段只修那一处、不连累整份文档；旧文档不变 */
import { describe, expect, it } from 'vitest';
import { blankDoc, projectSchema, validate } from '../../src/schema/project';
import { VIEWS_MAX, sanitizeDoc } from '../../src/schema/finish';

type Rec = Record<string, any>;
const view = (o: Rec = {}): Rec => ({ id: 'v1', name: '客厅 1', x: 3.5, y: 4, yaw: 120, pitch: -5, fov: 68, ...o });
const doc = (views: unknown): Rec => ({ ...blankDoc('t'), views });
const wash = (views: unknown) => {
  const d = doc(views);
  const fixed = sanitizeDoc(d);
  return { views: d.views as Rec[] | undefined, fixed, d };
};

describe('doc.views', () => {
  it('没存过机位的文档：不加键、不报', () => {
    const d = blankDoc('t') as Rec;
    const before = JSON.stringify(d);
    expect(sanitizeDoc(d)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
    expect(validate(d)).toEqual([]);
  });

  it('合法的原样留着', () => {
    const v = [view(), view({ id: 'v2', name: '卧室', lv: 'lv2', night: true, yaw: 0, pitch: 75, fov: 110 })];
    const r = wash(v);
    expect(r.fixed).toEqual([]);
    expect(r.views).toEqual(v);
    expect(validate(doc(v))).toEqual([]);
  });

  it.each([
    ['name', '', '机位 1'],
    ['name', 5, '机位 1'],
    ['name', '长'.repeat(31), '机位 1'],
    ['pitch', 80, 0],
    ['pitch', '3', 0],
    ['fov', 5, 68],
    ['fov', null, 68],
    ['id', '../x', 'v1'],
    ['lv', 7, undefined],
    ['lv', '', undefined],
    ['night', false, undefined],
    ['night', 1, undefined],
    ['junk', 1, undefined],
  ])('坏的 %s = %j → %j，这条留着', (k, bad, want) => {
    const v = [view({ [k]: bad })];
    expect(validate(doc(v)).length).toBeGreaterThan(0);
    const r = wash(v);
    expect(r.fixed.length).toBeGreaterThan(0);
    expect(r.views).toHaveLength(1);
    expect(r.views![0][k]).toEqual(want);
    expect(validate(r.d)).toEqual([]);
  });

  it.each([[{ x: 'a' }], [{ y: Number.NaN }], [{ yaw: 1e9 }], [{ x: undefined }]])(
    '没有合法坐标 / 朝向 %j → 丢掉这一条',
    (o) => {
      const r = wash([view(o), view({ id: 'v2' })]);
      expect(r.views!.map((q) => q.id)).toEqual(['v2']);
      expect(validate(r.d)).toEqual([]);
    }
  );

  it('不是数组 / 空数组 / 全坏 → 整个字段去掉；重复 id 换新的；超过上限的丢掉', () => {
    for (const bad of [null, {}, 'x', [], [null], [{ x: 1 }]]) {
      const r = wash(bad);
      expect('views' in r.d).toBe(false);
      expect(r.fixed.length).toBeGreaterThan(0);
      expect(validate(r.d)).toEqual([]);
    }
    const dup = wash([view(), view(), view({ id: 'v2' })]);
    expect(dup.views!.map((v) => v.id)).toEqual(['v1', 'v3', 'v2']);
    const many = wash(Array.from({ length: VIEWS_MAX + 3 }, (_, i) => view({ id: 'v' + (i + 1) })));
    expect(many.views).toHaveLength(VIEWS_MAX);
    expect(validate(many.d)).toEqual([]);
  });

  it('JSON Schema 里有，且不是必填', () => {
    const s = projectSchema() as Rec;
    expect(s.required).not.toContain('views');
    expect(s.properties.views.maxItems).toBe(VIEWS_MAX);
    expect(s.properties.views.items.additionalProperties).toBe(false);
  });
});
