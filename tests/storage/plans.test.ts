/* E26 多户型注册表（src/storage/plans.ts）：纯函数单测。
   重点守两条红线：
   1) 内置户型的 planId == 内置指纹 ⇒ 存档键不变（现有用户数据不需要迁移）
   2) 内置户型不可删、注册表坏数据不抛错 */
import { describe, expect, it } from 'vitest';
import {
  MAX_PLANS,
  MAX_PLANS_HARD,
  PLANS_KEY,
  mergeRegistry,
  undoRegistry,
  nextPlanName,
  planLimitHit,
  revKeyFor,
  docKeyFor,
  hasPlan,
  itemsKeyFor,
  newPlanId,
  normalizeRegistry,
  planById,
  removePlan,
  renamePlan,
  serializeRegistry,
  setActive,
  sortedPlans,
  touchPlan,
  trimRegistry,
  upsertPlan,
} from '../../src/storage/plans';

const FP = 'k3x9q'; // 内置户型指纹（单测里就是个固定串）

describe('键名口径', () => {
  it('内置户型的键 = 原来的指纹键（不迁移、不换键）', () => {
    expect(docKeyFor(FP)).toBe('planner_doc_v1:' + FP);
    expect(itemsKeyFor(FP)).toBe('planner_v1:' + FP);
  });
  it('自包含户型用生成 id，键与内置互不覆盖', () => {
    const id = newPlanId(1_700_000_000_000, () => 0.5);
    expect(id.startsWith('p')).toBe(true);
    expect(id).not.toBe(FP);
    expect(docKeyFor(id)).not.toBe(docKeyFor(FP));
  });
  it('newPlanId 在固定 rand 下确定（单测可复现）', () => {
    expect(newPlanId(1, () => 0.25)).toBe(newPlanId(1, () => 0.25));
    expect(newPlanId(1, () => 0.25)).not.toBe(newPlanId(1, () => 0.75));
  });
});

describe('normalizeRegistry', () => {
  it('坏数据 / 空数据 → 只含内置户型的干净注册表（不抛错）', () => {
    for (const raw of [null, undefined, 'x', 42, [], {}, { plans: 'no' }, { plans: [null, {}, { id: '' }] }]) {
      const reg = normalizeRegistry(raw, FP, '通用户型');
      expect(reg.plans.length).toBe(1);
      expect(reg.plans[0].id).toBe(FP);
      expect(reg.plans[0].origin).toBe('builtin');
      expect(reg.active).toBe(FP);
      expect(reg.v).toBe(1);
    }
  });
  it('内置条目缺失时补上（内置永远在列表里）', () => {
    const reg = normalizeRegistry(
      { v: 1, active: 'p1', plans: [{ id: 'p1', name: '我家', origin: 'imported', createdAt: 5, updatedAt: 6 }] },
      FP
    );
    expect(reg.plans.map((p) => p.id)).toEqual([FP, 'p1']);
    expect(planById(reg, FP)!.origin).toBe('builtin');
    expect(reg.active).toBe('p1');
  });
  it('active 指向不存在的户型 → 回落到内置', () => {
    const reg = normalizeRegistry(
      { v: 1, active: 'ghost', plans: [{ id: 'p1', name: 'A', origin: 'blank', createdAt: 1, updatedAt: 1 }] },
      FP
    );
    expect(reg.active).toBe(FP);
  });
  it('重复 id 去重（后出现的胜出）', () => {
    const reg = normalizeRegistry(
      {
        v: 1,
        active: 'p1',
        plans: [
          { id: 'p1', name: '旧名', origin: 'blank', createdAt: 1, updatedAt: 1 },
          { id: 'p1', name: '新名', origin: 'blank', createdAt: 2, updatedAt: 9 },
        ],
      },
      FP
    );
    expect(reg.plans.filter((p) => p.id === 'p1').length).toBe(1);
    expect(planById(reg, 'p1')!.name).toBe('新名');
  });
  it('counts 缺字段补 0，负数/NaN 归 0', () => {
    const reg = normalizeRegistry(
      {
        v: 1,
        active: FP,
        plans: [
          {
            id: 'p1',
            name: 'A',
            origin: 'blank',
            createdAt: 1,
            updatedAt: 1,
            counts: { walls: -3, doors: NaN, items: 7.9 },
          },
        ],
      },
      FP
    );
    expect(planById(reg, 'p1')!.counts).toEqual({ walls: 0, doors: 0, fixtures: 0, items: 7 });
  });
  it('名字超长 / 非字符串 → 整条丢弃（不产生半条脏数据）', () => {
    const reg = normalizeRegistry(
      {
        v: 1,
        active: FP,
        plans: [
          { id: 'p1', name: 'x'.repeat(200), origin: 'blank', createdAt: 1, updatedAt: 1 },
          { id: 'p2', name: 12, origin: 'blank', createdAt: 1, updatedAt: 1 },
        ],
      },
      FP
    );
    expect(planById(reg, 'p1')).toBeNull();
    expect(planById(reg, 'p2')).toBeNull();
  });
});

describe('upsertPlan', () => {
  const base = normalizeRegistry(null, FP, '通用户型');
  it('新建即设为当前', () => {
    const reg = upsertPlan(base, { id: 'p1', name: '我家', origin: 'imported', now: 100 });
    expect(reg.active).toBe('p1');
    expect(reg.plans.length).toBe(2);
    expect(planById(reg, 'p1')!.origin).toBe('imported');
  });
  it('已存在 → 保留 createdAt 与原 origin（导入第二次不该把它变成 blank）', () => {
    const first = upsertPlan(base, { id: 'p1', name: '我家', origin: 'imported', now: 100 });
    const second = upsertPlan(first, { id: 'p1', name: '我家 v2', origin: 'blank', now: 200 });
    const p = planById(second, 'p1')!;
    expect(p.createdAt).toBe(100);
    expect(p.updatedAt).toBe(200);
    expect(p.origin).toBe('imported');
    expect(second.plans.filter((x) => x.id === 'p1').length).toBe(1);
  });
  it('非法 id / 名字 → 注册表原样返回（不写坏）', () => {
    expect(upsertPlan(base, { id: '', name: 'A', origin: 'blank', now: 1 }).plans.length).toBe(1);
    expect(upsertPlan(base, { id: 'p1', name: '', origin: 'blank', now: 1 }).plans.length).toBe(1);
  });
  it('counts 写进去（列表上能读出「墙 12 · 门 3」）', () => {
    const reg = upsertPlan(base, {
      id: 'p1',
      name: 'A',
      origin: 'blank',
      now: 1,
      counts: { walls: 12, doors: 3, fixtures: 2, items: 9 },
    });
    expect(planById(reg, 'p1')!.counts).toEqual({ walls: 12, doors: 3, fixtures: 2, items: 9 });
  });
});

describe('删除 / 重命名 / 切换', () => {
  const base = upsertPlan(normalizeRegistry(null, FP), { id: 'p1', name: '我家', origin: 'imported', now: 100 });
  it('内置不可删（出厂入口不能消失）', () => {
    expect(removePlan(base, FP)).toBeNull();
  });
  it('删当前户型可以，active 自动落到内置（界面不会空）', () => {
    const after = removePlan(base, 'p1');
    expect(after).not.toBeNull();
    expect(after!.plans.map((p) => p.id)).toEqual([FP]);
    expect(after!.active).toBe(FP);
  });
  it('删非当前户型不动 active', () => {
    const onBuiltin = setActive(base, FP);
    const after = removePlan(onBuiltin, 'p1');
    expect(after!.active).toBe(FP);
  });
  it('最后一份不可删（注册表永远至少剩内置）', () => {
    const onlyBuiltin = removePlan(base, 'p1')!;
    expect(removePlan(onlyBuiltin, FP)).toBeNull();
  });
  it('重命名非法名字被拒', () => {
    expect(renamePlan(base, 'p1', '')).toBeNull();
    expect(renamePlan(base, 'ghost', 'ok')).toBeNull();
    expect(renamePlan(base, 'p1', ' 客厅那套 ')!.plans.find((p) => p.id === 'p1')!.name).toBe(' 客厅那套 ');
  });
  it('setActive 不存在的 id 原样返回', () => {
    expect(setActive(base, 'ghost').active).toBe(base.active);
  });
  it('touchPlan 只动时间/计数，不新增条目', () => {
    const t = touchPlan(base, 'p1', { now: 300, counts: { walls: 1, doors: 0, fixtures: 0, items: 0 } });
    expect(t.plans.length).toBe(base.plans.length);
    expect(planById(t, 'p1')!.updatedAt).toBe(300);
    expect(touchPlan(base, 'ghost', { now: 1 })).toBe(base);
  });
});

describe('容量上限（S28-28：入口拒收，不再悄悄淘汰）', () => {
  it('upsertPlan 不再淘汰任何户型；planLimitHit 在满 MAX_PLANS 时为真（已有的 id 不占新名额）', () => {
    let reg = normalizeRegistry(null, FP);
    for (let i = 0; reg.plans.length < MAX_PLANS; i++) {
      expect(planLimitHit(reg)).toBe(false);
      reg = upsertPlan(reg, { id: 'p' + i, name: '户型 ' + i, origin: 'blank', now: 1000 + i });
    }
    expect(reg.plans.length).toBe(MAX_PLANS);
    expect(planLimitHit(reg)).toBe(true);
    expect(planLimitHit(reg, 'p0')).toBe(false);
    const more = upsertPlan(reg, { id: 'pX', name: '再一份', origin: 'blank', now: 9999 });
    expect(more.plans.length).toBe(MAX_PLANS + 1); // 调用方没拦住也不会删别人的户型
    expect(hasPlan(more, 'p0')).toBe(true);
  });
  it('畸形的大注册表（超过 MAX_PLANS_HARD）才裁，内置与当前保留', () => {
    const plans = [] as Array<Record<string, unknown>>;
    for (let i = 0; i < MAX_PLANS_HARD + 5; i++)
      plans.push({ id: 'p' + i, name: 'x' + i, origin: 'blank', createdAt: i, updatedAt: i });
    const reg = normalizeRegistry({ v: 1, active: 'p0', plans }, FP);
    expect(reg.plans.length).toBe(MAX_PLANS_HARD);
    expect(hasPlan(reg, FP)).toBe(true);
    expect(hasPlan(reg, 'p0')).toBe(true);
    expect(hasPlan(reg, 'p1')).toBe(false);
    const ok = normalizeRegistry({ v: 1, active: 'p0', plans: plans.slice(0, MAX_PLANS + 3) }, FP);
    expect(ok.plans.length).toBe(MAX_PLANS + 4); // 两个标签页叠加超过 24 份：一份不删
  });
  it('trimRegistry 幂等', () => {
    const reg = normalizeRegistry(null, FP);
    expect(trimRegistry(reg).plans.length).toBe(reg.plans.length);
  });
  it('nextPlanName = 最大编号 + 1（删过 / 改过名也不重名）', () => {
    let reg = normalizeRegistry(null, FP);
    expect(nextPlanName(reg, '空白户型')).toBe('空白户型 1');
    reg = upsertPlan(reg, { id: 'a', name: '空白户型 1', origin: 'blank', now: 1 });
    reg = upsertPlan(reg, { id: 'b', name: '空白户型 7', origin: 'blank', now: 2 });
    reg = upsertPlan(reg, { id: 'c', name: '空白户型 7 副本', origin: 'blank', now: 3 });
    expect(nextPlanName(reg, '空白户型')).toBe('空白户型 8');
    expect(nextPlanName(reg, 'a.b(c)')).toBe('a.b(c) 1');
  });
});

describe('S28-04 修订号键 / 注册表三方合并', () => {
  const meta = (id: string, name = id, updatedAt = 1) => ({
    id,
    name,
    origin: 'blank' as const,
    createdAt: 1,
    updatedAt,
  });
  const reg = (active: string, ...plans: ReturnType<typeof meta>[]) =>
    normalizeRegistry({ v: 1, active, plans }, FP, '内置');
  it('revKeyFor 与存档键分开', () => {
    expect(revKeyFor('p1')).toBe('planner_rev_v1:p1');
    expect(revKeyFor('p1')).not.toBe(docKeyFor('p1'));
  });
  it('别的页新建的留着、别的页删掉的不复活、我新建的留着、我删掉的不回来', () => {
    const base = reg(FP, meta('a'), meta('b'));
    const mine = reg('m', meta('a'), meta('m')); // 我删了 b、新建了 m
    const disk = reg(FP, meta('b'), meta('o')); // 别的页删了 a、新建了 o
    const out = mergeRegistry(base, mine, disk);
    expect(out.plans.map((p) => p.id).sort()).toEqual([FP, 'm', 'o'].sort());
    expect(out.active).toBe('m');
  });
  it('两边都有：我改过用我的，没改过用存储里的；active 被删就退回内置', () => {
    const base = reg('a', meta('a', '甲'), meta('b', '乙'));
    const mine = reg('a', meta('a', '甲改'), meta('b', '乙'));
    const disk = reg(FP, meta('a', '甲'), meta('b', '乙改'));
    const out = mergeRegistry(base, mine, disk);
    expect(planById(out, 'a')!.name).toBe('甲改');
    expect(planById(out, 'b')!.name).toBe('乙改');
    const gone = mergeRegistry(reg('a', meta('a')), reg('a', meta('a')), reg(FP));
    expect(gone.active).toBe(FP);
    expect(hasPlan(gone, FP)).toBe(true);
  });
  it('存储里与 base 相同时 = 直接用我的', () => {
    const base = reg(FP, meta('a'));
    const mine = upsertPlan(base, { id: 'n', name: '新', origin: 'blank', now: 5 });
    expect(serializeRegistry(mergeRegistry(base, mine, base))).toBe(serializeRegistry(mine));
  });
});

/* S28b 复核第 2 轮 R2-01：撤销 / 重做不整份采用快照里的注册表 */
describe('undoRegistry：撤销只回这一步涉及的户型', () => {
  const meta = (id: string, name = id) => ({ id, name, origin: 'blank' as const, createdAt: 1, updatedAt: 1 });
  const reg = (active: string, ...plans: ReturnType<typeof meta>[]) =>
    normalizeRegistry({ v: 1, active, plans }, FP, '内置');
  it('撤销新建：去掉新建的那份；别的标签页之后新建的留着；别的页改的名字不改回去', () => {
    const snap = reg('a', meta('a', '甲'));
    const cur = reg('n', meta('a', '甲（别的页改）'), meta('n'), meta('o'));
    const out = undoRegistry(cur, snap, 'n', 'a');
    expect(out.plans.map((p) => p.id).sort()).toEqual([FP, 'a', 'o'].sort());
    expect(planById(out, 'a')!.name).toBe('甲（别的页改）');
    expect(out.active).toBe('a');
  });
  it('重做新建：把那一条加回来，别的页新建的仍在', () => {
    const snap = reg('n', meta('a'), meta('n', '新'));
    const cur = reg('a', meta('a'), meta('o'));
    const out = undoRegistry(cur, snap, 'a', 'n');
    expect(out.plans.map((p) => p.id).sort()).toEqual([FP, 'a', 'n', 'o'].sort());
    expect(planById(out, 'n')!.name).toBe('新');
    expect(out.active).toBe('n');
  });
  it('同一份户型里的撤销：注册表原样（名字用当前的）', () => {
    const snap = reg('a', meta('a', '旧名'));
    const cur = reg('a', meta('a', '新名'), meta('o'));
    expect(serializeRegistry(undoRegistry(cur, snap, 'a', 'a'))).toBe(serializeRegistry(cur));
  });
  it('撤销方向上回去的那份已被别的页删掉：不复活；内置不会被去掉', () => {
    const snap = reg('a', meta('a'));
    const cur = reg('n', meta('n'));
    const out = undoRegistry(cur, snap, 'n', 'a');
    expect(hasPlan(out, 'a')).toBe(false);
    expect(hasPlan(out, 'n')).toBe(false);
    expect(out.active).toBe(FP);
    const keep = undoRegistry(reg(FP, meta('a')), reg('a', meta('a')), FP, 'a');
    expect(hasPlan(keep, FP)).toBe(true);
  });
  /* S28b 复核第 3 轮 R3-01：过期页撤销新建 —— 别的标签页之后写过这份新建的户型，就不能从共享注册表里去掉（那边的改动会成孤儿） */
  it('撤销新建、但别的页写过新建的那份（keepFrom）：保留这一条，只切 active；名字照当前的', () => {
    const snap = reg('a', meta('a'));
    const cur = reg('n', meta('a'), meta('n', '新（别的页在改）'), meta('o'));
    const out = undoRegistry(cur, snap, 'n', 'a', true);
    expect(out.plans.map((p) => p.id).sort()).toEqual([FP, 'a', 'n', 'o'].sort());
    expect(planById(out, 'n')!.name).toBe('新（别的页在改）');
    expect(out.active).toBe('a');
    /* 缺省（不传 keepFrom）照旧去掉 —— 与第 2 轮的行为一致 */
    expect(hasPlan(undoRegistry(cur, snap, 'n', 'a'), 'n')).toBe(false);
    /* 同一份户型里 / 重做方向不受 keepFrom 影响 */
    expect(serializeRegistry(undoRegistry(cur, snap, 'a', 'a', true))).toBe(serializeRegistry({ ...cur, active: 'a' }));
  });
});

describe('序列化往返 / 展示顺序', () => {
  it('serialize → normalize 往返保真', () => {
    let reg = upsertPlan(normalizeRegistry(null, FP, '通用户型'), {
      id: 'p1',
      name: '我家',
      origin: 'imported',
      now: 100,
      counts: { walls: 8, doors: 2, fixtures: 3, items: 11 },
    });
    reg = renamePlan(reg, 'p1', '我家（改过）')!;
    const back = normalizeRegistry(JSON.parse(serializeRegistry(reg)), FP, '通用户型');
    expect(back.plans).toEqual(reg.plans);
    expect(back.active).toBe(reg.active);
  });
  it('内置排最前，其余按最近使用倒序', () => {
    let reg = normalizeRegistry(null, FP);
    reg = upsertPlan(reg, { id: 'pa', name: 'A', origin: 'blank', now: 10 });
    reg = upsertPlan(reg, { id: 'pb', name: 'B', origin: 'imported', now: 50 });
    expect(sortedPlans(reg).map((p) => p.id)).toEqual([FP, 'pb', 'pa']);
  });
  it('PLANS_KEY 是独立于户型指纹的键（注册表必须能在 warm 完成前同步读到）', () => {
    expect(PLANS_KEY).toBe('planner_plans_v1');
    expect(PLANS_KEY.includes(':')).toBe(false);
  });
});
