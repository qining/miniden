/* S29-16（research/18 §2.3）：示例户型（公开入口 dist/app.html 的 data/plans/generic.json）的第一印象数据。
   断言用独立量，不调 app 的代码：
   1) 每扇门扫过的 90° 扇形不压任何结构块（以前入户门门扇扫进厨房台面约 3.4 ft²）；
   2) 「厨房」只是开放式客厅里的一个名字：不标尺寸（以前标的 16'0" × 4'0" = 488 × 122 cm 是台面那一条，不是一间房）。
   台面在 2D 的填充色 / 字色与 3D 同源由 t_planbuild 第 69 节在页面里量（要渲染器）。 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

type Pt = [number, number];
interface Door {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hinge?: number;
  side?: number;
  kind?: string;
}
interface Fixed {
  name?: string;
  poly: Pt[];
}
interface Label {
  t: string;
  wd?: number;
  dp?: number;
  d?: string;
}

const plan = JSON.parse(readFileSync(new URL('../../data/plans/generic.json', import.meta.url), 'utf8')) as {
  doors: Door[];
  fixed: Fixed[];
  labels: Label[];
};

/* 严格在多边形里面（射线法）；落在边上的点由下面的「往里收 1mm」规避，不算压 */
const inside = (p: Pt, poly: Pt[]): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/* 门扇扫过的扇形上的取样点：铰链 H、扇长 L（= 门的两端距离），从「关着」（指向另一头 T）转 90° 到「开着」（沿开向法线 n）。
   口径与平面图的门符号一致：hinge 0 = 铰链在 (x1, y1)，side = 开向（法线 (dy, −dx)/L × side 那一侧）。
   半径取到 L − 1mm：扇尖正好碰到墙皮 / 台面边不算压 */
const sweepSamples = (d: Door): Pt[] => {
  const dx = d.x2 - d.x1,
    dy = d.y2 - d.y1,
    L = Math.hypot(dx, dy);
  const H: Pt = d.hinge ? [d.x2, d.y2] : [d.x1, d.y1];
  const T: Pt = d.hinge ? [d.x1, d.y1] : [d.x2, d.y2];
  const side = d.side ?? 1;
  const n: Pt = [(dy / L) * side, (-dx / L) * side];
  const u: Pt = [(T[0] - H[0]) / L, (T[1] - H[1]) / L];
  const out: Pt[] = [];
  for (let i = 1; i < 48; i++) {
    const a = (i / 48) * (Math.PI / 2);
    const dir: Pt = [u[0] * Math.cos(a) + n[0] * Math.sin(a), u[1] * Math.cos(a) + n[1] * Math.sin(a)];
    for (let j = 1; j <= 24; j++) {
      const r = ((L - 1 / 304.8) * j) / 24;
      out.push([H[0] + dir[0] * r, H[1] + dir[1] * r]);
    }
  }
  return out;
};

describe('示例户型的第一印象数据（S29-16）', () => {
  it('每扇平开门的门扇都不扫进结构块（台面 / 设备块）', () => {
    const swing = plan.doors.filter((d) => (d.kind || 'swing') === 'swing');
    expect(swing.length).toBeGreaterThan(0);
    const hits: string[] = [];
    swing.forEach((d, i) => {
      const pts = sweepSamples(d);
      plan.fixed.forEach((f, k) => {
        const n = pts.filter((p) => inside(p, f.poly)).length;
        if (n) hits.push(`门 ${i + 1} 扫进 ${f.name || '结构块'} #${k + 1}（${n} 个取样点）`);
      });
    });
    expect(hits).toEqual([]);
  });

  it('对照：取样确实落在扇形里（把台面挪回入户门边上就压到）', () => {
    const entry = plan.doors.find(
      (d) => Math.abs(d.y1 - d.y2) < 1e-9 && d.y1 === Math.max(...plan.doors.map((q) => q.y1))
    );
    expect(entry).toBeTruthy();
    const xs = [entry!.x1, entry!.x2];
    const strip: Pt[] = [
      [Math.min(...xs), entry!.y1 - 2.2],
      [Math.max(...xs) + 14, entry!.y1 - 2.2],
      [Math.max(...xs) + 14, entry!.y1],
      [Math.min(...xs), entry!.y1],
    ];
    expect(sweepSamples(entry!).some((p) => inside(p, strip))).toBe(true);
  });

  it('「厨房」不标尺寸：它和客厅是同一块开放空间，标的是台面那一条（16 × 4 ft）而不是一间房', () => {
    const k = plan.labels.find((l) => l.t === '厨房');
    expect(k).toBeTruthy();
    expect(k!.wd ?? null).toBeNull();
    expect(k!.dp ?? null).toBeNull();
    expect(k!.d ?? '').toBe('');
    // 别的房间名照旧带尺寸
    expect(plan.labels.filter((l) => l.t !== '厨房' && l.wd && l.dp).length).toBe(plan.labels.length - 1);
  });
});
