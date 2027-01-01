/* E21 E2E 流程定义（配合 scripts/e2e.mjs）
 *
 * 口径：
 *  - 一律 plan-independent：坐标从运行时派生（FLOORPTS / LABELS / 元素 rect），不写死某个户型
 *  - 走真实输入：CDP Input.dispatchMouseEvent / dispatchKeyEvent → isTrusted=true，
 *    经过浏览器输入管线（pointer capture、hover、focus、dblclick、真实 confirm()、真实文件选择）
 *  - 每条流程自己收尾（删掉加的东西）；驱动层结束后还会真实刷新一次
 */

import { readFileSync, writeFileSync } from 'node:fs';

async function planCenter(t) {
  const p = await t.eval(
    `(()=>{const P=FLOORPTS;let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;
      for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}
      return [(x1+x2)/2,(y1+y2)/2];})()`
  );
  return { x: p[0], y: p[1] };
}

/* 两个流程都要用的第二层工具条 / 户型切换（#btnMore 是开关：只在关着的时候点） */
async function ensureProTools(t) {
  // 判展开必须读真正被 display:none 的那个容器：子元素的计算 display 不继承父级的 none
  const open = await t.eval(`getComputedStyle(document.querySelector('#proTools')).display!=='none'`);
  if (open) return;
  await t.click('#btnMore');
  await t.waitFor(`getComputedStyle(document.querySelector('#proTools')).display!=='none'`, 5000, '「文件 ▾」展开');
}
async function pickPlan(t, id) {
  // BUILTIN_PLAN_ID / 生成的 id 都是页面里的名字，Node 侧要先取回来再传进去
  return t.eval(
    `(()=>{const s=document.querySelector('#planSel'); s.value=${JSON.stringify(id)};` +
      `s.dispatchEvent(new Event('change',{bubbles:true}));})()`
  );
}

const stateOf = (t) =>
  t.eval(
    `({items: state.items.length, view: state.view, unit: state.unit, cur: curNow(),
       walls: DOC.walls.length, fixtures: DOC.fixtures.length, doors: DOC.doors.length,
       imported: docImported(), selected: selected, undo: undoRing.length})`
  );

export const FLOWS = [
  {
    name: 'startup',
    title: '打开即是可用状态（目录全、缩略图已渲、无预置冲突）',
    run: async (t) => {
      await t.step('读取初始状态');
      const s = await stateOf(t);
      // 缩略图是 IO + 每帧分批渲的（真实时间下需要等它跑完）；等「可见卡片全部渲完」
      await t
        .waitFor(
          `(()=>{const v=[...document.querySelectorAll('.catCard')].filter(k=>{const b=k.getBoundingClientRect();return b.height>20&&b.top<innerHeight&&b.bottom>0;});
            return v.length>0 && v.every(k=>k.querySelector('.ph.has'));})()`,
          15000,
          '可见卡片缩略图渲完'
        )
        .catch(() => {});
      const c = await t.eval(
        `(()=>{const cards=[...document.querySelectorAll('.catCard')];
          const vis=cards.filter(k=>{const b=k.getBoundingClientRect();return b.height>20&&b.top<innerHeight&&b.bottom>0;});
          const done=vis.filter(k=>k.querySelector('.ph.has')).length;
          return {cards:cards.length, catalog:catCardsN(CATALOG), vis:vis.length, thumbs:done,
           seeded:((JSON.parse(document.querySelector('#miniden-plan').textContent).layout||{}).items||[]).length,
           red:document.querySelectorAll('#furn .furn.overlap').length,
           why:[...document.querySelectorAll('#furn .furn')].filter(g=>g.querySelector('[stroke="#e05656"]')).map(g=>(g.querySelector('title')||{}).textContent||'').join(' | '),
           title:document.title, sub:document.querySelector('#titleSub').textContent};})()`
      );
      t.assert('startup-catalog-cards', c.cards === c.catalog, `卡片 ${c.cards} = 目录 ${c.catalog} 款`);
      t.assert(
        'startup-thumbs-visible-rendered',
        c.vis >= 4 && c.thumbs === c.vis,
        `可见卡片 ${c.vis} 张，缩略图已渲 ${c.thumbs} 张`
      );
      t.assert('startup-layout-seeded', s.items === c.seeded, `家具 ${s.items} = 户型内置布局 ${c.seeded}`);
      t.assert('startup-view-2d', s.view === '2d', 'view=' + s.view);
      // S18 之后红框不只是「重叠」（还有插进墙里 / 挡住门 / 压在楼梯上）：这条断的是「内置布局里家具互不重叠」
      t.assert('startup-no-overlap', c.red === 0, `初始互相重叠的家具 ${c.red} 件`);
      t.info('startup-red-other', c.why || '无');
      t.info('startup-title', c.title + ' · ' + c.sub);
      await t.shot('startup');
    },
  },

  {
    name: 'first-run',
    title: '首次打开的引导卡：出现 → 三条路 → 关一次就不再出现',
    run: async (t) => {
      // 这张卡只在「什么都没存过 + 干净 profile」时出现；驱动层默认会替流程把它关掉，
      // 本流程自己接手。
      t.keepFirstRun = true;
      await t.freshState();
      const vis = await t.firstRunVisible();
      t.assert('firstrun-visible', vis, '清掉存档 + 刷新后引导卡出现');
      const r = await t.rectOf('#firstRun').catch(() => null);
      t.assert(
        'firstrun-size',
        !!r && r.w >= 240 && r.h >= 140,
        r ? Math.round(r.w) + '×' + Math.round(r.h) + 'px' : '不在视口'
      );
      const top = await t.eval(
        `(()=>{const e=document.querySelector('#firstRun');const r=e.getBoundingClientRect();
          const hit=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
          return hit ? (hit.id||hit.className||hit.tagName)+'|inside='+(e.contains(hit)||hit===e) : 'null';})()`
      );
      t.assert('firstrun-topmost', /inside=true$/.test(String(top)), '画布中心最上层元素=' + top);
      const paths = await t.eval(
        `(()=>[...document.querySelectorAll('#firstRun .frRow')].map(p=>p.querySelector('b').textContent.trim()))()`
      );
      t.assert('firstrun-three-paths', Array.isArray(paths) && paths.length === 3, paths.join(' / '));
      await t.shot('firstrun');

      await t.step('走「从空白开始画」');
      await t.click('#frBlank');
      await t.waitFor(
        `!document.querySelector('#firstRun') || getComputedStyle(document.querySelector('#firstRun')).display==='none'`,
        6000,
        '引导卡关闭'
      );
      t.assert(
        'firstrun-blank-plan',
        await t.eval(`PLAN_ID!==BUILTIN_PLAN_ID && effWalls().length===0`),
        '切到一份空白户型'
      );
      /* F5（facelift §2.9.1）：不再自动进改户型 —— 画布中间的空状态卡接手；点「画外墙」= 改户型 + 画墙工具 */
      t.assert(
        'firstrun-empty-card',
        await t.eval(`wallEdit.on===false && getComputedStyle(document.querySelector('#emptyCard')).display!=='none'`),
        '空状态卡「这份户型还没有墙」出现'
      );
      await t.click('#ecDraw');
      t.assert(
        'firstrun-edit-on',
        await t.eval(
          `wallEdit.on===true && wallEdit.area==='build' && wallEdit.tool==='wall' && getComputedStyle(document.querySelector('#emptyCard')).display==='none'`
        ),
        '点「画外墙」进了「改户型 → 画墙」，空状态卡让位'
      );
      const hint = await t.eval(
        `(()=>{const h=document.querySelector('#wMsg'); if(!h) return '';
          const cs=getComputedStyle(h); const r=h.getBoundingClientRect();
          return (cs.display==='none'||r.width<8)?'':h.textContent.trim();})()`
      );
      t.assert('firstrun-edit-hint-visible', String(hint).length > 8, String(hint).slice(0, 70));
      await t.shot('firstrun-blank');

      await t.step('刷新后不再出现（一次性）');
      await t.reload();
      t.assert('firstrun-once', (await t.firstRunVisible()) === false, '已关过的引导卡不会反复弹');
      // 复位：引导卡写下的 md_firstRun 与刚建的空白户型一起清掉，不影响后面的流程
      await t.freshState();
    },
    // 本流程自己已经 freshState() 复位过了，驱动层不用再刷新一次（一次真实刷新 ≈ 十几秒）
    noReload: true,
  },

  {
    name: 'from-scratch',
    title: '彻底的从零开始：空白户型 → 画一圈墙（含窗与门洞）→ 放门 → 放洁具 → 放家具 → 3D → 真实刷新后还在',
    run: async (t) => {
      /* 这条流程断的是产品承诺本身：一个没有图纸、也没有内置户型的人，从一张空白画布开始，
         在界面里把房子画出来、装上门 / 窗 / 洁具 / 家具，在 3D 里看见它，刷新后它还在。
         以前每条流程都跑在内置户型上（打开就有一整套房 + 门 + 洁具），所以这条路径
         从来没有被真实输入测过。坐标全部从空白画布派生 ⇒ plan-independent。 */
      /* 先记下内置户型现在的样子：切回来要与它逐项一样（S24c #93 之后才写得对——以前断言是「家具 > 0」，
         公开入口的内置户型本来一件家具都没有，那条断言之所以能过，是因为从零建的那份户型的家具漏了过去，正是 #93） */
      const b0 = await t.eval(`({walls:effWalls().length, doors:effDoors().length, items:state.items.length})`);
      await t.step('新建空白户型（左上角户型 ▾ → 新建空白户型）');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const z0 = await t.eval(
        `({id:PLAN_ID, walls:DOC.walls.length, win:DOC.windows.length, doors:DOC.doors.length,` +
          `fx:DOC.fixtures.length, items:state.items.length})`
      );
      t.assert(
        'zero-blank-start',
        z0.walls === 0 && z0.win === 0 && z0.doors === 0 && z0.fx === 0 && z0.items === 0,
        `墙${z0.walls} 窗${z0.win} 门${z0.doors} 洁具${z0.fx} 家具${z0.items}（真空起点）`
      );
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const W = cv.x2 - cv.x1,
        H = cv.y2 - cv.y1;
      const A = [cv.x1 + W * 0.2, cv.y1 + H * 0.2],
        B = [cv.x2 - W * 0.2, cv.y1 + H * 0.2],
        C = [cv.x2 - W * 0.2, cv.y2 - H * 0.2],
        D = [cv.x1 + W * 0.2, cv.y2 - H * 0.2];
      const RW = B[0] - A[0],
        RH = C[1] - A[1];

      await t.step('画一圈外墙：底边中间一段是窗，顶边中间一段是门洞');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const piece = async (type, p, q) => {
        await t.eval(`document.querySelector('#wType').value=${JSON.stringify(type)}`);
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段墙提交');
      };
      await piece('w', A, [A[0] + RW * 0.25, A[1]]);
      await piece('g', [A[0] + RW * 0.25, A[1]], [B[0] - RW * 0.25, A[1]]);
      await piece('w', [B[0] - RW * 0.25, A[1]], B);
      await piece('w', B, C);
      const O1 = [A[0] + RW * 0.625, C[1]],
        O2 = [A[0] + RW * 0.375, D[1]]; // 门洞占顶边 25% ⇒ 约 90cm 开口
      await piece('w', C, O1);
      await piece('d', O1, O2);
      await piece('w', O2, D);
      await piece('w', D, A);
      const room = await t.eval(
        `(()=>{const w=DOC.walls.filter(e=>e.src==='user');` +
          `return {n:w.length, opening:w.filter(e=>e.kind==='opening').length,` +
          `win:DOC.windows.filter(e=>e.src==='user').length, fp:floorPts().length};})()`
      );
      t.assert(
        'zero-room-drawn',
        room.n === 7 && room.opening === 1 && room.win === 1,
        `墙 ${room.n} 段（含 ${room.opening} 段门洞）· 窗 ${room.win} 段`
      );
      t.assert('zero-floor-follows-drawing', room.fp >= 4, `地板轮廓 ${room.fp} 个点（跟着画的墙走）`);
      await t.shot('zero-room');

      await t.step('放门：门工具点门洞');
      await t.click('#wtoolSeg button[data-t="door"]');
      await t.waitFor(`wallEdit.tool==='door'`, 5000, 'tool=door');
      const mid = await t.eval(
        `(()=>{const o=DOC.walls.filter(e=>e.src==='user'&&e.kind==='opening')[0];` +
          `return o?[(o.geom.x1+o.geom.x2)/2,(o.geom.y1+o.geom.y2)/2]:null;})()`
      );
      if (mid) await t.click(await t.planPoint(mid[0], mid[1]));
      await t.waitFor(`DOC.doors.length===1`, 8000, '门放上');
      const door = await t.eval(`(()=>{const d=DOC.doors[0];return d?{w:d.width,kind:d.kind}:null;})()`);
      t.assert(
        'zero-door-on-opening',
        !!door && door.kind === 'swing' && door.w > 1,
        door ? `门宽 ${door.w.toFixed(2)}ft · kind=${door.kind}` : '门没放上'
      );
      await t.shot('zero-door');

      await t.step('放洁具：马桶 + 洗手盆 + 镜子（镜子自动贴墙）');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.waitFor(`wallEdit.tool==='fx'`, 5000, 'tool=fx');
      const fxAt = async (type, fx, fy) => {
        await t.eval(`document.querySelector('#fxType').value=${JSON.stringify(type)}`);
        await t.click(await t.planPoint(fx, fy));
        await t.waitFor(`DOC.fixtures.length>=${fxAt.n}`, 6000, '洁具放上');
      };
      fxAt.n = 1;
      await fxAt('toilet', A[0] + RW * 0.12, A[1] + RH * 0.18);
      fxAt.n = 2;
      await fxAt('basin', A[0] + RW * 0.4, A[1] + RH * 0.1);
      fxAt.n = 3;
      // 贴墙吸附半径 = min(1.0, 20/屏幕每英尺像素)：视野大 → 半径小，点击必须落在半径内
      const snapIn = await t.eval(`Math.min(0.35, 10/(document.querySelector('#svg2d').getScreenCTM().a*S))`);
      await fxAt('mirror', A[0] + snapIn, (A[1] + D[1]) / 2);
      const fx = await t.eval(
        `(()=>{const u=DOC.fixtures.filter(f=>f.src==='user');` +
          `return {n:u.length, types:u.map(f=>f.t).join(','), mirRot:(u.find(f=>f.t==='mirror')||{}).rot};})()`
      );
      t.assert('zero-fixtures-placed', fx.n === 3 && fx.types === 'toilet,basin,mirror', fx.types);
      t.assert('zero-mirror-snapped', fx.mirRot != null, '镜子 rot=' + fx.mirRot + '（贴到画的墙上）');
      await t.shot('zero-fixtures');

      await t.step('放家具：真实点目录卡片，再拖进房间');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
      const n0 = await t.eval(`state.items.length`);
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${n0 + 1}`, 6000, '家具数 +1');
      const it = await t.eval(
        `(()=>{const i=state.items[state.items.length-1];return {uid:i.uid,ref:i.ref,x:i.x,y:i.y};})()`
      );
      await t.drag(await t.planPoint(it.x, it.y), await t.planPoint(A[0] + RW * 0.45, A[1] + RH * 0.55), { steps: 14 });
      const at = await t.eval(`(()=>{const i=state.items.find(x=>x.uid===${it.uid});return [i.x,i.y];})()`);
      t.assert(
        'zero-furniture-inside-room',
        at[0] > A[0] && at[0] < B[0] && at[1] > A[1] && at[1] < D[1],
        `${it.ref} 落在 (${at[0].toFixed(1)}, ${at[1].toFixed(1)})，房间 x[${A[0].toFixed(1)}…${B[0].toFixed(1)}] y[${A[1].toFixed(1)}…${D[1].toFixed(1)}]`
      );
      await t.shot('zero-furniture');

      await t.step('进 3D：画的墙立到顶，家具在场景里');
      await t.click('#btnDoll');
      await t.waitFor(`three && three.staticGroup && !geoDirty3D`, 25000, '3D 场景就绪');
      const stand = await t.eval(
        `(()=>{const x=${A[0]},y=${(A[1] + D[1]) / 2};` +
          `three.staticGroup.updateMatrixWorld(true);` +
          `const rc=new THREE.Raycaster();rc.set(new THREE.Vector3(x,CEIL_H+1.5,y),new THREE.Vector3(0,-1,0));` +
          `const h=rc.intersectObjects(three.staticGroup.children,true);` +
          `return h.length?{y:h[0].point.y,dx:Math.abs(h[0].point.x-x),dz:Math.abs(h[0].point.z-y)}:null;})()`
      );
      t.assert(
        'zero-3d-wall-stands',
        !!stand && stand.y > 1.0 && stand.dx < 1.2 && stand.dz < 1.2,
        stand ? `左墙命中于 y=${stand.y.toFixed(2)}ft` : '3D 里没有这段墙'
      );
      const fmap = await t.eval(`three.furnMap ? three.furnMap.size : -1`);
      t.assert('zero-3d-furniture', fmap === 1, 'furnMap=' + fmap);
      await t.shot('zero-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');

      await t.step('真实刷新：从零建的那份还在，而且仍是当前户型');
      await t.reload();
      await t.waitForReady();
      const after = await t.eval(
        `({id:PLAN_ID, walls:DOC.walls.filter(e=>e.src==='user').length, doors:DOC.doors.length,` +
          `fx:DOC.fixtures.filter(f=>f.src==='user').length, items:state.items.length,` +
          `plans:PLAN_REG.plans.length, active:PLAN_REG.active})`
      );
      t.assert(
        'zero-survives-real-reload',
        after.walls === 7 && after.doors === 1 && after.fx === 3 && after.items === 1 && after.id === z0.id,
        `刷新后 墙${after.walls} 门${after.doors} 洁具${after.fx} 家具${after.items} · 当前户型=${after.id === z0.id ? '还是这份' : '被换了'}`
      );
      t.assert(
        'zero-registry-remembers',
        after.plans >= 2 && after.active === z0.id,
        '注册表 ' + after.plans + ' 份 · active 正确'
      );
      await t.shot('zero-after-reload');

      await t.step('切回内置户型：它没被这份房子碰到');
      const builtinId = await t.eval(`BUILTIN_PLAN_ID`);
      await pickPlan(t, builtinId);
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '切回内置');
      const bi = await t.eval(
        `({walls:effWalls().length, doors:effDoors().length, user:DOC.walls.filter(e=>e.src==='user').length, items:state.items.length})`
      );
      t.assert(
        'zero-builtin-untouched',
        bi.walls > 10 &&
          bi.doors > 0 &&
          bi.user === 0 &&
          bi.walls === b0.walls &&
          bi.doors === b0.doors &&
          bi.items === b0.items,
        `内置 墙${bi.walls} 门${bi.doors} 家具${bi.items}（新建之前 墙${b0.walls} 门${b0.doors} 家具${b0.items}）· 用户改动 ${bi.user} 处`
      );

      await t.step('清场：删掉这份从零建的户型（两步确认）');
      await ensureProTools(t);
      await pickPlan(t, z0.id);
      await t.waitFor(`PLAN_ID===${JSON.stringify(z0.id)}`, 8000, '切回那份房子');
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`!PLANS.hasPlan(PLAN_REG, ${JSON.stringify(z0.id)})`, 8000, '那份房子被删掉');
      t.assert(
        'zero-cleanup',
        (await t.eval(`PLAN_ID`)) === builtinId && (await t.eval(`PLAN_REG.plans.length`)) === after.plans - 1,
        '删完回到内置 · 注册表 ' + ((await t.eval(`PLAN_REG.plans.length`)) || '?') + ' 份'
      );
    },
  },

  {
    name: 'wall-edit',
    title: '编辑墙体：画一段墙 → 拖端点 → 删除',
    run: async (t) => {
      const before = await stateOf(t);
      const c = await planCenter(t);
      await t.step('进入「编辑墙体」');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      t.assert(
        'walledit-bar',
        await t.eval(`getComputedStyle(document.querySelector('#wallbar')).display!=='none'`),
        '工具条可见'
      );
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');

      await t.step('连续两点画一段墙');
      await t.click(await t.planPoint(c.x - 3, c.y + 4));
      await t.click(await t.planPoint(c.x + 1, c.y + 4));
      await t.key('Enter', 'Enter', 13); // 双击/回车结束
      await t.waitFor(`DOC.walls.length>${before.walls}`, 8000, '墙数 +1');
      const after = await stateOf(t);
      t.assert('wall-added', after.walls === before.walls + 1, `墙段 ${before.walls} → ${after.walls}`);
      await t.shot('wall-added');

      await t.step('切回「选择/调整」再选中它');
      // 画墙工具还开着时，点画布 = 继续画下一段，不是选中
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      // 画墙带磁吸（端点/墙线吸附），落点可能不是我给的那个坐标 → 一律回读真实几何再点中点
      const nw = await t.eval(
        `(()=>{const a=DOC.walls;const s=a[a.length-1];return {id:s.id,x1:s.geom.x1,y1:s.geom.y1,x2:s.geom.x2,y2:s.geom.y2};})()`
      );
      t.info(
        'wall-snapped',
        `实际落点 (${nw.x1.toFixed(2)},${nw.y1.toFixed(2)}) → (${nw.x2.toFixed(2)},${nw.y2.toFixed(2)})`
      );
      const mid = await t.planPoint((nw.x1 + nw.x2) / 2, (nw.y1 + nw.y2) / 2);
      await t.click({ x: mid.x, y: mid.y });
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='w'`, 6000, '选中墙段');
      const ends = await t.eval(
        `(()=>{const s=effWalls().find(w=>w._id===wallEdit.sel.id);return {x1:s.x1,y1:s.y1,x2:s.x2,y2:s.y2};})()`
      );
      const h = await t.rectOf('.wEnd[data-end="1"]');
      await t.drag({ x: h.x, y: h.y }, await t.planPoint(ends.x2, ends.y2 + 2), { steps: 14 });
      const ends2 = await t.eval(
        `(()=>{const s=effWalls().find(w=>w._id===wallEdit.sel.id);return {x1:s.x1,y1:s.y1,x2:s.x2,y2:s.y2};})()`
      );
      const dd = Math.hypot(ends2.x2 - ends.x2, ends2.y2 - ends.y2);
      t.assert('wall-endpoint-drag', dd > 0.5, `端点移动 ${dd.toFixed(2)}ft`);

      await t.step('删除这段墙');
      await t.click('#wDelete');
      await t.waitFor(`DOC.walls.length===${before.walls}`, 8000, '墙数复位');
      t.assert('wall-deleted', (await stateOf(t)).walls === before.walls, `回到 ${before.walls} 段`);
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
    },
  },

  {
    name: 'edit-in-3d',
    title: '编辑模式 × 3D 视图：工具条只属于 2D，快捷键不隔空改几何，3D 画面跟着数据走',
    run: async (t) => {
      const before = await stateOf(t);
      const c = await planCenter(t);
      await t.step('进入「编辑墙体」，画一段墙');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      await t.click(await t.planPoint(c.x - 3, c.y - 4));
      await t.click(await t.planPoint(c.x + 1, c.y - 4));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`DOC.walls.length>${before.walls}`, 8000, '墙数 +1');
      const nw = await t.eval(
        `(()=>{const s=DOC.walls[DOC.walls.length-1];return {id:s.id,x1:s.geom.x1,y1:s.geom.y1,x2:s.geom.x2,y2:s.geom.y2};})()`
      );
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const mx = (nw.x1 + nw.x2) / 2,
        my = (nw.y1 + nw.y2) / 2;
      const mid = await t.planPoint(mx, my);
      await t.click({ x: mid.x, y: mid.y });
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id===${JSON.stringify(nw.id)}`, 6000, '选中刚画的墙');
      t.assert(
        'edit-toolbar-in-2d',
        await t.eval(`getComputedStyle(document.querySelector('#wallbar')).display!=='none'`),
        '2D 编辑中：编辑工具条可见'
      );

      await t.step('切到 3D 俯瞰：刚画的墙要立起来');
      await t.click('#btnDoll');
      await t.waitFor(`three && three.staticGroup && !geoDirty3D`, 15000, '3D 场景就绪');
      const hit = await t.eval(
        `(()=>{three.staticGroup.updateMatrixWorld(true);const rc=new THREE.Raycaster();
         rc.set(new THREE.Vector3(${mx},CEIL_H+1.5,${my}),new THREE.Vector3(0,-1,0));
         const h=rc.intersectObjects(three.staticGroup.children,true);
         return h.length?{y:h[0].point.y}:null;})()`
      );
      t.assert(
        'drawn-wall-stands-in-3d',
        !!hit && hit.y > 1.0,
        hit ? '在墙的中点向下打射线，命中墙顶 y=' + hit.y.toFixed(2) + 'ft' : '3D 里没有这段墙'
      );
      t.assert(
        'edit-toolbar-disabled-in-3d',
        await t.eval(`[...document.querySelectorAll('#wtoolSeg button')].every(b=>b.disabled===(b.dataset.t!=='select')) &&
          getComputedStyle(document.querySelector('#modeNote')).display!=='none'`),
        'F1：3D 里改户型的画图工具变灰（「选择」照常能用）+ 提示卡「改户型要在 2D 平面里画」（不静默强切、也不藏起模式条）'
      );
      t.assert(
        'edit-mode-still-visible',
        await t.eval(`document.querySelector('#btnWallEdit').classList.contains('on')`),
        '「编辑墙体」按钮还亮着 = 模式可见（模式保留，工具条只是 2D 的）'
      );
      await t.shot('edit-in-3d');

      await t.step('在 3D 里按方向键：不该隔空改一段看不见的墙');
      const g0 = await t.eval(`JSON.stringify(entById(${JSON.stringify(nw.id)}).geom)`);
      const ring0 = await t.eval(`undoRing.length`);
      for (let i = 0; i < 3; i++) await t.key('ArrowRight', 'ArrowRight', 39);
      const g1 = await t.eval(`JSON.stringify(entById(${JSON.stringify(nw.id)}).geom)`);
      const ring1 = await t.eval(`undoRing.length`);
      t.assert(
        'edit-keys-inert-in-3d',
        g0 === g1 && ring1 === ring0,
        `连按三次 → 墙几何变化=${g0 !== g1} · 撤销环 ${ring0}→${ring1}（用户看不见 2D，改了就等于偷偷改）`
      );

      await t.step('在 3D 里按 Delete：不该静默删掉一段还立着的墙');
      await t.key('Delete', 'Delete', 46);
      await t.key('Backspace', 'Backspace', 8);
      const alive = await t.eval(
        `!!entById(${JSON.stringify(nw.id)}) && !DOC.hidden.walls.includes(${JSON.stringify(nw.id)})`
      );
      const ring2 = await t.eval(`undoRing.length`);
      t.assert(
        'edit-delete-in-3d-not-silent',
        alive === true && ring2 === ring0,
        `墙 ${nw.id} 还在文档里=${alive} · 撤销环 ${ring0}→${ring2}（旧版：文档里删了、3D 里那堵墙还立着）`
      );

      await t.step('回 2D：工具条回来，微调照常工作');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 6000, '回到 2D');
      t.assert(
        'edit-toolbar-back-in-2d',
        await t.eval(`getComputedStyle(document.querySelector('#wallbar')).display!=='none'`),
        '工具条原样回来'
      );
      await t.eval(`wallEdit.sel={kind:'w',id:${JSON.stringify(nw.id)}}`);
      const g2 = await t.eval(`JSON.stringify(entById(${JSON.stringify(nw.id)}).geom)`);
      await t.key('ArrowRight', 'ArrowRight', 39);
      const g3 = await t.eval(`JSON.stringify(entById(${JSON.stringify(nw.id)}).geom)`);
      t.assert('edit-nudge-works-in-2d', g2 !== g3, '2D 里方向键微调照常生效（对照组）');

      await t.step('收尾：删掉这段墙并退出编辑');
      await t.click('#wDelete');
      await t.waitFor(`DOC.walls.length===${before.walls}`, 8000, '墙数复位');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
      const after = await stateOf(t);
      t.assert(
        'edit-in-3d-cleanup',
        after.walls === before.walls && after.undo >= ring2,
        `墙数回到 ${before.walls} · 撤销环 ${after.undo}`
      );
    },
  },

  {
    name: 'fixture-tool',
    title: '洁具工具：放置 → 选中 → 方向键 1cm → 删除',
    run: async (t) => {
      const before = await stateOf(t);
      const c = await planCenter(t);
      await t.step('进入编辑墙体 → 洁具');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.waitFor(`wallEdit.tool==='fx'`, 5000, 'tool=fx');
      await t.eval(`document.querySelector('#fxType').value='toilet'`);
      await t.step('点击空地放一个马桶');
      await t.click(await t.planPoint(c.x, c.y - 3));
      await t.waitFor(`DOC.fixtures.length>${before.fixtures}`, 8000, '洁具数 +1');
      const fx = await t.eval(
        `(()=>{const f=DOC.fixtures[DOC.fixtures.length-1];return {id:f.id,t:f.t,x1:f.x1,y1:f.y1};})()`
      );
      t.assert('fixture-placed', fx.t === 'toilet', `放了 ${fx.t}（id=${fx.id}）`);
      await t.shot('fixture');

      await t.step('方向键微调 1cm');
      const hit = await t.rectOf(`.fxHit[data-fx="${fx.id}"]`);
      await t.click({ x: hit.x, y: hit.y });
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='fx'`, 6000, '选中洁具');
      await t.key('ArrowLeft', 'ArrowLeft', 37);
      const fx2 = await t.eval(`(()=>{const f=DOC.fixtures.find(x=>x.id===${JSON.stringify(fx.id)});return f.x1;})()`);
      const delta = Math.abs(fx2 - fx.x1);
      t.assert('fixture-nudge', delta > 0.02 && delta < 0.06, `左移 ${(delta * 30.48).toFixed(2)}cm`);

      await t.step('删除');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`DOC.fixtures.length===${before.fixtures}`, 8000, '洁具数复位');
      t.assert('fixture-deleted', (await stateOf(t)).fixtures === before.fixtures, `回到 ${before.fixtures} 件`);
      await t.click('#wDone');
    },
  },

  {
    name: 'counter-run',
    title: '台面工具：沿墙画一条 → 选中 → 改深度 → 放冰箱 → 删除（真实鼠标）',
    run: async (t) => {
      const runsBefore = await t.eval('DOC.runs.length');
      await t.step('进入编辑墙体 → 台面');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#decoToolSeg button[data-t="run"]');
      await t.waitFor(`wallEdit.tool==='run'`, 5000, 'tool=run');

      /* 选一条「身上没有内置洁具」的长实墙：台面带（偏移 0.9ft + 深 60cm）与任何洁具
         包围盒相交就换一条 —— 否则整条台面被洁具命中区盖住（洁具在台面之上，这是刻意的），
         后面的「点台面」就变成点洁具。选点策略，不是断言。 */
      await t.step('沿一条实墙点台面（起点 → 末点 → 再点末点结束）');
      const seg = await t.eval(
        `(()=>{const c=floorCentroid();const cands=[];` +
          `for(const w of effWalls()){if(w.t!=='w')continue;const L=Math.hypot(w.x2-w.x1,w.y2-w.y1);if(L<7)continue;` +
          `const ux=(w.x2-w.x1)/L,uy=(w.y2-w.y1)/L;let nx=-uy,ny=ux;` +
          `const mx=(w.x1+w.x2)/2,my=(w.y1+w.y2)/2;` +
          `if(nx*(c[0]-mx)+ny*(c[1]-my)<0){nx=-nx;ny=-ny;}` +
          `const len=Math.min(5,L-2);` +
          `const a=[mx-ux*len/2+nx*0.9,my-uy*len/2+ny*0.9],b=[mx+ux*len/2+nx*0.9,my+uy*len/2+ny*0.9];` +
          `const x1=Math.min(a[0],b[0])-0.2,x2=Math.max(a[0],b[0])+0.2,y1=Math.min(a[1],b[1])-0.2,y2=Math.max(a[1],b[1])+2.2;` +
          `const clash=DOC.fixtures.some(f=>f.x1<x2&&f.x2>x1&&f.y1<y2&&f.y2>y1);` +
          `cands.push({a,b,len,bl:L,clash});}` +
          `cands.sort((p,q)=>q.bl-p.bl);` +
          `return cands.find(k=>!k.clash)||null;})()`
      );
      t.assert(
        'counter-wall-found',
        !!seg,
        seg
          ? `选中 ${seg.bl.toFixed(1)}ft 的实墙（台面带 ${seg.len.toFixed(1)}ft 不与任何内置洁具重叠）`
          : '户型里没有「身上没有洁具」的 ≥7ft 实墙'
      );
      if (!seg) {
        await t.click('#wDone');
        return;
      }
      await t.click(await t.planPoint(seg.a[0], seg.a[1]));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '起点已落下');
      await t.click(await t.planPoint(seg.b[0], seg.b[1]));
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '末点已落下');
      await t.click(await t.planPoint(seg.b[0], seg.b[1]));
      await t.waitFor(`DOC.runs.length>${runsBefore}`, 8000, '台面数 +1');
      const run = await t.eval(
        `(()=>{const r=DOC.runs[DOC.runs.length-1];let L=0;` +
          `for(let i=0;i<r.path.length-1;i++)L+=Math.hypot(r.path[i+1][0]-r.path[i][0],r.path[i+1][1]-r.path[i][1]);` +
          `return {id:r.id,depth:r.depth,topH:r.topH,len:L};})()`
      );
      t.assert(
        'counter-drawn',
        Math.abs(run.len - seg.len) < 1.5,
        `台面长 ${run.len.toFixed(2)}ft（目标 ≈${seg.len.toFixed(2)}ft）`
      );
      t.assert(
        'counter-default-dims',
        Math.abs(run.depth * 30.48 - 60) < 2 && Math.abs(run.topH * 30.48 - 90) < 2,
        `默认深 ${(run.depth * 30.48).toFixed(1)}cm · 台面高 ${(run.topH * 30.48).toFixed(1)}cm`
      );
      await t.shot('counter');

      await t.step('切到「选择/调整」再点台面 → 必须选得中（以前 data-run 只在台面工具分支里认）');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const band = await t.eval(
        `(()=>{const r=DOC.runs.find(x=>x.id===${JSON.stringify(run.id)});const p=r.path;` +
          `const a=p[0],b=p[p.length-1],dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy);` +
          `const n=runNormal(dx,dy,a[0],a[1]),u=[dx/L,dy/L];` +
          `const q=[a[0]+u[0]*L*0.5+n[0]*0.8, a[1]+u[1]*L*0.5+n[1]*0.8];` +
          `const e=document.elementFromPoint(...(()=>{const ctm=svg2d.getScreenCTM();` +
          `const pt=new DOMPoint(q[0]*S,q[1]*S).matrixTransform(ctm);return [pt.x,pt.y];})());` +
          `return {q,under:e?(e.getAttribute('class')||e.tagName):'?'};})()`
      );
      t.info('counter-band-spot', `台面中点命中元素 = .${band.under}`);
      await t.click(await t.planPoint(band.q[0], band.q[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='run'`, 6000, '选中台面');
      t.assert(
        'counter-selectable-in-select',
        (await t.eval(`wallEdit.sel && wallEdit.sel.id===${JSON.stringify(run.id)}`)) === true,
        '选中模式下点台面 → 选中成功'
      );
      const ctlOn = await t.eval(`getComputedStyle(document.querySelector('#runCtl')).visibility!=='hidden'`);
      t.assert('counter-ctl-visible', ctlOn, '#runCtl 可见（上下文控件跟着选中对象走）');

      await t.step('把深度从 60cm 改成 75cm');
      await t.type('#runDepth', '75');
      await t.eval(`document.querySelector('#runDepth').dispatchEvent(new Event('change',{bubbles:true}))`);
      const d2 = await t.eval(`DOC.runs.find(r=>r.id===${JSON.stringify(run.id)}).depth`);
      t.assert('counter-depth-edited', Math.abs(d2 * 30.48 - 75) < 2, `深度 ${(d2 * 30.48).toFixed(1)}cm`);

      await t.step('选「冰箱」→ 点台面放模块（模块整块必须落在台面上）');
      await t.eval(
        `(()=>{const s=document.querySelector('#runModule');s.value='fridge';s.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      await t.click(await t.planPoint(band.q[0], band.q[1]));
      await t.waitFor(
        `((DOC.runs.find(r=>r.id===${JSON.stringify(run.id)})||{}).modules||[]).length===1`,
        8000,
        '模块 +1'
      );
      const mod = await t.eval(
        `(()=>{const r=DOC.runs.find(x=>x.id===${JSON.stringify(run.id)});const m=r.modules[0];let L=0;` +
          `for(let i=0;i<r.path.length-1;i++)L+=Math.hypot(r.path[i+1][0]-r.path[i][0],r.path[i+1][1]-r.path[i][1]);` +
          `return {at:m.at,w:m.w,type:m.type,len:L};})()`
      );
      t.assert(
        'counter-module-on-counter',
        mod.at - mod.w / 2 >= -0.01 && mod.at + mod.w / 2 <= mod.len + 0.01,
        `${mod.type} 中心沿台面 ${mod.at.toFixed(2)}ft · 宽 ${mod.w.toFixed(2)}ft · 台面 ${mod.len.toFixed(2)}ft（不悬出末端）`
      );
      await t.shot('counter-fridge');

      await t.step('Delete 删除台面');
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`DOC.runs.length===${runsBefore}`, 8000, '台面数复位');
      t.assert('counter-deleted', (await t.eval('DOC.runs.length')) === runsBefore, `回到 ${runsBefore} 条`);
      await t.click('#wDone');
    },
  },

  {
    name: 'kitchen-and-fireplace',
    title:
      '空白户型从零：画一圈墙 → 画台面 → 下拉里选高柜 / 双层壁挂烤箱 / 灶台 / 烟机一个个点上去 → 装吊柜（自动让位）→ 摆 L 形沙发和壁炉、电视拖到壁炉上自己抬高 → 3D 里看得见 → 真撤销重做 → 真刷新还在',
    run: async (t) => {
      await t.step('新建空白户型，画一圈外墙');
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      const c = await t.eval(
        `(()=>{const P=floorPts(),x=P.map(p=>p[0]),y=P.map(p=>p[1]);return {x1:Math.min(...x)+1,y1:Math.min(...y)+1,x2:Math.max(...x)-1,y2:Math.max(...y)-1};})()`
      );
      const at = async (x, y) => t.click(await t.planPoint(x, y));
      await t.click('#btnWallEdit');
      await t.waitFor('wallEdit.on', 5000, '改户型');
      await t.click('#wtoolSeg button[data-t="wall"]');
      for (const [x, y] of [
        [c.x1, c.y1],
        [c.x2, c.y1],
        [c.x2, c.y2],
        [c.x1, c.y2],
        [c.x1, c.y1],
      ])
        await at(x, y);
      await t.waitFor(`DOC.walls.length===4 && wallEdit.drawPts.length===0`, 6000, '外墙收口');
      await t.click('#wDone');

      await t.step('装修 → 台面工具：沿上墙画一条 11 ft 的台面');
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '装修');
      await t.click('#decoToolSeg button[data-t="run"]');
      const x0 = c.x1 + 0.3;
      const yW = c.y1 + 0.2;
      await at(x0, yW);
      await at(x0 + 11, yW);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`(DOC.runs||[]).length===1`, 6000, '台面 +1');

      await t.step('放模块：高柜 → 双层烤箱 → 灶台 → 烟机（每样一次点击）');
      const put = async (v, dx) => {
        const n = await t.eval(`(DOC.runs[0].modules||[]).length`);
        await t.eval(
          `(()=>{const s=document.querySelector('#runModule');s.value=${JSON.stringify(v)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`
        );
        await at(x0 + dx, yW + 1.2);
        await t.waitFor(`(DOC.runs[0].modules||[]).length===${n + 1}`, 6000, v + ' 放上去');
      };
      await put('tall', 1.2);
      await put('oven:double', 3.4);
      await put('cooktop', 8);
      await put('hood', 8.6);
      await t.eval(`document.querySelector('#runModule').value=''`);
      const mods = await t.eval(
        `DOC.runs[0].modules.map(m=>({t:m.type,v:runVarOf(m),a:+(m.at-m.w/2).toFixed(2),b:+(m.at+m.w/2).toFixed(2)}))`
      );
      const by = (k) => mods.find((m) => m.t === k);
      t.assert(
        'kitchen-modules-placed',
        by('oven').v === 'double' && Math.abs(by('oven').a - by('tall').b) < 0.03 && by('hood').a === by('cooktop').a,
        mods.map((m) => m.t + ' ' + m.a + '–' + m.b).join(' · ')
      );

      await t.step('吊柜装 90 cm：高柜和烟机那两段自动让开');
      await t.click('#mrUpper');
      await t.click('#upH button[data-v="90"]');
      const up = await t.eval(
        `(()=>{const r=DOC.runs[0],U=upperPieces(r),x=r.path[0][0];return {seg:U.pieces.map(p=>[p.a[0]-x,p.b[0]-x].map(v=>+v.toFixed(1))),warn:U.skipped.length};})()`
      );
      t.assert(
        'kitchen-uppers-yield',
        up.seg.length === 2 && up.seg[0][0] >= by('oven').b - 0.1 && up.seg[0][1] <= by('hood').a + 0.1 && !up.warn,
        JSON.stringify(up)
      );
      await t.shot('kitchen-plan');
      await t.click('#wDone');

      await t.step('摆 L 形沙发、壁炉、电视（搜索 → 点卡片 → 真拖）');
      const add = async (q, id) => {
        await t.type('#catSearch', q);
        const card = await t.pickCard(id);
        const n = await t.eval('state.items.length');
        await t.click(card);
        await t.waitFor(`state.items.length===${n + 1}`, 6000, id);
        return t.eval('state.items[state.items.length-1].uid');
      };
      const pos = (u) => t.eval(`(()=>{const i=state.items.find(q=>q.uid===${u});return {x:i.x,y:i.y,z:i.z||0};})()`);
      const drag = async (u, x, y) => {
        const p = await pos(u);
        await t.drag(await t.planPoint(p.x, p.y), await t.planPoint(x, y));
      };
      const fp = await add('壁炉', 'fp-ashley');
      const fx = c.x2 - 2.6;
      await drag(fp, fx, yW + 0.8);
      const tv = await add('电视', 'tv-55');
      const z0 = (await pos(tv)).z;
      await drag(tv, fx, yW + 0.3);
      const sofa = await add('转角沙发', 'kivik-l');
      const sp = await pos(sofa);
      /* 抓靠背那一条（外包矩形的中心是空的拐角） */
      const g0 = await t.planPoint(sp.x, sp.y - 3.4);
      const g1 = await t.planPoint(c.x1 + 6, c.y2 - 4.6 - 3.4);
      await t.drag(g0, g1);
      const z1 = (await pos(tv)).z;
      const red = await t.eval(`[...furnWhy].map(([u,w])=>state.items.find(i=>i.uid===u).ref+':'+w)`);
      t.assert(
        'fireplace-tv-lifted',
        z1 > z0 + 0.5 && !red.length,
        `电视离地 ${z0.toFixed(2)} → ${z1.toFixed(2)} ft · 标红 ${red.join(' ') || '无'}`
      );
      await t.shot('living-plan');

      await t.step('进 3D 室内：高柜、烟机、炉火、沙发都在');
      await t.click('#btnFP');
      await t.waitFor(`state.view==='fp' && three && three.staticGroup && !geoDirty3D`, 30000, '3D 建好');
      const seen =
        await t.eval(`(()=>{three.scene.updateMatrixWorld(true);const r=DOC.runs[0],x=r.path[0][0],y=r.path[0][1];
        const hit=(p,d)=>new THREE.Raycaster(new THREE.Vector3(...p),new THREE.Vector3(...d)).intersectObject(three.staticGroup,true)[0];
        const tall=hit([x+1,6,y+5],[0,0,-1]), hood=hit([x+8,3.4,y+1],[0,1,0]);let fire=0;three.furnGroup.traverse(o=>{if(o.isMesh&&o.material&&o.material.userData.fire)fire++;});
        const b=new THREE.Box3().setFromObject(three.furnMap.get(${sofa}).g);
        return {tall:tall?+(tall.point.z-y).toFixed(2):null,hood:hood?+hood.point.y.toFixed(2):null,fire,sofaW:+(b.max.x-b.min.x).toFixed(1)};})()`);
      t.assert(
        'kitchen-3d-visible',
        seen.tall > 1.8 && seen.hood > 4.8 && seen.hood < 5.6 && seen.fire > 0 && seen.sofaW > 9,
        JSON.stringify(seen)
      );
      await t.shot('kitchen-3d');
      await t.click('#btn2d');

      await t.step('真 Ctrl+Z 退掉拖沙发 / 摆沙发，真 Ctrl+Shift+Z 回来；真刷新');
      const n = await t.eval('state.items.length');
      await t.key('z', 'KeyZ', 90, 2);
      await t.key('z', 'KeyZ', 90, 2);
      const n1 = await t.eval('state.items.length');
      await t.key('z', 'KeyZ', 90, 10);
      await t.key('z', 'KeyZ', 90, 10);
      const state = `JSON.stringify([state.items.map(i=>[i.ref,+i.x.toFixed(2),+i.y.toFixed(2),+(i.z||0).toFixed(2)]),DOC.runs[0].modules,DOC.runs[0].upper,SCHEMA.Project.validate(DOC).length])`;
      const before = await t.eval(state);
      await t.eval('STORE.flush&&STORE.flush()');
      await t.reload();
      const after = await t.eval(state);
      t.assert(
        'kitchen-undo-redo-reload',
        n === 3 && n1 === 2 && before === after && /"kivik-l"/.test(after),
        `${n} → ${n1} → 重做 → 刷新一致=${before === after}`
      );
    },
  },

  {
    name: 'outlet-tool',
    title: '电源插座：插座工具 → 悬停看预览 → 点墙放一个 → 改类型 / 离地高 → 沿墙拖 → 真实刷新还在 → Delete',
    run: async (t) => {
      const n0 = await t.eval('(DOC.outlets||[]).length');
      await t.step('进入编辑墙体 → 插座');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#wtoolSeg button[data-t="outlet"]');
      await t.waitFor(`wallEdit.tool==='outlet'`, 5000, 'tool=outlet');
      t.assert(
        'outlet-ctl-visible',
        await t.eval(`getComputedStyle(document.querySelector('#outletCtl')).visibility==='visible'`),
        '#outletCtl 可见（类型 / 联数 / 离地）'
      );

      /* 选一条够长的实墙，在它「地板那一侧」墙皮外 0.25ft 处点；附近不能有洁具 / 门 / 台面（否则点到的是它们）。
         选点策略，不是断言。 */
      const spot = await t.eval(
        `(()=>{const ok=(x,y)=>!DOC.fixtures.some(f=>x>f.x1-1&&x<f.x2+1&&y>f.y1-1&&y<f.y2+1) &&` +
          `!effDoors().some(d=>Math.hypot((d.x1+d.x2)/2-x,(d.y1+d.y2)/2-y)<3) && !effRuns().length;` +
          `const cands=[];for(const w of effWalls()){if(w.t!=='w')continue;const L=Math.hypot(w.x2-w.x1,w.y2-w.y1);if(L<6)continue;` +
          `const u=[(w.x2-w.x1)/L,(w.y2-w.y1)/L];const half=(w.wd!=null?w.wd:6.5)/S/2;` +
          `for(const sd of [1,-1]){const n=[-u[1]*sd,u[0]*sd];const mx=(w.x1+w.x2)/2,my=(w.y1+w.y2)/2;` +
          `const p=[mx+n[0]*(half+0.25),my+n[1]*(half+0.25)];` +
          `if(insideFloorPt(mx+n[0]*1.5,my+n[1]*1.5)&&ok(p[0],p[1]))cands.push({p,u,L,id:w._id});}}` +
          `cands.sort((a,b)=>b.L-a.L);return cands[0]||null;})()`
      );
      t.assert('outlet-wall-found', !!spot, spot ? `墙 ${spot.id} · ${spot.L.toFixed(1)}ft` : '户型里没有合适的实墙');
      if (!spot) {
        await t.click('#wDone');
        return;
      }
      const at = await t.planPoint(spot.p[0], spot.p[1]);
      await t.step('鼠标停在墙边：先看见虚线预览');
      await t.mouse('mouseMoved', at.x, at.y);
      await t.waitFor(`document.querySelectorAll('#svg2d .olPreview').length===1`, 5000, '出现预览');
      await t.shot('outlet-preview');
      await t.step('点下去：贴在这一侧的墙皮上');
      await t.click(at);
      await t.waitFor(`(DOC.outlets||[]).length===${n0 + 1}`, 8000, '插座数 +1');
      const o = await t.eval(
        `(()=>{const o=DOC.outlets[DOC.outlets.length-1];return {id:o.id,host:o.host,hostId:o.hostId,h:o.h,x:o.x,y:o.y,at:o.at};})()`
      );
      t.assert(
        'outlet-placed-on-wall',
        o.host === 'wall' && o.hostId === spot.id && Math.abs(o.h * 30.48 - 30) < 1,
        `挂在 ${o.hostId} · 离地 ${Math.round(o.h * 30.48)}cm`
      );
      const msg = await t.eval(`document.querySelector('#wMsg').textContent`);
      t.assert('outlet-told', /已放「普通插座」/.test(msg), msg.slice(0, 40));
      /* 人眼可见性三层探针：几何（rect 有宽度）+ 遮挡（图例中心最上层是它的命中区）+ 截图 */
      const vis = await t.eval(
        `(()=>{const g=document.querySelector('#svg2d [data-outlet="${o.id}"].outletSym');if(!g)return null;` +
          `const r=g.getBoundingClientRect();const c=g.querySelector('circle').getBoundingClientRect();` +
          `const e=document.elementFromPoint(c.x+c.width/2,c.y+c.height/2);` +
          `return {w:r.width,top:e&&e.dataset?e.dataset.outlet:null};})()`
      );
      t.assert(
        'outlet-visible',
        !!vis && vis.w > 4 && vis.top === o.id,
        vis ? `图例 ${vis.w.toFixed(1)}px 宽 · 中心最上层 = ${vis.top}` : '图上没有'
      );
      await t.shot('outlet-placed');

      await t.step('改成防水 GFCI、离地 45cm（真实键入 + 回车）');
      await t.eval(
        `(()=>{const s=document.querySelector('#olKind');s.value='gfci';s.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      await t.type('#olH', '45');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`Math.round(DOC.outlets.find(x=>x.id==='${o.id}').h*30.48)===45`, 5000, '离地 45cm');
      const o2 = await t.eval(`(()=>{const x=DOC.outlets.find(q=>q.id==='${o.id}');return {kind:x.kind,h:x.h};})()`);
      t.assert(
        'outlet-edited',
        o2.kind === 'gfci' && Math.round(o2.h * 30.48) === 45,
        `${o2.kind} · ${Math.round(o2.h * 30.48)}cm`
      );

      await t.step('沿墙拖 2ft');
      const c0 = await t.eval(
        `(()=>{const c=document.querySelector('#svg2d .olHit[data-outlet="${o.id}"]').getBoundingClientRect();return {x:c.x+c.width/2,y:c.y+c.height/2};})()`
      );
      const ppf = await t.eval(`pxPerFt()`);
      await t.drag(c0, { x: c0.x + spot.u[0] * 2 * ppf, y: c0.y + spot.u[1] * 2 * ppf });
      const o3 = await t.eval(
        `(()=>{const x=DOC.outlets.find(q=>q.id==='${o.id}');return {at:x.at,hostId:x.hostId};})()`
      );
      t.assert(
        'outlet-dragged-along-wall',
        o3.hostId === spot.id && Math.abs(Math.abs(o3.at - o.at) - 2) < 0.35,
        `沿墙 ${(o3.at - o.at).toFixed(2)}ft · 仍挂在 ${o3.hostId}`
      );

      await t.step('真实刷新：插座还在（类型 / 高度 / 位置都在）');
      await t.reload();
      await t.waitForReady();
      const o4 = await t.eval(
        `(()=>{const x=(DOC.outlets||[]).find(q=>q.id==='${o.id}');return x?{kind:x.kind,h:x.h,at:x.at}:null;})()`
      );
      t.assert(
        'outlet-survives-reload',
        !!o4 && o4.kind === 'gfci' && Math.round(o4.h * 30.48) === 45 && Math.abs(o4.at - o3.at) < 1e-6,
        o4
          ? `${o4.kind} · ${Math.round(o4.h * 30.48)}cm · at 放下 ${o.at.toFixed(2)} → 拖后 ${o3.at.toFixed(2)} → 刷新后 ${o4.at.toFixed(2)}`
          : '刷新后没了'
      );

      await t.step('目录里放一件家具 → 真实拖到插座正前方：插座变红（被挡住）→ 拖开：恢复');
      const nItems = await t.eval('state.items.length');
      await t.click('.catCard');
      await t.waitFor('state.items.length>' + nItems, 6000, '家具数 +1');
      const fu = await t.eval(
        `(()=>{const i=state.items[state.items.length-1];const s=itemSpec(i);const o=DOC.outlets.find(q=>q.id==='${o.id}');` +
          `const n=[Math.cos(o.rot*Math.PI/180),Math.sin(o.rot*Math.PI/180)];const back=(Math.min(s.w,s.d)/2+3)/30.48;` +
          `return {uid:i.uid,x:i.x,y:i.y,h:s.h,name:s.name,tx:o.x+n[0]*back,ty:o.y+n[1]*back,ox:o.x,oy:o.y};})()`
      );
      const fFrom = await t.planPoint(fu.x, fu.y);
      const fTo = await t.planPoint(fu.tx, fu.ty);
      await t.drag(fFrom, fTo, { steps: 18 });
      await t.waitFor(`ptBlocked.has('${o.id}')`, 6000, '插座被挡住');
      const box = await t.eval(
        `(()=>{const h=document.querySelector('#ptBlk .olBlockHalo[data-outlet="${o.id}"]');if(!h)return null;const r=h.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`
      );
      const redOn = box ? await t.redRatio(box) : 0;
      const names = await t.eval(`(ptBlocked.get('${o.id}')||[]).join(',')`);
      t.assert(
        'outlet-blocked-highlight',
        !!box && box.w > 6 && redOn > 0.05 && names.length > 0,
        box
          ? `被「${names}」挡住 · 红晕 ${box.w.toFixed(0)}px · 截图里红色像素 ${(redOn * 100).toFixed(1)}%`
          : '没有红晕'
      );
      await t.shot('outlet-blocked');
      const fAway = await t.planPoint(fu.tx + 0, fu.ty);
      const fAway2 = await t.planPoint(fu.ox + (fu.tx - fu.ox) * 4, fu.oy + (fu.ty - fu.oy) * 4);
      await t.drag(fAway, fAway2, { steps: 18 });
      await t.waitFor(`!ptBlocked.has('${o.id}')`, 6000, '挪开后恢复');
      const redOff = box ? await t.redRatio(box) : 1;
      t.assert('outlet-unblocked-after-drag', redOff < 0.01, `拖开后同一块区域红色像素 ${(redOff * 100).toFixed(2)}%`);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor('state.items.length===' + nItems, 6000, '家具删掉');

      await t.step('选中 → Delete');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      const c1 = await t.eval(
        `(()=>{const c=document.querySelector('#svg2d .olHit[data-outlet="${o.id}"]').getBoundingClientRect();return {x:c.x+c.width/2,y:c.y+c.height/2};})()`
      );
      await t.click(c1);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='outlet'`, 6000, '选中插座');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`(DOC.outlets||[]).length===${n0}`, 8000, '插座数复位');
      t.assert('outlet-deleted', (await t.eval('(DOC.outlets||[]).length')) === n0, `回到 ${n0} 个`);
      await t.click('#wDone');
    },
  },

  {
    name: 'room-floor',
    title:
      '房间与地板：房间工具 → 悬停看预览 → 点房间 → 换人字拼 / 转 45° → 整层地板 → 3D 核对贴图 → 真实刷新还在 → 清除',
    run: async (t) => {
      await t.step('进入编辑墙体 → 房间');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#wtoolSeg button[data-t="room"]');
      await t.waitFor(`wallEdit.tool==='room'`, 5000, 'tool=room');
      /* 选一个被墙单独围住的房间（轮廓里没有别的房间名 = 不是开放式空间）。选点策略，不是断言。 */
      const spot = await t.eval(
        `(()=>{const labs=docImported()?(DOC.rooms||[]).map(r=>({t:r.label,p:r.pos})):LABELS.filter(l=>!l.small).map(l=>({t:l.t,p:l.p}));` +
          `for(const L of labs){const res=roomRegionAt(L.p[0],L.p[1]);if(!res.region)continue;` +
          `if(labs.some(M=>M!==L&&GEO_PTS.pointInPoly(M.p,res.region.poly)))continue;` +
          `const fx=DOC.fixtures.some(f=>GEO_PTS.pointInPoly([(f.x1+f.x2)/2,(f.y1+f.y2)/2],res.region.poly));` +
          `return {t:L.t,p:[L.p[0],L.p[1]+1.2],area:res.region.area,fx};}return null;})()`
      );
      t.assert(
        'room-spot-found',
        !!spot,
        spot ? `「${spot.t}」 · ${spot.area.toFixed(0)}ft²` : '没有被墙单独围住的房间'
      );
      if (!spot) {
        await t.click('#wDone');
        return;
      }
      const at = await t.planPoint(spot.p[0], spot.p[1]);
      await t.step('鼠标停在房间里：先看见黄色虚线预览');
      await t.mouse('mouseMoved', at.x, at.y);
      await t.waitFor(`document.querySelectorAll('#svg2d .rmPreview').length===1`, 5000, '出现预览');
      await t.shot('room-preview');
      /* 取样点：这间房里离家具、墙、房间名都远的一块空地（个人入口带内置布局，床会盖住地板）。
         「换之前」在点选之前取（没有选中高亮、鼠标移开没有悬停预览），「换之后」也在同样的界面状态下取 */
      const free = await t.eval(
        `(()=>{const L=${JSON.stringify(spot)};const res=roomRegionAt(L.p[0],L.p[1]);const P=res.region.poly,boxes=furnBoxes();let best=null,bs=-1;` +
          `const xs=P.map(p=>p[0]),ys=P.map(p=>p[1]);` +
          `for(let x=Math.min(...xs);x<=Math.max(...xs);x+=0.4)for(let y=Math.min(...ys);y<=Math.max(...ys);y+=0.4){` +
          `if(!GEO_PTS.pointInPoly([x,y],P))continue;` +
          `if(boxes.some(b=>b.corners.length&&GEO_PTS.pointInPoly([x,y],b.corners)))continue;` +
          `let d=1e9;for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1e-9;` +
          `const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/L2));d=Math.min(d,Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t));}` +
          `for(const b of boxes)for(const c of b.corners)d=Math.min(d,Math.hypot(x-c[0],y-c[1]));` +
          `d=Math.min(d,Math.hypot(x-L.p[0],y-L.p[1]+1.2)-1.2);if(d>bs){bs=d;best=[x,y];}}return {p:best,clear:bs};})()`
      );
      const fpx = await t.planPoint(free.p[0], free.p[1]);
      const patch = { x: fpx.x - 8, y: fpx.y - 8, w: 16, h: 16 };
      const away = { x: 12, y: 12 }; // 画布外：不在任何房间上 → 没有悬停预览
      await t.mouse('mouseMoved', away.x, away.y);
      await new Promise((res) => setTimeout(res, 250));
      const c0 = await t.meanColor(patch);
      await t.step('点下去：识别这间房（轮廓 + 面积）');
      await t.click(at);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 6000, '选中房间');
      const r = await t.eval(
        `(()=>{const r=selRoom();return {id:r.id,n:r.poly?r.poly.length:0,area:document.querySelector('#rmArea').textContent};})()`
      );
      t.assert('room-picked', r.n >= 4 && /面积/.test(r.area), `${r.id} · ${r.n} 个角 · ${r.area}`);

      await t.step('地板换成「自然橡木 · 人字拼」，再转 45°');
      await t.eval(
        `(()=>{const s=document.querySelector('#rmFloor');s.value='oakHerring';s.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      await t.eval(
        `(()=>{const s=document.querySelector('#rmAngle');s.value='45';s.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      await t.waitFor(
        `(()=>{const p=document.querySelector('#svg2d .roomFloor[data-room="${r.id}"]');return !!p && p.getAttribute('fill')==='url(#flp-oakHerring-45)';})()`,
        6000,
        '2D 底纹换成人字拼 45°'
      );
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('Escape', 'Escape', 27);
      await t.mouse('mouseMoved', away.x, away.y);
      await new Promise((res) => setTimeout(res, 300));
      const selGone = await t.eval(
        `!wallEdit.sel && !document.querySelector('#svg2d .rmSel') && !document.querySelector('#svg2d .rmPreview')`
      );
      const c1 = await t.meanColor(patch);
      const dc = Math.abs(c1[0] - c0[0]) + Math.abs(c1[1] - c0[1]) + Math.abs(c1[2] - c0[2]);
      t.assert(
        'room-floor-visible-2d',
        selGone && dc > 12,
        `房间里一块空地（离家具 / 墙 ${free.clear.toFixed(1)}ft）的平均颜色 (${c0.map((v) => v.toFixed(0)).join(',')}) → (${c1.map((v) => v.toFixed(0)).join(',')})，差 ${dc.toFixed(0)}`
      );
      await t.shot('room-herringbone');

      await t.step('3D：射线核对这间房的地板贴图就是人字拼那张');
      await t.click('#btnDoll');
      await t.waitFor(`state.view!=='2d' && three && three.staticGroup && !geoDirty3D`, 20000, '3D 建好');
      const hit = await t.eval(
        `(()=>{three.staticGroup.updateMatrixWorld(true);const rc=new THREE.Raycaster();` +
          `rc.set(new THREE.Vector3(${spot.p[0]},1.0,${spot.p[1]}),new THREE.Vector3(0,-1,0));` +
          `const hs=rc.intersectObjects(three.staticGroup.children,true);const h=hs[0];` +
          `return h?{room:h.object.userData.roomFloor||null, herring:h.object.material.map===floorTexture('oakHerring').map}:null;})()`
      );
      t.assert(
        'room-floor-3d',
        !!hit && hit.room === r.id && hit.herring,
        hit ? `打到 ${hit.room} · 人字拼贴图=${hit.herring}` : '没打到'
      );
      await t.shot('room-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');

      await t.step('真实刷新：房间轮廓与地板都还在');
      await t.reload();
      await t.waitForReady();
      const after = await t.eval(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return r?{poly:!!r.poly,mat:r.floor&&r.floor.mat,ang:r.floor&&r.floor.angle}:null;})()`
      );
      t.assert(
        'room-survives-reload',
        !!after && after.poly && after.mat === 'oakHerring' && after.ang === 45,
        JSON.stringify(after)
      );

      await t.step(
        '删范围：选中这间 → Delete（S28-41：只清轮廓，名字与地板留着）→ 再点一下 = 轮廓回来、地板还是人字拼'
      );
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      await t.click('#wtoolSeg button[data-t="room"]');
      await t.click(await t.planPoint(spot.p[0], spot.p[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 6000, '选中房间');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return !!r && !r.poly;})()`,
        6000,
        '轮廓清掉'
      );
      const kept = await t.eval(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return {mat:r&&r.floor&&r.floor.mat, msg:document.querySelector('#wMsg').textContent};})()`
      );
      t.assert(
        'room-range-cleared',
        kept.mat === 'oakHerring' && /范围/.test(kept.msg),
        `地板 ${kept.mat} · 「${kept.msg.slice(0, 40)}」`
      );
      await t.click(await t.planPoint(spot.p[0], spot.p[1]));
      await t.waitFor(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return !!r && !!r.poly && r.floor && r.floor.mat==='oakHerring';})()`,
        6000,
        '再点一下轮廓回来、地板还在'
      );
      t.assert('room-range-back', true, '重新识别：轮廓回来，人字拼还在');

      await t.step('清除：装修 →「清除这个房间的装修」→ 改户型里 Delete 删范围');
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      await t.click(await t.planPoint(spot.p[0], spot.p[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 6000, '装修里选中房间');
      await t.click('#rmDecoClear');
      await t.waitFor(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return !!r && !r.floor;})()`,
        6000,
        '装修清掉'
      );
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on && wallEdit.area==='build'`, 5000, '回改户型');
      await t.click('#wtoolSeg button[data-t="room"]');
      await t.click(await t.planPoint(spot.p[0], spot.p[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 6000, '选中房间');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(
        `(()=>{const r=(DOC.rooms||[]).find(x=>x.id===${JSON.stringify(r.id)});return !r || (!r.poly && !r.floor);})()`,
        6000,
        '清掉了'
      );
      t.assert('room-cleared', true, '装修与轮廓都已清除');
      await t.click('#wDone');
    },
  },

  {
    name: 'levels-stairs',
    title:
      '多层与楼梯：空白户型 → 画一圈墙 → ＋加一层（带外墙）→ 二层摆家具 → 回一层画 L 形楼梯 → 3D 两层叠起来、楼梯口开洞 → 真实刷新还在 → 删户型',
    run: async (t) => {
      /* 用户 2026-10-22：「对于 house 来说，多层以及楼梯，这个需求也非常要命」。
         全程真实输入（点楼层条按钮、点楼梯的三个点、回车），坐标从空白画布派生 ⇒ plan-independent。 */
      await t.step('新建空白户型');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const bar0 = await t.eval(
        `({show:getComputedStyle(document.querySelector('#levelBar')).display!=='none', btns:[...document.querySelectorAll('#lvBtns button')].map(b=>b.textContent)})`
      );
      t.assert('lv-bar-on-blank', bar0.show && bar0.btns.join('/') === '一层', '楼层条 ' + bar0.btns.join('/'));
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const A = [cv.x1 + 1, cv.y1 + 1],
        B = [cv.x2 - 1, cv.y1 + 1],
        C = [cv.x2 - 1, cv.y2 - 1],
        D = [cv.x1 + 1, cv.y2 - 1];

      await t.step('画一圈外墙');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const piece = async (p, q) => {
        await t.eval(`document.querySelector('#wType').value='w'`);
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段墙提交');
      };
      await piece(A, B);
      await piece(B, C);
      await piece(C, D);
      await piece(D, A);
      t.assert('lv-house-drawn', (await t.eval(`DOC.walls.length`)) === 4, '外墙 4 段');

      await t.step('点「＋ 加一层」：切到二层，外墙跟着上来');
      await t.click('#lvAddUp');
      await t.waitFor(`DOC.levels && DOC.levels.length===2`, 6000, '两层');
      const up = await t.eval(
        `(()=>{const l=DOC.levels.find(x=>x.id===DOC.level);return {id:l.id,name:l.name,elev:l.elev,walls:DOC.walls.length,ceil:LV.levelContentOf(DOC,'lv1').ceilingH,` +
          `btns:[...document.querySelectorAll('#lvBtns button')].map(b=>b.textContent+(b.classList.contains('on')?'*':'')).join('/')};})()`
      );
      t.assert(
        'lv-added-above',
        up.name === '二层' && Math.abs(up.elev - (up.ceil + 1.0)) < 1e-6 && up.walls === 4 && up.btns === '二层*/一层',
        `${up.name}@${up.elev.toFixed(2)}ft · 墙 ${up.walls} · 条 ${up.btns}`
      );
      await t.shot('levels-upper-2d');

      await t.step('二层摆一件家具（点目录卡片）');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
      const n0 = await t.eval(`state.items.length`);
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${n0 + 1}`, 6000, '家具 +1');
      const it = await t.eval(`(()=>{const i=state.items[state.items.length-1];return {uid:i.uid,lv:i.lv};})()`);
      t.assert('lv-item-on-upper', it.lv === up.id, `it.lv=${it.lv}`);

      await t.step('点楼层条「一层」：家具不在这一层的图上');
      await t.click(`#lvBtns button[data-lv="lv1"]`);
      await t.waitFor(`DOC.level==='lv1'`, 6000, '切到一层');
      const hidden = await t.eval(`!document.querySelector('#svg2d [data-uid="${it.uid}"]')`);
      t.assert('lv-item-not-on-lower', hidden, '一层的平面图上没有二层的家具');

      await t.step('一层画 L 形楼梯：三个点 + 回车');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="stair"]');
      await t.waitFor(`wallEdit.tool==='stair'`, 5000, 'tool=stair');
      const S0 = [A[0] + 2, A[1] + 1.8],
        S1 = [A[0] + 2, D[1] - 2],
        S2 = [A[0] + 12, D[1] - 2]; // 两段梯段共 ≈15ft：踏面 ≈27cm（不触发「太陡」）
      for (const p of [S0, S1, S2]) await t.click(await t.planPoint(p[0], p[1]));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`(DOC.stairs||[]).length===1`, 6000, '楼梯放上');
      const st = await t.eval(
        `(()=>{const L=stairLayoutOf(DOC.stairs[0]);return {n:L.stepsN,land:L.landings.length,rise:L.rise,msg:document.querySelector('#wMsg').textContent,sym:document.querySelectorAll('#svg2d .stairSym').length};})()`
      );
      t.assert(
        'lv-stair-drawn',
        st.n === Math.round(st.rise / (17.5 / 30.48)) && st.land === 1 && st.sym === 1 && /级/.test(st.msg),
        `${st.n} 级 · 平台 ${st.land} · ${st.msg.slice(0, 40)}`
      );
      await t.shot('levels-stair-2d');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');

      await t.step('3D 俯瞰：两层叠起来，二层楼板在楼梯处开洞');
      await t.click('#btnDoll');
      /* 紧接着要点画布左上角的楼层条：加载遮罩（#loading3d 盖住整个画布区）在建完 80ms 后才撤，
         只等 !geoDirty3D 会正好点在遮罩上（个人入口实测一次「点击目标不可达：最上层=loading3d」） */
      await t.waitFor(
        `state.view!=='2d' && three && three.staticGroup && !geoDirty3D && document.getElementById('loading3d').style.display==='none'`,
        20000,
        '3D 建好、加载遮罩已撤'
      );
      await t.click(`#lvBtns button[data-lv="${up.id}"]`);
      await t.waitFor(`DOC.level===${JSON.stringify(up.id)}`, 6000, '3D 里切到二层');
      const g3 = await t.eval(
        `(()=>{three.staticGroup.updateMatrixWorld(true);const G=three.levelGroups;const rc=new THREE.Raycaster();` +
          `const hit=(x,y)=>{rc.set(new THREE.Vector3(x,40,y),new THREE.Vector3(0,-1,0));const h=rc.intersectObjects(three.staticGroup.children,true)[0];return h?{y:h.point.y,stair:!!h.object.material.userData.stair}:null;};` +
          `return {groups:[...G.keys()].map(k=>k+':'+G.get(k).visible+'@'+G.get(k).position.y.toFixed(2)).join(','),` +
          `st:hit(${S0[0]},${(S0[1] + S1[1]) / 2}),fl:hit(${(B[0] + S2[0]) / 2 + 2},${(A[1] + D[1]) / 2})};})()`
      );
      t.assert(
        'lv-3d-stacked-with-hole',
        /lv1:true@0\.00/.test(g3.groups) &&
          new RegExp(up.id + ':true@' + up.elev.toFixed(2)).test(g3.groups) &&
          !!g3.st &&
          g3.st.stair &&
          g3.st.y < up.elev &&
          !!g3.fl &&
          Math.abs(g3.fl.y - up.elev) < 0.05,
        `${g3.groups} · 楼梯处 ${g3.st ? g3.st.y.toFixed(2) + (g3.st.stair ? '(踏步)' : '') : '无'} · 别处 ${g3.fl ? g3.fl.y.toFixed(2) : '无'}`
      );
      await t.shot('levels-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');

      await t.step('真实刷新：两层、当前层、楼梯、二层的家具都还在');
      await t.reload();
      await t.waitForReady();
      const after = await t.eval(
        `({n:(DOC.levels||[]).length, level:DOC.level, stairs:(LV.levelContentOf(DOC,'lv1').stairs||[]).length,` +
          `item:state.items.some(i=>i.uid===${it.uid} && i.lv===${JSON.stringify(up.id)}), walls:DOC.walls.length,` +
          `bar:[...document.querySelectorAll('#lvBtns button')].map(b=>b.textContent+(b.classList.contains('on')?'*':'')).join('/')})`
      );
      t.assert(
        'lv-survives-reload',
        after.n === 2 &&
          after.level === up.id &&
          after.stairs === 1 &&
          after.item &&
          after.walls === 4 &&
          after.bar === '二层*/一层',
        JSON.stringify(after)
      );

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      const fin = await t.eval(
        `({levels:!!DOC.levels, add:document.querySelector('#lvAddUp').style.display, crumb:document.querySelector('#crumbLevelName').textContent})`
      );
      // F3：楼层段在内置户型上也显示（只读：「一层」，不能加层）
      t.assert(
        'lv-cleaned',
        !fin.levels && fin.add === 'none' && fin.crumb === '一层',
        '回到内置户型：没有楼层、楼层段只读（' + fin.crumb + '）'
      );
    },
  },

  {
    name: 'place-snap',
    title:
      '摆家具贴墙：空白户型画一圈墙 → 点卡片摆一件 → 真实拖到墙边：拖动中看见距离标注与描绿的墙皮 → 松手贴齐 → 按住 Alt 再拖不吸 → 删户型',
    run: async (t) => {
      /* gap 审计 G6：「贴墙了吗」「离墙还有多远」。真实鼠标按住拖（不是改坐标），拖动中途截图。 */
      await t.step('新建空白户型，画一圈墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const A = [cv.x1 + 1, cv.y1 + 1],
        B = [cv.x2 - 1, cv.y1 + 1],
        C = [cv.x2 - 1, cv.y2 - 1],
        D = [cv.x1 + 1, cv.y2 - 1];
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const piece = async (p, q) => {
        await t.eval(`document.querySelector('#wType').value='w'`);
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段墙提交');
      };
      await piece(A, B);
      await piece(B, C);
      await piece(C, D);
      await piece(D, A);
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');

      await t.step('点目录卡片摆一件');
      const n0 = await t.eval(`state.items.length`);
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${n0 + 1}`, 6000, '家具 +1');
      // 上墙的室内墙皮：画出来的那块墙体多边形里朝房间那条长边（与 2D / 3D 同源）
      const g = await t.eval(
        `(()=>{const it=state.items[state.items.length-1],sp=itemSpec(it);it.rot=0;drawFurniture();` +
          `const top=wallPolys().filter(q=>Math.abs(q[0][1]-q[1][1])<1e-6&&Math.abs(q[2][1]-q[3][1])<1e-6).sort((a,b)=>Math.min(a[0][1],a[2][1])-Math.min(b[0][1],b[2][1]))[0];` +
          `return {uid:it.uid,x:it.x,y:it.y,w:cm2ft(sp.w),d:cm2ft(sp.d),face:Math.max(top[0][1],top[2][1]),ppf:document.querySelector('#svg2d').getScreenCTM().a*S};})()`
      );
      const from = await t.planPoint(g.x, g.y);
      const to = await t.planPoint(g.x, g.face + g.d / 2 + 6 / g.ppf); // 上沿离墙皮 6 屏幕像素

      await t.step('真实按住拖到上墙边（中途截图：距离标注 + 描绿的墙皮）');
      await t.mouse('mouseMoved', from.x, from.y);
      await t.mouse('mousePressed', from.x, from.y, { button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 10; i++)
        await t.mouse('mouseMoved', from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10, {
          button: 'left',
          buttons: 1,
        });
      const mid = await t.eval(
        `({guides:document.querySelectorAll('#svg2d .distGuide').length, snap:document.querySelectorAll('#svg2d .snapFace').length,` +
          `lbls:[...document.querySelectorAll('#svg2d .distLbl')].map(e=>e.textContent)})`
      );
      await t.shot('place-snap-drag');
      await t.mouse('mouseReleased', to.x, to.y, { button: 'left', buttons: 0, clickCount: 1 });
      const after = await t.eval(
        `(()=>{const it=state.items.find(i=>i.uid===${g.uid});return {top:it.y-${g.d}/2, guides:document.querySelectorAll('#svg2d .distGuides').length};})()`
      );
      t.assert(
        'snap-guides-while-dragging',
        mid.guides >= 2 && mid.snap === 1,
        `拖动中距离标注 ${mid.guides} 条（${mid.lbls.join(' / ')}）· 描绿墙皮 ${mid.snap}`
      );
      t.assert(
        'snap-flush-on-release',
        Math.abs(after.top - g.face) < 1e-3 && after.guides === 0,
        `松手后上沿 ${after.top.toFixed(4)} · 墙皮 ${g.face.toFixed(4)} · 标注剩 ${after.guides}`
      );

      await t.step('按住 Alt 拖开再拖回墙边：不吸');
      const here = await t.planPoint(g.x, after.top + g.d / 2);
      const away = { x: here.x, y: here.y + 80 };
      await t.drag(here, away, { steps: 8 });
      const back = await t.planPoint(g.x, g.face + g.d / 2 + 6 / g.ppf);
      await t.mouse('mouseMoved', away.x, away.y, { modifiers: 1 });
      await t.mouse('mousePressed', away.x, away.y, { button: 'left', buttons: 1, clickCount: 1, modifiers: 1 });
      for (let i = 1; i <= 8; i++)
        await t.mouse('mouseMoved', away.x + ((back.x - away.x) * i) / 8, away.y + ((back.y - away.y) * i) / 8, {
          button: 'left',
          buttons: 1,
          modifiers: 1,
        });
      await t.mouse('mouseReleased', back.x, back.y, { button: 'left', buttons: 0, clickCount: 1, modifiers: 1 });
      const gap = await t.eval(
        `(()=>{const it=state.items.find(i=>i.uid===${g.uid});return it.y-${g.d}/2-${g.face};})()`
      );
      t.assert('alt-drag-no-snap', gap > 2 / g.ppf, `Alt 拖完离墙皮 ${(gap * g.ppf).toFixed(1)}px（没有被吸上去）`);

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      t.assert('place-snap-cleaned', true, '回到内置户型');
    },
  },

  {
    name: 'undo-redo',
    title: '撤销 / 重做：误删的洁具、画错的墙都能退回去（真实键盘）',
    run: async (t) => {
      const before = await stateOf(t);
      const blur = `(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`;
      await t.step('进入编辑墙体');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, 'wallEdit.on');
      const c = await planCenter(t);

      await t.step('放一个马桶 → Delete 删掉 → 「撤销」按钮要变亮');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.waitFor(`wallEdit.tool==='fx'`, 5000, 'tool=fx');
      await t.eval(`document.querySelector('#fxType').value='toilet'`);
      await t.click(await t.planPoint(c.x, c.y - 3));
      await t.waitFor(`DOC.fixtures.length>${before.fixtures}`, 8000, '洁具数 +1');
      const fx = await t.eval(`(()=>{const f=DOC.fixtures[DOC.fixtures.length-1];return {id:f.id,t:f.t};})()`);
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const hit = await t.rectOf(`.fxHit[data-fx="${fx.id}"]`);
      await t.click({ x: hit.x, y: hit.y });
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='fx'`, 6000, '选中洁具');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`DOC.fixtures.length===${before.fixtures}`, 8000, '洁具已删除');
      t.assert(
        'undo-btn-lights-up',
        (await t.eval(`document.querySelector('#btnUndo').disabled===false`)) === true,
        '删完立刻：「撤销」按钮从灰变亮（用户看得见自己还有退路）'
      );

      await t.step('Ctrl+Z：误删的洁具要回到户型里');
      await t.eval(blur);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`DOC.fixtures.length===${before.fixtures}+1`, 8000, 'Ctrl+Z 把洁具找回来');
      const back = await t.eval(`!!DOC.fixtures.find(x=>x.id===${JSON.stringify(fx.id)})`);
      t.assert('undo-brings-fixture-back', back, `误删的 ${fx.t}（${fx.id}）Ctrl+Z 后回到户型里（id 不变）`);

      await t.step('Ctrl+Y 重做：再把它删掉');
      await t.eval(blur);
      await t.key('y', 'KeyY', 89, 2);
      await t.waitFor(`DOC.fixtures.length===${before.fixtures}`, 8000, 'Ctrl+Y 重做删除');
      t.assert(
        'redo-reapplies-delete',
        (await t.eval('DOC.fixtures.length')) === before.fixtures,
        `重做后洁具数回到 ${before.fixtures}`
      );

      await t.step('连放两个洁具 → Ctrl+Z 一次只该撤掉最后那一个（bug 猎 轮㉒）');
      // 两个落点从运行时几何里挑（离已有墙/洁具最远的内部点 + 离它最远的另一个），
      // 同一个点第二次点会选中已放的洁具，测的就不是「放了两件」
      const two = await t.eval(`(()=>{
        const dseg=(px,py,s)=>{const dx=s.x2-s.x1,dy=s.y2-s.y1,L2=dx*dx+dy*dy;
          if(L2<1e-9)return Math.hypot(px-s.x1,py-s.y1);
          const u=Math.max(0,Math.min(1,((px-s.x1)*dx+(py-s.y1)*dy)/L2));
          return Math.hypot(px-(s.x1+dx*u),py-(s.y1+dy*u));};
        const clear=(x,y)=>{let d=1e9;
          for(const s of effWalls()) if(s.t==='w'||s.t==='i') d=Math.min(d,dseg(x,y,s));
          for(const f of effFixtures()){const cx=(f.x1+f.x2)/2,cy=(f.y1+f.y2)/2;
            d=Math.min(d,Math.max(0,Math.hypot(x-cx,y-cy)-Math.max(f.x2-f.x1,f.y2-f.y1)/2));}
          for(const s of effFixed()) for(const q of (s.poly||[])) d=Math.min(d,Math.hypot(x-q[0],y-q[1]));
          return d;};
        const b=floorPts(); let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
        for(const p of b){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);}
        const cand=[];
        for(let gx=x0+0.5;gx<=x1-0.5;gx+=0.5) for(let gy=y0+0.5;gy<=y1-0.5;gy+=0.5){ const d=clear(gx,gy); if(d>1.0) cand.push([gx,gy,d]); }
        if(!cand.length) return null;
        cand.sort((a,b)=>b[2]-a[2]);
        let p2=null,best=-1;
        for(const c of cand){ const dd=Math.hypot(c[0]-cand[0][0],c[1]-cand[0][1]); if(dd>best){best=dd;p2=c;} }
        if(!p2 || best<3) return null;
        return {p1:[cand[0][0],cand[0][1]],p2:[p2[0],p2[1]],gap:Math.round(best*10)/10};
      })()`);
      if (!two)
        t.assert('undo-two-fixtures-points-found', false, '这份户型里找不到两个相距 ≥3ft 的空落点，测不了「连放两件」');
      else {
        await t.click('#decoToolSeg button[data-t="fx"]');
        await t.waitFor(`wallEdit.tool==='fx'`, 5000, 'tool=fx');
        await t.eval(`document.querySelector('#fxType').value='toilet'`);
        await t.click(await t.planPoint(two.p1[0], two.p1[1]));
        await t.waitFor(`DOC.fixtures.length===${before.fixtures}+1`, 8000, '第一件落下');
        await t.eval(`document.querySelector('#fxType').value='basin'`);
        await t.click(await t.planPoint(two.p2[0], two.p2[1]));
        await t.waitFor(`DOC.fixtures.length===${before.fixtures}+2`, 8000, '第二件落下');
        const ring = await t.eval('undoRing.length');
        t.assert(
          'undo-two-fixtures-two-steps',
          ring >= before.undo + 2,
          `连放两件后撤销环 +${ring - before.undo}（期望 ≥2：每次放置各是一步） 落点相距 ${two.gap}ft`
        );
        await t.eval(blur);
        await t.key('z', 'KeyZ', 90, 2);
        await t.waitFor(`DOC.fixtures.length===${before.fixtures}+1`, 8000, 'Ctrl+Z 只撤最后那件');
        t.assert(
          'undo-one-step-one-fixture',
          (await t.eval('DOC.fixtures.length')) === before.fixtures + 1,
          '按一次 Ctrl+Z 只撤掉最后放的那件（以前一次撤销两件都没了）'
        );
        await t.eval(blur);
        await t.key('z', 'KeyZ', 90, 2);
        await t.waitFor(`DOC.fixtures.length===${before.fixtures}`, 8000, '再按一次撤掉第一件（收尾复位）');
        t.assert(
          'undo-second-step-second-fixture',
          (await t.eval('DOC.fixtures.length')) === before.fixtures,
          '第二次撤销撤掉第一件：两步两步地退，不是一次退光'
        );
        await t.click('#wtoolSeg button[data-t="select"]');
        await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      }

      await t.step('画一段墙 → Ctrl+Z 撤掉 → Ctrl+Y 画回来 → 收尾再撤一次');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const w0 = await t.eval('DOC.walls.length');
      const pa = await t.planPoint(c.x - 2, c.y + 2.5);
      const pb = await t.planPoint(c.x + 2, c.y + 2.5);
      await t.click(pa);
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '起点已落下');
      await t.click(pb);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '末点已落下');
      await t.click(pb);
      await t.waitFor(`DOC.walls.length===${w0}+1`, 8000, '墙 +1');
      await t.eval(blur);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`DOC.walls.length===${w0}`, 8000, 'Ctrl+Z 撤掉这段墙');
      t.assert('undo-removes-wall', (await t.eval('DOC.walls.length')) === w0, `画错的墙 Ctrl+Z 后回到 ${w0} 段`);
      await t.eval(blur);
      await t.key('y', 'KeyY', 89, 2);
      await t.waitFor(`DOC.walls.length===${w0}+1`, 8000, 'Ctrl+Y 把墙画回来');
      t.assert('redo-redraws-wall', (await t.eval('DOC.walls.length')) === w0 + 1, '重做把这段墙画回来');
      await t.eval(blur);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`DOC.walls.length===${w0}`, 8000, '收尾：墙复位');

      await t.click('#wDone');
      const after = await stateOf(t);
      t.assert(
        'undo-flow-clean',
        after.walls === before.walls && after.fixtures === before.fixtures,
        `收尾：墙 ${after.walls}/${before.walls} · 洁具 ${after.fixtures}/${before.fixtures}`
      );
    },
  },

  {
    name: 'place-drag-rotate-delete',
    title: '点卡片放家具 → 拖动 → 旋转 → 删除（真实鼠标）',
    run: async (t) => {
      const before = await stateOf(t);
      await t.step('点目录第一张卡片', '放一件家具');
      await t.click('.catCard');
      await t.waitFor('state.items.length>' + before.items, 6000, '家具数 +1');
      const it = await t.eval(`(()=>{const i=state.items[state.items.length-1];
        const s=itemSpec(i);return {uid:i.uid,ref:i.ref,x:i.x,y:i.y,rot:i.rot,name:s?s.name:'?'};})()`);
      t.assert('place-added', (await t.eval('state.items.length')) === before.items + 1, `新增 ${it.ref} ${it.name}`);
      const title = await t.eval(`document.querySelector('#pTitle').textContent`);
      t.assert('place-props-title', title.includes(it.name.slice(0, 8)), `检视面板：${title}`);
      await t.shot('placed');

      await t.step('拖动它', '按住家具拖到别处');
      const from = await t.planPoint(it.x, it.y);
      const to = await t.planPoint(it.x + 3, it.y + 2);
      await t.drag(from, to, { steps: 16 });
      const moved = await t.eval(`(()=>{const i=state.items.find(x=>x.uid===${it.uid});return [i.x,i.y];})()`);
      const d = Math.hypot(moved[0] - it.x, moved[1] - it.y);
      t.assert('drag-moved', d > 1.5, `位移 ${d.toFixed(2)}ft（目标 ≈3.6ft）`);

      await t.step('旋转 90°', '点「旋转 90°」按钮');
      await t.click('#pRot90');
      const rot = await t.eval(`state.items.find(x=>x.uid===${it.uid}).rot`);
      t.assert('rotate-90', Math.abs(rot - 90) < 0.2, `rot=${rot}`);

      await t.step('删除', '按 Delete 键');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '家具数复位');
      t.assert('delete-works', (await stateOf(t)).items === before.items, `回到 ${before.items} 件`);
    },
  },

  {
    name: 'elevate',
    title:
      '家具离地：点卡片摆一件 → 检视面板「离地」真键盘打 120 + 回车 → 平面图上虚线 +「离地 120 cm」→ 3D 里它真的悬在 120cm → Ctrl+Z 落回地面 → 删掉',
    run: async (t) => {
      /* gap 审计 G9（壁挂电视 / 吊柜 / 挂画）。 */
      const before = await stateOf(t);
      await t.step('点目录卡片摆一件');
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${before.items + 1}`, 6000, '家具 +1');
      const uid = await t.eval(`state.items[state.items.length-1].uid`);
      await t.step('检视面板「离地」打 120 + 回车');
      await t.type('#pZ', '120');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return !!i && Math.abs((i.z||0)*30.48-120)<0.01;})()`,
        6000,
        'z = 120cm'
      );
      const two = await t.eval(
        `(()=>{const g=document.querySelector('#svg2d g.furn[data-uid="${uid}"]');return {cls:g?g.getAttribute('class'):'',lbl:g&&g.querySelector('.zLbl')?g.querySelector('.zLbl').textContent:''};})()`
      );
      t.assert('elevate-2d', /elevated/.test(two.cls) && /离地 120/.test(two.lbl), `class=${two.cls} · 「${two.lbl}」`);
      await t.shot('elevate-2d');
      await t.step('3D 俯瞰：它悬在 120cm');
      await t.click('#btnDoll');
      await t.waitFor(
        `state.view!=='2d' && three && three.staticGroup && !geoDirty3D && three.furnMap && three.furnMap.has(${uid})`,
        20000,
        '3D 建好'
      );
      const y3 = await t.eval(
        `(()=>{const r=three.furnMap.get(${uid});r.g.updateMatrixWorld(true);return new THREE.Box3().setFromObject(r.g).min.y*30.48;})()`
      );
      t.assert('elevate-3d', Math.abs(y3 - 120) < 1, `3D 底面 ${y3.toFixed(1)}cm`);
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');
      await t.step('Ctrl+Z：落回地面');
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`(()=>{const i=state.items.find(x=>x.uid===${uid});return !!i && !i.z;})()`, 6000, 'z 回到 0');
      t.assert('elevate-undo', (await t.eval(`document.querySelector('#pZ').value`)) === '0', '面板「离地」回到 0');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '家具数复位');
      t.assert('elevate-cleanup', (await stateOf(t)).items === before.items, `回到 ${before.items} 件`);
    },
  },

  {
    name: 'generic-items',
    title:
      '通用件 + 落地镜：搜「电视 55」点卡片 → 直接挂在 71cm（面板「离地」71、平面图「离地 71 cm」）→ 搜 knapper 摆一面落地镜 → 3D 里镜面烘的是房间（立方体贴图，不是窗外全景）→ 删掉',
    run: async (t) => {
      /* gap 审计 G9 后半（S19b）。通用件按尺寸档位规划空间；壁挂件放进来就在目录给的缺省高度；家具里的镜子要照出房间。 */
      const before = await stateOf(t);
      const clearSearch = () =>
        t.eval(
          `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));})()`
        );
      await t.step('搜「电视 55」，点那张卡片');
      await t.type('#catSearch', '电视 55');
      await t.waitFor(`document.querySelectorAll('.catCard').length===1`, 5000, '只剩 55″ 一张卡片');
      const card = await t.eval(`document.querySelector('.catCard').textContent.replace(/\\s+/g,' ').trim()`);
      t.assert(
        'generic-card',
        /电视 55″/.test(card) && !/US\$|CA\$/.test(card),
        `卡片：${card.slice(0, 60)}（通用件不标价）`
      );
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${before.items + 1}`, 6000, '家具 +1');
      const tv = await t.eval(`state.items[state.items.length-1].uid`);
      const tvZ = await t.eval(`(()=>{const i=state.items.find(x=>x.uid===${tv});return (i.z||0)*30.48;})()`);
      const pZ = await t.eval(`document.querySelector('#pZ').value`);
      const lbl = await t.eval(
        `(()=>{const g=document.querySelector('#svg2d g.furn[data-uid="${tv}"]');const l=g&&g.querySelector('.zLbl');return l?l.textContent:'';})()`
      );
      t.assert(
        'generic-tv-wallmounted',
        Math.abs(tvZ - 71) < 0.05 && pZ === '71' && /离地 71/.test(lbl),
        `离地 ${tvZ.toFixed(1)}cm · 面板「${pZ}」· 平面图「${lbl}」`
      );
      await t.step('Delete 删掉电视（刚摆的那件就是选中的）');
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '电视删掉');
      await t.step('搜 knapper，摆一面落地镜');
      await clearSearch();
      await t.type('#catSearch', 'knapper');
      await t.waitFor(`document.querySelectorAll('.catCard').length===1`, 5000, '搜到 KNAPPER');
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${before.items + 1}`, 6000, '家具 +1');
      const mir = await t.eval(`state.items[state.items.length-1].uid`);
      await clearSearch();
      await t.shot('generic-2d');
      /* S28e（S28-18 ②）：俯瞰不烘镜子（烘焙那一套 program 首帧之前编会冻 3–4 s）—— 进室内后空闲时分批编好再烘，所以到室内看 */
      await t.step('3D 室内：镜面烘了房间反射（俯瞰不烘，进室内后空闲时烘）');
      await t.click('#btnFP');
      await t.waitFor(
        `state.view==='fp' && three && three.staticGroup && !geoDirty3D && three.furnMap && three.furnMap.has(${mir})`,
        20000,
        '3D 建好'
      );
      const baked = `(()=>{let m=null;three.furnMap.get(${mir}).g.traverse(o=>{if(o.isMesh&&o.userData.mirrorFurn)m=o;});
        return !!(m && m.material.envMap && m.material.envMap.isCubeTexture);})()`;
      await t.waitFor(baked, 60000, '镜面有立方体贴图');
      t.assert('generic-mirror-baked', await t.eval(baked), '落地镜反射的是房间（不是窗外城市全景）');
      await t.shot('generic-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');
      await t.step('Delete 删掉落地镜（它还是选中的）');
      t.assert(
        'generic-mirror-still-selected',
        (await t.eval(`selected`)) === mir,
        `选中 uid=${await t.eval(`selected`)}`
      );
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '家具数复位');
      t.assert('generic-cleanup', (await stateOf(t)).items === before.items, `回到 ${before.items} 件`);
    },
  },

  {
    name: 'multi-select',
    title:
      '多选 + 采购清单导出：空白户型摆三件（真拖开）→ 点一件再 Shift+点一件 → 拖其中一件整组走、第三件不动 → R 整组转 → Ctrl+Z 退回 → Shift+在空白处拖框选三件 → Delete 一起删 → Ctrl+Z 回来 → 「导出 CSV」读真下载下来的文件 → 删户型',
    run: async (t) => {
      /* gap 审计 G12 / G13。真实鼠标（Shift = modifiers 8）+ 真实键盘；CSV 读的是 Chrome 真下载到磁盘的文件。 */
      const blur = `(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`;
      const posOf = (uid) =>
        t.eval(`(()=>{const i=state.items.find(x=>x.uid===${uid});return i?{x:i.x,y:i.y,rot:i.rot}:null;})()`);
      await t.step('新建空白户型，从目录摆三件、各自真拖开');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const place = async (q, fx, fy) => {
        await t.type('#catSearch', q);
        await t.waitFor(`document.querySelectorAll('.catCard').length===1`, 5000, '搜到 ' + q);
        const n0 = await t.eval(`state.items.length`);
        await t.click('.catCard');
        await t.waitFor(`state.items.length===${n0 + 1}`, 6000, '家具 +1');
        const it = await t.eval(`(()=>{const i=state.items[state.items.length-1];return {uid:i.uid,x:i.x,y:i.y};})()`);
        await t.drag(await t.planPoint(it.x, it.y), await t.planPoint(fx, fy), { steps: 10 });
        return it.uid;
      };
      const uA = await place('knapper', 5, 5);
      const uB = await place('sansevieria', 9, 5);
      const uC = await place('ficus', 14, 9);
      await t.eval(
        `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));})()`
      );
      const mods = (type, p, extra) => t.mouse(type, p.x, p.y, Object.assign({ modifiers: 8 }, extra || {}));
      const shiftClick = async (uid) => {
        const p0 = await posOf(uid);
        const q = await t.planPoint(p0.x, p0.y);
        await mods('mouseMoved', q);
        await mods('mousePressed', q, { button: 'left', buttons: 1, clickCount: 1 });
        await mods('mouseReleased', q, { button: 'left', buttons: 0, clickCount: 1 });
      };

      await t.step('点 KNAPPER，再 Shift+点虎尾兰');
      const pa = await posOf(uA);
      await t.click(await t.planPoint(pa.x, pa.y));
      await shiftClick(uB);
      await t.waitFor(`selUids().length===2`, 4000, '选了两件');
      const ui = await t.eval(
        `({title:document.querySelector('#pTitle').textContent, box:!!document.querySelector('#svg2d .selGroupBox'), lbl:(document.querySelector('#svg2d .selGroupLbl')||{}).textContent||''})`
      );
      t.assert(
        'ms-shift-click',
        ui.title === '已选 2 件' && ui.box && /已选 2 件/.test(ui.lbl),
        `面板「${ui.title}」· 整组外包框=${ui.box} · 「${ui.lbl}」`
      );
      await t.shot('ms-two');

      await t.step('拖虎尾兰：整组走，琴叶榕不动');
      const a0 = await posOf(uA),
        b0 = await posOf(uB),
        c0 = await posOf(uC);
      const fromB = await t.planPoint(b0.x, b0.y);
      await t.drag(fromB, { x: fromB.x + 70, y: fromB.y + 45 }, { steps: 10 });
      const a1 = await posOf(uA),
        b1 = await posOf(uB),
        c1 = await posOf(uC);
      const dA = [a1.x - a0.x, a1.y - a0.y],
        dB = [b1.x - b0.x, b1.y - b0.y];
      t.assert(
        'ms-group-drag',
        Math.abs(dA[0] - dB[0]) < 1e-3 &&
          Math.abs(dA[1] - dB[1]) < 1e-3 &&
          dB[0] > 0.5 &&
          c1.x === c0.x &&
          c1.y === c0.y,
        `KNAPPER 位移 (${dA.map((v) => v.toFixed(2))}) · 虎尾兰位移 (${dB.map((v) => v.toFixed(2))}) · 琴叶榕没动=${c1.x === c0.x}`
      );

      await t.step('R：整组转 15° → Ctrl+Z 退回');
      await t.eval(blur);
      await t.key('r', 'KeyR', 82);
      const ar = await posOf(uA),
        br = await posOf(uB);
      const rotated = ar.rot === 15 && br.rot === 15 && (Math.abs(ar.x - a1.x) > 1e-3 || Math.abs(ar.y - a1.y) > 1e-3);
      await t.key('z', 'KeyZ', 90, 2);
      const au = await posOf(uA);
      t.assert(
        'ms-rotate-undo',
        rotated && au.rot === 0 && Math.abs(au.x - a1.x) < 1e-9 && Math.abs(au.y - a1.y) < 1e-9,
        `R 后两件朝向 ${ar.rot}° / ${br.rot}°、位置绕组中心转了=${rotated} · Ctrl+Z 回到 ${au.rot}°`
      );

      await t.step('Shift+在空白处拖框选三件');
      const m0 = await t.planPoint(1, 1),
        m1 = await t.planPoint(19, 13);
      await mods('mouseMoved', m0);
      await mods('mousePressed', m0, { button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 10; i++)
        await mods(
          'mouseMoved',
          { x: m0.x + ((m1.x - m0.x) * i) / 10, y: m0.y + ((m1.y - m0.y) * i) / 10 },
          { button: 'left', buttons: 1 }
        );
      const midMarq = await t.eval(`!!document.querySelector('#svg2d rect.marquee')`);
      await t.shot('ms-marquee');
      await mods('mouseReleased', m1, { button: 'left', buttons: 0, clickCount: 1 });
      await t.waitFor(`selUids().length===3`, 4000, '框住三件');
      t.assert(
        'ms-marquee',
        midMarq && (await t.eval(`document.querySelector('#pTitle').textContent`)) === '已选 3 件',
        `拖动中有框=${midMarq} · 面板「已选 3 件」`
      );

      await t.step('Delete 一起删 → Ctrl+Z 回来');
      await t.eval(blur);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===0`, 5000, '三件一起删了');
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`state.items.length===3`, 5000, '撤销回来');
      t.assert('ms-delete-undo', (await t.eval(`state.items.length`)) === 3, 'Delete 一步删三件、Ctrl+Z 一步全回来');

      await t.step('「导出 CSV」：读真下载下来的文件');
      const fs = await import('node:fs');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.csv')) fs.rmSync(t.downloads + '/' + n, { force: true });
      await t.click('#plCsv');
      let csvPath = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && !csvPath) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => n.endsWith('采购清单.csv'));
          if (f && fs.statSync(t.downloads + '/' + f).size > 0) csvPath = t.downloads + '/' + f; // 文件先建出来、内容后写：空的时候还不算下载完
        }
        if (!csvPath) await new Promise((r) => setTimeout(r, 300));
      }
      const csv = csvPath ? fs.readFileSync(csvPath, 'utf8') : '';
      t.assert(
        'ms-csv-downloaded',
        !!csvPath &&
          csv.charCodeAt(0) === 0xfeff &&
          /KNAPPER/.test(csv) &&
          /SANSEVIERIA/.test(csv) &&
          /FICUS LYRATA/.test(csv) &&
          /"合计","3"/.test(csv),
        csvPath ? `${csvPath.split('/').pop()} · ${csv.split('\r\n').length - 1} 行` : '20s 内没有 CSV 下载文件'
      );

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      t.assert('ms-cleaned', true, '回到内置户型');
    },
  },

  {
    name: 'curtain-paint',
    title:
      '窗帘 + 墙色：空白户型真鼠标画一圈墙（上墙中间一段是窗）→ 房间工具点进房间 → 墙色选「鼠尾草绿」、窗帘选「落地帘 + 纱帘」→ 平面图上窗的室内一侧出现窗帘符号 → 3D 室内：射线打到刷了色的墙、窗两侧是帘 → 删户型',
    run: async (t) => {
      /* gap 审计 G14 / G15。墙用真鼠标画（窗那一段切成「窗」类型），房间是真点出来的；下拉框的值用脚本设（与 wType 同一做法），
         但走的是控件自己的 change 处理。 */
      await t.step('新建空白户型，真鼠标画一圈墙（上墙中间那段是窗）');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const A = [cv.x1 + 1, cv.y1 + 1],
        B = [cv.x2 - 1, cv.y1 + 1],
        C = [cv.x2 - 1, cv.y2 - 1],
        D = [cv.x1 + 1, cv.y2 - 1];
      const W1 = [A[0] + (B[0] - A[0]) * 0.3, A[1]],
        W2 = [A[0] + (B[0] - A[0]) * 0.6, A[1]];
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const piece = async (p, q, type) => {
        await t.eval(`document.querySelector('#wType').value='${type}'`);
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段提交');
      };
      await piece(A, W1, 'w');
      await piece(W1, W2, 'g');
      await piece(W2, B, 'w');
      await piece(B, C, 'w');
      await piece(C, D, 'w');
      await piece(D, A, 'w');
      t.assert('wc-window-drawn', (await t.eval(`DOC.windows.length`)) === 1, '上墙中间一段是窗');

      await t.step('房间工具：点进房间');
      await t.click('#wtoolSeg button[data-t="room"]');
      await t.waitFor(`wallEdit.tool==='room'`, 5000, 'tool=room');
      const mid = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2];
      await t.click(await t.planPoint(mid[0], mid[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 5000, '选中房间');
      // QA Q09：墙色 / 窗帘是「装修」的事 —— 改户型里点了范围，再点「装修」（选中的房间保留）
      await t.click('#modeDeco');
      await t.waitFor(
        `wallEdit.area==='deco' && wallEdit.sel && wallEdit.sel.kind==='room'`,
        5000,
        '到装修、房间仍选中'
      );
      t.assert(
        'wc-room-picked',
        (await t.eval(
          `getComputedStyle(document.querySelector('#mrWall')).display!=='none' && roomWindows(selRoom()).length===1`
        )) === true,
        '装修的检视面板里有「墙面」材质行和「窗帘」，这间房认出 1 扇窗'
      );

      await t.step('墙色选「鼠尾草绿」、窗帘选「落地帘 + 纱帘」');
      await t.eval(
        `(()=>{const s=document.querySelector('#rmWall');s.value='#b9c2b2';s.dispatchEvent(new Event('change'));})()`
      );
      await t.eval(
        `(()=>{const s=document.querySelector('#rmCurtain');s.value='drapeSheer';s.dispatchEvent(new Event('change'));})()`
      );
      const st = await t.eval(
        `({wc:selRoom().wallColor, c:DOC.windows[0].curtain||null, sym:document.querySelectorAll('#svg2d .curtainSym').length, msg:document.querySelector('#wMsg').textContent})`
      );
      t.assert(
        'wc-set',
        st.wc === '#b9c2b2' && !!st.c && st.c.style === 'drapeSheer' && st.sym === 3 && /鼠尾草绿/.test(st.msg),
        `墙色 ${st.wc} · 窗帘 ${JSON.stringify(st.c)} · 平面图上窗帘符号 ${st.sym} 道 · 提示「${st.msg.slice(0, 50)}…」`
      );
      await t.shot('wc-2d');

      await t.step('3D 室内：墙是刷过色的、窗两侧是帘');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
      await t.click('#btnDoll');
      await t.waitFor(`state.view!=='2d' && three && three.staticGroup && !geoDirty3D`, 20000, '3D 建好');
      const ray = await t.eval(
        `(()=>{three.staticGroup.updateMatrixWorld(true);const rc=new THREE.Raycaster();
          const hit=(o,d)=>{rc.set(new THREE.Vector3(...o),new THREE.Vector3(...d).normalize());const h=rc.intersectObject(three.staticGroup,true).filter(x=>x.object.visible)[0];return h&&h.object.material&&h.object.material.userData||{};};
          const c=[${mid[0]},4,${mid[1]}], s=DOC.windows[0].geom, wx=s.x1+(s.x2-s.x1)*0.03;
          return {left:!!hit(c,[-1,0,0]).roomPaint, side:hit([wx,4,${mid[1]}],[0,0,-1]).curtain||'', mid:hit([(s.x1+s.x2)/2,4,${mid[1]}],[0,0,-1]).curtain||''};})()`
      );
      t.assert(
        'wc-3d',
        ray.left && ray.side === 'drape' && ray.mid === 'sheer',
        `朝左墙打到漆=${ray.left} · 窗边打到「${ray.side}」· 窗中间打到「${ray.mid}」（落地帘收在两侧、中间是纱帘）`
      );
      await t.shot('wc-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      t.assert('wc-cleaned', true, '回到内置户型');
    },
  },

  {
    name: 'deco-preview-bind',
    title:
      'S28-02 / S28-16 装修预览绑定对象：自定义颜色面板真鼠标拖色相（不确认）→ 真鼠标点另一个房间 → 原房间回到原值、撤销记录不变 → 真实刷新后也没留下；预览中改名 / 导出 CSV 都不带预览色；吸管开着换工具 / 点「摆家具」→ 吸管收起',
    run: async (t) => {
      /* research/17 S28-02 (a)：预览快照以前只认槽位种类，换了选中对象就直接扔掉快照 —— 上一个房间留着试的颜色、刷新后撤不回来。
         房间按运行时派生（能识别出自己范围、名字点不压在洁具上的前两间），不写死户型 */
      await t.step('进装修；左栏点两个能识别出范围的房间');
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      const ids = await t.eval(
        `effRooms().filter(r=>r.pos && !(typeof roomSharedWith==='function' && roomSharedWith(r)) && !effFixtures().some(f=>inFxFoot(f, r.pos, 0.8))).slice(0,2).map(r=>r.id)`
      );
      t.assert('dpb-two-rooms', ids.length === 2, '派生出的两间：' + ids.join(' / '));
      if (ids.length < 2) return;
      for (const id of ids) {
        await t.click(`#dpRooms .roomRow[data-room="${id}"]`);
        await t.waitFor(
          `wallEdit.sel && wallEdit.sel.id==='${id}' && !!effRooms().find(r=>r.id==='${id}').poly`,
          5000,
          '选中并识别范围'
        );
      }
      await t.click(`#dpRooms .roomRow[data-room="${ids[0]}"]`);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id==='${ids[0]}'`, 5000, '选中第一间');
      const wc = `(effRooms().find(r=>r.id==='${ids[0]}').wallColor||null)`;
      const w0 = await t.eval(wc);

      await t.step('墙面 → ＋ 自定义颜色 → 真鼠标拖色相（不点「用这个颜色」）');
      await t.click('#mrWall');
      await t.waitFor(`MP.slot && MP.slot.key==='roomWall'`, 5000, '墙面选择器');
      await t.click('#matPicker .mpCustomBtn');
      await t.waitFor(`getComputedStyle(document.querySelector('#mpCustom')).display!=='none'`, 5000, '自定义颜色面板');
      const sat = await t.rectOf('#mpSat');
      await t.drag({ x: sat.x - sat.w * 0.4, y: sat.y }, { x: sat.x + sat.w * 0.2, y: sat.y });
      const hue = await t.rectOf('#mpHue');
      await t.drag({ x: hue.x - hue.w * 0.35, y: hue.y }, { x: hue.x - hue.w * 0.1, y: hue.y });
      const prev = await t.eval(wc);
      const u0 = await t.eval(`undoRing.length`);
      t.assert('dpb-previewing', !!prev && prev !== w0, `原墙色 ${w0 || '白墙'} → 预览中 ${prev}（还没确认）`);
      await t.shot('dpb-previewing');

      await t.step('真鼠标点平面图上的另一个房间');
      const pB = await t.eval(`effRooms().find(r=>r.id==='${ids[1]}').pos`);
      await t.click(await t.planPoint(pB[0], pB[1]));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id==='${ids[1]}'`, 5000, '选中第二间');
      const after = await t.eval(
        `({a:${wc}, u:undoRing.length, snap:MP.prevSnap, custom:getComputedStyle(document.querySelector('#mpCustom')).display})`
      );
      t.assert(
        'dpb-restored-on-retarget',
        after.a === w0 && after.u === u0 && after.snap === null && after.custom === 'none',
        `第一间墙色 ${after.a || '白墙'}（原 ${w0 || '白墙'}）· 撤销记录 ${u0}→${after.u} · 自定义面板收起=${after.custom === 'none'}`
      );

      await t.step('在第二间正常换一次地面（会存档），然后真实刷新：第一间的墙色还是原来的');
      await t.click('#mrFloor');
      await t.waitFor(`MP.slot && MP.slot.key==='roomFloor'`, 5000, '地面选择器');
      await t.click('#matPicker .mpGrid .mpTile[data-id="oakNatural"]');
      await t.waitFor(
        `(effRooms().find(r=>r.id==='${ids[1]}').floor||{}).mat==='oakNatural'`,
        5000,
        '第二间换上自然橡木'
      );
      await t.key('Escape', 'Escape', 27);
      await t.reload();
      const re = await t.eval(wc);
      t.assert('dpb-reload-clean', re === w0, `刷新后第一间墙色 ${re || '白墙'}（原 ${w0 || '白墙'}）`);

      await t.step(
        '预览中（自定义颜色，不确认）真键盘改户型名 + 回车（会存档）→ 关掉面板放弃 → 真实刷新：墙色还是原来的'
      );
      /* S28a 复核 F1：改名 / 换昼夜 / 换窗外景都会存档；以前存进去的是带着没确认预览的那份文档 ——
         放弃预览后内存回去了、存档没回去，刷新后变成真的，而且撤不回 */
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      await t.click(`#dpRooms .roomRow[data-room="${ids[0]}"]`);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id==='${ids[0]}'`, 5000, '选中第一间');
      await t.click('#mrWall');
      await t.waitFor(`MP.slot && MP.slot.key==='roomWall'`, 5000, '墙面选择器');
      await t.click('#matPicker .mpCustomBtn');
      await t.waitFor(`getComputedStyle(document.querySelector('#mpCustom')).display!=='none'`, 5000, '自定义颜色面板');
      const hue2 = await t.rectOf('#mpHue');
      await t.drag({ x: hue2.x - hue2.w * 0.3, y: hue2.y }, { x: hue2.x + hue2.w * 0.25, y: hue2.y });
      const pv2 = await t.eval(wc);
      const nm = '复核 F1 ' + Date.now().toString(36).slice(-4);
      await t.type('#planName', nm);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`DOC.name===${JSON.stringify(nm)}`, 5000, '改名生效');
      const during = await t.eval(
        `(((JSON.parse(STORE.get(DOC_KEY))||{}).rooms||[]).find(r=>r.id==='${ids[0]}')||{}).wallColor||null`
      );
      await t.key('Escape', 'Escape', 27);
      if (await t.eval(`getComputedStyle(document.querySelector('#mpCustom')).display!=='none'`))
        await t.click('#mpCustomX');
      await t.reload();
      const re2 = await t.eval(wc),
        nm2 = await t.eval(`DOC.name`);
      t.assert(
        'dpb-rename-while-previewing',
        !!pv2 && pv2 !== w0 && during === w0 && re2 === w0 && nm2 === nm,
        `预览 ${pv2} · 改名后存档里的墙色 ${during || '白墙'} · 刷新后 ${re2 || '白墙'}（原 ${w0 || '白墙'}）· 名字「${nm2}」`
      );

      await t.step('清单页签：没摆家具，真点「导出 CSV」→ 下载的文件里有地板用量（以前整块底栏藏着，点不到）');
      /* S28a 复核 F4：底栏以前只看家具件数 —— 只铺了地板 / 只刷了墙，用量导不出来 */
      await t.click('#tabList');
      const fs = await import('node:fs');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.csv')) fs.rmSync(t.downloads + '/' + n, { force: true });
      const nItems = await t.eval(`state.items.length`);
      await t.click('#plCsv');
      let csvPath = null;
      const tc0 = Date.now();
      while (Date.now() - tc0 < 20000 && !csvPath) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => n.endsWith('采购清单.csv'));
          if (f && fs.statSync(t.downloads + '/' + f).size > 0) csvPath = t.downloads + '/' + f; // 文件先建出来、内容后写：空的时候还不算下载完
        }
        if (!csvPath) await new Promise((r) => setTimeout(r, 300));
      }
      const csv = csvPath ? fs.readFileSync(csvPath, 'utf8') : '';
      const oakName = await t.eval(`floorPreset('oakNatural').name`);
      t.assert(
        'dpb-csv-without-furniture',
        nItems === 0 && !!csvPath && csv.indexOf('"地板","' + oakName + '"') >= 0,
        csvPath
          ? `家具 ${nItems} 件 · ${csvPath.split('/').pop()} 里有「地板 · ${oakName}」=${csv.indexOf('"地板","' + oakName + '"') >= 0}`
          : '20s 内没有 CSV 下载文件'
      );
      await t.click('#tabInsp');

      await t.step(
        '预览中（自定义颜色，不确认）真点清单页签 →「导出 CSV」：下载的文件里没有预览色，清单里也不列它 → 关掉面板放弃'
      );
      /* S28a 复核第 2 轮 R2-01 / R2-02：F1 守住了存档和导出户型，清单的「导出 CSV / 复制清单」还读着带预览的文档 ——
         交出去的采购单里有一桶没确认过的颜色 */
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      await t.click(`#dpRooms .roomRow[data-room="${ids[0]}"]`);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id==='${ids[0]}'`, 5000, '选中第一间');
      await t.click('#mrWall');
      await t.waitFor(`MP.slot && MP.slot.key==='roomWall'`, 5000, '墙面选择器');
      await t.click('#matPicker .mpCustomBtn');
      await t.waitFor(`getComputedStyle(document.querySelector('#mpCustom')).display!=='none'`, 5000, '自定义颜色面板');
      const hue3 = await t.rectOf('#mpHue');
      await t.drag({ x: hue3.x - hue3.w * 0.25, y: hue3.y }, { x: hue3.x + hue3.w * 0.3, y: hue3.y });
      const pv3 = await t.eval(wc);
      await t.click('#tabList');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.csv')) fs.rmSync(t.downloads + '/' + n, { force: true });
      await t.click('#plCsv');
      let csvPath3 = null;
      const tc3 = Date.now();
      while (Date.now() - tc3 < 20000 && !csvPath3) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => n.endsWith('采购清单.csv'));
          if (f) csvPath3 = t.downloads + '/' + f;
        }
        if (!csvPath3) await new Promise((r) => setTimeout(r, 300));
      }
      const csv3 = csvPath3 ? fs.readFileSync(csvPath3, 'utf8') : '';
      const list3 = await t.eval(`document.querySelector('#plRows').textContent`);
      const still3 = await t.eval(`MP.prevSnap!==null && ${wc}===${JSON.stringify(pv3)}`);
      const inCsv = !!pv3 && csv3.toLowerCase().indexOf(pv3.toLowerCase()) >= 0,
        inList = !!pv3 && list3.toLowerCase().indexOf(pv3.toLowerCase()) >= 0;
      t.assert(
        'dpb-csv-sans-preview',
        !!pv3 &&
          pv3 !== w0 &&
          still3 &&
          !!csvPath3 &&
          !inCsv &&
          !inList &&
          csv3.indexOf('"地板","' + oakName + '"') >= 0,
        csvPath3
          ? `预览 ${pv3}（还在预览=${still3}）· CSV 里有预览色=${inCsv} · 清单里有=${inList} · 地板那一行还在=${csv3.indexOf('"地板","' + oakName + '"') >= 0}`
          : '20s 内没有 CSV 下载文件'
      );
      await t.shot('dpb-csv-sans-preview');
      await t.click('#tabInsp');
      if (await t.eval(`getComputedStyle(document.querySelector('#mpCustom')).display!=='none'`))
        await t.click('#mpCustomX');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`!MP.slot && ${wc}===${JSON.stringify(w0)}`, 5000, '放弃预览、选择器关闭');

      await t.step('吸管按钮开着、吸到一间的地面 → 点「分区线」→ 吸管收起；真点平面图 = 分区线的第一个点（不是粘贴）');
      /* S28a 复核第 2 轮 R2-03 / R2-01：换工具时吸管按钮的高亮被清掉、吸管却还开着，平面图上的下一下被它接走 */
      if (!(await t.eval(`wallEdit.on && wallEdit.area==='deco'`))) {
        await t.click('#modeDeco');
        await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      }
      await t.click('#decoToolSeg button[data-t="pipette"]');
      await t.waitFor(`PIP.on`, 5000, '吸管开');
      const pS = await t.eval(`effRooms().find(r=>r.id==='${ids[1]}').pos`);
      await t.click(await t.planPoint(pS[0], pS[1]));
      await t.waitFor(`PIP.on && !!PIP.src`, 5000, '吸到第二间的地面');
      const fl0 = await t.eval(`JSON.stringify(effRooms().find(r=>r.id==='${ids[0]}').floor||null)`);
      const u3 = await t.eval(`undoRing.length`);
      await t.click('#decoToolSeg button[data-t="zone"]');
      const st3 = await t.eval(
        `({on:PIP.on, cls:document.body.classList.contains('pipette'), btn:document.querySelector('#decoToolSeg button[data-t="pipette"]').classList.contains('on'), tool:wallEdit.tool})`
      );
      const pT = await t.eval(`effRooms().find(r=>r.id==='${ids[0]}').pos`);
      await t.click(await t.planPoint(pT[0], pT[1]));
      const af3 = await t.eval(
        `({pts:wallEdit.drawPts.length, fl:JSON.stringify(effRooms().find(r=>r.id==='${ids[0]}').floor||null), u:undoRing.length, on:PIP.on})`
      );
      t.assert(
        'dpb-pipette-off-on-tool-switch',
        !st3.on &&
          !st3.cls &&
          !st3.btn &&
          st3.tool === 'zone' &&
          af3.pts === 1 &&
          af3.fl === fl0 &&
          af3.u === u3 &&
          !af3.on,
        `点「分区线」后 PIP.on=${st3.on} · body.pipette=${st3.cls} · 吸管按钮亮=${st3.btn} · 工具=${st3.tool} ｜ 点平面图：分区线点数 ${af3.pts} · 第一间地面不变=${af3.fl === fl0} · 撤销 ${u3}→${af3.u}`
      );
      await t.key('Escape', 'Escape', 27);
      await t.click('#decoToolSeg button[data-t="deco"]');
      await t.waitFor(`wallEdit.tool==='deco' && !wallEdit.drawPts.length`, 5000, '回到「选择」');

      await t.step('吸管开着点「摆家具」→ 吸管收起，光标不再是吸管');
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      await t.click('#decoToolSeg button[data-t="pipette"]');
      await t.waitFor(`PIP.on && document.body.classList.contains('pipette')`, 5000, '吸管开');
      await t.click('#modeFurn');
      await t.waitFor(`!wallEdit.on`, 5000, '回到摆家具');
      const pip = await t.eval(
        `({on:PIP.on, cls:document.body.classList.contains('pipette'), cur:document.querySelector('#svg2d').style.cursor})`
      );
      t.assert(
        'dpb-pipette-off',
        !pip.on && !pip.cls && !/svg/.test(pip.cur),
        `PIP.on=${pip.on} · body.pipette=${pip.cls} · 光标「${pip.cur || '缺省'}」`
      );
    },
  },

  {
    name: 'add-window',
    title:
      '开窗 / 改窗：空白户型真鼠标画一圈墙 →「加窗」悬停看预览 → 点上墙 = 开一扇 120cm 的窗（墙拆成三段）→ 真键盘改窗台 / 窗高 → 拖窗 = 沿墙滑、方向键 1cm / Shift 10cm → Ctrl+Z 一步一步退 →「加门」点实墙 = 开门洞放门 → 3D 窗台以下是墙 → 删户型',
    run: async (t) => {
      /* S22a（research/12 W1–W6）。用户点名的两个入口：「加窗」与「墙换窗」。全程真鼠标 / 真键盘：
         悬停预览、点墙开窗、窗台 / 窗高输入框（真打字 + 回车）、拖窗身（斜着拖只取沿墙分量）、方向键步长、撤销、加门点实墙。 */
      await t.step('新建空白户型，真鼠标画一圈墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const A = [cv.x1 + 1, cv.y1 + 1],
        B = [cv.x2 - 1, cv.y1 + 1],
        C = [cv.x2 - 1, cv.y2 - 1],
        D = [cv.x1 + 1, cv.y2 - 1];
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      await t.eval(`document.querySelector('#wType').value='w'`);
      for (const [p, q] of [
        [A, B],
        [B, C],
        [C, D],
        [D, A],
      ]) {
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段提交');
      }
      const nWalls = await t.eval(`DOC.walls.filter(w=>w.src==='user').length`);
      t.assert('aw-walls-drawn', nWalls === 4, `画了 ${nWalls} 段墙`);

      await t.step('「加窗」：悬停在上墙中间 → 蓝色预览 + 三个读数；点一下开窗');
      await t.click('#wtoolSeg button[data-t="win"]');
      await t.waitFor(`wallEdit.tool==='win'`, 5000, 'tool=win');
      const ctl = await t.eval(
        `({vis:getComputedStyle(document.querySelector('#winAddCtl')).display!=='none', w:document.querySelector('#waW').value, sill:document.querySelector('#waSill').value, h:document.querySelector('#waH').value})`
      );
      t.assert(
        'aw-tool-bar',
        ctl.vis && ctl.w === '120' && ctl.sill === '67' && ctl.h === '158',
        `工具条在=${ctl.vis} · 宽 ${ctl.w} · 窗台 ${ctl.sill} · 窗高 ${ctl.h}`
      );
      const M = [(A[0] + B[0]) / 2 + 0.05, A[1]];
      const pm = await t.planPoint(M[0], M[1]);
      await t.mouse('mouseMoved', pm.x - 30, pm.y + 40);
      await t.mouse('mouseMoved', pm.x, pm.y);
      await t.waitFor(`!!wallEdit.winPreview`, 5000, '出现预览');
      const pv = await t.eval(
        `({n:document.querySelectorAll('#svg2d .winPreview text').length, band:document.querySelectorAll('#svg2d .winPreview polygon').length, txt:[...document.querySelectorAll('#svg2d .winPreview text')].map(e=>e.textContent)})`
      );
      t.assert('aw-preview', pv.n === 3 && pv.band === 1, `预览：一截蓝带 ×${pv.band} · 读数 ${pv.txt.join(' / ')}`);
      await t.shot('aw-preview');
      await t.click(pm);
      await t.waitFor(`DOC.windows.length===1`, 5000, '开出一扇窗');
      const w0 = await t.eval(
        `(()=>{const w=DOC.windows[0],g=w.geom;const top=DOC.walls.filter(x=>Math.abs(x.geom.y1-g.y1)<1e-3&&Math.abs(x.geom.y2-g.y1)<1e-3);
          return {y:g.y1, len:Math.hypot(g.x2-g.x1,g.y2-g.y1)*30.48, cx:(g.x1+g.x2)/2, x1:g.x1, x2:g.x2, top:top.length,
            joinL:top.some(x=>Math.abs(Math.max(x.geom.x1,x.geom.x2)-Math.min(g.x1,g.x2))<1e-4),
            joinR:top.some(x=>Math.abs(Math.min(x.geom.x1,x.geom.x2)-Math.max(g.x1,g.x2))<1e-4),
            sel:wallEdit.sel&&wallEdit.sel.id===w.id, msg:document.querySelector('#wMsg').textContent, undo:undoRing.length};})()`
      );
      t.assert(
        'aw-window-opened',
        Math.abs(w0.len - 120) < 0.5 &&
          Math.abs(w0.cx - (A[0] + B[0]) / 2) < 1e-3 &&
          w0.top === 2 &&
          w0.joinL &&
          w0.joinR &&
          w0.sel &&
          /^已开窗/.test(w0.msg),
        `窗 ${w0.len.toFixed(1)}cm · 中心吸到墙段中点=${Math.abs(w0.cx - (A[0] + B[0]) / 2) < 1e-3} · 上墙剩 ${w0.top} 段、两头接着=${w0.joinL && w0.joinR} · 选中=${w0.sel} · 「${w0.msg.slice(0, 40)}…」`
      );

      await t.step('窗台 / 窗高：真键盘输入 90 / 150 → 回车');
      await t.type('#wWinSill', '90');
      await t.key('Enter', 'Enter', 13);
      await t.type('#wWinH', '150');
      await t.key('Enter', 'Enter', 13);
      const hs = await t.eval(`({sill:DOC.windows[0].sill*30.48, head:DOC.windows[0].head*30.48})`);
      t.assert(
        'aw-sill-height',
        Math.abs(hs.sill - 90) < 0.6 && Math.abs(hs.head - 240) < 0.6,
        `窗台 ${hs.sill.toFixed(1)}cm · 窗顶 ${hs.head.toFixed(1)}cm（90 + 150）`
      );

      await t.step(
        'S22b 款式：下拉选「平开（左开）」→ 平面图上扇从西端（站在室内看的左边）开向室内；真鼠标点「磨砂玻璃」'
      );
      await t.eval(
        `(()=>{const s=document.querySelector('#wWinStyle');s.value='casement:l';s.dispatchEvent(new Event('change'));})()`
      );
      await t.click('#wWinFrostSeg button:nth-child(2)'); // F2：分段控件「玻璃 [透明｜磨砂]」，原按钮是隐藏的影子控件
      const sty = await t.eval(
        `(()=>{const w=DOC.windows[0],g=w.geom;
          const ls=[...document.querySelectorAll('#svg2d line[stroke="#5f9fd8"]')].map(l=>[+l.getAttribute('x1')/S,+l.getAttribute('y1')/S,+l.getAttribute('x2')/S,+l.getAttribute('y2')/S]).filter(l=>Math.hypot(l[2]-l[0],l[3]-l[1])>3);
          return {style:w.style, hand:w.hand||'', frost:!!w.frost, west:Math.min(g.x1,g.x2), y:g.y1, leaf:ls[0]||null,
            frostLine:document.querySelectorAll('#svg2d line[stroke="#f4f7fa"]').length, btn:(document.querySelector('#wWinFrostSeg button.on')||{}).textContent};})()`
      );
      t.assert(
        'aw-style-hand-frost',
        sty.style === 'casement' &&
          sty.hand === 'l' &&
          sty.frost &&
          !!sty.leaf &&
          Math.abs(sty.leaf[0] - sty.west) < 0.02 &&
          sty.leaf[3] > sty.y + 0.5 &&
          sty.frostLine === 1 &&
          sty.btn === '磨砂',
        `款式 ${sty.style} / ${sty.hand} · 扇从 x=${sty.leaf ? sty.leaf[0].toFixed(2) : '?'}（西端 ${sty.west.toFixed(2)}）开向 y=${sty.leaf ? sty.leaf[3].toFixed(2) : '?'}（墙线 ${sty.y.toFixed(2)}，室内在南）· 磨砂=${sty.frost}「${sty.btn}」`
      );

      await t.step('选择工具：斜着拖窗身 → 只沿墙滑，两头的墙跟着伸缩');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const ppf = await t.eval(`document.querySelector('#svg2d').getScreenCTM().a*S`);
      const c0 = await t.planPoint((w0.x1 + w0.x2) / 2, w0.y);
      await t.drag(c0, { x: c0.x + ppf * 2, y: c0.y + ppf * 0.6 });
      const w1 = await t.eval(
        `(()=>{const g=DOC.windows[0].geom;const top=DOC.walls.filter(x=>Math.abs(x.geom.y1-${w0.y})<1e-3&&Math.abs(x.geom.y2-${w0.y})<1e-3);
          return {x1:g.x1, y1:g.y1, y2:g.y2, joinL:top.some(x=>Math.abs(Math.max(x.geom.x1,x.geom.x2)-Math.min(g.x1,g.x2))<1e-4),
            joinR:top.some(x=>Math.abs(Math.min(x.geom.x1,x.geom.x2)-Math.max(g.x1,g.x2))<1e-4)};})()`
      );
      t.assert(
        'aw-slide-along-wall',
        Math.abs(w1.x1 - w0.x1 - 2) < 0.1 &&
          Math.abs(w1.y1 - w0.y) < 1e-6 &&
          Math.abs(w1.y2 - w0.y) < 1e-6 &&
          w1.joinL &&
          w1.joinR,
        `沿墙挪了 ${(w1.x1 - w0.x1).toFixed(2)}ft（拖了 2ft 横 + 0.6ft 竖）· 离开墙线=${Math.abs(w1.y1 - w0.y) >= 1e-6} · 两头的墙接着=${w1.joinL && w1.joinR}`
      );

      await t.step('方向键：→ 1cm、Shift+→ 10cm（沿墙）');
      await t.key('ArrowRight', 'ArrowRight', 39);
      const x2a = await t.eval(`DOC.windows[0].geom.x1`);
      await t.key('ArrowRight', 'ArrowRight', 39, 8);
      const x2b = await t.eval(`DOC.windows[0].geom.x1`);
      t.assert(
        'aw-arrow-steps',
        Math.abs((x2a - w1.x1) * 30.48 - 1) < 0.05 && Math.abs((x2b - x2a) * 30.48 - 10) < 0.05,
        `→ ${((x2a - w1.x1) * 30.48).toFixed(2)}cm · Shift+→ ${((x2b - x2a) * 30.48).toFixed(2)}cm`
      );

      await t.step('Ctrl+Z：方向键（一步）→ 拖动 → 磨砂 → 款式 → 窗高 → 窗台 → 开窗，一步一步退回一整段墙');
      for (let i = 0; i < 7; i++) await t.key('z', 'KeyZ', 90, 2);
      const un = await t.eval(
        `({win:DOC.windows.length, top:DOC.walls.filter(x=>Math.abs(x.geom.y1-${w0.y})<1e-3&&Math.abs(x.geom.y2-${w0.y})<1e-3).length})`
      );
      t.assert('aw-undo-chain', un.win === 0 && un.top === 1, `撤 7 步后：窗 ${un.win} 扇 · 上墙 ${un.top} 段`);

      await t.step('「加门」点在下墙（实墙）上 → 先开门洞再放门（80cm）');
      await t.click('#wtoolSeg button[data-t="door"]');
      await t.waitFor(`wallEdit.tool==='door'`, 5000, 'tool=door');
      await t.click(await t.planPoint((C[0] + D[0]) / 2 - 2, C[1]));
      await t.waitFor(`DOC.doors.length===1`, 5000, '放了一扇门');
      const dr = await t.eval(
        `(()=>{const d=DOC.doors[0].geom;return {len:Math.hypot(d.x2-d.x1,d.y2-d.y1)*30.48, gap:DOC.walls.some(w=>w.kind==='opening'&&Math.abs(w.geom.x1-d.x1)<1e-3), sel:wallEdit.sel&&wallEdit.sel.kind};})()`
      );
      t.assert(
        'aw-door-on-wall',
        Math.abs(dr.len - 80) < 0.5 && dr.gap && dr.sel === 'door',
        `门 ${dr.len.toFixed(1)}cm · 门洞在=${dr.gap} · 选中=${dr.sel}`
      );

      await t.step('3D：重新开一扇（窗台 90）→ 窗台以下打到墙、窗台以上打到玻璃');
      await t.click('#wtoolSeg button[data-t="win"]');
      await t.waitFor(`wallEdit.tool==='win'`, 5000, 'tool=win');
      await t.type('#waSill', '90');
      await t.key('Enter', 'Enter', 13);
      await t.click(pm);
      await t.waitFor(`DOC.windows.length===1`, 5000, '开出一扇窗');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
      await t.click('#btnDoll');
      await t.waitFor(`state.view!=='2d' && three && three.staticGroup && !geoDirty3D`, 20000, '3D 建好');
      const ray = await t.eval(
        `(()=>{three.staticGroup.updateMatrixWorld(true);const rc=new THREE.Raycaster();const g=DOC.windows[0].geom,cx=(g.x1+g.x2)/2,cz=g.y1+3,el=curElev();
          const hit=(y)=>{rc.set(new THREE.Vector3(cx,el+y,cz),new THREE.Vector3(0,0,-1));const h=rc.intersectObject(three.staticGroup,true).filter(x=>x.object.visible)[0];
            if(!h)return 'none';const m=h.object.material||{};return (m.transparent&&m.opacity<0.5)?'glass':'solid';};
          return {low:hit(45/30.48), mid:hit(165/30.48)};})()`
      );
      t.assert(
        'aw-3d-sill',
        ray.low === 'solid' && ray.mid === 'glass',
        `离地 45cm 打到 ${ray.low} · 165cm 打到 ${ray.mid}`
      );
      await t.shot('aw-3d');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      t.assert('aw-cleaned', true, '回到内置户型');
    },
  },

  {
    name: 's28c-length-enter',
    title:
      'S28c 改户型：空白户型画一圈墙 → 选中一段 → 真键盘在「长度」里打真实长度 → 真鼠标点「⋯」（这段墙不许先被改掉）→ 点「按选中这段的真实长度缩放整张图…」两次 → 整张图按比例缩放、构件数不变、Ctrl+Z 一步回去 → 焦点停在「⋯」/ 房间行 / 材质行 / 材质格子 / 「完成」/「文件 ▾」上按真回车都能激活 → 删户型',
    run: async (t) => {
      await t.step('新建空白户型，真鼠标画一圈墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {x1,y1,x2,y2};})()`
      );
      const A = [cv.x1 + 1, cv.y1 + 1],
        B = [cv.x2 - 1, cv.y1 + 1],
        C = [cv.x2 - 1, cv.y2 - 1],
        D = [cv.x1 + 1, cv.y2 - 1];
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      await t.eval(`document.querySelector('#wType').value='w'`);
      for (const [p, q] of [
        [A, B],
        [B, C],
        [C, D],
        [D, A],
      ]) {
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 6000, '这段提交');
      }
      const nW = await t.eval(`DOC.walls.length`);
      t.assert('s28c-walls-drawn', nW === 4, `画了 ${nW} 段墙`);

      await t.step('选中上墙 → 真键盘在「长度」里打真实长度 → 真鼠标点「⋯」');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const top = await t.eval(
        `(()=>{const y=${A[1]};const w=DOC.walls.find(e=>Math.abs(e.geom.y1-y)<0.3&&Math.abs(e.geom.y2-y)<0.3);` +
          `const g=w.geom;return {id:w.id,mx:(g.x1+g.x2)/2,my:(g.y1+g.y2)/2,L:Math.hypot(g.x2-g.x1,g.y2-g.y1)};})()`
      );
      await t.click(await t.planPoint(top.mx, top.my));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.id===${JSON.stringify(top.id)}`, 6000, '选中上墙');
      const want = Math.round(top.L * 1.25 * 30.48);
      /* 长度框里回车提交之后，焦点还在框里就按 ⌘Z = 撤这次改动；打到一半没提交时 ⌘Z 归浏览器，不动文档 */
      const lenNow = () =>
        t.eval(
          `(()=>{const g=entById(${JSON.stringify(top.id)}).geom;return {L:Math.hypot(g.x2-g.x1,g.y2-g.y1), box:document.querySelector('#wLen').value, undo:undoRing.length, focus:document.activeElement.id, sel:!!wallEdit.sel, shown:document.querySelector('#wLen').offsetParent!==null};})()`
        );
      const len0 = await lenNow();
      const shorter = Math.round(top.L * 0.8 * 30.48);
      await t.type('#wLen', String(shorter));
      await t.key('z', 'KeyZ', 90, 4);
      const half = await lenNow();
      await t.type('#wLen', String(shorter));
      await t.key('Enter', 'Enter', 13);
      const done = await lenNow();
      if (done.focus !== 'wLen') await t.eval(`document.querySelector('#wLen').focus()`);
      await t.key('z', 'KeyZ', 90, 4);
      const back = await lenNow();
      t.assert(
        'len-field-undo-key',
        half.undo === len0.undo &&
          Math.abs(half.L - top.L) < 1e-6 &&
          Math.abs(done.L * 30.48 - shorter) < 0.6 &&
          Math.abs(back.L - top.L) < 1e-6 &&
          (!back.shown || Math.abs(+back.box - +len0.box) < 0.11), // 撤销会放开选中、框收起；还开着就不许留旧数
        `打到一半按 ⌘Z 撤销环 ${len0.undo}→${half.undo} · 提交后 ${(done.L * 30.48).toFixed(1)}cm · 在框里按 ⌘Z 回到 ${(back.L * 30.48).toFixed(1)}cm（原 ${(top.L * 30.48).toFixed(1)}）· 框里「${back.box}」 选中=${back.sel} 看得见=${back.shown}`
      );
      if (!(await t.eval(`!!wallEdit.sel && wallEdit.sel.id===${JSON.stringify(top.id)}`))) {
        await t.click(await t.planPoint(top.mx, top.my));
        await t.waitFor(`wallEdit.sel && wallEdit.sel.id===${JSON.stringify(top.id)}`, 6000, '重新选中上墙');
      }
      await t.type('#wLen', String(want));
      await t.click('#wMoreBtn');
      await t.waitFor(`getComputedStyle(document.querySelector('#wMoreMenu')).display!=='none'`, 5000, '「⋯」菜单打开');
      const afterMore = await t.eval(
        `(()=>{const g=entById(${JSON.stringify(top.id)}).geom;return {L:Math.hypot(g.x2-g.x1,g.y2-g.y1), box:document.querySelector('#wLen').value, undo:undoRing.length};})()`
      );
      t.assert(
        's28c-05-blur-no-commit',
        Math.abs(afterMore.L - top.L) < 1e-6 && afterMore.box === String(want),
        `点「⋯」之后墙长 ${(top.L * 30.48).toFixed(1)} → ${(afterMore.L * 30.48).toFixed(1)}cm · 框里 ${afterMore.box}`
      );

      await t.step('点「按选中这段的真实长度缩放整张图…」两次（第一次只确认）');
      await t.click('#calBtn');
      const arm = await t.eval(`document.querySelector('#wMsg').textContent`);
      await t.click('#calBtn');
      await t.waitFor(`/整图已按/.test(document.querySelector('#wMsg').textContent)`, 6000, '缩放完成');
      const sc = await t.eval(
        `(()=>{const g=entById(${JSON.stringify(top.id)}).geom;return {L:Math.hypot(g.x2-g.x1,g.y2-g.y1), n:DOC.walls.length, undo:undoRing.length, msg:document.querySelector('#wMsg').textContent};})()`
      );
      const k = sc.L / top.L;
      t.assert(
        's28c-05-rescaled',
        /再点一次/.test(arm) && Math.abs(sc.L * 30.48 - want) < 0.6 && sc.n === nW && sc.undo === afterMore.undo + 1,
        `第一次「${arm.slice(0, 24)}」· 缩放 ×${k.toFixed(4)} · 墙 ${nW}→${sc.n} · 撤销 +${sc.undo - afterMore.undo} · ${sc.msg.slice(0, 30)}`
      );
      await t.shot('s28c-rescaled');
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(
        `(()=>{const g=entById(${JSON.stringify(top.id)}).geom;return Math.abs(Math.hypot(g.x2-g.x1,g.y2-g.y1)-${top.L})<1e-6;})()`,
        6000,
        'Ctrl+Z 回到缩放前'
      );
      t.assert('s28c-05-undo', true, 'Ctrl+Z 一步回到缩放前');

      await t.step('焦点停在按钮上按真回车：「⋯」打开菜单');
      /* 前提：「⋯」菜单是关着的（上一步点缩放时它开着；按钮是开关，回车 = 再点一下） */
      await t.eval(
        `(closeMenus(), document.activeElement&&document.activeElement.blur(), document.querySelector('#wMoreBtn').focus())`
      );
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`getComputedStyle(document.querySelector('#wMoreMenu')).display!=='none'`, 4000, '回车打开「⋯」');
      t.assert('s28c-40-enter-more', true, '焦点在「⋯」上回车 = 打开菜单');
      await t.key('Escape', 'Escape', 27);

      await t.step('识别一个房间 → 装修：房间行 / 材质行 / 材质格子上按真回车');
      await t.click('#wtoolSeg button[data-t="room"]');
      await t.click(await t.planPoint((A[0] + C[0]) / 2, (A[1] + C[1]) / 2));
      await t.waitFor(`(DOC.rooms||[]).some(r=>r.poly)`, 6000, '识别出房间');
      const rid = await t.eval(`DOC.rooms.find(r=>r.poly).id`);
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
      await t.eval(`(wallEdit.sel=null, updateWallBarFromSel(), document.querySelector('#dpRooms .roomRow').focus())`);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 4000, '回车选中房间');
      await t.eval(`document.querySelector('#mrFloor').focus()`);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`document.querySelector('#matPicker').style.display!=='none'`, 4000, '回车打开地面选择器');
      const cellId = await t.eval(
        `(()=>{const b=[...document.querySelectorAll('#mpBody .mpGrid button')].find(x=>x.dataset.id&&x.dataset.id!=='oakSmoke'&&x.offsetParent);if(!b)return null;b.focus();return b.dataset.id;})()`
      );
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(
        `(()=>{const r=DOC.rooms.find(x=>x.id===${JSON.stringify(rid)});return !!(r&&r.floor&&r.floor.mat===${JSON.stringify(cellId)});})()`,
        4000,
        '回车选定这种地面'
      );
      t.assert('s28c-40-enter-deco', !!cellId, `房间行 → 选中 · 材质行 → 选择器 · 格子「${cellId}」→ 写进房间`);
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`document.querySelector('#matPicker').style.display==='none'`, 4000, 'Esc 关选择器');

      await t.step(
        '装修还开着：焦点停在「文件 ▾」上按真回车 = 打开文件菜单（复核 R1-04 / 第 2 轮 S28c-R2-01：放在「完成」之前，测的是装修的键盘分支）'
      );
      await t.eval(
        `(closeMenus(), document.activeElement&&document.activeElement.blur(), document.querySelector('#btnMore').focus())`
      );
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(
        `getComputedStyle(document.querySelector('#proTools')).display!=='none'`,
        4000,
        '回车打开「文件 ▾」'
      );
      const fileStill = await t.eval(`wallEdit.on && wallEdit.area==='deco'`);
      t.assert('s28c-40-enter-file', fileStill, `焦点在「文件 ▾」上回车 = 打开文件菜单 · 仍在装修=${fileStill}`);
      await t.eval(`closeMenus()`);

      await t.step('焦点停在「完成」上按真回车 = 回到摆家具');
      await t.eval(`document.querySelector('#wDone').focus()`);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`!wallEdit.on`, 4000, '回车 = 完成');
      t.assert('s28c-40-enter-done', true, '焦点在「完成」上回车 = 回到摆家具');

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
    },
  },

  {
    name: 's29c-draw-esc-undo',
    title:
      'S29c 画线中的 Esc / ⌘Z（真实键盘）：空白户型真鼠标点 4 个点 → 真 Esc = 收口成 3 段墙（一步撤销，不是整条作废）→ 画柱 3 个点 Esc = 闭合 → 墙链再点 3 个点：真 ⌘Z 只撤最后一个点、已提交的墙不动 → ⌘⇧Z 放回来 → Ctrl+Z 撤空 → 链空了 ⌘Z 才撤掉上一步（那根柱）→ 复核第 1 轮：带着没收口的链按 2 进俯瞰，真 ⌘Z 仍只撤一个点、真点顶栏「重做」放回来、按 1 回平面图链还在；柱子 3 个点在一条直线上按 Esc = 取消 → 复核第 2 轮：俯瞰里真 Esc 收口 toast 说加了几段、2D 提示行不进 3D；重做环里有一步时放不下的楼梯真 Esc 不动两个环、toast 说放不下；链上有点时真点「重做」= 重做上一步、链还在；俯瞰里清单 ◎ 选中、真 Delete 删掉的家具第一下真 ⌘Z 就回来（撤销按时间顺序）→ 复核第 3 轮：墙链 1 个点真回车说「这条线取消了」、柱子真 Esc 收口后接着画真 Backspace ×3 删不到它、俯瞰里真 Backspace 撤一个点、放不下的 4 点楼梯真鼠标挪开不画第 5 段、台面「深」真键入 200 真点「完成」toast 说已按 120 cm → 删户型',
    run: async (t) => {
      await t.step('新建空白户型，进改户型 → 画墙工具');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9;for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);}return {x1,y1};})()`
      );
      const X = cv.x1 + 2,
        Y = cv.y1 + 2;
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const st = `({w:effWalls().length, s:DOC.solids.length, u:undoRing.length, n:wallEdit.drawPts.length, tool:wallEdit.tool, on:wallEdit.on})`;

      await t.step('真鼠标点 4 个点（不闭合）→ 真 Esc');
      const a0 = await t.eval(st);
      for (const [a, b] of [
        [0, 0],
        [12, 0],
        [12, 9],
        [0, 9],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===4`, 5000, '链上 4 个点');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 之后链清空');
      const a1 = await t.eval(st);
      t.assert(
        's29c-esc-commits-chain',
        a1.w === a0.w + 3 && a1.u === a0.u + 1 && a1.on && a1.tool === 'wall',
        `真 Esc：墙 ${a0.w}→${a1.w}（要 +3）· 撤销环 +${a1.u - a0.u} · 仍在画墙=${a1.tool === 'wall'}`
      );
      await t.shot('s29c-esc-commits');

      await t.step('画柱：真鼠标点 3 个点 → 真 Esc = 闭合');
      await t.click('#wtoolSeg button[data-t="poly"]');
      await t.waitFor(`wallEdit.tool==='poly'`, 5000, 'tool=poly');
      for (const [a, b] of [
        [3, 3],
        [5, 3],
        [5, 5],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '柱上 3 个点');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 之后链清空');
      const a2 = await t.eval(st);
      t.assert(
        's29c-esc-closes-poly',
        a2.s === a1.s + 1 && a2.u === a1.u + 1,
        `柱 ${a1.s}→${a2.s} · 撤销环 +${a2.u - a1.u}`
      );

      await t.step('墙链再点 3 个点 → 真 ⌘Z 只撤最后一个点 → ⌘⇧Z 放回来 → Ctrl+Z 撤空');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      for (const [a, b] of [
        [2, 7],
        [6, 7],
        [6, 8],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '链上 3 个点');
      const last = await t.eval(`wallEdit.drawPts.map(p=>p.slice())`);
      await t.key('z', 'KeyZ', 90, 4); // ⌘（Meta）
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '⌘Z 撤掉一个点');
      const b1 = await t.eval(st);
      const tail1 = await t.eval(`wallEdit.drawPts[wallEdit.drawPts.length-1]`);
      t.assert(
        's29c-cmdz-one-point',
        b1.n === 2 &&
          b1.w === a2.w &&
          b1.s === a2.s &&
          b1.u === a2.u &&
          Math.hypot(tail1[0] - last[1][0], tail1[1] - last[1][1]) < 1e-9,
        `真 ⌘Z：链 3→${b1.n} · 墙 ${a2.w}→${b1.w} · 柱 ${a2.s}→${b1.s} · 撤销环 ${a2.u}→${b1.u}`
      );
      await t.key('Z', 'KeyZ', 90, 12); // ⌘⇧
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '⌘⇧Z 放回来');
      const tail2 = await t.eval(`wallEdit.drawPts[wallEdit.drawPts.length-1]`);
      t.assert(
        's29c-cmdshiftz-puts-back',
        Math.hypot(tail2[0] - last[2][0], tail2[1] - last[2][1]) < 1e-9,
        `放回来的点 (${tail2.map((v) => v.toFixed(2))}) = 撤掉的那个 (${last[2].map((v) => v.toFixed(2))})`
      );
      for (let i = 0; i < 3; i++) await t.key('z', 'KeyZ', 90, 2); // Ctrl
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Ctrl+Z 撤空');
      const b2 = await t.eval(st);
      t.assert(
        's29c-ctrlz-empties-chain',
        b2.w === a2.w && b2.s === a2.s && b2.u === a2.u,
        `撤空后墙 ${b2.w} · 柱 ${b2.s} · 撤销环 ${b2.u}（都不变）`
      );

      await t.step('链空了：真 ⌘Z = 全局撤销（撤掉那根柱）');
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`DOC.solids.length===${a2.s - 1}`, 5000, '撤掉那根柱');
      const b3 = await t.eval(st);
      t.assert(
        's29c-empty-chain-global-undo',
        b3.s === a2.s - 1 && b3.w === a2.w && b3.u === a2.u - 1,
        `柱 ${a2.s}→${b3.s} · 墙 ${b3.w} · 撤销环 ${a2.u}→${b3.u}`
      );

      await t.step(
        '复核第 1 轮：先提交一段，再点 3 个点 → 按 2 进俯瞰 → 真 ⌘Z 只撤一个点 → 真点顶栏「重做」放回来 → 按 1 回平面图链还在 → Esc 收口'
      );
      await t.click(await t.planPoint(X + 2, Y + 6));
      await t.click(await t.planPoint(X + 6, Y + 6));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '回车提交一段');
      for (const [a, b] of [
        [2, 7],
        [6, 7],
        [6, 8],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '链上 3 个点');
      const c0 = await t.eval(`Object.assign(${st}, {plan:PLAN_ID})`);
      await t.click('#btnDoll'); // S28g（S28-33）起画墙链上有点时数字归「键入长度」（按 2 不再切视图），改成真点顶栏「3D 俯瞰」
      await t.waitFor(`state.view==='doll'`, 8000, '进俯瞰');
      await t.key('z', 'KeyZ', 90, 4); // ⌘（Meta）
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '俯瞰里 ⌘Z 撤掉一个点');
      const c1 = await t.eval(
        `Object.assign(${st}, {plan:PLAN_ID, toast:(document.querySelector('#toast')||{}).textContent||'', redoOn:!document.querySelector('#btnRedo').disabled})`
      );
      t.assert(
        's29c-3d-cmdz-one-point',
        c1.n === 2 && c1.w === c0.w && c1.u === c0.u && c1.plan === c0.plan && /点/.test(c1.toast),
        `俯瞰里真 ⌘Z：链 3→${c1.n} · 墙 ${c0.w}→${c1.w} · 撤销环 ${c0.u}→${c1.u} · 户型不变=${c1.plan === c0.plan} · toast「${c1.toast}」`
      );
      await t.click('#btnRedo');
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '顶栏「重做」放回来');
      const c2 = await t.eval(st);
      t.assert(
        's29c-redo-btn-puts-back',
        c1.redoOn && c2.n === 3 && c2.w === c0.w && c2.u === c0.u,
        `撤点后顶栏「重做」可点=${c1.redoOn} · 真点之后链 ${c2.n} · 墙 ${c2.w} · 撤销环 ${c2.u}`
      );
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回平面图');
      const c3 = await t.eval(st);
      t.assert('s29c-chain-survives-3d', c3.n === 3 && c3.w === c0.w, `回平面图：链 ${c3.n} · 墙 ${c3.w}`);
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 收口');

      await t.step('复核第 1 轮：柱子的 3 个点在一条直线上 → 真 Esc = 取消（不收零面积的柱子）');
      await t.click('#wtoolSeg button[data-t="poly"]');
      await t.waitFor(`wallEdit.tool==='poly'`, 5000, 'tool=poly');
      const d0 = await t.eval(st);
      for (const [a, b] of [
        [2, 4],
        [4, 4],
        [6, 4],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '柱上 3 个点');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 之后链清空');
      const d1 = await t.eval(`Object.assign(${st}, {msg:document.querySelector('#wMsg').textContent})`);
      t.assert(
        's29c-collinear-poly-cancelled',
        d1.s === d0.s && d1.u === d0.u && /一条直线/.test(d1.msg),
        `共线 3 点真 Esc：柱 ${d0.s}→${d1.s} · 撤销环 ${d0.u}→${d1.u} · 提示「${d1.msg}」`
      );

      await t.step(
        '复核第 2 轮：带着链按 2 进俯瞰、真 Esc 收口 → toast 说加了几段墙；2D 画线工具的提示不写进 3D 画布（toast 不压它）'
      );
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const e0 = await t.eval(st);
      for (const [a, b] of [
        [2, 4.6],
        [5, 4.6],
        [5, 5.4],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '链上 3 个点');
      await t.click('#btnDoll'); // S28g：画墙链上有点时按 2 = 键入长度，不切视图 → 真点顶栏「3D 俯瞰」
      await t.waitFor(`state.view==='doll'`, 8000, '进俯瞰');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '俯瞰里 Esc 收口');
      const e1 = await t.eval(
        `Object.assign(${st}, (()=>{const a=document.querySelector('#toast'), b=document.querySelector('#wMsg'), ra=a.getBoundingClientRect(), rb=b.getBoundingClientRect();
          return {toast:a.textContent, wm:b.textContent, disp:getComputedStyle(b).display,
            ov: rb.width>0 && rb.height>0 && !(ra.right<=rb.left||rb.right<=ra.left||ra.bottom<=rb.top||rb.bottom<=ra.top)};})())`
      );
      t.assert(
        's29c-r2-3d-esc-says-result',
        e1.w === e0.w + 2 &&
          e1.u === e0.u + 1 &&
          /收口/.test(e1.toast) &&
          /2 段墙/.test(e1.toast) &&
          e1.disp === 'none' &&
          !e1.ov,
        `俯瞰里真 Esc：墙 ${e0.w}→${e1.w} · 撤销环 +${e1.u - e0.u} · toast「${e1.toast}」· 提示行「${e1.wm}」(${e1.disp}) · 压住=${e1.ov}`
      );
      await t.shot('s29c-r2-3d-esc');

      await t.step(
        '复核第 2 轮：重做环里有一步时画一部放不下的楼梯（第二段 0.4ft）→ 俯瞰里真 Esc：楼梯不加、两个环不动、toast 说放不下（不说收口）→ 回平面图真 ⌘⇧Z 那一步照样回来'
      );
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回平面图');
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`effWalls().length===${e0.w}`, 5000, '⌘Z 撤掉那两段（重做环里有它）');
      await t.click('#wtoolSeg button[data-t="stair"]');
      await t.waitFor(`wallEdit.tool==='stair'`, 5000, 'tool=stair');
      const f0 = await t.eval(`({st:effStairs().length, u:undoRing.length, r:redoRing.length})`);
      for (const [a, b] of [
        [2, 4.6],
        [6, 4.6],
        [6, 5.0],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '楼梯链上 3 个点');
      const doomed = await t.eval(
        `!GEO_PTS.stairLayout(wallEdit.drawPts.map(p=>[FT2(p[0]),FT2(p[1])]), FT2((+document.querySelector('#stW').value||90)/30.48), stairRiseFor())`
      );
      await t.key('2', 'Digit2', 50);
      await t.waitFor(`state.view==='doll'`, 8000, '进俯瞰');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 之后链清空');
      const f1 = await t.eval(
        `({st:effStairs().length, u:undoRing.length, r:redoRing.length, toast:(document.querySelector('#toast')||{}).textContent||''})`
      );
      t.assert(
        's29c-r2-3d-esc-stair-rejected',
        doomed &&
          f0.r >= 1 &&
          f1.st === f0.st &&
          f1.u === f0.u &&
          f1.r === f0.r &&
          /放不下/.test(f1.toast) &&
          !/收口/.test(f1.toast),
        `放不下（判据确认=${doomed}）的楼梯俯瞰里真 Esc：楼梯 ${f0.st}→${f1.st} · 撤销环 ${f0.u}→${f1.u} · 重做环 ${f0.r}→${f1.r} · toast「${f1.toast}」`
      );
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回平面图');
      await t.key('Z', 'KeyZ', 90, 12); // ⌘⇧
      await t.waitFor(`effWalls().length===${e0.w + 2}`, 5000, '⌘⇧Z 重做回那两段');
      t.assert('s29c-r2-redo-survives-rejected-stair', true, `重做环没被拒收的楼梯清掉：真 ⌘⇧Z 墙回到 ${e0.w + 2}`);

      await t.step(
        '复核第 2 轮：链上有点、重做环里有上一步 → 顶栏「重做」写的就是它（不再叫人先结束这条线）→ 真点「重做」：那一步回来、链还在'
      );
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`effWalls().length===${e0.w}`, 5000, '⌘Z 撤掉那两段');
      await t.click(await t.planPoint(X + 2.5, Y + 8.3));
      await t.click(await t.planPoint(X + 5.5, Y + 8.3));
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '链上 2 个点');
      const h0 = await t.eval(
        `({tip:document.querySelector('#btnRedo').title, on:!document.querySelector('#btnRedo').disabled})`
      );
      await t.click('#btnRedo');
      await t.waitFor(`effWalls().length===${e0.w + 2}`, 5000, '顶栏「重做」重做回那两段');
      const h1 = await t.eval(`Object.assign(${st}, {msg:document.querySelector('#wMsg').textContent})`);
      t.assert(
        's29c-r2-redo-keeps-chain',
        h0.on && /重做/.test(h0.tip) && !/先回车|结束这条线/.test(h0.tip) && h1.n === 2 && /还在/.test(h1.msg),
        `「重做」可点=${h0.on}「${h0.tip}」→ 真点之后墙 ${h1.w} · 链 ${h1.n} ·「${h1.msg}」`
      );
      await t.key('Backspace', 'Backspace', 8);
      await t.key('Backspace', 'Backspace', 8);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Backspace 撤空这条链');

      await t.step(
        '复核第 2 轮：撤销按时间顺序 —— 回摆家具真点目录卡片摆一件 → 装修里画台面点 2 个点 → 按 2 → 清单 ◎ 选中它（改户型时清单是灰的，装修里能点）→ 真 Delete → 真 ⌘Z 家具先回来、链还在 → 再 ⌘Z 才撤点'
      );
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '回摆家具');
      const i0 = await t.eval(`state.items.length`);
      await t.click('.catCard');
      await t.waitFor(`state.items.length===${i0}+1`, 8000, '摆上一件');
      const itY = await t.eval(`state.items[state.items.length-1].y`);
      const yy = itY - Y > 4.5 ? Y + 1.5 : Y + 7.6;
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进入装修');
      await t.click('#decoToolSeg button[data-t="run"]');
      await t.waitFor(`wallEdit.tool==='run'`, 5000, 'tool=run');
      await t.click(await t.planPoint(X + 8.5, yy));
      await t.click(await t.planPoint(X + 11, yy));
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '链上 2 个点');
      await t.key('2', 'Digit2', 50);
      await t.waitFor(`state.view==='doll'`, 8000, '进俯瞰');
      await t.click('#tabList');
      const row = await t.rectOf('.plRow');
      await t.mouse('mouseMoved', row.x, row.y);
      await t.click('.plRow .loc');
      await t.waitFor(`selected!==null`, 5000, '清单 ◎ 选中那件');
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${i0}`, 5000, '俯瞰里真 Delete 删掉');
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`state.items.length===${i0}+1`, 5000, '第一下 ⌘Z 家具回来');
      const g1 = await t.eval(
        `({n:wallEdit.drawPts.length, toast:(document.querySelector('#toast')||{}).textContent||''})`
      );
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '第二下 ⌘Z 撤一个点');
      const g2 = await t.eval(`state.items.length`);
      t.assert(
        's29c-r2-undo-in-time-order',
        g1.n === 2 && /还在/.test(g1.toast) && g2 === i0 + 1,
        `俯瞰里删掉家具后真 ⌘Z：家具回来、链 ${g1.n} 个点 · toast「${g1.toast}」→ 再 ⌘Z：链 1 个点、家具 ${g2 - i0} 件`
      );
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回平面图');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '只剩 1 个点：Esc = 取消');

      await t.step(
        '复核第 3 轮：改户型里墙链只点 1 个点按真回车 → 提示行说「这条线取消了」（不再停在「起点已定」）；柱子真 Esc 收口后接着画、真 Backspace ×3 删不到它；带着链按 2 进俯瞰、真 Backspace 撤一个点；按住 Alt 真点出放不下的 4 点楼梯 → 真鼠标挪开不画第 5 段；装修里台面「深」真键入 200 → 2 个点 → 真点「完成」→ toast 说已按 120 cm'
      );
      const altClick = async (fx, fy) => {
        const q = await t.planPoint(fx, fy);
        await t.mouse('mouseMoved', q.x, q.y, { modifiers: 1 });
        await t.mouse('mousePressed', q.x, q.y, { button: 'left', buttons: 1, clickCount: 1, modifiers: 1 });
        await t.mouse('mouseReleased', q.x, q.y, { button: 'left', buttons: 0, clickCount: 1, modifiers: 1 });
      };
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on && wallEdit.area==='build'`, 5000, '进改户型');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const j0 = await t.eval(st);
      await altClick(X + 8, Y + 2);
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '链上 1 个点');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '回车之后链清空');
      const j1 = await t.eval(`Object.assign(${st}, {msg:document.querySelector('#wMsg').textContent})`);
      t.assert(
        's29c-r3-wall-one-point-enter-says',
        j1.w === j0.w && j1.u === j0.u && !/起点已定/.test(j1.msg) && /这条线取消了/.test(j1.msg),
        `1 个点真回车：墙 ${j0.w}→${j1.w} · 撤销环 ${j0.u}→${j1.u} · 提示「${j1.msg}」`
      );

      await t.click('#wtoolSeg button[data-t="poly"]');
      await t.waitFor(`wallEdit.tool==='poly'`, 5000, 'tool=poly');
      for (const [a, b] of [
        [8, 2],
        [10, 2],
        [9, 3.5],
      ])
        await altClick(X + a, Y + b);
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '柱上 3 个点');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc 收口');
      const k0 = await t.eval(`Object.assign(${st}, {sel:!!(wallEdit.sel && wallEdit.sel.kind==='p')})`);
      await altClick(X + 8, Y + 4.6);
      await altClick(X + 10, Y + 4.6);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '新链 2 个点');
      for (let i = 0; i < 3; i++) await t.key('Backspace', 'Backspace', 8);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Backspace 撤空');
      const k1 = await t.eval(st);
      t.assert(
        's29c-r3-backspace-keeps-closed-pillar',
        k0.s === j1.s + 1 && k0.sel && k1.s === k0.s && k1.u === k0.u,
        `柱子真 Esc 收口：柱 ${j1.s}→${k0.s}（选中=${k0.sel}）→ 新链 2 点 → 真 Backspace ×3：柱 ${k0.s}→${k1.s} · 撤销环 ${k0.u}→${k1.u}`
      );

      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      for (const [a, b] of [
        [8, 5.4],
        [10, 5.4],
        [10, 6.6],
      ])
        await altClick(X + a, Y + b);
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '链上 3 个点');
      await t.click('#btnDoll'); // S28g：画墙链上有点时按 2 = 键入长度，不切视图 → 真点顶栏「3D 俯瞰」
      await t.waitFor(`state.view==='doll'`, 8000, '进俯瞰');
      await t.key('Backspace', 'Backspace', 8);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '俯瞰里 Backspace 撤掉一个点').catch(() => false); // 等不到也接着往下断言（读数里写清楚）
      const m1 = await t.eval(
        `Object.assign(${st}, {toast:(document.querySelector('#toast')||{}).textContent||'', sel:selected})`
      );
      t.assert(
        's29c-r3-backspace-in-3d-pops-point',
        m1.n === 2 && m1.w === k1.w && m1.u === k1.u && m1.sel === null && /点/.test(m1.toast),
        `俯瞰里真 Backspace：链 3→${m1.n} · 墙 ${k1.w}→${m1.w} · 撤销环 ${k1.u}→${m1.u} · toast「${m1.toast}」`
      );
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回平面图');
      for (let i = 0; i < 4; i++) await t.key('Backspace', 'Backspace', 8); // 链上剩几个点都撤空（撤空之后再按：没选中 = 什么都不做）
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Backspace 撤空');

      await t.click('#wtoolSeg button[data-t="stair"]');
      await t.waitFor(`wallEdit.tool==='stair'`, 5000, 'tool=stair');
      const s0 = await t.eval(`({st:effStairs().length, u:undoRing.length, r:redoRing.length})`);
      for (const [a, b] of [
        [2, 7.4],
        [2, 7.8],
        [4.6, 7.8],
        [4.6, 7.4],
      ])
        await altClick(X + a, Y + b);
      await t.waitFor(`wallEdit.drawPts.length===4`, 5000, '楼梯链上 4 个点（放不下，链留着）');
      const off = await t.planPoint(X + 7, Y + 7.6);
      await t.mouse('mouseMoved', off.x, off.y, { modifiers: 1 });
      await t.mouse('mouseMoved', off.x + 6, off.y + 4, { modifiers: 1 });
      const s1 = await t.eval(
        `({n:wallEdit.drawPts.length, st:effStairs().length, u:undoRing.length, r:redoRing.length, hov:wallEdit.hover,
           pv:(()=>{const e=document.querySelector('.stPreview'); return e ? e.getAttribute('points').trim().split(/\\s+/).length : 0;})(),
           msg:document.querySelector('#wMsg').textContent,
           doomed:!GEO_PTS.stairLayout(wallEdit.drawPts.map(p=>[FT2(p[0]),FT2(p[1])]), FT2((+document.querySelector('#stW').value||90)/30.48), stairRiseFor())})`
      );
      t.assert(
        's29c-r3-stair-full-no-fifth-real-mouse',
        s1.doomed &&
          s1.n === 4 &&
          s1.pv === 4 &&
          s1.hov === null &&
          s1.st === s0.st &&
          s1.u === s0.u &&
          s1.r === s0.r &&
          /最多 4 个点：Backspace 撤掉一个再点/.test(s1.msg),
        `放不下（判据确认=${s1.doomed}）的 4 点楼梯，真鼠标挪开：预览 ${s1.pv} 个点 · 悬停点 ${JSON.stringify(s1.hov)} · 楼梯 ${s0.st}→${s1.st} · 两个环不动=${s1.u === s0.u && s1.r === s0.r} · 提示「${s1.msg}」`
      );
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, 'Esc = 取消');

      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进入装修');
      await t.click('#decoToolSeg button[data-t="run"]');
      await t.waitFor(`wallEdit.tool==='run'`, 5000, 'tool=run');
      await t.type('#runDepth', '200');
      const r0 = await t.eval(`(DOC.runs||[]).length`);
      await altClick(X + 8, Y + 8.2);
      await altClick(X + 11, Y + 8.2);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '台面链上 2 个点');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '点「完成」回摆家具');
      const r1 = await t.eval(
        `(()=>{const rs=DOC.runs||[], r=rs[rs.length-1]; return {n:rs.length, depth:r?Math.round(r.depth*30.48):null, toast:(document.querySelector('#toast')||{}).textContent||''};})()`
      );
      t.assert(
        's29c-r3-run-clamp-toast-on-done',
        r1.n === r0 + 1 && r1.depth === 120 && /已按 120 cm/.test(r1.toast),
        `「深」真键入 200 → 2 个点 → 真点「完成」：台面 ${r0}→${r1.n}（深 ${r1.depth}cm）· toast「${r1.toast}」`
      );
      await t.click('#modeDeco');
      await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '回到装修（下面「清除」从「完成」走）');

      await t.step('清除：删掉这份户型（两步）');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '回摆家具');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
    },
  },

  {
    name: 'input-scheme',
    title:
      '键鼠统一（S23）：? 开快捷键面板 → 方向键挪家具 1cm / Shift 10cm → 光按 D = 平移图纸、Ctrl+D = 复制 → 2 进 3D 俯瞰、右键拖家具 = 转 → 3 进室内、按住 D 走路不复制家具 → 1 回平面图 → 清理',
    run: async (t) => {
      /* research/12 §B：WASD 管镜头、方向键挪东西、Shift 大一步、Ctrl/⌘ 命令、右键拖转（3D）、1 2 3 换视图、? 面板、室内不串键（K1）。
         全程真键盘 / 真鼠标（CDP isTrusted），不走脚本派发的事件。 */
      await t.step('摆一件家具（点目录第一张卡片）');
      const before = await stateOf(t);
      await t.click('.catCard');
      await t.waitFor('state.items.length>' + before.items, 6000, '家具数 +1');
      const uid = await t.eval('state.items[state.items.length-1].uid');
      await t.eval(`(()=>{selOnly(${uid}); drawFurniture(); updateProps();})()`);

      await t.step('? = 快捷键面板，Esc 关');
      await t.key('?', 'Slash', 191, 8);
      const pan = await t.eval(
        `({open:getComputedStyle(document.querySelector('#keysModal')).display!=='none', rows:document.querySelectorAll('#keysBody .kr').length, n:INPUT_MAP.length})`
      );
      await t.shot('keys-panel');
      await t.key('Escape', 'Escape', 27);
      const closed = await t.eval(`getComputedStyle(document.querySelector('#keysModal')).display==='none'`);
      t.assert(
        'is-keys-panel',
        pan.open && pan.rows === pan.n && closed,
        `面板开=${pan.open} · ${pan.rows} 行 / 表 ${pan.n} 条 · Esc 关=${closed}`
      );

      await t.step('方向键：→ 1cm、Shift+→ 10cm');
      const x0 = await t.eval(`state.items.find(i=>i.uid===${uid}).x`);
      await t.key('ArrowRight', 'ArrowRight', 39);
      const x1 = await t.eval(`state.items.find(i=>i.uid===${uid}).x`);
      await t.key('ArrowRight', 'ArrowRight', 39, 8);
      const x2 = await t.eval(`state.items.find(i=>i.uid===${uid}).x`);
      t.assert(
        'is-arrow-steps',
        Math.abs((x1 - x0) * 30.48 - 1) < 0.01 && Math.abs((x2 - x1) * 30.48 - 10) < 0.01,
        `→ ${((x1 - x0) * 30.48).toFixed(2)}cm · Shift+→ ${((x2 - x1) * 30.48).toFixed(2)}cm`
      );

      await t.step('光按 D = 镜头往右（不复制）；Ctrl+D = 复制');
      const n0 = await t.eval('state.items.length');
      const vx0 = await t.eval('vb.x');
      await t.key('d', 'KeyD', 68);
      const after = await t.eval(`({n:state.items.length, vx:vb.x})`);
      await t.key('d', 'KeyD', 68, 2);
      const n2 = await t.eval('state.items.length');
      t.assert(
        'is-d-pans-ctrl-d-dups',
        after.n === n0 && after.vx > vx0 && n2 === n0 + 1,
        `D：家具 ${n0}→${after.n}、图纸往右 ${(after.vx - vx0).toFixed(1)} · Ctrl+D：${n0}→${n2}`
      );
      await t.key('z', 'KeyZ', 90, 2); // 撤掉复制
      await t.eval(`(()=>{selOnly(${uid}); drawFurniture();})()`);

      await t.step('2 = 3D 俯瞰；右键拖家具 = 转（以前 Shift+拖）');
      await t.key('2', 'Digit2', 50);
      await t.waitFor(`state.view==='doll' && three && three.staticGroup && !geoDirty3D`, 20000, '3D 建好');
      const p3 = await t.eval(
        `(()=>{three.cam.updateMatrixWorld(true);const it=state.items.find(i=>i.uid===${uid});const v=new THREE.Vector3(it.x, curElev()+1.0, it.y).project(three.cam);
          const r=document.querySelector('#c3d').getBoundingClientRect();return {x:r.left+(v.x+1)/2*r.width, y:r.top+(1-v.y)/2*r.height, rot:it.rot||0, px:it.x, py:it.y};})()`
      );
      // 3D 场景「建好」与家具同步进场景之间还差一拍：等到这个屏幕点真的拾取得到这件家具再按
      await t.waitFor(
        `(pickFurniture({clientX:${p3.x}, clientY:${p3.y}})||{}).uid===${uid}`,
        10000,
        '光标下拾取得到这件家具'
      );
      await t.mouse('mouseMoved', p3.x, p3.y);
      await t.mouse('mousePressed', p3.x, p3.y, { button: 'right', buttons: 2, clickCount: 1 });
      for (let i = 1; i <= 8; i++) await t.mouse('mouseMoved', p3.x + i * 10, p3.y, { button: 'right', buttons: 2 });
      await t.mouse('mouseReleased', p3.x + 80, p3.y, { button: 'right', buttons: 0, clickCount: 1 });
      const r3 = await t.eval(
        `(()=>{const it=state.items.find(i=>i.uid===${uid});return {rot:it.rot||0, x:it.x, y:it.y};})()`
      );
      t.assert(
        'is-3d-right-drag-rotates',
        Math.abs(r3.rot - p3.rot) > 10 && Math.hypot(r3.x - p3.px, r3.y - p3.py) < 0.01,
        `转了 ${(r3.rot - p3.rot).toFixed(1)}° · 位置没动=${Math.hypot(r3.x - p3.px, r3.y - p3.py) < 0.01}`
      );

      await t.step('3 = 室内；按住 D 走路——不复制选中的家具（K1）');
      await t.key('3', 'Digit3', 51);
      await t.waitFor(`state.view==='fp' && three.camMode==='fp'`, 10000, '室内视角');
      /* 走路由 rAF 循环里的 fpStep 推进；无头 CDP 下不一定出帧（AGENTS §3 的环境口径），所以按住期间手动推一步——
         键是真键盘按下去的（fpKeys 是真实 keydown 写的），只是「下一帧」由断言代劳（S28-19 起步长按 dt 算：给一帧 60fps 的 dt） */
      const n0f = await t.eval('state.items.length');
      await t.keyDown('d', 'KeyD', 68);
      const mid = await t.eval(
        `(()=>{const p=three.cam.position.clone(); fpStep(1/60); return {walking:!!fpKeys.d, moved:three.cam.position.distanceTo(p), n:state.items.length};})()`
      );
      await t.keyUp('d', 'KeyD', 68);
      const end = await t.eval(`({walking:!!fpKeys.d, n:state.items.length})`);
      t.assert(
        'is-fp-d-walks-no-dup',
        mid.walking && mid.moved > 0.1 && !end.walking && mid.n === n0f && end.n === n0f,
        `按住 D：在走=${mid.walking}、一步 ${mid.moved.toFixed(2)}ft · 松开不走=${!end.walking} · 家具 ${n0f}→${end.n}（没复制）`
      );

      await t.step('1 = 回平面图；清理：删掉这件家具');
      await t.key('1', 'Digit1', 49);
      await t.waitFor(`state.view==='2d'`, 8000, '回到 2D');
      await t.eval(`(()=>{selOnly(${uid}); drawFurniture();})()`);
      await t.key('Delete', 'Delete', 46);
      const n9 = await t.eval('state.items.length');
      t.assert('is-cleaned', n9 === before.items, `家具 ${before.items}→${n9}`);
    },
  },

  {
    name: 'props-panel',
    title: '检视面板：改颜色能撤销、旋转口径一致、自定义件尺寸有上下限',
    run: async (t) => {
      /* bug 猎 轮㉓。检视面板是「选中一件家具之后能改什么」的那一面，四件事必须用真实鼠标键盘确认：
         ① 改颜色要能撤 —— 以前改完颜色按 Ctrl+Z，撤掉的是「放这件家具」那一步（家具直接消失）；
         ② 焦点还留在旋转框里时 Ctrl+Z 必须生效 —— 实测以前：撤销按钮亮着（环 3 步）、按下去什么都没发生；
         ③ 旋转框 / 滑块 / +90° 必须同一个口径，且撤销后面板数字要跟着回去 —— 以前输入 720 后框显示 720 而滑块显示 0；
         ④ 一个笔误（宽 99999）不该毁掉整张平面图 —— 以前照收，2D 图例是户型宽的 72 倍、盖住整张图。 */
      const before = await stateOf(t);
      await t.step('放一件家具并选中', '点目录第一张卡片');
      await t.click('.catCard');
      await t.waitFor('state.items.length>' + before.items, 6000, '家具数 +1');
      const uid = await t.eval('state.items[state.items.length-1].uid');
      const title = await t.eval(`document.querySelector('#pTitle').textContent`);
      t.assert('props-panel-open', title !== '还没选中东西', `检视面板：${title}`);

      await t.step('把颜色换成红色', '颜色选择器 → 红色');
      await t.eval(
        `(()=>{const c=document.querySelector('#pColor');c.value='#c0182c';c.dispatchEvent(new Event('input',{bubbles:true}));})()`
      );
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&i.color==='#c0182c'})()`,
        6000,
        '颜色写入'
      );
      const swatch = await t.eval(
        `(()=>{const c=document.querySelector('#pColor');const r=c.getBoundingClientRect();return {v:c.value,w:Math.round(r.width),h:Math.round(r.height)};})()`
      );
      t.assert(
        'props-color-applied',
        swatch.v === '#c0182c' && swatch.w >= 8 && swatch.h >= 8,
        `色块 ${swatch.v} ${swatch.w}×${swatch.h}px`
      );
      await t.shot('props-color');

      await t.step('按 Ctrl+Z：撤的必须是颜色，不是「放这件家具」');
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`(()=>{const i=state.items.find(x=>x.uid===${uid});return !!i})()`, 6000, '那件家具还在');
      const afterUndo = await t.eval(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i?{color:i.color||null,rot:i.rot}:null;})()`
      );
      t.assert(
        'props-undo-undoes-color',
        !!afterUndo && afterUndo.color === null,
        afterUndo
          ? `Ctrl+Z 之后：件还在，颜色回到目录配色（${String(afterUndo.color)}），rot=${afterUndo.rot}`
          : 'Ctrl+Z 把整件家具撤掉了（撤的是「放件」那一步）'
      );

      await t.step('旋转：打 45° → 按「+90°」→ Ctrl+Z 只该撤那个 +90°');
      await t.type('#pRot', '45');
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&Math.abs(i.rot-45)<0.2})()`,
        6000,
        'rot=45'
      );
      await t.click('#pRot90');
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&Math.abs(i.rot-135)<0.2})()`,
        6000,
        'rot=135'
      );
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&Math.abs(i.rot-45)<0.2})()`,
        6000,
        'rot 回到 45'
      );
      const rotStep = await t.eval(`state.items.find(x=>x.uid===${uid}).rot`);
      t.assert(
        'props-rot-90-is-own-step',
        Math.abs(rotStep - 45) < 0.2,
        `45° → +90° → 135° → Ctrl+Z → ${rotStep}°（只撤那个离散动作）`
      );

      await t.step('再打 720°：框与滑块必须读同一个数');
      await t.type('#pRot', '720');
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&i.rot===0})()`,
        6000,
        '720 归一成 0'
      );
      const rotRead = await t.eval(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return {rot:i.rot,box:document.querySelector('#pRot').value,slider:document.querySelector('#pRotSlider').value};})()`
      );
      t.assert(
        'props-rot-same-reading',
        rotRead.rot === 0 && Number(rotRead.box) === 0 && Number(rotRead.slider) === 0,
        `输入 720 → it.rot=${rotRead.rot} 框=${rotRead.box} 滑块=${rotRead.slider}`
      );

      await t.step('焦点还在那个框里按 Ctrl+Z：撤的必须是这次输入');
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return i&&Math.abs(i.rot-45)<0.2})()`,
        6000,
        'rot 回到 45'
      );
      const rotBack = await t.eval(
        `(()=>{const i=state.items.find(x=>x.uid===${uid});return {rot:i.rot,box:document.querySelector('#pRot').value,slider:document.querySelector('#pRotSlider').value};})()`
      );
      t.assert(
        'props-rot-edit-is-own-step',
        Math.abs(rotBack.rot - 45) < 0.2 &&
          Math.abs(Number(rotBack.box) - 45) < 0.2 &&
          Math.abs(Number(rotBack.slider) - 45) < 0.2,
        `720°（归一为 0）→ Ctrl+Z → it.rot=${rotBack.rot} 框=${rotBack.box} 滑块=${rotBack.slider}（面板跟着回去）`
      );
      await t.shot('props-rot');

      await t.step('自定义家具：宽填 99999（一个笔误）', '不该进目录，且要给一条非阻塞提示');
      const cfN0 = await t.eval('state.customCat.length');
      await t.eval(`document.querySelector('#customForm').scrollIntoView({block:'center'})`);
      await t.type('#cfName', 'E2E 笔误件');
      await t.type('#cfW', '99999');
      await t.type('#cfD', '40');
      await t.click('#cfAdd');
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&/1200/.test(x.textContent)&&+getComputedStyle(x).opacity>0.5})()`,
        6000,
        '尺寸口径提示出现'
      );
      const cfToast = await t.eval(
        `(()=>{const x=document.querySelector('#toast');if(!x)return null;const r=x.getBoundingClientRect();return {txt:x.textContent,w:Math.round(r.width),h:Math.round(r.height)};})()`
      );
      t.assert(
        'props-custom-size-rejected',
        (await t.eval('state.customCat.length')) === cfN0 && !!cfToast && cfToast.w > 60 && cfToast.h >= 14,
        cfToast ? `目录仍 ${cfN0} 条 · 提示「${cfToast.txt}」${cfToast.w}×${cfToast.h}px` : '没有提示'
      );
      const cover = await t.eval(
        `(()=>{const b=document.querySelector('#furn').getBBox();const fp=floorPts();
          const w=(Math.max(...fp.map(p=>p[0]))-Math.min(...fp.map(p=>p[0])))*S;return {furn:Math.round(b.width),plan:Math.round(w)};})()`
      );
      t.assert(
        'props-plan-not-covered',
        cover.furn <= cover.plan * 1.5,
        `家具图层宽 ${cover.furn}px vs 户型宽 ${cover.plan}px`
      );
      await t.shot('props-custom-rejected');

      await t.step('收尾：把焦点从数字框里移开再按 Delete');
      // 数字框里的 Delete 是「删文本」，不是删家具（与 Ctrl+Z 同一口径：提交式控件里的编辑优先）
      await t.eval(`selected=${uid};document.activeElement.blur();drawFurniture();updateProps();`);
      await t.key('Delete', 'Delete', 46);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '家具数复位');
      t.assert(
        'props-panel-cleanup',
        (await stateOf(t)).items === before.items && (await t.eval('state.customCat.length')) === cfN0,
        `复位到 ${before.items} 件 · 自定义 ${cfN0} 条`
      );
    },
  },

  {
    name: 'measure-tool',
    title: '量尺寸：标注按屏幕尺寸恒定、换户型时作废',
    run: async (t) => {
      /* bug 猎 轮㉔。量尺寸是「先量一下再决定」的主路径，而标注是画在 SVG 里的：
         它的线宽与字号在绘制时除以当时的屏幕变换，所以任何改变取景的动作都可能把它放大或缩小。
         实测（修之前）：滚轮放大 5 格后标注线宽 1.600→2.577px、字号 10→16.1px；
         重新取景后 1.600→4.150px / 10→25.9px；整图重标定 ×2 后反而缩一半（0.876/5.474px）；
         换户型之后旧标注还挂在图上，跨的却是另一份户型的坐标。 */
      const measPx = () =>
        t.eval(
          `(()=>{const s=document.querySelector('#svg2d');
             const k=s.getBoundingClientRect().width/s.viewBox.baseVal.width;
             const l=document.querySelector('#meas line'), x=document.querySelector('#meas text');
             return {n:document.querySelectorAll('#meas *').length,
                     line:l?+l.getAttribute('stroke-width')*k:null,
                     font:x?+x.getAttribute('font-size')*k:null,
                     txt:x?x.textContent:'', vb:Math.round(s.viewBox.baseVal.width)};})()`
        );
      const plans0 = await t.eval(`PLAN_REG.plans.length`);

      await t.step('开启量尺寸，沿最长的一段墙量一次');
      if ((await stateOf(t)).view !== '2d') {
        await t.click('#btn2d');
        await t.waitFor(`state.view==='2d'`, 6000, '回到 2D');
      }
      await t.eval(`meas.list.length===0 ? null : (measClear(), null)`);
      await t.click('#btnMeas');
      await t.waitFor(`meas.on===true`, 6000, '量尺寸模式开启');
      const w0 = await t.eval(
        `(()=>{const w=effWalls().filter(s=>s.t==='w')
           .map(s=>({id:s._id,a:[s.x1,s.y1],b:[s.x2,s.y2],L:Math.hypot(s.x2-s.x1,s.y2-s.y1)}))
           .sort((p,q)=>q.L-p.L)[0];return {id:w.id,a:w.a,b:w.b,L:w.L};})()`
      );
      const pa = await t.planPoint(w0.a[0], w0.a[1]);
      const pb = await t.planPoint(w0.b[0], w0.b[1]);
      await t.click(pa);
      await t.mouse('mouseMoved', pb.x, pb.y);
      await t.click(pb);
      await t.waitFor(`meas.list.length>=1`, 6000, '落定一条标注');
      const m0 = await measPx();
      t.assert(
        'meas-annotation-drawn',
        m0.n > 0 && m0.line > 0 && !!m0.txt,
        `读数「${m0.txt}」· 线宽 ${m0.line.toFixed(3)}px · 字号 ${m0.font.toFixed(2)}px`
      );
      await t.shot('meas-on');

      await t.step('滚轮放大 5 格：标注必须还是同一个屏幕尺寸');
      for (let i = 0; i < 5; i++) await t.mouse('mouseWheel', pb.x, pb.y, { deltaX: 0, deltaY: -100 });
      await t.waitFor(`true`, 400, '缩放处理跑完');
      const m1 = await measPx();
      const drift = (a, b) => (a === null || b === null ? 9 : Math.abs(b - a) / a);
      t.assert(
        'meas-constant-after-zoom',
        drift(m0.line, m1.line) < 0.02 && drift(m0.font, m1.font) < 0.02,
        `viewBox ${m0.vb} → ${m1.vb}：线宽 ${m1.line.toFixed(3)}px（基准 ${m0.line.toFixed(3)}）· 字号 ${m1.font.toFixed(2)}px（基准 ${m0.font.toFixed(2)}）`
      );
      // 人眼可读性下限：标注不是细到看不见、也不是粗到盖住图
      t.assert(
        'meas-readable-after-zoom',
        m1.font >= 8 && m1.font <= 14 && m1.line >= 0.8 && m1.line <= 3,
        `放大后字号 ${m1.font.toFixed(2)}px · 线宽 ${m1.line.toFixed(3)}px（可读区间 8–14px / 0.8–3px）`
      );
      await t.shot('meas-zoomed');

      await t.step('新建一份空白户型：旧标注属于上一份几何，必须作废');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const blankId = await t.eval(`PLAN_ID`);
      const m2 = await measPx();
      t.assert(
        'meas-dropped-on-new-plan',
        m0.n > 0 && m2.n === 0,
        `新户型图上标注 ${m2.n} 个元素（旧的那条量的是内置户型的坐标）`
      );
      await t.shot('meas-blank-plan');

      await t.step('切回内置户型：仍然不复活');
      const builtinId = await t.eval(`BUILTIN_PLAN_ID`);
      await pickPlan(t, builtinId);
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '切回内置');
      const m3 = await measPx();
      t.assert('meas-dropped-on-plan-return', m3.n === 0, `标注 ${m3.n} 个元素`);
      const onAfterSwitch = await t.eval(`meas.on`);
      t.assert(
        'meas-mode-exits-on-plan-switch',
        onAfterSwitch === false,
        `换户型后 meas.on=${onAfterSwitch}（切户型时量尺寸模式跟着退出，不会在新户型上接着画标注）`
      );

      await t.step('收尾：退出量尺寸 + 删掉那份空白户型');
      if (onAfterSwitch === false) {
        // 换户型已经退出了模式：再进一次再退出，验证这个按钮是双向的
        await t.click('#btnMeas');
        await t.waitFor(`meas.on===true`, 6000, '再进一次量尺寸');
      }
      await t.click('#btnMeas');
      await t.waitFor(`meas.on===false`, 6000, '退出量尺寸');
      await t.eval(`fit2DToContent()`);
      // 删除作用于「当前户型」，而内置户型不可删（按钮禁着）→ 先切回那份空白户型
      await pickPlan(t, blankId);
      await t.waitFor(`PLAN_ID===${JSON.stringify(blankId)}`, 8000, '切回那份空白户型');
      await t.click('#btnPlanDel');
      await t.waitFor(`document.querySelector('#btnPlanDel').classList.contains('arm')`, 8000, '第一次点击 = 待确认');
      await t.click('#btnPlanDel');
      await t.waitFor(`!PLANS.hasPlan(PLAN_REG, ${JSON.stringify(blankId)})`, 8000, '空白户型被删');
      const end = await t.eval(
        `({plans:PLAN_REG.plans.length, id:PLAN_ID, n:document.querySelectorAll('#meas *').length, on:meas.on})`
      );
      t.assert(
        'meas-cleanup',
        end.plans === plans0 && end.id === builtinId && end.n === 0 && end.on === false,
        `注册表 ${end.plans} 份（原本 ${plans0}）· 当前户型=${end.id === builtinId ? '内置' : end.id} · 标注 ${end.n} · meas.on=${end.on}`
      );
    },
  },

  {
    name: 'overlap-feedback',
    title: '两件重叠 → 红描边；移开 → 消失',
    run: async (t) => {
      const before = await stateOf(t);
      await t.step('放两件在同一处', '连点同一张卡片两次');
      await t.click('.catCard');
      const p1 = await t.eval(`(()=>{const i=state.items[state.items.length-1];return [i.x,i.y];})()`);
      await t.click('.catCard');
      await t.eval(`(()=>{const i=state.items[state.items.length-1];i.x=${p1[0]};i.y=${p1[1]};drawFurniture();})()`);
      await t.waitFor(`document.querySelectorAll('#furn .furn.overlap').length>=2`, 6000, '红描边出现');
      const red = await t.eval(`document.querySelectorAll('#furn .furn.overlap').length`);
      t.assert('overlap-red-shown', red >= 2, `重叠红描边 ${red} 件`);
      await t.shot('overlap');

      await t.step('把上面那件移开', '拖 8ft');
      const uid = await t.eval(`state.items[state.items.length-1].uid`);
      await t.drag(await t.planPoint(p1[0], p1[1]), await t.planPoint(p1[0] + 8, p1[1] + 6), { steps: 18 });
      // 只数「重叠」：内置户型里拖开 8ft 可能落进墙边 / 门扇里，那是另一种红（S18），不是这条要断的
      const red2 = await t.eval(`document.querySelectorAll('#furn .furn.overlap').length`);
      t.assert('overlap-red-cleared', red2 === 0, `移开后重叠红描边 ${red2} 件`);

      await t.eval(`state.items=state.items.filter(i=>i.uid!==${uid}&&i.uid!==${uid - 1});drawFurniture();save();`);
      await t.waitFor(`state.items.length===${before.items}`, 6000, '复位');
      t.assert('overlap-cleanup', (await stateOf(t)).items === before.items, `复位到 ${before.items} 件`);
    },
  },

  {
    name: 'units',
    title: 'cm ↔ 英尺：房间标注与家具尺寸文字跟着变',
    run: async (t) => {
      await t.step('切到英尺');
      const cmText = await t.eval(
        `(()=>{const l=[...document.querySelectorAll('.roomlabel')].map(x=>x.textContent).join(' | ');
          const c=[...document.querySelectorAll('.catCard .sub')].slice(0,3).map(x=>x.textContent).join(' | ');
          return {labels:l.slice(0,120), cards:c};})()`
      );
      t.assert('units-cm-mentions-cm', /cm/.test(cmText.cards), `cm 态卡片文字：${cmText.cards}`);
      await t.click('#unitSeg button[data-u="ft"]');
      await t.waitFor(`state.unit==='ft'`, 5000, 'state.unit=ft');
      const ftText = await t.eval(
        `(()=>{const l=[...document.querySelectorAll('.roomlabel')].map(x=>x.textContent).join(' | ');
          const c=[...document.querySelectorAll('.catCard .sub')].slice(0,3).map(x=>x.textContent).join(' | ');
          return {labels:l.slice(0,120), cards:c};})()`
      );
      t.assert('units-ft-notation', /'/.test(ftText.cards) && !/cm/.test(ftText.cards), `英尺态卡片：${ftText.cards}`);
      t.assert('units-labels-change', ftText.labels !== cmText.labels, `标注变了：${ftText.labels}`);
      await t.shot('units-ft');
      await t.step('切回 cm');
      await t.click('#unitSeg button[data-u="cm"]');
      await t.waitFor(`state.unit==='cm'`, 5000, 'state.unit=cm');
      const back = await t.eval(
        `[...document.querySelectorAll('.catCard .sub')].slice(0,3).map(x=>x.textContent).join(' | ')`
      );
      t.assert('units-back', /cm/.test(back), `回到 cm：${back}`);
    },
  },

  {
    name: 'currency',
    title: 'US$ ↔ CA$：价格、无售、另一配置标记、合计',
    run: async (t) => {
      await t.step('切到加元');
      await t.click('#curCAD');
      await t.waitFor(`curNow()==='cad'`, 5000, 'curNow=cad');
      const tot = await t.eval(`document.querySelector('#totals').textContent`);
      t.assert('currency-totals-cad', /CA\$/.test(tot), `合计：${tot.slice(0, 90)}`);
      const na = await t.eval(`CATALOG.filter(c=>c.caNA).map(c=>c.name.split(' · ')[0])[0] || ''`);
      if (na) {
        await t.step('搜一个「加拿大不售」的条目', na);
        await t.type('#catSearch', na);
        await t.waitFor(`document.querySelectorAll('.catCard').length>0`, 5000, '搜到卡片');
        const txt = await t.eval(`[...document.querySelectorAll('.catCard')].map(c=>c.textContent).join(' ')`);
        t.assert('currency-na-label', /加拿大无售/.test(txt), `卡片文案：${txt.slice(0, 120)}`);
        await t.shot('currency-na');
      }
      await t.step('搜一个 caVar 条目（另一配置）', 'KIVIK');
      await t.type('#catSearch', 'kivik');
      await t.waitFor(`document.querySelectorAll('.catCard').length>0`, 5000, '搜到卡片');
      const cv = await t.eval(`[...document.querySelectorAll('.catCard .sub b')].map(b=>b.textContent).join(' | ')`);
      t.assert('currency-variant-star', /\*/.test(cv), `价格标记：${cv}`);
      const tip = await t.eval(
        `[...document.querySelectorAll('.catCard .sub b')].map(b=>b.title).filter(Boolean)[0] || ''`
      );
      t.assert('currency-variant-tooltip', tip.length > 4, `悬停说明：${tip.slice(0, 80)}`);
      await t.shot('currency-variant');
      await t.eval(
        `document.querySelector('#catSearch').value='';document.querySelector('#catSearch').dispatchEvent(new Event('input',{bubbles:true}))`
      );
      await t.step('切回美元');
      await t.click('#curUSD');
      await t.waitFor(`curNow()==='usd'`, 5000, 'curNow=usd');
      t.assert(
        'currency-totals-usd',
        /US\$/.test(await t.eval(`document.querySelector('#totals').textContent`)),
        '合计回到 US$'
      );
    },
  },

  {
    name: 'search-fold',
    title: '搜索把查询词和商品名都折成 ASCII（poang → POÄNG）',
    run: async (t) => {
      const all = await t.eval(`document.querySelectorAll('.catCard').length`);
      await t.step('输入 poang（不带变音符号）');
      await t.type('#catSearch', 'poang');
      await t.waitFor(`document.querySelectorAll('.catCard').length>0`, 5000, '有结果');
      const hit = await t.eval(`[...document.querySelectorAll('.catCard .nm2')].map(x=>x.textContent).join(' | ')`);
      t.assert('search-fold-poang', /POÄNG/.test(hit), `结果：${hit.slice(0, 120)}`);
      await t.step('输入 poäng（带变音符号）');
      await t.type('#catSearch', 'poäng');
      await t.waitFor(
        `[...document.querySelectorAll('.catCard .nm2')].some(x=>/POÄNG/.test(x.textContent))`,
        5000,
        '仍命中 POÄNG'
      );
      t.assert('search-fold-poang-diacritic', true, '带 ¨ 也命中');
      await t.step('输入中文「沙发」');
      await t.type('#catSearch', '沙发');
      await t.waitFor(`document.querySelectorAll('.catCard').length>0`, 5000, '有结果');
      const cn = await t.eval(
        `[...document.querySelectorAll('.catCard .nm2')].slice(0,3).map(x=>x.textContent).join(' | ')`
      );
      t.assert('search-cn', cn.length > 0, `结果：${cn}`);
      await t.step('清空搜索');
      await t.eval(
        `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));})()`
      );
      await t.waitFor(`document.querySelectorAll('.catCard').length===${all}`, 5000, '目录恢复全量');
      t.assert(
        'search-clear',
        (await t.eval(`document.querySelectorAll('.catCard').length`)) === all,
        `恢复 ${all} 张卡片`
      );
    },
  },

  {
    name: 'catalog-size',
    title: '目录按尺寸筛（S24d）：真键盘在「宽 ≤」里打数 → 只剩放得下的；选中一件点「＝选中」→ 不比它大的；× 清掉',
    run: async (t) => {
      const all = await t.eval(`document.querySelectorAll('.catCard').length`);
      await t.step('点「筛选 ▾」，在「宽 ≤」里打 90');
      await t.click('#catFilterBtn'); // F4：尺寸筛收进「筛选 ▾」
      await t.type('#catW', '90');
      await t.waitFor(`document.querySelectorAll('.catCard').length<${all}`, 5000, '目录变少');
      const w90 = await t.eval(
        `(()=>{const ids=[...document.querySelectorAll('.catCard [data-thumb]')].map(e=>e.dataset.thumb);
          const sp=id=>catalogAll().find(c=>c.id===id); return {n:ids.length, bad:ids.filter(id=>+sp(id).w>90).length,
          want:catCardsN(catalogAll().filter(c=>+c.w<=90)), tag:document.querySelector('#catSizeN').textContent};})()`
      );
      t.assert(
        'catalog-size-width',
        w90.n === w90.want && w90.bad === 0 && w90.tag === w90.want + ' 件',
        `宽 ≤ 90：${w90.n} 件（应 ${w90.want}）· 超宽的 ${w90.bad} · 末尾「${w90.tag}」`
      );
      await t.step('选中一件家具，点「＝选中」');
      await t.click('#catSizeClr');
      await t.waitFor(`document.querySelectorAll('.catCard').length===${all}`, 5000, '清掉后全量');
      await t.click('.catCard');
      await t.waitFor(`selected!=null`, 5000, '选中新加的那件');
      await t.click('#catSizeSel');
      const sel = await t.eval(
        `(()=>{const it=state.items.find(i=>i.uid===selected), sp=itemSpec(it);
          const ids=[...document.querySelectorAll('.catCard [data-thumb]')].map(e=>e.dataset.thumb);
          const s2=id=>catalogAll().find(c=>c.id===id);
          return {w:sp.w, d:sp.d, n:ids.length, bigger:ids.filter(id=>+s2(id).w>sp.w||+s2(id).d>sp.d).length, self:ids.includes(sp.id)};})()`
      );
      t.assert(
        'catalog-size-from-selected',
        sel.n > 0 && sel.bigger === 0 && sel.self,
        `选中那件 ${sel.w}×${sel.d} · 目录 ${sel.n} 件 · 比它大的 ${sel.bigger} · 它自己在=${sel.self}`
      );
      await t.shot('catalog-size');
      await t.step('收尾：× 清掉、删掉刚放的那件');
      await t.click('#catSizeClr');
      await t.waitFor(`document.querySelectorAll('.catCard').length===${all}`, 5000, '目录恢复全量');
      await t.eval(
        `(()=>{state.items=state.items.filter(i=>i.uid!==selected); selOnly(null); drawFurniture(); save();})()`
      );
      t.assert(
        'catalog-size-cleared',
        (await t.eval(`document.querySelectorAll('.catCard').length`)) === all,
        `恢复 ${all} 张卡片`
      );
    },
  },

  {
    name: 'catalog-custom',
    title: '目录侧栏：展开的分类不会被重建冲掉；自己造的家具在目录里看得见',
    run: async (t) => {
      /* bug 猎 轮㉑。目录是「挑家具」的主界面，三件事必须用真实鼠标键盘确认：
         ① 展开的分类在切币种 / 清空搜索后还在（目录每次重建都从「只剩第一个」开始 = 用户状态被冲掉）；
         ② 造出来的自定义件在目录里找得着（它排在最后一组，而新分组默认折叠）；
         ③ 输入不全时不许弹阻塞窗（真实浏览器里它是一次模态打断，headless 里它把整条测试链路挂死）。 */
      const catN0 = await t.eval('state.customCat.length');
      const nameOf = async (i) =>
        await t.eval(
          `(()=>{const g=document.querySelectorAll('#catList .catGroup')[${i - 1}];return g.querySelector('h3').textContent.replace('▾','').trim();})()`
        );
      const n2 = await nameOf(2);
      const n3 = await nameOf(3);

      await t.step('展开第二、第三个分类', `${n2} / ${n3}`);
      await t.click(`#catList .catGroup:nth-of-type(2) > h3`);
      await t.click(`#catList .catGroup:nth-of-type(3) > h3`);
      await t.waitFor(`document.querySelectorAll('#catList .catGroup.open').length>=3`, 5000, '展开 3 组');

      await t.step('切到加元（这一步会重建整个目录）');
      await t.click('#curCAD');
      await t.waitFor(`curNow()==='cad'`, 5000, 'curNow=cad');
      const openAfter = await t.eval(
        `[...document.querySelectorAll('#catList .catGroup.open > h3')].map(h=>h.textContent.replace('▾','').trim())`
      );
      t.assert(
        'catalog-open-groups-survive-rebuild',
        openAfter.includes(n2) && openAfter.includes(n3),
        `展开的「${n2}」「${n3}」切币种后仍展开（当前展开 ${openAfter.length} 组：${openAfter.join(' / ')}）`
      );
      await t.click('#curUSD');
      await t.waitFor(`curNow()==='usd'`, 5000, 'curNow=usd');

      await t.step('搜一下再清空：展开状态要回来');
      await t.type('#catSearch', '床');
      await t.waitFor(`document.querySelectorAll('#catList .catGroup.open').length>=4`, 5000, '搜索结果全展开');
      await t.type('#catSearch', '');
      await t.waitFor(
        `(()=>{const o=[...document.querySelectorAll('#catList .catGroup.open > h3')].map(h=>h.textContent.replace('▾','').trim());return o.includes(${JSON.stringify(n2)})&&o.includes(${JSON.stringify(n3)})})()`,
        5000,
        '展开状态回来'
      );
      t.assert('catalog-open-groups-survive-search', true, `清空搜索后「${n2}」「${n3}」仍展开`);
      await t.shot('catalog-groups-open');

      await t.step('造一件自定义家具（真实输入宽 / 深）');
      await t.eval(`document.querySelector('#customForm').scrollIntoView({block:'center'})`);
      const cname = 'E2E 自定义边柜';
      await t.type('#cfName', cname);
      await t.type('#cfW', '90');
      await t.type('#cfD', '45');
      await t.click('#cfAdd');
      await t.waitFor(`state.customCat.some(c=>c.name===${JSON.stringify(cname)})`, 6000, '目录里多了一条');
      const cid = await t.eval(
        `(()=>{const c=state.customCat.filter(x=>x.name===${JSON.stringify(cname)})[0];return c?c.id:null;})()`
      );
      const cardBox = await t.eval(
        `(()=>{const ph=document.querySelector('.ph[data-thumb=${JSON.stringify(cid)}]');if(!ph)return null;
          const c=ph.closest('.catCard');const r=c.getBoundingClientRect();
          const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return {w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),
                  vh:window.innerHeight,hit:hit?(hit.className||hit.tagName):null,
                  ok:!!hit&&(hit===c||c.contains(hit))};})()`
      );
      t.assert(
        'catalog-custom-card-visible',
        !!cardBox && cardBox.w >= 8 && cardBox.h >= 8 && cardBox.ok && cardBox.top >= 0 && cardBox.top < cardBox.vh,
        cardBox
          ? `卡片 ${cardBox.w}×${cardBox.h} · 中心命中 ${cardBox.hit} · 距顶 ${cardBox.top}px（视口高 ${cardBox.vh}）`
          : '目录里找不到这张卡片'
      );
      await t.shot('catalog-custom-card');

      await t.step('宽 / 深留空点「添加」：不许弹阻塞窗');
      const dlgBefore = t.dialogs.length;
      await t.type('#cfName', 'E2E 缺宽度的件');
      await t.type('#cfW', '');
      await t.type('#cfD', '40');
      await t.click('#cfAdd');
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&x.textContent.length>0&&+getComputedStyle(x).opacity>0.5})()`,
        6000,
        '非阻塞提示出现'
      );
      const dlg = t.dialogs.slice(dlgBefore);
      t.assert(
        'catalog-custom-no-blocking-dialog',
        dlg.length === 0,
        dlg.length ? '弹出 ' + dlg.map((d) => d.type + '：' + d.message).join(' | ') : '没有弹窗，只有一条非阻塞提示'
      );
      const toastBox = await t.eval(
        `(()=>{const x=document.querySelector('#toast');if(!x)return null;const r=x.getBoundingClientRect();return {txt:x.textContent,w:Math.round(r.width),h:Math.round(r.height)};})()`
      );
      t.assert(
        'catalog-custom-hint-visible',
        !!toastBox && toastBox.w > 60 && toastBox.h >= 14,
        toastBox ? `提示「${toastBox.txt}」${toastBox.w}×${toastBox.h}px` : '没有任何提示'
      );
      await t.shot('catalog-custom-hint');
      t.assert(
        'catalog-custom-invalid-input-rejected',
        (await t.eval(`!state.customCat.some(c=>c.name==='E2E 缺宽度的件')`)) === true,
        '缺宽度的条目没有进目录（也没被建成 0 宽家具）'
      );

      await t.step('收尾：把造的这件从目录和图里撤掉（不污染后面的流程）');
      await t.eval(
        `(()=>{const id=${JSON.stringify(cid)};state.customCat=state.customCat.filter(c=>c.id!==id);` +
          `state.items=state.items.filter(i=>i.ref!==id);save();buildCatalog('');drawFurniture();updateTotals();updatePlacedList();})()`
      );
      await t.waitFor(`state.customCat.length===${catN0}`, 5000, '自定义目录回到原样');
      t.assert(
        'catalog-custom-cleanup',
        (await t.eval('state.customCat.length')) === catN0,
        `自定义条目数回到 ${catN0}`
      );
    },
  },

  {
    name: 's28f-owned-not-priced',
    title:
      'S28-11 已有家具不计价：搜 KIVIK 真点卡片摆进来 → 检视面板真点「已有」→ 芯片合计扣掉它、清单里「已有」一节、真下载的 CSV 里它那一行状态 = 已有且合计不含它 → 真键盘填预算 + 回车 → 芯片「还剩」→ 真键盘打错字「1500-」+ 回车预算还在 → 真实刷新后状态与预算都在 → 真点「要买」再真 Ctrl+Z 回到已有 →（复核第 2 轮）「换一件」里真双击一张候选卡片只换一次、不另加一件 →（复核第 3 轮）真双击「换一件」提示条上的「取消」只收起、不另加一件 →（复核第 4 轮）真点「做一件我家的同款…」、「宽」框里真打 150 不回车、真点平面图空白处：同款的宽 = 150、不丢',
    run: async (t) => {
      /* research/17 §3.8 门禁「E2E 新增『已有家具不计价』」。真实鼠标 / 键盘 / 下载 / 刷新；断言读用户看得到的东西（芯片、清单文字、下载的文件）。 */
      const chip = () => t.eval(`document.querySelector('#totals').textContent.replace(/\\s+/g,' ').trim()`);
      const chipNum = async () => {
        const m = (await chip()).match(/合计(?:约\s*|\s*≈\s*)US\$([\d,]+)/);
        return m ? +m[1].replace(/,/g, '') : NaN;
      };
      const kiv = await t.eval(
        `(()=>{const c=CATALOG.find(c=>/KIVIK/.test(c.name)&&c.cat==='沙发 / 单椅'&&c.price>0);return c?{id:c.id,name:c.name,price:c.price}:null;})()`
      );
      /* 相对量：个人入口在干净 profile 里会播种内置布局（起点就有一屋子家具），断言只看「加了这一件 / 标了这一件」的差 */
      const n0 = await t.eval('state.items.length');
      const base = await chipNum();
      await t.step('搜 KIVIK、真点那张卡片摆进来', kiv && kiv.name);
      await t.type('#catSearch', 'KIVIK');
      const card = `#catList .catCard:has(.ph[data-thumb="${kiv.id}"])`;
      await t.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 6000, '搜到 ' + kiv.name);
      await t.click(card);
      await t.waitFor(`state.items.length===${n0 + 1} && selected!=null`, 6000, '摆进来并选中');
      const uid = await t.eval('selected');
      const me = `state.items.find(i=>i.uid===${uid})`;
      const before = await chipNum();
      t.assert(
        's28f-e2e-priced-first',
        before === base + Math.round(kiv.price),
        `芯片「${await chip()}」（加之前 ${base}）`
      );

      await t.step('检视面板真点「已有」');
      await t.click('#pSt button[data-st="own"]');
      await t.waitFor(`${me}.st==='own'`, 5000, '状态 = 已有');
      const after = await chipNum();
      t.assert(
        's28f-e2e-own-not-counted',
        after === base && (await t.eval(`!!document.querySelector('#pSt button[data-st="own"].on')`)),
        `标已有后芯片「${await chip()}」（之前 ${before}，没摆它时 ${base}）`
      );
      await t.shot('s28f-own-inspector');

      await t.step('清单页签：「已有」一节看得见');
      await t.click('#tabList');
      const ownHead = await t.rectOf('#plRows .plOwnHead');
      t.assert(
        's28f-e2e-list-own-section',
        /已有 · 1 件/.test(ownHead.text),
        `「${ownHead.text}」${Math.round(ownHead.w)}×${Math.round(ownHead.h)}px`
      );

      await t.step('「导出 CSV」：读真下载下来的文件');
      const fs = await import('node:fs');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.csv')) fs.rmSync(t.downloads + '/' + n, { force: true });
      await t.click('#plCsv');
      let csvPath = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && !csvPath) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => n.endsWith('采购清单.csv'));
          if (f && fs.statSync(t.downloads + '/' + f).size > 0) csvPath = t.downloads + '/' + f; // 文件先建出来、内容后写：空的时候还不算下载完
        }
        if (!csvPath) await new Promise((r) => setTimeout(r, 300));
      }
      const rows = (csvPath ? fs.readFileSync(csvPath, 'utf8') : '')
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n')
        .map((l) => l.slice(1, -1).split('","'));
      const head = rows[0] || [];
      const rK = rows.find((r) => r[4] === kiv.name && r[2] === '已有');
      const rT = rows.find((r) => r[4] === '合计');
      const listTotal = await t.eval('shoppingListNow().total');
      t.assert(
        's28f-e2e-csv-own',
        !!csvPath &&
          head[1] === '房间' &&
          head[2] === '状态' &&
          !!rK &&
          !!rK[1] &&
          rK[6] === '件' /* S28f-2 · S28-48：数量之后多了「单位」列，单价挪到第 8 列 */ &&
          rK[7] === '' &&
          !!rT &&
          Math.abs(+rT[8] - listTotal) < 0.01 &&
          Math.round(listTotal) === base,
        csvPath
          ? `表头 ${head.slice(0, 5).join('/')} · ${kiv.name} 那一行 ${rK ? rK.slice(1, 8).join('|') : '没有'} · 合计行 ${rT ? rT.slice(4, 9).join('|') : '没有'}`
          : '20s 内没有 CSV 下载文件'
      );

      await t.step('真键盘填预算 1500 + 回车 → 芯片「还剩」');
      await t.type('#plBudgetIn', '1500');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`(LAYOUTS.layoutById(LAY,LAY.cur).budget||{}).v===1500`, 5000, '预算存进这套方案');
      const left = 1500 - (await t.eval('shoppingListNow().total'));
      const want = (left < 0 ? '超出 ' : '还剩 ') + (await t.eval(`fmtMoney(${Math.abs(left)})`));
      t.assert('s28f-e2e-budget-chip', (await chip()).indexOf(want) >= 0, `芯片「${await chip()}」（应含「${want}」）`);
      await t.shot('s28f-budget-list');

      /* 复核第 1 轮 R1-08 / F3：数字框里打一个不成数的错字（浏览器判 badInput、value = ''）回车 = 拒收 —— 以前当成「清空 = 不限」把预算清掉 */
      await t.step('真键盘在预算框里打错字「1500-」+ 回车 → 拒收：预算还是 1500、芯片不变、不占一步撤销');
      const ring0 = await t.eval('undoRing.length');
      /* 像人那样改：真点进框里、全选（不先用脚本清空 —— 脚本赋值会把 change 的比较基准一起改掉）、真打字 */
      {
        const r = await t.rectOf('#plBudgetIn');
        await t.click({ x: r.x, y: r.y });
        await t.eval(`(document.querySelector('#plBudgetIn').select(), true)`);
        await t.cdp('Input.insertText', { text: '1500-' });
      }
      const typed = await t.eval(
        `(()=>{const e=document.querySelector('#plBudgetIn');return {v:e.value, bad:!!(e.validity&&e.validity.badInput)};})()`
      );
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`document.activeElement!==document.querySelector('#plBudgetIn')`, 3000, '回车后提交');
      const typo = await t.eval(
        `({b:(LAYOUTS.layoutById(LAY,LAY.cur).budget||null), ring:undoRing.length, box:document.querySelector('#plBudgetIn').value, toast:((document.querySelector('#toast')||{}).textContent||'').trim()})`
      );
      t.assert(
        's28f-e2e-budget-typo-rejected',
        typed.bad &&
          !!typo.b &&
          typo.b.v === 1500 &&
          typo.ring === ring0 &&
          typo.box === '1500' &&
          (await chip()).indexOf(want) >= 0,
        `打完框里 value=${JSON.stringify(typed.v)} badInput=${typed.bad} → 回车后预算 ${JSON.stringify(typo.b)} · 撤销环 ${ring0}→${typo.ring} · 框里「${typo.box}」· toast「${typo.toast.slice(0, 40)}」· 芯片「${await chip()}」`
      );

      await t.step('真实刷新：状态与预算都还在');
      await t.reload();
      await t.waitFor(`state.items.length===${n0 + 1} && !!${me}`, 8000, '家具读回来');
      const kept = await t.eval(`({st:${me}.st, b:(LAYOUTS.layoutById(LAY,LAY.cur).budget||null)})`);
      t.assert(
        's28f-e2e-reload-kept',
        kept.st === 'own' &&
          !!kept.b &&
          kept.b.v === 1500 &&
          (await chipNum()) === base &&
          (await chip()).indexOf(want) >= 0,
        `刷新后状态 ${kept.st} · 预算 ${JSON.stringify(kept.b)} · 芯片「${await chip()}」`
      );

      await t.step('真点那件 → 检视面板真点「要买」→ 合计回来 → 真 Ctrl+Z 回到已有');
      /* 点它的占地中心（个人入口里周围有别的家具：中心点上最上层的必须是它） */
      const pos = await t.eval(`({x:${me}.x, y:${me}.y})`);
      await t.click(await t.planPoint(pos.x, pos.y));
      await t.waitFor(`selected===${uid}`, 5000, '选中这件');
      await t.click('#tabInsp');
      await t.click('#pSt button[data-st="buy"]');
      await t.waitFor(`!${me}.st`, 5000, '状态 = 要买');
      const buyAgain = await chipNum();
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`${me}.st==='own'`, 5000, '撤销回到已有');
      t.assert(
        's28f-e2e-undo',
        buyAgain === base + Math.round(kiv.price) && (await chipNum()) === base,
        `标回要买 → 合计 ${buyAgain} · Ctrl+Z → 合计 ${await chipNum()}（状态 ${await t.eval(me + '.st')}）`
      );

      /* S28f-1 复核第 3 轮 R3ADV-01：「换一件」提示条上的「取消」被真双击（clickCount 1 → 2）—— 第一下收起、目录重建成全目录，
         第二下落在重建后移到指针底下的那张卡片上：以前另加一件不相干的家具（铁架床 Queen），撤销环 +1。
         排在「双击候选卡片」那一步之前：那一步换完以后吞第二下的标记还留着，排在它后面这一步在修之前也是绿的（测不出来） */
      await t.step('检视面板真点「换一件…」→ 真双击目录顶上提示条里的「取消」：只收起，不另加一件');
      if (!(await t.eval(`selected===${uid}`))) {
        await t.click(await t.planPoint(pos.x, pos.y));
        await t.waitFor(`selected===${uid}`, 5000, '选中这件');
      }
      await t.click('#pSwap');
      await t.waitFor(`!!catSwap && !!document.querySelector('#catSwapBar .btn')`, 5000, '进入「换一件」');
      const cb = await t.eval(
        `(()=>{const r=document.querySelector('#catSwapBar .btn').getBoundingClientRect();return {x:r.left+r.width/2, y:r.top+r.height/2};})()`
      );
      const nCa = await t.eval('state.items.length'),
        ringCa = await t.eval('undoRing.length');
      await t.mouse('mouseMoved', cb.x, cb.y);
      await t.mouse('mousePressed', cb.x, cb.y, { button: 'left', buttons: 1, clickCount: 1 });
      await t.mouse('mouseReleased', cb.x, cb.y, { button: 'left', buttons: 0, clickCount: 1 });
      await t.waitFor('!catSwap', 3000, '第一下收起');
      const under = await t.eval(
        `(()=>{const e=document.elementFromPoint(${cb.x},${cb.y});return !e?'—':e.closest('.catCard')?'卡片':e.closest('h3')?'分组标题':e.tagName;})()`
      );
      await t.mouse('mousePressed', cb.x, cb.y, { button: 'left', buttons: 1, clickCount: 2 });
      await t.mouse('mouseReleased', cb.x, cb.y, { button: 'left', buttons: 0, clickCount: 2 });
      await new Promise((r) => setTimeout(r, 400));
      const ca = await t.eval(`({n:state.items.length, ring:undoRing.length, open:!!catSwap})`);
      t.assert(
        's28f-e2e-swap-cancel-dblclick',
        ca.n === nCa && ca.ring === ringCa && !ca.open,
        `真双击「取消」：件数 ${nCa} → ${ca.n} · 撤销环 ${ringCa} → ${ca.ring} · 第二下落在「${under}」上 · 换一件收起=${!ca.open}`
      );

      /* S28f-1 复核第 2 轮 ADV2-01：「换一件」里真双击一张候选卡片（clickCount 1 → 2）—— 第一下原地换好、目录重建成全目录，
         第二下落在同一点上的另一张卡片上：以前另加一件不相干的家具（换成 MORABO 后多出一张 MALM 床），撤销环 +2 */
      await t.step('检视面板真点「换一件…」→ 真双击一张候选卡片：只换一次，不另加一件');
      if (!(await t.eval(`selected===${uid}`))) {
        await t.click(await t.planPoint(pos.x, pos.y));
        await t.waitFor(`selected===${uid}`, 5000, '选中这件');
      }
      await t.click('#pSwap');
      await t.waitFor(`!!catSwap && !!document.querySelector('#catSwapBar')`, 5000, '进入「换一件」');
      const cand = await t.eval(
        `(()=>{const cs=[...document.querySelectorAll('#catList .catCard')].map(c=>({c, id:(c.querySelector('[data-thumb]')||{}).dataset?.thumb})).filter(x=>x.id && x.id!==${JSON.stringify(kiv.id)});
          const x=cs[1]||cs[0]; if(!x) return null; x.c.scrollIntoView({block:'center'}); const r=x.c.getBoundingClientRect();
          return {id:x.id, x:r.left+r.width/2, y:r.top+Math.min(r.height/2,40)};})()`
      );
      const nSw = await t.eval('state.items.length'),
        ringSw = await t.eval('undoRing.length');
      if (!cand) t.assert('s28f-e2e-swap-dblclick', false, '换一件的候选里没有别的卡片');
      else {
        await t.mouse('mouseMoved', cand.x, cand.y);
        await t.mouse('mousePressed', cand.x, cand.y, { button: 'left', buttons: 1, clickCount: 1 });
        await t.mouse('mouseReleased', cand.x, cand.y, { button: 'left', buttons: 0, clickCount: 1 });
        await new Promise((r) => setTimeout(r, 90));
        await t.mouse('mousePressed', cand.x, cand.y, { button: 'left', buttons: 1, clickCount: 2 });
        await t.mouse('mouseReleased', cand.x, cand.y, { button: 'left', buttons: 0, clickCount: 2 });
        await t.waitFor(`${me} && ${me}.ref===${JSON.stringify(cand.id)}`, 5000, '原地换成那一款');
        await new Promise((r) => setTimeout(r, 400));
        const sw = await t.eval(`({n:state.items.length, ring:undoRing.length, open:!!catSwap})`);
        t.assert(
          's28f-e2e-swap-dblclick',
          sw.n === nSw && sw.ring === ringSw + 1 && !sw.open,
          `真双击候选「${cand.id}」：件数 ${nSw} → ${sw.n} · 撤销环 +${sw.ring - ringSw} · 换一件收起=${!sw.open}`
        );
      }

      /* S28f-1 复核第 4 轮 R4-03：「做一件我家的同款…」做完焦点自动进「宽」框 → 真打 150、不回车 → 真点平面图空白处。
         以前 change 发出来时已经没有选中的件，这个数悄悄丢掉（点另一件自定义件则改到那一件上、toast 说的也是它）；
         现在提交到聚焦时记下的那个条目。真实输入才有「pointerdown 处理器先跑、焦点再离开、change 再发」这个顺序 */
      await t.step(
        '检视面板真点「做一件我家的同款…」→「宽」框里真打 150、不回车 → 真点平面图空白处：同款的宽 = 150、不丢'
      );
      if (!(await t.eval(`selected===${uid}`))) {
        await t.click(await t.planPoint(pos.x, pos.y));
        await t.waitFor(`selected===${uid}`, 5000, '选中这件');
      }
      await t.click('#tabInsp');
      await t.click('#pOwnCopy');
      await t.waitFor(
        `isCustomSpec(itemSpec(${me})) && document.activeElement===document.querySelector('#pW')`,
        5000,
        '做成同款、焦点在「宽」框里'
      );
      const own = await t.eval(`(()=>{const s=itemSpec(${me});return {id:s.id, w:s.w, name:s.name};})()`);
      await t.eval(`(document.querySelector('#pW').select(), true)`);
      await t.cdp('Input.insertText', { text: '150' });
      const boxW = await t.eval(`document.querySelector('#pW').value`);
      /* 平面图上没有家具的一点（屏幕坐标）：地板范围里按固定序列找第一个最上层不是家具的点（个人入口有一屋子家具） */
      const empty = await t.eval(
        `(()=>{const s=document.querySelector('#svg2d'),ctm=s.getScreenCTM(),fp=floorPts();
          const x0=Math.min(...fp.map(p=>p[0])),x1=Math.max(...fp.map(p=>p[0])),y0=Math.min(...fp.map(p=>p[1])),y1=Math.max(...fp.map(p=>p[1]));
          for(let k=1;k<400;k++){const fx=x0+(x1-x0)*((k*0.618)%1),fy=y0+(y1-y0)*((k*0.382+0.1)%1);
            const q=new DOMPoint(fx*S,fy*S).matrixTransform(ctm);const e=document.elementFromPoint(q.x,q.y);
            if(e&&s.contains(e)&&!e.closest('.furn')&&!e.closest('.rotHandle'))return {x:q.x,y:q.y};}
          return null;})()`
      );
      if (!empty) t.assert('s28f-e2e-owncopy-width-kept-on-blur', false, '平面图上找不到没有家具的空白点');
      else {
        await t.click(empty);
        await t.waitFor('selected===null', 3000, '点空白处 = 没选中');
        await new Promise((r) => setTimeout(r, 300));
        const got = await t.eval(
          `(()=>{const id=${JSON.stringify(own.id)};const c=state.customCat.find(c=>c.id===id);const a=(JSON.parse(STORE.get(ITEMS_KEY)).customCat||[]).find(c=>c.id===id);
            return {w:c?c.w:null, arch:a?a.w:null, toast:((document.querySelector('#toast')||{}).textContent||'').trim().slice(0,80), focus:document.activeElement&&(document.activeElement.id||document.activeElement.tagName)};})()`
        );
        t.assert(
          's28f-e2e-owncopy-width-kept-on-blur',
          boxW === '150' &&
            got.w === 150 &&
            got.arch === 150 &&
            got.toast.indexOf(own.name) >= 0 &&
            /150/.test(got.toast),
          `同款「${own.name}」宽 ${own.w} → 框里真打「${boxW}」→ 真点空白处：内存 ${got.w} / 存档 ${got.arch} · toast「${got.toast.slice(0, 60)}」· 焦点 ${got.focus}`
        );
      }
    },
  },

  {
    name: 'catalog-pack',
    title: '导入目录包：真实文件选择 → 一次性确认（条目/建模/内置赢）→ 目录里能挑能摆 → 移除后如实说明',
    run: async (t) => {
      /* S10 目录扩展协议（R8-5K）。bench 测的是协议本身（校验/合并/编译/存盘），
         这条流程测的是「用户真的选了一个文件」这条路：确认框说了什么、
         新条目在目录里找得着吗、摆上去以后移除包会不会把东西弄丢或把界面弄崩。 */
      const base = await t.eval('CATALOG.length');
      const items0 = await t.eval('state.items.length');

      await t.step('打开 ⚙ 设置（目录扩展包在「高级」里）');
      await t.click('#btnSettings');
      await t.waitFor(`document.querySelector('#settingsPanel').style.display!=='none'`, 6000, '设置展开');

      await t.step('选择示例目录包文件');
      await t.setFiles('#filePack', t.fixturePack);
      await t.waitFor(`document.querySelector('#packModal').style.display==='flex'`, 25000, '确认弹窗出现');
      const info = await t.eval(`document.querySelector('#packInfo').textContent.replace(/\\s+/g,' ')`);
      t.assert(
        'pack-modal-says-what-it-is',
        /条目/.test(info) && /建模代码/.test(info) && /信任/.test(info),
        info.slice(0, 200)
      );
      await t.shot('pack-modal');

      await t.step('点「加载这个包」');
      await t.click('#packOk');
      await t.waitFor(`catalogAll().length===${base}+3`, 15000, '目录多出 3 条');
      const after = await t.eval(
        `({all: catalogAll().length, packs: packDocs.size, tag: !!document.querySelector('.packTag'),
           model: modelFor('demo-tray')!==null})`
      );
      t.assert(
        'pack-entries-in-catalog',
        after.all === base + 3 && after.packs === 1 && after.tag && after.model,
        `目录 ${base} → ${after.all} · 已加载包 ${after.packs} 个 · 卡片带「包」标记 ${after.tag} · 包内模型已编译 ${after.model}`
      );

      await t.step('新条目不许藏在收起的分组里（刚导入的东西必须看得见）');
      const cardBox = await t.eval(
        `(()=>{const ph=document.querySelector('.ph[data-thumb="demo-st-1"]');if(!ph)return null;
          const c=ph.closest('.catCard');const r=c.getBoundingClientRect();
          const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return {w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),vh:window.innerHeight,
                  hit:hit?(hit.className||hit.tagName):null,ok:!!hit&&(hit===c||c.contains(hit))};})()`
      );
      t.assert(
        'pack-card-visible',
        !!cardBox && cardBox.w >= 8 && cardBox.h >= 8 && cardBox.ok && cardBox.top >= 0 && cardBox.top < cardBox.vh,
        cardBox
          ? `卡片 ${cardBox.w}×${cardBox.h} · 中心命中 ${cardBox.hit} · 距顶 ${cardBox.top}px（视口高 ${cardBox.vh}）`
          : '目录里找不到这张卡片'
      );
      await t.shot('pack-card');

      await t.step('点卡片把它摆上图');
      await t.click('.ph[data-thumb="demo-st-1"]');
      await t.waitFor(`state.items.length===${items0}+1`, 8000, '布局里多了一件');
      const placed = await t.eval(
        `(()=>{const it=state.items.filter(i=>i.ref==='demo-st-1')[0];if(!it)return null;
          return {uid:it.uid, shape:!!document.querySelector('#furn [data-uid="'+it.uid+'"]')};})()`
      );
      t.assert(
        'pack-item-placeable',
        !!placed && placed.shape,
        placed ? `已摆放 uid=${placed.uid} · 2D 图例已画 ${placed.shape}` : '点了卡片但没摆上去'
      );

      await t.step('刷新：包跟着文件走（不是只活在内存里）');
      await t.reload();
      const reloaded = await t.eval(`({packs: packDocs.size, all: catalogAll().length})`);
      t.assert(
        'pack-survives-reload',
        reloaded.packs === 1 && reloaded.all === base + 3,
        `刷新后已加载包 ${reloaded.packs} 个 · 目录 ${reloaded.all} 条（基线 ${base}）`
      );

      /* ---- Phase 2 升级路径：同 id 不是「无条件整包替换」（真实文件选择，不是 bench 里的直接调用） ---- */
      const packV1 = JSON.parse(readFileSync(t.fixturePack[0], 'utf8'));
      const packV2 = JSON.parse(JSON.stringify(packV1));
      packV2.version = 2;
      packV2.name = packV1.name + ' v2';
      packV2.entries = packV1.entries.concat([
        {
          id: 'demo-st-9',
          cat: '茶几 / 边几',
          name: '示例 · v2 新增的小几',
          w: 36,
          d: 36,
          h: 44,
          kind: 'sideTable',
          price: 29.0,
          color: '#7d8a99',
        },
      ]);

      await t.step('再导入同一份包的 v2：确认框必须说「更新」并写明版本跨度');
      await t.setFiles('#filePack', t.tmpPack('demo-side-tables-v2.json', packV2));
      await t.waitFor(`document.querySelector('#packModal').style.display==='flex'`, 25000, '确认弹窗出现');
      const infoV2 = await t.eval(`document.querySelector('#packInfo').textContent.replace(/\\s+/g,' ')`);
      t.assert(
        'pack-upgrade-dialog-says-update',
        /更新已加载的这份包/.test(infoV2) && /1 → 2/.test(infoV2),
        infoV2.slice(0, 190)
      );
      await t.shot('pack-upgrade-modal');
      await t.click('#packOk');
      await t.waitFor(`catalogAll().length===${base}+4`, 15000, '目录多出第 4 条');
      const afterV2 = await t.eval(
        `({all: catalogAll().length, v: packDocs.get('demo-side-tables').version, has: catalogAll().some(c=>c.id==='demo-st-9'), packs: packDocs.size})`
      );
      t.assert(
        'pack-upgrade-applied',
        afterV2.all === base + 4 && afterV2.v === 2 && afterV2.has && afterV2.packs === 1,
        `版本 ${afterV2.v} · 目录 ${base} → ${afterV2.all} 条 · 已加载包仍 ${afterV2.packs} 个（不是又加一份）`
      );

      await t.step('同版本换内容：在入口就拒（不能「先弹确认框、用户点了才说不能装」）');
      const packSneaky = JSON.parse(JSON.stringify(packV2));
      packSneaky.entries[0] = Object.assign({}, packSneaky.entries[0], { w: 90, d: 90, name: '偷偷换掉的尺寸' });
      await t.setFiles('#filePack', t.tmpPack('demo-side-tables-same-version.json', packSneaky));
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&/未导入/.test(x.textContent)})()`,
        20000,
        '出现「未导入」提示'
      );
      const refusedModal = await t.eval(`document.querySelector('#packModal').style.display`);
      t.assert(
        'pack-same-version-change-refused-at-entry-no-dialog',
        refusedModal !== 'flex',
        `确认弹窗 display=${refusedModal}（期望不弹：拒要在点之前就说，而不是让用户白点一次）`
      );
      const refused = await t.eval(
        `({all: catalogAll().length, v: packDocs.get('demo-side-tables').version, w: (catalogAll().find(c=>c.id==='demo-st-0')||{}).w, toast: document.querySelector('#toast').textContent.replace(/\\s+/g,' ')})`
      );
      t.assert(
        'pack-same-version-change-refused-keeps-old',
        refused.all === base + 4 &&
          refused.v === 2 &&
          refused.w === packV1.entries[0].w &&
          /未导入/.test(refused.toast),
        `目录仍 ${refused.all} 条 · 版本仍 ${refused.v} · 第一条宽度仍是 ${refused.w} cm · 提示「${refused.toast.slice(0, 90)}」`
      );
      await t.shot('pack-refused-toast');

      await t.step('移除包（两步确认）');
      await t.eval(`document.querySelector('#packSel').value='demo-side-tables'`);
      await t.click('#btnPackRemove');
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&/再点一次/.test(x.textContent)})()`,
        8000,
        '出现二次确认提示'
      );
      await t.click('#btnPackRemove');
      await t.waitFor(`packDocs.size===0`, 10000, '包已移除');
      const gone = await t.eval(
        `(()=>{const it=state.items.filter(i=>i.ref==='demo-st-1')[0];if(!it)return null;
          selected=it.uid;updateProps();drawFurniture();
          const ghost=!!document.querySelector('#furn [data-uid="'+it.uid+'"] rect');
          return {items:state.items.length, ghost, title:document.querySelector('#pTitle').textContent,
                  price:document.querySelector('#pPrice').textContent, spec:itemSpec(it)==null};})()`
      );
      t.assert(
        'pack-remove-keeps-placed-item-honest',
        !!gone && gone.items === items0 + 1 && gone.ghost && /目录里没有这件/.test(gone.title) && gone.spec,
        gone
          ? `布局仍有 ${gone.items} 件 · 2D 占位 ${gone.ghost} · 面板「${gone.title}」· 价格「${gone.price}」`
          : `移除后布局件数 = ${await t.eval('state.items.length')}（期望 ${items0 + 1}）`
      );
      await t.shot('pack-removed-ghost');

      await t.step('移除提示必须与它真正做了什么一致（幽灵件是灰色占位，不是「不显示」）');
      const rmToast = await t.eval(
        `(()=>{const x=document.querySelector('#toast');return x?x.textContent.replace(/\\s+/g,' '):''})()`
      );
      t.assert(
        'pack-remove-toast-matches-behaviour',
        /灰色占位/.test(rmToast) && !/不再显示/.test(rmToast) && /1 件/.test(rmToast),
        `「${rmToast.slice(0, 130)}」`
      );

      await t.step('幽灵件必须在采购清单里露出来（图上有、清单里没有 = 说不清）');
      await t.eval(`closeMenus()`); // ⚙ 设置面板（目录扩展包在里面）盖着右栏：先收起
      await t.click('#tabList'); // F4：清单是右栏的一个标签页
      /* 清单是可滚动容器：rect 非零不等于「在容器里看得见」（§8.4 第一层探针要算容器）。
         先滚到位再量，并且断它落在容器的可见区间内。 */
      const ghostRow = await t.eval(
        `(()=>{const rows=[...document.querySelectorAll('#plRows .plRow')].filter(r=>/目录里没有这件/.test(r.textContent));` +
          `if(!rows.length)return null;const r=rows[0];r.scrollIntoView({block:'center'});` +
          `const b=r.getBoundingClientRect(),box=document.querySelector('#plRows').getBoundingClientRect();` +
          `return {rows:rows.length,w:Math.round(b.width),h:Math.round(b.height),` +
          `inside:b.top>=box.top-1&&b.bottom<=box.bottom+1};})()`
      );
      t.assert(
        'pack-ghost-row-in-placed-list',
        !!ghostRow && ghostRow.rows >= 1 && ghostRow.w >= 8 && ghostRow.h >= 8 && ghostRow.inside === true,
        ghostRow
          ? `清单里的幽灵行 ${ghostRow.rows} 行 · ${ghostRow.w}×${ghostRow.h}px · 在滚动容器可见区间内=${ghostRow.inside}`
          : '采购清单里找不到那件'
      );
      await t.shot('pack-ghost-row');

      await t.step('从清单里把它删掉（那里就是它的归属）');
      await t.eval(
        `(()=>{const r=[...document.querySelectorAll('#plRows .plRow')].filter(x=>/目录里没有这件/.test(x.textContent))[0];` +
          `if(r)r.querySelector('.x').click();})()`
      );
      await t.waitFor(`state.items.length===${items0}`, 8000, '从清单里删掉了那件');
      const listAfter = await t.eval(
        `({items: state.items.length, ghostRows: [...document.querySelectorAll('#plRows .plRow')].filter(r=>/目录里没有这件/.test(r.textContent)).length})`
      );
      t.assert(
        'pack-ghost-row-deletable',
        listAfter.items === items0 && listAfter.ghostRows === 0,
        `布局 ${items0} 件 · 清单幽灵行 ${listAfter.ghostRows}`
      );

      await t.step('收尾：把那件从图里撤掉，目录回到基线');
      await t.eval(
        `(()=>{state.items=state.items.filter(i=>i.ref!=='demo-st-1');selected=null;` +
          `save();buildCatalog('');drawFurniture();sync3D();updateTotals();updateProps();})()`
      );
      await t.waitFor(`catalogAll().length===${base} && state.items.length===${items0}`, 8000, '回到基线');
      const clean = await t.eval(`({all: catalogAll().length, packs: packDocs.size, items: state.items.length})`);
      t.assert(
        'pack-cleanup',
        clean.all === base && clean.packs === 0 && clean.items === items0,
        `目录 ${clean.all} 条 · 包 ${clean.packs} 个 · 布局 ${clean.items} 件`
      );
    },
  },

  {
    name: 'layout-import',
    title: '导入方案：说出「导进来几件、原来那套在哪」；当前这套是空的就直接导进来（能撤销）；坏文件不许静默清空',
    run: async (t) => {
      /* 轮㉙：导入布局原先一个字的反馈都没有（34 件 → 0 件，界面只是安静地变空）。
         F3（X11）：改叫「导入方案」，当前这套摆了东西 = 新建一套方案（不再覆盖）；当前这套是空的 = 直接导进来（照旧一步撤销）。 */
      const before = await t.eval(`({items: state.items.length, lays: LAY.list.length})`);

      await t.step('面包屑「方案 ▾」里点「导入方案…」并选一份两件家具的文件');
      await t.click('#btnLoadJson');
      await t.setFiles('#fileJson', t.fixtureLayout);
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&/已导入/.test(x.textContent)})()`,
        20000,
        '出现「已导入」提示'
      );
      const toast1 = await t.eval(`document.querySelector('#toast').textContent.replace(/\\s+/g,' ')`);
      const after = await t.eval(
        `({items: state.items.length, lays: LAY.list.length, shapes: document.querySelectorAll('#furn [data-uid]').length})`
      );
      const intoNew = before.items > 0;
      t.assert(
        'layout-import-tells-what-it-did',
        after.items === 2 &&
          after.shapes === 2 &&
          (intoNew
            ? after.lays === before.lays + 1 && /已导入为新方案.*（2 件）.*原来那套/.test(toast1)
            : new RegExp('家具 0 件 → 2 件').test(toast1) && /撤销/.test(toast1)),
        `方案 ${before.lays} → ${after.lays} 套 · 当前 ${after.items} 件 · 2D 图例 ${after.shapes} 个 · 「${toast1.slice(0, 110)}」`
      );
      await t.shot('layout-imported');

      await t.step(intoNew ? '删掉导进来的那套（两步），回到原来那套' : 'Ctrl+Z：撤掉这次导入');
      if (intoNew) {
        await t.click('#layDel');
        await t.waitFor(`document.querySelector('#layDel').classList.contains('arm')`, 3000, '第一下只是确认');
        await t.click('#layDel');
        await t.waitFor(`LAY.list.length===${before.lays}`, 6000, '删掉了');
        await t.eval('closeMenus()');
      } else {
        await t.key('z', 'KeyZ', 90, 2);
      }
      await t.waitFor(`state.items.length===${before.items}`, 8000, '回到导入前');
      const undone = await t.eval(`state.items.length`);
      t.assert('layout-import-undoable', undone === before.items, `回到导入前 ${undone} 件（期望 ${before.items}）`);

      await t.step('坏文件（不是方案文件）不许静默清空');
      await t.eval(
        `(()=>{const dt=new DataTransfer();dt.items.add(new File(['{"nope":1}'],'坏文件.json',{type:'application/json'}));` +
          `const f=document.querySelector('#fileJson');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      await t.waitFor(
        `(()=>{const x=document.querySelector('#toast');return x&&/什么都没改/.test(x.textContent)})()`,
        12000,
        '出现「什么都没改」提示'
      );
      const kept = await t.eval(
        `({items: state.items.length, toast: document.querySelector('#toast').textContent.replace(/\\s+/g,' ')})`
      );
      t.assert(
        'layout-import-malformed-rejected',
        kept.items === before.items && /什么都没改/.test(kept.toast),
        `保持 ${kept.items} 件 · 「${kept.toast.slice(0, 80)}」`
      );

      await t.step('收尾：回到导入前的样子');
      const clean = await t.eval(
        `({items: state.items.length, custom: state.customCat.length, lays: LAY.list.length})`
      );
      t.assert(
        'layout-import-cleanup',
        clean.items === before.items && clean.custom === 0 && clean.lays === before.lays,
        `${clean.items} 件 · 自定义目录 ${clean.custom} 条 · 方案 ${clean.lays} 套`
      );
    },
  },

  {
    name: 'measure',
    title: '量尺寸：点起点 → 预览 → 落定 → 清除',
    run: async (t) => {
      const c = await planCenter(t);
      await t.step('点「量尺寸」');
      await t.click('#btnMeas');
      await t.waitFor(`meas && meas.on`, 5000, 'meas.on');
      await t.step('定起点');
      await t.click(await t.planPoint(c.x - 2, c.y));
      await t.step('移动并落定终点');
      await t.click(await t.planPoint(c.x + 2, c.y));
      await t.waitFor(`document.querySelectorAll('#meas text').length>=1`, 6000, '出现标注文字');
      const m = await t.eval(
        `({lines: document.querySelectorAll('#meas line').length, texts: [...document.querySelectorAll('#meas text')].map(x=>x.textContent).join(' | ')})`
      );
      t.assert('measure-shown', m.lines >= 1 && /cm/.test(m.texts), `线 ${m.lines} · 文字 ${m.texts}`);
      await t.shot('measure');
      await t.step('Shift 锁水平');
      await t.click(await t.planPoint(c.x - 2, c.y + 3));
      await t.mouse('mouseMoved', 0, 0); // 复位光标，避免预览线干扰截图
      const p = await t.planPoint(c.x + 3, c.y + 3.7);
      await t.click({ x: p.x, y: p.y });
      const m2 = await t.eval(`[...document.querySelectorAll('#meas text')].map(x=>x.textContent).join(' | ')`);
      t.assert('measure-second-kept', m2.split('|').length >= 2, `两条标注：${m2}`);
      await t.step('点「清除」');
      await t.click('#btnMeasClr');
      await t.waitFor(`document.querySelectorAll('#meas *').length===0`, 6000, '标注清空');
      t.assert('measure-cleared', (await t.eval(`document.querySelectorAll('#meas *').length`)) === 0, '已清空');
      await t.key('Escape', 'Escape', 27);
    },
  },

  {
    name: 'view-3d-fp',
    title: '2D → 娃娃屋 → 室内漫游 → 开关灯 → 日夜',
    run: async (t) => {
      // 房间里没有灯具时「关灯/开灯」没有对象：先放一盏落地灯（目录是 app 数据，两个入口一致）
      await t.step('放一盏落地灯');
      const lamp = await t.eval(
        `(()=>{const sp=CATALOG.find(s=>s.kind==='lamp');return sp?{ref:sp.id,name:sp.name}:null})()`
      );
      if (lamp) {
        await t.type('#catSearch', lamp.name.split(' ')[0]);
        await t.waitFor(`document.querySelectorAll('.catCard').length>=1`, 8000, '搜到落地灯卡片');
        await t.click('.catCard');
        await t.waitFor(`state.items.length>=1`, 8000, '落地灯已放置');
        await t.eval(
          `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));})()`
        );
        t.assert('lamp-placed', (await t.eval(`state.items.length`)) >= 1, `放了 ${lamp.ref}（${lamp.name}）`);
      }
      await t.step('切到 3D 俯瞰');
      await t.click('#btnDoll');
      await t.waitFor(
        `three && three.scene && (()=>{let n=0;three.scene.traverse(o=>{if(o.isMesh)n++;});return n>20;})()`,
        30000,
        '3D 场景就绪（mesh>20）'
      );
      const s3 = await t.evalRetry(
        `({meshes:(()=>{let n=0;three.scene.traverse(o=>{if(o.isMesh)n++;});return n;})(),
          furn:(()=>{let n=0;three.scene.traverse(o=>{if(o.isGroup&&o.userData&&o.userData.uid!==undefined)n++;});return n;})(),
          canvas: !!document.querySelector('#c3d') && getComputedStyle(document.querySelector('#c3d')).display!=='none'})`
      );
      t.assert('view-doll-scene', s3.meshes > 20 && s3.canvas, `mesh ${s3.meshes} · 画布可见`);
      await t.shot('doll');

      await t.step('切到室内漫游');
      await t.click('#btnFP');
      // setView 把 3D 工作放在 setTimeout(40) 里派发：state.view 立刻变，相机档位要等场景更新跑完
      await t.waitFor(`state.view==='fp' && three && three.camMode==='fp'`, 20000, '相机进入第一人称');
      const cam = await t.evalRetry(
        `({y: three.cam.position.y, eye: EYE_H, mode: three.camMode, fpPos: three.fpPos?[three.fpPos.x,three.fpPos.y,three.fpPos.z]:null})`,
        20000,
        '读相机'
      );
      t.info('fp-cam', JSON.stringify(cam));
      t.assert(
        'view-fp-eye-height',
        Math.abs(cam.y - cam.eye) < 0.25,
        `相机 y=${cam.y.toFixed(3)}ft（眼高 ${cam.eye}）`
      );
      await t.shot('fp');

      // 灯具 = 家具组里带 userData.baseI 的光源；sun/amb/hemi 是环境光，关灯不该动它们
      const lampCount = `(()=>{let n=0;three.furnGroup.traverse(o=>{if(o.isLight&&o.userData&&o.userData.baseI!=null&&o.intensity>0.001)n++;});return n;})()`;
      const envCount = `(()=>{let n=0;three.scene.traverse(o=>{if(o.isLight&&o.userData&&o.userData.baseI==null&&o.intensity>0.001)n++;});return n;})()`;
      const lit0 = await t.evalRetry(lampCount, 15000, '灯具数');
      t.assert('fp-lamps-lit', lit0 > 0, `室内视角亮着的灯具光源 ${lit0} 个`);
      await t.step('关灯');
      await t.click('#lampOff');
      await t.waitFor(`${lampCount}===0`, 10000, '灯具光源全部熄灭');
      const env1 = await t.evalRetry(envCount, 15000, '环境光数');
      t.assert('lamps-off-only-lamps', env1 > 0, `环境光仍在（${env1} 个）→ 关的是灯，不是把房间弄黑`);
      await t.shot('lamps-off');
      await t.step('开灯');
      await t.click('#lampOn');
      await t.waitFor(`${lampCount}>0`, 10000, '灯具重新点亮');
      t.assert('lamps-on', (await t.evalRetry(lampCount, 15000, '灯具数')) > 0, '灯已亮');

      await t.step('切到夜晚');
      await t.click('#dnNight');
      await t.waitFor(`three && three.night===true`, 12000, 'three.night=true');
      t.assert('night-mode', (await t.eval(`three.night`)) === true, '夜晚态（环境色/曝光跟着变）');
      await t.shot('night-3d');
      await t.click('#dnDay');
      await t.step('回到 2D');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, 'view=2d');
      t.assert('view-back-2d', (await stateOf(t)).view === '2d', '回到平面');
    },
  },

  {
    name: 'env-floor',
    title:
      '住在几楼（真实键鼠）：室内视角 → 真点「场景 ▾」→ 真打 25 回车 = 窗外换成 25 楼看下去的城市（真截图窗口里的画面变了）→ 真点 − / ＋ → 真 ⌘Z 退回去 → 夜晚 → 真刷新还在 → 换一份户型是自动、换回来是 25',
    run: async (t) => {
      await t.step('进室内视角，打开「场景 ▾」');
      await t.key('3', 'Digit3', 51);
      await t.waitFor(`state.view==='fp' && !!three && !!three.panorama && three.camMode==='fp'`, 60000, '室内视角');
      await t.waitFor(`document.querySelector('#loading3d').style.display==='none'`, 30000, '场景好了');
      const st = `({f:DOC.env.floor||0, box:document.querySelector('#envFloor').value, key:panoramaKey(three.preset,!!three.night), live:three.panorama===panorama(three.preset,!!three.night) && three.scene.background===three.panorama, u:undoRing.length, auto:document.querySelector('#envFloorAuto').classList.contains('on')})`;
      const a = await t.eval(st);
      await t.click('#btnScene');
      await t.waitFor(`document.querySelector('#scenePanel').style.display!=='none'`, 4000, '场景面板');
      const row = await t.eval(
        `(()=>{const q=(s)=>document.querySelector(s).getBoundingClientRect(), r=q('#envFloorRow'), e=q('#envSeg'), p=q('#scenePanel'), b=q('#envFloorSeg');return {below:r.top>=e.bottom-1, in:b.right<=p.right, h:r.height};})()`
      );
      t.assert(
        'env-floor-default-auto',
        a.f === 0 && a.box === '' && a.auto && a.live && !/F\d/.test(a.key) && row.below && row.in && row.h < 46,
        `缺省「自动」· ${a.key} · 就在「窗外」下面 ${JSON.stringify(row)}`
      );

      await t.step('真打 25 回车：窗外按 25 楼的高度画');
      await t.type('#envFloor', '25');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`DOC.env.floor===25`, 5000, '25 楼');
      const b = await t.eval(st);
      await t.shot('env-floor-25');
      await t.click('#envFloorUp');
      const c = await t.eval(st);
      await t.click('#envFloorDn');
      const d = await t.eval(st);
      t.assert(
        'env-floor-typed',
        /dF25$/.test(b.key) && b.live && b.box === '25' && b.u === a.u + 1 && c.f === 26 && c.live && d.f === 25,
        `${a.key} → ${b.key} · ＋ ${c.f} · − ${d.f} · 撤销环 +${b.u - a.u}`
      );

      await t.step('夜晚也跟着；真 ⌘Z 退回自动、⌘⇧Z 回来（昼夜不受影响）');
      await t.click('#dnNight');
      await t.waitFor(`three.night===true`, 5000, '夜');
      const n = await t.eval(st);
      await t.shot('env-floor-25-night');
      for (let i = 0; i < 4 && (await t.eval(`DOC.env.floor||0`)); i++) await t.key('z', 'KeyZ', 90, 4);
      const u = await t.eval(st);
      await t.key('Z', 'KeyZ', 90, 12);
      for (let i = 0; i < 3 && (await t.eval(`DOC.env.floor||0`)) !== 25; i++) await t.key('Z', 'KeyZ', 90, 12);
      const r = await t.eval(st);
      t.assert(
        'env-floor-undo-redo-night',
        /nF25$/.test(n.key) &&
          n.live &&
          u.f === 0 &&
          u.box === '' &&
          u.key === 'seattle-cityn' &&
          u.live &&
          r.f === 25 &&
          r.live,
        `夜 ${n.key} · ⌘Z → ${u.key} · ⌘⇧Z → ${r.key}`
      );

      await t.step('真刷新还在；新户型是自动，换回来还是 25');
      await t.click('#dnDay');
      await t.reload();
      await t.waitFor(`!!DOC && DOC.env.floor===25`, 15000, '刷新后');
      const id = await t.eval(`PLAN_ID`);
      await t.eval(`(()=>{createBlankPlan();})()`);
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      const x = await t.eval(`({f:DOC.env.floor||0, box:document.querySelector('#envFloor').value})`);
      await t.eval(`switchPlan(${JSON.stringify(id)}, true)`);
      await t.key('3', 'Digit3', 51);
      await t.waitFor(
        `state.view==='fp' && !!three && three.camMode==='fp' && /F25$/.test(panoramaKey(three.preset,!!three.night))`,
        60000,
        '换回来'
      );
      const y = await t.eval(st);
      t.assert(
        'env-floor-per-plan-and-reload',
        x.f === 0 && y.f === 25 && y.box === '25' && y.live,
        `新户型 ${x.f || '自动'} · 换回来 ${y.f}（${y.key}）`
      );
    },
  },
  {
    name: 'photo-freeze',
    title: '光追进行中那份场景被冻结（切视角 / 走动 / 删家具 / 撤销被拒并给出提示）· 3D 里点住家具手抖不挪',
    async run(t) {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await t.step('先保证 3D 里有家具：公开入口开局不预置家具 → 从目录点一件（真实点击卡片）');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '在 2D');
      if ((await t.eval(`state.items.length`)) === 0) {
        await t.click('.catCard');
        await t.waitFor(`state.items.length>0`, 12000, '目录里点了一件家具');
      }
      await t.step('3D 俯瞰：点住一件家具手抖 2px → 不该把它挪走（2D 同类操作有 5px 屏幕阈值）');
      await t.click('#btnDoll');
      await t.waitFor(
        `state.view==='doll' && three && three.furnMap && three.furnMap.size>0`,
        30000,
        '3D 俯瞰 + 家具就绪'
      );
      await sleep(900);
      /* 目标不能假定是 state.items[0]：满屋布局里那个屏幕点上真正被拾取的可能是压在它上面的另一件。
         先按投影点问一次 pickFurniture，用它答出来的那件当目标（坐标也从它取）。 */
      const p = JSON.parse(
        await t.eval(
          `(()=>{const it0=state.items[0];if(!it0)return null;three.cam.updateMatrixWorld(true);three.furnGroup.updateMatrixWorld(true);` +
            `const r=three.canvas.getBoundingClientRect();` +
            `const pt=(x,z)=>{const v=new THREE.Vector3(x,1.2,z).project(three.cam);` +
            `return [r.left+(v.x*0.5+0.5)*r.width, r.top+(-v.y*0.5+0.5)*r.height];};` +
            `for(const it of state.items){const q=pt(it.x,it.y);const hit=pickFurniture({clientX:q[0],clientY:q[1]});` +
            `if(hit && hit.uid===it.uid)return JSON.stringify({uid:it.uid,x:+q[0].toFixed(1),y:+q[1].toFixed(1),x0:it.x,y0:it.y});}` +
            `return null;})()`
        )
      );
      t.assert('freeze-target-found', !!p, p ? `家具 uid=${p.uid} 在屏幕 (${p.x}, ${p.y})` : '3D 里没有家具');
      if (!p) return;
      const at = async () =>
        JSON.parse(
          await t.eval(
            `(()=>{const it=state.items.find(i=>i.uid===${p.uid});return JSON.stringify(it?{x:it.x,y:it.y}:null);})()`
          )
        );
      await t.drag({ x: p.x, y: p.y }, { x: p.x + 2, y: p.y + 1 }, { steps: 3 });
      await sleep(500);
      const j = await at();
      const jm = Math.hypot(j.x - p.x0, j.y - p.y0);
      t.assert('freeze-jitter-does-not-move', jm < 1e-9, `手抖 2px → 挪了 ${(jm * 30.48).toFixed(2)}cm`);

      await t.step('控制组：真拖动照旧生效，Ctrl+Z 一次回到拖动前');
      await t.drag({ x: p.x, y: p.y }, { x: p.x + 90, y: p.y + 45 }, { steps: 12 });
      await sleep(500);
      const d1 = await at();
      const dm = Math.hypot(d1.x - j.x, d1.y - j.y);
      t.assert('freeze-real-drag-works', dm > 0.3, `拖 90px → 挪了 ${dm.toFixed(2)}ft`);
      await t.key('z', 'KeyZ', 90, 2);
      await sleep(600);
      const d2 = await at();
      const du = Math.hypot(d2.x - j.x, d2.y - j.y);
      t.assert('freeze-drag-undo-one-step', du < 1e-9, `Ctrl+Z 后离拖动前位置 ${(du * 30.48).toFixed(2)}cm`);

      await t.step('室内视角 → 开光追（精细档：跑得够久，才好在中途动手）');
      await t.click('#btnFP');
      await t.waitFor(`state.view==='fp' && three && three.cam`, 25000, '进入室内视角');
      await sleep(900);
      await t.click('#btnPT');
      await t.waitFor(`getComputedStyle(document.querySelector('#ptModal')).display!=='none'`, 8000, '光追对话框');
      await t.click('#ptSeg button[data-q="fine"]');
      await t.click('#ptGo');
      await t.waitFor(`!!three && !!three.photo`, 30000, '光追开始累积');
      const snap = `JSON.stringify({view:state.view,cam:three.cam.position.toArray().map(v=>+v.toFixed(4)),items:state.items.length})`;
      const before = JSON.parse(await t.eval(snap));
      await t.shot('pt-running');

      await t.step('中途试着切「3D 俯瞰」→ 视角不动，但界面说明为什么');
      await t.click('#btnDoll');
      await sleep(800);
      const mid = JSON.parse(await t.eval(snap));
      const camMove = Math.hypot(mid.cam[0] - before.cam[0], mid.cam[1] - before.cam[1], mid.cam[2] - before.cam[2]);
      t.assert(
        'freeze-pt-blocks-view-switch',
        mid.view === before.view && camMove < 1e-6,
        `view=${mid.view}（期望 ${before.view}）· 相机被挪 ${camMove.toFixed(3)}ft`
      );
      const toastTxt = await t.eval(`(document.getElementById('toast')||{}).textContent||''`);
      t.assert('freeze-pt-tells-user', /取消/.test(toastTxt), `toast=${JSON.stringify(toastTxt.slice(0, 64))}`);
      await t.shot('pt-refused');

      await t.step('中途试着走动（滚轮）与删家具（Delete）→ 都不生效');
      const cr = await t.rectOf('#c3d');
      for (let i = 0; i < 3; i++) await t.mouse('mouseWheel', cr.x, cr.y, { deltaX: 0, deltaY: -120 });
      await sleep(600);
      const cam2 = JSON.parse(await t.eval(`JSON.stringify(three.cam.position.toArray().map(v=>+v.toFixed(4)))`));
      const walk = Math.hypot(cam2[0] - before.cam[0], cam2[1] - before.cam[1], cam2[2] - before.cam[2]);
      t.assert('freeze-pt-blocks-walk', walk < 1e-6, `滚轮走动 → 相机被挪 ${walk.toFixed(3)}ft`);
      await t.key('Delete', 'Delete', 46);
      await sleep(600);
      const itemsNow = await t.eval(`state.items.length`);
      t.assert('freeze-pt-blocks-delete', itemsNow === before.items, `按 Delete → 家具 ${before.items}→${itemsNow}`);
      await t.step('中途按 Ctrl+Z / Ctrl+Shift+Z → 也被拒（撤销 / 重做会把整份状态换掉）');
      /* E19 轮㉜：撤销 / 重做是另一条「整份状态换掉」的入口。前面那一拖 + Ctrl+Z 让重做环里正好有一步
         （个人入口开局就带内置布局、不点卡片 → 撤销环可能是空的，所以两个方向都按） */
      const rs = `JSON.stringify({u:undoRing.length, r:redoRing.length, at:state.items.map(i=>[i.uid,i.x,i.y,i.rot||0])})`;
      const r0 = await t.eval(rs);
      await t.key('z', 'KeyZ', 90, 2);
      await sleep(500);
      const r1 = await t.eval(rs); // 每个键各比一次：一撤一重在修前会互相抵消，合起来比就看不出来
      await t.key('Z', 'KeyZ', 90, 2 | 8);
      await sleep(600);
      const r2 = await t.eval(rs);
      const o0 = JSON.parse(r0);
      const said = (a, b, k) => {
        if (b === a) return k + ' 没变';
        const p = JSON.parse(a),
          q = JSON.parse(b);
        return k + ' 后撤销环 ' + p.u + '→' + q.u + ' · 重做环 ' + p.r + '→' + q.r;
      };
      t.assert(
        'freeze-pt-blocks-undo',
        o0.u + o0.r > 0 && r1 === r0 && r2 === r1,
        `撤销环 ${o0.u} 步 / 重做环 ${o0.r} 步 · ` + said(r0, r1, 'Ctrl+Z') + ' · ' + said(r1, r2, 'Ctrl+Shift+Z')
      );

      await t.step('点「取消」→ 光追真的提前停下，之后切视角照常');
      await t.click('#photoCancel');
      await t.waitFor(`!three.photo`, 30000, '光追停下');
      const diag = await t.eval(`window.__PT_DIAG`);
      t.assert(
        'freeze-pt-cancel-stops-early',
        !!diag && diag.spp < diag.want,
        `停在 ${diag ? diag.spp : '?'}/${diag ? diag.want : '?'} 次采样`
      );
      await t.click('#btnDoll');
      await t.waitFor(`state.view==='doll'`, 25000, '取消后可以切视角');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '回 2D');
      t.assert(
        'freeze-cleanup',
        (await t.eval(`!!three.photo`)) === false && (await t.eval(`state.view`)) === '2d',
        '光追已结束、回到 2D'
      );
    },
  },

  {
    name: 's28e-3d-undo-camera',
    title:
      'S28-51：3D 里撤销不甩相机 —— 俯瞰真鼠标转过视角、真拖一件家具后真 Ctrl+Z：相机原地不动、家具回去、不闪「正在更新 3D 场景」；室内真按 W 走几步、真点 +90° 再真 Ctrl+Z：人不瞬移',
    async run(t) {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const camOf = async () =>
        JSON.parse(
          await t.eval(
            `JSON.stringify({p:three.cam.position.toArray().map(v=>+v.toFixed(5)), t:three.controls.target.toArray().map(v=>+v.toFixed(5))})`
          )
        );
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      await t.step('目录里真点一件家具（沙发：实心，射线不会从栏杆缝里穿过去），进 3D 俯瞰');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '在 2D');
      const n0 = await t.eval(`state.items.length`);
      await t.type('#catSearch', '沙发');
      await t.waitFor(`document.querySelectorAll('.catCard').length>=1`, 8000, '搜到沙发卡片');
      await t.click('.catCard');
      await t.waitFor(`state.items.length>${n0}`, 12000, '目录里点了一件沙发');
      await t.eval(
        `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));return 1;})()`
      );
      await t.click('#btnDoll');
      await t.waitFor(
        `state.view==='doll' && three && three.furnMap && three.furnMap.size>0`,
        30000,
        '3D 俯瞰 + 家具就绪'
      );
      await sleep(900);
      await t.step('真鼠标在画布空白处拖一下 = 绕着转（相机离开缺省机位）');
      const spot = JSON.parse(
        await t.eval(
          `(()=>{const r=three.canvas.getBoundingClientRect();for(const [fx,fy] of [[0.15,0.25],[0.85,0.25],[0.15,0.75],[0.85,0.75],[0.5,0.2]]){` +
            `const x=r.left+r.width*fx,y=r.top+r.height*fy;if(!pickFurniture({clientX:x,clientY:y}))return JSON.stringify({x:Math.round(x),y:Math.round(y)});}return 'null';})()`
        )
      );
      const cam0 = await camOf();
      await t.drag(spot, { x: spot.x + 70, y: spot.y + 15 }, { steps: 8 });
      await sleep(500);
      const camA = await camOf();
      t.assert(
        's28e-orbit-moved-camera',
        dist(camA.p, cam0.p) > 0.5,
        `绕着转之后相机挪了 ${dist(camA.p, cam0.p).toFixed(2)}ft`
      );
      await t.step('真拖一件家具，再真按 Ctrl+Z');
      const p = JSON.parse(
        await t.eval(
          `(()=>{three.cam.updateMatrixWorld(true);three.furnGroup.updateMatrixWorld(true);const r=three.canvas.getBoundingClientRect();` +
            `const pt=(x,z)=>{const v=new THREE.Vector3(x,1.0,z).project(three.cam);return [r.left+(v.x*0.5+0.5)*r.width, r.top+(-v.y*0.5+0.5)*r.height];};` +
            `for(const it of state.items.slice().reverse())for(const hy of [1.0,1.6,0.6,2.2]){const v=new THREE.Vector3(it.x,hy,it.y).project(three.cam);` +
            `const q=[r.left+(v.x*0.5+0.5)*r.width, r.top+(-v.y*0.5+0.5)*r.height];if(q[0]<r.left+4||q[0]>r.right-4||q[1]<r.top+4||q[1]>r.bottom-4)continue;` +
            `const hit=pickFurniture({clientX:q[0],clientY:q[1]});` +
            `if(hit && hit.uid===it.uid)return JSON.stringify({uid:it.uid,x:+q[0].toFixed(1),y:+q[1].toFixed(1),x0:it.x,y0:it.y});}return 'null';})()`
        )
      );
      t.assert('s28e-undo-target-found', !!p, p ? `家具 uid=${p.uid}` : '3D 里点不中家具');
      if (!p) return;
      const at = async () =>
        JSON.parse(
          await t.eval(
            `(()=>{const it=state.items.find(i=>i.uid===${p.uid});return JSON.stringify(it?{x:it.x,y:it.y,rot:it.rot||0}:null);})()`
          )
        );
      await t.drag({ x: p.x, y: p.y }, { x: p.x + 80, y: p.y + 40 }, { steps: 12 });
      await sleep(500);
      const moved = await at();
      const camB = await camOf();
      await t.eval(
        `(()=>{window.__s28eOv=false;const o=document.querySelector('#loading3d');window.__s28eMo&&window.__s28eMo.disconnect();` +
          `window.__s28eMo=new MutationObserver(()=>{if(getComputedStyle(o).display!=='none')window.__s28eOv=true;});window.__s28eMo.observe(o,{attributes:true,attributeFilter:['style']});return 1;})()`
      );
      await t.key('z', 'KeyZ', 90, 2);
      await sleep(700);
      const back = await at();
      const camC = await camOf();
      const ov = await t.eval(`window.__s28eOv`);
      t.assert(
        's28e-doll-undo-keeps-camera',
        Math.hypot(moved.x - p.x0, moved.y - p.y0) > 0.3 &&
          Math.hypot(back.x - p.x0, back.y - p.y0) < 1e-9 &&
          dist(camC.p, camB.p) < 1e-4 &&
          dist(camC.t, camB.t) < 1e-4 &&
          ov === false,
        `拖了 ${Math.hypot(moved.x - p.x0, moved.y - p.y0).toFixed(2)}ft · Ctrl+Z 后离原位 ${(Math.hypot(back.x - p.x0, back.y - p.y0) * 30.48).toFixed(2)}cm · ` +
          `相机挪了 ${dist(camC.p, camB.p).toFixed(4)}ft / 目标 ${dist(camC.t, camB.t).toFixed(4)}ft · 「正在更新 3D 场景」${ov ? '闪了' : '没出现'}`
      );
      await t.step('室内：真按 W 走几步，真点检视面板「+90°」，再真按 Ctrl+Z');
      await t.click('#btnFP');
      await t.waitFor(`state.view==='fp' && three && three.camMode==='fp'`, 25000, '进入室内视角');
      await sleep(900);
      const camF0 = await camOf();
      await t.mouse('mouseMoved', spot.x, spot.y);
      await t.keyDown('w', 'KeyW', 87);
      /* 按到真的走出去为止（步长按帧时长算、每帧封顶 0.1s：CI 的软件 GL 一秒两三帧，固定按 600ms 只走得出 0.18 ft） */
      for (let k = 0; k < 40 && dist((await camOf()).p, camF0.p) < 1.3; k++) await sleep(150);
      await t.keyUp('w', 'KeyW', 87);
      await sleep(200);
      const camF1 = await camOf();
      await t.eval(`(()=>{selOnly(${p.uid});updateProps();return 1;})()`);
      const r0 = (await at()).rot;
      await t.click('#pRot90');
      await sleep(300);
      const r1 = (await at()).rot;
      await t.key('z', 'KeyZ', 90, 2);
      await sleep(700);
      const r2 = (await at()).rot;
      const camF2 = await camOf();
      t.assert(
        's28e-fp-undo-keeps-camera',
        dist(camF1.p, camF0.p) > 1 && r1 !== r0 && r2 === r0 && dist(camF2.p, camF1.p) < 1e-4,
        `按住 W 走了 ${dist(camF1.p, camF0.p).toFixed(2)}ft · +90° ${r0}→${r1}，Ctrl+Z → ${r2} · 撤销后站位挪了 ${dist(camF2.p, camF1.p).toFixed(4)}ft`
      );
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '回 2D');
    },
  },

  {
    name: 's29d-3d-see',
    title:
      'S29d：3D 看得清 —— 俯瞰里真点一件家具，画布上它的投影框里出现描边；真 Shift+点第二件两件都有，真 Esc 描边消失；真点空地全不选、在空地上真拖照样选着（复核第 1 轮）；「场景 ▾」真点「矮墙」墙压到 90 cm、真实刷新后档位还在，「自动剖切」只压朝着镜头的那几段',
    async run(t) {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const { PNG } = await import('pngjs');
      /* Esc 不带 nativeVirtualKeyCode（AGENTS §11：带了它、页面又没 preventDefault 的那一下会把无头页面切成 hidden，rAF 停、画布不再出帧） */
      const esc = async () => {
        await t.cdp('Input.dispatchKeyEvent', {
          type: 'rawKeyDown',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        });
        await t.cdp('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        });
      };
      /* 画布那一块的截图（CSS 像素，DPR 1） */
      const grab = async () => {
        const r = await t.eval(
          `(()=>{const b=three.canvas.getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height)};})()`
        );
        const s = await t.cdp('Page.captureScreenshot', {
          format: 'png',
          clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 },
        });
        return PNG.sync.read(Buffer.from(s.data, 'base64'));
      };
      /* 两张截图差值 > 30 的像素：总数、各框里的个数、落在任一框里的个数（框 = 画布内的 CSS 像素） */
      const diff = (A, B, boxes) => {
        const per = boxes.map(() => 0);
        let n = 0,
          nin = 0;
        if (A.width !== B.width || A.height !== B.height) return { n: -1, nin: 0, per };
        for (let i = 0; i < A.data.length; i += 4) {
          const d = Math.max(
            Math.abs(A.data[i] - B.data[i]),
            Math.abs(A.data[i + 1] - B.data[i + 1]),
            Math.abs(A.data[i + 2] - B.data[i + 2])
          );
          if (d <= 30) continue;
          n++;
          const k = i / 4,
            x = k % A.width,
            y = Math.floor(k / A.width);
          let any = false;
          boxes.forEach((b, j) => {
            if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) {
              per[j]++;
              any = true;
            }
          });
          if (any) nin++;
        }
        return { n, nin, per };
      };
      /* 一件家具的投影包围框（画布内 CSS 像素），四周放宽 8px */
      const bbox = async (uid) =>
        await t.eval(
          `(()=>{const g=three.furnMap.get(${uid}).g;g.updateMatrixWorld(true);three.cam.updateMatrixWorld(true);const bb=new THREE.Box3().setFromObject(g);` +
            `const r=three.canvas.getBoundingClientRect();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;` +
            `for(const x of [bb.min.x,bb.max.x])for(const y of [bb.min.y,bb.max.y])for(const z of [bb.min.z,bb.max.z]){const v=new THREE.Vector3(x,y,z).project(three.cam);` +
            `const X=(v.x*0.5+0.5)*r.width,Y=(-v.y*0.5+0.5)*r.height;x0=Math.min(x0,X);x1=Math.max(x1,X);y0=Math.min(y0,Y);y1=Math.max(y1,Y);}` +
            `return {x0:x0-8,y0:y0-8,x1:x1+8,y1:y1+8};})()`
        );
      /* 屏幕上稳稳点得中这件的那一点：在它的投影框里铺 9×9 个整数像素点，挑 pickFurniture 在这一点和上下左右 3px 都认得出它、
         离框中心最近的那个（两件家具在屏幕上挨着 / 叠着时，边上的点差半个像素就点到另一件） */
      const spot = async (uid) =>
        JSON.parse(
          await t.eval(
            `(()=>{three.cam.updateMatrixWorld(true);three.furnGroup.updateMatrixWorld(true);const r=three.canvas.getBoundingClientRect();` +
              `const g=three.furnMap.get(${uid}).g;const bb=new THREE.Box3().setFromObject(g);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;` +
              `for(const x of [bb.min.x,bb.max.x])for(const y of [bb.min.y,bb.max.y])for(const z of [bb.min.z,bb.max.z]){const v=new THREE.Vector3(x,y,z).project(three.cam);` +
              `const X=r.left+(v.x*0.5+0.5)*r.width,Y=r.top+(-v.y*0.5+0.5)*r.height;x0=Math.min(x0,X);x1=Math.max(x1,X);y0=Math.min(y0,Y);y1=Math.max(y1,Y);}` +
              `const cx=(x0+x1)/2,cy=(y0+y1)/2,ok=(x,y)=>{const h=pickFurniture({clientX:x,clientY:y});return !!h&&h.uid===${uid};};let best=null,bd=1e9;` +
              `for(let i=1;i<10;i++)for(let j=1;j<10;j++){const x=Math.round(x0+(x1-x0)*i/10),y=Math.round(y0+(y1-y0)*j/10);` +
              `if(x<r.left+4||x>r.right-4||y<r.top+4||y>r.bottom-4)continue;if(!(ok(x,y)&&ok(x+3,y)&&ok(x-3,y)&&ok(x,y+3)&&ok(x,y-3)))continue;` +
              `const d=Math.hypot(x-cx,y-cy);if(d<bd){bd=d;best={x,y};}}return JSON.stringify(best);})()`
          )
        );
      /* 墙有多高：每段实墙中线上 3 个点从天花板上方往下打，第一个看得见的命中离地多高（与 bench 同一个独立量） */
      const wallTops = async () =>
        JSON.parse(
          await t.eval(
            `(()=>{three.scene.updateMatrixWorld(true);const e=curElev(),out=[];const shown=o=>{for(let q=o;q;q=q.parent)if(!q.visible)return false;return true;};` +
              `for(const s of effWalls()){if(s.t!=='w'||Math.hypot(s.x2-s.x1,s.y2-s.y1)<=0.6)continue;for(const f of [0.25,0.5,0.75]){` +
              `const x=s.x1+(s.x2-s.x1)*f,z=s.y1+(s.y2-s.y1)*f;const rc=new THREE.Raycaster(new THREE.Vector3(x,e+CEIL_H+3,z),new THREE.Vector3(0,-1,0));` +
              `const h=rc.intersectObjects([three.staticGroup],true).filter(q=>q.object.isMesh&&shown(q.object))[0];out.push(h?+(h.point.y-e).toFixed(3):null);}}` +
              `return JSON.stringify({ys:out,ceil:CEIL_H});})()`
          )
        );
      const CUT = 90 / 30.48;
      const lowAll = (w) => w.ys.length > 0 && w.ys.every((y) => y != null && y <= CUT + 0.01 && y >= CUT - 0.07);
      const fullAll = (w) => w.ys.length > 0 && w.ys.every((y) => y != null && y > w.ceil - 0.3);
      const onBtn = async () =>
        await t.eval(
          `(()=>{const r=[...document.querySelectorAll('#scenePanel .setRow')].find(x=>x.querySelector('label')&&x.querySelector('label').textContent.trim()==='墙');` +
            `const b=r&&r.querySelector('button.on');return b?b.textContent.trim():null;})()`
        );

      await t.step('目录里真点两件家具（沙发 + 单人扶手椅），进 3D 俯瞰');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '在 2D');
      for (const q of ['沙发', '扶手椅']) {
        const n0 = await t.eval(`state.items.length`);
        await t.type('#catSearch', q);
        await t.waitFor(`document.querySelectorAll('.catCard').length>=1`, 8000, '搜到「' + q + '」');
        await t.click('.catCard');
        await t.waitFor(`state.items.length>${n0}`, 12000, '目录里点了「' + q + '」');
      }
      await t.eval(
        `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));return 1;})()`
      );
      const uids = await t.eval(`state.items.slice(-2).map(i=>i.uid)`);
      await t.click('#btnDoll');
      await t.waitFor(
        `state.view==='doll' && three && three.furnMap && three.furnMap.size>=2`,
        30000,
        '3D 俯瞰 + 家具就绪'
      );
      await sleep(1200);
      await esc();
      await sleep(600);
      const sel0 = await t.eval(`selUids().length`);
      const A = await grab();
      const pa = await spot(uids[0]),
        pb = await spot(uids[1]);
      t.assert(
        's29d-targets-found',
        sel0 === 0 && !!pa && !!pb,
        `起点选中 ${sel0} 件 · 两件都点得到：${!!pa} / ${!!pb}`
      );
      if (!pa || !pb) return;

      await t.step('真点第一件：画布上它的投影框里出现描边');
      await t.click({ x: pa.x, y: pa.y });
      await sleep(700);
      const B = await grab();
      const sel1 = await t.eval(`selUids()`);
      const ba = await bbox(uids[0]);
      const d1 = diff(A, B, [ba]);
      t.assert(
        's29d-click-outline-in-bbox',
        sel1.length === 1 && sel1[0] === uids[0] && d1.n > 0 && d1.nin / d1.n >= 0.9,
        `选中 ${JSON.stringify(sel1)} · 画布差值 > 30 的像素 ${d1.n}，落在这件的投影框（放宽 8px）里 ${d1.nin}` +
          (d1.n > 0 ? `（${((100 * d1.nin) / d1.n).toFixed(1)}%）` : '')
      );

      await t.step('真 Shift+点第二件：两件都有描边');
      await t.mouse('mouseMoved', pb.x, pb.y, { modifiers: 8 });
      await t.mouse('mousePressed', pb.x, pb.y, { button: 'left', buttons: 1, clickCount: 1, modifiers: 8 });
      await t.mouse('mouseReleased', pb.x, pb.y, { button: 'left', buttons: 0, clickCount: 1, modifiers: 8 });
      await sleep(700);
      const C = await grab();
      const sel2 = await t.eval(`selUids()`);
      const bb = await bbox(uids[1]),
        ba2 = await bbox(uids[0]);
      const d2 = diff(A, C, [ba2, bb]);
      t.assert(
        's29d-shift-click-two-outlines',
        sel2.length === 2 && d2.per[0] > 0 && d2.per[1] > 0 && d2.nin / Math.max(1, d2.n) >= 0.9,
        `选中 ${JSON.stringify(sel2)} · 两件框里的差值像素 ${d2.per.join(' / ')}，框外 ${d2.n - d2.nin}`
      );

      await t.step('真 Esc：全不选，描边消失');
      await esc();
      await sleep(700);
      const D = await grab();
      const d3 = diff(A, D, []);
      const sel3 = await t.eval(`selUids().length`);
      t.assert(
        's29d-esc-clears-outline',
        sel3 === 0 && d3.n >= 0 && d3.n <= 20,
        `Esc 后选中 ${sel3} 件 · 与选中之前差 ${d3.n} 像素`
      );

      /* 复核第 1 轮 r1-03：俯瞰里真点空地（不拖）= 全不选、描边消失（与 2D 点空白同一口径）；在空地上真拖（= 绕着看）不取消选中。
         空地 = 这一点和上下左右 8px 都点不到家具、视线先打到本层地面（户型里）的那一点，离画布中心最近的 */
      await t.step('真点第一件 → 真点空地：全不选、描边消失；再点中它 → 在空地上真拖：照样选着');
      const pe = JSON.parse(
        await t.eval(
          `(()=>{three.cam.updateMatrixWorld(true);three.furnGroup.updateMatrixWorld(true);const r=three.canvas.getBoundingClientRect();` +
            `const free=(x,y)=>!pickFurniture({clientX:x,clientY:y});let best=null,bd=1e9;` +
            `for(let i=1;i<14;i++)for(let j=1;j<10;j++){const x=Math.round(r.left+r.width*i/14),y=Math.round(r.top+r.height*j/10);` +
            `if(!(free(x,y)&&free(x+8,y)&&free(x-8,y)&&free(x,y+8)&&free(x,y-8)))continue;const h=pick3DRay({clientX:x,clientY:y})[0];` +
            `if(!h||Math.abs(h.point.y-curElev())>0.3||!insideFloorPt(h.point.x,h.point.z))continue;` +
            `const d=Math.hypot(x-(r.left+r.width/2),y-(r.top+r.height/2));if(d<bd){bd=d;best={x,y};}}return JSON.stringify(best);})()`
        )
      );
      if (!pe) {
        t.assert('s29d-empty-click-deselects', false, '画布上找不到空地');
        return;
      }
      await t.click({ x: pa.x, y: pa.y });
      await sleep(700);
      const selE1 = await t.eval(`selUids()`);
      await t.click({ x: pe.x, y: pe.y });
      await sleep(700);
      const selE2 = await t.eval(`selUids()`);
      const DE = await grab();
      const dE = diff(A, DE, []);
      await t.click({ x: pa.x, y: pa.y });
      await sleep(700);
      const selE3 = await t.eval(`selUids()`);
      const cam0 = await t.eval(`JSON.stringify([three.cam.position.toArray(),three.controls.target.toArray()])`);
      await t.mouse('mouseMoved', pe.x, pe.y);
      await t.mouse('mousePressed', pe.x, pe.y, { button: 'left', buttons: 1, clickCount: 1 });
      for (let k = 1; k <= 6; k++) {
        await t.mouse('mouseMoved', pe.x + k * 8, pe.y + k * 2, { button: 'left', buttons: 1 });
        await sleep(30);
      }
      await t.mouse('mouseReleased', pe.x + 48, pe.y + 12, { button: 'left', buttons: 0, clickCount: 1 });
      await sleep(700);
      const selE4 = await t.eval(`selUids()`);
      const camMoved =
        (await t.eval(`JSON.stringify([three.cam.position.toArray(),three.controls.target.toArray()])`)) !== cam0;
      /* 镜头放回原处、Esc 清掉选中：后面几步拿 D（Esc 之后那一帧）当参照 */
      await t.eval(
        `(()=>{const c=${cam0};three.cam.position.fromArray(c[0]);three.controls.target.fromArray(c[1]);three.controls.update();return 1;})()`
      );
      await esc();
      await sleep(700);
      const one = (a) => a.length === 1 && a[0] === uids[0];
      t.assert(
        's29d-empty-click-deselects',
        one(selE1) && selE2.length === 0 && dE.n >= 0 && dE.n <= 20 && one(selE3) && camMoved && one(selE4),
        `空地 (${pe.x}, ${pe.y}) · 点这件 → ${JSON.stringify(selE1)} · 点空地 → ${JSON.stringify(selE2)}，与选中之前差 ${dE.n} 像素 · ` +
          `再点中 → ${JSON.stringify(selE3)} · 在空地上拖（镜头转了=${camMoved}）→ ${JSON.stringify(selE4)}`
      );

      await t.step('「场景 ▾」真点「矮墙」：每段墙压到 90 cm（画面跟着变）');
      const w0 = await wallTops();
      await t.click('#wcLow');
      await sleep(700);
      const w1 = await wallTops();
      const E = await grab();
      const d4 = diff(D, E, []);
      t.assert(
        's29d-low-walls-real-click',
        fullAll(w0) && lowAll(w1) && d4.n > 0 && (await onBtn()) === '矮墙',
        `真点之前墙中线最低 ${Math.min(...w0.ys).toFixed(2)}ft（层高 ${w0.ceil}）→ 之后 ${Math.min(...w1.ys).toFixed(3)}–${Math.max(...w1.ys).toFixed(3)}ft · 画面变了 ${d4.n} 像素`
      );

      await t.step('真实刷新：档位还在（偏好），回俯瞰照样是矮墙');
      await t.reload();
      await t.click('#btnDoll');
      await t.waitFor(`state.view==='doll' && three && three.staticGroup && !geoDirty3D`, 30000, '刷新后回到 3D 俯瞰');
      await sleep(900);
      const w2 = await wallTops();
      const pref = await t.eval(`(()=>{try{return STORE.get('md_wallCut')}catch(e){return 'EXC'}})()`);
      const inDoc = await t.eval(`/wallCut|矮墙|剖切/.test(JSON.stringify(DOC))`);
      t.assert(
        's29d-low-walls-survive-reload',
        lowAll(w2) && pref === 'low' && (await onBtn()) === '矮墙' && inDoc === false,
        `刷新后墙中线 ${Math.min(...w2.ys).toFixed(3)}–${Math.max(...w2.ys).toFixed(3)}ft · 偏好=${pref} · 亮着「${await onBtn()}」· 文档里带着它=${inDoc}`
      );

      await t.step('真点「自动剖切」：只压朝着镜头、在目标点前面的那几段；真点「全高」都回去');
      await t.click('#wcAuto');
      await sleep(600);
      const w3 = await wallTops();
      const nLo = w3.ys.filter((y) => y != null && y <= CUT + 0.01).length,
        nHi = w3.ys.filter((y) => y != null && y > w3.ceil - 0.3).length;
      await t.click('#wcFull');
      await sleep(600);
      const w4 = await wallTops();
      t.assert(
        's29d-auto-then-full-real-click',
        nLo > 0 && nHi > 0 && fullAll(w4),
        `自动剖切：压到 90 cm 的采样点 ${nLo} 个、全高 ${nHi} 个 · 全高：最低 ${Math.min(...w4.ys).toFixed(2)}ft`
      );

      /* 复核第 2 轮（ADV-01 = 真实点击 R2-01）：选着一件、在地板空处真双击（clickCount 1 → 2，浏览器自己发 dblclick）进室内：
         选择留着（检视面板还是这件）；回俯瞰它的投影框里有描边（选中 / Esc 之后两帧的差值像素落在框里）。
         以前双击的第一下被当成「点空地」，把选择清掉了（起点 3d41af2 留着） */
      await t.step('选着一件、在地板空处真双击进室内：选择留着；回俯瞰描边还在');
      await t.eval(`closeMenus()`);
      await esc();
      await sleep(500);
      const pa2 = await spot(uids[0]);
      const pe2 = JSON.parse(
        await t.eval(
          `(()=>{three.cam.updateMatrixWorld(true);three.furnGroup.updateMatrixWorld(true);const r=three.canvas.getBoundingClientRect();` +
            `const free=(x,y)=>!pickFurniture({clientX:x,clientY:y});let best=null,bd=1e9;` +
            `for(let i=1;i<14;i++)for(let j=1;j<10;j++){const x=Math.round(r.left+r.width*i/14),y=Math.round(r.top+r.height*j/10);` +
            `if(!(free(x,y)&&free(x+8,y)&&free(x-8,y)&&free(x,y+8)&&free(x,y-8)))continue;const h=pick3DRay({clientX:x,clientY:y})[0];` +
            `if(!h||Math.abs(h.point.y-curElev())>0.3||!insideFloorPt(h.point.x,h.point.z))continue;` +
            `const d=Math.hypot(x-(r.left+r.width/2),y-(r.top+r.height/2));if(d<bd){bd=d;best={x,y};}}return JSON.stringify(best);})()`
        )
      );
      if (!pa2 || !pe2) {
        t.assert('s29d-dblclick-keeps-selection', false, '点不中这件 / 画布上找不到空地');
      } else {
        await t.click({ x: pa2.x, y: pa2.y });
        await sleep(700);
        const selD0 = await t.eval(`selUids()`);
        const title0 = await t.eval(`(document.querySelector('#pTitle')||{}).textContent||''`);
        await t.mouse('mouseMoved', pe2.x, pe2.y);
        await t.mouse('mousePressed', pe2.x, pe2.y, { button: 'left', buttons: 1, clickCount: 1 });
        await t.mouse('mouseReleased', pe2.x, pe2.y, { button: 'left', buttons: 0, clickCount: 1 });
        await sleep(90);
        await t.mouse('mousePressed', pe2.x, pe2.y, { button: 'left', buttons: 1, clickCount: 2 });
        await t.mouse('mouseReleased', pe2.x, pe2.y, { button: 'left', buttons: 0, clickCount: 2 });
        await t.waitFor(`state.view==='fp' && three.camMode==='fp'`, 12000, '双击进室内');
        await sleep(600);
        const selD1 = await t.eval(`selUids()`);
        const title1 = await t.eval(`(document.querySelector('#pTitle')||{}).textContent||''`);
        await t.click('#btnDoll');
        await t.waitFor(`state.view==='doll' && three.camMode==='doll'`, 12000, '回俯瞰');
        await sleep(900);
        const selD2 = await t.eval(`selUids()`);
        /* 连着两张一样才算画稳了：慢机器上固定等 900ms 时阴影 / 分辨率还在补，差值里混进框外的像素 */
        const still = async () => {
          let a = await grab();
          for (let k = 0; k < 20; k++) {
            await sleep(300);
            const b = await grab();
            if (a.data.equals(b.data)) return b;
            a = b;
          }
          return a;
        };
        /* 双击进室内的提示条（4.2s）挂在画布里：慢机器上回到俯瞰它还在、按 Esc 后没了，差值里就多出框外那一条 */
        await t.waitFor(
          `(e=>!e||getComputedStyle(e).opacity==='0')(document.getElementById('toast'))`,
          9000,
          '提示条消失'
        );
        const SD = await still();
        const bD = await bbox(uids[0]);
        await esc();
        await sleep(300);
        const ND = await still();
        const dD = diff(ND, SD, [bD]);
        const oneD = (a) => a.length === 1 && a[0] === uids[0];
        t.assert(
          's29d-dblclick-keeps-selection',
          oneD(selD0) &&
            oneD(selD1) &&
            title1.trim() === title0.trim() &&
            !/还没选中/.test(title1) &&
            oneD(selD2) &&
            dD.n > 0 &&
            dD.nin / dD.n >= 0.9,
          `选着 ${JSON.stringify(selD0)}「${title0.trim().slice(0, 20)}」→ 真双击空地进室内：选中 ${JSON.stringify(selD1)}、检视面板「${title1
            .trim()
            .slice(0, 20)}」→ 回俯瞰选中 ${JSON.stringify(selD2)}，描边差值像素 ${dD.n}（框里 ${dD.nin}）`
        );
      }
      await t.eval(`closeMenus()`);
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 12000, '回 2D');
    },
  },

  {
    name: 'persistence-reload',
    title: '真实刷新后家具还在（bench 做不到这一段）',
    run: async (t) => {
      const before = await stateOf(t);
      await t.step('放一件家具并记下位置');
      await t.click('.catCard');
      await t.waitFor(`state.items.length>${before.items}`, 6000, '家具 +1');
      const it = await t.eval(
        `(()=>{const i=state.items[state.items.length-1];return {ref:i.ref,x:i.x,y:i.y,rot:i.rot};})()`
      );
      await t.eval('save()');
      await t.shot('before-reload');
      await t.step('真实刷新页面');
      await t.reload();
      const after = await t.eval(
        `(()=>{const i=state.items.find(x=>Math.abs(x.x-${it.x})<0.01&&Math.abs(x.y-${it.y})<0.01&&x.ref===${JSON.stringify(it.ref)});
          return i?{ref:i.ref,x:i.x,y:i.y,rot:i.rot}:null;})()`
      );
      t.assert(
        'persist-after-reload',
        after && after.rot === it.rot,
        after ? `${after.ref} @ (${after.x}, ${after.y}) rot=${after.rot}` : '刷新后找不到那件家具'
      );
      t.assert('persist-count', (await stateOf(t)).items === before.items + 1, `家具数 ${before.items + 1}`);
      await t.eval(
        `(()=>{state.items=state.items.filter(i=>i.ref!==${JSON.stringify(it.ref)}||i.x!==${it.x});drawFurniture();save();})()`
      );
    },
  },

  {
    name: 'panels',
    title: '面板收起 → 竖 tab 点回来 → 刷新后状态保持',
    run: async (t) => {
      await t.step('收起左面板');
      await t.click('#catCollapse');
      await t.waitFor(`document.querySelector('#catalog').classList.contains('collapsed')`, 5000, 'catalog.collapsed');
      t.assert(
        'panel-collapsed',
        (await t.eval(`getComputedStyle(document.querySelector('#catalog')).display`)) === 'none',
        'display:none'
      );
      t.assert(
        'panel-tab-shown',
        await t.eval(`document.querySelector('#catTab').classList.contains('show')`),
        '竖 tab 出现'
      );
      await t.shot('panel-collapsed');
      await t.step('点竖 tab 展开');
      await t.click('#catTab');
      await t.waitFor(`!document.querySelector('#catalog').classList.contains('collapsed')`, 5000, '展开');
      t.assert('panel-expanded', true, '目录回来了');
      await t.step('再收起并刷新');
      await t.click('#catCollapse');
      await t.reload();
      t.assert(
        'panel-persist',
        await t.eval(`document.querySelector('#catalog').classList.contains('collapsed')`),
        '刷新后仍是收起态'
      );
      await t.click('#catTab');
      await t.waitFor(`!document.querySelector('#catalog').classList.contains('collapsed')`, 5000, '展开复位');
    },
  },

  {
    name: 'dxf-import',
    title: '真实文件选择 → 一次性确认（单位/范围/识别）→ 新建一份户型并切过去 → 切回内置',
    run: async (t) => {
      const before = await stateOf(t);
      await t.step('选择 DXF 文件');
      await t.setFiles('#fileDxf', t.fixtureDxf);
      await t.waitFor(`document.querySelector('#dxfModal').style.display==='flex'`, 25000, '确认弹窗出现');
      const info = await t.eval(`document.querySelector('#dxfInfo').textContent.replace(/\\s+/g,' ')`);
      t.assert('dxf-modal-info', /单位/.test(info) && /识别/.test(info), info.slice(0, 160));
      await t.shot('dxf-modal');
      await t.step('点「导入」');
      await t.click('#dxfOk');
      await t.waitFor(`docImported()===true`, 20000, 'DOC 已替换');
      const after = await stateOf(t);
      t.assert(
        'dxf-imported',
        after.imported === true,
        `imported=true · 墙 ${after.walls} 段 · 家具清空 ${after.items} 件`
      );
      await t.step('进编辑模式看导入结果');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      const drawn = await t.eval(
        `({wHit: document.querySelectorAll('.wHit').length, dHit: document.querySelectorAll('.dHit').length,
           pHit: document.querySelectorAll('.pHit').length, solids: effFixed().filter(f=>f._src==='u').length,
           win: effWalls().filter(w=>w.t==='g').length})`
      );
      t.assert(
        'dxf-2d-drawn',
        drawn.wHit > 0 && drawn.dHit > 0 && drawn.pHit > 0,
        `2D 可点实体：墙 ${drawn.wHit} · 门 ${drawn.dHit} · 柱/块 ${drawn.pHit}（导入实体 ${drawn.solids}）· 窗段 ${drawn.win}`
      );
      await t.shot('dxf-applied');
      await t.step('「重置内置」回到内置户型');
      await t.dialog('accept');
      await t.click('#wRestore');
      await t.waitFor(`docImported()===false`, 15000, '回到内置户型');
      t.assert('dxf-restore', (await stateOf(t)).imported === false, '已回到内置户型');
      const back = await t.eval(
        `({eff: effWalls().length, docW: DOC.walls.length, docN: DOC.windows.length, user: effWalls().filter(w=>w._src==='u').length, imported: docImported()})`
      );
      t.info('dxf-after-restore', JSON.stringify(back));
      t.assert(
        'dxf-restore-walls',
        back.docW === before.walls && back.docN > 0 && back.user === 0 && !back.imported,
        `墙 ${back.docW}（原 ${before.walls}）· 窗 ${back.docN} · 用户墙 ${back.user} · 投影合计 ${back.eff}`
      );
      await t.click('#wDone');
      t.info('dxf-dialogs', JSON.stringify(t.dialogs.map((d) => d.type)));
    },
  },

  {
    name: 'dxf-as-level',
    title:
      'DXF 导入为一层：先导入一份 DXF（新建户型）→ 再导入一次、确认框里选「往上加一层」→ 户型多一层、切过去、一层不动 → 楼层条 ⚙「移动这一层」真鼠标拖：整层平移 → Esc → Ctrl+Z 两下退回单层 → 删户型',
    run: async (t) => {
      /* S17b。两次都走真实文件选择；第二次在确认框里改「放到哪」（下拉框值用脚本设，走控件自己的 change 处理）。 */
      const blur = `(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`;
      await t.step('导入一份 DXF（新建户型）');
      await t.setFiles('#fileDxf', t.fixtureDxf);
      await t.waitFor(`document.querySelector('#dxfModal').style.display==='flex'`, 25000, '确认弹窗出现');
      await t.click('#dxfOk');
      await t.waitFor(`docImported()===true`, 20000, '新户型');
      const plan0 = await t.eval(`PLAN_ID`);
      const w1 = await t.eval(`DOC.walls.length`);

      await t.step('再导入一次，确认框里选「往上加一层」');
      await t.setFiles('#fileDxf', t.fixtureDxf);
      await t.waitFor(`document.querySelector('#dxfModal').style.display==='flex'`, 25000, '确认弹窗出现');
      const row = await t.eval(`getComputedStyle(document.querySelector('#dxfDestRow')).display!=='none'`);
      await t.eval(
        `(()=>{const s=document.querySelector('#dxfDest');s.value='above';s.dispatchEvent(new Event('change'));})()`
      );
      const btn = await t.eval(`document.querySelector('#dxfOk').textContent`);
      t.assert('vl-dest-row', row && btn === '导入为新的一层', `「放到哪」在=${row} · 按钮「${btn}」`);
      await t.shot('vl-dialog');
      await t.click('#dxfOk');
      await t.waitFor(`hasLevelsNow() && DOC.levels.length===2`, 20000, '多了一层');
      const st = await t.eval(
        `({plan:PLAN_ID, level:DOC.level, walls:DOC.walls.length, lv1:SCHEMA.Levels.levelContentOf(DOC,'lv1').walls.length, bar:document.querySelectorAll('#lvBtns button').length})`
      );
      t.assert(
        'vl-imported',
        st.plan === plan0 && st.level !== 'lv1' && st.walls === w1 && st.lv1 === w1 && st.bar === 2,
        `还是同一份户型=${st.plan === plan0} · 当前层 ${st.level} · 新层墙 ${st.walls} 段 · 一层墙 ${st.lv1} 段 · 楼层条 ${st.bar} 层`
      );

      await t.step('楼层条 ⚙ →「移动这一层」→ 真鼠标拖');
      await t.click('#lvMove'); // F3：楼层设置平铺在面包屑「楼层 ▾」的下拉里（驱动自动点开它）
      await t.waitFor(`!!lvMove`, 4000, '进入「移动这一层」');
      const g0 = await t.eval(`(()=>{const g=DOC.walls[0].geom;return {x:g.x1,y:g.y1};})()`);
      const c = await t.eval(
        `(()=>{const P=floorPts();let x=0,y=0;for(const q of P){x+=q[0];y+=q[1];}return {x:x/P.length,y:y/P.length, ppf:document.querySelector('#svg2d').getScreenCTM().a*S};})()`
      );
      const from = await t.planPoint(c.x, c.y);
      await t.drag(from, { x: from.x + 80, y: from.y + 30 }, { steps: 10 });
      const g1 = await t.eval(`(()=>{const g=DOC.walls[0].geom;return {x:g.x1,y:g.y1};})()`);
      const lv1Same = await t.eval(`JSON.stringify(SCHEMA.Levels.levelContentOf(DOC,'lv1').walls[0].geom)`);
      const moved = [(g1.x - g0.x) * c.ppf, (g1.y - g0.y) * c.ppf];
      t.assert(
        'vl-moved',
        Math.abs(moved[0] - 80) < 3 && Math.abs(moved[1] - 30) < 3,
        `整层拖了 (${moved.map((v) => v.toFixed(1))}) 屏幕像素（期望 80, 30）· 一层第一面墙 ${lv1Same.slice(0, 60)}`
      );
      await t.shot('vl-moved');
      await t.eval(blur);
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`!lvMove`, 4000, '退出移动');

      await t.step('Ctrl+Z 两下：先退回移动，再退回导入');
      await t.key('z', 'KeyZ', 90, 2);
      const back1 = await t.eval(`(()=>{const g=DOC.walls[0].geom;return {x:g.x1,y:g.y1,lv:hasLevelsNow()};})()`);
      await t.key('z', 'KeyZ', 90, 2);
      await t.waitFor(`!hasLevelsNow()`, 5000, '回到单层');
      t.assert(
        'vl-undo',
        Math.abs(back1.x - g0.x) < 1e-6 && Math.abs(back1.y - g0.y) < 1e-6 && back1.lv,
        `第一下：墙回到 (${back1.x.toFixed(2)}, ${back1.y.toFixed(2)})（原 ${g0.x.toFixed(2)}, ${g0.y.toFixed(2)}）· 第二下：回到单层`
      );

      await t.step('清除：删掉这份户型（两步）');
      await ensureProTools(t);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完切回内置');
      t.assert('vl-cleaned', true, '回到内置户型');
    },
  },

  {
    name: 'doc-export-import',
    title: '导出户型 JSON → 再导入回来（真实下载 + 真实文件选择）',
    run: async (t) => {
      await t.step('展开「文件 ▾」');
      // 导入/导出是渐进披露的第二层（R9 §4）：不展开就点不到
      await t.click('#btnMore');
      await t.waitFor(`proToolsOpen===true`, 5000, 'pro 工具层展开');
      await t.step('点「导出户型」');
      await t.click('#btnExportDoc');
      let downloaded = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 20000) {
        const { readdirSync, existsSync } = await import('node:fs');
        if (existsSync(t.downloads)) {
          const f = readdirSync(t.downloads).find((n) => n.endsWith('.json'));
          if (f) {
            downloaded = t.downloads + '/' + f;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      t.assert('doc-download', !!downloaded, downloaded || '20s 内没有 .json 下载文件');
      if (!downloaded) return;
      const { readFileSync } = await import('node:fs');
      const doc = JSON.parse(readFileSync(downloaded, 'utf8'));
      t.assert(
        'doc-json-shape',
        !!doc.name && Array.isArray(doc.walls) && doc.walls.length > 0,
        `name=${doc.name} · walls=${doc.walls.length} · doors=${(doc.doors || []).length}`
      );
      await t.shot('doc-exported');
      await t.step('把导出的 JSON 再导入');
      await t.setFiles('#fileDoc', [downloaded]);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 20000, '确认弹窗');
      const info = await t.eval(`document.querySelector('#docInfo').textContent.replace(/\\s+/g,' ').slice(0,160)`);
      t.assert('doc-modal-info', info.length > 10, info);
      await t.click('#docOk');
      await t.waitFor(`docImported()===true`, 20000, 'DOC 已替换');
      t.assert('doc-reimported', (await stateOf(t)).imported === true, '导入成功（同一份户型往返）');
      await t.shot('doc-reimported');
      await t.step('回到内置户型');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.dialog('accept');
      await t.click('#wRestore');
      await t.waitFor(`docImported()===false`, 15000, '复位');
      t.assert('doc-restore', (await stateOf(t)).imported === false, '已复位');
      await t.click('#wDone');
    },
  },

  {
    name: 'multi-plan',
    title: '多户型：新建空白 → 切回内置（编辑还在）→ 重命名 → 两步删除',
    run: async (t) => {
      const before = await stateOf(t);
      const c = await planCenter(t);
      await t.step('左上角面包屑「户型 ▾」打开户型列表（F3：户型管理从「工具」第二层搬到面包屑）');
      const selRect = await t.rectOf('#crumbPlan').catch(() => null);
      await t.click('#crumbPlan');
      const listN = await t.eval(`document.querySelectorAll('#planList .mi').length`);
      t.assert(
        'plan-select-visible',
        !!selRect && selRect.w >= 60 && selRect.h >= 18 && listN >= 1,
        (selRect ? Math.round(selRect.w) + '×' + Math.round(selRect.h) + 'px' : '不在视口') + ' · 列表 ' + listN + ' 项'
      );
      const opts0 = await t.eval(`[...document.querySelectorAll('#planSel option')].map(o=>o.textContent.trim())`);
      t.assert('plan-select-listed', Array.isArray(opts0) && opts0.length >= 1, opts0.join(' / '));
      const fit = await t.eval(
        `(()=>{const p=document.querySelector('#planMenu'); return {sw:p.scrollWidth, cw:p.clientWidth};})()`
      );
      t.assert('plan-row-fits', fit.sw <= fit.cw + 1, 'planMenu scrollWidth=' + fit.sw + ' clientWidth=' + fit.cw);
      t.assert(
        'plan-delete-locked-on-builtin',
        await t.eval(`document.querySelector('#btnPlanDel').disabled===true`),
        '内置户型时删除按钮不可点'
      );

      await t.step('在内置户型里画一段墙（切回来必须还在）');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      await t.click(await t.planPoint(c.x - 3, c.y + 5));
      await t.click(await t.planPoint(c.x + 1, c.y + 5));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`DOC.walls.length>${before.walls}`, 8000, '墙数 +1');
      const builtinWalls = (await stateOf(t)).walls;
      t.assert('builtin-wall-added', builtinWalls === before.walls + 1, `墙段 ${before.walls} → ${builtinWalls}`);

      // E19 轮㉗：换户型时编辑层里的「选中」必须作废。以前只有切户型做了，
      // 「新建空白户型」漏了 → 新户型的工具条描述一份不存在的墙，按 Delete 会说「已删除」。
      await t.step('先选中刚才那段墙（工具条现在描述它）');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const mid27 = await t.planPoint(c.x - 1, c.y + 5);
      await t.click({ x: mid27.x, y: mid27.y });
      const sel27 = await t.eval(`({sel:wallEdit.sel, msg:(document.querySelector('#wMsg')||{}).textContent})`);
      t.assert(
        'edit27-wall-selected-before',
        !!sel27.sel && sel27.sel.kind === 'w' && /长 /.test(sel27.msg || ''),
        'sel=' + JSON.stringify(sel27.sel) + ' · 提示=' + JSON.stringify(sel27.msg)
      );

      await t.step('新建一份空白户型');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      const new27 = await t.eval(
        `({sel:wallEdit.sel, pts:wallEdit.drawPts.length, walls:effWalls().length,
           msg:(document.querySelector('#wMsg')||{}).textContent})`
      );
      t.assert(
        'edit27-plan-new-drops-selection',
        new27.sel === null && new27.pts === 0 && /悬停会亮出墙体/.test(new27.msg || ''),
        'sel=' + JSON.stringify(new27.sel) + ' drawPts=' + new27.pts + ' · 提示=' + JSON.stringify(new27.msg)
      );
      await t.key('Delete', 'Delete', 46);
      const del27 = await t.eval(`({msg:(document.querySelector('#wMsg')||{}).textContent, walls:effWalls().length})`);
      t.assert(
        'edit27-delete-does-not-claim-a-deletion',
        del27.walls === 0 && !/已删除/.test(del27.msg || ''),
        '新户型里本来没这段墙：提示=' + JSON.stringify(del27.msg) + ' · 墙数=' + del27.walls
      );
      await t.shot('edit27-plan-new');
      const blank = await t.eval(
        `({id:PLAN_ID, walls:effWalls().length, items:state.items.length, fp:floorPts().length, plans:PLAN_REG.plans.length})`
      );
      t.assert(
        'blank-plan-empty',
        blank.walls === 0 && blank.items === 0,
        `walls=${blank.walls} items=${blank.items}（内置布局/家具不能带过去）`
      );
      t.assert('blank-plan-registry', blank.plans >= 2, '注册表 ' + blank.plans + ' 份户型');
      await t.shot('blank-plan');

      await t.step('切回内置户型：刚才那段墙还在');
      const builtinId = await t.eval(`BUILTIN_PLAN_ID`); // 这是页面里的名字，Node 侧要先取回来
      await pickPlan(t, builtinId);
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '切回内置');
      const back = await stateOf(t);
      t.assert(
        'switch-keeps-builtin-edit',
        back.walls === builtinWalls,
        `内置户型墙段 ${back.walls}（期望 ${builtinWalls}；切户型把编辑弄丢就是 E26 要修的坑）`
      );

      // 重命名 / 删除都作用于「当前户型」，所以先切回那份空白户型。
      // （在内置户型上试删除会被拒 —— 那是故意的，前面已单独断言。）
      await t.step('切回那份空白户型，重命名它');
      await pickPlan(t, blank.id);
      await t.waitFor(`PLAN_ID===${JSON.stringify(blank.id)}`, 8000, '切回空白户型');
      await ensureProTools(t);
      await t.type('#planName', '测试户型 E2E');
      await t.click('#btnPlanRename');
      const names = await t.eval(`[...document.querySelectorAll('#planSel option')].map(o=>o.textContent.trim())`);
      t.assert(
        'plan-renamed',
        names.some((n) => /测试户型 E2E/.test(n)),
        names.join(' / ')
      );
      t.assert(
        'plan-rename-does-not-touch-builtin',
        names.some((n) => /（(示例|自带)/.test(n) && !/测试户型 E2E/.test(n)),
        '示例户型的名字没被改'
      );

      await t.step('两步删除：第一下只确认');
      const delRect = await t.rectOf('#btnPlanDel').catch(() => null);
      t.assert(
        'plan-delete-enabled',
        !!delRect && delRect.w >= 40,
        delRect ? Math.round(delRect.w) + '×' + Math.round(delRect.h) + 'px' : '不可见'
      );
      await t.click('#btnPlanDel');
      const armed = await t.eval(
        `({arm:document.querySelector('#btnPlanDel').classList.contains('arm'), plans:PLAN_REG.plans.length, id:PLAN_ID})`
      );
      t.assert('plan-delete-armed', armed.arm === true && armed.plans >= 2, '第一下只亮确认态：plans=' + armed.plans);
      await t.shot('plan-delete-armed');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删完自动切回内置');
      const gone = await t.eval(
        `({plans:PLAN_REG.plans.length, has:PLAN_REG.plans.some(p=>p.name.indexOf('测试户型 E2E')>=0)})`
      );
      t.assert('plan-deleted', gone.has === false, '注册表 ' + gone.plans + ' 份，被删的那份已不在');
      const after = await stateOf(t);
      t.assert(
        'delete-keeps-builtin-edit',
        after.walls === builtinWalls && after.imported === false,
        `删掉另一份户型不能动内置户型：walls=${after.walls} imported=${after.imported}`
      );

      await t.step('删掉内置户型里那段测试墙');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.waitFor(`wallEdit.tool==='select'`, 5000, 'tool=select');
      const last = await t.eval(
        `(()=>{const a=DOC.walls.filter(w=>w.src==='user'); if(!a.length) return null; const s=a[a.length-1];
          return {id:s.id,x:(s.geom.x1+s.geom.x2)/2,y:(s.geom.y1+s.geom.y2)/2};})()`
      );
      if (last) {
        const mid = await t.planPoint(last.x, last.y);
        await t.click({ x: mid.x, y: mid.y });
        await t.waitFor(`wallEdit.sel && wallEdit.sel.id===${JSON.stringify(last.id)}`, 6000, '选中测试墙');
        await t.click('#wDelete');
        await t.waitFor(`DOC.walls.length===${before.walls}`, 8000, '墙数复位');
        t.assert('builtin-wall-cleaned', (await stateOf(t)).walls === before.walls, `回到 ${before.walls} 段`);
      } else {
        t.assert('builtin-wall-cleaned', false, '找不到那段测试墙');
      }
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 5000, '退出编辑');
    },
  },
  {
    name: 's28b-archive',
    title: 'S28b 存档：CA$ 与汇率真实刷新后还在 · 坏备份（XSS 名字 / null / 坏 faces）走真实文件选择器 · 复制这份户型',
    run: async (t) => {
      const { writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      await t.step('切到 CA$、汇率改成 1.45（S28-26）');
      await t.click('#curCAD');
      await t.waitFor(`curNow()==='cad'`, 5000, 'curNow=cad');
      await t.type('#fxRate', '1.45');
      await t.waitFor(`fxRate()===1.45`, 5000, '汇率 1.45');
      await t.step('真实刷新');
      await t.reload();
      const m = await t.eval(
        `({cur:curNow(), fx:fxRate(), on:document.querySelector('#curCAD').classList.contains('on'), fxIn:document.querySelector('#fxRate').value, ph:document.querySelector('#cfPrice').placeholder})`
      );
      t.assert(
        's28b-money-after-reload',
        m.cur === 'cad' && m.fx === 1.45 && m.on && m.fxIn === '1.45' && /CA\$/.test(m.ph),
        JSON.stringify(m)
      );

      await t.step(
        '拿当前户型做一份坏备份：自定义目录里有 null、名字带 <img onerror>、房间的 faces 是字符串、五金色认不出（S28-25）'
      );
      const bk = JSON.parse(await t.eval(`exportBackupJSON()`));
      const xss = '<img src=x onerror="window.__xss=1">';
      bk.furniture.customCat = [
        null,
        { id: 'custom_e2e_x', cat: '自定义', name: xss, w: 60, d: 40, h: 50, color: '#123456', kind: 'box', price: 0 },
      ];
      bk.furniture.items = (bk.furniture.items || []).concat([{ uid: 9001, ref: 'custom_e2e_x', x: 1, y: 1, rot: 0 }]);
      if (Array.isArray(bk.doc.rooms) && bk.doc.rooms[0]) {
        bk.doc.rooms[0].faces = 'x';
        bk.doc.rooms[0].hw = 'zzz';
      }
      const f = tmpdir() + '/miniden-s28b-bad-backup-' + Date.now() + '.json';
      writeFileSync(f, JSON.stringify(bk));
      const pid0 = await t.eval(`PLAN_ID`);
      await t.setFiles('#fileDoc', [f]);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 20000, '确认框');
      const info = await t.eval(`document.querySelector('#docInfo').textContent.replace(/\\s+/g,' ')`);
      t.assert('s28b-restore-confirm-says-ignored', /处设置认不出，已忽略/.test(info), info.slice(0, 200));
      await t.shot('s28b-bad-backup-confirm');
      await t.click('#docOk');
      await t.waitFor(`PLAN_ID!==${JSON.stringify(pid0)}`, 20000, '恢复成一份新户型');
      const r1 = await t.eval(
        `({xss:window.__xss, card:[...document.querySelectorAll('#catList .catCard .nm2')].some(n=>n.textContent===${JSON.stringify(xss)}),
           nul:state.customCat.some(c=>!c), faces:DOC.rooms[0] ? DOC.rooms[0].faces===undefined : true, hw:DOC.rooms[0] ? DOC.rooms[0].hw===undefined : true})`
      );
      t.assert(
        's28b-restore-no-xss',
        r1.xss === undefined && r1.card && !r1.nul && r1.faces && r1.hw,
        JSON.stringify(r1)
      );
      await t.step('真实刷新：存进去的名字不会再执行，这份户型照常打开');
      await t.reload();
      const r2 = await t.eval(
        `({xss:window.__xss, cards:document.querySelectorAll('.catCard').length, card:[...document.querySelectorAll('#catList .catCard .nm2')].some(n=>n.textContent===${JSON.stringify(xss)})})`
      );
      t.assert('s28b-reload-no-xss', r2.xss === undefined && r2.cards > 0 && r2.card, JSON.stringify(r2));
      await t.shot('s28b-after-reload');

      await t.step('户型 ▾ → 复制这份户型（S28-34）');
      const n0 = await t.eval(
        `({id:PLAN_ID, plans:PLAN_REG.plans.length, items:state.items.length, walls:DOC.walls.length})`
      );
      await t.click('#crumbPlan');
      await t.click('#btnPlanDup');
      await t.waitFor(`PLAN_ID!==${JSON.stringify(n0.id)}`, 15000, '切到副本');
      const cp = await t.eval(
        `({id:PLAN_ID, plans:PLAN_REG.plans.length, items:state.items.length, walls:DOC.walls.length, name:PLANS.planById(PLAN_REG, PLAN_ID).name,
           keys: !!STORE.get(PLANS.docKeyFor(PLAN_ID)) && !!STORE.get(PLANS.itemsKeyFor(PLAN_ID))})`
      );
      t.assert(
        's28b-dup-plan',
        cp.plans === n0.plans + 1 && cp.items === n0.items && cp.walls === n0.walls && cp.keys && / 副本/.test(cp.name),
        JSON.stringify(cp)
      );
      await t.shot('s28b-dup-plan');
      await t.step('收尾：币种切回 US$ / 1.38');
      await t.click('#curUSD');
      await t.type('#fxRate', '1.38');
      await t.waitFor(`curNow()==='usd' && fxRate()===1.38`, 5000, '回到 US$');
    },
  },
  {
    name: 's28b-two-tabs',
    title:
      'S28-04 同一份户型开两个标签页（同一个 profile、真实点击 + 真实刷新）：旧页最后写也不盖掉新页 · 过期提示 · 过期页不许改名 · 提示条不挡「户型 ▾」',
    run: async (t) => {
      const st = `({items:state.items.length, stale:planStale, save:document.querySelector('#saveState .t').textContent,
        bar:(()=>{const b=document.getElementById('staleBar'); return b && getComputedStyle(b).display!=='none' ? b.querySelector('.st1').textContent : '';})(),
        name:(PLANS.planById(PLAN_REG, PLAN_ID)||{}).name, pid:PLAN_ID})`;
      await t.step('旧页（A）先摆一件');
      await t.click('.catCard');
      await t.waitFor(`state.items.length===1`, 8000, 'A 摆了一件');
      await t.step('同一个 profile 再开一个标签页（B，新页）');
      const B = await t.openTab();
      try {
        const b0 = await B.eval(st);
        t.assert('s28b-tabs-b-sees-a', b0.items === 1 && !b0.stale, JSON.stringify(b0));
        await t.step('B：真实点击摆两件');
        await B.click('.catCard');
        await B.waitFor(`state.items.length===2`, 8000, 'B 摆了第二件');
        await B.click('.catCard');
        await B.waitFor(`state.items.length===3`, 8000, 'B 摆了第三件');
        const b1 = await B.eval(st);
        await t.step('切回 A：B 一写，A 立刻进入过期提示');
        await t.front();
        await t.waitFor(`planStale`, 8000, 'A 过期');
        const a1 = await t.eval(st);
        t.assert(
          's28b-tabs-a-stale-bar',
          /在另一个标签页里改过/.test(a1.bar) && /另一页改过/.test(a1.save) && /已(自动)?保存/.test(b1.save),
          'A：' + a1.bar + ' / ' + a1.save + ' · B：' + b1.save
        );
        await t.step('A（旧页）最后写：再摆一件、打开「户型 ▾」');
        await t.click('.catCard');
        await t.waitFor(`state.items.length===2`, 8000, 'A 内存里多了一件');
        await t.click('#crumbPlan');
        await t.waitFor(`getComputedStyle(document.querySelector('#planMenu')).display!=='none'`, 5000, '户型 ▾ 打开');
        const cover = await t.eval(
          `(()=>{const r=document.querySelector('#planList .mi'); if(!r) return 'no-row'; const b=r.getBoundingClientRect();
            const h=document.elementFromPoint(b.x+b.width/2, b.y+b.height/2); return h && r.contains(h) ? 'ok' : ('covered by '+(h && (h.id||h.className)));})()`
        );
        t.assert('s28b-tabs-stale-bar-not-over-menu', cover === 'ok', cover);
        await t.shot('s28b-tabs-a-stale-menu');
        await t.step('A：在户型 ▾ 里改名 → 拒绝（先重新载入）');
        await t.type('#planName', '旧页改的名字');
        await t.click('#btnPlanRename');
        await t.waitFor(`/重新载入/.test(document.querySelector('#toast').textContent)`, 5000, '改名被拒的提示');
        const a2 = await t.eval(st);
        t.assert(
          's28b-tabs-a-no-rename',
          a2.name !== '旧页改的名字' && !(/已(自动)?保存/.test(a2.save) && /已(自动)?保存/.test(b1.save)),
          JSON.stringify(a2)
        );
        await t.key('Escape', 'Escape', 27);
        /* 复核第 2 轮 N2 / N4：以前只看了「户型 ▾」第一行 —— 方案 ▾、楼层 ▾ 和装修 / 改户型模式下的面包屑都被提示条盖住过 */
        await t.step('A（过期）：方案 ▾、楼层 ▾，装修 / 改户型模式下的面包屑和「量尺寸」都点得到');
        const hitJs = (sels) =>
          `(()=>{const bad=[]; for(const s of ${JSON.stringify(sels)}) for(const el of document.querySelectorAll(s)){
            const r=el.getBoundingClientRect(); if(!r.width||!r.height) continue;
            const h=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
            if(!h||!(h===el||el.contains(h))) bad.push(s+'→'+(h&&(h.id||h.className))); } return bad.join('、')||'ok';})()`;
        await t.click('#layBtn');
        await t.waitFor(`getComputedStyle(document.querySelector('#layPanel')).display!=='none'`, 5000, '方案 ▾ 打开');
        const cLay = await t.eval(hitJs(['#layList > *', '#layName', '#layDup', '#layNew']));
        await t.key('Escape', 'Escape', 27);
        await t.click('#crumbLevel');
        await t.waitFor(`getComputedStyle(document.querySelector('#lvDrop')).display!=='none'`, 5000, '楼层 ▾ 打开');
        const cLv = await t.eval(hitJs(['#lvBtns button', '#lvAddUp', '#lvMore']));
        await t.key('Escape', 'Escape', 27);
        const crumbs = ['#crumbPlan', '#crumbLevel', '#layBtn', '#btnMeas'];
        await t.click('#modeDeco');
        await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
        const cDeco = await t.eval(hitJs(crumbs));
        await t.shot('s28b-tabs-a-stale-deco');
        await t.click('#btnWallEdit');
        await t.waitFor(`wallEdit.on && wallEdit.area==='build'`, 5000, '进改户型');
        const cBuild = await t.eval(hitJs(crumbs));
        await t.click('#modeFurn');
        await t.waitFor(`!wallEdit.on`, 5000, '回到摆家具');
        t.assert(
          's28b-tabs-stale-bar-not-over-crumbs',
          [cLay, cLv, cDeco, cBuild].every((x) => x === 'ok'),
          '方案 ▾ ' + cLay + ' · 楼层 ▾ ' + cLv + ' · 装修 ' + cDeco + ' · 改户型 ' + cBuild
        );
        await t.step('真实刷新两页：都是 B 存下的 3 件、名字没被改');
        await B.front();
        await B.reload();
        const b2 = await B.eval(st);
        await t.front();
        await t.reload();
        const a3 = await t.eval(st);
        t.assert(
          's28b-tabs-new-tab-kept',
          b2.items === 3 && a3.items === 3 && !a3.stale && b2.name === b0.name && a3.name === b0.name,
          'B ' + JSON.stringify(b2) + ' · A ' + JSON.stringify(a3)
        );
      } finally {
        await B.close();
      }
    },
  },
  {
    name: 's28b-two-tabs-undo',
    title:
      'S28b 复核第 3 轮 R3-01：A 新建户型、B 在里面写过 → A（过期）撤销新建：那份留在列表里、B 的改动刷新后还在；B 只看不写 → A 撤销：那份连存档一起清掉、B 立刻「已删除」、A 重做能建回来',
    run: async (t) => {
      const st = `({pid:PLAN_ID, stale:planStale, gone:planGone, items:state.items.length,
        reg:JSON.parse(localStorage.getItem(PLANS.PLANS_KEY)).plans.map(p=>p.id),
        bar:(()=>{const b=document.getElementById('staleBar'); return b && getComputedStyle(b).display!=='none' ? b.querySelector('.st1').textContent : '';})()})`;
      const newPlan = async () => {
        await t.click('#crumbPlan');
        await t.waitFor(`getComputedStyle(document.querySelector('#planMenu')).display!=='none'`, 5000, '户型 ▾ 打开');
        const p0 = await t.eval('PLAN_ID');
        await t.click('#btnPlanNew');
        await t.waitFor(`PLAN_ID!==${JSON.stringify(p0)}`, 8000, '新建空白户型');
        return t.eval('PLAN_ID');
      };
      await t.step('A：户型 ▾ → 新建空白户型 X');
      const X = await newPlan();
      const B = await t.openTab();
      try {
        await B.ready();
        await t.step('B（同一个 profile）打开的就是 X：真点摆一件');
        await B.front();
        await B.waitFor(`PLAN_ID===${JSON.stringify(X)}`, 5000, 'B 在 X 上');
        await B.click('.catCard');
        await B.waitFor(`state.items.length===1`, 8000, 'B 摆了一件');
        await t.front();
        await t.waitFor(`planStale`, 8000, 'A 过期');
        await t.step('A（过期）：真点撤销 → 回到原户型，X 留在列表里');
        await t.click('#btnUndo');
        await t.waitFor(`PLAN_ID!==${JSON.stringify(X)}`, 5000, 'A 撤回原户型');
        const a1 = await t.eval(st);
        await B.front();
        const b1 = await B.eval(st);
        await B.reload();
        await B.eval(`PLAN_ID!==${JSON.stringify(X)} && switchPlan(${JSON.stringify(X)})`);
        await B.waitFor(`PLAN_ID===${JSON.stringify(X)}`, 5000, 'B 切回 X');
        const b2 = await B.eval(st);
        t.assert(
          's28b-undo-keeps-other-tab-plan',
          a1.reg.includes(X) && !b1.gone && b2.items === 1 && b2.reg.includes(X),
          'A ' + JSON.stringify(a1) + ' · B 撤销后 ' + JSON.stringify(b1) + ' · B 刷新后 ' + JSON.stringify(b2)
        );
        await t.step('A：再新建 Y；B 切到 Y 只看不写');
        await t.front();
        await t.reload();
        const Y = await newPlan();
        await B.front();
        await B.eval(`switchPlan(${JSON.stringify(Y)})`);
        await B.waitFor(`PLAN_ID===${JSON.stringify(Y)} && !planStale`, 5000, 'B 在 Y 上');
        await t.front();
        await t.step('A：真点撤销 → Y 从列表里去掉、三个存档键清掉；B 立刻「已在另一个标签页里删除」');
        await t.click('#btnUndo');
        await t.waitFor(`PLAN_ID!==${JSON.stringify(Y)}`, 5000, 'A 撤回原户型');
        const a2 = await t.eval(st);
        const keys = await t.eval(
          `['planner_doc_v1:','planner_v1:','planner_rev_v1:'].filter(k=>localStorage.getItem(k+${JSON.stringify(Y)})!==null)`
        );
        await B.front();
        await B.waitFor(`planGone`, 5000, 'B 进入「已删除」');
        const b3 = await B.eval(st);
        await t.front();
        await t.step('A：真点重做 → Y 建回来、不过期');
        await t.click('#btnRedo');
        await t.waitFor(`PLAN_ID===${JSON.stringify(Y)}`, 5000, 'A 重做回 Y');
        const a3 = await t.eval(st);
        t.assert(
          's28b-undo-new-purges-and-redo',
          !a2.reg.includes(Y) && !keys.length && /删除/.test(b3.bar) && !a3.stale && a3.reg.includes(Y),
          'A 撤销后 ' +
            JSON.stringify(a2) +
            ' · 留下的键 ' +
            (keys.join('、') || '无') +
            ' · B ' +
            JSON.stringify(b3) +
            ' · A 重做后 ' +
            JSON.stringify(a3)
        );
      } finally {
        await B.close();
      }
    },
  },
  {
    name: 's29a-idb-opening-window',
    title:
      'S29a 复核第 3 轮：页面刚载入、主存（IndexedDB）还在读的那几秒 —— 改户型不许盖掉只在主存里的存档、摆的家具并进来、读完后 Ctrl+Z / 撤销不许把回退文档写回去',
    run: async (t) => {
      /* 直接读 IndexedDB（openCursor：不经过下面被推迟的 get），看主存里真正存着什么 */
      const idbGet = (key) =>
        t.eval(`new Promise((res)=>{const r=indexedDB.open('miniden-planner');
          r.onsuccess=()=>{const db=r.result;try{const q=db.transaction('miniden_kv','readonly').objectStore('miniden_kv').openCursor(IDBKeyRange.only(${JSON.stringify(key)}));
            q.onsuccess=()=>{const c=q.result;res(c?c.value:null);db.close();};q.onerror=()=>{res('ERR');db.close();};}catch(e){res('ERR '+e.message);db.close();}};
          r.onerror=()=>res('ERR');})`);
      const idbDoc = async (key) => {
        const v = await idbGet(key);
        try {
          return JSON.parse(v);
        } catch {
          return null;
        }
      };
      const DELAY = 6000;
      /* 审查方的探针：把这份户型存档的 IndexedDB get 推迟 DELAY ms 才回调（真实 I/O 慢 / 存档很大时的那段窗口，放大到够真实操作） */
      const delaySrc = `(()=>{const g0=IDBObjectStore.prototype.get;
        IDBObjectStore.prototype.get=function(k){const real=g0.apply(this,arguments);
          if(!/^planner_(doc_)?v1:/.test(String(k))) return real;
          window.__r3Delayed=(window.__r3Delayed||0)+1;
          const fake={result:undefined,error:null,onsuccess:null,onerror:null};
          real.onsuccess=()=>setTimeout(()=>{window.__r3Released=true;fake.result=real.result;if(fake.onsuccess)fake.onsuccess({target:fake});},${DELAY});
          real.onerror=()=>setTimeout(()=>{window.__r3Released=true;if(fake.onerror)fake.onerror({target:fake});},${DELAY});
          return fake;};})()`;
      const reloadIntoWindow = async () => {
        await t.cdp('Page.reload', { ignoreCache: true });
        await t.waitFor(
          `window.MINIDEN_STORE && typeof state!=='undefined' && typeof DOC!=='undefined' && !!document.querySelector('#svg2d') && (window.__r3Delayed||0)>0`,
          DELAY,
          '页面载入、存档的主存读已发出'
        );
      };
      const settle = () =>
        t.waitFor(
          `window.__r3Released && typeof planArchiveUnknown!=='undefined' && !planArchiveUnknown.has(DOC_KEY) && !planArchiveUnknown.has(ITEMS_KEY)`,
          DELAY + 15000,
          '主存读完、写闸门解除'
        );

      await t.step('内置户型：northRotation=17、摆一件家具，写进主存后删掉 localStorage 镜像（存档只在主存里）');
      if (await t.eval(`PLAN_ID!==BUILTIN_PLAN_ID`)) await pickPlan(t, await t.eval(`BUILTIN_PLAN_ID`));
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '内置户型');
      /* 载入时本身就有一个「还在读」的窗口（源文件入口较慢时能有几百毫秒）：等它关上再布置，否则布置的写被挡住、读完才补写 */
      await t.waitFor(`planArchiveUnknown.size===0`, 15000, '载入时的主存读完');
      const keys = await t.eval(`({doc:DOC_KEY, items:ITEMS_KEY})`);
      await t.eval(
        `(async()=>{ pushUndo('e2e-r3-seed'); DOC.northRotation=17; geoChanged(); addItem('sap-aq-m'); await STORE.flush(); return true; })()`
      );
      for (let i = 0; i < 40; i++) {
        const d = await idbDoc(keys.doc);
        if (d && d.northRotation === 17) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      const seedDoc = await idbDoc(keys.doc);
      const seedItems = await idbDoc(keys.items);
      const n0 = seedItems && Array.isArray(seedItems.items) ? seedItems.items.length : -1;
      const dropMirrors = () =>
        t.eval(`(()=>{localStorage.removeItem(${JSON.stringify(keys.doc)});localStorage.removeItem(${JSON.stringify(keys.items)});
          localStorage.removeItem('planner_store_degraded');
          const a=JSON.parse(localStorage.getItem('planner_store_ls_ahead')||'[]');
          return {lsDoc:localStorage.getItem(${JSON.stringify(keys.doc)}), ahead:a.filter(k=>k===${JSON.stringify(keys.doc)}||k===${JSON.stringify(keys.items)}).length};})()`);
      const dm = await dropMirrors();
      t.assert(
        'r3-seed-only-in-idb',
        !!seedDoc && seedDoc.northRotation === 17 && n0 >= 1 && dm.lsDoc === null && dm.ahead === 0,
        `主存 nr=${seedDoc && seedDoc.northRotation} · 主存家具 ${n0} 件 · LS 镜像=${dm.lsDoc} · ahead 记着 ${dm.ahead} 个`
      );

      const { identifier } = await t.cdp('Page.addScriptToEvaluateOnNewDocument', { source: delaySrc });
      try {
        await t.step('刷新：主存读被推迟的窗口里，pushUndo + 改几何 + geoChanged');
        await reloadIntoWindow();
        const w1 =
          await t.eval(`(()=>{const r={gate:planArchiveUnknown.has(DOC_KEY), gateItems:planArchiveUnknown.has(ITEMS_KEY), opening:STORE.opening?STORE.opening():null,
            be:STORE.backend(), nr0:DOC.northRotation||0};
          pushUndo('e2e-r3-geo'); DOC.northRotation=5; geoChanged();
          r.nr1=DOC.northRotation; r.released=!!window.__r3Released; return r;})()`);
        t.assert(
          'r3-window-gate-set',
          w1.gate && w1.gateItems && !w1.released && w1.nr0 !== 17,
          `窗口期（主存读还没回来=${!w1.released}）：文档写闸门=${w1.gate} · 家具写闸门=${w1.gateItems} · 主存还在打开=${w1.opening} · backend()=${w1.be} · 页面上 nr=${w1.nr0}`
        );
        await settle();
        const a1 = await t.eval(
          `(async()=>{ await STORE.flush(); return {nr:DOC.northRotation||0, undo:undoRing.length, toast:(document.querySelector('#toast')||{}).textContent||''}; })()`
        );
        const d1 = await idbDoc(keys.doc);
        t.assert(
          'r3-window-geo-no-overwrite',
          a1.nr === 17 && !!d1 && d1.northRotation === 17,
          `读完：页面 nr=${a1.nr} · 主存 nr=${d1 && d1.northRotation} · 撤销环 ${a1.undo} 步`
        );
        t.assert(
          'r3-window-geo-told',
          a1.undo === 0 && /读完之前.*户型.*没有保存/.test(a1.toast),
          `撤销环 ${a1.undo} 步 · 提示「${a1.toast.slice(0, 120)}」`
        );
        await t.step('读完后真键盘 Ctrl+Z：不许把窗口期的回退文档写回去');
        await t.eval(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
        await t.key('z', 'KeyZ', 90, 2);
        await new Promise((r) => setTimeout(r, 300));
        const z1 = await t.eval(`(async()=>{ await STORE.flush(); return DOC.northRotation||0; })()`);
        const dz1 = await idbDoc(keys.doc);
        t.assert(
          'r3-window-geo-undo-safe',
          z1 === 17 && !!dz1 && dz1.northRotation === 17,
          `Ctrl+Z 后：页面 nr=${z1} · 主存 nr=${dz1 && dz1.northRotation}`
        );

        await t.step(
          '再刷新（镜像仍删掉）：窗口里 addItem 一件家具，读完后它并进存着的家具里；undoStep 不许把回退文档写回去'
        );
        await dropMirrors();
        await reloadIntoWindow();
        const w2 = await t.eval(`(()=>{ const r={gate:planArchiveUnknown.has(ITEMS_KEY), base:state.items.length};
          addItem('sap-aq-m'); const it=state.items[state.items.length-1]; r.x=it.x; r.y=it.y; r.released=!!window.__r3Released; return r; })()`);
        await settle();
        const a2 = await t.eval(`(async()=>{ await STORE.flush();
          const u=state.items.map(i=>i.uid); return {n:state.items.length, has:state.items.some(i=>i.ref==='sap-aq-m'&&i.x===${w2.x}&&i.y===${w2.y}),
            uniq:new Set(u).size===u.length, undo:undoRing.length, toast:(document.querySelector('#toast')||{}).textContent||''}; })()`);
        const i2 = await idbDoc(keys.items);
        const ni = i2 && Array.isArray(i2.items) ? i2.items.length : -1;
        t.assert(
          'r3-window-item-merged',
          !w2.released && w2.gate && a2.n === n0 + 1 && ni === n0 + 1 && a2.has && a2.uniq,
          `窗口期摆的（读还没回来=${!w2.released}，家具写闸门=${w2.gate}）：页面 ${w2.base}→${a2.n} 件 · 主存 ${ni} 件（存着 ${n0} + 1）· 新摆的在=${a2.has} · uid 不重=${a2.uniq} · 提示「${a2.toast.slice(0, 120)}」`
        );
        const u2 = await t.eval(
          `(async()=>{ undoStep(); await STORE.flush(); return {nr:DOC.northRotation||0, n:state.items.length}; })()`
        );
        const d2 = await idbDoc(keys.doc);
        t.assert(
          'r3-window-item-undo-safe',
          u2.nr === 17 && !!d2 && d2.northRotation === 17,
          `undoStep 后：页面 nr=${u2.nr} · 主存 nr=${d2 && d2.northRotation} · 家具 ${u2.n} 件`
        );

        /* S29b（S29a 遗留）：没有 LS 镜像的大档每次打开都走这个窗口 —— 窗口里什么都没做时，读完换上存着的那份就是「打开完成」，不弹 toast */
        await t.step('再刷新（镜像仍删掉）：窗口里什么都不做，读完后不弹「已从浏览器主存读回」');
        await dropMirrors();
        await reloadIntoWindow();
        const w3 = await t.eval(`(()=>{ window.__s29bToasts=[]; const t0=window.toast;
          window.toast=function(m){ window.__s29bToasts.push(String(m)); return t0.apply(this, arguments); };
          const el=document.querySelector('#toast'); if(el) el.textContent='';
          return {gate:planArchiveUnknown.has(DOC_KEY), released:!!window.__r3Released, nr:DOC.northRotation||0}; })()`);
        await settle();
        await new Promise((r) => setTimeout(r, 300));
        const a3 = await t.eval(
          `({nr:DOC.northRotation||0, toasts:window.__s29bToasts||[], el:(document.querySelector('#toast')||{}).textContent||''})`
        );
        t.assert(
          's29b-window-quiet-no-edit',
          !w3.released &&
            w3.gate &&
            w3.nr !== 17 &&
            a3.nr === 17 &&
            !a3.toasts.some((m) => /主存/.test(m)) &&
            !/主存/.test(a3.el),
          `窗口期（读还没回来=${!w3.released}，闸门=${w3.gate}，页面 nr=${w3.nr}）→ 读完 nr=${a3.nr} · toast ${a3.toasts.length} 条「${a3.toasts.join(' | ').slice(0, 120)}」`
        );
      } finally {
        await t.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
      }
      await t.step('收尾：去掉推迟脚本，真实刷新后存档照常读回');
      await t.reload();
      await t
        .waitFor(`(DOC.northRotation||0)===17 && planArchiveUnknown.size===0`, 10000, '读回 nr=17')
        .catch(() => {});
      const fin = await t.eval(`({nr:DOC.northRotation||0, gate:planArchiveUnknown.size})`);
      t.assert('r3-after-clean-reload', fin.nr === 17, `nr=${fin.nr} · 闸门 ${fin.gate}`);
    },
  },
  {
    name: 's28d-first-look',
    title:
      'S28d 第一印象：1280 / 1440 / 1920 首帧取景、标签字号、toast 与提示行、折行；真滚轮 / 真捏合 / ＋−适配 / 窄窗提示；键盘收起左栏后 Tab 回来；对话框 Esc 与焦点；de-DE / fr-CA 千分位',
    run: async (t) => {
      const legacy = await t.eval(`typeof hasUnderlayImg==='function' && hasUnderlayImg()`);
      const LEGACY_VB = '-33 -22 1232 1012';
      const frame2D = `(()=>{const s=document.querySelector('#svg2d'),fp=floorPts();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
        for(const p of fp){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);}
        const m=s.getScreenCTM(),A=new DOMPoint(x0*S,y0*S).matrixTransform(m),B=new DOMPoint(x1*S,y1*S).matrixTransform(m),r=s.getBoundingClientRect();
        const v=q=>{const e=document.querySelector(q);if(!e||getComputedStyle(e).display==='none'||!e.getClientRects().length)return null;return e.getBoundingClientRect();};
        const cr=v('#crumbs'),hr=v('#hint'),tr=v('#totals');const top=cr?cr.bottom:r.top,bot=Math.min(r.bottom,hr?hr.top:1e9,tr?tr.top:1e9);
        let nm=1e9,dm=1e9;for(const t of s.querySelectorAll('text.roomlabel')){nm=Math.min(nm,parseFloat(getComputedStyle(t).fontSize)*m.a);
          for(const d of t.querySelectorAll('tspan.dim'))dm=Math.min(dm,parseFloat(getComputedStyle(d).fontSize)*m.a);}
        return {vb:s.getAttribute('viewBox'),tight:Math.max((B.x-A.x)/r.width,(B.y-A.y)/(bot-top)),planTop:A.y,crumbsBot:cr?cr.bottom:null,nm,dm};})()`;
      const toastVsHint = `(()=>{toast('S28d：一句比较长的提示，看它会不会压住左下角的提示行和右下角的清单芯片',4000);
        const a=document.querySelector('#toast').getBoundingClientRect(),h=document.querySelector('#hint'),b=h.getBoundingClientRect();
        const X=(p,q)=>p.left<q.right&&q.left<p.right&&p.top<q.bottom&&q.top<p.bottom;
        const z=document.querySelector('#zoomCtl'),zr=z&&z.getClientRects().length?z.getBoundingClientRect():null;
        const hit=X(a,b)||(!!zr&&X(a,zr));
        return {hit,role:document.querySelector('#toast').getAttribute('role'),t:[a.left,a.top,a.right,a.bottom].map(Math.round),h:[b.left,b.top,b.right,b.bottom].map(Math.round),z:zr?[zr.left,zr.top,zr.right,zr.bottom].map(Math.round):null};})()`;
      const dollFrame = `(()=>{const c=three.cam;c.updateMatrixWorld(true);const fp=floorPts();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
        for(const p of fp){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);}
        const e=curElev(),top=e+(DOC.ceilingH||CEIL_H),out=[];
        for(const y of [e,top])for(const [x,z] of [[x0,y0],[x1,y0],[x1,y1],[x0,y1]]){const v=new THREE.Vector3(x,y,z).project(c);if(Math.abs(v.x)>1||Math.abs(v.y)>1)out.push((y===e?'地':'顶')+'('+v.x.toFixed(2)+','+v.y.toFixed(2)+')');}
        return {out,pos:c.position.toArray().map(v=>+v.toFixed(2))};})()`;
      for (const [W, H] of [
        [1280, 800],
        [1440, 900],
        [1920, 1080],
      ]) {
        await t.step(`${W}×${H}：首帧`);
        await t.viewport(W, H);
        await t.freshState();
        const f = await t.eval(frame2D);
        if (legacy) t.assert(`s28d-06-2d-first-${W}`, f.vb === LEGACY_VB, '带校准底图的内置户型：viewBox ' + f.vb);
        else
          t.assert(
            `s28d-06-2d-first-${W}`,
            f.tight >= 0.85 && f.planTop >= f.crumbsBot,
            `较紧的一维 ${(f.tight * 100).toFixed(1)}% · 户型上沿 ${Math.round(f.planTop)} / 面包屑下沿 ${Math.round(f.crumbsBot)}`
          );
        t.assert(
          `s28d-36-room-label-${W}`,
          f.nm >= 11 && f.dm >= 10,
          `房间名 ${f.nm.toFixed(1)}px · 尺寸 ${f.dm.toFixed(1)}px`
        );
        const hx =
          await t.eval(`(()=>{const a=document.querySelector('#hint .keysLink').getBoundingClientRect(),b=document.querySelector('#hint .hintX').getBoundingClientRect();
          return {a:Math.round(a.top),b:Math.round(b.top),h:Math.round(document.querySelector('#hint').getBoundingClientRect().height)};})()`);
        t.assert(
          `s28d-68-hint-x-${W}`,
          Math.abs(hx.a - hx.b) <= 2,
          `「? 快捷键」top ${hx.a} ·「×」top ${hx.b} · 提示行高 ${hx.h}`
        );
        const th = await t.eval(toastVsHint);
        t.assert(
          `s28d-66-toast-hint-2d-${W}`,
          !th.hit && th.role === 'status',
          `toast ${th.t} · hint ${th.h} · ＋−适配 ${th.z} · role=${th.role}`
        );
        await t.shot(`s28d-${W}-2d`);
        if (W === 1280) {
          await t.step('1280：目录前 40 张卡片的尺寸行');
          const wrap = await t.eval(`(()=>{document.querySelectorAll('.catGroup').forEach(g=>g.classList.add('open'));
            const cards=[...document.querySelectorAll('.catCard')].slice(0,40);let n=0;
            for(const c of cards){const s=c.querySelector('.sub span');if(!s)continue;const rg=document.createRange();rg.selectNodeContents(s);if(new Set([...rg.getClientRects()].map(r=>Math.round(r.top))).size>1)n++;}
            const sb=document.querySelector('#catList');const w=sb.offsetWidth-sb.clientWidth;buildCatalog();return {n,cards:cards.length,w};})()`);
          t.assert(
            's28d-08-card-size-wrap-1280',
            wrap.cards === 40 && wrap.n <= 2,
            `前 ${wrap.cards} 张里尺寸行折行的 ${wrap.n} 张 · 滚动条 ${wrap.w}px`
          );
          await t.step('1280：快捷键表的关闭');
          await t.key('?', 'Slash', 191, 8);
          await t.waitFor(`keysPanelOpen()`, 4000, '快捷键表打开');
          const kc =
            await t.eval(`(()=>{const v=e=>{if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;};
            return {close:v(document.querySelector('#keysClose')),x:v(document.querySelector('#keysX'))};})()`);
          t.assert('s28d-65-keys-close-1280', kc.close || kc.x, `「关闭」在可视区=${kc.close} · 标题行 ×=${kc.x}`);
          await t.key('Escape', 'Escape', 27);
          await t.waitFor(`!keysPanelOpen()`, 4000, 'Esc 关掉快捷键表');
          await t.step(
            '整屋配色第三排不被套用区挡住（视口 1280×800、真窗口 1280×800 的 713 高；第 2 轮 R2-01：1440×763、1536×777；第 3 轮 R3-01：1440×870 / 875 与它们真窗口的视口 783 / 788）'
          );
          await t.click('#modeDeco');
          await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
          await t.click('#schemeCard');
          await t.waitFor(`document.querySelectorAll('.schemeCard').length===6`, 5000, '整屋配色打开');
          for (const [vw, vh] of [
            [1280, 800],
            [1280, 713],
            [1440, 763],
            [1536, 777],
            [1440, 870],
            [1440, 875],
            [1440, 783],
            [1440, 788],
          ]) {
            await t.viewport(vw, vh);
            await t.eval(`(()=>{const b=document.querySelector('#mpBody'); if(b) b.scrollTop=0; return 1;})()`);
            const sc =
              await t.eval(`(()=>{const out=[];for(const c of document.querySelectorAll('.schemeCard')){for(const q of ['b','small']){const e=c.querySelector(q);const r=e.getBoundingClientRect();
              const h=document.elementFromPoint(r.left+Math.min(8,r.width/2),r.top+r.height/2);if(!h||!c.contains(h))out.push(c.querySelector('b').textContent+'·'+q+'→'+(h?(h.className||h.tagName):'无'));}
              const sh=document.querySelector('#mpBody .applySheet').getBoundingClientRect(),cb=c.getBoundingClientRect().bottom;if(cb>sh.top)out.push(c.querySelector('b').textContent+'·卡片下沿 '+cb.toFixed(1)+' > 套用区上沿 '+sh.top.toFixed(1));}return out;})()`);
            t.assert(
              vh === 800 ? 's28d-68-scheme-third-row-1280' : `s28d-68-scheme-third-row-${vw}x${vh}`,
              !sc.length,
              (sc.length ? '被挡：' + sc.join('；') : '6 张卡片的名字和描述都没被挡') + ` · 视口 ${vw}×${vh}`
            );
            await t.shot(vh === 800 ? 's28d-1280-scheme' : `s28d-${vw}x${vh}-scheme`);
          }
          await t.viewport(1280, 800);
          await t.key('Escape', 'Escape', 27);
          await t.click('#wDone');
          await t.waitFor(`!wallEdit.on`, 5000, '回摆家具');
        }
        if (W === 1920) {
          await t.step('1920：紧凑材质行的名字不在括号中间断行');
          await t.click('#modeDeco');
          await t.waitFor(`wallEdit.on && wallEdit.area==='deco'`, 5000, '进装修');
          await t.eval(`(()=>{const L=LABELS.find(l=>!l.small); pickRoomAt(L.p[0], L.p[1]+1); })()`);
          await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='room'`, 5000, '选中一个房间');
          const br =
            await t.eval(`(()=>{const bad=[],seen=[];for(const n of document.querySelectorAll('.mrow.c .nm')){if(!n.getClientRects().length)continue;const s=n.textContent;const i=s.indexOf('（'),j=s.indexOf('）');if(i<0||j<i)continue;
              seen.push(s);const tw=document.createTreeWalker(n,NodeFilter.SHOW_TEXT);const tns=[];while(tw.nextNode())tns.push(tw.currentNode);
              const a=tns.find(x=>x.textContent.includes('（')),b=tns.find(x=>x.textContent.includes('）'));if(!a||!b)continue;
              const rg=document.createRange();rg.setStart(a,a.textContent.indexOf('（'));rg.setEnd(b,b.textContent.indexOf('）')+1);
              const tops=new Set([...rg.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)));if(tops.size>1)bad.push(s);}return {bad,seen};})()`);
          t.assert(
            's28d-68-compact-paren-1920',
            br.seen.length > 0 && !br.bad.length,
            `带括号的名字 ${br.seen.length} 个 · 括号中间断行：${br.bad.join('、') || '无'}`
          );
          await t.shot('s28d-1920-deco');
          await t.click('#wDone');
          await t.waitFor(`!wallEdit.on`, 5000, '回摆家具');
        }
        await t.step(`${W}：3D 俯瞰首帧`);
        await t.click('#btnDoll');
        await t.waitFor(
          `state.view==='doll' && three && three.staticGroup && !geoDirty3D && document.getElementById('loading3d').style.display==='none'`,
          30000,
          '3D 建好'
        );
        const d = await t.eval(dollFrame);
        if (legacy)
          t.assert(
            `s28d-06-doll-first-${W}`,
            d.pos.join(',') === '28,42,50',
            '带校准底图的内置户型：' + d.pos.join(',')
          );
        else
          t.assert(
            `s28d-06-doll-first-${W}`,
            !d.out.length,
            d.out.length ? '出画：' + d.out.join(' ') : '地板四角 + 墙顶四角都在画布里'
          );
        const t3 = await t.eval(toastVsHint);
        t.assert(`s28d-66-toast-hint-3d-${W}`, !t3.hit, `toast ${t3.t} · hint ${t3.h}`);
        await t.shot(`s28d-${W}-doll`);
        await t.click('#btn2d');
        await t.waitFor(`state.view==='2d'`, 5000, '回 2D');
      }

      await t.step('1440：真滚轮（触控板一滑 / 纯横向 / 鼠标一格 / ctrl 捏合）');
      await t.viewport(1440, 900);
      await t.freshState();
      const C = await t.eval(
        `(()=>{const r=document.querySelector('#svg2d').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`
      );
      const vbw = () => t.eval(`+document.querySelector('#svg2d').getAttribute('viewBox').split(/[ ,]+/)[2]`);
      const fitNow = () => t.eval(`frameAll()`);
      await fitNow();
      let w0 = await vbw();
      for (let i = 0; i < 30; i++) await t.wheel(C.x, C.y, 0, 4);
      await new Promise((r) => setTimeout(r, 150));
      const kPad = (await vbw()) / w0;
      await fitNow();
      w0 = await vbw();
      for (let i = 0; i < 20; i++) await t.wheel(C.x, C.y, i % 2 ? -6 : 6, 0);
      await new Promise((r) => setTimeout(r, 150));
      const kX = (await vbw()) / w0;
      await fitNow();
      w0 = await vbw();
      await t.wheel(C.x, C.y, 0, 100);
      await new Promise((r) => setTimeout(r, 150));
      const kM = (await vbw()) / w0;
      await fitNow();
      w0 = await vbw();
      for (let i = 0; i < 10; i++) await t.wheel(C.x, C.y, 0, -2, 2);
      await new Promise((r) => setTimeout(r, 150));
      const kP = (await vbw()) / w0;
      t.assert(
        's28d-09-real-wheel-2d',
        kPad > 1 && kPad <= 1.5 && Math.abs(kX - 1) < 1e-6 && kM >= 1.1 && kM <= 1.2 && kP < 0.95,
        `30×Δy=4 ×${kPad.toFixed(3)} · 纯横向 ×${kX.toFixed(4)} · 一格 ×${kM.toFixed(3)} · ctrl 10×Δy=-2 ×${kP.toFixed(3)}`
      );

      await t.step('真捏合（两指 120px → 240px）');
      await fitNow();
      w0 = await vbw();
      await t.touch('touchStart', [
        { x: C.x - 60, y: C.y, id: 1 },
        { x: C.x + 60, y: C.y, id: 2 },
      ]);
      for (let s = 1; s <= 6; s++)
        await t.touch('touchMove', [
          { x: C.x - 60 - 10 * s, y: C.y, id: 1 },
          { x: C.x + 60 + 10 * s, y: C.y, id: 2 },
        ]);
      await t.touch('touchEnd', []);
      await new Promise((r) => setTimeout(r, 150));
      const kPin = (await vbw()) / w0;
      t.assert(
        's28d-79-real-pinch',
        Math.abs(kPin - 0.5) / 0.5 <= 0.05,
        `viewBox 宽 ×${kPin.toFixed(3)}（两指距离比 120/240 = 0.5）`
      );

      await t.step('＋ / − / 适配（真点）');
      if (!(await t.eval(`!!document.querySelector('#zoomIn')`))) {
        t.assert('s28d-79-zoom-buttons-real', false, '画布上没有 ＋ / − / 适配 按钮');
      } else {
        await fitNow();
        const fitVB = await t.eval(`document.querySelector('#svg2d').getAttribute('viewBox')`);
        w0 = await vbw();
        await t.click('#zoomIn');
        const kIn = (await vbw()) / w0;
        await t.click('#zoomOut');
        await t.click('#zoomOut');
        const kOut = (await vbw()) / w0;
        await t.click('#zoomFit');
        const vbFit = await t.eval(`document.querySelector('#svg2d').getAttribute('viewBox')`);
        t.assert(
          's28d-79-zoom-buttons-real',
          kIn < 0.95 && kOut > 1.05 && vbFit === fitVB,
          `＋ ×${kIn.toFixed(3)} · −− ×${kOut.toFixed(3)} · 适配 = F：${vbFit === fitVB}`
        );
      }
      await t.step('3D：真滚轮');
      await t.click('#btnDoll');
      await t.waitFor(
        `state.view==='doll' && three && three.staticGroup && !geoDirty3D && document.getElementById('loading3d').style.display==='none'`,
        30000,
        '3D 建好'
      );
      const C3 = await t.eval(
        `(()=>{const r=document.querySelector('#c3d').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`
      );
      const dist = () => t.eval(`three.cam.position.distanceTo(three.controls.target)`);
      const dd0 = await dist();
      for (let i = 0; i < 30; i++) await t.wheel(C3.x, C3.y, 0, 4);
      await new Promise((r) => setTimeout(r, 200));
      const kD = (await dist()) / dd0;
      await t.click('#btnFP');
      await t.waitFor(`state.view==='fp' && three.camMode==='fp'`, 10000, '进室内');
      const pos = () => t.eval(`three.cam.position.toArray()`);
      const q0 = await pos();
      for (let i = 0; i < 30; i++) await t.wheel(C3.x, C3.y, 0, -4);
      await new Promise((r) => setTimeout(r, 200));
      const q1 = await pos();
      const walked = Math.hypot(q1[0] - q0[0], q1[2] - q0[2]) * 0.3048;
      t.assert(
        's28d-09-real-wheel-3d',
        kD > 1 && kD <= 1.5 && walked > 0 && walked < 1,
        `俯瞰 30×Δy=4 距离 ×${kD.toFixed(3)} · 室内 30×Δy=-4 前进 ${walked.toFixed(2)}m`
      );
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 5000, '回 2D');

      await t.step('键盘收起左栏 → Tab 到展开竖条 → 回车展开');
      await t.eval(`document.querySelector('#catCollapse').focus()`);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`document.querySelector('#catalog').classList.contains('collapsed')`, 4000, '左栏收起');
      let reached = await t.eval(`document.activeElement && document.activeElement.id==='catTab'`);
      for (let i = 0; i < 80 && !reached; i++) {
        await t.key('Tab', 'Tab', 9);
        reached = await t.eval(`document.activeElement && document.activeElement.id==='catTab'`);
      }
      if (reached) await t.key('Enter', 'Enter', 13);
      const back = await t.eval(`!document.querySelector('#catalog').classList.contains('collapsed')`);
      t.assert('s28d-38-keyboard-expand', reached && back, `Tab 到展开竖条=${reached} · 回车展开=${back}`);
      if (!back) await t.eval(`setPanel('cat', false)`);

      await t.step('对话框：真 Esc 关闭、焦点回到打开它的按钮');
      await t.click('#btnHelp');
      await t.click('#miKeys');
      await t.waitFor(`keysPanelOpen()`, 4000, '快捷键表打开');
      const kIn2 = await t.eval(`document.querySelector('#keysModal').contains(document.activeElement)`);
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`!keysPanelOpen()`, 4000, 'Esc 关掉');
      const kBack = await t.eval(`document.activeElement && document.activeElement.id`);
      t.assert(
        's28d-39-keys-esc-focus',
        kIn2 && kBack === 'btnHelp',
        `打开时焦点在表里=${kIn2} · 关后焦点在 #${kBack}`
      );
      await t.click('#btnMore');
      await t.setFiles('#fileDxf', t.fixtureDxf);
      await t.waitFor(`document.querySelector('#dxfModal').style.display==='flex'`, 25000, 'DXF 确认框');
      const dIn = await t.eval(`document.querySelector('#dxfModal').contains(document.activeElement)`);
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`document.querySelector('#dxfModal').style.display==='none'`, 4000, 'Esc 关掉 DXF 确认框');
      const dBack = await t.eval(`document.activeElement && document.activeElement.id`);
      const still = await t.eval(`docImported()`);
      t.assert(
        's28d-39-dxf-esc-focus',
        dIn && dBack === 'btnMore' && !still,
        `打开时焦点在框里=${dIn} · 关后焦点在 #${dBack} · 没导入=${!still}`
      );

      await t.step('窄窗口（900px）：弹一次可关的提示，关掉后记住');
      await t.viewport(900, 700);
      await t.freshState();
      const n1 = await t.eval(
        `(()=>{const e=document.querySelector('#narrowTip');return !!e&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0;})()`
      );
      if (n1) await t.click('#narrowTipX');
      await t.reload();
      const n2 = await t.eval(
        `(()=>{const e=document.querySelector('#narrowTip');return !!e&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0;})()`
      );
      t.assert('s28d-79-narrow-tip', n1 && !n2, `900px 首次=${n1} · 关掉后刷新=${n2}`);
      await t.viewport(1440, 900);

      await t.step('de-DE / fr-CA：卡片、单价、小计、合计的千分位一致');
      for (const loc of ['de-DE', 'fr-CA']) {
        await t.cdp('Emulation.setLocaleOverride', { locale: loc });
        await t.freshState();
        const r =
          await t.eval(`(()=>{state.items=[];addItem('sap-aq-m');addItem('sap-aq-m');buildCatalog('SAPIENS Apple');updateTotals();updatePlacedList();
          const card=[...document.querySelectorAll('.catCard')].find(c=>/SAPIENS Apple/.test(c.textContent));
          const row=[...document.querySelectorAll('#plRows .plRow')].find(r=>/SAPIENS/.test(r.textContent));
          return {nf:new Intl.NumberFormat().format(1234), s:[card?card.querySelector('.sub b').textContent:'',row?row.textContent:'',document.querySelector('#totals').textContent,document.querySelector('#plSum').textContent].join(' ‖ ')};})()`);
        const nums = (r.s.match(/\d[\d.,\u00a0\u202f ]*\d/g) || []).filter((n) => n.replace(/\D/g, '').length >= 4);
        t.assert(
          `s28d-81-locale-${loc}`,
          nums.length >= 3 && nums.every((n) => /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)),
          `（浏览器区域 ${loc}：1234 → ${r.nf}）` + r.s.replace(/\s+/g, ' ').slice(0, 150)
        );
        await t.eval(
          `(()=>{state.items=[];save();buildCatalog('');updateTotals();updatePlacedList();drawFurniture();})()`
        );
      }
      await t.cdp('Emulation.setLocaleOverride', {});
    },
  },

  {
    name: 'demo-full',
    ciSkip: true,
    title:
      '完整演示：完全的零 → 画出两室一厅一卫 → 门 / 洁具 / 固定灯具 → 逐件摆家具 → 撤销 → 3D / 室内 / 光追 → 导出 → 真实刷新后还在',
    run: async (t) => {
      /* 演示流程（不是断言流程）。它不新增断言密度 —— 这条路径的每个环节已经分别被
         bench 第 13 节（174 条）和 E2E from-scratch 守着。它的价值是：整条产品路径
         一次性跑给人看，每个阶段留一张截图，并且每一步都有断言兜底（跑歪了当场红）。
         户型 = 演示用的两室一厅一卫（18×12 ft ≈ 5.5×3.7 m）：客厅 / 卧室 / 卫生间 / 门厅。
         坐标写死在流程里，但跑在自建空白户型上，与内置户型无关 ⇒ 两个入口都能跑。
         ciSkip：含真 GPU 光追一步，CI 的软件 GL 上只会拖慢，不会多抓东西。 */

      const WALLS = [
        ['w', 1, 1, 4, 1],
        ['g', 4, 1, 9, 1], // 客厅大窗带
        ['w', 9, 1, 11, 1],
        ['w', 11, 1, 15, 1],
        ['g', 15, 1, 18, 1], // 卧室窗
        ['w', 18, 1, 19, 1],
        ['w', 19, 1, 19, 5],
        ['g', 19, 5, 19, 9], // 卧室侧窗
        ['w', 19, 9, 19, 13],
        ['w', 19, 13, 10.4, 13],
        ['d', 10.4, 13, 8.0, 13], // 入户门洞 73cm
        ['w', 8.0, 13, 1, 13],
        ['w', 1, 13, 1, 1],
        ['w', 1, 9, 3.6, 9],
        ['d', 3.6, 9, 5.8, 9], // 卫生间门洞 67cm
        ['w', 5.8, 9, 8, 9],
        ['d', 8, 9, 10.4, 9], // 门厅↔客厅门洞 73cm
        ['w', 10.4, 9, 11, 9],
        ['w', 11, 1, 11, 6],
        ['d', 11, 6, 11, 8.4], // 卧室门洞 73cm
        ['w', 11, 8.4, 11, 13],
        ['w', 8, 9, 8, 13], // 卫生间 / 门厅隔墙
      ];
      const DOOR_MID = [
        [9.2, 13, '入户'],
        [4.7, 9, '卫生间'],
        [9.2, 9, '门厅↔客厅'],
        [11, 7.2, '卧室'],
      ];
      // 台柜 / 镜子点在内侧 0.35ft 处：贴墙吸附要求「点到墙心线距离 >0 且在半径内」，
      // 正点在墙心线上（d=0）反而不吸附。
      // 两者必须贴不同的墙：洁具工具「点到已有洁具 = 选中它」，
      // 同一个位置放第二件不会新增，而是把第一件选中（实测踩过）。
      const FX = [
        { type: 'counter', at: [7.0, 9.35] }, // 贴卫生间上墙（门洞右侧）
        { type: 'mirror', at: [7.65, 11.0] }, // 贴卫生间右墙（浴缸右侧的空墙）
        { type: 'toilet', at: [2.3, 9.7] },
        { type: 'tub', at: [4.5, 11.7] },
      ];
      const LIGHTS = [
        { ref: 'dl-6', kw: '筒灯', at: [3.5, 5.0] },
        { ref: 'dl-6', kw: '筒灯', at: [7.5, 5.0] },
        { ref: 'dl-6', kw: '筒灯', at: [5.5, 2.5] },
        { ref: 'dl-4', kw: '筒灯', at: [9.5, 11.5] },
        { ref: 'cl-flush-l', kw: '吸顶灯', at: [16.0, 10.8] },
        { ref: 'vanity-3', kw: '镜前灯', at: [7.0, 9.35] },
      ];
      const FURN = [
        { ref: 'morum', kw: 'morum', at: [5.5, 5.0] }, // 客厅地毯
        { ref: 'kivik3', kw: 'kivik', at: [5.0, 7.4] }, // 三人沙发
        { ref: 'listerby_ct', kw: 'listerby', at: [4.9, 4.7] }, // 茶几
        { ref: 'besta180', kw: 'besta', at: [10.3, 4.8], rot90: true }, // 电视柜（贴卧室隔墙）
        { ref: 'pinntorp', kw: 'pinntorp', at: [3.2, 2.3] }, // 餐桌
        { ref: 'vihals-chair-0', kw: 'vihals', at: [2.0, 2.3] },
        { ref: 'vihals-chair-1', kw: 'vihals', at: [4.4, 2.3] },
        { ref: 'malm_q', kw: 'malm', at: [16.0, 5.0] }, // 床
        { ref: 'nordli_ns', kw: 'nordli', at: [12.3, 2.2] }, // 床头柜
        { ref: 'hauga6', kw: 'hauga', at: [16.0, 12.2] }, // 六屉柜
        { ref: 'micke', kw: 'micke', at: [12.2, 10.4], rot90: true }, // 书桌（让开卧室门扇扫过的那块：S18 会标红）
        { ref: 'markus', kw: 'markus', at: [14.3, 10.0] }, // 办公椅（再往下会碰到六屉柜）
        { ref: 'stall', kw: 'stall', at: [8.28, 11.4], rot90: true }, // 鞋柜（门厅）
        { ref: 'raskog-3', kw: 'raskog', at: [10.4, 10.0] }, // 手推车
      ];
      const ROOMS = [
        ['客厅', 1, 1, 11, 9],
        ['卧室', 11, 1, 19, 13],
        ['卫生间', 1, 9, 8, 13],
        ['门厅', 8, 9, 11, 13],
      ];
      const counts = () =>
        t.eval(
          `({walls:DOC.walls.filter(e=>e.src==='user').length, win:DOC.windows.filter(e=>e.src==='user').length,` +
            `doors:DOC.doors.filter(e=>e.src==='user').length, fx:DOC.fixtures.filter(e=>e.src==='user').length,` +
            `items:state.items.length})`
        );
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

      /* ===== ① 完全的零：什么都没存过，界面里也什么都没有 ===== */
      await t.step('完全的零：清存档 + 刷新 → 首次引导卡 → 点「新建空白户型」');
      t.keepFirstRun = true;
      await t.freshState();
      t.assert('demo-zero-card', await t.firstRunVisible(), '干净 profile 首次打开出现引导卡');
      await t.shot('zero-card');
      const rows = await t.eval(
        `(()=>[...document.querySelectorAll('#firstRun .frRow')].map(p=>p.querySelector('b').textContent.trim()))()`
      );
      t.assert(
        'demo-zero-paths',
        Array.isArray(rows) && rows.length >= 3,
        `引导卡给出 ${rows.length} 条路：${rows.join(' / ')}`
      );
      await t.click('#frBlank');
      // F5 起不再自动进改户型：画布中间出空状态卡，点「画外墙」才进画墙（同 first-run）
      await t.waitFor(
        `PLAN_ID!==BUILTIN_PLAN_ID && getComputedStyle(document.querySelector('#emptyCard')).display!=='none'`,
        10000,
        '空白户型 + 空状态卡'
      );
      await t.click('#ecDraw');
      await t.waitFor(`wallEdit.on && wallEdit.tool==='wall'`, 6000, '点「画外墙」进入画墙');
      const z = await counts();
      t.assert(
        'demo-zero-state',
        z.walls === 0 && z.win === 0 && z.doors === 0 && z.fx === 0 && z.items === 0,
        `墙${z.walls} 窗${z.win} 门${z.doors} 洁具${z.fx} 家具${z.items}`
      );
      const hint = await t.rectOf('#wMsg').catch(() => null);
      t.assert(
        'demo-zero-hint',
        !!hint && hint.w >= 120 && hint.h >= 12,
        hint ? `编辑提示可见 ${Math.round(hint.w)}×${Math.round(hint.h)}px` : '编辑提示不在视口'
      );

      /* ===== ② 画出房子：22 段（15 实墙 + 3 窗带 + 4 门洞） ===== */
      await t.step('画墙工具：逐段画 22 段（15 实墙 + 3 窗带 + 4 门洞）');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 6000, 'tool=wall');
      const piece = async (type, p, q) => {
        await t.eval(`document.querySelector('#wType').value=${JSON.stringify(type)}`);
        await t.click(await t.planPoint(p[0], p[1]));
        await t.click(await t.planPoint(q[0], q[1]));
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0`, 8000, '这段墙提交');
      };
      for (const [type, x1, y1, x2, y2] of WALLS) await piece(type, [x1, y1], [x2, y2]);
      const g1 = await counts();
      t.assert(
        'demo-walls-count',
        g1.walls === 19 && g1.win === 3,
        `墙实体 ${g1.walls}（期望 15 实墙 + 4 门洞）· 窗带 ${g1.win}（期望 3）`
      );
      const open = await t.eval(`DOC.walls.filter(e=>e.src==='user'&&e.kind==='opening').length`);
      t.assert('demo-openings', open === 4, `门洞 ${open} 段（期望 4）`);
      const shell = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;` +
          `for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);x2=Math.max(x2,q[0]);y2=Math.max(y2,q[1]);}` +
          `return {n:P.length,x1,y1,x2,y2};})()`
      );
      t.assert(
        'demo-shell-outline',
        shell.n >= 4 && shell.x1 <= 1.01 && shell.x2 >= 18.99 && shell.y1 <= 1.01 && shell.y2 >= 12.99,
        `地板轮廓 ${shell.n} 个点，覆盖 ${shell.x1.toFixed(2)}..${shell.x2.toFixed(2)} × ${shell.y1.toFixed(2)}..${shell.y2.toFixed(2)}（画出来的墙成为地板轮廓）`
      );
      await t.shot('walls');

      /* ===== ③ 门：放 4 扇，换一次款式，拖一次门宽 ===== */
      await t.step('门工具：在 4 个门洞上各放一扇门');
      await t.click('#wtoolSeg button[data-t="door"]');
      await t.waitFor(`wallEdit.tool==='door'`, 6000, 'tool=door');
      for (let i = 0; i < DOOR_MID.length; i++) {
        const [mx, my, label] = DOOR_MID[i];
        await t.click(await t.planPoint(mx, my));
        await t.waitFor(`DOC.doors.filter(e=>e.src==='user').length===${i + 1}`, 8000, label + ' 的门放下');
      }
      t.assert('demo-doors-count', (await counts()).doors === 4, '门 4 扇（入户 / 卫生间 / 门厅↔客厅 / 卧室）');
      await t.shot('doors');
      await t.step('换款式：门厅↔客厅那扇改成推拉门（平开的话门扇会扫到沙发 —— S18 会标红）');
      await t.click(await t.planPoint(9.2, 9));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='door'`, 6000, '选中那扇门');
      const kindBefore = await t.eval(`entById(wallEdit.sel.id).kind`);
      await t.click('#dKindSeg button:nth-child(3)'); // 分段按钮：平开 / 双开 / 推拉 / 折叠
      const kindAfter = await t.eval(`entById(wallEdit.sel.id).kind`);
      t.assert('demo-door-kind', kindBefore === 'swing' && kindAfter === 'slide', `款式 ${kindBefore} → ${kindAfter}`);
      await t.step('拖门端点改门宽（直接操纵，不是填数字）');
      const dGeom = await t.eval(
        `(()=>{const e=entById(wallEdit.sel.id);return {x1:e.geom.x1,y1:e.geom.y1,x2:e.geom.x2,y2:e.geom.y2};})()`
      );
      const wBefore = Math.hypot(dGeom.x2 - dGeom.x1, dGeom.y2 - dGeom.y1);
      await t.drag(await t.planPoint(dGeom.x2, dGeom.y2), await t.planPoint(dGeom.x2 - 0.8, dGeom.y2), { steps: 10 });
      const wAfter = await t.eval(
        `(()=>{const e=entById(wallEdit.sel.id);return Math.hypot(e.geom.x2-e.geom.x1,e.geom.y2-e.geom.y1);})()`
      );
      t.assert(
        'demo-door-width-drag',
        wAfter < wBefore - 0.4,
        `门宽 ${wBefore.toFixed(2)}ft → ${wAfter.toFixed(2)}ft（拖终点手柄，联动把门洞两侧门垛补回去）`
      );
      await t.shot('door-narrower');
      await t.step('卫生间的门改成往卫生间里开（往客厅开的话，沙发摆上去门就开不开 —— S18 会把它标红）');
      await t.click(await t.planPoint(4.7, 9));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='door'`, 6000, '选中卫生间的门');
      const sideBefore = await t.eval(`entById(wallEdit.sel.id).side`);
      await t.click('#dSide');
      const sideAfter = await t.eval(`entById(wallEdit.sel.id).side`);
      t.assert('demo-door-side', sideAfter === -sideBefore, `开向 ${sideBefore} → ${sideAfter}`);

      /* ===== ④ 固定的物品（上）：洁具 4 件，台柜 / 镜子自动贴墙 ===== */
      await t.step('洁具工具：放台柜 / 镜子 / 马桶 / 浴缸');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.waitFor(`wallEdit.tool==='fx'`, 6000, 'tool=fx');
      for (let i = 0; i < FX.length; i++) {
        await t.eval(`document.querySelector('#fxType').value=${JSON.stringify(FX[i].type)}`);
        await t.click(await t.planPoint(FX[i].at[0], FX[i].at[1]));
        await t.waitFor(`DOC.fixtures.filter(e=>e.src==='user').length===${i + 1}`, 8000, FX[i].type + ' 放下');
      }
      const fxAll = await t.eval(
        `(()=>DOC.fixtures.filter(e=>e.src==='user').map(f=>({t:f.t,x:(f.x1+f.x2)/2,y:(f.y1+f.y2)/2,rot:f.rot||0})))()`
      );
      t.assert('demo-fx-count', fxAll.length === 4, fxAll.map((f) => f.t).join(' / '));
      const inRoom = (f) => {
        const def = { counter: [2.0, 1.2], mirror: [2.0, 0.3], toilet: [2.3, 1.3], tub: [5.6, 2.5] }[f.t];
        const rot = (f.rot || 0) % 180 !== 0;
        const w = rot ? def[1] : def[0],
          d = rot ? def[0] : def[1];
        return ROOMS.some(
          (r) =>
            f.x - w / 2 >= r[1] - 0.15 &&
            f.x + w / 2 <= r[3] + 0.15 &&
            f.y - d / 2 >= r[2] - 0.15 &&
            f.y + d / 2 <= r[4] + 0.15
        );
      };
      t.assert(
        'demo-fx-inside',
        fxAll.every(inRoom),
        fxAll.map((f) => `${f.t}@(${f.x.toFixed(2)},${f.y.toFixed(2)})`).join(' ')
      );
      const snap = await t.eval(
        `(()=>{const out=[];for(const f of DOC.fixtures.filter(e=>e.src==='user')){` +
          `if(f.t!=='counter'&&f.t!=='mirror')continue;const cx=(f.x1+f.x2)/2,cy=(f.y1+f.y2)/2;` +
          `let best=null,bd=1e9;for(const w of effWalls()){if(w.t!=='w'&&w.t!=='i')continue;` +
          `const dx=w.x2-w.x1,dy=w.y2-w.y1,L2=dx*dx+dy*dy;if(L2<1e-9)continue;` +
          `const ll=Math.sqrt(L2),ux=dx/ll,uy=dy/ll;` +
          `let tt=((cx-w.x1)*dx+(cy-w.y1)*dy)/L2;tt=Math.max(0,Math.min(1,tt));` +
          `const dd=Math.hypot(cx-(w.x1+dx*tt),cy-(w.y1+dy*tt));` +
          `if(dd<bd){bd=dd;let poly=null,pd=1e9;` +
          `for(const q of wallPolys()){const ex=q[1][0]-q[0][0],ey=q[1][1]-q[0][1],el=Math.hypot(ex,ey);` +
          `if(el<0.1||Math.abs((ex*ux+ey*uy)/el)<0.9)continue;` +
          `const qx=(q[0][0]+q[1][0]+q[2][0]+q[3][0])/4,qy=(q[0][1]+q[1][1]+q[2][1]+q[3][1])/4;` +
          `let tq=(qx-w.x1)*ux+(qy-w.y1)*uy;tq=Math.max(0,Math.min(ll,tq));` +
          `const d2=Math.hypot(qx-(w.x1+ux*tq),qy-(w.y1+uy*tq));if(d2<pd){pd=d2;poly=q;}}` +
          `let th=NaN;if(poly&&pd<0.2){const nx=-uy,ny=ux;let lo=1e9,hi=-1e9;` +
          `for(const p of poly){const v=p[0]*nx+p[1]*ny;if(v<lo)lo=v;if(v>hi)hi=v;}th=hi-lo;}` +
          `best={th,wd:w.wd,ang:Math.round(Math.atan2(dy,dx)*180/Math.PI)};}}` +
          `out.push({t:f.t,d:bd,th:best.th,rot:f.rot||0,ang:best.ang});}return out;})()`
      );
      t.assert(
        'demo-fx-wall-snap',
        snap.length === 2 &&
          snap.every(
            (s) =>
              Number.isFinite(s.th) &&
              Math.abs(s.d - (s.th + (s.t === 'mirror' ? 0.3 : 1.2)) / 2) < 0.05 &&
              Math.abs(s.rot - (((s.ang % 180) + 180) % 180)) < 0.6
          ),
        snap
          .map((s) => {
            const depth = s.t === 'mirror' ? 0.3 : 1.2;
            const expect = (s.th + depth) / 2;
            return (
              `${s.t} 中心距墙轴 ${s.d.toFixed(3)}ft · 画出的墙厚 ${s.th.toFixed(3)}ft · 件深 ${depth} → 期望 ${expect.toFixed(3)}ft` +
              ` · rot=${s.rot}（墙角 ${s.ang}°）`
            );
          })
          .join(' · ')
      );
      t.info(
        'demo-wall-angles',
        await t.eval(
          `(()=>DOC.walls.filter(e=>e.src==='user').map(e=>{const a=Math.round(Math.atan2(e.geom.y2-e.geom.y1,e.geom.x2-e.geom.x1)*180/Math.PI);` +
            `return e.kind+'@'+a+'°('+e.geom.x1.toFixed(2)+','+e.geom.y1.toFixed(2)+')→('+e.geom.x2.toFixed(2)+','+e.geom.y2.toFixed(2)+')';}).join(' '))()`
        )
      );
      await t.shot('fixtures');
      await t.click('#wDone');
      await t.waitFor(`!wallEdit.on`, 6000, '退出编辑模式');

      /* ===== ⑤ 固定的物品（下）：公寓自带灯具，界面明说它们不计价 ===== */
      await t.step('目录 → 固定灯具：筒灯 ×4、吸顶灯 ×1、镜前灯 ×1');
      let placedCount = 0;
      const place = async (ref, kw, at, rot90) => {
        placedCount++;
        await t.type('#catSearch', kw);
        await t.click(await t.pickCard(ref));
        await t.waitFor(`state.items.length===${placedCount}`, 8000, ref + ' 加入目录清单');
        const it = await t.eval(
          `(()=>{const i=state.items[state.items.length-1];return {uid:i.uid,ref:i.ref,x:i.x,y:i.y};})()`
        );
        if (rot90) {
          await t.click('#pRot90');
          await t.waitFor(`state.items.find(i=>i.uid===${it.uid}).rot===90`, 6000, ref + ' 转 90°');
        }
        await t.drag(await t.planPoint(it.x, it.y), await t.planPoint(at[0], at[1]), { steps: 14 });
        return await t.eval(
          `(()=>{const i=state.items.find(x=>x.uid===${it.uid});return i?{ref:i.ref,x:i.x,y:i.y,rot:i.rot}:null;})()`
        );
      };
      const placed = [];
      for (const L of LIGHTS) placed.push(await place(L.ref, L.kw, L.at, false));
      const lights = await t.eval(
        `(()=>state.items.filter(i=>{const s=itemSpec(i);return s&&isBuiltIn(s);}).map(i=>i.ref))()`
      );
      t.assert('demo-lights-count', lights.length === 6, `固定灯具 ${lights.length} 件：${lights.join(' / ')}`);
      // 不计价的说明在合计芯片的悬停提示里（芯片本身只写件数和合计）
      const totals1 = await t.eval(`document.querySelector('#totals').title`);
      t.assert('demo-totals-builtin', /房子自带的灯不计价/.test(totals1), '#totals 悬停 = ' + totals1);
      await t.shot('lights');

      /* ===== ⑥ 摆家具：逐件搜索 → 点卡片 → 拖到位 ===== */
      await t.step('目录 → 逐件摆家具（14 件）：搜索 → 点卡片 → 拖到位');
      for (const F of FURN) placed.push(await place(F.ref, F.kw, F.at, F.rot90));
      await t.eval(
        `(()=>{const s=document.querySelector('#catSearch');s.value='';s.dispatchEvent(new Event('input'));})()`
      );
      const off = [];
      for (const F of FURN) {
        const p = placed.find((x) => x && x.ref === F.ref);
        if (!p) {
          off.push(`${F.ref} 没找到`);
          continue;
        }
        const dd = Math.hypot(p.x - F.at[0], p.y - F.at[1]);
        if (dd > 0.8) off.push(`${F.ref} 偏 ${(dd * 30.48).toFixed(0)}cm`);
      }
      t.assert(
        'demo-items-placed',
        off.length === 0,
        off.length ? off.join(' · ') : '14 件家具都落在目标位置（容差 0.8ft ≈ 24cm）'
      );
      t.assert('demo-items-count', (await counts()).items === 20, '家具 + 固定灯具共 20 件');
      const red = await t.eval(`document.querySelectorAll('#furn [stroke="#e05656"]').length`);
      t.info(
        'demo-red-why',
        await t.eval(
          `[...document.querySelectorAll('#furn .furn')].filter(g=>g.querySelector('[stroke="#e05656"]')).map(g=>{const it=state.items.find(i=>i.uid===+g.dataset.uid);return (it?it.ref:'?')+'@'+(it?it.x.toFixed(2)+','+it.y.toFixed(2)+' r'+it.rot:'')+'：'+((g.querySelector('title')||{}).textContent||'');}).join(' | ')||'无'`
        )
      );
      t.assert('demo-no-overlap', red === 0, `红色描边（与其他家具重叠）件数 = ${red}`);
      t.info('demo-totals-all', await t.eval(`document.querySelector('#totals').textContent.replace(/\\s+/g,' ')`));
      await t.shot('furnished');

      /* ===== ⑦ 摆错了：红描边报警 → Ctrl+Z 撤销 ===== */
      await t.step('摆错一件（书柜直接压进沙发）→ 红描边报警 → Ctrl+Z 两步退回去');
      const bad = await place('billy', 'billy', [5.0, 7.4], false);
      await t.waitFor(`document.querySelectorAll('#furn [stroke="#e05656"]').length>=1`, 8000, '红描边报警出现');
      const redBad = await t.eval(`document.querySelectorAll('#furn [stroke="#e05656"]').length`);
      const nBad = (await counts()).items;
      const posBad = await t.eval(`(()=>{const i=state.items.find(x=>x.ref==='billy');return i?[i.x,i.y]:null;})()`);
      /* Ctrl+Z 的输入框守卫：焦点在 <input> 里时快捷键让位给输入框原生撤销。
         上一步 t.type('#catSearch') 把焦点留在搜索框里 → 先真实地离开输入框。 */
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('z', 'KeyZ', 90, 2); // Ctrl+Z
      await sleep(900);
      t.info(
        'demo-undo-diag',
        await t.eval(
          `JSON.stringify({act:document.activeElement?document.activeElement.tagName:'?',undo:undoRing.length,redo:redoRing.length,items:state.items.length,lastG:lastGesture})`
        )
      );
      /* 一步撤销 = 一个手势。摆这件书柜是两个手势：点卡片加入（addItem）+ 拖到位（drag）。
         所以第一次 Ctrl+Z 只退拖动，件还在原位；退到「没这件东西」需要第二步。
         演示把这两步都跑出来，而不是假装一步就能撤销整件。 */
      await t.waitFor(`state.items.length===${nBad}`, 8000, '撤销拖动后件还在');
      const posBack = await t.eval(`(()=>{const i=state.items.find(x=>x.ref==='billy');return i?[i.x,i.y]:null;})()`);
      const redMid = await t.eval(`document.querySelectorAll('#furn [stroke="#e05656"]').length`);
      t.assert(
        'demo-undo-drag',
        posBack != null &&
          (await counts()).items === nBad &&
          Math.hypot(posBack[0] - posBad[0], posBack[1] - posBad[1]) > 1.0,
        `Ctrl+Z ①（只退拖动）：${posBad.map((v) => v.toFixed(2)).join(',')} → ${posBack ? posBack.map((v) => v.toFixed(2)).join(',') : '?'}，件数仍 ${nBad}，红描边 ${redMid}（回到默认放置点也可能压到别的件，红描边如实报）`
      );
      await t.eval(`(()=>{const a=document.activeElement;if(a&&a.blur)a.blur();})()`);
      await t.key('z', 'KeyZ', 90, 2); // Ctrl+Z ②
      await sleep(900);
      await t.waitFor(`state.items.length===${nBad - 1}`, 8000, '再撤销一次：这件书柜整个撤掉');
      const redAfter = await t.eval(`document.querySelectorAll('#furn [stroke="#e05656"]').length`);
      t.assert(
        'demo-undo-overlap',
        redBad >= 1 && redAfter === 0 && (await counts()).items === nBad - 1,
        `压进沙发的 ${bad ? bad.ref : '书柜'} 触发 ${redBad} 件红描边 → 两步 Ctrl+Z 后件数 ${nBad - 1}、红描边 ${redAfter}`
      );
      await t.shot('undo');

      /* ===== ⑧ 看见它：3D 俯瞰 ===== */
      await t.step('3D 俯瞰：墙真的立到顶、家具真的在里面');
      await t.click('#btnDoll');
      await t.waitFor(`is3D() && three && three.renderer`, 25000, '3D 场景就绪');
      await t.waitFor(`three.furnMap && three.furnMap.size>=20`, 25000, '家具进场景');
      const scene = await t.eval(
        `(()=>({furn:three.furnMap.size,tri:(()=>{let n=0;three.staticGroup.traverse(o=>{if(o.isMesh&&o.geometry)n+=o.geometry.attributes.position.count/3;});return Math.round(n);})()}))()`
      );
      t.assert('demo-3d-scene', scene.furn === 20, `场景家具 ${scene.furn} 件 · 静态几何 ${scene.tri} 三角形`);
      const hit = await t.eval(
        `(()=>{const rc=new THREE.Raycaster();rc.set(new THREE.Vector3(1,CEIL_H+1.5,5),new THREE.Vector3(0,-1,0));` +
          `const h=rc.intersectObjects(three.staticGroup.children,true);` +
          `return h.length?{y:+h[0].point.y.toFixed(2),d:+h[0].distance.toFixed(2)}:null;})()`
      );
      const ceil = await t.eval('CEIL_H');
      t.assert(
        'demo-3d-wall-stands',
        !!hit && hit.y > 8.0,
        hit ? `左墙 x=1 在 y=${hit.y}ft 处挡住射线（层高 ${ceil}ft）` : '射线穿过左墙打到地板：墙没立起来'
      );
      await t.shot('3d-doll');

      /* ===== ⑨ 走进去：室内视角 ===== */
      await t.step('室内视角（第一人称漫游）');
      await t.click('#btnFP');
      await t.waitFor(`state.view==='fp'`, 15000, '进入室内视角');
      // 俯瞰 → 室内是一段落下来的镜头动画：等它落定再量眼高
      await t.waitFor(`three && three.cam && Math.abs(three.cam.position.y-EYE_H)<0.25`, 20000, '镜头落到眼高');
      const eye = await t.eval(`+three.cam.position.y.toFixed(2)`);
      const eyeH = await t.eval('EYE_H');
      t.assert('demo-fp-eye', Math.abs(eye - eyeH) < 0.25, `眼高 ${eye}ft（EYE_H=${eyeH}）`);
      const fpo = JSON.parse(
        await t.eval(
          `(()=>{const fp=floorPts();const x=three.cam.position.x,z=three.cam.position.z;let ins=false;for(let i=0,j=fp.length-1;i<fp.length;j=i++){const xi=fp[i][0],yi=fp[i][1],xj=fp[j][0],yj=fp[j][1];if((yi>z)!==(yj>z)&&x<(xj-xi)*(z-yi)/(yj-yi)+xi)ins=!ins;}return JSON.stringify({x:+x.toFixed(2),z:+z.toFixed(2),ins});})()`
        )
      );
      t.assert(
        'demo-fp-inside',
        fpo.ins,
        `站内点 (${fpo.x}, ${fpo.z}) 在户型内 → 看见的是室内（旧版落在硬编码的内置户型客厅）`
      );
      await t.shot('fp');

      /* ===== ⑩ 照片级：GPU 路径追踪（草稿档） ===== */
      await t.step('光追渲染（草稿档）：真全局光照 / 真反射折射 / 真软阴影');
      await t.click('#btnPT');
      await t.waitFor(`getComputedStyle(document.querySelector('#ptModal')).display!=='none'`, 8000, '光追对话框');
      await t.click('#ptSeg button[data-q="draft"]');
      await t.click('#ptGo');
      await t.waitFor(`!!window.__PT_DIAG`, 240000, '光追跑完（草稿档）');
      const diag = await t.eval(`window.__PT_DIAG`);
      const px = await t.eval(
        `(()=>{const cv=three.ptResult;if(!cv)return null;const g=cv.getContext('2d');` +
          `const d=g.getImageData(0,0,cv.width,cv.height).data;let s=0,mx=0;` +
          `for(let i=0;i<d.length;i+=4){const l=(d[i]+d[i+1]+d[i+2])/3;s+=l;if(l>mx)mx=l;}` +
          `return {w:cv.width,h:cv.height,mean:+(s/(d.length/4)).toFixed(1),max:Math.round(mx)};})()`
      );
      t.assert(
        'demo-pt-render',
        !!diag && diag.spp > 0 && !!px && px.mean > 8 && px.max > 90,
        diag && px
          ? `${diag.spp}/${diag.want} 次采样 · 出图 ${px.w}×${px.h} · 平均亮度 ${px.mean} · 最亮 ${px.max}${diag.lost ? ' · 显卡上下文被重置' : ''} · 分块 ${diag.grid}`
          : '光追没出图'
      );
      await t.shot('pt');
      await t.click('#photoOut > div:last-child > button:last-child');
      await t.waitFor(`getComputedStyle(document.querySelector('#photoModal')).display==='none'`, 8000, '关掉光追出图');

      /* ===== ⑪ 带走它：导出户型 ===== */
      await t.step('回 2D → 只导出户型结构（文件 ▾）');
      await t.click('#btn2d');
      await t.waitFor(`state.view==='2d'`, 10000, '回到 2D');
      await ensureProTools(t);
      const { readdirSync, readFileSync, rmSync, mkdirSync } = await import('node:fs');
      /* 下载目录是整个入口共用的一份：上一段流程（导出/导入）已经往里写过同名文件。
         用「与快照比有没有新文件」判定，撞上 Chrome 的重名改名规则就不稳 ——
         这一段开头清空目录，只认「这一段点出去的那一个」。 */
      rmSync(t.downloads, { recursive: true, force: true });
      mkdirSync(t.downloads, { recursive: true });
      await t.click('#btnExportDoc');
      let file = null;
      for (let round = 0; round < 2 && !file; round++) {
        if (round) {
          await ensureProTools(t);
          await t.click('#btnExportDoc');
        }
        for (let i = 0; i < 30 && !file; i++) {
          await sleep(500);
          const now = readdirSync(t.downloads).filter((n) => n.endsWith('.json'));
          file = now.find((n) => !n.endsWith('.crdownload')) || null;
        }
      }
      t.assert('demo-export-file', !!file, file ? '下载 ' + file : '20s 内没有新的 .json 下载');
      if (file) {
        const doc = JSON.parse(readFileSync(t.downloads + '/' + file, 'utf8'));
        const live = await counts();
        /* 导出户型 = 户型几何（ProjectDoc）；家具不在这份文件里 ——
           它们走「导入布局」（另一个入口）。导入确认框里也这么写。
           断言把这条边界坐实，而不是假装导出一份「什么都在」的文件。 */
        t.assert(
          'demo-export-content',
          doc.walls.length === live.walls &&
            doc.windows.length === live.win &&
            doc.doors.length === live.doors &&
            doc.fixtures.length === live.fx &&
            doc.items === undefined &&
            Array.isArray(doc.floorOutline) &&
            doc.floorOutline.length >= 3,
          `导出 JSON：墙${doc.walls.length} 窗${doc.windows.length} 门${doc.doors.length} 洁具${doc.fixtures.length}（与界面逐项相等）· 地板轮廓 ${doc.floorOutline && doc.floorOutline.length} 个点 · 家具不在户型文档里（走「导入布局」）· 户型名「${doc.name}」`
        );
      }

      /* ===== ⑫ 刷新后还在 ===== */
      await t.step('真实刷新（F5）：房子、门、洁具、家具都还在');
      await t.reload();
      const after = await counts();
      t.assert(
        'demo-reload-persist',
        after.walls === 19 && after.win === 3 && after.doors === 4 && after.fx === 4 && after.items === 20,
        `刷新后 墙${after.walls} 窗${after.win} 门${after.doors} 洁具${after.fx} 家具${after.items}`
      );
      const builtinId = await t.eval('BUILTIN_PLAN_ID');
      const still = await t.eval(
        `({id:PLAN_ID, name:(PLAN_REG.plans.find(p=>p.id===PLAN_ID)||{}).name, active:PLAN_REG.active})`
      );
      t.assert(
        'demo-reload-plan',
        still.id !== builtinId && still.active === still.id,
        `当前户型仍是演示户型「${still.name}」（id ${still.id}）`
      );
      await t.click('#btnDoll');
      await t.waitFor(`is3D() && three && three.renderer`, 25000, '3D 重建');
      await t.waitFor(`three.furnMap && three.furnMap.size>=20`, 25000, '家具重建');
      t.assert('demo-reload-3d', (await t.eval(`three.furnMap.size`)) === 20, '3D 里 20 件都在');
      await t.shot('after-reload');

      /* ===== ⑬ 收尾：这份演示户型删掉，回到内置 ===== */
      await t.step('收尾：切回内置户型 → 两步删除演示户型');
      await ensureProTools(t);
      await t.eval(`switchPlan(${JSON.stringify(builtinId)}, true)`);
      await t.waitFor(`PLAN_ID===${JSON.stringify(builtinId)}`, 12000, '切回内置');
      await t.eval(
        `(()=>{const s=document.querySelector('#planSel');for(const o of s.options){if(o.value!==${JSON.stringify(builtinId)}){s.value=o.value;s.dispatchEvent(new Event('change'));return;}}})()`
      );
      await t.waitFor(`PLAN_ID!==${JSON.stringify(builtinId)}`, 12000, '选中演示户型');
      await t.click('#btnPlanDel');
      await t.waitFor(`document.querySelector('#btnPlanDel').classList.contains('arm')`, 8000, '第一次点击 = 待确认');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===${JSON.stringify(builtinId)}`, 12000, '删除后回到内置');
      const reg = await t.eval(
        `({n:PLAN_REG.plans.length, active:PLAN_REG.active, builtin:${JSON.stringify(builtinId)}})`
      );
      t.assert(
        'demo-plan-cleanup',
        reg.n === 1 && reg.active === reg.builtin,
        `户型列表剩 ${reg.n} 份（内置），当前 = ${reg.active}`
      );
    },
  },

  {
    name: 'print-preview',
    title:
      'S28-10 打印预览：摆一件并选中 → 文件 ▾ 真点「打印 / 存成 PDF…」→ 每层一页的白底出图页（房间名 + 面积、比例尺、标题块，没有选中框 / 冲突框）→ 模拟 print media 截图（编辑界面全藏起来、只剩纸）→ Page.printToPDF 页数 = 预览页数 → 真 Esc 关闭 → 真点「导出平面图图片」读真下载的 PNG（文件名带户型名）',
    run: async (t) => {
      /* research/17 §3.8 门禁「E2E 加一条打印流程：模拟 print media 截图，检查页数和内容」。两个入口都跑（个人入口的出图页不碰 WebGL）。 */
      const fs = await import('node:fs');
      const n0 = await t.eval('state.items.length');
      const kiv = await t.eval(
        `(()=>{const c=CATALOG.find(c=>/KIVIK/.test(c.name)&&c.cat==='沙发 / 单椅'&&c.price>0);return c?c.id:null;})()`
      );
      await t.step('搜 KIVIK、真点卡片摆进来（出图页里不许带它的选中框）');
      await t.type('#catSearch', 'KIVIK');
      const card = `#catList .catCard:has(.ph[data-thumb="${kiv}"])`;
      await t.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 6000, '搜到 KIVIK');
      await t.click(card);
      await t.waitFor(`state.items.length===${n0 + 1} && selected!=null`, 6000, '摆进来并选中');
      const uid = await t.eval('selected');

      await t.step('文件 ▾ → 真点「打印 / 存成 PDF…」');
      await ensureProTools(t);
      await t.click('#btnPrint');
      await t.waitFor(
        `getComputedStyle(document.querySelector('#printModal')).display==='flex'`,
        10000,
        '打印预览打开'
      );
      const info = await t.eval(
        `(()=>{const pages=[...document.querySelectorAll('#printPages .ppage')];const plan=pages.filter(p=>p.classList.contains('plan'));
          const sv=plan[0]&&plan[0].querySelector('svg.sheet');const nLv=hasLevelsNow()?LV.sortedLevels(DOC).length:1;
          const r=sv?sv.getBoundingClientRect():null;
          return {pages:pages.length, plan:plan.length, nLv, sheetW:r?Math.round(r.width):0, sheetH:r?Math.round(r.height):0,
            labels:sv?[...sv.querySelectorAll('.roomlabel')].map(x=>x.textContent.replace(/\\s+/g,' ')):[],
            area:sv?[...sv.querySelectorAll('.roomlabel tspan.dim')].some(x=>/m²|sq ft/.test(x.textContent)):false,
            scale:sv?sv.querySelectorAll('.sheetScale rect').length:0,
            title:sv?[...sv.querySelectorAll('text.tt,text.ts')].map(x=>x.textContent).join(' | '):'',
            bad:sv?['.selBox','.sel','.hov','.overlap','#trace','#ctxDims','#wedit','#meas','.rotHandle','.selGroupBox'].reduce((a,s)=>a+sv.querySelectorAll(s).length,0):-1,
            bg:sv?(sv.querySelector('rect.sheetBg')||{}).getAttribute('fill'):'', wall:sv&&sv.querySelector('.wallp')?sv.querySelector('.wallp').getAttribute('fill')+'×'+sv.querySelectorAll('.wallp').length:'',
            furn:sv?sv.querySelectorAll('.furn').length:0, sel:selected, printing:document.body.classList.contains('printing'),
            rules:[...document.styleSheets].flatMap(ss=>{try{return [...ss.cssRules]}catch(e){return []}}).filter(r=>r.media&&/print/.test(r.media.mediaText)).length,
            name:currentDoc().name};})()`
      );
      t.assert(
        'print-pages-per-level',
        info.plan === info.nLv && info.pages >= info.plan && info.sheetW > 400 && info.sheetH > 200,
        `平面图 ${info.plan} 页 = 楼层 ${info.nLv}（共 ${info.pages} 页，含清单），纸 ${info.sheetW}×${info.sheetH}px`
      );
      t.assert(
        'print-sheet-content',
        info.labels.length >= 1 &&
          info.area &&
          info.scale === 5 &&
          /面积 .*(m²|sq ft)/.test(info.title) &&
          /比例约 1:\d+/.test(info.title) &&
          info.title.indexOf(info.name) >= 0,
        `房间标签 ${JSON.stringify(info.labels.slice(0, 3))} 带面积=${info.area} · 比例尺 ${info.scale} 格 · 标题「${info.title}」`
      );
      t.assert(
        'print-sheet-clean-white',
        info.bad === 0 &&
          info.bg === '#ffffff' &&
          /^#111111×[1-9]/.test(info.wall) &&
          info.furn >= 1 &&
          info.sel === uid &&
          info.printing &&
          info.rules > 0,
        `不该有的元素 ${info.bad} · 底 ${info.bg} · 墙 ${info.wall} · 家具 ${info.furn} · 选中还是 ${info.sel === uid} · @media print 规则 ${info.rules}`
      );
      await t.shot('print-preview');

      await t.step('预览开着真按 Ctrl+Z：文档不动、预览还开着（复核第 2 轮 QA r2-01）');
      /* 以前 ⌘Z / ⌘Y 的分支只看焦点在不在文本框里，没过 modalOpen()：预览开着照样撤销，纸上内容不跟着变、打出来的是旧布局 */
      const ring0 = await t.eval('undoRing.length');
      const x0 = await t.eval(`JSON.stringify((state.items.find(i=>i.uid===${uid})||{}).x)`);
      await t.key('z', 'KeyZ', 90, 2);
      const ringZ = await t.eval('undoRing.length');
      const xZ = await t.eval(`JSON.stringify((state.items.find(i=>i.uid===${uid})||{}).x)`);
      const openZ = await t.eval(
        `getComputedStyle(document.querySelector('#printModal')).display==='flex' && state.items.length===${n0 + 1}`
      );
      t.assert(
        'print-preview-blocks-undo',
        ringZ === ring0 && xZ === x0 && openZ,
        `Ctrl+Z 后撤销环 ${ring0} → ${ringZ}、那件还在原处（x ${x0} → ${xZ}）、预览还开着且件数不变=${openZ}`
      );

      await t.step('模拟 print media：编辑界面全藏起来，只剩这些纸');
      await t.cdp('Emulation.setEmulatedMedia', { media: 'print' });
      const pm = await t.eval(
        `({main:getComputedStyle(document.querySelector('#main')).display, top:getComputedStyle(document.querySelector('#topbar')).display,
           modal:getComputedStyle(document.querySelector('#printModal')).position, head:getComputedStyle(document.querySelector('#printDlg .pvHead')).display,
           page:Math.round(document.querySelector('#printPages .ppage.plan').getBoundingClientRect().width)})`
      );
      await t.shot('print-media');
      t.assert(
        'print-media-only-pages',
        pm.main === 'none' && pm.top === 'none' && pm.modal === 'static' && pm.head === 'none' && pm.page > 0,
        `print media 下 #main=${pm.main} #topbar=${pm.top} 对话框 position=${pm.modal} 工具行=${pm.head} 纸宽 ${pm.page}px`
      );
      let pdfPages = null;
      try {
        const r = await t.cdp(
          'Page.printToPDF',
          { landscape: true, printBackground: true, preferCSSPageSize: true },
          60000
        );
        const buf = Buffer.from(r.data, 'base64').toString('latin1');
        pdfPages = (buf.match(/\/Type\s*\/Page[^s]/g) || []).length;
        const m = buf.match(/\/Count\s+(\d+)/);
        if (m && +m[1] > pdfPages) pdfPages = +m[1];
      } catch (e) {
        t.info(
          'print-pdf-unavailable',
          '这个 Chrome 不给 printToPDF（headful 下没有）：' + String((e && e.message) || e).slice(0, 80)
        );
      }
      if (pdfPages != null)
        t.assert(
          'print-pdf-page-count',
          pdfPages === info.pages,
          `printToPDF 出 ${pdfPages} 页 = 预览 ${info.pages} 页`
        );
      await t.cdp('Emulation.setEmulatedMedia', { media: '' });

      await t.step('真 Esc 关闭预览');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(
        `getComputedStyle(document.querySelector('#printModal')).display==='none' && !document.body.classList.contains('printing')`,
        5000,
        'Esc 关闭、body.printing 收回'
      );

      await t.step('文件 ▾ → 真点「导出平面图图片（PNG）」：读真下载的文件');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.png')) fs.rmSync(t.downloads + '/' + n, { force: true });
      await ensureProTools(t);
      await t.click('#btnExport');
      let pngPath = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && !pngPath) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => /平面图.*\.png$/.test(n) && !n.endsWith('.crdownload'));
          if (f) pngPath = t.downloads + '/' + f;
        }
        if (!pngPath) await new Promise((r) => setTimeout(r, 300));
      }
      const size = pngPath ? fs.statSync(pngPath).size : 0;
      const fname = pngPath ? pngPath.split('/').pop() : '';
      t.assert(
        'print-png-downloaded',
        !!pngPath && size > 20000 && fname.indexOf(info.name) >= 0 && fname !== '2D平面布局.png',
        `下载「${fname}」${size} 字节`
      );
      /* S28f-2 复核第 1 轮 QA-05：DOM 计数测不出「画出来看不见」—— 读真下载的 PNG 的像素：四角是白纸、图里有一定比例的深色像素（黑墙） */
      if (pngPath) {
        const { PNG } = await import('pngjs');
        const png = PNG.sync.read(fs.readFileSync(pngPath));
        const px = (x, y) => {
          const i = (y * png.width + x) * 4;
          return [png.data[i], png.data[i + 1], png.data[i + 2]];
        };
        const white = (p) => p[0] >= 250 && p[1] >= 250 && p[2] >= 250;
        let dark = 0;
        for (let i = 0; i < png.data.length; i += 4)
          if (png.data[i] < 60 && png.data[i + 1] < 60 && png.data[i + 2] < 60) dark++;
        const ratio = dark / (png.width * png.height);
        const corners = [px(2, 2), px(png.width - 3, 2), px(2, png.height - 3), px(png.width - 3, png.height - 3)];
        t.assert(
          'print-png-pixels',
          png.width === 2240 && png.height === 1504 && corners.every(white) && ratio > 0.003 && ratio < 0.3,
          `PNG ${png.width}×${png.height} · 四角 ${JSON.stringify(corners)} · 深色像素 ${(ratio * 100).toFixed(2)}%`
        );
      }

      await t.step('收尾：删掉摆进来的那件');
      await t.eval(
        `(()=>{state.items=state.items.filter(i=>i.uid!==${uid}); selOnly(null); drawFurniture(); save();})()`
      );
      await t.eval(`document.querySelector('#catSearch').value=''; buildCatalog('')`);
    },
  },

  {
    name: 'print-baseimg-follows-toggle',
    title:
      'S28f-2 复核第 1 轮 R1-01 / QA-01：真选一张纯红的照片当底图导入（新建户型）→ 文件 ▾ 真点「打印 / 存成 PDF…」→ 缺省纸上没有底图（白）→ 真点「带底图」：取样是红的（不被白色地板底盖住）→ 真点去掉：白 → 再勾上 → 真 Esc → 真点「导出平面图图片」读真下载 PNG 的中心像素是红的 → 收回缺省 →（复核第 3 轮）底图 ▾ 真点「移动底图…」真按方向键、Esc、真刷新：底图位置还在',
    run: async (t) => {
      /* QA-05：出图页的「底图跟随开关」以前只有 DOM 计数断言（sheet 里 image 的个数），像素全白也绿。这里按 AGENTS §8.4 的第三层探针读屏幕 / 文件里的像素。 */
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const dir = t.tmpPack('s28f2-baseimg-dir.json', {})[0].replace(/\/[^/]+$/, '');
      const img = new PNG({ width: 300, height: 200 });
      for (let i = 0; i < img.data.length; i += 4) {
        img.data[i] = 224;
        img.data[i + 1] = 16;
        img.data[i + 2] = 16;
        img.data[i + 3] = 255;
      }
      const imgPath = dir + '/s28f2-red-plan.png';
      fs.writeFileSync(imgPath, PNG.sync.write(img));

      await t.step('文件 ▾ → 真选一张纯红照片 → 导入（新建一份户型）');
      await ensureProTools(t);
      await t.setFiles('#fileImg', [imgPath]);
      await t.waitFor(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`, 8000, '底图对话框打开');
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage && showBaseImg`, 8000, '底图户型建好、「显示底图」开着');
      /* 底图在纸上按 0.62 不透明度画：纯红 (224,16,16) 透过来约 (236,107,107)，白纸是 (255,255,255) —— 判「红」只看红色明显压过绿蓝 */
      const red = (c) => c[0] > 170 && c[1] < 150 && c[2] < 150 && c[0] - c[1] > 60;
      const white = (c) => c[0] >= 245 && c[1] >= 245 && c[2] >= 245;
      /* 复核第 2 轮 ADV-02 起，还没画墙的户型纸上不再有 .floorBase 的占位框（照片包围盒不是房子）—— 取样点改用内层 svg 的中心（只有照片时取景就是照片的包围盒 + 1 ft 边，中心落在照片上） */
      const sampleSheet = async () => {
        const r = await t.eval(
          `(()=>{const inn=document.querySelector('#printPages .ppage.plan svg.sheet svg'); if(!inn) return null; const b=inn.getBoundingClientRect(); const fb=document.querySelector('#printPages .ppage.plan svg.sheet .floorBase');
             return {x:Math.round(b.left+b.width/2-15), y:Math.round(b.top+b.height/2-15), w:30, h:30, imgs:document.querySelectorAll('#printPages .ppage.plan svg.sheet image').length, fill:fb ? fb.getAttribute('fill') : '（没有占位框）'};})()`
        );
        if (!r) return { imgs: -1, mean: null, fill: null };
        const mean = await t.meanColor(r);
        return { imgs: r.imgs, mean: mean.map((v) => Math.round(v)), fill: r.fill };
      };

      await t.step('文件 ▾ → 真点「打印 / 存成 PDF…」：纸上房子范围内取样');
      await ensureProTools(t);
      await t.click('#btnPrint');
      await t.waitFor(
        `getComputedStyle(document.querySelector('#printModal')).display==='flex'`,
        10000,
        '打印预览打开'
      );
      const def = await sampleSheet();
      t.assert(
        'print-baseimg-off-by-default',
        def.imgs === 0 && !!def.mean && white(def.mean),
        `缺省：出图页 image ${def.imgs} · 房子中心均色 ${JSON.stringify(def.mean)}（要白，屏幕上底图开着）`
      );
      await t.click('#pvBase');
      const shown = await sampleSheet();
      await t.shot('print-baseimg-shown');
      t.assert(
        'print-baseimg-visible',
        shown.imgs === 1 && !!shown.mean && red(shown.mean),
        `勾「带底图」：出图页 image ${shown.imgs} · .floorBase fill=${shown.fill} · 房子中心均色 ${JSON.stringify(shown.mean)}（要红）`
      );
      await t.click('#pvBase');
      const hidden = await sampleSheet();
      await t.shot('print-baseimg-hidden');
      t.assert(
        'print-baseimg-hidden-white',
        hidden.imgs === 0 && !!hidden.mean && white(hidden.mean),
        `去掉：出图页 image ${hidden.imgs} · 房子中心均色 ${JSON.stringify(hidden.mean)}（要白）`
      );

      await t.step('再勾上「带底图」→ 真 Esc → 文件 ▾ → 真点「导出平面图图片」：读真下载 PNG 的中心像素');
      await t.click('#pvBase');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`getComputedStyle(document.querySelector('#printModal')).display==='none'`, 5000, 'Esc 关闭预览');
      if (fs.existsSync(t.downloads))
        for (const n of fs.readdirSync(t.downloads))
          if (n.endsWith('.png')) fs.rmSync(t.downloads + '/' + n, { force: true });
      await ensureProTools(t);
      await t.click('#btnExport');
      let pngPath = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && !pngPath) {
        if (fs.existsSync(t.downloads)) {
          const f = fs.readdirSync(t.downloads).find((n) => /平面图.*\.png$/.test(n) && !n.endsWith('.crdownload'));
          if (f) pngPath = t.downloads + '/' + f;
        }
        if (!pngPath) await new Promise((r) => setTimeout(r, 300));
      }
      let center = null,
        corner = null;
      if (pngPath) {
        const png = PNG.sync.read(fs.readFileSync(pngPath));
        const px = (x, y) => {
          const i = (y * png.width + x) * 4;
          return [png.data[i], png.data[i + 1], png.data[i + 2]];
        };
        center = px(Math.round(png.width / 2), Math.round((png.height - 64 * 2) / 2));
        corner = px(2, 2);
      }
      t.assert(
        'print-baseimg-export-png-red',
        !!pngPath && !!center && red(center) && white(corner),
        `下载「${pngPath ? pngPath.split('/').pop() : '（没下载）'}」· 中心像素 ${JSON.stringify(center)}（要红）· 角 ${JSON.stringify(corner)}（要白）`
      );

      await t.eval(`setSheetBase(false)`);
      if (!(await t.eval(`wallEdit.on`))) {
        await t.click('#btnWallEdit');
        await t.waitFor(`wallEdit.on`, 6000, '进改户型');
      }

      await t.step(
        '底图 ▾ → 真点「移动底图…」→ 真按 → ×3、Shift+↓ → 真 Esc → 真刷新：底图位置还在（复核第 3 轮 R3ADV-01 / QA r3-02）'
      );
      /* 以前拖完 / Esc 调的是 save()（家具存档），DOC.baseImage 的 ox / oy 要 saveGeo() 才落盘 —— 刷新后底图回到上一次 saveGeo 时的位置。
         bench 80.4 读的是 STORE 里那份；这里真刷新读内存 */
      await t.click('#btnUnderlayMenu');
      await t.waitFor(
        `getComputedStyle(document.querySelector('#underlayMenu')).display!=='none'`,
        5000,
        '底图 ▾ 展开'
      );
      await t.click('#btnImgMove');
      await t.waitFor(`!!imgMove`, 5000, '进「移动底图」');
      const pid = await t.eval('PLAN_ID');
      for (let i = 0; i < 3; i++) await t.key('ArrowRight', 'ArrowRight', 39);
      await t.key('ArrowDown', 'ArrowDown', 40, 8);
      await t.waitFor(`DOC.baseImage.ox>0 && DOC.baseImage.oy>0`, 5000, '底图挪了');
      await t.key('Escape', 'Escape', 27);
      await t.waitFor(`!imgMove`, 5000, 'Esc 退出「移动底图」');
      const movedTo = await t.eval(`[+DOC.baseImage.ox.toFixed(4), +DOC.baseImage.oy.toFixed(4)]`);
      await t.reload();
      await t.waitFor(
        `typeof DOC!=='undefined' && !!DOC.baseImage && PLAN_ID===${JSON.stringify(pid)}`,
        15000,
        '刷新后回到这份户型'
      );
      const after = await t.eval(
        `[+DOC.baseImage.ox.toFixed(4), +DOC.baseImage.oy.toFixed(4), effWalls().length, !!imgMove]`
      );
      t.assert(
        'print-baseimg-move-survives-reload',
        movedTo[0] > 0 &&
          movedTo[1] > 0 &&
          Math.abs(after[0] - movedTo[0]) < 1e-6 &&
          Math.abs(after[1] - movedTo[1]) < 1e-6 &&
          after[3] === false,
        `挪到 ${JSON.stringify(movedTo)} ft → 真刷新后 ${JSON.stringify(after.slice(0, 2))}（墙 ${after[2]} 段、移动模式=${after[3]}）`
      );
    },
  },
  {
    name: 'imgmove-big-doc-survives-reload',
    title:
      'S28f-2 复核第 4 轮 R4-01 / R4ADV-03：真选一张 2 MB 级的图当底图（文档没有 LS 镜像、只进 IndexedDB）→ 底图 ▾ 真点「移动底图…」→ 真按 → ×3 → 50 ms 内真刷新：偏移还在 → 再进「移动底图」真按 ↓ ×2、真 Esc → 50 ms 内真刷新：偏移还在',
    run: async (t) => {
      /* 以前方向键微调用 400ms 防抖 + pagehide 兜底写一次：对只进 IndexedDB 的大文档，pagehide 的「同步写」不成立（卸载期间发起的事务常常来不及提交，architecture §3.3 第 7 条），
         Esc 后门面的 200ms 防抖窗口同样丢。现在每下都同步写一个几十字节的 LS 小键 planner_imgoff_v1:<户型id>，载入时套回去。
         bench 81.1 用「清计时器 + 内存回到存档值 + 切走切回」复现；这里是只在主存里的大文档 + 真刷新（审查方指出的测试盲区 R4ADV-05） */
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const dir = t.tmpPack('s28f2-bigimg-dir.json', {})[0].replace(/\/[^/]+$/, '');
      /* 2048 × 1536 的黑白随机点（确定性 LCG）：PNG 文件只有 ~440KB，经导入管线转成 JPEG 0.82 的 data URL 约 2.2MB（管线上限 2.5MB 与 LS 镜像上限 1.5MB 之间） */
      const W = 2048,
        H = 1536,
        img = new PNG({ width: W, height: H });
      let s = 12345;
      for (let i = 0; i < img.data.length; i += 4) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const v = (s >> 7) & 1 ? 255 : 0;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      const imgPath = dir + '/s28f2-big-plan.png';
      fs.writeFileSync(imgPath, PNG.sync.write(img));

      await t.step('文件 ▾ → 真选一张 2048×1536 的随机点图 → 导入（新建一份户型）');
      await ensureProTools(t);
      await t.setFiles('#fileImg', [imgPath]);
      await t.waitFor(
        `getComputedStyle(document.querySelector('#imgModal')).display!=='none'`,
        20000,
        '底图对话框打开'
      );
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage && showBaseImg`, 20000, '底图户型建好、「显示底图」开着');
      await t.eval(`STORE.flush()`); // awaitPromise：这份文档真进主存
      const big = await t.eval(
        `(()=>{const s=STORE.get(DOC_KEY)||''; let ls=null; try{ ls=localStorage.getItem(DOC_KEY); }catch(e){} return {len:s.length, mirrored: ls!==null, writes: STORE.stats().idbWrites};})()`
      );
      t.assert(
        'imgmove-big-doc-no-ls-mirror',
        big.len > 1.5e6 && big.len <= 2.5e6 && !big.mirrored,
        `文档 ${big.len} 字节（要在 1.5MB–2.5MB 之间）· LS 镜像=${big.mirrored}（要没有：只在主存里）· 主存写入 ${big.writes} 次`
      );
      const pid = await t.eval('PLAN_ID');
      const enterMove = async () => {
        if (!(await t.eval('wallEdit.on'))) {
          await t.click('#btnWallEdit');
          await t.waitFor('wallEdit.on', 6000, '进改户型');
        }
        await t.click('#btnUnderlayMenu');
        await t.waitFor(
          `getComputedStyle(document.querySelector('#underlayMenu')).display!=='none'`,
          5000,
          '底图 ▾ 展开'
        );
        await t.click('#btnImgMove');
        await t.waitFor('!!imgMove', 5000, '进「移动底图」');
      };
      const afterReload = async () => {
        await t.waitFor(
          `typeof DOC!=='undefined' && PLAN_ID===${JSON.stringify(pid)} && !!DOC.baseImage && !planArchiveUnknown.has(DOC_KEY)`,
          25000,
          '刷新后这份户型从主存读回来'
        );
        await t.waitFor(`STORE.lsGet('planner_imgoff_v1:'+PLAN_ID)===null`, 10000, '偏移写进文档、小键清掉');
        return t.eval(
          `[+DOC.baseImage.ox.toFixed(4), +DOC.baseImage.oy.toFixed(4), !!imgMove, +JSON.parse(STORE.get(DOC_KEY)).baseImage.ox.toFixed(4)]`
        );
      };

      await t.step('底图 ▾ → 真点「移动底图…」→ 真按 → ×3 → 50 ms 内真刷新（400ms 防抖还没写、主存更没有）');
      await enterMove();
      for (let i = 0; i < 3; i++) await t.key('ArrowRight', 'ArrowRight', 39);
      const moved1 = await t.eval(
        `[+DOC.baseImage.ox.toFixed(4), +DOC.baseImage.oy.toFixed(4), STORE.lsGet('planner_imgoff_v1:'+PLAN_ID)!==null]`
      );
      await t.reload();
      const after1 = await afterReload();
      t.assert(
        'imgmove-big-doc-nudge-survives-reload',
        moved1[0] > 0 &&
          moved1[2] &&
          Math.abs(after1[0] - moved1[0]) < 1e-6 &&
          Math.abs(after1[1] - moved1[1]) < 1e-6 &&
          after1[2] === false &&
          Math.abs(after1[3] - moved1[0]) < 1e-6,
        `3× → 挪到 ${JSON.stringify(moved1.slice(0, 2))} ft（小键在=${moved1[2]}）→ 50ms 内真刷新后 ${JSON.stringify(after1.slice(0, 2))}、存档里 ox ${after1[3]}、移动模式=${after1[2]}`
      );

      await t.step('再进「移动底图」→ 真按 ↓ ×2 → 真 Esc → 50 ms 内真刷新（Esc 写了文档，主存的事务还没提交）');
      await enterMove();
      await t.key('ArrowDown', 'ArrowDown', 40);
      await t.key('ArrowDown', 'ArrowDown', 40);
      await t.key('Escape', 'Escape', 27);
      const moved2 = await t.eval(`[+DOC.baseImage.ox.toFixed(4), +DOC.baseImage.oy.toFixed(4), !imgMove]`);
      await t.reload();
      const after2 = await afterReload();
      t.assert(
        'imgmove-big-doc-esc-survives-reload',
        moved2[1] > after1[1] &&
          moved2[2] &&
          Math.abs(after2[0] - moved2[0]) < 1e-6 &&
          Math.abs(after2[1] - moved2[1]) < 1e-6,
        `↓ ×2 + Esc 挪到 ${JSON.stringify(moved2.slice(0, 2))} ft（已退出=${moved2[2]}）→ 50ms 内真刷新后 ${JSON.stringify(after2.slice(0, 2))}`
      );
    },
  },
  {
    name: 'slant-partition',
    title:
      '斜外墙 + 隔墙（真实键鼠）：空白户型真鼠标画 16×12 ft 一圈和一道横隔墙 → 真拖右上圆点把右墙拉斜 → 真拖隔墙往下 / 往上：端头沿斜墙滑，两间面积都对、加起来 = 整层；真 ⌘Z 逐字节回去、真刷新还对',
    run: async (t) => {
      await t.step('空白户型：真鼠标画一圈 16×12 ft，再画一道横隔墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      await t.eval(`(()=>{ state.unit='cm'; })()`);
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9;for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);}return {x1,y1};})()`
      );
      const X = cv.x1 + 2,
        Y = cv.y1 + 2;
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      const chain = async (pts, n) => {
        for (const [a, b] of pts) await t.click(await t.planPoint(X + a, Y + b));
        if (pts.length === 2) await t.key('Enter', 'Enter', 13);
        await t.waitFor(`wallEdit.drawPts.length===0 && effWalls().length===${n}`, 6000, n + ' 段墙');
      };
      await chain(
        [
          [0, 0],
          [16, 0],
          [16, 12],
          [0, 12],
          [0, 0],
        ],
        4
      );
      await chain(
        [
          [0, 6],
          [16, 6],
        ],
        5
      );
      await t.click('#wtoolSeg button[data-t="select"]');
      const st = `(()=>{const K=0.092903, A=wnetSegs(), p=effWalls()[4], w=effWalls()[1], f=(p.y1-w.y1)/(w.y2-w.y1);
        return {rooms:effRooms().map(r=>+(roomArea(r)*K).toFixed(2)).sort((a,b)=>a-b), regs:roomRegionsAll().map(q=>+(q.area*K).toFixed(2)).sort((a,b)=>a-b),
          y:+(p.y1-${Y}).toFixed(2), gap:Math.abs(Math.max(p.x1,p.x2)-(w.x1+(w.x2-w.x1)*f))*30.48, u:undoRing.length, g:JSON.stringify([DOC.walls,DOC.rooms])};})()`;

      await t.step('选中右墙，真拖右上圆点往左 3 ft = 右墙变斜');
      await t.click(await t.planPoint(X + 16, Y + 3));
      await t.waitFor(`!!document.querySelector('.wEnd')`, 4000, '端点圆点');
      await t.drag(await t.planPoint(X + 16, Y), await t.planPoint(X + 13, Y), { steps: 8 });
      const a = await t.eval(st);
      const total = a.rooms.reduce((p, q) => p + q, 0);
      const same = (q) =>
        q.rooms.length === 2 && q.regs.length === 2 && q.rooms.every((v, i) => Math.abs(v - q.regs[i]) < 0.03);
      t.assert(
        'slant-setup',
        same(a) && a.gap < 1,
        `两间 ${a.rooms.join(' + ')} m² · 隔墙端头离斜墙 ${a.gap.toFixed(1)} cm`
      );
      const out = [];
      for (const d of [2, 3, -2, -3]) {
        await t.step(`真拖隔墙墙身 ${d > 0 ? '往下' : '往上'} ${Math.abs(d)} ft，再真 ⌘Z`);
        await t.drag(await t.planPoint(X + 4, Y + 6), await t.planPoint(X + 4, Y + 6 + d), { steps: 10 });
        const b = await t.eval(st);
        if (d === 3) await t.shot('slant-partition-down3');
        await t.key('z', 'KeyZ', 90, 4);
        const c = await t.eval(st);
        out.push([
          d,
          b.y,
          b.rooms.join('+'),
          b.gap,
          same(b),
          Math.abs(b.rooms[0] + b.rooms[1] - total) < 0.15,
          c.g === a.g,
        ]);
      }
      t.assert(
        'slant-partition-slides-both-ways',
        out.every((o) => Math.abs(o[1] - 6 - o[0]) < 0.05 && o[3] < 1 && o[4] && o[5] && o[6]),
        out.map((o) => `${o[0]} ft → ${o[2]} m²（端头差 ${o[3].toFixed(1)} cm，撤销一致=${o[6]}）`).join(' · ')
      );

      await t.step('再往下拖 2 ft，真刷新：两间还在、面积还对');
      await t.drag(await t.planPoint(X + 4, Y + 6), await t.planPoint(X + 4, Y + 8), { steps: 10 });
      const e = await t.eval(st);
      await t.reload();
      const f = await t.evalRetry(st, 15000, '刷新后的户型');
      t.assert(
        'slant-partition-survives-reload',
        same(e) && f.g === e.g && same(f),
        `刷新前 ${e.rooms.join(' + ')} · 刷新后 ${f.rooms.join(' + ')} m²`
      );
    },
  },
  {
    name: 's28g-rooms-auto',
    title:
      'S28g · S29-11 墙围合即成房间 + S28-33 键入长度（真实键鼠）：空白户型真鼠标点 16×12 ft 四个角再点回起点 = 收口 → 自动成「房间 1」且面积 = 净宽 × 净深 → 两点 + 真回车画一道隔墙 → 「房间 1 / 房间 2」、applyScheme(nordic).rooms=2 → 真 ⌘Z 一步墙和房间一起消失、真 ⌘⇧Z 回来 → 画墙时真打 4 0 0 回车 = 沿光标方向落下 400cm；真按 3 不切视图、真 Esc 只清数字；画房间的对角真双击不留起点',
    run: async (t) => {
      await t.step('新建空白户型 → 改户型 → 画墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '切到空白户型');
      await t.eval(`(()=>{ state.unit='cm'; })()`);
      const cv = await t.eval(
        `(()=>{const P=floorPts();let x1=1e9,y1=1e9;for(const q of P){x1=Math.min(x1,q[0]);y1=Math.min(y1,q[1]);}return {x1,y1};})()`
      );
      const X = cv.x1 + 2,
        Y = cv.y1 + 2;
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进入编辑');
      await t.click('#wtoolSeg button[data-t="wall"]');
      await t.waitFor(`wallEdit.tool==='wall'`, 5000, 'tool=wall');
      const st = `({w:effWalls().filter(s=>s._src==='u').length, r:effRooms().map(r=>[r.label, +(roomArea(r)*0.092903).toFixed(3)]), u:undoRing.length, n:wallEdit.drawPts.length, view:state.view, typed:wallEdit.typed||''})`;
      const a0 = await t.eval(st);

      await t.step('真鼠标点 16×12 的四个角，再点回起点 = 收口 → 自动成「房间 1」');
      for (const [a, b] of [
        [0, 0],
        [16, 0],
        [16, 12],
        [0, 12],
        [0, 0],
      ])
        await t.click(await t.planPoint(X + a, Y + b));
      await t.waitFor(
        `wallEdit.drawPts.length===0 && effWalls().filter(s=>s._src==='u').length===4`,
        6000,
        '收口成 4 段墙'
      );
      const a1 = await t.eval(st);
      const th = await t.eval(`(effWalls().filter(s=>s._src==='u')[0].wd||6.5)/S`); // 画出来的墙厚（ft）
      const want1 = (16 - th) * (12 - th) * 0.092903;
      t.assert(
        's28g-closed-walls-make-room',
        a1.w === 4 &&
          a1.r.length === 1 &&
          a1.r[0][0] === '房间 1' &&
          Math.abs(a1.r[0][1] - want1) < 0.1 &&
          a1.u === a0.u + 1,
        `墙 ${a1.w} · 房间 ${JSON.stringify(a1.r)}（净面积要 ${want1.toFixed(2)} m²）· 撤销环 +${a1.u - a0.u}`
      );
      await t.shot('s28g-room-auto');

      await t.step('两点 + 真回车画隔墙 → 房间 1 / 房间 2；applyScheme(nordic).rooms=2');
      await t.click(await t.planPoint(X + 8, Y));
      await t.click(await t.planPoint(X + 8, Y + 12));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`effWalls().filter(s=>s._src==='u').length===5`, 6000, '隔墙加上');
      const a2 = await t.eval(st);
      const dry = await t.eval(`applyScheme('nordic','all','fill',true)`);
      const each = (8 - th) * (12 - th) * 0.092903;
      t.assert(
        's28g-partition-second-room',
        a2.w === 5 &&
          a2.r.length === 2 &&
          a2.r
            .map((x) => x[0])
            .sort()
            .join('/') === '房间 1/房间 2' &&
          a2.r.every((x) => Math.abs(x[1] - each) < 0.1) &&
          dry.rooms === 2 &&
          a2.u === a1.u + 1,
        `墙 ${a2.w} · 房间 ${JSON.stringify(a2.r)}（各要 ${each.toFixed(2)} m²）· applyScheme(nordic).rooms=${dry.rooms} · 撤销环 +${a2.u - a1.u}`
      );
      await t.shot('s28g-two-rooms');

      await t.step('真 ⌘Z 一步：隔墙和「房间 2」一起消失 → 真 ⌘⇧Z 回来');
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`effWalls().filter(s=>s._src==='u').length===4`, 6000, '撤掉隔墙');
      const a3 = await t.eval(st);
      await t.key('Z', 'KeyZ', 90, 12);
      await t.waitFor(`effWalls().filter(s=>s._src==='u').length===5`, 6000, '重做');
      const a4 = await t.eval(st);
      t.assert(
        's28g-undo-wall-and-room-together',
        a3.w === 4 && a3.r.length === 1 && Math.abs(a3.r[0][1] - want1) < 0.1 && a4.w === 5 && a4.r.length === 2,
        `⌘Z：墙 ${a3.w} 房间 ${JSON.stringify(a3.r)} · ⌘⇧Z：墙 ${a4.w} 房间 ${a4.r.length}`
      );

      await t.step('画墙：点起点，光标往右，真打 4 0 0 回车 = 400cm；真按 3 视图不变；真 Esc 只清数字；回车收口');
      const sx = X + 1,
        sy = Y + 13.2;
      await t.click(await t.planPoint(sx, sy));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '起点');
      const hp = await t.planPoint(sx + 6, sy + 0.2);
      await t.mouse('mouseMoved', hp.x, hp.y);
      for (const [k, c, v] of [
        ['4', 'Digit4', 52],
        ['0', 'Digit0', 48],
        ['0', 'Digit0', 48],
      ])
        await t.key(k, c, v);
      const b0 = await t.eval(st);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '回车落下一点');
      const seg = await t.eval(
        `(()=>{const p=wallEdit.drawPts; return [Math.hypot(p[1][0]-p[0][0], p[1][1]-p[0][1])*30.48, Math.abs(p[1][1]-p[0][1])];})()`
      );
      await t.key('3', 'Digit3', 51);
      const b1 = await t.eval(st);
      await t.key('Escape', 'Escape', 27);
      const b2 = await t.eval(st);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '收口');
      const last = await t.eval(
        `(()=>{const ws=effWalls().filter(s=>s._src==='u'), s=ws[ws.length-1]; return Math.hypot(s.x2-s.x1, s.y2-s.y1)*30.48;})()`
      );
      t.assert(
        's28g-typed-length-no-view-switch',
        b0.typed === '400' &&
          Math.abs(seg[0] - 400) <= 0.5 &&
          seg[1] < 1e-6 &&
          b1.view === '2d' &&
          b1.typed === '3' &&
          b1.n === 2 &&
          b2.typed === '' &&
          b2.n === 2 &&
          Math.abs(last - 400) <= 0.5,
        `打「${b0.typed}」回车 → 一段 ${seg[0].toFixed(2)} cm（水平）· 真按 3：视图 ${b1.view}、数字「${b1.typed}」· Esc 后数字「${b2.typed}」链 ${b2.n} 点 · 收口后墙长 ${last.toFixed(2)} cm`
      );
      await t.shot('s28g-typed-length');

      await t.step(
        '复核第 2 轮：真打 3 0 0 后真双击收尾 = 只加一段 300cm；右墙长真打 430 回车 → 真 ⌘Z → 再真打 430 回车，两次面积一样'
      );
      await t.click(await t.planPoint(X + 19, Y + 1));
      const dp = await t.planPoint(X + 19, Y + 7);
      await t.mouse('mouseMoved', dp.x, dp.y);
      for (const [k, c, v] of [
        ['3', 'Digit3', 51],
        ['0', 'Digit0', 48],
        ['0', 'Digit0', 48],
      ])
        await t.key(k, c, v);
      const n0 = (await t.eval(st)).w;
      for (const cc of [1, 2]) {
        await t.mouse('mousePressed', dp.x, dp.y, { button: 'left', buttons: 1, clickCount: cc });
        await t.mouse('mouseReleased', dp.x, dp.y, { button: 'left', buttons: 0, clickCount: cc });
      }
      await t.waitFor(`wallEdit.drawPts.length===0`, 5000, '双击收口');
      const dbl = await t.eval(
        `(()=>{const ws=effWalls().filter(s=>s._src==='u'), s=ws[ws.length-1]; return [ws.length, Math.hypot(s.x2-s.x1, s.y2-s.y1)*30.48];})()`
      );
      await t.click('#wtoolSeg button[data-t="select"]');
      // 屋外这两段先真 ⌘Z 撤掉：改长会停在不相连的墙前面
      await t.key('z', 'KeyZ', 90, 4);
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`effWalls().filter(s=>s._src==='u').length===5`, 5000, '撤掉屋外两段');
      const setLen = async () => {
        await t.click(await t.planPoint(X + 16, Y + 3));
        await t.eval(`(()=>{wallEdit.lenFix=0; fillLenCtl();})()`);
        await t.type('#wLen', '430');
        await t.key('Enter', 'Enter', 13);
        await t.waitFor(`Math.abs(selSegLen()*30.48-430)<1`, 5000, '右墙改成 430');
        return t.eval(
          `({a:effRooms().map(r=>+(roomArea(r)*0.092903).toFixed(2)), g:roomRegionsAll().map(q=>q.area*0.092903)})`
        );
      };
      const e1 = await setLen();
      await t.eval(`document.activeElement && document.activeElement.blur()`);
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`effWalls().every(s=>Math.max(s.y1,s.y2)<${Y + 12.05})`, 5000, '撤销');
      const e2 = await setLen();
      t.assert(
        's28g-typed-dblclick-and-redo-edit',
        dbl[0] === n0 + 1 &&
          Math.abs(dbl[1] - 300) < 0.5 &&
          e1.a.length === 2 &&
          JSON.stringify(e1.a) === JSON.stringify(e2.a) &&
          e2.a.every((a) => e2.g.some((g) => Math.abs(g - a) < 0.05)) &&
          e2.a[0] > each + 0.5,
        `双击：墙 +${dbl[0] - n0} 段 ${dbl[1].toFixed(1)} cm · 改 430：${e1.a.join(' / ')} m² → ⌘Z 再改一次：${e2.a.join(' / ')} m²`
      );

      await t.step('复核第 3 轮：画房间，对角真双击 → 不留起点；接着在屋里真点一下 = 新的第一个角，不多出墙');
      await t.eval(`document.activeElement && document.activeElement.blur()`);
      await t.click('#wtoolSeg button[data-t="rect"]');
      await t.waitFor(`wallEdit.tool==='rect'`, 5000, 'tool=rect');
      const w0 = (await t.eval(st)).w;
      await t.click(await t.planPoint(X + 1.5, Y + 2));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '第一个角');
      const q2 = await t.planPoint(X + 6, Y + 7);
      await t.mouse('mouseMoved', q2.x, q2.y);
      for (const cc of [1, 2]) {
        await t.mouse('mousePressed', q2.x, q2.y, { button: 'left', buttons: 1, clickCount: cc });
        await t.mouse('mouseReleased', q2.x, q2.y, { button: 'left', buttons: 0, clickCount: cc });
      }
      await t.waitFor(`effWalls().filter(s=>s._src==='u').length===${w0 + 4}`, 5000, '四面墙');
      const r1 = await t.eval(st);
      await t.click(await t.planPoint(X + 3.5, Y + 4));
      const r2 = await t.eval(st);
      await t.key('Escape', 'Escape', 27);
      t.assert(
        's28g-rect-dblclick-no-leftover',
        r1.n === 0 && r1.r.length === 3 && r2.w === w0 + 4 && r2.n === 1 && r2.r.length === 3,
        `双击后留下 ${r1.n} 个点、房间 ${r1.r.length} 间 · 再点一下：墙 ${r2.w - w0}（要 4）、起点 ${r2.n} 个、房间 ${r2.r.length} 间`
      );
    },
  },
  {
    name: 's28g-baseimg-manage',
    title:
      'S28g · S28-23 / S29-12 底图管理（真实键鼠）：真选一张照片 → 标定框真点两点、单位英尺真打 20\'0" = 6.096 m；换成米真打 610 → 读数标红、提示「你是不是填的 cm」、一键按 6.10 m → 导入 → 空状态卡「照着底图描外墙」且不盖画布中心、有比例尺 → 改户型 → 底图 ▾ 真点透明度滑块（一步撤销）、真点「画墙时吸附图上的墙线」= #trace 只在改户型里 → 真点「删除底图…」两下、真 ⌘Z 回来 → 真刷新：透明度与底图都还在',
    run: async (t) => {
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const dir = t.tmpPack('s28g-baseimg-dir.json', {})[0].replace(/\/[^/]+$/, '');
      const img = new PNG({ width: 300, height: 200 });
      for (let i = 0; i < img.data.length; i += 4) {
        const x = (i / 4) % 300,
          y = Math.floor(i / 4 / 300);
        const edge = x < 12 || x >= 288 || y < 12 || y >= 188;
        img.data[i] = edge ? 20 : 235;
        img.data[i + 1] = edge ? 20 : 235;
        img.data[i + 2] = edge ? 20 : 235;
        img.data[i + 3] = 255;
      }
      const imgPath = dir + '/s28g-plan.png';
      fs.writeFileSync(imgPath, PNG.sync.write(img));

      await t.step('文件 ▾ → 真选一张照片 → 标定：真点图上两点、英尺单位真打 20\'0"');
      await ensureProTools(t);
      await t.setFiles('#fileImg', [imgPath]);
      await t.waitFor(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`, 8000, '底图对话框打开');
      const pr = await t.rectOf('#imgPrev');
      const cw = await t.eval(`document.querySelector('#imgPrev').getBoundingClientRect().width`);
      await t.click({ x: pr.x - cw * 0.3, y: pr.y });
      await t.click({ x: pr.x + cw * 0.3, y: pr.y });
      await t.waitFor(`_imgPending && _imgPending.pts.length===2`, 5000, '两个标定点');
      await t.eval(
        `(()=>{const u=document.querySelector('#imgDistU'); u.value='ftin'; u.dispatchEvent(new Event('change'));})()`
      );
      await t.type('#imgDist', '20\'0"');
      const c1 = await t.eval(
        `({m:imgDistMeters(), lbl:document.querySelector('#imgScaleLbl').textContent, bad:document.querySelector('#imgScaleLbl').classList.contains('bad'), warn:getComputedStyle(document.querySelector('#imgDistWarn')).display})`
      );
      t.assert(
        's28g-calib-ftin-parsed',
        Math.abs(c1.m - 6.096) < 1e-9 && !c1.bad && c1.warn === 'none' && /整图 ≈/.test(c1.lbl),
        `真打 20'0" → ${c1.m} m · 读数「${c1.lbl}」标红=${c1.bad} · 警示=${c1.warn}`
      );

      await t.step('单位换成米、真打 610 → 读数标红 + 「你是不是填的 cm」+ 一键按 6.10 m');
      await t.eval(
        `(()=>{const u=document.querySelector('#imgDistU'); u.value='m'; u.dispatchEvent(new Event('change'));})()`
      );
      await t.type('#imgDist', '610');
      const c2 = await t.eval(
        `({bad:document.querySelector('#imgScaleLbl').classList.contains('bad'), warn:getComputedStyle(document.querySelector('#imgDistWarn')).display, txt:document.querySelector('#imgDistWarn .t').textContent, btn:document.querySelector('#imgDistFix').textContent})`
      );
      await t.shot('s28g-calib-610-warn');
      await t.click('#imgDistFix');
      const c3 = await t.eval(
        `({v:document.querySelector('#imgDist').value, u:document.querySelector('#imgDistU').value, m:imgDistMeters(), warn:getComputedStyle(document.querySelector('#imgDistWarn')).display})`
      );
      t.assert(
        's28g-calib-cm-mistake-one-click',
        c2.bad &&
          c2.warn !== 'none' &&
          /cm/.test(c2.txt) &&
          /6\.10 m/.test(c2.btn) &&
          c3.v === '6.10' &&
          c3.u === 'm' &&
          Math.abs(c3.m - 6.1) < 1e-9 &&
          c3.warn === 'none',
        `610 → 标红=${c2.bad} 提示「${c2.txt.slice(0, 40)}…」按钮「${c2.btn}」→ 一键后框「${c3.v}」单位 ${c3.u} = ${c3.m} m，警示 ${c3.warn}`
      );

      await t.step('导入 → 空状态卡「照着底图描外墙」不盖画布中心；画布角上有比例尺');
      await t.eval(`(()=>{const c=document.querySelector('#imgAutoChk'); if(c.checked) c.click();})()`); // 这条流程考的是手描
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage && showBaseImg`, 8000, '底图户型建好');
      const e1 = await t.eval(
        `(()=>{const c=document.querySelector('#emptyCard'), r=c.getBoundingClientRect(), s=document.querySelector('#svg2d').getBoundingClientRect(), cx=s.left+s.width/2, cy=s.top+s.height/2;
          return {disp:getComputedStyle(c).display, title:document.querySelector('#ecTitle').textContent, btn:document.querySelector('#ecDraw').textContent, inside: r.left<=cx&&cx<=r.right&&r.top<=cy&&cy<=r.bottom, w:r.width, sb:!!document.querySelector('#scaleBar'), grid:!!document.querySelector('#bgGrid'), mpp:+DOC.baseImage.mPerPx.toFixed(5)};})()`
      );
      t.assert(
        's28g-emptycard-trace-wording',
        e1.disp === 'flex' &&
          e1.title === '照着底图描外墙' &&
          e1.btn === '开始描墙' &&
          !e1.inside &&
          e1.w >= 8 &&
          e1.sb &&
          !e1.grid,
        `卡「${e1.title}」按钮「${e1.btn}」· 盖住画布中心=${e1.inside} · 比例尺=${e1.sb} 网格=${e1.grid} · mPerPx ${e1.mpp}`
      );
      await t.shot('s28g-after-import');

      await t.step('改户型 → 底图 ▾ 真点透明度滑块中点 → 底图变 55%、一步撤销');
      await t.click('#ecDraw');
      await t.waitFor(`wallEdit.on && wallEdit.tool==='wall'`, 5000, '开始描墙');
      const u0 = await t.eval(`undoRing.length`);
      await t.click('#baseImgOp');
      const o1 = await t.eval(
        `(()=>{const im=document.querySelector('#svg2d image[href^="data:image"]'); return {op:im && im.getAttribute('opacity'), doc:DOC.baseImage.opacity, u:undoRing.length, lbl:document.querySelector('#baseImgOpV').textContent};})()`
      );
      t.assert(
        's28g-opacity-slider',
        o1.op === '0.55' && o1.doc === 0.55 && o1.u === u0 + 1 && o1.lbl === '55%',
        `真点滑块中点：图上 opacity=${o1.op} · 文档 ${o1.doc} · 读数「${o1.lbl}」· 撤销环 ${u0}→${o1.u}`
      );
      await t.shot('s28g-opacity-55');

      await t.step(
        '底图 ▾ 真点「移动底图…」→ 真 → 键微调、真 Esc：只结束移动、还在改户型；再开着它真点「画墙」→ 第一下就落点'
      );
      await t.click('#btnImgMove');
      await t.waitFor(`!!imgMove`, 5000, '进「移动底图」');
      await t.key('ArrowRight', 'ArrowRight', 39);
      await t.key('Escape', 'Escape', 27);
      const mv1 = await t.eval(`({on:wallEdit.on, area:wallEdit.area, mv:!!imgMove})`);
      // 带 nativeVirtualKeyCode 的 → / Esc 会把页面变成 hidden（AGENTS §11），鼠标事件要压 5 秒才到、菜单可能先收了 → 先切回前台再点
      await t.cdp('Page.bringToFront');
      await t.waitFor(`document.visibilityState==='visible'`, 5000, '页面回到前台');
      await t.eval(
        `new Promise(r=>{ const T=setTimeout(r,1500); requestAnimationFrame(()=>requestAnimationFrame(()=>{ clearTimeout(T); r(); })); })`
      );
      if (await t.eval(`openMenuId==='btnUnderlayMenu'`)) {
        await t.click('#btnUnderlayMenu'); // 真点一下收起；下面的点击会重新打开它
        await t.waitFor(`openMenuId!=='btnUnderlayMenu'`, 8000, '底图菜单收起');
      }
      await t.click('#btnImgMove');
      await t.waitFor(`!!imgMove`, 5000, '再进「移动底图」');
      await t.click('#wtoolSeg button[data-t="wall"]');
      const bp = await t.eval(`[DOC.baseImage.ox+4, DOC.baseImage.oy+4]`);
      await t.click(await t.planPoint(bp[0], bp[1]));
      const mv2 = await t.eval(`({mv:!!imgMove, n:wallEdit.drawPts.length})`);
      await t.key('Escape', 'Escape', 27);
      t.assert(
        's28g-imgmove-esc-stays-in-build',
        mv1.on && mv1.area === 'build' && !mv1.mv && !mv2.mv && mv2.n === 1,
        `Esc 后 改户型=${mv1.on}（${mv1.area}）移动底图=${mv1.mv} · 换到画墙后 移动底图=${mv2.mv}、第一下落点 ${mv2.n}`
      );

      await t.step('底图 ▾ 真点「画墙时吸附图上的墙线」→ #trace 只在改户型里：回摆家具就没有');
      /* 导入时「画墙时吸附图上的墙线」缺省勾着 → 特征线在导入那一步就提好并开着（showTrace=true）；只在没开着时才真点一下菜单项 */
      const trWasOn = await t.eval(`showTrace===true`);
      if (!trWasOn) await t.click('#btnTrace');
      const trOk = await t
        .waitFor(`showTrace===true`, 15000, '特征线提好')
        .then(() => true)
        .catch(() => false);
      const trInfo = await t.eval(
        `({st:showTrace, cache:!!_traceCache, head:(DOC.baseImage&&DOC.baseImage.data||'').slice(0,22), w:DOC.baseImage&&DOC.baseImage.w, on:document.querySelector('#btnTrace').classList.contains('on'), toast:(document.querySelector('#toast')||{}).textContent||''})`
      );
      const tr1 = await t.eval(`!!document.querySelector('#svg2d #trace')`);
      await t.click('#btnWallEdit');
      await t.waitFor(`!wallEdit.on`, 5000, '回摆家具');
      const tr2 = await t.eval(`!!document.querySelector('#svg2d #trace')`);
      const exp = await t.eval(
        `(()=>{const c=export2DClone(); return {trace:!!c.querySelector('#trace'), img:!!c.querySelector('image[href^="data:image"]')};})()`
      );
      t.assert(
        's28g-trace-only-in-build',
        trOk && tr1 && !tr2 && !exp.trace && exp.img,
        `导入时已提好=${trWasOn} 特征线开着=${trOk}（${JSON.stringify(trInfo)}）· 改户型里 #trace=${tr1} · 摆家具里 #trace=${tr2} · 导出克隆 #trace=${exp.trace} 底图=${exp.img}`
      );

      await t.step('改户型 → 底图 ▾ 真点「删除底图…」两下 → 底图没了 → 真 ⌘Z 回来 → 真刷新：透明度 55% 和底图都在');
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '进改户型');
      await t.click('#btnImgDel');
      const d1 = await t.eval(
        `({armed:/再点一次/.test(document.querySelector('#btnImgDel').textContent), has:!!DOC.baseImage})`
      );
      await t.click('#btnImgDel');
      await t.waitFor(`!DOC.baseImage`, 5000, '底图删掉');
      const d2 = await t.eval(
        `({has:!!DOC.baseImage, img:!!document.querySelector('#svg2d image[href^="data:image"]'), u:undoRing.length})`
      );
      await t.key('z', 'KeyZ', 90, 4);
      await t.waitFor(`!!DOC.baseImage`, 5000, '⌘Z 底图回来');
      const d3 = await t.eval(`({has:!!DOC.baseImage, op:DOC.baseImage && DOC.baseImage.opacity})`);
      t.assert(
        's28g-delete-baseimg-two-step-undo',
        d1.armed && d1.has && !d2.has && !d2.img && d3.has && d3.op === 0.55,
        `第一下只亮确认=${d1.armed} · 第二下删掉=${!d2.has}（图上 image=${d2.img}）· ⌘Z 回来=${d3.has}（透明度 ${d3.op}）`
      );
      await t.reload();
      await t.waitFor(`typeof DOC!=='undefined' && DOC && !!DOC.baseImage`, 15000, '刷新后底图在');
      const r1 = await t.eval(
        `({op:DOC.baseImage.opacity, shown:!!document.querySelector('#svg2d image[href^="data:image"]'), attr:(document.querySelector('#svg2d image[href^="data:image"]')||{getAttribute(){return null}}).getAttribute('opacity'), valid:SCHEMA.Project.validate(DOC).length})`
      );
      t.assert(
        's28g-opacity-survives-reload',
        r1.op === 0.55 && r1.shown && r1.attr === '0.55' && r1.valid === 0,
        `刷新后 opacity=${r1.op} · 图上 ${r1.attr} · validate 错 ${r1.valid}`
      );
    },
  },
  {
    name: 'novice-lengths',
    title:
      "新手走查 · 尺寸输入（真实键鼠）：设置里点「英尺」→ 新建空白户型 → 画墙真打 19'6\" / 26' 回车 = 那么长、光标旁写着单位 → 墙厚框打 6in、窗宽打 4'、打错字 / 超范围都说明原因 → 真刷新、再新建一份：单位和面积还是英尺 → 导入照片：填了距离没点两点被拦住、26 当成米时问是不是英尺并一键改",
    run: async (t) => {
      const typeKeys = async (str) => {
        for (const c of str)
          await t.key(c, c === "'" || c === '"' ? 'Quote' : /\d/.test(c) ? 'Digit' + c : 'Key', c.charCodeAt(0));
      };
      const tip = `document.querySelector('#toast') ? document.querySelector('#toast').textContent : ''`;
      // 点进框里、全选、真打字、回车：和人改一个数一样（框里原来的数还在）
      const fill = async (sel, v) => {
        await t.click(sel);
        await t.eval(`new Promise(r=>setTimeout(r, 300))`); // 收口之后右栏还会重排一次，等它排完再打字
        await t.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); e.focus(); e.select();})()`);
        await t.cdp('Input.insertText', { text: v });
        await t.key('Enter', 'Enter', 13);
      };
      await t.step('⚙ → 英尺；新建空白户型 → 画墙');
      await ensureProTools(t);
      await t.click('#unitSeg button[data-u="ft"]');
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      const u0 = await t.eval(`state.unit`);
      const o = await t.eval(
        `(()=>{const P=floorPts();return {x:Math.min(...P.map(p=>p[0]))+2, y:Math.min(...P.map(p=>p[1]))+2};})()`
      );
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '改户型');
      await t.click('#wtoolSeg button[data-t="wall"]');

      await t.step("点起点，光标往右，真打 19'6\" 回车；再往下打 12' 回车");
      await t.click(await t.planPoint(o.x, o.y));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '起点');
      const h = await t.planPoint(o.x + 6, o.y + 0.1);
      await t.mouse('mouseMoved', h.x, h.y);
      await typeKeys('19\'6"');
      const near = await t.eval(`[...document.querySelectorAll('#wedit text')].map(e=>e.textContent).join('|')`);
      await t.shot('novice-typed');
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===2`, 5000, '第一段');
      const h2 = await t.planPoint(o.x + 19.5, o.y + 5);
      await t.mouse('mouseMoved', h2.x, h2.y);
      await typeKeys('3x');
      await t.key('Escape', 'Escape', 27);
      await typeKeys("12'");
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`wallEdit.drawPts.length===3`, 5000, '第二段');
      const L = await t.eval(
        `(()=>{const p=wallEdit.drawPts; return [1,2].map(i=>+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]).toFixed(2));})()`
      );
      await t.key('Enter', 'Enter', 13);
      t.assert(
        'novice-typed-feet-inches',
        u0 === 'ft' && L[0] === 19.5 && L[1] === 12 && near.includes('19\'6"') && near.includes('='),
        `新户型单位 ${u0} · 光标旁「${near}」· 两段 ${L} ft`
      );

      await t.step("墙厚打 6in；加窗：窗宽打 4'、打 abc、打 50'");
      await fill('#wThick', '6in');
      await t.eval(`document.activeElement.blur()`);
      const th = await t.eval(
        `[wThickCm(), document.querySelector('#wThick').lenText(), document.querySelector('#wThick').parentElement.textContent]`
      );
      await t.click('#wtoolSeg button[data-t="win"]');
      const put = async (v) => {
        await fill('#waW', v);
        return t.eval(`[+(winToolVals().w).toFixed(2), document.querySelector('#waW').lenText(), ${tip}]`);
      };
      const w1 = await put("4'"),
        w2 = await put('abc'),
        w3 = await put("50'");
      const pre = await t.eval(`[...document.querySelector('#waPreset').options].map(o=>o.textContent).join(' / ')`);
      await t.shot('novice-window-fields');
      t.assert(
        'novice-fields-in-chosen-unit',
        Math.abs(th[0] - 15.24) < 0.06 &&
          th[1] === '6' &&
          /in/.test(th[2]) &&
          w1[0] === 4 &&
          w1[1] === '48' &&
          !/cm/.test(pre) &&
          /″/.test(pre),
        `墙厚 ${th[0]} cm 显示「${th[1]}」${th[2].trim()} · 窗宽 ${w1[0]} ft 显示「${w1[1]}」· 预设 ${pre}`
      );
      t.assert(
        'novice-bad-and-clamped-say-why',
        w2[0] === 4 &&
          /认不出「abc」/.test(w2[2]) &&
          Math.abs(w3[0] - 600 / 30.48) < 0.01 &&
          /50'/.test(w3[2]) &&
          /已按/.test(w3[2]),
        `abc → 仍 ${w2[0]} ft「${w2[2]}」· 50' → ${w3[0]} ft「${w3[2]}」`
      );

      await t.step('真刷新 → 单位、面积还是英尺');
      await t.reload();
      const r = await t.evalRetry(
        `({u:state.unit, on:document.querySelector('#unitSeg button.on').dataset.u, a:fmtArea(100)})`
      );
      t.assert('novice-unit-survives-reload', r.u === 'ft' && r.on === 'ft' && r.a === '100 sq ft', JSON.stringify(r));

      await t.step('导入照片：先填距离不点图 → 拦住；点两点、填 26（米）→ 问是不是英尺 → 一键改');
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const img = new PNG({ width: 400, height: 300 });
      img.data.fill(230);
      const file = t.tmpPack('novice-dir.json', {})[0].replace(/\/[^/]+$/, '') + '/novice-plan.png';
      fs.writeFileSync(file, PNG.sync.write(img));
      await t.setFiles('#fileImg', [file]);
      await t.waitFor(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`, 8000, '底图对话框');
      const defU = await t.eval(`document.querySelector('#imgDistU').value`);
      const id0 = await t.eval(`PLAN_ID`);
      await t.type('#imgDist', '26');
      await t.click('#imgOk');
      const b1 = await t.eval(
        `({open:getComputedStyle(document.querySelector('#imgModal')).display!=='none', same:PLAN_ID===${JSON.stringify(id0)}, why:document.querySelector('#imgDistWarn .t').textContent})`
      );
      t.assert(
        'novice-import-needs-two-points',
        defU === 'ftin' && b1.open && b1.same && /两头/.test(b1.why),
        `缺省单位 ${defU} ·「${b1.why}」`
      );
      const pr = await t.rectOf('#imgPrev');
      await t.click({ x: pr.x - pr.w * 0.45, y: pr.y });
      await t.click({ x: pr.x + pr.w * 0.45, y: pr.y });
      await t.eval(
        `(()=>{const u=document.querySelector('#imgDistU'); u.value='m'; u.dispatchEvent(new Event('change'));})()`
      );
      const q = `({lbl:document.querySelector('#imgScaleLbl').textContent, why:document.querySelector('#imgDistWarn .t').textContent, shown:getComputedStyle(document.querySelector('#imgDistWarn')).display!=='none', btn:document.querySelector('#imgDistFix').textContent, m:imgDistMeters()})`;
      const a1 = await t.eval(q);
      await t.shot('novice-import-ask-feet');
      await t.click('#imgOk');
      const stay = await t.eval(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`);
      await t.click('#imgDistFix');
      const a2 = await t.eval(q);
      t.assert(
        'novice-import-asks-feet',
        a1.shown && /英尺/.test(a1.why) && /×/.test(a1.lbl) && stay && !a2.shown && Math.abs(a2.m - 26 * 0.3048) < 1e-6,
        `「${a1.lbl}」「${a1.why}」· 直接点导入先拦一次=${stay} · 一键「${a1.btn}」→ ${a2.m.toFixed(2)} m`
      );
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage`, 8000, '导入');
    },
  },
  {
    name: 's30-edit',
    title:
      '用惯专业工具的人 · 改户型（真实键鼠，英尺）：长度框键入 36 / 30 / 25 / 25.5 / 12.25 读回同一个数 → 洁具 / 楼梯不写厘米 → 点浴缸背后墙的中线 = 选中墙、点浴缸里面 = 浴缸 → ⌘D 复制洁具 / 窗 / 门、放不下说原因、⌘Z 一步撤掉',
    run: async (t) => {
      const wait = (ms) => t.eval(`new Promise(r=>setTimeout(r, ${ms}))`);
      const fill = async (sel, v) => {
        await t.click(sel);
        await wait(150);
        await t.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); e.focus(); e.select();})()`);
        await t.cdp('Input.insertText', { text: v });
        await t.key('Enter', 'Enter', 13);
        await t.eval(`document.activeElement && document.activeElement.blur()`);
        await wait(60);
        await t.eval(`wallEdit.sel && updateWallBarFromSel()`); // 离开再选中它：框里是从存档读回来的数
        return t.eval(
          `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); return e.lenText ? e.lenText() : e.value;})()`
        );
      };
      const msg = () => t.eval(`document.querySelector('#wMsg').textContent`);
      const sel = () => t.eval(`wallEdit.sel ? wallEdit.sel.kind+':'+wallEdit.sel.id : ''`);
      const mod = 4; // Meta
      const cmdD = () => t.key('d', 'KeyD', 68, mod);

      await t.step('英尺 → 空白户型 → 真点两个对角画一间房');
      await ensureProTools(t);
      await t.click('#unitSeg button[data-u="ft"]');
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      const o = await t.eval(
        `(()=>{const P=floorPts();return {x:Math.min(...P.map(p=>p[0]))+2, y:Math.min(...P.map(p=>p[1]))+2};})()`
      );
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '改户型');
      const bad = [];
      const same = async (id, v) => {
        const got = await fill(id, v);
        if (got !== v) bad.push(`${id} ${v}→${got}`);
      };
      await t.click('#wtoolSeg button[data-t="wall"]');
      await same('#wThick', '4.5');
      await t.click('#wtoolSeg button[data-t="rect"]');
      await t.click(await t.planPoint(o.x, o.y));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '第一个角');
      await t.click(await t.planPoint(o.x + 15, o.y + 11));
      await t.waitFor(`effRooms().length===1`, 6000, '围成一间');
      const R = await t.eval(`(()=>{const b=polyBB(effRooms()[0].poly); return {x0:b[0],y0:b[1],x1:b[2],y1:b[3]};})()`);

      await t.step('加窗：窗宽 / 窗台 / 窗高键入整英寸和 1/4 英寸');
      await t.click('#wtoolSeg button[data-t="win"]');
      for (const [id, v] of [
        ['#waW', '30'],
        ['#waSill', '36'],
        ['#waH', '42.25'],
      ])
        await same(id, v);
      await t.click(await t.planPoint(R.x0 + 4, R.y0 - 0.15));
      await t.waitFor(`!!winSelEnt()`, 5000, '开窗');
      for (const v of ['36', '30', '31.5', '28.25']) await same('#wWinSill', v);
      for (const v of ['41', '36']) await same('#wWinH', v);
      await t.shot('s30-window-inches');
      const win0 = await t.eval(
        `(()=>{const e=winSelEnt(); e.frost=true; e.curtain={style:'roller', color:'#aabbcc'}; geoChanged(); return JSON.parse(JSON.stringify(e));})()`
      );

      await t.step('⌘D：窗复制到同一面墙；⌘Z 撤掉');
      const nW = await t.eval(`DOC.windows.length`);
      await cmdD();
      const w1 = await t.eval(
        `(()=>{const e=winSelEnt(); return {n:DOC.windows.length, e:e&&JSON.parse(JSON.stringify(e)), valid:SCHEMA.Project.validate(DOC).length===undefined || SCHEMA.Project.validate(DOC).length===0, run:e?wallRunOf(e.id).segs.map(s=>s.id):[]};})()`
      );
      await t.shot('s30-dup-window');
      const okW =
        w1.n === nW + 1 &&
        !!w1.e &&
        w1.e.id !== win0.id &&
        /^n/.test(w1.e.id) &&
        w1.run.includes(win0.id) &&
        ['sill', 'head', 'style', 'frost', 'frame'].every((k) => w1.e[k] === win0[k]) &&
        JSON.stringify(w1.e.curtain) === JSON.stringify(win0.curtain) &&
        Math.abs(Math.hypot(w1.e.geom.x2 - w1.e.geom.x1, w1.e.geom.y2 - w1.e.geom.y1) - 2.5) < 0.01;
      await t.key('z', 'KeyZ', 90, mod);
      const wU = await t.eval(`DOC.windows.length`);
      t.assert('s30-dup-window', okW && wU === nW, JSON.stringify(w1) + ` · 撤销后 ${wU}/${nW} · ${await msg()}`);

      await t.step('门：左墙放一扇 → ⌘D；短墙放不下 → 说原因');
      await t.click('#wtoolSeg button[data-t="door"]');
      await t.click(await t.planPoint(R.x0 - 0.15, R.y0 + 2.6));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='door'`, 5000, '放门');
      await t.eval(
        `(()=>{const d=entById(wallEdit.sel.id); d.h=7; d.side=-1; d.hinge=1; geoChanged(); updateWallBarFromSel();})()`
      );
      for (const v of ['32', '32.25', '30']) await same('#dWidth', v);
      const d0 = await t.eval(`JSON.parse(JSON.stringify(entById(wallEdit.sel.id)))`);
      await cmdD();
      const d1 = await t.eval(`({n:DOC.doors.length, e:JSON.parse(JSON.stringify(entById(wallEdit.sel.id)))})`);
      await t.shot('s30-dup-door');
      const before = await t.eval(`JSON.stringify([DOC.doors,DOC.walls])`);
      await cmdD();
      const m2 = await msg();
      const d2 = await t.eval(`DOC.doors.length`);
      let full = d2 === 2 && (await t.eval(`JSON.stringify([DOC.doors,DOC.walls])`)) === before;
      let why = m2;
      if (!full) {
        await cmdD();
        why = await msg();
        full = (await t.eval(`DOC.doors.length`)) === d2;
      }
      t.assert(
        's30-dup-door',
        d1.n === 2 &&
          d1.e.id !== d0.id &&
          d1.e.h === 7 &&
          d1.e.side === -1 &&
          d1.e.hinge === 1 &&
          !!d1.e.hole &&
          full &&
          /放不下/.test(why),
        `${JSON.stringify(d1.e)} · 再按：${why}`
      );

      await t.step('洁具：浴缸贴下墙；点它背后墙的中线 = 墙，点里面 = 浴缸');
      await t.click('#modeDeco');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.eval(
        `(()=>{const s=document.querySelector('#fxType'); s.value='toilet'; s.dispatchEvent(new Event('change'));})()`
      );
      await wait(80);
      const cardT = await t.eval(`document.querySelector('#inspBuild').innerText`);
      await t.eval(
        `(()=>{const s=document.querySelector('#fxType'); s.value='tub'; s.dispatchEvent(new Event('change'));})()`
      );
      await t.click(await t.planPoint(R.x0 + 4, R.y1 - 1.2));
      await t.waitFor(`wallEdit.sel && wallEdit.sel.kind==='fx'`, 5000, '浴缸');
      await wait(80);
      const cardTub = await t.eval(
        `document.querySelector('#inspBuild').innerText + [...document.querySelectorAll('#inspBuild [title]')].filter(e=>e.offsetParent && !/可以带单位/.test(e.title)).map(e=>e.title).join()`
      );
      await t.shot('s30-tub-inches');
      const tub = await sel();
      await t.eval(`(()=>{const f=selFixture(); f.hw='brass'; f.screen='half'; geoChanged();})()`);
      const f0 = await t.eval(`JSON.parse(JSON.stringify(selFixture()))`);
      await t.click('#decoToolSeg button[data-t="deco"]');
      await t.click(await t.planPoint((f0.x1 + f0.x2) / 2, (f0.y1 + f0.y2) / 2));
      await cmdD();
      const f1 = await t.eval(`({n:DOC.fixtures.length, e:JSON.parse(JSON.stringify(selFixture()))})`);
      await t.shot('s30-dup-tub');
      const mD = await msg();
      if (f1.n === 2) await t.key('z', 'KeyZ', 90, mod);
      const fU = await t.eval(`DOC.fixtures.length`);
      t.assert(
        's30-dup-fixture',
        f1.n === 2 &&
          !!f1.e &&
          f1.e.id !== f0.id &&
          f1.e.hw === 'brass' &&
          f1.e.screen === 'half' &&
          (Math.abs(f1.e.x1 - f0.x1) > 0.5 || Math.abs(f1.e.y1 - f0.y1) > 0.5) &&
          fU === 1,
        `${JSON.stringify(f1)} · ${mD} · 撤销后 ${fU}`
      );
      await t.click('#btnWallEdit');
      await t.click('#wtoolSeg button[data-t="select"]');
      const cy = R.y1 + (await t.eval(`wThickCm()/30.48/2`));
      await t.click(await t.planPoint((f0.x1 + f0.x2) / 2, cy));
      const s1 = await sel();
      await t.shot('s30-wall-behind-tub');
      await t.click(await t.planPoint((f0.x1 + f0.x2) / 2, (f0.y1 + f0.y2) / 2));
      const s2 = await sel();
      // 浴缸挪到窗底下：点窗那一截 = 窗，不是墙、也不是浴缸
      const wg = win0.geom;
      await t.eval(
        `(()=>{const f=DOC.fixtures.find(x=>x.id===${JSON.stringify(f0.id)}); f.y1=${R.y0}; f.y2=${R.y0}+${f0.y2 - f0.y1}; geoChanged();})()`
      );
      await t.click(await t.planPoint((wg.x1 + wg.x2) / 2, wg.y1));
      const s3 = await sel();
      await t.eval(
        `(()=>{const f=DOC.fixtures.find(x=>x.id===${JSON.stringify(f0.id)}); f.y1=${f0.y1}; f.y2=${f0.y2}; geoChanged();})()`
      );
      t.assert(
        's30-wall-behind-fixture',
        /^w:/.test(s1) && s2 === tub && s3 === 'w:' + win0.id,
        `墙中线 → ${s1} · 浴缸里 → ${s2} · 浴缸背后的窗 → ${s3}`
      );

      await t.step('台面深 / 台面高 / 楼梯');
      await t.click('#modeDeco');
      await t.click('#decoToolSeg button[data-t="run"]');
      await same('#runDepth', '25');
      await t.click(await t.planPoint(R.x1, R.y0 + 2));
      await t.click(await t.planPoint(R.x1, R.y0 + 9));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`!!selRun()`, 5000, '台面');
      for (const v of ['25', '25.5', '24', '25.25']) await same('#runDepth', v);
      for (const v of ['36', '34.5']) await same('#runTopH', v);
      const dep = await t.eval(`[selRun().depth*12, selRun().topH*12]`);
      await t.eval(
        `(()=>{const r=selRun(); r.modules=[{type:'sink', at:3, w:2.5}]; wallEdit.runMod=0; wallEdit.runModOf=r.id; geoChanged(); updateWallBarFromSel();})()`
      );
      for (const v of ['33', '30.25']) await same('#runModW', v);
      for (const v of ['40', '41.5']) await same('#runModAt', v);
      await t.click('#btnWallEdit');
      await t.click('#wtoolSeg button[data-t="select"]');
      await t.click(await t.planPoint(R.x1 - 1.5, cy));
      // 墙长 / 层高：英尺单位下没写单位 = 英尺，框里写成 14' 8-1/2"（2026-12-26 用户拍板）
      for (const v of [`14' 2"`, `14' 8-1/2"`, `14' 7-1/4"`]) await same('#wLen', v);
      {
        const got = await fill('#wLen', '14.5');
        if (got !== `14' 6"`) bad.push(`#wLen 裸数字 14.5→${got}`);
      }
      for (let i = 0; i < 3; i++) await t.key('z', 'KeyZ', 90, mod);
      await t.click('#wtoolSeg button[data-t="outlet"]');
      await t.click(await t.planPoint(R.x0 + 9, R.y0 + 0.1));
      await t.waitFor(`!!selOutlet()`, 5000, '插座');
      for (const v of ['18', '42', '16.5']) await same('#olH', v);
      await t.click('#wtoolSeg button[data-t="stair"]');
      await same('#stW', '36');
      await t.click(await t.planPoint(R.x0 + 10, R.y0 + 9));
      await t.click(await t.planPoint(R.x0 + 10, R.y0 + 0.5));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`!!selStair()`, 5000, '楼梯');
      for (const v of ['40', '36.5']) await same('#stW', v);
      const st = await t.eval(
        `document.querySelector('#stInfo').textContent+' / '+document.querySelector('#wMsg').textContent`
      );
      await t.shot('s30-stair-inches');
      await t.eval(`openMenu('crumbLevel')`);
      await wait(100);
      for (const v of [`8'`, `8' 4-1/2"`, `9'`]) await same('#lvCeil', v);
      await t.eval(`closeMenus()`);
      await t.click('#modeFurn');
      await t.eval(`addItem(CATALOG.find(c=>+c.z>0 && c.w>80 && c.d<20 && !isLight(c)).id)`);
      await wait(150);
      for (const v of ['40', '36.25']) await same('#pZ', v);
      await t.eval(`document.querySelector('#pOwnCopy').click()`);
      await wait(150);
      for (const v of ['50', '48.25']) await same('#pW', v);
      t.assert(
        's30-lengths-read-back',
        !bad.length && Math.abs(dep[0] - 25.25) < 0.01 && Math.abs(dep[1] - 34.5) < 0.01,
        bad.length ? '读回来不一样：' + bad.join('、') : `全部一致 · 台面存档 ${dep.map((v) => v.toFixed(2))} in`
      );
      const cmLeft = [cardT, cardTub, st].filter((s) => /\d ?cm|厘米/.test(s));
      t.assert(
        's30-no-cm-in-feet',
        !cmLeft.length && /″/.test(cardT) && /″/.test(cardTub) && /″/.test(st),
        JSON.stringify([cardT, cardTub, st]).slice(0, 700)
      );

      await t.step('切回厘米：同一扇窗显示整厘米');
      await t.eval(`document.querySelector('#unitSeg button[data-u="cm"]').click()`);
      const cm = await t.eval(
        `(()=>{enterArea('build'); document.querySelector('#wtoolSeg button[data-t="select"]').click(); wallEdit.sel={kind:'w', id:${JSON.stringify(win0.id)}}; drawWallEdit(); updateWallBarFromSel(); return [document.querySelector('#wWinSill').lenText(), document.querySelector('#wWinH').lenText(), '', document.querySelector('#wWinH').closest('label').title];})()`
      );
      t.assert('s30-cm-unchanged', cm[0] === '72' && cm[1] === '91' && /到天花下 8cm/.test(cm[3]), JSON.stringify(cm));
    },
  },
  {
    name: 's30-output',
    title:
      '用惯专业工具的人 · 出图与找东西：搜 sink / toilet / tub / stove / 水槽… 有一条能点的指引、点了真的到装修里那个工具 → 床压着房间名照样读得出、点它还是点中床 → 打印预览勾「尺寸标注」= 外墙总尺寸 + 房间净宽深、字不相压、刷新后还记得 → 去掉勾 = 和以前一样',
    run: async (t) => {
      await t.step('搜目录里没有的东西');
      const rows = [];
      for (const [q, want] of [
        ['sink', 'fx:vanity,mod:sink'],
        ['toilet', 'fx:toilet'],
        ['tub', 'fx:tub'],
        ['stove', 'mod:cooktop'],
        ['水槽', 'mod:sink'],
        ['马桶', 'fx:toilet'],
        ['浴缸', 'fx:tub'],
        ['灶', 'mod:cooktop'],
        ['沙发', ''],
      ]) {
        await t.type('#catSearch', q);
        const got = await t.eval(
          `[...document.querySelectorAll('#catDecoGo button')].filter(b=>b.offsetParent).map(b=>b.dataset.go).join()`
        );
        rows.push([q, want, got]);
      }
      await t.type('#catSearch', '马桶');
      await t.shot('s30-search-toilet');
      await t.click('#catDecoGo button');
      const a = await t.eval(
        `({on:wallEdit.on, area:wallEdit.area, tool:wallEdit.tool, ty:document.querySelector('#fxType').value})`
      );
      await t.click('#modeFurn');
      await t.type('#catSearch', 'stove');
      await t.click('#catDecoGo button');
      const b = await t.eval(
        `({area:wallEdit.area, tool:wallEdit.tool, m:document.querySelector('#runModule').value, msg:document.querySelector('#wMsg').textContent})`
      );
      await t.shot('s30-search-stove-go');
      t.assert(
        's30-search-points-to-deco',
        rows.every((r) => r[1] === r[2]) &&
          a.on &&
          a.area === 'deco' &&
          a.tool === 'fx' &&
          a.ty === 'toilet' &&
          b.tool === 'run' &&
          b.m === 'cooktop',
        JSON.stringify([rows, a, b])
      );
      await t.click('#modeFurn');
      await t.type('#catSearch', '');

      await t.step('床正压在房间名上');
      const r = await t.eval(
        `(()=>{state.items=[]; const L=effRooms().filter(r=>r.pos && r.label).sort((a,b)=>(b.wd||0)*(b.dp||0)-(a.wd||0)*(a.dp||0))[0]; const c=CATALOG.find(c=>/床/.test(c.cat) && c.w>140 && c.w<200);
          addItem(c.id); const i=state.items[state.items.length-1]; i.x=L.pos[0]; i.y=L.pos[1]; selOnly(null); drawFurniture(); return {label:L.label, x:i.x, y:i.y, uid:i.uid};})()`
      );
      await t.shot('s30-room-label');
      const lb = await t.eval(
        `(()=>{const t=[...document.querySelectorAll('#svg2d text.roomlabel')].find(e=>e.textContent.startsWith(${JSON.stringify(r.label)})); const f=document.querySelector('#furn .furn[data-uid="${r.uid}"]'); const b=t.getBoundingClientRect();
          const top=document.elementFromPoint(b.x+b.width/2, b.y+b.height/2), nm=f.querySelector('text.fl'), q=nm.getBoundingClientRect();
          return {above:!!(f.compareDocumentPosition(t)&4), hit:!!(top && top.closest('.furn')===f), clash:q.width>0 && q.left<b.right-1 && b.left<q.right-1 && q.top<b.bottom-1 && b.top<q.bottom-1};})()`
      );
      await t.click(await t.planPoint(r.x, r.y));
      const picked = await t.eval(`selected===${r.uid}`);
      t.assert(
        's30-room-label-above-furniture',
        lb.above && lb.hit && picked && !lb.clash,
        JSON.stringify([r, lb, picked])
      );

      await t.step('打印预览：尺寸标注');
      await ensureProTools(t);
      await t.click('#btnPrint');
      await t.waitFor(`getComputedStyle(document.querySelector('#printModal')).display==='flex'`, 10000, '打印预览');
      const read = `(()=>{const s=document.querySelector('#printPages svg.sheet'), P=e=>e.getBoundingClientRect(); const d=[...s.querySelectorAll('.sheetDims text')];
        const all=[...d, ...s.querySelectorAll('text.roomlabel, text.fl, text.dimlabel')].filter(e=>P(e).width>0); let clash=[];
        for(const a of d) for(const b of all) if(a!==b){ const p=P(a), q=P(b); if(p.left<q.right-1 && q.left<p.right-1 && p.top<q.bottom-1 && q.top<p.bottom-1) clash.push(a.textContent+'×'+b.textContent); }
        return {on:document.querySelector('#pvDims').checked, all:d.filter(e=>e.classList.contains('sdAll')).map(e=>e.textContent), room:d.filter(e=>!e.classList.contains('sdAll')).map(e=>e.textContent), clash, svg:s.outerHTML.replace(/sheet\\d+-/g,'').length, meas:s.querySelectorAll('#meas').length};})()`;
      const p0 = await t.eval(read);
      await t.click('#pvDims');
      const p1 = await t.eval(read);
      await t.shot('s30-print-dims');
      await t.eval(
        `window._dimPng=null; sheetPNG(_printSheets[0].s, 1, u=>{window._dimPng=u;}, e=>{window._dimPng='ERR '+e;})`
      );
      await t.waitFor(`!!window._dimPng`, 15000, 'PNG');
      const png = await t.eval(`window._dimPng.slice(0,22)`);
      await t.eval(`document.querySelector('#unitSeg button[data-u="ft"]').click(); printRender()`);
      const p2 = await t.eval(read);
      await t.shot('s30-print-dims-ft');
      await t.reload();
      await ensureProTools(t);
      await t.click('#btnPrint');
      await t.waitFor(`getComputedStyle(document.querySelector('#printModal')).display==='flex'`, 10000, '打印预览');
      const p3 = await t.eval(read);
      await t.click('#pvDims');
      await t.eval(`document.querySelector('#unitSeg button[data-u="cm"]').click(); printRender()`);
      const p4 = await t.eval(read);
      const nRoom = await t.eval(`effRooms().length`);
      t.assert(
        's30-print-dims',
        !p0.on &&
          !p0.all.length &&
          p1.all.length === 2 &&
          p1.room.length >= 4 &&
          p1.all.every((s) => /cm$/.test(s)) &&
          !p1.clash.length &&
          p2.all.every((s) => /['"]/.test(s)) &&
          !p2.clash.length &&
          p3.on &&
          p3.all.length === 2 &&
          !p4.on &&
          p4.svg === p0.svg &&
          /^data:image\/png/.test(png),
        JSON.stringify({ p0, p1, p2, p3on: p3.on, p4: p4.svg, nRoom })
      );
    },
  },
  {
    name: 's30-night',
    title:
      '用惯专业工具的人 · 夜景曝光：同一间 14×12 ft 的房间，夜里分别摆一盏吸顶灯 / 两盏筒灯 + 两盏落地灯 / 一盏 6000 lm 落地灯，站在屋里看 → 6000 lm 不再一片白，平常的灯和以前一个亮度',
    run: async (t) => {
      await t.step('空白户型 + 一间房 + 浅绿墙');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      await t.eval(
        `(()=>{enterArea('build'); placeRectRoom([2,2],[16,14],false); const r=effRooms()[0]; r.wallColor='#c9d4bd'; geoChanged(); setWallEdit(false);
          const s=CATALOG.find(c=>c.cat==='沙发 / 单椅'&&c.w>180); addItem(s.id); const i=state.items[0]; i.x=9; i.y=12.2; i.rot=180; drawFurniture();})()`
      );
      await t.eval(`setView('fp')`);
      await t.waitFor(`!!three && three.camMode==='fp'`, 60000, '室内');
      await t.eval(`setDayNight(true); setLights(true);`);
      const run = async (name, lamps) => {
        await t.eval(
          `(()=>{state.items=state.items.slice(0,1); for(const [id,x,y] of ${JSON.stringify(lamps)}){ addItem(id); const i=state.items[state.items.length-1]; i.x=x; i.y=y; } selOnly(null); drawFurniture(); sync3D(); applyLightMode();
            three.cam.position.set(4, curElev()+5.2, 11.5); three.cam.lookAt(12, curElev()+4.4, 3); three.cam.updateMatrixWorld(true); updateLightPool(true); requestRender();})()`
        );
        await t.eval(`new Promise(r=>setTimeout(r, 900))`);
        const px = await t.eval(
          `(()=>{const c=document.createElement('canvas'); c.width=80; c.height=60; three.renderer.render(three.scene, three.cam); const g=c.getContext('2d'); g.drawImage(three.renderer.domElement,0,0,80,60); const d=g.getImageData(0,0,80,60).data; const v=[]; for(let i=0;i<d.length;i+=4) v.push(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2]); v.sort((a,b)=>a-b);
            return {exp:+three.renderer.toneMappingExposure.toFixed(3), med:Math.round(v[2400]), white:+(v.filter(x=>x>=250).length/v.length).toFixed(3)};})()`
        );
        await t.shot('s30-night-' + name);
        return px;
      };
      const one = await run('one', [['cl-flush', 9, 8]]);
      const many = await run('many', [
        ['dl-6', 6, 5],
        ['dl-6', 12, 5],
        ['isjakt-0', 3, 3],
        ['isjakt-0', 15, 3],
      ]);
      const pt = async (name) => {
        await t.eval(
          `(()=>{window._pt=null; ptRender(40,{size:[320,240], bounces:4, onDone:cv=>{ const c=document.createElement('canvas'); c.width=80; c.height=60; const g=c.getContext('2d'); g.drawImage(cv,0,0,80,60); const d=g.getImageData(0,0,80,60).data, v=[]; for(let i=0;i<d.length;i+=4) v.push(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2]); v.sort((a,b)=>a-b); const im=new Image(); im.id='s30pt'; im.style.cssText='position:fixed;left:380px;top:120px;width:800px;z-index:99999'; im.src=cv.toDataURL(); document.body.appendChild(im); window._pt={med:Math.round(v[2400]), white:+(v.filter(x=>x>=250).length/v.length).toFixed(3)}; }}); return 1;})()`
        );
        await t.waitFor(`!!window._pt`, 180000, '效果图');
        await t.shot('s30-night-render-' + name);
        await t.eval(`document.querySelectorAll('#s30pt').forEach(e=>e.remove())`);
        return t.eval(`window._pt`);
      };
      const manyR = await pt('many');
      const big = await run('6000', [['hw-02e', 12, 5]]);
      const bigR = await pt('6000');
      t.info('s30-night-numbers', JSON.stringify({ one, many, big, manyR, bigR }));
      t.assert(
        's30-night-6000lm-not-white',
        big.white < 0.1 && big.med < 230 && bigR.white < 0.1,
        JSON.stringify([big, bigR])
      );
      // 一盏普通灯：曝光不动；筒灯 + 两盏落地灯（按官网流明发光，合计 4000 多 lm）：可以收一点，但不发白、也不收到发暗
      t.assert(
        's30-night-normal-lamps-ok',
        one.exp === 1.25 &&
          many.exp >= 0.8 &&
          many.exp <= 1.25 &&
          many.white < 0.05 &&
          many.med >= one.med &&
          many.med < 230,
        JSON.stringify([one, many])
      );
    },
  },
  {
    name: 'novice-placing',
    title:
      '新手走查 · 放东西（真实鼠标）：真画一间房 → 右墙边点一下放马桶 = 水箱靠墙、不穿墙 → 浴缸先放屋中间、拖到下墙 = 贴墙，点「+90°」转 → 电视拖到左墙 = 自动转过去贴上、不穿墙 → 删掉这份户型，点提示里的「撤销」= 墙、洁具、家具整份回来 → 拍效果图时进度只有百分比和剩余时间',
    run: async (t) => {
      await t.step('空白户型，画房间：真点两个对角');
      await ensureProTools(t);
      await t.click('#btnPlanNew');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '空白户型');
      const o = await t.eval(
        `(()=>{const P=floorPts();return {x:Math.min(...P.map(p=>p[0]))+3, y:Math.min(...P.map(p=>p[1]))+3};})()`
      );
      await t.click('#btnWallEdit');
      await t.waitFor(`wallEdit.on`, 5000, '改户型');
      await t.click('#wtoolSeg button[data-t="rect"]');
      await t.click(await t.planPoint(o.x, o.y));
      await t.waitFor(`wallEdit.drawPts.length===1`, 5000, '第一个角');
      await t.click(await t.planPoint(o.x + 14, o.y + 11));
      await t.waitFor(`effRooms().length===1`, 6000, '围成一间');
      const R = await t.eval(`(()=>{const b=polyBB(effRooms()[0].poly); return {x0:b[0],y0:b[1],x1:b[2],y1:b[3]};})()`);
      // 一件东西的四个角离房间内墙皮最多伸出多少（ft；≤ 0 = 没穿墙），以及背面（局部 −y / 旧马桶的 +x）朝哪
      const out = (kind) =>
        t.eval(`(()=>{const R=${JSON.stringify(R)};
          const f=${kind === 'fx' ? 'selFixture()' : 'state.items.find(i=>i.uid===selected)'}; if(!f) return null;
          const sp=${kind === 'fx' ? 'null' : 'itemSpec(f)'};
          const c=sp ? GEO_PTS.obbCorners(f.x,f.y,cm2ft(sp.w),cm2ft(sp.d),f.rot||0) : GEO_PTS.obbCorners((f.x1+f.x2)/2,(f.y1+f.y2)/2,f.x2-f.x1,f.y2-f.y1,f.rot||0);
          const r=(f.rot||0)*Math.PI/180, east=!sp && f.t==='toilet' && f.dir!=='S', l=east?[1,0]:[0,-1];
          const back=[l[0]*Math.cos(r)-l[1]*Math.sin(r), l[0]*Math.sin(r)+l[1]*Math.cos(r)].map(v=>Math.round(v));
          const over=Math.max(...c.map(p=>Math.max(R.x0-p[0], p[0]-R.x1, R.y0-p[1], p[1]-R.y1)));
          const gap={'1,0':R.x1-Math.max(...c.map(p=>p[0])), '-1,0':Math.min(...c.map(p=>p[0]))-R.x0, '0,1':R.y1-Math.max(...c.map(p=>p[1])), '0,-1':Math.min(...c.map(p=>p[1]))-R.y0}[back.join()];
          return {over:+over.toFixed(3), back:back.join(), gap:gap==null?null:+gap.toFixed(3), rot:f.rot||0};})()`);

      await t.step('装修 → 放洁具：马桶点在右墙边');
      await t.click('#modeDeco');
      await t.click('#decoToolSeg button[data-t="fx"]');
      await t.eval(
        `(()=>{const s=document.querySelector('#fxType'); s.value='toilet'; s.dispatchEvent(new Event('change'));})()`
      );
      await t.click(await t.planPoint(R.x1 - 0.7, R.y0 + 4));
      const wc = await out('fx');
      t.assert(
        'novice-toilet-back-to-wall',
        !!wc && wc.over < 0.02 && wc.back === '1,0' && Math.abs(wc.gap) < 0.02,
        JSON.stringify(wc)
      );

      await t.step('浴缸点在屋中间 → 真拖到左下角 → 点 +90°');
      await t.eval(
        `(()=>{const s=document.querySelector('#fxType'); s.value='tub'; s.dispatchEvent(new Event('change'));})()`
      );
      const mid = await t.planPoint(R.x0 + 7, R.y0 + 5);
      await t.click(mid);
      const tub0 = await out('fx');
      await t.click('#decoToolSeg button[data-t="deco"]');
      await t.click(mid);
      await t.drag(mid, await t.planPoint(R.x0 + 2.2, R.y1 - 0.9), { steps: 14 });
      const tub1 = await out('fx');
      await t.shot('novice-bath');
      await t.click('#fxRot90');
      const tub2 = await out('fx');
      t.assert(
        'novice-tub-drag-snaps-and-turns',
        tub0.rot === 0 && tub1.over < 0.02 && Math.abs(tub1.gap) < 0.02 && (tub2.rot - tub1.rot + 360) % 360 === 90,
        `屋中间 ${JSON.stringify(tub0)} · 拖到墙边 ${JSON.stringify(tub1)} · +90° 后 ${tub2.rot}°`
      );

      await t.step('摆家具：挂墙电视 → 真拖到左墙');
      await t.click('#modeFurn');
      const tv = await t.eval(
        `(()=>{const c=CATALOG.find(c=>+c.z>0 && c.w>80 && c.d<20 && !isLight(c) && c.kind!=='fireplace'); addItem(c.id); const i=state.items.find(i=>i.uid===selected); return {id:c.id, x:i.x, y:i.y};})()`
      );
      await t.drag(await t.planPoint(tv.x, tv.y), await t.planPoint(R.x0 + 0.5, R.y0 + 4), { steps: 16 });
      const tv1 = await out('item');
      await t.shot('novice-tv');
      t.assert(
        'novice-tv-turns-onto-side-wall',
        tv1.over < 0.02 && tv1.back === '-1,0' && Math.abs(tv1.gap) < 0.02,
        `${tv.id} ${JSON.stringify(tv1)}`
      );

      await t.step('户型 ▾ → 删除两下 → 点提示里的「撤销」');
      const st = `JSON.stringify([DOC.walls.map(w=>w.geom), DOC.fixtures.filter(f=>f.src==='user').map(f=>[f.t,f.x1,f.y1,f.rot||0]), state.items.map(i=>[i.ref,i.x,i.y,i.rot,i.z]), effRooms().length])`;
      const before = await t.eval(`[PLAN_ID, ${st}]`);
      await t.click('#btnPlanDel');
      await t.click('#btnPlanDel');
      await t.waitFor(`PLAN_ID===BUILTIN_PLAN_ID`, 8000, '删掉以后回到示例');
      const gone = await t.eval(`STORE.get(PLANS.docKeyFor(${JSON.stringify(before[0])}))===null`);
      await t.click('#toast .toastBtn');
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID`, 8000, '撤销删除');
      const after = await t.eval(`[PLAN_ID, ${st}]`);
      await t.reload();
      await t.waitFor(`state.items.length===1`, 8000, '刷新后家具还在');
      const again = await t.eval(`[PLAN_ID, ${st}]`);
      t.assert(
        'novice-delete-plan-undo',
        gone && after[0] === before[0] && after[1] === before[1] && again[1] === before[1],
        `删掉=${gone} · 撤销后一样=${after[1] === before[1]} · 刷新后一样=${again[1] === before[1]}`
      );

      await t.step('拍效果图：进度只写百分比和剩余时间');
      await t.click('[data-view="3d"]').catch(() => t.eval(`setView('3d')`));
      await t.eval(`(()=>{setView('3d'); setCamMode('fp');})()`);
      await t.eval(`new Promise(r=>setTimeout(r, 1500))`);
      const pg =
        await t.eval(`new Promise(res=>{const seen=[], b=document.querySelector('#photoBar'), l=document.querySelector('#photoTxt');
        const mo=new MutationObserver(()=>seen.push([l.textContent, b.title])); mo.observe(l,{childList:true,characterData:true,subtree:true});
        ptRender(4,{size:[64,64],bounces:2,onDone:()=>{mo.disconnect(); res(seen);}}); setTimeout(()=>res(seen), 60000);})`);
      const run = pg.filter((x) => /%/.test(x[0]));
      t.assert(
        'novice-photo-progress-plain',
        run.length > 0 && run.every((x) => !/spp|三角形|光源|ms/.test(x[0])) && run.some((x) => /三角形/.test(x[1])),
        `「${(run[run.length - 1] || [''])[0]}」· 悬停「${(run[run.length - 1] || ['', ''])[1]}」`
      );
    },
  },
  {
    name: 's30p-furniture-tools',
    title:
      '用惯专业工具的人 · 摆家具：右键点一件出菜单（方向键 + 回车选「镜像」）→ 右键拖仍是平移 → Shift 加选三件点「左对齐」「垂直等距」→ 真按 M 整组镜像 → 右键空地「粘贴到这里」落在光标处',
    run: async (t) => {
      const rclick = async (p, dx = 0) => {
        await t.mouse('mouseMoved', p.x, p.y);
        await t.mouse('mousePressed', p.x, p.y, { button: 'right', buttons: 2, clickCount: 1 });
        for (let i = 1; dx && i <= 6; i++)
          await t.mouse('mouseMoved', p.x + (dx * i) / 6, p.y, { button: 'right', buttons: 2 });
        await t.mouse('mouseReleased', p.x + dx, p.y, { button: 'right', buttons: 0, clickCount: 1 });
      };
      const c = await t.eval(
        `(()=>{setView('2d'); const r=effRooms().filter(r=>r.pos).sort((a,b)=>(b.wd||0)*(b.dp||0)-(a.wd||0)*(a.dp||0))[0], p=r.pos;
          state.items=[[0,-5,0],[3,0,30],[-3,6,90]].map((d,i)=>({uid:9001+i, ref:i===1?'storklinta_ns':'kivik-3', x:p[0]+d[0], y:p[1]+d[1], rot:d[2]})); uidSeq=9100; selOnly(null); drawFurniture(); save(); return p;})()`
      );
      await t.step('右键点一件家具');
      const p0 = await t.planPoint(c[0], c[1] - 5);
      await rclick(p0);
      const m0 = await t.eval(
        `({open:document.querySelector('#ctxMenu').getBoundingClientRect().height>60, w:[...document.querySelectorAll('#ctxMenu button')].map(b=>b.firstChild.textContent), sel:selected})`
      );
      await t.shot('右键菜单');
      await t.key('ArrowDown', 'ArrowDown', 40);
      await t.key('ArrowDown', 'ArrowDown', 40);
      const foc = await t.eval(`document.activeElement.firstChild.textContent`);
      const y0 = await t.eval(`state.items[0].y`);
      await t.key('Enter', 'Enter', 13);
      const m1 = await t.eval(
        `({flip:state.items[0].flip===true, y:state.items[0].y, open:document.querySelector('#ctxMenu').style.display!=='none'})`
      );
      t.assert(
        's30p-ctx-keyboard',
        m0.open && m0.sel === 9001 && m0.w[1] === '镜像' && foc === '镜像' && m1.flip && m1.y === y0 && !m1.open,
        JSON.stringify([m0.w, foc, m1])
      );
      await rclick(p0);
      await t.key('Escape', 'Escape', 27);
      const esc = await t.eval(`[document.querySelector('#ctxMenu').style.display, selected]`);
      await rclick(p0);
      const blank = await t.planPoint(c[0] - 8, c[1] + 1); // 菜单往右下展开：点它左边
      await t.click(blank);
      const out = await t.eval(`document.querySelector('#ctxMenu').style.display`);
      const v0 = await t.eval(`vb.x`);
      await rclick(p0, 90);
      const pan = await t.eval(`[document.querySelector('#ctxMenu').style.display, vb.x]`);
      t.assert(
        's30p-ctx-close-and-pan',
        esc[0] === 'none' && esc[1] === 9001 && out === 'none' && pan[0] === 'none' && Math.abs(pan[1] - v0) > 20,
        `Esc 关、选中还在 ${esc} · 点外面 ${out} · 右键拖 = 平移 ${Math.round(pan[1] - v0)}`
      );
      await t.eval(`(()=>{fit2DToContent(); selOnly(null); drawFurniture();})()`);

      await t.step('加选三件 → 左对齐 → 垂直等距');
      for (const [i, dx, dy] of [
        [0, 0, -5],
        [1, 3, 0],
        [2, -3, 6],
      ]) {
        const q = await t.planPoint(c[0] + dx, c[1] + dy);
        if (i) await t.key('Shift', 'ShiftLeft', 16);
        await t.mouse('mousePressed', q.x, q.y, { button: 'left', buttons: 1, clickCount: 1, modifiers: i ? 8 : 0 });
        await t.mouse('mouseReleased', q.x, q.y, { button: 'left', buttons: 0, clickCount: 1, modifiers: i ? 8 : 0 });
      }
      await t.click('#pgAlign button[data-al="l"]');
      await t.click('#pgAlign button[data-al="dy"]');
      const al = await t.eval(
        `(()=>{const B=selItems().map(itemBox).sort((a,b)=>a.y0-b.y0); return {n:B.length, l:Math.max(...B.map(b=>b.x0))-Math.min(...B.map(b=>b.x0)), g:B.slice(1).map((b,i)=>b.y0-B[i].y1)};})()`
      );
      await t.shot('对齐之后');
      t.assert(
        's30p-align-real-clicks',
        al.n === 3 && al.l < 0.005 && Math.abs(al.g[0] - al.g[1]) < 0.005,
        JSON.stringify(al)
      );
      const f0 = await t.eval(`JSON.stringify(state.items.map(i=>!!i.flip))`);
      await t.key('m', 'KeyM', 77);
      const f1 = await t.eval(`JSON.stringify(state.items.map(i=>!!i.flip))`);
      await t.key('c', 'KeyC', 67, 4);
      const spot = [c[0] + 5, c[1] - 6];
      await t.eval(`(()=>{selOnly(null); drawFurniture();})()`);
      await rclick(await t.planPoint(...spot));
      await t.eval(`[...document.querySelectorAll('#ctxMenu button')].forEach((b,i)=>b.id='cx'+i)`);
      await t.click('#cx0');
      const pasted = await t.eval(
        `(()=>{const g=selItems(), X=g.map(i=>i.x), Y=g.map(i=>i.y); return {n:g.length, x:(Math.min(...X)+Math.max(...X))/2, y:(Math.min(...Y)+Math.max(...Y))/2};})()`
      );
      await t.reload();
      const kept = await t.eval(`state.items.filter(i=>i.flip===true).length`);
      t.assert(
        's30p-flip-key-paste-here',
        f0 === '[true,false,false]' &&
          f1 === '[false,true,true]' &&
          pasted.n === 3 &&
          Math.hypot(pasted.x - spot[0], pasted.y - spot[1]) < 0.15 &&
          kept === 4,
        `M：${f0} → ${f1} · 粘贴 ${JSON.stringify(pasted)} 点在 ${spot.map((v) => v.toFixed(2))} · 刷新后还有 ${kept} 件是镜像的`
      );
    },
  },
  {
    name: 's30p-level-and-views',
    title:
      '用惯专业工具的人 · 整层复制 + 存机位：空白户型画一间 → 楼层 ▾「复制这一层」→ 二层和一层一样、一步 ⌘Z 撤得掉 → 进室内「存下这个机位」、改名 → 换到一层俯瞰 → 点名字飞回二层那个机位 → 刷新后还在 → 删掉',
    run: async (t) => {
      await t.eval(
        `(()=>{createBlankPlan(); setWallEdit(true,'build'); document.querySelector('#wtoolSeg button[data-t="wall"]').click(); wallEdit.drawPts=[[0,0],[24,0],[24,16],[0,16],[0,0]]; applyDrawWallChain(); insertWindowAt([8,0],{}); insertDoorAt([16,16],{}); setWallEdit(false); addItem('kivik-3',{x:12,y:5}); fit2DToContent();})()`
      );
      await t.step('楼层 ▾ → 勾上带家具 → 复制这一层');
      await t.click('#lvDupFurn');
      await t.click('#lvDup');
      const s = `(()=>{const v=LV.sortedLevels(DOC).map(l=>LV.levelContentOf(DOC,l.id)); return {n:v.length, w:v.map(c=>[c.walls.length,c.windows.length,c.doors.length,c.rooms.length].join()), on:levelName(DOC.level), f:state.items.map(i=>i.lv)};})()`;
      const a = await t.eval(s);
      await t.key('Escape', 'Escape', 27);
      await t.key('z', 'KeyZ', 90, 4);
      const un = await t.eval(`[hasLevelsNow(), state.items.length]`);
      await t.key('z', 'KeyZ', 90, 12);
      const re = await t.eval(s);
      await t.shot('复制出来的二层');
      t.assert(
        's30p-dup-level-click',
        a.n === 2 &&
          a.w[0].split(',')[2] === '1' &&
          a.w[1] === a.w[0].replace(/^(\d+,\d+),1,/, '$1,0,') && // 朝外的门补成墙，其余一样
          a.on === '二层' &&
          a.f.join() === 'lv1,lv2' &&
          un[0] === false &&
          un[1] === 1 &&
          JSON.stringify(re.w) === JSON.stringify(a.w),
        JSON.stringify([a, un, re.w])
      );

      await t.step('进室内 → 场景 ▾ → 存下这个机位 → 改名');
      await t.key('3', 'Digit3', 51);
      await t.waitFor(
        `!!three && state.view==='fp' && three.camMode==='fp' && document.querySelector('#loading3d').style.display==='none'`,
        60000,
        '室内就绪'
      );
      await t.eval(`(()=>{fpJumpTo(6,10); three.fpYaw=2.2; three.fpPitch=-0.1; fpAim();})()`);
      await t.click('#btnViewSave');
      await t.click('#viewList .vr button[title="改名"]');
      await t.type('#viewList input', '沙发对面');
      await t.key('Enter', 'Enter', 13);
      const nm = await t.eval(
        `[viewList().map(v=>[v.name,v.lv].join('@')).join(), document.querySelector('#viewList .vg span').textContent]`
      );
      await t.shot('存下的机位');
      const p0 = await t.eval(`[three.cam.position.x, three.cam.position.y, three.cam.position.z, three.fpYaw]`);
      await t.eval(`(()=>{closeMenus(); switchLevel('lv1'); setView('doll');})()`);
      await t.waitFor(
        `three.camMode==='doll' && document.querySelector('#loading3d').style.display==='none'`,
        20000,
        '俯瞰'
      );
      await t.click('#viewList .vg');
      await t.waitFor(
        `state.view==='fp' && three.camMode==='fp' && Math.abs(three.cam.position.x-6)<0.01`,
        20000,
        '飞回机位'
      );
      const p1 = await t.eval(
        `[three.cam.position.x, three.cam.position.y, three.cam.position.z, three.fpYaw, DOC.level]`
      );
      t.assert(
        's30p-view-click-back',
        nm[0] === '沙发对面@lv2' &&
          nm[1] === '沙发对面' &&
          p1[4] === 'lv2' &&
          p0.every((v, i) => Math.abs(v - p1[i]) < 0.02),
        JSON.stringify([nm, p0, p1])
      );
      await t.reload();
      const kept = await t.eval(`viewList().map(v=>v.name).join()`);
      await t.key('2', 'Digit2', 50);
      await t.waitFor(
        `!!three && three.camMode==='doll' && document.querySelector('#loading3d').style.display==='none'`,
        60000,
        '俯瞰'
      );
      await t.click('#btnScene');
      await t.click('#viewList .vr button[title="删除"]');
      const gone = await t.eval(`['views' in DOC, document.querySelector('#viewDiv').style.display]`);
      t.assert(
        's30p-view-persist-delete',
        kept === '沙发对面' && gone[0] === false && gone[1] === 'none',
        JSON.stringify([kept, gone])
      );
    },
  },
  {
    name: 's30n-trace-to-furnish',
    title:
      's30 新手走查（真实鼠标）：真选一张画着墙的图 → 照着描墙：没靠近时一条绿线都没有、靠近只亮吸住的那一条 → 描完「完成」底图自动调淡 → 画布右上「底图 ▾」真点滑块、真刷新还在 → 装修画台面 → 选「水槽」：出提示、悬停有落点、一下放上',
    run: async (t) => {
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const dir = t.tmpPack('s30n-dir.json', {})[0].replace(/\/[^/]+$/, '');
      const W = 800,
        H = 600,
        img = new PNG({ width: W, height: H });
      img.data.fill(255);
      const box = (x0, y0, x1, y1) => {
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) img.data.fill(20, (y * W + x) * 4, (y * W + x) * 4 + 3);
      };
      /* 一圈外墙 + 隔墙 + 一堆家具线 / 尺寸线（会被提成特征线的杂线） */
      for (const b of [
        [100, 80, 700, 90],
        [100, 510, 700, 520],
        [100, 80, 110, 520],
        [690, 80, 700, 520],
        [330, 80, 340, 280],
        [100, 270, 340, 280],
        [100, 40, 700, 42],
        [740, 80, 742, 520],
      ])
        box(...b);
      for (let i = 0; i < 8; i++) box(420, 330 + i * 14, 640, 332 + i * 14);
      const imgPath = dir + '/s30n-plan.png';
      fs.writeFileSync(imgPath, PNG.sync.write(img));

      await t.step('真选图、按默认比例导入，点「开始描墙」');
      await ensureProTools(t);
      await t.setFiles('#fileImg', [imgPath]);
      await t.waitFor(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`, 8000, '底图对话框');
      const pr = await t.eval(
        `(()=>{const r=document.querySelector('#imgPrev').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};})()`
      );
      await t.click({ x: pr.x + pr.w * 0.13, y: pr.y + pr.h * 0.5 });
      await t.click({ x: pr.x + pr.w * 0.87, y: pr.y + pr.h * 0.5 });
      await t.eval(
        `(()=>{const u=document.querySelector('#imgDistU'); u.value='m'; u.dispatchEvent(new Event('change'));})()`
      );
      await t.type('#imgDist', '8');
      await t.eval(`(()=>{const c=document.querySelector('#imgAutoChk'); if(c.checked) c.click();})()`); // 这条流程考的是手描
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage`, 8000, '底图户型建好');
      const pid = await t.eval('PLAN_ID');
      await t.click('#ecDraw');
      await t.waitFor(`wallEdit.on && wallEdit.tool==='wall'`, 5000, '描墙');
      if (!(await t.eval('showTrace'))) await t.click('#btnTrace');
      await t.waitFor(`showTrace && !!traceSegsDoc()`, 20000, '图上的墙线提好了');
      if (await t.eval(`!!openMenuId`)) await t.key('Escape', 'Escape', 27);

      /* 图上像素 → 文档 ft */
      const ft = async (x, y) =>
        t.eval(
          `(()=>{const b=DOC.baseImage, k=b.w/${W}, q=imgT(b).toDoc(${x}*k, ${y}*k); return Array.isArray(q) ? q : [q.x, q.y];})()`
        );
      const lit = `[...document.querySelectorAll('#svg2d #trace line')].filter(e=>getComputedStyle(e).visibility==='visible').length`;
      const at = async (x, y) => {
        const q = await ft(x, y);
        return t.planPoint(q[0], q[1]);
      };
      await t.step('鼠标在屋子中间：没有绿线；移到上墙：只亮一条');
      let p = await at(230, 420);
      await t.mouse('mouseMoved', p.x, p.y);
      const n0 = await t.eval(lit);
      p = await at(220, 80);
      await t.mouse('mouseMoved', p.x, p.y);
      const n1 = await t.eval(lit);
      const total = await t.eval(`document.querySelectorAll('#svg2d #trace line').length`);
      await t.shot('s30n-trace');
      t.assert(
        's30n-one-green-line',
        total > 6 && n0 === 0 && n1 === 1,
        `图上找到 ${total} 条线 · 屋中间亮 ${n0} · 上墙边亮 ${n1}`
      );

      await t.step('描一圈墙 → 完成：底图自动调淡');
      for (const [x, y] of [
        [105, 85],
        [695, 85],
        [695, 515],
        [105, 515],
        [105, 85],
      ])
        await t.click(await at(x, y));
      await t.waitFor(`effWalls().length>=4 && !wallEdit.drawPts.length`, 6000, '一圈墙');
      const op = `+document.querySelector('#svg2d image').getAttribute('opacity')`;
      const o0 = await t.eval(op);
      await t.click('#wDone');
      const o1 = await t.eval(op);
      await t.shot('s30n-faded');
      await t.click('#btnBaseChip');
      await t.shot('s30n-base-menu');
      await t.click('#baseImgOp');
      const o2 = await t.eval(op);
      await t.key('Escape', 'Escape', 27);
      await t.reload();
      await t.waitFor(`PLAN_ID===${JSON.stringify(pid)} && !!DOC.baseImage`, 15000, '刷新后还是这份户型');
      const o3 = await t.eval(op);
      t.assert(
        's30n-base-fades-and-adjustable',
        o0 === 0.62 && o1 === 0.2 && o2 === 0.55 && o3 === 0.55,
        `描图时 ${o0} → 完成 ${o1} → 真点滑块中点 ${o2} → 真刷新 ${o3}`
      );

      await t.step('装修 → 画一条台面 → 选「水槽」');
      await t.click('#modeDeco');
      await t.click('#decoToolSeg button[data-t="run"]');
      await t.click(await at(300, 511));
      await t.click(await at(560, 511));
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`(DOC.runs||[]).length===1 && !wallEdit.drawPts.length`, 6000, '台面');
      await t.eval(
        `(()=>{const s=document.querySelector('#runModule');s.value='sink';s.dispatchEvent(new Event('change',{bubbles:true}));})()`
      );
      const hint = await t.eval(
        `({t:document.querySelector('#runModHint').textContent, h:document.querySelector('#runModHint').getBoundingClientRect().height, m:document.querySelector('#wMsg').textContent, n:document.querySelectorAll('#svg2d .runTarget').length})`
      );
      p = await at(430, 490);
      await t.mouse('mouseMoved', p.x, p.y);
      const pv = await t.eval(
        `({n:document.querySelectorAll('#svg2d .runModPreview').length, at:wallEdit.modPrev&&wallEdit.modPrev.at, m:document.querySelector('#wMsg').textContent})`
      );
      await t.shot('s30n-module-preview');
      await t.click(p);
      const got = await t.eval(`(DOC.runs[0].modules||[]).map(m=>[m.type,m.at])`);
      t.assert(
        's30n-module-hint-preview-place',
        /点台面.*水槽/.test(hint.t) &&
          hint.h > 10 &&
          hint.m === hint.t &&
          hint.n >= 1 &&
          pv.n === 1 &&
          got.length === 1 &&
          got[0][0] === 'sink' &&
          got[0][1] === pv.at,
        `提示「${hint.t}」· 预览「${pv.m}」@${pv.at} → 放下 ${JSON.stringify(got)}`
      );
      await t.click('#wDone');
      await ensureProTools(t);
      await t.click('#btnPrint');
      await t.waitFor(`getComputedStyle(document.querySelector('#printModal')).display==='flex'`, 10000, '打印预览');
      await t.shot('s30n-print');
      const pr2 = await t.eval(
        `({img:document.querySelectorAll('#printPages .ppage.plan image').length, ts:document.querySelector('#printPages text.ts').textContent, r:[...document.querySelectorAll('#printPages .roomlabel .dim')].map(e=>e.textContent)})`
      );
      t.assert(
        's30n-print-clean',
        pr2.img === 0 && /净面积/.test(pr2.ts) && /外轮廓面积/.test(pr2.ts),
        JSON.stringify(pr2)
      );
      await t.key('Escape', 'Escape', 27);
    },
  },

  {
    name: 's31-catalog-manage',
    title:
      'S31 目录管理：搜店名 → 价位 → 排序 → 收藏（鼠标 + 键盘）→ 放一件 → 真刷新 → 只看收藏 / 最近用过 → 一个个点掉条件',
    run: async (t) => {
      const st = () =>
        t.eval(`({n:document.querySelectorAll('#catList .catGroup .catCard').length,
          ids:[...document.querySelectorAll('#catList .catGroup .catCard .ph')].map(e=>e.dataset.thumb),
          tags:[...document.querySelectorAll('#catTags .tag')].map(b=>b.textContent),
          fav:document.querySelector('#catFavBtn').getClientRects().length ? document.querySelector('#catFavBtn').textContent : '',
          rec:document.querySelector('#catRecBtn').getClientRects().length ? document.querySelector('#catRecBtn').textContent : '',
          items:state.items.length, focus:(document.activeElement.dataset||{}).fav||(document.activeElement.dataset||{}).k||''})`);
      const s0 = await st();
      t.assert(
        's31-start-clean',
        !s0.tags.length && !s0.fav && !s0.rec,
        `一开始：标签 ${s0.tags.length} · 收藏「${s0.fav}」· 最近「${s0.rec}」`
      );

      await t.step('搜店名「宜家」');
      await t.type('#catSearch', '宜家');
      const s1 = await st();
      t.assert('s31-store-name', s1.n > 100 && s1.n < s0.n, `${s1.n} / ${s0.n} 件`);

      await t.step('筛选 → 价位 100–300 和 300–800 → 排序：价格从高到低（键盘选）');
      await t.click('#catFilterBtn');
      await t.click('#catPrice button[data-k="p1"]');
      const s2 = await st();
      await t.click('#catPrice button[data-k="p2"]');
      const s3 = await st();
      await t.eval(`document.querySelector('#catSort').focus()`);
      await t.key('ArrowDown', 'ArrowDown', 40);
      await t.key('ArrowDown', 'ArrowDown', 40);
      await t.key('Enter', 'Enter', 13);
      /* macOS 的无头 Chrome 里方向键打开的是系统下拉，不一定改得动值；没改动就直接选 */
      await t.eval(
        `(()=>{const s=document.querySelector('#catSort');if(catF.sort!=='pd'){s.value='pd';s.dispatchEvent(new Event('change',{bubbles:true}));}})()`
      );
      await t.shot('s31-filtered');
      const s4 = await st();
      const pr = await t.eval(
        `[...document.querySelectorAll('#catList .catGroup')].map(g=>[...g.querySelectorAll('.sub b')].map(b=>+b.textContent.replace(/[^0-9]/g,'')))`
      );
      t.assert(
        's31-price-and-sort',
        s2.n > 0 &&
          s3.n > s2.n &&
          s3.n < s1.n &&
          s4.n === s3.n &&
          s4.tags.length === 3 &&
          pr.every((g) => g.every((v, i) => v >= 100 && v < 800 && (!i || v <= g[i - 1]))),
        `一档 ${s2.n} → 两档 ${s3.n} · 标签 ${s4.tags.join(' ')} · 第一组价格 ${pr[0].slice(0, 5)}`
      );
      await t.click('#catFilterBtn');

      await t.step('收藏：第一张点心形；第二张 Tab 过去按空格');
      await t.click('#catList .catCard .fav');
      await t.eval(`document.querySelector('#catList .catCard .fav').focus()`);
      /* 卡片和色点也各占一站：一直 Tab 到下一颗心形 */
      for (let i = 0; i < 9; i++) {
        await t.key('Tab', 'Tab', 9);
        if (await t.eval(`document.activeElement.classList.contains('fav')`)) break;
      }
      await t.key(' ', 'Space', 32);
      const s5 = await st();
      t.assert(
        's31-heart-mouse-and-keyboard',
        s5.items === s0.items && /2$/.test(s5.fav) && s5.focus === s4.ids[1],
        `「${s5.fav}」· 没摆上家具 ${s5.items === s0.items} · 焦点还在那颗心形上 ${s5.focus === s4.ids[1]}`
      );

      await t.step('放第三张');
      const third = `.catCard:has(.ph[data-thumb="${s4.ids[2]}"])`;
      await t.click(third);
      await t.waitFor(`state.items.length===${s0.items + 1}`, 5000, '摆上一件');
      const s6 = await st();
      await t.shot('s31-hearts-and-recent');
      await t.eval(`STORE.flush()`);

      await t.step('真刷新');
      await t.reload();
      const s7 = await st();
      t.assert(
        's31-survives-reload',
        /1$/.test(s6.rec) && s7.fav === s5.fav && s7.rec === s6.rec && !s7.tags.length && s7.n === s0.n,
        `刷新后「${s7.fav}」「${s7.rec}」· 条件回到没设 ${!s7.tags.length}`
      );
      await t.click('#catFavBtn');
      const s8 = await st();
      await t.click('#catFavBtn');
      await t.click('#catRecBtn');
      const s9 = await st();
      t.assert(
        's31-fav-and-recent-views',
        s8.ids.slice().sort().join() === s4.ids.slice(0, 2).sort().join() && s9.ids.join() === s4.ids[2],
        `收藏 ${s8.ids} · 最近 ${s9.ids}`
      );
      const noDoc = await t.eval(
        `!/md_cat|"fav"/.test(exportDocJSON()+(STORE.get(DOC_KEY)||'')+(STORE.get(ITEMS_KEY)||''))`
      );
      t.assert('s31-not-in-plan', noDoc, '户型文档 / 家具存档里没有收藏');

      await t.step('叠上两条到零结果 → 点「去掉…」放宽 → 键盘点掉剩下的');
      await t.click('#catFilterBtn');
      await t.click('#catStore button[data-k="Amazon"]');
      const s10 = await st();
      await t.shot('s31-zero');
      const relax = await t.eval(`[...document.querySelectorAll('#catRelax button')].map(b=>b.textContent)`);
      await t.click('#catRelax button[data-k="store"]');
      const s11 = await st();
      await t.click('#catPrice button[data-k="p0"]');
      await t.click('#catPrice button[data-k="p1"]');
      await t.click('#catPrice button[data-k="p2"]');
      const s12 = await st();
      await t.eval(`document.querySelector('#catTags .tag').focus()`);
      for (let i = 0; i < 3; i++) await t.key('Enter', 'Enter', 13);
      const s13 = await st();
      await t.key('Enter', 'Enter', 13);
      const s14 = await st();
      t.assert(
        's31-zero-then-relax',
        s10.n === 0 && relax.some((x) => /品牌 \/ 店 Amazon」→ 1 件/.test(x)) && s11.n === 1,
        `零结果给出 ${relax.join(' | ')} → 点了剩 ${s11.n} 件`
      );
      t.assert(
        's31-tags-off-one-by-one',
        s12.tags.length === 4 && s13.tags.length === 1 && s14.tags.length === 0 && s14.n === s0.n,
        `标签 ${s12.tags.length} → 回车三下 ${s13.tags.length} → 再一下 ${s14.tags.length} · 目录回到 ${s14.n} 件`
      );
    },
  },

  {
    name: 's31b-variants',
    title:
      'S31-2 同款不同色一张卡：真鼠标点色点 → 缩略图 / 名字换掉、没摆家具 → 点卡片摆的是这个色 → 「+N」全摊开 → 方向键换色、回车摆 → 检视面板换色一步撤销 → 搜 navy 卡片就是海军蓝',
    run: async (t) => {
      const card = (id) => `#catList .catGroup .catCard:has(.ph[data-thumb="${id}"])`;
      const read = (id) =>
        t.eval(`(()=>{const c=document.querySelector(${JSON.stringify(card(id))});if(!c)return null;const p=c.querySelector('.ph');
          return {id:p.dataset.thumb, bg:p.style.backgroundImage.length>200?p.style.backgroundImage.slice(-120):'', tint:(c.querySelector('.vdN')||{}).textContent, dots:c.querySelectorAll('.vd').length, n:state.items.length};})()`);
      const thumbed = (id) =>
        t.waitFor(`!!document.querySelector(${JSON.stringify(card(id) + ' .ph.has')})`, 20000, id + ' 的缩略图');
      const last = () => t.eval(`(()=>{const i=state.items[state.items.length-1];return i&&i.ref;})()`);

      await t.step('搜 figgy，点第二个色点');
      await t.type('#catSearch', 'figgy');
      await thumbed('figgy-0');
      const a = await read('figgy-0');
      await t.click(card('figgy-0') + ' .vd[data-v="figgy-1"]');
      await thumbed('figgy-1');
      const b = await read('figgy-1');
      t.assert(
        's31b-dot-mouse',
        a.dots === 5 && b.tint !== a.tint && b.bg !== a.bg && b.n === a.n && (await read('figgy-0')) === null,
        `「${a.tint}」→「${b.tint}」· 缩略图换了 ${b.bg !== a.bg} · 没摆家具 ${b.n === a.n}`
      );
      await t.click(card('figgy-1') + ' .ph');
      await t.waitFor(`state.items.length===${a.n + 1}`, 5000, '摆上一件');
      t.assert('s31b-card-places-shown-colour', (await last()) === 'figgy-1', `摆的是 ${await last()}`);

      await t.step('「+N」摊开，点最后一个颜色');
      await t.click(card('figgy-1') + ' .vdMore');
      const all = await t.eval(
        `[...document.querySelectorAll(${JSON.stringify(card('figgy-1') + ' .vd')})].map(x=>x.dataset.v)`
      );
      const want = await t.eval(`catGroupOf('figgy-1').items.map(c=>c.id)`);
      await t.click(card('figgy-1') + ` .vd[data-v="${all[all.length - 1]}"]`);
      await t.shot('s31b-dots-open');
      t.assert(
        's31b-all-colours',
        all.join() === want.join() && (await read(all[all.length - 1])).n === a.n + 1,
        `摊开 ${all.length} 个 = 目录里的 ${want.length} 个 · 点「+N」和色点都没多摆家具`
      );

      await t.step('键盘：Tab 到色点，→ → 换两个颜色，焦点回到卡片按回车');
      await t.type('#catSearch', 'nomad');
      await t.eval(`document.querySelector(${JSON.stringify(card('nomad3-0'))}).focus()`);
      const pos0 = await t.eval(`JSON.stringify(state.items.map(i=>[i.x,i.y]))`);
      await t.key('Tab', 'Tab', 9);
      const onDot = await t.eval(`document.activeElement.dataset.v||''`);
      await t.key('ArrowRight', 'ArrowRight', 39);
      await t.key('ArrowRight', 'ArrowRight', 39);
      const kb = await t.eval(`document.activeElement.dataset.v||''`);
      const pos1 = await t.eval(`JSON.stringify(state.items.map(i=>[i.x,i.y]))`);
      await t.eval(`document.activeElement.closest('.catCard').focus()`);
      await t.key('Enter', 'Enter', 13);
      await t.waitFor(`state.items.length===${a.n + 2}`, 5000, '回车摆上一件');
      t.assert(
        's31b-dots-real-keys',
        onDot === 'nomad3-0' && kb === 'nomad3-2' && pos0 === pos1 && (await last()) === 'nomad3-2',
        `焦点 ${onDot} → ${kb} · 选中的家具没被方向键挪走 ${pos0 === pos1} · 摆的是 ${await last()}`
      );

      await t.step('检视面板点「海军蓝」→ ⌘Z');
      const it = `state.items[state.items.length-1]`;
      const before = await t.eval(`JSON.stringify(${it})`);
      await t.click('#pTints .vd[data-v="nomad3-1"]');
      const after = await t.eval(`JSON.stringify(${it})`);
      await t.shot('s31b-inspector');
      await t.eval(`document.activeElement&&document.activeElement.blur()`);
      await t.key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2);
      const undone = await t.eval(`JSON.stringify(${it})`);
      t.assert(
        's31b-inspector-undo',
        after === before.replace('nomad3-2', 'nomad3-1') && undone === before,
        `${before} → ${after} · 撤销一步回到原样 ${undone === before}`
      );

      await t.step('搜 navy');
      await t.type('#catSearch', '');
      await t.type('#catSearch', 'navy');
      const navy = await t.eval(`[...document.querySelectorAll('#catList .catGroup .ph')].map(e=>e.dataset.thumb)`);
      await t.shot('s31b-navy');
      t.assert('s31b-search-navy', navy.includes('nomad3-1') && !navy.includes('nomad3-2'), navy.join());
    },
  },

  {
    name: 's31b-rooms',
    title:
      'S31-2 房间按钮 = 筛选：真点「客厅」只剩客厅会用的 → 叠搜索 → 零结果点「去掉房间」放宽 → 再点一次取消 → 键盘按「卧室」',
    run: async (t) => {
      const st = () =>
        t.eval(`({n:document.querySelectorAll('#catList .catGroup .catCard').length,
          on:[...document.querySelectorAll('#catChips .on')].map(b=>b.dataset.chip).join(),
          tags:[...document.querySelectorAll('#catTags .tag')].map(b=>b.textContent),
          heads:[...document.querySelectorAll('#catList .catGroup h3')].map(h=>h.firstChild.textContent), top:document.querySelector('#catList').scrollTop})`);
      const s0 = await st();
      const at = () => t.rectOf('#catChips button[data-chip="客厅"]');
      const p0 = await at();
      await t.click('#catChips button[data-chip="客厅"]');
      const s1 = await st(),
        p1 = await at();
      t.assert('s31b-room-chip-stays', p0.x === p1.x && p0.y === p1.y, '点了以后按钮没挪位置：原地再点一次就是取消');
      await t.shot('s31b-room-living');
      t.assert(
        's31b-room-click',
        s1.on === '客厅' &&
          s1.n < s0.n &&
          s1.heads[0] === '沙发 / 单椅' &&
          !s1.heads.includes('床 / 婴儿床') &&
          s1.tags.length === 1,
        `${s0.n} → ${s1.n} 件 · ${s1.heads.join('、')} · 标签 ${s1.tags}`
      );
      await t.type('#catSearch', '婴儿床');
      const s2 = await st();
      await t.shot('s31b-room-zero');
      await t.click('#catRelax button[data-k="room"]');
      const s3 = await st();
      t.assert(
        's31b-room-zero-relax',
        s2.n === 0 && s2.on === '客厅' && s3.n > 0 && s3.on === '全部',
        `零结果 → 放宽后 ${s3.n} 件`
      );
      await t.type('#catSearch', '');
      await t.click('#catChips button[data-chip="书房"]');
      const s4 = await st();
      await t.click('#catChips button[data-chip="书房"]');
      const s5 = await st();
      await t.eval(`document.querySelector('#catChips button[data-chip="卧室"]').focus()`);
      await t.key('Enter', 'Enter', 13);
      const s6 = await st();
      t.assert(
        's31b-room-toggle-and-key',
        s4.on === '书房' && s5.on === '全部' && s5.n === s0.n && s6.on === '卧室' && s6.heads.includes('床头柜'),
        `书房 ${s4.n} → 再点一次 ${s5.n} · 回车「卧室」${s6.n}`
      );
    },
  },

  {
    name: 's33-trial',
    title:
      '潜在用户试用：欢迎卡开着就从备份恢复 → 确认框在最上面；英尺刷新后面积还是 sq ft；随手描四个角墙是直的；按加元看链接去加拿大站；衣柜离床太近会说',
    run: async (t) => {
      const seen = (sel) =>
        t.eval(`(()=>{const e=document.querySelector('${sel}'), r=e.getBoundingClientRect();
          const h=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2); return r.width>0 && !!h && (h===e || e.contains(h));})()`);

      await t.step('描墙：四个角各差一两个像素（不按 Shift）');
      await t.eval(`createBlankPlan()`);
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID && DOC.walls.length===0`, 8000, '空白户型');
      const pid = await t.eval('PLAN_ID');
      await t.eval(`document.querySelector('#unitSeg button[data-u="ft"]').click()`);
      await t.click('#btnWallEdit');
      await t.click('#wtoolSeg button[data-t="wall"]');
      const c = await t.eval(
        `(()=>{const r=svg.getBoundingClientRect(), m=svg.getScreenCTM().inverse(); const q=(x,y)=>{const p=new DOMPoint(x,y).matrixTransform(m); return [p.x/S,p.y/S];}; return q(r.x+r.width/2, r.y+r.height/2);})()`
      );
      const base = await t.planPoint(c[0], c[1]);
      const corner = [
        [-220, -150],
        [220, -148],
        [218, 150],
        [-218, 149],
        [-220, -150],
      ];
      for (const [x, y] of corner) await t.click({ x: base.x + x, y: base.y + y });
      await t.key('Enter', 'Enter', 13);
      const walls = await t.eval(`DOC.walls.map(w=>({a:w.geom.a||w.geom.p1, b:w.geom.b||w.geom.p2, g:w.geom}))`);
      const skew = await t.eval(
        `effWalls().map(s=>Math.min(Math.abs(s.x1-s.x2), Math.abs(s.y1-s.y2))).reduce((a,b)=>Math.max(a,b),0)`
      );
      const lens = await t.eval(`effWalls().map(s=>+Math.hypot(s.x1-s.x2, s.y1-s.y2).toFixed(3))`);
      t.assert('s33-trace-straight', walls.length === 4 && skew < 1e-6, `${walls.length} 段 · 最歪 ${skew}`);
      t.assert('s33-trace-equal', lens[0] === lens[2] && lens[1] === lens[3], lens.join(' / '));
      await t.shot('s33-trace');

      await t.step('真的斜墙照样画得出来');
      const n0 = walls.length;
      await t.click({ x: base.x - 100, y: base.y - 60 });
      await t.click({ x: base.x + 100, y: base.y - 30 });
      await t.key('Enter', 'Enter', 13);
      const slant = await t.eval(`(()=>{const s=effWalls().at(-1); return Math.abs(s.y1-s.y2);})()`);
      t.assert('s33-slant-kept', (await t.eval('DOC.walls.length')) === n0 + 1 && slant > 0.3, `斜 ${slant}`);
      await t.key('z', 'KeyZ', 90, 4);
      await t.click('#wDone');

      await t.step('刷新：面积还是 sq ft');
      const txt = () => t.eval(`[...document.querySelectorAll('.roomlabel')].map(e=>e.textContent).join('|')`);
      const before = await txt();
      await t.reload();
      const after = await txt();
      t.assert('s33-unit-after-reload', /sq ft/.test(before) && after === before, `${before} → ${after}`);

      await t.step('衣柜离床 18 cm：说出离床多远、走不过去，图上一条黄线');
      await t.eval(`(()=>{const P=[60,0]; const b=catalogAll().find(e=>e.kind==='bed'&&e.w>=140), w=catalogAll().find(e=>e.kind==='wardrobe');
        window.__bw=[b,w]; state.items=[{uid:9001,ref:b.id,x:P[0],y:P[1],rot:0},{uid:9002,ref:w.id,x:P[0]+cm2ft(b.w/2+18+w.d/2),y:P[1],rot:90}]; uidSeq=9003; selOnly(9002); drawFurniture(); updateProps();})()`);
      const say = () => t.eval(`document.querySelector('#pClear').textContent`);
      const s1 = await say(),
        m1 = await t.eval(`document.querySelectorAll('.gapMarks line').length`);
      await t.shot('s33-gap');
      t.assert('s33-gap-front', /正面离「.+」只有 7".*柜门 \/ 抽屉开不全/.test(s1) && m1 >= 1, s1);
      await t.eval(`(()=>{const i=state.items[1]; i.rot=270; drawFurniture(); updateProps();})()`);
      const s2 = await say();
      t.assert('s33-gap-aisle', /之间只有 7".*人走不过去/.test(s2), s2);
      await t.eval(`(()=>{const i=state.items[1]; i.x+=cm2ft(60); drawFurniture(); updateProps();})()`);
      const s3 = await say();
      t.assert('s33-gap-ok', !/只有/.test(s3) && /离「.+」2' 7"/.test(s3), s3);
      await t.eval(
        `(()=>{const n=catalogAll().find(e=>e.kind==='nightstand'), b=__bw[0]; state.items[1]={uid:9002,ref:n.id,x:state.items[0].x+cm2ft(b.w/2+5+n.w/2),y:state.items[0].y,rot:0}; selOnly(9002); drawFurniture(); updateProps();})()`
      );
      const s4 = await say();
      t.assert('s33-gap-nightstand-quiet', !/只有/.test(s4), s4);

      await t.step('按加元看：有加拿大页的去加拿大站，没有的标明美国站');
      const link = async (js, cur) =>
        t.eval(
          `(()=>{setCurrency('${cur}'); const e=catalogAll().find(${js}); state.items[1].ref=e.id; drawFurniture(); updateProps(); const a=document.querySelector('#pUrl'); return a.href+' '+a.textContent;})()`
        );
      const a1 = await link('e=>e.urlCA', 'cad'),
        a2 = await link('e=>e.urlCA', 'usd'),
        a3 = await link('e=>!e.noPrice&&!e.urlCA&&/ikea.com.us/.test(e.url)', 'cad');
      t.assert(
        's33-link-ca',
        /ikea\.com\/ca\/en\/p\//.test(a1) && /ikea\.com\/us\//.test(a2) && /美国站/.test(a3),
        [a1, a2, a3].join(' ; ')
      );
      const csvUrl = await t.eval(
        `(()=>{setCurrency('cad'); state.items[1].ref=catalogAll().find(e=>e.urlCA).id; const r=shoppingListNow().rows.map(r=>r.url).join(); setCurrency('usd'); return r;})()`
      );
      t.assert('s33-csv-ca', /ikea\.com\/ca\//.test(csvUrl), csvUrl);

      await t.step('欢迎卡开着，点「打开收到的备份…」选文件');
      const json = await t.eval(`exportBackupJSON()`);
      const files = t.tmpPack('s33-backup.json', JSON.parse(json));
      await t.eval(`document.querySelector('#miFirstRun').click()`);
      t.assert('s33-card-has-restore', await seen('#frRestore').catch(() => false), '卡上有「打开收到的备份…」');
      await t.setFiles('#fileDoc', files);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 8000, '确认框');
      await t.shot('s33-restore');
      t.assert('s33-restore-on-top', (await seen('#docOk')) && (await seen('#docInfo')), '确认框没被欢迎卡盖住');
      await t.click('#docCancel');
      t.assert('s33-card-back', await seen('#frStart'), '取消后欢迎卡还在，可以选别的路');
      await t.setFiles('#fileDoc', files);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 8000, '确认框');
      await t.click('#docOk');
      await t.waitFor(`PLAN_ID!==${JSON.stringify(pid)} && docImported()`, 8000, '恢复好');
      t.assert(
        's33-card-closed',
        !(await t.firstRunVisible()) && (await stateOf(t)).items === 2,
        '恢复后欢迎卡收起、家具都在'
      );
      await t.eval(`document.querySelector('#unitSeg button[data-u="cm"]').click()`);
    },
  },

  {
    name: 's35-desktop',
    title:
      '电脑端收尾：黑家具是黑的、白床是白的、夜里贴墙的落地灯不成一团死白；车库门；底图藏了刷新还藏着；打开已有的备份先说一声；打印框的关闭按钮不折行',
    run: async (t) => {
      await t.step('一间带车库门的房');
      await t.eval(`createBlankPlan()`);
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID && DOC.walls.length===0`, 8000, '空白户型');
      await t.eval(`(()=>{closeFirstRun(); setWallEdit(true,'build'); document.querySelector('#wtoolSeg button[data-t="wall"]').click();
        wallEdit.drawPts=[[0,0],[22,0],[22,16],[0,16],[0,0]]; applyDrawWallChain(); const d=pushUserDoor(3,0,12,0); window.__G=d.id; wallEdit.tool='select'; wallEdit.sel={kind:'door',id:d.id}; build2D(); updateWallBarFromSel();
        for(let i=0;i<5 && entById(__G).kind!=='garage';i++) document.querySelector('#dKind').click(); fit2DToContent();})()`);
      await t.shot('s35-garage-2d');
      const g1 = await t.eval(
        `({k:entById(__G).kind, up:document.querySelectorAll('#svg2d .garageUp').length, sw:doorSweeps().length, errs:SCHEMA.Project.validate(DOC).length, on:document.querySelector('#dKind').textContent})`
      );
      t.assert(
        's35-garage-2d',
        g1.k === 'garage' && g1.up === 1 && g1.sw === 0 && g1.errs === 0 && /车库/.test(g1.on),
        JSON.stringify(g1)
      );

      await t.step('颜色：黑褐茶几、白床单、贴墙落地灯同框');
      await t.eval(`(()=>{setWallEdit(false); const lamp={id:'lersta-0'};
        state.items=[{uid:1,ref:'lack_ct',x:7.5,y:9,rot:0},{uid:2,ref:'bed-metal-q',x:15.5,y:12,rot:0},{uid:3,ref:lamp.id,x:11,y:15,rot:0}]; uidSeq=9; save(); drawFurniture(); pendingView={name:'x',x:11,y:3,yaw:0,pitch:-14,fov:80,night:false}; setView('fp');})()`);
      await t.waitFor(`three && three.camMode==='fp' && three.furnMap && three.furnMap.size===3`, 60000, '进室内');
      await new Promise((r) => setTimeout(r, 2500));
      /* 取一件顶面上一点在画面里的亮度；量画布，不量截图 */
      const lum = (expr) =>
        t.eval(
          `(()=>{three.renderer.render(three.scene,three.cam); const v=(${expr}).project(three.cam), g=three.renderer.getContext(), w=g.drawingBufferWidth, h=g.drawingBufferHeight, b=new Uint8Array(9*9*4);
            g.readPixels(Math.round((v.x+1)/2*w)-4, Math.round((v.y+1)/2*h)-4, 9, 9, g.RGBA, g.UNSIGNED_BYTE, b); let s=0; for(let i=0;i<b.length;i+=4) s+=.2126*b[i]+.7152*b[i+1]+.0722*b[i+2]; return Math.round(s/81);})()`
        );
      const top = (uid) =>
        `(()=>{const i=state.items.find(q=>q.uid===${uid}), b=new THREE.Box3().setFromObject(three.furnMap.get(${uid}).g); return new THREE.Vector3(i.x, ${uid === 1 ? 'b.max.y' : 'cm2ft(58)'}, i.y);})()`;
      const dark = await lum(top(1));
      const bed = await lum(top(2));
      await t.shot('s35-day');
      t.assert('s35-dark-is-dark', dark < 75, `黑褐茶几顶面 ${dark}/255（以前 100 上下的蓝灰）`);
      t.assert('s35-white-is-white', bed > 195, `床单 ${bed}/255（以前 184）`);
      t.assert(
        's35-once',
        await t.eval(
          `(()=>{const m=[]; const g=furn3D({uid:-1,ref:'lack_ct',x:0,y:0,rot:0}, itemSpec({ref:'lack_ct'})); g.traverse(o=>{if(o.isMesh) m.push(o.material);}); const a=m.map(q=>q.color.getHex()).join(); furnLinear(g); return m.every(q=>q.color.lin||mapTinted(q.map)) && a===m.map(q=>q.color.getHex()).join();})()`
        ),
        '换算只做一次'
      );
      await t.eval(`document.querySelector('#dnNight').click()`);
      await new Promise((r) => setTimeout(r, 1500));
      const night = await t.eval(
        `(()=>{three.renderer.render(three.scene,three.cam); const g=three.renderer.getContext(), w=g.drawingBufferWidth, h=g.drawingBufferHeight, b=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,b); let n=0,c=0; for(let i=0;i<b.length;i+=28){ n++; if(b[i]>=250&&b[i+1]>=245&&b[i+2]>=235) c++; } return {white:+(c/n*100).toFixed(2), near:+lampNear(new THREE.Vector3(11,5,15)).toFixed(2), far:lampNear(new THREE.Vector3(11,5,8))};})()`
      );
      await t.shot('s35-night');
      t.assert('s35-night-lamp', night.white < 1.5 && night.near < 0.6 && night.far === 1, JSON.stringify(night));

      await t.step('底图藏了，刷新还藏着；换一份户型不受影响');
      await t.eval(
        `(()=>{setView('2d'); const c=document.createElement('canvas'); c.width=c.height=40; c.getContext('2d').fillRect(0,0,40,40); DOC.baseImage={data:c.toDataURL('image/png'),w:40,h:40,ox:0,oy:0,mPerPx:.15}; saveGeoImpl(); setBaseImgShown(false); STORE.flush();})()`
      );
      await t.reload();
      const b1 = await t.eval(`({has:!!DOC.baseImage, shown:showBaseImg, list:baseHideList().length})`);
      await t.eval(`setBaseImgShown(true)`);
      const b2 = await t.eval(`({shown:showBaseImg, list:baseHideList().length})`);
      t.assert(
        's35-base-hide',
        b1.has && !b1.shown && b1.list === 1 && b2.shown && b2.list === 0,
        JSON.stringify([b1, b2])
      );

      await t.step('再打开同一份备份：先说已经有一份');
      const dup = await t.eval(
        `(()=>{const r=importDocFromJSON(exportBackupJSON()); showDocConfirm(r.doc,'a.json'); const has=!!document.querySelector('#docDup'); r.doc.name='没用过的名字'; showDocConfirm(r.doc,'b.json'); const no=!document.querySelector('#docDup'); document.querySelector('#docModal').style.display='none'; return {has,no};})()`
      );
      t.assert('s35-dup', dup.has && dup.no, JSON.stringify(dup));

      await t.step('打印预览：关闭按钮在右上角');
      await t.eval(`printOpen()`);
      await new Promise((r) => setTimeout(r, 600));
      const pv = await t.eval(
        `(()=>{const a=document.querySelector('#pvClose').getBoundingClientRect(), h=document.querySelector('#printDlg h3').getBoundingClientRect(), d=document.querySelector('#printDlg').getBoundingClientRect(); return {dy:Math.round(Math.abs((a.top+a.bottom)/2-(h.top+h.bottom)/2)), right:Math.round(d.right-a.right)};})()`
      );
      await t.shot('s35-print');
      t.assert('s35-print-close', pv.dy <= 12 && pv.right <= 24, JSON.stringify(pv));
      await t.eval(`printClose()`);
    },
  },

  {
    name: 's34-trial',
    title:
      '第二轮试用：柜子 / 沙发堵在门口会说；价格能自己改、没价的件会提醒、预算能带税；恢复框数全楼层；选错文件说人话；欢迎卡上直接选单位和币种',
    run: async (t) => {
      await t.step('欢迎卡：选英尺和 CA$');
      await t.eval(`createBlankPlan()`);
      await t.waitFor(`PLAN_ID!==BUILTIN_PLAN_ID && DOC.walls.length===0`, 8000, '空白户型');
      await t.eval(`document.querySelector('#miFirstRun').click()`);
      await t.click('.frPref button[data-fu="ft"]');
      await t.click('.frPref button[data-fc="cad"]');
      await t.shot('s34-welcome');
      t.assert(
        's34-welcome-prefs',
        await t.eval(
          `state.unit==='ft' && curNow()==='cad' && [...document.querySelectorAll('.frPref button.on')].map(b=>b.textContent).join()==='英尺,CA$'`
        ),
        '英尺 / CA$'
      );
      await t.eval(`closeFirstRun()`);

      await t.step('一间房：平开门朝外开、一扇推拉门');
      await t.eval(`(()=>{setWallEdit(true,'build'); document.querySelector('#wtoolSeg button[data-t="wall"]').click();
        wallEdit.drawPts=[[0,0],[20,0],[20,14],[0,14],[0,0]]; applyDrawWallChain(); setWallEdit(false);
        const a=pushUserDoor(4,0,6.7,0), b=pushUserDoor(10,14,16,14); b.kind='slide'; a.side=-1; build2D();
        const y=doorSweeps()[0].poly.map(p=>p[1]).reduce((m,v)=>m+v,0); if(y>0){ a.side=1; build2D(); }
        window.__D=catalogAll().find(e=>e.kind==='dresser'&&e.w>=120&&priceOf(e)).id; window.__S=catalogAll().find(e=>e.kind==='sofa'&&e.w>=200&&priceOf(e)).id;})()`);
      const put = (list) =>
        t.eval(
          `(()=>{state.items=${list}; uidSeq=9100; selOnly(9001); drawFurniture(); updateProps(); return document.querySelector('#pClear').textContent+' '+[...(furnWarn.get(9001)||[])]+' '+[...(furnWhy.get(9001)||[])];})()`
        );
      const w1 = await put(`[{uid:9001,ref:__D,x:5.35,y:1.2,rot:0}]`);
      await t.shot('s34-door');
      t.assert('s34-swing-far-side', /挡在门口/.test(w1) && !/blocksDoor/.test(w1), w1);
      const w2 = await put(`[{uid:9001,ref:__S,x:13,y:14-1.0-cm2ft(itemSpec({ref:__S}).d)/2,rot:0}]`);
      t.assert('s34-slide', /挡在门口/.test(w2), w2);
      const w3 = await put(`[{uid:9001,ref:__D,x:12,y:1.2,rot:0}]`);
      const w4 = await put(`[{uid:9001,ref:__S,x:13,y:14-2.2-cm2ft(itemSpec({ref:__S}).d)/2,rot:0}]`);
      t.assert('s34-quiet', !/挡在门口/.test(w3) && !/挡在门口/.test(w4), w3 + ' ; ' + w4);
      const w5 = await put(`[{uid:9001,ref:__D,x:40,y:7,rot:0}]`);
      t.assert('s34-outside', /在房子外面/.test(w5), w5);

      await t.step('自己改价：两件同款一起变，清空用回目录价；坏值不收');
      await t.eval(
        `(()=>{const n=catalogAll().find(e=>e.noPrice&&e.kind==='wardrobe').id; state.items=[{uid:9001,ref:__D,x:12,y:2,rot:0},{uid:9002,ref:__D,x:12,y:6,rot:0},{uid:9003,ref:n,x:4,y:10,rot:0}]; selOnly(9001); drawFurniture(); save(); showPropsTab('insp', true);})()`
      );
      const total = () => t.eval(`layoutStats(state.items).sum`);
      const base = await total();
      const fill = async (sel, v) => {
        await t.type(sel, v);
        await t.key('Enter', 'Enter', 13);
      };
      await fill('#pMyPrice', '100.5');
      await t.shot('s34-price');
      const p1 = await t.eval(
        `({sum:layoutStats(state.items).sum, t:document.querySelector('#pPrice').textContent, n:state.items.filter(i=>i.myPrice).length, rows:shoppingListNow().rows.map(r=>r.unit+'|'+r.extra), tot:shoppingListNow().total})`
      );
      t.assert(
        's34-price',
        p1.sum === 201 && p1.tot === 201 && p1.n === 2 && p1.rows.includes('100.5|自己填的价'),
        JSON.stringify(p1)
      );
      await fill('#pMyPrice', '-5');
      t.assert('s34-price-bad', (await total()) === 201, '负数不收');
      await t.key('z', 'KeyZ', 90, 4);
      t.assert('s34-price-undo', Math.abs((await total()) - base) < 0.001, `${base}`);
      await t.eval(`selOnly(9001); drawFurniture();`);
      await fill('#pMyPrice', '100.5');

      await t.step('清单：没价的件点得到、填上就不提醒；预算按含税比');
      await t.eval(`showPropsTab('list', true)`);
      await fill('#plBudgetIn', '500');
      await fill('#plTaxIn', '13');
      const b1 = await t.eval(
        `({l:document.querySelector('#plBudgetLeft').textContent, n:document.querySelector('#plNoPrice').textContent, s:document.querySelector('#plSumNote').textContent})`
      );
      await t.shot('s34-list');
      t.assert(
        's34-tax-left',
        /含税还剩 CA\$273/.test(b1.l) && /1 件没价格/.test(b1.n) && /不含税.*13% 税约 CA\$227/.test(b1.s),
        JSON.stringify(b1)
      );
      await t.click('#plNoPrice');
      t.assert('s34-goto-noprice', (await t.eval('selected')) === 9003, '选中没价的那件');
      await fill('#pMyPrice', '200');
      t.assert(
        's34-noprice-gone',
        await t.eval(
          `getComputedStyle(document.querySelector('#plNoPrice')).display==='none' && layoutStats(state.items).sum===401`
        ),
        '填上价就算进合计'
      );
      await t.eval(`showPropsTab('list', true)`);
      await fill('#plTaxIn', '99');
      const tax = await t.eval(`LAYOUTS.layoutById(LAY, LAY.cur).budget`);
      t.assert('s34-tax-bad', tax.tax === 13 && tax.v === 500, JSON.stringify(tax));

      await t.step('刷新还在');
      await t.eval(`save()`);
      await t.reload();
      t.assert(
        's34-reload',
        await t.eval(
          `layoutStats(state.items).sum===401 && LAYOUTS.layoutById(LAY, LAY.cur).budget.tax===13 && curNow()==='cad'`
        ),
        '价格 / 税率 / 币种'
      );

      await t.step('两层的备份：确认框数全；不相干的文件说人话');
      await t.eval(`addLevelUI('up')`).catch(() => {});
      const n = await t.eval(
        `(()=>{const L=LV.sortedLevels(DOC); return {L:L.length, w:L.reduce((a,l)=>a+((l.id===DOC.level ? DOC.walls : (LV.levelContentOf(DOC,l.id)||{}).walls)||[]).length,0)};})()`
      );
      const good = t.tmpPack('s34-good.json', JSON.parse(await t.eval(`exportBackupJSON()`)));
      const bad = t.tmpPack('s34-bad.json', { hello: 1 });
      const cutF = t.tmpPack('s34-cut.json', {});
      writeFileSync(cutF[0], readFileSync(good[0], 'utf8').slice(0, 900));
      /* 读文件失败要出声：第一次失败会自己再试，两次都失败才提示 */
      const rd = (k) =>
        t.eval(
          `new Promise(r=>{let n=0; readFileText({name:'x.json', text:()=>++n<=${k} ? Promise.reject(new Error('NotReadable')) : Promise.resolve('ok')}).then(v=>r(v+n)); setTimeout(()=>r(document.querySelector('#toast').textContent), 900);})`
        );
      const [r1, r2] = [await rd(1), await rd(9)];
      t.assert('s34-unreadable', r1 === 'ok2' && /读不了「x.json」/.test(r2), JSON.stringify([r1, r2]));
      await t.eval(`(()=>{window.__log=[]; const o=console.warn; console.warn=(...a)=>{__log.push(a.map(String).join(' ')); o(...a);};
        document.querySelector('#fileDoc').addEventListener('change', ()=>__log.push('change'), true); new MutationObserver(()=>__log.push('提示：'+document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'), {childList:true});})()`);
      await t.setFiles('#fileDoc', bad);
      await t
        .waitFor(`/不是 MiniDen 的备份/.test(document.querySelector('#toast').textContent)`, 20000, '说人话')
        .catch(async (e) => {
          throw new Error(e.message + ' · 页面上发生的：' + (await t.eval(`JSON.stringify(__log)`)));
        });
      await t.setFiles('#fileDoc', cutF);
      await t.waitFor(`/不完整/.test(document.querySelector('#toast').textContent)`, 20000, '断了一半的备份说不完整');
      await t.setFiles('#fileDoc', good);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 8000, '确认框');
      const info = await t.eval(`document.querySelector('#docInfo').textContent`);
      await t.shot('s34-restore');
      t.assert(
        's34-restore-levels',
        n.L === 2 && info.includes('2 层') && info.includes('墙 ' + n.w + ' '),
        JSON.stringify(n) + info
      );
      await t.click('#docCancel');
    },
  },

  {
    name: 's33-phone',
    title:
      '手机只看版（390×844，真触摸）：打开备份 → 平面图拖和捏、点一件看价格 → 3D 拖着看 → 清单 → 什么都改不动；拉宽窗口回到完整界面',
    run: async (t) => {
      const snap = () => t.eval(`JSON.stringify([DOC.walls, DOC.windows, DOC.doors, state.items])`);
      const tap = async (p) => {
        await t.touch('touchStart', [{ ...p, id: 1 }]);
        await t.touch('touchEnd', []);
        await new Promise((r) => setTimeout(r, 80));
      };
      const swipe = async (a, b) => {
        await t.touch('touchStart', [{ ...a, id: 1 }]);
        for (let i = 1; i <= 6; i++)
          await t.touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6, id: 1 }]);
        await t.touch('touchEnd', []);
        await new Promise((r) => setTimeout(r, 80));
      };
      const nav = async (v) => tap(await t.rectOf(`#phNav button[data-v="${v}"]`));

      await t.step('电脑上摆好两件，存一份备份');
      await t.eval(`(()=>{const KV=catalogAll().find(e=>/^KIVIK/.test(e.name)&&e.kind==='sofa').id; createBlankPlan(); setWallEdit(true,'build'); document.querySelector('#wtoolSeg button[data-t="wall"]').click();
        wallEdit.drawPts=[[0,0],[24,0],[24,16],[0,16],[0,0]]; applyDrawWallChain(); setWallEdit(false); addItem(KV,{x:12,y:5}); addItem(KV,{x:12,y:12}); selOnly(null); drawFurniture();})()`);
      const files = t.tmpPack('s33-phone.json', JSON.parse(await t.eval(`exportBackupJSON()`)));

      await t.step('手机尺寸：只剩平面图和底下四个按钮');
      await t.viewport(390, 844);
      await t.waitFor(`document.body.classList.contains('phone')`, 5000, '手机只看版');
      const gone = await t.eval(
        `['#catalog','#modeSeg','#btnMore','#undoSeg','#propsTabs','#narrowTip','#totals'].filter(q=>{const r=document.querySelector(q).getBoundingClientRect(); return r.width>0&&r.height>0;})`
      );
      const fit = await t.eval(
        `(()=>{const f=[...document.querySelectorAll('#furn .furn')].map(e=>e.getBoundingClientRect()); return {over:document.documentElement.scrollWidth, w:svg.getBoundingClientRect().width, in:f.length===2&&f.every(r=>r.left>=0&&r.right<=390&&r.top>49&&r.bottom<792)};})()`
      );
      t.assert(
        's33-phone-layout',
        !gone.length && fit.over <= 390 && fit.w === 390 && fit.in,
        `${gone.join()} ${JSON.stringify(fit)}`
      );

      await t.eval(`document.querySelector('#miFirstRun').click()`);
      const wel = await t.eval(
        `[...document.querySelectorAll('#firstRun .frBtns button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>b.textContent)`
      );
      await t.shot('s33-phone-welcome');
      t.assert('s33-phone-welcome', wel.length === 2 && /收到的备份/.test(wel[0]), wel.join(' / '));
      await t.eval(`closeFirstRun()`);

      await t.step('打开备份…');
      const pid = await t.eval('PLAN_ID');
      const op = await t.rectOf('#phOpen');
      await t.setFiles('#fileDoc', files);
      await t.waitFor(`document.querySelector('#docModal').style.display==='flex'`, 8000, '确认框');
      await t.shot('s33-phone-restore');
      await tap(await t.rectOf('#docOk'));
      await t.waitFor(`PLAN_ID!==${JSON.stringify(pid)} && state.items.length===2`, 8000, '恢复好');
      t.assert('s33-phone-restore', op.w >= 60, '按钮看得见，恢复好了');
      const base = await snap();

      await t.step('点一件沙发：名字、尺寸、价格');
      const it = await t.eval(`[state.items[0].x, state.items[0].y]`);
      let p = await t.planPoint(it[0], it[1]);
      await tap(p);
      const card = await t.eval(`document.querySelector('#phCard').textContent`);
      await t.shot('s33-phone-2d');
      const lap = await t.eval(
        `(()=>{const a=document.querySelector('#toast').getBoundingClientRect(), b=document.querySelector('#phCard').getBoundingClientRect(); return {h:a.height, gap:b.top-a.bottom};})()`
      );
      t.assert('s33-phone-toast', lap.h < 120 && lap.gap > 0, `提示条高 ${lap.h}，离价格卡 ${lap.gap}`);
      t.assert('s33-phone-card', /KIVIK/.test(card) && /\$\d/.test(card) && /产品页/.test(card), card);

      await t.step('在沙发上拖 = 平移；两指 = 缩放');
      const vb0 = await t.eval(`({...vb})`);
      await swipe(p, { x: p.x + 60, y: p.y + 80 });
      const vb1 = await t.eval(`({...vb})`);
      await t.touch('touchStart', [
        { x: 150, y: 400, id: 1 },
        { x: 240, y: 400, id: 2 },
      ]);
      for (let i = 1; i <= 5; i++)
        await t.touch('touchMove', [
          { x: 150 - i * 12, y: 400, id: 1 },
          { x: 240 + i * 12, y: 400, id: 2 },
        ]);
      await t.touch('touchEnd', []);
      const vb2 = await t.eval(`({...vb})`);
      await tap(await t.planPoint(it[0], it[1]));
      t.assert(
        's33-phone-pan',
        vb1.x < vb0.x && vb1.y < vb0.y && vb1.w === vb0.w,
        `${vb0.x.toFixed(1)} → ${vb1.x.toFixed(1)}`
      );
      t.assert('s33-phone-pinch', vb2.w < vb1.w * 0.8, `${vb1.w.toFixed(1)} → ${vb2.w.toFixed(1)}`);
      t.assert('s33-phone-2d-readonly', (await snap()) === base, '家具和墙一点没动');

      await t.step('清单');
      await nav('list');
      const li = await t.eval(
        `(()=>{const r=document.querySelector('#plRows .plRow').getBoundingClientRect(), c=document.querySelector('#plCopy').getBoundingClientRect(); return {w:r.width, copy:c.width, txt:document.querySelector('#placedList').innerText.slice(0,160)};})()`
      );
      await t.shot('s33-phone-list');
      t.assert('s33-phone-list', li.w > 300 && li.copy > 50 && /KIVIK/.test(li.txt), li.txt.replace(/\s+/g, ' '));

      await t.step('清单点一行展开：尺寸、放得怎么样、产品页；再点收起');
      const exp = async () =>
        t.eval(`[...document.querySelectorAll('#plRows .phMore')].map(e=>e.textContent).join('|')`);
      await tap(await t.rectOf('#plRows .plRow .pn'));
      const e1 = await exp();
      await t.shot('s34-phone-row');
      t.assert('s34-phone-row', /宽 × 深 × 高/.test(e1) && /产品页/.test(e1) && /跟家里人说/.test(e1), e1);
      await tap(await t.rectOf('#plRows .plRow .pn'));
      t.assert('s34-phone-row-close', (await exp()) === '', '收起');

      await t.step('放得下吗：一句话 + 点一下看要留意的那件');
      await nav('2d');
      const ok = await t.eval(`document.querySelector('#phFit').textContent`);
      await t.eval(
        `(()=>{const [a,b]=state.items; window.__xy=[b.x,b.y]; b.x=a.x+0.5; b.y=a.y+0.5; drawFurniture();})()`
      );
      const ng = await t.eval(`document.querySelector('#phFit').textContent`);
      await tap(await t.rectOf('#phFit'));
      const cd = await t.eval(`document.querySelector('#phCard').textContent`);
      await t.shot('s34-phone-fit');
      await t.eval(`(()=>{const b=state.items[1]; [b.x,b.y]=__xy; phoneCard(null); drawFurniture();})()`);
      t.assert('s34-phone-fit', /2 件/.test(ok) && /2 件要留意/.test(ng) && /重叠/.test(cd), [ok, ng, cd].join(' ; '));

      await t.step('3D：在家具上拖 = 绕着看，家具不动');
      await nav('doll');
      await t.waitFor(
        `three && three.camMode!=='fp' && document.querySelector('#loading3d').style.display==='none'`,
        60000,
        '3D 好了'
      );
      const cam0 = await t.eval(`three.cam.position.toArray().map(v=>+v.toFixed(3)).join()`);
      await swipe({ x: 195, y: 420 }, { x: 290, y: 440 });
      await t.waitFor(
        `three.cam.position.toArray().map(v=>+v.toFixed(3)).join()!==${JSON.stringify(cam0)}`,
        8000,
        '镜头转了'
      );
      await t.shot('s33-phone-3d');
      t.assert('s33-phone-3d', (await snap()) === base, '镜头转了，家具没动');
      await nav('fp');
      await t.waitFor(`three.camMode==='fp'`, 30000, '室内');
      const on = await t.eval(`document.querySelector('#phNav .on').textContent`);
      await t.shot('s33-phone-fp');
      t.assert('s33-phone-fp', on === '室内', on);
      const pose = () => t.eval(`({x:three.cam.position.x, z:three.cam.position.z, yaw:three.fpYaw})`);
      const f0 = await pose();
      await t.touch('touchStart', [
        { x: 150, y: 450, id: 1 },
        { x: 240, y: 450, id: 2 },
      ]);
      for (let i = 1; i <= 6; i++)
        await t.touch('touchMove', [
          { x: 150, y: 450 + i * 12, id: 1 },
          { x: 240, y: 450 + i * 12, id: 2 },
        ]);
      await t.touch('touchEnd', []);
      const f1 = await pose();
      t.assert(
        's34-phone-two-finger',
        Math.abs(f1.yaw - f0.yaw) < 1e-6 && Math.hypot(f1.x - f0.x, f1.z - f0.z) > 0.3,
        JSON.stringify([f0, f1])
      );
      const chips = await t.eval(`[...document.querySelectorAll('#phRooms button')].map(b=>b.textContent)`);
      await tap(await t.rectOf('#phRooms button'));
      const f2 = await pose();
      t.assert(
        's34-phone-rooms',
        chips.length === 1 && Math.hypot(f2.x - f1.x, f2.z - f1.z) > 0.2,
        chips.join() + JSON.stringify(f2)
      );
      await t.eval(`(()=>{three.fpPitch=-0.7; fpAim();})()`);
      const spot = await t.eval(
        `(()=>{const r=document.querySelector('#c3d').getBoundingClientRect(); for(let y=0.5;y<0.95;y+=0.05) for(const x of [0.5,0.3,0.7]){ const e={clientX:r.x+r.width*x, clientY:r.y+r.height*y}; if((pickFurniture(e)||{}).uid!=null) continue; const h=pick3DRay(e)[0]; if(h && Math.abs(h.point.y-curElev())<0.1 && insideFloorPt(h.point.x,h.point.z)) return {x:e.clientX, y:e.clientY}; } return null;})()`
      );
      await tap(spot);
      await t
        .waitFor(`Math.hypot(three.cam.position.x-(${f2.x}), three.cam.position.z-(${f2.z}))>0.3`, 15000, '走过去')
        .catch(() => {});
      const f3 = await pose();
      await t.shot('s34-phone-fp-rooms');
      t.assert('s34-phone-tap-walk', Math.hypot(f3.x - f2.x, f3.z - f2.z) > 0.3, JSON.stringify([spot, f3]));

      await t.step('拉宽窗口：完整界面回来，能改');
      await nav('2d');
      await tap(await t.planPoint(it[0], it[1]));
      // 键盘放在触摸之后：无头 Chrome 先收键盘事件再收触摸会不应答（鼠标点照常）
      for (const k of [
        ['Delete', 'Delete', 46],
        ['r', 'KeyR', 82],
        ['ArrowLeft', 'ArrowLeft', 37],
      ])
        await t.key(...k);
      t.assert('s33-phone-keys-readonly', (await snap()) === base, '点着一件按 Delete / R / 方向键：不动');
      await t.viewport(1500, 1000);
      await t.shot('s33-phone-widen'); // 无头 Chrome 收过键盘事件后不再自己出帧，resize 跟着帧走：截图带出一帧
      await t.waitFor(`!document.body.classList.contains('phone')`, 8000, '回到完整界面');
      p = await t.planPoint(it[0], it[1]);
      await t.click(p);
      const back = await t.eval(
        `({sel:selected!=null, cat:document.querySelector('#catalog').getBoundingClientRect().width, nav:document.querySelector('#phNav').getBoundingClientRect().height})`
      );
      t.assert('s33-phone-back', back.sel && back.cat > 200 && back.nav === 0, JSON.stringify(back));
    },
  },
  {
    name: 's36-autowall',
    title:
      '导入楼盘图：自动认出墙 / 门 / 窗 → 预览 → 一起画好、围出房间；撤销只去掉墙、底图还在；菜单里能再画；不勾就不画；认不出如实说',
    run: async (t) => {
      const fs = await import('node:fs');
      const { PNG } = await import('pngjs');
      const dir = t.tmpPack('s36-dir.json', {})[0].replace(/\/[^/]+$/, '');
      const make = (name, boxes, arc) => {
        const img = new PNG({ width: 1200, height: 900 });
        img.data.fill(255);
        const set = (x, y, v) => {
          const i = (y * 1200 + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        };
        for (const [x0, y0, x1, y1, v = 0] of boxes)
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, v);
        if (arc)
          for (let a = 92; a <= 180; a += 0.2)
            for (const d of [0, 1])
              set(
                Math.round(550 + 90 * Math.cos((a * Math.PI) / 180)) + d,
                Math.round(200 + 90 * Math.sin((a * Math.PI) / 180)),
                90
              );
        fs.writeFileSync(dir + '/' + name, PNG.sync.write(img));
        return dir + '/' + name;
      };
      const good = make(
        's36-plan.png',
        [
          [100, 100, 1000, 114],
          [100, 686, 1000, 700],
          [100, 100, 114, 700],
          [986, 100, 1000, 700],
          [546, 100, 554, 700],
          [546, 396, 1000, 404],
          [250, 100, 430, 114, 255],
          [250, 100, 430, 102, 120],
          [250, 106, 430, 108, 120],
          [250, 112, 430, 114, 120],
          [546, 200, 554, 290, 255],
          [460, 200, 546, 202, 90],
          [700, 396, 800, 404, 255],
        ],
        true
      );
      const hollow = make('s36-hollow.png', [
        [100, 100, 1000, 102],
        [100, 700, 1000, 702],
        [100, 100, 102, 700],
        [1000, 100, 1002, 702],
      ]);
      const open = async (f) => {
        await ensureProTools(t);
        await t.setFiles('#fileImg', [f]);
        await t.waitFor(`getComputedStyle(document.querySelector('#imgModal')).display!=='none'`, 15000, '底图对话框');
        await t.waitFor(`!!(_imgPending && _imgPending.auto)`, 20000, '认完了');
        return t.eval(
          `({lbl:document.querySelector('#imgAutoLbl').textContent, on:document.querySelector('#imgAutoChk').checked, dis:document.querySelector('#imgAutoChk').disabled, scale:document.querySelector('#imgScaleLbl').textContent})`
        );
      };
      const cnt = `({w:DOC.walls.filter(w=>w.kind==='wall').length, d:DOC.doors.length, n:DOC.windows.length, r:effRooms().map(r=>roomArea(r)*0.092903).sort((a,b)=>b-a), img:!!DOC.baseImage, errs:SCHEMA.Project.validate(DOC).length})`;

      await t.step('选一张墙是实心粗线的图：对话框里就说认出了几段墙、几扇门窗，没量尺寸也按门宽估了比例');
      const a = await open(good);
      await t.shot('s36-dialog');
      t.assert(
        's36-dialog',
        a.on && !a.dis && /1 扇门、1 扇窗/.test(a.lbl) && /门宽 80 cm/.test(a.scale),
        JSON.stringify(a)
      );

      await t.step('导入：墙门窗一起画好，围出三间房，面积对得上');
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage && DOC.doors.length===1`, 15000, '画好');
      const b = await t.eval(cnt);
      /* 90 px 的门 = 80 cm → 左间净 (546-114)×(686-114) px = 3.84 × 5.08 m = 19.5 m² */
      t.assert(
        's36-drawn',
        b.w >= 7 && b.n === 1 && b.r.length === 3 && Math.abs(b.r[0] - 19.5) < 0.8 && b.errs === 0,
        JSON.stringify(b)
      );
      const side = await t.eval(
        `(()=>{const d=DOC.doors[0], g=d.geom; return {d, hy:d.hinge ? g.y2 : g.y1, oy:d.hinge ? g.y1 : g.y2, sw:doorSweeps()[0]};})()`
      );
      /* 铰链在上、门扇扫过隔墙左边 */
      t.assert(
        's36-door-hinge',
        side.hy < side.oy && side.sw.poly.every((q) => q[0] <= side.sw.poly[0][0] + 1e-6),
        JSON.stringify(side).slice(0, 300)
      );
      await t.shot('s36-drawn');

      await t.step('撤销一步：墙没了、底图还在；「底图 ▾ → 照着底图自动画墙」再画一遍');
      await t.eval(`undoStep()`);
      const c = await t.eval(cnt);
      await t.eval(`document.querySelector('#btnImgWalls').onclick()`);
      await t.waitFor(`DOC.doors.length===1`, 15000, '再画一遍');
      const d = await t.eval(cnt);
      await t.eval(`underlayMenuUI()`);
      const dis = await t.eval(`document.querySelector('#btnImgWalls').disabled`);
      t.assert(
        's36-undo-redraw',
        c.w === 0 && c.img && d.w === b.w && d.r.length === 3 && dis,
        JSON.stringify({ c, d, dis })
      );

      await t.step('去掉勾再导入 = 只有底图；双线空心墙的图如实说认不出');
      await open(good);
      await t.click('#imgAutoChk');
      await t.click('#imgOk');
      await t.waitFor(`docImported() && !!DOC.baseImage && DOC.walls.length===0`, 15000, '只有底图');
      await t.step('放进当前这一层（还没墙）、图转 90°：不新建户型，照样画好');
      const pid = await t.eval('PLAN_ID');
      await open(good);
      await t.eval(
        `(()=>{const q=document.querySelector('#imgDest'); q.value='level'; q.dispatchEvent(new Event('change')); document.querySelector('#imgRotSel').value='90';})()`
      );
      await t.click('#imgOk');
      await t.waitFor(`DOC.doors.length===1`, 15000, '画进这一层');
      const lv = await t.eval(cnt);
      t.assert(
        's36-into-level-rotated',
        (await t.eval('PLAN_ID')) === pid && lv.w === b.w && lv.r.length === 3 && Math.abs(lv.r[0] - b.r[0]) < 0.3,
        JSON.stringify(lv)
      );
      const e = await open(hollow);
      await t.click('#imgCancel');
      t.assert('s36-opt-out-and-honest', !e.on && e.dis && /认不出/.test(e.lbl), JSON.stringify(e));
    },
  },
];
