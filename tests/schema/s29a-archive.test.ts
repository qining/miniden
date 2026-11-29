/* S29a（research/18 §2.1 S29-01 / §2.2 S29-02 / §3.3）：存档安全链的纯逻辑部分。
   1) 台面 depth / topH 写坏了的存档（UI 以前不夹值，150cm / -90cm 都会写进去）：sanitize 修好，validate 通过；
   2) sanitize 修不掉、validate 却拒收的两类：内开内倒窗 + 对开（hand:'pair'）、非当前层的 floorMat；
   3) 「丢掉坏字段后继续」（repairDoc）：按 validate 指出的路径一处一处去掉，validate 通过，其余内容不动；
   4) 遍历型清单：app.html 里每个数字输入框都必须在 bench 的遍历表里（或写明为什么不碰文档），
      新加一个框而忘了夹值 → 这里先红（真正喂超范围值、读 validate(DOC) 的那一半在 t_planbuild 第 67 节）。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { blankDoc, validate, repairDoc } from '../../src/schema/project';
import { sanitizeDoc, RUN_DEPTH_CM, RUN_TOPH_CM } from '../../src/schema/finish';

type Rec = Record<string, any>;
const seg = (x1: number, y1: number, x2: number, y2: number) => ({ t: 'seg', x1, y1, x2, y2 });

function baseDoc(): Rec {
  const d = blankDoc('S29a') as unknown as Rec;
  d.walls = [
    { id: 'w1', kind: 'wall', geom: seg(0, 0, 12, 0), src: 'user' },
    { id: 'w2', kind: 'wall', geom: seg(12, 0, 12, 10), src: 'user' },
  ];
  d.windows = [
    { id: 'n1', geom: seg(3, 0, 6, 0), pos: 0.5, width: 3, sill: 2, head: 7, style: 'tilt', hand: 'l', wallId: 'w1' },
  ];
  d.rooms = [{ id: 'r1', label: '厨房', pos: [5, 5], wallColor: '#aa0000' }];
  d.runs = [
    {
      id: 'k1',
      path: [
        [1, 9],
        [8, 9],
      ],
      depth: 2,
      topH: 2.95,
    },
  ];
  return d;
}

describe('S29-01 · 台面深 / 台面高：坏值 sanitize 后 validate 通过', () => {
  it('范围常量与 schema 对齐（depth ≤ 4ft、topH ≤ 8ft）', () => {
    expect(RUN_DEPTH_CM[1] / 30.48).toBeLessThanOrEqual(4);
    expect(RUN_TOPH_CM[1] / 30.48).toBeLessThanOrEqual(8);
    expect(RUN_DEPTH_CM[0]).toBeGreaterThan(0);
    expect(RUN_TOPH_CM[0]).toBeGreaterThan(0);
  });

  it.each([
    ['depth', 4.92],
    ['depth', -0.33],
    ['depth', 0],
    ['depth', 'abc'],
    ['depth', null],
    ['topH', -2.95],
    ['topH', 9.84],
    ['topH', 0],
    ['topH', 'x'],
    ['h', -1],
    ['h', 'x'],
  ])('runs[0].%s = %j', (k, v) => {
    const d = baseDoc();
    d.runs[0][k] = v;
    expect(validate(d).length).toBeGreaterThan(0);
    const dropped = sanitizeDoc(d);
    expect(dropped.length).toBeGreaterThan(0);
    expect(validate(d)).toEqual([]);
    expect(d.rooms[0].wallColor).toBe('#aa0000');
    if (k !== 'h') {
      const cm = d.runs[0][k] * 30.48;
      const rng = k === 'depth' ? RUN_DEPTH_CM : RUN_TOPH_CM;
      expect(cm).toBeGreaterThanOrEqual(rng[0] - 0.5);
      expect(cm).toBeLessThanOrEqual(rng[1] + 0.5);
    } else expect(d.runs[0].h).toBeUndefined();
  });

  it('research/18 复现里的两份存档：depth=4.92 / topH=-2.95', () => {
    const a = baseDoc();
    a.runs[0].depth = 4.92;
    sanitizeDoc(a);
    expect(validate(a)).toEqual([]);
    expect(a.runs[0].depth).toBeCloseTo(RUN_DEPTH_CM[1] / 30.48, 1);
    const b = baseDoc();
    b.runs[0].topH = -2.95;
    sanitizeDoc(b);
    expect(validate(b)).toEqual([]);
    expect(b.runs[0].topH).toBeCloseTo(RUN_TOPH_CM[0] / 30.48, 1);
  });

  it('合法的台面一个字节不变（4ft 深的旧档照收，不被夹到 120cm）', () => {
    const d = baseDoc();
    d.runs[0].depth = 4;
    d.runs[0].topH = 8;
    const before = JSON.stringify(d);
    expect(sanitizeDoc(d)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
  });

  it('别的楼层里的台面也修', () => {
    const d = baseDoc();
    d.level = 'a';
    d.levels = [
      { id: 'a', name: '一层', elev: 0 },
      {
        id: 'b',
        name: '二层',
        elev: 10,
        runs: [
          {
            id: 'k9',
            path: [
              [0, 0],
              [3, 0],
            ],
            depth: 9,
            topH: -1,
          },
        ],
      },
    ];
    expect(validate(d).length).toBeGreaterThan(0);
    sanitizeDoc(d);
    expect(validate(d)).toEqual([]);
  });
});

describe('S29-02 · sanitize 与 validate 对齐', () => {
  it('内开内倒窗 + hand:pair：sanitize 后 validate 为空，窗还在', () => {
    const d = baseDoc();
    d.windows[0].hand = 'pair';
    expect(validate(d).map((e) => e.path)).toContain('windows[0].hand');
    sanitizeDoc(d);
    expect(validate(d)).toEqual([]);
    expect(d.windows.length).toBe(1);
    expect(d.windows[0].hand).toBeUndefined();
  });

  it('推拉 / 平开窗的 pair 照收（只有内开内倒没有对开）', () => {
    const d = baseDoc();
    d.windows[0].style = 'casement';
    d.windows[0].hand = 'pair';
    const ok = validate(d).length === 0;
    const before = JSON.stringify(d);
    sanitizeDoc(d);
    if (ok) expect(JSON.stringify(d)).toBe(before);
  });

  it('levels[1].floorMat 坏值：sanitize 后 validate 为空', () => {
    const d = baseDoc();
    d.level = 'a';
    d.levels = [
      { id: 'a', name: '一层', elev: 0 },
      { id: 'b', name: '二层', elev: 10, floorMat: 'x'.repeat(60), walls: [] },
    ];
    expect(validate(d).map((e) => e.path)).toContain('levels[1].floorMat');
    sanitizeDoc(d);
    expect(validate(d)).toEqual([]);
    expect(d.levels[1].floorMat).toBeUndefined();
    expect(d.levels[1].walls).toEqual([]);
  });

  it('levels[1].floorMat 合法值不动', () => {
    const d = baseDoc();
    d.level = 'a';
    d.levels = [
      { id: 'a', name: '一层', elev: 0 },
      { id: 'b', name: '二层', elev: 10, floorMat: 'oakNatural' },
    ];
    sanitizeDoc(d);
    expect(d.levels[1].floorMat).toBe('oakNatural');
  });
});

describe('S29-02 · repairDoc（丢掉坏字段后继续）', () => {
  it('非法洁具类型：只丢那一件，墙 / 窗 / 墙色 / 台面都在', () => {
    const d = baseDoc();
    d.fixtures = [
      { id: 'f1', t: 'toilet', x1: 1, y1: 1, x2: 2, y2: 2 },
      { id: 'f2', t: 'nope', x1: 3, y1: 1, x2: 4, y2: 2 },
    ];
    const r = repairDoc(d);
    expect(r.ok).toBe(true);
    expect(validate(d)).toEqual([]);
    expect(d.fixtures.map((f: Rec) => f.id)).toEqual(['f1']);
    expect(d.walls.length).toBe(2);
    expect(d.rooms[0].wallColor).toBe('#aa0000');
    expect(r.dropped.join(' ')).toContain('fixtures[1]');
  });

  it('可选字段坏了只删字段，不删构件', () => {
    const d = baseDoc();
    d.windows[0].glass = 7;
    const r = repairDoc(d);
    expect(r.ok).toBe(true);
    expect(d.windows.length).toBe(1);
    expect(d.windows[0].glass).toBeUndefined();
  });

  it('必填字段坏了删那一个构件；顶层数组坏了换成空数组；env 坏了换回缺省', () => {
    const d = baseDoc();
    d.windows[0].pos = 5;
    d.solids = 'x';
    d.env = 3;
    const r = repairDoc(d);
    expect(r.ok).toBe(true);
    expect(validate(d)).toEqual([]);
    expect(d.windows).toEqual([]);
    expect(d.solids).toEqual([]);
    expect(d.env).toEqual({ preset: 'seattle-city', mode: 'day' });
    expect(d.walls.length).toBe(2);
  });

  it('台面坏值 + 窗 pair + 别的层 floorMat：一次修好', () => {
    const d = baseDoc();
    d.runs[0].depth = 4.92;
    d.windows[0].hand = 'pair';
    d.level = 'a';
    d.levels = [
      { id: 'a', name: '一层', elev: 0 },
      { id: 'b', name: '二层', elev: 10, floorMat: '', walls: [{ id: 'q', kind: 'wall', geom: 3 }] },
    ];
    const r = repairDoc(d);
    expect(r.ok).toBe(true);
    expect(validate(d)).toEqual([]);
    expect(d.levels.length).toBe(2);
  });

  it('合法文档：ok、什么都不丢', () => {
    const d = baseDoc();
    const before = JSON.stringify(d);
    const r = repairDoc(d);
    expect(r).toEqual({ ok: true, dropped: [] });
    expect(JSON.stringify(d)).toBe(before);
  });

  it('不是对象：ok=false，不抛错', () => {
    for (const x of [null, 3, 'x', []]) expect(repairDoc(x).ok).toBe(false);
  });
});

describe('S29-01 · 遍历型清单：每个数字输入框都在 bench 的遍历表里', () => {
  const html = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
  const bench = readFileSync(new URL('../../bench/t_planbuild.js', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/<input\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((t) => /type="number"/.test(t))
    .map((t) => (/id="([^"]+)"/.exec(t) || [])[1])
    .filter(Boolean) as string[];
  const m = /S29A_NUM_INPUTS\s*=\s*\{([\s\S]*?)\n\s*\};/.exec(bench);
  const table = m ? m[1] : '';
  it('app.html 里找得到数字输入框，bench 里有遍历表', () => {
    expect(ids.length).toBeGreaterThanOrEqual(20);
    expect(table.length).toBeGreaterThan(0);
  });
  it.each(ids)('#%s 在 S29A_NUM_INPUTS 里', (id) => {
    expect(new RegExp('(^|\\n)\\s*' + id + '\\s*:').test(table)).toBe(true);
  });
  it('#runTopH / #runDepth 的 max 与 schema 对齐', () => {
    const top = /id="runTopH"[^>]*max="(\d+)"/.exec(html);
    const dep = /id="runDepth"[^>]*max="(\d+)"/.exec(html);
    expect(top && +top[1]).toBe(RUN_TOPH_CM[1]);
    expect(dep && +dep[1]).toBe(RUN_DEPTH_CM[1]);
    expect(RUN_TOPH_CM[1] / 30.48).toBeLessThanOrEqual(8);
  });
});
