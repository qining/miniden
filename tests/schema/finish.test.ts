/* S28-25：装修字段一张表（src/schema/finish.ts）—— 导入闸门 / 旧存档的清洗。
   守三件事：
   1) 三百多组「属性 × 坏值」：sanitizeDoc 不抛错，洗完 validate 一个错都不报，坏值确实被丢掉（研究 17 §3.4 S28-25 ⑤）；
   2) 合法的文档洗完一个字节不变（洗的是坏字段，不是数据）；
   3) 自定义目录 / 已摆家具：null 丢掉、名字原样（转义是显示层的事）、颜色 / 链接 / 尺寸洗成合法值。 */
import { describe, expect, it } from 'vitest';
import { blankDoc, validate, projectSchema } from '../../src/schema/project';
import {
  finishIssues,
  sanitizeDoc,
  sanitizeCustomCat,
  sanitizeCustomEntry,
  imgOk,
  sanitizeItems,
  HW_IDS,
} from '../../src/schema/finish';

type Rec = Record<string, any>;
const seg = (x1: number, y1: number, x2: number, y2: number) => ({ t: 'seg', x1, y1, x2, y2 });

/** 一份「什么都设了」的合法文档：每个装修字段都有一个合法值 */
function fullDoc(): Rec {
  const d = blankDoc('洗测试') as unknown as Rec;
  d.walls = [{ id: 'w1', kind: 'wall', geom: seg(0, 0, 10, 0) }];
  d.rooms = [
    {
      id: 'r1',
      label: '卧室',
      pos: [5, 5],
      poly: [
        [0, 0],
        [10, 0],
        [10, 8],
        [0, 8],
      ],
      floor: { mat: 'oakNatural', angle: 90, lay: 'b2' },
      wallColor: '#cfd1cd',
      wallPaper: 'paper:stripe:1',
      tile: { mat: 'subwayWhite', h: 'h120', lay: 'half', grout: 'white' },
      faces: [
        {
          a: [0, 0],
          b: [10, 0],
          wall: { color: '#2f3e55' },
          tile: { mat: 'hexWhite', h: 'full' },
          base: { c: 'white', h: 8 },
          wains: null,
        },
        { a: [10, 0], b: [10, 8], wall: { paper: 'paper:leaf:2' }, tile: null },
      ],
      base: { c: 'door', h: 10, st: 'profile' },
      ceil: 'wall',
      wains: { st: 'bead', h: 90, c: '#f7f6f2' },
      hw: 'brass',
    },
  ];
  d.doors = [
    {
      id: 'd1',
      geom: seg(2, 0, 5, 0),
      pos: 0.5,
      width: 3,
      kind: 'swing',
      color: 'wood:oak',
      panel: 'shaker',
      handle: 'knob',
      hw: 'black',
      hole: 'w9',
    },
  ];
  d.windows = [
    {
      id: 'n1',
      geom: seg(6, 0, 9, 0),
      pos: 0.5,
      width: 3,
      sill: 2,
      head: 7,
      style: 'slide',
      frame: '#f2f1ec',
      glass: 0.3,
      muntin: 'cross',
      panes: 3,
      hand: 'l',
      frost: true,
      curtain: { style: 'blindWood', color: '#b48a5a', side: -1 },
    },
  ];
  d.fixtures = [
    {
      id: 'f1',
      t: 'vanity',
      x1: 1,
      y1: 1,
      x2: 3,
      y2: 2.5,
      rot: 90,
      form: 'vessel',
      wcm: 80,
      size: '120x80',
      mount: 'hang',
      cab: '#2f3e55',
      glass: 'frost',
      frame: 'black',
      bowl: 'elong',
      screen: 'half',
      shape: 'round',
      msize: 'd60',
      mz: 110,
      hw: 'nickel',
    },
  ];
  d.runs = [
    {
      id: 'k1',
      path: [
        [1, 7],
        [6, 7],
      ],
      depth: 2,
      topH: 2.95,
      door: '#f7f6f2',
      panel: 'handleless',
      top: 'marble',
      upper: { h: 70, gap: 50, c: 'same' },
      hw: 'chrome',
      fall: 'both',
      modules: [
        { at: 1, type: 'oven', w: 2, oven: 'combo', to: 'ceil' },
        { at: 3, type: 'hood', w: 2, hood: 'micro' },
        { at: 4.5, type: 'fridgeIn', w: 1, face: 'panel' },
        { at: 4.5, type: 'fridge', w: 1, over: true },
      ],
    },
  ];
  d.floorMat = 'walnutHerring';
  d.kitchenLook = {
    door: '#2b2b2d',
    panel: 'shaker',
    top: 'wood',
    upper: { h: 90, gap: 45, c: '#cfd1cd' },
    hw: 'bronze',
  };
  return d;
}

/** 路径 → 取 / 设（a.b[0].c） */
function setPath(o: Rec, path: string, v: unknown) {
  const ks = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = o;
  for (let i = 0; i < ks.length - 1; i++) cur = cur[ks[i]];
  cur[ks[ks.length - 1]] = v;
}
function getPath(o: Rec, path: string) {
  const ks = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur: any = o;
  for (const k of ks) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

/* 属性 × 坏值（每个属性配 5–6 个坏值：类型错 / 越界 / 陌生枚举 / 注入串 / 空对象 / 空数组） */
const XSS = '<img src=x onerror="window.__xss=1">';
const BAD_COMMON = ['zzz', -1, 1e9, [], {}, true, XSS];
const PROPS: Array<[string, unknown[]]> = [
  ['rooms[0].wallColor', ['red', 12, null, XSS, '#12', [] as unknown]],
  ['rooms[0].wallPaper', ['paper:', 'paper:a:b', 3, null, XSS, {}]],
  ['rooms[0].tile', ['x', 3, [], {}, { h: 'full' }, { mat: XSS }]],
  ['rooms[0].tile.mat', [null, 3, '', XSS, [], {}]],
  ['rooms[0].tile.h', ['h999', 3, null, XSS, [], {}]],
  ['rooms[0].tile.lay', [3, null, XSS, [], {}, 'a b']],
  ['rooms[0].tile.grout', [3, null, XSS, [], {}, 'x'.repeat(40)]],
  ['rooms[0].faces', ['x', 3, null, {}, true, [null]]],
  ['rooms[0].faces[0]', ['x', 3, null, {}, [], { a: [1, 1] }]],
  ['rooms[0].faces[0].a', ['x', 3, null, {}, [1], [1, 'b']]],
  ['rooms[0].faces[0].b', ['x', 3, null, {}, [1, 2, 3], [NaN, 1]]],
  ['rooms[0].faces[0].wall', ['x', 3, null, {}, { color: 'red' }, { paper: XSS }]],
  ['rooms[0].faces[0].tile', ['x', 3, {}, { mat: '' }, [], true]],
  ['rooms[0].faces[0].base', ['x', 3, {}, { c: 'pink', h: 8 }, { c: 'white', h: 99 }, []]],
  ['rooms[0].faces[0].wains', ['x', 3, {}, { st: 'x', h: 90, c: '#fff' }, { st: 'bead', h: 9, c: '#fff' }, []]],
  ['rooms[0].base', ['x', 3, {}, { c: 'pink', h: 8 }, { c: 'white', h: 99 }, { c: 'white', h: 8, st: 'ogee' }]],
  ['rooms[0].base.c', ['pink', 3, null, XSS, [], {}]],
  ['rooms[0].base.h', ['x', 0, 99, null, [], {}]],
  ['rooms[0].ceil', ['red', 3, null, XSS, [], {}]],
  ['rooms[0].wains', ['x', 3, {}, [], { st: 'bead' }, true]],
  ['rooms[0].wains.st', ['ogee', 3, null, XSS, [], {}]],
  ['rooms[0].wains.h', ['x', 0, 999, null, [], {}]],
  ['rooms[0].hw', ['zzz', 3, null, XSS, [], {}]],
  ['rooms[0].floor', ['x', 3, null, [], {}, { mat: '' }]],
  ['rooms[0].floor.mat', [3, null, '', 'x'.repeat(41), [], {}]],
  ['rooms[0].floor.angle', ['x', null, [], {}, true, XSS]],
  ['rooms[0].floor.lay', ['b9', 3, null, XSS, [], {}]],
  [
    'rooms[0].poly',
    [
      'x',
      3,
      null,
      [],
      [[0, 0]],
      [
        [0, 0],
        [1, 1],
        ['a', 2],
      ],
    ],
  ],
  ['doors[0].color', ['red', 3, null, 'wood:', XSS, {}]],
  ['doors[0].panel', ['zzz', 3, null, XSS, [], {}]],
  ['doors[0].handle', ['zzz', 3, null, XSS, [], {}]],
  ['doors[0].hw', ['zzz', 3, null, XSS, [], {}]],
  ['doors[0].hole', [3, null, [], {}, true, '']],
  ['windows[0].muntin', ['zzz', 3, null, XSS, [], {}]],
  ['windows[0].curtain', ['x', 3, null, {}, { style: 'drape' }, { style: 'zzz', color: '#fff' }]],
  ['windows[0].curtain.style', ['zzz', 3, null, XSS, [], {}]],
  ['windows[0].curtain.color', ['red', 3, null, XSS, [], {}]],
  ['windows[0].curtain.side', [0, 2, 'x', null, [], {}]],
  ['windows[0].panes', [1, 5, 'x', null, [], {}]],
  ['windows[0].hand', ['zzz', 3, null, XSS, [], {}]],
  ['windows[0].frost', ['x', 3, null, [], {}, 'true']],
  ['fixtures[0].form', ['zzz', 3, null, XSS, [], {}]],
  ['fixtures[0].wcm', ['x', -1, 1e9, null, [], {}]],
  ['fixtures[0].size', ['big', 3, null, XSS, [], {}]],
  ['fixtures[0].mount', ['wall', 3, null, XSS, [], {}]],
  ['fixtures[0].cab', ['red', 3, null, XSS, [], {}]],
  ['fixtures[0].glass', ['clear', 3, null, XSS, [], {}]],
  ['fixtures[0].frame', ['gold', 3, null, XSS, [], {}]],
  ['fixtures[0].bowl', ['square', 3, null, XSS, [], {}]],
  ['fixtures[0].screen', ['full', 3, null, XSS, [], {}]],
  ['fixtures[0].shape', ['hex', 3, null, XSS, [], {}]],
  ['fixtures[0].msize', ['huge', 3, null, XSS, [], {}]],
  ['fixtures[0].mz', ['x', 0, 999, null, [], {}]],
  ['fixtures[0].hw', ['zzz', 3, null, XSS, [], {}]],
  ['fixtures[0].rot', ['x', null, [], {}, true, XSS]],
  ['runs[0].door', ['red', 3, null, XSS, [], {}]],
  ['runs[0].panel', ['zzz', 3, null, XSS, [], {}]],
  ['runs[0].top', ['zzz', 3, null, XSS, [], {}]],
  ['runs[0].upper', ['x', 3, null, [], {}, { h: 'abc' }]],
  ['runs[0].upper.h', ['abc', -1, 999, null, [], {}]],
  ['runs[0].upper.gap', ['abc', -1, 999, null, [], {}]],
  ['runs[0].upper.c', ['red', 3, null, XSS, [], {}]],
  /* scene-b3：厨房构件（瀑布边 + 模块上的可选外观字段） */
  ['runs[0].fall', ['left', 3, null, XSS, [], {}]],
  ['runs[0].modules[0].to', ['roof', 3, null, XSS, [], {}]],
  ['runs[0].modules[0].oven', ['triple', 3, null, XSS, [], {}]],
  ['runs[0].modules[1].hood', ['duct', 3, null, XSS, [], {}]],
  ['runs[0].modules[2].face', ['glass', 3, null, XSS, [], {}]],
  ['runs[0].modules[3].over', ['yes', 3, null, XSS, [], {}]],
  ['runs[0].hw', ['zzz', 3, null, XSS, [], {}]],
  /* S29-01：台面深 / 台面高 / 柜体高（以前不在表里：UI 写出 150cm 深的台面，刷新后整份存档读不动） */
  ['runs[0].depth', ['x', -1, 0, 4.92, null, {}]],
  ['runs[0].topH', ['x', -2.95, 0, 9.84, null, []]],
  ['runs[0].h', ['x', -1, 0, null, [], {}]],
  ['kitchenLook', ['x', 3, null, [], true, XSS]],
  ['kitchenLook.door', ['red', 3, null, XSS, [], {}]],
  ['kitchenLook.panel', ['zzz', 3, null, XSS, [], {}]],
  ['kitchenLook.top', ['zzz', 3, null, XSS, [], {}]],
  ['kitchenLook.upper', ['x', 3, null, [], {}, { h: NaN }]],
  ['kitchenLook.upper.h', ['abc', -1, 999, null, [], {}]],
  ['kitchenLook.hw', ['zzz', 3, null, XSS, [], {}]],
  ['floorMat', [3, '', 'x'.repeat(41), [], {}, true]],
];

describe('sanitizeDoc × validate：三百多组「属性 × 坏值」', () => {
  const combos: Array<[string, unknown]> = [];
  for (const [p, vals] of PROPS) for (const v of vals.length ? vals : BAD_COMMON) combos.push([p, v]);

  it('组数够（研究 17：318 组）', () => {
    expect(combos.length).toBeGreaterThanOrEqual(318);
  });

  it('合法的「全设了」文档：validate 0 错、sanitize 一个字节不变', () => {
    const d = fullDoc();
    expect(validate(d)).toEqual([]);
    const before = JSON.stringify(d);
    expect(sanitizeDoc(d)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
  });

  it.each(combos.map(([p, v], i) => [i, p, v] as const))('#%i %s = %j：不抛错，洗完 validate 0 错', (_i, p, v) => {
    const d = fullDoc();
    setPath(d, p, v);
    let dropped: unknown[] = [];
    expect(() => {
      dropped = sanitizeDoc(d);
    }).not.toThrow();
    expect(validate(d)).toEqual([]);
    expect(finishIssues(d)).toEqual([]);
    // 坏值确实没了（字段整个丢掉，或它的上一层被丢掉）；墙裙 null = 「这面不装」本来就合法，不算坏值
    const now = getPath(d, p);
    const legit = v === null && /faces\[0\]\.(wains|base|tile)$|rooms\[0\]\.(base|wains)$/.test(p);
    if (!legit) {
      expect(JSON.stringify(now)).not.toBe(JSON.stringify(v));
      expect(dropped.length).toBeGreaterThan(0);
    }
  });

  it('洗之前 validate 能报出这些新字段（路径指到那个字段）', () => {
    const d = fullDoc();
    d.rooms[0].faces = [{ a: [1, 1] }];
    d.rooms[0].hw = 'zzz';
    d.runs[0].upper.h = 'abc';
    d.doors[0].panel = 'zzz';
    const paths = validate(d).map((e) => e.path);
    expect(paths).toContain('rooms[0].faces[0]');
    expect(paths).toContain('rooms[0].hw');
    expect(paths).toContain('runs[0].upper');
    expect(paths).toContain('doors[0].panel');
  });

  it('只丢坏的那一面墙 / 那一个子字段，其余照旧', () => {
    const d = fullDoc();
    d.rooms[0].faces.push({ a: [0, 8] }); // 缺 b
    d.rooms[0].tile.h = 'h999';
    d.runs[0].upper.c = 'red';
    sanitizeDoc(d);
    expect(d.rooms[0].faces.length).toBe(2);
    expect(d.rooms[0].tile).toEqual({ mat: 'subwayWhite', lay: 'half', grout: 'white' });
    expect(d.runs[0].upper).toEqual({ h: 70, gap: 50 });
    expect(d.rooms[0].wallColor).toBe('#cfd1cd');
  });

  it('模块只丢坏的外观字段：位置 / 类型 / 宽都留着，JSON Schema 认得全部字段', () => {
    const d = fullDoc();
    d.runs[0].modules[0].oven = 'triple';
    sanitizeDoc(d);
    expect(d.runs[0].modules[0]).toEqual({ at: 1, type: 'oven', w: 2, to: 'ceil' });
    expect(d.runs[0].modules.length).toBe(4);
    const def = (projectSchema() as any).definitions.run;
    expect(Object.keys(def.properties.modules.items.properties).sort()).toEqual(
      ['at', 'face', 'hood', 'over', 'oven', 'to', 'type', 'w'].sort()
    );
    expect(def.properties.modules.items.properties.type.enum).toEqual(
      expect.arrayContaining(['tall', 'oven', 'fridgeIn', 'hood'])
    );
    expect(def.properties.fall.enum).toEqual(['a', 'b', 'both']);
  });

  it('别的楼层里的房间 / 门也洗', () => {
    const d = fullDoc();
    d.level = 'lv1';
    d.levels = [
      { id: 'lv1', name: '一层', elev: 0 },
      {
        id: 'lv2',
        name: '二层',
        elev: 10,
        rooms: [{ id: 'r1', label: '主卧', pos: [1, 1], faces: 'x', hw: 'zzz' }],
        doors: [],
      },
    ];
    expect(validate(d).length).toBeGreaterThan(0);
    sanitizeDoc(d);
    expect(validate(d)).toEqual([]);
    expect(d.levels[1].rooms[0]).toEqual({ id: 'r1', label: '主卧', pos: [1, 1] });
  });

  it('非对象 / 空文档不抛错', () => {
    for (const x of [null, undefined, 3, 'x', []]) expect(() => sanitizeDoc(x)).not.toThrow();
  });
});

describe('projectSchema 补齐（S28-25 ⑥）', () => {
  it('vanity、7 种窗帘、房间 base / ceil / wains / floor.lay、S26 / S27 新字段、kitchenLook / floorAuto 都有定义', () => {
    const s = projectSchema() as Rec;
    expect(s.definitions.fixture.properties.t.enum).toContain('vanity');
    expect(s.definitions.window.properties.curtain.properties.style.enum.length).toBe(7);
    const rp = s.definitions.room.properties;
    for (const k of ['base', 'ceil', 'wains', 'faces', 'tile', 'wallPaper', 'hw']) expect(rp[k]).toBeTruthy();
    expect(rp.floor.properties.lay.enum).toEqual(['s', 'b2', 'b3']);
    expect(s.definitions.door.properties.panel.enum).toEqual([
      'flat',
      'lines',
      'vgroove',
      'shaker',
      'six',
      'glass',
      'glassGrid',
    ]);
    expect(s.definitions.door.properties.h).toEqual({ type: 'number', minimum: 5, maximum: 12 });
    expect(s.definitions.run.properties.side.enum).toEqual([1, -1]);
    expect(s.definitions.window.properties.muntin).toBeTruthy();
    expect(s.definitions.fixture.properties.form.enum).toContain('pedestal');
    expect(s.definitions.run.properties.upper.required).toEqual(['h']);
    expect(s.properties.kitchenLook.properties.hw.enum).toEqual(HW_IDS.slice());
    expect(s.properties.floorAuto).toEqual({ type: 'boolean' });
    for (const k of ['kitchenLook', 'floorAuto']) expect(s.required).not.toContain(k);
  });
});

describe('自定义目录 / 已摆家具（S28-25 ③）', () => {
  it('丢 null 与认不出 id / 宽深的；同 id 只留第一条', () => {
    const r = sanitizeCustomCat([
      null,
      'x',
      { id: 'custom_1', name: 'A', w: 50, d: 40 },
      { id: 'custom_1', name: 'B', w: 50, d: 40 },
      { id: '<x>', w: 50, d: 40 },
      { id: 'custom_2', w: 'a', d: 40 },
    ]);
    expect(r.list.map((c) => c.name)).toEqual(['A']);
    expect(r.dropped).toBe(5);
    expect(sanitizeCustomCat('nope').list).toEqual([]);
  });
  it('名字原样保留（转义是显示层的事）；颜色 / 链接 / 图片 / 尺寸 / 价格洗成合法值', () => {
    const e = sanitizeCustomEntry({
      id: 'custom_9',
      cat: '',
      name: XSS,
      w: 99999,
      d: 0.1,
      h: -5,
      color: 'red"><img src=x>',
      url: 'javascript:alert(1)',
      img: 'javascript:alert(1)',
      price: -3,
      priceCA: 500,
      kind: '<b>',
      extra: 'dropped',
    })!;
    expect(e.name).toBe(XSS);
    expect(e.cat).toBe('自定义');
    expect([e.w, e.d, e.h]).toEqual([1200, 1, 1]); // S28f-1 复核第 1 轮 R1-04 / F2：存档的下限 = 目录条目的下限 1cm（以前 5cm）
    expect(e.color).toBe('#8a7d6b');
    expect(e.url).toBeUndefined();
    expect(e.img).toBe(null);
    expect(e.price).toBeUndefined();
    expect(e.priceCA).toBe(500);
    expect(e.kind).toBe('box');
    expect(e.extra).toBeUndefined();
    const ok = sanitizeCustomEntry({
      id: 'custom_8',
      name: '柜',
      w: 60,
      d: 40,
      h: 75,
      color: '#123456',
      url: 'https://x.y/z',
      img: 'https://x.y/a.jpg',
      price: 12,
      kind: 'box',
    })!;
    expect(ok).toEqual({
      id: 'custom_8',
      cat: '自定义',
      name: '柜',
      w: 60,
      d: 40,
      h: 75,
      color: '#123456',
      kind: 'box',
      price: 12,
      url: 'https://x.y/z',
      img: 'https://x.y/a.jpg',
    });
  });
  /* S28b 复核第 1 轮 R1-01：用户在「自定义家具」里合法填写的图片地址不能在刷新时被当成坏值洗掉 ——
     本地文件（file://）、带括号的网址（维基百科的文件名常见）、几 KB 的 data: 图都要留着；渲染端负责转义 */
  it('图片地址：file:// / 带括号 / 带引号空格 / 大 data: 图都留着；javascript: / 尖括号 / 控制字符 / 超大的才丢', () => {
    const keep = [
      'file:///Users/x/Pictures/sofa.png',
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/Sofa_(IKEA).jpg',
      "https://x.y/O'Brien chair.jpg",
      'data:image/png;base64,' + 'A'.repeat(6000),
      'img/sofa.png',
      './a.png',
      'no-such-image-xyz.png',
    ];
    for (const u of keep) {
      expect(imgOk(u)).toBe(true);
      expect(sanitizeCustomEntry({ id: 'custom_i', name: 'x', w: 50, d: 50, img: u })!.img).toBe(u);
    }
    const drop = [
      'javascript:alert(1)',
      'https://x.y/a.png"><img src=x onerror=alert(1)>',
      'https://x.y/a\n.png',
      'data:text/html,<b>',
      'vbscript:x',
      'data:image/png;base64,' + 'A'.repeat(1600000),
      'https://x.y/' + 'a'.repeat(9000),
      42,
    ];
    for (const u of drop) {
      expect(imgOk(u)).toBe(false);
      expect(sanitizeCustomEntry({ id: 'custom_i', name: 'x', w: 50, d: 50, img: u })!.img).toBe(null);
    }
  });
  it('已摆家具：没有坐标的丢掉、uid 坏了 / 重复的重新编号（不丢）；颜色、ref、内联自定义件洗掉坏值', () => {
    const r = sanitizeItems([
      null,
      { uid: 1, x: 1, y: 2, ref: 'kivik', color: '#abc"><img>' },
      { uid: 'a', x: 1, y: 2 },
      { uid: 2, x: 'a', y: 2 },
      { uid: 3, x: 1, y: 2, ref: '<b>', custom: { name: XSS, w: 50, d: 50, color: 'zz' }, rot: 'x', lv: 3 },
    ]);
    expect(r.dropped).toBe(2);
    expect(r.list[0]).toEqual({ uid: 1, x: 1, y: 2, ref: 'kivik' });
    expect(r.list[1]).toEqual({ uid: 4, x: 1, y: 2 }); // uid 'a' → 重新编号（排在已有的最大 uid 之后）
    const c = r.list[2] as Rec;
    expect(c.ref).toBeUndefined();
    expect(c.custom.name).toBe(XSS);
    expect(c.custom.color).toBe('#8a7d6b');
    expect(c.custom.id).toBeUndefined();
    expect(c.rot).toBe(0);
    expect(c.lv).toBeUndefined();
    const dup = sanitizeItems([
      { uid: 5, x: 0, y: 0 },
      { uid: 5, x: 1, y: 1 },
    ]).list.map((i) => i.uid);
    expect(new Set(dup).size).toBe(2);
  });
  /* S28b 复核第 2 轮 N1：整条留着、但子字段被洗掉 / 夹值的也要计数（确认框「N 处设置认不出」）；缺省补上的、合法的不算 */
  it('子字段被洗掉 / 夹值计入 fixed；合法条目与缺省补齐是 0', () => {
    const cc = sanitizeCustomCat([
      { id: 'custom_a', name: 'a', w: 99999, d: -3, color: 'red', url: 'javascript:x', img: 'javascript:y' },
      { id: 'custom_b', name: '柜', w: 60, d: 40, h: 75, color: '#123456', kind: 'box', price: 0, img: null },
      { id: 'custom_c', name: 'c', w: 60, d: 40 },
    ]);
    expect(cc.dropped).toBe(0);
    expect(cc.fixed).toBe(5); // w 夹到 1200、d 夹到 5、颜色、链接、图片
    const it = sanitizeItems([
      { uid: 1, x: 1, y: 1, ref: 'bad id!', color: 'url(x)' },
      { uid: 2, x: 1, y: 1, ref: 'kivik', color: '#abc', rot: 90, lv: 'L2' },
      { uid: 3, x: 1, y: 1, custom: { name: 'z', w: 50, d: 50, color: 'zz' }, rot: 'x' },
      { uid: 3, x: 2, y: 2 }, // 重复编号：重新编号，不算认不出
    ]);
    expect(it.dropped).toBe(0);
    expect(it.fixed).toBe(4); // ref、color、custom.color、rot
    expect(sanitizeItems([{ uid: 1, x: 0, y: 0, custom: 'nope' }]).fixed).toBe(1);
  });
});
