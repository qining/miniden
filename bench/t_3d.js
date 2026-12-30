window.__E3 = [];
window.addEventListener('error', (e) => window.__E3.push(e.message + ' :' + e.lineno));
window.addEventListener('load', () => {
  setTimeout(run3DTest, 500);
});
// 量颜色对的是建模时写的那个 hex；家具的材质建完会统一换算成线性值（app.html 的 furnLinear）
const hexNum = (m) => (m.userData.hex0 != null ? m.userData.hex0 : m.color.getHex());
const hexOf = (m) => hexNum(m).toString(16).padStart(6, '0');
async function run3DTest() {
  const log = [];
  const T = (n, ok, x) => log.push((ok ? 'PASS' : 'FAIL') + ' ' + n + (x !== undefined ? ' | ' + x : ''));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms || 150));
  const origCap = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) {
    try {
      origCap.call(this, id);
    } catch (e) {}
  };
  // 合成的 PointerEvent 没有真实的指针：OrbitControls 松手时 releasePointerCapture 会抛（未捕获异常 + 控件停在拖动态），同 setPointerCapture 一样吞掉
  const origRel = Element.prototype.releasePointerCapture;
  Element.prototype.releasePointerCapture = function (id) {
    try {
      origRel.call(this, id);
    } catch (e) {}
  };
  try {
    try {
      localStorage.removeItem(ITEMS_KEY);
    } catch (e) {}
    state.items = [];
    save = () => {};
    // S13：测试台不得带个人布局（build.mjs 把 plan.layout 剥成 null）——
    // 否则同一套脚本在 mine 与 generic 上起点不同，plan-independence 就被破坏。
    T(
      's13-bench-layout-stripped',
      !(PLAN.layout && (PLAN.layout.items || []).length) && state.items.length === 0,
      'PLAN.layout=' + JSON.stringify(PLAN.layout) + ' items=' + state.items.length
    );
    const _fb = floorPts(),
      _xs = _fb.map((p) => p[0]),
      _ys = _fb.map((p) => p[1]);
    const CX3 = (Math.min(..._xs) + Math.max(..._xs)) / 2,
      CY3 = (Math.min(..._ys) + Math.max(..._ys)) / 2;
    const TP1 = [CX3, CY3 + 2],
      TP2 = [CX3 - 2, CY3 - 1]; // floorPts 中心派生（plan-independent）
    const arm = CATALOG.find((c) => c.model === 'saltsjobaden');
    state.items.push({ uid: uidSeq++, ref: arm.id, x: CX3, y: CY3 + 1, rot: 0 });
    const cl = CATALOG.find((c) => c.id === 'cl-flush');
    state.items.push({ uid: uidSeq++, ref: cl.id, x: CX3, y: CY3 - 3, rot: 0 });
    refresh();
    /* S28e（research/17 S28-18）：首次进俯瞰不烘镜子 —— 镜子烘焙渲染进立方体贴图（线性输出、不做色调映射），
       每种材质都要另编一份 program，以前就排在首帧之前。从这里起数「俯瞰里调了几次 installMirrorProbes」，
       首次进入那一刻的 program 清单留给后面的 S28e 一节断言 */
    window.__s28e = { dollBakes: 0, first: null, fpBaked: false };
    {
      /* S28e 复核 ADV-04 起：进过室内、烘过一次之后，俯瞰里同样补烘（那一套 program 已经编好）→ 这里只数「进室内之前」俯瞰里烘了几次 */
      const imp0 = installMirrorProbes;
      installMirrorProbes = function () {
        if (three && three.camMode !== 'fp' && !window.__s28e.fpBaked) window.__s28e.dollBakes++;
        if (three && three.camMode === 'fp') window.__s28e.fpBaked = true;
        return imp0.apply(this, arguments);
      };
    }
    setView('3d');
    await wait(3000);
    window.__s28e.first = three.renderer.info.programs.map((p) => p.name + '|' + p.cacheKey);
    setCamMode('doll');
    three.controls.target.set(CX3, 1, CY3);
    three.cam.position.set(CX3, 14, CY3 + 14);
    three.cam.fov = 45;
    three.cam.updateProjectionMatrix();
    three.controls.update();
    await wait(400);
    const cv = document.querySelector('#c3d'),
      r = cv.getBoundingClientRect();
    const it = state.items[0],
      lamp = state.items[1];
    const proj = (x, y, z) => {
      three.cam.updateMatrixWorld(true);
      const v = new THREE.Vector3(x, y, z).project(three.cam);
      return [r.left + (v.x * 0.5 + 0.5) * r.width, r.top + (-v.y * 0.5 + 0.5) * r.height];
    };
    const PE = (t, x, y, o) =>
      cv.dispatchEvent(
        new PointerEvent(
          t,
          Object.assign(
            {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              pointerId: 1,
              pointerType: 'mouse',
              button: 0,
              buttons: 1,
              isPrimary: true,
            },
            o || {}
          )
        )
      );
    const uidAt = (x, y) => (pickFurniture({ clientX: x, clientY: y }) || {}).uid;

    let [ax, ay] = proj(it.x, 1.2, it.y);
    T('3d-pick-furniture', uidAt(ax, ay) === it.uid, 'uid=' + uidAt(ax, ay));

    const camP0 = three.cam.position.clone(),
      x0 = it.x,
      y0 = it.y;
    PE('pointerdown', ax, ay);
    await wait(80);
    T('3d-drag-takes-over-camera', three.dragging3D === true && three.controls.enabled === false);
    PE('pointermove', ax + 90, ay + 40);
    await wait(80);
    PE('pointerup', ax + 90, ay + 40);
    await wait(150);
    T(
      '3d-drag-moves-item',
      Math.hypot(it.x - x0, it.y - y0) > 0.5,
      'd=' + Math.hypot(it.x - x0, it.y - y0).toFixed(2) + 'ft'
    );
    T('3d-drag-camera-unmoved', three.cam.position.distanceTo(camP0) < 1e-6);
    T('3d-drag-restores-controls', three.controls.enabled === true && three.dragging3D === false);
    T('3d-drag-selects', selected === it.uid);

    // 拖完立刻再拾取：matrixWorld 必须已刷新（r147 Raycaster 不会自己更新）
    let [bx, by] = proj(it.x, 1.2, it.y);
    T('3d-pick-after-move', uidAt(bx, by) === it.uid, 'uid=' + uidAt(bx, by));

    // 吸顶灯压在家具正上方时，应优先拾取家具
    lamp.x = it.x;
    lamp.y = it.y;
    drawFurniture();
    await wait(150);
    [bx, by] = proj(it.x, 1.2, it.y);
    T('3d-pick-prefers-furniture-over-light', uidAt(bx, by) === it.uid, 'uid=' + uidAt(bx, by));

    // S23：右键拖家具 = 原地旋转（位置不得改变；以前是 Shift+拖）；Shift+拖 = 锁横 / 竖移动（与平面图同一口径）
    const rot0 = it.rot || 0,
      px0 = it.x,
      py0 = it.y;
    PE('pointerdown', bx, by, { button: 2, buttons: 2 });
    await wait(80);
    PE('pointermove', bx + 80, by, { button: 2, buttons: 2 });
    await wait(80);
    PE('pointerup', bx + 80, by, { button: 2, buttons: 0 });
    await wait(120);
    T(
      '3d-right-drag-rotates',
      Math.abs(it.rot - rot0) > 10 && Math.hypot(it.x - px0, it.y - py0) < 0.01,
      'drot=' + (it.rot - rot0).toFixed(1) + '° dpos=' + Math.hypot(it.x - px0, it.y - py0).toFixed(3)
    );
    {
      const r1 = it.rot,
        qx0 = it.x,
        qy0 = it.y;
      [bx, by] = proj(it.x, 1.2, it.y);
      PE('pointerdown', bx, by, { shiftKey: true });
      await wait(80);
      PE('pointermove', bx + 40, by + 12, { shiftKey: true });
      await wait(80);
      PE('pointermove', bx + 90, by + 25, { shiftKey: true });
      await wait(80);
      PE('pointerup', bx + 90, by + 25, { shiftKey: true, buttons: 0 });
      await wait(120);
      const dx = it.x - qx0,
        dy = it.y - qy0;
      T(
        '3d-shift-drag-axis-lock',
        it.rot === r1 && Math.max(Math.abs(dx), Math.abs(dy)) > 0.3 && Math.min(Math.abs(dx), Math.abs(dy)) < 1e-9,
        '斜着拖：Δx=' + dx.toFixed(3) + ' Δy=' + dy.toFixed(3) + '（一维为 0）· 朝向不变=' + (it.rot === r1)
      );
    }

    /* ===== E19 轮㉖：3D 拖动的「点击 vs 拖动」判据 =====
       2D 拖动有 ≥5px 的屏幕阈值（AGENTS §8.2：1px 手抖会静默改坏几何），3D 拖动没有。
       探针实测：在 3D 俯瞰里点住一件家具手抖 1px → 家具被挪 3.02cm、2px → 3.71cm，还落盘。
       另外 3D 拖动在 pointerdown 就 pushUndo（#33 修的是 2D，这条漏了）：
       纯点击（没拖）也会进撤销环 → 撤销按钮亮着、按下去只弹「没有可撤销的改动」。 */
    {
      const [jx, jy] = proj(it.x, 1.2, it.y);
      const jx0 = it.x,
        jy0 = it.y,
        ring0 = undoRing.length;
      lastGesture = null; // 上一个手势是别的动作（真实使用里几乎总是这样）：否则两次同键动作会被合并，测不到「只点一下也算一步」
      PE('pointerdown', jx, jy);
      await wait(60);
      PE('pointermove', jx + 1, jy + 1);
      await wait(60);
      PE('pointermove', jx + 2, jy);
      await wait(60);
      PE('pointerup', jx + 2, jy);
      await wait(140);
      const jitter = Math.hypot(it.x - jx0, it.y - jy0);
      T(
        '3d-drag-jitter-ignored',
        jitter < 1e-9,
        '手抖 1~2px → 挪了 ' + (jitter * 30.48).toFixed(2) + 'cm（2D 同类操作被 5px 阈值挡住）'
      );
      T(
        '3d-click-not-a-gesture',
        undoRing.length === ring0,
        '撤销环 ' + ring0 + '→' + undoRing.length + '（只点一下没拖，不该算一步）'
      );
      // 控制组：真拖动照旧生效，并且算一步（否则上面两条就是把拖动关掉）
      const [kx, ky] = proj(it.x, 1.2, it.y);
      const kx0 = it.x,
        ky0 = it.y,
        ring1 = undoRing.length;
      PE('pointerdown', kx, ky);
      await wait(60);
      PE('pointermove', kx + 40, ky + 20);
      await wait(60);
      PE('pointerup', kx + 40, ky + 20);
      await wait(140);
      const moved = Math.hypot(it.x - kx0, it.y - ky0);
      T(
        '3d-drag-still-moves-and-undoes',
        moved > 0.3 && undoRing.length === ring1 + 1,
        'd=' + moved.toFixed(2) + 'ft · 撤销环 ' + ring1 + '→' + undoRing.length
      );
      // 真拖动之后撤销一次，家具要回到拖动前的位置
      undoStep();
      await wait(120);
      // restoreState 把快照里的 items 重新解析一遍 → state.items 里是新的对象。
      // 拿拖动前那个引用去读只会读到孤儿对象（轮㉒ 同一类坑），必须按 uid 重查。
      const back = state.items.find((i) => i.uid === it.uid) || {};
      T(
        '3d-drag-undo-restores-origin',
        Math.hypot((back.x || 0) - kx0, (back.y || 0) - ky0) < 1e-9,
        '撤销后离原点 ' +
          (Math.hypot((back.x || 0) - kx0, (back.y || 0) - ky0) * 30.48).toFixed(2) +
          'cm · 件数 ' +
          state.items.length
      );
      it.x = back.x;
      it.y = back.y;
      drawFurniture();
      await wait(120);
    }
    /* ===== S20：3D 俯瞰里的多选 —— Shift+点 = 加 / 减（不挪、不转）；拖组里的一件 = 整组走（位移逐件相等、一步撤销）；
       点组里的一件没拖 = 只选它 ===== */
    {
      const it0 = state.items.find((i) => i.uid === it.uid);
      const twin = { uid: uidSeq++, ref: it0.ref, x: it0.x + 3, y: it0.y, rot: 0 };
      state.items.push(twin);
      selOnly(it0.uid);
      drawFurniture();
      await wait(200);
      const live = (u) => state.items.find((i) => i.uid === u);
      const tw0 = { x: twin.x, y: twin.y, rot: twin.rot };
      let [tx, ty] = proj(twin.x, 1.2, twin.y);
      PE('pointerdown', tx, ty, { shiftKey: true });
      await wait(60);
      PE('pointerup', tx, ty, { shiftKey: true, buttons: 0 });
      await wait(120);
      const ids = selUids()
        .slice()
        .sort((a, b) => a - b);
      const still = live(twin.uid).x === tw0.x && live(twin.uid).y === tw0.y && live(twin.uid).rot === tw0.rot;
      T(
        '3d-ms-shift-click',
        JSON.stringify(ids) === JSON.stringify([it0.uid, twin.uid].sort((a, b) => a - b)) && still,
        '选择集 ' + JSON.stringify(ids) + ' · Shift+点没挪没转=' + still
      );
      const a0 = { x: live(it0.uid).x, y: live(it0.uid).y },
        b0 = { x: live(twin.uid).x, y: live(twin.uid).y },
        ring0 = undoRing.length;
      lastGesture = null;
      const [sx, sy] = proj(a0.x, 1.2, a0.y);
      PE('pointerdown', sx, sy);
      await wait(60);
      PE('pointermove', sx + 30, sy + 10);
      await wait(60);
      PE('pointermove', sx + 70, sy + 30);
      await wait(60);
      PE('pointerup', sx + 70, sy + 30, { buttons: 0 });
      await wait(150);
      const dA = [live(it0.uid).x - a0.x, live(it0.uid).y - a0.y],
        dB = [live(twin.uid).x - b0.x, live(twin.uid).y - b0.y];
      T(
        '3d-ms-group-drag',
        Math.hypot(dA[0], dA[1]) > 0.3 &&
          Math.abs(dA[0] - dB[0]) < 1e-3 &&
          Math.abs(dA[1] - dB[1]) < 1e-3 &&
          undoRing.length === ring0 + 1 &&
          selUids().length === 2,
        '被拖那件 (' +
          dA.map((v) => v.toFixed(2)) +
          ') · 另一件 (' +
          dB.map((v) => v.toFixed(2)) +
          ') · 撤销环 +' +
          (undoRing.length - ring0)
      );
      [tx, ty] = proj(live(twin.uid).x, 1.2, live(twin.uid).y);
      PE('pointerdown', tx, ty);
      await wait(60);
      PE('pointerup', tx, ty, { buttons: 0 });
      await wait(120);
      T(
        '3d-ms-click-collapses',
        JSON.stringify(selUids()) === JSON.stringify([twin.uid]),
        '选择集 ' + JSON.stringify(selUids())
      );
      undoStep();
      await wait(120);
      state.items = state.items.filter((i) => i.uid !== twin.uid);
      selOnly(it.uid);
      drawFurniture();
      await wait(150);
    }

    /* ===== v3.3 新增件：卫生间镜子 / Lunix 沙发 / Honeywell 落地灯 ===== */
    // 镜子数量随户型（mine 3 面 / generic 1 面）→ 断言「投影里有、且 3D 建的数量与投影一致」，不写死
    const nMir = FX.filter((f) => f.t === 'mirror').length;
    T('mirror-in-fx', nMir >= 1, nMir + ' 面镜子（户型自带洁具，数量随户型）');
    T(
      'mirror-3d-built',
      !!three.mirrors && three.mirrors.length === nMir,
      (three.mirrors ? three.mirrors.length : 0) + ' 面进了 3D / 投影 ' + nMir + ' 面'
    );
    if (three.mirrors && three.mirrors.length) {
      const mm = three.mirrors[0].material;
      T(
        'mirror-is-reflective',
        mm.metalness >= 0.95 && mm.roughness <= 0.05,
        'metal=' + mm.metalness + ' rough=' + mm.roughness
      );
      /* S28e（S28-18 ②）：俯瞰不烘镜子（烘焙那一套 program 首帧之前编会冻 3–4 s），进室内后空闲时烘 → 到室内断，看完回俯瞰原机位 */
      const camK = three.cam.position.clone(),
        tgtK = three.controls.target.clone(),
        fovK = three.cam.fov;
      const dollNoEnv = !three.mirrors[0].material.envMap;
      setView('fp');
      await wait(1500);
      const mmF = three.mirrors[0].material;
      T(
        'mirror-has-env',
        dollNoEnv && !!mmF.envMap && !!mmF.envMap.isCubeTexture,
        '俯瞰里' + (dollNoEnv ? '没烘' : '烘了') + ' · 室内 ' + (mmF.envMap ? '已烘立方体贴图' : '退回环境贴图')
      );
      setView('doll');
      await wait(300);
      setCamMode('doll');
      three.cam.position.copy(camK);
      three.controls.target.copy(tgtK);
      three.cam.fov = fovK;
      three.cam.updateProjectionMatrix();
      three.controls.update();
    }
    const lun = CATALOG.find((c) => c.id === 'lunix-0');
    T(
      'lunix-in-catalog',
      !!lun && CATALOG.filter((c) => c.model === 'lunix').length === 4,
      CATALOG.filter((c) => c.model === 'lunix').length + ' 个配色'
    );
    // 14 块全建：沙发本体 + 散在旁边的 6 块配件，声明的占地必须把它们都框住，
    // 而且不能虚报（填充率太低说明尺寸写大了）
    const lunFit = (() => {
      const g = furn3D({ uid: -11, ref: lun.id, x: 0, y: 0, rot: 0 }, lun);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(lun.w), fz: sz.z / cm2ft(lun.d), fy: sz.y / cm2ft(lun.h), minY: b.min.y };
    })();
    T(
      'lunix-fits-footprint',
      lunFit.fx <= 1.02 && lunFit.fz <= 1.02 && lunFit.fy <= 1.02,
      '填充率 ' +
        [lunFit.fx, lunFit.fz, lunFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        lun.w +
        '×' +
        lun.d +
        '×' +
        lun.h +
        'cm）'
    );
    T(
      'lunix-footprint-not-inflated',
      lunFit.fx >= 0.92 && lunFit.fz >= 0.92,
      '不能虚报占地：' + [lunFit.fx, lunFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'lunix-centered',
      Math.abs(lunFit.ct.x) < 0.03 && Math.abs(lunFit.ct.z) < 0.03,
      '水平重心 (' + lunFit.ct.x.toFixed(2) + ', ' + lunFit.ct.z.toFixed(2) + ')'
    );
    T('lunix-on-floor', lunFit.minY > -0.02, '最低点 y=' + lunFit.minY.toFixed(3) + '（不能沉到地板以下）');
    // SC172 电动功能沙发（Costco，CA-only）：填充率/头枕顶高/左扶手面板/座下可见底座
    const sc172 = CATALOG.find((c) => c.id === 'sc172-0');
    T(
      'sc172-in-catalog',
      !!sc172 &&
        sc172.model === 'sc172' &&
        CATALOG.filter((c) => c.model === 'sc172').length === 1 &&
        sc172.priceCA == 1399.99 &&
        sc172.price == null &&
        !sc172.caNA,
      'CA$1399.99 · 无美价 · 单色'
    );
    const scFit = (() => {
      const g = furn3D({ uid: -114, ref: sc172.id, x: 0, y: 0, rot: 0 }, sc172);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      // 按真实顶点找材质盒（合并后 mesh 的 bbox 可能过估，这里逐顶点算，同 lunix 口径）
      const mats = {};
      g.traverse((o) => {
        if (o.isMesh && o.geometry && o.material) {
          const key = '0x' + hexOf(o.material);
          const a = mats[key] || (mats[key] = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9, n: 0 });
          const pos = o.geometry.attributes.position,
            v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.x < a.x0) a.x0 = v.x;
            if (v.x > a.x1) a.x1 = v.x;
            if (v.y < a.y0) a.y0 = v.y;
            if (v.y > a.y1) a.y1 = v.y;
            if (v.z < a.z0) a.z0 = v.z;
            if (v.z > a.z1) a.z1 = v.z;
            a.n++;
          }
        }
      });
      disposeOwned(g);
      return {
        sz,
        ct,
        b,
        fx: sz.x / cm2ft(sc172.w),
        fz: sz.z / cm2ft(sc172.d),
        fy: sz.y / cm2ft(sc172.h),
        minY: b.min.y,
        mats,
      };
    })();
    T(
      'sc172-fits-footprint',
      scFit.fx >= 0.92 &&
        scFit.fx <= 1.02 &&
        scFit.fz >= 0.92 &&
        scFit.fz <= 1.02 &&
        scFit.fy >= 0.92 &&
        scFit.fy <= 1.02,
      '填充率 ' +
        [scFit.fx, scFit.fz, scFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        sc172.w +
        '×' +
        sc172.d +
        '×' +
        sc172.h +
        'cm）'
    );
    T(
      'sc172-centered',
      Math.abs(scFit.ct.x) < 0.03 && Math.abs(scFit.ct.z) < 0.03,
      '水平重心 (' + scFit.ct.x.toFixed(2) + ', ' + scFit.ct.z.toFixed(2) + ')'
    );
    T('sc172-on-floor', scFit.minY > -0.02, '最低点 y=' + scFit.minY.toFixed(3));
    // 头枕是最高件：顶高必须命中官方总高 104.8（不是扶手、不是背板）
    T(
      'sc172-headrest-top',
      scFit.fy >= 0.995 && scFit.fy <= 1.015,
      'y 顶=' + (scFit.fy * sc172.h).toFixed(1) + 'cm（官方 H104.8，头枕顶）'
    );
    // 香槟金控制面板在左扶手外侧（-x）：金板凸出扶手外缘 + 4 枚按钮（黑）
    const gold = scFit.mats['0x8a8272'],
      btn = scFit.mats['0x4a463e'];
    const halfWft = cm2ft(sc172.w) / 2;
    T(
      'sc172-panel-on-left-arm',
      !!gold &&
        gold.x0 < -halfWft &&
        gold.x1 > -halfWft - cm2ft(2) &&
        gold.y0 * 30.48 > 48 &&
        gold.y1 * 30.48 < 62 &&
        btn &&
        btn.n > 0,
      '金板 x[' +
        (gold ? gold.x0 * 30.48 : '?').toFixed(1) +
        ',' +
        (gold ? gold.x1 * 30.48 : '?').toFixed(1) +
        ']cm（扶手外缘 ' +
        (halfWft * 30.48).toFixed(1) +
        '）· 按钮网格 ' +
        (btn ? btn.n : 0) +
        ' 顶点'
    );
    // 底座：脚贴地，全部底座件（含中央机构盒）都在座底（34cm）之下
    const base = scFit.mats['0x17181a'];
    T(
      'sc172-base-visible',
      !!base && base.y0 > -0.02 && base.y0 < 0.5 && base.y1 * 30.48 < 17 && base.z0 * 30.48 < -22,
      '底座 y[' +
        (base ? base.y0 * 30.48 : 0).toFixed(1) +
        ',' +
        (base ? base.y1 * 30.48 : 0).toFixed(1) +
        ']cm · 后沿 z=' +
        (base ? base.z0 * 30.48 : 0).toFixed(1) +
        'cm（座底 34 之下）'
    );
    // Aldryn 电动躺椅（Costco，US-only）：填充率 / 收合脚踏带在前缘 / 控制面板在左扶手外
    const aldrin = CATALOG.find((c) => c.id === 'aldryn-0');
    T(
      'aldryn-in-catalog',
      !!aldrin &&
        aldrin.model === 'aldryn' &&
        aldrin.kind === 'recliner' &&
        aldrin.price == 599.99 &&
        aldrin.priceCA == null &&
        aldrin.caNA === true,
      'US$599.99 · 加拿大无售 · kind=recliner'
    );
    const adFit = (() => {
      const g = furn3D({ uid: -115, ref: aldrin.id, x: 0, y: 0, rot: 0 }, aldrin);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      const mats = {};
      g.traverse((o) => {
        if (o.isMesh && o.geometry && o.material) {
          const key = '0x' + hexOf(o.material);
          const a = mats[key] || (mats[key] = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9, n: 0 });
          const pos = o.geometry.attributes.position,
            v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            if (v.x < a.x0) a.x0 = v.x;
            if (v.x > a.x1) a.x1 = v.x;
            if (v.y < a.y0) a.y0 = v.y;
            if (v.y > a.y1) a.y1 = v.y;
            if (v.z < a.z0) a.z0 = v.z;
            if (v.z > a.z1) a.z1 = v.z;
            a.n++;
          }
        }
      });
      disposeOwned(g);
      return {
        sz,
        ct,
        b,
        fx: sz.x / cm2ft(aldrin.w),
        fz: sz.z / cm2ft(aldrin.d),
        fy: sz.y / cm2ft(aldrin.h),
        minY: b.min.y,
        mats,
      };
    })();
    T(
      'aldryn-fits-footprint',
      adFit.fx >= 0.92 &&
        adFit.fx <= 1.02 &&
        adFit.fz >= 0.92 &&
        adFit.fz <= 1.02 &&
        adFit.fy >= 0.92 &&
        adFit.fy <= 1.02,
      '填充率 ' +
        [adFit.fx, adFit.fz, adFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        aldrin.w +
        '×' +
        aldrin.d +
        '×' +
        aldrin.h +
        'cm）'
    );
    T(
      'aldryn-centered',
      Math.abs(adFit.ct.x) < 0.03 && Math.abs(adFit.ct.z) < 0.03,
      '水平重心 (' + adFit.ct.x.toFixed(2) + ', ' + adFit.ct.z.toFixed(2) + ')'
    );
    T('aldryn-on-floor', adFit.minY > -0.02, '最低点 y=' + adFit.minY.toFixed(3));
    // 收合脚踏带：两扶手之间（|x|<座半宽）且前缘 10cm 内的皮面必须落在座面（48.8cm）以下
    const halfD2 = cm2ft(aldrin.d) / 2,
      halfW2 = cm2ft(aldrin.w) / 2;
    const band = (() => {
      const a = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9, n: 0 };
      const g = furn3D({ uid: -116, ref: aldrin.id, x: 0, y: 0, rot: 0 }, aldrin);
      g.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      g.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          // 脚踏带区：带中部高度（座面以下、两扶手之间、前缘 15cm 内）
          if (v.y < cm2ft(10) || v.y > cm2ft(36) || v.z < halfD2 - cm2ft(15) || Math.abs(v.x) > halfW2 - cm2ft(20))
            continue;
          if (v.x < a.x0) a.x0 = v.x;
          if (v.x > a.x1) a.x1 = v.x;
          if (v.y < a.y0) a.y0 = v.y;
          if (v.y > a.y1) a.y1 = v.y;
          if (v.z < a.z0) a.z0 = v.z;
          if (v.z > a.z1) a.z1 = v.z;
          a.n++;
        }
      });
      disposeOwned(g);
      return a;
    })();
    // 脚踏带 = 两圆鼓叠层：前面比壳前缘退约 3cm（bandFront），顶在座面以下
    T(
      'aldryn-front-band-at-front',
      band.n > 0 && band.y1 * 30.48 < 36.5 && band.z1 > halfD2 - cm2ft(4) && band.z1 < halfD2 - cm2ft(2),
      '前带 z[' +
        (band.n ? (band.z0 * 30.48).toFixed(1) : '?') +
        ',' +
        (band.n ? (band.z1 * 30.48).toFixed(1) : '?') +
        ']cm（前缘平面 ' +
        (halfD2 * 30.48).toFixed(1) +
        '，带前面应退约 3）· y[' +
        (band.n ? (band.y0 * 30.48).toFixed(1) : '?') +
        ',' +
        (band.n ? (band.y1 * 30.48).toFixed(1) : '?') +
        ']cm（座面 48.8）'
    );
    // 背垫后倾 12°：顶部（y>90cm）必须命中官方总高，且后缘落在座背平面之后 ≥30cm
    const top = (() => {
      const a = { z0: 1e9, z1: -1e9, y0: 1e9, y1: -1e9, n: 0 };
      const g = furn3D({ uid: -117, ref: aldrin.id, x: 0, y: 0, rot: 0 }, aldrin);
      g.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      g.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          if (v.y < cm2ft(90)) continue;
          if (v.z < a.z0) a.z0 = v.z;
          if (v.z > a.z1) a.z1 = v.z;
          if (v.y < a.y0) a.y0 = v.y;
          if (v.y > a.y1) a.y1 = v.y;
          a.n++;
        }
      });
      disposeOwned(g);
      return a;
    })();
    T(
      'aldryn-back-lean-reaches-depth',
      top.n > 0 && top.y1 * 30.48 > 99.5 && top.z0 < -cm2ft(30),
      '顶部皮面顶 y=' +
        (top.n ? (top.y1 * 30.48).toFixed(1) : '?') +
        'cm（声明 100.8）· 后缘 z=' +
        (top.n ? (top.z0 * 30.48).toFixed(1) : '?') +
        'cm（座背平面约 -29.5，应再往后）'
    );
    // 控制面板在左扶手外侧面（-x），与扶手外面齐平（不超出官方宽）
    const plate = adFit.mats['0x4e4a48'];
    T(
      'aldryn-panel-on-left-arm',
      !!plate &&
        plate.x0 < -halfW2 + cm2ft(1.5) &&
        plate.x1 > -halfW2 - cm2ft(1.5) &&
        plate.y0 * 30.48 > 35 &&
        plate.y1 * 30.48 < 50 &&
        plate.z1 > halfD2 - cm2ft(20),
      '面板 x[' +
        (plate ? (plate.x0 * 30.48).toFixed(1) : '?') +
        ',' +
        (plate ? (plate.x1 * 30.48).toFixed(1) : '?') +
        ']cm（扶手外缘 ' +
        (halfW2 * 30.48).toFixed(1) +
        '）· y[' +
        (plate ? (plate.y0 * 30.48).toFixed(1) : '?') +
        ',' +
        (plate ? (plate.y1 * 30.48).toFixed(1) : '?') +
        ']cm'
    );
    // Henredon Murphy 桶形旋转椅（bouclé）：Cream/Gray 共用 model，木底座、向下收窄、waterfall 顶边
    const mp = CATALOG.find((c) => c.id === 'murphy-0'),
      mp1 = CATALOG.find((c) => c.id === 'murphy-1');
    T(
      'murphy-in-catalog',
      !!mp &&
        !!mp1 &&
        mp.model === mp1.model &&
        mp.kind === 'tubChair' &&
        mp.price == 299.99 &&
        mp.priceCA == 449.99 &&
        !!mp.caVar &&
        mp.color !== mp1.color,
      'Cream ' + (mp ? mp.color : '?') + ' / Gray ' + (mp1 ? mp1.color : '?') + ' 共用 model=murphy'
    );
    const mpFit = (() => {
      const sp = mp,
        g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
      g.updateMatrixWorld(true);
      const bb = new THREE.Box3(),
        v = new THREE.Vector3(),
        mats = {};
      g.traverse((o) => {
        if (o.isMesh && o.geometry) {
          const key = hexOf(o.material);
          const m = mats[key] || (mats[key] = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 });
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            bb.expandByPoint(v);
            m.x0 = Math.min(m.x0, v.x);
            m.x1 = Math.max(m.x1, v.x);
            m.y0 = Math.min(m.y0, v.y);
            m.y1 = Math.max(m.y1, v.y);
            m.z0 = Math.min(m.z0, v.z);
            m.z1 = Math.max(m.z1, v.z);
          }
        }
      });
      return { bb, mats };
    })();
    const mpSz = new THREE.Vector3();
    mpFit.bb.getSize(mpSz);
    T(
      'murphy-fits-footprint',
      mpSz.x / cm2ft(mp.w) > 0.92 &&
        mpSz.x / cm2ft(mp.w) < 1.02 &&
        mpSz.z / cm2ft(mp.d) > 0.92 &&
        mpSz.z / cm2ft(mp.d) < 1.02 &&
        mpSz.y / cm2ft(mp.h) > 0.92 &&
        mpSz.y / cm2ft(mp.h) < 1.02,
      'w ' +
        mpSz.x * 30.48 +
        ' / d ' +
        mpSz.z * 30.48 +
        ' / h ' +
        mpSz.y * 30.48 +
        ' vs ' +
        mp.w +
        '/' +
        mp.d +
        '/' +
        mp.h
    );
    const mpC = new THREE.Vector3();
    mpFit.bb.getCenter(mpC);
    T(
      'murphy-centered',
      Math.abs(mpC.x) < 0.02 && Math.abs(mpC.z) < 0.02,
      'center ' + mpC.x.toFixed(3) + ',' + mpC.z.toFixed(3)
    );
    T('murphy-on-floor', mpFit.bb.min.y > -0.02, 'min y ' + mpFit.bb.min.y);
    const wood = mpFit.mats['8b6a45'];
    T(
      'murphy-wood-pedestal',
      !!wood &&
        wood.y0 * 30.48 < 0.6 &&
        wood.y1 * 30.48 > 8 &&
        wood.y1 * 30.48 < 10 &&
        (wood.x1 - wood.x0) * 30.48 > 47 &&
        (wood.x1 - wood.x0) * 30.48 < 52,
      '底座 y[' +
        (wood ? wood.y0 * 30.48 : 0) +
        ',' +
        (wood ? wood.y1 * 30.48 : 0) +
        ']cm 宽 ' +
        (wood ? ((wood.x1 - wood.x0) * 30.48).toFixed(1) : 0) +
        'cm（g6 木盘带 134px/15.24 = 8.8cm 高 · Ø50.2）'
    );
    const mHalfW2 = cm2ft(mp.w) / 2,
      mHalfD2 = cm2ft(mp.d) / 2;
    // 外壳向下收窄：量「最后端 z」而不是宽度 —— 顶边 waterfall 之后，高处的宽度被顶边高度限制，
    // 量宽度会把 taper 和 waterfall 混在一起。最后端 z 只由 taper 决定（θ=0 处）。
    const regBack = (ylo, yhi) => {
      let mn = 1e9;
      const g2 = furn3D({ uid: -2, ref: mp.id, x: 0, y: 0, rot: 0 }, mp);
      g2.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      g2.traverse((o) => {
        if (o.isMesh && o.geometry) {
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            if (v.y * 30.48 > ylo && v.y * 30.48 < yhi && v.z < 0) mn = Math.min(mn, v.z * 30.48);
          }
        }
      });
      return -mn;
    };
    const dTop = regBack(72, 76),
      dLow = regBack(8.5, 9.5); // 外壳底环就在 pedH=8.8 上，窗口必须含它
    T(
      'murphy-shell-tapers',
      dTop > dLow * 1.15 && dTop < dLow * 1.45,
      '背壳最后端 z：顶 ' + dTop.toFixed(1) + 'cm vs 底 ' + dLow.toFixed(1) + 'cm（拟合 k=0.22 p=1.48 → 37.5 vs 30.6）'
    );
    const g3 = furn3D({ uid: -3, ref: mp.id, x: 0, y: 0, rot: 0 }, mp);
    g3.updateMatrixWorld(true);
    let backTop = -1e9,
      armTop = -1e9,
      frontTop = -1e9,
      seatTop = -1e9,
      ffZ = -1e9,
      ffY0 = 1e9,
      ffY1 = -1e9;
    const v3 = new THREE.Vector3();
    g3.traverse((o) => {
      if (o.isMesh && o.geometry) {
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          v3.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
          const y = v3.y * 30.48,
            z = v3.z * 30.48;
          if (y > 12) {
            if (v3.z < -mHalfD2 * 0.5) backTop = Math.max(backTop, y);
            if (v3.z > mHalfD2 * 0.5) frontTop = Math.max(frontTop, y);
          }
          if (z > 5 && Math.abs(v3.x) > mHalfW2 * 0.85) armTop = Math.max(armTop, y); // 扶手端（θ≈±100..112°）
          if (z > mHalfD2 * 30.48 - 2) {
            ffZ = Math.max(ffZ, z);
            ffY0 = Math.min(ffY0, y);
            ffY1 = Math.max(ffY1, y);
          }
          if (y > 44 && y < 52 && v3.z > 0) seatTop = Math.max(seatTop, y);
        }
      }
    });
    T(
      'murphy-waterfall-top',
      backTop > armTop + 6 && backTop > 74 && backTop < 77 && armTop > 60 && armTop < 70,
      '顶边 waterfall：背 ' + backTop.toFixed(1) + 'cm → 扶手端 ' + armTop.toFixed(1) + 'cm（官方 H 76.46 / 扶手 64.0）'
    );
    T('murphy-open-front', frontTop < 52, '前口最高 ' + frontTop.toFixed(1) + 'cm —— 外壳是马蹄形不闭合，前口只有座垫');
    T(
      'murphy-cushion-protrudes',
      ffZ > mHalfD2 * 30.48 - 2 && ffY0 < 13 && ffY1 > 40,
      '座垫前立面 z=' +
        ffZ.toFixed(1) +
        'cm（足迹最前 ' +
        (mHalfD2 * 30.48).toFixed(1) +
        '）· 高 ' +
        ffY0.toFixed(1) +
        '→' +
        ffY1.toFixed(1) +
        'cm'
    );
    T('murphy-seat-surface', seatTop > 45 && seatTop < 51, '座面最高 ' + seatTop.toFixed(1) + 'cm（官方座高 48.0）');
    // 遮挡：从 45° 仰角前左方向向「应当被座垫盖住的点」（木盘顶面中心）打射线。
    // Raycaster 按 material.side 跳过背面，所以法线朝内（被剔除）时这条会打穿座垫命中木。
    // 参考图里木盘只有前口下方一弯月牙（v2 受光木区 29.1×6.8cm），不是整块可见圆盘。
    const ray = new THREE.Raycaster();
    const camP = new THREE.Vector3(-3.46, 3.46, 3.46); // 45° 仰角、前左
    const tgt = new THREE.Vector3(0, cm2ft(8.8), 0); // 木盘顶面中心
    ray.set(camP, tgt.clone().sub(camP).normalize());
    const hits = ray.intersectObject(g3, true);
    const hm = hits.length ? hexOf(hits[0].object.material) : 'none';
    T(
      'murphy-base-hidden-from-45deg',
      hits.length > 0 && hm !== '8b6a45',
      '首个命中材质 ' + hm + '（木=8b6a45）· 距离 ' + (hits.length ? hits[0].distance.toFixed(2) : '-') + 'ft'
    );
    const laett = CATALOG.find((c) => c.id === 'laett-0');
    const laettFit = (() => {
      const g = furn3D({ uid: -113, ref: laett.id, x: 0, y: 0, rot: 0 }, laett);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(laett.w), fz: sz.z / cm2ft(laett.d), fy: sz.y / cm2ft(laett.h), minY: b.min.y };
    })();
    T(
      'laett-fits-footprint',
      laettFit.fx <= 1.02 && laettFit.fz <= 1.02 && laettFit.fy <= 1.02,
      'LÄTT 套装填充率 ' +
        [laettFit.fx, laettFit.fz, laettFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        laett.w +
        '×' +
        laett.d +
        '×' +
        laett.h +
        'cm，桌+2椅）'
    );
    T(
      'laett-centered',
      Math.abs(laettFit.ct.x) < 0.03 && Math.abs(laettFit.ct.z) < 0.03,
      'LÄTT 套装水平重心 (' + laettFit.ct.x.toFixed(2) + ', ' + laettFit.ct.z.toFixed(2) + ')'
    );
    T('laett-on-floor', laettFit.minY > -0.02, 'LÄTT 最低点 y=' + laettFit.minY.toFixed(3));
    const hxy = CATALOG.find((c) => c.id === 'hape-xylo-0');
    const hxyFit = (() => {
      const g = furn3D({ uid: -114, ref: hxy.id, x: 0, y: 0, rot: 0 }, hxy);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(hxy.w), fz: sz.z / cm2ft(hxy.d), fy: sz.y / cm2ft(hxy.h), minY: b.min.y };
    })();
    T(
      'hape-xylo-fits-footprint',
      hxyFit.fx <= 1.02 && hxyFit.fz <= 1.02 && hxyFit.fy <= 1.02,
      'Hape 木琴填充率 ' +
        [hxyFit.fx, hxyFit.fz, hxyFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        hxy.w +
        '×' +
        hxy.d +
        '×' +
        hxy.h +
        'cm）'
    );
    T(
      'hape-xylo-footprint-not-inflated',
      hxyFit.fx >= 0.92 && hxyFit.fz >= 0.92,
      '不能虚报占地：' + [hxyFit.fx, hxyFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'hape-xylo-centered',
      Math.abs(hxyFit.ct.x) < 0.03 && Math.abs(hxyFit.ct.z) < 0.03,
      'Hape 木琴水平重心 (' + hxyFit.ct.x.toFixed(2) + ', ' + hxyFit.ct.z.toFixed(2) + ')'
    );
    T('hape-xylo-on-floor', hxyFit.minY > -0.02, 'Hape 木琴最低点 y=' + hxyFit.minY.toFixed(3));
    const btb = CATALOG.find((c) => c.id === 'bt-board-0');
    const btbFit = (() => {
      const g = furn3D({ uid: -115, ref: btb.id, x: 0, y: 0, rot: 0 }, btb);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(btb.w), fz: sz.z / cm2ft(btb.d), fy: sz.y / cm2ft(btb.h), minY: b.min.y };
    })();
    T(
      'bt-board-fits-footprint',
      btbFit.fx <= 1.02 && btbFit.fz <= 1.02 && btbFit.fy <= 1.02,
      'Blueberry 平衡板填充率 ' +
        [btbFit.fx, btbFit.fz, btbFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        btb.w +
        '×' +
        btb.d +
        '×' +
        btb.h +
        'cm）'
    );
    T(
      'bt-board-footprint-not-inflated',
      btbFit.fx >= 0.92 && btbFit.fz >= 0.92,
      '不能虚报占地：' + [btbFit.fx, btbFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'bt-board-centered',
      Math.abs(btbFit.ct.x) < 0.03 && Math.abs(btbFit.ct.z) < 0.03,
      'Blueberry 平衡板水平重心 (' + btbFit.ct.x.toFixed(2) + ', ' + btbFit.ct.z.toFixed(2) + ')'
    );
    T('bt-board-on-floor', btbFit.minY > -0.02, 'Blueberry 平衡板最低点 y=' + btbFit.minY.toFixed(3));
    const szf = CATALOG.find((c) => c.id === 'lt-sportszone-0');
    const szFit = (() => {
      const g = furn3D({ uid: -116, ref: szf.id, x: 0, y: 0, rot: 0 }, szf);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(szf.w), fz: sz.z / cm2ft(szf.d), fy: sz.y / cm2ft(szf.h), minY: b.min.y };
    })();
    T(
      'sportszone-fits-footprint',
      szFit.fx <= 1.02 && szFit.fz <= 1.02 && szFit.fy <= 1.02,
      'LT 运动站填充率 ' +
        [szFit.fx, szFit.fz, szFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        szf.w +
        '×' +
        szf.d +
        '×' +
        szf.h +
        'cm）'
    );
    T(
      'sportszone-footprint-not-inflated',
      szFit.fx >= 0.92 && szFit.fz >= 0.92,
      '不能虚报占地：' + [szFit.fx, szFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'sportszone-centered',
      Math.abs(szFit.ct.x) < 0.03 && Math.abs(szFit.ct.z) < 0.03,
      'LT 运动站水平重心 (' + szFit.ct.x.toFixed(2) + ', ' + szFit.ct.z.toFixed(2) + ')'
    );
    T('sportszone-on-floor', szFit.minY > -0.02, 'LT 运动站最低点 y=' + szFit.minY.toFixed(3));
    const lwf = CATALOG.find((c) => c.id === 'lt-walker-0');
    const lwFit = (() => {
      const g = furn3D({ uid: -117, ref: lwf.id, x: 0, y: 0, rot: 0 }, lwf);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(lwf.w), fz: sz.z / cm2ft(lwf.d), fy: sz.y / cm2ft(lwf.h), minY: b.min.y };
    })();
    T(
      'lt-walker-fits-footprint',
      lwFit.fx <= 1.02 && lwFit.fz <= 1.02 && lwFit.fy <= 1.02,
      'LT 学步车填充率 ' +
        [lwFit.fx, lwFit.fz, lwFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        lwf.w +
        '×' +
        lwf.d +
        '×' +
        lwf.h +
        'cm）'
    );
    T(
      'lt-walker-footprint-not-inflated',
      lwFit.fx >= 0.92 && lwFit.fz >= 0.92,
      '不能虚报占地：' + [lwFit.fx, lwFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'lt-walker-centered',
      Math.abs(lwFit.ct.x) < 0.03 && Math.abs(lwFit.ct.z) < 0.03,
      'LT 学步车水平重心 (' + lwFit.ct.x.toFixed(2) + ', ' + lwFit.ct.z.toFixed(2) + ')'
    );
    T('lt-walker-on-floor', lwFit.minY > -0.02, 'LT 学步车最低点 y=' + lwFit.minY.toFixed(3));
    const cov = CATALOG.find((c) => c.id === 'cove-0');
    const covFit = (() => {
      const g = furn3D({ uid: -118, ref: cov.id, x: 0, y: 0, rot: 0 }, cov);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      let tri = 0;
      g.traverse((o) => {
        if (o.isMesh && o.geometry && o.geometry.attributes.position) tri += o.geometry.attributes.position.count / 3;
      });
      disposeOwned(g);
      return { sz, ct, fx: sz.x / cm2ft(cov.w), fz: sz.z / cm2ft(cov.d), fy: sz.y / cm2ft(cov.h), minY: b.min.y, tri };
    })();
    T(
      'cove-fits-footprint',
      covFit.fx <= 1.02 && covFit.fz <= 1.02 && covFit.fy <= 1.02,
      'Cascading Cove 填充率 ' +
        [covFit.fx, covFit.fz, covFit.fy].map((v) => (v * 100).toFixed(0) + '%').join('/') +
        '（声明 ' +
        cov.w +
        '×' +
        cov.d +
        '×' +
        cov.h +
        'cm，不含遮阳伞）'
    );
    T(
      'cove-footprint-not-inflated',
      covFit.fx >= 0.92 && covFit.fz >= 0.92,
      '不能虚报占地：' + [covFit.fx, covFit.fz].map((v) => (v * 100).toFixed(0) + '%').join('/')
    );
    T(
      'cove-centered',
      Math.abs(covFit.ct.x) < 0.03 && Math.abs(covFit.ct.z) < 0.03,
      'Cascading Cove 水平重心 (' + covFit.ct.x.toFixed(2) + ', ' + covFit.ct.z.toFixed(2) + ')'
    );
    T('cove-on-floor', covFit.minY > -0.02, 'Cascading Cove 最低点 y=' + covFit.minY.toFixed(3));
    T('cove-tri-ok', covFit.tri > 500 && covFit.tri < 40000, '三角面 ' + covFit.tri.toFixed(0));
    const hw = CATALOG.find((c) => c.id === 'hw-02e');
    T(
      'hw02e-costs-money',
      !isBuiltIn(hw) && !!priceOf(hw, 'usd') && hasLightCtl(hw),
      '计价 ' + fmtPrice(hw, 'usd') + ' 且有调光控件'
    );
    T(
      'hw02e-two-lights',
      (() => {
        const g = furn3D({ uid: -12, ref: hw.id, x: 0, y: 0, rot: 0 }, hw);
        let n = 0;
        g.traverse((o) => {
          if (o.isLight) n++;
        });
        disposeOwned(g);
        return n === 2;
      })(),
      '上下双向发光'
    );

    /* ===== v3.6：9 件座椅重做（原来全在吃 kind 通用回退，只有 120 面） ===== */
    const SEATING = [
      'teodores',
      'odger',
      'tobias',
      'lisabo_ch',
      'bergmund_bar',
      'skogsta_st',
      'franklin',
      'flintan',
      'markus',
    ];
    const seatBad = [],
      seatInfo = [];
    for (const id of SEATING) {
      const sp = CATALOG.find((c) => c.id === id);
      if (!sp) {
        seatBad.push(id + ':条目没了');
        continue;
      }
      if (!sp.model) {
        seatBad.push(id + ':没有专属模型');
        continue;
      }
      if (sp.seatH == null) {
        seatBad.push(id + ':缺 seatH');
        continue;
      }
      const g = furn3D({ uid: -30, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      const sz = new THREE.Vector3(),
        ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      let tri = 0;
      g.traverse((o) => {
        if (o.isMesh && o.geometry && o.geometry.attributes.position) tri += o.geometry.attributes.position.count / 3;
      });
      const fx = sz.x / cm2ft(sp.w),
        fz = sz.z / cm2ft(sp.d),
        fy = sz.y / cm2ft(sp.h);
      const bad = [];
      if (tri < 2000) bad.push('面数 ' + Math.round(tri)); // 通用回退是 120 面
      if (fx < 0.92 || fx > 1.02 || fz < 0.92 || fz > 1.02 || fy < 0.92 || fy > 1.02)
        bad.push('填充率 ' + [fx, fz, fy].map((v) => (v * 100).toFixed(0)).join('/'));
      if (Math.abs(ct.x) > 0.03 || Math.abs(ct.z) > 0.03) bad.push('重心偏');
      if (b.min.y < -0.02) bad.push('沉地板 ' + b.min.y.toFixed(3));
      disposeOwned(g);
      if (bad.length) seatBad.push(id + ':' + bad.join('/'));
      else seatInfo.push(id + ' ' + Math.round(tri));
    }
    T('seating-remodeled', seatBad.length === 0, seatBad.length ? seatBad.join(' | ') : seatInfo.join(' · '));
    T(
      'seating-all-have-seatH',
      SEATING.every((id) => {
        const sp = CATALOG.find((c) => c.id === id);
        return sp && sp.seatH != null;
      }),
      '9 件座椅都补了座高'
    );
    // 新贴图：种子不能撞（撞了两张图会一模一样）
    T(
      'new-textures-registered',
      typeof speckleTexture === 'function' &&
        typeof meshWeaveTexture === 'function' &&
        speckleTexture() !== meshWeaveTexture(),
      '再生木纤维 / 网布 两张新贴图各自独立'
    );

    /* ===== 目录缩略图（v3.1） ===== */
    const sample = [
      'billy',
      'pg_qriser',
      'pg_chestnut',
      'saltsjobaden-0',
      'raskog-0',
      'cl-flush',
      'wk-mat-s-0',
      'storklinta6',
    ];
    const tOK = [],
      tBad = [];
    const coverOf = async (url) => {
      // 按像素判断，不按 PNG 字节数（简单形状压得很小）
      const im = await new Promise((r) => {
        const i = new Image();
        i.onload = () => r(i);
        i.onerror = () => r(null);
        i.src = url;
      });
      if (!im) return -1;
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const g2 = c.getContext('2d');
      g2.drawImage(im, 0, 0);
      const d = g2.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 16) n++;
      return n / (d.length / 4);
    };
    const spanOf = async (url) => {
      // 物体在画面里占多长的一条边（取景是否贴合）
      const im = await new Promise((r) => {
        const i = new Image();
        i.onload = () => r(i);
        i.onerror = () => r(null);
        i.src = url;
      });
      if (!im) return 0;
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const g2 = c.getContext('2d');
      g2.drawImage(im, 0, 0);
      const d = g2.getImageData(0, 0, c.width, c.height).data;
      let x0 = 1e9,
        x1 = -1,
        y0 = 1e9,
        y1 = -1;
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          if (d[(y * c.width + x) * 4 + 3] > 16) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      if (x1 < 0) return 0;
      return Math.max((x1 - x0 + 1) / c.width, (y1 - y0 + 1) / c.height);
    };
    for (const id of sample) {
      const sp = CATALOG.find((c) => c.id === id) || CATALOG.find((c) => c.id.indexOf(id) === 0);
      if (!sp) {
        tBad.push(id + ':无此条目');
        continue;
      }
      const url = furnThumb(sp);
      if (!url) {
        tBad.push(sp.id + ':null');
        continue;
      }
      const cov = await coverOf(url);
      if (cov < 0.04) {
        tBad.push(sp.id + ':几乎空白 ' + (cov * 100).toFixed(1) + '%');
        continue;
      }
      const sp2 = await spanOf(url);
      if (sp2 < 0.7) {
        tBad.push(sp.id + ':取景太松 只占 ' + (sp2 * 100).toFixed(0) + '%');
        continue;
      }
      tOK.push(sp.id + ' ' + (cov * 100).toFixed(0) + '%/' + (sp2 * 100).toFixed(0) + '%');
    }
    T('thumb-renders', tBad.length === 0, tBad.length ? tBad.join(' | ') : tOK.join(' · '));
    /* S32：缩略图场景里的灯数对每一件都一样（灯数是着色器 define：以前 1 盏 / 2 盏 / 带聚光的灯具各编一套，第一次滚到灯具时每张卡 100 多毫秒） */
    {
      const G = thumbGL(),
        real = G.r.render,
        by = {};
      G.r.render = function (sc, cam) {
        let p = 0,
          q = 0;
        sc.traverseVisible((o) => {
          if (o.isPointLight) p++;
          else if (o.isSpotLight) q++;
        });
        by[p + '点' + q + '聚'] = (by[p + '点' + q + '聚'] || 0) + 1;
        return real.call(this, sc, cam);
      };
      const ids = ['hw-02e', 'dl-4', 'evedal-0', CATALOG[0].id];
      try {
        for (const id of ids) {
          const c = CATALOG.find((x) => x.id === id);
          if (c) {
            _thumbCache.delete(thumbKey(c));
            furnThumb(c);
          }
        }
      } finally {
        G.r.render = real;
      }
      T('s32-thumb-one-light-count', Object.keys(by).length === 1 && !!by['2点1聚'], JSON.stringify(by));
    }
    // 缩略图不能是全透明/纯色：统计非空像素
    const tsp = CATALOG.find((c) => c.id === 'billy');
    const turl = furnThumb(tsp);
    const tim = await new Promise((r) => {
      const im = new Image();
      im.onload = () => r(im);
      im.onerror = () => r(null);
      im.src = turl;
    });
    if (tim) {
      const tc = document.createElement('canvas');
      tc.width = tim.width;
      tc.height = tim.height;
      const tg = tc.getContext('2d');
      tg.drawImage(tim, 0, 0);
      const td = tg.getImageData(0, 0, tc.width, tc.height).data;
      let opaque = 0,
        lum = 0;
      for (let i = 0; i < td.length; i += 4) {
        if (td[i + 3] > 16) {
          opaque++;
          lum += td[i] * 0.299 + td[i + 1] * 0.587 + td[i + 2] * 0.114;
        }
      }
      const frac = opaque / (td.length / 4);
      T(
        'thumb-has-content',
        frac > 0.05 && frac < 0.95 && lum / Math.max(opaque, 1) > 15,
        '占画面 ' + (frac * 100).toFixed(0) + '% · 平均亮度 ' + (lum / Math.max(opaque, 1)).toFixed(0)
      );
    } else T('thumb-has-content', false, '图片解码失败');
    // 同款不同色的缩略图必须真的不一样（曝过头会把浅色件全推成白）
    const meanOf = async (url) => {
      const im = await new Promise((r) => {
        const i = new Image();
        i.onload = () => r(i);
        i.onerror = () => r(null);
        i.src = url;
      });
      if (!im) return null;
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const g2 = c.getContext('2d');
      g2.drawImage(im, 0, 0);
      const d = g2.getImageData(0, 0, c.width, c.height).data;
      let r = 0,
        g3 = 0,
        b = 0,
        n = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] > 128) {
          r += d[i];
          g3 += d[i + 1];
          b += d[i + 2];
          n++;
        }
      return n ? [r / n, g3 / n, b / n] : null;
    };
    const mA = await meanOf(furnThumb(CATALOG.find((c) => c.id === 'wk-mat-s-0'))); // 沙色
    const mB = await meanOf(furnThumb(CATALOG.find((c) => c.id === 'wk-mat-s-1'))); // 石灰色
    if (mA && mB) {
      const dist = Math.hypot(mA[0] - mB[0], mA[1] - mB[1], mA[2] - mB[2]);
      const notWhite = Math.max(mA[0], mA[1], mA[2]) < 246 && Math.max(mB[0], mB[1], mB[2]) < 246;
      T(
        'thumb-color-variants-differ',
        dist > 14 && notWhite,
        '沙色 rgb(' +
          mA.map((v) => v.toFixed(0)) +
          ') vs 石灰 rgb(' +
          mB.map((v) => v.toFixed(0)) +
          ') 距离=' +
          dist.toFixed(0)
      );
    } else T('thumb-color-variants-differ', false, '取样失败');
    T('thumb-cached', _thumbCache.size >= sample.length, _thumbCache.size + ' 张已缓存');

    /* ===== 全目录：建模不抛错 + 材质都带贴图（v3.1） ===== */
    const bad = [],
      noMap = [],
      noNrm = [];
    let totalTri = 0,
      checked = 0;
    const heavy = [];
    for (const c of CATALOG) {
      const probe = { uid: 999000 + checked, ref: c.id, x: 12, y: 12, rot: 0 };
      let gg = null;
      try {
        gg = furn3D(probe, c);
      } catch (e) {
        bad.push(c.id + ':' + e.message);
        continue;
      }
      if (!gg) {
        bad.push(c.id + ':null');
        continue;
      }
      let meshes = 0,
        withMap = 0,
        withNrm = 0,
        tri = 0;
      gg.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        meshes++;
        if (m.map) withMap++;
        if (m.normalMap) withNrm++;
        if (o.geometry && o.geometry.attributes.position) tri += o.geometry.attributes.position.count / 3;
      });
      totalTri += tri;
      checked++;
      heavy.push([c.id, tri]);
      if (meshes && withMap === 0 && !isLight(c)) noMap.push(c.id);
      if (meshes && withNrm === 0 && !isLight(c)) noNrm.push(c.id);
      disposeOwned(gg);
    }
    T(
      'catalog-all-build',
      bad.length === 0,
      checked + ' 件 · 失败 ' + bad.length + (bad.length ? ': ' + bad.slice(0, 3).join(' | ') : '')
    );
    T(
      'catalog-all-textured',
      noMap.length === 0,
      noMap.length ? '无贴图: ' + noMap.slice(0, 8).join(',') : checked + ' 件全部带贴图'
    );
    T(
      'catalog-all-normalmapped',
      noNrm.length <= 2,
      noNrm.length ? '无法线贴图: ' + noNrm.slice(0, 8).join(',') : '全部带法线贴图'
    );
    heavy.sort((a, b) => b[1] - a[1]);
    T('catalog-tri-avg', totalTri / checked < 12000, '平均 ' + Math.round(totalTri / checked) + ' 三角形/件');
    T(
      'catalog-tri-max',
      heavy.length === 0 || heavy[0][1] < 40000,
      '最重: ' +
        heavy
          .slice(0, 5)
          .map((h) => h[0] + ' ' + Math.round(h[1]))
          .join(' · ')
    );
    /* ===== S29c（research/18 §3.5）：全目录「合并之前」的网格体检 + 座椅靠背朝向 + 三个模型 ===== */
    /* S29-15：每个 mesh 的顶点都有限、包围盒至多一维为 0（两维为 0 = 塌成线 / 点）、材质是真材质。
       必须在合并之前查：mergeByMaterial 会把退化的 mesh 并进同材质的大网格（只看合并后的整件，顶点有限、包围盒也正常）。
       做法：建模时把 mergeByMaterial 临时换成「原样返回」。S29-15 之前：Micro Mini 的踏板 / 后挡泥罩把 Vector3 当 [x, y] 读，
       形状塌成一个点；STÄLL 的中横档少传一个圆角参数，材质落进了圆角的位置，顶点全是 NaN、材质 = 0 */
    {
      const mergeOrig = mergeByMaterial;
      const degen = [];
      let built = 0;
      mergeByMaterial = (root) => root;
      try {
        for (const c of CATALOG) {
          let g = null;
          try {
            g = furn3D({ uid: -1, ref: c.id, x: 0, y: 0, rot: 0 }, c);
          } catch (e) {
            degen.push(c.id + ':EXC ' + e.message);
            continue;
          }
          built++;
          g.traverse((o) => {
            if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
            const p = o.geometry.attributes.position;
            const lo = [Infinity, Infinity, Infinity],
              hi = [-Infinity, -Infinity, -Infinity];
            let fin = true;
            for (let i = 0; i < p.count; i++) {
              const q = [p.getX(i), p.getY(i), p.getZ(i)];
              for (let k = 0; k < 3; k++) {
                if (!Number.isFinite(q[k])) fin = false;
                else {
                  if (q[k] < lo[k]) lo[k] = q[k];
                  if (q[k] > hi[k]) hi[k] = q[k];
                }
              }
            }
            const flat = [0, 1, 2].filter((k) => !(hi[k] - lo[k] > 1e-6)).length;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            const matOk = mats.length > 0 && mats.every((m) => !!m && m.isMaterial === true);
            if (!fin || flat >= 2 || !matOk)
              degen.push(
                c.id +
                  ':' +
                  o.geometry.type +
                  (fin ? '' : ' 顶点非有限') +
                  (flat >= 2 ? ' 塌成' + (flat === 3 ? '点' : '线') : '') +
                  (matOk ? '' : ' 材质=' + String(o.material))
              );
          });
        }
      } finally {
        mergeByMaterial = mergeOrig;
      }
      T(
        'catalog-all-nondegenerate',
        built === CATALOG.length && degen.length === 0 && mergeByMaterial === mergeOrig,
        built +
          ' 件（合并之前逐 mesh 量）' +
          (degen.length
            ? ' · 退化 ' + degen.length + '：' + degen.slice(0, 6).join(' | ')
            : ' · 全部有限、没有塌成线 / 点、材质齐全')
      );
    }
    /* S29-15：Micro Mini 的踏板真的在 —— 在包围盒 x 方向 25% / 32% / 40% 处（踏板中段：后轮与前叉之间，z = 0）从上往下打射线，
       都要打在踏板顶面上（11.9cm，泪滴形踏板厚 1.8）；整件包围盒有限 */
    {
      const sp = CATALOG.find((c) => c.id === 'micro-mini-blue');
      const g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
      g.position.set(0, 0, 0);
      g.rotation.y = 0;
      g.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(g, true);
      const fin = [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z].every((v) => Number.isFinite(v));
      const rc = new THREE.Raycaster();
      const ys = [0.25, 0.32, 0.4].map((f) => {
        const x = bb.min.x + (bb.max.x - bb.min.x) * f;
        rc.set(new THREE.Vector3(x, bb.max.y + 1, 0), new THREE.Vector3(0, -1, 0));
        const h = rc.intersectObject(g, true)[0];
        return h ? h.point.y * 30.48 : null;
      });
      T(
        's29-15-micro-mini-deck',
        fin && ys.every((y) => y != null && y > 11.4 && y < 12.4),
        '踏板中段三处向下打到 ' +
          ys.map((y) => (y == null ? '空' : y.toFixed(2) + 'cm')).join(' / ') +
          '（顶面 11.9）· 包围盒有限=' +
          fin
      );
      disposeOwned(g);
    }
    /* S29-14：座椅类（有靠背的：沙发 / 单椅 / 儿童沙发 / 转椅 / 办公椅 / 躺椅 / 桶椅）靠背在后 ——
       高于 80% 件高的顶点，z 质心 < 0（−z = 背面，与 2D 图例同一口径）。Kiddie Couch 的三角靠背以前建在前沿
       （截面 px 取了负值，'zy' 挤出后 z = −px 落到 +30.5…+40.8cm），9 个配色共用模型 */
    {
      const SEAT = [
        'sofa',
        'sofaL',
        'armchair',
        'chair',
        'officeChair',
        'recliner',
        'playCouch',
        'swivelChair',
        'tubChair',
      ];
      const badSeat = [],
        kcZ = [];
      let nSeat = 0;
      const v = new THREE.Vector3();
      for (const c of CATALOG) {
        if (!SEAT.includes(c.kind)) continue;
        if (c.id === 'brittany-x') continue; // 沙发床放平：没有立着的靠背，由 s31-futon-flat 单独看
        const g = furn3D({ uid: -1, ref: c.id, x: 0, y: 0, rot: 0 }, c);
        g.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(g, true);
        const yCut = bb.min.y + 0.8 * (bb.max.y - bb.min.y);
        let sz = 0,
          n = 0;
        g.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            if (v.y > yCut) {
              sz += v.z;
              n++;
            }
          }
        });
        const zc = n ? (sz / n) * 30.48 : NaN;
        nSeat++;
        if (!(zc < 0)) badSeat.push(c.id + ' ' + zc.toFixed(1) + 'cm');
        if (c.model === 'kiddiecouch') kcZ.push(zc);
        disposeOwned(g);
      }
      T(
        's29-14-seat-backrest-behind',
        nSeat > 0 && badSeat.length === 0,
        nSeat +
          ' 件座椅' +
          (badSeat.length ? ' · 靠背不在后面：' + badSeat.slice(0, 6).join(' | ') : ' · 高处顶点 z 质心全部 < 0')
      );
      T(
        's29-14-kiddiecouch-all-colors',
        kcZ.length === 9 && kcZ.every((z) => z < 0),
        'Kiddie Couch ' +
          kcZ.length +
          ' 个配色 · 高处 z 质心 ' +
          [...new Set(kcZ.map((z) => z.toFixed(1)))].join(' / ') +
          'cm'
      );
    }
    /* S29-13：IDÅSEN 台面读 color、框架读 color2（以前反了：棕色款渲成深灰台面配棕色钢架）。
       独立量用射线（看得见的那一面）：台面 = 从正上方往下打，台面中心与两根立柱正上方三处都要先打到台面顶面（桌面高）——
       立柱的升降内管以前顶穿桌面 0.7cm；框架 = 离地 25cm 从侧面水平打向立柱，先打到的那块 */
    {
      const rgb = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      const rc = new THREE.Raycaster();
      const shoot = (g, o, d) => {
        rc.set(o, d);
        const h = rc.intersectObject(g, true)[0];
        return h ? { hex: hexOf(h.object.material), y: h.point.y } : { hex: '', y: NaN };
      };
      const out = [];
      let ok = true;
      for (const id of ['idasen-desk-0', 'idasen-desk-1']) {
        const sp = CATALOG.find((c) => c.id === id);
        const g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp);
        g.updateMatrixWorld(true);
        const H = cm2ft(sp.h),
          legX = cm2ft(sp.w) / 2 - cm2ft(15);
        const down = new THREE.Vector3(0, -1, 0);
        const tops = [0, -legX, legX].map((x) => shoot(g, new THREE.Vector3(x, H + 1, 0), down));
        const side = shoot(g, new THREE.Vector3(cm2ft(sp.w), cm2ft(25), 0), new THREE.Vector3(-1, 0, 0));
        const topHex = tops[0].hex,
          frameHex = side.hex;
        const t = rgb(topHex || '000000'),
          f = rgb(frameHex || '000000');
        const want = (sp.color || '').replace('#', '').toLowerCase(),
          want2 = (sp.color2 || '').replace('#', '').toLowerCase();
        const flat = tops.every((h) => h.hex === want && Math.abs(h.y - H) < cm2ft(0.2));
        let good = flat && frameHex === want2;
        const frameGray = Math.max(...f) - Math.min(...f) <= 0x10 && Math.max(...f) <= 0x60;
        if (id === 'idasen-desk-1')
          good = good && t[0] > t[1] && t[1] > t[2] && t[0] - t[2] >= 0x30 && frameGray && /brown/.test(sp.url || '');
        else good = good && Math.max(...t) <= 0x40 && frameGray;
        ok = ok && good;
        out.push(
          id +
            ' 台面 #' +
            topHex +
            '（条目 color #' +
            want +
            '）· 三处向下先打到 ' +
            tops.map((h) => '#' + h.hex + '@' + (h.y * 30.48).toFixed(1)).join(' / ') +
            'cm · 框架 #' +
            frameHex +
            '（color2 #' +
            want2 +
            '）'
        );
        disposeOwned(g);
      }
      T(
        's29-13-idasen-top-frame',
        ok,
        out.join(' ｜ ') + ' · -1 链接 ' + (CATALOG.find((c) => c.id === 'idasen-desk-1') || {}).url
      );
    }
    /* S28-20：POÄNG 是悬臂椅 —— 每侧一条一体弯曲的层压木条（贴地滑橇 → 前立段 → 扶手 → 后端上翘），没有后腿。以前每侧四根方料围成闭合矩形、
       座面水平、靠背是直板，扶手两头还有 9.3cm 宽的圆角块（整体宽 72.3）。独立量用射线与逐顶点包围盒，不读模型里的坐标 */
    {
      const sp = CATALOG.find((c) => c.id === 'poang');
      const g = furn3D({ uid: -1, ref: 'poang', x: 0, y: 0, rot: 0 }, sp);
      g.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(),
        F = cm2ft;
      const hit = (o, d) => {
        rc.set(new THREE.Vector3(F(o[0]), F(o[1]), F(o[2])), new THREE.Vector3(...d));
        const h = rc.intersectObject(g, true)[0];
        return h ? { x: h.point.x * 30.48, y: h.point.y * 30.48, hex: hexOf(h.object.material) } : null;
      };
      const bb = new THREE.Box3().setFromObject(g, true),
        sz = bb.getSize(new THREE.Vector3()).multiplyScalar(30.48);
      const fill = [sz.x / sp.w, sz.z / sp.d, sz.y / sp.h];
      T(
        'poang-fits-footprint',
        fill.every((f) => f >= 0.92 && f <= 1.02) && sz.x <= 68.5 && bb.min.y * 30.48 >= -0.5,
        '填充率 ' +
          fill.map((f) => (f * 100).toFixed(1) + '%').join(' / ') +
          ' · 宽 ' +
          sz.x.toFixed(1) +
          'cm · 最低 ' +
          (bb.min.y * 30.48).toFixed(2) +
          'cm'
      );
      /* 从侧面水平打：椅子后半截、离地 5–20cm 什么都碰不到（贴地滑橇在 2.2cm 以下）；前立段在 z≈30 */
      const rear = [];
      for (const z of [-38, -34, -30, -27, -24, -21, -18])
        for (const y of [5, 9, 14, 19]) if (hit([200, y, z], [-1, 0, 0])) rear.push(z + '@' + y);
      const skid = hit([31, 20, -28], [0, -1, 0]),
        post = hit([200, 14, 30], [-1, 0, 0]);
      T(
        'poang-no-rear-legs',
        !rear.length && !!skid && skid.y > 1 && skid.y < 3.5 && !!post && post.x > 32,
        '后半截离地 5–20cm：' +
          (rear.length ? '碰到 ' + rear.join(' ') : '空的') +
          ' · 滑橇顶 ' +
          (skid ? skid.y.toFixed(1) : '无') +
          'cm · 前立段 ' +
          (post ? 'x=' + post.x.toFixed(1) : '无')
      );
      /* 座面前高后低（13° 左右）；扶手后端上翘过 58cm；靠背是弯的：中段比头尾连线靠后凹进去 */
      const seatB = hit([0, 60, 4], [0, -1, 0]),
        seatF = hit([0, 60, 30], [0, -1, 0]),
        tip = hit([31, 120, -32.5], [0, -1, 0]),
        arm = hit([31, 120, 5], [0, -1, 0]);
      const railZ = (y) => {
        rc.set(new THREE.Vector3(F(25.4), F(y), F(-200)), new THREE.Vector3(0, 0, 1));
        const h = rc.intersectObject(g, true)[0];
        return h ? h.point.z * 30.48 : NaN;
      };
      const zs = [33, 60, 90].map(railZ);
      const rise = seatF && seatB ? seatF.y - seatB.y : 0;
      T(
        'poang-bentwood-shape',
        rise >= 4 &&
          rise <= 9 &&
          !!tip &&
          tip.y > 58 &&
          tip.y < 65 &&
          !!arm &&
          arm.y > 50 &&
          arm.y < 54 &&
          zs[0] - zs[1] > 10 &&
          zs[1] - zs[2] > 4,
        '座面前沿比后部高 ' +
          rise.toFixed(1) +
          'cm · 扶手 ' +
          (arm ? arm.y.toFixed(1) : '无') +
          ' → 后端 ' +
          (tip ? tip.y.toFixed(1) : '无') +
          'cm · 座背杆背面 z（离地 33 / 60 / 90）' +
          zs.map((z) => z.toFixed(1)).join(' / ')
      );
      const seatHex = seatF && seatF.hex,
        armHex = arm && arm.hex;
      const lin = (h) => new THREE.Color(h).convertSRGBToLinear().getHexString();
      T(
        'poang-frame-cushion-colors',
        !!sp.color2 && seatHex === lin(sp.color) && armHex === lin(sp.color2),
        '坐垫 #' + seatHex + '（条目 color ' + sp.color + '）· 框架 #' + armHex + '（color2 ' + sp.color2 + '）'
      );
      disposeOwned(g);
    }
    /* models-1：IDÅSEN 的腿 = 圆立柱 + A 字脚（官方底架图：脚深 70cm，柱身两侧各一根斜杆撑到脚尖）。以前是方柱 + T 字脚。
       独立量用射线从侧面（−x 方向）水平打：圆柱偏开中心线就凹下去、方柱是平的；A 字 = 越往下撑得越开、斜杆与立柱之间是空的 */
    {
      const sp = CATALOG.find((c) => c.id === 'idasen-desk-0');
      const g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
      g.updateMatrixWorld(true);
      const rc = new THREE.Raycaster();
      const hx = (y, z) => {
        rc.set(new THREE.Vector3(cm2ft(120), cm2ft(y), cm2ft(z)), new THREE.Vector3(-1, 0, 0));
        const h = rc.intersectObject(g, true)[0];
        return h && h.point.x > 0 ? h.point.x * 30.48 : null;
      };
      const roundAt = (y) => {
        const a = hx(y, 0),
          b = hx(y, 2.6),
          c = hx(y, -2.6);
        return a == null || b == null || c == null ? 0 : Math.min(a - b, a - c);
      };
      const drop = [45, 56, 63].map(roundAt);
      T(
        'idasen-round-columns',
        drop.every((d) => d > 0.6),
        '离地 45 / 56 / 63cm，偏开中心线 2.6cm 处比正中凹 ' +
          drop.map((d) => d.toFixed(2)).join(' / ') +
          'cm（方柱 = 0）'
      );
      /* 每个高度上扫一遍 z，记最外侧碰到的位置和立柱外的空档 */
      const scan = (y) => {
        let far = 0,
          gap = 0;
        for (let z = 0; z <= 40; z += 0.5) {
          const f = hx(y, z) != null && hx(y, -z) != null;
          if (f) far = z;
          else if (z < 40) gap += 0.5;
        }
        return { far, gap: gap - (40 - far - 0.5) };
      };
      const A = [30, 20, 10, 2.2].map(scan);
      T(
        'idasen-a-frame-feet',
        A[0].far > 5 &&
          A[1].far > A[0].far + 5 &&
          A[2].far > A[1].far + 5 &&
          A[3].far > 30 &&
          A[3].far <= 35.5 &&
          A[1].gap > 4 &&
          A[2].gap > 12 &&
          A[3].gap < 1,
        '离地 30 / 20 / 10 / 2cm 撑开到 ±' +
          A.map((a) => a.far.toFixed(1)).join(' / ') +
          'cm · 斜杆与立柱之间空 ' +
          A.map((a) => Math.max(0, a.gap).toFixed(1)).join(' / ') +
          'cm'
      );
      disposeOwned(g);
    }
    /* models-1：Kiddie Couch 的靠背垫 = 等腰三棱柱，官方尺寸图 25.5″ × 12.5″ × 12.5″（宽 64.8、底深 31.8cm）。以前底边只有约 10cm 深、前面是竖直的。
       从正上方往下打一排射线量截面：底深、半高处的深度、尖顶在底边正中 */
    {
      const sp = CATALOG.find((c) => c.id === 'kiddiecouch-0');
      const g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
      g.updateMatrixWorld(true);
      const rc = new THREE.Raycaster();
      const top = (x, z) => {
        rc.set(new THREE.Vector3(cm2ft(x), 4, cm2ft(z)), new THREE.Vector3(0, -1, 0));
        const h = rc.intersectObject(g, true)[0];
        return h ? h.point.y * 30.48 : 0;
      };
      const span = (f, lo, hi) => {
        let a = null,
          b = null;
        for (let v = lo; v <= hi; v += 0.25)
          if (f(v)) {
            if (a == null) a = v;
            b = v;
          }
        return a == null ? { n: 0, c: 0 } : { n: b - a, c: (a + b) / 2, a, b };
      };
      const base = span((z) => top(42.5, z) > 31.5, -45, 45),
        mid = span((z) => top(42.5, z) > 44.5, -45, 45),
        tip = span((z) => top(42.5, z) > 57, -45, 45),
        wide = span((x) => top(x, base.c) > 50, 2, 84);
      T(
        'kiddiecouch-backrest-section',
        base.n > 28 &&
          base.n < 33 &&
          mid.n > base.n * 0.4 &&
          mid.n < base.n * 0.75 &&
          tip.n > 0 &&
          Math.abs(tip.c - base.c) < 2 &&
          wide.n > 61 &&
          wide.n < 66 &&
          base.a > -42 &&
          base.b < 0,
        '底深 ' +
          base.n.toFixed(1) +
          'cm（z ' +
          (base.a || 0).toFixed(1) +
          ' … ' +
          (base.b || 0).toFixed(1) +
          '）· 半高处 ' +
          mid.n.toFixed(1) +
          'cm · 尖顶偏底边正中 ' +
          (tip.c - base.c).toFixed(1) +
          'cm · 宽 ' +
          wide.n.toFixed(1) +
          'cm'
      );
      disposeOwned(g);
    }
    /* models-1：吸顶灯贴着天花、灯罩往下鼓、整件在天花面以下。以前灯罩转反了（圆的一面朝上），灯体在天花之上，室内只看得见中间一小块底盘。
       光源也要在罩子外面：光追的阴影光线会被实心的罩子挡住（光源按半径 0.13ft 的小球采样） */
    {
      const out = [];
      let okBody = true,
        okDome = true,
        okSrc = true;
      const src = [];
      for (const id of ['cl-flush', 'cl-flush-l']) {
        const sp = CATALOG.find((c) => c.id === id);
        const g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp);
        g.updateMatrixWorld(true);
        const v = new THREE.Vector3(),
          bb = new THREE.Box3().setFromObject(g, true),
          sz = bb.getSize(new THREE.Vector3());
        const glow = [],
          lights = [];
        g.traverse((o) => {
          if (o.isPointLight) lights.push(o.getWorldPosition(new THREE.Vector3()));
          if (!o.isMesh || !(o.material.emissiveIntensity >= 1.5)) return;
          const P = o.geometry.attributes.position;
          for (let i = 0; i < P.count; i++) {
            v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
            glow.push([Math.hypot(v.x, v.z), v.y]);
          }
        });
        const cm = (f) => f * 30.48,
          fw = cm(sz.x) / sp.w,
          fh = cm(sz.y) / sp.h;
        okBody =
          okBody &&
          bb.max.y <= CEIL_H + 0.003 &&
          CEIL_H - bb.max.y < 0.05 &&
          fw >= 0.92 &&
          fw <= 1.02 &&
          fh >= 0.92 &&
          fh <= 1.02;
        const lo = glow.reduce((a, q) => (q[1] < a[1] ? q : a)),
          wide = glow.reduce((a, q) => (q[0] > a[0] ? q : a));
        okDome = okDome && lo[0] < 0.1 && wide[1] > lo[1] + cm2ft(sp.h) * 0.5 && wide[0] > cm2ft(sp.w) * 0.45;
        out.push(
          id +
            '：顶在天花下 ' +
            cm(CEIL_H - bb.max.y).toFixed(1) +
            'cm、底在天花下 ' +
            cm(CEIL_H - bb.min.y).toFixed(1) +
            'cm（目录高 ' +
            sp.h +
            '）· 填充率 ' +
            (fw * 100).toFixed(0) +
            ' / ' +
            (fh * 100).toFixed(0) +
            '% · 罩子最低点离轴 ' +
            cm(lo[0]).toFixed(1) +
            'cm、最宽处比它高 ' +
            cm(wide[1] - lo[1]).toFixed(1) +
            'cm'
        );
        /* 从下半球 6ft 外往光源打一圈射线（含离地平线 5° 的，光源小球的上沿 / 正中各一遍），到光源之前不许碰到自己的灯体。
           从外往里打：射线检测剔除背面，从罩子里面往外打什么都碰不到 */
        const rc = new THREE.Raycaster();
        let blocked = 0,
          n = 0;
        const L = lights[0];
        if (L)
          for (const el of [5, 20, 45, 70, 90])
            for (let a = 0; a < 12; a++) {
              const e = (el * Math.PI) / 180,
                t = (a / 12) * Math.PI * 2,
                d = new THREE.Vector3(Math.cos(e) * Math.cos(t), -Math.sin(e), Math.cos(e) * Math.sin(t));
              for (const off of [0, 0.13]) {
                n++;
                const aim = L.clone().setY(L.y + off);
                rc.set(aim.clone().addScaledVector(d, 6), d.clone().negate());
                if (rc.intersectObject(g, true).some((h) => h.distance < 6 - 1e-3)) blocked++;
              }
            }
        okSrc = okSrc && lights.length === 1 && blocked === 0 && L.y + 0.13 <= lo[1] && L.y > CEIL_H - 1;
        src.push(
          id +
            '：' +
            lights.length +
            ' 个光源 · 在罩底下 ' +
            (L ? cm(lo[1] - L.y).toFixed(1) : '—') +
            'cm · 从下方打向它的 ' +
            n +
            ' 条射线被自己的灯体挡住 ' +
            blocked
        );
        disposeOwned(g);
      }
      T('clflush-below-ceiling', okBody, out.join(' ｜ '));
      T('clflush-shade-faces-down', okDome, out.join(' ｜ '));
      T('clflush-light-outside-shade', okSrc, src.join(' ｜ '));
    }
    T(
      'catalog-climbers',
      CATALOG.filter((c) => c.kind === 'climber').length >= 13,
      CATALOG.filter((c) => c.kind === 'climber').length + ' 款爬爬架'
    );

    /* ===== 目录数据不变量（bug 猎第十四轮）
       圆形实物（w===d）必须按圆处理：碰撞检测 + 2D 图例。
       实测过的 bug：圆形蹦床（8 款）既不在 obbCorners 的 round 名单里，2D 也画成方框 ——
       蹦床(221.6cm 圆) 与凳子斜 45° 摆：中心距 4.950ft、半径和 4.373ft（物理不接触），
       方盒角却判 obbOverlap=true → 界面凭空给两件都描红「重叠」。 */
    {
      const ciTramp = CATALOG.find((c) => c.kind === 'trampoline' && c.w === c.d);
      const ciStool = CATALOG.find((c) => c.kind === 'stool');
      const ciA = { uid: -1, ref: ciTramp.id, x: 0, y: 0, rot: 0 };
      const ciB = { uid: -2, ref: ciStool.id, x: 3.5, y: 3.5, rot: 0 };
      const ciDist = Math.hypot(3.5, 3.5);
      const ciSumR = (ciTramp.w + ciStool.w) / 2 / 30.48;
      const ciFree = obbOverlap(ciA, ciTramp, ciB, ciStool);
      // 对照组：真重叠必须报 true，否则这条断言什么都不证明
      const ciTouch = obbOverlap(ciA, ciTramp, { uid: -3, ref: ciStool.id, x: 1, y: 1, rot: 0 }, ciStool);
      T(
        'catalog-round-collision',
        ciFree === false && ciTouch === true,
        '圆蹦床+凳 斜45°: 中心距 ' +
          ciDist.toFixed(3) +
          'ft > 半径和 ' +
          ciSumR.toFixed(3) +
          'ft → obbOverlap ' +
          ciFree +
          '（对照真重叠 ' +
          ciTouch +
          '）'
      );
      const ciLegend = furnShape(ciA, ciTramp);
      T(
        'catalog-legend-round',
        !!ciLegend.querySelector('circle'),
        '蹦床 2D 图例: ' + (ciLegend.querySelector('circle') ? '圆形' : '仍是方框（与实物不符）')
      );
      // 同品类必须同图例：铁架床条目（架 + 床垫）原先落到通用矩形
      const ciBed = CATALOG.find((c) => c.kind === 'bed');
      const ciMetal = CATALOG.find((c) => c.kind === 'bedMetal');
      const nOf = (sp) => furnShape({ uid: -4, ref: sp.id, x: 0, y: 0, rot: 0 }, sp).querySelectorAll('*').length;
      const ciGeneric = nOf(Object.assign({}, CATALOG[0], { kind: '__no_such_kind__' }));
      const nBed = nOf(ciBed),
        nMetal = nOf(ciMetal);
      T(
        'catalog-legend-bedmetal',
        nMetal >= ciGeneric + 2 && nMetal >= nBed - 2,
        'bed ' + nBed + ' 个图元 / bedMetal ' + nMetal + ' 个 / 通用回退 ' + ciGeneric
      );
    }

    /* 价格口径（AGENTS §5.4.1）：caVar = 加拿大有价，但那是同型号的另一个面料/配置。
       目录里 9 条带 caVar，而代码里没有任何一处读它 → 界面把「另一个配置的价」
       当成这件商品的加拿大实价显示（既无 ≈ 也无提示）。 */
    {
      const ciVar = CATALOG.filter((c) => c.caVar && c.priceCA != null && c.price != null);
      const ciPlain = CATALOG.find((c) => !c.caVar && c.priceCA != null && c.price != null);
      const ciFlagged = ciVar.filter((c) => priceOf(c, 'cad').variant === true).length;
      const ciMarked = ciVar.filter((c) => /\*/.test(fmtPrice(c, 'cad'))).length;
      const ciPlainOk = ciPlain && !priceOf(ciPlain, 'cad').variant && !/\*/.test(fmtPrice(ciPlain, 'cad'));
      T(
        'catalog-price-variant-flag',
        ciVar.length > 0 && ciFlagged === ciVar.length && ciMarked === ciVar.length && ciPlainOk,
        'caVar ' +
          ciVar.length +
          ' 条：标出配置差异 ' +
          ciFlagged +
          ' / 界面带标记 ' +
          ciMarked +
          '（对照普通条目 ' +
          (ciPlain ? ciPlain.id : '-') +
          ' 不该带标记 ' +
          (ciPlainOk ? 'OK' : 'FAIL') +
          '）'
      );
      // 采购清单里也要看得见（合计仍然算这个价，只是要说明它对应另一个配置）
      const ciKeep = state.items.slice();
      const ciSelKeep = selected;
      const ciCurKeep = state.cur;
      state.cur = 'cad'; // * 号只在加元视图出现（美元视图用的是美国实价）
      state.items = [{ uid: 99001, ref: ciVar[0].id, x: 1, y: 1, rot: 0 }];
      updateTotals();
      const ciTxt = document.querySelector('#totals').textContent + ' ' + document.querySelector('#totals').title; // facelift F4：芯片只留件数 + 合计，说明在悬停提示里
      state.items = ciKeep;
      selected = ciSelKeep;
      state.cur = ciCurKeep;
      updateTotals();
      T('catalog-price-variant-totals', /另一配置/.test(ciTxt), '清单文案: ' + ciTxt.replace(/\s+/g, ' ').slice(0, 96));
    }

    /* ===== 15. 目录侧栏的用户状态（bug 猎 轮㉑）
       目录是「挑家具」的主界面：用户在这里展开分类、搜索、造自定义件。
       三条怀疑：①切币种 / 清空搜索会不会把用户展开的分类全折叠；
       ②造出来的自定义件在目录里看不看得见；③输入校验用的是不是阻塞弹窗（§5.1 红线）。 */
    {
      const catList = document.querySelector('#catList');
      const catGroups = () => [...catList.querySelectorAll('.catGroup')];
      const catOpenNames = () =>
        catGroups()
          .filter((g) => g.classList.contains('open'))
          .map((g) => g.querySelector('h3').textContent.replace('▾', '').trim());
      const catToggle = (i) => catGroups()[i].querySelector('h3').click();

      buildCatalog('');
      await wait(150);
      catToggle(2);
      catToggle(4);
      await wait(80);
      const csUserOpen = catOpenNames();
      document.querySelector('#curCAD').click();
      await wait(150);
      const csAfterCur = catOpenNames();
      document.querySelector('#curUSD').click();
      await wait(150);
      const csAfterBack = catOpenNames();
      T(
        'cat-open-state-survives-currency',
        csUserOpen.length >= 3 &&
          csAfterCur.length === csUserOpen.length &&
          csUserOpen.every((n) => csAfterCur.includes(n)) &&
          csAfterBack.length === csUserOpen.length,
        '用户展开 ' +
          csUserOpen.length +
          ' 组 → 切加元后展开 ' +
          csAfterCur.length +
          ' 组（' +
          csAfterCur.join(' / ') +
          '）→ 切回 ' +
          csAfterBack.length +
          ' 组'
      );

      /* 搜索期间全展开是对的；清空以后必须回到用户自己设的状态 */
      const csSearch = document.querySelector('#catSearch');
      csSearch.value = '床';
      csSearch.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(150);
      const csWhileSearch = catOpenNames().length;
      csSearch.value = '';
      csSearch.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(150);
      const csAfterSearch = catOpenNames();
      T(
        'cat-open-state-survives-search',
        csWhileSearch > csUserOpen.length && csUserOpen.every((n) => csAfterSearch.includes(n)),
        '搜索「床」时展开 ' +
          csWhileSearch +
          ' 组（全展开）→ 清空后 ' +
          csAfterSearch.length +
          ' 组（' +
          csAfterSearch.join(' / ') +
          '）；用户设的是 ' +
          csUserOpen.join(' / ')
      );

      /* 用户主动收起的那一组，重建后不许被重新打开（记的必须是状态，不是「打开过的集合」） */
      catToggle(0);
      await wait(80);
      const csFirstClosed = !catGroups()[0].classList.contains('open');
      document.querySelector('#curCAD').click();
      await wait(150);
      const csFirstStillClosed = !catGroups()[0].classList.contains('open');
      document.querySelector('#curUSD').click();
      await wait(150);
      T(
        'cat-user-collapse-stays-collapsed',
        csFirstClosed && csFirstStillClosed,
        '收起第一组 ' + (csFirstClosed ? 'OK' : 'FAIL') + ' → 切币种后仍收起 ' + (csFirstStillClosed ? 'OK' : 'FAIL')
      );

      /* 自定义家具：宽/深留空点「添加」——不许用阻塞弹窗（headless 一旦覆盖这条路径，
         整套 bench 会永久挂死在 0% CPU，§5.1 的经典症状），且必须有非阻塞的可见反馈 */
      const csItemsKeep = state.items.slice();
      const csCatKeep = state.customCat.slice();
      const csSelKeep = selected;
      const csAlerts = [];
      const csAlertOld = window.alert;
      window.alert = (m) => {
        csAlerts.push(String(m));
      };
      document.querySelector('#cfName').value = 'bench 自定义件';
      document.querySelector('#cfW').value = '';
      document.querySelector('#cfD').value = '';
      document.querySelector('#cfAdd').click();
      await wait(150);
      const csToast = document.querySelector('#toast');
      const csToastBox = csToast ? csToast.getBoundingClientRect() : null;
      const csToastOp = csToast ? +getComputedStyle(csToast).opacity : 0;
      T(
        'cat-custom-add-no-blocking-dialog',
        csAlerts.length === 0 &&
          !!csToast &&
          csToast.textContent.length > 0 &&
          csToastOp > 0.5 &&
          !!csToastBox &&
          csToastBox.width > 60 &&
          csToastBox.height >= 14,
        '阻塞弹窗 ' +
          csAlerts.length +
          ' 次 · 提示「' +
          (csToast ? csToast.textContent : '（没有提示）') +
          '」' +
          (csToastBox
            ? ' ' + Math.round(csToastBox.width) + '×' + Math.round(csToastBox.height) + 'px opacity ' + csToastOp
            : '')
      );

      /* 填对了再点一次：它必须真的能在目录里看见（几何 + 遮挡两层探针，§8.4） */
      const csBefore = state.customCat.length;
      document.querySelector('#cfName').value = 'bench 自定义件';
      document.querySelector('#cfW').value = '80';
      document.querySelector('#cfD').value = '60';
      document.querySelector('#cfH').value = '70';
      document.querySelector('#cfColor').value = '#c0392b';
      document.querySelector('#cfImg').value = 'no-such-image-xyz.png';
      document.querySelector('#cfAdd').click();
      await wait(1400);
      const csAdded = state.customCat.length - csBefore;
      const csNewId = state.customCat[state.customCat.length - 1].id;
      const csPh = catList.querySelector('.ph[data-thumb="' + csNewId + '"]');
      const csCard = csPh && csPh.closest('.catCard');
      const csGrid = csCard ? csCard.parentElement : null;
      const csRect = csCard ? csCard.getBoundingClientRect() : null;
      const csHit =
        csRect && csRect.width > 0
          ? document.elementFromPoint(csRect.left + csRect.width / 2, csRect.top + csRect.height / 2)
          : null;
      T(
        'cat-custom-add-visible',
        csAdded === 1 &&
          !!csCard &&
          !!csRect &&
          csRect.width >= 8 &&
          csRect.height >= 8 &&
          !!csHit &&
          (csHit === csCard || csCard.contains(csHit)),
        '新增 ' +
          csAdded +
          ' 条 · 卡片 ' +
          (csRect ? Math.round(csRect.width) + '×' + Math.round(csRect.height) : '不存在') +
          ' · 中心命中 ' +
          (csHit ? csHit.className || csHit.tagName : '-') +
          ' · 网格 display ' +
          (csGrid ? getComputedStyle(csGrid).display : '-')
      );

      /* 图片填了但打不开：卡片不许变成一块空白（用户选的颜色必须还在底下兜着）。
         刚展开的分组里 IntersectionObserver 在 headless 下不一定触发，
         所以直接调应用自己的 queueThumb（同一条代码路径，不是重写一份）。 */
      if (csPh) queueThumb(csPh, state.customCat[state.customCat.length - 1]);
      await wait(400);
      const csPhCs = csPh ? getComputedStyle(csPh) : null;
      T(
        'cat-custom-broken-img-keeps-color',
        !!csPhCs && csPhCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && /192, 57, 43/.test(csPhCs.backgroundColor),
        csPhCs
          ? '背景色 ' +
              csPhCs.backgroundColor +
              '（用户选的是 #c0392b）· 背景图 ' +
              String(csPhCs.backgroundImage).slice(0, 24)
          : '无卡片'
      );

      /* 收尾：自定义目录、家具、选中、alert 全部恢复（探针不许漏给后面的断言） */
      state.customCat = csCatKeep;
      state.items = csItemsKeep;
      selected = csSelKeep;
      window.alert = csAlertOld;
      buildCatalog('');
      drawFurniture();
      await wait(150);
    }

    /* ===== 双击 = 进室内视角（2D 和俯瞰都要支持）
       S10：目标点从 floorPts() 中心派生（plan-independent：generic/mine 两个户型同一套脚本） ===== */
    setView('2d');
    await wait(400);
    const svgEl2 = document.querySelector('#svg2d');
    const ctm = svgEl2.getScreenCTM();
    const toScreen = (fx, fz) => {
      const p = new DOMPoint(fx * S, fz * S).matrixTransform(ctm);
      return [p.x, p.y];
    };
    const [dx1, dy1] = toScreen(TP1[0], TP1[1]);
    svgEl2.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: dx1, clientY: dy1 }));
    await wait(1400);
    T(
      'dblclick-2d-enters-fp',
      state.view === 'fp' && three.camMode === 'fp',
      'view=' + state.view + ' cam=' + three.camMode
    );
    T(
      'dblclick-2d-lands-there',
      Math.hypot(three.cam.position.x - TP1[0], three.cam.position.z - TP1[1]) < 1.2,
      '站位 (' +
        three.cam.position.x.toFixed(1) +
        ', ' +
        three.cam.position.z.toFixed(1) +
        ') 目标 (' +
        TP1[0].toFixed(1) +
        ', ' +
        TP1[1].toFixed(1) +
        ')'
    );

    // 俯瞰视角双击地面
    setView('doll');
    await wait(900);
    setCamMode('doll');
    three.controls.target.set(TP2[0], 0, TP2[1]);
    three.cam.position.set(TP2[0], 16, TP2[1] + 0.01);
    three.cam.fov = 45;
    three.cam.updateProjectionMatrix();
    three.controls.update();
    await wait(300);
    const cv2 = document.querySelector('#c3d'),
      r2 = cv2.getBoundingClientRect();
    three.cam.updateMatrixWorld(true);
    const tp = new THREE.Vector3(TP2[0], 0, TP2[1]).project(three.cam);
    const sx2 = r2.left + (tp.x * 0.5 + 0.5) * r2.width,
      sy2 = r2.top + (-tp.y * 0.5 + 0.5) * r2.height;
    cv2.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: sx2, clientY: sy2 }));
    await wait(900);
    T(
      'dblclick-doll-enters-fp',
      state.view === 'fp' && three.camMode === 'fp',
      'view=' + state.view + ' cam=' + three.camMode
    );
    T(
      'dblclick-doll-lands-there',
      Math.hypot(three.cam.position.x - TP2[0], three.cam.position.z - TP2[1]) < 1.5,
      '站位 (' +
        three.cam.position.x.toFixed(1) +
        ', ' +
        three.cam.position.z.toFixed(1) +
        ') 目标 (' +
        TP2[0].toFixed(1) +
        ', ' +
        TP2[1].toFixed(1) +
        ')'
    );

    // 全局开关灯（室内视角，灯具此时才满强度）
    setCamMode('fp');
    await wait(400);
    const lsum = () => {
      let s = 0;
      three.furnGroup.traverse((o) => {
        if (o.isLight) s += o.intensity;
      });
      return s;
    };
    const esum = () => {
      let s = 0;
      three.furnGroup.traverse((o) => {
        if (o.isMesh && o.material && o.material.userData && o.material.userData.emisBase != null)
          s += o.material.emissiveIntensity;
      });
      return s;
    };
    setLights(true);
    await wait(200);
    const ion = lsum(),
      eon = esum();
    T('3d-lamp-toggle-visible', getComputedStyle(document.querySelector('#lampSeg')).display !== 'none');
    setLights(false);
    await wait(200);
    T('3d-lights-off-zero-intensity', lsum() === 0, 'on=' + ion.toFixed(1) + ' off=' + lsum());
    T('3d-lights-off-no-emissive', esum() === 0, 'on=' + eon.toFixed(1));
    setLights(true);
    await wait(200);
    T('3d-lights-on-restores', Math.abs(lsum() - ion) < 1e-6, ion.toFixed(1));
    // ===== S2：窗户 3D（款式 + 框色；断言对 mergeByMaterial 感知：数白框顶点总量，不数 mesh） =====
    const bw = DOC.windows.find((w) => !w.fullHeight && !w.steel);
    T('t3d-win-doc', !!bw && bw.style === 'fixed', bw && bw.id);
    const whiteVerts = () => {
      let n = 0;
      three.scene.traverse((o) => {
        if (o.isMesh && o.material && o.material.color && hexNum(o.material) === 0xf2f1ec)
          n += o.geometry.attributes.position.count;
      });
      return n;
    };
    const vFixed = whiteVerts();
    bw.style = 'casement';
    bw.frame = '#f2f1ec';
    bw.steel = false;
    buildStatic3D();
    await wait(100);
    const vCas = whiteVerts();
    T('t3d-win-casement-more-frame', vCas >= 150 && vCas > vFixed + 50, 'fixed=' + vFixed + ' casement=' + vCas);
    bw.style = 'awning';
    buildStatic3D();
    await wait(100);
    const vAwn = whiteVerts();
    T('t3d-win-awning-fewer-frame', vAwn > 0 && vAwn < vCas, 'awning=' + vAwn);
    bw.style = 'fixed';
    bw.frame = '#1c2528';
    buildStatic3D();
    await wait(100);
    T('t3d-win-restore-dark', whiteVerts() === 0, 'after=' + whiteVerts());

    // ===== S4a: 环境预设 + 昼夜持久化 =====
    T(
      's4-env-in-doc',
      DOC.env && typeof DOC.env.preset === 'string' && (DOC.env.mode === 'day' || DOC.env.mode === 'night'),
      JSON.stringify(DOC.env)
    );
    const s4t1 = panorama('suburban', false),
      s4t2 = panorama('suburban', false);
    T('s4-pano-cache', s4t1 === s4t2, 'cache');
    const s4t3 = panorama('seaview', true),
      s4t4 = panorama('seaview', true);
    T(
      's4-pano-distinct',
      s4t3 === s4t4 && s4t3 !== s4t1 && s4t1 !== panorama('seattle-city', false),
      '3 presets distinct'
    );
    T('s4-pano-size', s4t1.image.width === 3072 && s4t1.image.height === 1536, '3072x1536');
    // 确定性：清缓存重新生成，抽 3 个像素比对（同种子 → 同像素）
    const _g = s4t1.image.getContext('2d');
    const px = (x, y) => {
      const d = _g.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const p0 = [px(100, 100), px(1000, 500), px(1900, 900)];
    delete _skyCache['suburband'];
    const s4t5 = panorama('suburban', false);
    const _g5 = s4t5.image.getContext('2d');
    const px5 = (x, y) => {
      const d = _g5.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    T(
      's4-pano-deterministic',
      JSON.stringify([px5(100, 100), px5(1000, 500), px5(1900, 900)]) === JSON.stringify(p0),
      're-gen identical'
    );
    setDayNight(true);
    await wait(100);
    T(
      's4-dn-persist',
      DOC.env.mode === 'night' &&
        three.night === true &&
        JSON.parse(localStorage.getItem(DOC_KEY)).env.mode === 'night',
      JSON.stringify(DOC.env)
    );
    setDayNight(false);
    await wait(100);
    T(
      's4-dn-restore',
      DOC.env.mode === 'day' && three.night === false && JSON.parse(localStorage.getItem(DOC_KEY)).env.mode === 'day'
    );
    setPreset('suburban');
    await wait(100);
    T(
      's4-preset-persist',
      DOC.env.preset === 'suburban' &&
        three.preset === 'suburban' &&
        JSON.parse(localStorage.getItem(DOC_KEY)).env.preset === 'suburban' &&
        three.panorama === panorama('suburban', false),
      JSON.stringify(DOC.env)
    );
    T(
      's4-preset-btn',
      document.querySelector('#envSub').classList.contains('on') &&
        !document.querySelector('#envCity').classList.contains('on')
    );
    setPreset('seaview');
    await wait(100);
    T(
      's4-preset-sea',
      three.panorama === panorama('seaview', false) && document.querySelector('#envSea').classList.contains('on')
    );
    setPreset('seattle-city');
    setDayNight(false);
    await wait(100);
    T(
      's4-restore-default',
      DOC.env.preset === 'seattle-city' &&
        DOC.env.mode === 'day' &&
        !three.night &&
        JSON.parse(localStorage.getItem(DOC_KEY)).env.preset === 'seattle-city'
    );

    // ===== S4b: 10 个环境预设（5 景观 × 昼夜）。§5.4.8 的三条规则全部可测化 =====
    {
      const PS4 = ['seattle-city', 'suburban', 'seaview', 'forest', 'courtyard'];
      const key4 = (p, n) => p + (n ? 'n' : 'd');
      const lum4 = (g, x, y) => {
        const d = g.getImageData(x, y, 1, 1).data;
        return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
      };
      const stat4 = (tex) => {
        const cv = tex.image,
          g = cv.getContext('2d'),
          W = cv.width,
          H = cv.height;
        let s = 0,
          mx = 0,
          c = 0;
        for (let y = Math.round(H * 0.35); y < Math.round(H * 0.6); y++)
          for (let x = 0; x < W; x += 2) {
            const l = lum4(g, x, y);
            s += l;
            c++;
            if (l > mx) mx = l;
          }
        let dark = 0;
        for (let x = 0; x < W; x += 8) {
          let m = 0;
          for (let y = Math.round(H * 0.42); y < Math.round(H * 0.62); y++) {
            const l = lum4(g, x, y);
            if (l > m) m = l;
          }
          if (m < 18) dark++;
        }
        return { mean: s / c, max: mx, dark };
      };
      const all4 = {};
      let size4 = true;
      for (const p of PS4)
        for (const n of [false, true]) {
          const t = panorama(p, n);
          all4[key4(p, n)] = t;
          if (t.image.width !== 3072 || t.image.height !== 1536) size4 = false;
        }
      T('s4b-presets-10', Object.keys(all4).length === 10 && size4, '5 景观 × 昼夜 = 10 张 3072×1536');
      // 规则 1「地平线高度是物理量」：等距柱状贴图里眼睛的高度 = 正中（以前 0.54 = 眼睛以下 7°，一层看出去像悬空）
      const hz4 = PS4.map((p) => {
        const m = PANORAMA_GEN[p].toString().match(/HZ\s*=\s*Math\.round\(H\s*\*\s*([\d.]+)\)/);
        return m ? parseFloat(m[1]) : null;
      });
      T(
        's4b-horizon-consistent',
        hz4.every((v) => v === 0.5),
        'HZ 系数 ' + hz4.join('/')
      );
      // 规则 2「任何窗向都要能看见」：FP 平视眼高 5.35ft → 窗口显示大约 y 35%–60%
      const st4 = {};
      for (const k in all4) st4[k] = stat4(all4[k]);
      const weak4 = Object.keys(st4).filter((k) => st4[k].mean < 25 || st4[k].max < 150);
      T(
        's4b-window-band-readable',
        weak4.length === 0,
        'mean/max ' +
          Object.keys(st4)
            .map((k) => k + '=' + st4[k].mean.toFixed(0) + '/' + st4[k].max.toFixed(0))
            .join(' ')
      );
      // 规则 3「夜景必须有全宽辉光带」：新增两个预设要求 0 暗列。
      // 历史预设 seattle-city 夜有 5 个暗列——它的种子已钉死（改它=改基线），只报不 gate。
      const newK4 = ['forestn', 'courtyardn'];
      const oldK4 = ['seattle-cityn', 'suburbann', 'seaviewn'];
      T(
        's4b-night-glow-full-width',
        newK4.every((k) => st4[k].dark === 0),
        '新增暗列 ' +
          newK4.map((k) => k + '=' + st4[k].dark).join(' ') +
          ' · 历史 ' +
          oldK4.map((k) => k + '=' + st4[k].dark).join(' ')
      );
      let dup4 = 0;
      const kk4 = Object.keys(all4);
      for (let i = 0; i < kk4.length; i++)
        for (let j = i + 1; j < kk4.length; j++) if (all4[kk4[i]] === all4[kk4[j]]) dup4++;
      T('s4b-pano-10-distinct', dup4 === 0, '重复对 ' + dup4);
      const px4 = (tex, x, y) => {
        const d = tex.image.getContext('2d').getImageData(x, y, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      const probe4 = (tex) => JSON.stringify([px4(tex, 220, 120), px4(tex, 1024, 560), px4(tex, 1800, 940)]);
      let det4 = true;
      for (const [p, mode] of [
        ['forest', false],
        ['courtyard', true],
      ]) {
        const a = probe4(all4[key4(p, mode)]);
        delete _skyCache[key4(p, mode)];
        if (probe4(panorama(p, mode)) !== a) det4 = false;
      }
      T('s4b-pano-deterministic', det4, '清缓存重生成逐像素相同（forest 昼 / courtyard 夜）');
      /* 远景的内容（实拍对照）：每条都量贴图像素，按方位逐列看 */
      {
        const col = (tex, x, e0, e1, ok) => {
          const cv = tex.image,
            H = cv.height,
            y0 = Math.round(H * (0.5 - e1 / 180)),
            n = Math.round((H * (e1 - e0)) / 180);
          const d = cv.getContext('2d').getImageData(x, y0, 1, n).data;
          for (let i = 0; i < n; i++) if (ok(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])) return true;
          return false;
        };
        const share = (tex, e0, e1, ok) => {
          const W = tex.image.width;
          let k = 0,
            n = 0;
          for (let x = 4; x < W; x += 16) {
            n++;
            if (col(tex, x, e0, e1, ok)) k++;
          }
          return k / n;
        };
        const leaf = (r, g, b) => g > r + 6 && g > b + 14,
          brick = (r, g, b) => r > b + 24 && r > g + 14 && r > 80,
          blue = (r, g, b) => b > r + 40 && b > 170,
          neon = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) > 26 && !leaf(r, g, b) && b > g + 4 && r > g + 4; // 紫 / 品红杂色
        const tr = ['suburban', 'forest', 'courtyard'].map((p) => share(all4[key4(p, false)], 1.5, 12, leaf));
        T(
          'b4-pano-trees-above-eye',
          tr.every((v) => v > 0.75),
          '眼睛以上 1.5–12° 有树的方位（郊区 / 山林 / 庭院）' + tr.map((v) => (v * 100).toFixed(0) + '%').join(' ')
        );
        const cd = all4[key4('seattle-city', false)],
          bk = share(cd, 1, 12, brick),
          sk = share(cd, 14, 40, blue),
          gr = share(cd, -14, -1, leaf),
          ne = share(cd, -30, 25, neon);
        T(
          'b4-pano-city-materials',
          bk > 0.15 && bk < 0.8 && sk > 0.6 && gr > 0.3 && ne < 0.02,
          '有砖墙的方位 ' +
            bk.toFixed(2) +
            ' · 有蓝天 ' +
            sk.toFixed(2) +
            ' · 街上有树 ' +
            gr.toFixed(2) +
            ' · 紫红杂色 ' +
            ne.toFixed(2)
        );
        /* 多层的户型贴着地面看：城市换成矮眼高的那张；来回切不把每一张都留在内存里 */
        const lv0 = DOC.levels;
        const hi = panorama('seattle-city', false);
        DOC.levels = [{ id: 'L1' }, { id: 'L2' }];
        const lo = panorama('seattle-city', false);
        DOC.levels = lv0;
        const road = (t) => {
          const d = t.image.getContext('2d').getImageData(0, 768, 1, 400).data;
          let y = 399;
          while (y > 0 && !leaf(d[y * 4], d[y * 4 + 1], d[y * 4 + 2])) y--;
          while (y > 0 && leaf(d[y * 4], d[y * 4 + 1], d[y * 4 + 2])) y--;
          return (y * 180) / 1536;
        };
        T(
          'b4-pano-city-ground-by-storeys',
          lo !== hi && road(lo) < road(hi) * 0.6 && panorama('seattle-city', false) === hi,
          '草地起点在眼睛以下：公寓 ' + road(hi).toFixed(1) + '° · 多层独栋 ' + road(lo).toFixed(1) + '°'
        );
      }
      /* ===== 住在几楼（DOC.env.floor）：窗外按那一层的真实眼高投影；不填 = 原来的画面 ===== */
      {
        const E = (id) => document.querySelector(id);
        const try0 = async (nm, fn) => {
          try {
            await fn(nm);
          } catch (e) {
            T(nm, false, 'EXC ' + e.message + ' @ ' + (e.stack || '').split('\n')[1]);
          }
        };
        const pano = (p, night, f) => {
          const e0 = DOC.env;
          DOC.env = f ? { ...e0, floor: f } : (({ floor: _f, ...r }) => r)(e0);
          const t = panorama(p, night);
          DOC.env = e0;
          return t;
        };
        const strip = (t, x, e0, e1) => {
          const H = t.image.height,
            y0 = Math.round(H * (0.5 - e1 / 180));
          return t.image.getContext('2d').getImageData(x, y0, 1, Math.max(1, Math.round((H * (e1 - e0)) / 180))).data;
        };
        /* 人行道的内沿离房子 82 ft（正方形环，颜色 #c9c7c0）：从最底下往上找第一个是它的像素，用俯角反算距离；取中位数（有的方位被树挡着） */
        const walk = (t, h) => {
          const W = t.image.width,
            H = t.image.height,
            out = [];
          for (let x = 7; x < W; x += 31) {
            const d = t.image.getContext('2d').getImageData(x, H / 2, 1, H / 2).data;
            let y = H / 2 - 1;
            const is = (q) =>
              Math.abs(d[q * 4] - 201) < 9 && Math.abs(d[q * 4 + 1] - 199) < 9 && Math.abs(d[q * 4 + 2] - 192) < 9;
            while (y > 0 && !(is(y) && is(y - 1))) y--;
            const az = (x / W - 0.5) * 2 * Math.PI,
              m = Math.max(Math.abs(Math.cos(az)), Math.abs(Math.sin(az)));
            if (y > 0) out.push((h / Math.tan((y / H) * Math.PI)) * m);
          }
          return out.sort((p, q) => p - q)[out.length >> 1] || 0;
        };
        await try0('env-floor-true-eye-height', async (nm) => {
          const r = [4, 12, 25, 40].map((f) => [f, walk(pano('seattle-city', false, f), 5.5 + (f - 1) * 11)]);
          T(
            nm,
            r.every((q) => Math.abs(q[1] - 82) < 6),
            '人行道内沿（真值 82 ft）按俯角反算：' + r.map((q) => q[0] + ' 楼 ' + q[1].toFixed(1)).join(' · ')
          );
        });
        await try0('env-floor-high-sees-roofs-and-skyline', async (nm) => {
          /* 天际线以上 6–14° 是不是空的（蓝天）；以下 4–20° 有多少道明暗分界（一栋栋楼顶、街道） */
          const look = (t) => {
            const W = t.image.width;
            let sky = 0,
              n = 0,
              edges = 0;
            for (let x = 5; x < W; x += 24) {
              n++;
              const a = strip(t, x, 6, 14);
              let b = 0;
              for (let i = 0; i < a.length; i += 4) if (a[i + 2] > a[i] + 25 && a[i + 2] > 150) b++;
              if (b > (a.length / 4) * 0.95) sky++;
              const g = strip(t, x, -20, -4);
              for (let i = 4; i < g.length; i += 4)
                if (Math.abs(g[i] - g[i - 4]) + Math.abs(g[i + 1] - g[i - 3]) + Math.abs(g[i + 2] - g[i - 2]) > 60)
                  edges++;
            }
            return { sky: sky / n, edges: edges / n };
          };
          const lo = look(pano('seattle-city', false, 1)),
            hi = look(pano('seattle-city', false, 35));
          T(
            nm,
            lo.sky < 0.7 && hi.sky > 0.9 && hi.edges > 6 && hi.edges > lo.edges * 2.5,
            '1 楼：6–14° 是空的 ' +
              lo.sky.toFixed(2) +
              '、眼睛以下明暗分界 ' +
              lo.edges.toFixed(1) +
              ' 道 · 35 楼：' +
              hi.sky.toFixed(2) +
              ' / ' +
              hi.edges.toFixed(1)
          );
        });
        await try0('env-floor-keys-and-default', async (nm) => {
          const lv0 = DOC.levels,
            e0 = DOC.env;
          const k = (f, lv) => {
            DOC.levels = lv ? [{ id: 'L1' }, { id: 'L2' }] : undefined;
            DOC.env = f === undefined ? { preset: 'seattle-city', mode: 'day' } : { ...e0, floor: f };
            return ['seattle-city', 'suburban', 'seaview', 'forest', 'courtyard']
              .map((p) => panoramaKey(p, false))
              .join();
          };
          const a = k(undefined, false),
            b = k(undefined, true),
            c = k(9, true),
            bad = [0, 61, 2.5, '7', null].map((v) => k(v, false));
          DOC.levels = lv0;
          DOC.env = e0;
          T(
            nm,
            a === 'seattle-cityd,suburband,seaviewd,forestd,courtyardd' &&
              b === 'seattle-citydL,suburband,seaviewd,forestd,courtyardd' &&
              c.split(',').every((q) => /dF9$/.test(q)) &&
              bad.every((q) => q === a),
            a + ' ｜ 多层 ' + b.split(',')[0] + ' ｜ 9 楼 ' + c.split(',')[0]
          );
        });
        await try0('env-floor-all-presets-all-heights', async (nm) => {
          const out = [],
            px = (t) => {
              const g = t.image.getContext('2d'),
                o = [];
              for (let x = 60; x < t.image.width; x += 240)
                for (const y of [800, 850, 950]) o.push([...g.getImageData(x, y, 1, 1).data].join());
              return o;
            };
          for (const p of ['seattle-city', 'suburban', 'seaview', 'forest', 'courtyard'])
            for (const [n, f] of [
              [false, 20],
              [true, 20],
            ]) {
              const t = pano(p, n, f),
                a = px(t),
                s = stat4(t),
                key = p + (n ? 'n' : 'd') + 'F' + f;
              delete _skyCache[key];
              const same = px(pano(p, n, f)).join('/') === a.join('/'),
                auto = px(pano(p, n, 0)),
                diff = auto.filter((q, i) => q !== a[i]).length / a.length;
              out.push([
                key,
                Math.round(s.mean),
                Math.round(s.max),
                '与自动不同 ' + diff.toFixed(2),
                same && diff > 0.4 && s.mean >= 22 && s.max >= 150,
              ]);
              for (const q in _skyCache) if (/F\d/.test(q)) delete _skyCache[q];
            }
          T(nm, out.length === 10 && out.every((o) => o[4]), out.map((o) => o.slice(0, 4).join(' ')).join(' · '));
        });
        await try0('env-floor-ui-undo-persist', async (nm) => {
          const d0 = JSON.stringify(DOC),
            cm = three.camMode;
          setCamMode('fp');
          setPreset('seattle-city');
          setEnvFloor(null);
          undoRing.length = 0;
          const type = (v) => {
            const e = E('#envFloor');
            e.value = String(v);
            e.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const cur = () => [
            DOC.env.floor || 0,
            E('#envFloor').value,
            three.panorama === panorama('seattle-city', false),
          ];
          const base = three.panorama;
          type(25);
          const a = cur(),
            bg = three.scene.background === three.panorama && three.panorama !== base,
            ls = JSON.parse(localStorage.getItem(DOC_KEY)).env.floor,
            u1 = undoRing.length;
          setDayNight(true); // 昼夜不进撤销环：撤销几楼时它留着
          undoStep();
          const b = [
            DOC.env.floor,
            E('#envFloor').value,
            DOC.env.mode,
            three.night,
            /^seattle-cityn$/.test(panoramaKey('seattle-city', true)),
            three.panorama === panorama('seattle-city', true),
          ];
          redoStep();
          const c = [DOC.env.floor, DOC.env.mode];
          setDayNight(false);
          E('#envFloorUp').click();
          const up = DOC.env.floor;
          E('#envFloorDn').click();
          E('#envFloorDn').click();
          const dn = DOC.env.floor;
          type(99);
          const rej = [DOC.env.floor, E('#envFloor').value];
          E('#envFloorAuto').click();
          const au = [DOC.env.floor, E('#envFloor').value, E('#envFloorAuto').classList.contains('on')];
          undoRing.length = 0;
          redoRing.length = 0;
          const m0 = mirrorCtxSig();
          setEnvFloor(8);
          const m1 = mirrorCtxSig(),
            r = importDocFromJSON(exportDocJSON());
          setEnvFloor(null);
          setCamMode(cm);
          T(
            nm,
            a.join() === '25,25,true' &&
              bg &&
              ls === 25 &&
              u1 === 1 &&
              b.join() === ',,night,true,true,true' &&
              c.join() === '25,night' &&
              up === 26 &&
              dn === 24 &&
              rej.join() === '24,24' &&
              au.join() === ',,true' &&
              m0 !== m1 &&
              r.doc.env.floor === 8 &&
              !r.errs.length &&
              JSON.stringify(DOC) === d0,
            JSON.stringify({
              a,
              bg,
              ls,
              u1,
              b,
              c,
              up,
              dn,
              rej,
              au,
              mir: m0 !== m1,
              exp: r.doc && r.doc.env,
              back: JSON.stringify(DOC) === d0,
            })
          );
        });
        await try0('env-floor-frozen-while-photo', async (nm) => {
          const ph = three.photo,
            pn = three.panorama;
          three.photo = ph || { bench: 1 };
          const ok = setEnvFloor(30),
            f = DOC.env.floor;
          three.photo = ph;
          T(nm, ok === false && f === undefined && three.panorama === pn, '返回 ' + ok + ' · floor ' + f);
        });
      }
      /* 木地板（实拍对照）：不偏橙、缝细而柔、色差不成规律、贴图四边接得上；2D 底纹 / 清单色块（tint）与贴图同一个颜色，出图页的淡色不变 */
      {
        const rd = {};
        for (const id of ['oakNatural', 'oakLight', 'walnut', 'greyWash', 'lvpGrey', 'oakHerring', 'oakChevron']) {
          const tx = floorTexture(id),
            cv = tx.map.image,
            W = cv.width,
            H = cv.height,
            d = cv.getContext('2d').getImageData(0, 0, W, H).data,
            L = (i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          const m = [0, 0, 0];
          for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
          const n = d.length / 4,
            mean = m.map((v) => v / n),
            ls = [];
          for (let i = 0; i < d.length; i += 4 * 7) ls.push(L(i));
          ls.sort((x, y) => x - y);
          let edge = 0,
            inner = 0;
          for (let y = 0; y < H; y++) {
            edge += Math.abs(L((y * W + W - 1) * 4) - L(y * W * 4)) / H;
            for (const x of [W >> 2, W >> 1, (W * 3) >> 2])
              inner += Math.abs(L((y * W + x) * 4) - L((y * W + x + 1) * 4)) / H / 3;
          }
          const tint = [1, 3, 5].map((i) => parseInt(floorPreset(id).tint.slice(i, i + 2), 16));
          rd[id] = {
            warm: mean[0] - mean[2],
            seam: ls[Math.floor(ls.length * 0.004)] / ls[ls.length >> 1],
            rep: (tx.size[0] * tx.size[1]) / (floorTileSize(floorPreset(id))[0] * floorTileSize(floorPreset(id))[1]),
            edge,
            inner,
            off: Math.max(...tint.map((v, i) => Math.abs(v - mean[i]))),
          };
        }
        const V = Object.values(rd),
          say = (k, q) =>
            Object.keys(rd)
              .map((i) => i + ' ' + rd[i][k].toFixed(q))
              .join(' · ');
        T(
          'b4-wood-not-orange',
          rd.oakNatural.warm <= 66 && rd.walnut.warm <= 50 && rd.greyWash.warm > 4 && V.every((v) => v.off <= 9),
          '红 − 蓝 ' + say('warm', 0) + ' ｜ 贴图平均色与 tint 差 ' + say('off', 0)
        );
        T(
          'b4-wood-seams-soft',
          V.every((v) => v.seam >= 0.62),
          '最暗的 0.4% ÷ 中位 ' + say('seam', 2)
        );
        T(
          'b4-wood-no-short-repeat',
          V.every((v) => v.rep >= 2) && rd.oakHerring.edge < rd.oakHerring.inner * 2.5 + 2,
          '贴图 ÷ 铺法最小周期 ' +
            say('rep', 0) +
            ' ｜ 人字拼左右边差 ' +
            rd.oakHerring.edge.toFixed(1) +
            '（中间相邻列 ' +
            rd.oakHerring.inner.toFixed(1) +
            '）'
        );
        T(
          'b4-wood-paper-unchanged',
          ['oakNatural', 'walnut', 'greyWash', 'oakHerring']
            .map((i) => paperFloorPreset(floorPreset(i)).tint)
            .join() === '#d5d0cb,#b8b4b1,#d1d0cf,#d5d0cb',
          ['oakNatural', 'walnut', 'greyWash'].map((i) => paperFloorPreset(floorPreset(i)).tint).join(' ')
        );
      }
      T(
        's4b-env-tint-rows',
        PS4.every((p) => ENV_TINT[p] && ENV_TINT[p].day && ENV_TINT[p].night),
        PS4.map((p) => (ENV_TINT[p] ? '✓' : '✗')).join('')
      );
      document.querySelector('#envForest').click();
      await wait(120);
      T(
        's4b-btn-forest',
        three.preset === 'forest' &&
          three.panorama === panorama('forest', false) &&
          DOC.env.preset === 'forest' &&
          document.querySelector('#envForest').classList.contains('on'),
        three.preset
      );
      document.querySelector('#envPark').click();
      await wait(120);
      T(
        's4b-btn-park-persist',
        three.preset === 'courtyard' &&
          JSON.parse(localStorage.getItem(DOC_KEY)).env.preset === 'courtyard' &&
          document.querySelector('#envPark').classList.contains('on'),
        three.preset
      );
      T(
        'b4-pano-cache-bounded',
        Object.keys(_skyCache).length <= 2 && _skyCache[panoramaKey('courtyard', false)] === three.panorama,
        '切过之后留着 ' + Object.keys(_skyCache).join(' ') + '（现在这张 + 上一张）'
      );
      // 顶栏多了两个按钮：工具条必须仍是单行（AGENTS §5.2「工具条高度变化 → 画布跳动」）
      {
        const bar = document.querySelector('#topbar');
        const seg = document.querySelector('#envSeg');
        T(
          's4b-topbar-single-row',
          bar.scrollHeight <= bar.clientHeight + 1 && seg.scrollWidth <= seg.clientWidth + 1,
          'topbar ' +
            bar.scrollWidth +
            '/' +
            bar.clientWidth +
            '×' +
            bar.scrollHeight +
            '/' +
            bar.clientHeight +
            ' · envSeg ' +
            seg.scrollWidth +
            '/' +
            seg.clientWidth
        );
      }
      setPreset('seattle-city');
      setDayNight(false);
      await wait(100);
    }
    // ===== S6：3D 洁具（每件一个 Group；rot 绕占地中心）=====
    {
      const f0 = DOC.fixtures[0];
      const cx0 = (f0.x1 + f0.x2) / 2,
        cz0 = (f0.y1 + f0.y2) / 2;
      let g0 = null;
      three.staticGroup.children.forEach((o) => {
        if (o.isGroup && Math.abs(o.position.x - cx0) < 0.01 && Math.abs(o.position.z - cz0) < 0.01) g0 = o;
      });
      T('s6-fx-3d-builtin-flat', !g0, g0 ? 'unexpected group n=' + g0.children.length : 'flat (no group) as expected');
      DOC.fixtures.push({ id: 'f98', t: 'toilet', x1: 30, y1: 20, x2: 32.3, y2: 21.3, rot: 30, src: 'user' });
      geoChanged();
      setView('2d');
      setView('3d');
      await wait(400);
      let g1 = null;
      three.staticGroup.children.forEach((o) => {
        if (o.isGroup && Math.abs(o.position.x - 31.15) < 0.01 && Math.abs(o.position.z - 20.65) < 0.01) g1 = o;
      });
      const expRot = (-30 * Math.PI) / 180;
      T(
        's6-fx-3d-rot',
        !!g1 && Math.abs(g1.rotation.y - expRot) < 1e-4,
        g1 ? 'rot=' + g1.rotation.y.toFixed(4) + ' expect=' + expRot.toFixed(4) : 'no group'
      );
      if (g1) {
        g1.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(g1);
        const cc = new THREE.Vector3();
        bb.getCenter(cc);
        T(
          's6-fx-3d-rot-center',
          Math.hypot(cc.x - 31.15, cc.z - 20.65) < 0.05,
          'center=' + cc.x.toFixed(2) + ',' + cc.z.toFixed(2)
        );
      } else T('s6-fx-3d-rot-center', false, 'no group');
      DOC.fixtures = DOC.fixtures.filter((f) => f.id !== 'f98');
      geoChanged();
      setView('2d');
      setView('3d');
      await wait(300);
    }
    // ===== 找 bug（B2）：旋转镜子的反射 probe 偏移方向必须随 rot 转，偏移点要落在镜体外 =====
    {
      DOC.fixtures.push({ id: 'f99', t: 'mirror', x1: 10, y1: 10, x2: 12, y2: 10.3, rot: 90, src: 'user' });
      geoChanged();
      setView('2d');
      setView('3d');
      await wait(400);
      const mm = three.mirrors && three.mirrors[mirrorsIdx(three.mirrors)];
      function mirrorsIdx(list) {
        return list.length - 1;
      } // f99 是最后 push 的
      let b2ok = false,
        b2info = 'no mirror mesh';
      if (mm) {
        mm.updateMatrixWorld(true);
        const n = mm.userData.mirrorN || [];
        const nOk = Math.abs(n[0] + 1) < 1e-6 && Math.abs(n[1]) < 1e-6 && Math.abs(n[2]) < 1e-6; // S 面旋转 90° → 指向 -x
        const wp = new THREE.Vector3();
        mm.getWorldPosition(wp);
        const pp = wp.clone().add(new THREE.Vector3(n[0] * 0.12, 0, n[2] * 0.12)); // installMirrorProbes 的偏移点
        const bb = new THREE.Box3().setFromObject(mm);
        const outside = pp.x < bb.min.x || pp.x > bb.max.x || pp.z < bb.min.z || pp.z > bb.max.z;
        b2ok = nOk && outside;
        b2info =
          'mirrorN=' +
          JSON.stringify(n.map((v) => +v.toFixed(3))) +
          ' p=' +
          [pp.x.toFixed(2), pp.z.toFixed(2)] +
          ' bbox=' +
          [bb.min.x.toFixed(2), bb.max.x.toFixed(2), bb.min.z.toFixed(2), bb.max.z.toFixed(2)];
      }
      T('hunt-b2-mirror-probe-n', b2ok, b2info);
      DOC.fixtures = DOC.fixtures.filter((f) => f.id !== 'f99');
      geoChanged();
      setView('2d');
      setView('3d');
      await wait(300);
    }
    // ===== S19b：通用件目录（电视 / 洗衣机 / 烘干机 / 冰箱 / 衣柜 = noPrice 按尺寸档位）+ 绿植 / 挂画 / 落地镜（IKEA 实物）=====
    {
      const S19B = [
        'tv-43',
        'tv-55',
        'tv-65',
        'tv-75',
        'tv-85',
        'washer-27',
        'dryer-27',
        'fridge-24',
        'fridge-28',
        'fridge-36',
        'wardrobe-100',
        'wardrobe-150',
        'wardrobe-200',
        'ficus-lyrata-12',
        'sansevieria-8',
        'pjaetteryd-forest',
        'blodflaeder-seine',
        'knapper',
      ];
      const sps = S19B.map((id) => CATALOG.find((c) => c.id === id));
      T(
        's19b-catalog',
        sps.every((s) => s && s.model && typeof MODELS[s.model] === 'function'),
        sps.filter(Boolean).length + '/' + S19B.length + ' 件在目录、都有专属模型'
      );
      const gen = sps.filter((s) => s && s.noPrice === true);
      T(
        's19b-generic-noprice',
        gen.length === 11 && gen.every((s) => s.price == null && s.priceCA == null && !priceOf(s, 'usd')),
        gen.length + ' 件通用件显式 noPrice（不计价，也不算「漏采价格」）'
      );
      T(
        's19b-ikea-priced',
        sps.filter((s) => s && !s.noPrice).every((s) => !!priceOf(s, 'usd')),
        '有具体型号的 7 件（IKEA 5 + LG 洗衣机 / 烘干机）都带美国标价'
      );
      {
        /* s30 新手走查：目录里的链接要指向商品 / 厂商页，不许是评测、问答、用户评论 */
        const bad = CATALOG.filter((c) =>
          /\/(reviews?|questions?)\/|-review(s)?(\/|$|\?)|tomsguide|rtings/i.test(c.url || '')
        );
        T(
          's30n-catalog-links-to-products',
          !bad.length,
          bad.length ? bad.map((c) => c.id + ' ' + c.url).join(' · ') : '0 条指向评测 / 问答'
        );
        const pick = (id) => {
          addItem(id);
          updateProps();
          return [document.querySelector('#pPrice').textContent, document.querySelector('#pUrl').textContent];
        };
        const n0 = state.items.length,
          tv = pick('tv-55'),
          wa = pick('washer-27');
        state.items.length = n0;
        selOnly(null);
        refresh();
        T(
          's30n-generic-says-reference',
          /通用尺寸，目录没价/.test(tv[0]) && /参考/.test(tv[1]) && /799\.99|800/.test(wa[0]) && /产品页/.test(wa[1]),
          '电视 ' + tv.join(' / ') + ' · 洗衣机 ' + wa.join(' / ')
        );
      }
      // 每件专属模型：填充 92–102%（逐顶点量）、重心归零、贴地、面数（通用回退只有 120 面）
      const s19bad = [],
        s19info = [];
      const fitOf = (sp) => {
        const g = furn3D({ uid: -190, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
        g.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(g, true);
        const sz = new THREE.Vector3(),
          ct = new THREE.Vector3();
        b.getSize(sz);
        b.getCenter(ct);
        let tri = 0,
          sum = 0;
        g.traverse((o) => {
          if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
          const a = o.geometry.attributes.position.array;
          tri += a.length / 9;
          for (let i = 0; i < a.length; i += 7) sum += a[i];
        });
        disposeOwned(g);
        return { f: [sz.x / cm2ft(sp.w), sz.z / cm2ft(sp.d), sz.y / cm2ft(sp.h)], ct, minY: b.min.y, tri, sum };
      };
      for (const sp of sps) {
        if (!sp) continue;
        const r = fitOf(sp),
          e = [];
        if (r.f.some((v) => v < 0.92 || v > 1.02)) e.push('填充率 ' + r.f.map((v) => (v * 100).toFixed(0)).join('/'));
        if (Math.abs(r.ct.x) > 0.03 || Math.abs(r.ct.z) > 0.03) e.push('重心偏');
        if (r.minY < -0.02) e.push('沉地板 ' + r.minY.toFixed(3));
        if (r.tri < 500) e.push('面数 ' + Math.round(r.tri));
        if (e.length) s19bad.push(sp.id + ':' + e.join('/'));
        else s19info.push(sp.id + ' ' + r.f.map((v) => (v * 100).toFixed(0)).join('/'));
      }
      T('s19b-models-fit', s19bad.length === 0, s19bad.length ? s19bad.join(' | ') : s19info.join(' · '));
      /* 真实户型对照补的 30 件（壁炉 / L 形沙发 / 长桌 / 床尾凳 / 台灯 / 吊灯 / 皮椅 / 深色柜 / 挂画 / 大地毯）：同一套判据；没走通用回退 */
      const B3 = CATALOG.filter((c) =>
        /^(fp-|kivik-l|vimle-l|ekholma-l|ekenaset|morabo1|karskar|skogsta235|inndyr|hemnes8|fagel6|halgatt|blidvader|arstid-t|simrishamn-p|ring-2t|branch-6|art-|onsevig|tatarlonn|rug-drift)/.test(
          c.id
        )
      );
      const b3bad = [];
      for (const sp of B3) {
        const r = fitOf(sp),
          e = [];
        if (typeof MODELS[sp.model] !== 'function') e.push('没有专属模型');
        if (r.f.some((v) => v < 0.92 || v > 1.025)) e.push('填充率 ' + r.f.map((v) => (v * 100).toFixed(0)).join('/'));
        if (Math.abs(r.ct.x) > 0.03 || Math.abs(r.ct.z) > 0.03) e.push('重心偏');
        if (r.minY < -0.02) e.push('沉地板 ' + r.minY.toFixed(3));
        if (r.tri < 300) e.push('面数 ' + Math.round(r.tri));
        if (e.length) b3bad.push(sp.id + ':' + e.join('/'));
      }
      T('b3-models-fit', B3.length === 30 && !b3bad.length, B3.length + ' 件 · ' + (b3bad.join(' | ') || '都合格'));
      /* S31 第 1 批（北美家具店 10 件 / 23 个条目）：包围盒与目录尺寸差 ≤ 1 cm、走专属模型、品牌和店都认得出 */
      const S31 = CATALOG.filter((c) =>
        /^(benchwright|wemcbed|nomad3|tisdale|kaysville|linden|gwshaker|arbon|layla|shalini)-/.test(c.id)
      );
      const s31bad = [];
      for (const sp of S31) {
        const r = fitOf(sp),
          off = [sp.w, sp.d, sp.h].map((v, i) => (r.f[i] - 1) * v),
          e = [];
        if (typeof MODELS[sp.model] !== 'function') e.push('没有专属模型');
        if (!off.every((v) => Math.abs(v) <= 1)) e.push('差 ' + off.map((v) => v.toFixed(1)).join('/') + ' cm');
        if (!(Math.abs(r.ct.x) < 0.03 && Math.abs(r.ct.z) < 0.03)) e.push('重心偏');
        if (!(r.minY > -0.02)) e.push('沉地板 ' + r.minY);
        if (!(sp.price > 0) && sp.noPrice !== true) e.push('没写价格');
        if (!CATPACK.brandOf(sp)) e.push('没有品牌');
        if (e.length) s31bad.push(sp.id + ':' + e.join('/'));
      }
      T(
        's31-batch1-fit',
        S31.length === 23 && new Set(S31.map((c) => c.model)).size === 10 && !s31bad.length,
        S31.length + ' 条 · ' + (s31bad.join(' | ') || '都合格')
      );
      /* Tisdale：L 形 + 另一头的脚凳 —— 茶几摆在中间不算撞，压到脚凳算撞；左右翻转以后跟着换边 */
      const tis = CATALOG.find((c) => c.id === 'tisdale-0'),
        ped = { w: 60, d: 60, h: 40, kind: 'coffeeTable' };
      const tisHit = (flip, dx) =>
        obbOverlap(
          Object.assign({ x: 0, y: 0, rot: 0 }, flip ? { flip: true } : {}),
          tis,
          { x: cm2ft(dx), y: cm2ft(50), rot: 0 },
          ped
        );
      const tisGot = [false, true].map((f) => [-138, -50, 50, 138].map((x) => +tisHit(f, x)).join(''));
      T(
        's31-tisdale-footprint',
        tisGot.join() === '1001,1001' && footParts({ x: 0, y: 0, rot: 0 }, tis).length === 3,
        tisGot.join(' / ')
      );
      const tisEdge = [false, true].map((f) => [-60, 60].map((x) => +tisHit(f, x)).join(''));
      T('s31-tisdale-flip', tisEdge.join() === '01,10', tisEdge.join(' / '));
      /* S31 第 2 批：同一套口径（包围盒差 ≤ 1 cm、专属模型、价格 / noPrice、品牌），外加「不许悄悄退回通用造型」的三角形上限 */
      const S31B = CATALOG.filter((c) =>
        /^(hamilton|loungedeep|harmony|wemcdresser|wemcmedia|vernon|cozyswivel|eastbluff|livingston|benchbuffet)$/.test(
          c.model
        )
      );
      const s31b = [];
      for (const sp of S31B) {
        const r = fitOf(sp),
          off = [sp.w, sp.d, sp.h].map((v, i) => (r.f[i] - 1) * v),
          tri = triCount(furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp)),
          e = [];
        if (typeof MODELS[sp.model] !== 'function') e.push('没有专属模型');
        if (!off.every((v) => Math.abs(v) <= 1)) e.push('差 ' + off.map((v) => v.toFixed(1)).join('/') + ' cm');
        if (!(Math.abs(r.ct.x) < 0.03 && Math.abs(r.ct.z) < 0.03)) e.push('重心偏');
        if (!(r.minY > -0.02)) e.push('沉地板 ' + r.minY);
        if (!(tri > 1500 && tri <= (sp.kind === 'sofaL' ? 20000 : 12000))) e.push('三角形 ' + tri);
        if (!(sp.price > 0) && sp.noPrice !== true) e.push('没写价格');
        if (!CATPACK.brandOf(sp)) e.push('没有品牌');
        if (e.length) s31b.push(sp.id + ':' + e.join('/'));
      }
      T(
        's31-batch2-fit',
        new Set(S31B.map((c) => c.model)).size === 10 && !s31b.length,
        S31B.length + ' 条 · ' + (s31b.join(' | ') || '都合格')
      );
      /* S31 第 3 批：同一套口径 */
      const S31C_M = [
          'rndend',
          'thatcher',
          'loring',
          'serifsq',
          'benchround',
          'wemcmini',
          'brancherg',
          'sven88',
          'brittany',
          'altari',
        ],
        S31C = CATALOG.filter((c) => S31C_M.includes(c.model)),
        s31c = [];
      for (const sp of S31C) {
        const r = fitOf(sp),
          off = [sp.w, sp.d, sp.h].map((v, i) => (r.f[i] - 1) * v),
          tri = triCount(furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp)),
          e = [];
        if (typeof MODELS[sp.model] !== 'function') e.push('没有专属模型');
        if (!off.every((v) => Math.abs(v) <= 1)) e.push('差 ' + off.map((v) => v.toFixed(1)).join('/') + ' cm');
        if (!(Math.abs(r.ct.x) < 0.03 && Math.abs(r.ct.z) < 0.03)) e.push('重心偏');
        if (!(r.minY > -0.02)) e.push('沉地板 ' + r.minY);
        if (!(tri > 1500 && tri <= 12000)) e.push('三角形 ' + tri);
        if (!(sp.price > 0) && sp.noPrice !== true) e.push('没写价格');
        if (!CATPACK.brandOf(sp)) e.push('没有品牌');
        if (e.length) s31c.push(sp.id + ':' + e.join('/'));
      }
      T(
        's31-batch3-fit',
        new Set(S31C.map((c) => c.model)).size === S31C_M.length && !s31c.length,
        S31C.length + ' 条 · ' + (s31c.join(' | ') || '都合格')
      );
      /* Hamilton：贵妃在 +x 那头，左右翻转换边；拐角空着的地方摆茶几不算撞 */
      const ham = CATALOG.find((c) => c.model === 'hamilton');
      const hamGot = [false, true].map((f) =>
        [-90, 90]
          .map(
            (x) =>
              +obbOverlap(
                Object.assign({ x: 0, y: 0, rot: 0 }, f ? { flip: true } : {}),
                ham,
                { x: cm2ft(x), y: cm2ft(55), rot: 0 },
                { w: 60, d: 50, h: 40, kind: 'coffeeTable' }
              )
          )
          .join('')
      );
      T('s31-hamilton-flip', hamGot.join() === '01,10', hamGot.join(' / '));
      /* 搜「餐边柜 / 玄关桌 / 玻璃门书柜」能找到，以前的「目录里没有餐边柜」不再出现 */
      const s31find = (q) => CATALOG.filter((c) => catSearchScore(c, catSearchTokens(q)));
      const s31q = [
        ['餐边柜', 'benchbuffet'],
        ['buffet', 'benchbuffet'],
        ['sideboard', 'benchbuffet'],
        ['玄关', 'eastbluff'],
        ['console', 'eastbluff'],
        ['console table', 'eastbluff'],
        ['glass cabinet', 'livingston'],
      ].filter(([q, m]) => !s31find(q).some((c) => c.model === m));
      T(
        's31-batch2-search',
        !s31q.length && !catSearchNote('餐边柜') && !!catSearchNote('壁灯'),
        s31q.map((x) => x[0]).join() || '都找得到'
      );
      /* 沙发床放平：靠背倒到扶手后面，与坐面齐平（顶面 ≈ 座高）；沙发态同一处是立着的靠背 */
      const futon = ['brittany-0', 'brittany-x'].map((id) => {
        const sp = CATALOG.find((c) => c.id === id),
          g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp),
          v = new THREE.Vector3();
        let top = 0;
        g.updateMatrixWorld(true);
        g.traverse((o) => {
          const p = o.isMesh && o.geometry.attributes.position;
          for (let i = 0; p && i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            if (v.z < cm2ft(-sp.d / 2 + 8)) top = Math.max(top, v.y);
          }
        });
        disposeOwned(g);
        return (top * 30.48) / sp.seatH;
      });
      T(
        's31-futon-flat',
        futon[0] > 1.7 && Math.abs(futon[1] - 1) < 0.06,
        '最后面 8 cm 的顶高 / 座高：沙发 ' + futon[0].toFixed(2) + '、放平 ' + futon[1].toFixed(2)
      );
      const s31q3 = [
        ['玄关凳', 'thatcher'],
        ['长凳', 'thatcher'],
        ['bench', 'thatcher'],
        ['梯形架', 'loring'],
        ['ladder shelf', 'loring'],
        ['bookshelf', 'loring'],
        ['end table', 'rndend'],
        ['coffee table', 'serifsq'],
        ['圆餐桌', 'benchround'],
        ['round table', 'benchround'],
        ['extendable table', 'benchround'],
        ['人体工学椅', 'brancherg'],
        ['ergonomic', 'brancherg'],
        ['writing desk', 'wemcmini'],
        ['沙发床', 'brittany'],
        ['futon', 'brittany'],
        ['sofa bed', 'brittany'],
        ['sleeper sofa', 'brittany'],
        ['sleeper', 'friheten'],
        ['皮沙发', 'sven88'],
      ].filter(([q, m]) => !s31find(q).some((c) => c.model === m));
      T('s31-batch3-search', !s31q3.length, s31q3.map((x) => x[0]).join() || '都找得到');
      /* S31-4 开始 */
      /* S31 第 4 批：同一套口径（下限放到 1000：脚凳就是一只软包方块） */
      const S31D_M = ['primrose', 'maxinebar', 'loungeott', 'slope', 'aeron', 'hudsoncrib', 'kiwi', 'mlbunk', 'andes'],
        S31D = CATALOG.filter((c) => S31D_M.includes(c.model)),
        s31d = [];
      for (const sp of S31D) {
        const r = fitOf(sp),
          off = [sp.w, sp.d, sp.h].map((v, i) => (r.f[i] - 1) * v),
          tri = triCount(furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp)),
          e = [];
        if (typeof MODELS[sp.model] !== 'function') e.push('没有专属模型');
        if (!off.every((v) => Math.abs(v) <= 1)) e.push('差 ' + off.map((v) => v.toFixed(1)).join('/') + ' cm');
        if (!(Math.abs(r.ct.x) < 0.03 && Math.abs(r.ct.z) < 0.03)) e.push('重心偏');
        if (!(r.minY > -0.02)) e.push('沉地板 ' + r.minY);
        if (!(tri > 1000 && tri <= (sp.kind === 'sofaL' ? 20000 : 12000))) e.push('三角形 ' + tri);
        if (!(sp.price > 0) && sp.noPrice !== true) e.push('没写价格');
        if (!CATPACK.brandOf(sp)) e.push('没有品牌');
        if (e.length) s31d.push(sp.id + ':' + e.join('/'));
      }
      T(
        's31-batch4-fit',
        new Set(S31D.map((c) => c.model)).size === S31D_M.length && !s31d.length,
        S31D.length + ' 条 · ' + (s31d.join(' | ') || '都合格')
      );
      const s31q4 = [
        ['落地镜', 'primrose'],
        ['全身镜', 'primrose'],
        ['floor mirror', 'primrose'],
        ['酒柜', 'maxinebar'],
        ['bar cabinet', 'maxinebar'],
        ['脚凳', 'loungeott'],
        ['ottoman', 'loungeott'],
        ['crate & barrel', 'maxinebar'],
        ['吧凳', 'slope'],
        ['counter stool', 'slope'],
        ['dining chair', 'slope'],
        ['aeron', 'aeron'],
        ['ergonomic chair', 'aeron'],
        ['herman miller', 'aeron'],
        ['婴儿床', 'hudsoncrib'],
        ['crib', 'hudsoncrib'],
        ['哺乳椅', 'kiwi'],
        ['glider', 'kiwi'],
        ['nursing chair', 'kiwi'],
        ['上下铺', 'mlbunk'],
        ['双层床', 'mlbunk'],
        ['bunk bed', 'mlbunk'],
        ['max & lily', 'mlbunk'],
        ['转角沙发', 'andes'],
        ['sectional', 'andes'],
      ].filter(([q, m]) => !s31find(q).some((c) => c.model === m));
      T('s31-batch4-search', !s31q4.length, s31q4.map((x) => x[0]).join() || '都找得到');
      /* 落地镜：镜面走反射烘焙（不是照出窗外的全景），两面镜子各有自己的材质；反射从 mesh 原点那里烘，原点要在镜子中间（在地上就会照出窗外） */
      const prMir = [0, 1].map(() => {
        const sp = CATALOG.find((c) => c.model === 'primrose');
        let m = null;
        const g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp);
        g.updateMatrixWorld(true);
        g.traverse((o) => {
          if (o.isMesh && o.userData.mirrorFurn) m = o;
        });
        return m;
      });
      T(
        's31-primrose-mirror',
        prMir.every(
          (m) =>
            m &&
            Math.abs(m.getWorldPosition(new THREE.Vector3()).y / cm2ft(213.4) - 0.5) < 0.15 &&
            m.material.metalness === 1 &&
            m.material.roughness <= 0.05
        ) && prMir[0].material !== prMir[1].material,
        prMir
          .map((m) =>
            m
              ? 'metal ' +
                m.material.metalness +
                ' rough ' +
                m.material.roughness +
                ' 原点高 ' +
                (m.getWorldPosition(new THREE.Vector3()).y * 30.48).toFixed(0) +
                ' cm'
              : '没有镜面'
          )
          .join(' / ')
      );
      /* 婴儿床栏杆净距 ≤ 6 cm（美国 16 CFR 1219 上限 2⅜″）：前面一排栏杆的中心距减直径 */
      const cribGap = (() => {
        const sp = CATALOG.find((c) => c.model === 'hudsoncrib'),
          g = furn3D({ uid: -1, ref: sp.id, x: 0, y: 0, rot: 0 }, sp),
          rc = new THREE.Raycaster();
        g.updateMatrixWorld(true);
        rc.far = cm2ft(6);
        let run = 0,
          max = 0,
          bars = 0,
          was = false;
        for (let x = -60; x <= 60; x += 0.25) {
          rc.set(new THREE.Vector3(cm2ft(x), cm2ft(62), cm2ft(sp.d / 2 + 1)), new THREE.Vector3(0, 0, -1));
          const hit = rc.intersectObject(g, true).length > 0;
          if (hit && !was) bars++;
          run = hit ? 0 : run + 0.25;
          max = Math.max(max, run);
          was = hit;
        }
        disposeOwned(g);
        return { max, bars };
      })();
      T(
        's31-crib-slat-gap',
        cribGap.bars >= 14 && cribGap.max > 4 && cribGap.max <= 6.05,
        '正面 ' + cribGap.bars + ' 根栏杆，最大净距 ' + cribGap.max + ' cm'
      );
      /* Andes 拐角空位能放茶几，翻转换边 */
      const andes = CATALOG.find((c) => c.model === 'andes');
      const andGot = [false, true].map((f) =>
        [-60, 60]
          .map(
            (x) =>
              +obbOverlap(
                Object.assign({ x: 0, y: 0, rot: 0 }, f ? { flip: true } : {}),
                andes,
                { x: cm2ft(x), y: cm2ft(60), rot: 0 },
                { w: 60, d: 50, h: 40, kind: 'coffeeTable' }
              )
          )
          .join('')
      );
      T('s31-andes-flip', andGot.join() === '01,10', andGot.join(' / '));
      /* S31-4 结束 */
      // 叶片是随机生成的：同一件建两次必须一模一样（贴图先建、再 srand，种子不被贴图的 srand 冲掉）
      const det = ['ficus-lyrata-12', 'sansevieria-8'].map((id) => {
        const sp = CATALOG.find((c) => c.id === id);
        const a = fitOf(sp),
          b = fitOf(sp);
        return a.sum === b.sum && a.tri === b.tri;
      });
      T('s19b-plants-deterministic', det.every(Boolean), '琴叶榕 / 虎尾兰各建两次：' + det.join(' / '));
      // 壁挂件放进来就挂在目录给的缺省高度（cm → ft）；落地件不带 z
      const n0 = state.items.length;
      for (const id of ['tv-55', 'pjaetteryd-forest', 'washer-27', 'ficus-lyrata-12', 'knapper']) addItem(id);
      await wait(150);
      const add = state.items.slice(n0);
      const [iTv, iArt, iWash, iPlant, iMir] = add;
      T(
        's19b-z-default',
        add.length === 5 &&
          Math.abs(itemZ(iTv) - cm2ft(71)) < 1e-3 &&
          Math.abs(itemZ(iArt) - cm2ft(110)) < 1e-3 &&
          !iWash.z &&
          !iPlant.z &&
          !iMir.z,
        '电视 55″ 离地 ' +
          (itemZ(iTv) * 30.48).toFixed(0) +
          'cm · 挂画 ' +
          (itemZ(iArt) * 30.48).toFixed(0) +
          'cm · 洗衣机 / 绿植 / 落地镜 ' +
          [iWash.z || 0, iPlant.z || 0, iMir.z || 0].join('/')
      );
      drawFurniture();
      await wait(80);
      const has2d = (it, sel) => {
        const gg = gFurn.querySelector('[data-uid="' + it.uid + '"]');
        return !!(gg && gg.querySelector(sel));
      };
      T(
        's19b-2d-legends',
        has2d(iTv, 'line[stroke="#7fb8ff"]') &&
          has2d(iWash, 'circle') &&
          has2d(iPlant, 'circle[fill="' + itemSpec(iPlant).color2 + '"]') &&
          has2d(iMir, 'line[stroke="#bfe3ff"]'),
        '电视屏幕亮线 / 洗衣机滚筒圆 / 绿植盆圆 / 镜面亮线'
      );
      // 落地镜的镜面：烘一张立方体贴图反射房间（不是窗外城市全景）；转向后重烘、朝向跟着转；删掉时释放
      // S28e（S28-18 ②）：镜子只在室内视角的空闲时间里烘（俯瞰不烘）→ 这几条在室内断
      setView('fp');
      sync3D();
      await wait(1500);
      const mirOf = (it) => {
        const rec = three.furnMap && three.furnMap.get(it.uid);
        let m = null;
        if (rec)
          rec.g.traverse((o) => {
            if (o.isMesh && o.userData.mirrorFurn) m = o;
          });
        return m;
      };
      const mir0 = mirOf(iMir),
        env0 = mir0 && mir0.material.envMap,
        n0v = mir0 && mir0.userData.mirrorN;
      T(
        's19b-mirror-baked',
        !!env0 && !!env0.isCubeTexture && !!n0v && n0v[2] > 0.9,
        mir0
          ? env0
            ? '已烘 · 朝向 ' + JSON.stringify(n0v.map((v) => +v.toFixed(2)))
            : '没烘（还在反射环境全景）'
          : '找不到镜面 mesh'
      );
      iMir.rot = 90;
      sync3D();
      await wait(900);
      const n1v = mir0 && mir0.userData.mirrorN;
      T(
        's19b-mirror-rebake-on-rotate',
        !!mir0 &&
          mirOf(iMir) === mir0 &&
          !!mir0.material.envMap &&
          mir0.material.envMap !== env0 &&
          !!n1v &&
          n1v[0] < -0.9,
        '转 90° 后朝向 ' +
          JSON.stringify((n1v || []).map((v) => +v.toFixed(2))) +
          (mir0 && mir0.material.envMap !== env0 ? ' · 已重烘' : ' · 没重烘')
      );
      const rt0 = mir0 && mir0.userData.mirrorEnv;
      for (const it of add) {
        const i = state.items.indexOf(it);
        if (i >= 0) state.items.splice(i, 1);
      }
      drawFurniture();
      sync3D();
      T(
        's19b-mirror-rt-freed',
        !!rt0 && !!mir0 && mir0.userData.mirrorEnv === null,
        '删掉落地镜 → 它烘的立方体贴图一起释放'
      );
      // 户型洁具镜子：静态重建丢弃旧镜面时也要释放旧贴图（原先每次改墙都漏一张）
      const sm = three.mirrors && three.mirrors[0];
      const smHad = !!(sm && sm.userData.mirrorEnv);
      geoChanged();
      setView('2d');
      setView('fp');
      await wait(1500);
      T(
        's19b-static-mirror-rt-freed',
        !sm ||
          (smHad && sm.userData.mirrorEnv === null && three.mirrors[0] !== sm && !!three.mirrors[0].userData.mirrorEnv),
        sm ? (smHad ? '旧镜面贴图已释放 · 新镜面已重烘' : '旧镜面没烘过') : '户型没有镜子（跳过）'
      );
    }
    // ===== E19 轮㊵：3D 里拖离地件（S19 的 z）—— 拖动平面在它挂着的那个高度 =====
    // 3D 拖动比 S19 早：拖的是「光标射线打到当前层地面的那一点」。挂在 2m 高的搁板，光标点在它身上，地面上那一点在它身后老远，
    // 鼠标挪一点、地面上那一点挪得比搁板所在的那个高度多一大截 → 件跑得比光标快、越拖离光标越远。
    // 独立量：同样两个屏幕点，各自打到「抓住的那一点所在的水平面」的交点之差（轮㊶ 起规则统一成抓点；离地件抓在它身上，
    // 平面就在它那个高度）。
    {
      setView('3d');
      setCamMode('doll');
      await wait(300);
      three.controls.target.set(CX3, 1, CY3);
      three.cam.position.set(CX3, 14, CY3 + 14);
      three.cam.fov = 45;
      three.cam.updateProjectionMatrix();
      three.controls.update();
      const keep40 = state.items;
      const u40 = uidSeq++;
      const zFt = 200 / 30.48,
        hFt = 30 / 30.48;
      state.items = [
        {
          uid: u40,
          custom: { name: '高处搁板', w: 80, d: 25, h: 30, color: '#8a7d6b' },
          x: CX3,
          y: CY3 + 1,
          rot: 0,
          z: zFt,
        },
      ];
      selOnly(null);
      drawFurniture();
      sync3D();
      await wait(400);
      const cv40 = document.querySelector('#c3d'),
        r40 = cv40.getBoundingClientRect();
      const proj40 = (x, y, z) => {
        three.cam.updateMatrixWorld(true);
        const v = new THREE.Vector3(x, y, z).project(three.cam);
        return [r40.left + (v.x * 0.5 + 0.5) * r40.width, r40.top + (-v.y * 0.5 + 0.5) * r40.height];
      };
      const onPlane = (sx, sy, yPlane) => {
        three.cam.updateMatrixWorld(true);
        const ndc = new THREE.Vector2(((sx - r40.left) / r40.width) * 2 - 1, -((sy - r40.top) / r40.height) * 2 + 1);
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, three.cam);
        const p = new THREE.Vector3();
        return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -yPlane), p) ? p : null;
      };
      const PE40 = (t, x, y, o) =>
        cv40.dispatchEvent(
          new PointerEvent(
            t,
            Object.assign(
              {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
                pointerId: 1,
                pointerType: 'mouse',
                button: 0,
                buttons: 1,
                isPrimary: true,
              },
              o || {}
            )
          )
        );
      const it40 = state.items[0];
      const [sx, sy] = proj40(it40.x, curElev() + zFt + hFt / 2, it40.y);
      const hit40 = pickFurniture({ clientX: sx, clientY: sy });
      const picked = !!hit40 && hit40.uid === u40;
      const hy40 = picked ? hit40.point.y : curElev() + zFt;
      const x0 = it40.x,
        y0 = it40.y;
      PE40('pointerdown', sx, sy);
      await wait(80);
      PE40('pointermove', sx + 30, sy + 20);
      await wait(80);
      PE40('pointermove', sx + 60, sy + 40);
      await wait(80);
      PE40('pointerup', sx + 60, sy + 40, { buttons: 0 });
      await wait(150);
      const a = onPlane(sx, sy, hy40),
        b = onPlane(sx + 60, sy + 40, hy40);
      const g0 = onPlane(sx, sy, curElev()),
        g1 = onPlane(sx + 60, sy + 40, curElev());
      const want = a && b ? Math.hypot(b.x - a.x, b.z - a.z) : NaN,
        floorWay = g0 && g1 ? Math.hypot(g1.x - g0.x, g1.z - g0.z) : NaN,
        got = Math.hypot(it40.x - x0, it40.y - y0);
      T(
        'hunt40-3d-drag-elevated-follows-cursor',
        picked && Math.abs(got - want) < Math.max(0.06, want * 0.03),
        '拾取=' +
          picked +
          ' · 拖 (60,40)px：挪了 ' +
          got.toFixed(2) +
          'ft · 抓点那个高度（y=' +
          hy40.toFixed(2) +
          'ft）上的光标位移 ' +
          want.toFixed(2) +
          'ft（按地面算是 ' +
          floorWay.toFixed(2) +
          'ft）'
      );
      undoStep();
      await wait(150);
      state.items = keep40;
      selOnly(null);
      drawFurniture();
      sync3D();
      await wait(200);
    }
    // ===== E19 轮㊶：3D 里拖吸顶灯 —— 同一条「拖动平面」规则（轮㊵ 只照顾了离地件） =====
    // 灯具不带 z，轮㊵ 的平面对它还是地面；而吸顶灯挂在天花上，光标打到地面的那一点在它身后更远 → 跑得比光标快得多。
    // 规则统一成「抓住的那一点所在的水平面」：被抓住的那一点一直待在光标底下。独立量：两个屏幕点各自打到那个水平面的交点之差。
    {
      setView('3d');
      setCamMode('doll');
      await wait(300);
      three.controls.target.set(CX3, 1, CY3);
      three.cam.position.set(CX3, 14, CY3 + 14);
      three.cam.fov = 45;
      three.cam.updateProjectionMatrix();
      three.controls.update();
      const keep41 = state.items;
      const dl = CATALOG.find((c) => c.id === 'cl-flush') || CATALOG.find((c) => c.kind === 'ceilingLight');
      const u41 = uidSeq++;
      state.items = [{ uid: u41, ref: dl.id, x: CX3, y: CY3 + 1, rot: 0 }];
      selOnly(null);
      drawFurniture();
      sync3D();
      await wait(400);
      const cv41 = document.querySelector('#c3d'),
        r41 = cv41.getBoundingClientRect();
      const proj41 = (x, y, z) => {
        three.cam.updateMatrixWorld(true);
        const v = new THREE.Vector3(x, y, z).project(three.cam);
        return [r41.left + (v.x * 0.5 + 0.5) * r41.width, r41.top + (-v.y * 0.5 + 0.5) * r41.height];
      };
      const onPlane41 = (sx, sy, yPlane) => {
        three.cam.updateMatrixWorld(true);
        const ndc = new THREE.Vector2(((sx - r41.left) / r41.width) * 2 - 1, -((sy - r41.top) / r41.height) * 2 + 1);
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, three.cam);
        const p = new THREE.Vector3();
        return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -yPlane), p) ? p : null;
      };
      const PE41 = (t, x, y, o) =>
        cv41.dispatchEvent(
          new PointerEvent(
            t,
            Object.assign(
              {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
                pointerId: 1,
                pointerType: 'mouse',
                button: 0,
                buttons: 1,
                isPrimary: true,
              },
              o || {}
            )
          )
        );
      const it41 = state.items[0];
      const vs = vSpan(itemSpec(it41));
      const [sx, sy] = proj41(it41.x, curElev() + (vs[0] + vs[1]) / 2, it41.y);
      const hit = pickFurniture({ clientX: sx, clientY: sy });
      const picked = !!hit && hit.uid === u41;
      const hy = picked ? hit.point.y : NaN;
      const x0 = it41.x,
        y0 = it41.y;
      PE41('pointerdown', sx, sy);
      await wait(80);
      PE41('pointermove', sx + 30, sy + 10);
      await wait(80);
      PE41('pointermove', sx + 60, sy + 20);
      await wait(80);
      PE41('pointerup', sx + 60, sy + 20, { buttons: 0 });
      await wait(150);
      const a = onPlane41(sx, sy, hy),
        b = onPlane41(sx + 60, sy + 20, hy);
      const want = a && b ? Math.hypot(b.x - a.x, b.z - a.z) : NaN,
        got = Math.hypot(it41.x - x0, it41.y - y0);
      T(
        'hunt41-3d-drag-ceiling-light-follows-cursor',
        picked && hy > CEIL_H * 0.8 && Math.abs(got - want) < Math.max(0.06, want * 0.03),
        '拾取=' +
          picked +
          '（抓在 y=' +
          (picked ? hy.toFixed(2) : '?') +
          'ft，层高 ' +
          CEIL_H.toFixed(2) +
          '）· 拖 (60,20)px：挪了 ' +
          got.toFixed(2) +
          'ft · 那个高度上的光标位移 ' +
          want.toFixed(2) +
          'ft'
      );
      undoStep();
      await wait(150);
      state.items = keep41;
      selOnly(null);
      drawFurniture();
      sync3D();
      await wait(200);
    }
    // ===== S12：用户画的台面 run（3D 柜体 + 台面石板）=====
    // 按材质分桶会把 mesh 合并（parameters 消失、position 不可靠），所以用顶点数 + 桶包围盒。
    {
      const vByColor = (hex) => {
        let v = 0;
        three.staticGroup.traverse((o) => {
          if (o.isMesh && o.material && o.material.color && hexNum(o.material) === hex)
            v += o.geometry.attributes.position.count;
        });
        return v;
      };
      const bbByColor = (hex) => {
        const b = new THREE.Box3();
        three.staticGroup.traverse((o) => {
          if (o.isMesh && o.material && o.material.color && hexNum(o.material) === hex) b.expandByObject(o);
        });
        return b;
      };
      const has = (b, p) =>
        p[0] >= b.min.x - 0.02 &&
        p[0] <= b.max.x + 0.02 &&
        p[1] >= b.min.y - 0.02 &&
        p[1] <= b.max.y + 0.02 &&
        p[2] >= b.min.z - 0.02 &&
        p[2] <= b.max.z + 0.02;
      const CAB = 0xffffff,
        TOP = 0xe9e7e2,
        STEEL = 0xc9ccd0;
      const v0 = vByColor(CAB),
        t0 = vByColor(TOP),
        s0 = vByColor(STEEL);
      const r12 = pushUserRun(
        [
          [20, 12],
          [26, 12],
        ],
        1.97,
        2.95
      );
      buildStatic3D();
      await wait(120);
      // 示例户型的台面块（S26 counterSolids，非索引 ExtrudeGeometry）也用柜体材质 → 同桶合并后盒子变非索引 = 36
      const dCab = vByColor(CAB) - v0;
      T('s12-3d-cabinet-box', dCab === 24 || dCab === 36, '柜体顶点增量 ' + dCab + '（BoxGeometry=24，非索引合并=36）');
      // 按材质合并会把单成员桶也重排（顶点数不保证恰好 24），所以断言增量 ≥24 + 包围盒落在内侧
      T(
        's12-3d-countertop-slab',
        vByColor(TOP) - t0 >= 24,
        '台面石板顶点增量 ' + (vByColor(TOP) - t0) + '（合并桶影响精确计数）'
      );
      const bbT = bbByColor(TOP);
      const inRoom = [23, 2.975, 12 + 1.97 / 2],
        inWall = [23, 2.975, 12 - 1.97 / 2];
      const noKitchen = !(planOf('kitchen') || []).length && !counterSolids().length; // S26 M02b：叫「台面」的结构块 3D 里也画成台面（同一个材质桶）
      T(
        's12-3d-band-on-room-side',
        has(bbT, inRoom) && (!noKitchen || !has(bbT, inWall)),
        '台面桶 bbox z=[' +
          bbT.min.z.toFixed(2) +
          ',' +
          bbT.max.z.toFixed(2) +
          '] · 地板中心 z=' +
          floorCentroid()[1].toFixed(1) +
          ' · 厨房数据 ' +
          (noKitchen ? '无（可判两侧）' : '有（只验内侧）')
      );
      r12.modules = [{ at: 1.0, type: 'fridge', w: 2.0 }];
      buildStatic3D();
      await wait(120);
      T('s12-3d-fridge-module', vByColor(STEEL) - s0 === 24, '钢模块顶点增量 ' + (vByColor(STEEL) - s0));
      /* 场景对照（scenes/studio-1800）：灶台 / 水槽 / 洗碗机从人看过去的方向要真的看得见。
         以前前两样是埋在台面板里的薄片、洗碗机的面板在靠墙那一侧 —— 三样都被台面 / 柜体挡住 */
      {
        r12.modules = [
          { at: 1.4, type: 'cooktop', w: 2.3 },
          { at: 3.4, type: 'dishwasher', w: 1.6 },
          { at: 5.0, type: 'sink', w: 1.4 },
        ];
        buildStatic3D();
        await wait(120);
        three.scene.updateMatrixWorld(true);
        const first = (o, d) => {
          const h = new THREE.Raycaster(new THREE.Vector3(...o), new THREE.Vector3(...d))
            .intersectObject(three.staticGroup, true)
            .find((x) => !x.object.material.transparent);
          return h ? hexNum(h.object.material).toString(16) : 'none';
        };
        const at = (d) => runPointAt(r12, d);
        const down = (d) => {
          const q = at(d);
          return first([q.p[0] + q.n[0] * 1.0, 3.6, q.p[1] + q.n[1] * 1.0], [0, -1, 0]);
        };
        const front = (d, y) => {
          const q = at(d);
          return first([q.p[0] + q.n[0] * 3.2, y, q.p[1] + q.n[1] * 3.2], [-q.n[0], 0, -q.n[1]]);
        };
        const got = { hob: down(1.4), sink: down(5.0), oven: front(1.4, 1.4), dw: front(3.4, 1.2) };
        T(
          'scene-run-modules-visible',
          got.hob === '15171a' && got.sink === '5a5f65' && got.oven === '15171a' && got.dw === 'c9ccd0',
          '从上往下 / 从正面看第一眼碰到的材质 ' + JSON.stringify(got)
        );
        r12.modules = [];
      }
      /* 室内白天：天花挡太阳（以前没窗的那一侧墙上也有阳光斑），俯瞰不挡；天花的填充光不能比顶光暗太多（以前深棕 → 白天花发褐） */
      {
        const cm = three.camMode,
          nt = three.night,
          cast = () => {
            const l = [];
            three.scene.traverse((o) => {
              if (o.userData.shell) l.push(o.castShadow);
            });
            return l;
          };
        three.night = false;
        three.camMode = 'fp';
        applyLightMode();
        const inside = cast(),
          up = three.hemi.groundColor.clone().multiplyScalar(three.hemi.intensity),
          dn = three.hemi.color.clone().multiplyScalar(three.hemi.intensity),
          ratio = (up.g + three.amb.intensity) / (dn.g + three.amb.intensity);
        three.camMode = 'doll';
        applyLightMode();
        const doll = cast();
        three.camMode = cm;
        three.night = nt;
        applyLightMode();
        T(
          'scene-ceiling-blocks-sun-indoors',
          inside.length > 0 && inside.every(Boolean) && !doll.some(Boolean),
          '天花投影：室内 ' + JSON.stringify(inside) + ' · 俯瞰 ' + JSON.stringify(doll)
        );
        T(
          'scene-ceiling-fill-not-brown',
          ratio > 0.5 && up.b / up.r > 0.75,
          '天花 / 地面填充光之比 ' + ratio.toFixed(2) + ' · 蓝 / 红 ' + (up.b / up.r).toFixed(2)
        );
      }
      DOC.runs = DOC.runs.filter((x) => x.id !== r12.id);
      geoChanged();
      buildStatic3D();
      await wait(120);
      T(
        's12-3d-cleared',
        vByColor(CAB) === v0 && vByColor(TOP) === t0 && vByColor(STEEL) === s0,
        'cab ' + (vByColor(CAB) - v0) + ' top ' + (vByColor(TOP) - t0) + ' steel ' + (vByColor(STEEL) - s0)
      );
    }
    /* ===== 场景对照（五套实拍 × 同机位）：天花与整屋亮度、接触阴影、室内金属、床品、浴缸内腔、台盆柜 =====
       都量出图的像素 / 射线第一眼碰到什么，不量实现里的参数 */
    {
      const keepI = state.items.slice(),
        keepF = DOC.fixtures.slice(),
        cm0 = state.view,
        nt0 = three.night,
        on0 = three.lightsOn,
        pos0 = three.cam.position.clone(),
        fov0 = three.cam.fov,
        near0 = three.cam.near;
      const V = (x, y, z) => new THREE.Vector3(x, y, z);
      /* 从 from 看向 to 画一帧，读画面中心 7×7 的平均色（sRGB 0–255） */
      const look = (from, to) => {
        const R = three.renderer,
          c = three.cam;
        c.position.copy(from);
        c.up.set(0, 1, Math.abs(to.y - from.y) > 0.95 * from.distanceTo(to) ? 1 : 0).normalize();
        c.lookAt(to);
        c.fov = 40;
        c.near = 0.05;
        c.updateProjectionMatrix();
        updateLightPool(true);
        three.sun.intensity = 0; // 只量填充光与遮蔽：太阳斑落在哪儿跟户型走
        if (typeof aoSync === 'function') aoSync();
        three.scene.updateMatrixWorld(true);
        R.setRenderTarget(null);
        R.render(three.scene, c);
        c.up.set(0, 1, 0);
        const gl = R.getContext(),
          px = new Uint8Array(7 * 7 * 4);
        gl.readPixels(
          (gl.drawingBufferWidth >> 1) - 3,
          (gl.drawingBufferHeight >> 1) - 3,
          7,
          7,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          px
        );
        const s = [0, 0, 0];
        for (let i = 0; i < 49; i++) for (let k = 0; k < 3; k++) s[k] += px[i * 4 + k] / 49;
        return s;
      };
      const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const f1 = (v) => v.map((x) => +x.toFixed(0));
      const lv = (LABELS || []).find((l) => /客厅/.test(l.label || l.t || l.n || '')) || (LABELS || [])[0];
      const ctr = lv && lv.p ? [lv.p[0], lv.p[1]] : floorCentroid();
      const E0 = curElev();
      const down = (root, x, z, y0) => {
        const h = new THREE.Raycaster(V(x, y0 == null ? 9 : y0, z), V(0, -1, 0)).intersectObject(root, true)[0];
        return h ? h.point.y : 0;
      };
      try {
        /* 1 · 天花与整屋亮度：把灯全关掉（= 光源池够不着的远处），天花近白、墙比天花暗一档、互相垂直的墙有层次 */
        state.items = [];
        DOC.fixtures = [];
        geoChanged();
        three.night = false;
        three.lightsOn = false;
        setView('fp');
        await wait(200);
        buildStatic3D();
        sync3D();
        applyLightMode();
        const eye = V(ctr[0], E0 + 5, ctr[1]);
        const ceil = look(eye, V(ctr[0], E0 + CEIL_H, ctr[1] + 0.01));
        /* 墙用自己摆的两块墙漆板量（户型里哪面墙朝哪边不一定） */
        const wm = new THREE.MeshPhysicalMaterial({
          color: 0xd8d5d0,
          roughness: 1,
          specularIntensity: 0.05,
          envMapIntensity: 0.1,
        });
        const plate = (ry) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 0.02), wm);
          m.position.copy(eye);
          m.rotation.y = ry;
          three.scene.add(m);
          return m;
        };
        const p1 = plate(0),
          wz = look(V(eye.x, eye.y, eye.z - 1), eye);
        three.scene.remove(p1);
        const p2 = plate(Math.PI / 2),
          wx = look(V(eye.x - 1, eye.y, eye.z), eye);
        three.scene.remove(p2);
        T(
          'scene-ceiling-near-white-away-from-lamps',
          lum(ceil) >= 208 && Math.abs(ceil[0] - ceil[2]) <= 8,
          '灯全关时天花 ' + JSON.stringify(f1(ceil)) + '（要 ≥ 208、不偏色；以前 180 上下）'
        );
        T(
          'scene-walls-layered-below-ceiling',
          lum(wz) >= 180 &&
            lum(wx) >= 180 &&
            lum(ceil) - Math.max(lum(wz), lum(wx)) >= 6 &&
            Math.abs(lum(wz) - lum(wx)) >= 5,
          '天花 ' + lum(ceil).toFixed(0) + ' · 朝 z 的墙 ' + lum(wz).toFixed(0) + ' · 朝 x 的墙 ' + lum(wx).toFixed(0)
        );

        /* 1b · 夜里：开灯 = 天花和墙被反弹光照亮（暖、天花比墙亮一档、两个方向的墙有层次），一盏灯都没摆也有底；
           摆了灯更亮；关灯仍是夜里的样子；开关灯不换 program */
        const walls = () => {
          const a = plate(0),
            z = look(V(eye.x, eye.y, eye.z - 1), eye);
          three.scene.remove(a);
          const b = plate(Math.PI / 2),
            x = look(V(eye.x - 1, eye.y, eye.z), eye);
          three.scene.remove(b);
          return [z, x];
        };
        const up = () => look(eye, V(ctr[0], E0 + CEIL_H, ctr[1] + 0.01));
        three.night = true;
        applyLightMode();
        const cOff = up(),
          pr0 = three.renderer.info.programs.length;
        three.lightsOn = true;
        applyLightMode();
        const cOn = up(),
          pr1 = three.renderer.info.programs.length,
          [nz, nx] = walls();
        const lampId = catalogAll().find((c) => /落地灯/.test(c.name || '') && c.kind);
        state.items = [{ uid: 9001, ref: lampId.id, x: ctr[0] + 5, y: ctr[1], rot: 0 }];
        sync3D();
        applyLightMode();
        const k1 = three.fill.sh.coefficients[0].x;
        state.items = [];
        sync3D();
        applyLightMode();
        const k0 = three.fill.sh.coefficients[0].x;
        T(
          'b4-night-ceiling-lit-warm',
          lum(cOn) >= 110 && lum(cOn) <= 200 && cOn[0] - cOn[2] >= 12 && k1 > k0 * 1.1,
          '夜 · 开灯 · 一盏灯都没摆：天花 ' + JSON.stringify(f1(cOn)) + ' · 摆一盏落地灯反弹光 ×' + (k1 / k0).toFixed(2)
        );
        T(
          'b4-night-walls-layered',
          lum(nz) >= 85 &&
            lum(nx) >= 80 &&
            lum(cOn) - Math.max(lum(nz), lum(nx)) >= 4 &&
            Math.abs(lum(nz) - lum(nx)) >= 4,
          '天花 ' + lum(cOn).toFixed(0) + ' · 朝 z 的墙 ' + lum(nz).toFixed(0) + ' · 朝 x 的墙 ' + lum(nx).toFixed(0)
        );
        T(
          'b4-night-off-stays-dark',
          lum(cOff) <= 40 && pr1 === pr0,
          '关灯天花 ' + JSON.stringify(f1(cOff)) + ' · program ' + pr0 + ' → ' + pr1
        );
        /* 夜里的曝光：每盏 ≤ 3000 lm 的灯不动（逐位 1.25）；一盏 6000 lm 的收到一半上下；关灯 = 1.25 */
        {
          const cam0 = three.cam.position.clone(),
            ex = (ids) => {
              state.items = ids.map((id, i) => ({ uid: 9100 + i, ref: id, x: ctr[0] + 2 + i, y: ctr[1] + 1, rot: 0 }));
              sync3D();
              applyLightMode();
              return three.renderer.toneMappingExposure;
            };
          three.cam.position.copy(eye);
          const e1 = ex(['cl-flush']),
            e4 = ex(['cl-flush-l', 'dl-6', 'ring-2t', 'isjakt-0']),
            eBig = ex(['hw-02e']),
            eMax = ex(['hw-02e-max']);
          three.lightsOn = false;
          applyLightMode();
          const eOff = three.renderer.toneMappingExposure;
          three.lightsOn = true;
          state.items = [];
          sync3D();
          applyLightMode();
          three.cam.position.copy(cam0);
          T(
            's30-night-exposure-stops-down',
            e1 === 1.25 && e4 === 1.25 && eOff === 1.25 && eBig > 0.5 && eBig < 0.8 && eMax < eBig * 0.6,
            '一盏 1800 lm ' +
              e1 +
              ' · 四盏平常的 ' +
              e4 +
              ' · 6000 lm ' +
              eBig.toFixed(3) +
              ' · 16000 lm ' +
              eMax.toFixed(3) +
              ' · 关灯 ' +
              eOff
          );
        }
        /* S31-2：落地灯 / 台灯按目录流明出光（以前 26 盏写死 0.25–0.5 cd ≈ 5 lm）。逐盏建模，把光源加起来换回流明，和目录对 */
        {
          const cam0 = three.cam.position.clone();
          three.cam.position.copy(eye);
          const lamps = CATALOG.filter((c) => c.cat === '落地灯' || c.cat === '台灯');
          const put = (ids) => {
            state.items = ids.map((id, i) => ({
              uid: 9200 + i,
              ref: id,
              x: ctr[0] + [2.5, -2.5, 2.5, -2.5][i % 4],
              y: ctr[1] + [2, 2, -2, -2][i % 4],
              rot: 0,
            }));
            sync3D();
            applyLightMode();
          };
          const flux = (uid) => {
            let s = 0;
            three.furnMap.get(uid).g.traverse((o) => {
              if (o.isPointLight) s += o.userData.baseI * 4 * Math.PI;
            });
            return s;
          };
          const bad = [];
          for (let i = 0; i < lamps.length; i += 4) {
            const part = lamps.slice(i, i + 4);
            put(part.map((c) => c.id));
            part.forEach((c, k) => {
              const f = flux(9200 + k);
              if (!(c.lum > 0) || Math.abs(f / c.lum - 1) > 0.02)
                bad.push(c.id + ' 目录 ' + c.lum + ' 实际 ' + Math.round(f));
            });
          }
          T(
            's31b-lamps-emit-catalog-lumens',
            lamps.length > 20 && !bad.length,
            lamps.length + ' 盏落地灯 / 台灯 · 对不上的 ' + (bad.slice(0, 4).join(' ‖ ') || '无')
          );
          /* 夜里：一盏照常，四盏加起来要收；灯罩跟着亮；关灯全灭；白天和以前一样几乎不出光；调亮度跟着变 */
          const shade = () => {
            let m = 0;
            three.furnMap.get(9200).g.traverse((o) => {
              if (o.isMesh && o.material.userData.emisNight) m = Math.max(m, o.material.emissiveIntensity);
            });
            return m;
          };
          const lampI = () => {
            let m = 0;
            three.furnMap.get(9200).g.traverse((o) => {
              if (o.isPointLight) m = Math.max(m, o.intensity);
            });
            return m;
          };
          put(['lauters-0']);
          const x1 = three.renderer.toneMappingExposure,
            shN = shade(),
            iN = lampI(),
            pN = three.pool.pts.filter((l) => l.intensity > 0).length;
          const L = ptLights().find((l) => Math.abs(l[7] - iN) < 0.01);
          three.lightsOn = false;
          applyLightMode();
          const shOff = shade(),
            iOff = lampI();
          three.lightsOn = true;
          three.night = false;
          applyLightMode();
          const shD = shade(),
            iD = lampI();
          three.night = true;
          put(['lauters-0', 'arstid-0', 'vidja', 'nyfors-0']);
          const x4 = three.renderer.toneMappingExposure;
          put(['cl-flush-l', 'dl-6', 'ring-2t', 'cl-flush']);
          const xc = three.renderer.toneMappingExposure;
          state.items = [];
          sync3D();
          three.cam.position.copy(cam0);
          T(
            's31b-night-lamps-sum-stops-down',
            x1 === 1.25 && x4 < x1 * 0.75 && x4 > 0.25 && xc === 1.25,
            '一盏 ' + x1.toFixed(3) + ' · 四盏一起 ' + x4.toFixed(3) + ' · 只有固定灯具 ' + xc
          );
          T(
            's31b-lamp-shade-and-switch',
            shN > shD &&
              shOff === 0 &&
              iOff === 0 &&
              iD < 1 &&
              iN > 100 &&
              pN === 1 &&
              !!L &&
              L[15] > 0.4 &&
              L[14] < L[15],
            '灯罩夜 ' +
              shN +
              ' / 白天 ' +
              shD +
              ' / 关 ' +
              shOff +
              ' · 光强夜 ' +
              iN.toFixed(0) +
              ' / 白天 ' +
              iD.toFixed(2) +
              ' · 光追里灯罩半径 ' +
              (L ? L[15].toFixed(2) : '没有')
          );
        }
        three.night = false;
        three.lightsOn = false;
        applyLightMode();

        /* 1c · 窗台板、有明暗的褶、画背后的软影（几何按户型现算） */
        three.night = false;
        three.lightsOn = false;
        applyLightMode();
        {
          const g = effWalls().find((q) => {
              if (q.t !== 'g') return false;
              const d = entById(q._id);
              return (
                !(d && d.fullHeight) &&
                (d && d.sill != null ? d.sill : 2.2) > 0.6 &&
                Math.hypot(q.x2 - q.x1, q.y2 - q.y1) > 1
              );
            }),
            gd = entById(g._id),
            gf = segFrame(g),
            gk = curtainSide(gd || {}, g),
            off = winWallTh(g) / 2 + 0.07,
            sy = gd && gd.sill != null ? gd.sill : 2.2,
            gx = (g.x1 + g.x2) / 2 + gf.nx * gk * off,
            gz = (g.y1 + g.y2) / 2 + gf.ny * gk * off;
          three.scene.updateMatrixWorld(true);
          const top = down(three.staticGroup, gx, gz, E0 + sy + 1) - E0;
          T(
            'b4-window-sill',
            Math.abs(top - sy) < 0.05,
            '窗台高 ' + sy.toFixed(2) + ' ft，墙面外 2 cm 处往下第一眼碰到 ' + top.toFixed(2)
          );
          const pc = curtainMat('pleat', '#c9b79c').map.image,
            pd = pc.getContext('2d').getImageData(0, 0, pc.width, pc.height).data,
            cols = [];
          for (let x = 0; x < pc.width; x += 4) {
            let v = 0;
            for (let y = 0; y < pc.height; y += 4) v += pd[(y * pc.width + x) * 4 + 1];
            cols.push(v);
          }
          T(
            'b4-curtain-pleats-shaded',
            Math.max(...cols) / Math.min(...cols) > 1.3,
            '褶峰 ÷ 褶谷的亮度 ' + (Math.max(...cols) / Math.min(...cols)).toFixed(2)
          );
          /* 找一块平整的墙（左右 2.6 ft、高 1–7 ft 都是同一个面），画挂上去，量画下沿 6 cm 与 60 cm 处的墙。
             挨面墙找，不从站位朝四个正方向找：墙是斜的户型（个人户型）四个方向都撞不到一面正对着的墙 */
          let hit = null;
          for (const s of effWalls().filter((q) => q.t === 'w' && Math.hypot(q.x2 - q.x1, q.y2 - q.y1) > 6))
            for (const k of [1, -1]) {
              if (hit) break;
              const f = segFrame(s),
                dx = -f.nx * k,
                dz = -f.ny * k,
                cx = (s.x1 + s.x2) / 2 + f.nx * k * 4,
                cz = (s.y1 + s.y2) / 2 + f.ny * k * 4;
              if (!insideFloorPt(cx, cz)) continue;
              const ds = [-2.6, 0, 2.6].flatMap((u) =>
                [1, 3, 5, 7].map((y) => {
                  const h = new THREE.Raycaster(V(cx - dz * u, E0 + y, cz + dx * u), V(dx, 0, dz)).intersectObject(
                    three.staticGroup,
                    true
                  )[0];
                  return h ? h.distance : 1e9;
                })
              );
              if (Math.max(...ds) - Math.min(...ds) < 0.05 && ds[0] > 2.5 && ds[0] < 5)
                hit = { dx, dz, mx: cx + dx * ds[0], mz: cz + dz * ds[0] };
            }
          const mx = hit.mx,
            mz = hit.mz,
            nx = -hit.dx,
            nz = -hit.dz,
            ip = itemSpec({ ref: 'art-wide-a' }),
            o = cm2ft(ip.d) / 2,
            it = {
              uid: 9002,
              ref: 'art-wide-a',
              z: cm2ft(95),
              x: mx + nx * o,
              y: mz + nz * o,
              rot: (Math.atan2(-nx, nz) * 180) / Math.PI,
            };
          state.items = [it];
          sync3D();
          three.aoDirty = 3;
          const y0 = E0 + itemZ(it),
            wall = (dy) => lum(look(V(mx + nx * 2, y0 - dy, mz + nz * 2), V(mx, y0 - dy, mz)));
          const nearL = wall(0.2),
            farL = wall(2);
          state.items = [];
          sync3D();
          three.aoDirty = 3;
          T(
            'b4-wall-art-soft-shadow',
            nearL < farL * 0.96 && nearL > farL * 0.6,
            '画下沿 6 cm 的墙 ' + nearL.toFixed(0) + ' · 60 cm 处 ' + farL.toFixed(0)
          );
        }

        /* 3 · 金属：室内反射屋里（中性），俯瞰仍是窗外全景 */
        const steel = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 1.5, 0.02),
          new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.38, metalness: 1 })
        );
        steel.position.copy(eye);
        three.scene.add(steel);
        const tint = [
          [0, 0, 1],
          [0, 0, -1],
          [1, 0, 0],
          [-1, 0, 0],
        ].map((d) => {
          steel.rotation.y = Math.atan2(d[0], d[2]);
          return look(V(eye.x + d[0], eye.y, eye.z + d[2]), eye);
        });
        three.scene.remove(steel);
        T(
          'scene-metal-neutral-indoors',
          tint.every((c) => c[2] - c[0] <= 12 && lum(c) > 90),
          '不锈钢板朝四个方向的颜色 ' + tint.map((c) => JSON.stringify(f1(c))).join(' ') + '（蓝 − 红 ≤ 12）'
        );

        /* 2 · 接触阴影：同一块地面，柜子贴着的地方比 3 ft 外暗；俯瞰不画、不进光追、不挡点选 */
        state.items = [{ uid: 1, ref: 'storklinta4', x: ctr[0], y: ctr[1], rot: 0 }];
        sync3D();
        const sp = itemSpec(state.items[0]),
          hd = cm2ft(sp.d) / 2;
        const flo = (dz) => lum(look(V(ctr[0], E0 + 4, ctr[1] + hd + dz + 0.01), V(ctr[0], E0, ctr[1] + hd + dz)));
        const nearL = flo(0.12),
          farL = flo(3);
        const aoOf = () => {
          const l = [];
          three.scene.traverse((o) => {
            if (o.isMesh && o.userData.ao) l.push(o);
          });
          return l;
        };
        const ao = aoOf(),
          sh = (o) => {
            for (let q = o; q; q = q.parent) if (!q.visible) return false;
            return true;
          };
        const inFp = ao.filter(sh).length,
          safe = ao.every((o) => o.userData.ptSkip && !o.castShadow);
        const hits = new THREE.Raycaster(V(ctr[0], E0 + 4, ctr[1] + hd + 0.12), V(0, -1, 0)).intersectObjects(
          ao,
          false
        ).length;
        /* 挪开：影子跟着走，原来的地方恢复 */
        state.items[0].x += 6;
        sync3D();
        const nearO = flo(0.12),
          farO = flo(3); // 同一处地面、柜子不在：木纹深浅不算数
        state.items[0].x -= 6;
        sync3D();
        T(
          'scene-contact-shadow-under-furniture',
          nearL < nearO * 0.88 && nearL > nearO * 0.4 && Math.abs(farL - farO) < 3,
          sp.name +
            '：贴着柜脚的地面 ' +
            nearO.toFixed(0) +
            ' → ' +
            nearL.toFixed(0) +
            ' · 3 ft 外 ' +
            farO.toFixed(0) +
            ' → ' +
            farL.toFixed(0)
        );
        setView('doll');
        await wait(150);
        const inDoll = aoOf().filter(sh).length;
        T(
          'scene-contact-shadow-indoors-only',
          ao.length > 0 && inFp > 0 && inDoll === 0 && safe && hits === 0,
          '软影片：室内 ' + inFp + ' 片 · 俯瞰 ' + inDoll + ' 片 · 不进光追 / 不投影 ' + safe + ' · 点选碰到 ' + hits
        );

        /* 墙上的软影片在窗两侧的接缝不能断（窗台墙 / 过梁与整墙厚薄不同，断了就是一道竖亮条）：贴着天花下 0.15 ft 横着扫过接缝 */
        {
          setView('fp');
          state.items = [];
          sync3D();
          if (typeof aoSync === 'function') aoSync();
          const wall = aoOf().filter((o) => o.userData.aoKind === 'wall');
          three.scene.updateMatrixWorld(true);
          let n = 0;
          const miss = [];
          for (const s of effWalls()) {
            const w = s.t === 'g' ? entById(s._id) : null;
            if (!w || w.fullHeight) continue;
            const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1),
              u = [(s.x2 - s.x1) / L, (s.y2 - s.y1) / L];
            for (const at of [0, L]) {
              const gap = [1, -1].map((k) => {
                let m = 0;
                for (let t = -0.3; t <= 0.3; t += 0.03) {
                  const x = s.x1 + u[0] * (at + t),
                    z = s.y1 + u[1] * (at + t),
                    nx = -u[1] * k,
                    nz = u[0] * k,
                    hit = [];
                  const rc = new THREE.Raycaster(
                    V(x + nx * 0.6, E0 + CEIL_H - 0.15, z + nz * 0.6),
                    V(-nx, 0, -nz),
                    0,
                    0.59
                  );
                  for (const o of wall) THREE.Mesh.prototype.raycast.call(o, rc, hit);
                  const solid = rc.intersectObject(three.staticGroup, true).find((h) => !h.object.material.transparent);
                  // 影片在、但被更厚的窗台墙盖住也算断：第一眼碰到的要是它
                  if (!hit.length || (solid && solid.distance < Math.min(...hit.map((h) => h.distance)) - 1e-4)) m++;
                }
                return m;
              });
              n++;
              if (Math.min(...gap) > 1) miss.push(s._id + ':' + gap.join('/'));
            }
          }
          T(
            'scene-wall-shade-unbroken-at-windows',
            wall.length > 0 && n > 0 && miss.length === 0,
            n + ' 处窗边接缝' + (miss.length ? '，断开：' + miss.slice(0, 4).join(' ') : '，软影都连着')
          );
        }

        /* 4 · 床品：带床垫的成人床有枕头（床头那头鼓起来）和垂边的被子，占地一分不多；光床架照旧 */
        const bedOf = (id) => {
          const s = catalogAll().find((x) => x.id === id),
            g = furn3D({ uid: 1, ref: id, x: 0, y: 0, rot: 0 }, s);
          g.updateMatrixWorld(true);
          const b = new THREE.Box3().setFromObject(g),
            w = cm2ft(s.w),
            d = cm2ft(s.d);
          const mid = down(g, 0.3, d * 0.2);
          let pil = 0;
          for (let z = -d / 2 + 0.55; z < -d / 2 + 1.7; z += 0.08)
            for (const x of [-0.22, 0.22]) pil = Math.max(pil, Math.min(down(g, w * x, z), 9));
          return {
            id,
            s,
            mid,
            pil,
            w: b.max.x - b.min.x,
            d: b.max.z - b.min.z,
            h: b.max.y - b.min.y,
            tri: triCount(g),
            side: down(g, w / 2 - 0.12, d * 0.2),
          };
        };
        const TOPS = {
          malm_qm: 48,
          malm_km: 48,
          gullaberg_qm: 36,
          songesand_qm: 36,
          idanas_qm: 66,
          'bed-metal-q': 44,
          'bed-metal-f': 44,
        };
        const badB = [];
        for (const [id, top] of Object.entries(TOPS)) {
          const b = bedOf(id),
            frame = /m$/.test(id) ? bedOf(id.replace(/m$/, '')) : null;
          const okFoot = frame
            ? b.w <= frame.w + 0.003 && b.d <= frame.d + 0.003 && b.h <= frame.h + 0.003
            : b.w <= cm2ft(b.s.w) + 0.01 && b.d <= cm2ft(b.s.d) + 0.01 && b.h <= cm2ft(b.s.h) + 0.01;
          const okDuv = b.mid - cm2ft(top) > 0.08 && b.mid - cm2ft(top) < 0.4,
            okPil = b.pil - b.mid > 0.15;
          const okTri = !frame || b.tri - frame.tri < 4500;
          if (!(okFoot && okDuv && okPil && okTri))
            badB.push(
              id +
                ' 被子 +' +
                (b.mid - cm2ft(top)).toFixed(2) +
                ' 枕头 +' +
                (b.pil - b.mid).toFixed(2) +
                ' 占地 ' +
                okFoot +
                ' 三角形 ' +
                b.tri
            );
        }
        T(
          'scene-beds-have-bedding',
          badB.length === 0,
          badB.length ? badB.join('；') : Object.keys(TOPS).length + ' 张床都有枕头 + 被子，不超出占地'
        );
        const bare = ['malm_q', 'gullaberg_q', 'songesand_q', 'idanas_q']
          .map((id) => bedOf(id))
          .filter((b) => b.mid > cm2ft(48));
        T(
          'scene-bare-frames-stay-bare',
          bare.length === 0,
          bare.length ? '有床品：' + bare.map((b) => b.id).join() : '光床架 4 款照旧没有床垫 / 床品'
        );

        /* 5 · 浴缸：从正上方看进去是空的；6 · 台盆柜：按宽度分门 / 抽屉、龙头是弯嘴、台下盆有深度 */
        state.items = [];
        const put = (o) => {
          DOC.fixtures = [Object.assign({ id: 'fxScene', rot: 0 }, o)];
          geoChanged();
          buildStatic3D();
          three.scene.updateMatrixWorld(true);
        };
        const [X, Z] = ctr,
          S0 = () => three.staticGroup;
        put({ t: 'tub', form: 'free', x1: X, y1: Z, x2: X + 5.6, y2: Z + 2.6 });
        const free = down(S0(), X + 2.8, Z + 1.0, E0 + 5) - E0,
          freeRim = Math.max(...[0.03, 0.06, 0.09, 0.12].map((k) => down(S0(), X + 2.8, Z + k, E0 + 5) - E0));
        put({ t: 'tub', fa: 'W', x1: X, y1: Z, x2: X + 5, y2: Z + 2.6 });
        const alc = down(S0(), X + 2.5, Z + 1.0, E0 + 5) - E0,
          alcRim = down(S0(), X + 2.5, Z + 0.05, E0 + 5) - E0;
        T(
          'scene-tubs-are-hollow',
          freeRim > 1.6 && free > 0.1 && free < 0.8 && alcRim > 1.5 && alc > 0.1 && alc < 0.8,
          '独立缸：沿 ' +
            freeRim.toFixed(2) +
            ' / 缸底 ' +
            free.toFixed(2) +
            ' · 嵌入缸：沿 ' +
            alcRim.toFixed(2) +
            ' / 缸底 ' +
            alc.toFixed(2) +
            ' ft'
        );
        const van = (wcm) => {
          const w = cm2ft(wcm),
            d = 1.8;
          put({ t: 'vanity', form: 'under', wcm, x1: X, y1: Z, x2: X + w, y2: Z + d });
          /* 站在柜前沿 x 扫一遍：碰到面板后面的缝（比面板深 ≥ 1 cm）算一道 */
          const line = (axis, at, lo, hi) => {
            let gaps = 0,
              inGap = true;
            for (let t = lo; t < hi; t += 0.012) {
              const o = axis === 'x' ? V(X + t, E0 + at, Z + d + 2) : V(X + at, E0 + t, Z + d + 2);
              const h = new THREE.Raycaster(o, V(0, 0, -1)).intersectObject(S0(), true)[0];
              const g = !!h && h.point.z < Z + d - 0.03;
              if (g && !inGap) gaps++;
              inGap = g;
            }
            return gaps;
          };
          const two = wcm >= 120,
            bx = two ? w * 0.25 : w / 2;
          return {
            v: line('x', 1.0, 0.15, w - 0.15),
            h: two ? line('y', w / 2 - 0.3, 0.6, 2.4) : 0,
            bowl: down(S0(), X + bx, Z + d * 0.62, E0 + 5) - E0,
            spout: down(S0(), X + bx, Z + 0.16 + 0.3, E0 + 5) - E0,
          };
        };
        const v60 = van(60),
          v150 = van(150),
          v300 = van(300);
        T(
          'scene-vanity-fronts-by-width',
          v60.v === 1 && v150.v >= 4 && v300.v > v150.v && v150.h >= 2,
          '竖缝：60 cm ' +
            v60.v +
            ' · 150 cm ' +
            v150.v +
            ' · 300 cm ' +
            v300.v +
            ' 道；150 cm 中间那摞抽屉的横缝 ' +
            v150.h +
            ' 道'
        );
        T(
          'scene-vanity-bowl-and-gooseneck',
          v150.bowl < 2.6 && v150.bowl > 2.1 && v150.spout > 3.1 && v60.bowl < 2.6 && v60.spout > 3.1,
          '盆底高 ' + v150.bowl.toFixed(2) + '（台面 2.79）· 离墙 14 cm 处龙头嘴高 ' + v150.spout.toFixed(2) + ' ft'
        );
      } catch (e) {
        T('scene-look-section', false, 'EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
      }
      state.items = keepI;
      DOC.fixtures = keepF;
      three.night = nt0;
      three.lightsOn = on0;
      geoChanged();
      buildStatic3D();
      sync3D();
      setView(cm0);
      three.cam.position.copy(pos0);
      three.cam.fov = fov0;
      three.cam.near = near0;
      three.cam.updateProjectionMatrix();
      applyLightMode();
      await wait(150);
    }
    // ===== S12：钢框窗（窗实体的 steel 标志）→ 3D 黑钢梁 =====
    {
      const BLACK = 0x17181b;
      const bbB = () => {
        const b = new THREE.Box3();
        three.staticGroup.traverse((o) => {
          if (o.isMesh && o.material && o.material.color && hexNum(o.material) === BLACK) b.expandByObject(o);
        });
        return b;
      };
      const has = (b, p) =>
        p[0] >= b.min.x - 0.02 &&
        p[0] <= b.max.x + 0.02 &&
        p[1] >= b.min.y - 0.02 &&
        p[1] <= b.max.y + 0.02 &&
        p[2] >= b.min.z - 0.02 &&
        p[2] <= b.max.z + 0.02;
      const w12 = pushUserWindow(20, 20, 26, 20, 9);
      w12.steel = true;
      buildStatic3D();
      await wait(120);
      const bb1 = bbB(),
        mid = [23, CEIL_H / 2, 20];
      T(
        's12-3d-steel-post-at-window',
        has(bb1, mid),
        '黑梁桶 x[' +
          bb1.min.x.toFixed(2) +
          ',' +
          bb1.max.x.toFixed(2) +
          '] y[' +
          bb1.min.y.toFixed(2) +
          ',' +
          bb1.max.y.toFixed(2) +
          '] z[' +
          bb1.min.z.toFixed(2) +
          ',' +
          bb1.max.z.toFixed(2) +
          '] · 窗中点 (23, ' +
          (CEIL_H / 2).toFixed(1) +
          ', 20)'
      );
      DOC.windows = DOC.windows.filter((x) => x.id !== w12.id);
      buildStatic3D();
      await wait(120);
      const bb2 = bbB();
      T(
        's12-3d-steel-removed',
        !(bb2.max.x >= 22.9 && bb2.min.x <= 23.1 && bb2.min.z <= 20.02 && bb2.max.z >= 19.98),
        '移除后 x[' +
          bb2.min.x.toFixed(2) +
          ',' +
          bb2.max.x.toFixed(2) +
          '] z[' +
          bb2.min.z.toFixed(2) +
          ',' +
          bb2.max.z.toFixed(2) +
          ']'
      );
    }
    // ===== bug 猎 #9：导入户型的柱（column 实体）必须在 3D 立起来 =====
    // 导入的实心块填充色是管线固定的 #8a919c，不是内置户型的 #0c0d0f/#15171a。
    // 旧代码只按填充色认结构块 → 导入的柱子 2D 有、3D 没有（探针实测 wallish=0）。
    {
      const WALL = 0xd8d5d0; // matWall
      const vWall = () => {
        let v = 0;
        three.staticGroup.traverse((o) => {
          if (o.isMesh && o.material && o.material.color && hexNum(o.material) === WALL)
            v += o.geometry.attributes.position.count;
        });
        return v;
      };
      // 水平射线（在接近层高的地方）：柱在不在，一测就知（比包围盒可靠）
      const rc = new THREE.Raycaster();
      const rayDist = () => {
        three.staticGroup.updateMatrixWorld(true);
        rc.set(new THREE.Vector3(CX3 - 2, CEIL_H * 0.9, CY3), new THREE.Vector3(1, 0, 0));
        const h = rc.intersectObject(three.staticGroup, true);
        return h.length ? h[0].distance : Infinity;
      };
      const w0 = vWall();
      const d0 = rayDist();
      const half = 0.5;
      const s9 = {
        id: SCHEMA.Project.nextId(DOC, 'solid'),
        name: '柱',
        geom: {
          t: 'poly',
          pts: [
            [CX3 - half, CY3 - half],
            [CX3 + half, CY3 - half],
            [CX3 + half, CY3 + half],
            [CX3 - half, CY3 + half],
          ],
        },
        fill: '#8a919c', // 导入管线的填充色（不是内置结构块的填充色）
        column: true, // 图纸把它读成柱 → 3D 必须立到顶
        src: 'user',
        userIndex: nextUserIndex('solids'),
      };
      DOC.solids.push(s9);
      buildStatic3D();
      await wait(150);
      const dw = vWall() - w0;
      const d1 = rayDist();
      T(
        's9-3d-imported-column-extrudes',
        dw >= 30 && Math.abs(d1 - 1.5) < 0.2 && d1 < d0,
        '墙材质顶点增量 ' + dw + ' · 射线命中距离 ' + d1.toFixed(2) + '（期望 1.50，无柱时 ' + d0.toFixed(2) + '）'
      );
      DOC.solids = DOC.solids.filter((x) => x.id !== s9.id);
      buildStatic3D();
      await wait(150);
      const dw2 = vWall() - w0;
      const d2 = rayDist();
      // 移除后必须回到加柱之前的读数（不同户型在这条射线上本来就有别的东西，比如窗头带）
      T(
        's9-3d-imported-column-cleared',
        dw2 === 0 && Math.abs(d2 - d0) < 0.05,
        '移除后增量 ' + dw2 + ' · 射线 ' + d2.toFixed(2) + '（加柱前 ' + d0.toFixed(2) + '）'
      );
    }

    /* ===== 14. S4c：DOC.env 存档面（窗外环境 / 昼夜） ===== */
    {
      const cam0 = three.camMode,
        night0 = three.night,
        preset0 = three.preset,
        env0 = JSON.parse(JSON.stringify(DOC.env || {}));
      /* 存档里的预设只被 validate 要求「是字符串」，不查表（导入一份手改过的户型 JSON 就能带进来，
         将来重命名预设也会让旧存档带上陌生名字）。panorama() 有兜底，
         applyLightMode 的室内分支没有 → 切「室内视角」当场抛异常，顶栏后续按钮全失灵。 */
      three.camMode = 'fp';
      three.night = false;
      three.preset = 'kitchen-view-不存在';
      let threw = null;
      try {
        applyLightMode();
      } catch (e) {
        threw = e.message;
      }
      const ambHex = three.amb.color.getHex();
      const wantAmb = ENV_TINT['seattle-city'].day[0];
      T(
        's4c-lightmode-guards-unknown-preset',
        !threw && ambHex === wantAmb,
        threw ? 'applyLightMode 抛错: ' + threw : 'amb=0x' + ambHex.toString(16) + ' 期望兜底 0x' + wantAmb.toString(16)
      );
      /* 存档侧：脏名字必须在文档进入应用时被洗掉（不靠每个消费端各自兜底）。
         写一份脏存档→走真正的 loadDoc() 读回来→必须落回默认预设。 */
      const dirty = JSON.parse(JSON.stringify(DOC));
      dirty.env = { preset: 'kitchen-view-不存在', mode: 'day' };
      try {
        STORE.set(DOC_KEY, JSON.stringify(dirty));
      } catch (e) {}
      const back = loadDoc();
      T(
        's4c-loadDoc-sanitizes-preset',
        back && back.env && back.env.preset === 'seattle-city' && ENV_TINT[back.env.preset] != null,
        '读回来 = ' + JSON.stringify(back && back.env && back.env.preset)
      );
      saveGeo(); // 把干净的 DOC 写回去，后面段落读到的还是原样
      three.camMode = cam0;
      three.night = night0;
      three.preset = preset0;
      DOC.env = env0;
      applyLightMode();
      buildEnvironment();
      applyBackdrop();
      T(
        's4c-env-restored-after-probe',
        three.preset === preset0 && DOC.env.preset === preset0 && three.amb.color.getHex() !== undefined,
        'preset=' + three.preset
      );
    }
    /* ── S10 目录扩展协议（R8-5K）：内置目录体检 + 包导入 → 生效 → 移除 ─────────────
       这一段的判据全部来自「条目出文件之后」的对外契约，与户型无关（plan-independent）。 */
    {
      const CP = window.MINIDEN_CATALOG;
      const baseN = CATALOG.length;
      const demoPack = {
        pack: 'bench-pack',
        name: 'bench 目录包',
        version: 1,
        entries: [
          {
            id: 'bench-st-0',
            cat: '茶几 / 边几',
            name: 'bench · 通用回退边几',
            w: 45,
            d: 45,
            h: 50,
            kind: 'sideTable',
            price: 39,
            color: '#c8b79a',
            wood: 'oak',
          },
          {
            id: 'bench-st-1',
            cat: '茶几 / 边几',
            name: 'bench · 包内建模边几',
            w: 42,
            d: 42,
            h: 52,
            kind: 'sideTable',
            model: 'bench-tray',
            price: 59,
            color: '#2f3134',
            color2: '#c9a575',
          },
        ],
        models: {
          'bench-tray':
            "(C)=>{const cm=C.cm,T=C.THREE;const dark=C.M(C.col,{rough:.55,metal:.15,plastic:true});const wood=C.M(C.col2||0xC9A575,{wood:'oak',rough:.5,clear:.25});" +
            'const R=cm(21),topH=cm(48),th=cm(2.2);' +
            'const top=new T.Mesh(new T.CylinderGeometry(R,R*0.94,th,40),wood);top.position.y=topH;C.g.add(top);' +
            'const lip=new T.Mesh(new T.TorusGeometry(R*0.94,cm(0.9),8,40),dark);lip.rotation.x=Math.PI/2;lip.position.y=topH+th/2+cm(0.6);C.g.add(lip);' +
            'for(let i=0;i<3;i++){const a=i*Math.PI*2/3+Math.PI/6;C.cyl(cm(1.1),cm(0.8),topH,dark,Math.cos(a)*R*0.72,0,Math.sin(a)*R*0.72,12);}' +
            'C.g.updateMatrixWorld(true);return C.g;}',
        },
      };

      /* 关 0：内置目录必须过自己的 schema（协议生效的前提：内置是那份「参照实现」） */
      let cpErr = 0,
        cpWarn = 0,
        cpFirst = '';
      for (const sp of CATALOG) {
        const r = CP.validateEntry(sp);
        for (const i of r.issues) {
          if (i.level === 'error') cpErr++;
          else cpWarn++;
          if (!cpFirst) cpFirst = sp.id + ' ' + i.field + ' ' + i.message;
        }
      }
      T(
        'cat-schema-builtin-clean',
        cpErr === 0 && cpWarn === 0,
        CATALOG.length + ' 条内置目录 · 错误 ' + cpErr + ' · 提醒 ' + cpWarn + (cpFirst ? ' · ' + cpFirst : '')
      );

      /* 关 1：校准 / bench / #ui: 页面按定义不加载包（§1.1：包内容是不可控数据，
         绝不能进 calib 的像素基线） */
      T(
        'cat-pack-excluded-from-calib-pages',
        noHydratePage() === true && packDocs.size === 0 && packEntries.length === 0,
        'noHydratePage()=' + noHydratePage() + ' · 启动时已加载包 ' + packDocs.size + ' 个'
      );

      /* 关 2：包校验 —— 合法包通过 */
      const pkOk = validatePackJSON(JSON.stringify(demoPack));
      T(
        'cat-pack-validate-accepts',
        pkOk.ok &&
          !!pkOk.pack &&
          pkOk.pack.entries.length === 2 &&
          pkOk.entryIssues.filter((i) => i.level === 'error').length === 0,
        'ok=' +
          pkOk.ok +
          ' 条目 ' +
          (pkOk.pack ? pkOk.pack.entries.length : 0) +
          ' 模型 ' +
          Object.keys(pkOk.pack ? pkOk.pack.models : {}).length
      );

      /* 关 3：包层坏（包 id 非法 / 占用内置命名空间）→ 整包不加载 */
      const pkBadId = validatePackJSON(JSON.stringify({ ...demoPack, pack: 'bad id' }));
      const pkBuiltin = validatePackJSON(JSON.stringify({ ...demoPack, pack: 'builtin' }));
      const pkNotJson = validatePackJSON('{ 这不是 JSON');
      T(
        'cat-pack-validate-rejects-pack-level',
        !pkBadId.ok && !pkBuiltin.ok && !pkNotJson.ok,
        '非法 id ' + !pkBadId.ok + ' · 占用 builtin ' + !pkBuiltin.ok + ' · 非 JSON ' + !pkNotJson.ok
      );

      /* 关 4：条目层坏只拒收那几条（一个 99999cm 的笔误不该毁掉其余条目） */
      const pkMixed = validatePackJSON(
        JSON.stringify({
          ...demoPack,
          entries: [
            demoPack.entries[0],
            { ...demoPack.entries[1], id: 'bench-bad', w: 99999 },
            { ...demoPack.entries[0], id: 'bench-st-2' },
          ],
        })
      );
      T(
        'cat-pack-entry-error-not-poison-pack',
        pkMixed.ok &&
          pkMixed.pack.entries.length === 2 &&
          pkMixed.entryIssues.some((i) => i.level === 'error' && i.where === 'bench-bad'),
        '可用 ' +
          (pkMixed.pack ? pkMixed.pack.entries.length : 0) +
          ' / 3 · 拒收 bench-bad ' +
          pkMixed.entryIssues.filter((i) => i.level === 'error').length +
          ' 条'
      );

      /* 关 5：导入 → 目录真的多出来了，卡片在界面上看得见（几何 + 遮挡两层探针，§8.4） */
      /* 走的是界面导入真正用的那两个函数（addPackDoc + revealCatalogEntries）；
         确认框那一段（选文件 → 确认 → 提交）由 E2E 的 catalog-pack 流程用真实文件选择覆盖。 */
      const pkRes = addPackDoc(pkOk.pack, { persist: false });
      revealCatalogEntries(pkOk.pack.entries.map((e) => e.id));
      await wait(300);
      const pkTotal = catalogAll().length;
      const pkPh = catList.querySelector('.ph[data-thumb="bench-st-1"]');
      const pkCard = pkPh ? pkPh.closest('.catCard') : null;
      const pkRect = pkCard ? pkCard.getBoundingClientRect() : null;
      const pkHit =
        pkRect && pkRect.width > 0
          ? document.elementFromPoint(pkRect.left + pkRect.width / 2, pkRect.top + pkRect.height / 2)
          : null;
      const pkTag = pkCard ? !!pkCard.querySelector('.packTag') : false;
      T(
        'cat-pack-add-applies',
        pkRes.errs.length === 0 &&
          !pkRes.limit &&
          pkTotal === baseN + 2 &&
          !!pkCard &&
          !!pkRect &&
          pkRect.width >= 8 &&
          !!pkHit &&
          (pkHit === pkCard || pkCard.contains(pkHit)) &&
          pkTag,
        '目录 ' +
          baseN +
          ' → ' +
          pkTotal +
          ' · 卡片 ' +
          (pkRect ? Math.round(pkRect.width) + '×' + Math.round(pkRect.height) : '不存在') +
          ' · 中心命中 ' +
          (pkHit ? pkHit.className || pkHit.tagName : '-') +
          ' · 包标记 ' +
          pkTag
      );

      /* 关 6：包里的建模代码走的是同一条建模管线 —— 占地填充率 92%~102%、贴地、重心归零
         （内置目录的硬约束对包同样生效，不能因为「是外部代码」就放水） */
      const pkFill = (id) => {
        const sp = catalogAll().find((c) => c.id === id);
        const g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp);
        g.updateMatrixWorld(true);
        const bb = new THREE.Box3();
        let meshes = 0;
        g.traverse((o) => {
          if (o.isMesh && o.geometry) {
            meshes++;
            const p = o.geometry.attributes.position,
              v = new THREE.Vector3();
            for (let i = 0; i < p.count; i++) {
              v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
              bb.expandByPoint(v);
            }
          }
        });
        const sz = new THREE.Vector3(),
          ct = new THREE.Vector3();
        bb.getSize(sz);
        bb.getCenter(ct);
        return {
          meshes,
          fx: sz.x / cm2ft(sp.w),
          fy: sz.y / cm2ft(sp.h),
          fz: sz.z / cm2ft(sp.d),
          miny: bb.min.y,
          cx: ct.x,
          cz: ct.z,
        };
      };
      const pkModel = pkFill('bench-st-1');
      const pkOk6 =
        pkModel.meshes >= 3 &&
        [pkModel.fx, pkModel.fy, pkModel.fz].every((v) => v >= 0.92 && v <= 1.02) &&
        pkModel.miny > -0.02 &&
        Math.abs(pkModel.cx) < 0.01 &&
        Math.abs(pkModel.cz) < 0.01;
      T(
        'cat-pack-model-honours-footprint',
        pkOk6,
        '包内建模 ' +
          pkModel.meshes +
          ' mesh · 填充率 ' +
          pkModel.fx.toFixed(3) +
          '/' +
          pkModel.fy.toFixed(3) +
          '/' +
          pkModel.fz.toFixed(3) +
          ' · min.y ' +
          pkModel.miny.toFixed(3) +
          ' · 中心 ' +
          pkModel.cx.toFixed(3) +
          ',' +
          pkModel.cz.toFixed(3)
      );

      /* 关 7：没有 model 的条目退回 kind 通用建模（能建、能贴图，不是空白卡片） */
      const pkGeneric = pkFill('bench-st-0');
      const pkSpec = catalogAll().find((c) => c.id === 'bench-st-0');
      const pkMats = new Set();
      {
        const g = furn3D({ uid: -1, ref: 'bench-st-0', x: 0, y: 0, rot: 0 }, pkSpec);
        g.traverse((o) => {
          if (o.isMesh && o.material) pkMats.add(!!(o.material.map || o.material.normalMap));
        });
      }
      T(
        'cat-pack-generic-fallback-builds',
        pkGeneric.meshes >= 1 && pkMats.size === 1 && pkMats.has(true),
        '通用回退 ' +
          pkGeneric.meshes +
          ' mesh · 填充率 ' +
          pkGeneric.fx.toFixed(3) +
          ' · 材质有贴图 ' +
          [...pkMats].join('/')
      );

      /* 关 8：内置赢 —— 同名模型与同 id 条目都不许被包顶掉（R8-5K 的「不覆盖内置」） */
      const shadowKey = Object.keys(MODELS)[0];
      const clashId = CATALOG[0].id;
      const pkShadow = validatePackJSON(
        JSON.stringify({
          pack: 'bench-shadow',
          entries: [{ id: clashId, cat: 'x', name: '包想顶掉内置条目', w: 30, d: 30, h: 30, kind: 'sideTable' }],
          models: { [shadowKey]: '(C)=>{ C.g.add(new C.THREE.Mesh(new C.THREE.BoxGeometry(1,1,1))); }' },
        })
      );
      const pkShadowRes = addPackDoc(pkShadow.pack, { persist: false });
      const shadowWin = modelFor(shadowKey) === MODELS[shadowKey];
      const entryWin =
        catalogAll().filter((c) => c.id === clashId).length === 1 &&
        catalogAll().find((c) => c.id === clashId).name === CATALOG[0].name;
      const shadowListed = packShadowedModels().some((s) => s.pack === 'bench-shadow' && s.model === shadowKey);
      T(
        'cat-pack-builtin-wins',
        shadowWin && entryWin && shadowListed && !pkShadowRes.limit,
        '模型 ' +
          shadowKey +
          ' 内置赢 ' +
          shadowWin +
          ' · 条目 ' +
          clashId +
          ' 内置赢 ' +
          entryWin +
          ' · 确认框会列出被顶掉的模型 ' +
          shadowListed
      );
      removePackDoc('bench-shadow', { persist: false });

      /* 关 9：模型源码编译失败 → 明说，并且那条退回通用建模（不是静默变成空白卡片） */
      const pkBroken = validatePackJSON(
        JSON.stringify({
          pack: 'bench-broken',
          entries: [
            {
              id: 'bench-brk',
              cat: 'x',
              name: '包内坏模型条目',
              w: 40,
              d: 40,
              h: 40,
              kind: 'sideTable',
              model: 'bench-oops',
            },
          ],
          models: { 'bench-oops': '(C)=>{ this is not javascript' },
        })
      );
      const pkBrokenRes = addPackDoc(pkBroken.pack, { persist: false });
      const pkBrokenErrs = pkBrokenRes.errs;
      const pkBrokenBuild = pkFill('bench-brk');
      T(
        'cat-pack-model-compile-fallback',
        pkBrokenErrs.length === 1 && pkBrokenErrs[0].model === 'bench-oops' && pkBrokenBuild.meshes >= 1,
        '编译失败 ' +
          pkBrokenErrs.length +
          ' 个（' +
          (pkBrokenErrs[0] ? pkBrokenErrs[0].error.slice(0, 40) : '') +
          '）· 条目仍能建模 ' +
          pkBrokenBuild.meshes +
          ' mesh'
      );
      removePackDoc('bench-broken', { persist: false });

      /* 关 10：包跟着文件走（S13 同一条理由：localStorage 不是长期存放）——
         存盘 → 清空内存 → 从注册表读回来 */
      removePackDoc('bench-pack', { persist: false });
      const pkPersistRes = addPackDoc(pkOk.pack, { persist: true });
      packDocs.clear();
      packModelCache.setIndex(new Map());
      packEntries.length = 0;
      const pkReloaded = loadPacksFromStore();
      T(
        'cat-pack-survives-reload',
        pkPersistRes.errs.length === 0 &&
          packDocs.has('bench-pack') &&
          catalogAll().length === baseN + 2 &&
          modelFor('bench-tray') !== null,
        '重启后注册表 ' +
          pkReloaded +
          ' 个包 · 目录 ' +
          catalogAll().length +
          ' 条 · 模型还在 ' +
          (modelFor('bench-tray') !== null)
      );

      /* 关 11：移除包 —— 目录回到基线；已摆放的件不静默消失，
         而且必须还能看见 / 能选 / 能删（以前这里 drawFurniture 直接读 spec.w 崩掉，
         整个 2D 家具层停摆 —— 症状是「删了包以后平面图上的家具全不见了」） */
      addItem('bench-st-1');
      await wait(200);
      const pkPlaced = state.items.length;
      const pkUid = selected;
      let pkThrew = null;
      try {
        removeLoadedPack('bench-pack');
      } catch (e) {
        pkThrew = e.message;
      }
      const pkAfter = state.items.length;
      const pkGhostIt = state.items.find((it) => it.ref === 'bench-st-1');
      const pkKept = pkAfter === pkPlaced && !!pkGhostIt;
      const pkGhost = pkKept ? itemName(pkGhostIt) : '';
      T(
        'cat-pack-remove-honest',
        !pkThrew &&
          catalogAll().length === baseN &&
          packDocs.size === 0 &&
          pkKept &&
          pkGhost === '?' &&
          itemSpec(pkGhostIt) == null,
        '目录回到 ' +
          catalogAll().length +
          ' · 布局件仍在 ' +
          pkAfter +
          ' 件 · 名字显示「' +
          pkGhost +
          '」' +
          (pkThrew ? ' · 移除时抛错: ' + pkThrew : '')
      );

      /* 关 11b：占位符号在 2D 与 3D 里都在（两边不一致 = 用户以为东西消失了） */
      drawFurniture();
      await wait(120);
      const pkGhostG = gFurn.querySelector('[data-uid="' + pkUid + '"]');
      const pkGhostRect = pkGhostG ? pkGhostG.querySelector('rect') : null;
      const pkGhost3D = !!(three && three.furnMap && three.furnMap.get(pkUid));
      T(
        'cat-pack-ghost-visible-2d-3d',
        !!pkGhostG && !!pkGhostRect && +pkGhostRect.getAttribute('width') > 0 && pkGhost3D,
        '2D 占位 ' +
          (pkGhostG ? '有' : '无') +
          ' · rect 宽 ' +
          (pkGhostRect ? pkGhostRect.getAttribute('width') : '-') +
          ' · 3D 占位 ' +
          (pkGhost3D ? '有' : '无')
      );

      /* 关 11c：检视面板如实说明（不崩、不假装它还在卖、也不给一个假价格） */
      selected = pkUid;
      updateProps();
      const pkTitle = document.querySelector('#pTitle').textContent;
      const pkPrice = document.querySelector('#pPrice').textContent;
      T(
        'cat-pack-ghost-props-honest',
        /目录里没有这件/.test(pkTitle) && pkPrice === '—',
        '标题「' + pkTitle + '」· 价格「' + pkPrice + '」'
      );

      /* 关 11d：它仍然可删（删完不留残影） */
      document.querySelector('#pDel').click();
      await wait(120);
      const pkGone = !state.items.some((it) => it.uid === pkUid) && !gFurn.querySelector('[data-uid="' + pkUid + '"]');
      T(
        'cat-pack-ghost-deletable',
        pkGone,
        '删除后布局 ' +
          state.items.length +
          ' 件 · 2D 残留 ' +
          (gFurn.querySelector('[data-uid="' + pkUid + '"]') ? '有' : '无')
      );

      buildCatalog('');
      drawFurniture();
      await wait(150);

      /* 关 12：收尾干净 —— 探针不许漏给后面的断言 */
      T(
        'cat-pack-clean-exit',
        packDocs.size === 0 &&
          packEntries.length === 0 &&
          catalogAll().length === baseN &&
          packShadowedModels().length === 0,
        '包 ' + packDocs.size + ' · 包条目 ' + packEntries.length + ' · 目录 ' + catalogAll().length
      );
    }

    /* ================= 轮㉙：包协议的消费端（跨户型 / 上限 / id 唯一 / 幽灵件归属） =================
       轮㉘ 把协议本身（校验、合并、幽灵件）建起来了；这一轮查的是「协议被谁消费」：
       包是这台浏览器的，家具是每份户型的 —— 移除一个包同时影响所有户型里的件。 */
    {
      const p29Plan = PLAN_ID;
      const p29Base = catalogAll().length;
      const p29Toast = () => {
        const t = document.querySelector('#toast');
        return t ? t.textContent : '';
      };
      const p29Pack = (id, n, models) =>
        CATPACK.validatePack({
          pack: id,
          name: '探针包 ' + id,
          version: 1,
          entries: Array.from({ length: n }, (_, i) => ({
            id: id + '-e' + i,
            cat: '茶几 / 边几',
            name: id + ' 件 ' + i,
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
          })),
          models: models || {},
        });

      /* 19.1 受影响件数必须跨户型统计（只数当前户型会把 3 件说成 2 件） */
      const p29Multi = p29Pack('bench-multi', 1);
      addPackDoc(p29Multi.pack, { persist: false });
      addItem('bench-multi-e0');
      addItem('bench-multi-e0');
      const p29Cur = packPlacedAcross('bench-multi').cur;
      const p29Blank = createBlankPlan();
      await wait(300);
      addItem('bench-multi-e0');
      /* bench 页里 save 是空操作（测试台不许写存档），所以「另一份户型的存档」按真实格式直接写进门面：
         读的那一段（STORE.get + JSON.parse + 按 ref 计数）走的还是真代码。 */
      STORE.set(
        PLANS.itemsKeyFor(p29Plan),
        JSON.stringify({
          geo: GEO_VERSION,
          items: [
            { uid: 9501, ref: 'bench-multi-e0', x: 1, y: 1, rot: 0 },
            { uid: 9502, ref: 'bench-multi-e0', x: 2, y: 2, rot: 0 },
          ],
          customCat: [],
          unit: 'cm',
        })
      );
      const p29Across = packPlacedAcross('bench-multi');
      T(
        'cat29-pack-placed-counts-all-plans',
        p29Cur === 2 && p29Across.cur === 1 && p29Across.other === 2 && p29Across.plans === 1 && p29Across.total === 3,
        '当前户型 ' +
          p29Across.cur +
          ' 件 · 其它户型 ' +
          p29Across.other +
          ' 件（' +
          p29Across.plans +
          ' 份）· 合计 ' +
          p29Across.total +
          ' · 切换前 ' +
          p29Cur +
          ' 件 · 户型 ' +
          PLAN_REG.plans.length +
          ' 份 · 旧存档 ' +
          (STORE.get(PLANS.itemsKeyFor(p29Plan)) || 'null').length +
          'B · 存档写入门禁 ' +
          planArchiveUnknown.size
      );

      /* 19.2 移除提示必须说清它真正做了什么：幽灵件是「显示成灰色占位」，不是「不显示」 */
      const p29RmToast = removeLoadedPack('bench-multi') ? p29Toast() : '';
      T(
        'cat29-remove-toast-covers-all-plans',
        /当前户型 1 件/.test(p29RmToast) &&
          /另外 1 份户型里 2 件/.test(p29RmToast) &&
          /灰色占位/.test(p29RmToast) &&
          !/不再显示/.test(p29RmToast),
        '「' + p29RmToast.replace(/\s+/g, ' ').slice(0, 96) + '」'
      );

      /* 19.3 幽灵件在合计文案与已放置清单里都必须有归属（图上有、清单里没有 = 说不清） */
      const p29TotalsBlank =
        (document.querySelector('#totals').textContent || '') + ' ' + (document.querySelector('#totals').title || ''); // facelift F4：说明在悬停提示里
      const p29RowsBlank = [...document.querySelectorAll('#plRows .plRow')];
      const p29GhostRowsBlank = p29RowsBlank.filter((r) => /目录里没有这件/.test(r.textContent)).length;
      T(
        'cat29-ghost-in-totals-and-list',
        /目录里没有（不计价）/.test(p29TotalsBlank) &&
          p29GhostRowsBlank === state.items.length &&
          p29GhostRowsBlank === 1,
        '合计「' +
          p29TotalsBlank.replace(/\s+/g, ' ').slice(-44) +
          '」· 幽灵行 ' +
          p29GhostRowsBlank +
          '/ 布局 ' +
          state.items.length +
          ' 件'
      );

      /* 19.4 回到原户型：幽灵件同样可见、可从清单里删掉 */
      switchPlan(p29Plan, true);
      await wait(300);
      const p29Rows = [...document.querySelectorAll('#plRows .plRow')];
      const p29GhostRows = p29Rows.filter((r) => /目录里没有这件/.test(r.textContent));
      const p29BeforeDel = state.items.length;
      if (p29GhostRows[0]) p29GhostRows[0].querySelector('.x').click();
      await wait(200);
      T(
        'cat29-ghost-deletable-from-list',
        p29GhostRows.length === 2 && state.items.length === p29BeforeDel - 1,
        '幽灵行 ' + p29GhostRows.length + ' 件 · 清单里删掉一件 → 布局 ' + p29BeforeDel + ' → ' + state.items.length
      );

      /* 19.5 上限必须拒收并说明，不能「内存里装上、注册表里悄悄丢掉」 */
      for (let i = 0; i < CATPACK.MAX_PACKS; i++) addPackDoc(p29Pack('bench-full-' + i, 1).pack, { persist: false });
      const p29Over = p29Pack('bench-over', 1);
      const p29DocsBefore = packDocs.size;
      const p29OverRes = addPackDoc(p29Over.pack, { persist: true });
      const p29OverBlob = STORE.get(CATPACK.packKeyFor('bench-over'));
      T(
        'cat29-pack-limit-refused',
        p29OverRes.limit === true &&
          !packDocs.has('bench-over') &&
          packDocs.size === p29DocsBefore &&
          packRegistry.packs.length === CATPACK.MAX_PACKS &&
          p29OverBlob === null,
        '注册表 ' +
          packRegistry.packs.length +
          '/' +
          CATPACK.MAX_PACKS +
          ' · 第 ' +
          (CATPACK.MAX_PACKS + 1) +
          ' 个拒收 limit=' +
          p29OverRes.limit +
          ' · 存档写了吗 ' +
          (p29OverBlob === null ? '没有' : '写了')
      );

      /* 19.6 不许有「只在内存里、注册表里没有」的幽灵包（刷新就消失、存档键没人引用） */
      const p29Phantom = [...packDocs.keys()].filter((k) => !packRegistry.packs.some((m) => m.pack === k));
      T(
        'cat29-no-phantom-packs',
        p29Phantom.length === 0 && packDocs.size === packRegistry.packs.length,
        '内存 ' + packDocs.size + ' · 注册表 ' + packRegistry.packs.length + ' · 幽灵包 ' + p29Phantom.length
      );
      for (const k of [...packDocs.keys()]) removePackDoc(k, { persist: false });

      /* 19.7 id 是查找键：目录里同 id 的后来者必须被跳过并记下来（否则自制件会被解析成别人的商品） */
      const p29ClashId = CATALOG[0].id;
      state.customCat.push({
        id: p29ClashId,
        cat: '茶几 / 边几',
        name: '撞 id 的自制件',
        w: 90,
        d: 30,
        h: 45,
        kind: 'sideTable',
      });
      const p29DupCount = catalogAll().filter((c) => c.id === p29ClashId).length;
      const p29Winner = (catalogAll().find((c) => c.id === p29ClashId) || {}).name;
      const p29Conflict = catalogIdConflicts.filter((c) => c.id === p29ClashId)[0];
      state.customCat.pop();
      catalogAll();
      T(
        'cat29-catalog-ids-unique',
        p29DupCount === 1 &&
          p29Winner === CATALOG[0].name &&
          !!p29Conflict &&
          /自定义条目/.test(p29Conflict.loser) &&
          catalogIdConflicts.length === 0,
        '同 id 卡片 ' +
          p29DupCount +
          ' 张 · 赢家「' +
          p29Winner +
          '」· 冲突记录 ' +
          (p29Conflict ? p29Conflict.loser : '无')
      );

      /* 19.8 导入布局撞 id：拒收这份文件，而不是把用户的自制件渲染成另一件商品 */
      const p29ItemsBefore = state.items.length;
      /* 真实入口（真 <input type=file> + change 事件）走的是 f.text()：真实 I/O。
         --virtual-time-budget 下虚拟时间跑得比真实 I/O 快，所以「等 40×100ms」在慢机器上
         可能真实时间还没读到文件（CI 的 dist 变体实测就是这样：提示停在上一条）。
         三件事：① 自己先把这份文件读一遍（把真实 I/O 预热）；② 等「期望的那条提示」
         而不是「提示变过」；③ 没等到就重投一次（最多 3 次，只重试这个瞬态特征）。 */
      const p29Feed = async (sel, obj, name, expectRe) => {
        const payload = JSON.stringify(obj);
        let attempts = 0;
        for (let tryN = 0; tryN < 3; tryN++) {
          attempts++;
          const before = p29Toast();
          const file = new File([payload], name, { type: 'application/json' });
          try {
            await file.text();
          } catch (e) {}
          const dt = new DataTransfer();
          dt.items.add(file);
          const inp = document.querySelector(sel);
          inp.files = dt.files;
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          for (let i = 0; i < 40; i++) {
            const now = p29Toast();
            if (now !== before && expectRe.test(now)) return attempts;
            await wait(100);
          }
        }
        return attempts;
      };
      const p29Import = async (obj, expectRe) => p29Feed('#fileJson', obj, '家具布局.json', expectRe);
      const p29TriesClash = await p29Import(
        {
          items: [{ uid: 9001, ref: p29ClashId, x: 1, y: 2, rot: 0 }],
          customCat: [
            { id: p29ClashId, cat: '茶几 / 边几', name: '文件里的自制件', w: 90, d: 30, h: 45, kind: 'sideTable' },
          ],
        },
        /重名/
      );
      T(
        'cat29-import-layout-id-clash-refused',
        state.items.length === p29ItemsBefore && /重名/.test(p29Toast()),
        '布局 ' +
          p29ItemsBefore +
          ' → ' +
          state.items.length +
          ' 件（投递 ' +
          p29TriesClash +
          ' 次）· 「' +
          p29Toast().replace(/\s+/g, ' ').slice(0, 60) +
          '」'
      );

      /* 19.9 导入方案（F3 起：当前这套摆了东西 = 新建一套，不覆盖）：必须说出导进来几件、原来那套在哪（原来一个字的反馈都没有） */
      const p29BeforeN = state.items.length,
        p29Lay0 = LAY.list.length;
      const p29TriesOk = await p29Import(
        {
          items: [
            { uid: 9101, ref: p29ClashId, x: 1, y: 2, rot: 0 },
            { uid: 9102, ref: p29ClashId, x: 3, y: 4, rot: 0 },
          ],
          customCat: [],
        },
        /已导入/
      );
      const p29ImportToast = p29Toast();
      T(
        'cat29-import-layout-tells-what-it-did',
        state.items.length === 2 &&
          (p29BeforeN === 0
            ? new RegExp('家具 0 件 → 2 件').test(p29ImportToast)
            : LAY.list.length === p29Lay0 + 1 && /已导入为新方案.*（2 件）.*原来那套/.test(p29ImportToast)),
        '布局 ' +
          p29BeforeN +
          ' → ' +
          state.items.length +
          ' 件（投递 ' +
          p29TriesOk +
          ' 次）· 「' +
          p29ImportToast.replace(/\s+/g, ' ').slice(0, 70) +
          '」'
      );

      /* 19.10 坏文件不许静默清空布局（原先 items 缺失 → state.items = [] 且没有任何说明） */
      const p29KeepN = state.items.length;
      const p29TriesBad = await p29Import({ notItems: true }, /什么都没改/);
      T(
        'cat29-import-layout-malformed-rejected',
        state.items.length === p29KeepN && /什么都没改/.test(p29Toast()),
        '布局保持 ' +
          state.items.length +
          ' 件（投递 ' +
          p29TriesBad +
          ' 次）· 「' +
          p29Toast().replace(/\s+/g, ' ').slice(0, 40) +
          '」'
      );

      // 收掉导进来的那套方案（两步删除），后面的块（S24c）从「只有一套」开始
      if (LAY.list.length > p29Lay0) {
        deleteLayoutUI();
        deleteLayoutUI();
      }

      /* 19.11 确认框里那句「解析失败 N 个」必须是真的（走真实文件选择路径，不是手工塞 _packPending） */
      const p29Honest = {
        pack: 'bench-honest',
        name: '诚实计数包',
        version: 1,
        entries: [
          { id: 'bench-h-e0', cat: '茶几 / 边几', name: '诚实件', w: 40, d: 40, h: 40, kind: 'sideTable', price: 9 },
        ],
        models: { 'bench-h': '(C)=>{ this is not javascript' },
      };
      let p29ModalTries = 0;
      for (let tryN = 0; tryN < 3; tryN++) {
        p29ModalTries++;
        const packFile = new File([JSON.stringify(p29Honest)], 'broken.json', { type: 'application/json' });
        try {
          await packFile.text();
        } catch (e) {}
        const dt2 = new DataTransfer();
        dt2.items.add(packFile);
        const fp29 = document.querySelector('#filePack');
        fp29.files = dt2.files;
        fp29.dispatchEvent(new Event('change', { bubbles: true }));
        let opened = false;
        for (let i = 0; i < 30; i++) {
          if (document.querySelector('#packModal').style.display === 'flex') {
            opened = true;
            break;
          }
          await wait(100);
        }
        if (opened) break;
      }
      const p29Info = document.querySelector('#packInfo').textContent;
      const p29Claimed = Number((p29Info.match(/解析失败 (\d+) 个/) || [])[1]);
      document.querySelector('#packOk').click();
      await wait(300);
      const p29Actual = packCompileErrors.length;
      T(
        'cat29-confirm-dialog-compile-count-honest',
        p29Claimed === 1 && p29Actual === 1,
        '确认框说「解析失败 ' + p29Claimed + ' 个」· 实际编译失败 ' + p29Actual + ' 个（投递 ' + p29ModalTries + ' 次）'
      );
      removePackDoc('bench-honest', { persist: false });

      /* ================= 20. S10 Phase 2：懒编译 / 内容指纹 / 升级路径 / 两条预算 =================
         为什么这一节必须存在：Phase 1 的包协议「对不对」有 19 节守着；Phase 2 改的是
         什么时候付编译成本、什么时候拒加载、什么时候提醒用户 —— 全是「静默」类改动，
         出问题的表现不是报错，是「建模悄悄退回通用造型」「包悄悄不加载」「场景悄悄变慢」。 */
      const p30ToastText = () => {
        const t = document.querySelector('#toast');
        return t ? t.textContent.replace(/\s+/g, ' ') : '';
      };
      const p30Build = (id) => {
        const sp = catalogAll().find((c) => c.id === id);
        if (!sp) return 0;
        const g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp);
        let tri = 0;
        g.traverse((o) => {
          if (o.isMesh && o.geometry)
            tri += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        });
        return Math.round(tri);
      };
      const p30ModelSrc = (i) => '(C)=>{ C.box(C.w, C.cm(' + (10 + i) + '), C.d, C.m.white, 0, 0, 0); }';
      const p30Lazy = CATPACK.validatePack({
        pack: 'bench-lazy',
        name: '懒编译探针包',
        version: 1,
        entries: Array.from({ length: 30 }, (_, i) => ({
          id: 'bench-lazy-e' + i,
          cat: '茶几 / 边几',
          name: '懒编译件 ' + i,
          w: 40,
          d: 40,
          h: 40,
          kind: 'sideTable',
          price: 9,
          model: 'bench-lazy-m' + i,
        })),
        models: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['bench-lazy-m' + i, p30ModelSrc(i)])),
      });

      /* 20.1 导入路径编译一次（确认框要如实报数），启动路径一律懒编译 */
      const p30Stat0 = packModelCache.stats();
      const p30ImpRes = addPackDoc(p30Lazy.pack, { persist: true });
      const p30AfterImport = packModelCache.stats();
      T(
        'cat30-import-path-precompiles',
        p30ImpRes.errs.length === 0 &&
          packModelCache.residentFor('bench-lazy') === 30 &&
          p30AfterImport.compiled === p30Stat0.compiled,
        '导入后驻留 ' +
          packModelCache.residentFor('bench-lazy') +
          '/30 个模型 · 编译计数增量 ' +
          (p30AfterImport.compiled - p30Stat0.compiled) +
          '（编译结果直接 seed，用到不再编译）'
      );
      packDocs.clear();
      packModelCache.setIndex(new Map());
      packEntries.length = 0;
      const p30Stat1 = packModelCache.stats();
      const p30Loaded = loadPacksFromStore();
      const p30AfterLoad = packModelCache.stats();
      T(
        'cat30-startup-load-compiles-nothing',
        p30Loaded >= 1 &&
          packDocs.has('bench-lazy') &&
          catalogAll().some((c) => c.id === 'bench-lazy-e0') &&
          p30AfterLoad.compiled === p30Stat1.compiled &&
          packModelCache.residentFor('bench-lazy') === 0,
        '刷新装载：包 ' +
          p30Loaded +
          ' 个 · 目录含包条目 · 编译计数增量 ' +
          (p30AfterLoad.compiled - p30Stat1.compiled) +
          '（30 个源码等着被用，驻留 ' +
          packModelCache.residentFor('bench-lazy') +
          '）'
      );
      const p30Fn1 = modelFor('bench-lazy-m0');
      const p30Fn2 = modelFor('bench-lazy-m0');
      const p30AfterUse = packModelCache.stats();
      T(
        'cat30-first-use-compiles-one',
        typeof p30Fn1 === 'function' &&
          p30Fn2 === p30Fn1 &&
          p30AfterUse.compiled === p30AfterLoad.compiled + 1 &&
          packModelCache.residentFor('bench-lazy') === 1,
        '用到第 1 个才编译：编译计数 ' +
          p30AfterLoad.compiled +
          ' → ' +
          p30AfterUse.compiled +
          ' · 驻留 ' +
          packModelCache.residentFor('bench-lazy') +
          ' · 再用是同一个函数对象'
      );

      /* 20.2 坏源码只编译一次：懒编译最怕的是「每次建模都重编译一遍坏东西」 */
      const p30Bad = CATPACK.validatePack({
        pack: 'bench-lazy-bad',
        name: '坏模型懒探针包',
        version: 1,
        entries: [
          {
            id: 'bench-lazy-bad-e',
            cat: '茶几 / 边几',
            name: '坏模型件',
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
            model: 'bench-lazy-bad-m',
          },
        ],
        models: { 'bench-lazy-bad-m': '(C)=>{ this is not javascript (( ' },
      });
      addPackDoc(p30Bad.pack, { persist: false, lazy: true });
      const p30BadBase = packModelCache.stats().compiled;
      modelFor('bench-lazy-bad-m');
      modelFor('bench-lazy-bad-m');
      modelFor('bench-lazy-bad-m');
      const p30BadStats = packModelCache.stats();
      T(
        'cat30-broken-model-compiled-once',
        p30BadStats.compiled === p30BadBase &&
          p30BadStats.failed === 1 &&
          packModelCache.failuresFor('bench-lazy-bad').length === 1,
        '取用 3 次 · 编译次数 +0 · 失败记录 ' +
          p30BadStats.failed +
          ' 条（' +
          packModelCache.failuresFor('bench-lazy-bad')[0].error.slice(0, 28) +
          '）'
      );
      removePackDoc('bench-lazy-bad', { persist: false });

      /* 20.3 驻留上限：用到再多也不会无限涨 */
      const p30CapCache = CATPACK.createModelCache(CATPACK.buildModelIndex([p30Lazy.pack]), { limit: 3 });
      for (let i = 0; i < 30; i++) p30CapCache.get('bench-lazy-m' + i);
      const p30CapStats = p30CapCache.stats();
      T(
        'cat30-resident-capped',
        p30CapStats.resident === 3 && p30CapStats.evicted === 27 && p30CapCache.has('bench-lazy-m29'),
        '用满 30 个 · 驻留 ' +
          p30CapStats.resident +
          '（上限 3）· 淘汰 ' +
          p30CapStats.evicted +
          ' · 全局上限 ' +
          CATPACK.MAX_RESIDENT_MODELS
      );

      /* 20.4 升级路径：同 id 不是「无条件整包替换」 */
      const p30VerPack = (version, n) =>
        CATPACK.validatePack({
          pack: 'bench-ver',
          name: '版本探针包',
          version: version,
          entries: Array.from({ length: n }, (_, i) => ({
            id: 'bench-ver-e' + i,
            cat: '茶几 / 边几',
            name: '版本 ' + version + ' 件 ' + i,
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
          })),
          models: {},
        });
      addPackDoc(p30VerPack(1, 2).pack, { persist: false });
      const p30V1Count = catalogAll().filter((c) => c.id.indexOf('bench-ver-e') === 0).length;
      const p30SameVer = addPackDoc(p30VerPack(1, 3).pack, { persist: false });
      const p30V1After = catalogAll().filter((c) => c.id.indexOf('bench-ver-e') === 0).length;
      T(
        'cat30-same-version-different-content-refused',
        p30SameVer.decision.action === 'reject' &&
          p30V1After === p30V1Count &&
          packDocs.get('bench-ver').entries.length === 2,
        '同版本不同内容 → ' +
          p30SameVer.decision.action +
          '：' +
          p30SameVer.decision.reason +
          ' · 目录仍 ' +
          p30V1After +
          ' 条'
      );
      const p30Up = addPackDoc(p30VerPack(2, 3).pack, { persist: false });
      const p30V2Count = catalogAll().filter((c) => c.id.indexOf('bench-ver-e') === 0).length;
      T(
        'cat30-higher-version-updates',
        p30Up.decision.action === 'update' && p30V2Count === 3 && packDocs.get('bench-ver').version === 2,
        '更高版本 → ' +
          p30Up.decision.action +
          '（' +
          p30Up.decision.reason +
          '）· 目录 ' +
          p30V1Count +
          ' → ' +
          p30V2Count +
          ' 条'
      );
      const p30Same = addPackDoc(p30VerPack(2, 3).pack, { persist: false });
      T(
        'cat30-identical-reimport-is-noop',
        p30Same.decision.action === 'same' &&
          catalogAll().filter((c) => c.id.indexOf('bench-ver-e') === 0).length === 3,
        '同版本同内容 → ' + p30Same.decision.action + '：' + p30Same.decision.reason
      );
      const p30Down = addPackDoc(p30VerPack(1, 2).pack, { persist: false });
      T(
        'cat30-lower-version-refused',
        p30Down.decision.action === 'reject' && packDocs.get('bench-ver').version === 2,
        '降级 → ' + p30Down.decision.action + '：' + p30Down.decision.reason
      );

      /* 20.5 内容指纹：导入时记下，装载时比对；对不上就拒加载，而且不删（还能救） */
      const p30Meta = packMetaOf('bench-ver');
      T(
        'cat30-digest-recorded-on-import',
        !!p30Meta && p30Meta.digest === CATPACK.packDigest(packDocs.get('bench-ver')),
        '注册表指纹 ' + (p30Meta ? p30Meta.digest : '（无）') + ' == 包内容指纹'
      );
      removePackDoc('bench-ver', { persist: false });
      const p30Tamper = p30VerPack(2, 3);
      addPackDoc(p30Tamper.pack, { persist: true });
      const p30Tampered = JSON.parse(JSON.stringify(p30Tamper.pack));
      p30Tampered.entries[0].w = 999; // 存储里的内容被改过（手改文件 / 与另一个包串了键）
      STORE.set(CATPACK.packKeyFor('bench-ver'), JSON.stringify(p30Tampered));
      packDocs.clear();
      packModelCache.setIndex(new Map());
      packEntries.length = 0;
      loadPacksFromStore();
      reportPackDigestMismatch();
      await wait(400);
      const p30Mismatch = packDigestMismatch.filter((x) => x.pack === 'bench-ver');
      const p30Toast = p30ToastText();
      T(
        'cat30-digest-mismatch-refuses-load',
        p30Mismatch.length === 1 &&
          !packDocs.has('bench-ver') &&
          !catalogAll().some((c) => c.id === 'bench-ver-e0') &&
          !!STORE.get(CATPACK.packKeyFor('bench-ver')) &&
          !!packMetaOf('bench-ver'),
        '指纹 ' +
          (p30Mismatch[0] ? p30Mismatch[0].want + ' ≠ ' + p30Mismatch[0].got : '?') +
          ' → 不加载；存储内容与注册表都保留（重新导入还能救）'
      );
      T(
        'cat30-digest-mismatch-tells-user',
        p30Toast.indexOf('不一致') >= 0 && p30Toast.indexOf('没有加载') >= 0 && p30Toast.indexOf('重新导入') >= 0,
        '提示：' + (p30Toast.slice(0, 78) || '（没有提示）')
      );
      STORE.remove(CATPACK.packKeyFor('bench-ver'));
      packRegistry = CATPACK.removePackMeta(packRegistry, 'bench-ver');
      savePackRegistry();
      packDigestMismatch = [];

      /* 20.6 缩略图预算：缓存必须有上限（实测一张 60KB，5,000 条 = 286MB） */
      const p30ThumbIds = [];
      for (let i = 0; i < MAX_THUMB_CACHE + 40; i++) {
        p30ThumbIds.push('bench-thumb-' + i);
        _thumbStore(p30ThumbIds[i], 'data:image/png;base64,PROBE');
      }
      const p30Evicted = _thumbCached(p30ThumbIds[0]);
      const p30Kept = _thumbCached(p30ThumbIds[p30ThumbIds.length - 1]);
      for (const id of p30ThumbIds) _thumbCache.delete(id);
      T(
        'cat30-thumb-cache-capped',
        _thumbCache.size === 0 && p30Evicted === undefined && p30Kept === 'data:image/png;base64,PROBE',
        '写入 ' +
          p30ThumbIds.length +
          ' 张 · 最久没用过的那张已被淘汰 · 上限 ' +
          MAX_THUMB_CACHE +
          ' 张（实测 60KB/张 → 上限约 18MB）'
      );
      T(
        'cat30-thumb-cache-bounded-after-render',
        _thumbCache.size <= MAX_THUMB_CACHE,
        '本 bench 渲过缩略图后缓存 ' + _thumbCache.size + ' 张 ≤ ' + MAX_THUMB_CACHE
      );

      /* 20.7 场景预算与目录规模解耦：目录多 300 条，场景一个三角形都不多 */
      const p30SceneBefore = sceneTriangles();
      const p30Big = CATPACK.validatePack({
        pack: 'bench-wide',
        name: '300 条探针包',
        version: 1,
        entries: Array.from({ length: 300 }, (_, i) => ({
          id: 'bench-wide-e' + i,
          cat: '茶几 / 边几',
          name: '宽目录件 ' + i,
          w: 40,
          d: 40,
          h: 40,
          kind: 'sideTable',
          price: 9,
        })),
        models: {},
      });
      addPackDoc(p30Big.pack, { persist: false });
      const p30SceneAfter = sceneTriangles();
      const p30WideCount = catalogAll().filter((c) => c.id.indexOf('bench-wide-e') === 0).length;
      T(
        'cat30-catalog-size-not-scene-load',
        p30WideCount === 300 && p30SceneAfter === p30SceneBefore && p30SceneBefore > 0,
        '目录 +' +
          p30WideCount +
          ' 条 · 场景三角形 ' +
          p30SceneBefore.toLocaleString('en') +
          ' → ' +
          p30SceneAfter.toLocaleString('en') +
          '（一件没摆就不该多）'
      );
      removePackDoc('bench-wide', { persist: false });

      /* 20.8 超预算必须说，而且不许静默删件（1,200,000 在 headless 里造不出来 → 用 budgetOverride） */
      const p30ItemsBefore = state.items.length;
      const p30Over = sceneBudgetCheck(1); // 预算压到 1 个三角形：当前场景必然超
      await wait(300);
      const p30OverToast = p30ToastText();
      T(
        'cat30-scene-budget-tells-user',
        p30Over.over && p30OverToast.indexOf('三角形') >= 0 && p30OverToast.indexOf('预算') >= 0,
        '场景 ' +
          p30Over.tri.toLocaleString('en') +
          ' 三角形 vs 预算 ' +
          p30Over.budget +
          ' → 提示：' +
          p30OverToast.slice(0, 70)
      );
      T(
        'cat30-scene-budget-drops-nothing',
        state.items.length === p30ItemsBefore && three && three.furnMap && three.furnMap.size === p30ItemsBefore,
        '超预算后布局仍 ' +
          state.items.length +
          ' 件 · 3D 场景仍 ' +
          (three && three.furnMap ? three.furnMap.size : 0) +
          ' 组（只提醒，不删件）'
      );
      const p30Back = sceneBudgetCheck(); // 真实预算：应当回到预算内并重置「只说一次」
      T(
        'cat30-scene-budget-resets-under-limit',
        !p30Back.over && p30Back.budget === MAX_SCENE_TRI,
        '真实预算 ' +
          MAX_SCENE_TRI.toLocaleString('en') +
          ' · 当前 ' +
          p30Back.tri.toLocaleString('en') +
          ' → 不提醒（下次再超还会提醒）'
      );

      /* 20.9 包建模的单件三角形预算只能在用户机器上实测：实测到了就要如实列出 */
      const p30Heavy = CATPACK.validatePack({
        pack: 'bench-heavy',
        name: '重建模探针包',
        version: 1,
        entries: [
          {
            id: 'bench-heavy-h',
            cat: '茶几 / 边几',
            name: '超重件',
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
            model: 'bench-heavy-m',
          },
          {
            id: 'bench-heavy-l',
            cat: '茶几 / 边几',
            name: '轻件',
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
            model: 'bench-light-m',
          },
        ],
        models: {
          'bench-heavy-m':
            '(C)=>{ const m = new C.THREE.Mesh(new C.THREE.PlaneGeometry(0.4, 0.4, 200, 101)); C.g.add(m); }',
          'bench-light-m': '(C)=>{ C.box(C.w, 0.4, C.d, C.m.white, 0, 0, 0); }',
        },
      });
      addPackDoc(p30Heavy.pack, { persist: false });
      const p30HeavyTri = p30Build('bench-heavy-h');
      const p30LightTri = p30Build('bench-heavy-l');
      const p30TriOver = packModelTriOver();
      T(
        'cat30-pack-model-tri-accounted',
        p30TriOver.some((x) => x.model === 'bench-heavy-m') &&
          !p30TriOver.some((x) => x.model === 'bench-light-m') &&
          p30HeavyTri > MAX_ITEM_TRI &&
          p30LightTri < MAX_ITEM_TRI &&
          (packModelTri.get('bench-heavy-m') || 0) === p30HeavyTri,
        '实测超单件预算（' +
          MAX_ITEM_TRI.toLocaleString('en') +
          '）：' +
          p30TriOver.map((x) => x.model + ' ' + x.tri.toLocaleString('en')).join(' · ') +
          ' · 轻件 ' +
          p30LightTri +
          ' 不在名单里（记账 ' +
          (packModelTri.get('bench-light-m') || 0) +
          '）'
      );
      removePackDoc('bench-heavy', { persist: false });
      packModelTri.delete('bench-heavy-m');
      packModelTri.delete('bench-light-m');

      removePackDoc('bench-lazy', { persist: true });
      T(
        'cat30-round30-clean-exit',
        packDocs.size === 0 &&
          packDigestMismatch.length === 0 &&
          packModelCache.residentFor('bench-lazy') === 0 &&
          !packModelTri.has('bench-heavy-m') &&
          !packModelTri.has('bench-light-m') &&
          packModelTriOver().length === 0,
        '探针包清空 · 该包驻留 ' +
          packModelCache.residentFor('bench-lazy') +
          ' · 指纹不一致 ' +
          packDigestMismatch.length +
          ' · 超预算包建模名单 ' +
          packModelTriOver().length
      );

      /* ================= 21. E19 轮㉚：Phase 2 自己的判据被真实使用时 =================
         上限 / 升级判据 / 预编译 seed 都是 Phase 2 新写的「判据」，本节审的是它们在
         另一条路径上会不会自锁、串号或说错话。 */
      const p31Pack = (id, version, n, models, entryModel) =>
        CATPACK.validatePack({
          pack: id,
          name: id,
          version: version,
          entries: Array.from({ length: n }, (_, i) => ({
            id: id + '-e' + i,
            cat: '茶几 / 边几',
            name: id + ' 件 ' + i,
            w: 40,
            d: 40,
            h: 40,
            kind: 'sideTable',
            price: 9,
            ...(entryModel ? { model: entryModel } : {}),
          })),
          models: models || {},
        }).pack;
      const p31Reg0 = packRegistry.packs.length;
      const p31Reload = () => {
        packDocs.clear();
        packModelCache.setIndex(new Map());
        packEntries.length = 0;
        return loadPacksFromStore();
      };

      /* 21.1 满额 32 个包（合法上限）刷新后必须全部加载回来 */
      const p31Ids = Array.from({ length: CATPACK.MAX_PACKS }, (_, i) => 'bench-full-' + i);
      for (const id of p31Ids) addPackDoc(p31Pack(id, 1, 1), { persist: true });
      const p31Before = packDocs.size;
      p31Reload();
      const p31After = p31Ids.filter((id) => packDocs.has(id)).length;
      T(
        'cat31-full-registry-loads-on-startup',
        p31Before === CATPACK.MAX_PACKS && p31After === CATPACK.MAX_PACKS,
        '导入 ' + p31Before + ' 个（上限 ' + CATPACK.MAX_PACKS + '）→ 刷新装载回来 ' + p31After + ' 个'
      );
      const p31Extra = p31Pack('bench-full-extra', 1, 1);
      T(
        'cat31-full-registry-still-refuses-new',
        packLimitHit(p31Extra) === true && packLimitHit(p31Pack(p31Ids[0], 2, 1)) === false,
        '满额时第 33 个新包被拒 · 已登记的包升级不占新名额'
      );
      for (const id of p31Ids) {
        // 清理不能依赖被测代码（旧代码下这 32 个没加载上，removePackDoc 会是空操作）
        removePackDoc(id, { persist: true });
        STORE.remove(CATPACK.packKeyFor(id));
        packRegistry = CATPACK.removePackMeta(packRegistry, id);
      }
      savePackRegistry();

      /* 21.2 跨包同名模型：先到先得，后导入的包不许把先到那份的造型顶掉 */
      const p31Tall = '(C)=>{ C.box(C.w, C.cm(70), C.d, C.m.white, 0, 0, 0); }';
      const p31Low = '(C)=>{ C.box(C.w, C.cm(10), C.d, C.m.white, 0, 0, 0); }';
      const p31A = p31Pack('bench-dupm-a', 1, 1, { 'bench-dup-m': p31Low }, 'bench-dup-m');
      const p31B = p31Pack('bench-dupm-b', 1, 1, { 'bench-dup-m': p31Tall }, 'bench-dup-m');
      const p31H = (id) => {
        const sp = catalogAll().find((c) => c.id === id);
        if (!sp) return -1;
        const g = furn3D({ uid: -1, ref: id, x: 0, y: 0, rot: 0 }, sp);
        const bb = new THREE.Box3().setFromObject(g);
        return Math.round((bb.max.y - bb.min.y) * 30.48 * 10) / 10; // 场景单位 ft → cm
      };
      addPackDoc(p31A, { persist: false });
      const p31HBefore = p31H('bench-dupm-a-e0');
      packCompileErrors = [];
      showPackConfirm(p31B, [], [], 'bench-dupm-b.json');
      const p31Info = document.querySelector('#packInfo').textContent;
      document.querySelector('#packModal').style.display = 'none';
      addPackDoc(p31B, { persist: false });
      const p31HAfter = p31H('bench-dupm-a-e0');
      T(
        'cat31-cross-pack-model-not-hijacked',
        p31HBefore > 0 && Math.abs(p31HAfter - p31HBefore) < 0.6,
        '包 A 的件高 ' + p31HBefore + 'cm → 导入同名模型的包 B 之后 ' + p31HAfter + 'cm（B 的造型是 70cm）'
      );
      removePackDoc('bench-dupm-b', { persist: false });
      const p31HRemoved = p31H('bench-dupm-a-e0');
      T(
        'cat31-cross-pack-model-dialog-honest',
        p31Info.indexOf('已被别的目录扩展包占用') >= 0 &&
          p31Info.indexOf('bench-dupm-a') >= 0 &&
          Math.abs(p31HRemoved - p31HBefore) < 0.6,
        '确认框：' +
          ((p31Info.match(/其中 \d+ 个模型名已被[^：]*/) || [])[0] || '（没提同名模型）') +
          ' · 移除 B 后 A 的件高 ' +
          p31HRemoved +
          'cm'
      );
      removePackDoc('bench-dupm-a', { persist: false });

      /* 21.3 指纹对不上的包：我们告诉用户「重新导入那个包文件」，那条路必须真的走得通 */
      const p31Fp = p31Pack('bench-fp', 1, 2);
      addPackDoc(p31Fp, { persist: true });
      const p31Bad = JSON.parse(JSON.stringify(p31Fp));
      p31Bad.entries[0].w = 777;
      STORE.set(CATPACK.packKeyFor('bench-fp'), JSON.stringify(p31Bad));
      p31Reload();
      const p31Mis = !packDocs.has('bench-fp') && packDigestMismatch.some((x) => x.pack === 'bench-fp');
      const p31Dec =
        typeof packDecisionFor === 'function'
          ? packDecisionFor(p31Fp)
          : CATPACK.packUpdateDecision(packMetaOf('bench-fp'), p31Fp); // 修前的入口判据
      const p31Re = addPackDoc(p31Fp, { persist: true });
      T(
        'cat31-mismatch-reimport-recovers',
        p31Mis &&
          p31Dec.action === 'update' &&
          packDocs.has('bench-fp') &&
          catalogAll().some((c) => c.id === 'bench-fp-e0' && c.w === 40) &&
          !packDigestMismatch.some((x) => x.pack === 'bench-fp'),
        '指纹不一致不加载=' +
          p31Mis +
          ' → 重新导入原文件：入口判据 ' +
          p31Dec.action +
          '（' +
          p31Dec.reason.slice(0, 40) +
          '）· 提交 ' +
          (p31Re.decision ? p31Re.decision.action : '?') +
          ' · 已加载=' +
          packDocs.has('bench-fp')
      );
      p31Reload();
      T(
        'cat31-mismatch-repair-survives-reload',
        packDocs.has('bench-fp') && packDigestMismatch.length === 0,
        '修复后刷新：已加载=' + packDocs.has('bench-fp') + ' · 指纹不一致 ' + packDigestMismatch.length + ' 个'
      );
      removePackDoc('bench-fp', { persist: true });
      STORE.remove(CATPACK.packKeyFor('bench-fp'));
      packRegistry = CATPACK.removePackMeta(packRegistry, 'bench-fp');
      savePackRegistry();
      packDigestMismatch = [];

      /* 21.4 升级时新版本删掉的条目：摆着的件会变灰色占位，确认框与 toast 必须说 */
      addPackDoc(p31Pack('bench-upd', 1, 3), { persist: false });
      const p31Items0 = state.items.length;
      state.items.push({ uid: uidSeq++, ref: 'bench-upd-e2', x: CX3, y: CY3, rot: 0 });
      const p31V2 = p31Pack('bench-upd', 2, 2);
      packCompileErrors = [];
      _packEntryIssues = [];
      showPackConfirm(p31V2, [], [], 'bench-upd-v2.json');
      const p31UInfo = document.querySelector('#packInfo').textContent;
      document.querySelector('#packModal').style.display = 'none';
      _packPending = p31V2;
      commitPendingPack();
      const p31UToast = p30ToastText();
      T(
        'cat31-update-tells-dropped-placed',
        /新版本里没有了 1 条/.test(p31UInfo) &&
          /1 件用的是它们/.test(p31UInfo) &&
          /新版本里没有了 1 条/.test(p31UToast) &&
          packDocs.get('bench-upd').version === 2 &&
          !itemSpec(state.items[state.items.length - 1]),
        '确认框：' +
          ((p31UInfo.match(/新版本里没有了[^：]*/) || [])[0] || '（没提）') +
          ' · toast：' +
          ((p31UToast.match(/新版本里没有了[^—]*/) || [])[0] || '（没提）')
      );
      state.items.length = p31Items0;
      packCompileErrors = [];
      showPackConfirm(p31Pack('bench-upd', 3, 2), [], [], 'bench-upd-v3.json');
      const p31UInfo2 = document.querySelector('#packInfo').textContent;
      document.querySelector('#packModal').style.display = 'none';
      T(
        'cat31-update-no-drop-no-warning',
        p31UInfo2.indexOf('新版本里没有了') < 0 && p31UInfo2.indexOf('版本 2 → 3') >= 0,
        '对照组：v2 → v3 条目不变，确认框不报「没有了」'
      );
      removePackDoc('bench-upd', { persist: false });
      refresh();
      T(
        'cat31-clean-exit',
        packDocs.size === 0 &&
          packRegistry.packs.length === p31Reg0 &&
          (typeof packNotLoaded === 'undefined' || packNotLoaded.size === 0) &&
          state.items.length === p31Items0,
        '探针包清空 · 注册表 ' +
          packRegistry.packs.length +
          ' · 未加载记录 ' +
          (typeof packNotLoaded === 'undefined' ? '-' : packNotLoaded.size)
      );

      /* 19.12 收尾干净：户型回到原来那份，目录回到基线，不留探针包 / 自定义条目 / 未捕获异常 */
      if (PLAN_ID !== p29Plan) switchPlan(p29Plan, true);
      await wait(250);
      if (packDocs.size === 0 && PLANS.planById(PLAN_REG, p29Blank)) {
        switchPlan(p29Blank, true);
        await wait(250);
        deleteCurrentPlan();
        deleteCurrentPlan();
        await wait(300);
      }
      if (PLAN_ID !== p29Plan) switchPlan(p29Plan, true);
      await wait(250);
      try {
        STORE.remove(PLANS.itemsKeyFor(p29Blank));
        STORE.remove(PLANS.docKeyFor(p29Blank));
        STORE.remove(PLANS.itemsKeyFor(p29Plan));
      } catch (e) {}
      buildCatalog('');
      refresh();
      await wait(200);
      T(
        'cat29-clean-exit',
        packDocs.size === 0 &&
          packEntries.length === 0 &&
          catalogAll().length === p29Base &&
          state.customCat.length === 0 &&
          PLAN_ID === p29Plan &&
          window.__E3.length === 0,
        '户型 ' +
          PLAN_ID +
          ' · 包 ' +
          packDocs.size +
          ' · 目录 ' +
          catalogAll().length +
          ' · 未捕获异常 ' +
          window.__E3.length
      );
    }

    /* ===== S23 键鼠统一：3D 俯瞰 / 室内（research/12 §B.4 规则 1 / 6 / 7；K1 / K2） ===== */
    {
      const kd = (k, o) =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}))
        );
      const ku = (k, o) =>
        document.body.dispatchEvent(
          new KeyboardEvent('keyup', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}))
        );
      const near = (a, b, t) => Math.abs(a - b) < (t || 1e-6);
      if (wallEdit.on) document.querySelector('#btnWallEdit').click();
      setView('2d');
      await wait(300);
      if (!state.items.length) addItem(arm.id);
      const it23 = state.items[0];
      selOnly(it23.uid);
      drawFurniture();
      // S23.1 1 / 2 / 3 = 平面图 / 3D 俯瞰 / 室内（从平面图起手）
      kd('2');
      await wait(900);
      const v2 = state.view;
      kd('3');
      await wait(900);
      const v3 = state.view;
      kd('1');
      await wait(300);
      const v1 = state.view;
      T('s23-123-switch-views', v2 === 'doll' && v3 === 'fp' && v1 === '2d', '2→' + v2 + ' · 3→' + v3 + ' · 1→' + v1);

      // S23.2 俯瞰：W = 沿视线（投到地面）往前、目标点一起走；Q = 绕目标往左转 5°、Shift+E = 往右 15°（与室内的 Q / E 同向）
      kd('2');
      await wait(900);
      const t0 = three.controls.target.clone(),
        c0 = three.cam.position.clone();
      const f0 = new THREE.Vector3(t0.x - c0.x, 0, t0.z - c0.z).normalize();
      kd('w');
      await wait(60);
      const dT = three.controls.target.clone().sub(t0),
        dC = three.cam.position.clone().sub(c0);
      const wOk = dT.dot(f0) > 0.1 && Math.abs(dT.y) < 1e-9 && dT.distanceTo(dC) < 1e-6;
      const yawO = () =>
        Math.atan2(three.controls.target.x - three.cam.position.x, three.controls.target.z - three.cam.position.z);
      const dDeg = (a, b) => ((((b - a) * 180) / Math.PI + 540) % 360) - 180;
      const ya = yawO();
      kd('q');
      await wait(60);
      const yb = yawO();
      kd('e', { shiftKey: true });
      await wait(60);
      const yc = yawO();
      T(
        's23-doll-wasd-qe',
        wOk && near(dDeg(ya, yb), 5, 0.01) && near(dDeg(yb, yc), -15, 0.01),
        'W：目标沿视线走 ' +
          dT.dot(f0).toFixed(2) +
          'ft、相机同步=' +
          (dT.distanceTo(dC) < 1e-6) +
          ' · Q ' +
          dDeg(ya, yb).toFixed(2) +
          '° · Shift+E ' +
          dDeg(yb, yc).toFixed(2) +
          '°'
      );

      // S23.3 室内：Q = 原地往左转（偏航 +0.06）；D / 方向键 / R / Delete 不作用于选中的家具（K1：以前 D 一边走一边复制）；Shift = 跑（K2：以前从来没生效）
      kd('3');
      await wait(900);
      selOnly(it23.uid);
      const n0 = state.items.length,
        ix = it23.x,
        iy = it23.y,
        ir = it23.rot || 0;
      const fy0 = three.fpYaw;
      kd('q');
      await wait(60);
      const fyq = three.fpYaw - fy0;
      kd('d');
      kd('ArrowRight');
      kd('r');
      kd('Delete');
      await wait(60);
      ku('d');
      ku('ArrowRight');
      const k1 =
        state.items.length === n0 &&
        state.items.some((i) => i.uid === it23.uid) &&
        it23.x === ix &&
        it23.y === iy &&
        (it23.rot || 0) === ir;
      kd('Shift', { shiftKey: true });
      kd('w', { shiftKey: true });
      const pA = three.cam.position.clone();
      fpStep(1 / 60); // S28-19：步长按 dt 算（这里给一帧 60fps 的 dt）
      const runD = three.cam.position.distanceTo(pA);
      ku('Shift', { shiftKey: false });
      const pB = three.cam.position.clone();
      fpStep(1 / 60);
      const walkD = three.cam.position.distanceTo(pB);
      ku('w');
      T(
        's23-fp-turn-no-furniture-keys-run',
        near(fyq, 0.06, 1e-9) && k1 && walkD > 0.1 && runD > walkD * 2,
        'Q 偏航 +' +
          fyq.toFixed(3) +
          ' · D / → / R / Delete 之后家具 ' +
          (k1 ? '原样' : '被改了') +
          ' · 一步：跑 ' +
          runD.toFixed(2) +
          'ft / 走 ' +
          walkD.toFixed(2) +
          'ft'
      );
      for (const k of ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']) fpKeys[k] = false;
      setView('2d');
      await wait(300);
    }

    /* ===== S23 独立审查钓出的（先红后绿） ===== */
    {
      const kd = (k, o) =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}))
        );
      setView('2d');
      await wait(300);
      if (state.items.length < 2) addItem(arm.id);
      const A = state.items[0],
        B = state.items[1];
      Object.assign(A, { x: CX3 - 3, y: CY3, rot: 0 });
      Object.assign(B, { x: CX3 + 3, y: CY3, rot: 0 });
      selOnly(A.uid);
      drawFurniture();

      // R1 已经在室内时再按 3：站位不变（以前瞬移回进入点、还闪一下「正在更新 3D」）；俯瞰里再按 2：机位不变（以前等于按了 F）
      kd('3');
      await wait(900);
      /* S28e 复核 R1-05：fpStep 从 S28-19 起按 dt 走（不给 dt = 一步都不走）。先真的走开两步，再按 3：
         走开了才测得出「再按 3 = 瞬移回进门点」那个老毛病（不走的话 pA 就是进门点，回去了也看不出来） */
      const pIn = three.cam.position.clone();
      fpKeys.d = true;
      fpStep(1 / 60);
      fpStep(1 / 60);
      fpKeys.d = false;
      const pA = three.cam.position.clone();
      const walked = pA.distanceTo(pIn);
      kd('3');
      await wait(900);
      const stayFp = walked > 0.2 && three.cam.position.distanceTo(pA) < 1e-6;
      kd('2');
      await wait(900);
      three.controls.target.x += 2;
      three.cam.position.x += 2;
      three.controls.update();
      const cA = three.cam.position.clone();
      kd('2');
      await wait(900);
      const stayDoll = three.cam.position.distanceTo(cA) < 1e-6;
      T(
        's23r-same-view-key-keeps-camera',
        stayFp && stayDoll,
        '先走开 ' + walked.toFixed(2) + 'ft · 室内再按 3 站位不变=' + stayFp + ' · 俯瞰再按 2 机位不变=' + stayDoll
      );

      // R2 快捷键面板开着 = 键盘归它：室内按 W 不走、Ctrl+Z 不撤销（以前只挡住了主监听器的后半段）
      kd('3');
      await wait(900);
      kd('?');
      await wait(60);
      kd('w');
      const ringU = undoRing.length,
        ringR = redoRing.length;
      kd('z', { ctrlKey: true });
      await wait(60);
      const walking = !!fpKeys.w,
        ringSame = undoRing.length === ringU && redoRing.length === ringR;
      kd('Escape');
      await wait(60);
      const closed = !keysPanelOpen();
      fpKeys.w = false;
      T(
        's23r-panel-owns-keyboard',
        !walking && ringSame && closed,
        '面板开着按 W：在走=' + walking + ' · Ctrl+Z 撤销环不变=' + ringSame + ' · Esc 关=' + closed
      );

      // R3 俯瞰：选着 A，Shift+拖没选中的 B = 选中 B、锁轴挪（以前不改选择：接着按 Delete / R 作用在 A 上）
      kd('2');
      await wait(900);
      selOnly(A.uid);
      drawFurniture();
      await wait(150);
      const [bx, by] = proj(B.x, 1.2, B.y),
        b0 = [B.x, B.y];
      PE('pointerdown', bx, by, { shiftKey: true });
      await wait(80);
      PE('pointermove', bx + 40, by + 10, { shiftKey: true });
      await wait(80);
      PE('pointermove', bx + 90, by + 22, { shiftKey: true });
      await wait(80);
      PE('pointerup', bx + 90, by + 22, { shiftKey: true, buttons: 0 });
      await wait(120);
      const dB = [B.x - b0[0], B.y - b0[1]];
      T(
        's23r-3d-shift-drag-selects-it',
        selected === B.uid &&
          Math.max(Math.abs(dB[0]), Math.abs(dB[1])) > 0.3 &&
          Math.min(Math.abs(dB[0]), Math.abs(dB[1])) < 1e-9,
        '选中 ' +
          (selected === B.uid ? 'B' : selected === A.uid ? 'A（还是旧的）' : String(selected)) +
          ' · Δ ' +
          dB.map((v) => v.toFixed(2))
      );

      // R4 右键拖「没选中」的家具 = 交给相机平移（不转它：铺了地毯的房间几乎点不到空地）；右键拖选中的 = 转
      selOnly(A.uid);
      drawFurniture();
      await wait(150);
      const rB0 = B.rot || 0;
      const [cx, cy] = proj(B.x, 1.2, B.y);
      PE('pointerdown', cx, cy, { button: 2, buttons: 2 });
      await wait(80);
      PE('pointermove', cx + 80, cy, { button: 2, buttons: 2 });
      await wait(80);
      PE('pointerup', cx + 80, cy, { button: 2, buttons: 0 });
      await wait(120);
      T(
        's23r-3d-right-drag-unselected-no-rotate',
        (B.rot || 0) === rB0 && selected === A.uid,
        'B 转了 ' + ((B.rot || 0) - rB0) + '° · 选中仍是 A=' + (selected === A.uid)
      );

      // R5 WASD 按物理键位认（ev.code）：AZERTY 上 W 那个键打出来是「z」——照样往前走
      const t0 = three.controls.target.clone(),
        c0 = three.cam.position.clone();
      const f0 = new THREE.Vector3(t0.x - c0.x, 0, t0.z - c0.z).normalize();
      kd('z', { code: 'KeyW' });
      await wait(60);
      const fwd = three.controls.target.clone().sub(t0).dot(f0);
      T('s23r-wasd-by-physical-key', fwd > 0.1, 'key=z code=KeyW → 沿视线走 ' + fwd.toFixed(2) + 'ft');
      setView('2d');
      await wait(300);
    }

    /* ===== S24b：目录卡片拖进 3D 俯瞰 = 落在光标下的地面上；室内视角不收 ===== */
    {
      setView('doll');
      await wait(900);
      const spec =
        CATALOG.find((c) => c.kind === 'nightstand') || CATALOG.find((c) => c.w <= 60 && c.d <= 50 && !isLight(c));
      const card = Array.from(document.querySelectorAll('#catalog .catCard')).find((c) =>
        c.querySelector('[data-thumb="' + spec.id + '"]')
      );
      const [gx, gy] = proj(CX3, curElev(), CY3);
      const n0 = state.items.length;
      const dt = new DataTransfer();
      if (card) card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const ov = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
        clientX: gx,
        clientY: gy,
      });
      cv.dispatchEvent(ov);
      cv.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: gx, clientY: gy })
      );
      if (card) card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await wait(150);
      const it = state.items.length === n0 + 1 ? state.items[state.items.length - 1] : null;
      // 室内视角：不收（dragover 不 preventDefault = 浏览器显示「不能放」）
      setCamMode('fp');
      await wait(300);
      if (card)
        card.dispatchEvent(
          new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })
        );
      const ovFp = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
        clientX: gx,
        clientY: gy,
      });
      cv.dispatchEvent(ovFp);
      if (card) card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true }));
      T(
        's24b-drag-card-into-3d',
        !!card &&
          ov.defaultPrevented &&
          !!it &&
          Math.hypot(it.x - CX3, it.y - CY3) < 0.6 &&
          selected === it.uid &&
          !ovFp.defaultPrevented,
        '俯瞰收=' +
          ov.defaultPrevented +
          ' · 落在离光标下地面 ' +
          (it ? Math.hypot(it.x - CX3, it.y - CY3).toFixed(2) + 'ft' : '没放上') +
          ' · 选中=' +
          (it && selected === it.uid) +
          ' · 室内不收=' +
          !ovFp.defaultPrevented
      );
      if (it) state.items.splice(state.items.indexOf(it), 1);
      selOnly(null);
      drawFurniture();
      setView('2d');
      await wait(300);
    }

    /* ===== S24c：在 3D 里切方案 = 家具跟着换（增量同步按 uid：同一个 uid 在两套方案里可以是两件不同的东西） ===== */
    {
      setView('doll');
      await wait(900);
      const sofa = CATALOG.find((c) => c.kind === 'sofa' && c.w <= 230);
      const chair = CATALOG.find((c) => c.kind === 'chair');
      const keep = state.items.slice();
      state.items = [];
      uidSeq = 1;
      addItem(sofa.id, { x: CX3, y: CY3 });
      await wait(150);
      const uS = state.items[0].uid;
      document.querySelector('#layBtn').click();
      await wait(60);
      document.querySelector('#layNew').click();
      await wait(200);
      const emptyIn3D = state.items.length === 0 && three.furnMap.size === 0;
      addItem(chair.id, { x: CX3 + 2, y: CY3 });
      await wait(150);
      const uC = state.items[0].uid;
      const recOf = (u) => three.furnMap.get(u);
      const idOf = (u) => (recOf(u) ? recOf(u).sig.split('|')[0] : '');
      const xOf = (u) => (recOf(u) ? recOf(u).g.position.x : NaN);
      const inL2 = idOf(uC) === chair.id && Math.abs(xOf(uC) - (CX3 + 2)) < 1e-6;
      document.querySelector('#layList .layRow[data-id="L1"]').click();
      await wait(200);
      const inL1 = idOf(uS) === sofa.id && Math.abs(xOf(uS) - CX3) < 1e-6 && three.furnMap.size === 1;
      document.querySelector('#layList .layRow[data-id="L2"]').click();
      await wait(200);
      const backL2 = idOf(uC) === chair.id && Math.abs(xOf(uC) - (CX3 + 2)) < 1e-6 && three.furnMap.size === 1;
      T(
        's24c-switch-layout-in-3d',
        emptyIn3D && uS === uC && inL2 && inL1 && backL2,
        '空白方案 3D 里没家具=' +
          emptyIn3D +
          ' · 两套方案的 uid ' +
          uS +
          '/' +
          uC +
          ' · 方案 2 画的是椅子=' +
          inL2 +
          ' · 切回方案 1 = 沙发、在原位=' +
          inL1 +
          ' · 再切回方案 2 = 椅子=' +
          backL2
      );
      // 收尾：删掉方案 2（两步）、恢复原来的家具、关面板
      document.querySelector('#layDel').click();
      await wait(60);
      document.querySelector('#layDel').click();
      await wait(150);
      document.querySelector('#layBtn').click();
      state.items = keep;
      uidSeq = Math.max(0, ...state.items.map((i) => i.uid || 0), 0) + 1;
      selOnly(null);
      drawFurniture();
      save();
      if (three) sync3D();
      setView('2d');
      await wait(300);
      T('s24c-3d-clean-exit', LAY.list.length === 1, '方案 ' + LAY.list.length + ' 套');
    }

    /* ===== S24e：3D 俯瞰里点目录卡片 = 落在镜头绕着转的那个点附近（以前落在平面图视口的中心：3D 里平移过镜头之后可能根本不在画面里）；
       Ctrl/⌘+V 同一个口径 ===== */
    {
      setView('doll');
      await wait(900);
      const keep = state.items.slice();
      state.items = [];
      const t0 = three.controls.target.clone();
      // 把镜头平移到户型中心偏东 4ft（平面图视口不动）
      const tx = CX3 + 4,
        tz = CY3 + 2;
      three.cam.position.x += tx - t0.x;
      three.cam.position.z += tz - t0.z;
      three.controls.target.set(tx, t0.y, tz);
      three.controls.update();
      await wait(200);
      const vbC = [(vb.x + vb.w / 2) / S, (vb.y + vb.h / 2) / S];
      const spec =
        CATALOG.find((c) => c.kind === 'nightstand') || CATALOG.find((c) => c.w <= 60 && c.d <= 50 && !isLight(c));
      const card = Array.from(document.querySelectorAll('#catalog .catCard')).find((c) =>
        c.querySelector('[data-thumb="' + spec.id + '"]')
      );
      if (card) card.click();
      await wait(150);
      const it = state.items[state.items.length - 1];
      const dT = it ? Math.hypot(it.x - tx, it.y - tz) : 99,
        dV = it ? Math.hypot(it.x - vbC[0], it.y - vbC[1]) : 99;
      // Ctrl/⌘+C → V：粘的那件也在镜头中心附近（找空位：不与第一件叠在一起）
      selOnly(it ? it.uid : null);
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true, cancelable: true })
      );
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', ctrlKey: true, bubbles: true, cancelable: true })
      );
      await wait(150);
      const it2 = state.items.length === 2 ? state.items[1] : null;
      const dT2 = it2 ? Math.hypot(it2.x - tx, it2.y - tz) : 99;
      T(
        's24e-3d-add-and-paste-at-orbit-target',
        !!card && !!it && dT < 2.5 && dV > 3 && !!it2 && dT2 < 4 && (it2.x !== it.x || it2.y !== it.y),
        '点卡片：离镜头中心 ' +
          dT.toFixed(2) +
          'ft · 离平面图视口中心 ' +
          dV.toFixed(2) +
          'ft · 粘贴的那件离镜头中心 ' +
          dT2.toFixed(2) +
          'ft、与第一件不重合=' +
          !!(it2 && (it2.x !== it.x || it2.y !== it.y))
      );
      state.items = keep;
      selOnly(null);
      drawFurniture();
      save();
      three.cam.position.x -= tx - t0.x;
      three.cam.position.z -= tz - t0.z;
      three.controls.target.copy(t0);
      three.controls.update();
      setView('2d');
      await wait(300);
    }

    // ===== S27a：装修里 3D 点选（research/16 §3.1）=====
    // 相机摆到已知位置 → 把世界点投影成屏幕点 → 真实派发 pointerdown / pointerup；断言选中对象 = 平面图语义上的那个对象。
    // 「看得见」用一条独立的射线判（命中距离 ≈ 到目标点的距离），不靠被测的分类逻辑。
    {
      const cv = three.canvas;
      const scr = (x, y, z) => {
        three.cam.updateMatrixWorld(true);
        const v = new THREE.Vector3(x, y, z).project(three.cam),
          r = cv.getBoundingClientRect();
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
      };
      const fire = (type, xy, extra) =>
        cv.dispatchEvent(
          new PointerEvent(
            type,
            Object.assign({ clientX: xy[0], clientY: xy[1], button: 0, bubbles: true, pointerId: 7 }, extra || {})
          )
        );
      const click = async (x, y, z) => {
        const xy = scr(x, y, z);
        fire('pointerdown', xy);
        fire('pointerup', xy);
        await wait(80);
        return xy;
      };
      const look = async (from, to) => {
        three.controls.target.set(to[0], to[1], to[2]);
        three.cam.position.set(from[0], from[1], from[2]);
        three.cam.updateProjectionMatrix();
        three.controls.update();
        await wait(150);
      };
      const visible = (x, y, z) => {
        three.cam.updateMatrixWorld(true);
        const tgt = new THREE.Vector3(x, y, z),
          dir = tgt.clone().sub(three.cam.position),
          dist = dir.length();
        const rc = new THREE.Raycaster(three.cam.position.clone(), dir.normalize());
        const h = rc
          .intersectObjects([three.staticGroup, three.furnGroup], true)
          .filter((q) => q.object.isMesh && q.object.visible)[0];
        return !!h && Math.abs(h.distance - dist) < 0.15;
      };
      const keepItems = state.items.slice();
      state.items = [];
      drawFurniture();
      enterArea('deco');
      setView('doll');
      await wait(900);
      setCamMode('doll');
      const e0 = curElev();
      // ① 地面 → 房间（与 2D 在同一处 pickRoomAt 得到的是同一间）
      const rm = effRooms().find((r) => r.pos && !effFixtures().some((f) => inFxFoot(f, r.pos, 0.3)));
      await look([rm.pos[0], e0 + 18, rm.pos[1] + 0.01], [rm.pos[0], e0, rm.pos[1]]);
      wallEdit.sel = null;
      const floorVis = visible(rm.pos[0], e0 + 0.005, rm.pos[1]);
      await click(rm.pos[0], e0 + 0.005, rm.pos[1]);
      const s1 = wallEdit.sel;
      T(
        's27a-3d-pick-floor-room',
        floorVis && !!s1 && s1.kind === 'room' && s1.id === rm.id,
        '看得见=' + floorVis + ' sel=' + JSON.stringify(s1) + ' 期望 ' + rm.id
      );
      // ② 悬停：描边层有东西、光标旁标签写房间名；离开画布 = 都收掉
      const hv = scr(rm.pos[0], e0 + 0.005, rm.pos[1]);
      fire('pointermove', hv);
      await wait(260); // 标签停 150ms 才出现（materials §a.3）
      const tip = document.querySelector('#pick3dTip');
      const tipOk =
        !!tip && tip.style.display !== 'none' && tip.textContent.indexOf(roomFallbackName(rm) + ' · 地面') >= 0; // 地板是双面材质：法线要翻到迎着射线那侧，不然读成天花
      const hiN = three.pickHi ? three.pickHi.children.length : 0;
      fire('pointerleave', hv);
      await wait(60);
      T(
        's27a-3d-hover-outline-tip',
        tipOk && hiN >= 2 && tip.style.display === 'none',
        '标签=' + (tip && tip.textContent) + ' 描边件数=' + hiN + ' 离开后标签=' + (tip && tip.style.display)
      );
      // ③ 拖（≥5px）= 转视角，不改选中
      wallEdit.sel = null;
      fire('pointerdown', hv);
      fire('pointermove', [hv[0] + 40, hv[1] + 10]);
      fire('pointerup', [hv[0] + 40, hv[1] + 10]);
      await wait(80);
      T('s27a-3d-drag-not-pick', wallEdit.sel === null, 'sel=' + JSON.stringify(wallEdit.sel));
      // ④ 墙面 → 单面墙（a / b 与 roomFaceRuns 的那一面一致）。相机站在房间里、正对这面墙
      const runs = roomFaceRuns(rm)
        .slice()
        .sort((p, q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]));
      let faceOk = false,
        faceInfo = 'no-visible-face';
      for (const c of runs) {
        const m = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2],
          y = e0 + 3;
        const eye = [m[0] + c.n[0] * 2.5, y + 0.6, m[1] + c.n[1] * 2.5];
        if (!ptInPoly([eye[0], eye[2]], rm.poly)) continue;
        await look(eye, [m[0], y, m[1]]);
        if (!visible(m[0] + c.n[0] * 0.002, y, m[1] + c.n[1] * 0.002)) continue;
        wallEdit.sel = null;
        await click(m[0] + c.n[0] * 0.002, y, m[1] + c.n[1] * 0.002);
        const s = wallEdit.sel;
        faceOk =
          !!s && s.kind === 'face' && s.room === rm.id && s.a.join() === c.ea.join() && s.b.join() === c.eb.join();
        faceInfo =
          JSON.stringify(s && { kind: s.kind, room: s.room, a: s.a, b: s.b }) + ' 期望 ' + JSON.stringify([c.ea, c.eb]);
        break;
      }
      T('s27a-3d-pick-wall-face', faceOk, faceInfo);
      // ⑤ 洁具：从正上方点它的顶面 → 选中这件洁具
      const fx = effFixtures().find((f) => f.t === 'toilet' || f.t === 'tub' || f.t === 'vanity');
      if (fx) {
        const cx = (fx.x1 + fx.x2) / 2,
          cz = (fx.y1 + fx.y2) / 2,
          top = e0 + FX_SPAN[fx.t][1] * 0.5;
        await look([cx, e0 + 18, cz + 0.01], [cx, e0, cz]);
        wallEdit.sel = null;
        const hits = pick3DRay({ clientX: scr(cx, top, cz)[0], clientY: scr(cx, top, cz)[1] });
        await click(cx, top, cz);
        const s = wallEdit.sel;
        T(
          's27a-3d-pick-fixture',
          !!s && s.kind === 'fx' && s.id === fx.id,
          fx.t + ' sel=' + JSON.stringify(s) + ' 首个命中高=' + (hits[0] ? (hits[0].point.y - e0).toFixed(2) : '-')
        );
      } else T('s27a-3d-pick-fixture', true, '这个户型没有洁具（跳过）');
      // ⑥ 家具看得见、点不到：选中不变、提示指去「摆家具」
      addItem('tv-55');
      const it = state.items[state.items.length - 1];
      it.x = rm.pos[0];
      it.y = rm.pos[1];
      drawFurniture();
      sync3D();
      await wait(300);
      await look([rm.pos[0], e0 + 18, rm.pos[1] + 0.01], [rm.pos[0], e0, rm.pos[1]]);
      wallEdit.sel = { kind: 'room', id: rm.id };
      const ray = pick3DRay({
        clientX: scr(rm.pos[0], e0 + 1, rm.pos[1])[0],
        clientY: scr(rm.pos[0], e0 + 1, rm.pos[1])[1],
      });
      let onFurn = false;
      if (ray[0]) for (let o = ray[0].object; o; o = o.parent) if (o === three.furnGroup) onFurn = true;
      await click(rm.pos[0], e0 + 1, rm.pos[1]);
      T(
        's27a-3d-furniture-not-pickable',
        onFurn &&
          wallEdit.sel &&
          wallEdit.sel.kind === 'room' &&
          /摆家具/.test(document.querySelector('#wMsg').textContent),
        '射线先打到家具=' +
          onFurn +
          ' sel=' +
          JSON.stringify(wallEdit.sel) +
          ' 提示=' +
          document.querySelector('#wMsg').textContent
      );
      // ⑥b QA Q06：吸管在 3D 里——吸地面；之后悬停照样有标签，悬停到不同类（家具 / 洁具）= 禁止光标 + 「只能粘到同类」；吸管点击不改选中
      state.items = state.items.filter((i) => i !== it);
      drawFurniture();
      sync3D();
      await wait(300);
      await look([rm.pos[0], e0 + 18, rm.pos[1] + 0.01], [rm.pos[0], e0, rm.pos[1]]);
      wallEdit.sel = null;
      document.querySelector('#decoToolSeg button[data-t="pipette"]').click();
      await click(rm.pos[0], e0 + 0.005, rm.pos[1]);
      const gotFloor = PIP.src && PIP.src.cat === 'floor' && wallEdit.sel === null;
      let pipHover = 'no-fixture';
      if (fx) {
        const cx = (fx.x1 + fx.x2) / 2,
          cz = (fx.y1 + fx.y2) / 2;
        await look([cx, e0 + 18, cz + 0.01], [cx, e0, cz]);
        fire('pointermove', scr(cx, e0 + FX_SPAN[fx.t][1] * 0.5, cz));
        await wait(260);
        pipHover =
          cv.style.cursor === 'not-allowed' && /只能粘到同类/.test(document.querySelector('#pick3dTip').textContent)
            ? 'ok'
            : cv.style.cursor + ' / ' + document.querySelector('#pick3dTip').textContent;
      }
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(60);
      T(
        's27-qa1-pipette-3d-hover',
        gotFloor && (pipHover === 'ok' || pipHover === 'no-fixture') && !PIP.on,
        '吸地面=' + gotFloor + ' 悬停异类=' + pipHover + ' 退出=' + !PIP.on
      );
      // ⑥c S28-16 (a)：吸着材质时在 3D 里拖着转视角（≥ 6px）再松手 = 只是转视角：文档与撤销记录都不变；对照：真的单击照样粘贴
      try {
        const other = effRooms().find(
          (r) => r !== rm && r.pos && !r.floor && !effFixtures().some((f) => inFxFoot(f, r.pos, 0.6))
        );
        if (other) {
          const u00 = undoRing.length;
          setRoomFinish(rm, { floor: { mat: 'ashWhite' } }, 's28-16a');
          for (let i = 0; i < 40 && geoDirty3D; i++) await wait(100);
          await look([rm.pos[0], e0 + 18, rm.pos[1] + 0.01], [rm.pos[0], e0, rm.pos[1]]);
          wallEdit.sel = null;
          document.querySelector('#decoToolSeg button[data-t="pipette"]').click();
          await click(rm.pos[0], e0 + 0.005, rm.pos[1]);
          const got = !!PIP.src && PIP.src.cat === 'floor';
          await look([other.pos[0], e0 + 18, other.pos[1] + 0.01], [other.pos[0], e0, other.pos[1]]);
          const u0 = undoRing.length,
            f0 = JSON.stringify(other.floor || null);
          const xy = scr(other.pos[0], e0 + 0.005, other.pos[1]);
          fire('pointerdown', xy, { buttons: 1 });
          fire('pointermove', [xy[0] + 40, xy[1]], { buttons: 1 });
          fire('pointermove', [xy[0] + 3, xy[1]], { buttons: 1 });
          fire('pointerup', [xy[0] + 3, xy[1]]);
          await wait(80);
          const still = JSON.stringify(other.floor || null) === f0 && undoRing.length === u0;
          await look([other.pos[0], e0 + 18, other.pos[1] + 0.01], [other.pos[0], e0, other.pos[1]]);
          await click(other.pos[0], e0 + 0.005, other.pos[1]);
          // 粘到还没识别范围的房间 = 先识别（一步）再粘（一步），所以只要求「多了步数、地面换上了」
          const pasted = !!other.floor && other.floor.mat === 'ashWhite' && undoRing.length > u0;
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await wait(60);
          while (undoRing.length > u00) undoStep();
          await wait(200);
          T(
            's28-16a-pipette-3d-drag-not-paste',
            got && still && pasted && !PIP.on,
            '吸到=' + got + ' 拖 40px 再回来松手：文档与撤销不变=' + still + ' · 对照单击粘贴=' + pasted
          );
        } else T('s28-16a-pipette-3d-drag-not-paste', true, '这个户型只有一个点得到地面的房间（跳过）');
      } catch (e) {
        T('s28-16a-pipette-3d-drag-not-paste', false, 'EXC ' + e.message);
      }
      if (PIP.on) pipSet(false);
      // ⑦ 不在装修里：3D 点击不改编辑层的选中
      enterArea('furn');
      await wait(100);
      wallEdit.sel = null;
      await click(rm.pos[0], e0 + 0.005, rm.pos[1] + 2);
      T('s27a-3d-pick-only-in-deco', wallEdit.sel === null, 'sel=' + JSON.stringify(wallEdit.sel));
      state.items = keepItems;
      drawFurniture();
      setView('2d');
      await wait(300);
    }

    // ===== S28-46：多层户型的 3D 点选 —— 在二层的俯瞰里点一层的窗，不会选中二层同 id 的窗（返回 null + 提示先切过去）；
    // 门 / 房间 / 墙面同一个高度判断；对照：切到一层以后同一处照常选中那扇窗 =====
    try {
      const cv = three.canvas;
      const scr = (x, y, z) => {
        three.cam.updateMatrixWorld(true);
        const v = new THREE.Vector3(x, y, z).project(three.cam),
          r = cv.getBoundingClientRect();
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
      };
      const fire = (type, xy) =>
        cv.dispatchEvent(
          new PointerEvent(type, { clientX: xy[0], clientY: xy[1], button: 0, bubbles: true, pointerId: 9 })
        );
      const look = async (from, to) => {
        three.controls.target.set(to[0], to[1], to[2]);
        three.cam.position.set(from[0], from[1], from[2]);
        three.cam.updateProjectionMatrix();
        three.controls.update();
        await wait(150);
      };
      const home = PLAN_ID,
        keep = state.items.slice();
      createBlankPlan();
      const pid = PLAN_ID;
      const wd = cmToWd(15);
      /* 房子画在 x = 200 开外：个人户型的入口里，空白户型的 3D 会带上内置户型的阳台玻璃栏杆（PATIO() 回退到 PLAN.patio，
         这一轮之外的旧问题），在原点附近会挡住视线 —— 断言只管「点到别的楼层」这一件事 */
      const O = 200;
      pushUserWall(O, 0, O + 30, 0, 'w', wd);
      pushUserWall(O + 30, 0, O + 30, 20, 'w', wd);
      pushUserWall(O + 30, 20, O + 22, 20, 'w', wd);
      pushUserWindow(O + 22, 20, O + 26, 20, wd);
      pushUserWall(O + 26, 20, O + 9, 20, 'w', wd);
      pushUserWindow(O + 9, 20, O + 5, 20, wd);
      pushUserWall(O + 5, 20, O, 20, 'w', wd);
      pushUserWall(O, 20, O, 0, 'w', wd);
      geoChanged();
      enterArea('deco');
      pickRoomAt(O + 10, 10).label = '一层';
      wallEdit.sel = null;
      updateWallBarFromSel();
      if (document.querySelector('#lvCopyShell')) document.querySelector('#lvCopyShell').checked = true;
      const up = addLevelUI('above');
      const lv1 = DOC.levels.find((l) => l.id !== up.id);
      const win = (DOC.windows || []).find(
        (w) => w.geom && Math.abs(w.geom.y1 - 20) < 0.01 && Math.min(w.geom.x1, w.geom.x2) < O + 8
      );
      setView('doll');
      setCamMode('doll');
      for (let i = 0; i < 80 && !(three && three.staticGroup && !geoDirty3D); i++) await wait(100);
      await wait(300);
      const e2 = curElev(),
        e1 = lv1.elev;
      await look([O + 7, e2 + 14, 46], [O + 7, e1 + 4, 20]);
      const pt = [O + 7, e1 + 4.5, 20 + 0.3];
      const xy = scr(pt[0], pt[1], pt[2]);
      const h = pick3DRay({ clientX: xy[0], clientY: xy[1] })[0];
      const hitLv1 = !!h && h.point.y - e2 < -0.5;
      const t = decoPick3D({ clientX: xy[0], clientY: xy[1] });
      wallEdit.sel = null;
      fire('pointerdown', xy);
      fire('pointerup', xy);
      await wait(80);
      const notSel = wallEdit.sel === null;
      const msg = /下面那一层/.test(document.querySelector('#wMsg').textContent);
      /* 复核 F5：吸管开着时同一处 —— 点击 / 悬停都说「这是下面那一层」，不说「这里没有能吸的材质」；什么都没吸到 */
      try {
        document.querySelector('#decoToolSeg button[data-t="pipette"]').click();
        await wait(60);
        const pOn = PIP.on && !PIP.src;
        fire('pointermove', [xy[0] + 2, xy[1]]);
        fire('pointermove', xy);
        await wait(260);
        const tipEl = document.querySelector('#pick3dTip');
        const tip = tipEl && getComputedStyle(tipEl).display !== 'none' ? tipEl.textContent : '';
        const cur = cv.style.cursor;
        fire('pointerdown', xy);
        fire('pointerup', xy);
        await wait(80);
        const pMsg = document.querySelector('#wMsg').textContent;
        T(
          's28-r1-f5-pipette-other-level',
          pOn &&
            /下面那一层/.test(tip) &&
            cur === 'not-allowed' &&
            /下面那一层/.test(pMsg) &&
            !/没有能吸/.test(pMsg) &&
            PIP.on &&
            !PIP.src &&
            wallEdit.sel === null,
          '吸管开=' +
            pOn +
            ' · 悬停：' +
            (tip || '无提示') +
            ' / 光标 ' +
            (cur || '缺省') +
            ' · 点击提示：' +
            pMsg.slice(0, 40) +
            ' · 吸到=' +
            JSON.stringify(PIP.src && PIP.src.cat)
        );
      } catch (e) {
        T('s28-r1-f5-pipette-other-level', false, 'EXC ' + e.message);
      }
      if (PIP.on) pipSet(false);
      switchLevel(lv1.id, true);
      await wait(300);
      const xy1 = scr(pt[0], pt[1], pt[2]);
      fire('pointerdown', xy1);
      fire('pointerup', xy1);
      await wait(80);
      const s1 = wallEdit.sel;
      const ctl = !!win && !!s1 && s1.kind === 'w' && s1.id === win.id;
      T(
        's28-46-3d-pick-other-level',
        hitLv1 && t === null && notSel && msg && ctl,
        '射线打在一层（相对二层 ' +
          (h ? (h.point.y - e2).toFixed(2) : '-') +
          'ft）· 认出=' +
          JSON.stringify(t) +
          ' · 没选中=' +
          notSel +
          ' · 提示=' +
          msg +
          ' · 对照：切到一层后选中 ' +
          JSON.stringify(s1)
      );
      setView('2d');
      await wait(200);
      if (wallEdit.on) setWallEdit(false);
      if (PLAN_ID === pid) {
        deleteCurrentPlan();
        deleteCurrentPlan();
      }
      if (PLAN_ID !== home) switchPlan(home, true);
      state.items = keep;
      drawFurniture();
      await wait(200);
    } catch (e) {
      T('s28-46-3d-pick-other-level', false, 'EXC ' + e.message);
    }

    /* ===== S28d（research/17 §3.6）：首帧取景（S28-06）与 3D 滚轮按幅度（S28-09） =====
       带校准底图的内置户型（个人入口）沿用历史机位；其余户型：室内站在离墙最远处、沿最长视线看出去；
       俯瞰按地板包围盒算机位（地板四角、墙顶四角都在画布里），F 回到同一个机位 */
    try {
      setView('2d');
      await wait(200);
      if (wallEdit.on) setWallEdit(false);
      const keepD = state.items;
      state.items = [];
      drawFurniture();
      const legacy = typeof hasUnderlayImg === 'function' && hasUnderlayImg();
      three.fpPos = null;
      three.fpDir = null;
      setView('fp');
      await wait(900);
      const cam = three.cam;
      three.scene.updateMatrixWorld(true);
      const rc = new THREE.Raycaster();
      const hitAt = (nx, ny) => {
        rc.setFromCamera(new THREE.Vector2(nx, ny), cam);
        const h = rc
          .intersectObjects(three.scene.children, true)
          .find((x) => x.object.visible !== false && x.distance > 0.05);
        return h ? h.distance : Infinity;
      };
      const c0 = hitAt(0, 0);
      const samp = [];
      for (const ny of [-0.5, 0, 0.5]) for (const nx of [-0.5, 0, 0.5]) samp.push(hitAt(nx, ny));
      samp.sort((a, b) => a - b);
      const med = samp[4];
      const camFP = cam.position.clone();
      /* S29-08（research/18）：fpLookOut 的判据以前写成 t<1（射线方向是单位向量，t 是英尺），24 个方向全停在初值、并列取第一个 = (0, 1)：
         S28-06 的室内首帧与「拍效果图」的转向都没生效（S28d 的验收只读了函数被调用，没读它的输出）。
         独立量：从站位沿同一组 24 个方向求到实墙 / 细墙的距离，打不到墙 = 地板包围盒对角线，取最长（并列取第一个） */
      const s29Look = (fx, fz) => {
        let bx0 = Infinity,
          bz0 = Infinity,
          bx1 = -Infinity,
          bz1 = -Infinity;
        for (const q of floorPts()) {
          bx0 = Math.min(bx0, q[0]);
          bz0 = Math.min(bz0, q[1]);
          bx1 = Math.max(bx1, q[0]);
          bz1 = Math.max(bz1, q[1]);
        }
        const cap = Math.hypot(bx1 - bx0, bz1 - bz0);
        const ws = effWalls().filter((s) => s.t === 'w' || s.t === 'i');
        let bk = 0,
          bd = -1;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2,
            dx = Math.sin(a),
            dz = Math.cos(a);
          let d = cap;
          for (const s of ws) {
            // 射线 P + t·D 与线段 A + u·(B − A) 联立（克莱姆法则），t 是英尺
            const ex = s.x2 - s.x1,
              ez = s.y2 - s.y1,
              den = dx * ez - dz * ex;
            if (Math.abs(den) < 1e-12) continue;
            const qx = s.x1 - fx,
              qz = s.y1 - fz;
            const t = (qx * ez - qz * ex) / den,
              u = (qx * dz - qz * dx) / den;
            if (t > 0.05 && u >= 0 && u <= 1 && t < d) d = t;
          }
          if (d > bd + 1e-9) {
            bd = d;
            bk = k;
          }
        }
        const a = (bk / 24) * Math.PI * 2;
        return { k: bk, x: Math.sin(a), z: Math.cos(a), d: bd };
      };
      const at29 = (!legacy && fpHomePos()) || [camFP.x, camFP.z];
      const lo29 = fpLookOut(at29[0], at29[1]),
        want29 = s29Look(at29[0], at29[1]);
      const plusZ = Math.abs(lo29.x) < 1e-9 && Math.abs(lo29.z - 1) < 1e-9;
      T(
        's29-08-lookout-longest',
        Math.hypot(lo29.x - want29.x, lo29.z - want29.z) < 1e-6 && (want29.k === 0 || !plusZ),
        (legacy ? '历史锚点' : '首帧站位') +
          ' (' +
          at29.map((v) => v.toFixed(2)).join(', ') +
          ') · fpLookOut = (' +
          lo29.x.toFixed(3) +
          ', ' +
          lo29.z.toFixed(3) +
          ') · 独立量第 ' +
          want29.k +
          ' 个方向 (' +
          want29.x.toFixed(3) +
          ', ' +
          want29.z.toFixed(3) +
          ')，视线 ' +
          (want29.d * 0.3048).toFixed(2) +
          'm'
      );
      const yaw0 = Math.atan2(want29.x, want29.z),
        yawLegacy = Math.atan2(-0.75, -0.66);
      T(
        's29-08-fp-first-yaw',
        legacy ? Math.abs(three.fpYaw - yawLegacy) < 1e-6 : Math.abs(three.fpYaw - yaw0) < 1e-6 && three.fpYaw !== 0,
        '进室内后 fpYaw=' +
          three.fpYaw.toFixed(4) +
          (legacy
            ? '（带校准底图的内置户型沿用历史朝向 ' + yawLegacy.toFixed(4) + '）'
            : '（最长视线 ' + yaw0.toFixed(4) + '）')
      );
      if (legacy)
        T(
          's28d-06-fp-first-frame',
          Math.abs(camFP.x - 22) < 1e-6 && Math.abs(camFP.z - 27) < 1e-6,
          '带校准底图的内置户型沿用历史锚点：(' + camFP.x.toFixed(2) + ', ' + camFP.z.toFixed(2) + ')'
        );
      else
        T(
          's28d-06-fp-first-frame',
          c0 >= 3 / 0.3048 && med >= 2.5 / 0.3048,
          '中心射线 ' +
            (c0 * 0.3048).toFixed(2) +
            'm · 3×3 中位数 ' +
            (med * 0.3048).toFixed(2) +
            'm（站在 ' +
            camFP.x.toFixed(1) +
            ', ' +
            camFP.z.toFixed(1) +
            '）'
        );
      /* 室内滚轮：触控板 30 个 Δy=-4 前进 < 1m；纯横向不走 */
      const cv3 = document.querySelector('#c3d'),
        r3 = cv3.getBoundingClientRect();
      const wh3 = (o) =>
        cv3.dispatchEvent(
          new WheelEvent(
            'wheel',
            Object.assign(
              {
                clientX: r3.x + r3.width / 2,
                clientY: r3.y + r3.height / 2,
                bubbles: true,
                cancelable: true,
                deltaMode: 0,
              },
              o
            )
          )
        );
      const p0 = cam.position.clone();
      for (let i = 0; i < 30; i++) wh3({ deltaY: -4 });
      await wait(100);
      const walked = cam.position.distanceTo(p0);
      const p1 = cam.position.clone();
      for (let i = 0; i < 20; i++) wh3({ deltaX: i % 2 ? -6 : 6 });
      await wait(100);
      const side = cam.position.distanceTo(p1);
      T(
        's28d-09-fp-trackpad',
        walked > 0 && walked < 1 / 0.3048 && side < 1e-6,
        '30 个 Δy=-4 前进 ' +
          (walked * 0.3048).toFixed(2) +
          'm（< 1m）· 20 个纯横向 ' +
          (side * 0.3048).toFixed(3) +
          'm'
      );
      /* 俯瞰：八个角都在画布里；F = 同一个机位 */
      setView('doll');
      await wait(900);
      const fp = floorPts();
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (const p of fp) {
        x0 = Math.min(x0, p[0]);
        y0 = Math.min(y0, p[1]);
        x1 = Math.max(x1, p[0]);
        y1 = Math.max(y1, p[1]);
      }
      const e0 = curElev(),
        top = e0 + (DOC.ceilingH || CEIL_H);
      cam.updateMatrixWorld(true); /* 渲染是按需的（rAF）：读投影前先把相机矩阵更新到当前位姿 */
      const out = [];
      for (const y of [e0, top])
        for (const [x, z] of [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ]) {
          const v = new THREE.Vector3(x, y, z).project(cam);
          if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1)
            out.push((y === e0 ? '地' : '顶') + '(' + v.x.toFixed(2) + ',' + v.y.toFixed(2) + ')');
        }
      const dollPos = cam.position.clone(),
        dollTgt = three.controls.target.clone();
      if (legacy)
        T(
          's28d-06-doll-first-frame',
          dollPos.distanceTo(new THREE.Vector3(28, 42, 50)) < 1e-6,
          '带校准底图的内置户型沿用历史机位：' +
            dollPos
              .toArray()
              .map((v) => v.toFixed(1))
              .join(',')
        );
      else
        T(
          's28d-06-doll-first-frame',
          !out.length,
          out.length ? '出画：' + out.join(' ') : '地板四角 + 墙顶四角都在画布里'
        );
      /* 俯瞰滚轮：30 个 Δy=4 距离变化 ≤ 1.5 倍 */
      const d0 = cam.position.distanceTo(three.controls.target);
      for (let i = 0; i < 30; i++) wh3({ deltaY: 4 });
      await wait(100);
      const kD = cam.position.distanceTo(three.controls.target) / d0;
      T('s28d-09-doll-trackpad', kD > 1 && kD <= 1.5, '30 个 Δy=4：相机距离 ×' + kD.toFixed(3));
      three.controls.target.x += 3;
      cam.position.x += 5;
      three.controls.update();
      frameAll();
      await wait(200);
      T(
        's28d-06-doll-f-same',
        cam.position.distanceTo(dollPos) < 1e-6 && three.controls.target.distanceTo(dollTgt) < 1e-6,
        'F 之后 ' +
          cam.position
            .toArray()
            .map((v) => v.toFixed(2))
            .join(',') +
          ' · 首帧 ' +
          dollPos
            .toArray()
            .map((v) => v.toFixed(2))
            .join(',')
      );
      /* 从 2D 点「文件 → 拍一张效果图」：先沿最长视线看出去 */
      setView('2d');
      await wait(300);
      three.fpPos = new THREE.Vector3(camFP.x, eyeY(), camFP.z);
      three.fpDir = new THREE.Vector3(1, 0, 0);
      document.querySelector('#miPT').click();
      await wait(1200);
      const want = s29Look(cam.position.x, cam.position.z); // S29-08：比独立量，不比 fpLookOut 自己的输出（以前它恒为 (0,1)，自己比自己照样绿）
      const dir = new THREE.Vector3();
      cam.getWorldDirection(dir);
      const dot = dir.x * want.x + dir.z * want.z;
      const ptOpen = getComputedStyle(document.querySelector('#ptModal')).display !== 'none';
      closePTDialog();
      T(
        's28d-06-photo-lookout',
        state.view === 'fp' && ptOpen && dot > 0.999,
        '进室内=' + (state.view === 'fp') + ' · 效果图对话框=' + ptOpen + ' · 朝向与最长视线夹角 cos=' + dot.toFixed(4)
      );
      setView('2d');
      await wait(200);
      state.items = keepD;
      drawFurniture();
    } catch (e) {
      T('s28d-06-fp-first-frame', false, 'EXC ' + e.message);
      try {
        closePTDialog();
        setView('2d');
      } catch (_e) {
        /* 收尾失败不影响结果 */
      }
    }

    /* ===== S28e：3D 性能与相机（research/17 §3.7 · research/18 §3.6）=====
       bench 里没有渲染帧（virtual time 下 rAF 不跑，AGENTS §5.2）：program 只在真画一帧时才编译、几何只在画的时候才上传 →
       凡是数 program / renderer.info.memory 的断言都先自己画一帧（rend）。 */
    try {
      const keepE = state.items.slice(),
        selKeepE = selected;
      const rend = () => {
        three.scene.updateMatrixWorld(true);
        three.renderer.render(three.scene, three.cam);
      };
      const progs = () => three.renderer.info.programs.length;
      const effVis = (o) => {
        for (let q = o; q; q = q.parent) if (!q.visible) return false;
        return true;
      };
      /* 真正参与栅格化光照的点光 / 聚光（three 只收看得见的灯；看不见的灯不进着色器） */
      const liveLights = () => {
        const out = { p: [], s: [], sh: 0 };
        three.scene.traverse((o) => {
          if (!o.isLight || !effVis(o)) return;
          if (o.isPointLight) {
            out.p.push(o);
            if (o.castShadow) out.sh++;
          } else if (o.isSpotLight) out.s.push(o);
        });
        return out;
      };
      const wp = (o) => o.getWorldPosition(new THREE.Vector3());
      const v3s = (v) => '(' + v.x.toFixed(1) + ', ' + v.z.toFixed(1) + ')';
      const toView = async (v) => {
        setView(v);
        await wait(300);
      };
      /* 25 件不同模型的家具（门禁 S28-17 用；也给切视图 / 拖动用） */
      const types = [],
        seenM = new Set();
      for (const c of CATALOG) {
        if (isLight(c) || isBuiltIn(c) || c.kind === 'rug' || c.z > 0) continue;
        const k = c.model || c.kind;
        if (seenM.has(k)) continue;
        seenM.add(k);
        types.push(c);
        if (types.length === 25) break;
      }
      const grid25 = () =>
        types.map((c, i) => ({
          uid: uidSeq++,
          ref: c.id,
          x: Math.round((CX3 - 7 + (i % 5) * 3.5) * 4) / 4,
          y: Math.round((CY3 - 7 + Math.floor(i / 5) * 3.5) * 4) / 4,
          rot: 0,
        }));

      /* e0 · S28-18 ②：首次进俯瞰不烘镜子 —— 首次进入那一刻没有「线性输出」那一套 Mesh 材质的 program（那是镜子烘焙编的），
         第一次进室内之前，俯瞰里调用 installMirrorProbes 0 次（镜子先在室内的空闲时间里烘；之后俯瞰才补烘，见 S28e 复核 ADV-04） */
      const firstP = window.__s28e.first || [];
      const rtFirst = firstP.filter(
        (k) => /^Mesh(Standard|Physical|Basic|Lambert|Phong)Material\|/.test(k) && /,highp,3000,/.test(k)
      );
      T(
        's28e-18-first-doll-no-mirror-bake',
        firstP.length > 0 && firstP.length <= 20 && rtFirst.length === 0 && window.__s28e.dollBakes === 0,
        '首次进俯瞰 program ' +
          firstP.length +
          ' 个（上限 20），其中镜子烘焙那一套（线性输出）' +
          rtFirst.length +
          ' 个 · 进室内之前俯瞰里烘镜子 ' +
          window.__s28e.dollBakes +
          ' 次'
      );

      /* e1 · S28-18 ①：室内不开雾 → 从俯瞰切到室内几乎不用新编 program（≤ 3：背景全景等室内才有的东西） */
      state.items = grid25();
      selected = null;
      drawFurniture();
      await toView('doll');
      setCamMode('doll');
      await wait(100);
      rend();
      const pDoll = progs();
      three.fpPos = new THREE.Vector3(CX3, eyeY(), CY3 + 2);
      three.fpDir = new THREE.Vector3(0, 0, -1);
      await toView('fp');
      rend();
      const pFP = progs();
      T(
        's28e-18-fp-switch-programs',
        three.scene.fog === null && pFP - pDoll <= 3,
        '室内雾=' +
          (three.scene.fog ? '开' : '关') +
          ' · 俯瞰 ' +
          pDoll +
          ' → 室内 ' +
          pFP +
          ' 个 program（+' +
          (pFP - pDoll) +
          '）'
      );

      /* e2 · S28-18 ④ / S28-19：光源池 —— 0 / 1 / 10 盏灯、俯瞰 / 室内，参与栅格化的点光 / 聚光个数都一样（灯数是着色器里的 define，
         一变就把所有材质重编一遍）；俯瞰里灯具贡献 0；室内只有离相机最近的几盏是实时光源；光追照样拿到全部灯 */
      const lampsN = (n) => {
        const L = [];
        for (let i = 0; i < n; i++) {
          if (i < 7) L.push({ uid: uidSeq++, ref: 'cl-flush', x: CX3 - 12 + i * 4, y: CY3, rot: 0 });
          else L.push({ uid: uidSeq++, ref: 'dl-4', x: CX3 - 4 + (i - 7) * 4, y: CY3 + 6, rot: 0 });
        }
        return L;
      };
      const sig = [],
        dollSum = [];
      for (const n of [0, 1, 10]) {
        state.items = lampsN(n);
        drawFurniture();
        for (const v of ['doll', 'fp']) {
          await toView(v);
          const L = liveLights();
          sig.push(n + v + ':' + L.p.length + '/' + L.s.length + '/' + L.sh);
          if (v === 'doll') dollSum.push(L.p.concat(L.s).reduce((a, o) => a + o.intensity, 0));
        }
      }
      const sig0 = sig[0].split(':')[1];
      T(
        's28e-19-light-pool-fixed',
        sig.every((x) => x.split(':')[1] === sig0) && +sig0.split('/')[0] >= 4 && +sig0.split('/')[0] <= 6,
        '灯数 + 视角 → 点光 / 聚光 / 带阴影：' + sig.join(' · ')
      );
      T(
        's28e-19-doll-lamps-dark',
        dollSum.every((x) => x === 0),
        '俯瞰里点光 + 聚光的强度合计（0 / 1 / 10 盏灯）：' + dollSum.map((x) => x.toFixed(3)).join(' / ')
      );
      // 室内：相机站在一排吸顶灯的第 3 盏下面附近 → 期望 = 离相机最近的 N 个点光源 + 最近的 M 个聚光源（光源 = 灯具模型里的灯）
      const srcs = () => {
        const out = [];
        three.furnGroup.traverse((o) => {
          if (o.isLight && o.userData && o.userData.baseI != null) out.push(o);
        });
        return out;
      };
      three.fpPos = new THREE.Vector3(CX3 - 2.5, eyeY(), CY3 + 1);
      three.fpDir = new THREE.Vector3(1, 0, 0);
      setCamMode('fp');
      await wait(100);
      /* 期望 = 在相机这里照度最大的 K 个光源（强度 × 颜色亮度 ÷ 距离^衰减，近处按 1ft 封顶；同款灯就是最近的 K 个）。
         S28e 复核 ADV-01 起池子按它排、不按纯距离（离得近的弱装饰灯不能把同屋最亮的灯挤出去） */
      const irr = (o, d) =>
        ((0.2126 * o.color.r + 0.7152 * o.color.g + 0.0722 * o.color.b) * o.intensity) /
        Math.pow(Math.max(d, 1), o.decay);
      const near = (L, k) => {
        const cp = three.cam.position;
        return L.map((o) => {
          const d = wp(o).distanceTo(cp);
          return { o, d, s: irr(o, d) };
        })
          .sort((a, b) => b.s - a.s || a.d - b.d)
          .slice(0, k)
          .map((x) => wp(x.o));
      };
      const sameSet = (A, B) => A.length === B.length && A.every((a) => B.some((b) => a.distanceTo(b) < 1e-3));
      const L1 = liveLights();
      const onP = L1.p.filter((o) => o.intensity > 0).map(wp),
        onS = L1.s.filter((o) => o.intensity > 0).map(wp);
      const S1 = srcs(),
        wantP = near(
          S1.filter((o) => o.isPointLight),
          L1.p.length
        ),
        wantS = near(
          S1.filter((o) => o.isSpotLight),
          L1.s.length
        );
      T(
        's28e-19-fp-nearest-lamps',
        L1.p.length <= 6 && sameSet(onP, wantP) && sameSet(onS, wantS),
        '亮着的点光 ' +
          onP.map(v3s).join(' ') +
          ' · 期望（照度最大的 ' +
          L1.p.length +
          ' 个）' +
          wantP.map(v3s).join(' ') +
          ' · 聚光 ' +
          onS.length +
          '/' +
          wantS.length
      );
      // 光追不走光源池：照样拿到全部灯（10 盏：7 个吸顶灯 + 3 个筒灯 = 10 点 + 3 聚）
      {
        const ptl = ptLights();
        const ptP = ptl.filter((l) => l[3] === 1).length,
          ptS = ptl.filter((l) => l[3] === 2).length;
        const srcP = S1.filter((o) => o.isPointLight).length,
          srcS = S1.filter((o) => o.isSpotLight).length;
        T(
          's28e-19-pt-sees-all-lamps',
          ptP === srcP && ptS === srcS && srcP === 10 && srcS === 3,
          '光追点光 ' + ptP + ' / 灯具 ' + srcP + ' · 聚光 ' + ptS + ' / ' + srcS
        );
      }
      /* 滞回：一排 7 盏吸顶灯（池子装 6 个点光 → 恰好一盏不亮）。站在第 3 盏左边一点：最右那盏不亮；
         往右走 1.4ft，最左那盏只比最右那盏远不到 1ft → 不换（不然走着走着灯来回跳）；走到 +6ft，最左那盏远出一大截 → 换 */
      {
        state.items = lampsN(7);
        drawFurniture();
        three.fpPos = new THREE.Vector3(CX3 - 1, eyeY(), CY3 + 1);
        setCamMode('fp');
        await wait(100);
        const onNow = () =>
          liveLights()
            .p.filter((o) => o.intensity > 0)
            .map(wp);
        const lit = (L, x) => L.some((v) => Math.abs(v.x - x) < 1e-3);
        const setP = (x) => {
          three.cam.position.set(x, eyeY(), CY3 + 1);
          fpAim();
          if (typeof updateLightPool === 'function') updateLightPool();
        };
        const h0 = onNow();
        const start = lit(h0, CX3 - 12) && !lit(h0, CX3 + 12);
        setP(CX3 + 0.4);
        const h1 = onNow();
        const keep = lit(h1, CX3 - 12) && !lit(h1, CX3 + 12);
        setP(CX3 + 6);
        const h2 = onNow();
        const swap = !lit(h2, CX3 - 12) && lit(h2, CX3 + 12);
        T(
          's28e-19-pool-hysteresis',
          start && keep && swap,
          '起点最左亮最右灭=' + start + ' · 走 1.4ft 不换=' + keep + ' · 走到 +6ft 换成最右那盏=' + swap
        );
      }
      /* e3 · S28-18 ④：3D 开着时加一盏 / 删一盏灯，不新编 program */
      rend();
      const pL0 = progs();
      state.items.push({ uid: uidSeq++, ref: 'pendant', x: CX3 + 1, y: CY3 + 2, rot: 0 });
      drawFurniture();
      await wait(80);
      rend();
      const pL1 = progs();
      state.items.pop();
      drawFurniture();
      await wait(80);
      rend();
      const pL2 = progs();
      T(
        's28e-18-lamp-add-remove-no-compile',
        pL1 === pL0 && pL2 === pL0,
        '加灯前 ' + pL0 + ' → 加一盏 ' + pL1 + ' → 删掉 ' + pL2
      );

      /* e4 · S28-19：WASD 的步长只取决于 dt（以前每帧固定 0.14ft：帧率掉到一半，人就走慢一半） */
      {
        const c = three.cam,
          p0 = c.position.clone();
        fpKeys.w = true;
        fpKeys.shift = false;
        fpStep(0.1);
        const d1 = c.position.distanceTo(p0);
        c.position.copy(p0);
        for (let i = 0; i < 6; i++) fpStep(1 / 60);
        const d2 = c.position.distanceTo(p0);
        c.position.copy(p0);
        for (let i = 0; i < 3; i++) fpStep(1 / 30);
        const d3 = c.position.distanceTo(p0);
        fpKeys.w = false;
        c.position.copy(p0);
        fpAim();
        T(
          's28e-19-fpstep-dt',
          d1 > 0.3 && Math.abs(d1 - d2) < 1e-9 && Math.abs(d1 - d3) < 1e-9,
          '走 0.1s：一步 ' + d1.toFixed(4) + 'ft · 6 帧 ' + d2.toFixed(4) + 'ft · 3 帧 ' + d3.toFixed(4) + 'ft'
        );
      }

      /* e5 · S28-51：在 3D 里撤销不甩相机；只动了家具的撤销不重建静态场景、不出「正在更新 3D 场景」 */
      state.items = grid25();
      drawFurniture();
      await toView('doll');
      setCamMode('doll');
      three.controls.target.set(CX3 + 3, 0, CY3 - 2);
      three.cam.position.set(CX3 + 9, 25, CY3 + 18);
      three.controls.update();
      await wait(100);
      const cp5 = three.cam.position.clone(),
        ct5 = three.controls.target.clone();
      const uidU = state.items[3].uid,
        x5 = state.items[3].x;
      const itNow = () => state.items.find((i) => i.uid === uidU) || {};
      pushUndo('s28e:u', true);
      itNow().x += 1.5;
      drawFurniture();
      await wait(100);
      const sg5 = three.staticGroup,
        kids5 = sg5.children.map((c) => c.uuid).join();
      undoStep();
      await wait(20);
      const ov5 = getComputedStyle(document.querySelector('#loading3d')).display;
      await wait(400);
      T(
        's28e-51-undo-keeps-doll-camera',
        three.cam.position.distanceTo(cp5) < 1e-6 && three.controls.target.distanceTo(ct5) < 1e-6 && itNow().x === x5,
        '撤销后相机 ' +
          v3s(three.cam.position) +
          '（之前 ' +
          v3s(cp5) +
          '）· 目标 ' +
          v3s(three.controls.target) +
          '（之前 ' +
          v3s(ct5) +
          '）'
      );
      T(
        's28e-51-undo-furniture-no-rebuild',
        three.staticGroup === sg5 && sg5.children.map((c) => c.uuid).join() === kids5 && ov5 === 'none',
        '静态场景同一个对象=' + (three.staticGroup === sg5) + ' · 遮罩 ' + ov5
      );
      // 室内：走几步后撤销 → 不瞬移
      three.fpPos = new THREE.Vector3(CX3, eyeY(), CY3 + 2);
      await toView('fp');
      three.cam.position.set(CX3 + 1.7, eyeY(), CY3 - 0.9);
      fpAim();
      const cpF = three.cam.position.clone();
      pushUndo('s28e:u2', true);
      itNow().rot = 45;
      drawFurniture();
      undoStep();
      await wait(400);
      T(
        's28e-51-undo-keeps-fp-camera',
        three.cam.position.distanceTo(cpF) < 1e-6 && state.view === 'fp' && (itNow().rot || 0) === 0,
        '撤销后站位 ' + v3s(three.cam.position) + '（之前 ' + v3s(cpF) + '）· 视图 ' + state.view
      );
      // 撤销的是文档（全屋地面）：静态场景照样重建（换成新的对象），相机仍不动
      await toView('doll');
      setCamMode('doll');
      three.cam.position.copy(cp5);
      three.controls.target.copy(ct5);
      three.controls.update();
      const fmA = DOC.floorMat;
      pushUndo('s28e:g', true);
      DOC.floorMat = fmA === 'walnut' ? 'oakLight' : 'walnut';
      geoChanged();
      await wait(300);
      const sgG = three.staticGroup;
      undoStep();
      await wait(400);
      T(
        's28e-51-undo-doc-rebuilds-keeps-camera',
        DOC.floorMat === fmA && three.staticGroup !== sgG && three.cam.position.distanceTo(cp5) < 1e-6,
        '全屋地面回到 ' + fmA + ' · 静态场景重建=' + (three.staticGroup !== sgG) + ' · 相机 ' + v3s(three.cam.position)
      );

      /* e6 · S28-51 / S28-54：只换材质的预览 —— 不重建几何（静态场景同一个对象、每个 mesh 的几何同一个）、不重烘镜子、
         2D 藏着时不重画 2D；连续 20 次预览后 renderer.info.memory 的几何 / 贴图不涨 */
      enterArea('deco');
      await wait(150);
      /* 先等上面撤销那次静态重建排的补烘做完：进过室内以后，俯瞰里的静态重建同样（防抖 400ms）补烘镜子（S28e 复核 ADV-04）——
         那是重建的事，不是预览的事，不能算到下面的「预览不重烘镜子」头上 */
      await wait(1200);
      const usedF = new Set([DOC.floorMat].concat(effRooms().map((r) => r.floor && r.floor.mat)));
      const fpres = FLOOR_PRESETS.map((f) => f.id).filter((id) => !usedF.has(id) && !/~/.test(id));
      const PA = fpres[0],
        PB = fpres[3];
      const slotF = MAT_SLOTS.lvFloor();
      mpOpen(slotF);
      await wait(100);
      const sgM = three.staticGroup,
        geoIds = () => {
          const a = [];
          three.staticGroup.traverse((o) => {
            if (o.geometry) a.push(o.geometry.uuid);
          });
          return a.join();
        };
      const g0ids = geoIds();
      let n2d = 0,
        nBake = 0;
      const b2 = build2D,
        imp = installMirrorProbes;
      build2D = function () {
        n2d++;
        return b2.apply(this, arguments);
      };
      installMirrorProbes = function () {
        nBake++;
        return imp.apply(this, arguments);
      };
      let shown = false;
      try {
        mpPreview(PA);
        await wait(80);
        rend();
        three.staticGroup.traverse((o) => {
          if (o.isMesh && o.material === floorMaterial(PA)) shown = true;
        });
        const sameGeo = three.staticGroup === sgM && geoIds() === g0ids;
        mpPreview(PB);
        rend();
        mpPreview(PA);
        rend();
        const sceneGeo = () => {
          const m = new Map();
          three.scene.traverse((o) => {
            if (o.geometry)
              m.set(
                o.geometry.uuid,
                o.type +
                  (o.parent && o.parent.userData.noPick ? '@pickHi' : '') +
                  (o.userData.mergedOwned ? '@merged' : '')
              );
          });
          return m;
        };
        /* 只量预览自己：先等别的空闲任务（室内烘镜子的分批编译、整屋配色预热）跑完，量完之前再等一次 */
        const idle = async () => {
          for (let k = 0; k < 40 && (three._mirJob || (typeof _schemeWarm !== 'undefined' && _schemeWarm.job)); k++)
            await wait(100);
        };
        /* 量之前把场景里每个几何都画（上传）一遍：视锥剔除会让视野边上的件（这里是一块窗玻璃）到某一帧才第一次上传，
           那是「第一次画」不是泄漏。所以两头都先关掉剔除画一帧，再读计数 */
        const rendAll = () => {
          const kept = [];
          three.scene.traverse((o) => {
            if (o.frustumCulled) {
              kept.push(o);
              o.frustumCulled = false;
            }
          });
          rend();
          for (const o of kept) o.frustumCulled = true;
        };
        await idle();
        rendAll();
        const sg0 = sceneGeo();
        const m0 = Object.assign({}, three.renderer.info.memory);
        for (let i = 0; i < 20; i++) {
          mpPreview(i % 2 ? PA : PB);
          rend();
        }
        await wait(500);
        await idle();
        rendAll();
        const m1 = Object.assign({}, three.renderer.info.memory);
        const sg1 = sceneGeo();
        /* S28e 复核 r1-02：快路径换完材质之后，不透明物体的绘制顺序（three 按材质 id 排）要与整棵重建一样 ——
           现在的静态场景与当场再建的一棵新树，逐 mesh 的材质 id 名次一致（镜面以前留着旧材质：id 最小、先画，深度相等的地方
           与整棵重建差 1 个像素）。最后这次预览用到的材质缓存早就建好了：两棵树里缓存的是同一个对象，新建的都按建树顺序 */
        const rankSeq = (root) => {
          const ids = [];
          root.traverse((o) => {
            if (o.isMesh && o.material && !Array.isArray(o.material)) ids.push(o.material.id);
          });
          const u = [...new Set(ids)].sort((a, b) => a - b);
          return ids.map((id) => u.indexOf(id));
        };
        const rkNow = rankSeq(three.staticGroup),
          rkNew = rankSeq(buildStaticTree().root);
        let rkBad = 0;
        for (let k = 0; k < Math.max(rkNow.length, rkNew.length); k++) if (rkNow[k] !== rkNew[k]) rkBad++;
        T(
          's28e-r1-preview-swap-draw-order',
          rkNow.length > 0 && rkNow.length === rkNew.length && rkBad === 0 && (three.mirrors || []).length > 0,
          'mesh ' +
            rkNow.length +
            ' 个（洁具镜 ' +
            (three.mirrors || []).length +
            ' 面）· 材质 id 名次与当场重建的那棵不同的 ' +
            rkBad +
            ' 个'
        );
        const addedG = [...sg1.keys()].filter((k) => !sg0.has(k)).map((k) => sg1.get(k)),
          goneG = [...sg0.keys()].filter((k) => !sg1.has(k)).map((k) => sg0.get(k));
        T(
          's28e-51-preview-no-geometry-rebuild',
          shown && sameGeo && three.staticGroup === sgM && geoIds() === g0ids && nBake === 0 && n2d === 0,
          '3D 里的地面换成 ' +
            PA +
            '=' +
            shown +
            ' · 静态场景与每个几何不变=' +
            (three.staticGroup === sgM && geoIds() === g0ids) +
            ' · 重烘镜子 ' +
            nBake +
            ' 次 · 2D 藏着时重画 ' +
            n2d +
            ' 次'
        );
        T(
          's28e-54-preview-memory-flat',
          m1.geometries <= m0.geometries && m1.textures <= m0.textures,
          '20 次预览：几何 ' +
            m0.geometries +
            ' → ' +
            m1.geometries +
            ' · 贴图 ' +
            m0.textures +
            ' → ' +
            m1.textures +
            ' · 场景里多出 ' +
            JSON.stringify(addedG) +
            ' 少了 ' +
            JSON.stringify(goneG)
        );
      } finally {
        build2D = b2;
        installMirrorProbes = imp;
        mpUnpreview();
        mpClose();
      }

      /* e7a · S28e 复核 R1-06：整屋配色预热真的让「3D 开着第一次悬停配色卡」不用现编 program（每张 ≤ 1 个）。
         先换一个这页别处都不用的色调映射（Reinhard）：所有 program 的键都是新的 —— 不然前面的测试早把几套配色编过了，没有预热也是 +0，数不出来。
         从头预热一次：清掉记号、从摆家具回到装修（用户进装修那条路），计时器到点时正开着地面选择器悬停一张卡（预览中）——
         预热要晚点再来、不能就此放弃（以前直接 return、记号也不写，直到下次进装修）；关掉选择器之后等它跑完，
         然后逐张悬停配色卡、每张画一帧数新 program */
      {
        const tm0 = three.renderer.toneMapping;
        three.renderer.toneMapping = THREE.ReinhardToneMapping;
        let keyMid = '?',
          jobMid = true,
          keyOK = false,
          kW = 0;
        const dW = [];
        try {
          enterArea('furn');
          await wait(100);
          clearTimeout(_schemeWarm.timer);
          _schemeWarm.key = '';
          enterArea('deco');
          await wait(100);
          mpOpen(MAT_SLOTS.lvFloor());
          await wait(100);
          mpPreview(PA);
          await wait(1200);
          keyMid = _schemeWarm.key;
          jobMid = !!_schemeWarm.job;
          mpUnpreview();
          mpClose();
          for (; kW < 120 && !(_schemeWarm.key && !_schemeWarm.job); kW++) await wait(100);
          keyOK = _schemeWarm.key === PLAN_ID + '|' + (DOC.level || '');
          mpOpen(MAT_SLOTS.scheme());
          await wait(150);
          rend();
          try {
            for (const sc of SCHEMES) {
              const p0 = progs();
              mpPreview(sc.id);
              await wait(60);
              rend();
              dW.push([sc.id, progs() - p0]);
            }
          } finally {
            mpUnpreview();
            mpClose();
          }
        } finally {
          three.renderer.toneMapping = tm0;
        }
        T(
          's28e-r1-scheme-warm-after-preview',
          keyMid === '' && !jobMid && keyOK,
          '计时器到点时在预览：预热' +
            (keyMid || jobMid ? '照跑了' : '没跑') +
            ' · 关掉选择器后' +
            (keyOK ? ' ' + kW * 100 + 'ms 内跑完' : '一直没跑完（记号 ' + JSON.stringify(_schemeWarm.key) + '）')
        );
        T(
          's28e-r1-scheme-warm-programs',
          keyOK && dW.length === SCHEMES.length && dW.every((x) => x[1] <= 1),
          '（Reinhard：program 的键全是新的）每张卡新编 program：' + dW.map((x) => x[0] + ' +' + x[1]).join(' · ')
        );
      }

      /* e7 · S28-51：整屋配色悬停时不再现算房间范围（roomRegionAt 0 次；打开选择器时算好） */
      {
        const sl = MAT_SLOTS.scheme();
        mpOpen(sl);
        await wait(150);
        let nR = 0;
        const rra = roomRegionAt;
        roomRegionAt = function () {
          nR++;
          return rra.apply(this, arguments);
        };
        try {
          mpPreview('nordic');
          await wait(60);
          mpPreview('japan');
          await wait(60);
        } finally {
          roomRegionAt = rra;
          mpUnpreview();
          mpClose();
        }
        T('s28e-51-scheme-hover-no-region', nR === 0, '悬停两张卡调用 roomRegionAt ' + nR + ' 次');
      }
      enterArea('furn');
      await wait(100);

      /* e8 · S28-17：25 件不同模型在 3D 里增删 20 次、改色 20 次，renderer.info.memory.geometries 不涨（±2）；
         共享几何（圆角盒缓存）带 userData.shared、不会被释放，增删后再加同款几何照样在 */
      {
        await toView('doll');
        setCamMode('doll');
        three.controls.target.set(CX3, 0, CY3);
        three.cam.position.set(CX3, 40, CY3 + 30);
        three.controls.update();
        const shared = Object.values(_rboxCache);
        const freed = new Set();
        for (const g of shared) g.addEventListener('dispose', () => freed.add(g));
        state.items = grid25();
        drawFurniture();
        rend();
        const G0 = three.renderer.info.memory.geometries;
        for (let k = 0; k < 20; k++) {
          state.items = [];
          drawFurniture();
          rend();
          state.items = grid25();
          drawFurniture();
          rend();
        }
        const G1 = three.renderer.info.memory.geometries;
        for (let k = 0; k < 20; k++) {
          for (const it of state.items) it.color = k % 2 ? '#a8553a' : '#3a5aa8';
          drawFurniture();
          rend();
        }
        const G2 = three.renderer.info.memory.geometries;
        let empty = 0;
        for (const rec of three.furnMap.values())
          rec.g.traverse((o) => {
            if (o.isMesh && !(o.geometry && o.geometry.attributes.position && o.geometry.attributes.position.count > 0))
              empty++;
          });
        T(
          's28e-17-geometries-flat',
          Math.abs(G1 - G0) <= 2 && Math.abs(G2 - G0) <= 2,
          '几何：摆好 ' + G0 + ' · 增删 20 次 ' + G1 + ' · 改色 20 次 ' + G2
        );
        T(
          's28e-17-shared-kept',
          shared.length > 0 &&
            shared.every((g) => g.userData && g.userData.shared === true) &&
            freed.size === 0 &&
            empty === 0,
          '圆角盒缓存 ' +
            shared.length +
            ' 个，带 shared 标记 ' +
            shared.filter((g) => g.userData && g.userData.shared === true).length +
            ' · 被释放 ' +
            freed.size +
            ' · 空几何 ' +
            empty
        );
      }

      /* e8b · S28f-1 复核第 1 轮 R1-06 / ADV1-01：自己加的家具（「做一件我家的同款」= 目录模型、「长得像」= 通用建模、改过尺寸的同款）
         在 3D 里增删 20 次、改色 20 次，renderer.info.memory.geometries 同样不涨（±2）（以前拷几何时连 userData.shared 一起拷，
         副本永远不释放：同款每重建一次 +1 份、长得像 13 类每轮 +40） */
      {
        const keepCC = state.customCat,
          keepIt = state.items;
        const looks = [
          'sofa',
          'sofaL',
          'bed',
          'tableRect',
          'tableRound',
          'desk',
          'chair',
          'armchair',
          'dresser',
          'bookcase',
          'tvBench',
          'coffeeTable',
          'box',
        ];
        const cc = types.slice(0, 8).map((c, i) => ({
          id: 'custom_e8b_c' + i,
          cat: c.cat,
          name: c.name + '（我家的）',
          w: i === 7 ? Math.round(c.w * 1.15 * 10) / 10 : c.w,
          d: c.d,
          h: c.h,
          color: c.color,
          kind: c.kind,
          img: null,
          model: c.model || c.id,
          base: { w: c.w, d: c.d, h: c.h },
        }));
        looks.forEach((k, i) =>
          cc.push({
            id: 'custom_e8b_l' + i,
            cat: '自定义',
            name: '长得像 ' + k,
            w: 150,
            d: 90,
            h: 80,
            color: '#8a7d6b',
            kind: k,
            img: null,
          })
        );
        state.customCat = cc;
        const gridC = () =>
          cc.map((c, i) => ({
            uid: uidSeq++,
            ref: c.id,
            x: Math.round((CX3 - 9 + (i % 7) * 3) * 4) / 4,
            y: Math.round((CY3 - 6 + Math.floor(i / 7) * 4) * 4) / 4,
            rot: 0,
          }));
        state.items = gridC();
        drawFurniture();
        rend();
        const H0 = three.renderer.info.memory.geometries;
        for (let k = 0; k < 20; k++) {
          state.items = [];
          drawFurniture();
          rend();
          state.items = gridC();
          drawFurniture();
          rend();
        }
        const H1 = three.renderer.info.memory.geometries;
        for (let k = 0; k < 20; k++) {
          for (const it of state.items) it.color = k % 2 ? '#a8553a' : '#3a5aa8';
          drawFurniture();
          rend();
        }
        const H2 = three.renderer.info.memory.geometries;
        T(
          's28f-r1-custom-geometries-flat',
          state.items.length === cc.length && Math.abs(H1 - H0) <= 2 && Math.abs(H2 - H0) <= 2,
          cc.length +
            ' 件自己加的（同款 8 件含 1 件改过宽、长得像 13 类）· 几何：摆好 ' +
            H0 +
            ' · 增删 20 次 ' +
            H1 +
            ' · 改色 20 次 ' +
            H2
        );
        state.items = [];
        drawFurniture();
        rend();
        state.customCat = keepCC;
        state.items = keepIt;
        drawFurniture();
        rend();
      }

      /* e9 · S28-50：itemSpec 不再每次现拼一遍目录（catalogAll）；2D 拖动中不跑 fitBlockLabels、松手后跑一次；
         3D 拖动中不重画藏着的 2D 平面图、松手后补画 */
      {
        let nCat = 0;
        const ca = catalogAll;
        catalogAll = function () {
          nCat++;
          return ca.apply(this, arguments);
        };
        try {
          drawFurniture();
        } finally {
          catalogAll = ca;
        }
        T('s28e-50-itemspec-map', nCat <= 2, '画一次 25 件家具调用 catalogAll ' + nCat + ' 次');

        await toView('2d');
        const itD = state.items[12];
        const svgD = document.querySelector('#svg2d');
        const fgD = () => document.querySelector('#furn [data-uid="' + itD.uid + '"]');
        const rD = fgD().getBoundingClientRect();
        const sx = rD.left + rD.width / 2,
          sy = rD.top + rD.height / 2;
        const fireD = (type, x, y) => {
          const tgt = type === 'pointerdown' ? document.elementFromPoint(x, y) || svgD : svgD;
          tgt.dispatchEvent(
            new PointerEvent(type, {
              clientX: x,
              clientY: y,
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              isPrimary: true,
              button: 0,
              buttons: type === 'pointerup' ? 0 : 1,
            })
          );
        };
        let nFit = 0;
        const fb = fitBlockLabels;
        fitBlockLabels = function () {
          nFit++;
          return fb.apply(this, arguments);
        };
        let fitMoves = -1,
          fitUp = -1;
        const xD0 = itD.x;
        try {
          fireD('pointerdown', sx, sy);
          nFit = 0;
          for (let i = 1; i <= 6; i++) fireD('pointermove', sx + i * 6, sy + i * 2);
          fitMoves = nFit;
          nFit = 0;
          fireD('pointerup', sx + 36, sy + 12);
          fitUp = nFit;
        } finally {
          fitBlockLabels = fb;
        }
        T(
          's28e-50-drag-no-fitblock',
          itD.x !== xD0 && fitMoves === 0 && fitUp === 1,
          '拖了 ' +
            (itD.x - xD0).toFixed(2) +
            'ft · 拖动中 fitBlockLabels ' +
            fitMoves +
            ' 次 · 松手后 ' +
            fitUp +
            ' 次'
        );

        await toView('doll');
        setCamMode('doll');
        three.controls.target.set(CX3, 1, CY3);
        three.cam.position.set(CX3, 14, CY3 + 14);
        three.controls.update();
        await wait(150);
        const cv = document.querySelector('#c3d'),
          r3 = cv.getBoundingClientRect();
        three.cam.updateMatrixWorld(true);
        const it3 = state.items.find((i) => {
          const v = new THREE.Vector3(i.x, 1, i.y).project(three.cam);
          const x = r3.left + (v.x * 0.5 + 0.5) * r3.width,
            y = r3.top + (-v.y * 0.5 + 0.5) * r3.height;
          const h = pickFurniture({ clientX: x, clientY: y });
          return h && h.uid === i.uid;
        });
        const pr = (i) => {
          const v = new THREE.Vector3(i.x, 1, i.y).project(three.cam);
          return [r3.left + (v.x * 0.5 + 0.5) * r3.width, r3.top + (-v.y * 0.5 + 0.5) * r3.height];
        };
        const PE3 = (t, x, y) =>
          cv.dispatchEvent(
            new PointerEvent(t, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              pointerId: 1,
              pointerType: 'mouse',
              button: 0,
              buttons: t === 'pointerup' ? 0 : 1,
              isPrimary: true,
            })
          );
        let kept = null,
          redrawn = null,
          moved3 = false;
        if (it3) {
          const [ax, ay] = pr(it3);
          const x30 = it3.x;
          PE3('pointerdown', ax, ay);
          await wait(30);
          const node0 = document.querySelector('#furn').firstElementChild;
          for (let i = 1; i <= 5; i++) PE3('pointermove', ax + i * 12, ay + i * 4);
          const rec = three.furnMap.get(it3.uid);
          moved3 = it3.x !== x30 && !!rec && Math.abs(rec.g.position.x - it3.x) < 1e-9;
          kept = document.querySelector('#furn').firstElementChild === node0;
          PE3('pointerup', ax + 60, ay + 20);
          await wait(30);
          redrawn = document.querySelector('#furn').firstElementChild !== node0;
        }
        T(
          's28e-50-3d-drag-skips-hidden-2d',
          !!it3 && moved3 && kept === true && redrawn === true,
          (it3 ? '' : '找不到能点中的家具 · ') +
            '3D 跟着动=' +
            moved3 +
            ' · 拖动中 2D 没重画=' +
            kept +
            ' · 松手后补画=' +
            redrawn
        );
      }
      /* ===== e10 · S28e 复核第 1 轮（三位审查者的发现，先在起点 d693bf2 上红）===== */
      const lampSrcs = () => {
        const out = [];
        three.furnGroup.traverse((o) => {
          if (o.isLight && o.userData && o.userData.lampSrc) out.push(o);
        });
        return out;
      };
      const litP = () => liveLights().p.filter((o) => o.intensity > 0);
      const samePos = (A, B) => A.length === B.length && A.every((a) => B.some((b) => a.distanceTo(b) < 1e-3));
      const fpAt = async (x, z) => {
        three.fpPos = new THREE.Vector3(x, eyeY(), z);
        three.fpDir = new THREE.Vector3(0, 0, -1);
        if (state.view !== 'fp') await toView('fp');
        setCamMode('fp');
        await wait(100);
      };
      const lampF = CATALOG.find((c) => c.id === 'hektar_f');

      /* r1a · R1-02 / ADV-02：选中的几盏里没有可投影的灯（建模落地灯 / 台灯 / 镜前灯都不带 shadowOK）——
         带阴影那一格照样要给一盏（不投影），亮着的点光 = min(6, 光源数)。以前这一格空着，第 6 近的那盏一直不亮 */
      {
        state.items = [];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2,
            rr = 2 + i;
          state.items.push({
            uid: uidSeq++,
            ref: lampF.id,
            x: CX3 + Math.cos(a) * rr,
            y: CY3 + 1 + Math.sin(a) * rr,
            rot: 0,
          });
        }
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        const S7 = lampSrcs().filter((o) => o.isPointLight);
        const shOK = S7.filter((o) => o.userData.shadowOK).length;
        const cp = three.cam.position;
        const want = S7.map((o) => ({ w: wp(o), d: wp(o).distanceTo(cp) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 6)
          .map((x) => lampSpot(x.w)); // 贴墙的落地灯画的时候往屋里让开一点（lampSpot），位置按让开以后的比
        const on = litP().map(wp);
        T(
          's28e-r1-pool-no-shadow-lamps-all-lit',
          S7.length === 7 && shOK === 0 && on.length === 6 && samePos(on, want),
          '7 盏 ' +
            lampF.id +
            '（可投影 ' +
            shOK +
            ' 盏）· 亮着的点光 ' +
            on.length +
            ' 个（要 6 个 = 最近的 6 盏：' +
            samePos(on, want) +
            '）'
        );
      }

      /* r1b · ADV-01：池子按「在相机这里的贡献」挑，不按纯距离 —— 6 盏弱落地灯（0.5）比同屋的吸顶灯（≈100）离相机近，
         吸顶灯照样要在池子里（以前 6 盏落地灯占满池子，整屋变黑） */
      {
        state.items = [{ uid: uidSeq++, ref: 'cl-flush', x: CX3 + 12, y: CY3 + 1, rot: 0 }];
        for (let i = 0; i < 6; i++) {
          const a = Math.PI / 2 + (i / 5) * Math.PI,
            rr = 2.2 + i * 0.4;
          state.items.push({
            uid: uidSeq++,
            ref: lampF.id,
            x: CX3 + Math.cos(a) * rr,
            y: CY3 + 1 + Math.sin(a) * rr,
            rot: 0,
          });
        }
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        const srcP = lampSrcs().filter((o) => o.isPointLight);
        const strong = srcP.find((o) => o.userData.shadowOK);
        const cp = three.cam.position;
        const dS = strong ? wp(strong).distanceTo(cp) : 0;
        const nearer = srcP.filter((o) => o !== strong && wp(o).distanceTo(cp) < dS).length;
        const on = litP().map(wp);
        const strongLit = !!strong && on.some((v) => v.distanceTo(wp(strong)) < 1e-3);
        T(
          's28e-r1-pool-weak-lamps-dont-crowd-out',
          !!strong && nearer === 6 && strongLit && on.length === 6,
          '吸顶灯 ' +
            dS.toFixed(1) +
            'ft（强度 ' +
            (strong ? strong.intensity.toFixed(1) : '-') +
            '）· 比它近的落地灯 ' +
            nearer +
            ' 盏（强度 ' +
            (srcP.find((o) => o !== strong) || { intensity: 0 }).intensity +
            '）· 吸顶灯在池子里=' +
            strongLit +
            ' · 亮着 ' +
            on.length
        );
      }

      /* r1c · ADV-05：池子里没分到灯的格（强度 0）着色器整段跳过 —— 主视图现编一个光照材质的 program，抓它的片元着色器源码：
         6 个点光 + 2 个聚光的循环体都套着「颜色 × 强度 = 0 就跳过」的 uniform 判据（俯瞰 / 没有灯时每帧不再白算 8 盏灯）。
         three 链接完就把着色器对象删了（getShaderSource 拿不到），所以在 shaderSource 那一下抓 */
      {
        const gl = three.renderer.getContext();
        const got = [];
        const ss0 = gl.shaderSource;
        gl.shaderSource = function (sh, src) {
          got.push(String(src));
          return ss0.call(this, sh, src);
        };
        const matC = new THREE.MeshStandardMaterial({ color: 0x808080, roughness: 0.6 });
        matC.defines = { S28E_R1C: 1 }; // 新的 program 键：一定现编
        const meshC = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matC);
        try {
          const proxyC = Object.create(three.scene);
          proxyC.traverse = function (cb) {
            cb(meshC);
          };
          three.renderer.compile(proxyC, three.cam);
        } finally {
          gl.shaderSource = ss0;
          matC.dispose();
          meshC.geometry.dispose();
        }
        const fsrc = got.find((x) => /RE_Direct\(/.test(x) && /pointLights\[/.test(x)) || '';
        const np = (fsrc.match(/if \( dot\( pointLight\.color, vec3\( 1\.0 \) \) > 0\.0 \)/g) || []).length,
          ns = (fsrc.match(/if \( dot\( spotLight\.color, vec3\( 1\.0 \) \) > 0\.0 \)/g) || []).length;
        T(
          's28e-r1-zero-light-skip',
          !!fsrc && np === LIGHT_POOL.pt && ns === LIGHT_POOL.sp,
          '现编的光照材质：抓到片元着色器=' +
            !!fsrc +
            ' · 点光跳过判据 ' +
            np +
            '/' +
            LIGHT_POOL.pt +
            ' · 聚光 ' +
            ns +
            '/' +
            LIGHT_POOL.sp
        );
      }

      /* r1d · R1-03：镜子的分批编译 / PMREM 预热进行到一半时开始光追 —— 光追结束后要接着烘（以前那几个中止分支只记一笔 _mirPending，
         之后没人再排：刚进室内就拍效果图，镜子从此不烘、一直照着窗外全景）。光追只占位（三个中止分支只看 three.photo；
         真光追的收尾那条路由 t_pt 断）；PMREM 预热重新走两批，批间的空档就是光追插进来的窗口 */
      {
        state.items = [];
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        await wait(1500);
        let nB = 0;
        const impB = installMirrorProbes;
        installMirrorProbes = function () {
          nB++;
          return impB.apply(this, arguments);
        };
        let during = -1,
          pendAfter = null;
        try {
          _pmWarmDone = false;
          three._mirPending = true;
          scheduleMirrorBake(0);
          await wait(5);
          three.photo = { cancel() {} };
          await wait(400);
          during = nB;
          three.photo = null;
          await wait(1500);
          pendAfter = three._mirPending;
        } finally {
          installMirrorProbes = impB;
          three.photo = null;
        }
        const mir = (three.mirrors || []).filter((m) => {
          for (let q = m; q; q = q.parent) if (!q.visible) return false;
          return true;
        });
        const baked = mir.filter((m) => m.material.envMap && m.material.envMap.isCubeTexture).length;
        T(
          's28e-r1-photo-resumes-mirror-bake',
          during === 0 && nB >= 1 && pendAfter === false && baked === mir.length,
          '光追期间烘 ' +
            during +
            ' 次 · 结束后烘 ' +
            (nB - Math.max(0, during)) +
            ' 次 · 待烘=' +
            pendAfter +
            ' · 镜子 ' +
            baked +
            '/' +
            mir.length +
            ' 面有房间反射'
        );
      }

      /* r1e · ADV-04：进过室内、烘过一次之后，俯瞰里的静态重建（确定一次全屋地面）同样补烘；落地镜在俯瞰里转 180°，烘焙法线跟着转
         （以前俯瞰一律等回室内：洁具镜退回窗外全景、落地镜一直照着转之前的方向）。首次进室内之前的俯瞰照旧不烘（e0） */
      {
        const knap = CATALOG.find((c) => c.id === 'knapper') || CATALOG.find((c) => c.model === 'knapper');
        state.items = [{ uid: uidSeq++, ref: knap.id, x: CX3 + 2, y: CY3 + 2, rot: 0 }];
        drawFurniture();
        await fpAt(CX3, CY3 + 6);
        await wait(1500);
        const fpOnce = !!three._mirBakedOnce;
        await toView('doll');
        setCamMode('doll');
        await wait(1500);
        let nD = 0;
        const impD = installMirrorProbes;
        installMirrorProbes = function () {
          if (three && three.camMode !== 'fp') nD++;
          return impD.apply(this, arguments);
        };
        const fmE = DOC.floorMat;
        let sanOK = false,
          nOK = false,
          otherOK = false,
          nInfo = '';
        try {
          DOC.floorMat = fmE === 'walnut' ? 'oakLight' : 'walnut';
          geoChanged();
          await wait(1800);
          const sm = (three.mirrors || []).filter((m) => {
            for (let q = m; q; q = q.parent) if (!q.visible) return false;
            return true;
          });
          sanOK = sm.length > 0 && sm.every((m) => m.material.envMap && m.material.envMap.isCubeTexture);
          const itK = state.items[0];
          itK.rot = 180;
          drawFurniture();
          await wait(1500);
          let fm = null;
          three.furnMap.get(itK.uid).g.traverse((o) => {
            if (o.isMesh && o.userData.mirrorFurn) fm = o;
          });
          const dW = fm ? fm.getWorldDirection(new THREE.Vector3()) : null,
            nB = fm && fm.userData.mirrorN;
          nOK = !!(dW && nB && Math.abs(nB[0] - dW.x) < 1e-6 && Math.abs(nB[2] - dW.z) < 1e-6);
          nInfo = nB
            ? '[' +
              nB.map((v) => v.toFixed(2)).join(',') +
              '] / 实际 [' +
              dW.x.toFixed(2) +
              ',0,' +
              dW.z.toFixed(2) +
              ']'
            : '没烘';
          /* 换了一套房子（另一批材质）照旧等进室内：「烘过一次」记的是哪份户型，不是这份就当没烘过 —— 俯瞰里重建只记一笔 */
          const nD0 = nD,
            once0 = three._mirBakedOnce;
          three._mirBakedOnce = '__另一份户型__';
          try {
            DOC.floorMat = fmE === 'walnut' ? 'oakNatural' : 'walnut';
            geoChanged();
            await wait(1500);
            otherOK = nD === nD0 && three._mirPending === true;
          } finally {
            three._mirBakedOnce = once0;
          }
        } finally {
          installMirrorProbes = impD;
          DOC.floorMat = fmE;
          geoChanged();
          await wait(300);
        }
        T(
          's28e-r1-doll-rebake-after-fp',
          fpOnce && nD >= 2 && sanOK && nOK && otherOK,
          '室内烘过=' +
            fpOnce +
            ' · 俯瞰里补烘 ' +
            nD +
            ' 次 · 重建后洁具镜有房间反射=' +
            sanOK +
            ' · 落地镜转 180° 后烘焙法线 ' +
            nInfo +
            ' · 烘过的是另一份户型时俯瞰里重建不烘=' +
            otherOK
        );
      }

      /* r1f · r1-03：3D 装修里撤销一步、或者在装修里切视图，画布左下角那一格要写 3D 的操作说明（#hint 在编辑模式下藏着）——
         以前 restoreState / setView 只清掉 2D 的编辑提示，左下角就空着了 */
      {
        state.items = [];
        drawFurniture();
        await toView('doll');
        setCamMode('doll');
        enterArea('deco');
        await wait(150);
        wallEdit.sel = null;
        editModeViewUI();
        const msgW = () => (document.querySelector('#wMsg') || {}).textContent || '';
        const shownW = () => {
          const e = document.querySelector('#wMsg');
          return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
        };
        const h0 = msgW();
        const fmH = DOC.floorMat;
        pushUndo('s28e:r1h', true);
        DOC.floorMat = fmH === 'walnut' ? 'oakLight' : 'walnut';
        geoChanged();
        await wait(300);
        wMsg('已套用…（' + modKey() + 'Z 撤回）');
        undoStep();
        await wait(400);
        const h1 = msgW(),
          s1 = shownW();
        setView('2d');
        await wait(200);
        setView('doll');
        await wait(400);
        const h2 = msgW(),
          s2 = shownW();
        enterArea('furn');
        await wait(100);
        T(
          's28e-r1-3d-edit-hint-after-undo',
          /单击 = 选中地面/.test(h0) && h1 === h0 && s1 && h2 === h0 && s2 && DOC.floorMat === fmH,
          '进装修「' +
            h0 +
            '」· 撤销后「' +
            h1 +
            '」（看得见=' +
            s1 +
            '）· 回 2D 再进俯瞰「' +
            h2 +
            '」（看得见=' +
            s2 +
            '）'
        );
      }

      /* ===== e11 · S28e 复核第 2 轮（三位审查者的发现，先在修复之前的 178ae4c 上红）===== */
      const shownM = () => (three.mirrors || []).filter((m) => effVis(m));
      /* 一面镜子烘的立方体贴图 6 个面的平均亮度（读渲染目标本身，不经屏幕） */
      const cubeMeans = (m) => {
        const rt = m && m.userData.mirrorEnv;
        if (!rt) return null;
        const N = rt.width,
          buf = new Uint8Array(N * N * 4),
          out = [];
        for (let f = 0; f < 6; f++) {
          three.renderer.readRenderTargetPixels(rt, 0, 0, N, N, buf, f);
          let s = 0;
          for (let i = 0; i < buf.length; i += 4) s += buf[i] + buf[i + 1] + buf[i + 2];
          out.push(s / (N * N * 3));
        }
        return out;
      };
      /* 现在挂着的那张 vs 当场重烘的那张：各面平均亮度的最大差（镜子都比，取最大） */
      const staleVsFresh = () => {
        const A = shownM().map(cubeMeans);
        installMirrorProbes();
        const B = shownM().map(cubeMeans);
        let g = 0;
        for (let i = 0; i < Math.max(A.length, B.length); i++) {
          if (!A[i] || !B[i]) return Infinity;
          for (let f = 0; f < 6; f++) g = Math.max(g, Math.abs(A[i][f] - B[i][f]));
        }
        return A.length ? g : Infinity;
      };

      /* r2a · R2-01 / R2-02：室内确定一个墙色、紧接着悬停另一个色（预览中），之后移开（预览还原）——
         镜子里必须是确定的那个色：预览期间一次都不烘（以前烘焙落在预览里，把预览的色烘进镜子，还原之后没人再烘），
         确定之后先排的那次立即烘（0ms，以前被同一轮里 mirrorCtxCheck 的缺省 400ms 推后 = 正好撞进预览）；
         另一种顺序：确定之后、重建之前就开始悬停（重建落在预览里）—— 等预览收起再烘。
         再确定一次：重建出来的新镜面当场就挂着旧镜面烘好的那张（不退回窗外全景），100ms 内已经重烘 */
      {
        state.items = [];
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        await wait(1500);
        const m0 = shownM()[0];
        let rmW = null,
          hadPoly = false,
          wc0 = null,
          slotW = null;
        let d1 = -1,
          g1 = Infinity,
          d2 = -1,
          g2 = Infinity,
          adopt = null,
          n100 = -1,
          nMirC = 0,
          sens = 0;
        const L = '#f7f6f2',
          D = '#2b2b2d';
        const log = [];
        const impW = installMirrorProbes,
          bsW = buildStatic3D;
        try {
          if (m0) {
            const mp = wp(m0);
            rmW =
              effRooms()
                .filter((r) => r.pos)
                .sort(
                  (a, b) => Math.hypot(a.pos[0] - mp.x, a.pos[1] - mp.z) - Math.hypot(b.pos[0] - mp.x, b.pos[1] - mp.z)
                )[0] || null;
          }
          if (rmW) {
            hadPoly = !!rmW.poly;
            wc0 = rmW.wallColor || null;
            if (!hadPoly) claimRoomRegions([rmW.id]);
            rmW.wallColor = L;
            geoChanged();
            await wait(1500);
            const cL = shownM().map(cubeMeans);
            rmW.wallColor = D;
            geoChanged();
            await wait(1500);
            const cD = shownM().map(cubeMeans);
            /* 前提：这面墙的颜色在镜子里看得出来（否则下面的比较什么都不证明） */
            for (let i = 0; i < Math.min(cL.length, cD.length); i++)
              if (cL[i] && cD[i]) for (let f = 0; f < 6; f++) sens = Math.max(sens, Math.abs(cL[i][f] - cD[i][f]));
            enterArea('deco');
            await wait(150);
            wallEdit.sel = { kind: 'room', id: rmW.id };
            updateWallBarFromSel();
            await wait(50);
            /* 从右栏「墙面」那一行打开（与真点一样：没有行的选择器在确定之后会被 matSync 收起） */
            const rowW = document.querySelector('#mrWall');
            if (rowW) rowW.click();
            await wait(100);
            slotW = MP.slot && MP.slot.key === 'roomWall' ? MP.slot : null;
            installMirrorProbes = function () {
              log.push(previewLive());
              return impW.apply(this, arguments);
            };
            // ① 先悬停 L、点下去（确定 L），60ms 后悬停 D 停 1.5s，移开，再等 1.5s
            log.length = 0;
            mpPreview(L);
            await wait(30);
            mpPick(L);
            await wait(60);
            mpPreview(D);
            await wait(1500);
            mpUnpreview();
            await wait(1500);
            d1 = log.filter((x) => x).length;
            g1 = staleVsFresh();
            // ② 确定 D，同一拍（重建之前）就悬停 L，停 1.5s，移开，再等 1.5s
            log.length = 0;
            mpPick(D);
            mpPreview(L);
            await wait(1500);
            mpUnpreview();
            await wait(1500);
            d2 = log.filter((x) => x).length;
            g2 = staleVsFresh();
            // ③ 再确定一次 L：重建出来的新镜面当场挂着的是什么、100ms 内烘了没有
            await wait(600);
            buildStatic3D = function () {
              const r = bsW.apply(this, arguments);
              adopt = shownM().map((m) => !!(m.material.envMap && m.material.envMap.isCubeTexture));
              return r;
            };
            nMirC = log.length;
            setRoomWallColor(rmW, L);
            await wait(100);
            n100 = log.length - nMirC;
          }
        } finally {
          installMirrorProbes = impW;
          buildStatic3D = bsW;
          try {
            mpUnpreview();
            mpClose();
          } catch (_e) {
            /* 收尾失败不影响结果 */
          }
          wallEdit.sel = null;
          enterArea('furn');
          if (rmW) {
            if (wc0) rmW.wallColor = wc0;
            else delete rmW.wallColor;
            if (!hadPoly) delete rmW.poly;
            geoChanged();
          }
          await wait(600);
        }
        T(
          's28e-r2-preview-never-bakes-mirror',
          !!rmW && !!slotW && sens > 8 && d1 === 0 && g1 < 1 && d2 === 0 && g2 < 1,
          (rmW ? '镜子所在的房间「' + roomFallbackName(rmW) + '」' : '找不到镜子 / 房间') +
            (slotW ? '' : ' · 墙面选择器没打开') +
            ' · 白墙 / 黑墙在镜子里差 ' +
            sens.toFixed(1) +
            ' · ① 确定白后 60ms 悬停黑：预览中烘了 ' +
            d1 +
            ' 次、还原后与当场重烘差 ' +
            g1.toFixed(1) +
            ' · ② 确定黑、重建之前就悬停白：预览中烘了 ' +
            d2 +
            ' 次、还原后差 ' +
            g2.toFixed(1)
        );
        T(
          's28e-r2-fp-rebuild-mirror-no-flash',
          !!adopt && adopt.length > 0 && adopt.every((x) => x) && n100 >= 1,
          '重建当场新镜面挂着房间反射 ' +
            (adopt ? adopt.filter((x) => x).length + ' / ' + adopt.length : '（没重建）') +
            ' · 确定后 100ms 内烘了 ' +
            n100 +
            ' 次'
        );
      }

      /* r2b · R2-ADV-01：进过室内以后回俯瞰装修，逐张悬停整屋配色卡、每张停 0.6s（比补烘的防抖 400ms 长）——
         一次都不烘镜子（预览是暂时的；以前「整棵换」那条路照常防抖补烘：每张卡烘一次，冷缓存下另编立方体渲染目标那一套，170–200ms 的长任务），
         每张新编 program ≤ 1 */
      {
        state.items = [];
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        await wait(1500);
        const onceS = three._mirBakedOnce === PLAN_ID;
        await toView('doll');
        setCamMode('doll');
        enterArea('deco');
        await wait(150);
        for (let k = 0; k < 120 && !(_schemeWarm.key && !_schemeWarm.job); k++) await wait(100);
        await wait(600);
        let nS = 0;
        const dS = [];
        const impS = installMirrorProbes;
        installMirrorProbes = function () {
          nS++;
          return impS.apply(this, arguments);
        };
        try {
          mpOpen(MAT_SLOTS.scheme());
          await wait(150);
          rend();
          for (const sc of SCHEMES) {
            const p0 = progs();
            mpPreview(sc.id);
            await wait(600);
            rend();
            dS.push([sc.id, progs() - p0]);
          }
        } finally {
          installMirrorProbes = impS;
          try {
            mpUnpreview();
            mpClose();
          } catch (_e) {
            /* 收尾失败不影响结果 */
          }
        }
        enterArea('furn');
        await wait(600);
        T(
          's28e-r2-doll-scheme-hover-no-bake',
          onceS &&
            (three.mirrors || []).length > 0 &&
            dS.length === SCHEMES.length &&
            nS === 0 &&
            dS.every((x) => x[1] <= 1),
          '进过室内=' +
            onceS +
            ' · 俯瞰里逐张悬停 ' +
            dS.length +
            ' 张配色卡（每张 0.6s）烘镜子 ' +
            nS +
            ' 次 · 每张新编 program：' +
            dS.map((x) => x[0] + ' +' + x[1]).join(' · ')
        );
      }

      /* r2c · S28e-r2-01：镜子每烘一次不再漏一张 PMREM（three 把立方体贴图转成的 384×512 半浮点渲染目标）；删掉落地镜时，
         它的立方体贴图和转出来的那张一起释放（各 −1）。每次烘完都编一次镜面材质（mirrorWarmMain 的做法：PMREM 就在这一步转） */
      {
        const knapL = CATALOG.find((c) => c.id === 'knapper') || CATALOG.find((c) => c.model === 'knapper');
        state.items = [{ uid: uidSeq++, ref: knapL.id, x: CX3 + 2, y: CY3 + 2, rot: 0 }];
        drawFurniture();
        await fpAt(CX3, CY3 + 6);
        await wait(1500);
        const mirAll = () => shownM().concat(furnMirrorMeshes());
        const compileMirrors = () => {
          let cur = null;
          const proxy = Object.create(three.scene);
          proxy.traverse = function (cb) {
            if (cur) cb(cur);
          };
          for (const m of mirAll()) {
            cur = m;
            three.renderer.compile(proxy, three.cam);
          }
          cur = null;
        };
        const tex = [];
        for (let k = 0; k < 5; k++) {
          installMirrorProbes();
          compileMirrors();
          tex.push(three.renderer.info.memory.textures);
        }
        /* 落地镜换色：家具签名变了、位姿没变 → 整件重建。新镜面认领旧镜面烘好的那张（以前位姿指纹没变、不排烘焙，新镜面一直照窗外全景） */
        const itK = state.items[0];
        const mirK = () => {
          let m = null;
          const rec = three.furnMap && three.furnMap.get(itK.uid);
          if (rec)
            rec.g.traverse((o) => {
              if (o.isMesh && o.userData.mirrorFurn) m = o;
            });
          return m;
        };
        const mk0 = mirK();
        itK.color = itK.color === '#c0392b' ? '#2e86c1' : '#c0392b';
        drawFurniture();
        const mk1 = mirK();
        const keptNow = !!mk1 && mk1 !== mk0 && !!(mk1.material.envMap && mk1.material.envMap.isCubeTexture);
        await wait(900);
        const mk2 = mirK();
        const keptLater =
          !!mk2 && !!(mk2.material.envMap && mk2.material.envMap.isCubeTexture) && !!mk2.userData.mirrorEnv;
        T(
          's28e-r2-mirror-recolor-keeps-reflection',
          !!mk0 && keptNow && keptLater && mk0.userData.mirrorEnv === null,
          '落地镜换色重建：新镜面当场有房间反射=' +
            keptNow +
            ' · 0.9s 后=' +
            keptLater +
            ' · 旧镜面的贴图转走了=' +
            (!!mk0 && mk0.userData.mirrorEnv === null)
        );
        const ownK = furnMirrorMeshes().filter((m) => m.userData.mirrorEnv).length;
        const t1 = three.renderer.info.memory.textures;
        state.items = [];
        drawFurniture();
        const t2 = three.renderer.info.memory.textures;
        await wait(600);
        T(
          's28e-r2-mirror-bake-no-pmrem-leak',
          tex[4] === tex[1] && ownK >= 1 && t1 - t2 >= 2 * ownK,
          '烘 5 次（每次烘完编一次镜面）贴图计数 ' +
            tex.join(' → ') +
            ' · 删掉落地镜（自己烘的 ' +
            ownK +
            ' 张）贴图 ' +
            t1 +
            ' → ' +
            t2
        );
      }

      /* r2d · S28e-r2-02 / R2-ADV-02：3D 装修里选中了房间 / 洁具 —— 撤销一步、带着选中切视图之后，左下角照样是选中说明（以前清空了）；
         洁具改五金之后不冒出 2D 的「拖=移动 · 方向键=微调」（QA Q11） */
      {
        state.items = [];
        drawFurniture();
        await toView('doll');
        setCamMode('doll');
        enterArea('deco');
        await wait(150);
        const msgH = () => (document.querySelector('#wMsg') || {}).textContent || '';
        let rmH = effRooms().find((r) => r.poly && !roomSharedWith(r));
        let claimedH = null;
        if (!rmH) {
          const c = effRooms().find((r) => r.pos && !r.poly);
          if (c && claimRoomRegions([c.id]).length) {
            rmH = c;
            claimedH = c;
          }
        }
        const hs = [];
        let selKeep = false;
        if (rmH) {
          wallEdit.sel = { kind: 'room', id: rmH.id };
          drawWallEdit();
          updateWallBarFromSel();
          await wait(50);
          hs.push(msgH());
          const wcH = rmH.wallColor || '';
          setRoomWallColor(rmH, wcH === '#9fb4c8' ? '#c98c6c' : '#9fb4c8');
          await wait(300);
          undoStep();
          await wait(400);
          hs.push(msgH());
          selKeep = !!wallEdit.sel && wallEdit.sel.id === rmH.id;
          setView('2d');
          await wait(200);
          setView('doll');
          await wait(400);
          hs.push(msgH());
          setView('fp');
          await wait(400);
          hs.push(msgH());
          await toView('doll');
          setCamMode('doll');
        }
        const fxH = effFixtures().find((f) => FX_DEFS[f.t]);
        const fs = [];
        if (fxH) {
          decoApplyPick3D({ kind: 'fx', id: fxH.id });
          await wait(50);
          fs.push(msgH());
          const e = entById(fxH.id) || fxH;
          setEntProp(e, { hw: e.hw === 'black' ? 'chrome' : 'black' }, 'fxHw:' + fxH.id);
          await wait(300);
          fs.push(msgH());
          undoStep();
          await wait(400);
          fs.push(msgH());
        }
        wallEdit.sel = null;
        if (claimedH) {
          delete claimedH.poly;
          geoChanged();
        }
        enterArea('furn');
        await wait(300);
        T(
          's28e-r2-3d-hint-with-selection',
          !!rmH &&
            hs.length === 4 &&
            hs.every((h) => /房间/.test(h) && !/拖/.test(h)) &&
            selKeep &&
            !!fxH &&
            fs.length === 3 &&
            fs.every((h) => /右边换外观/.test(h) && !/拖=/.test(h)),
          '选中房间：进装修「' +
            (hs[0] || '') +
            '」· 撤销后「' +
            (hs[1] || '') +
            '」· 回 2D 再进俯瞰「' +
            (hs[2] || '') +
            '」· 按 3「' +
            (hs[3] || '') +
            '」· 选中洁具：点中「' +
            (fs[0] || '') +
            '」· 改五金后「' +
            (fs[1] || '') +
            '」· 撤销后「' +
            (fs[2] || '') +
            '」'
        );
      }

      /* r2e · S28e-r2-04：「场景 ▾ → 关」关掉建模落地灯 / 台灯自己 new 的光源（以前没记 baseI，关灯只熄了灯罩：光源池照样点亮它、光追照样算） */
      {
        state.items = [{ uid: uidSeq++, ref: lampF.id, x: CX3 + 1.5, y: CY3 + 1, rot: 0 }];
        drawFurniture();
        await fpAt(CX3, CY3 + 1);
        const srcL = lampSrcs().filter((o) => o.isPointLight || o.isSpotLight).length;
        const litOn = litP().length,
          ptOn = ptLights().length;
        let litOff = -1,
          ptOff = -1,
          srcOff = -1;
        try {
          setLights(false);
          await wait(100);
          litOff = litP().length;
          ptOff = ptLights().length;
          srcOff = lampSrcs().filter((o) => o.intensity > 0).length;
        } finally {
          setLights(true);
          await wait(100);
        }
        const litBack = litP().length;
        T(
          's28e-r2-lights-off-modeled-lamps',
          srcL >= 1 && litOn >= 1 && litOff === 0 && srcOff === 0 && ptOn - ptOff === srcL && litBack === litOn,
          lampF.id +
            '（光源 ' +
            srcL +
            ' 个）· 开灯池子亮 ' +
            litOn +
            ' 个 → 关灯 ' +
            litOff +
            ' 个（还亮着的光源 ' +
            srcOff +
            ' 个）· 光追的灯 ' +
            ptOn +
            ' → ' +
            ptOff +
            ' · 再开灯 ' +
            litBack +
            ' 个'
        );
        state.items = [];
        drawFurniture();
      }

      /* ===== e12 · S28e 复核第 3 轮（三位审查者的发现，先在修复之前的 2a3e6c1 上红）===== */
      const cubeOn = (m) => !!(m && m.material && m.material.envMap && m.material.envMap.isCubeTexture);
      const furnMirOf = (uid) => {
        let m = null;
        const rec = three.furnMap && three.furnMap.get(uid);
        if (rec)
          rec.g.traverse((o) => {
            if (o.isMesh && o.userData.mirrorFurn) m = o;
          });
        return m;
      };
      const mirIdle = async () => {
        for (let k = 0; k < 40 && (three._mirPending || three._mirBakeT || three._mirJob); k++) await wait(100);
      };
      const msgW3 = () => (document.querySelector('#wMsg') || {}).textContent || '';

      /* r3a · R3-01 / R3-ADV-01：镜子多于 MIRROR_BAKE_MAX（6）面 —— 相机身边 6 面落地镜先烘，户型镜子（远）借离它最近的那面落地镜的贴图。
         室内悬停一张「整棵换」的整屋配色卡（户型镜子随静态树换成新 mesh）、停过补烘的防抖、再移开：户型镜子一直挂着借来的那张
         （出借的落地镜没换，它的贴图还在）。以前 mirrorAdopt 只让借用者接着借「本次转过手」的贴图 → 新镜面空着，预览不排烘焙、
         收起后也没人再烘，一直照窗外楼群。第 7 面落地镜（远、借用者）换色重建（sync3D）：新镜面当场接着借（同根的老问题：
         以前同样认领不到，位姿没变也不重烘） */
      {
        const knapA = CATALOG.find((c) => c.id === 'knapper') || CATALOG.find((c) => c.model === 'knapper');
        state.items = [];
        drawFurniture();
        // 没认领范围的房间先认上：整屋配色给它们刷漆 / 加踢脚线 = 结构变了 → 预览走整棵换
        const claimedA = effRooms()
          .filter((r) => r.pos && !r.poly)
          .map((r) => r.id);
        if (claimedA.length) claimRoomRegions(claimedA);
        geoChanged();
        await wait(300);
        const stat0 = shownM().map(wp);
        let P = null;
        for (let r = 0; r <= 14 && !P; r += 2)
          for (let a = 0; a < 8 && !P; a++) {
            const x = CX3 + Math.cos((a * Math.PI) / 4) * r,
              z = CY3 + Math.sin((a * Math.PI) / 4) * r;
            if (insideFloorPt(x, z) && stat0.every((v) => Math.hypot(v.x - x, v.z - z) >= 7)) P = [x, z];
          }
        let preS = false,
          nS = 0,
          fullId = null,
          during = false,
          during2 = false,
          after = false,
          preF = false,
          keptNow = false,
          keptLater = false;
        const spsA = staticPreviewSwap;
        const swaps = [];
        if (P && knapA && stat0.length) {
          const near = [
            [-1.5, -2],
            [0, -2],
            [1.5, -2],
            [-1.5, 2],
            [0, 2],
            [1.5, 2],
          ];
          state.items = near.map(([dx, dz]) => ({ uid: uidSeq++, ref: knapA.id, x: P[0] + dx, y: P[1] + dz, rot: 0 }));
          state.items.push({ uid: uidSeq++, ref: knapA.id, x: P[0], y: P[1] + 4.5, rot: 0 });
          drawFurniture();
          await fpAt(P[0], P[1]);
          await wait(1500);
          await mirIdle();
          const ownerFurn = (t) =>
            furnMirrorMeshes().some((f) => f.userData.mirrorEnv && f.userData.mirrorEnv.texture === t);
          nS = shownM().length;
          preS = nS >= 1 && shownM().every((m) => cubeOn(m) && !m.userData.mirrorEnv && ownerFurn(m.material.envMap));
          enterArea('deco');
          await wait(150);
          staticPreviewSwap = function () {
            const r = spsA.apply(this, arguments);
            swaps.push(r);
            return r;
          };
          try {
            mpOpen(MAT_SLOTS.scheme());
            await wait(150);
            for (const sc of SCHEMES) {
              swaps.length = 0;
              mpPreview(sc.id);
              await wait(80);
              if (swaps.includes('full')) {
                fullId = sc.id;
                break;
              }
              mpUnpreview();
              await wait(80);
            }
            if (fullId) {
              during = shownM().length === nS && shownM().every(cubeOn);
              await wait(700); // 比补烘的防抖（400ms）长
              during2 = shownM().every(cubeOn);
              mpUnpreview();
              mpClose();
              await wait(1500);
              await mirIdle();
              after = shownM().length === nS && shownM().every(cubeOn);
            }
          } finally {
            staticPreviewSwap = spsA;
            try {
              mpUnpreview();
              mpClose();
            } catch (_e) {
              /* 收尾失败不影响结果 */
            }
          }
          enterArea('furn');
          await wait(300);
          await mirIdle();
          const itF = state.items[6];
          const mF0 = furnMirOf(itF.uid);
          preF = !!mF0 && cubeOn(mF0) && !mF0.userData.mirrorEnv;
          if (preF) {
            itF.color = itF.color === '#c0392b' ? '#2e86c1' : '#c0392b';
            drawFurniture();
            const mF1 = furnMirOf(itF.uid);
            keptNow = !!mF1 && mF1 !== mF0 && cubeOn(mF1);
            await wait(900);
            keptLater = cubeOn(furnMirOf(itF.uid));
          }
        }
        state.items = [];
        drawFurniture();
        for (const r of effRooms()) if (claimedA.includes(r.id)) delete r.poly; // 预览还原会换掉房间对象：按 id 现找
        geoChanged();
        await wait(600);
        T(
          's28e-r3-lend-preview-keeps-reflection',
          preS && !!fullId && during && during2 && after,
          (P ? '站位离户型镜子 ≥ 7ft' : '找不到离户型镜子 ≥ 7ft 的站位') +
            ' · 户型镜子 ' +
            nS +
            ' 面都借落地镜的=' +
            preS +
            ' · 整棵换的配色卡 ' +
            (fullId || '（没有）') +
            ' · 预览当场仍有反射=' +
            during +
            ' · 0.7s 后=' +
            during2 +
            ' · 收起 1.5s 后=' +
            after
        );
        T(
          's28e-r3-lend-recolor-keeps-reflection',
          preF && keptNow && keptLater,
          '第 7 面落地镜借着别人的=' + preF + ' · 换色重建当场仍有反射=' + keptNow + ' · 0.9s 后=' + keptLater
        );
      }

      /* r3b · S28e-r3-01：每切一次昼夜 / 窗外就漏一张环境 PMREM（1536×2048 半浮点渲染目标，约 25MB 显存；起点就有）——
         buildEnvironment 只 dispose 了渲染目标的纹理（three r147 对渲染目标纹理的 dispose 什么都不放），渲染目标本身没人释放。
         切一轮（夜 / 日 / 三个窗外预设 / 回原来的）再切两轮：第一轮之后贴图计数不再涨（全景画布按预设缓存，第一次用到 +1） */
      {
        state.items = [];
        drawFurniture();
        await toView('doll');
        setCamMode('doll');
        await wait(300);
        const n0 = !!three.night,
          p0 = three.preset || 'seattle-city';
        const others = ENV_BTNS.map((x) => x[1])
          .filter((p) => p !== p0)
          .slice(0, 3);
        const round = () => {
          setDayNight(!n0);
          setDayNight(n0);
          for (const p of others) setPreset(p);
          setPreset(p0);
          rend();
          return three.renderer.info.memory.textures;
        };
        const tx = [three.renderer.info.memory.textures];
        try {
          for (let k = 0; k < 3; k++) tx.push(round());
        } finally {
          if (!!three.night !== n0) setDayNight(n0);
          if ((three.preset || 'seattle-city') !== p0) setPreset(p0);
        }
        T(
          's28e-r3-env-switch-no-leak',
          others.length >= 2 && tx[3] === tx[1] && tx[2] === tx[1],
          '每轮切 ' + (2 + others.length + 1) + ' 次（昼夜 + 窗外）· 贴图计数 ' + tx.join(' → ')
        );
      }

      /* r3c / r3d 用：室内对准一个世界点（相机摆在 ex, ez 的眼高处），返回第一个命中 / 命中面法线（翻到迎着射线那侧）/ decoPick3D 的结果 */
      const aimPick = (tx, ty, tz, ex, ez) => {
        three.fpPos = new THREE.Vector3(ex, eyeY(), ez);
        three.cam.position.set(ex, eyeY(), ez);
        const d = new THREE.Vector3(tx - ex, ty - eyeY(), tz - ez).normalize();
        three.fpYaw = Math.atan2(d.x, d.z);
        three.fpPitch = Math.asin(d.y);
        fpAim();
        three.cam.updateMatrixWorld(true);
        const v = new THREE.Vector3(tx, ty, tz).project(three.cam);
        const c = three.canvas.getBoundingClientRect();
        const ev = { clientX: c.left + ((v.x + 1) / 2) * c.width, clientY: c.top + ((1 - v.y) / 2) * c.height };
        const h = pick3DRay(ev)[0] || null;
        let n = null;
        if (h && h.face) {
          n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
          if (n.dot(h.point.clone().sub(three.cam.position)) > 0) n.negate();
        }
        return { h, n, t: decoPick3D(ev) };
      };
      const tStr = (t) => (t ? t.kind + ':' + (t.id || '') + (t.upper ? ':upper' : '') : 'null');
      /* 台面 r 的吊柜（upper）/ 地柜正面中心：从正前方几个距离里第一个站得住的地方对准它；near = 第一个命中就在它附近（没被别的东西挡住） */
      const frontAim = (r, upper) => {
        let tx, ty, tz, nx, nz, ks;
        if (upper) {
          const UP = upperPieces(r),
            pc = UP.pieces[0];
          tx = (pc.a[0] + pc.b[0]) / 2 + pc.n[0] * UPPER_D;
          tz = (pc.a[1] + pc.b[1]) / 2 + pc.n[1] * UPPER_D;
          ty = curElev() + (UP.y0 + UP.y1) / 2;
          nx = pc.n[0];
          nz = pc.n[1];
          ks = [6, 4.5, 3];
        } else {
          const a = r.path[0],
            b = r.path[1],
            nn = runNormal(b[0] - a[0], b[1] - a[1], a[0], a[1]);
          tx = (a[0] + b[0]) / 2 + nn[0] * r.depth * 0.98;
          tz = (a[1] + b[1]) / 2 + nn[1] * r.depth * 0.98;
          ty = curElev() + r.topH * 0.5;
          nx = nn[0];
          nz = nn[1];
          ks = [5, 3.5, 2.5];
        }
        for (const k of ks) {
          const ex = tx + nx * k,
            ez = tz + nz * k;
          if (!insideFloorPt(ex, ez)) continue;
          const o = aimPick(tx, ty, tz, ex, ez);
          return { near: !!o.h && o.h.point.distanceTo(new THREE.Vector3(tx, ty, tz)) < 0.3, t: o.t };
        }
        return null;
      };
      /* 沿一段实墙加一段带吊柜的台面（同审查者的探针）；室内从正前方看得见它的吊柜和地柜才用 ——
         个人户型里有的墙前面是自带厨房 / 中岛 / 别的墙，换下一段 */
      let runU = null;
      {
        enterArea('deco');
        await fpAt(CX3, CY3);
        await wait(200);
        const walls = effWalls()
          .filter((s) => s.t === 'w' && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 7)
          .sort((p, q) => Math.hypot(q.x2 - q.x1, q.y2 - q.y1) - Math.hypot(p.x2 - p.x1, p.y2 - p.y1));
        let tries = 0;
        for (const s of walls) {
          if (runU || tries >= 12) break;
          const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1),
            u = [(s.x2 - s.x1) / L, (s.y2 - s.y1) / L],
            n = [-u[1], u[0]],
            half = (s.wd != null ? s.wd : 6.5) / S / 2,
            mid = [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2];
          for (const sg of [1, -1]) {
            const t = [mid[0] + n[0] * sg * (half + 1.5), mid[1] + n[1] * sg * (half + 1.5)];
            if (!insideFloorPt(t[0], t[1])) continue;
            const off = half + 0.03;
            const a = [s.x1 + u[0] * 1.5 + n[0] * sg * off, s.y1 + u[1] * 1.5 + n[1] * sg * off],
              b = [s.x2 - u[0] * 1.5 + n[0] * sg * off, s.y2 - u[1] * 1.5 + n[1] * sg * off];
            const r = pushUserRun([a, b], 2.0, 2.95);
            r.upper = { h: 70 };
            if (upperPieces(r).pieces.length) {
              tries++;
              geoChanged();
              await wait(300);
              const fu = frontAim(r, true),
                fb = frontAim(r, false);
              if (fu && fu.near && fb && fb.near) {
                runU = r;
                break;
              }
            }
            DOC.runs.splice(DOC.runs.indexOf(r), 1);
            geoChanged();
            await wait(100);
          }
        }
        await wait(300);
      }
      const runNow = () => (runU ? (DOC.runs || []).find((x) => x.id === runU.id) || null : null);

      /* r3c · R3-ADV-03：3D 装修里点中吊柜，左下角写「吊柜 ｜ …」；之后改吊柜颜色、撤销、切到室内 —— 照样是「吊柜」
         （以前选中只记了 {kind, id}，之后的刷新都按地柜写「台面 / 橱柜 ｜ …」） */
      {
        enterArea('deco');
        await toView('doll');
        setCamMode('doll');
        await wait(150);
        const hU = [];
        const r = runNow();
        if (r) {
          decoApplyPick3D({ kind: 'run', id: r.id, upper: true });
          await wait(50);
          hU.push(msgW3());
          const cU = UPPER_COLORS.map((x) => x[0]).find((c) => c !== ((r.upper && r.upper.c) || 'same'));
          setEntProp(r, { upper: Object.assign({}, r.upper, { c: cU }) }, 'runUpperC:' + r.id);
          await wait(300);
          hU.push(msgW3());
          undoStep();
          await wait(400);
          hU.push(msgW3());
          await toView('fp');
          await wait(300);
          hU.push(msgW3());
        }
        T(
          's28e-r3-upper-hint-consistent',
          !!r && hU.length === 4 && hU.every((h) => /^吊柜 ｜/.test(h)),
          r
            ? '点中吊柜「' + hU[0] + '」· 改吊柜颜色后「' + hU[1] + '」· 撤销后「' + hU[2] + '」· 按 3「' + hU[3] + '」'
            : '沿墙加不上带吊柜的台面'
        );
        wallEdit.sel = null;
      }

      /* r4a · R4-01：3D 装修里点中吊柜之后，吊柜没了 —— 右栏「高度」点「不装」、按 3、回 2D 再按 2、⌘⇧Z 重做到没有吊柜的那一步、
         ⌘Z 撤掉加吊柜的那一步：左下角都不许再写「吊柜」（第 3 轮把 upper 记进了 wallEdit.sel，之后没人管它：吊柜去掉了照样写「吊柜 ｜ …」）。
         口径：选中里的 upper 只记「点中的是吊柜」，写提示时按当前文档现判这段台面现在有没有吊柜 —— ⌘Z 撤掉「不装」、吊柜回来了，照样是「吊柜」；
         重新点中（室内对准地柜正面 = 台面 / 橱柜，再对准吊柜正面）又写「吊柜」 */
      {
        const kd = (k, o) =>
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}))
          );
        const btnH = (v) => document.querySelector('#upH button[data-v="' + v + '"]');
        const isRun = (s) => /^台面 \/ 橱柜 ｜/.test(s || '');
        const isUp = (s) => /^吊柜 ｜/.test(s || '');
        const cut = (s) => (s || '（空）').split(' ｜')[0];
        enterArea('deco');
        await toView('doll');
        setCamMode('doll');
        await wait(150);
        const h = {};
        const r = runNow();
        if (r && btnH(0) && btnH(70)) {
          decoApplyPick3D({ kind: 'run', id: r.id, upper: true });
          await wait(50);
          h.pick = msgW3();
          btnH(0).click(); // 右栏「吊柜 · 高度」点「不装」
          await wait(300);
          h.off = msgW3();
          kd('3');
          await wait(400);
          h.k3 = msgW3();
          kd('1');
          await wait(300);
          kd('2');
          await wait(400);
          h.k12 = msgW3();
          kd('z', { metaKey: true }); // ⌘Z 撤掉「不装」：吊柜回来，选中的还是吊柜
          await wait(400);
          h.undoOff = msgW3();
          kd('z', { metaKey: true, shiftKey: true }); // ⌘⇧Z 重做到没有吊柜的那一步
          await wait(400);
          h.redoOff = msgW3();
          btnH(70).click(); // 装回来 = 「加吊柜」这一步
          await wait(300);
          decoApplyPick3D({ kind: 'run', id: r.id, upper: true });
          await wait(50);
          h.pick2 = msgW3();
          kd('z', { metaKey: true }); // ⌘Z 撤掉加吊柜的那一步
          await wait(400);
          h.undoAdd = msgW3();
          kd('z', { metaKey: true, shiftKey: true }); // ⌘⇧Z：吊柜回来（r3d 还要用它）
          await wait(400);
          await fpAt(CX3, CY3);
          await wait(200);
          const r2 = runNow();
          const fb = r2 && upperPieces(r2).pieces.length ? frontAim(r2, false) : null;
          if (fb && fb.near) {
            decoApplyPick3D(fb.t);
            await wait(50);
            h.base = msgW3();
          }
          const fu = r2 && upperPieces(r2).pieces.length ? frontAim(r2, true) : null;
          if (fu && fu.near) {
            decoApplyPick3D(fu.t);
            await wait(50);
            h.repick = msgW3();
          }
        }
        T(
          's28e-r4-upper-hint-follows-doc',
          !!r &&
            isUp(h.pick) &&
            [h.off, h.k3, h.k12, h.redoOff, h.undoAdd].every(isRun) &&
            isUp(h.undoOff) &&
            isUp(h.pick2) &&
            isRun(h.base) &&
            isUp(h.repick),
          r
            ? '点中吊柜「' +
                cut(h.pick) +
                '」· 不装「' +
                cut(h.off) +
                '」· 按 3「' +
                cut(h.k3) +
                '」· 回 2D 再按 2「' +
                cut(h.k12) +
                '」· ⌘Z 吊柜回来「' +
                cut(h.undoOff) +
                '」· ⌘⇧Z 重做到没有吊柜「' +
                cut(h.redoOff) +
                '」· 装回来点中「' +
                cut(h.pick2) +
                '」· ⌘Z 撤掉加吊柜「' +
                cut(h.undoAdd) +
                '」· 重新点中地柜「' +
                cut(h.base) +
                '」/ 吊柜「' +
                cut(h.repick) +
                '」'
            : '沿墙加不上带吊柜的台面'
        );
        wallEdit.sel = null;
      }

      /* r3d · R3-ADV-04：室内点吊柜 / 地柜的正面、洁具的侧面（命中点落在它的占地里）—— 选中的就是它
         （以前竖直面的命中点先往相机那一侧挪 0.12ft 再判：吊柜正面在 d = UPPER_D、只容 0.1ft，地柜 / 洁具只容 0.05ft，
         挪完都出界，落到后面那面墙或房间上；只有俯瞰点顶面认得出。站着的眼高看不到吊柜顶面，室内基本选不中） */
      {
        enterArea('deco');
        await fpAt(CX3, CY3);
        await wait(200);
        const r = runNow();
        const upR = r ? frontAim(r, true) : null,
          baseR = r ? frontAim(r, false) : null;
        const fr = [];
        for (const f of effFixtures()) {
          const sp = FX_SPAN[f.t] || [0, 3],
            cx = (f.x1 + f.x2) / 2,
            cz = (f.y1 + f.y2) / 2;
          const ym = curElev() + Math.min(sp[1] - 0.3, Math.max(sp[0] + 0.3, (sp[0] + sp[1]) / 2));
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const ex = cx + dx * 3.5,
              ez = cz + dz * 3.5;
            if (!insideFloorPt(ex, ez)) continue;
            const o = aimPick(cx, ym, cz, ex, ez);
            if (!o.h || !o.n || Math.hypot(o.n.x, o.n.z) < 0.7) continue;
            const y = o.h.point.y - curElev();
            const g = effFixtures().find((q) => {
              const s2 = FX_SPAN[q.t] || [0, 3];
              return y >= s2[0] - 0.05 && y <= s2[1] + 0.05 && inFxFoot(q, [o.h.point.x, o.h.point.z], 0.04);
            });
            if (g) fr.push({ want: 'fx:' + g.id, t: g.t, got: tStr(o.t) });
          }
        }
        T(
          's28e-r3-fp-pick-front-faces',
          !!r &&
            !!upR &&
            upR.near &&
            tStr(upR.t) === 'run:' + r.id + ':upper' &&
            !!baseR &&
            baseR.near &&
            tStr(baseR.t) === 'run:' + r.id &&
            fr.length >= 1 &&
            fr.every((x) => x.got === x.want),
          (r ? '' : '沿墙加不上带吊柜的台面 · ') +
            '吊柜正面 → ' +
            (upR ? tStr(upR.t) + (upR.near ? '' : '（没打中正面）') : '没有站位') +
            ' · 地柜正面 → ' +
            (baseR ? tStr(baseR.t) + (baseR.near ? '' : '（没打中正面）') : '没有站位') +
            ' · 洁具侧面 ' +
            fr.filter((x) => x.got === x.want).length +
            ' / ' +
            fr.length +
            '：' +
            fr.map((x) => x.t + ' → ' + x.got).join(' · ')
        );
        wallEdit.sel = null;
        enterArea('furn');
        if (r && DOC.runs.indexOf(r) >= 0) DOC.runs.splice(DOC.runs.indexOf(r), 1);
        geoChanged();
        await toView('doll');
        setCamMode('doll');
        await wait(300);
      }

      /* r4b · S28e-r4-02：镜子多于 MIRROR_BAKE_MAX（6）面时，超出的那几面借最近那面烘好的贴图（按烘的那一刻的站位排）——
         客厅里 6 面落地镜先烘，户型镜子（洗手台镜子，远）借落地镜的那张。人走到洗手台镜子跟前（≤ 1.5 m）：它要自己烘一张 ——
         走动停下来（interact 的 220ms 计时器）/ 进室内、瞬移（setCamMode）就看一眼身边的借用镜，记一笔待烘（复用第 3 轮的待烘：防抖、预览 / 光追中不烘）。
         以前签名里没有站位：站在洗手台镜子前，镜子里照的还是客厅（起点就这样）。到了跟前再挪半步不再烘（不会每走一步烘一次） */
      {
        const knapB = CATALOG.find((c) => c.id === 'knapper') || CATALOG.find((c) => c.model === 'knapper');
        const kd = (k) =>
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        const ku = (k) =>
          document.body.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true }));
        const NRMB = { S: [0, 0, 1], N: [0, 0, -1], E: [1, 0, 0], W: [-1, 0, 0] };
        const nrmOf = (m) => m.userData.mirrorN || NRMB[m.userData.mirrorFace] || NRMB.S;
        const mirAt = (p) => shownM().find((m) => wp(m).distanceTo(p) < 0.05) || null;
        const ownsSelf = (m) => !!m && !!m.userData.mirrorEnv && m.material.envMap === m.userData.mirrorEnv.texture;
        const lentFurn = (m) =>
          !!m &&
          !m.userData.mirrorEnv &&
          cubeOn(m) &&
          furnMirrorMeshes().some((f) => f.userData.mirrorEnv && f.userData.mirrorEnv.texture === m.material.envMap);
        state.items = [];
        drawFurniture();
        await wait(300);
        /* 洗手台镜子 = 户型里第一面「正前方 3ft 站得住」的镜子；站位 P = 离每面户型镜子都 ≥ 7ft 的地方（同 r3a） */
        let tgt = null;
        for (const m of shownM()) {
          const p = wp(m),
            n = nrmOf(m),
            f = [p.x + n[0] * 3, p.z + n[2] * 3];
          if (insideFloorPt(f[0], f[1])) {
            tgt = { at: p, n, f };
            break;
          }
        }
        const stat0 = shownM().map(wp);
        let P = null;
        for (let r = 0; r <= 14 && !P; r += 2)
          for (let a = 0; a < 8 && !P; a++) {
            const x = CX3 + Math.cos((a * Math.PI) / 4) * r,
              z = CY3 + Math.sin((a * Math.PI) / 4) * r;
            if (insideFloorPt(x, z) && stat0.every((v) => Math.hypot(v.x - x, v.z - z) >= 7)) P = [x, z];
          }
        let nMir = 0,
          pre = false,
          dist = -1,
          nWalk = -1,
          own = false,
          nStep = -1;
        if (tgt && P && knapB) {
          const near = [
            [-1.5, -2],
            [0, -2],
            [1.5, -2],
            [-1.5, 2],
            [0, 2],
            [1.5, 2],
          ];
          state.items = near.map(([dx, dz]) => ({ uid: uidSeq++, ref: knapB.id, x: P[0] + dx, y: P[1] + dz, rot: 0 }));
          drawFurniture();
          await fpAt(P[0], P[1]);
          await wait(1500);
          await mirIdle();
          nMir = shownM().length + furnMirrorMeshes().length;
          pre = nMir > MIRROR_BAKE_MAX && lentFurn(mirAt(tgt.at));
          let nB = 0;
          const impR = installMirrorProbes;
          installMirrorProbes = function () {
            nB++;
            return impR.apply(this, arguments);
          };
          try {
            /* 从洗手台镜子正前方 8ft 真按住 W 朝它走 18 帧（1/30s 一帧，≈ 5ft，停在正前方约 3ft）再松开 ——
               走动的每一帧都经 interact()，停下来 220ms 后看一眼身边（bench 里没有渲染帧：帧由 fpStep 代走） */
            three.cam.position.set(tgt.at.x + tgt.n[0] * 8, eyeY(), tgt.at.z + tgt.n[2] * 8);
            three.fpYaw = Math.atan2(-tgt.n[0], -tgt.n[2]);
            three.fpPitch = 0;
            fpAim();
            kd('w');
            for (let i = 0; i < 18; i++) fpStep(1 / 30);
            ku('w');
            dist = three.cam.position.distanceTo(tgt.at) * 0.3048;
            await wait(900);
            await mirIdle();
            nWalk = nB;
            own = ownsSelf(mirAt(tgt.at));
            /* 到了跟前再按 D 侧挪半步（2 帧 ≈ 0.56ft）：已经是贴图主人了，不再烘 */
            kd('d');
            for (let i = 0; i < 2; i++) fpStep(1 / 30);
            ku('d');
            await wait(1500);
            await mirIdle();
            nStep = nB - nWalk;
          } finally {
            installMirrorProbes = impR;
          }
        }
        state.items = [];
        drawFurniture();
        await toView('doll');
        setCamMode('doll');
        await wait(300);
        T(
          's28e-r4-walk-to-lent-mirror-rebakes',
          pre && dist > 0 && dist <= 1.5 && nWalk === 1 && own && nStep === 0,
          (tgt ? '' : '户型里没有正前方站得住的镜子 · ') +
            (P ? '' : '找不到离户型镜子 ≥ 7ft 的站位 · ') +
            '镜子 ' +
            nMir +
            ' 面、洗手台镜子先借落地镜的=' +
            pre +
            ' · 走到它跟前（' +
            dist.toFixed(2) +
            ' m）烘 ' +
            nWalk +
            ' 次、它自己是贴图主人=' +
            own +
            ' · 再挪半步烘 ' +
            nStep +
            ' 次'
        );
      }

      /* r1g · R1-04：丢了 WebGL 上下文再恢复，画面与丢之前逐像素一致（不比镜面：镜子退回环境贴图、进室内再烘）——
         以前环境贴图（PMREM 渲染目标）的内容随上下文没了、没重建：整个画面暗一截，俯瞰里烘过的镜子纯黑。放在最后：恢复后 program 全部重编 */
      {
        state.items = grid25();
        drawFurniture();
        await toView('doll');
        setCamMode('doll');
        three.controls.target.set(CX3, 0, CY3);
        three.cam.position.set(CX3 + 6, 30, CY3 + 26);
        three.controls.update();
        await wait(1500);
        for (let k = 0; k < 40 && (three._mirJob || _schemeWarm.job || geoDirty3D); k++) await wait(100); // 别的空闲任务先做完
        const allMir = () => {
          const ms = (three.mirrors || []).slice();
          three.furnGroup.traverse((o) => {
            if (o.isMesh && o.userData.mirrorFurn) ms.push(o);
          });
          return ms;
        };
        const grab = () => {
          const ms = allMir(),
            kept = ms.map((m) => m.visible);
          ms.forEach((m) => (m.visible = false));
          requestShadowUpdate(); // 两次都现画阴影（恢复后的阴影贴图是重画的）
          rend();
          const gl = three.renderer.getContext();
          const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight,
            px = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          ms.forEach((m, i) => (m.visible = kept[i]));
          let sum = 0;
          for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
          return { w, h, px, mean: sum / (px.length * 0.75) };
        };
        const ext = three.renderer.getContext().getExtension('WEBGL_lose_context');
        let A = null,
          B = null,
          mirReset = null,
          nDiff = -1,
          maxD = -1;
        /* 交互降分辨率的那 220ms 里截的话，前后两张尺寸不一样、没法比（「不同的通道 -1 个」就是它） */
        const full = async () => {
          for (let k = 0; k < 60 && three.lowRes; k++) await wait(50);
          three.resize();
        };
        if (ext) {
          await full();
          A = grab();
          ext.loseContext();
          await wait(300);
          ext.restoreContext();
          await wait(1500);
          await full();
          B = grab();
          mirReset = allMir().every((m) => !m.material.envMap);
          if (A.w === B.w && A.h === B.h) {
            nDiff = 0;
            maxD = 0;
            for (let i = 0; i < A.px.length; i++) {
              const d = Math.abs(A.px[i] - B.px[i]);
              if (d) {
                nDiff++;
                if (d > maxD) maxD = d;
              }
            }
          }
        }
        /* 口径同「去雾 ≤ 1/255」：差 ≤ 1、至多几十个通道（一次跑出过 2 个通道差 1；修前是 138 万个通道、最大差 146） */
        T(
          's28e-r1-ctx-restore-env',
          !!ext && nDiff >= 0 && nDiff <= 64 && maxD <= 1 && mirReset === true,
          !ext
            ? '没有 WEBGL_lose_context'
            : '恢复前后（不比镜面）不同的通道 ' +
                nDiff +
                ' 个、最大差 ' +
                maxD +
                ' · 平均亮度 ' +
                A.mean.toFixed(2) +
                ' → ' +
                B.mean.toFixed(2) +
                ' · 镜子退回环境贴图=' +
                mirReset
        );
      }

      await toView('2d');
      state.items = keepE;
      selected = selKeepE;
      drawFurniture();
    } catch (e) {
      T('s28e-section', false, 'EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
      try {
        mpClose();
        enterArea('furn');
        setView('2d');
      } catch (_e) {
        /* 收尾失败不影响结果 */
      }
    }

    /* ===== S29d：3D 看得清 —— 矮墙 / 自动剖切（S29-06）· 选中反馈（S29-07）（research/18 §3.7）=====
       墙有多高一律独立量：沿每段墙 / 窗 / 门的中线取点，从天花板上方竖直往下打射线，第一个「看得见的」命中（可见链上没有被藏起来的）
       就是那一处的顶 —— 不读实现里的标记；哪种材质是「墙」也是量出来的（全高时这些射线打到的墙顶的材质）。
       bench 没有渲染帧（AGENTS §5.2）：像素与 program 的断言都先自己画一帧（rendD）再读；相机动了也不出帧，自动剖切靠 controls 的 change 事件跟着换。 */
    try {
      const keepD = state.items.slice(),
        selKeepD = selected;
      const CUTD = 90 / 30.48;
      const rendD = () => {
        three.scene.updateMatrixWorld(true);
        three.renderer.render(three.scene, three.cam);
      };
      const shownD = (o) => {
        for (let q = o; q; q = q.parent) if (!q.visible) return false;
        return true;
      };
      const viewD = async (v) => {
        setView(v);
        await wait(300);
        for (let k = 0; k < 40 && (geoDirty3D || !three || !three.staticGroup); k++) await wait(100);
      };
      const inFurnD = (o) => {
        for (let q = o; q; q = q.parent) if (q === three.furnGroup) return true;
        return false;
      };
      /* 场景 ▾ 里「墙」那一行：按标签文字找（不认实现里的 id） */
      const wallRowD = () =>
        [...document.querySelectorAll('#scenePanel .setRow')].find((r) => {
          const l = r.querySelector('label');
          return !!l && l.textContent.trim() === '墙';
        });
      const wallBtnD = (txt) => {
        const row = wallRowD();
        return row ? [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === txt) : null;
      };
      const pickModeD = async (txt) => {
        const b = wallBtnD(txt);
        if (!b) return false;
        b.click();
        await wait(60);
        return true;
      };
      /* 竖直往下打：这段的中线上 f 处，看得见的命中（离当前层地面多高）：y = 第一个，wy = 第一个打在墙材质上的（打空 = null）。
         墙材质 = 沿全部实墙中线打下去、打到它的采样点最多的那种（各档位都一样认得出：墙身总在那里；
         个人户型里有台面板伸进墙体，压低之后中线上第一个命中是台面（96 cm），不是墙） */
      const hitsAtD = (s, f) => {
        const e = curElev(),
          x = s.x1 + (s.x2 - s.x1) * f,
          z = s.y1 + (s.y2 - s.y1) * f;
        const rc = new THREE.Raycaster(new THREE.Vector3(x, e + CEIL_H + 3, z), new THREE.Vector3(0, -1, 0));
        return rc.intersectObjects([three.staticGroup], true).filter((q) => q.object.isMesh && shownD(q.object));
      };
      const segsD = (kinds) =>
        effWalls().filter((s) => kinds.includes(s.t) && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0.6);
      const wallMatD = () => {
        three.scene.updateMatrixWorld(true);
        const cnt = new Map();
        for (const s of segsD(['w']))
          for (const f of [0.25, 0.5, 0.75])
            for (const m of new Set(hitsAtD(s, f).map((h) => h.object.material))) cnt.set(m, (cnt.get(m) || 0) + 1);
        let best = null,
          bn = 0;
        for (const [m, n] of cnt)
          if (n > bn) {
            bn = n;
            best = m;
          }
        return best;
      };
      const topsD = (kinds, only) => {
        three.scene.updateMatrixWorld(true);
        const wm = wallMatD(),
          e = curElev(),
          out = [];
        for (const s of segsD(kinds)) {
          if (only && !only.includes(s._id)) continue;
          for (const f of [0.25, 0.5, 0.75]) {
            const hs = hitsAtD(s, f),
              w = hs.find((h) => h.object.material === wm);
            out.push({
              id: s._id,
              t: s.t,
              f,
              y: hs[0] ? hs[0].point.y - e : null,
              m: hs[0] ? hs[0].object.material : null,
              wy: w ? w.point.y - e : null,
            });
          }
        }
        return out;
      };
      const yMax = (a) => Math.max(...a.map((h) => (h.y == null ? -1 : h.y)));
      const wMin = (a) => Math.min(...a.map((h) => (h.wy == null ? -1 : h.wy)));
      const wMax = (a) => Math.max(...a.map((h) => (h.wy == null ? -1 : h.wy)));
      const ys = (a) =>
        a
          .slice(0, 6)
          .map((h) => h.id + '@' + h.f + '=' + (h.y == null ? '空' : h.y.toFixed(2)))
          .join(' ');
      /* 看得见的静态 mesh 里满足 pred 的：有几个顶点高出「当前层地面 + 90 cm」（世界坐标，经过 matrixWorld） */
      const vertsAboveD = (pred) => {
        three.scene.updateMatrixWorld(true);
        const e = curElev(),
          v = new THREE.Vector3();
        let n = 0,
          worst = null;
        three.staticGroup.traverse((o) => {
          if (!o.isMesh || !shownD(o) || !pred(o)) return;
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            if (v.y - e > CUTD + 0.01) {
              n++;
              if (!worst || v.y - e > worst.y) worst = { y: +(v.y - e).toFixed(3), t: o.material.type };
            }
          }
        });
        return { n, worst };
      };
      /* 窗 / 门洞那一处还看得见、又高出 90 cm 的东西 —— 逐顶点数（复核第 1 轮 ADV-02：以前按 mesh 包围盒中心判、跨度 > 12ft 的 mesh
         直接跳过，没记剖切单元的门扇 / 门套按材质并成跨整套房子的 mesh 就漏了，门扇在矮墙上整扇立着这条照样绿）。
         看得见的静态顶点：落在这段门 / 窗的跨度里（沿段 1%–99%）、离中线不超过半厚 + 0.4ft（窗帘挂在墙皮外 9cm）、
         又高出当前层地面 90 cm + 10cm 的，算一个（台面 90–96 cm 在这 10cm 以内）。平的、在天花高度上的（房间天花 / 整层天花 / 楼板）不算：俯瞰里看不到 */
      const openingsAboveD = () => {
        three.scene.updateMatrixWorld(true);
        const e = curElev(),
          segs = segsD(['g', 'd']).map((s) => {
            const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
            return { s, L, ux: (s.x2 - s.x1) / L, uy: (s.y2 - s.y1) / L, h: (s.wd != null ? s.wd : 6.5) / S / 2 + 0.4 };
          }),
          bb = new THREE.Box3(),
          v = new THREE.Vector3(),
          lim = CUTD + 0.35;
        let n = 0,
          worst = null;
        three.staticGroup.traverse((o) => {
          if (!o.isMesh || !shownD(o) || !o.geometry || !o.geometry.attributes.position) return;
          bb.setFromObject(o);
          if (bb.max.y - e <= lim) return;
          if (bb.max.y - bb.min.y < 0.05 && bb.min.y - e > CEIL_H - 0.3) return;
          const p = o.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
            if (v.y - e <= lim) continue;
            for (const q of segs) {
              const t = ((v.x - q.s.x1) * q.ux + (v.z - q.s.y1) * q.uy) / q.L;
              if (t < 0.01 || t > 0.99 || Math.abs((v.x - q.s.x1) * q.uy - (v.z - q.s.y1) * q.ux) > q.h) continue;
              n++;
              if (!worst || v.y - e > worst.y) worst = { y: +(v.y - e).toFixed(2), t: o.material.type, seg: q.s._id };
              break;
            }
          }
        });
        return { n, worst };
      };
      const uuidsD = () => {
        const a = [];
        three.staticGroup.traverse((o) => a.push(o.uuid));
        return a.join(',');
      };
      /* 一件家具的投影包围框（绘制缓冲像素，原点在左下，与 readPixels 同一口径），四周放宽 pad 像素 */
      const bboxPxD = (uid, pad) => {
        const g = three.furnMap.get(uid).g;
        g.updateMatrixWorld(true);
        three.cam.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(g),
          gl = three.renderer.getContext(),
          w = gl.drawingBufferWidth,
          h = gl.drawingBufferHeight;
        let x0 = 1e9,
          y0 = 1e9,
          x1 = -1e9,
          y1 = -1e9;
        for (const cx of [bb.min.x, bb.max.x])
          for (const cy of [bb.min.y, bb.max.y])
            for (const cz of [bb.min.z, bb.max.z]) {
              const v = new THREE.Vector3(cx, cy, cz).project(three.cam),
                X = (v.x * 0.5 + 0.5) * w,
                Y = (v.y * 0.5 + 0.5) * h;
              x0 = Math.min(x0, X);
              x1 = Math.max(x1, X);
              y0 = Math.min(y0, Y);
              y1 = Math.max(y1, Y);
            }
        return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
      };
      const grabD = () => {
        rendD();
        const gl = three.renderer.getContext(),
          w = gl.drawingBufferWidth,
          h = gl.drawingBufferHeight,
          px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return { w, h, px };
      };
      /* 前后两帧差值 > 30 的像素：总数、各框里的个数、落在任一框里的个数 */
      const diffD = (A, B, boxes) => {
        let n = 0,
          nin = 0;
        const per = boxes.map(() => 0);
        if (A.w !== B.w || A.h !== B.h) return { n: -1, nin: 0, per };
        for (let i = 0; i < A.px.length; i += 4) {
          const d = Math.max(
            Math.abs(A.px[i] - B.px[i]),
            Math.abs(A.px[i + 1] - B.px[i + 1]),
            Math.abs(A.px[i + 2] - B.px[i + 2])
          );
          if (d <= 30) continue;
          n++;
          const k = i / 4,
            x = k % A.w,
            y = Math.floor(k / A.w);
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
      const progsD = () => three.renderer.info.programs.length;

      state.items = [];
      selOnly(null);
      drawFurniture();
      await viewD('2d');
      await viewD('doll');
      setCamMode('doll');
      await wait(200);

      /* 6.1 场景 ▾ 有「墙：全高 / 矮墙 / 自动剖切」三档，缺省全高；缺省（全高）时墙中线上量到的就是层高 */
      closeMenus();
      document.querySelector('#btnScene').click();
      await wait(60);
      const rowD = wallRowD(),
        btnsD = rowD ? [...rowD.querySelectorAll('button')].map((b) => b.textContent.trim()).join('/') : '',
        onD = rowD && rowD.querySelector('button.on') ? rowD.querySelector('button.on').textContent.trim() : '';
      const full0 = topsD(['w']);
      T(
        's29d-06-scene-row',
        !!rowD && btnsD === '全高/矮墙/自动剖切' && onD === '全高' && full0.length > 0 && wMin(full0) > CEIL_H - 0.3,
        '场景 ▾「墙」一行：' +
          (rowD ? btnsD + '（亮着：' + (onD || '无') + '）' : '没有') +
          ' · 缺省时墙中线 ' +
          full0.length +
          ' 个采样点最低 ' +
          wMin(full0).toFixed(2) +
          'ft（层高 ' +
          CEIL_H +
          '）'
      );

      /* 6.2 选择存偏好、不进文档：validate 不变、导出的户型 JSON 里没有它；DOC 一个字节不变 */
      {
        const docS = JSON.stringify(DOC),
          errs0 = SCHEMA.Project.validate(DOC).length;
        const ok = await pickModeD('矮墙');
        let pref = null;
        try {
          pref = STORE.get('md_wallCut');
        } catch (e) {
          pref = 'EXC';
        }
        const exp = exportDocJSON(),
          errs1 = SCHEMA.Project.validate(DOC).length;
        const onNow = wallRowD() && wallRowD().querySelector('button.on');
        T(
          's29d-06-pref-not-doc',
          ok &&
            pref === 'low' &&
            JSON.stringify(DOC) === docS &&
            errs0 === 0 &&
            errs1 === 0 &&
            !/wallCut|矮墙|剖切/.test(exp) &&
            !!onNow &&
            onNow.textContent.trim() === '矮墙',
          '点「矮墙」：偏好=' +
            pref +
            ' · 文档没动=' +
            (JSON.stringify(DOC) === docS) +
            ' · validate ' +
            errs0 +
            '→' +
            errs1 +
            ' 条 · 导出的户型 JSON 带着它=' +
            /wallCut|矮墙|剖切/.test(exp) +
            ' · 亮着的按钮：' +
            (onNow ? onNow.textContent.trim() : '无')
        );
      }

      /* 6.3 矮墙：每段墙中线上的墙顶 ≤ 墙基 + 90 cm（墙还在：≥ 90 cm − 2cm），「墙」材质的看得见的顶点一个都不高出 90 cm；
         门窗洞随之藏起来：窗 / 门那几段中线上没有高出 90 cm 的东西，洞口一带也没有 */
      {
        const room = (effRooms() || []).find((r) => r.poly && r.poly.length >= 3);
        const rEnt = room && (DOC.rooms || []).find((x) => x.id === room.id);
        const wc0 = rEnt ? rEnt.wallColor : undefined;
        if (rEnt) {
          rEnt.wallColor = '#4f604f';
          geoChanged();
          for (let k = 0; k < 40 && geoDirty3D; k++) await wait(100);
          await wait(200);
        }
        const low = topsD(['w']),
          lowGD = topsD(['g', 'd']),
          wmD = wallMatD();
        const vaW = vertsAboveD((o) => o.material === wmD);
        const vaP = vertsAboveD((o) => !!(o.material && o.material.userData && o.material.userData.roomPaint != null));
        const nPaint = (() => {
          let n = 0;
          three.staticGroup.traverse((o) => {
            if (o.isMesh && o.material && o.material.userData && o.material.userData.roomPaint != null) n++;
          });
          return n;
        })();
        const oa = openingsAboveD();
        T(
          's29d-06-low-walls',
          low.length > 0 &&
            low.every((h) => h.wy != null && h.wy <= CUTD + 0.01 && h.wy >= CUTD - 0.07) &&
            !!wmD &&
            vaW.n === 0 &&
            (!rEnt || (nPaint > 0 && vaP.n === 0)),
          '矮墙：墙中线 ' +
            low.length +
            ' 个采样点墙顶 ' +
            wMin(low).toFixed(3) +
            '–' +
            wMax(low).toFixed(3) +
            'ft（第一个命中最高 ' +
            yMax(low).toFixed(2) +
            'ft；90 cm = ' +
            CUTD.toFixed(3) +
            '）· 墙材质高出 90 cm 的顶点 ' +
            vaW.n +
            (vaW.worst ? '（最高 ' + vaW.worst.y + 'ft ' + vaW.worst.t + '）' : '') +
            ' · 刷了墙色的房间（' +
            (rEnt ? rEnt.id : '无') +
            '）墙漆 ' +
            nPaint +
            ' 个 mesh、高出 90 cm 的顶点 ' +
            vaP.n
        );
        T(
          's29d-06-low-openings-hidden',
          lowGD.length > 0 && lowGD.every((h) => h.y == null || h.y <= CUTD + 0.01) && oa.n === 0,
          '矮墙：窗 / 门那几段中线上 ' +
            lowGD.length +
            ' 个采样点最高 ' +
            yMax(lowGD).toFixed(2) +
            'ft（' +
            ys(lowGD.filter((h) => h.y != null && h.y > CUTD + 0.01)) +
            '）· 洞口跨度里高出 90 cm + 10cm 还看得见的静态顶点 ' +
            oa.n +
            ' 个' +
            (oa.worst ? '（' + oa.worst.t + ' 顶 ' + oa.worst.y + 'ft @' + oa.worst.seg + '）' : '')
        );
        /* 6.4 剖切与 3D 点选：画布上 30 个点用 pick3DRay（装修点选 / 悬停用的那一条）打，命中点落在墙段厚度里的，一律在 90 cm 以下 ——
           射线不会打到藏起来 / 被压低之前那截看不见的墙 */
        {
          const rr = cv.getBoundingClientRect(),
            e = curElev(),
            segs = segsD(['w', 'g', 'd']);
          let nHit = 0,
            bad = 0,
            worst = null;
          for (let i = 0; i < 6; i++)
            for (let j = 0; j < 5; j++) {
              const x = rr.left + rr.width * (0.1 + 0.16 * i),
                y = rr.top + rr.height * (0.12 + 0.19 * j);
              const h = pick3DRay({ clientX: x, clientY: y })[0];
              if (!h) continue;
              const p = h.point;
              const inWall = segs.some((s) => {
                const dx = s.x2 - s.x1,
                  dy = s.y2 - s.y1,
                  L = Math.hypot(dx, dy),
                  t = ((p.x - s.x1) * dx + (p.z - s.y1) * dy) / (L * L);
                return (
                  t > -0.01 &&
                  t < 1.01 &&
                  Math.abs((p.x - s.x1) * dy - (p.z - s.y1) * dx) / L <= (s.wd != null ? s.wd : 6.5) / S / 2 + 0.02
                );
              });
              if (!inWall) continue;
              nHit++;
              if (p.y - e > CUTD + 0.01) {
                bad++;
                if (!worst || p.y - e > worst) worst = p.y - e;
              }
            }
          T(
            's29d-06-low-pick-respects-cut',
            nHit > 0 && bad === 0 && low.length > 0 && wMax(low) <= CUTD + 0.01,
            '矮墙：画布 30 个点里打在墙上的 ' +
              nHit +
              ' 个，高出 90 cm 的 ' +
              bad +
              (worst != null ? '（最高 ' + worst.toFixed(2) + 'ft）' : '')
          );
        }
        /* 6.4b 装修 3D 点选的高亮也按压低后的墙收顶：墙面 / 窗那一段的高亮不画到 90 cm 以上（那截墙已经看不见了） */
        {
          const e = curElev();
          let faceTop = null,
            winTop = null;
          const rm = (effRooms() || []).find((r) => r.poly && r.poly.length >= 3);
          const fr = rm ? roomFaceRuns(rm) : [];
          if (fr.length) {
            const sh = pick3DShapes({ kind: 'face', room: rm.id, a: fr[0].ea, b: fr[0].eb });
            if (sh.length) faceTop = Math.max(...sh.flatMap((q) => q.line.map((v) => v.y - e)));
          }
          const win = segsD(['g']).find((s) => {
            const w = entById(s._id);
            return !(w && w.fullHeight);
          });
          if (win) {
            const sh = pick3DShapes({ kind: 'w', id: win._id });
            winTop = sh.length ? Math.max(...sh.flatMap((q) => q.line.map((v) => v.y - e))) : 0;
          }
          T(
            's29d-06-low-deco-highlight-clamped',
            faceTop != null && faceTop <= CUTD + 0.01 && (winTop == null || winTop <= CUTD + 0.01),
            '矮墙：装修里悬停墙面的高亮顶 ' +
              (faceTop == null ? '—' : faceTop.toFixed(2)) +
              'ft · 窗（' +
              (win ? win._id : '无') +
              '）那一段的高亮顶 ' +
              (winTop == null ? '—' : winTop.toFixed(2)) +
              'ft（90 cm = ' +
              CUTD.toFixed(3) +
              '）'
          );
        }
        if (rEnt) {
          if (wc0 === undefined) delete rEnt.wallColor;
          else rEnt.wallColor = wc0;
          geoChanged();
          for (let k = 0; k < 40 && geoDirty3D; k++) await wait(100);
          await wait(200);
        }
      }

      /* 6.5 切换档位不重建静态场景：staticGroup 同一个对象、每个子对象 uuid 不变、buildStaticTree 0 次；画面换了档也不新编 program */
      {
        let nTree = 0;
        const bt0 = buildStaticTree;
        buildStaticTree = function () {
          nTree++;
          return bt0.apply(this, arguments);
        };
        try {
          await pickModeD('全高');
          rendD();
          const sgA = three.staticGroup,
            uA = uuidsD(),
            pA = progsD();
          const seq = ['矮墙', '自动剖切', '全高', '自动剖切', '矮墙', '全高'];
          let okClicks = true;
          for (const m of seq) {
            okClicks = (await pickModeD(m)) && okClicks;
            rendD();
          }
          const uB = uuidsD(),
            pB = progsD();
          T(
            's29d-06-switch-no-rebuild',
            okClicks && three.staticGroup === sgA && uA === uB && nTree === 0 && pB === pA,
            '来回切 ' +
              seq.length +
              ' 次：点得到=' +
              okClicks +
              ' · 静态场景同一个对象=' +
              (three.staticGroup === sgA) +
              ' · 子对象 uuid 不变=' +
              (uA === uB) +
              ' · buildStaticTree ' +
              nTree +
              ' 次 · 新编 program ' +
              (pB - pA) +
              ' 个'
          );
        } finally {
          buildStaticTree = bt0;
        }
      }

      /* 6.6 自动剖切：缺省机位下挑一段朝着镜头、在目标点前面的实墙，KIVIK 贴着它的里侧摆（压到台面 / 洁具 / 别的墙就换下一处）——
         全高时从相机朝沙发中心打射线第一个命中的是墙（问题确实存在），自动剖切档下第一个命中的是这件沙发；
         离镜头远的墙照旧全高（不是矮墙）。research/18 写的 (30, 28.3) 在示例户型里落在南墙那段台面 s2 里，见 home-v2 §S29d 偏差 */
      {
        await pickModeD('全高');
        setCamMode('doll');
        await wait(200);
        const C = three.cam.position.clone(),
          Tg = three.controls.target.clone();
        const dir = new THREE.Vector2(C.x - Tg.x, C.z - Tg.z).normalize();
        const kv = CATALOG.find((c) => c.id === 'kivik3');
        const wF = cm2ft(kv.w),
          dF = cm2ft(kv.d);
        const cands = segsD(['w'])
          .map((s) => {
            const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1),
              ux = (s.x2 - s.x1) / L,
              uy = (s.y2 - s.y1) / L;
            let nx = -uy,
              ny = ux;
            if (nx * dir.x + ny * dir.y < 0) {
              nx = -nx;
              ny = -ny;
            }
            const mx = (s.x1 + s.x2) / 2,
              my = (s.y1 + s.y2) / 2;
            return {
              s,
              L,
              ux,
              uy,
              nx,
              ny,
              front: (mx - Tg.x) * dir.x + (my - Tg.z) * dir.y,
              facing: nx * dir.x + ny * dir.y,
            };
          })
          .filter((c) => c.L >= wF + 0.3 && c.facing > 0.8 && c.front > 2)
          .sort((a, b) => b.front - a.front);
        let it6 = null,
          where = '';
        for (const c of cands) {
          for (const f of [0.5, 0.35, 0.65]) {
            const half = (c.s.wd != null ? c.s.wd : 6.5) / S / 2,
              bx = c.s.x1 + (c.s.x2 - c.s.x1) * f,
              by = c.s.y1 + (c.s.y2 - c.s.y1) * f;
            const px = bx - c.nx * (half + dF / 2 + 0.06),
              py = by - c.ny * (half + dF / 2 + 0.06);
            const rot = Math.round((Math.atan2(-c.nx, c.ny) * 180) / Math.PI);
            const corners = [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ].map(([a, b]) => [
              px + c.ux * a * (wF / 2) - c.nx * b * (dF / 2),
              py + c.uy * a * (wF / 2) - c.ny * b * (dF / 2),
            ]);
            if (!corners.every((q) => insideFloorPt(q[0], q[1]))) continue;
            const t = { uid: uidSeq++, ref: kv.id, x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100, rot };
            state.items = [t];
            drawFurniture();
            if (furnWhy.get(t.uid) && furnWhy.get(t.uid).length) continue;
            it6 = t;
            where = c.s._id + ' @' + f + ' (' + t.x + ', ' + t.y + ') rot ' + rot;
            break;
          }
          if (it6) break;
        }
        if (!it6) state.items = [];
        sync3D();
        await wait(300);
        const rayD = () => {
          three.scene.updateMatrixWorld(true);
          const g = three.furnMap.get(it6.uid).g,
            c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
          const o = three.cam.position.clone(),
            rc = new THREE.Raycaster(o, c.clone().sub(o).normalize());
          const h = rc
            .intersectObjects([three.staticGroup, three.furnGroup], true)
            .filter((q) => q.object.isMesh && shownD(q.object))[0];
          return h ? { furn: inFurnD(h.object), d: +h.distance.toFixed(2), y: +h.point.y.toFixed(2) } : { furn: null };
        };
        const r0 = it6 ? rayD() : { furn: null };
        const okA = await pickModeD('自动剖切');
        const r1 = it6 ? rayD() : { furn: null };
        const autoT = topsD(['w']);
        const nHi = autoT.filter((h) => h.wy != null && h.wy > CEIL_H - 0.3).length,
          nLo = autoT.filter((h) => h.wy != null && h.wy <= CUTD + 0.01).length;
        T(
          's29d-06-auto-ray-hits-sofa',
          !!it6 && okA && r0.furn === false && r1.furn === true && nHi > 0 && nLo > 0,
          (it6 ? 'KIVIK 贴着 ' + where : '找不到能贴墙摆 KIVIK 的近墙（候选 ' + cands.length + ' 段）') +
            ' · 全高：第一个命中 ' +
            (r0.furn === null ? '空' : r0.furn ? '家具' : '静态场景 ' + r0.d + 'ft 处 y=' + r0.y) +
            ' · 自动剖切：' +
            (r1.furn === null ? '空' : r1.furn ? '家具（沙发）' : '静态场景 ' + r1.d + 'ft 处 y=' + r1.y) +
            ' · 墙中线采样：全高 ' +
            nHi +
            ' 个 / 压到 90 cm ' +
            nLo +
            ' 个'
        );
        /* 6.7 转到另一边（目标点对面）：刚才压低的那段墙回到全高，换成朝着新机位的那几段压低 —— 跟着相机换（controls 的 change 事件，不等渲染帧） */
        if (it6) {
          const segId = where.split(' ')[0];
          const near0 = topsD(['w'], [segId]);
          three.cam.position.set(2 * Tg.x - C.x, C.y, 2 * Tg.z - C.z);
          three.controls.update();
          await wait(60);
          const near1 = topsD(['w'], [segId]),
            all1 = topsD(['w']);
          const nLo1 = all1.filter((h) => h.wy != null && h.wy <= CUTD + 0.01).length;
          three.cam.position.copy(C);
          three.controls.update();
          await wait(60);
          const near2 = topsD(['w'], [segId]);
          T(
            's29d-06-auto-follows-camera',
            wMax(near0) <= CUTD + 0.01 && wMin(near1) > CEIL_H - 0.3 && nLo1 > 0 && wMax(near2) <= CUTD + 0.01,
            '沙发背后那段（' +
              segId +
              '）：前 ' +
              wMax(near0).toFixed(2) +
              'ft → 转到对面 ' +
              wMin(near1).toFixed(2) +
              'ft（这时压低的 ' +
              nLo1 +
              ' 个采样点）→ 转回来 ' +
              wMax(near2).toFixed(2) +
              'ft'
          );
        } else T('s29d-06-auto-follows-camera', false, '前一条没摆上沙发');
        /* 6.8 室内视角里墙一律全高（剖切只管俯瞰）；回俯瞰接着剖 */
        await pickModeD('矮墙');
        setCamMode('fp');
        await wait(200);
        const fpT = topsD(['w']);
        setCamMode('doll');
        await wait(200);
        const backT = topsD(['w']);
        T(
          's29d-06-fp-full-height',
          fpT.length > 0 && wMin(fpT) > CEIL_H - 0.3 && wMax(backT) <= CUTD + 0.01,
          '矮墙档：室内墙中线最低 ' + wMin(fpT).toFixed(2) + 'ft · 回俯瞰最高 ' + wMax(backT).toFixed(2) + 'ft'
        );
        /* 6.9 烘镜子的那一刻墙是全高（烘完照旧是矮墙）：俯瞰里补烘（进过室内之后）不能把矮墙 / 剖切烘进镜子 */
        {
          const cu0 = THREE.CubeCamera.prototype.update,
            seen = [];
          THREE.CubeCamera.prototype.update = function () {
            seen.push(wMin(topsD(['w'])));
            return cu0.apply(this, arguments);
          };
          const ob0 = three._mirBakedOnce;
          three._mirBakedOnce = PLAN_ID;
          try {
            installMirrorProbes();
          } finally {
            THREE.CubeCamera.prototype.update = cu0;
            three._mirBakedOnce = ob0;
          }
          const aft = topsD(['w']);
          T(
            's29d-06-mirror-bake-full-height',
            seen.length > 0 && seen.every((y) => y > CEIL_H - 0.3) && wMax(aft) <= CUTD + 0.01,
            '矮墙档俯瞰里烘镜子：立方体相机拍了 ' +
              seen.length +
              ' 次，那时墙中线最低 ' +
              (seen.length ? Math.min(...seen).toFixed(2) : '—') +
              'ft · 烘完最高 ' +
              wMax(aft).toFixed(2) +
              'ft'
          );
        }
        /* 6.10 换个视图再回来，档位还在（偏好，不跟着视图丢） */
        await viewD('2d');
        await viewD('doll');
        const again = topsD(['w']),
          onA = wallRowD() && wallRowD().querySelector('button.on');
        T(
          's29d-06-mode-survives-view-switch',
          wMax(again) <= CUTD + 0.01 && !!onA && onA.textContent.trim() === '矮墙',
          '回 2D 再进俯瞰：墙中线最高 ' + wMax(again).toFixed(2) + 'ft · 亮着：' + (onA ? onA.textContent.trim() : '无')
        );
        await pickModeD('全高');
        closeMenus();
      }

      /* ===== S29-07：3D 里选中家具有反馈 ===== */
      {
        const home = fpHomePos() || [CX3, CY3];
        const kv = CATALOG.find((c) => c.id === 'kivik3'),
          arm = CATALOG.find((c) => c.model === 'saltsjobaden');
        const a7 = {
          uid: uidSeq++,
          ref: kv.id,
          x: Math.round(home[0] * 100) / 100,
          y: Math.round(home[1] * 100) / 100,
          rot: 0,
        };
        let b7 = null;
        for (const [ox, oy] of [
          [5, 0],
          [-5, 0],
          [0, 4],
          [0, -4],
          [4, 4],
          [-4, -4],
        ]) {
          if (!insideFloorPt(a7.x + ox, a7.y + oy)) continue;
          b7 = { uid: uidSeq++, ref: arm.id, x: a7.x + ox, y: a7.y + oy, rot: 0 };
          break;
        }
        state.items = b7 ? [a7, b7] : [a7];
        selOnly(null);
        drawFurniture();
        sync3D();
        /* 复核第 1 轮 R1-05：先把描边的 program 扔掉（材质 dispose → three 释放它的 program），当作「这一份户型第一次进俯瞰、还没编过」，
           再照用户的路进俯瞰：S28e 口径的空闲预编必须在第一次选中之前把它编好 —— 之后第一次选中新编 0 个（以前只断「≤ 2」，把预编整个拿掉也绿） */
        if (_selHiMat) _selHiMat.dispose();
        _selHiWarm = 0;
        setCamMode('doll');
        await wait(2500); // 进俯瞰后的空闲预编译先做完
        const warmD = _selHiWarm;
        /* 屏幕上点得中这件的那一点（从几个高度里挑 pickFurniture 认得出它的） */
        const spotD = (it) => {
          const rr = cv.getBoundingClientRect();
          three.cam.updateMatrixWorld(true);
          three.furnGroup.updateMatrixWorld(true);
          for (const hy of [1.0, 1.5, 0.6, 2.0]) {
            const v = new THREE.Vector3(it.x, curElev() + hy, it.y).project(three.cam);
            const x = rr.left + (v.x * 0.5 + 0.5) * rr.width,
              y = rr.top + (-v.y * 0.5 + 0.5) * rr.height;
            const h = pickFurniture({ clientX: x, clientY: y });
            if (h && h.uid === it.uid) return [x, y];
          }
          return null;
        };
        const clickD = async (p, o) => {
          PE('pointerdown', p[0], p[1], o);
          await wait(40);
          PE('pointerup', p[0], p[1], Object.assign({ buttons: 0 }, o || {}));
          await wait(120);
        };
        const sa = spotD(a7),
          sb = b7 ? spotD(b7) : null;
        const A0 = grabD(),
          p0 = progsD();
        if (sa) await clickD(sa);
        const sel1 = selUids().slice();
        const B1 = grabD(),
          p1 = progsD();
        const bxA = bboxPxD(a7.uid, 8);
        const d1 = diffD(A0, B1, [bxA]);
        T(
          's29d-07-click-shows-outline',
          !!sa && sel1.length === 1 && sel1[0] === a7.uid && d1.n > 0 && d1.nin / d1.n >= 0.95,
          (sa ? '点 (' + sa.map((v) => v.toFixed(0)).join(',') + ')' : '点不中') +
            ' → 选中 ' +
            JSON.stringify(sel1) +
            ' · 画布差值 > 30 的像素 ' +
            d1.n +
            '，落在这件的投影包围框（放宽 8px）里的 ' +
            d1.nin +
            (d1.n > 0 ? '（' + ((100 * d1.nin) / d1.n).toFixed(1) + '%）' : '')
        );
        /* 对照（反证）：同一个画面把描边的 program 再扔掉、不预编直接画一帧 —— 这一帧新编 1 个，说明上面量到的 0 是预编的功劳、量得出来 */
        if (_selHiMat) _selHiMat.dispose();
        const q0 = progsD();
        rendD();
        const pCold = progsD() - q0;
        T(
          's29d-07-outline-programs',
          warmD === 2 && p1 - p0 === 0 && pCold === 1,
          '进俯瞰后空闲预编（记号 ' +
            warmD +
            '）· 第一次出现描边新编 program ' +
            (p1 - p0) +
            ' 个（要求 0；Metal 冷缓存探针的读数口径是 ≤ 2）· 对照：不预编直接画一帧新编 ' +
            pCold +
            ' 个'
        );
        if (sb) await clickD(sb, { shiftKey: true });
        const sel2 = selUids().slice();
        const C2 = grabD();
        const bxB = b7 ? bboxPxD(b7.uid, 8) : null;
        const d2 = b7 ? diffD(A0, C2, [bboxPxD(a7.uid, 8), bxB]) : { n: 0, nin: 0, per: [0, 0] };
        T(
          's29d-07-shift-click-two-outlines',
          !!sb && sel2.length === 2 && d2.per[0] > 0 && d2.per[1] > 0 && d2.nin / Math.max(1, d2.n) >= 0.95,
          (sb ? 'Shift+点第二件 → 选中 ' + JSON.stringify(sel2) : '第二件摆不下 / 点不中') +
            ' · 两件框里的差值像素 ' +
            d2.per.join(' / ') +
            '，框外 ' +
            (d2.n - d2.nin)
        );
        /* 2D 的 .selBox 照旧：两件各一个虚线框 */
        await viewD('2d');
        const nBox = document.querySelectorAll('#furnSel .selBox, .selBox').length;
        const boxUids = [...document.querySelectorAll('.selBox')].map((g) => +g.getAttribute('data-uid')).sort();
        await viewD('doll');
        setCamMode('doll');
        await wait(200);
        T(
          's29d-07-2d-selbox-unchanged',
          nBox === 2 && JSON.stringify(boxUids) === JSON.stringify(sel2.slice().sort()),
          '2D 里 .selBox ' + nBox + ' 个（uid ' + boxUids.join(',') + '）'
        );
        /* 导出 3D 图片：没有描边、强制全高（矮墙档下导出 = 全高、没选中时画的那一帧） */
        await pickModeD('矮墙');
        const live = grabD();
        let href = null;
        const ac0 = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (/^data:image\/png/.test(this.href || '')) href = this.href;
        };
        try {
          document.querySelector('#btnExport').click();
        } finally {
          HTMLAnchorElement.prototype.click = ac0;
        }
        await wait(60);
        const sel3 = selUids().slice();
        await pickModeD('全高');
        selOnly(null);
        drawFurniture();
        const ref = grabD();
        const dLive = diffD(ref, live, []);
        let dExp = { n: -1 },
          imgOk = false;
        if (href) {
          const im = await new Promise((res) => {
            const x = new Image();
            x.onload = () => res(x);
            x.onerror = () => res(null);
            x.src = href;
          });
          if (im && im.width === ref.w && im.height === ref.h) {
            imgOk = true;
            const c2 = document.createElement('canvas');
            c2.width = ref.w;
            c2.height = ref.h;
            const g2 = c2.getContext('2d');
            g2.drawImage(im, 0, 0);
            const id = g2.getImageData(0, 0, ref.w, ref.h).data;
            /* readPixels 是自下而上，导出图自上而下：翻成同一个方向再比 */
            const px = new Uint8Array(id.length);
            for (let y = 0; y < ref.h; y++)
              px.set(id.subarray((ref.h - 1 - y) * ref.w * 4, (ref.h - y) * ref.w * 4), y * ref.w * 4);
            dExp = diffD(ref, { w: ref.w, h: ref.h, px }, []);
          }
        }
        T(
          's29d-07-export-no-outline-full-height',
          sel3.length === 2 && dLive.n > 0 && imgOk && dExp.n >= 0 && dExp.n <= Math.max(8, ref.w * ref.h * 0.0002),
          '矮墙 + 选中两件时：画布与「全高、没选中」那一帧差 ' +
            dLive.n +
            ' 像素 · 导出图' +
            (imgOk ? '与它差 ' + dExp.n + ' 像素' : href ? '尺寸对不上' : '没拿到')
        );
        /* 拍效果图：光追收集几何的那一刻墙是全高、选中描边藏着；取消（拍完同一条收尾路径）之后回到原来的档位、描边回来 */
        {
          state.items = b7 ? [a7, b7] : [a7];
          selSetMany(sel2, sel2[0]);
          drawFurniture();
          await pickModeD('矮墙');
          const pre = wMax(topsD(['w'])),
            selPre = !!(three.selHi && three.selHi.visible);
          ptRender(2, { size: [64, 64], bounces: 1, denoise: false });
          const dur = wMin(topsD(['w'])),
            selDur = !!(three.selHi && three.selHi.visible),
            busy = !!three.photo;
          if (three.photo) three.photo.cancel();
          for (let k = 0; k < 150 && three.photo; k++) await wait(100);
          const aft = wMax(topsD(['w'])),
            selAft = !!(three.selHi && three.selHi.visible);
          T(
            's29d-07-photo-full-height-no-outline',
            pre <= CUTD + 0.01 &&
              selPre &&
              busy &&
              dur > CEIL_H - 0.3 &&
              !selDur &&
              !three.photo &&
              aft <= CUTD + 0.01 &&
              selAft,
            '矮墙 + 选中两件：拍之前墙 ' +
              pre.toFixed(2) +
              'ft、描边' +
              (selPre ? '在' : '不在') +
              ' · 光追中墙 ' +
              dur.toFixed(2) +
              'ft、描边' +
              (selDur ? '在' : '不在') +
              ' · 取消之后墙 ' +
              aft.toFixed(2) +
              'ft、描边' +
              (selAft ? '在' : '不在') +
              (three.photo ? ' · 光追还没停' : '')
          );
          await pickModeD('全高');
        }
        /* Esc：全不选，描边跟着消失（与没选中时那一帧逐像素一致）。没选中的那一帧在这里现拍：前面拍过效果图，
           光追收尾按画布 client 尺寸重设渲染尺寸，绘制缓冲可能差一两个像素（个人户型那页量到过），不能拿开头那一帧比 */
        state.items = b7 ? [a7, b7] : [a7];
        selOnly(null);
        drawFurniture();
        const A1 = grabD();
        selSetMany(sel2, sel2[0]);
        drawFurniture();
        const S2 = grabD();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await wait(80);
        const E3 = grabD();
        const dE = diffD(A1, E3, []),
          dS = diffD(A1, S2, []);
        T(
          's29d-07-esc-clears-outline',
          selUids().length === 0 && dS.n > 0 && dE.n >= 0 && dE.n <= 4,
          'Esc 前（两件选中）与没选中差 ' +
            dS.n +
            ' 像素 · Esc 后选中 ' +
            selUids().length +
            ' 件、与没选中差 ' +
            dE.n +
            ' 像素'
        );
        /* 室内视角不画描边（室内点不了家具；选中留着，回俯瞰才画）。复核第 1 轮 ADV-03：以前用进室内的缺省站位，而 a7 就摆在缺省站位上
           （fpHomePos），这件根本不在画面里 —— 室内也画描边，这条照样绿。现在站到离它 5–7ft、视线第一个打到它的地方对准它：
           先证明「看得见这件」（把它藏起来，它的投影框里画面会变），再比选中 / 没选中 */
        const fpKeepD = three.fpPos ? three.fpPos.clone() : null,
          fpDirKeepD = three.fpDir ? three.fpDir.clone() : null;
        selOnly(a7.uid);
        drawFurniture();
        setCamMode('fp');
        await wait(200);
        const gA7 = three.furnMap.get(a7.uid).g;
        const aimFpD = () => {
          gA7.updateMatrixWorld(true);
          const c = new THREE.Box3().setFromObject(gA7).getCenter(new THREE.Vector3());
          for (const [ox, oz] of [
            [0, 7],
            [0, -7],
            [7, 0],
            [-7, 0],
            [5, 5],
            [-5, 5],
            [5, -5],
            [-5, -5],
            [0, 5],
            [0, -5],
            [5, 0],
            [-5, 0],
          ]) {
            const ex = a7.x + ox,
              ez = a7.y + oz;
            if (!insideFloorPt(ex, ez)) continue;
            three.fpPos = new THREE.Vector3(ex, eyeY(), ez);
            three.cam.position.set(ex, eyeY(), ez);
            const d = c.clone().sub(three.cam.position).normalize();
            three.fpYaw = Math.atan2(d.x, d.z);
            three.fpPitch = Math.asin(d.y);
            fpAim();
            three.scene.updateMatrixWorld(true);
            const h = new THREE.Raycaster(three.cam.position.clone(), d)
              .intersectObjects([three.staticGroup, three.furnGroup], true)
              .filter((q) => q.object.isMesh && shownD(q.object))[0];
            let mine = false;
            for (let q = h ? h.object : null; q; q = q.parent) if (q === gA7) mine = true;
            if (mine) return [ex, ez];
          }
          return null;
        };
        const fpAtD = aimFpD();
        const F1 = grabD();
        selOnly(null);
        drawFurniture();
        const F0 = grabD();
        gA7.visible = false;
        const FH = grabD();
        gA7.visible = true;
        const dH = fpAtD ? diffD(F0, FH, [bboxPxD(a7.uid, 8)]) : { n: 0, nin: 0, per: [0] };
        setCamMode('doll');
        await wait(200);
        three.fpPos = fpKeepD;
        three.fpDir = fpDirKeepD;
        const dF = diffD(F0, F1, []);
        T(
          's29d-07-fp-no-outline',
          !!fpAtD && dH.per[0] > 200 && dF.n === 0,
          (fpAtD
            ? '室内站在离它 ' + Math.hypot(fpAtD[0] - a7.x, fpAtD[1] - a7.y).toFixed(1) + 'ft 处对准这件'
            : '找不到看得见这件的站位') +
            '（把它藏起来，它的投影框里画面变了 ' +
            dH.per[0] +
            ' 像素）· 选中与没选中差 ' +
            dF.n +
            ' 像素'
        );

        /* ===== S29d 复核第 1 轮（R1-01–05 · r1-03 · ADV-01–03；R1-05 / ADV-02 / ADV-03 改的是上面几条，这里是新加的）===== */
        try {
          /* r1a（R1-01 / ADV-01）：去过俯瞰、回到 2D 以后，2D 里拖家具（每个 pointermove 都 drawFurniture）不能把藏着的 3D 画布排进渲染。
             bench 没有渲染帧（rAF 不跑，AGENTS §5.2），断的是「有没有人要求出一帧」：拖动期间 2D 里 requestRender 被调了几次、
             three.needsRender 有没有被置上（以前每一步都置上：真实页面里藏着的画布每一步整帧画一遍） */
          {
            state.items = b7 ? [a7, b7] : [a7];
            selOnly(a7.uid);
            drawFurniture();
            await viewD('2d');
            const svgR = document.querySelector('#svg2d'),
              fgR = document.querySelector('#furn [data-uid="' + a7.uid + '"]');
            const fireR = (type, x, y) => {
              const tgt = type === 'pointerdown' ? document.elementFromPoint(x, y) || svgR : svgR;
              tgt.dispatchEvent(
                new PointerEvent(type, {
                  clientX: x,
                  clientY: y,
                  bubbles: true,
                  cancelable: true,
                  pointerId: 1,
                  isPrimary: true,
                  button: 0,
                  buttons: type === 'pointerup' ? 0 : 1,
                })
              );
            };
            const ax0 = a7.x,
              ay0 = a7.y;
            let nRR = 0,
              movedR = 0;
            const rr0 = requestRender;
            requestRender = function () {
              if (!is3D()) nRR++;
              return rr0.apply(this, arguments);
            };
            three.needsRender = false;
            try {
              const rb = fgR ? fgR.getBoundingClientRect() : null;
              if (rb) {
                const sx = rb.left + rb.width / 2,
                  sy = rb.top + rb.height / 2;
                fireR('pointerdown', sx, sy);
                for (let i = 1; i <= 8; i++) fireR('pointermove', sx + i * 6, sy + i * 2);
                fireR('pointerup', sx + 48, sy + 16);
                movedR = Math.hypot(a7.x - ax0, a7.y - ay0);
              }
            } finally {
              requestRender = rr0;
            }
            const nrR = three.needsRender;
            T(
              's29d-r1-2d-drag-no-hidden-render',
              movedR > 0.3 && nRR === 0 && nrR === false,
              '去过俯瞰再回 2D，选中一件拖 8 步（挪了 ' +
                movedR.toFixed(2) +
                'ft）：2D 里 requestRender 被调 ' +
                nRR +
                ' 次 · 拖完 needsRender=' +
                nrR
            );
            a7.x = ax0;
            a7.y = ay0;
            selOnly(null);
            drawFurniture();
            await viewD('doll');
            setCamMode('doll');
            await wait(200);
          }

          /* r1e（r1-03）：俯瞰里点空地 —— 没点到家具、按下到松开 ≤ 5px 且 < 500ms —— 全不选、描边跟着消失（与 2D 点空白同一口径）；
             Shift+点空地、在空地上拖（= 绕着看）不取消选中。空地 = 上下左右 8px 都点不到家具、视线先打到本层地面（户型里）的那一点 */
          {
            state.items = b7 ? [a7, b7] : [a7];
            selOnly(null);
            drawFurniture();
            sync3D();
            await wait(100);
            const rrE = cv.getBoundingClientRect();
            three.cam.updateMatrixWorld(true);
            three.furnGroup.updateMatrixWorld(true);
            const freeE = (x, y) => !pickFurniture({ clientX: x, clientY: y });
            let se = null,
              bdE = 1e9;
            for (let i = 1; i < 14; i++)
              for (let j = 1; j < 10; j++) {
                const x = Math.round(rrE.left + (rrE.width * i) / 14),
                  y = Math.round(rrE.top + (rrE.height * j) / 10);
                if (!freeE(x, y) || !freeE(x + 8, y) || !freeE(x - 8, y) || !freeE(x, y + 8) || !freeE(x, y - 8))
                  continue;
                const h = pick3DRay({ clientX: x, clientY: y })[0];
                if (!h || Math.abs(h.point.y - curElev()) > 0.3 || !insideFloorPt(h.point.x, h.point.z)) continue;
                const d = Math.hypot(x - (rrE.left + rrE.width / 2), y - (rrE.top + rrE.height / 2));
                if (d < bdE) {
                  bdE = d;
                  se = [x, y];
                }
              }
            const saE = spotD(a7);
            const N0 = grabD();
            let s1 = [],
              s2 = [],
              s3 = [],
              s4 = [],
              G1 = null,
              G4 = null;
            if (se && saE) {
              await clickD(saE);
              s1 = selUids().slice();
              G1 = grabD();
              await clickD(se, { shiftKey: true });
              s2 = selUids().slice();
              const C0 = three.cam.position.clone(),
                T0 = three.controls.target.clone();
              PE('pointerdown', se[0], se[1]);
              await wait(30);
              for (let k = 1; k <= 4; k++) {
                PE('pointermove', se[0] + k * 10, se[1] + k * 3);
                await wait(20);
              }
              PE('pointerup', se[0] + 40, se[1] + 12, { buttons: 0 });
              await wait(120);
              s3 = selUids().slice();
              three.cam.position.copy(C0);
              three.controls.target.copy(T0);
              three.controls.update();
              await wait(300);
              await clickD(se);
              s4 = selUids().slice();
              G4 = grabD();
            }
            const dSelE = G1 ? diffD(N0, G1, []) : { n: 0 },
              dAftE = G4 ? diffD(N0, G4, []) : { n: -1 };
            const oneE = (a) => a.length === 1 && a[0] === a7.uid;
            T(
              's29d-r1-empty-click-deselects',
              !!se &&
                !!saE &&
                oneE(s1) &&
                dSelE.n > 0 &&
                oneE(s2) &&
                oneE(s3) &&
                s4.length === 0 &&
                dAftE.n >= 0 &&
                dAftE.n <= 4,
              (se ? '空地 (' + se.join(', ') + ')' : '找不到空地') +
                ' · 点这件 → ' +
                JSON.stringify(s1) +
                '（描边 ' +
                dSelE.n +
                ' 像素）· Shift+点空地 → ' +
                JSON.stringify(s2) +
                ' · 在空地上拖 40px → ' +
                JSON.stringify(s3) +
                ' · 点空地 → ' +
                JSON.stringify(s4) +
                '，与没选中那一帧差 ' +
                dAftE.n +
                ' 像素'
            );
            selOnly(null);
            drawFurniture();

            /* ===== 复核第 2 轮（ADV-01 = 真实点击 R2-01 · ADV-02 · ADV-03）===== */
            /* r2d（ADV-01）：俯瞰里选着一件、在地板空处双击进室内 —— 选择留着（双击的第一下是「点空地」，复核第 1 轮起它把选择清掉了；
               起点 3d41af2 留着）；回俯瞰描边还在（选中 / 没选中两帧差值像素落在这件的投影框里）。
               对照：没选东西时双击空地照样进室内、照样什么都没选；先点空地（全不选）、停一下再双击 —— 那是两次手势，不把选择还回来 */
            if (se && saE) {
              const C0 = three.cam.position.clone(),
                T0 = three.controls.target.clone();
              const back = async () => {
                await viewD('doll');
                setCamMode('doll');
                await wait(200);
                three.cam.position.copy(C0);
                three.controls.target.copy(T0);
                three.controls.update();
                await wait(100);
              };
              const dbl = async (p) => {
                PE('pointerdown', p[0], p[1]);
                await wait(30);
                PE('pointerup', p[0], p[1], { buttons: 0 });
                await wait(60);
                PE('pointerdown', p[0], p[1]);
                await wait(30);
                PE('pointerup', p[0], p[1], { buttons: 0 });
                cv.dispatchEvent(
                  new MouseEvent('dblclick', {
                    bubbles: true,
                    cancelable: true,
                    clientX: p[0],
                    clientY: p[1],
                    button: 0,
                    detail: 2,
                  })
                );
                await wait(300);
              };
              await clickD(saE);
              const d0 = selUids().slice();
              await dbl(se);
              const dMode = three.camMode,
                dSel = selUids().slice(),
                dTitle = ((document.querySelector('#pTitle') || {}).textContent || '').trim();
              await back();
              const dBack = selUids().slice();
              const GS = grabD();
              selOnly(null);
              drawFurniture();
              const GN = grabD();
              const dOut = diffD(GN, GS, [bboxPxD(a7.uid, 8)]);
              /* 对照 1：没选东西时双击空地 */
              await dbl(se);
              const cMode = three.camMode,
                cSel = selUids().slice();
              await back();
              /* 对照 2：选着 → 点空地（全不选）→ 停 600ms → 双击空地：选择不回来 */
              await clickD(saE);
              await clickD(se);
              await wait(600);
              await dbl(se);
              const c2Mode = three.camMode,
                c2Sel = selUids().slice();
              await back();
              selOnly(null);
              drawFurniture();
              const oneD = (a) => a.length === 1 && a[0] === a7.uid;
              T(
                's29d-r2-dblclick-keeps-selection',
                oneD(d0) &&
                  dMode === 'fp' &&
                  oneD(dSel) &&
                  !/还没选中/.test(dTitle) &&
                  oneD(dBack) &&
                  dOut.n > 0 &&
                  dOut.nin / dOut.n >= 0.95 &&
                  cMode === 'fp' &&
                  cSel.length === 0 &&
                  c2Mode === 'fp' &&
                  c2Sel.length === 0,
                '选着 ' +
                  JSON.stringify(d0) +
                  ' 双击空地 → ' +
                  dMode +
                  '、选中 ' +
                  JSON.stringify(dSel) +
                  '、检视面板「' +
                  dTitle.slice(0, 24) +
                  '」· 回俯瞰选中 ' +
                  JSON.stringify(dBack) +
                  '、描边差值像素 ' +
                  dOut.n +
                  '（框里 ' +
                  dOut.nin +
                  '）· 对照：没选东西时双击 → ' +
                  cMode +
                  ' ' +
                  JSON.stringify(cSel) +
                  ' · 先点空地停 600ms 再双击 → ' +
                  c2Mode +
                  ' ' +
                  JSON.stringify(c2Sel)
              );
            } else T('s29d-r2-dblclick-keeps-selection', false, '找不到空地 / 点不中这件');

            /* r2e（ADV-02）：选着一件、按住 Shift 拖另一件（没选中的）：一拖起来选择就换成被拖的那件，描边也跟着换 ——
               以前拖动中描边一直挂在上一件上（选择改了、没人同步描边），松手才换 */
            if (b7) {
              selOnly(null);
              drawFurniture();
              sync3D();
              await wait(100);
              const sa3 = spotD(a7),
                sb3 = spotD(b7),
                bx0 = b7.x,
                by0 = b7.y;
              let mid = null,
                s0 = [];
              if (sa3 && sb3) {
                await clickD(sa3);
                s0 = selUids().slice();
                PE('pointerdown', sb3[0], sb3[1], { shiftKey: true });
                await wait(30);
                for (let k = 1; k <= 3; k++) {
                  PE('pointermove', sb3[0] + k * 8, sb3[1] + k * 3, { shiftKey: true });
                  await wait(20);
                }
                mid = {
                  sel: selUids().slice(),
                  hi: three.selHi ? three.selHi.children.map((c) => c.userData.uid) : [],
                  vis: !!(three.selHi && three.selHi.visible),
                  drag: !!three.dragging3D,
                };
                PE('pointerup', sb3[0] + 24, sb3[1] + 9, { shiftKey: true, buttons: 0 });
                await wait(120);
              }
              b7.x = bx0;
              b7.y = by0;
              selOnly(null);
              drawFurniture();
              sync3D();
              await wait(100);
              T(
                's29d-r2-shift-drag-outline-follows',
                !!mid &&
                  s0.length === 1 &&
                  s0[0] === a7.uid &&
                  mid.drag &&
                  JSON.stringify(mid.sel) === JSON.stringify([b7.uid]) &&
                  JSON.stringify(mid.hi) === JSON.stringify([b7.uid]) &&
                  mid.vis,
                mid
                  ? '选着 ' +
                      JSON.stringify(s0) +
                      '，Shift+拖 ' +
                      b7.uid +
                      ' 拖到一半：选中 ' +
                      JSON.stringify(mid.sel) +
                      ' · 描边挂在 ' +
                      JSON.stringify(mid.hi) +
                      (mid.vis ? '' : '（描边组藏着）') +
                      (mid.drag ? '' : ' · 没拖起来')
                  : '点不中两件'
              );
            }

            /* r2f（ADV-03）：光追进行中点「文件 ▾ → 导出图片」：导出的就是画布上那张光追预览（与起点一样），
               画布也不被一帧栅格画面盖掉（以前导出一律先画一帧栅格再 toDataURL：导出图是没光追的画面，画布被盖住直到光追下次刷新） */
            {
              selOnly(null);
              drawFurniture();
              ptRender(60, { size: [64, 64], bounces: 1, denoise: false });
              const sppOf = () => {
                const m = /光线追踪 (\d+)\/\d+ 次采样/.exec((document.querySelector('#photoBar') || {}).title || ''); // 采样数收进了悬停提示
                return m ? +m[1] : 0;
              };
              for (let k = 0; k < 200 && !(three.photo && sppOf() >= 1); k++) await wait(50);
              const busyF = !!three.photo,
                sppF = sppOf();
              const before = three.renderer.domElement.toDataURL('image/png');
              let hrefF = null;
              const acF = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function () {
                if (/^data:image\/png/.test(this.href || '')) hrefF = this.href;
              };
              try {
                document.querySelector('#btnExport').click();
              } finally {
                HTMLAnchorElement.prototype.click = acF;
              }
              const after = three.renderer.domElement.toDataURL('image/png');
              if (three.photo) three.photo.cancel();
              for (let k = 0; k < 150 && three.photo; k++) await wait(100);
              T(
                's29d-r2-export-during-photo',
                busyF && sppF >= 1 && !!hrefF && hrefF === before && after === before && !three.photo,
                '光追 ' +
                  (busyF ? '进行中（' + sppF + ' spp）' : '没在跑') +
                  ' · 导出图' +
                  (!hrefF
                    ? '没拿到'
                    : hrefF === before
                      ? '= 当时画布上的光追预览'
                      : '≠ 当时的画布（' + hrefF.length + ' / ' + before.length + ' 字节）') +
                  ' · 导出之后画布' +
                  (after === before ? '没被改' : '被改了')
              );
            }
          }

          /* r2a–r2c（复核第 2 轮 R2-01 / R2-02 · ADV-04）：每间房刷上墙色（claimRoomRegions 认出范围），镜头放回缺省机位。
             ① 全高档（缺省，人人都在用）：墙身一种材质只画一次、每间房每种漆一个 mesh（与起点 3d41af2 一样按材质并好）——
                以前带剖切记号的按「段 + 处理」分开并，全高档里也是一段一个 draw call（示例户型 + 整屋配色 450 → 603）；
             ② 自动剖切：镜头绕 8 个方位，墙–门 / 墙–窗 / 墙–墙共线接缝两边一段压低、一段全高时（状态是量出来的：中线上往下打第一个命中），
                接缝 ±0.07 / 0.15 / 0.25ft、90 cm 以上 6 个高度、两面各打一条水平射线：打到的漆后面要有墙（不悬空）；
                打到的是没刷漆的墙、而全高档同一条射线打到漆 = 该有漆却没有（以前漆的单元边界粘着上一段多走 ~0.1ft，
                全高那段伸进压低那段的墙头上也没有漆）。没有第三段墙挨着接缝的才算（墙角处射线会打到另一面墙的侧面） */
          {
            const keepRooms = JSON.parse(JSON.stringify(DOC.rooms || []));
            const C0 = three.cam.position.clone(),
              T0 = three.controls.target.clone();
            const keepItemsS = state.items.slice();
            try {
              state.items = [];
              selOnly(null);
              drawFurniture();
              claimRoomRegions();
              let nPainted = 0;
              for (const r of effRooms())
                if (r.poly) {
                  r.wallColor = '#30a050';
                  nPainted++;
                }
              geoChanged();
              for (let k = 0; k < 60 && (geoDirty3D || !three.staticGroup); k++) await wait(100);
              await wait(300);
              await pickModeD('全高');
              three.cam.position.copy(C0);
              three.controls.target.copy(T0);
              three.controls.update();
              await wait(60);
              const wmS = wallMatD();
              three.scene.updateMatrixWorld(true);
              const byMat = new Map();
              three.staticGroup.traverse((o) => {
                if (o.isMesh && shownD(o)) byMat.set(o.material, (byMat.get(o.material) || 0) + 1);
              });
              let nPaintMat = 0,
                paintMulti = 0;
              for (const [m, n] of byMat)
                if (m.userData && m.userData.roomPaint != null) {
                  nPaintMat++;
                  if (n > 1) paintMulti++;
                }
              const nWallMesh = byMat.get(wmS) || 0;
              rendD();
              const callsFull = three.renderer.info.render.calls;
              await pickModeD('矮墙');
              rendD();
              const callsLow = three.renderer.info.render.calls;
              await pickModeD('全高');
              T(
                's29d-r2-full-height-merged',
                nPainted > 0 && nWallMesh === 1 && nPaintMat > 0 && paintMulti === 0 && callsFull < callsLow,
                nPainted +
                  ' 间房刷了墙色 · 全高档看得见的墙身 mesh ' +
                  nWallMesh +
                  ' 个（墙材质只画一次）· 漆的材质 ' +
                  nPaintMat +
                  ' 种、有 ' +
                  paintMulti +
                  ' 种拆成了不止一个 mesh · draw call 全高 ' +
                  callsFull +
                  ' / 矮墙 ' +
                  callsLow
              );

              /* ② 自动剖切下接缝两边的墙漆 */
              const isPaintS = (o) => !!(o.material && o.material.userData && o.material.userData.roomPaint != null);
              const halfOf = (s) => (s.wd != null ? s.wd : 6.5) / S / 2;
              /* effWalls() 每次返回新对象：同一份数组里认「是不是同一段」 */
              const allS = effWalls(),
                segsS = allS.filter(
                  (s) => (s.t === 'w' || s.t === 'd' || s.t === 'g') && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0.3
                );
              const seams = [];
              for (let i = 0; i < segsS.length; i++)
                for (let j = i + 1; j < segsS.length; j++) {
                  const a = segsS[i],
                    b = segsS[j];
                  const La = Math.hypot(a.x2 - a.x1, a.y2 - a.y1),
                    Lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
                  const ua = [(a.x2 - a.x1) / La, (a.y2 - a.y1) / La],
                    ub = [(b.x2 - b.x1) / Lb, (b.y2 - b.y1) / Lb];
                  if (Math.abs(ua[0] * ub[1] - ua[1] * ub[0]) > 0.02) continue;
                  let P = null;
                  for (const p of [
                    [a.x1, a.y1],
                    [a.x2, a.y2],
                  ])
                    for (const q of [
                      [b.x1, b.y1],
                      [b.x2, b.y2],
                    ])
                      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.03) P = p;
                  if (!P) continue;
                  const sa = Math.sign(((a.x1 + a.x2) / 2 - P[0]) * ua[0] + ((a.y1 + a.y2) / 2 - P[1]) * ua[1]),
                    sb = Math.sign(((b.x1 + b.x2) / 2 - P[0]) * ua[0] + ((b.y1 + b.y2) / 2 - P[1]) * ua[1]);
                  if (sa === sb) continue;
                  const half = Math.max(halfOf(a), halfOf(b));
                  /* 第三段（任何一段墙 / 门窗 / 开口）挨着接缝：跳过 */
                  const crowd = allS.some((s) => {
                    if (s === a || s === b) return false;
                    const dx = s.x2 - s.x1,
                      dy = s.y2 - s.y1,
                      L2 = dx * dx + dy * dy || 1e-12,
                      t = Math.max(0, Math.min(1, ((P[0] - s.x1) * dx + (P[1] - s.y1) * dy) / L2));
                    return Math.hypot(P[0] - (s.x1 + dx * t), P[1] - (s.y1 + dy * t)) < halfOf(s) + half + 0.35;
                  });
                  if (crowd) continue;
                  seams.push({ a, b, P, u: ua, n: [-ua[1], ua[0]], half, sa });
                }
              const OFF = [-0.25, -0.15, -0.07, 0.07, 0.15, 0.25],
                HS = [CUTD + 0.35, 4.5, 5.5, 6.5, 7.3, CEIL_H - 0.4];
              const rayS = (sm, side, s, h) => {
                three.scene.updateMatrixWorld(true);
                const o = new THREE.Vector3(
                    sm.P[0] + sm.u[0] * s + sm.n[0] * side * (sm.half + 0.25),
                    curElev() + h,
                    sm.P[1] + sm.u[1] * s + sm.n[1] * side * (sm.half + 0.25)
                  ),
                  d = new THREE.Vector3(-sm.n[0] * side, 0, -sm.n[1] * side);
                const hs = new THREE.Raycaster(o, d, 0, 2 * sm.half + 0.5)
                  .intersectObjects([three.staticGroup], true)
                  .filter((q) => q.object.isMesh && shownD(q.object));
                if (!hs.length) return '.';
                if (isPaintS(hs[0].object)) return hs.some((q) => q.object.material === wmS) ? 'P' : '~';
                return hs[0].object.material === wmS ? 'W' : 'X';
              };
              const stateS = (s) => {
                const h = hitsAtD(s, 0.5)[0],
                  y = h ? h.point.y - curElev() : null;
                return y != null && y > CEIL_H - 0.3 ? 'full' : y == null || y <= CUTD + 0.01 ? 'cut' : '?';
              };
              /* 全高档的参照（与镜头无关） */
              const ref = seams.map((sm) => [1, -1].map((side) => OFF.map((s) => HS.map((h) => rayS(sm, side, s, h)))));
              await pickModeD('自动剖切');
              const dx0 = C0.x - T0.x,
                dz0 = C0.z - T0.z,
                R0 = Math.hypot(dx0, dz0),
                th0 = Math.atan2(dz0, dx0);
              const badS = [];
              let nSeamS = 0,
                nRayS = 0,
                nPS = 0;
              const seenS = new Set();
              for (let k = 0; k < 8; k++) {
                const th = th0 + (k * Math.PI) / 4;
                three.cam.position.set(T0.x + R0 * Math.cos(th), C0.y, T0.z + R0 * Math.sin(th));
                three.controls.target.copy(T0);
                three.controls.update();
                await wait(40);
                seams.forEach((sm, si) => {
                  const st = [stateS(sm.a), stateS(sm.b)];
                  if (!((st[0] === 'full' && st[1] === 'cut') || (st[0] === 'cut' && st[1] === 'full'))) return;
                  nSeamS++;
                  seenS.add(si);
                  [1, -1].forEach((side, ki) =>
                    OFF.forEach((s, oi) =>
                      HS.forEach((h, hi) => {
                        const A = rayS(sm, side, s, h),
                          F = ref[si][ki][oi][hi];
                        nRayS++;
                        if (A === 'P') nPS++;
                        const tag =
                          (sm.a._id || sm.a.t) +
                          '/' +
                          (sm.b._id || sm.b.t) +
                          '@' +
                          Math.round((th * 180) / Math.PI) +
                          '° ' +
                          (side > 0 ? '+' : '−') +
                          ' s' +
                          (s * sm.sa).toFixed(2) +
                          ' h' +
                          h.toFixed(1);
                        if (A === '~') badS.push(tag + ' 漆悬空');
                        else if (A === 'W' && F === 'P') badS.push(tag + ' 墙没漆');
                      })
                    )
                  );
                });
              }
              await pickModeD('全高');
              T(
                's29d-r2-seam-paint-follows-cut',
                nPainted > 0 && nSeamS > 0 && nPS > 0 && badS.length === 0,
                '共线接缝 ' +
                  seams.length +
                  ' 处（两边一段低一段高的 ' +
                  seenS.size +
                  ' 处、' +
                  nSeamS +
                  ' 次）· 射线 ' +
                  nRayS +
                  ' 条、打到漆 ' +
                  nPS +
                  ' 条 · 不对 ' +
                  badS.length +
                  ' 条' +
                  (badS.length ? '（' + badS.slice(0, 4).join('，') + '）' : '')
              );
              /* r3a（复核第 3 轮 R3-01 = R3-ADV-02）：场景三角形（场景预算提醒用的那个数）只数会画的那一份。全高档 = 看得见的静态 mesh 的三角形
                 （单层户型、全高档里藏着的只有缺省藏着的「分开的那一份」）；切矮墙 / 自动剖切前后不变。
                 以前 sceneTriangles 把缺省藏着的那一份也算进去：示例户型刷了墙色，静态 7k 记成 14k —— 超预算的提示提前报、报的数偏大 */
              {
                const triD = (root, pred) => {
                  let t = 0;
                  root.traverse((o) => {
                    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || (pred && !pred(o))) return;
                    const g = o.geometry;
                    t += (g.index ? g.index.count : g.attributes.position.count) / 3;
                  });
                  return t;
                };
                await pickModeD('全高');
                const furnT = three.furnGroup ? triD(three.furnGroup) : 0,
                  allT = triD(three.staticGroup),
                  visT = triD(three.staticGroup, shownD),
                  stF = sceneTriangles() - furnT;
                await pickModeD('矮墙');
                const stL = sceneTriangles() - furnT;
                await pickModeD('自动剖切');
                const stA = sceneTriangles() - furnT;
                await pickModeD('全高');
                T(
                  's29d-r3-scene-tri-drawn-copy',
                  allT > visT && (hasLevelsNow() || stF === visT) && stL === stF && stA === stF,
                  '静态 mesh 全部 ' +
                    allT +
                    ' / 全高档看得见的 ' +
                    visT +
                    ' 三角形 · sceneTriangles 记的静态部分：全高 ' +
                    stF +
                    ' / 矮墙 ' +
                    stL +
                    ' / 自动剖切 ' +
                    stA
                );
              }
              /* r3b（复核第 3 轮 R3-ADV-01）：自动剖切里，压低的那段墙的墙身范围里不该露出 90 cm 以上没刷漆的墙面 ——
                 全高那段原来被压低那段的墙身盖着的那一截：T 形接点上贯通墙的墙面、伸进压低那段的墙头（两侧和端面）、斜接的端面、
                 共线接缝上门头 / 窗头伸进去的端面、贴着墙的结构块。判据照审查者的探针：每间房刷了墙色，机位 + 方位 60 / 150 / 240 / 330°，
                 每 2px 一条射线，第一个看得见的命中是墙材质（不是漆）、层内 90 cm + 7cm 以上、法线水平、落在一段压低了的墙（'w'）的墙身矩形里
                 （沿段 0..1、离中线半厚 + 1cm）= 一处。哪段墙压低了是量出来的：中线上 1/4、1/2、3/4 处往下打，打到墙材质的地方都在 90 cm 以下。
                 比审查者的探针多一条：视线贴着墙面掠过去的（与墙面夹角 < 5.7°，|cos| < 0.1）不算 —— 漆离墙皮 1.2mm，掠过去的视线会从漆的上沿 / 边沿
                 钻到墙面上（房间本来的漆也一样），那个面在画面上不到一个像素宽；整条没刷漆的面不会只有掠射的视线打得到。
                 以前示例户型缺省机位 217 处（西墙 × w21 的 T 形接点、东南角 / 西南角斜接、内墙 w17 穿过南墙 w9 那一截）。
                 复核第 4 轮（ADV-02）：以前网格按当时画布的 client 尺寸打、镜头用缺省机位（示例户型的缺省机位按画布宽高比算），窗口布局一变，网格就换一批位置，
                 偶尔打进接点漆凸角上 1.2mm 的缝（侧面的漆收在墙头、端面的漆离墙皮 1.2mm，斜着看从两块漆之间钻到墙角上）→ 同一份代码三次里红一次。
                 现在：① 取景钉死 —— 网格按固定的 1000 × 700「画布」打（相机宽高比跟着设、量完还原），镜头按户型包围盒摆（目标点 = 包围盒中心，方向同缺省俯瞰）；
                 ② 不到一个像素宽的缝不算 —— 一处光墙左右各偏半个像素、或上下各偏半个像素的两条射线都不是光墙 = 宽度不到 1 像素的缝（任何视距下都看不出来），
                 单独计数、写进读数；整块没刷漆的面至少一个方向上两边都是光墙；
                 ③ 朝着的地方 1ft 以内没有房间的面不算（朝外 / 户型里没认成房间的角落：全高时看得见的那部分同样是墙本色）——
                 R4-01 以后结构块不再把整圈墙连成一组，个人户型里一个斜角上一段压低、隔壁那段全高，这种面才露得出来 */
              {
                await pickModeD('全高');
                const wmJ = wallMatD(),
                  e = curElev(),
                  segsJ = effWalls().filter((s) => s.t === 'w' && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0.05);
                const inBodyJ = (x, z, s) => {
                  const dx = s.x2 - s.x1,
                    dy = s.y2 - s.y1,
                    L2 = dx * dx + dy * dy;
                  const t = ((x - s.x1) * dx + (z - s.y1) * dy) / L2;
                  if (t < 0 || t > 1) return false;
                  return (
                    Math.abs((x - s.x1) * dy - (z - s.y1) * dx) / Math.sqrt(L2) <=
                    (s.wd != null ? s.wd : 6.5) / S / 2 + 0.01
                  );
                };
                const lowJ = (s) =>
                  [0.25, 0.5, 0.75].every((f) => {
                    const w = hitsAtD(s, f).find((h) => h.object.material === wmJ);
                    return !!w && w.point.y - e <= CUTD + 0.01;
                  });
                const roomsJ = effRooms()
                  .filter((r) => r.poly && r.poly.length >= 3)
                  .map((r) => r.poly);
                const polyDistJ = (q, P) => {
                  if (ptInPoly(q, P)) return 0;
                  let d = Infinity;
                  for (let i = 0; i < P.length; i++) {
                    const a = P[i],
                      b = P[(i + 1) % P.length],
                      ex = b[0] - a[0],
                      ey = b[1] - a[1],
                      l2 = ex * ex + ey * ey || 1e-12,
                      t = Math.max(0, Math.min(1, ((q[0] - a[0]) * ex + (q[1] - a[1]) * ey) / l2));
                    d = Math.min(d, Math.hypot(q[0] - a[0] - ex * t, q[1] - a[1] - ey * t));
                  }
                  return d;
                };
                await pickModeD('自动剖切');
                setCamMode('doll');
                await wait(300);
                const WJ = 1000,
                  HJ = 700,
                  asp0J = three.cam.aspect,
                  C0J = three.cam.position.clone(),
                  T0J = three.controls.target.clone();
                let bx0 = Infinity,
                  bz0 = Infinity,
                  bx1 = -Infinity,
                  bz1 = -Infinity;
                for (const p of floorPts()) {
                  bx0 = Math.min(bx0, p[0]);
                  bx1 = Math.max(bx1, p[0]);
                  bz0 = Math.min(bz0, p[1]);
                  bz1 = Math.max(bz1, p[1]);
                }
                const Td = new THREE.Vector3((bx0 + bx1) / 2, e, (bz0 + bz1) / 2),
                  Cd = Td.clone().addScaledVector(
                    new THREE.Vector3(0.04, 1.15, 1).normalize(),
                    1.3 * Math.max(bx1 - bx0, bz1 - bz0) + 9
                  ),
                  Rd = Math.hypot(Cd.x - Td.x, Cd.z - Td.z);
                const badJ = new Map(),
                  views = [];
                let nRayJ = 0,
                  nPaintJ = 0,
                  nGrazeJ = 0,
                  nCrackJ = 0,
                  nNoRoomJ = 0;
                three.cam.aspect = WJ / HJ;
                three.cam.updateProjectionMatrix();
                try {
                  for (const az of [null, 60, 150, 240, 330]) {
                    if (az == null) three.cam.position.copy(Cd);
                    else {
                      const a = (az * Math.PI) / 180;
                      three.cam.position.set(Td.x + Math.sin(a) * Rd, Cd.y, Td.z + Math.cos(a) * Rd);
                    }
                    three.controls.target.copy(Td);
                    three.controls.update();
                    await wait(60);
                    three.scene.updateMatrixWorld(true);
                    three.cam.updateMatrixWorld(true);
                    const lows = segsJ.filter(lowJ);
                    const objs = [];
                    three.staticGroup.traverse((o) => {
                      if (o.isMesh && shownD(o)) objs.push(o);
                    });
                    const rc = new THREE.Raycaster(),
                      ndc = new THREE.Vector2();
                    const castJ = (px, py) => {
                      ndc.set((px / WJ) * 2 - 1, -(py / HJ) * 2 + 1);
                      rc.setFromCamera(ndc, three.cam);
                      return rc.intersectObjects(objs, false)[0] || null;
                    };
                    /* 一条射线的第一个命中：'P' 漆 · 'B' 压低那段墙身里 90 cm 以上的光墙（掠射也算 B，另记 g）· 'o' 别的 / 打空 */
                    const kindJ = (h) => {
                      if (!h) return { k: 'o' };
                      const o = h.object;
                      if (o.material && o.material.userData && o.material.userData.roomPaint != null) return { k: 'P' };
                      if (o.material !== wmJ || h.point.y - e < CUTD + 0.23 || !h.face) return { k: 'o' };
                      const nrm = h.face.normal.clone().transformDirection(o.matrixWorld);
                      if (Math.abs(nrm.y) > 0.3) return { k: 'o' };
                      const s = lows.find((q) => inBodyJ(h.point.x, h.point.z, q));
                      if (!s) return { k: 'o' };
                      /* 复核第 4 轮：这个面朝着的地方 1ft 以内没有房间（朝外 / 户型里没认成房间的角落）= 本来就是墙本色（全高时它看得见的那部分同样没漆），
                         不算。以前骑在墙上的结构块把整圈墙连成一组、一起剖，这种面从来露不出来（个人户型里一个斜角） */
                      const fq = [h.point.x + nrm.x * 0.05, h.point.z + nrm.z * 0.05];
                      if (!roomsJ.some((P) => polyDistJ(fq, P) <= 1)) return { k: 'n' };
                      return { k: 'B', s, g: Math.abs(nrm.dot(rc.ray.direction)) < 0.1 };
                    };
                    let nb = 0;
                    for (let py = 2; py < HJ; py += 2)
                      for (let px = 2; px < WJ; px += 2) {
                        const h = castJ(px, py);
                        if (!h) continue;
                        nRayJ++;
                        const r = kindJ(h);
                        if (r.k === 'P') nPaintJ++;
                        if (r.k === 'n') nNoRoomJ++;
                        if (r.k !== 'B') continue;
                        if (r.g) {
                          nGrazeJ++;
                          continue;
                        }
                        const nbJ = [
                          [-0.5, 0],
                          [0.5, 0],
                          [0, -0.5],
                          [0, 0.5],
                        ].map(([dx, dy]) => kindJ(castJ(px + dx, py + dy)).k === 'B');
                        if ((!nbJ[0] && !nbJ[1]) || (!nbJ[2] && !nbJ[3])) {
                          nCrackJ++;
                          continue;
                        }
                        nb++;
                        const k = (az == null ? '正面' : az + '°') + ' ' + (r.s._id || r.s.t);
                        if (!badJ.has(k))
                          badJ.set(k, { n: 0, p: [h.point.x, h.point.z, h.point.y - e].map((v) => +v.toFixed(2)) });
                        badJ.get(k).n++;
                      }
                    views.push((az == null ? '正面' : az + '°') + ' 压低 ' + lows.length + ' 段 / 露墙 ' + nb);
                  }
                } finally {
                  three.cam.aspect = asp0J;
                  three.cam.updateProjectionMatrix();
                  three.cam.position.copy(C0J);
                  three.controls.target.copy(T0J);
                  three.controls.update();
                }
                await pickModeD('全高');
                const nBadJ = [...badJ.values()].reduce((a, b) => a + b.n, 0);
                T(
                  's29d-r3-junction-paint-follows-cut',
                  !!wmJ && nRayJ > 0 && nPaintJ > 0 && nBadJ === 0,
                  '取景 ' +
                    WJ +
                    '×' +
                    HJ +
                    '、机位按包围盒 · ' +
                    views.join(' · ') +
                    ' · 射线 ' +
                    nRayJ +
                    ' 条、打到漆 ' +
                    nPaintJ +
                    ' 条（掠射不算的 ' +
                    nGrazeJ +
                    ' 条、不到一个像素宽的缝 ' +
                    nCrackJ +
                    ' 处、朝着的地方 1ft 内没有房间的 ' +
                    nNoRoomJ +
                    ' 处）· 露出没刷漆的墙 ' +
                    nBadJ +
                    ' 处' +
                    (nBadJ
                      ? '（' +
                        [...badJ]
                          .sort((a, b) => b[1].n - a[1].n)
                          .slice(0, 6)
                          .map(([k, v]) => k + ' ×' + v.n + ' @' + v.p.join(','))
                          .join('，') +
                        '）'
                      : '')
                );
              }
              /* r4c（复核第 4 轮 R4-02）：接点上的漆刷「这一截所在的那面墙」在这间房里的装修，不是离它最近的那条房间边的。
                 套「深色复古」（全屋 + 覆盖：燕麦墙，每间卧室最长的那面墙墨绿强调）。每面强调墙的两头（房间的角）各试两种：
                 ① 强调墙全高、拐角那面墙压低 → 强调墙伸进拐角那面墙墙身里的那一截（它自己的延续）是强调色；
                 ② 强调墙压低、拐角那面墙全高 → 拐角那面墙伸进强调墙墙身里的那一截是它自己的颜色（燕麦），不是强调色。
                 颜色是量出来的：房间里离角 0.5ft、离墙 0.3ft 朝墙面水平打一条射线，打到的漆 = 这面墙该有的颜色；角外 0.1ft（压低那面墙的墙身里）
                 同一高度、同一方向打一条 = 接点上实际的颜色（离墙面 0.3ft 一带打不到东西 = 那面墙在这个角上没有伸出去的一截，这一处不算）。
                 哪面墙压低 / 全高也是量的（竖直往下打）；镜头按每一处摆：正对要压低的那面墙、侧对另一面。
                 以前按「离这一截最近的那条房间边」取：在角上两条边一样近，审查者在示例户型 83 块接点漆里数出 8 块取错（墨绿刷到相邻的燕麦墙上，强调墙自己的延续反而是燕麦）；这一条在示例户型量得到的 7 处全错 */
              {
                const snapV = schemeSnap(),
                  C0v = three.cam.position.clone(),
                  T0v = three.controls.target.clone();
                const rowsV = [],
                  badV = [];
                let nTryV = 0,
                  nAccV = 0;
                try {
                  await pickModeD('全高');
                  claimRoomRegions();
                  applyScheme(schemeById('vintage'), 'all', 'over', false);
                  geoChanged();
                  for (let k = 0; k < 60 && (geoDirty3D || !three.staticGroup); k++) await wait(100);
                  const wmV = wallMatD();
                  await pickModeD('自动剖切');
                  const ev = curElev();
                  const colV = (o) => {
                    const m = o && o.material;
                    return m && m.color
                      ? '#' +
                          m.color.clone().convertLinearToSRGB().getHexString() +
                          (m.map ? '+' + m.map.uuid.slice(0, 4) : '')
                      : '?';
                  };
                  const isPaintV = (o) =>
                    !!(o && o.material && o.material.userData && o.material.userData.roomPaint != null);
                  const hRayV = (p, d, h) => {
                    const hs = new THREE.Raycaster(
                      new THREE.Vector3(p[0], ev + h, p[1]),
                      new THREE.Vector3(d[0], 0, d[1]),
                      0,
                      0.7
                    )
                      .intersectObjects([three.staticGroup], true)
                      .filter((q) => q.object.isMesh && shownD(q.object));
                    return hs[0] || null;
                  };
                  const topV = (p) => {
                    const hs = new THREE.Raycaster(
                      new THREE.Vector3(p[0], ev + CEIL_H + 3, p[1]),
                      new THREE.Vector3(0, -1, 0)
                    )
                      .intersectObjects([three.staticGroup], true)
                      .filter((q) => q.object.isMesh && shownD(q.object) && q.object.material === wmV);
                    return hs[0] ? hs[0].point.y - ev : null;
                  };
                  const at = (K, a, ka, b, kb) => [K[0] + a[0] * ka + b[0] * kb, K[1] + a[1] * ka + b[1] * kb];
                  for (const R of effRooms()) {
                    if (!R.poly || R.poly.length < 3 || !Array.isArray(R.faces)) continue;
                    const P = R.poly,
                      n = P.length;
                    const inN = (A, B) => {
                      const L = Math.hypot(B[0] - A[0], B[1] - A[1]),
                        u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
                      let m = [-u[1], u[0]];
                      if (!ptInPoly([(A[0] + B[0]) / 2 + m[0] * 0.05, (A[1] + B[1]) / 2 + m[1] * 0.05], P))
                        m = [-m[0], -m[1]];
                      return { L, u, m };
                    };
                    for (let i = 0; i < n; i++) {
                      const A = P[i],
                        B = P[(i + 1) % n],
                        f = faceOf(R, A, B);
                      if (!f || !f.wall || !f.wall.color || f.wall.color === R.wallColor) continue;
                      const E = inN(A, B);
                      if (E.L < 0.8) continue; // 参照射线离角 0.5ft，要落在这条边上
                      nAccV++;
                      for (const end of [0, 1]) {
                        const K = end ? B : A,
                          Q = end ? P[(i + 2) % n] : P[(i - 1 + n) % n],
                          uOut = end ? E.u : [-E.u[0], -E.u[1]],
                          E2 = inN(K, Q);
                        if (E2.L < 0.8 || Math.abs(E.u[0] * E2.u[1] - E.u[1] * E2.u[0]) < 0.7) continue; // 只试接近直角的角
                        /* ① 强调墙（沿 E）全高、拐角那面墙（沿 E2）压低；② 反过来。X = 要看的那面墙（射线打它的墙面），Y = 压低的那面 */
                        for (const [kind, Xu, Xm, Ym] of [
                          ['强调墙的延续', uOut, E.m, E2.m],
                          ['拐角那面墙', [-E2.u[0], -E2.u[1]], E2.m, E.m],
                        ]) {
                          const T0 = at(K, Ym, 2.5, Xm, 3),
                            dC = [-Ym[0], -Ym[1]];
                          three.controls.target.set(T0[0], ev, T0[1]);
                          three.cam.position.set(T0[0] + dC[0] * 25, ev + 30, T0[1] + dC[1] * 25);
                          three.controls.update();
                          wallCutApply(true);
                          three.scene.updateMatrixWorld(true);
                          const spot = at(K, Xu, 0.1, Xm, 0.3),
                            ref = at(K, Xu, -0.5, Xm, 0.3),
                            dir = [-Xm[0], -Xm[1]];
                          const yLow = topV(spot),
                            xTop = topV(at(K, Xu, -1, Xm, -0.15));
                          const tag = roomFallbackName(R) + ' 第 ' + (end ? (i + 1) % n : i) + ' 角·' + kind;
                          if (yLow == null || yLow > CUTD + 0.01 || xTop == null || xTop < CEIL_H - 0.3) {
                            rowsV.push(
                              tag +
                                ' 剖不出（压低的那面 ' +
                                (yLow == null ? '—' : yLow.toFixed(2)) +
                                ' / 全高的那面 ' +
                                (xTop == null ? '—' : xTop.toFixed(2)) +
                                'ft）'
                            );
                            continue;
                          }
                          let used = null,
                            want = null,
                            skip = false;
                          for (const h of [4.6, 6.4]) {
                            const r0 = hRayV(ref, dir, h),
                              r1 = hRayV(spot, dir, h);
                            if (!r0 || !isPaintV(r0.object) || r0.distance < 0.2 || r0.distance > 0.42) {
                              skip = true;
                              break;
                            }
                            if (
                              !r1 ||
                              r1.distance < 0.2 ||
                              r1.distance > 0.42 ||
                              (!isPaintV(r1.object) && r1.object.material !== wmV)
                            ) {
                              skip = true; // 那面墙在这个角上没有伸出去的一截 / 挡着别的东西（柜子之类）
                              break;
                            }
                            const w = colV(r0.object),
                              u = isPaintV(r1.object) ? colV(r1.object) : '光墙';
                            if (want == null) want = w;
                            if (used == null || u !== want) used = u;
                          }
                          if (skip) {
                            rowsV.push(tag + ' 量不了（没有伸出去的一截 / 挡着别的东西）');
                            continue;
                          }
                          nTryV++;
                          rowsV.push(tag + ' ' + used + (used === want ? '' : '≠' + want));
                          if (used !== want) badV.push(tag + ' 刷成 ' + used + '、该是 ' + want);
                        }
                      }
                    }
                  }
                } finally {
                  await pickModeD('全高');
                  schemeRestore(snapV);
                  geoChanged();
                  for (let k = 0; k < 60 && geoDirty3D; k++) await wait(100);
                  three.cam.position.copy(C0v);
                  three.controls.target.copy(T0v);
                  three.controls.update();
                }
                T(
                  's29d-r4-junction-paint-face-color',
                  nAccV > 0 && nTryV >= 2 && badV.length === 0,
                  '深色复古：强调墙 ' +
                    nAccV +
                    ' 面 · 量到的接点 ' +
                    nTryV +
                    ' 处、颜色不对 ' +
                    badV.length +
                    ' 处' +
                    (badV.length ? '（' + badV.slice(0, 4).join('，') + '）' : '') +
                    ' · ' +
                    rowsV.slice(0, 10).join('；')
                );
              }
              /* ③ 材质预览的快路径（S28-51）照旧认得出「结构没变」：只换一间房的墙色，新旧两棵树逐节点对得上 → 'swap'（不整棵换）。
                 放在最后：快路径会把静态场景的材质换成新树里的，上面认好的墙材质就不是同一个对象了 ——
                 全高档、矮墙档（分开的那一份正画着）各试一次。两套漆的桶编号不带颜色，不然换个颜色 userData 就对不上（修的时候自己踩过） */
              const rmP = effRooms().find((r) => r.poly && r.wallColor);
              const kindP = [];
              if (rmP) {
                const c0 = rmP.wallColor;
                for (const md of ['全高', '矮墙']) {
                  await pickModeD(md);
                  rmP.wallColor = '#a03030';
                  kindP.push(staticPreviewSwap());
                  rmP.wallColor = c0;
                  kindP.push(staticPreviewSwap());
                }
                await pickModeD('全高');
              }
              T(
                's29d-r2-preview-swap-fast-path',
                !!rmP && kindP.length === 4 && kindP.every((k) => k === 'swap'),
                (rmP ? '只换「' + roomFallbackName(rmP) + '」的墙色' : '没有刷了墙色的房间') +
                  '：全高档预览 / 还原 → ' +
                  kindP.slice(0, 2).join(' / ') +
                  ' · 矮墙档 → ' +
                  kindP.slice(2).join(' / ')
              );
            } finally {
              await pickModeD('全高');
              DOC.rooms = keepRooms;
              geoChanged();
              for (let k = 0; k < 60 && geoDirty3D; k++) await wait(100);
              three.cam.position.copy(C0);
              three.controls.target.copy(T0);
              three.controls.update();
              state.items = keepItemsS;
              drawFurniture();
              await wait(200);
            }
          }

          /* r1b–r1d：自己画一间房（空白户型，画在 x = 200 开外：个人户型入口里空白户型的 3D 会带上内置户型的阳台玻璃栏杆，同 S28-46 那一节）。
             24 × 16ft，北墙是两段共线的实墙（东段 x 10–24、西段 x 0–10），刷了墙色、铺了地板 */
          {
            const homeR = PLAN_ID,
              keepR = state.items.slice();
            await viewD('2d');
            if (wallEdit.on) setWallEdit(false);
            createBlankPlan();
            const pidR = PLAN_ID;
            try {
              const O = 200,
                wdR = cmToWd(15),
                hw = wdR / S / 2;
              pushUserWall(O, 0, O + 24, 0, 'w', wdR);
              pushUserWall(O + 24, 0, O + 24, 16, 'w', wdR);
              pushUserWall(O + 24, 16, O + 10, 16, 'w', wdR);
              pushUserWall(O + 10, 16, O, 16, 'w', wdR);
              pushUserWall(O, 16, O, 0, 'w', wdR);
              if (!DOC.rooms) DOC.rooms = [];
              DOC.rooms.push({
                id: SCHEMA.Project.nextId(DOC, 'room'),
                label: '',
                pos: [O + 12, 8],
                poly: [
                  [O + hw, hw],
                  [O + 24 - hw, hw],
                  [O + 24 - hw, 16 - hw],
                  [O + hw, 16 - hw],
                ],
                src: 'user',
                wallColor: '#c03030',
                floor: { mat: 'oakSmoke' },
              });
              geoChanged();
              const kvR = CATALOG.find((c) => c.id === 'kivik3'),
                rugC = CATALOG.find((c) => c.kind === 'rug' && c.w >= 250),
                lampC = CATALOG.find((c) => c.id === 'cl-flush');
              const sofa = { uid: uidSeq++, ref: kvR.id, x: O + 12, y: 8, rot: 0 };
              state.items = [sofa];
              selOnly(null);
              drawFurniture();
              await viewD('doll');
              setCamMode('doll');
              for (let k = 0; k < 40 && (geoDirty3D || !three.furnMap || !three.furnMap.get(sofa.uid)); k++)
                await wait(100);
              await pickModeD('全高');

              /* r1c（R1-03）：占地底在铺了房间地板的房间里、压在地毯上的件都看得见。从正上方看这件、把它自己藏起来（只看地上那一块）：
                 选中 / 没选中两帧，它的占地（往里收 6px，避开框的底边与透视里往外扩的上沿）里差值 > 6 的像素（占地底是 16% 的蓝） */
              const footBoxD = (it, sp, pad) => {
                const e = curElev(),
                  gl = three.renderer.getContext(),
                  w = gl.drawingBufferWidth,
                  h = gl.drawingBufferHeight;
                three.cam.updateMatrixWorld(true);
                let x0 = 1e9,
                  y0 = 1e9,
                  x1 = -1e9,
                  y1 = -1e9;
                for (const q of obbCorners(it, sp)) {
                  const v = new THREE.Vector3(q[0], e + 0.03, q[1]).project(three.cam),
                    X = (v.x * 0.5 + 0.5) * w,
                    Y = (v.y * 0.5 + 0.5) * h;
                  x0 = Math.min(x0, X);
                  x1 = Math.max(x1, X);
                  y0 = Math.min(y0, Y);
                  y1 = Math.max(y1, Y);
                }
                return { x0: x0 + pad, y0: y0 + pad, x1: x1 - pad, y1: y1 - pad };
              };
              const diffInD = (A, B, b, thr) => {
                let n = 0,
                  tot = 0;
                if (A.w !== B.w || A.h !== B.h) return { n: -1, tot: 0 };
                for (let y = Math.max(0, Math.ceil(b.y0)); y <= Math.min(A.h - 1, Math.floor(b.y1)); y++)
                  for (let x = Math.max(0, Math.ceil(b.x0)); x <= Math.min(A.w - 1, Math.floor(b.x1)); x++) {
                    const i = (y * A.w + x) * 4;
                    tot++;
                    if (
                      Math.max(
                        Math.abs(A.px[i] - B.px[i]),
                        Math.abs(A.px[i + 1] - B.px[i + 1]),
                        Math.abs(A.px[i + 2] - B.px[i + 2])
                      ) > thr
                    )
                      n++;
                  }
                return { n, tot };
              };
              const footVisD = async (it) => {
                const sp = itemSpec(it),
                  hide = () => {
                    const g = three.furnMap.get(it.uid).g;
                    g.visible = false;
                    return g;
                  };
                three.controls.target.set(it.x, curElev(), it.y);
                three.cam.position.set(it.x, curElev() + 9, it.y + 0.6);
                three.controls.update();
                await wait(60);
                selOnly(it.uid);
                drawFurniture();
                hide();
                const S1 = grabD();
                selOnly(null);
                drawFurniture();
                hide();
                const S0 = grabD();
                hide().visible = true;
                return diffInD(S0, S1, footBoxD(it, sp, 6), 6);
              };
              const floorUnderD = (x, z) => {
                three.scene.updateMatrixWorld(true);
                const h = new THREE.Raycaster(
                  new THREE.Vector3(x, curElev() + CEIL_H + 3, z),
                  new THREE.Vector3(0, -1, 0)
                )
                  .intersectObjects([three.staticGroup], true)
                  .filter((q) => q.object.isMesh && shownD(q.object))[0];
                return !!(h && h.object.userData && h.object.userData.roomFloor != null);
              };
              const fvFloor = await footVisD(sofa),
                onFloorR = floorUnderD(sofa.x + 2, sofa.y);
              const rugIt = rugC ? { uid: uidSeq++, ref: rugC.id, x: sofa.x, y: sofa.y, rot: 0 } : null;
              let fvRug = { n: 0, tot: 0 };
              if (rugIt) {
                state.items = [rugIt, sofa];
                drawFurniture();
                sync3D();
                await wait(200);
                fvRug = await footVisD(sofa);
              }
              T(
                's29d-r1-footprint-visible',
                onFloorR && fvFloor.n > 0 && !!rugIt && fvRug.n > 0,
                '铺了地板（' +
                  onFloorR +
                  '）的房间里从正上方看 KIVIK 的占地：选中前后差值 > 6 的像素 ' +
                  fvFloor.n +
                  ' / ' +
                  fvFloor.tot +
                  ' · 压在 ' +
                  (rugC ? rugC.id : '地毯') +
                  '（厚 ' +
                  (rugC ? rugC.h : '—') +
                  'cm）上：' +
                  fvRug.n +
                  ' / ' +
                  fvRug.tot
              );

              /* r1d（R1-04）：选中一盏吸顶灯以后改层高：灯跟着上去，描边也要跟着（以前框的缓存键只有尺寸，留在旧层高上）。
                 一直选着它：现拍选中的一帧，再全不选拍一帧，差值像素要落在灯的投影框里 */
              const lampR = { uid: uidSeq++, ref: lampC.id, x: O + 5, y: 4, rot: 0 };
              state.items = [lampR];
              selOnly(lampR.uid);
              drawFurniture();
              sync3D();
              await wait(200);
              const lampSelD = async () => {
                const g = three.furnMap.get(lampR.uid).g;
                g.updateMatrixWorld(true);
                const bbL = new THREE.Box3().setFromObject(g),
                  c = bbL.getCenter(new THREE.Vector3());
                three.controls.target.copy(c);
                three.cam.position.set(c.x + 3, c.y + 7, c.z + 6);
                three.controls.update();
                await wait(60);
                const L1 = grabD();
                selOnly(null);
                drawFurniture();
                const L0 = grabD();
                const d = diffD(L0, L1, [bboxPxD(lampR.uid, 8)]);
                selOnly(lampR.uid);
                drawFurniture();
                return { d, y0: bbL.min.y - curElev(), y1: bbL.max.y - curElev() };
              };
              const lbA = await lampSelD(),
                chA = CEIL_H;
              setLevelCeilUI(320);
              for (let k = 0; k < 60 && geoDirty3D; k++) await wait(100);
              await wait(300);
              const lbB = await lampSelD(),
                chB = CEIL_H;
              const okL = (q) => q.d.n > 0 && q.d.nin / q.d.n >= 0.9;
              T(
                's29d-r1-light-outline-follows-ceiling',
                chB > chA + 1 && lbB.y0 > lbA.y1 && okL(lbA) && okL(lbB),
                '吸顶灯选着：层高 ' +
                  chA.toFixed(2) +
                  'ft 时灯在 ' +
                  lbA.y0.toFixed(2) +
                  '–' +
                  lbA.y1.toFixed(2) +
                  'ft，描边像素 ' +
                  lbA.d.n +
                  '（框里 ' +
                  lbA.d.nin +
                  '）· 改成 ' +
                  chB.toFixed(2) +
                  'ft 后灯在 ' +
                  lbB.y0.toFixed(2) +
                  '–' +
                  lbB.y1.toFixed(2) +
                  'ft，描边像素 ' +
                  lbB.d.n +
                  '（框里 ' +
                  lbB.d.nin +
                  '）'
              );

              /* r2c（复核第 2 轮 R2-03 = 真实点击 R2-02）：灯的描边框包住看得见的灯体。筒灯（dl-4）的灯杯 / 筒体（吸顶灯的灯罩以前也是）
                 有一大半在天花面以上（俯瞰不画天花，看得见），以前框只按目录高度区间（天花下 9cm）画，灯罩从框的上沿冒出去。
                 量的是画出来的框（描边 mesh 的包围盒，经过它这一帧的 matrixWorld）与这件所有 mesh 的包围盒 */
              const lampCov = [];
              for (const id of ['cl-flush', 'dl-4']) {
                if (!CATALOG.some((c) => c.id === id)) continue;
                const it = { uid: uidSeq++, ref: id, x: O + 6, y: 5, rot: 0 };
                state.items = [it];
                selOnly(it.uid);
                drawFurniture();
                sync3D();
                await wait(150);
                const g = three.furnMap.get(it.uid).g;
                g.updateMatrixWorld(true);
                const bbL = new THREE.Box3().setFromObject(g),
                  c = bbL.getCenter(new THREE.Vector3());
                three.controls.target.copy(c);
                three.cam.position.set(c.x + 3, c.y + 7, c.z + 6);
                three.controls.update();
                await wait(60);
                const L1 = grabD();
                const hi = three.selHi && three.selHi.children.find((m) => m.userData.uid === it.uid);
                let bbH = null;
                if (hi) {
                  hi.geometry.computeBoundingBox();
                  bbH = hi.geometry.boundingBox.clone().applyMatrix4(hi.matrixWorld);
                }
                selOnly(null);
                drawFurniture();
                const L0 = grabD();
                const d = diffD(L0, L1, [bboxPxD(it.uid, 10)]);
                lampCov.push({
                  id,
                  ok:
                    !!bbH &&
                    bbH.min.y <= bbL.min.y + 0.03 &&
                    bbH.max.y >= bbL.max.y - 0.03 &&
                    d.n > 0 &&
                    d.nin / d.n >= 0.9,
                  txt:
                    id +
                    '：灯体 ' +
                    (bbL.min.y - curElev()).toFixed(2) +
                    '–' +
                    (bbL.max.y - curElev()).toFixed(2) +
                    'ft · 框 ' +
                    (bbH
                      ? (bbH.min.y - curElev()).toFixed(2) + '–' + (bbH.max.y - curElev()).toFixed(2) + 'ft'
                      : '没有') +
                    ' · 描边像素 ' +
                    d.n +
                    '（框里 ' +
                    d.nin +
                    '）',
                });
              }
              T(
                's29d-r2-light-outline-covers-lamp',
                lampCov.length === 2 && lampCov.every((q) => q.ok),
                lampCov.map((q) => q.txt).join(' · ') || '目录里没有这两盏灯'
              );
              selOnly(null);
              state.items = [];
              drawFurniture();
              sync3D();
              await wait(100);

              /* r1b（R1-02）：自动剖切 + 刷了墙色的房间 + 两段共线的北墙：一段压低、一段全高时，漆跟着各自那一段走。
                 沿北墙内侧取点、不同高度，从房间里贴着墙皮往墙上打水平射线：第一个打到的是「墙」材质而不是漆 = 墙上该有漆却没有；
                 打到漆、后面却没有墙 = 漆悬在压低的墙上方。镜头从东北、西北各斜着看一次（两段轮流压低），先确认确实一段低一段高。
                 复核第 2 轮（R2-02）：接缝 x = 10 两边 ±0.05 / 0.15 / 0.25ft 也取样 —— 以前只在离接缝 2ft 以外取样，看不到接缝上的
                 光墙条（漆的单元边界粘着上一段多走 ~0.1ft；全高那段的墙头伸进压低那段半个墙厚，那一截没有漆） */
              const wmR = wallMatD();
              const paintSideD = () => {
                three.scene.updateMatrixWorld(true);
                const e = curElev(),
                  bad = [];
                let nP = 0;
                for (const x of [
                  O + 2,
                  O + 4,
                  O + 6,
                  O + 8,
                  O + 9.75,
                  O + 9.85,
                  O + 9.95,
                  O + 10.05,
                  O + 10.15,
                  O + 10.25,
                  O + 12,
                  O + 14,
                  O + 16,
                  O + 18,
                  O + 20,
                  O + 22,
                ])
                  for (let hh = 1.0; hh < CEIL_H - 0.3; hh += 0.75) {
                    const hs = new THREE.Raycaster(
                      new THREE.Vector3(x, e + hh, 16 - hw - 0.15),
                      new THREE.Vector3(0, 0, 1),
                      0,
                      1.2
                    )
                      .intersectObjects([three.staticGroup], true)
                      .filter(
                        (q) =>
                          q.object.isMesh &&
                          shownD(q.object) &&
                          (q.object.material === wmR ||
                            (q.object.material.userData && q.object.material.userData.roomPaint != null))
                      );
                    if (!hs.length) continue;
                    if (hs[0].object.material === wmR) {
                      bad.push((x - O).toFixed(2) + '@' + hh.toFixed(2) + ' 墙没漆');
                      continue;
                    }
                    nP++;
                    if (!hs.some((q) => q.object.material === wmR))
                      bad.push((x - O).toFixed(2) + '@' + hh.toFixed(2) + ' 漆悬空');
                  }
                return { bad, nP };
              };
              const topAtR = (x) => {
                three.scene.updateMatrixWorld(true);
                const w = hitsAtD({ x1: x, y1: 16, x2: x, y2: 16 }, 0).find((h) => h.object.material === wmR);
                return w ? w.point.y - curElev() : null;
              };
              const camR = async (tx, sx) => {
                three.controls.target.set(tx, curElev(), 8);
                three.cam.position.set(tx + sx * 0.819 * 30, curElev() + 30, 8 + 0.574 * 30);
                three.controls.update();
                await wait(60);
              };
              await camR(O + 14, 1);
              await pickModeD('自动剖切');
              const e1 = { a: topAtR(O + 17), b: topAtR(O + 5), p: paintSideD() };
              await camR(O + 8, -1);
              const e2 = { a: topAtR(O + 17), b: topAtR(O + 5), p: paintSideD() };
              await pickModeD('全高');
              const lowR = (y) => y != null && y <= CUTD + 0.01,
                fullR = (y) => y != null && y > CEIL_H - 0.3;
              T(
                's29d-r1-paint-follows-cut-unit',
                lowR(e1.a) &&
                  fullR(e1.b) &&
                  fullR(e2.a) &&
                  lowR(e2.b) &&
                  e1.p.nP > 0 &&
                  e2.p.nP > 0 &&
                  !e1.p.bad.length &&
                  !e2.p.bad.length,
                '东北看：东段墙顶 ' +
                  (e1.a == null ? '—' : e1.a.toFixed(2)) +
                  ' / 西段 ' +
                  (e1.b == null ? '—' : e1.b.toFixed(2)) +
                  'ft，打到漆 ' +
                  e1.p.nP +
                  ' 处、不对 ' +
                  e1.p.bad.length +
                  ' 处' +
                  (e1.p.bad.length ? '（' + e1.p.bad.slice(0, 3).join('，') + '）' : '') +
                  ' · 西北看：东段 ' +
                  (e2.a == null ? '—' : e2.a.toFixed(2)) +
                  ' / 西段 ' +
                  (e2.b == null ? '—' : e2.b.toFixed(2)) +
                  'ft，打到漆 ' +
                  e2.p.nP +
                  ' 处、不对 ' +
                  e2.p.bad.length +
                  ' 处' +
                  (e2.p.bad.length ? '（' + e2.p.bad.slice(0, 3).join('，') + '）' : '')
              );
            } finally {
              await pickModeD('全高');
              closeMenus();
              selOnly(null);
              setView('2d');
              await wait(200);
              if (wallEdit.on) setWallEdit(false);
              if (PLAN_ID === pidR) {
                deleteCurrentPlan();
                deleteCurrentPlan();
              }
              if (PLAN_ID !== homeR) switchPlan(homeR, true);
              state.items = keepR;
              drawFurniture();
              await wait(200);
            }
          }
          /* r3c（复核第 3 轮）：贴着墙的结构块和那段墙一起剖。空白户型里一段墙（x 200–212，z = 0），一块墙带骑在它南半边、往南伸 2.5ft
             （沿墙 10ft，个人户型里有这种：墙带 / 墙角的厚块）。镜头在北边、目标点在墙南 1ft：墙自己判「朝着镜头、在目标点前面」要剖，
             墙带的中心在目标点后面、自己判不剖 —— 以前墙压到 90 cm、骑在它墙身上的墙带整块立着，墙中线上那个面整面露出来（个人户型一面 6ft 宽的光墙）。
             现在一组一起剖：墙带也压到 90 cm */
          {
            const homeG = PLAN_ID,
              keepG = state.items.slice();
            setView('2d'); // 不等 3D 建完（viewD 在 2D 里会把 geoDirty3D 等满 4s：这一节只看自己建的那份户型）
            await wait(100);
            if (wallEdit.on) setWallEdit(false);
            createBlankPlan();
            const pidG = PLAN_ID;
            try {
              const O = 200,
                wdG = cmToWd(15),
                hw = wdG / S / 2;
              pushUserWall(O, 0, O + 12, 0, 'w', wdG);
              pushUserPoly([
                [O + 1, 0],
                [O + 11, 0],
                [O + 11, 2.5],
                [O + 1, 2.5],
              ]);
              geoChanged();
              state.items = [];
              selOnly(null);
              drawFurniture();
              await viewD('doll');
              setCamMode('doll');
              for (let k = 0; k < 40 && geoDirty3D; k++) await wait(100);
              await pickModeD('全高');
              const topAt = (x, z) => {
                three.scene.updateMatrixWorld(true);
                const e = curElev(),
                  h = new THREE.Raycaster(new THREE.Vector3(x, e + CEIL_H + 3, z), new THREE.Vector3(0, -1, 0))
                    .intersectObjects([three.staticGroup], true)
                    .filter((q) => q.object.isMesh && shownD(q.object))[0];
                return h ? h.point.y - e : null;
              };
              const wallF = topAt(O + 6, -hw / 2),
                bandF = topAt(O + 6, 1.8);
              three.controls.target.set(O + 6, 0, 1.0);
              three.cam.position.set(O + 6, 20, 1.0 - 15);
              three.controls.update();
              await pickModeD('自动剖切');
              await wait(60);
              const wallA = topAt(O + 6, -hw / 2),
                bandA = topAt(O + 6, 1.8);
              const f2 = (v) => (v == null ? '—' : v.toFixed(2));
              T(
                's29d-r3-band-cut-with-wall',
                wallF != null &&
                  bandF != null &&
                  wallF > CEIL_H - 0.3 &&
                  bandF > CEIL_H - 0.3 &&
                  wallA != null &&
                  wallA <= CUTD + 0.01 &&
                  bandA != null &&
                  bandA <= CUTD + 0.01,
                '全高：墙顶 ' +
                  f2(wallF) +
                  ' / 墙带顶 ' +
                  f2(bandF) +
                  'ft · 自动剖切（墙自己判要剖、墙带自己判不剖）：墙顶 ' +
                  f2(wallA) +
                  ' / 墙带顶 ' +
                  f2(bandA) +
                  'ft（90 cm = ' +
                  CUTD.toFixed(3) +
                  '）'
              );
            } finally {
              await pickModeD('全高');
              setView('2d');
              await wait(200);
              if (wallEdit.on) setWallEdit(false);
              if (PLAN_ID === pidG) {
                deleteCurrentPlan();
                deleteCurrentPlan();
              }
              if (PLAN_ID !== homeG) switchPlan(homeG, true);
              state.items = keepG;
              drawFurniture();
              await wait(200);
            }
          }
          /* ===== S29d 复核第 4 轮（R4-01 · R4-02 · ADV-02 · QA R4-02）：r4c 在上面（每间房刷了墙色的那一节里），r3b 改了取景（同一节）===== */
          /* r4a（R4-01）：四角有柱的房间，柱子不能把四面墙连成一组。空白户型（画在 x = 200 开外，同 r1b）：20 × 14ft、墙厚 20cm，
             四个角各一根 1.6ft 的方柱，x = 10 一道 12cm 的内墙。镜头在南边、目标点在房间中心，自动剖切：
             南墙（朝着镜头、在目标点前面）和南边两根柱压到 90 cm；北墙（在目标点后面）、东西墙（侧对镜头）、内墙、北边两根柱仍是全高。
             以前（复核第 3 轮）柱和墙用并查集传递地并成一组：南墙要剖，经四根柱把整圈墙都带着压到 90 cm（北 / 东 / 西墙 2.95ft）。
             墙顶是量的：中线上（柱子量它伸出墙外的那一角）竖直往下打，第一个看得见的命中 */
          {
            const homeQ = PLAN_ID,
              keepQ = state.items.slice();
            setView('2d');
            await wait(100);
            if (wallEdit.on) setWallEdit(false);
            createBlankPlan();
            const pidQ = PLAN_ID;
            try {
              const O = 200,
                wdQ = cmToWd(20);
              pushUserWall(O, 0, O + 20, 0, 'w', wdQ);
              pushUserWall(O + 20, 0, O + 20, 14, 'w', wdQ);
              pushUserWall(O + 20, 14, O, 14, 'w', wdQ);
              pushUserWall(O, 14, O, 0, 'w', wdQ);
              pushUserWall(O + 10, 0, O + 10, 14, 'w', cmToWd(12));
              for (const [cx, cz] of [
                [O, 0],
                [O + 20, 0],
                [O + 20, 14],
                [O, 14],
              ])
                pushUserPoly([
                  [cx - 0.8, cz - 0.8],
                  [cx + 0.8, cz - 0.8],
                  [cx + 0.8, cz + 0.8],
                  [cx - 0.8, cz + 0.8],
                ]);
              geoChanged();
              state.items = [];
              selOnly(null);
              drawFurniture();
              await viewD('doll');
              setCamMode('doll');
              for (let k = 0; k < 40 && geoDirty3D; k++) await wait(100);
              const topQ = (p) => {
                three.scene.updateMatrixWorld(true);
                const e = curElev(),
                  h = new THREE.Raycaster(new THREE.Vector3(p[0], e + CEIL_H + 3, p[1]), new THREE.Vector3(0, -1, 0))
                    .intersectObjects([three.staticGroup], true)
                    .filter((q) => q.object.isMesh && shownD(q.object))[0];
                return h ? h.point.y - e : null;
              };
              const ptsQ = {
                北墙: [O + 5, 0],
                东墙: [O + 20, 7],
                西墙: [O, 7],
                内墙: [O + 10, 4],
                西北柱: [O - 0.6, -0.6],
                东北柱: [O + 20.6, -0.6],
                南墙: [O + 5, 14],
                西南柱: [O - 0.6, 14.6],
                东南柱: [O + 20.6, 14.6],
              };
              await pickModeD('全高');
              const fullQ = {},
                autoQ = {};
              for (const k in ptsQ) fullQ[k] = topQ(ptsQ[k]);
              three.controls.target.set(O + 10, 0, 7);
              three.cam.position.set(O + 10, 22, 27);
              three.controls.update();
              await pickModeD('自动剖切');
              for (const k in ptsQ) autoQ[k] = topQ(ptsQ[k]);
              const hiQ = (v) => v != null && v > CEIL_H - 0.3,
                loQ = (v) => v != null && v <= CUTD + 0.01;
              const keepHiQ = ['北墙', '东墙', '西墙', '内墙', '西北柱', '东北柱'],
                goLoQ = ['南墙', '西南柱', '东南柱'];
              const f2 = (v) => (v == null ? '—' : v.toFixed(2));
              T(
                's29d-r4-corner-columns-far-walls-full',
                Object.values(fullQ).every(hiQ) &&
                  keepHiQ.every((k) => hiQ(autoQ[k])) &&
                  goLoQ.every((k) => loQ(autoQ[k])),
                '全高档 ' +
                  (Object.values(fullQ).every(hiQ)
                    ? '都是全高'
                    : Object.keys(ptsQ)
                        .map((k) => k + f2(fullQ[k]))
                        .join(' ')) +
                  ' · 从南边看自动剖切：' +
                  Object.keys(ptsQ)
                    .map((k) => k + ' ' + f2(autoQ[k]))
                    .join(' / ') +
                  'ft（90 cm = ' +
                  CUTD.toFixed(3) +
                  '；北 / 东 / 西墙、内墙、北边两根柱该是全高，南墙与南边两根柱该压低）'
              );
            } finally {
              await pickModeD('全高');
              setView('2d');
              await wait(200);
              if (wallEdit.on) setWallEdit(false);
              if (PLAN_ID === pidQ) {
                deleteCurrentPlan();
                deleteCurrentPlan();
              }
              if (PLAN_ID !== homeQ) switchPlan(homeQ, true);
              state.items = keepQ;
              drawFurniture();
              await wait(200);
            }
          }
          /* r4b（R4-01）：12 × 12 柱网（每个格子 12ft；312 段 20cm 的墙，13 × 13 根 1.6ft 方柱压在每个交点上）。
             「跟着谁剖」（cutGlue 记在 u.grp）不能连成一大片：组数 > 1，最大的一组 ≤ 5（一根柱 + 它压着的四段墙）。
             以前并查集传递：1 组、481 个单元全在里面（任何一段要剖 = 整张柱网压到 90 cm）。
             顺带守住「先比包围盒、只对挨得着的裁多边形」：clipPolyConvex 调用次数 ≤ 柱数 × 8（以前每对都裁：169 × 312 = 52,728 次，建一次树约 10ms） */
          {
            const homeN = PLAN_ID;
            setView('2d');
            await wait(100);
            if (wallEdit.on) setWallEdit(false);
            createBlankPlan();
            const pidN = PLAN_ID;
            try {
              const nN = 12,
                cellN = 12,
                wdN = cmToWd(20);
              for (let i = 0; i <= nN; i++)
                for (let j = 0; j < nN; j++) {
                  pushUserWall(i * cellN, j * cellN, i * cellN, (j + 1) * cellN, 'w', wdN);
                  pushUserWall(j * cellN, i * cellN, (j + 1) * cellN, i * cellN, 'w', wdN);
                }
              for (let i = 0; i <= nN; i++)
                for (let j = 0; j <= nN; j++) {
                  const cx = i * cellN,
                    cz = j * cellN;
                  pushUserPoly([
                    [cx - 0.8, cz - 0.8],
                    [cx + 0.8, cz - 0.8],
                    [cx + 0.8, cz + 0.8],
                    [cx - 0.8, cz + 0.8],
                  ]);
                }
              geoChanged();
              const cp0 = clipPolyConvex;
              let nClipN = 0;
              clipPolyConvex = function () {
                nClipN++;
                return cp0.apply(this, arguments);
              };
              const UN = new Map();
              try {
                cutUnitsAdd(UN, '');
              } finally {
                clipPolyConvex = cp0;
              }
              const unitsN = [...UN.values()],
                nBlkN = unitsN.filter((u) => u.pts).length,
                nWallN = unitsN.length - nBlkN;
              const gsN = new Set();
              for (const u of unitsN) if (u.grp) gsN.add(u.grp);
              const bigN = Math.max(0, ...[...gsN].map((g) => g.length));
              T(
                's29d-r4-grid-glue-groups',
                nWallN === 312 && nBlkN === 169 && gsN.size > 1 && bigN <= 5 && nClipN <= nBlkN * 8,
                '柱网 ' +
                  nWallN +
                  ' 段墙 + ' +
                  nBlkN +
                  ' 根柱 · 组数 ' +
                  gsN.size +
                  '、最大的一组 ' +
                  bigN +
                  ' 个单元 · clipPolyConvex ' +
                  nClipN +
                  ' 次'
              );
            } finally {
              setView('2d');
              await wait(100);
              if (wallEdit.on) setWallEdit(false);
              if (PLAN_ID === pidN) {
                deleteCurrentPlan();
                deleteCurrentPlan();
              }
              if (PLAN_ID !== homeN) switchPlan(homeN, true);
              drawFurniture();
              await wait(100);
            }
          }
          /* r4d（QA S29d-R4-02）：「文件 ▾」里导出图片那一项按当前视图写对 —— 2D「导出平面图图片（PNG）」、3D「导出当前 3D 画面（PNG）」（S28f-2 改的措辞），
             3D 里点它下载的就是 3D渲染.png。以前 3D 里照样写「导出平面图图片（PNG）」（起点就这样） */
          {
            const labelN = () => {
              closeMenus();
              document.querySelector('#btnMore').click();
              const b = document.querySelector('#btnExport'),
                r = b ? b.getBoundingClientRect() : null;
              const out = { t: b ? b.textContent.trim() : '', vis: !!(r && r.width > 0 && r.height > 0) };
              return out;
            };
            setView('2d');
            await wait(60);
            const l2 = labelN();
            closeMenus();
            setView('doll');
            await wait(60);
            const l3 = labelN();
            let dl = null;
            const ac0 = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
              dl = this.download || '';
            };
            try {
              document.querySelector('#btnExport').click();
            } finally {
              HTMLAnchorElement.prototype.click = ac0;
            }
            closeMenus();
            setView('2d');
            await wait(60);
            T(
              's29d-r4-export-label-by-view',
              l2.vis &&
                l3.vis &&
                l2.t === '导出平面图图片（PNG）' &&
                l3.t === '导出当前 3D 画面（PNG）' /* S28f-2 · S28-10：3D 里写明导出的是「当前画面」 */ &&
                dl === '3D渲染.png',
              '2D：「' + l2.t + '」· 3D：「' + l3.t + '」· 3D 里点它下载 ' + (dl == null ? '（没下载）' : dl)
            );
          }
        } catch (e) {
          T('s29d-r1-section', false, 'EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
        }
      }

      await viewD('2d');
      state.items = keepD;
      selected = selKeepD;
      drawFurniture();
    } catch (e) {
      T('s29d-section', false, 'EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
      try {
        closeMenus();
        setView('2d');
      } catch (_e) {
        /* 收尾失败不影响结果 */
      }
    }

    /* 住户场景：带车库的房子第一次进室内，要站在摆了家具的起居那间、面对家具（以前 = 离墙最远处 = 车库正中，对着车库门） */
    try {
      const keepDoc = DOC,
        keepItems = state.items;
      const box = (x1, y1, x2, y2) => [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
      ];
      const seg = (n, x1, y1, x2, y2) => ({
        id: 'w' + n,
        kind: 'wall',
        geom: { t: 'seg', x1, y1, x2, y2 },
        thick: 0.4,
        src: 'user',
      });
      for (const [garage, living] of [
        ['2-car garage', 'Living'],
        ['车库', '客厅'],
      ]) {
        const d = SCHEMA.Project.blankDoc('home view');
        d.imported = true;
        d.plan = {};
        d.walls = [
          seg('01', 0, 0, 42, 0),
          seg('02', 42, 0, 42, 26),
          seg('03', 42, 26, 0, 26),
          seg('04', 0, 26, 0, 0),
          seg('05', 26, 0, 26, 26),
          seg('06', 26, 15, 42, 15),
        ];
        d.rooms = [
          { id: 'r01', label: garage, pos: [13, 13], poly: box(0.2, 0.2, 25.8, 25.8), src: 'user' },
          { id: 'r02', label: living, pos: [34, 8], poly: box(26.2, 0.2, 41.8, 14.8), src: 'user' },
          { id: 'r03', label: 'Bedroom', pos: [34, 20], poly: box(26.2, 15.2, 41.8, 25.8), src: 'user' },
        ];
        DOC = d;
        state.items = [];
        geoChanged();
        const empty = fpHomePos();
        T(
          'scene-fp-home-empty-not-garage-' + living,
          !!empty && empty[0] > 26 && fpHomeView() === null,
          '没摆家具：站在 ' + JSON.stringify(empty)
        );
        state.items = [
          { uid: 9001, ref: 'kivik3', x: 34, y: 2, rot: 0 },
          { uid: 9002, ref: 'listerby_ct', x: 34, y: 6, rot: 0 },
        ];
        const v = fpHomeView();
        const to = v && [34 - v.x, 2 - v.z],
          cos = v ? (to[0] * v.dir.x + to[1] * v.dir.z) / Math.hypot(...to) : -1;
        T(
          'scene-fp-home-faces-sofa-' + living,
          !!v && v.x > 26 && v.z < 15 && cos > Math.cos(0.6),
          v
            ? '站在 (' +
                v.x.toFixed(1) +
                ', ' +
                v.z.toFixed(1) +
                ')，沙发偏离视线 ' +
                ((Math.acos(cos) * 180) / Math.PI).toFixed(0) +
                '°'
            : '没给出站位'
        );
      }
      /* 台面贴着内墙、两侧都是室内：要背对那面墙（以前按户型中心猜，这一段会整个翻进隔壁）；点「换到另一侧」听用户的 */
      {
        const d = DOC;
        d.runs = [
          {
            id: 'k01',
            path: [
              [30, 15.2],
              [38, 15.2],
            ],
            depth: 2,
            topH: 3,
            src: 'user',
          },
          {
            id: 'k02',
            path: [
              [30, 14.8],
              [38, 14.8],
            ],
            depth: 2,
            topH: 3,
            src: 'user',
          },
        ];
        geoChanged();
        const n = d.runs.map((r) => runPointAt(r, 4).n[1]);
        wallEdit.sel = { kind: 'run', id: 'k01' };
        document.querySelector('#runFlip').click();
        const flipped = runPointAt(d.runs[0], 4).n[1],
          side = d.runs[0].side;
        document.querySelector('#runFlip').click();
        const back = runPointAt(d.runs[0], 4).n[1];
        wallEdit.sel = null;
        T(
          'scene-run-faces-away-from-wall',
          n[0] > 0.9 && n[1] < -0.9 && flipped < -0.9 && back > 0.9 && SCHEMA.Project.validate(d).length === 0,
          '墙下侧那段朝 ' +
            n[0] +
            '（要 1）· 墙上侧那段朝 ' +
            n[1] +
            '（要 -1）· 换到另一侧 ' +
            flipped +
            '（side=' +
            side +
            '）· 再换回 ' +
            back
        );
      }
      /* 同一面墙上挨着的三扇窗、一样的帘 = 一副；远处那扇、款式不同的、点了「单独挂」的各自一副（以前每扇一副，三联窗被切碎） */
      {
        const win = (n, x1, x2, style, rev) => ({
          id: 'n' + n,
          geom: { t: 'seg', x1: rev ? x2 : x1, y1: 0, x2: rev ? x1 : x2, y2: 0 },
          pos: 0.5,
          width: x2 - x1,
          sill: 2,
          head: 7,
          style: 'fixed',
          frame: '#17181b',
          glass: 0.2,
          src: 'user',
          curtain: { style, color: '#c9b79c' },
        });
        DOC.windows = [
          win('01', 28, 30, 'drape'),
          win('02', 30.5, 32.5, 'drape', true),
          win('03', 33, 35, 'drape'),
          win('04', 39, 41, 'drape'),
          win('05', 35.4, 37, 'roller'),
        ];
        geoChanged();
        const spans = () =>
          DOC.windows
            .map((w) => curtainSpan(winSegOf(w), w))
            .filter(Boolean)
            .map((q) => Math.abs(q.s.x2 - q.s.x1).toFixed(1) + '×' + q.n);
        const joined = spans().join();
        wallEdit.sel = { kind: 'w', id: 'n02' };
        document.querySelector('#wWinCurtainSolo').click();
        const apart = spans().join();
        document.querySelector('#wWinCurtainSolo').click();
        const again = spans().join();
        wallEdit.sel = null;
        T(
          'scene-curtain-shared',
          joined === '7.0×3,2.0×1,1.6×1' && apart === '2.0×1,2.0×1,2.0×1,2.0×1,1.6×1' && again === joined,
          '自动 ' + joined + ' · 中间那扇单独挂 ' + apart + ' · 再并回 ' + again
        );
      }
      DOC = keepDoc;
      state.items = keepItems;
      geoChanged();
    } catch (e) {
      T('scene-fp-home', false, 'EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
    }

    /* 门在 3D 里关着：门扇落在门洞平面里；整层一起改、一步撤销。门洞底下那条地面跟着房间铺，不再露出缺省深色地板 */
    try {
      const e = DOC.doors.find((x) => x.kind === 'swing' && x.geom.t === 'seg'),
        q = effDoors().find((x) => x._id === e.id),
        g = doorGeom(q),
        mid = [(q.x1 + q.x2) / 2, (q.y1 + q.y2) / 2];
      const hits = (x, y, z, dx, dy, dz, far) => {
        three.scene.updateMatrixWorld(true);
        return new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz), 0, far)
          .intersectObject(three.staticGroup, true)
          .filter((h) => !h.object.material.transparent);
      };
      const leafIn = () => hits(mid[0] + g.n[0], 4, mid[1] + g.n[1], -g.n[0], 0, -g.n[1], 2).length > 0;
      buildStatic3D();
      await wait(60);
      const open = leafIn();
      wallEdit.on = true;
      wallEdit.sel = { kind: 'door', id: e.id };
      document.querySelector('#dShutSeg button[data-v="1"]').click();
      const u0 = undoRing.length;
      document.querySelector('#dShutAll').click();
      const all = DOC.doors.filter((x) => ['swing', 'double'].includes(x.kind)).every((x) => x.shut),
        steps = undoRing.length - u0;
      const room = effRooms().find(
        (r) =>
          r.poly &&
          r.poly.length >= 3 &&
          [1, -1].some((k) => ptInPoly([mid[0] + g.n[0] * k * 0.8, mid[1] + g.n[1] * k * 0.8], r.poly))
      );
      const keepF = room && room.floor;
      if (room) room.floor = { mat: 'tileWhite60' };
      buildStatic3D();
      await wait(60);
      const shut = leafIn(),
        fl = hits(mid[0], 0.3, mid[1], 0, -1, 0, 0.5)[0],
        flOk = !room || (fl && fl.object.material.map === floorMaterial('tileWhite60').map);
      if (room) {
        if (keepF) room.floor = keepF;
        else delete room.floor;
      }
      undoStep();
      undoStep();
      wallEdit.sel = null;
      wallEdit.on = false;
      buildStatic3D();
      await wait(60);
      T(
        'scene-door-shut-and-threshold',
        !open && shut && all && steps === 1 && flOk && !DOC.doors.some((x) => x.shut),
        '门洞正中：开着时有门扇=' +
          open +
          ' · 关着=' +
          shut +
          ' · 整层=' +
          all +
          '（' +
          steps +
          ' 步）· 门洞地面跟房间=' +
          flOk +
          (room ? '' : '（没有带轮廓的房间，不判）') +
          ' · 撤销干净'
      );
    } catch (e) {
      T('scene-door-shut-and-threshold', false, 'EXC ' + e.message + (e.stack || '').split('\n')[1]);
    }

    /* 窗台下 / 窗头上的墙和两边一样厚（三联窗中间那扇也是）：以前固定 0.32ft，墙厚一点就凹一条台阶；软影也按同一个厚度贴，不会埋进墙里 */
    try {
      const keepDoc = DOC,
        keepItems = state.items,
        keepPlan = three.camMode;
      const seg = (id, kind, x1, y1, x2, y2) => ({
        id,
        kind,
        geom: { t: 'seg', x1, y1, x2, y2 },
        thick: 0.8,
        src: 'user',
      });
      const win = (id, x1, x2) => ({
        id,
        geom: { t: 'seg', x1, y1: 0, x2, y2: 0 },
        pos: 0.5,
        width: x2 - x1,
        sill: 2.5,
        head: 6.5,
        style: 'fixed',
        frame: '#17181b',
        glass: 0.2,
        src: 'user',
      });
      const d = SCHEMA.Project.blankDoc('thick wall');
      d.imported = true;
      d.plan = {};
      d.walls = [
        seg('w01', 'wall', 0, 0, 4, 0),
        seg('w02', 'wall', 13, 0, 18, 0),
        seg('w03', 'wall', 18, 0, 18, 12),
        seg('w04', 'wall', 18, 12, 0, 12),
        seg('w05', 'wall', 0, 12, 0, 0),
      ];
      d.windows = [win('n01', 4, 7), win('n02', 7, 10), win('n03', 10, 13)];
      DOC = d;
      state.items = [];
      geoChanged();
      const th = d.windows.map((w) => +winWallTh(winSegOf(w)).toFixed(2));
      buildStatic3D();
      await wait(60);
      three.scene.updateMatrixWorld(true);
      const face = (x, y) => {
        const h = new THREE.Raycaster(new THREE.Vector3(x, y, 6), new THREE.Vector3(0, 0, -1))
          .intersectObject(three.staticGroup, true)
          .find((q) => !q.object.material.transparent);
        return h ? +h.point.z.toFixed(2) : null;
      };
      const z = [face(2, 8), face(8.5, 8), face(8.5, 1)];
      DOC = keepDoc;
      state.items = keepItems;
      geoChanged();
      buildStatic3D();
      await wait(60);
      T(
        'scene-window-wall-flush',
        th.join() === '0.8,0.8,0.8' && Math.abs(z[0] - 0.4) < 0.02 && z.every((q) => Math.abs(q - z[0]) < 0.02),
        '窗那截墙厚 ' + th + 'ft · 墙面位置：实墙 / 窗头上 / 窗台下 ' + z + ' · ' + keepPlan
      );
    } catch (e) {
      T('scene-window-wall-flush', false, 'EXC ' + e.message);
    }

    /* 门高 8' + 玻璃门：门洞上沿跟着抬、门扇中间是玻璃（只碰得到透明材质）；去掉以后回到原样 */
    try {
      const e = DOC.doors.find((x) => x.kind === 'swing' && x.geom.t === 'seg' && !x.dark) || DOC.doors[0],
        keep = JSON.stringify(e),
        keepCeil = CEIL_H;
      CEIL_H = 9.5;
      const s0 = effDoors().find((q) => q._id === e.id),
        g = doorGeom(s0),
        w = [(g.T[0] - g.H[0]) / g.L, (g.T[1] - g.H[1]) / g.L],
        c45 = Math.SQRT1_2,
        dir = [(w[0] + g.n[0]) * c45, (w[1] + g.n[1]) * c45],
        len = g.L - 0.08,
        mid = [g.H[0] + (dir[0] * len) / 2, g.H[1] + (dir[1] * len) / 2],
        pn = [dir[1], -dir[0]];
      const probe = (y) => {
        three.scene.updateMatrixWorld(true);
        const h = new THREE.Raycaster(
          new THREE.Vector3(mid[0] + pn[0] * 0.5, y, mid[1] + pn[1] * 0.5),
          new THREE.Vector3(-pn[0], 0, -pn[1]),
          0,
          1
        ).intersectObject(three.staticGroup, true);
        return h.length ? (h.every((x) => x.object.material.transparent) ? 'glass' : 'solid') : 'none';
      };
      buildStatic3D();
      await wait(80);
      const a0 = [probe(4), probe(7.4)];
      e.h = 8;
      e.panel = 'glass';
      buildStatic3D();
      await wait(80);
      const a1 = [probe(4), probe(7.85), probe(0.2)];
      const head = openHeadOf(Object.assign({}, s0, { _id: null }));
      for (const k of Object.keys(e)) delete e[k];
      Object.assign(e, JSON.parse(keep));
      CEIL_H = keepCeil;
      buildStatic3D();
      await wait(80);
      T(
        'scene-door-height-and-glass',
        a0.join() === 'solid,none' && a1.join() === 'glass,solid,solid' && Math.abs(head - 8.1) < 1e-6,
        '缺省门（4ft / 7.4ft 高处）' + a0 + ' · 8ft 玻璃门（4 / 7.85 / 0.2ft）' + a1 + ' · 洞口上沿 ' + head
      );
    } catch (e) {
      T('scene-door-height-and-glass', false, 'EXC ' + e.message);
    }

    /* 刷墙：直墙 / 斜 0.5° / 1° / 3°、窗与墙不同厚、三联窗、门头。从房间里朝每面墙打射线，先碰到的必须是漆（墙砖 / 墙裙 / 踢脚线同一条路）。
       以前窗比墙薄：窗台下和窗头上的漆埋在墙里；墙再斜一两度，整面墙都刷不上 */
    try {
      const keepDoc = DOC,
        keepItems = state.items,
        keepCeil = CEIL_H,
        bad = [];
      let n = 0;
      state.items = [];
      const plan = (deg, th, wth, bend) => {
        const d = SCHEMA.Project.blankDoc('tilt');
        d.imported = true;
        d.plan = {};
        const k = Math.tan((deg * Math.PI) / 180),
          A = [0, 0],
          B = [18, 18 * k],
          C = [18 + 13 * k, 13],
          D = [0, 13];
        const at = (p, q, s) => {
          const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
          return [p[0] + ((q[0] - p[0]) * s) / L, p[1] + ((q[1] - p[1]) * s) / L];
        };
        let id = 10;
        const g = (p, q) => ({ t: 'seg', x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
        const wall = (p, q, kind) =>
          d.walls.push({ id: 'w' + ++id, kind: kind || 'wall', geom: g(p, q), thick: th, src: 'user' });
        const win = (p, q) =>
          d.windows.push(
            Object.assign(
              { id: 'n' + ++id, geom: g(p, q), pos: 0.5, width: 3, sill: 2.5, head: 6.5, style: 'fixed' },
              { frame: '#17181b', glass: 0.2, src: 'user' },
              wth ? { thick: wth } : {}
            )
          );
        d.walls = [];
        d.windows = [];
        d.doors = [];
        const a = (s) => at(A, B, s),
          b = (s) => at(B, C, s),
          m = a(14.5);
        m[1] += bend; // 描图时多点的一下：这道墙在中间折了一点点
        wall(A, a(3));
        win(a(3), a(6));
        win(a(6), a(9));
        win(a(9), a(12));
        wall(a(12), m);
        wall(m, B);
        wall(B, b(4));
        win(b(4), b(7));
        wall(b(7), C);
        wall(C, [8, 13]);
        wall([8, 13], [5, 13], 'door');
        wall([5, 13], D);
        wall(D, A);
        return d;
      };
      const FIN = {
        roomPaint: [{ wallColor: '#4f604f' }, [0.6, 1.6, 3.5, 5.5, 7.2, 7.7]],
        roomTile: [{ tile: { mat: WALL_TILES[0].id, h: 'full' } }, [0.6, 3.5, 7.2]],
        roomWains: [{ wains: { st: WAINS_STYLES_UI[0][0], c: '#efe9df', h: 90 } }, [0.6, 1.6]],
        roomBase: [{ base: { st: 'flat', c: '#f4f2ee', h: 10 } }, [0.15]],
      };
      const cases = [
        [0, 0.8, 0, 0, 'roomPaint'],
        [0.5, 0.5, 0, 0, 'roomPaint'],
        [1, 0.5, 0, 0, 'roomPaint'],
        [1, 0.8, 0.3, 0.12, 'roomPaint'],
        [3, 0.5, 0, 0, 'roomPaint'],
        [3, 0.4, 0.25, -0.12, 'roomPaint'],
        [1, 0.5, 0, 0, 'roomTile'],
        [1, 0.5, 0, 0, 'roomWains'],
        [1, 0.5, 0, 0, 'roomBase'],
      ];
      for (const [deg, th, wth, bend, key] of cases) {
        DOC = plan(deg, th, wth, bend);
        DOC.rooms = [];
        geoChanged();
        const q = roomRegionsAll()[0];
        DOC.rooms = [Object.assign({ id: 'r01', label: 'R', pos: q.label, poly: q.poly, src: 'user' }, FIN[key][0])];
        geoChanged();
        buildStatic3D();
        three.scene.updateMatrixWorld(true);
        const c = [9, 6.5],
          miss = [];
        for (const s of effWalls()) {
          const f = segFrame(s),
            sg = (c[0] - s.x1) * f.nx + (c[1] - s.y1) * f.ny > 0 ? 1 : -1;
          for (let t = 0.9; t < f.L - 0.85; t += 0.6)
            for (const y of FIN[key][1]) {
              if (s.t === 'g' && y > 2.2 && y < 6.9) continue;
              if (s.t === 'd' && y < 7) continue;
              const h = new THREE.Raycaster(
                new THREE.Vector3(s.x1 + f.ux * t + f.nx * sg * 1.6, y, s.y1 + f.uy * t + f.ny * sg * 1.6),
                new THREE.Vector3(-f.nx * sg, 0, -f.ny * sg),
                0,
                2
              )
                .intersectObject(three.staticGroup, true)
                .find((z) => {
                  for (let o = z.object; o; o = o.parent) if (!o.visible) return false;
                  return !z.object.material.transparent && !z.object.userData.winSill;
                });
              n++;
              if (!h || !(h.object.material.userData || {})[key]) miss.push(s.t);
            }
        }
        if (miss.length)
          bad.push(
            key + ' ' + deg + '° 墙' + th + '/窗' + wth + ' 漏 ' + miss.length + '（' + [...new Set(miss)] + '）'
          );
      }
      DOC = keepDoc;
      state.items = keepItems;
      CEIL_H = keepCeil;
      geoChanged();
      buildStatic3D();
      await wait(60);
      T(
        'scene-paint-reaches-every-wall',
        !bad.length && n > 600,
        n + ' 条射线 · ' + (bad.join('；') || '全部先碰到漆 / 砖 / 墙裙 / 踢脚线')
      );
    } catch (e) {
      T('scene-paint-reaches-every-wall', false, 'EXC ' + e.message + (e.stack || '').split('\n')[1]);
    }

    /* 不锈钢反射不许是天蓝 / 草绿：同一张环境贴图照一个钢球，看渲染出来的饱和度 */
    try {
      const keepMode = three.camMode,
        keepNight = three.night,
        sat = [];
      for (const mode of ['orbit', 'fp']) {
        setCamMode(mode);
        await wait(80);
        const sc = new THREE.Scene(),
          rt = new THREE.WebGLRenderTarget(48, 48),
          cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50),
          ball = new THREE.Mesh(
            new THREE.SphereGeometry(1, 24, 16),
            new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.28, metalness: 0.95 })
          );
        sc.environment = three.scene.environment;
        sc.add(ball);
        let worst = 0;
        for (const p of [
          [0, 5, 0.01],
          [0, 2, 5],
          [5, 1, 0],
        ]) {
          cam.position.set(...p);
          cam.lookAt(0, 0, 0);
          three.renderer.setRenderTarget(rt);
          three.renderer.render(sc, cam);
          const px = new Uint8Array(48 * 48 * 4);
          three.renderer.readRenderTargetPixels(rt, 0, 0, 48, 48, px);
          three.renderer.setRenderTarget(null);
          for (let y = 14; y < 34; y++)
            for (let x = 14; x < 34; x++) {
              const i = (y * 48 + x) * 4,
                hi = Math.max(px[i], px[i + 1], px[i + 2]),
                lo = Math.min(px[i], px[i + 1], px[i + 2]);
              if (hi > 20) worst = Math.max(worst, (hi - lo) / hi);
            }
        }
        rt.dispose();
        ball.geometry.dispose();
        ball.material.dispose();
        sat.push(+worst.toFixed(2));
      }
      setCamMode(keepMode);
      T(
        'scene-steel-reflects-neutral',
        sat.every((v) => v < 0.3) && three.night === keepNight,
        '钢球最高饱和度 俯瞰 / 室内 = ' + sat
      );
    } catch (e) {
      T('scene-steel-reflects-neutral', false, 'EXC ' + e.message);
    }

    /* ===== 左右镜像（item.flip）：镜像烘在几何里 —— 没有负缩放、面朝外、贴图不反 ===== */
    try {
      const stat = (it) => {
        const sp = itemSpec(it),
          g = furn3D(it, sp);
        g.position.set(0, 0, 0);
        g.rotation.set(0, 0, 0);
        g.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(g, true);
        let neg = 0,
          inward = 0,
          uvNeg = 0,
          uvPos = 0,
          tri = 0,
          cx = 0;
        const v = [0, 1, 2].map(() => new THREE.Vector3()),
          n = new THREE.Vector3(),
          e1 = new THREE.Vector3(),
          e2 = new THREE.Vector3();
        g.traverse((o) => {
          if (!o.isMesh) return;
          if (o.matrixWorld.determinant() < 0) neg++;
          const G = o.geometry,
            P = G.attributes.position,
            N = G.attributes.normal,
            U = G.attributes.uv,
            c = G.index ? G.index.count : P.count;
          for (let i = 0; i + 2 < c; i += 3) {
            const k = [0, 1, 2].map((j) => (G.index ? G.index.getX(i + j) : i + j));
            k.forEach((q, j) => v[j].fromBufferAttribute(P, q));
            e1.subVectors(v[1], v[0]);
            e2.subVectors(v[2], v[0]);
            e1.cross(e2);
            tri++;
            if (N) {
              n.fromBufferAttribute(N, k[0]);
              if (n.dot(e1) < -1e-9) inward++;
            }
            if (U) {
              const d =
                (U.getX(k[1]) - U.getX(k[0])) * (U.getY(k[2]) - U.getY(k[0])) -
                (U.getX(k[2]) - U.getX(k[0])) * (U.getY(k[1]) - U.getY(k[0]));
              if (d > 1e-7) uvPos++;
              else if (d < -1e-7) uvNeg++;
            }
            cx += v[0].applyMatrix4(o.matrixWorld).x;
          }
        });
        disposeOwned(g);
        return { bb, neg, inward, uvNeg, uvPos, tri, cx: cx / Math.max(1, tri) };
      };
      const all = catalogAll().filter((c) => c.w > 0),
        must = ['kivik-l', 'vimle-l', 'ekholma-l', 'friheten', 'wardrobe-100', 'fridge-28', 'storklinta_ns'],
        list = all.filter(
          (c, i) => i % 6 === 0 || must.includes(c.id) || /^art|幅/.test(c.model || '') || c.kind === 'mirror'
        );
      const bad = [];
      let moved = 0;
      for (const c of list) {
        const a = stat({ uid: -91, ref: c.id, x: 0, y: 0, rot: 0 }),
          b = stat({ uid: -91, ref: c.id, x: 0, y: 0, rot: 0, flip: true });
        const near = (p, q, tol) => Math.abs(p - q) < tol;
        if (Math.abs(a.cx) > 0.02) moved++;
        /* 贴图方向：镜像会把 uv 的手性整个反过来，u 再反一次就回来 —— 正反三角形数与原件一致才算不反字 */
        if (
          b.neg !== a.neg ||
          b.tri !== a.tri ||
          b.inward !== a.inward ||
          b.uvPos !== a.uvPos ||
          b.uvNeg !== a.uvNeg ||
          !near(b.bb.min.x, -a.bb.max.x, 1e-3) ||
          !near(b.bb.max.x, -a.bb.min.x, 1e-3) ||
          !near(b.bb.max.y, a.bb.max.y, 1e-3) ||
          !near(b.bb.min.z, a.bb.min.z, 1e-3) ||
          !near(b.cx, -a.cx, 1e-3)
        )
          bad.push(
            c.id +
              ' 负 ' +
              b.neg +
              ' 朝里 ' +
              a.inward +
              '→' +
              b.inward +
              ' uv ' +
              a.uvPos +
              '/' +
              a.uvNeg +
              '→' +
              b.uvPos +
              '/' +
              b.uvNeg
          );
      }
      T(
        's30p-flip-mesh-baked',
        !bad.length && list.length > 40 && moved > 8,
        list.length + ' 件（左右不对称的 ' + moved + ' 件）· 不对的 ' + bad.length + '：' + bad.slice(0, 4).join('；')
      );
      /* 光追收集到的三角形：镜像件的贵妃位真的在另一边（世界坐标） */
      const keepIt = state.items;
      const side = (flip) => {
        const p = floorPts(),
          x = p.reduce((s, q) => s + q[0], 0) / p.length,
          y = p.reduce((s, q) => s + q[1], 0) / p.length;
        state.items = [];
        sync3D();
        const n0 = ptCollect().P.length / 12;
        state.items = [Object.assign({ uid: 991, ref: 'kivik-l', x, y, rot: 0 }, flip ? { flip: true } : {})];
        sync3D();
        const n1 = ptCollect().P.length / 12,
          g = three.furnMap.get(991).g;
        g.updateMatrixWorld(true);
        const rc = new THREE.Raycaster(),
          top = (dx) => {
            rc.set(new THREE.Vector3(x + dx, 20, y + 2.6), new THREE.Vector3(0, -1, 0));
            const h = rc.intersectObject(g, true)[0];
            return h ? +h.point.y.toFixed(2) : 0;
          };
        return { n: n1 - n0, l: top(-3.2), r: top(3.2) };
      };
      const s0 = side(false),
        s1 = side(true);
      state.items = keepIt;
      sync3D();
      T(
        's30p-flip-scene',
        s0.n > 100 && s0.n === s1.n && s0.r > 1 && s0.l === 0 && s1.l > 1 && s1.r === 0,
        '光追三角形 ' +
          s0.n +
          ' / ' +
          s1.n +
          ' · 贵妃位高 原 左 ' +
          s0.l +
          ' 右 ' +
          s0.r +
          ' → 镜像 左 ' +
          s1.l +
          ' 右 ' +
          s1.r
      );
    } catch (e) {
      T('s30p-flip-mesh-baked', false, 'EXC ' + e.message);
    }

    /* ===== 存下来的室内机位（DOC.views） ===== */
    try {
      const docV = JSON.stringify(DOC),
        night0 = !!three.night,
        c = LABELS[0].p;
      delete DOC.views;
      setView('fp');
      await wait(150);
      fpJumpTo(c[0], c[1]);
      three.fpYaw = 1.1;
      three.fpPitch = -0.2;
      fpAim();
      setDayNight(true);
      const pose = () => {
        const d = new THREE.Vector3();
        three.cam.updateMatrixWorld(true);
        three.cam.getWorldDirection(d);
        return [three.cam.position.x, three.cam.position.y, three.cam.position.z, d.x, d.y, d.z, three.cam.fov];
      };
      const a = pose(),
        id = viewSave(),
        near = (p, q) => p.every((v, i) => Math.abs(v - q[i]) < 0.01);
      const bad = SCHEMA.Project.validate(DOC).length,
        saved = JSON.parse(JSON.stringify(DOC.views[0]));
      setDayNight(false);
      setView('doll');
      await wait(200);
      viewGo(id);
      await wait(200);
      const b = pose();
      T(
        's30p-view-roundtrip',
        !!id &&
          near(a, b) &&
          three.night === true &&
          state.view === 'fp' &&
          !bad &&
          saved.night === true &&
          saved.fov === 68,
        a.map((v) => v.toFixed(2)) +
          ' → ' +
          b.map((v) => v.toFixed(2)) +
          ' · 夜 ' +
          three.night +
          ' · ' +
          JSON.stringify(saved)
      );
      /* 视野按存的来；导出再读进来还在；上限 */
      DOC.views[0].fov = 40;
      viewGo(id);
      const f40 = three.cam.fov,
        imp = importDocFromJSON(exportDocJSONNow());
      while (viewList().length < SCHEMA.Finish.VIEWS_MAX) viewSave();
      const over = viewSave(),
        nMax = viewList().length,
        names = new Set(viewList().map((v) => v.name)).size;
      T(
        's30p-view-export-cap',
        f40 === 40 &&
          !imp.errs.length &&
          !imp.fixed &&
          imp.doc.views[0].fov === 40 &&
          over === null &&
          nMax === SCHEMA.Finish.VIEWS_MAX &&
          names === nMax,
        '视野 ' + f40 + ' · 导入后机位 ' + imp.doc.views.length + ' · 上限 ' + nMax + '（再存 = ' + over + '）'
      );
      /* 机位落在墙里 / 房子外面：不崩，照样过去，说一声 */
      const W = effWalls().find((s) => s.t === 'w'),
        said = [];
      const toast0 = toast;
      toast = (m) => said.push(m);
      DOC.views = [
        Object.assign({}, saved, { id: 'v1', x: (W.x1 + W.x2) / 2, y: (W.y1 + W.y2) / 2 }),
        Object.assign({}, saved, { id: 'v2', x: -500, y: -500 }),
      ];
      viewGo('v1');
      viewGo('v2');
      const at = three.cam.position.x;
      toast = toast0;
      T(
        's30p-view-buried',
        /墙里/.test(said[0] || '') && /房子外面/.test(said[1] || '') && Math.abs(at + 500) < 0.01,
        said.map((s) => s.slice(0, 40)).join(' ｜ ')
      );
      DOC = JSON.parse(docV);
      setDayNight(night0);
      saveGeo();
      setView('doll');
      await wait(150);
    } catch (e) {
      T('s30p-view-roundtrip', false, 'EXC ' + e.message);
    }

    /* 3D 俯瞰里右键点一件：同一张菜单；拖开不弹 */
    try {
      const cv = three.canvas,
        keepI = state.items,
        p = LABELS[0].p;
      setCamMode('doll');
      state.items = [{ uid: 992, ref: 'kivik-3', x: p[0], y: p[1], rot: 0 }];
      if (hasLevelsNow()) state.items[0].lv = DOC.level;
      selOnly(null);
      sync3D();
      three.cam.position.set(p[0], 45, p[1] + 4);
      three.controls.target.set(p[0], 0, p[1]);
      three.controls.update();
      three.cam.updateMatrixWorld(true); // project() 用的是逆矩阵，不刷新就按上一帧的镜头算
      const q = new THREE.Vector3(p[0], 1.2, p[1]).project(three.cam),
        r = cv.getBoundingClientRect(),
        X = r.left + ((q.x + 1) / 2) * r.width,
        Y = r.top + ((1 - q.y) / 2) * r.height;
      const cap = cv.setPointerCapture;
      cv.setPointerCapture = () => {};
      cv.releasePointerCapture = () => {};
      const go = async (dx) => {
        const ev = (n, x, b) =>
          cv.dispatchEvent(
            new PointerEvent(n, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: Y,
              button: 2,
              buttons: b,
              pointerId: 1,
              pointerType: 'mouse',
            })
          );
        ev('pointerdown', X, 2);
        if (dx) ev('pointermove', X + dx, 2);
        ev('pointerup', X + dx, 0);
        await wait(60);
        const m = document.querySelector('#ctxMenu');
        return m.style.display === 'none'
          ? ''
          : [...m.querySelectorAll('button')].map((b) => b.firstChild.textContent).join('/');
      };
      const w0 = await go(0),
        s0 = selected;
      ctxClose();
      const w1 = await go(60);
      ctxClose();
      delete cv.setPointerCapture;
      delete cv.releasePointerCapture;
      void cap;
      T(
        's30p-ctx-3d',
        /^复制\/镜像\/旋转 90°/.test(w0) && s0 === 992 && w1 === '',
        w0 + ' · 选中 ' + s0 + ' · 拖开 「' + w1 + '」'
      );
      state.items = keepI;
      selOnly(null);
      sync3D();
      setCamMode('doll');
    } catch (e) {
      T('s30p-ctx-3d', false, 'EXC ' + e.message);
    }

    T('t3d-bench-done', true, __E3.length + ' tests', 'done');
  } catch (e) {
    log.push('EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
  }
  log.push('ERRS: ' + JSON.stringify(window.__E3));
  log.push('INFO t3d-virtual-time | ' + Math.round(performance.now()) + 'ms');
  const pre = document.createElement('pre');
  pre.id = 't3d';
  pre.textContent = log.join('\n');
  document.body.appendChild(pre);
}
