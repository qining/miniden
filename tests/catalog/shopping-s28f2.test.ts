/* S28f-2 · S28-48（research/17 §2 / §3.8，research/18 §3.8 增补）：采购清单导出口径。
   CSV 多一列「单位」（家具 = 件；地板 / 装修行 = 它们各自的单位），地板行填上楼层，文本合计里不再出现「合计约 ≈」。
   旧调用方（不传 floors / deco）的行与列数一致，只是多了单位列。 */
import { describe, expect, it } from 'vitest';
import { buildShoppingList, shoppingCSV, shoppingText, type ShopInput } from '../../src/catalog/shopping';

const money = (v: number) => 'US$' + v.toFixed(2);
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

describe('S28-48 CSV：单位列', () => {
  it('表头在「数量」之后多一列「单位」；家具行写「件」；合计 / 候选 / 房间小计行也写「件」', () => {
    const l = buildShoppingList([
      buy({ room: '客厅', roomOrder: 0 }),
      buy({ room: '客厅', roomOrder: 0 }),
      buy({ key: 'm', name: '候选灯', status: 'maybe', price: { v: 40, exact: true }, room: '卧室', roomOrder: 1 }),
    ]);
    const rows = shoppingCSV(l, { currency: 'US$' }).slice(1).trim().split('\r\n');
    expect(rows[0]).toBe(
      '"楼层","房间","状态","分类","名称","数量","单位","单价（US$）","小计（US$）","尺寸（cm，宽×深×高）","链接","备注"'
    );
    expect(rows[1]).toBe(
      '"","客厅","要买","沙发 / 单椅","KIVIK 三人沙发","2","件","899","1798","228×95×83","https://www.ikea.com/x",""'
    );
    expect(rows.find((r) => r.includes('"房间小计"'))).toBe(
      '"","客厅","小计","","房间小计","2","件","","1798","","","只算要买的"'
    );
    expect(rows.find((r) => r.includes('"合计"'))).toBe(
      '"","","","","合计","2","件","","1798","","","1 件候选不计入合计"'
    );
    expect(rows[rows.length - 1]).toBe('"","","候选","","如果候选都买","1","件","","40","","","不计入合计"');
    // 每一行的列数都一样（Excel 里不错位）
    const n = rows[0].split('","').length;
    for (const r of rows) expect(r.split('","').length).toBe(n);
  });

  it('地板行：数量 = 面积、单位列 = 面积单位、楼层列 = 那一层；装修行：单位列 = L / gal / 卷 / m² …', () => {
    const l = buildShoppingList([
      buy({ level: '一层', levelOrder: 0 }),
      buy({ level: '二层', levelOrder: 1, key: 'b', name: '床' }),
    ]);
    const csv = shoppingCSV(l, {
      currency: 'US$',
      floors: [
        { name: '自然橡木 · 人字拼', area: 10.4, unit: 'm²', areaText: '10.4 m²', rooms: ['客厅'], level: '一层' },
        { name: '自然橡木 · 人字拼', area: 8.2, unit: 'm²', areaText: '8.2 m²', rooms: ['卧室'], level: '二层' },
        { name: '白色哑光砖 60×60', area: 5.9, unit: 'm²', areaText: '5.9 m²', rooms: ['卫生间'] },
      ],
      deco: [
        {
          cat: '涂料',
          name: '雾蓝',
          qty: 9,
          unit: 'L',
          approx: true,
          basis: '2 遍 · 41.6 m²',
          where: '卧室',
          level: '二层',
        },
        { cat: '墙纸', name: '细格纹', qty: 8, unit: '卷', basis: '42.1 m² · 5.3 m²/卷', where: '客厅', level: '一层' },
      ],
    });
    const rows = csv.slice(1).trim().split('\r\n');
    expect(rows).toContain(
      '"一层","","","地板","自然橡木 · 人字拼","10.4","m²","","","","","按房间面积（m²），不含损耗；用在：客厅"'
    );
    expect(rows).toContain(
      '"二层","","","地板","自然橡木 · 人字拼","8.2","m²","","","","","按房间面积（m²），不含损耗；用在：卧室"'
    );
    // 没给楼层的地板行照旧楼层列空
    expect(rows).toContain(
      '"","","","地板","白色哑光砖 60×60","5.9","m²","","","","","按房间面积（m²），不含损耗；用在：卫生间"'
    );
    expect(rows.some((r) => r.startsWith('"二层","","","涂料","雾蓝","9","L",'))).toBe(true);
    expect(rows.some((r) => r.startsWith('"一层","","","墙纸","细格纹","8","卷",'))).toBe(true);
    const n = rows[0].split('","').length;
    for (const r of rows) expect(r.split('","').length).toBe(n);
  });

  it('英制：地板行单位列 = sq ft、装修行 = gal / ft²（单位跟着调用方给的来，这里不换算）', () => {
    const l = buildShoppingList([buy()]);
    const rows = shoppingCSV(l, {
      currency: 'US$',
      floors: [{ name: '自然橡木', area: 112, unit: 'sq ft', areaText: '112 sq ft', rooms: ['客厅'] }],
      deco: [{ cat: '涂料', name: '雾蓝', qty: 3, unit: 'gal', approx: true, basis: '2 遍 · 448 ft²', where: '卧室' }],
    })
      .slice(1)
      .trim()
      .split('\r\n');
    expect(rows.some((r) => r.startsWith('"","","","地板","自然橡木","112","sq ft",'))).toBe(true);
    expect(rows.some((r) => r.startsWith('"","","","涂料","雾蓝","3","gal",'))).toBe(true);
  });
});

describe('S28-48 纯文本合计：不再「合计约 ≈」', () => {
  it('有汇率折算的件：写「合计 ≈US$x」（≈ 的含义在尾巴里）', () => {
    const l = buildShoppingList([buy({ price: { v: 100, exact: false } })]);
    const t = shoppingText(l, { title: 'T', money });
    expect(t).not.toContain('合计约 ≈');
    expect(t.split('\n').pop()).toBe('采购 1 件 · 合计 ≈US$100.00（1 件按汇率折算）');
  });
  it('都是当地实价：照旧「合计约 US$x」', () => {
    const l = buildShoppingList([buy()]);
    expect(shoppingText(l, { title: 'T', money }).split('\n').pop()).toBe('采购 1 件 · 合计约 US$899.00');
  });
  it('地板那一节：多层时每行带楼层；单层照旧', () => {
    const l = buildShoppingList([buy()]);
    const t = shoppingText(l, {
      title: 'T',
      money,
      floors: [
        { name: '自然橡木', area: 10.4, unit: 'm²', areaText: '10.4 m²', rooms: ['客厅'], level: '一层' },
        { name: '自然橡木', area: 8.2, unit: 'm²', areaText: '8.2 m²', rooms: ['卧室'], level: '二层' },
      ],
    }).split('\n');
    expect(t.slice(-3)).toEqual([
      '地面用量（按房间面积，不含损耗）',
      '· 【一层】自然橡木 — 10.4 m²（客厅）',
      '· 【二层】自然橡木 — 8.2 m²（卧室）',
    ]);
    const t1 = shoppingText(l, {
      title: 'T',
      money,
      floors: [{ name: '自然橡木', area: 10.4, unit: 'm²', areaText: '10.4 m²', rooms: ['客厅'] }],
    }).split('\n');
    expect(t1[t1.length - 1]).toBe('· 自然橡木 — 10.4 m²（客厅）');
  });

  /* S28f-2 复核第 1 轮 QA-04：多层户型里只有一层有装修用量时，文本也要带层名（与 CSV / 打印清单页同一口径）——
     装修行的 level 只在多层户型里才有值，所以「有行带着层名」就是多层，照样写层头 */
  it('装修那一节：行上带着层名就按层写层头（哪怕只有一层有用量）', () => {
    const l = buildShoppingList([buy()]);
    const t = shoppingText(l, {
      title: 'T',
      money,
      deco: [
        {
          cat: '涂料',
          name: '纯白',
          qty: 8,
          unit: 'L',
          approx: true,
          basis: '2 遍 · 35.7 m²',
          where: '未命名房间',
          level: '一层',
        },
      ],
    }).split('\n');
    expect(t.slice(-2)).toEqual(['【一层】', '· 涂料 · 纯白 — 约 8 L（2 遍 · 35.7 m²；未命名房间）']);
  });
  it('装修那一节：单层户型（行上没有层名）照旧不写层头', () => {
    const l = buildShoppingList([buy()]);
    const t = shoppingText(l, {
      title: 'T',
      money,
      deco: [{ cat: '涂料', name: '纯白', qty: 8, unit: 'L', approx: true, basis: '2 遍 · 35.7 m²', where: '客厅' }],
    }).split('\n');
    expect(t[t.length - 1]).toBe('· 涂料 · 纯白 — 约 8 L（2 遍 · 35.7 m²；客厅）');
    expect(t.some((x) => x.startsWith('【'))).toBe(false);
  });
});

/* S28f-2 复核第 2 轮 ADV-03 / ADV-04：楼层列与层头的口径 —— 「有楼层」看行上有没有层名（多层户型里每一行都带着层名，单层户型一律空），
   不再看家具跨了几层；几个楼层按层序（levelOrder）数，不按层名（两层同名时不归并） */
describe('S28f-2 复核第 2 轮：楼层列 / 层头', () => {
  it('ADV-03：多层户型里家具都在同一层（行上都带着层名）→ 文本照样写层头【一层】', () => {
    const l = buildShoppingList([
      buy({ level: '一层', levelOrder: 0 }),
      buy({ level: '一层', levelOrder: 0, key: 'b', name: '床' }),
    ]);
    expect(l.levels).toBe(1);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t.slice(0, 3)).toEqual(['T', '', '【一层】']);
    expect(t.filter((x) => x.startsWith('【'))).toHaveLength(1);
  });
  it('ADV-04：两层同名（旧档 / 删一层再加撞上）→ 按层序数楼层 = 2、行带 levelOrder、文本按层各写一次层头，行不归并', () => {
    const l = buildShoppingList([
      buy({ level: '一层', levelOrder: 0 }),
      buy({ level: '一层', levelOrder: 1, key: 'b', name: '床' }),
    ]);
    expect(l.levels).toBe(2);
    expect(l.rows.map((r) => [r.levelOrder, r.level, r.name])).toEqual([
      [0, '一层', 'KIVIK 三人沙发'],
      [1, '一层', '床'],
    ]);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t.filter((x) => x === '【一层】')).toHaveLength(2);
  });
  it('单层户型（行上没有层名）照旧不写层头', () => {
    const l = buildShoppingList([buy(), buy({ key: 'b', name: '床' })]);
    expect(l.levels).toBe(1);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t.some((x) => x.startsWith('【'))).toBe(false);
  });
});

/* S28f-2 复核第 3 轮 R3-04：文本清单的房间小计头〔房间 · N 件 · 小计〕按（层序, 层名, 房间名）查表 ——
   以前只按层名 + 房间名：两层同名（旧档里已有的同名楼层）又各有「客厅」时，第一层的〔客厅〕写的是第二层的件数与金额 */
describe('S28f-2 复核第 3 轮：同名两层、同名房间的小计头', () => {
  it('R3-04：层序 0 的客厅 1 件 $100、层序 1 的客厅 2 件 $550 → 两段层头下各自的小计头各是各的', () => {
    const l = buildShoppingList([
      buy({ level: '一层', levelOrder: 0, room: '客厅', roomOrder: 0, price: { v: 100, exact: true } }),
      buy({
        level: '一层',
        levelOrder: 1,
        room: '客厅',
        roomOrder: 0,
        key: 'b',
        name: '床',
        price: { v: 500, exact: true },
      }),
      buy({
        level: '一层',
        levelOrder: 1,
        room: '客厅',
        roomOrder: 0,
        key: 'c',
        name: '柜',
        price: { v: 50, exact: true },
      }),
    ]);
    expect(l.rooms.map((r) => [r.levelOrder, r.level, r.room, r.qty, r.total])).toEqual([
      [0, '一层', '客厅', 1, 100],
      [1, '一层', '客厅', 2, 550],
    ]);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    const heads = t.filter((x) => x.startsWith('〔客厅'));
    expect(heads).toEqual(['〔客厅 · 1 件 · 小计 US$100.00〕', '〔客厅 · 2 件 · 小计 US$550.00〕']);
    // 第一段层头之后紧跟第一层的小计头，再是 KIVIK 那一行
    const i0 = t.indexOf('【一层】');
    expect(t[i0 + 1]).toBe('〔客厅 · 1 件 · 小计 US$100.00〕');
    expect(t[i0 + 2]).toMatch(/^· KIVIK/);
  });
  it('对照：两层不同名、各有「客厅」时照旧各是各的', () => {
    const l = buildShoppingList([
      buy({ level: '一层', levelOrder: 0, room: '客厅', roomOrder: 0, price: { v: 100, exact: true } }),
      buy({
        level: '二层',
        levelOrder: 1,
        room: '客厅',
        roomOrder: 0,
        key: 'b',
        name: '床',
        price: { v: 500, exact: true },
      }),
    ]);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t.filter((x) => x.startsWith('〔客厅'))).toEqual([
      '〔客厅 · 1 件 · 小计 US$100.00〕',
      '〔客厅 · 1 件 · 小计 US$500.00〕',
    ]);
  });
});

describe('价格口径的说明（查价时间 / 含不含税）', () => {
  it('给了 note：CSV 多最后一行、文本写在合计下面；不给 = 与以前一致', () => {
    const l = buildShoppingList([buy()]);
    const csv = shoppingCSV(l, { currency: 'US$' });
    expect(shoppingCSV(l, { currency: 'US$', note: '不含税' })).toBe(
      csv + '"","","","","说明","","","","","","","不含税"\r\n'
    );
    const txt = shoppingText(l, { title: 'T', money });
    expect(shoppingText(l, { title: 'T', money, note: '不含税' })).toBe(txt + '\n不含税');
  });
});
