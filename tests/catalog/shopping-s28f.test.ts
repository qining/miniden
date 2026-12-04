/* S28f-1 · S28-11（research/17 §2.2 / §3.8）：清单分「要买 / 已有 / 候选」、房间列与按房间小计。
   合计只算要买；已有成行不计价；候选成行带单价、单独一句「如果都买 +US$x」；每行带房间（同一件摆在两个房间 = 两行），
   CSV 有房间列与状态列、合计行之前一段按房间小计。不传状态 / 房间的旧调用方，输出与以前一致。 */
import { describe, expect, it } from 'vitest';
import {
  buildShoppingList,
  shoppingCSV,
  shoppingMaybeLine,
  shoppingTail,
  shoppingText,
  type ShopInput,
} from '../../src/catalog/shopping';

const kivik = (over: Partial<ShopInput> = {}): ShopInput => ({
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
  room: '客厅',
  roomOrder: 0,
  ...over,
});
const lack = (over: Partial<ShopInput> = {}): ShopInput =>
  kivik({ key: 'lack', name: 'LACK 边几', cat: '茶几 / 边几', catOrder: 8, price: { v: 24.99, exact: true }, ...over });
const money = (v: number) => 'US$' + v.toFixed(2);

describe('S28-11 状态：合计只算要买', () => {
  it('标成「已有」的 KIVIK 不计入合计、不进采购件数，成行、不写单价', () => {
    const l = buildShoppingList([kivik({ status: 'own' }), lack()]);
    expect(l.total).toBeCloseTo(24.99, 9);
    expect(l.buy).toBe(1);
    expect(l.own).toBe(1);
    const r = l.rows.find((x) => x.status === 'own')!;
    expect(r.name).toBe('KIVIK 三人沙发');
    expect(r.unit).toBeNull();
    expect(r.subtotal).toBeNull();
    expect(r.why).toBe('已有，不计价');
    expect(shoppingTail(l)).toContain('1 件已有不计价');
  });
  it('候选：成行带单价，不进合计；如果都买 = 候选有价的那些之和（≈ 跟着折算的件）', () => {
    const l = buildShoppingList([
      kivik(),
      lack({ status: 'maybe' }),
      lack({ status: 'maybe', key: 'x', name: 'X', price: { v: 100, exact: false } }),
      lack({ status: 'maybe', key: 'y', name: 'Y', price: null }),
    ]);
    expect(l.total).toBe(899);
    expect(l.buy).toBe(1);
    expect(l.maybe).toBe(3);
    expect(l.maybeTotal).toBeCloseTo(124.99, 9);
    expect(l.maybeApprox).toBe(1);
    const m = l.rows.filter((x) => x.status === 'maybe');
    expect(m.map((x) => x.unit)).toEqual(expect.arrayContaining([24.99, 100, null]));
    expect(shoppingMaybeLine(l, money)).toBe('候选 3 件 · 如果都买 +≈US$124.99');
    expect(shoppingTail(l)).toContain('3 件候选不计入合计');
    // 候选的没价不进「无价」那一条（那一条说的是合计的口径）
    expect(l.unknown).toBe(0);
  });
  it('认不出的状态 = 要买；ghost / builtin 不看状态', () => {
    const l = buildShoppingList([
      kivik({ status: 'wat' as never }),
      kivik({ kind: 'ghost', key: 'g', status: 'own', price: null }),
      kivik({ kind: 'builtin', key: 'b', status: 'maybe', price: null }),
    ]);
    expect([l.buy, l.own, l.maybe, l.ghost, l.builtin]).toEqual([1, 0, 0, 1, 1]);
  });
  it('一层里的行序：要买 → 候选 → 已有 → 目录里没有', () => {
    const l = buildShoppingList([
      kivik({ kind: 'ghost', key: 'g', name: 'G', price: null }),
      kivik({ status: 'own', key: 'o', name: 'O' }),
      kivik({ status: 'maybe', key: 'm', name: 'M' }),
      kivik({ key: 'b', name: 'B' }),
    ]);
    expect(l.rows.map((r) => r.name)).toEqual(['B', 'M', 'O', 'G']);
  });
});

describe('S28-11 房间列与按房间小计', () => {
  const items = [
    kivik(),
    lack(),
    lack({ room: '卧室1', roomOrder: 1 }),
    kivik({ room: '未分房间', roomOrder: 9, key: 'u', name: '屏风', price: { v: 50, exact: true } }),
    kivik({ room: '卧室1', roomOrder: 1, status: 'own', key: 'o', name: '旧衣柜', price: null, url: '' }),
  ];
  it('同一件摆在两个房间 = 两行；按房间小计只算要买、房间序', () => {
    const l = buildShoppingList(items);
    expect(l.rows.filter((r) => r.name === 'LACK 边几').map((r) => [r.room, r.qty])).toEqual([
      ['客厅', 1],
      ['卧室1', 1],
    ]);
    expect(l.rooms.map((r) => [r.room, r.qty, +r.total.toFixed(2)])).toEqual([
      ['客厅', 2, 923.99],
      ['卧室1', 1, 24.99],
      ['未分房间', 1, 50],
    ]);
    expect(l.rooms.reduce((a, r) => a + r.total, 0)).toBeCloseTo(l.total, 9);
  });
  it('CSV：楼层之后是房间、状态两列；合计行之前按房间小计；候选合计在合计行之后', () => {
    const l = buildShoppingList([
      ...items,
      lack({ status: 'maybe', key: 'm', name: '候选灯', price: { v: 40, exact: true } }),
    ]);
    const rows = shoppingCSV(l, { currency: 'US$' }).slice(1).trim().split('\r\n');
    expect(rows[0].startsWith('"楼层","房间","状态","分类","名称","数量"')).toBe(true);
    expect(rows).toContain(
      '"","客厅","要买","沙发 / 单椅","KIVIK 三人沙发","1","件","899","899","228×95×83","https://www.ikea.com/x",""' // S28-48：数量之后多「单位」列
    );
    expect(rows.some((r) => r.startsWith('"","卧室1","已有","沙发 / 单椅","旧衣柜","1","件","",""'))).toBe(true);
    expect(rows.find((r) => r.includes('"旧衣柜"'))).toContain('"已有，不计价"');
    expect(rows.some((r) => r.startsWith('"","客厅","候选",') && r.includes('"候选灯","1","件","40","40"'))).toBe(true);
    const iSum = rows.findIndex((r) => r.includes('"合计"'));
    const sub = rows.filter((r) => r.includes('"房间小计"'));
    expect(sub).toEqual([
      '"","客厅","小计","","房间小计","2","件","","923.99","","","只算要买的"',
      '"","卧室1","小计","","房间小计","1","件","","24.99","","","只算要买的"',
      '"","未分房间","小计","","房间小计","1","件","","50","","","只算要买的"',
    ]);
    expect(rows.indexOf(sub[2])).toBe(iSum - 1);
    expect(rows[iSum]).toContain('"合计","4","件","","998.98"');
    expect(rows[iSum + 1]).toBe('"","","候选","","如果候选都买","1","件","","40","","","不计入合计"');
  });
  it('纯文本：不止一个房间 → 每个房间一个小标题（带小计）；候选 / 已有各一个小标题；合计行带候选那一句', () => {
    const l = buildShoppingList([
      ...items,
      lack({ status: 'maybe', key: 'm', name: '候选灯', price: { v: 40, exact: true }, url: '' }),
    ]);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t).toContain('〔客厅 · 2 件 · 小计 US$923.99〕');
    expect(t).toContain('〔卧室1 · 1 件 · 小计 US$24.99〕');
    expect(t).toContain('〔候选 · 不计入合计〕');
    expect(t).toContain('· 候选灯 — US$40.00（客厅）');
    expect(t).toContain('〔已有 · 不计价〕');
    expect(t).toContain('· 旧衣柜（卧室1）');
    expect(t[t.length - 1]).toBe(
      '采购 4 件 · 合计约 US$998.98（1 件已有不计价、1 件候选不计入合计） · 候选 1 件 · 如果都买 +US$40.00'
    );
  });
  it('只有一个房间：文本不加房间小标题（与以前一样一件一行）', () => {
    const l = buildShoppingList([kivik(), lack()]);
    const t = shoppingText(l, { title: 'T', money }).split('\n');
    expect(t.some((x) => x.startsWith('〔'))).toBe(false);
  });
});

describe('S28-11 旧口径：不传状态 / 房间 = 与以前一致', () => {
  it('不传房间：rooms 为空、CSV 没有房间小计、文本没有小标题', () => {
    const plain = (o: Partial<ShopInput> = {}) => {
      const x = kivik(o);
      delete x.room;
      delete x.roomOrder;
      return x;
    };
    const l = buildShoppingList([plain(), plain({ key: 'l', name: 'L' })]);
    expect(l.rooms).toEqual([]);
    expect([l.own, l.maybe, l.maybeTotal]).toEqual([0, 0, 0]);
    expect(shoppingCSV(l, { currency: 'US$' })).not.toContain('房间小计');
    expect(
      shoppingText(l, { title: 'T', money })
        .split('\n')
        .some((x) => x.startsWith('〔'))
    ).toBe(false);
    expect(l.rows.every((r) => r.status === 'buy' && r.room === '')).toBe(true);
  });
});
