import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateEntry } from '../../src/catalog/schema';
import { groupVariants, splitVariantName, variantTint, type VariantSource } from '../../src/catalog/variants';

const base: VariantSource = {
  id: 'a',
  cat: '沙发 / 单椅',
  name: 'Foo 沙发 · 白色',
  w: 200,
  d: 90,
  h: 80,
  kind: 'sofa',
  model: 'foo',
  price: 500,
  color: '#ffffff',
};
const e = (id: string, o: Partial<VariantSource> = {}): VariantSource => ({ ...base, id, ...o });
const shape = (l: VariantSource[]): string =>
  groupVariants(l)
    .map((g) => g.items.map((c) => c.id).join('+'))
    .join(' ');
const blue = { name: 'Foo 沙发 · 蓝色', color: '#0000ff' };

describe('同款不同色：推断', () => {
  it('模型 / 尺寸 / 价格相同、名字只差配色 → 合', () => {
    expect(shape([e('a'), e('b', blue)])).toBe('a+b');
    expect(variantTint(e('b', blue))).toBe('蓝色');
    expect(splitVariantName('X · 收起 · 黑橡')).toEqual({ base: 'X · 收起', tint: '黑橡' });
  });
  it.each([
    ['宽不同', { w: 220 }],
    ['高不同', { h: 90 }],
    ['价格不同', { price: 600 }],
    ['模型不同', { model: 'bar' }],
    ['分类不同', { cat: '儿童沙发' }],
    ['款名不同', { name: 'Bar 沙发 · 蓝色' }],
    ['来源不同', { sourcePack: 'p1' }],
    ['没有自己的模型', { model: undefined }],
  ])('%s → 不合', (_t, o) => {
    expect(shape([e('a'), e('b', { ...blue, ...o })])).toBe('a b');
  });
  it.each(['左贵妃', '放平', '带脚凳', '2 件套', '180 cm', 'left chaise'])(
    '最后一段是「%s」（不是配色）→ 不合',
    (t) => {
      expect(
        shape([e('a', { name: 'Foo 沙发 · 右贵妃' }), e('b', { name: 'Foo 沙发 · ' + t, color: '#0000ff' })])
      ).toBe('a b');
    }
  );
  it('颜色字段一模一样 = 分不出是哪个色 → 不合', () => {
    expect(shape([e('a'), e('b', { name: 'Foo 沙发 · 另一种' })])).toBe('a b');
  });
});

describe('同款不同色：写明 group', () => {
  it('价格 / 模型 / 名字不同也合；尺寸不同照样分开；不同来源不串', () => {
    const g = { group: 'foo' };
    expect(shape([e('a', g), e('b', { ...g, ...blue, price: 900, model: 'x', name: '别的名字' })])).toBe('a+b');
    expect(shape([e('a', g), e('b', { ...g, ...blue, w: 300 })])).toBe('a b');
    expect(shape([e('a', g), e('b', { ...g, ...blue, sourcePack: 'p' })])).toBe('a b');
  });
  it('校验：保留、去空白；格式不对只去掉字段，不拒收', () => {
    const ok = validateEntry({ ...base, id: 'g1', group: ' foo ' });
    expect(ok.entry?.group).toBe('foo');
    expect(ok.issues).toEqual([]);
    const bad = validateEntry({ ...base, id: 'g2', group: 7 });
    expect(bad.ok).toBe(true);
    expect(bad.entry?.group).toBeUndefined();
    expect(bad.issues.map((i) => i.field)).toEqual(['group']);
  });
});

describe('内置目录', () => {
  const src = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
  const a = src.indexOf('const CATALOG = [');
  const all = new Function('return (' + src.slice(a + 16, src.indexOf('\n];', a) + 2) + ')')() as VariantSource[];
  const gs = groupVariants(all);
  const of = (id: string): string =>
    (gs.find((g) => g.items.some((c) => c.id === id))?.items || []).map((c) => c.id).join();
  it('每一条恰好在一款里，次序不变', () => {
    expect(gs.flatMap((g) => g.items.map((c) => c.id)).sort()).toEqual(all.map((c) => c.id).sort());
  });
  it('推出来的同款：除了配色，款名一致（人工过过一遍的规则）', () => {
    for (const g of gs)
      if (g.items.length > 1 && !g.items[0].group)
        expect(new Set(g.items.map((c) => splitVariantName(c.name).base)).size, g.key).toBe(1);
  });
  it('不该合的没合：流明不同的四款护眼灯、收起 / 拉开、沙发 / 放平、不同画心', () => {
    expect(of('hw-02e')).toBe('hw-02e');
    expect(of('benchwright-x')).toBe('benchwright-x');
    expect(of('brittany-x')).toBe('brittany-x');
    expect(of('art-tall-a')).toBe('art-tall-a');
    expect(of('pg_chestnut_m')).toBe('pg_chestnut_m');
  });
  it('价格不同但写了 group 的合上了', () => {
    expect(of('sap-aq-m')).toBe('sap-aq-m,sap-aq-b');
    expect(of('mmjeep12-red')).toBe('mmjeep12-black,mmjeep12-blue,mmjeep12-red,mmjeep12-pink');
    expect(of('hemnes8')).toBe('hemnes_d8,hemnes8');
  });
});
