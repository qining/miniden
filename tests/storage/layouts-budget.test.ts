/* S28f-1 · S28-11：预算存在方案里（list[i].budget = {v, cur}）。
   守四条：① 旧存档（没有预算）逐字节不变、只有缺省一套时仍不写 lay；② 设了预算的缺省方案要写 lay（不然刷新就丢）；
   ③ 坏预算只丢预算、方案照收；④ 复制方案 / 改名 / 切换都带着预算走。 */
import { describe, expect, it } from 'vitest';
import {
  BUDGET_MAX,
  addLayout,
  budgetFromInput,
  budgetUnknown,
  cleanBudget,
  defaultLayouts,
  isDefaultLayouts,
  layoutById,
  normalizeLayouts,
  renameLayout,
  serializeLayouts,
  setLayoutBudget,
  switchLayout,
  validateLayouts,
} from '../../src/storage/layouts';

const it1 = { uid: 1, ref: 'sofa', x: 3, y: 4, rot: 0 };

describe('预算：缺省 / 序列化', () => {
  it('没设预算 = 与 S24c 之前逐字节一样（只有缺省一套时不写 lay）', () => {
    expect(serializeLayouts(defaultLayouts())).toBeNull();
    expect(serializeLayouts(normalizeLayouts(undefined))).toBeNull();
  });
  it('缺省的「方案 1」设了预算 → 要写 lay，读回来还在', () => {
    const s = setLayoutBudget(defaultLayouts(), 'L1', { v: 5000, cur: 'usd' })!;
    expect(isDefaultLayouts(s)).toBe(false);
    const out = serializeLayouts(s)!;
    expect(out).not.toBeNull();
    const back = normalizeLayouts(JSON.parse(JSON.stringify(out)));
    expect(layoutById(back, 'L1')!.budget).toEqual({ v: 5000, cur: 'usd' });
  });
  it('清掉预算 → 又回到「不写 lay」', () => {
    const s = setLayoutBudget(setLayoutBudget(defaultLayouts(), 'L1', { v: 5, cur: 'cad' })!, 'L1', null)!;
    expect(layoutById(s, 'L1')).toEqual({ id: 'L1', name: '方案 1' });
    expect(serializeLayouts(s)).toBeNull();
  });
});

describe('预算：坏值只丢预算', () => {
  it.each([
    [{ v: 0, cur: 'usd' }],
    [{ v: -5, cur: 'usd' }],
    [{ v: BUDGET_MAX + 1, cur: 'usd' }],
    [{ v: Number.NaN, cur: 'usd' }],
    [{ v: '500', cur: 'usd' }],
    [{ v: 500, cur: 'eur' }],
    [{ v: 500 }],
    [500],
    ['500'],
    [null],
    [[]],
  ])('budget = %j', (b) => {
    const raw = {
      cur: 'L1',
      seq: 3,
      list: [
        { id: 'L1', name: '方案 1', budget: b },
        { id: 'L2', name: '靠窗' },
      ],
      other: { L2: [it1] },
    };
    const s = normalizeLayouts(raw);
    expect(s.list.map((l) => l.id)).toEqual(['L1', 'L2']);
    expect(layoutById(s, 'L1')!.budget).toBeUndefined();
    expect(s.other.L2).toEqual([it1]);
    expect(validateLayouts(raw).some((e) => e.path === 'lay.list[0].budget')).toBe(b !== undefined);
    expect(cleanBudget(b)).toBeNull();
  });
  it('合法的预算原样收（validate 不报）', () => {
    const raw = {
      v: 1,
      cur: 'L2',
      seq: 3,
      list: [
        { id: 'L1', name: '方案 1' },
        { id: 'L2', name: '靠窗', budget: { v: 1234.5, cur: 'cad' } },
      ],
      other: { L1: [it1] },
    };
    expect(validateLayouts(raw)).toEqual([]);
    expect(layoutById(normalizeLayouts(raw), 'L2')!.budget).toEqual({ v: 1234.5, cur: 'cad' });
  });
});

describe('预算跟着方案走', () => {
  it('复制当前方案带着预算；新建空白方案不带', () => {
    const s0 = setLayoutBudget(defaultLayouts(), 'L1', { v: 3000, cur: 'usd' })!;
    const dup = addLayout(s0, [it1], { items: [it1], budget: layoutById(s0, 'L1')!.budget })!;
    expect(layoutById(dup.set, dup.set.cur)!.budget).toEqual({ v: 3000, cur: 'usd' });
    const blank = addLayout(s0, [it1], { items: [] })!;
    expect(layoutById(blank.set, blank.set.cur)!.budget).toBeUndefined();
    const bad = addLayout(s0, [it1], { items: [], budget: { v: -1, cur: 'usd' } })!;
    expect(layoutById(bad.set, bad.set.cur)!.budget).toBeUndefined();
  });
  it('改名、切换都不丢预算；设预算不动别的方案', () => {
    let s = addLayout(defaultLayouts(), [it1], { items: [] })!.set;
    s = setLayoutBudget(s, 'L2', { v: 800, cur: 'cad' })!;
    s = renameLayout(s, 'L2', '新的')!;
    expect(layoutById(s, 'L2')!.budget).toEqual({ v: 800, cur: 'cad' });
    const mv = switchLayout(s, [], 'L1')!;
    expect(layoutById(mv.set, 'L2')!.budget).toEqual({ v: 800, cur: 'cad' });
    expect(layoutById(mv.set, 'L1')!.budget).toBeUndefined();
  });
  it('setLayoutBudget：没有这套方案 / 预算认不出 → null', () => {
    expect(setLayoutBudget(defaultLayouts(), 'L9', { v: 1, cur: 'usd' })).toBeNull();
    expect(setLayoutBudget(defaultLayouts(), 'L1', { v: 0, cur: 'usd' })).toBeNull();
  });
});

describe('预算框的输入（budgetFromInput）', () => {
  it.each([
    ['', null],
    ['   ', null],
    ['1500', { v: 1500, cur: 'usd' }],
    [' 99.999 ', { v: 100, cur: 'usd' }],
    ['0.01', { v: 0.01, cur: 'usd' }],
  ])('%j → %j', (raw, want) => {
    const r = budgetFromInput(raw, 'usd');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.budget).toEqual(want);
  });
  it.each(['0', '-5', 'abc', '1e9', 'Infinity', 'NaN', String(BUDGET_MAX + 1)])('%j → 拒收并说清', (raw) => {
    const r = budgetFromInput(raw, 'cad');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why).toMatch(/预算/);
  });
});

describe('预算里的税率（可选）', () => {
  it.each([13, 8.875, 30])('%j 照收', (tax) => {
    expect(cleanBudget({ v: 100, cur: 'cad', tax })).toEqual({ v: 100, cur: 'cad', tax });
    expect(budgetUnknown({ v: 100, cur: 'cad', tax })).toBe(0);
  });
  it.each([0, -1, 31, '13', null, NaN])('%j → 只丢税率、预算照收、计一处', (tax) => {
    expect(cleanBudget({ v: 100, cur: 'cad', tax })).toEqual({ v: 100, cur: 'cad' });
    expect(budgetUnknown({ v: 100, cur: 'cad', tax })).toBe(1);
  });
});
