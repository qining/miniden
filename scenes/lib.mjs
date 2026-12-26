/* 真实户型场景：把「在户型图上量到的像素」编成 ProjectDoc（ft）。
   户型图与照片有版权、仓库公开 —— 图只在 private/scenes/<id>/（gitignore），这里只有几何与出处。 */
export function plan({ name, ox, oy, pxPerFt, ceilingH, source }) {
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
    solid(x1, y1, x2, y2, name) {
      const pts = [
        [X(x1), Y(y1)],
        [X(x2), Y(y1)],
        [X(x2), Y(y2)],
        [X(x1), Y(y2)],
      ];
      doc.solids.push({ id: id('s'), name, geom: { t: 'poly', pts }, fill: '#33363c', src: 'user' });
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
    run(o) {
      doc.runs.push({ id: id('k'), src: 'user', ...o });
    },
  };
  return p;
}
