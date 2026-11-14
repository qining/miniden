/* S28-03：分区线（dividers）—— 开放空间（客厅 + 厨房一整块，中间没有墙）里画的一条线，
   只在「识别房间范围」时当边界用：不进墙线投影、不参与碰撞、3D 里不出墙、校准视图不画。
   这里钉住数据层：可选字段 / 校验 / 导入闸门 / id / 楼层 / 整层平移 / 不进投影 / JSON Schema。 */
import { describe, it, expect } from 'vitest';
import {
  blankDoc,
  checkGeoms,
  LEVEL_KEYS,
  nextId,
  projectSchema,
  validate,
  type ProjectDoc,
} from '../../src/schema/project';
import { docToLegacy } from '../../src/schema/migrate';
import { activateLevel, addLevel, enableLevels, levelContentOf, translateLevelContent } from '../../src/schema/levels';

const seg = (x1: number, y1: number, x2: number, y2: number) => ({ t: 'seg' as const, x1, y1, x2, y2 });
const open = (): ProjectDoc => {
  const d = blankDoc('开放空间');
  d.walls = [
    { id: 'w01', kind: 'wall', geom: seg(0, 0, 24, 0) },
    { id: 'w02', kind: 'wall', geom: seg(24, 0, 24, 16) },
    { id: 'w03', kind: 'wall', geom: seg(24, 16, 0, 16) },
    { id: 'w04', kind: 'wall', geom: seg(0, 16, 0, 0) },
  ] as never;
  d.dividers = [{ id: 'z01', geom: seg(14, 0, 14, 16), src: 'user' }];
  return d;
};
const errPaths = (d: unknown) => validate(d).map((e) => e.path);

describe('S28-03 分区线：数据层', () => {
  it('可选字段：缺省照旧通过；带合法分区线通过校验与导入闸门', () => {
    expect(validate(blankDoc())).toEqual([]);
    const d = open();
    expect(validate(d)).toEqual([]);
    expect(checkGeoms(d)).toEqual([]);
    // JSON 往返逐字段相等（导出 = 整份文档）
    expect(JSON.parse(JSON.stringify(d)).dividers).toEqual(d.dividers);
  });

  it('非数组 / 缺 id / id 重复 / 不是线段 / src 非法 被拒', () => {
    const notArr = open() as unknown as Record<string, unknown>;
    notArr.dividers = { id: 'z01' };
    expect(errPaths(notArr)).toContain('dividers');

    const noId = open();
    (noId.dividers![0] as unknown as Record<string, unknown>).id = '';
    expect(errPaths(noId)).toContain('dividers[0].id');

    const dup = open();
    dup.dividers!.push({ id: 'z01', geom: seg(1, 1, 2, 2) });
    expect(errPaths(dup)).toContain('dividers[1].id');

    const poly = open();
    (poly.dividers![0] as unknown as Record<string, unknown>).geom = {
      t: 'poly',
      pts: [
        [0, 0],
        [1, 1],
      ],
    };
    expect(errPaths(poly)).toContain('dividers[0].geom');

    const src = open();
    (src.dividers![0] as unknown as Record<string, unknown>).src = 'builtin';
    expect(errPaths(src)).toContain('dividers[0].src');
  });

  it('坐标不是有限数：validate 拒（不会进存档），导入闸门 checkGeoms 也拒', () => {
    const d = open();
    (d.dividers![0]!.geom as unknown as Record<string, unknown>).x2 = Number.NaN;
    expect(errPaths(d)).toContain('dividers[0].geom');
    expect(checkGeoms(d).map((e) => e.path)).toContain('dividers[0].geom.x2');
  });

  it('nextId(divider) = z01 起，避开已占用', () => {
    const d = blankDoc();
    expect(nextId(d, 'divider')).toBe('z01');
    d.dividers = [{ id: 'z01', geom: seg(0, 0, 1, 0) }];
    expect(nextId(d, 'divider')).toBe('z02');
  });

  it('不进 docToLegacy 投影：墙线、碰撞、3D 都不用它', () => {
    const a = open(),
      b = open();
    delete b.dividers;
    expect(JSON.stringify(docToLegacy(a))).toBe(JSON.stringify(docToLegacy(b)));
  });

  it('楼层：dividers 跟着层走（切层换进 / 换出、别的层里的也过校验）', () => {
    expect(LEVEL_KEYS).toContain('dividers');
    const d = enableLevels(open());
    const up = addLevel(d, { where: 'above' });
    expect(activateLevel(d, up.id)).toBe(true);
    expect(d.dividers).toBeUndefined(); // 新的一层没有分区线
    const lv1 = levelContentOf(d, 'lv1') as { dividers?: unknown[] };
    expect(lv1.dividers).toEqual([{ id: 'z01', geom: seg(14, 0, 14, 16), src: 'user' }]);
    expect(validate(d)).toEqual([]);
    // 别的层里的坏分区线照样被发现
    (lv1.dividers![0] as Record<string, unknown>).geom = { t: 'seg', x1: 0, y1: 0, x2: Number.NaN, y2: 0 };
    expect(errPaths(d).some((p) => /^levels\[\d+\]\.dividers\[0\]\.geom/.test(p))).toBe(true);
    (lv1.dividers![0] as Record<string, unknown>).geom = seg(14, 0, 14, 16);
    expect(activateLevel(d, 'lv1')).toBe(true);
    expect(d.dividers).toEqual([{ id: 'z01', geom: seg(14, 0, 14, 16), src: 'user' }]);
  });

  it('整层平移带上分区线', () => {
    const d = open();
    translateLevelContent(d, 2, -1);
    expect(d.dividers![0]!.geom).toEqual(seg(16, -1, 16, 15));
  });

  it('JSON Schema 导出含 dividers（可选，不在 required 里）', () => {
    const s = projectSchema() as { required: string[]; properties: Record<string, unknown> };
    expect(s.properties.dividers).toBeTruthy();
    expect(s.required).not.toContain('dividers');
  });
});
