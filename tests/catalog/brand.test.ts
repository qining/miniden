import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  brandHit,
  brandLabels,
  brandOf,
  FAV_MAX,
  parseIdList,
  priceTier,
  pushId,
  RECENT_MAX,
  splitBrandToken,
  storeOf,
} from '../../src/catalog/brand';
import { validateEntry } from '../../src/catalog/schema';
import { validatePack } from '../../src/catalog/packs';

const base = { id: 'x', cat: 'c', name: 'n', w: 10, d: 10, h: 10, kind: 'sofa', price: 5 };

describe('S31 品牌 / 店', () => {
  it('写了就用写的；没写按域名推；推不出 = 空', () => {
    expect(brandLabels({ url: 'https://www.ikea.com/us/en/p/x' })).toEqual(['IKEA']);
    expect(brandLabels({ url: 'https://us.nuby.com/a' })).toEqual(['Nuby']);
    expect(brandLabels({ brand: 'Razor', url: 'https://www.amazon.com/dp/1' })).toEqual(['Razor', 'Amazon']);
    expect(brandLabels({ brand: 'Loloi', store: 'Wayfair', url: 'https://www.amazon.com/dp/1' })).toEqual([
      'Loloi',
      'Wayfair',
    ]);
    expect(brandOf({ url: 'https://www.bestbuy.com/x' })).toBe(''); // 平台：不知道品牌
    expect(storeOf({ url: 'https://www.bestbuy.com/x' })).toBe('Best Buy');
    // 通用尺寸、不计价：链接只是尺寸参考 → 不挂店名；有价的（真型号）照挂
    const tv = { url: 'https://www.bestbuy.com/x', name: '电视 55″（通用尺寸 · 壁挂）' };
    expect(brandLabels({ ...tv, noPrice: true })).toEqual([]);
    expect(brandLabels(tv)).toEqual(['Best Buy']);
    for (const url of [undefined, null, 5, '', 'ikea.com', 'https://notikea.com/', 'https://ikea.com.evil.example/'])
      expect(brandLabels({ url })).toEqual([]);
  });

  it('搜索：中文别名、连写、词头；名字中间碰巧带的字母不算', () => {
    expect(brandHit('IKEA', '宜家')).toBe(true);
    expect(brandHit('IKEA', 'ike')).toBe(true);
    expect(brandHit('Best Buy', 'bestbuy')).toBe(true);
    expect(brandHit('Best Buy', 'buy')).toBe(true);
    expect(brandHit('IKEA', 'kea')).toBe(false);
    expect(brandHit('IKEA', 'i')).toBe(false);
    expect(brandHit('Costco', '宜家')).toBe(false);
    expect(brandHit('Costco', 'constructor')).toBe(false);
    expect(splitBrandToken('宜家沙发')).toEqual(['宜家', '沙发']);
    expect(splitBrandToken('ikea沙发')).toEqual(['ikea', '沙发']);
    expect(splitBrandToken('l形沙发')).toEqual(['l形沙发']);
    expect(splitBrandToken('沙发')).toEqual(['沙发']);
  });

  it('内置目录：留空的只有没链接的，和通用尺寸、不计价的（链接只是尺寸参考）', () => {
    const html = readFileSync('app.html', 'utf8');
    const a = html.indexOf('const CATALOG = [') + 'const CATALOG = '.length;
    const list = new Function('return ' + html.slice(a, html.indexOf('\n];', a) + 2))() as Array<
      Record<string, unknown>
    >;
    const none = list.filter((c) => !brandLabels(c).length);
    const refOnly = (c: Record<string, unknown>) => c.noPrice === true && /通用尺寸/.test(String(c.name));
    expect(none.filter((c) => c.url && !refOnly(c)).map((c) => c.id)).toEqual([]); // 其余有链接的都认得出店
    expect(none.filter(refOnly).length).toBeGreaterThan(5);
    expect(list.length - none.length).toBeGreaterThan(250);
  });

  it('schema：收下、去空格；格式不对只去掉字段；家具包一样', () => {
    const ok = validateEntry({ ...base, brand: ' West Elm ', store: 'Wayfair' });
    expect(ok.ok && ok.entry?.brand).toBe('West Elm');
    expect(ok.entry?.store).toBe('Wayfair');
    expect(ok.issues).toEqual([]);
    for (const brand of ['', '  ', 'x'.repeat(41), 5, {}]) {
      const r = validateEntry({ ...base, brand });
      expect(r.ok).toBe(true);
      expect(r.entry && 'brand' in r.entry).toBe(false);
      expect(r.issues.map((i) => i.level + i.field)).toEqual(['warningbrand']);
    }
    expect(validateEntry(base).issues).toEqual([]); // 没写不提醒（旧包照旧）
    const p = validatePack({ pack: 'p', name: 'P', version: 1, entries: [{ ...base, brand: 'Acme' }] });
    expect(p.pack?.entries[0].brand).toBe('Acme');
  });
});

describe('S31 价位档与偏好', () => {
  it('按显示出来的整数分档；没有价格 = na', () => {
    expect([0.4, 99.4, 99.5, 299, 300, 799, 800, 1999, 2000, 99999].map(priceTier).join()).toBe(
      'p0,p0,p1,p1,p2,p2,p3,p3,p4,p4'
    );
    expect(priceTier(null)).toBe('na');
    expect(priceTier(NaN)).toBe('na');
  });
  it('坏 JSON = null；坏项 / 重复丢掉；封顶；新的在前', () => {
    for (const raw of [null, '', '{', '{}', '"a"', 'null']) expect(parseIdList(raw, 9)).toBe(null);
    expect(parseIdList('["a",1,null,"a","","b"]', 9)).toEqual(['a', 'b']);
    expect(pushId(['a', 'b', 'c'], 'c', 3)).toEqual(['c', 'a', 'b']);
    expect(pushId(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
    expect(RECENT_MAX).toBe(12);
    expect(FAV_MAX).toBeGreaterThan(100);
  });
});
