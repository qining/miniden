/* 住户场景：每套真实户型一条 —— 真文件选择导入搬进来的家 → 住户按自己的需要搜、点、转、拖，把缺的几件买齐
   → 量动线（人能不能从入户门走到床边、沙发、灶台、马桶）→ 填预算 → 进 3D 走一圈 → 真刷新还在。
   功能向的断言在 e2e-flows.mjs；这里问的是「放在一套真房子里，这样布置讲不讲得通」。
   跑法：node scripts/e2e.mjs --scenes --public [--flow=scene-studio-1800] [--speed=900]；--ci 也会跑 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../..');

/* need：最窄处至少多宽（cm）。61 = 一个人侧不侧身都能过；门洞本身只有 61–76，所以不能要求更宽 */
const STORIES = [
  {
    id: 'studio-1800',
    who: '刚搬来的单身上班族：床已经有了，要在一间房里塞下沙发、电视柜和能吃饭能办公的桌子',
    buy: ['kivik2', 'besta120', 'vihals', 'vihals-chair-1', 'vihals-chair-1'],
    budget: 3000,
    walk: [
      {
        from: [10.3, 28.3],
        to: [
          { ref: 'idanas_qm', bed: 1 },
          { ref: 'kivik2' },
          { ref: 'vihals' },
          { mod: 'fridge' },
          { label: '灶台前', at: [11.9, 4.2] },
          { label: '马桶前', at: [4.4, 25.6] },
          { label: '衣柜里', at: [14, 27.2] },
        ],
      },
    ],
  },
  {
    id: 'condo-2b2b-4500',
    who: '一对情侣，次卧当客房：客厅要能看电视，主卧角落要能在家办公',
    buy: ['kivik3', 'listerby_ct', 'micke', 'orfjall-1', 'docksta'],
    budget: 8000,
    walk: [
      {
        from: [16.5, 30.2],
        to: [
          { ref: 'songesand_qm', near: [33.1, 5.2], bed: 2 },
          { ref: 'songesand_qm', near: [4.2, 5.5], bed: 2 },
          { ref: 'kivik3' },
          { ref: 'docksta' },
          { mod: 'fridgeIn' },
          { ref: 'micke' },
          { label: '主卧衣帽间', at: [31.7, 28.3] },
        ],
      },
    ],
  },
  {
    id: 'townhouse-1300k',
    who: '双职工带一个学龄孩子：三层里要有孩子的床和书桌、一间能关门办公的房',
    buy: ['lv2/lagkapten140', 'lv2/dyvlinge-1', 'lv3/sap-cf-m', 'lv3/kallax24', 'lv3/micke'],
    budget: 14000,
    walk: [
      {
        lv: 'lv1',
        from: [2.5, 24.6],
        to: [{ ref: 'malm_qm', bed: 2 }, { ref: 'rigga', need: 50 }, { ref: 'nipasen' }],
      },
      {
        lv: 'lv2',
        from: [12.1, 24.3],
        to: [
          { ref: 'soderhamn3' },
          { ref: 'fp-gas36' },
          { ref: 'karskar240' },
          { mod: 'fridgeIn' },
          { mod: 'oven' },
          { ref: 'lagkapten140' },
        ],
      },
      {
        lv: 'lv3',
        from: [12.4, 24.5],
        to: [
          { ref: 'idanas_qm', bed: 2 },
          { ref: 'sap-cf-m', bed: 1 },
          { ref: 'songesand_qm', bed: 2 },
          { ref: 'micke' },
          { ref: 'washer-27' },
        ],
      },
    ],
  },
  {
    id: 'house-3200k',
    who: '一家五口加常来住的长辈：楼下客房给老人，挑空的大起居要坐得下一大家人',
    buy: ['lv1/kivik-l', 'lv1/listerby_ct', 'lv1/saltsjobaden-3', 'lv1/karskar300'],
    budget: 25000,
    walk: [
      {
        lv: 'lv1',
        from: [29.8, 55.5],
        to: [
          { ref: 'kivik-l' },
          { ref: 'fp-tower' },
          { ref: 'karskar300' },
          { mod: 'fridgeIn' },
          { mod: 'oven' },
          { ref: 'malm_qm', bed: 2 },
          { ref: 'trotten' },
          { ref: 'bekant160' },
        ],
      },
      {
        lv: 'lv2',
        from: [38.4, 41.4],
        to: [{ ref: 'malm_km', bed: 2 }, { ref: 'washer-27' }, { ref: 'idanas_qm', bed: 2 }],
      },
      /* 图上二层两翼隔着挑空、靠廊桥连着；各从自己这一翼的走廊出发量 */
      {
        lv: 'lv2',
        from: [9.5, 41],
        to: [{ ref: 'uppland3' }, { ref: 'lagkapten120' }],
      },
    ],
  },
  {
    id: 'flat-large',
    who: '孩子离家的夫妇，常请客：大转角沙发围起来聊天，一张长桌坐八个人',
    buy: ['kivik-l', 'karskar300', 'listerby_ct', 'colin-0'],
    budget: 20000,
    walk: [
      {
        from: [7.6, 25],
        to: [
          { ref: 'kivik-l' },
          { ref: 'fp-gas36' },
          { ref: 'karskar300' },
          { mod: 'fridgeIn' },
          { mod: 'oven' },
          { ref: 'malm_km', bed: 2 },
          { ref: 'songesand_qm', bed: 2 },
          { ref: 'malm_qm', bed: 2 },
          { ref: 'washer-27' },
        ],
      },
    ],
  },
];

/* 在页面里跑：障碍 = 墙 / 窗 / 洁具 / 台面 / 柱 / 楼梯 / 落地家具，逐格算到最近障碍的距离，再按「身宽」从大到小泛洪，
   得到走到每个目标时最窄处有多宽（cm）。地毯、挂墙高处的东西、天花灯不算 */
function walkProbe({ from, to }) {
  /* global effWalls, S, effRuns, runNormal, runPointAt, state, itemSpec, isBuiltIn, DOC, floorPts */
  const segs = [];
  const boxes = [];
  for (const w of effWalls())
    if (w.t !== 'd' && w.t !== 'o' && w.x1 != null) segs.push([w.x1, w.y1, w.x2, w.y2, (w.wd || 6.5) / S / 2]);
  const box = (x, y, w, d, rot, tag) =>
    boxes.push({
      x,
      y,
      hw: w / 2,
      hd: d / 2,
      c: Math.cos((rot * Math.PI) / 180),
      s: Math.sin((rot * Math.PI) / 180),
      tag,
    });
  for (const f of DOC.fixtures || [])
    if (f.t !== 'mirror')
      box((f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2, Math.abs(f.x2 - f.x1), Math.abs(f.y2 - f.y1), f.rot || 0, f.id);
  for (const r of effRuns())
    for (let i = 0; i + 1 < r.path.length; i++) {
      const [a, b] = [r.path[i], r.path[i + 1]];
      const n = runNormal(b[0] - a[0], b[1] - a[1], a[0], a[1], r); // r = 认「换到另一侧」
      box(
        (a[0] + b[0]) / 2 + (n[0] * r.depth) / 2,
        (a[1] + b[1]) / 2 + (n[1] * r.depth) / 2,
        Math.hypot(b[0] - a[0], b[1] - a[1]),
        r.depth,
        (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI,
        r.id
      );
    }
  for (const s of DOC.solids || [])
    if (s.geom.t === 'poly') s.geom.pts.forEach((p, i, a) => segs.push([...p, ...a[(i + 1) % a.length], 0.02]));
  const here = state.items.filter((i) => !DOC.level || !i.lv || i.lv === DOC.level);
  const spec = (i) => {
    const s = itemSpec(i);
    return { w: s.w / 30.48, d: s.d / 30.48, h: s.h / 30.48, cat: s.cat || '', lamp: isBuiltIn(s) };
  };
  for (const i of here) {
    const s = spec(i);
    if (s.lamp || /地毯/.test(s.cat) || s.h < 0.35 || (i.z || 0) > 3) continue;
    const pot = /绿植/.test(s.cat) ? 0.45 : 1; // 树冠碰得开，算花盆
    box(i.x, i.y, s.w * pot, s.d * pot, i.rot || 0, i.uid);
  }
  const G = 0.12; // 3.7 cm 一格：再粗的话 70 cm 的门洞会量成 55
  const fp = floorPts();
  const x0 = Math.min(...fp.map((p) => p[0]));
  const y0 = Math.min(...fp.map((p) => p[1]));
  const W = Math.ceil((Math.max(...fp.map((p) => p[0])) - x0) / G);
  const H = Math.ceil((Math.max(...fp.map((p) => p[1])) - y0) / G);
  const D = new Float32Array(W * H).fill(9);
  const put = (bx0, by0, bx1, by1, f) => {
    const M = 2;
    for (let j = Math.max(0, Math.floor((by0 - M - y0) / G)); j < Math.min(H, (by1 + M - y0) / G); j++)
      for (let i = Math.max(0, Math.floor((bx0 - M - x0) / G)); i < Math.min(W, (bx1 + M - x0) / G); i++) {
        const v = f(x0 + (i + 0.5) * G, y0 + (j + 0.5) * G);
        if (v < D[j * W + i]) D[j * W + i] = v;
      }
  };
  for (const [ax, ay, bx, by, h] of segs) {
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
    put(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - h;
    });
  }
  const local = (b, x, y) => [(x - b.x) * b.c + (y - b.y) * b.s, -(x - b.x) * b.s + (y - b.y) * b.c];
  for (const b of boxes) {
    const R = Math.hypot(b.hw, b.hd);
    put(b.x - R, b.y - R, b.x + R, b.y + R, (x, y) => {
      const [u, v] = local(b, x, y);
      const du = Math.abs(u) - b.hw;
      const dv = Math.abs(v) - b.hd;
      return du > 0 || dv > 0 ? Math.hypot(Math.max(du, 0), Math.max(dv, 0)) : -1;
    });
  }
  const flood = (r) => {
    const seen = new Uint8Array(W * H);
    const q = [];
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        if (D[k] >= r && Math.hypot(x0 + (i + 0.5) * G - from[0], y0 + (j + 0.5) * G - from[1]) < 1.2) {
          seen[k] = 1;
          q.push(k);
        }
      }
    while (q.length) {
      const k = q.pop();
      const i = k % W;
      for (const n of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W])
        if (n >= 0 && n < W * H && !seen[n] && D[n] >= r) {
          seen[n] = 1;
          q.push(n);
        }
    }
    return seen;
  };
  const goals = [];
  for (const g of to) {
    if (g.at) {
      goals.push({ label: g.label, hit: (x, y) => Math.hypot(x - g.at[0], y - g.at[1]) < 1.2 });
      continue;
    }
    if (g.mod) {
      /* 台面上的冰箱 / 烤箱高柜：要站得到它门前（不是走到它旁边），离门 58 cm 以内 */
      let q = null;
      let m = null;
      let r = null;
      for (const e of effRuns())
        for (const x of e.modules || []) if (!q && x.type === g.mod) [q, m, r] = [runPointAt(e, x.at), x, e];
      goals.push({
        label: g.mod + (q ? ' 门前' : '（没放）'),
        hit: (x, y) => {
          if (!q) return false;
          const [dx, dy] = [x - q.p[0], y - q.p[1]];
          const out = dx * q.n[0] + dy * q.n[1] - r.depth;
          return out > 0 && out < 1.9 && Math.abs(dx * Math.cos(q.th) + dy * Math.sin(q.th)) < (m.w || 2) / 2;
        },
      });
      continue;
    }
    const c = here.filter((i) => i.ref === g.ref);
    if (g.near)
      c.sort((a, b) => Math.hypot(a.x - g.near[0], a.y - g.near[1]) - Math.hypot(b.x - g.near[0], b.y - g.near[1]));
    const it = c[0];
    if (!it) {
      goals.push({ label: g.ref + '（没摆）', hit: () => false });
      continue;
    }
    const s = spec(it);
    const b = {
      x: it.x,
      y: it.y,
      c: Math.cos(((it.rot || 0) * Math.PI) / 180),
      s: Math.sin(((it.rot || 0) * Math.PI) / 180),
    };
    if (g.bed)
      /* 能下人 = 床的长边旁边（中段）站得住 */
      for (const k of [-1, 1])
        goals.push({
          label: g.ref + ' 床' + (k < 0 ? '一' : '另一') + '侧',
          bed: g.ref + '@' + it.uid,
          sides: g.bed,
          hit: (x, y) => {
            const [u, v] = local(b, x, y);
            return u * k > s.w / 2 && u * k < s.w / 2 + 2 && Math.abs(v) < s.d / 4;
          },
        });
    else
      goals.push({
        label: g.ref,
        need: g.need, // 步入式衣帽间里两排衣服之间本来就只有 50 多
        hit: (x, y) => {
          const [u, v] = local(b, x, y);
          return Math.hypot(Math.max(Math.abs(u) - s.w / 2, 0), Math.max(Math.abs(v) - s.d / 2, 0)) < 1.9;
        },
      });
  }
  const best = goals.map(() => 0);
  for (const cm of [30, 40, 50, 55, 61, 66, 71, 76, 91]) {
    const seen = flood(cm / 30.48 / 2);
    goals.forEach((g, n) => {
      for (let k = 0; k < seen.length; k++)
        if (seen[k] && g.hit(x0 + ((k % W) + 0.5) * G, y0 + (Math.floor(k / W) + 0.5) * G)) {
          best[n] = cm;
          break;
        }
    });
  }
  return goals.map((g, n) => ({ label: g.label, need: g.need, bed: g.bed, sides: g.sides, cm: best[n] }));
}

const flowOf = (story) => ({
  name: 'scene-' + story.id,
  title: story.who,
  run: async (t) => {
    const scene = (await import('../scenes/' + story.id + '.mjs')).default;
    /* 要买的几件从现成布置里拿出来，其余当「已经搬进来的」随备份文件导入 */
    const rest = scene.items.map((i) => ({ ...i }));
    const buy = story.buy.map((k) => {
      const [lv, ref] = k.includes('/') ? k.split('/') : [undefined, k];
      const n = rest.findIndex((i) => i.ref === ref && (!lv || i.lv === lv));
      if (n < 0) throw new Error('场景里没有 ' + k);
      return rest.splice(n, 1)[0];
    });
    const dir = join(root, 'work', 'e2e-tmp');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, story.id + '.json');
    writeFileSync(
      file,
      JSON.stringify({
        miniden: 'backup',
        doc: scene.doc,
        furniture: { items: rest.map((i, k) => ({ uid: k + 1, ...i })), customCat: scene.customCat || [], unit: 'ft' },
      })
    );

    await t.step(scene.doc.name + '：选文件导入', story.who);
    await t.setFiles('#fileDoc', [file]);
    await t.waitFor(`getComputedStyle(document.querySelector('#docModal')).display!=='none'`, 8000, '导入确认框');
    await t.click('#docOk');
    await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID && state.items.length===${rest.length}`, 10000, '导入完成');
    await t.shot('moved-in');

    let lv = null;
    const goLevel = async (id) => {
      if (!id || id === lv) return;
      await t.eval(`(()=>{switchLevel(${JSON.stringify(id)}, true); fit2DToContent();})()`);
      await t.waitFor(`DOC.level===${JSON.stringify(id)}`, 5000, '切到 ' + id);
      lv = id;
    };
    const off = [];
    for (const b of buy) {
      await goLevel(b.lv);
      const nm = await t.eval(`(CATALOG.find(c=>c.id===${JSON.stringify(b.ref)})||{}).name`);
      await t.step('买一件：' + nm, '搜索 → 点卡片 → 转方向 → 拖到位');
      await t.type('#catSearch', nm.split(/[ ·]/)[0]);
      const card = `.catCard:has(.ph[data-thumb="${b.ref}"])`;
      await t.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 8000, '搜得到 ' + b.ref);
      const n0 = await t.eval('state.items.length');
      await t.click(card);
      await t.waitFor(`state.items.length===${n0 + 1}`, 6000, b.ref + ' 摆进来');
      const uid = await t.eval('state.items[state.items.length-1].uid');
      const at = () =>
        t.eval(`(()=>{const i=state.items.find(x=>x.uid===${uid});return {x:i.x,y:i.y,rot:i.rot||0};})()`);
      /* 抓哪儿：先抓中心；中心点不中它（L 形沙发空着的拐角、餐桌正上方的吊灯）就往旁边找一处露出来的 */
      const drag = async (q, steps) => {
        const [dx, dy] =
          await t.eval(`(()=>{const i=state.items.find(x=>x.uid===${uid}),s=itemSpec(i),r=(i.rot||0)*Math.PI/180;
          for(const [a,b] of [[0,0],[0,-.35],[.35,0],[-.35,0],[.35,.3],[-.35,-.3]]){
            const u=a*s.w/30.48,v=b*s.d/30.48,x=u*Math.cos(r)-v*Math.sin(r),y=u*Math.sin(r)+v*Math.cos(r);
            const m=new DOMPoint((i.x+x)*S,(i.y+y)*S).matrixTransform(svg2d.getScreenCTM()),f=(document.elementFromPoint(m.x,m.y)||document.body).closest('.furn');
            if(f && +f.dataset.uid===i.uid) return [x,y];}
          return [0,0];})()`);
        await t.drag(await t.planPoint(q.x + dx, q.y + dy), await t.planPoint(b.x + dx, b.y + dy), { steps });
      };
      let p = await at();
      await drag(p, 14);
      /* 靠墙会自己转向；还不对就按「转 90°」，转完再挪正 */
      for (let k = 0; k < 4 && ((((await at()).rot - b.rot) % 360) + 360) % 360 > 1; k++) await t.click('#pRot90');
      p = await at();
      if (Math.hypot(p.x - b.x, p.y - b.y) > 0.4) await drag(p, 8);
      p = await at();
      if (Math.hypot(p.x - b.x, p.y - b.y) > 0.8 || p.rot % 360 !== b.rot % 360)
        off.push(
          `${b.ref} 想放 (${b.x.toFixed(1)}, ${b.y.toFixed(1)}) ${b.rot}° 落在 (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) ${p.rot}°`
        );
    }
    await t.type('#catSearch', '');
    t.assert('scene-' + story.id + '-placed', !off.length, off.join('；') || `${buy.length} 件都落在想放的地方`);

    await t.step('动线：从门口走得到床边、沙发、灶台吗');
    for (const w of story.walk) {
      await goLevel(w.lv);
      const why = await t.eval(
        `(()=>{drawFurniture();return [...furnWhy].map(([u,r])=>{const i=state.items.find(x=>x.uid===u);return i.ref+'：'+r.join('、');});})()`
      );
      const tag = 'scene-' + story.id + (w.lv ? '-' + w.lv : '') + (w.to[0].ref === 'uppland3' ? '-west' : '');
      t.assert(tag + '-no-clash', !why.length, why.join('；') || '没有标红的家具');
      const got = await t.eval(`(${walkProbe})(${JSON.stringify(w)})`);
      const bad = got.filter((g) => !g.bed && g.cm < (g.need || 61));
      for (const id of new Set(got.filter((g) => g.bed).map((g) => g.bed))) {
        const sides = got.filter((g) => g.bed === id);
        if (sides.filter((g) => g.cm >= 50).length < sides[0].sides) bad.push(...sides.filter((g) => g.cm < 50));
      }
      t.assert(
        tag + '-walkable',
        !bad.length,
        (bad.length ? '过不去：' + bad.map((g) => g.label).join('、') + ' · ' : '') +
          '最窄处 cm：' +
          got.map((g) => g.label + ' ' + (g.cm >= 91 ? '≥91' : g.cm)).join(' · ')
      );
      await t.shot('plan' + (w.lv ? '-' + w.lv : ''));
    }

    await t.step('钱够不够：打开清单、填预算 $' + story.budget);
    await t.type('#plBudgetIn', String(story.budget));
    await t.key('Enter', 'Enter', 13);
    const money = await t.eval(
      `({b:(budgetNow('usd')||{}).v, left:document.querySelector('#plBudgetLeft').textContent, tot:document.querySelector('#totals').textContent.replace(/\\s+/g,' ').trim()})`
    );
    t.assert(
      'scene-' + story.id + '-budget',
      money.b === story.budget && /还剩/.test(money.left),
      JSON.stringify(money)
    );

    await t.step('按 3 走进屋里看看');
    if (story.walk[0].lv) await goLevel(story.walk[0].lv);
    await t.eval('document.activeElement&&document.activeElement.blur()');
    await t.key('3', 'Digit3', 51);
    await t.waitFor(`state.view==='fp' && three && three.staticGroup && !geoDirty3D`, 40000, '3D 建好');
    await t.key('w', 'KeyW', 87);
    const inside = await t.evalRetry(
      `(()=>{const c=three.cam.position, r=roomAtPt([c.x,c.z]), f=fpForward();
        const see=state.items.filter(i=>onCurLevel(i)&&!isBuiltIn(itemSpec(i))).filter(i=>{const dx=i.x-c.x,dz=i.y-c.z,d=Math.hypot(dx,dz);return d>2&&d<25&&(dx*f.x+dz*f.z)/d>0.8;}).length;
        return {in:!!r || GEO_PTS.pointInPoly([c.x,c.z], floorPts()), y:+(c.y-curElev()).toFixed(2), room:r&&r.label, see};})()`
    );
    t.assert(
      'scene-' + story.id + '-inside',
      inside.in &&
        inside.y > 4.8 &&
        inside.y < 5.8 &&
        !/garage|closet|bath|hall|mech/i.test(inside.room || '') &&
        inside.see >= 3,
      '第一眼：' + JSON.stringify(inside)
    );
    await t.shot('inside');
    await t.key('1', 'Digit1', 49);

    await t.step('真刷新：都还在');
    const before = await t.eval(`JSON.stringify([state.items.length, DOC.walls.length, budgetNow('usd').v])`);
    await t.eval('STORE.flush&&STORE.flush()');
    await t.reload();
    const after = await t.eval(`JSON.stringify([state.items.length, DOC.walls.length, (budgetNow('usd')||{}).v])`);
    t.assert('scene-' + story.id + '-reload', before === after, before + ' → ' + after);
  },
});

/* 不靠现成数据：普通用户从空白画出两层小房子，自己点出挑空、玻璃栏杆、8 尺玻璃门 */
const drawTwoStorey = {
  name: 'scene-draw-two-storey',
  title:
    '从空白画两层小房子：围墙 → 加一层 → 隔出一间标成「挑空」→ 栏杆换玻璃 → 开门换成 8 尺玻璃门 → 3D 里上下通高、看得见栏杆 → 真撤销 / 重做 → 真刷新还在',
  run: async (t) => {
    await t.step('新建空白户型，画一圈外墙');
    await t.click('#btnPlanNew');
    await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
    const cv = await t.eval(
      `(()=>{const P=floorPts(),x=P.map(p=>p[0]),y=P.map(p=>p[1]);return {x1:Math.min(...x)+1,y1:Math.min(...y)+1,x2:Math.max(...x)-1,y2:Math.max(...y)-1};})()`
    );
    const at = async (x, y) => t.click(await t.planPoint(x, y));
    const mx = (cv.x1 + cv.x2) / 2;
    const my = (cv.y1 + cv.y2) / 2;
    await t.click('#btnWallEdit');
    await t.waitFor('wallEdit.on', 5000, '改户型');
    await t.click('#wtoolSeg button[data-t="wall"]');
    for (const [x, y] of [
      [cv.x1, cv.y1],
      [cv.x2, cv.y1],
      [cv.x2, cv.y2],
      [cv.x1, cv.y2],
      [cv.x1, cv.y1],
    ])
      await at(x, y);
    await t.waitFor(`DOC.walls.length===4 && wallEdit.drawPts.length===0`, 6000, '外墙收口');

    await t.step('加一层，在二层中间画一条分区线（不砌墙，临空的那一边）');
    await t.click('#lvAddUp');
    await t.waitFor(`DOC.levels && DOC.levels.length===2 && DOC.walls.length===4`, 6000, '二层');
    const up = await t.eval('DOC.level');
    await t.click('#wtoolSeg button[data-t="room"]');
    await at(mx - 2, my);
    await t.waitFor(`selRoom() && selRoom().poly`, 6000, '选中整层这一间');
    await t.click('#rmVoidSplit');
    await t.waitFor(`wallEdit.tool==='zone'`, 4000, '分区线工具');
    await at(mx, cv.y1);
    await at(mx, cv.y2);
    await t.waitFor(`(DOC.dividers||[]).length===1`, 6000, '分区线');

    await t.step('点左边那间 → 楼板选「挑空」');
    await t.click('#wtoolSeg button[data-t="room"]');
    await at((cv.x1 + mx) / 2, my);
    await t.waitFor(`selRoom() && selRoom().poly`, 6000, '选中左边那间');
    const area0 = await t.eval(`voidRooms(DOC.level).length`);
    await t.click('#rmVoid button[data-v="1"]');
    const v = await t.eval(
      `({n:voidRooms(DOC.level).length, sym:document.querySelectorAll('#svg2d .voidSym').length})`
    );
    t.assert('two-storey-void', area0 === 0 && v.n === 1 && v.sym === 1, JSON.stringify(v));

    await t.step('右边外墙开一扇门，换成 8 尺玻璃门');
    await t.click('#wtoolSeg button[data-t="door"]');
    await at(cv.x2, my);
    await t.waitFor(`DOC.doors.length===1`, 6000, '门');
    await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='door'`, 3000, '选中门');
    await t.click('#dHSeg button[data-h="8"]');
    await t.click('#dPanelIcons button[data-v="glass"]');
    const d = await t.eval(`({h:DOC.doors[0].h, panel:DOC.doors[0].panel})`);
    t.assert('two-storey-glass-door', d.h === 8 && d.panel === 'glass', JSON.stringify(d));

    await t.step('挑空临空的那一边已经自动出了栏杆：换成玻璃');
    await t.click('#wtoolSeg button[data-t="room"]');
    await at((cv.x1 + mx) / 2, my + 1.5);
    await t.waitFor('selRoom()', 4000, '再选中挑空');
    await t.click('#rmRail button[data-v="glass"]');
    const r = await t.eval(
      `railRuns().map(q=>({len:+Math.hypot(q.a[0]-q.b[0],q.a[1]-q.b[1]).toFixed(1),style:q.style}))`
    );
    t.assert('two-storey-rail', r.length === 1 && r[0].style === 'glass' && r[0].len > 2, JSON.stringify(r));
    await t.shot('two-storey-plan');

    await t.step('3D：站在一层挑空下面抬头，看到的是二层的天花');
    const heads = async () =>
      t.eval(`(()=>{three.scene.updateMatrixWorld(true);const up=(x,y)=>{const h=new THREE.Raycaster(new THREE.Vector3(x,5,y),new THREE.Vector3(0,1,0)).intersectObject(three.staticGroup,true)[0];return h?+h.point.y.toFixed(1):null;};
        let rail=0;three.staticGroup.traverse(o=>{if(o.isMesh&&o.material===(three._railM||{}).glass)rail++;});
        return {under:up(${(cv.x1 + mx) / 2},${my}),beside:up(${(cv.x2 + mx) / 2},${my}),rail,l2:levelElev(${JSON.stringify(up)})};})()`);
    await t.click('#wDone');
    await t.click('#lvBtns button[data-lv="lv1"]');
    await t.click('#btnFP');
    await t.waitFor(`state.view==='fp' && three && three.staticGroup && !geoDirty3D`, 30000, '3D 建好');
    const h1 = await heads();
    t.assert('two-storey-open-above', h1.under > h1.l2 + 5 && h1.beside < h1.l2 && h1.rail > 0, JSON.stringify(h1));
    await t.shot('two-storey-inside');
    await t.click('#btn2d');

    await t.step('真 ⌘Z 一步步退：玻璃 → 竖条；真 ⌘⇧Z 回来；真刷新');
    await t.click(`#lvBtns button[data-lv="${up}"]`);
    await t.key('z', 'KeyZ', 90, 2);
    const u = await t.eval(
      `(voidOf=>voidOf&&(voidOf.rail||'bars'))((LV.levelContentOf(DOC,${JSON.stringify(up)})||DOC).rooms.find(r=>r.void))`
    );
    await t.key('z', 'KeyZ', 90, 10);
    const back = `(()=>{const c=DOC.level===${JSON.stringify(up)}?DOC:LV.levelContentOf(DOC,${JSON.stringify(up)});const v=c.rooms.find(r=>r.void);return JSON.stringify([v&&v.rail,c.doors[0]&&c.doors[0].h,c.doors[0]&&c.doors[0].panel,SCHEMA.Project.validate(DOC).length]);})()`;
    const redo = await t.eval(back);
    await t.eval('STORE.flush&&STORE.flush()');
    await t.reload();
    const after = await t.eval(back);
    t.assert(
      'two-storey-undo-redo-reload',
      u === 'bars' && redo === after && after === JSON.stringify(['glass', 8, 'glass', 0]),
      `撤销后 ${u} · 重做 ${redo} · 刷新 ${after}`
    );
  },
};

export const SCENE_FLOWS = STORIES.map(flowOf).concat(drawTwoStorey);
