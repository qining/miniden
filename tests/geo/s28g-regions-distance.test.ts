/* S28g：墙围合即成房间（allRegions）与标定距离的解析 / 防呆（parseDistance / distanceSanity）。
   断言用独立量：矩形房间的净面积 = (轴线宽 − 墙厚) × (轴线深 − 墙厚)，不照抄实现。 */
import { describe, it, expect } from 'vitest';
import { allRegions, regionAt, type Barrier } from '../../src/geo/regions';
import { parseDistance, distanceSanity } from '../../src/geo/image-trace';

const T = 9 / 30.48; // 9cm 墙
const wall = (x1: number, y1: number, x2: number, y2: number, t = T): Barrier => ({ x1, y1, x2, y2, half: t / 2 });
const box = (x0: number, y0: number, x1: number, y1: number): Barrier[] => [
  wall(x0, y0, x1, y0),
  wall(x1, y0, x1, y1),
  wall(x1, y1, x0, y1),
  wall(x0, y1, x0, y0),
];

describe('allRegions：墙围出来的每一块', () => {
  it('闭合矩形 = 1 块，面积 = 净宽 × 净深（±0.1 m²）', () => {
    const rs = allRegions({ segs: box(0, 0, 16, 12) });
    expect(rs.length).toBe(1);
    const want = (16 - T) * (12 - T);
    expect(Math.abs(rs[0].area - want) * 0.092903).toBeLessThan(0.1);
  });
  it('加一道隔墙 = 2 块，按面积从大到小，两块之和 = 整块 − 隔墙占的面积（±0.1 m²）', () => {
    const segs = box(0, 0, 16, 12).concat([wall(8, 0, 8, 12)]);
    const rs = allRegions({ segs });
    expect(rs.length).toBe(2);
    expect(rs[0].area).toBeGreaterThanOrEqual(rs[1].area);
    const each = (8 - T) * (12 - T);
    for (const r of rs) expect(Math.abs(r.area - each) * 0.092903).toBeLessThan(0.1);
    // 标注点各在自己那一块里（与 regionAt 点出来的是同一块）
    for (const r of rs) {
      const q = regionAt({ segs }, r.label[0], r.label[1]);
      expect(q.region && Math.abs(q.region.area - r.area) < 1e-6).toBe(true);
    }
  });
  it('没围住（缺一边）= 0 块；室外不算', () => {
    expect(allRegions({ segs: box(0, 0, 16, 12).slice(0, 3) }).length).toBe(0);
  });
  it('两段墙之间的细缝（< minArea）不算房间', () => {
    const segs = box(0, 0, 16, 12).concat([wall(8, 0, 8, 12), wall(8.3, 0, 8.3, 12)]); // 两道只隔 9cm 的墙
    const rs = allRegions({ segs });
    expect(rs.length).toBe(2);
  });
});

describe('parseDistance：一个框里的各种写法 → 米', () => {
  const close = (a: number | null, b: number) => expect(a !== null && Math.abs(a - b) < 1e-9).toBe(true);
  it('英尺英寸：20\'0" / 29′ 6″ / 20 ft 6 in / 6" / 全角符号', () => {
    close(parseDistance(`20'0"`, 'm'), 6.096);
    close(parseDistance('29′ 6″', 'm'), 29.5 * 0.3048);
    close(parseDistance('20 ft 6 in', 'm'), 20.5 * 0.3048);
    close(parseDistance(`20'`, 'cm'), 6.096);
    close(parseDistance('6"', 'm'), 0.1524);
    close(parseDistance('２０＇０＂', 'm'), 6.096);
    close(parseDistance('12’6”', 'm'), 12.5 * 0.3048);
  });
  it('公制带单位：8.99m / 899cm / 3660mm / 6米 / 610厘米 / 全角数字', () => {
    close(parseDistance('8.99m', 'ftin'), 8.99);
    close(parseDistance('899cm', 'm'), 8.99);
    close(parseDistance('899 cm', 'm'), 8.99);
    close(parseDistance('3660mm', 'm'), 3.66);
    close(parseDistance('6米', 'cm'), 6);
    close(parseDistance('610厘米', 'm'), 6.1);
    close(parseDistance('８．９９ｍ', 'ftin'), 8.99);
  });
  it('裸数字按当前单位：m / cm / ftin', () => {
    close(parseDistance('6.1', 'm'), 6.1);
    close(parseDistance('610', 'cm'), 6.1);
    close(parseDistance('20', 'ftin'), 6.096);
    close(parseDistance(' .5 ', 'm'), 0.5);
  });
  it('认不出 / ≤ 0 / 不是字串 → null', () => {
    for (const bad of [
      '',
      'abc',
      '0',
      '-3',
      '3.6.1',
      "20'x",
      '6 miles',
      null as unknown as string,
      12 as unknown as string,
    ])
      expect(parseDistance(bad, 'm')).toBeNull();
  });
  it('S28g 复核第 1 轮：北美图纸的写法 —— 带连字符 12\'-6"、分数英寸、½ 这类字符', () => {
    const ft = (f: number, i: number) => (f + i / 12) * 0.3048;
    for (const s of [`12'-6"`, `12' - 6"`, '12’–6”', `12′—6″`, `12'6"`, '12ft-6in', '１２＇－６＂', `12'-6`])
      close(parseDistance(s, 'm'), ft(12, 6));
    close(parseDistance(`20'-0"`, 'm'), 6.096);
    close(parseDistance(`6'6 1/2"`, 'cm'), ft(6, 6.5));
    close(parseDistance(`12'-6 1/2"`, 'm'), ft(12, 6.5));
    close(parseDistance(`12'-6-1/2"`, 'm'), ft(12, 6.5));
    close(parseDistance(`12'6½"`, 'm'), ft(12, 6.5));
    close(parseDistance(`3'-¾"`, 'm'), ft(3, 0.75));
    close(parseDistance('150 1/4 in', 'm'), 150.25 * 0.0254);
  });
  it('连字符只在英尺和英寸之间才认：负数、区间、除以 0 都不认', () => {
    for (const s of ['-6.1', `-12'`, '3-4', `12'-`, `12'--6"`, `12'6 1/0"`, '3.6-4m'])
      expect(parseDistance(s, 'm')).toBeNull();
  });
});

describe('distanceSanity：整图 3–60 m 之外提「你是不是填错了单位」', () => {
  it('900 px 的图、两点 609 px、6.1 m：整图 ≈ 9 m，正常', () => {
    const r = distanceSanity(6.1, 609, 900, 700);
    expect(r.ok).toBe(true);
    expect(Math.abs(r.extent - 9.01) < 0.05).toBe(true);
    expect(r.alt).toBeNull();
  });
  it('填 610（当成 610 m）：整图 901 m → 不正常，换读法 6.10 m 落回合理范围', () => {
    const r = distanceSanity(610, 609, 900, 700);
    expect(r.ok).toBe(false);
    expect(r.alt !== null && Math.abs(r.alt - 6.1) < 1e-9).toBe(true);
  });
  it('填 0.061（m 填成了…）：整图 9 cm → 不正常，×100 = 6.1 m', () => {
    const r = distanceSanity(0.061, 609, 900, 700);
    expect(r.ok).toBe(false);
    expect(r.alt !== null && Math.abs(r.alt - 6.1) < 1e-9).toBe(true);
  });
  it('没有哪种读法合理 → alt=null；非法输入 → ok=false', () => {
    expect(distanceSanity(0.0000001, 609, 900, 700).alt).toBeNull();
    expect(distanceSanity(0, 609, 900, 700).ok).toBe(false);
  });
});
