/* 真实户型场景：把「在户型图上量到的像素」编成 ProjectDoc（ft）。
   户型图与照片有版权、仓库公开 —— 图只在 private/scenes/<id>/（gitignore），这里只有几何与出处。 */
export function plan({ name, ox, oy, pxPerFt, ceilingH, source, lv }) {
  const r = (v) => Math.round(v * 1000) / 1000;
  const X = (px) => r((px - ox) / pxPerFt);
  const Y = (py) => r((py - oy) / pxPerFt);
  const L = (px) => r(px / pxPerFt);
  /* 前缀要和 schema 的 ID_PREFIX 一致：app 按首字母去对应的数组里找实体（窗 = n），写错 = 窗高 / 窗帘悄悄走缺省值 */
  const seq = {};
  const id = (p) => p + String((seq[p] = (seq[p] || 0) + 1)).padStart(2, '0');
  const doc = {
    schema: 1,
    name,
    units: 'ft',
    ceilingH,
    northRotation: 0,
    walls: [],
    windows: [],
    doors: [],
    solids: [],
    patio: null,
    rooms: [],
    fixtures: [],
    runs: [],
    env: { preset: 'seattle-city', mode: 'day' },
    hidden: { walls: [], windows: [], doors: [], solids: [] },
  };
  const seg = (x1, y1, x2, y2) => ({ x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), t: 'seg' });
  const p = {
    doc,
    source,
    X,
    Y,
    L,
    wall(x1, y1, x2, y2, thickPx, kind = 'wall') {
      const w = { id: id('w'), kind, geom: seg(x1, y1, x2, y2), thick: L(thickPx), src: 'user' };
      doc.walls.push(w);
      return w;
    },
    /** 一道直墙上按顺序开口：holes = [{a, b, door?}]，a / b 是沿墙那个轴上的像素 */
    wallWith(x1, y1, x2, y2, thickPx, holes) {
      const horiz = y1 === y2;
      const at = (v) => (horiz ? [v, y1] : [x1, v]);
      let cur = horiz ? x1 : y1;
      const end = horiz ? x2 : y2;
      for (const h of holes) {
        if (h.a > cur) p.wall(...at(cur), ...at(h.a), thickPx);
        const hole = p.wall(...at(h.a), ...at(h.b), thickPx, 'opening');
        if (h.door) {
          const g = seg(...at(h.a), ...at(h.b));
          doc.doors.push({
            id: id('d'),
            geom: g,
            gapGeom: { ...g },
            wallId: hole.id,
            pos: 0.5,
            width: L(h.b - h.a),
            src: 'user',
            ...h.door,
          });
        }
        cur = h.b;
      }
      if (end > cur) p.wall(...at(cur), ...at(end), thickPx);
    },
    window(x1, y1, x2, y2, thickPx, o) {
      const g = seg(x1, y1, x2, y2);
      doc.windows.push({
        id: id('n'),
        geom: g,
        wallId: null,
        pos: 0.5,
        width: r(Math.hypot(g.x2 - g.x1, g.y2 - g.y1)),
        style: 'fixed',
        frame: '#2b2b2e',
        glass: 0.2,
        thick: L(thickPx),
        src: 'user',
        ...o,
      });
    },
    /** 实心块。3D 只画 column 的那种（app.html 建结构块那段）：柱 / 厚墙块要 o = { column: true } 才会立起来 */
    solid(x1, y1, x2, y2, name, o = {}) {
      const pts = [
        [X(x1), Y(y1)],
        [X(x2), Y(y1)],
        [X(x2), Y(y2)],
        [X(x1), Y(y2)],
      ];
      doc.solids.push({ id: id('s'), name, geom: { t: 'poly', pts }, fill: '#33363c', src: 'user', ...o });
    },
    room(label, x, y, polyPx, o = {}) {
      doc.rooms.push({
        id: id('r'),
        label,
        pos: [X(x), Y(y)],
        poly: polyPx.map(([a, b]) => [X(a), Y(b)]),
        src: 'user',
        ...o,
      });
    },
    fixture(t, x1, y1, x2, y2, o = {}) {
      doc.fixtures.push({ id: id('f'), t, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), src: 'user', ...o });
    },
    /** 新形式的洁具：给图上的占地 + 背靠哪面墙（N/E/S/W）；schema 存的是没转之前的盒子（背 = y1 那条边）+ rot */
    fx(t, x1, y1, x2, y2, back, o = {}) {
      const rot = { N: 0, E: 90, S: 180, W: 270 }[back];
      const side = rot % 180 !== 0;
      const [w, h] = side ? [y2 - y1, x2 - x1] : [x2 - x1, y2 - y1];
      const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
      const own = { toilet: { dir: 'S', form: 'two' }, vanity: { form: 'under', wcm: Math.round(L(w) * 30.48) } }[t];
      p.fixture(t, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, { ...(rot ? { rot } : {}), ...own, ...o });
    },
    run(o) {
      doc.runs.push({ id: id('k'), src: 'user', ...o });
    },
    /** 矩形台面：背边 a→b（像素）+ 进深（像素）；朝哪一侧伸由 app 按「哪边有地板」判 */
    counter(a, b, depthPx, o = {}) {
      p.run({
        path: [
          [X(a[0]), Y(a[1])],
          [X(b[0]), Y(b[1])],
        ],
        depth: L(depthPx),
        topH: 3,
        ...o,
      });
    },
    stair(ptsPx, wPx, o = {}) {
      (doc.stairs ||= []).push({
        id: id('t'),
        path: ptsPx.map(([a, b]) => [X(a), Y(b)]),
        w: L(wPx),
        src: 'user',
        ...o,
      });
    },
    /** 这一层的外轮廓（= 楼板 / 天花的范围）。不给就按墙算，实心块不算墙：靠柱子封口的房间会漏在外面 */
    outline(ptsPx) {
      doc.floorOutline = ptsPx.map(([a, b]) => [X(a), Y(b)]);
    },
    /** 阳台 / 露台的地面（app 只认 4 个角） */
    patio(x1, y1, x2, y2) {
      const pts = [
        [X(x1), Y(y1)],
        [X(x2), Y(y1)],
        [X(x2), Y(y2)],
        [X(x1), Y(y2)],
      ];
      doc.patio = { geom: { t: 'poly', pts } };
    },
    items: [],
    /** 家具：像素坐标的中心点；rot 0 = 背朝上（北）、90 = 背朝右、180 = 背朝下、270 = 背朝左 */
    it(ref, x, y, rot = 0, o = {}) {
      p.items.push({ ref, x: X(x), y: Y(y), rot, ...(lv ? { lv } : {}), ...o });
    },
  };
  return p;
}

/** 几层叠成一栋：floors = [{id, name, elev, slab?, p}]，第一层是打开时的当前层（内容在文档顶层，其余层放进 levels[i]） */
export function stack(name, floors) {
  const KEYS = [
    'walls',
    'windows',
    'doors',
    'solids',
    'rooms',
    'fixtures',
    'runs',
    'stairs',
    'patio',
    'hidden',
    'ceilingH',
    'floorOutline',
  ];
  const [cur, ...rest] = floors;
  const shell = ({ id, name: n, elev, slab }) => ({ id, name: n, elev, ...(slab ? { slab } : {}) });
  return {
    ...cur.p.doc,
    name,
    level: cur.id,
    levels: [
      shell(cur),
      ...rest.map((f) => ({
        ...shell(f),
        ...Object.fromEntries(KEYS.filter((k) => f.p.doc[k] !== undefined).map((k) => [k, f.p.doc[k]])),
      })),
    ],
  };
}
