import { describe, expect, it } from 'vitest';
import {
  buildShoppingList,
  csvCell,
  DECO_USAGE_TITLE,
  shoppingCSV,
  shoppingTail,
  shoppingText,
  type ShopInput,
} from '../../src/catalog/shopping';

const buy = (over: Partial<ShopInput> = {}): ShopInput => ({
  kind: 'buy',
  key: 'kivik-3',
  level: '',
  levelOrder: 0,
  cat: '沙发 / 单椅',
  catOrder: 3,
  name: 'KIVIK 三人沙发',
  dims: { w: 228, d: 95, h: 83 },
  url: 'https://www.ikea.com/x',
  price: { v: 899, exact: true },
  ...over,
});

const money = (v: number) => 'US$' + v.toFixed(2);

describe('采购清单聚合', () => {
  it('同一层 × 同一件 = 一行（数量 + 小计）；不同层分开', () => {
    const l = buildShoppingList([
      buy(),
      buy(),
      buy({ level: '二层', levelOrder: 1 }),
      buy({ key: 'lack', name: 'LACK 边几', cat: '茶几 / 边几', catOrder: 8, price: { v: 15, exact: true } }),
    ]);
    expect(l.rows.map((r) => [r.level, r.name, r.qty, r.subtotal])).toEqual([
      ['', 'KIVIK 三人沙发', 2, 1798],
      ['', 'LACK 边几', 1, 15],
      ['二层', 'KIVIK 三人沙发', 1, 899],
    ]);
    expect(l.total).toBe(899 * 3 + 15);
    expect(l.buy).toBe(4);
    expect(l.levels).toBe(2);
  });

  it('排序：楼层 → 分类序 → 名称；目录里没有的件排在本层最后', () => {
    const l = buildShoppingList([
      buy({ key: 'g', kind: 'ghost', name: '某下架件', cat: '?', catOrder: 0, price: null }),
      buy({ key: 'b', name: 'B', catOrder: 5 }),
      buy({ key: 'a', name: 'A', catOrder: 5 }),
      buy({ key: 'c', name: 'C', catOrder: 1 }),
    ]);
    expect(l.rows.map((r) => r.name)).toEqual(['C', 'A', 'B', '某下架件']);
  });

  it('公寓自带灯具不进行、不进件数；目录里没有的件成行但不计价、不进采购件数', () => {
    const l = buildShoppingList([
      buy(),
      buy({ kind: 'builtin', key: 'dl', name: '筒灯', price: null }),
      buy({ kind: 'ghost', key: 'gone', name: '?', price: { v: 50, exact: true } }),
    ]);
    expect(l.rows).toHaveLength(2);
    expect(l.builtin).toBe(1);
    expect(l.ghost).toBe(1);
    expect(l.buy).toBe(1);
    expect(l.total).toBe(899); // 目录里没有的件就算带了价也不算
    const g = l.rows.find((r) => r.ghost);
    expect(g?.unit).toBeNull();
    expect(g?.why).toMatch(/目录里没有/);
  });

  it('没价的件进采购件数；加拿大无售与其它无价分开数；没价原因按调用方给的写', () => {
    const l = buildShoppingList([
      buy({ key: 'x', price: null, caNA: true }),
      buy({ key: 'tv', price: null, noPriceWhy: '通用尺寸件，不计价' }),
      buy({ key: 'y', price: null }),
    ]);
    expect([l.buy, l.na, l.unknown, l.total]).toEqual([3, 1, 2, 0]);
    expect(l.rows.map((r) => r.why).sort()).toEqual(['加拿大无售', '无价', '通用尺寸件，不计价'].sort());
  });

  it('汇率折算 ≈ 与另一配置 * 按件数进尾巴（与界面合计同一顺序）', () => {
    const l = buildShoppingList([
      buy({ price: { v: 100, exact: false } }),
      buy({ price: { v: 100, exact: false } }),
      buy({ key: 'v', price: { v: 50, exact: true, variant: true } }),
      buy({ kind: 'builtin', key: 'dl' }),
      buy({ kind: 'ghost', key: 'gone' }),
      buy({ key: 'n', price: null, caNA: true }),
      buy({ key: 'u', price: null }),
    ]);
    expect(shoppingTail(l)).toEqual([
      '2 件按汇率折算',
      '1 件带 * = 加拿大在售的是另一配置',
      '1 件加拿大无售',
      '1 件无价',
      '1 件房子自带的灯不计价',
      '1 件目录里没有（不计价）',
    ]);
    expect(l.rows.find((r) => r.name === 'KIVIK 三人沙发' && r.qty === 2)?.approx).toBe(true);
  });

  it('非有限价当作没价（不让 NaN 污染合计）', () => {
    const l = buildShoppingList([buy({ price: { v: Number.NaN, exact: true } }), buy({ key: 'ok' })]);
    expect(l.total).toBe(899);
    expect(l.unknown).toBe(1);
  });
});

describe('CSV', () => {
  it('单元格：加引号、引号转义、公式字符前加单引号（CSV 注入）', () => {
    expect(csvCell('KIVIK')).toBe('"KIVIK"');
    expect(csvCell('22" 显示器')).toBe('"22"" 显示器"');
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell('+1')).toBe('"\'+1"');
    expect(csvCell('-5')).toBe('"\'-5"');
    expect(csvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(csvCell(899)).toBe('"899"');
    expect(csvCell(69.989999)).toBe('"69.99"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(Number.NaN)).toBe('""');
  });

  it('表头带币种、一行一组、最后一行合计（备注 = 尾巴）、BOM + CRLF', () => {
    const l = buildShoppingList([buy(), buy(), buy({ key: 'u', name: '自定义柜', price: null, url: '' })]);
    const csv = shoppingCSV(l, { currency: 'US$' });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[lines.length - 1]).toBe('');
    /* S28-11：楼层之后加「房间」「状态」两列（不传房间的旧口径：房间列空、状态 = 要买）；S28-48：数量之后加「单位」列（家具 = 件） */
    expect(lines[0]).toBe(
      '"楼层","房间","状态","分类","名称","数量","单位","单价（US$）","小计（US$）","尺寸（cm，宽×深×高）","链接","备注"'
    );
    expect(lines[1]).toBe(
      '"","","要买","沙发 / 单椅","KIVIK 三人沙发","2","件","899","1798","228×95×83","https://www.ikea.com/x",""'
    );
    expect(lines[2]).toContain('"自定义柜","1","件","",""');
    expect(lines[2]).toContain('"无价"');
    expect(lines[3]).toBe('"","","","","合计","3","件","","1798","","","1 件无价"');
  });

  it('备注列把 ≈ / * / 没价原因 / 额外说明拼在一起', () => {
    const l = buildShoppingList([buy({ price: { v: 10, exact: false, variant: true }, note: '另一面料' })]);
    expect(shoppingCSV(l, { currency: 'CA$' })).toContain('"≈ 按汇率折算；* 加拿大在售的是另一配置；另一面料"');
  });
});

describe('纯文本', () => {
  it('单层：一件一行（数量 > 1 写乘式）；合计行与界面同一说法', () => {
    const l = buildShoppingList([
      buy(),
      buy(),
      buy({ key: 't', name: '电视 55″', price: null, noPriceWhy: '通用尺寸件，不计价', url: '' }),
    ]);
    const t = shoppingText(l, { title: '采购清单', money });
    expect(t.split('\n')).toEqual([
      '采购清单',
      '· KIVIK 三人沙发 — US$899.00 × 2 = US$1798.00 https://www.ikea.com/x',
      '· 电视 55″（通用尺寸件，不计价）',
      '',
      '采购 3 件 · 合计约 US$1798.00（1 件无价）',
    ]);
  });

  it('多层：按楼层分组；汇率折算的价与合计带 ≈', () => {
    const l = buildShoppingList([
      buy({ level: '一层', price: { v: 100, exact: false } }),
      buy({ level: '二层', levelOrder: 1, key: 'b', name: '床', url: '' }),
    ]);
    expect(shoppingText(l, { title: 'T', money }).split('\n')).toEqual([
      'T',
      '',
      '【一层】',
      '· KIVIK 三人沙发 — ≈US$100.00 https://www.ikea.com/x',
      '',
      '【二层】',
      '· 床 — US$899.00',
      '',
      '采购 2 件 · 合计 ≈US$999.00（1 件按汇率折算）', // S28-48：不再「合计约 ≈」
    ]);
  });

  it('没价的件数量 > 1 也写数量', () => {
    const l = buildShoppingList([buy({ price: null }), buy({ price: null })]);
    expect(shoppingText(l, { title: 'T', money })).toContain('· KIVIK 三人沙发 × 2（无价）');
  });
});

describe('地板用量（E19 轮㊲：界面上是同一张清单的最后一节，导出不能少了它）', () => {
  const floors = [
    { name: '自然橡木 · 人字拼', area: 10.43, unit: 'm²', areaText: '10.4 m²', rooms: ['客厅', '卧室'] },
    { name: '白色哑光砖 60×60', area: 5.9, unit: 'm²', areaText: '5.9 m²', rooms: ['卫生间'] },
  ];
  it('CSV：合计行之前，每种地板一行（分类 =「地板」、数量 = 面积、备注写单位与用在哪几间）；合计行不变', () => {
    const l = buildShoppingList([buy()]);
    const lines = shoppingCSV(l, { currency: 'US$', floors }).slice(1).split('\r\n');
    /* S28-48：数量之后多一列「单位」（地板行 = 面积单位） */
    expect(lines[2]).toBe(
      '"","","","地板","自然橡木 · 人字拼","10.43","m²","","","","","按房间面积（m²），不含损耗；用在：客厅、卧室"'
    );
    expect(lines[3]).toBe(
      '"","","","地板","白色哑光砖 60×60","5.9","m²","","","","","按房间面积（m²），不含损耗；用在：卫生间"'
    );
    expect(lines[4]).toBe('"","","","","合计","1","件","","899","","",""');
  });
  it('纯文本：合计行之后单独一节，标题与界面同一说法', () => {
    const t = shoppingText(buildShoppingList([buy()]), { title: 'T', money, floors }).split('\n');
    expect(t.slice(-4)).toEqual([
      '',
      '地面用量（按房间面积，不含损耗）',
      '· 自然橡木 · 人字拼 — 10.4 m²（客厅、卧室）',
      '· 白色哑光砖 60×60 — 5.9 m²（卫生间）',
    ]);
  });
  it('没铺地板（不传 / 空数组）：两种输出与以前逐字一致', () => {
    const l = buildShoppingList([buy()]);
    expect(shoppingCSV(l, { currency: 'US$', floors: [] })).toBe(shoppingCSV(l, { currency: 'US$' }));
    expect(shoppingText(l, { title: 'T', money, floors: [] })).toBe(shoppingText(l, { title: 'T', money }));
  });
});

describe('S27d 装修用量：纯文本 / CSV 带上这一节，不进合计', () => {
  const deco = [
    { cat: '涂料', name: '雾蓝', qty: 9, unit: 'L', approx: true, basis: '2 遍 · 41.6 m²', where: '卧室1' },
    { cat: '墙纸', name: '细格纹 · 亚麻', qty: 8, unit: '卷', basis: '42.1 m² · 5.3 m²/卷', where: '卧室2' },
  ];
  it('纯文本：最后一节标题 + 每行「约」/ 数量 / 依据', () => {
    const list = buildShoppingList([buy()]);
    const t = shoppingText(list, { title: 'T', money: (v) => '$' + v, deco }).split('\n');
    const i = t.indexOf(DECO_USAGE_TITLE);
    expect(i).toBeGreaterThan(0);
    expect(t[i + 1]).toBe('· 涂料 · 雾蓝 — 约 9 L（2 遍 · 41.6 m²；卧室1）');
    expect(t[i + 2]).toBe('· 墙纸 · 细格纹 · 亚麻 — 8 卷（42.1 m² · 5.3 m²/卷；卧室2）');
  });
  it('CSV：类别列 = 涂料 / 墙纸，在合计行之前；合计金额不变', () => {
    const list = buildShoppingList([buy()]);
    const rows = shoppingCSV(list, { currency: 'US$', deco }).trim().split('\r\n');
    const last = rows[rows.length - 1];
    expect(rows.some((r) => r.startsWith('"","","","涂料","雾蓝","9","L",'))).toBe(true); // S28-48：单位列
    expect(rows.findIndex((r) => r.startsWith('"","","","墙纸",'))).toBeGreaterThan(0);
    expect(rows.findIndex((r) => r.startsWith('"","","","墙纸",'))).toBeLessThan(rows.length - 1);
    expect(last).toContain('合计');
    expect(last.split(',')[8]).toBe('"' + String(+list.total.toFixed(2)) + '"'); // S28-48：多了单位列，小计挪到第 9 列
  });
  /* S28-01：多层户型的装修用量按层算 —— 每行带楼层，CSV 的楼层列填上，纯文本按层分组 */
  const decoLv = [
    {
      cat: '涂料',
      name: '墨绿',
      qty: 6,
      unit: 'L',
      approx: true,
      basis: '2 遍 · 27.0 m²',
      where: '一层西',
      level: '一层',
    },
    {
      cat: '踢脚线',
      name: '白 · 8 cm',
      qty: 18.2,
      unit: 'm',
      basis: '按落地墙段的长度（门洞已扣）',
      where: '一层西',
      level: '一层',
    },
    {
      cat: '涂料',
      name: '雾蓝',
      qty: 8,
      unit: 'L',
      approx: true,
      basis: '2 遍 · 38.1 m²',
      where: '二层北',
      level: '二层',
    },
  ];
  it('S28-01 CSV：装修行的楼层列 = 那一层的名字', () => {
    const rows = shoppingCSV(buildShoppingList([buy()]), { currency: 'US$', deco: decoLv })
      .trim()
      .split('\r\n');
    expect(rows.some((r) => r.startsWith('"一层","","","涂料","墨绿","6",'))).toBe(true);
    expect(rows.some((r) => r.startsWith('"二层","","","涂料","雾蓝","8",'))).toBe(true);
    expect(rows.some((r) => r.startsWith('"一层","","","踢脚线",'))).toBe(true);
  });
  it('S28-01 纯文本：装修用量跨层时按层分组（【一层】【二层】），单层时照旧不分组', () => {
    const t = shoppingText(buildShoppingList([buy()]), { title: 'T', money: (v) => '$' + v, deco: decoLv }).split('\n');
    const i = t.indexOf(DECO_USAGE_TITLE);
    expect(t.slice(i + 1)).toEqual([
      '【一层】',
      '· 涂料 · 墨绿 — 约 6 L（2 遍 · 27.0 m²；一层西）',
      '· 踢脚线 · 白 · 8 cm — 18.2 m（按落地墙段的长度（门洞已扣）；一层西）',
      '【二层】',
      '· 涂料 · 雾蓝 — 约 8 L（2 遍 · 38.1 m²；二层北）',
    ]);
    /* S28f-2 复核第 1 轮 QA-04：单层 = 行上没有层名（装修行的 level 只在多层户型里才有值）；
       多层户型里只有一层有用量时照样写层头，见 shopping-s28f2.test */
    const one = shoppingText(buildShoppingList([buy()]), {
      title: 'T',
      money: (v) => '$' + v,
      deco: decoLv.filter((d) => d.level === '一层').map((d) => ({ ...d, level: '' })),
    }).split('\n');
    expect(one.some((l) => l.startsWith('【'))).toBe(false);
  });
  it('选了英尺：CSV 尺寸列按英寸写，表头跟着；缺省照旧 cm', () => {
    const L = buildShoppingList([buy({ dims: { w: 254, d: 127, h: 76.2 } })]);
    const inch = shoppingCSV(L, { currency: 'US$', lenUnit: 'in' });
    expect(inch).toContain('尺寸（英寸，宽×深×高）');
    expect(inch).toContain('"100×50×30"');
    expect(shoppingCSV(L, { currency: 'US$' })).toContain('"254×127×76.2"');
  });
});
