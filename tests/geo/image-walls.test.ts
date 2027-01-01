import { describe, it, expect } from 'vitest';
import { tracePlan, type PlanOpening } from '../../src/geo/image-walls';

/* 合成一张「楼盘图」：外墙 14px、内墙 8px 的实心黑墙；上墙一扇窗（三条细线）、内墙一扇带开门弧的门、
   一处没有门扇的洞口；外加标题大字（粗笔画小块）和一条尺寸线 —— 都不该变成墙 */
class Img {
  g: Uint8Array;
  constructor(
    public w: number,
    public h: number
  ) {
    this.g = new Uint8Array(w * h).fill(255);
  }
  box(x0: number, y0: number, x1: number, y1: number, v = 0) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.g[y * this.w + x] = v;
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, v = 90) {
    for (let a = a0; a <= a1; a += 20 / r) {
      const x = Math.round(cx + r * Math.cos((a * Math.PI) / 180)),
        y = Math.round(cy + r * Math.sin((a * Math.PI) / 180));
      this.g[y * this.w + x] = v;
      this.g[y * this.w + x + 1] = v;
    }
  }
}
function plan(): Img {
  const p = new Img(1200, 900);
  p.box(100, 100, 1000, 114); // 上
  p.box(100, 686, 1000, 700); // 下
  p.box(100, 100, 114, 700); // 左
  p.box(986, 100, 1000, 700); // 右
  p.box(546, 100, 554, 700); // 中间隔墙
  p.box(546, 396, 1000, 404); // 右侧横隔墙
  // 窗：上墙 250..430
  p.box(250, 100, 430, 114, 255);
  for (const y of [100, 106, 112]) p.box(250, y, 430, y + 2, 120);
  // 门：隔墙 y 200..290，铰链在上、往左开
  p.box(546, 200, 554, 290, 255);
  p.box(460, 200, 546, 202, 90);
  p.arc(550, 200, 90, 92, 180);
  // 没有门扇的洞口：横隔墙 x 700..800
  p.box(700, 396, 800, 404, 255);
  // 标题字 + 尺寸线
  for (const x of [200, 240, 280, 320]) {
    p.box(x, 800, x + 5, 840);
    p.box(x, 800, x + 24, 805);
    p.box(x, 818, x + 24, 823);
  }
  p.box(100, 60, 1000, 62, 60);
  return p;
}
const near = (a: number, b: number, t = 2) => Math.abs(a - b) <= t;
const ends = (o: PlanOpening) => [
  Math.min(o.x1, o.x2),
  Math.min(o.y1, o.y2),
  Math.max(o.x1, o.x2),
  Math.max(o.y1, o.y2),
];

describe('tracePlan：楼盘图 → 墙 / 门 / 窗', { timeout: 30000 }, () => {
  const p = plan(),
    r = tracePlan(p.g, p.w, p.h);

  it('墙：外墙接角在中线上、厚度分得出内外，字和尺寸线不算墙', () => {
    expect(r.ok).toBe(true);
    for (const s of r.walls)
      for (const [x, y] of [
        [s.x1, s.y1],
        [s.x2, s.y2],
      ]) {
        expect(x).toBeGreaterThan(104);
        expect(x).toBeLessThan(996);
        expect(y).toBeGreaterThan(104);
        expect(y).toBeLessThan(696);
      }
    const left = r.walls.find((s) => near(s.x1, 107) && near(s.x2, 107))!;
    expect(near(Math.min(left.y1, left.y2), 107) && near(Math.max(left.y1, left.y2), 693)).toBe(true);
    expect(near(left.t, 14, 1)).toBe(true);
    const mid = r.walls.filter((s) => near(s.x1, 550) && near(s.x2, 550));
    expect(mid.length).toBe(2);
    expect(mid.every((s) => near(s.t, 8, 1))).toBe(true);
    expect(near(r.wallPx, 8, 1)).toBe(true);
  });

  it('窗 / 门 / 洞口各认出一个，位置对', () => {
    expect(r.openings.map((o) => o.kind).sort()).toEqual(['door', 'gap', 'window']);
    const [win, door, gap] = (['window', 'door', 'gap'] as const).map((k) => r.openings.find((o) => o.kind === k)!);
    expect(ends(win).every((v, i) => near(v, [250, 107, 430, 107][i], 3))).toBe(true);
    expect(ends(door).every((v, i) => near(v, [550, 200, 550, 290][i], 3))).toBe(true);
    expect(ends(gap).every((v, i) => near(v, [700, 400, 800, 400][i], 3))).toBe(true);
  });

  it('门：铰链在上端、往左开（沿 1→2 方向的右手侧 = side 1）', () => {
    const d = r.openings.find((o) => o.kind === 'door')!;
    const hingeY = d.hinge ? d.y2 : d.y1;
    expect(near(hingeY, 200, 3)).toBe(true);
    const nx = (-(d.y2 - d.y1) / Math.abs(d.y2 - d.y1)) * d.side!;
    expect(nx).toBe(-1);
  });

  it('深底浅线的图反过来认，结果一样', () => {
    const q = tracePlan(
      p.g.map((v) => 255 - v),
      p.w,
      p.h
    );
    expect(q.walls.length).toBe(r.walls.length);
    expect(q.openings.length).toBe(r.openings.length);
  });

  it('斜墙：转 30° 的四边形四面墙都认出来、首尾相接', () => {
    const q = new Img(1000, 800), // 长边 ≥ 1000 就不用先放大一倍，快三四倍
      c = Math.cos(Math.PI / 6),
      s = Math.sin(Math.PI / 6);
    for (let y = 0; y < 800; y++)
      for (let x = 0; x < 1000; x++) {
        const u = Math.abs((x - 500) * c + (y - 400) * s),
          v = Math.abs(-(x - 500) * s + (y - 400) * c);
        if (u <= 300 && v <= 180 && (u >= 288 || v >= 168)) q.g[y * 1000 + x] = 0;
      }
    const t = tracePlan(q.g, 1000, 800);
    expect(t.ok).toBe(true);
    const L = t.walls.map((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1)).sort((a, b) => a - b);
    expect(L.length).toBe(4);
    expect(near(L[0], 348, 8) && near(L[3], 588, 8)).toBe(true);
  });

  it('认不出的图如实说：空白、空心双线墙、噪点', () => {
    expect(tracePlan(new Uint8Array(200 * 150).fill(255), 200, 150).ok).toBe(false);
    const h = new Img(1000, 800);
    for (const [a, b] of [
      [100, 700],
      [112, 688],
    ]) {
      h.box(a, a, 1000 - a, a + 1);
      h.box(a, b, 1000 - a, b + 1);
      h.box(a, a, a + 1, b);
      h.box(1000 - a, a, 1001 - a, b);
    }
    expect(tracePlan(h.g, 1000, 800).ok).toBe(false);
    let z = 7;
    const noise = new Uint8Array(200 * 160).map(() => ((z = (z * 1103515245 + 12345) & 0x7fffffff) >> 16) & 255);
    expect(tracePlan(noise, 200, 160).ok).toBe(false);
  });
});
