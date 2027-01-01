/* =====================================================================
   src/geo/image-walls.ts — 从户型图图片里直接画出墙、门、窗（纯 JS，无依赖）

   只管一种图：**墙是实心粗线**的楼盘图（开发商 / 租赁网站的平面图大多如此）。
   空心双线墙、手绘、拍歪的照片 → ok:false + 原因，调用方照旧让人描。

   输入灰度像素，输出像素坐标（y 向下，已经是连续坐标：像素 i 的中心 = i+0.5）。管线：
     1 墨层：墙的颜色 = 粗线芯的灰度；阈值取它和底色之间
     2 墙厚：先在 0° / 90° 扫一遍，从长条的厚度分布里分出「墙」和「细线 / 字」
     3 墙带：每个角度把墨层转正，逐列找「厚度像墙」的竖向墨段、连成带；没被认领的粗墨再估斜向角度
     4 对齐 / 接角：共线的带同一条中线，端点接到相邻墙的中线上
     5 洞口：从断头沿墙往前找到下一块墨；中间有两条以上通长平行线 = 窗，有开门弧 = 门，否则 = 门洞
     6 柱：墙带以外剩下的大块墨
   全部是相对墙厚的比例，不需要先标定；确定性（无随机）。
   ===================================================================== */

export interface PlanWall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 墙厚（px） */
  t: number;
}
export interface PlanOpening extends PlanWall {
  kind: 'window' | 'door' | 'gap';
  /** 门：铰链在哪一端（0 = x1,y1）/ 开向（1 = 沿 1→2 方向顺时针转过去的那一侧，y 向下） */
  hinge?: 0 | 1;
  side?: 1 | -1;
  double?: boolean;
}
export interface PlanTrace {
  ok: boolean;
  /** ok = false 时：'none' 没找到粗墙线 · 'few' 太少，连不成房子 */
  reason?: 'none' | 'few';
  walls: PlanWall[];
  openings: PlanOpening[];
  columns: [number, number][][];
  /** 室内墙的典型厚度（px） */
  wallPx: number;
}

interface Piece {
  X0: number;
  X1: number;
  y0: number;
  y1: number;
  /** 端点处的中线（斜墙回归过；0 / 90° 时 = (y0+y1)/2） */
  c0: number;
  c1: number;
}
interface Frame {
  a: number;
  ux: number;
  uy: number;
  ox: number;
  oy: number;
  W: number;
  H: number;
  m: Uint8Array;
}
interface W0 extends PlanWall {
  a: number;
  fixed: [boolean, boolean];
}

const DEG = Math.PI / 180;
const med = (a: number[]): number => {
  const b = a.slice().sort((x, y) => x - y);
  return b.length ? b[b.length >> 1] : 0;
};

/* ---------- 图像小工具 ---------- */

function upscale2(g: ArrayLike<number>, w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h * 2; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y - 0.5) / 2)),
      y0 = fy | 0,
      y1 = Math.min(h - 1, y0 + 1),
      ky = fy - y0;
    for (let x = 0; x < w * 2; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x - 0.5) / 2)),
        x0 = fx | 0,
        x1 = Math.min(w - 1, x0 + 1),
        kx = fx - x0;
      o[y * w * 2 + x] =
        (g[y0 * w + x0] * (1 - kx) + g[y0 * w + x1] * kx) * (1 - ky) +
        (g[y1 * w + x0] * (1 - kx) + g[y1 * w + x1] * kx) * ky;
    }
  }
  return o;
}

/** 每个墨像素的局部厚度 = min(横向连续墨长, 竖向连续墨长) */
function thickness(ink: Uint8Array, w: number, h: number): Uint16Array {
  const t = new Uint16Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w;) {
      if (!ink[y * w + x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < w && ink[y * w + e]) e++;
      for (let k = x; k < e; k++) t[y * w + k] = e - x;
      x = e;
    }
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h;) {
      if (!ink[y * w + x]) {
        y++;
        continue;
      }
      let e = y;
      while (e < h && ink[e * w + x]) e++;
      for (let k = y; k < e; k++) if (e - y < t[k * w + x]) t[k * w + x] = e - y;
      y = e;
    }
  return t;
}

/** 把墨层转正：框架里 X 轴沿 a 方向 */
function frameOf(ink: Uint8Array, w: number, h: number, a: number): Frame {
  const ux = a === 90 ? 0 : Math.cos(a * DEG),
    uy = a === 0 ? 0 : Math.sin(a * DEG);
  const xs = [0, w - 1, 0, w - 1],
    ys = [0, 0, h - 1, h - 1];
  let ox = Infinity,
    oy = Infinity,
    mx = -Infinity,
    my = -Infinity;
  for (let i = 0; i < 4; i++) {
    const X = xs[i] * ux + ys[i] * uy,
      Y = -xs[i] * uy + ys[i] * ux;
    ox = Math.min(ox, X);
    mx = Math.max(mx, X);
    oy = Math.min(oy, Y);
    my = Math.max(my, Y);
  }
  const W = Math.ceil(mx - ox) + 1,
    H = Math.ceil(my - oy) + 1;
  if (a === 0) return { a, ux, uy, ox: 0, oy: 0, W: w, H: h, m: ink };
  const m = new Uint8Array(W * H);
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < W; X++) {
      const fx = X + ox,
        fy = Y + oy;
      const x = Math.round(fx * ux - fy * uy),
        y = Math.round(fx * uy + fy * ux);
      if (x >= 0 && y >= 0 && x < w && y < h) m[Y * W + X] = ink[y * w + x];
    }
  return { a, ux, uy, ox, oy, W, H, m };
}

/** 逐列找厚度在 [tMin, tMax] 的竖向墨段，前后列对得上就连成一条带 */
function bandsIn(f: Frame, tMin: number, tMax: number): Piece[] {
  const { W, H, m } = f,
    axis = f.a % 90 === 0;
  type Chain = { X0: number; X1: number; n: number; s0: number; s1: number; l0: number; l1: number; mid: number[] };
  const done: Chain[] = [];
  let act: Chain[] = [];
  for (let X = 0; X < W; X++) {
    const used = new Set<Chain>(),
      next: Chain[] = [];
    for (let Y = 0; Y < H;) {
      if (!m[Y * W + X]) {
        Y++;
        continue;
      }
      let e = Y;
      while (e < H && m[e * W + X]) e++;
      const len = e - Y,
        y0 = Y,
        y1 = e - 1;
      Y = e;
      if (len < tMin || len > tMax) continue;
      const tol = Math.max(axis ? 1.3 : 2.4, len * 0.07);
      let hit: Chain | null = null;
      for (const c of act) {
        if (used.has(c)) continue;
        const r0 = axis ? c.s0 / c.n : c.l0,
          r1 = axis ? c.s1 / c.n : c.l1;
        if (Math.abs(r0 - y0) <= tol && Math.abs(r1 - y1) <= tol) {
          hit = c;
          break;
        }
      }
      if (!hit) hit = { X0: X, X1: X, n: 0, s0: 0, s1: 0, l0: y0, l1: y1, mid: [] };
      hit.X1 = X;
      hit.n++;
      hit.s0 += y0;
      hit.s1 += y1;
      hit.l0 += (y0 - hit.l0) * 0.3;
      hit.l1 += (y1 - hit.l1) * 0.3;
      if (!axis) hit.mid.push(X, (y0 + y1) / 2, len);
      used.add(hit);
      next.push(hit);
    }
    for (const c of act)
      if (!used.has(c)) {
        if (X - c.X1 <= 2) next.push(c);
        else done.push(c);
      }
    act = next;
  }
  done.push(...act);
  const fit = (c: Chain, a: number, b: number): Piece[] => {
    // 逐列跟着走会拐弯（两段墙在折角处接着）：先按折点拆开，再各自回归
    const q = c.mid,
      n = b - a;
    if (n < 3) return [];
    const X0 = q[a * 3],
      X1 = q[(b - 1) * 3],
      m0 = q[a * 3 + 1],
      m1 = q[(b - 1) * 3 + 1];
    let far = 0,
      at = a;
    for (let i = a; i < b; i++) {
      const d = Math.abs(q[i * 3 + 1] - m0 - ((m1 - m0) * (q[i * 3] - X0)) / (X1 - X0 || 1));
      if (d > far) {
        far = d;
        at = i;
      }
    }
    let sx = 0,
      sy = 0,
      sxx = 0,
      sxy = 0,
      st = 0;
    for (let i = a; i < b; i++) {
      const X = q[i * 3],
        Y = q[i * 3 + 1];
      sx += X;
      sy += Y;
      sxx += X * X;
      sxy += X * Y;
      st += q[i * 3 + 2];
    }
    const t = st / n;
    if (far > Math.max(2.2, t * 0.2) && at > a + 1 && at < b - 2) return [...fit(c, a, at), ...fit(c, at, b)];
    const k = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1),
      z = (sy - k * sx) / n,
      c0 = k * X0 + z,
      c1 = k * X1 + z,
      mid = (c0 + c1) / 2;
    return [{ X0, X1, y0: mid - (t - 1) / 2, y1: mid + (t - 1) / 2, c0, c1 }];
  };
  let ps: Piece[] = done
    .filter((c) => c.X1 - c.X0 >= 2)
    .flatMap((c) => {
      if (!axis) return fit(c, 0, c.mid.length / 3);
      const y0 = c.s0 / c.n,
        y1 = c.s1 / c.n;
      return [{ X0: c.X0, X1: c.X1, y0, y1, c0: (y0 + y1) / 2, c1: (y0 + y1) / 2 }];
    });
  // 被横穿过来的墙 / 柱打断的同一条带接起来：中间整条都是墨
  const solid = (X: number, c: number, t: number): boolean => {
    if (X < 0 || X >= W) return false;
    for (const k of [-0.3, 0, 0.3]) {
      const Y = Math.round(c + k * t);
      if (Y < 0 || Y >= H || !m[Y * W + X]) return false;
    }
    return true;
  };
  const slope = (p: Piece): number => (p.X1 > p.X0 ? (p.c1 - p.c0) / (p.X1 - p.X0) : 0);
  ps.sort((a, b) => a.X0 - b.X0);
  const out: Piece[] = [];
  for (const p of ps) {
    const t = p.y1 - p.y0 + 1,
      tol = Math.max(1.6, t * 0.09);
    let q: Piece | null = null;
    for (let i = out.length - 1; i >= 0; i--) {
      const o = out[i];
      if (
        o.X1 >= p.X0 ||
        Math.abs(o.y1 - o.y0 - (p.y1 - p.y0)) > 2 * tol ||
        Math.abs(o.c1 - p.c0) > tol * (axis ? 1 : 1.6)
      )
        continue;
      if (!axis && Math.abs(slope(o) - slope(p)) > 0.03 + 3 / Math.min(o.X1 - o.X0, p.X1 - p.X0)) continue; // 拐了弯的是两段墙
      let bad = 0;
      for (let X = Math.ceil(o.X1) + 1; X < p.X0; X++)
        if (!solid(X, o.c1 + ((p.c0 - o.c1) * (X - o.X1)) / (p.X0 - o.X1), t)) bad++;
      if (bad <= 1) {
        q = o;
        break;
      }
    }
    if (!q) {
      out.push(p);
      continue;
    }
    const la = q.X1 - q.X0 + 1,
      lb = p.X1 - p.X0 + 1;
    q.y0 = (q.y0 * la + p.y0 * lb) / (la + lb);
    q.y1 = (q.y1 * la + p.y1 * lb) / (la + lb);
    if (axis) q.c0 = q.c1 = (q.y0 + q.y1) / 2;
    else q.c1 = p.c1;
    q.X1 = p.X1;
  }
  ps = out;
  // 两头伸进相接的墨里（到那面墙的外皮），后面接角要用
  for (const p of ps) {
    const t = p.y1 - p.y0 + 1;
    const k = slope(p);
    for (let n = 0; n < tMax * 1.2 && solid(p.X0 - 1, p.c0 - k, t); n++) {
      p.X0--;
      p.c0 -= k;
    }
    for (let n = 0; n < tMax * 1.2 && solid(p.X1 + 1, p.c1 + k, t); n++) {
      p.X1++;
      p.c1 += k;
    }
  }
  return ps;
}

const pieceT = (p: Piece): number => p.y1 - p.y0 + 1;
function toWall(f: Frame, p: Piece): W0 {
  const at = (X: number, Y: number): [number, number] => {
    const fx = X + f.ox,
      fy = Y + f.oy;
    return [fx * f.ux - fy * f.uy + 0.5, fx * f.uy + fy * f.ux + 0.5];
  };
  const a = at(p.X0 - 0.5, p.c0),
    b = at(p.X1 + 0.5, p.c1);
  return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], t: pieceT(p), a: f.a, fixed: [false, false] };
}
const lenOf = (s: PlanWall): number => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

/** 沿墙矩形里的像素 */
function eachPx(s: PlanWall, w: number, h: number, fn: (i: number) => void): void {
  const L = lenOf(s) || 1,
    ux = (s.x2 - s.x1) / L,
    uy = (s.y2 - s.y1) / L,
    r = s.t / 2;
  const ex = Math.abs(uy) * r + 1,
    ey = Math.abs(ux) * r + 1;
  const xa = Math.max(0, Math.floor(Math.min(s.x1, s.x2) - ex)),
    xb = Math.min(w - 1, Math.ceil(Math.max(s.x1, s.x2) + ex));
  const ya = Math.max(0, Math.floor(Math.min(s.y1, s.y2) - ey)),
    yb = Math.min(h - 1, Math.ceil(Math.max(s.y1, s.y2) + ey));
  for (let y = ya; y <= yb; y++)
    for (let x = xa; x <= xb; x++) {
      const dx = x + 0.5 - s.x1,
        dy = y + 0.5 - s.y1,
        u = dx * ux + dy * uy,
        v = -dx * uy + dy * ux;
      if (u >= 0 && u <= L && Math.abs(v) <= r) fn(y * w + x);
    }
}

function segDist(a: PlanWall, b: PlanWall): number {
  const pd = (px: number, py: number, s: PlanWall): number => {
    const dx = s.x2 - s.x1,
      dy = s.y2 - s.y1,
      q = Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - s.x1 - dx * q, py - s.y1 - dy * q);
  };
  const o = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (
    o(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) * o(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) < 0 &&
    o(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) * o(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) < 0
  )
    return 0;
  return Math.min(pd(a.x1, a.y1, b), pd(a.x2, a.y2, b), pd(b.x1, b.y1, a), pd(b.x2, b.y2, a));
}

/* ---------- 公开入口 ---------- */

export function tracePlan(gray0: ArrayLike<number>, w0: number, h0: number): PlanTrace {
  const fail = (reason: 'none' | 'few'): PlanTrace => ({
    ok: false,
    reason,
    walls: [],
    openings: [],
    columns: [],
    wallPx: 0,
  });
  if (!(w0 > 16 && h0 > 16)) return fail('none');
  // 小图先放大一倍：墙只有三四个像素厚时，差一个像素就是 25%
  const up = Math.max(w0, h0) < 1000,
    w = up ? w0 * 2 : w0,
    h = up ? h0 * 2 : h0,
    k = up ? 2 : 1;
  const src = up ? upscale2(gray0, w0, h0) : gray0,
    n = w * h,
    dim = Math.max(w, h);

  // 1 墨层
  const hist = new Float64Array(256);
  for (let i = 0; i < n; i++) hist[src[i] | 0]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  const flip = sum / n < 110; // 深底浅线
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) g[i] = flip ? 255 - src[i] : src[i];
  if (flip) hist.reverse();
  let bg = 255;
  for (let i = 128; i < 256; i++) if (hist[i] >= hist[bg]) bg = i;
  const ink = new Uint8Array(n);
  let th: Uint16Array = new Uint16Array(0);
  const setInk = (thr: number) => {
    for (let i = 0; i < n; i++) ink[i] = g[i] < thr ? 1 : 0;
    th = thickness(ink, w, h);
  };
  setInk(bg * 0.55);
  {
    // 墙的颜色：粗墨芯（厚 ≥ 5）里最深的那一片
    const hg = new Float64Array(256);
    let tot = 0;
    for (let i = 0; i < n; i++)
      if (th[i] >= 5) {
        hg[g[i]]++;
        tot++;
      }
    if (tot < dim * 2) return fail('none');
    let c = 0,
      v = 0;
    while (v < 255 && (c += hg[v]) < tot * 0.35) v++;
    setInk(Math.min(bg * 0.72, v + (bg - v) * 0.5));
  }

  // 2 墙厚
  let f0 = frameOf(ink, w, h, 0),
    f90 = frameOf(ink, w, h, 90);
  const own = new Uint8Array(n); // 谁认领了：方向编号 + 1
  const sample = (fs: Frame[]) =>
    fs
      .flatMap((f) => bandsIn(f, 3, dim * 0.06))
      .map((p) => ({ t: pieceT(p), L: p.X1 - p.X0 + 1 }))
      .filter((p) => p.L >= 4 * p.t && p.L >= dim * 0.025)
      .sort((a, b) => a.t - b.t);
  let main: number[] = [];
  let probe = sample([f0, f90]);
  if (!probe.length) {
    // 整栋房子斜着画：拿边缘最多的那个方向（和它的垂直方向）来量
    const { hb } = edgeAngles(3);
    let b = 0;
    for (let i = 1; i < 180; i++) if (hb[i] > hb[b]) b = i;
    main = [b, (b + 90) % 180];
    probe = sample(main.map((a) => frameOf(ink, w, h, a)));
  }
  if (!probe.length) return fail('none');
  const area = probe.reduce((s, p) => s + p.t * p.L, 0),
    totL = probe.reduce((s, p) => s + p.L, 0);
  let mi = 0;
  for (let acc = 0; mi < probe.length - 1 && (acc += probe[mi].t * probe[mi].L) < area / 2;) mi++;
  let lo = mi,
    hi = mi;
  // 内墙可以比外墙薄好几倍；再往下是细线和字的笔画
  const thin = Math.max(4, probe[mi].t * 0.12);
  const sumL = (a: number, b: number): number => {
    let q = 0;
    for (let i = a; i < b; i++) q += probe[i].L;
    return q;
  };
  for (;;) {
    while (lo > 0 && probe[lo - 1].t >= thin && probe[lo].t / probe[lo - 1].t < 1.4) lo--;
    if (!lo || probe[lo - 1].t < thin) break;
    let q = lo - 1;
    while (q > 0 && probe[q - 1].t >= thin && probe[q].t / probe[q - 1].t < 1.4) q--;
    if (sumL(q, lo) < 0.15 * sumL(lo, hi + 1)) break; // 只有零星几段 = 字的笔画
    lo = q;
  }
  while (hi < probe.length - 1 && probe[hi + 1].t / probe[hi].t < 1.7) hi++;
  const tMax = probe[hi].t * 1.35;
  const wallProbe = probe.slice(lo, hi + 1);
  const quota = sumL(lo, hi + 1) * 0.18;
  let tInt = probe[lo].t;
  for (let i = 0, acc = 0; i < wallProbe.length; i++) {
    acc += wallProbe[i].L;
    tInt = wallProbe[i].t;
    if (acc >= quota) break;
  }
  const tMin = Math.max(3, probe[lo].t * 0.75, tInt * 0.6);
  if (totL < dim * 0.3) return fail('few');

  // 字、图例、黑底白字：笔画比墙细的小块丢掉；大黑块里的小白洞填上（填实就不再像一条条墙）
  const block = new Uint8Array(n); // 孤立的大黑块（电梯井、标志）：只填它们里面的洞，门框的小方格不能填
  for (const v of [1, 0]) {
    const seen = new Uint8Array(n),
      st: number[] = [],
      comp: number[] = [];
    let dirty = false;
    for (let i0 = 0; i0 < n; i0++) {
      if (seen[i0] || ink[i0] !== v) continue;
      let xa = w,
        ya = h,
        xb = 0,
        yb = 0;
      comp.length = 0;
      st.push(i0);
      seen[i0] = 1;
      while (st.length) {
        const i = st.pop()!,
          x = i % w,
          y = (i / w) | 0;
        comp.push(i);
        if (x < xa) xa = x;
        if (x > xb) xb = x;
        if (y < ya) ya = y;
        if (y > yb) yb = y;
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < n && !seen[j] && ink[j] === v) {
            seen[j] = 1;
            st.push(j);
          }
      }
      const B = Math.max(xb - xa, yb - ya) + 1;
      if (v) {
        if (B < 12 * tInt && med(comp.map((i) => th[i])) < 0.8 * tInt) {
          for (const i of comp) ink[i] = 0;
          dirty = true;
        } else if (B < 30 * tInt && comp.length > (xb - xa + 1) * (yb - ya + 1) * 0.5)
          for (const i of comp) block[i] = 1;
      } else if (B < 3.5 * tInt && i0 > 0 && block[i0 - 1]) {
        for (const i of comp) ink[i] = 1;
        dirty = true;
      }
    }
    if (dirty) th = thickness(ink, w, h);
    if (!v) {
      f0 = frameOf(ink, w, h, 0);
      f90 = frameOf(ink, w, h, 90);
    }
  }

  // 3 墙带
  let walls: W0[] = [];
  const angles: number[] = [];
  const addFrame = (f: Frame, minRatio: number) => {
    const ai = angles.push(f.a);
    const ps = bandsIn(f, tMin, tMax).sort((a, b) => b.X1 - b.X0 - (a.X1 - a.X0));
    const ok: Piece[] = [];
    for (const p of ps) {
      const t = pieceT(p),
        L = p.X1 - p.X0 + 1;
      const kin =
        f.a % 90 === 0 &&
        L >= 0.35 * t &&
        ok.some(
          (q) =>
            Math.abs(q.y0 - p.y0) <= Math.max(1.5, t * 0.1) &&
            Math.abs(q.y1 - p.y1) <= Math.max(1.5, t * 0.1) &&
            Math.min(Math.abs(q.X0 - p.X1), Math.abs(p.X0 - q.X1)) < 45 * tInt
        );
      if (L < minRatio * t && !kin) continue;
      const s = toWall(f, p);
      let all = 0,
        mine = 0;
      eachPx(s, w, h, (i) => {
        all++;
        const o = own[i];
        if (ink[i] && (!o || (f.a % 90 === 0 && o !== ai))) mine++;
      });
      if (mine < all * 0.7) continue;
      eachPx(s, w, h, (i) => {
        own[i] = ai;
      });
      ok.push(p);
      walls.push(s);
    }
  };
  for (const a of main) addFrame(frameOf(ink, w, h, a), 1.8); // 斜着画的房子先认斜的，免得被横竖两遍切成碎块
  addFrame(f0, 1.6);
  addFrame(f90, 1.6);

  // 斜墙：没被认领的粗墨，看边缘朝哪个方向
  const { hb, hbT } = edgeAngles(tMin * 0.9);
  if (hbT > dim * 0.05) {
    const sm = Array.from(hb, (_, i) => hb[(i + 179) % 180] + 2 * hb[i] + hb[(i + 1) % 180]);
    for (let round = 0; round < 8; round++) {
      let b = -1;
      for (let i = 0; i < 180; i++) {
        const off = Math.min(i % 90, 90 - (i % 90));
        if (off >= 3 && (b < 0 || sm[i] > sm[b])) b = i;
      }
      if (b < 0 || sm[b] < Math.max(40, dim * 0.06)) break;
      addFrame(frameOf(ink, w, h, b), 1.8);
      for (let d = -4; d <= 4; d++) sm[(b + d + 180) % 180] = 0;
    }
  }
  if (!walls.length) return fail('none');

  // 只留房子：连在一起（隔着洞口也算）总长最大的那一群，标志 / 图例 / 大字丢掉
  {
    const gap = Math.min(34 * tInt, dim * 0.2),
      grp = walls.map((_, i) => i);
    const find = (i: number): number => (grp[i] === i ? i : (grp[i] = find(grp[i])));
    for (let i = 0; i < walls.length; i++)
      for (let j = i + 1; j < walls.length; j++) {
        if (find(i) === find(j)) continue;
        const d = segDist(walls[i], walls[j]);
        const near =
          d <= tMax ||
          (d <= gap && (collinear(walls[i], walls[j]) || Math.min(lenOf(walls[i]), lenOf(walls[j])) > 6 * tInt));
        if (near) grp[find(i)] = find(j);
      }
    const tot = new Map<number, number>();
    walls.forEach((s, i) => tot.set(find(i), (tot.get(find(i)) || 0) + lenOf(s)));
    let best = -1;
    for (const [r, L] of tot) if (best < 0 || L > tot.get(best)!) best = r;
    const core = walls.filter((_, i) => find(i) === best);
    const bx = [
      Math.min(...core.map((s) => Math.min(s.x1, s.x2))),
      Math.min(...core.map((s) => Math.min(s.y1, s.y2))),
      Math.max(...core.map((s) => Math.max(s.x1, s.x2))),
      Math.max(...core.map((s) => Math.max(s.y1, s.y2))),
    ];
    walls = walls.filter((s, i) => {
      if (find(i) === best) return true;
      const mx = (s.x1 + s.x2) / 2,
        my = (s.y1 + s.y2) / 2;
      return (
        mx > bx[0] - tMax &&
        my > bx[1] - tMax &&
        mx < bx[2] + tMax &&
        my < bx[3] + tMax &&
        lenOf(s) > Math.max(4 * s.t, 8 * tInt)
      );
    });
  }
  if (walls.length < 4 || walls.reduce((s, q) => s + lenOf(q), 0) < dim * 0.5) return fail('few');

  // 4 对齐：横平竖直的墙，中线只差一两个像素的归到同一条线
  for (const a of [0, 90]) {
    const key = a ? ('x' as const) : ('y' as const);
    const ws = walls.filter((s) => s.a === a).sort((p, q) => p[`${key}1`] - q[`${key}1`]);
    for (let i = 0; i < ws.length;) {
      let j = i + 1;
      while (
        j < ws.length &&
        ws[j][`${key}1`] - ws[i][`${key}1`] <= Math.max(1.6, tInt * 0.16) &&
        Math.abs(ws[j].t - ws[i].t) <= Math.max(2.5, ws[i].t * 0.25)
      )
        j++;
      let s = 0,
        L = 0;
      for (let q = i; q < j; q++) {
        s += ws[q][`${key}1`] * lenOf(ws[q]);
        L += lenOf(ws[q]);
      }
      for (let q = i; q < j; q++) ws[q][`${key}1`] = ws[q][`${key}2`] = s / L;
      i = j;
    }
  }
  // 厚度：差不多厚的墙给同一个值（抗锯齿差一个像素会让同一种墙出现好几种厚度）
  {
    const ws = walls.slice().sort((p, q) => p.t - q.t);
    for (let i = 0; i < ws.length;) {
      let j = i + 1;
      while (j < ws.length && ws[j].t - ws[i].t <= Math.max(1.6, ws[i].t * 0.14)) j++;
      const m = med(ws.slice(i, j).map((s) => s.t));
      for (let q = i; q < j; q++) ws[q].t = m;
      i = j;
    }
  }
  snapEnds(walls);

  // 5 洞口
  const raw: PlanOpening[] = [];
  const stubs: W0[] = [];
  const big = new Uint8Array(n); // 粗墨（细线不算撞上）
  for (let i = 0; i < n; i++) big[i] = ink[i] && th[i] >= tMin * 0.7 ? 1 : 0;
  const px = (x: number, y: number): number => {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    return xi < 0 || yi < 0 || xi >= w || yi >= h ? -1 : yi * w + xi;
  };
  const maxGap = 48 * tInt;
  // 窗与窗之间的小墙垛太短、成不了墙带：当成候选，真接着窗 / 门才算数
  const seeds: W0[] = [];
  blobs(0, (xa, ya, xb, yb) => {
    const W = xb - xa,
      H = yb - ya;
    if (Math.max(W, H) > 4 * tMax) return;
    if (touches(xa, ya, xb, yb, 2)) return; // 贴着墙的是墙垛 / 柱，不是窗间墙
    const X = (xa + xb) / 2,
      Y = (ya + yb) / 2;
    if (H >= tMin && H <= tMax) seeds.push({ x1: xa, y1: Y, x2: xb, y2: Y, t: H, a: 0, fixed: [false, false] });
    if (W >= tMin && W <= tMax) seeds.push({ x1: X, y1: ya, x2: X, y2: yb, t: W, a: 90, fixed: [false, false] });
  });
  const seedSet = new Set(seeds);
  for (const s of [...walls.slice().sort((p, q) => p.t - q.t), ...seeds])
    for (const e of [0, 1] as const) {
      if (s.fixed[e]) continue;
      const L = lenOf(s),
        sg = e ? 1 : -1,
        X = e ? s.x2 : s.x1,
        Y = e ? s.y2 : s.y1;
      let ux = (sg * (s.x2 - s.x1)) / L,
        uy = (sg * (s.y2 - s.y1)) / L;
      // 前面紧挨着还是墨（接着一段更薄 / 更厚、只有一侧对齐的墙）→ 没断
      const ahead = (z: number): number => {
        let on = 0;
        for (let q = -5; q <= 5; q++) {
          const i = px(X + ux * z - uy * q * 0.09 * s.t, Y + uy * z + ux * q * 0.09 * s.t);
          if (i >= 0 && big[i]) on++;
        }
        return on;
      };
      if (ahead(3) >= 3 && ahead(tInt) >= 3) continue;
      let d = 1,
        hit = false;
      // 斜墙 / 折线外墙：两段之间差几度，照着对面那个断头瞄
      if (s.a % 90) {
        let bd = maxGap;
        const u0 = ux,
          v0 = uy;
        for (const q of walls)
          for (const z of [0, 1] as const) {
            if (q === s || q.fixed[z]) continue;
            const px1 = (z ? q.x2 : q.x1) - X,
              py1 = (z ? q.y2 : q.y1) - Y,
              D = px1 * u0 + py1 * v0,
              M = lenOf(q);
            if (D < tInt * 1.5 || D >= bd || Math.abs(px1 * v0 - py1 * u0) > Math.max(3, 0.1 * D)) continue;
            if (Math.abs(u0 * (q.y2 - q.y1) - v0 * (q.x2 - q.x1)) / M > 0.26) continue;
            bd = D;
            const H = Math.hypot(px1, py1);
            ux = px1 / H;
            uy = py1 / H;
          }
      }
      for (; d <= maxGap; d++) {
        let c = 0;
        for (const q of [-0.3, 0, 0.3]) {
          const i = px(X + ux * d - uy * q * s.t, Y + uy * d + ux * q * s.t);
          if (i >= 0 && big[i]) c++;
        }
        if (c >= 2) {
          hit = true;
          break;
        }
      }
      if (!hit || d < tInt * 1.2) continue;
      d -= 0.5;
      const mate = walls.find(
        (q) =>
          q !== s &&
          (s.a % 90 || collinear(s, q)) &&
          Math.min(Math.hypot(q.x1 - X - ux * d, q.y1 - Y - uy * d), Math.hypot(q.x2 - X - ux * d, q.y2 - Y - uy * d)) <
            Math.max(3, tInt * 0.5)
      );
      const B: [number, number] = [X + ux * d, Y + uy * d];
      const found = classify(X, Y, ux, uy, d, s.t, !!mate).filter((q) => !raw.some((o) => overlap(o, q)));
      if (!found.length || (seedSet.has(s) && !found.some((q) => q.kind === 'window'))) continue;
      if (seedSet.delete(s)) walls.push(s);
      raw.push(...found);
      if (mate) {
        const me = Math.hypot(mate.x1 - B[0], mate.y1 - B[1]) < Math.hypot(mate.x2 - B[0], mate.y2 - B[1]) ? 0 : 1;
        mate.fixed[me] = true;
      } else {
        // 撞上的墨到最近一面墙的中线之间补一小截（门垛）
        let m = 0;
        while (m < tMax * 1.5) {
          const i = px(B[0] + ux * (m + 1), B[1] + uy * (m + 1));
          if (i < 0 || !big[i]) break;
          m++;
        }
        const onWall = walls.some(
          (q) => q !== s && segDist({ x1: B[0], y1: B[1], x2: B[0], y2: B[1], t: 0 }, q) <= q.t / 2 + 2
        );
        if (!onWall && m > 1)
          stubs.push({
            x1: B[0],
            y1: B[1],
            x2: B[0] + ux * m,
            y2: B[1] + uy * m,
            t: s.t,
            a: s.a,
            fixed: [true, false],
          });
      }
      s.fixed[e] = true;
    }
  walls.push(...stubs);
  snapEnds(walls);

  // 同一个开门弧被里外两道平行的墙各认了一次（凹进去的入户门）：留墙薄的那道
  for (let i = raw.length - 1; i >= 0; i--) {
    const o = raw[i];
    if (o.kind !== 'door') continue;
    const dup = raw.some(
      (q, j) =>
        j !== i && q.kind === 'door' && (q.t < o.t || (q.t === o.t && j < i)) && overlap({ ...q, t: 9 * tInt }, o)
    );
    if (dup) raw.splice(i, 1);
  }

  // 窗的两侧都在屋里 = 关着的门（储藏间 / 设备间常这么画），不是窗
  {
    const m = 4,
      q = Math.max(1, Math.floor(tMin / 2)),
      W = Math.ceil(w / q) + 2 * m,
      H = Math.ceil(h / q) + 2 * m,
      wall = new Uint8Array(W * H),
      outdoor = new Uint8Array(W * H);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (big[y * w + x]) wall[(((y / q) | 0) + m) * W + ((x / q) | 0) + m] = 1;
    for (const o of raw)
      eachPx({ ...o, t: Math.max(o.t, 3 * q) }, w, h, (i) => {
        wall[((((i / w) | 0) / q + m) | 0) * W + (((i % w) / q + m) | 0)] = 1;
      });
    const st = [0];
    outdoor[0] = 1;
    while (st.length) {
      const i = st.pop()!,
        x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W])
        if (j >= 0 && j < W * H && !outdoor[j] && !wall[j]) {
          outdoor[j] = 1;
          st.push(j);
        }
    }
    const isOut = (x: number, y: number): boolean => {
      const X = ((x / q) | 0) + m,
        Y = ((y / q) | 0) + m;
      return X < 0 || Y < 0 || X >= W || Y >= H || !!outdoor[Y * W + X];
    };
    for (const o of raw) {
      const L = lenOf(o);
      if (o.kind !== 'window' || L > 26 * tInt) continue;
      const nx = -(o.y2 - o.y1) / L,
        ny = (o.x2 - o.x1) / L,
        d = o.t / 2 + 3 * q + 2,
        X = (o.x1 + o.x2) / 2,
        Y = (o.y1 + o.y2) / 2;
      if (isOut(X + nx * d, Y + ny * d) || isOut(X - nx * d, Y - ny * d)) continue;
      o.kind = 'door';
      o.hinge = 0;
      o.side = 1;
    }
  }

  // 6 柱：剩下的大块墨（挨着墙的）
  const columns: [number, number][][] = [];
  {
    blobs(1, (xa, ya, xb, yb, _c, px0) => {
      // L 形 / 凹形的墙角柱拆成几个矩形：每次取剩下的最大矩形
      const W = xb - xa,
        H = yb - ya;
      if (Math.max(W, H) > tMax * 8 || !touches(xa, ya, xb, yb, 4)) return;
      if (px0.length < W * H * 0.4) return; // 细长的斜块：拆成矩形只会是一串台阶
      const m = new Uint8Array(W * H);
      for (const i of px0) m[(((i / w) | 0) - ya) * W + (i % w) - xa] = 1;
      for (let round = 0; round < 5; round++) {
        const up1 = new Int32Array(W);
        let A = 0,
          bx = [0, 0, 0, 0];
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) up1[x] = m[y * W + x] ? up1[x] + 1 : 0;
          const st: number[] = [];
          for (let x = 0; x <= W; x++) {
            const hh = x < W ? up1[x] : 0;
            while (st.length && up1[st[st.length - 1]] >= hh) {
              const q = up1[st.pop()!],
                l = st.length ? st[st.length - 1] + 1 : 0;
              if (q * (x - l) > A) {
                A = q * (x - l);
                bx = [l, y - q + 1, x, y + 1];
              }
            }
            st.push(x);
          }
        }
        const [x0, y0, x1, y1] = bx;
        if (Math.min(x1 - x0, y1 - y0) < tInt * 0.8 || A < tInt * tInt * 1.5) break;
        columns.push([
          [xa + x0, ya + y0],
          [xa + x1, ya + y0],
          [xa + x1, ya + y1],
          [xa + x0, ya + y1],
        ]);
        for (let y = y0; y < y1; y++) m.fill(0, y * W + x0, y * W + x1);
      }
    });
  }

  const r = (v: number) => Math.round((v / k) * 100) / 100;
  const out = (s: PlanWall) => ({ x1: r(s.x1), y1: r(s.y1), x2: r(s.x2), y2: r(s.y2), t: r(s.t) });
  return {
    ok: true,
    walls: walls.filter((s) => lenOf(s) > 1).map(out),
    openings: raw.map((o) => ({
      ...out(o),
      kind: o.kind,
      ...(o.kind === 'door' ? { hinge: o.hinge, side: o.side } : {}),
      ...(o.double ? { double: true } : {}),
    })),
    columns: columns.map((c) => c.map(([x, y]) => [r(x), r(y)] as [number, number])),
    wallPx: r(tInt),
  };

  /* ---- 内部 ---- */

  function collinear(a: PlanWall, b: PlanWall): boolean {
    const L = lenOf(a) || 1,
      ux = (a.x2 - a.x1) / L,
      uy = (a.y2 - a.y1) / L,
      M = lenOf(b) || 1;
    if (Math.abs(ux * (b.y2 - b.y1) - uy * (b.x2 - b.x1)) / M > 0.035) return false;
    const off = Math.abs((b.x1 + b.x2 - a.x1 - a.x2) * -uy + (b.y1 + b.y2 - a.y1 - a.y2) * ux) / 2;
    return off <= Math.max(2.5, Math.min(a.t, b.t) * 0.3);
  }

  function touches(xa: number, ya: number, xb: number, yb: number, tol: number): boolean {
    const box = [
      [xa, ya, xb, ya],
      [xb, ya, xb, yb],
      [xa, yb, xb, yb],
      [xa, ya, xa, yb],
    ];
    return walls.some((s) => box.some(([x1, y1, x2, y2]) => segDist({ x1, y1, x2, y2, t: 0 }, s) <= s.t / 2 + tol));
  }

  /** 墙带以外剩下的大块墨，逐块给出外框（grow = 墙外再让开几个像素） */
  function blobs(
    grow: number,
    fn: (xa: number, ya: number, xb: number, yb: number, c: number, px0: number[]) => void
  ): void {
    const left = new Uint8Array(n);
    for (let i = 0; i < n; i++) left[i] = ink[i] && th[i] >= tMin ? 1 : 0;
    for (const s of walls) eachPx({ ...s, t: s.t + grow }, w, h, (i) => (left[i] = 0));
    const lt = thickness(left, w, h),
      seen = new Uint8Array(n);
    for (let i0 = 0; i0 < n; i0++) {
      if (!left[i0] || seen[i0] || lt[i0] < tMin) continue;
      let xa = w,
        ya = h,
        xb = 0,
        yb = 0,
        c = 0;
      const st = [i0],
        all: number[] = [];
      seen[i0] = 1;
      while (st.length) {
        const i = st.pop()!,
          x = i % w,
          y = (i / w) | 0;
        c++;
        all.push(i);
        if (x < xa) xa = x;
        if (x > xb) xb = x;
        if (y < ya) ya = y;
        if (y > yb) yb = y;
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < n && left[j] && !seen[j] && lt[j] >= tMin) {
            seen[j] = 1;
            st.push(j);
          }
      }
      fn(xa, ya, xb + 1, yb + 1, c, all);
    }
  }

  /** 同一个洞口从两头各找到一次（两头的墙可以一厚一薄） */
  function overlap(a: PlanWall, b: PlanWall): boolean {
    const L = lenOf(a) || 1,
      ux = (a.x2 - a.x1) / L,
      uy = (a.y2 - a.y1) / L;
    const u = [(b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy, (b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy];
    const v = ((b.x1 + b.x2) / 2 - a.x1) * -uy + ((b.y1 + b.y2) / 2 - a.y1) * ux;
    return (
      Math.abs(v) < (a.t + b.t) / 2 + 2 &&
      Math.min(L, Math.max(...u)) - Math.max(0, Math.min(...u)) > 0.5 * Math.min(L, lenOf(b))
    );
  }

  /** 没被认领的粗墨，边缘朝哪个方向（1° 一格） */
  function edgeAngles(minT: number): { hb: Float64Array; hbT: number } {
    const hb = new Float64Array(180);
    let hbT = 0;
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (!ink[i] || own[i] || th[i] < minT) continue;
        if (ink[i - 1] && ink[i + 1] && ink[i - w] && ink[i + w]) continue;
        let gx = 0,
          gy = 0;
        for (let d = -2; d <= 2; d++)
          for (let e = 1; e <= 2; e++) {
            gx += g[i + d * w + e] - g[i + d * w - e];
            gy += g[i + e * w + d] - g[i - e * w + d];
          }
        if (Math.hypot(gx, gy) < 60) continue;
        hb[((Math.round(Math.atan2(gy, gx) / DEG) + 90 + 360) % 180) | 0]++;
        hbT++;
      }
    return { hb, hbT };
  }

  /** 端点接到不平行的邻墙中线上 */
  function snapEnds(ws: W0[]): void {
    for (const s of ws)
      for (const e of [0, 1] as const) {
        const L = lenOf(s);
        if (L < 1e-6) continue;
        const ux = (s.x2 - s.x1) / L,
          uy = (s.y2 - s.y1) / L;
        const X = e ? s.x2 : s.x1,
          Y = e ? s.y2 : s.y1;
        let bd = Infinity,
          P: [number, number] | null = null;
        for (const o of ws) {
          if (o === s) continue;
          const M = lenOf(o);
          if (M < 1e-6) continue;
          const vx = (o.x2 - o.x1) / M,
            vy = (o.y2 - o.y1) / M,
            den = ux * vy - uy * vx;
          if (Math.abs(den) < 0.2) continue;
          const q = ((o.x1 - X) * vy - (o.y1 - Y) * vx) / den,
            v = ((o.x1 - X) * uy - (o.y1 - Y) * ux) / den;
          const reach = (o.t / 2 + (s.t / 2) * Math.sqrt(1 - den * den)) / Math.abs(den) + Math.max(2.5, tInt * 0.25);
          if (Math.abs(q) > reach || v < -reach - s.t / 2 || v > M + reach + s.t / 2) continue;
          if (e ? L + q < L * 0.3 : L - q < L * 0.3) continue;
          if (Math.abs(q) < bd) {
            bd = Math.abs(q);
            P = [X + ux * q, Y + uy * q];
          }
        }
        if (P) {
          s.fixed[e] = true;
          if (e) [s.x2, s.y2] = P;
          else [s.x1, s.y1] = P;
        }
      }
  }

  /** 比周围暗多少（细灰线也认；同一条线上取平均之前先逐点算） */
  function dark(x: number, y: number, nx: number, ny: number): number {
    const i = px(x, y);
    if (i < 0) return 0;
    const a = px(x + nx * 3, y + ny * 3),
      b = px(x - nx * 3, y - ny * 3);
    return Math.max(a < 0 ? 0 : g[a], b < 0 ? 0 : g[b]) - g[i];
  }

  function classify(X: number, Y: number, ux: number, uy: number, G: number, t: number, mate: boolean): PlanOpening[] {
    const nx = -uy,
      ny = ux,
      N = Math.floor(G);
    // 窗：墙厚范围里的通长平行线
    const scan = (tilt: number) => {
      const R = Math.ceil(t * 0.75 + 2),
        lines: { v: number; a: number; b: number }[] = [];
      for (let v = -R; v <= R; v++) {
        let s = -1,
          miss = 0,
          ba = 0,
          bb = -1;
        for (let d = 0; d <= N + 1; d++) {
          const on =
            d <= N && dark(X + ux * d + nx * (v + (tilt * d) / N), Y + uy * d + ny * (v + (tilt * d) / N), nx, ny) > 9;
          if (on) {
            if (s < 0) s = d;
            miss = 0;
          } else if (s >= 0 && (++miss > Math.max(3, tInt * 0.5) || d > N)) {
            const e = d - miss;
            if (e - s > bb - ba) {
              ba = s;
              bb = e;
            }
            s = -1;
            miss = 0;
          }
        }
        if (bb - ba >= Math.max(3.5 * tInt, N * 0.3)) lines.push({ v, a: ba, b: bb });
      }
      const uniq: typeof lines = [];
      for (const q of lines) {
        const p = uniq[uniq.length - 1];
        if (p && q.v - p.v <= 2) {
          if (q.b - q.a > p.b - p.a) uniq[uniq.length - 1] = q;
          else p.v = q.v;
        } else uniq.push({ ...q });
      }
      return uniq;
    };
    let uniq = scan(0);
    // 斜着量的方向差一度，走一百像素就偏出一根线：左右各试几档
    if (Math.abs(ux * uy) > 1e-3)
      for (const z of [1, -1, 2, -2, 3, -3, 4, -4]) {
        const q = scan(z);
        if (q.length > uniq.length) uniq = q;
      }
    const out: PlanOpening[] = [];
    const mk = (a: number, b: number, kind: PlanOpening['kind'], more?: Partial<PlanOpening>): PlanOpening => ({
      x1: X + ux * a,
      y1: Y + uy * a,
      x2: X + ux * b,
      y2: Y + uy * b,
      t,
      kind,
      ...more,
    });
    let free: [number, number][] = [[0, G]];
    if (uniq.length >= 2) {
      // 两条以上同时在的那一段
      const ev = uniq.flatMap((q) => [
        [q.a, 1],
        [q.b, -1],
      ]);
      ev.sort((p, q) => p[0] - q[0] || q[1] - p[1]);
      let c = 0,
        s = 0,
        ba = 0,
        bb = 0;
      for (const [d, z] of ev) {
        if (c < 2 && c + z >= 2) s = d;
        if (c >= 2 && c + z < 2 && d - s > bb - ba) {
          ba = s;
          bb = d;
        }
        c += z;
      }
      if (bb - ba >= 3.5 * tInt) {
        if (ba < 3 * tInt) ba = 0;
        if (G - bb < 3 * tInt) bb = G;
        out.push(mk(ba, bb, 'window'));
        free = (
          [
            [0, ba],
            [bb, G],
          ] as [number, number][]
        ).filter((q) => q[1] - q[0] >= 3 * tInt);
      }
    }
    for (const [a, b] of free) {
      const D = b - a <= 26 * tInt && b - a >= 5 * tInt ? door(a, b) : null;
      if (D) out.push(mk(a, b, 'door', D));
      else if (out[0]?.kind === 'window') {
        // 窗两边剩下的一截没有门 → 整个洞口都是窗（推拉门的两扇错开画，平行线只盖住中间）
        if (a === 0) [out[0].x1, out[0].y1] = [X, Y];
        else [out[0].x2, out[0].y2] = [X + ux * G, Y + uy * G];
      } else if (mate && b - a <= 28 * tInt) out.push(mk(a, b, 'gap'));
    }
    return out;

    function door(a: number, b: number): Partial<PlanOpening> | null {
      const G1 = b - a;
      const arc = (hinge: 0 | 1, side: 1 | -1, rr: number): number => {
        let best = 0;
        const dir = hinge ? -1 : 1;
        for (const off of [-0.5, -0.25, 0, 0.25, 0.5])
          for (let r1 = rr * 0.84; r1 <= rr * 1.08; r1 += 1)
            for (const sh of [0, 0.06, -0.06]) {
              const cx = (hinge ? b : a) + dir * sh * rr;
              let hit = 0,
                tot = 0;
              const end = 42,
                st = Math.max(2, 90 / r1);
              for (let q = 6 + ((Math.abs(off) * t) / r1 / DEG) * 0.5; q <= end; q += st) {
                const c = Math.cos(q * DEG),
                  s1 = Math.sin(q * DEG);
                tot++;
                // 法向 = 半径方向
                const rx = ux * dir * c + nx * side * s1,
                  ry = uy * dir * c + ny * side * s1;
                const ox = X + ux * cx + nx * off * t * side,
                  oy = Y + uy * cx + ny * off * t * side;
                let on = false;
                for (let z = -1; z <= 1 && !on; z++) {
                  const qx = ox + rx * (r1 + z),
                    qy = oy + ry * (r1 + z),
                    i = px(qx, qy);
                  on = i >= 0 && !big[i] && dark(qx, qy, rx, ry) > 9;
                }
                if (on) hit++;
              }
              if (tot && hit / tot > best) best = hit / tot;
            }
        return best;
      };
      let top: { s: number; hinge: 0 | 1; side: 1 | -1; double?: boolean } | null = null;
      for (const side of [1, -1] as const) {
        const s0 = arc(0, side, G1),
          s1 = arc(1, side, G1);
        if (!top || s0 > top.s) top = { s: s0, hinge: 0, side };
        if (s1 > top.s) top = { s: s1, hinge: 1, side };
      }
      if (top && top.s < 0.8)
        for (const side of [1, -1] as const) {
          const s = Math.min(arc(0, side, G1 / 2), arc(1, side, G1 / 2));
          if (s > Math.max(0.8, top.s)) top = { s, hinge: 0, side, double: true };
        }
      if (!top || top.s < (out.length ? 0.92 : mate ? 0.72 : 0.84)) return null;
      return { hinge: top.hinge, side: top.side, ...(top.double ? { double: true } : {}) };
    }
  }
}
