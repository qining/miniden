window.__EPT = [];
window.addEventListener('error', (e) => window.__EPT.push(e.message + ' :' + e.lineno));
const _ce = console.error;
console.error = function () {
  window.__EPT.push('console.error: ' + [].slice.call(arguments).join(' ').slice(0, 600));
  _ce.apply(console, arguments);
};
const _cw = console.warn;
console.warn = function () {
  const m = [].slice.call(arguments).join(' ');
  if (/shader|GLSL|program|compil/i.test(m)) window.__EPT.push('console.warn: ' + m.slice(0, 600));
  _cw.apply(console, arguments);
};
window.addEventListener('load', () => {
  setTimeout(runPT, 500);
});
async function runPT() {
  const log = [];
  const T = (n, ok, x) => log.push((ok ? 'PASS' : 'FAIL') + ' ' + n + (x !== undefined ? ' | ' + x : ''));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms || 150));
  try {
    try {
      localStorage.removeItem(ITEMS_KEY);
    } catch (e) {}
    // 光追要在「有家具的客厅」上测，空屋测不出真实的 BVH 规模和光源数量
    state.items = [];
    save = () => {};
    // S10：布局锚定「客厅」标签中心，坐标全是相对锚点的偏移（ft）→ plan-independent，
    // 且不含任何真实户型绝对坐标（§1.4 隐私边界：入库 bench 不许出现 mine 的几何）。
    // 注意不能用 floorPts bbox 中心（≠房间中心：家具会移出租界，firefly 43→75 破限）；
    // 下面的 bbox 兜底只在 plan 没有「客厅」标签时生效（内置两个 plan 都有）。
    const _fp = floorPts(),
      _fx = _fp.map((p) => p[0]),
      _fy = _fp.map((p) => p[1]);
    const _lab = (LABELS.find((l) => /客厅/.test(l.t)) || {}).p || [
      (Math.min(..._fx) + Math.max(..._fx)) / 2,
      (Math.min(..._fy) + Math.max(..._fy)) / 2,
    ];
    const LIVING = [
      ['kivik3', -0.7, -2.4, 0],
      ['listerby_ct', -0.7, 0.8, 0],
      ['stoense23', -0.7, 0.4, 0],
      ['besta180', -0.7, -5.4, 0],
      ['poang', 4.6, -1.4, -40],
      ['strandmon', 2.8, 3.6, 150],
      ['billy', -5.3, -3.9, 90],
      ['vittsjo_sh', -5.3, 3.6, 90],
      ['docksta', 8.8, 3.1, 0],
      ['tobias', 7.2, 3.1, 90],
      ['odger', 8.8, 1.5, 0],
      ['raskog-0', 10.8, -0.4, 0],
      ['vidja', -3.9, -4.8, 0],
      ['hw-02e', 6.4, 5.0, 0],
      ['dl-6', -2.2, -3.9, 0],
      ['dl-6', 2.8, -3.9, 0],
      ['dl-6', 7.8, -3.9, 0],
      ['dl-6', -2.2, 1.1, 0],
      ['dl-6', 2.8, 1.1, 0],
      ['dl-6', 7.8, 1.1, 0],
      ['cl-flush-l', 8.8, 3.1, 0],
      ['pendant', 0.8, -7.4, 0],
    ];
    for (const [id, dx, dy, rot] of LIVING)
      if (CATALOG.some((c) => c.id === id))
        state.items.push({ uid: uidSeq++, ref: id, x: _lab[0] + dx, y: _lab[1] + dy, rot });
    refresh();
    setView('3d');
    await wait(3200);
    setCamMode('fp');
    await wait(600);
    three.cam.position.set(_lab[0] + 1.8, EYE_H, _lab[1] + 4.6);
    fpYaw = Math.PI;
    fpPitch = -0.05;
    if (typeof applyFP === 'function') applyFP();
    /* S28d：朝向也要钉住（E25「统计量门禁先钉住取景」）。上面两行写的是全局变量、从来没生效过：
       实际用的是进室内时的缺省朝向 —— 以前内置户型一律是历史锚点的 (-0.75, -0.06, -0.66)；
       S28-06 起示例户型的室内首帧改成「沿最长视线看出去」，光追看到的就成了另一张图。这里显式钉回原来那个朝向。 */
    {
      const d = new THREE.Vector3(-0.75, -0.06, -0.66).normalize();
      three.fpYaw = Math.atan2(d.x, d.z);
      three.fpPitch = Math.asin(d.y);
      fpAim();
    }
    await wait(300);

    /* ---- 0. GL 能力探针（诊断：float FBO 不支持时 PT 整条管线变 no-op → 全黑图）---- */
    {
      const glc = document.createElement('canvas');
      glc.width = glc.height = 8;
      const gl2 = glc.getContext('webgl2');
      const f = gl2 ? (gl2.getExtension('EXT_color_buffer_float') ? 1 : 0) : 0;
      const h = gl2 ? (gl2.getExtension('EXT_color_buffer_half_float') ? 1 : 0) : 0;
      const maxT = gl2 ? gl2.getParameter(gl2.MAX_TEXTURE_SIZE) : 0;
      T(
        'pt-gl-capability',
        !!gl2 && !!(f || h),
        'webgl2=' + !!gl2 + ' floatFBO=' + f + ' halfFBO=' + h + ' maxTex=' + maxT
      );
    }

    /* ---- 1. 场景收集 ---- */
    const S = ptCollect();
    T(
      'pt-collect-tris',
      !!S && S.nTri > 80000,
      S ? S.nTri.toLocaleString() + ' 三角形 · ' + S.mats.length + ' 材质 · ' + S.maps.length + ' 贴图' : 'null'
    );
    let finite = true;
    for (let i = 0; i < S.P.length; i += 997) {
      if (!isFinite(S.P[i])) {
        finite = false;
        break;
      }
    }
    T('pt-collect-finite', finite);

    /* ---- 2. BVH 正确性（CPU 独立校验）---- */
    const B = ptBuildBVH(S.nTri, S.cen, S.bmn, S.bmx);
    T('pt-bvh-built', B.nodeCnt > 1 && B.nodeCnt < S.nTri * 2, B.nodeCnt.toLocaleString() + ' 节点');
    const seen = new Uint8Array(S.nTri);
    let dup = 0;
    for (let i = 0; i < S.nTri; i++) {
      if (seen[B.idx[i]]) dup++;
      seen[B.idx[i]] = 1;
    }
    T('pt-bvh-idx-permutation', dup === 0, 'dup=' + dup);
    const N = B.nodes;
    let leafSum = 0,
      badTri = 0,
      badChild = 0,
      maxDepth = 0,
      leaves = 0,
      maxLeaf = 0;
    const EPS = 1e-3;
    const inside = (o, x0, y0, z0, x1, y1, z1) =>
      x0 >= N[o] - EPS &&
      y0 >= N[o + 1] - EPS &&
      z0 >= N[o + 2] - EPS &&
      x1 <= N[o + 4] + EPS &&
      y1 <= N[o + 5] + EPS &&
      z1 <= N[o + 6] + EPS;
    const st = [[0, 0]];
    while (st.length) {
      const [ni, d] = st.pop();
      const o = ni * 8;
      maxDepth = Math.max(maxDepth, d);
      const cnt = N[o + 7],
        first = N[o + 3];
      if (cnt > 0) {
        leaves++;
        leafSum += cnt;
        maxLeaf = Math.max(maxLeaf, cnt);
        for (let i = first; i < first + cnt; i++) {
          const t = B.idx[i] * 3;
          if (!inside(o, S.bmn[t], S.bmn[t + 1], S.bmn[t + 2], S.bmx[t], S.bmx[t + 1], S.bmx[t + 2])) badTri++;
        }
      } else {
        const l = first,
          r = first + 1;
        for (const c of [l, r]) {
          const co = c * 8;
          if (!inside(o, N[co], N[co + 1], N[co + 2], N[co + 4], N[co + 5], N[co + 6])) badChild++;
        }
        st.push([l, d + 1], [r, d + 1]);
      }
    }
    T('pt-bvh-covers-all', leafSum === S.nTri, leafSum + '/' + S.nTri);
    T('pt-bvh-tri-in-leaf-box', badTri === 0, 'bad=' + badTri);
    T('pt-bvh-child-in-parent', badChild === 0, 'bad=' + badChild);
    T('pt-bvh-depth-fits-stack', maxDepth < 48, 'depth=' + maxDepth + ' 叶=' + leaves + ' 最大叶=' + maxLeaf);

    /* ---- 3. 渲染 + 进度 + 降噪 ---- */
    const noiseOf = (cv) => {
      // 平均 |拉普拉斯|：高频能量 = 噪点强度
      const g = cv.getContext('2d'),
        w = cv.width,
        h = cv.height;
      const d = g.getImageData(0, 0, w, h).data;
      const L = (x, y) => {
        const i = (y * w + x) * 4;
        return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      };
      let s = 0,
        n = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          s += Math.abs(4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1));
          n++;
        }
      return s / n;
    };
    const runOnce = (dn, nspp) =>
      new Promise((res) => {
        const seenTxt = [];
        // 用 MutationObserver 而不是 setInterval：headless 虚拟时间下 0ms 定时器链会饿死长间隔定时器
        const el = document.querySelector('#photoTxt');
        const mo = new MutationObserver(() => {
          const t = el.textContent;
          if (t && seenTxt[seenTxt.length - 1] !== t) seenTxt.push(t);
        });
        mo.observe(el, { childList: true, characterData: true, subtree: true });
        ptRender(nspp || 8, {
          // 钉住出图尺寸：出图视野 = rw/rh（uAspect），原先跟着窗口布局走，
          // CI 上量到 76x94、本地 73x97 —— 同一个门禁在两个平台看到的是不同范围的
          // 场景，孤立亮点统计量不可比（萤火虫门禁因此假红）。界面不传 size，行为不变。
          size: [73, 97],
          bounces: 3,
          denoise: dn,
          onDone: (cv, spp) => {
            mo.disconnect();
            res({ cv, spp, seenTxt });
          },
        });
        setTimeout(() => {
          mo.disconnect();
          res(null);
        }, 120000);
      });

    const errs0 = window.__EPT.length;
    /* S28e 复核第 1 轮 R1-03：光追打断了镜子的分批编译 / PMREM 预热时，那几个分支只记一笔 _mirPending —— 光追收尾要接着排烘焙
       （以前没人再排：刚进室内就拍效果图，镜子从此不烘、一直照着窗外全景）。先摆成「被打断」的样子：待烘、没有排着的计时器、
       没有在跑的分批编译；跑完下面这次光追之后看镜子有没有烘 */
    let nMirPT = 0;
    const impPT = installMirrorProbes;
    clearTimeout(three._mirBakeT);
    if (three._mirJob) {
      three._mirJob.cancel = true;
      three._mirJob = null;
    }
    three._mirPending = true;
    installMirrorProbes = function () {
      nMirPT++;
      return impPT.apply(this, arguments);
    };
    const off = await runOnce(false);
    const mirDuringPT = nMirPT;
    await wait(2000);
    installMirrorProbes = impPT;
    T(
      'pt-s28e-r1-mirror-bake-after-photo',
      !!off && mirDuringPT === 0 && nMirPT >= 1 && three._mirPending === false,
      '光追期间烘 ' + mirDuringPT + ' 次 · 结束后 2s 内烘 ' + (nMirPT - mirDuringPT) + ' 次 · 待烘=' + three._mirPending
    );
    T(
      'pt-render-finished',
      !!off && off.spp >= 8,
      off ? off.spp + ' spp · ' + off.cv.width + 'x' + off.cv.height : '超时'
    );
    // 门禁的统计量只在「同一个取景」下可比：先断言钉住的出图尺寸真的生效了
    T(
      'pt-bench-framing-pinned',
      !!off && off.cv.width === 73 && off.cv.height === 97,
      off ? '出图 ' + off.cv.width + 'x' + off.cv.height + '（要求 73x97，与窗口布局无关）' : '超时'
    );
    const shaderErr = window.__EPT.slice(errs0).filter((m) => /shader|GLSL|program|compil/i.test(m));
    T('pt-shader-compiles', shaderErr.length === 0, shaderErr.join(' ;; ').slice(0, 400));

    if (off) {
      // 进度必须真的在走，而且不能一直是 0
      const pcts = off.seenTxt
        .map((t) => {
          const m = t.match(/([\d.]+)%/);
          return m ? parseFloat(m[1]) : null;
        })
        .filter((v) => v !== null);
      T('pt-progress-updates', off.seenTxt.length >= 3, off.seenTxt.length + ' 次文案变化');
      T(
        'pt-progress-nonzero',
        pcts.some((v) => v > 0),
        '出现过的百分比: ' +
          pcts.slice(0, 6).join(',') +
          (pcts.length ? ' 最大=' + Math.max.apply(null, pcts) + '%' : ' 无')
      );
      T(
        'pt-progress-monotonic',
        pcts.length < 2 || pcts.every((v, i) => i === 0 || v >= pcts[i - 1] - 0.01),
        pcts.slice(-4).join(' → ')
      );
      const g = off.cv.getContext('2d');
      const d = g.getImageData(0, 0, off.cv.width, off.cv.height).data;
      let sum = 0,
        nz = 0,
        mx = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        sum += l;
        if (l > 4) nz++;
        mx = Math.max(mx, l);
      }
      const n = d.length / 4;
      T(
        'pt-image-not-black',
        sum / n > 6 && nz / n > 0.35,
        '均值=' + (sum / n).toFixed(1) + ' 亮像素=' + ((nz / n) * 100).toFixed(0) + '%'
      );
      T('pt-image-has-range', mx > 60, '峰值=' + mx.toFixed(0));
    }

    const on = await runOnce(true);
    T('pt-denoise-finished', !!on && on.spp >= 8, on ? on.spp + ' spp' : '超时');
    if (off && on) {
      const nOff = noiseOf(off.cv),
        nOn = noiseOf(on.cv);
      // 注意：拉普拉斯量的是「高频能量」，满家具场景里边缘和贴图本身就贡献大量高频，
      // 而降噪器是保边的——所以这个比值天然比空屋高。空屋能到 63%，满屋 15~30% 正常。
      T(
        'pt-denoise-reduces-noise',
        nOn < nOff * 0.85,
        '关=' +
          nOff.toFixed(2) +
          ' 开=' +
          nOn.toFixed(2) +
          '（降 ' +
          (100 * (1 - nOn / nOff)).toFixed(0) +
          '%，满家具场景）'
      );
      const g2 = on.cv.getContext('2d');
      const d2 = g2.getImageData(0, 0, on.cv.width, on.cv.height).data;
      let s2 = 0;
      for (let i = 0; i < d2.length; i += 4) s2 += d2[i] * 0.299 + d2[i + 1] * 0.587 + d2[i + 2] * 0.114;
      T('pt-denoise-keeps-brightness', s2 / (d2.length / 4) > 6, '降噪后均值=' + (s2 / (d2.length / 4)).toFixed(1));
    }
    /* 拍到一半窗口 / 面板变了大小、手在画面上点了拖了一下：成品不受影响，拍完画布回到布局的尺寸。
       以前画布缓冲区当场被改回布局尺寸 → 图只剩左下角一小块、其余全黑；本 bench 里长期当成「headless 瞬态整帧发黑」重跑 */
    {
      const host = three.canvas.parentElement,
        w0 = host.style.width,
        mean = (cv) => {
          const q = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
          let t = 0;
          for (let i = 0; i < q.length; i += 4) t += q[i] * 0.299 + q[i + 1] * 0.587 + q[i + 2] * 0.114;
          return t / (q.length / 4);
        };
      const calm = await runOnce(false);
      const poke = () => {
        const before = three.renderer.domElement.width;
        three.resize();
        three.interact();
        three.canvas.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 1, clientX: 5, clientY: 5 })
        );
        return [before, three.renderer.domElement.width];
      };
      const p = runOnce(false);
      let seen = null;
      for (let k = 0; k < 400 && !seen; k++) {
        await wait(1);
        if (three.photo && three.renderer.domElement.width === 73) seen = poke();
      }
      const hit = await p;
      host.style.width = w0;
      await wait(300);
      const back = [
        three.renderer.domElement.width,
        Math.round(three.canvas.clientWidth * three.renderer.getPixelRatio()),
      ];
      T(
        'pt-resize-and-touch-mid-render',
        !!calm &&
          !!hit &&
          !!seen &&
          seen[1] === 73 &&
          Math.abs(mean(hit.cv) - mean(calm.cv)) < 3 &&
          Math.abs(back[0] - back[1]) <= 1,
        '不动时均值 ' +
          (calm ? mean(calm.cv).toFixed(1) : '无') +
          ' · 拍到一半改尺寸 + 点画面 ' +
          (hit ? mean(hit.cv).toFixed(1) : '无') +
          ' · 当场画布宽 ' +
          seen +
          ' · 拍完画布 ' +
          back
      );
    }

    /* ===== v3.5：GPU 栅栏节流 / NaN 防护 / 上下文丢失 ===== */
    // 进度必须由 GPU 真实完成量驱动：文案里出现「等待 GPU」说明栅栏在起作用；
    // 就算没等到，也必须单调且最后落到 100%
    // 每次渲染各自判断单调性——两次独立渲染串起来比会误判（第二次从头开始）
    const pctOf = (run) =>
      (run ? run.seenTxt : [])
        .map((t) => {
          const m = t.match(/([\d.]+)%/);
          return m ? parseFloat(m[1]) : null;
        })
        .filter((v) => v !== null);
    const pctA = pctOf(off),
      pctB = pctOf(on);
    T(
      'pt-progress-reaches-full',
      pctA.length > 0 && Math.max.apply(null, pctA) >= 87,
      '最大进度 ' + Math.max.apply(null, pctA) + '%'
    );
    T(
      'pt-progress-never-jumps-back',
      pctA.every((v, i) => i === 0 || v >= pctA[i - 1] - 0.01) &&
        pctB.every((v, i) => i === 0 || v >= pctB[i - 1] - 0.01),
      '降噪关 ' + pctA.length + ' 次 / 降噪开 ' + pctB.length + ' 次采样点，各自单调'
    );
    // 文案只剩百分比和剩余时间：「等待 GPU」、毫秒数不再算一次变化，8 次采样至少 8 次
    T('pt-progress-fine-grained', pctA.length >= 8, pctA.length + ' 次进度更新（粒度太粗会让用户以为卡住了）');
    T(
      'pt-fence-throttles',
      typeof WebGL2RenderingContext !== 'undefined' && !!three.renderer.getContext().fenceSync,
      '浏览器支持 fenceSync'
    );
    // 早停时上报的 spp 必须是真实完成量，不能谎报成 samples
    T('pt-reports-real-spp', off.spp <= 8 && off.spp > 0, '请求 8，实际完成 ' + off.spp);
    // NaN 防护：出图里不能有孤立的极亮点（NaN 会被加法混合永久累进）
    if (off && off.cv) {
      const g4 = off.cv.getContext('2d'),
        w4 = off.cv.width,
        h4 = off.cv.height;
      const d4 = g4.getImageData(0, 0, w4, h4).data;
      const L4 = (x, y) => {
        const i = (y * w4 + x) * 4;
        return d4[i] * 0.299 + d4[i + 1] * 0.587 + d4[i + 2] * 0.114;
      };
      let spikes = 0;
      for (let y = 1; y < h4 - 1; y++)
        for (let x = 1; x < w4 - 1; x++) {
          const c = L4(x, y);
          if (c < 200) continue;
          const nb = (L4(x - 1, y) + L4(x + 1, y) + L4(x, y - 1) + L4(x, y + 1)) / 4;
          if (c - nb > 110) spikes++; // 比四邻亮出一大截 = 孤立亮点
        }
      // 阈值随采样数收紧：萤火虫大致按 1/sqrt(spp) 衰减，NaN 则完全不衰减
      const spikeLim = 0.02 / Math.sqrt(Math.max(1, off.spp));
      T(
        'pt-no-nan-spikes',
        spikes / (w4 * h4) < spikeLim,
        spikes +
          ' 个孤立亮点 / ' +
          w4 * h4 +
          ' 像素 = ' +
          ((spikes / (w4 * h4)) * 100).toFixed(2) +
          '%（' +
          off.spp +
          ' spp 的上限 ' +
          (spikeLim * 100).toFixed(2) +
          '%）'
      );
      window.__spike8 = spikes / (w4 * h4);
      window.__PT_DIAG8 = window.__PT_DIAG;
    }
    /* NaN 与萤火虫的决定性区分：提高采样数后孤立亮点必须显著变少。
       萤火虫是未收敛的高方差样本，会随采样衰减；NaN 被加法混合永久累进，不会。 */
    const hi = await runOnce(false, 32);
    if (hi && hi.cv && window.__spike8 != null) {
      const g5 = hi.cv.getContext('2d'),
        w5 = hi.cv.width,
        h5 = hi.cv.height;
      const d5 = g5.getImageData(0, 0, w5, h5).data;
      const L5 = (x, y) => {
        const i = (y * w5 + x) * 4;
        return d5[i] * 0.299 + d5[i + 1] * 0.587 + d5[i + 2] * 0.114;
      };
      let sp5 = 0;
      for (let y = 1; y < h5 - 1; y++)
        for (let x = 1; x < w5 - 1; x++) {
          const c = L5(x, y);
          if (c < 200) continue;
          const nb = (L5(x - 1, y) + L5(x + 1, y) + L5(x, y - 1) + L5(x, y + 1)) / 4;
          if (c - nb > 110) sp5++;
        }
      const f8 = window.__spike8,
        f32 = sp5 / (w5 * h5);
      const dg = window.__PT_DIAG || {};
      T(
        'pt-spikes-are-fireflies-not-nan',
        f32 < f8 * 0.75,
        '8spp ' +
          (f8 * 100).toFixed(2) +
          '% → 32spp ' +
          (f32 * 100).toFixed(2) +
          '%（NaN 不会随采样衰减） · 32spp 实际完成 ' +
          dg.spp +
          '/' +
          dg.want +
          ' 采样 · 画面 ' +
          dg.rw +
          'x' +
          dg.rh +
          ' · 分块 ' +
          dg.grid +
          ' · fence ' +
          dg.fence +
          ' · 上下文丢失 ' +
          dg.lost +
          ' ‖ 8spp 完成 ' +
          (window.__PT_DIAG8 || {}).spp +
          ' · 分块 ' +
          (window.__PT_DIAG8 || {}).grid
      );
    } else T('pt-spikes-are-fireflies-not-nan', false, '高采样对照渲染失败');

    /* KALLAX 这类白色格架在光追下曾经「快隐身」：把光栅用的 amb+hemi 假环境光
       原样叠到真 GI 上，等于把房间塞进发光白球，对比度被抹平，白家具和白墙糊成一片。
       这里用「结构对比度」守住——格子的明暗层次必须还在。 */
    const kal = CATALOG.find((c) => c.id === 'kallax-a-0');
    if (kal) {
      // S10：KALLAX 子场景同样锚在客厅标签上（相对偏移，无绝对坐标）
      state.items = [
        { uid: 9001, ref: kal.id, x: _lab[0], y: _lab[1], rot: 0 },
        { uid: 9002, ref: 'dl-6', x: _lab[0], y: _lab[1] + 2.1, rot: 0 },
      ];
      refresh();
      await wait(1200);
      three.cam.position.set(_lab[0], EYE_H, _lab[1] + 4.6);
      fpYaw = Math.PI;
      fpPitch = -0.02;
      if (typeof fpAim === 'function') fpAim();
      await wait(400);
      let kalMean = null,
        kalSd = null,
        kalOk = false,
        kalTries = 0;
      for (let kalTry = 0; kalTry < 5; kalTry++) {
        kalTries = kalTry + 1;
        const kr = await new Promise((r) => {
          ptRender(24, { maxPx: 140 * 100, bounces: 4, denoise: false, onDone: (cv, spp) => r({ cv, spp }) });
          setTimeout(() => r(null), 300000);
        });
        if (!kr || !kr.cv) {
          kalOk = false;
          break;
        }
        kalOk = true;
        const g6 = kr.cv.getContext('2d'),
          w6 = kr.cv.width,
          h6 = kr.cv.height;
        const d6 = g6.getImageData(0, 0, w6, h6).data;
        // 只看画面中段（KALLAX 所在的横条），算亮度标准差 = 结构可辨识度
        let sum = 0,
          sum2 = 0,
          n = 0;
        for (let y = Math.floor(h6 * 0.35); y < Math.floor(h6 * 0.85); y++)
          for (let x = Math.floor(w6 * 0.25); x < Math.floor(w6 * 0.75); x++) {
            const i = (y * w6 + x) * 4,
              v = d6[i] * 0.299 + d6[i + 1] * 0.587 + d6[i + 2] * 0.114;
            sum += v;
            sum2 += v * v;
            n++;
          }
        kalMean = sum / n;
        kalSd = Math.sqrt(Math.max(0, sum2 / n - kalMean * kalMean));
        // AGENTS §3：探针偶发全黑（均值 0/标准差 0，headless 瞬态；慢速软件 GL 上可连续几次）
        // → 最多重渲四次再下结论；**只有「整块全黑」这个签名重试**（非全黑的失败不重试，不掩盖真回归：
        // 「糊成一片」的签名是均值不为 0 而标准差太小，两者不同）
        if (kalMean === 0 && kalSd === 0 && kalTry < 4) {
          await wait(2000);
          continue;
        }
        break;
      }
      if (kalOk && kalMean !== null)
        T(
          'pt-kallax-visible',
          kalSd > 18 && kalMean > 25 && kalMean < 235,
          '格架区域 亮度均值 ' +
            kalMean.toFixed(1) +
            ' 标准差 ' +
            kalSd.toFixed(1) +
            '（渲染尝试 ' +
            kalTries +
            ' 次）（标准差太小=糊成一片，均值贴边=过曝或全黑）'
        );
      else T('pt-kallax-visible', false, '渲染没返回');
      state.items = [];
      refresh();
    }
    /* 新手走查：没摆灯的房间，白天拍出来必须看得清（以前均值 10/255）；夜里关灯照样是暗的 */
    try {
      const stat = async () => {
        const r = await runOnce(true, 8);
        if (!r || !r.cv) return null;
        const q = r.cv.getContext('2d').getImageData(0, 0, r.cv.width, r.cv.height).data,
          v = [];
        for (let i = 0; i < q.length; i += 4) v.push(q[i] * 0.299 + q[i + 1] * 0.587 + q[i + 2] * 0.114);
        v.sort((x, y) => x - y);
        const at = (k) => Math.round(v[Math.floor(k * (v.length - 1))]);
        return { mid: at(0.5), hi: at(0.95), blown: v.filter((x) => x > 250).length / v.length, d: window.__PT_DIAG };
      };
      state.items = [];
      refresh();
      three.cam.position.set(_lab[0] + 1.8, EYE_H, _lab[1] + 4.6);
      fpAim();
      await wait(600);
      const wasNight = three.night;
      const sky = (n) => {
        three.night = n;
        buildEnvironment();
        applyLightMode();
      };
      sky(false);
      const day = await stat();
      sky(true);
      setLights(false);
      const dark = await stat();
      setLights(true);
      /* S31-2：罩子四面封死的落地灯（UPPVIND 方布罩）—— 灯在罩里，阴影光线要到灯罩外面为止，不然整间屋收不到光 */
      const aim = new THREE.Vector3(0, 0, 0);
      three.cam.getWorldDirection(aim);
      const boxLamp = (id, f, s) => ({
        uid: uidSeq++,
        ref: id,
        x: three.cam.position.x + aim.x * f - aim.z * s,
        y: three.cam.position.z + aim.z * f + aim.x * s,
        rot: 0,
      });
      state.items = [boxLamp('uppvind-0', 6, 0)];
      refresh();
      await wait(600);
      applyLightMode();
      const lampOne = await stat();
      state.items = [
        boxLamp('uppvind-0', 6, 0),
        boxLamp('lauters-0', 6, 3),
        boxLamp('arstid-0', 6, -3),
        boxLamp('nyfors-0', 3, 3),
      ];
      refresh();
      await wait(600);
      applyLightMode();
      const lampFour = await stat();
      state.items = [];
      refresh();
      sky(wasNight);
      T(
        's31b-pt-closed-shade-lights-room',
        !!lampOne && lampOne.mid > 120 && lampOne.mid < 235,
        lampOne
          ? '一盏封口布罩灯：中位亮度 ' + lampOne.mid + ' · 过曝 ' + (lampOne.blown * 100).toFixed(1) + '%'
          : '没出图'
      );
      T(
        's31b-pt-four-lamps-not-blown',
        !!lampFour && lampFour.mid > 60 && lampFour.mid < 240 && lampFour.blown < 0.3,
        lampFour
          ? '四盏一起：中位亮度 ' + lampFour.mid + ' · 过曝 ' + (lampFour.blown * 100).toFixed(1) + '%'
          : '没出图'
      );
      T(
        'pt-day-without-lamps-readable',
        !!day && day.mid > 100 && day.mid < 225 && day.blown < 0.12 && day.d.ports > 0,
        day
          ? '中位亮度 ' +
              day.mid +
              ' · 95% 分位 ' +
              day.hi +
              ' · 过曝 ' +
              (day.blown * 100).toFixed(1) +
              '% · 窗洞 ' +
              day.d.ports
          : '没出图'
      );
      T(
        'pt-night-lights-off-stays-dark',
        !!dark && dark.mid < 30,
        dark ? '中位亮度 ' + dark.mid + ' · 曝光 ' + dark.d.exp : '没出图'
      );
      T(
        'pt-auto-exposure-rules',
        ptAutoExp([]) === null &&
          ptAutoExp(Array(100).fill(1e-9)) <= 8 &&
          ptAutoExp(Array(100).fill(0.1)) > ptAutoExp(Array(100).fill(0.4)) &&
          ptAutoExp(Array(85).fill(0.1).concat(Array(15).fill(2))) * 2 <= PT_DAY.high + 1e-6,
        '越暗曝光越高、有上限、最亮的一成不过曝'
      );
    } catch (e) {
      T('pt-day-without-lamps-readable', false, 'EXC ' + e.message);
    }
    // 环境光填充不能压过真 GI：光追里的天光残留应该远小于光栅的 amb+hemi
    T('pt-ambient-fill-modest', /AMB_FILL\s*=\s*0\.[0-4]/.test(ptRender.toString()), '环境光填充系数保持在 0.0~0.4');

    /* ===== 分块自适应：单个 draw 必须短于看门狗阈值（v3.7） =====
       真实 GPU 计时在 headless 下测不到（虚拟时间冻结 performance.now），
       所以直接测决策函数本身。 */
    const GRID = [4, 32, 70, 6]; // minTX, maxTX, tileMax(ms), tileMin(ms)
    const PXS = [480000, 900000, 1600000];
    let gridBad = [],
      gridTab = [];
    for (const px of PXS) {
      for (const us of [0.05, 0.2, 1, 2, 5, 10, 20]) {
        // 每像素耗时，覆盖强显卡到极弱
        const perPx = us / 1000;
        const tx = ptPickGrid(perPx, px, GRID[0], GRID[1], GRID[2]);
        const per = (perPx * px) / (tx * tx);
        if (per > GRID[2] && tx < GRID[1]) gridBad.push(px / 1000 + 'k/' + us + 'µs 没切够细');
        if (tx < GRID[0] || tx > GRID[1]) gridBad.push(px / 1000 + 'k/' + us + 'µs 越界 ' + tx);
        if (px === 900000) gridTab.push(us + 'µs→' + tx + 'x' + tx);
      }
    }
    T(
      'pt-grid-keeps-draw-short',
      gridBad.length === 0,
      gridBad.length ? gridBad.join(' | ') : '标准档: ' + gridTab.join(' ')
    );
    // 弱显卡必须真的切到更细：8x8 不是万能答案
    T(
      'pt-grid-scales-with-gpu',
      ptPickGrid(0.0002, 900000, 4, 32, 70) === 4 && // 强显卡：4x4 就够
        ptPickGrid(0.005, 900000, 4, 32, 70) >= 16 && // 弱显卡：必须 ≥16x16
        ptPickGrid(0.02, 900000, 4, 32, 70) === 32, // 极弱：顶到 32x32
      '0.2µs→' +
        ptPickGrid(0.0002, 900000, 4, 32, 70) +
        'x · 5µs→' +
        ptPickGrid(0.005, 900000, 4, 32, 70) +
        'x · 20µs→' +
        ptPickGrid(0.02, 900000, 4, 32, 70) +
        'x'
    );
    // 运行中校正：太慢就加倍、太快就减半、区间内不动
    T(
      'pt-grid-adjusts-at-runtime',
      ptAdjustGrid(8, 200, 4, 32, 70, 6) === 16 &&
        ptAdjustGrid(8, 2, 4, 32, 70, 6) === 4 &&
        ptAdjustGrid(8, 30, 4, 32, 70, 6) === 8 &&
        ptAdjustGrid(32, 999, 4, 32, 70, 6) === 32 && // 到顶不再加
        ptAdjustGrid(4, 0.1, 4, 32, 70, 6) === 4, // 到底不再减
      '慢→加倍 / 快→减半 / 区间内不动 / 到顶到底都夹住'
    );

    /* ===== S4c：光追进行中换窗外景 / 昼夜 / 开关灯 =====
       光追累积的是样本均值：跑到一半把环境换了，出图就是两种光照的混合体（谁都不是）。
       顶栏「城市/郊野/山林…」与「白天/夜晚」在光追期间照样能点（探针实测：没挡住）。 */
    {
      setLights(true); // 先把灯打开，否则 three.lightsOn 还是 undefined，「没被动过」读不出东西
      const preset0 = three.preset,
        night0 = three.night,
        lights0 = three.lightsOn;
      let doneSpp = null;
      ptRender(400, {
        size: [73, 97],
        bounces: 2,
        denoise: false,
        onDone: (cv, spp) => {
          doneSpp = spp;
        },
      });
      await wait(1500);
      const running = !!three.photo;
      const panoBefore = three.panorama;
      setPreset('forest');
      const swapped = three.panorama !== panoBefore || three.preset !== preset0 || DOC.env.preset !== preset0;
      T(
        's4c-pt-blocks-env-switch',
        running && !swapped,
        running
          ? swapped
            ? '累积中途被换掉：preset=' + three.preset + ' panorama 换了=' + (three.panorama !== panoBefore)
            : '挡住了（preset / panorama / DOC.env 均未动）'
          : '光追没在跑，测不到'
      );
      const toastTxt = (document.getElementById('toast') || {}).textContent || '';
      T('s4c-pt-switch-tells-user', swapped || /取消/.test(toastTxt), 'toast=' + JSON.stringify(toastTxt.slice(0, 46)));
      if (three.photo && three.photo.cancel) three.photo.cancel();
      await wait(600);
      // 「先点取消」这条路必须真的停下来（不是跑完全部采样），否则上面那句提示就是空头支票。
      // 量取 E25 的 __PT_DIAG：停在多少 spp / 要求多少 spp。
      const diag = window.__PT_DIAG || {};
      T(
        's4c-photo-cancel-actually-stops',
        three.photo === null && (diag.spp || 0) < (diag.want || 0),
        '停在 ' +
          diag.spp +
          '/' +
          diag.want +
          ' spp · onDone spp=' +
          doneSpp +
          ' · three.photo=' +
          (three.photo === null ? 'null' : '还在')
      );
      if (three.preset !== preset0) setPreset(preset0);
      /* 同一个守卫要盖住昼夜与开关灯（它们同样重算照明）。用假 photo 对象测，
         不真跑夜晚：FP + 夜晚在 swiftshader 下会把 headless 挂住（AGENTS §5.4.8）。 */
      three.photo = { cancel() {} };
      setDayNight(!night0);
      setLights(!lights0);
      T(
        's4c-photo-blocks-daynight-and-lights',
        three.night === night0 && three.lightsOn === lights0,
        'night=' + three.night + '(期望 ' + night0 + ') lights=' + three.lightsOn + '(期望 ' + lights0 + ')'
      );
      three.photo = null;
    }

    /* ===== E19 轮㉖：光追进行中，它依赖的那份场景必须冻结 =====
       #26 守住了「换环镜 / 昼夜 / 开关灯」，但同一条依赖还有两个入口没守：
       （a）顶栏视角按钮与「双击走过去」——相机位姿是渲染的输入；
       （b）检视面板改旋转 / Delete 删家具 / 目录再加一件——三角形集合是渲染的输入。
       光追在开始那一刻把场景冻结成纹理（BVH + 三角形纹理 + 相机位姿），之后累积的是样本均值：
       中途改了场景，交出来的那张图属于一个已经不存在的房间，而进度条照样跑到 100%。 */
    {
      // 前面几段会把 state.items 清空（KALLAX 可见性那段）——本段自己带一件，不依赖前段残留
      const labK = (LABELS.find((l) => /客厅/.test(l.t)) || {}).p || [20, 26];
      state.items = [{ uid: 9199, ref: 'kallax-a-0', x: labK[0], y: labK[1], rot: 0 }];
      drawFurniture();
      await wait(500);
      const triOf = () => {
        let n = 0;
        three.scene.traverse((o) => {
          if (o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position)
            n += o.geometry.attributes.position.count / 3;
        });
        return n;
      };
      const view0 = state.view,
        cam0 = three.cam.position.clone(),
        tri0 = triOf(),
        items0 = state.items.length;
      let doneSpp4d = null;
      ptRender(400, {
        size: [73, 97],
        bounces: 2,
        denoise: false,
        onDone: (cv, spp) => {
          doneSpp4d = spp;
        },
      });
      await wait(1500);
      const running4d = !!three.photo;
      setView('doll');
      T(
        's4d-pt-blocks-view-switch',
        running4d && state.view === view0 && three.cam.position.distanceTo(cam0) < 1e-6,
        running4d
          ? 'view=' +
              state.view +
              '(期望 ' +
              view0 +
              ') · 相机被挪 ' +
              three.cam.position.distanceTo(cam0).toFixed(3) +
              'ft'
          : '光追没在跑，测不到'
      );
      // 「双击地面 = 走过去」同样摄走相机，同一条依赖
      const lab4d = (LABELS.find((l) => /客厅/.test(l.t)) || {}).p || [20, 26];
      fpJumpTo(lab4d[0] + 2, lab4d[1] + 2);
      T(
        's4d-pt-blocks-walk',
        three.cam.position.distanceTo(cam0) < 1e-6,
        '相机被挪 ' + three.cam.position.distanceTo(cam0).toFixed(3) + 'ft'
      );
      // Delete 删家具（检视面板/键盘都是真实入口）
      selected = state.items[0].uid;
      document.body.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      T('s4d-pt-blocks-furniture-delete', state.items.length === items0, '家具 ' + items0 + '→' + state.items.length);
      // 检视面板改旋转
      const rot0 = state.items[0].rot || 0;
      const pr4d = document.getElementById('pRot');
      if (pr4d) {
        pr4d.value = String(rot0 + 90);
        pr4d.dispatchEvent(new Event('input', { bubbles: true }));
      }
      T(
        's4d-pt-blocks-props-rotate',
        (state.items[0].rot || 0) === rot0,
        'rot=' + (state.items[0].rot || 0) + ' 期望 ' + rot0
      );
      T(
        's4d-pt-scene-frozen',
        triOf() === tri0,
        '三角形 ' + tri0.toLocaleString() + '→' + triOf().toLocaleString() + '（出图用的就是开始那一刻的那份场景）'
      );
      const toast4d = (document.getElementById('toast') || {}).textContent || '';
      T('s4d-pt-freeze-tells-user', /取消/.test(toast4d), 'toast=' + JSON.stringify(toast4d.slice(0, 50)));
      if (three.photo && three.photo.cancel) three.photo.cancel();
      await wait(700);
      selected = null;
      T(
        's4d-photo-cancel-still-works',
        three.photo === null && (window.__PT_DIAG || {}).spp < (window.__PT_DIAG || {}).want,
        '停在 ' +
          ((window.__PT_DIAG || {}).spp || 0) +
          '/' +
          ((window.__PT_DIAG || {}).want || 0) +
          ' spp · onDone spp=' +
          doneSpp4d
      );
    }

    /* ===== E19 轮㉜：光追冻结的其余入口 =====
       轮㉖ 守了视角 / 相机 / 走动 / 快捷键 / 检视面板 / 目录加件。光追只在室内视角里跑，
       而室内视角里照样摸得到的还有：撤销 / 重做（键盘与顶栏按钮）、已摆清单的 ✕、楼层条 ⚙ 改层高、
       「工具」里的新建户型 / 导入户型 / 导入布局。任何一个改了场景，交出来的图就属于一个已经不存在的房间。 */
    {
      const labK = (LABELS.find((l) => /客厅/.test(l.t)) || {}).p || [20, 26];
      // facelift F4：清单按商品合并后只有「目录里没有了的件」那一行还带 ✕ —— 摆一件幽灵件让这条入口存在
      state.items = [
        { uid: 9299, ref: 'kallax-a-0', x: labK[0], y: labK[1], rot: 0 },
        { uid: 9298, ref: 'pt32-no-such-entry', x: labK[0] + 3, y: labK[1], rot: 0 },
      ];
      selOnly(null);
      drawFurniture();
      updatePlacedList();
      // 撤销环里先放两步真改动：不然「撤销被挡住」与「没有可撤销的」分不开（键盘与按钮各撤一步）
      for (const k of [1, 2]) {
        pushUndo('pt32-probe-' + k, true);
        state.items[0].x += 1;
      }
      drawFurniture();
      await wait(400);
      const plan0 = PLAN_ID;
      const snap = () =>
        JSON.stringify({
          d: DOC,
          i: state.items,
          p: PLAN_ID,
          u: undoRing.length,
          r: redoRing.length,
          n: PLAN_REG.plans.length,
        });
      const s0 = snap();
      ptRender(400, { size: [73, 97], bounces: 2, denoise: false });
      await wait(1500);
      const running = !!three.photo;
      const res = [];
      const probe = async (key, name, fn, ms) => {
        const tEl = document.getElementById('toast');
        if (tEl) tEl.textContent = '';
        let threw = '';
        const before = snap();
        try {
          await fn();
        } catch (e) {
          threw = String(e.message || e);
        }
        await wait(ms || 80);
        const msg = (document.getElementById('toast') || {}).textContent || '';
        const same = snap() === before; // 每条跟自己动手之前比：前一条没挡住不连累后一条
        res.push({ key, name, ok: running && same && /取消/.test(msg) && !threw, same, msg, threw });
      };
      await probe('ctrl-z', 'Ctrl+Z', () =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, metaKey: true, bubbles: true, cancelable: true })
        )
      );
      await probe('undo-btn', '顶栏「撤销」', () => document.getElementById('btnUndo').click());
      await probe('list-del', '清单里幽灵行的 ✕', () => {
        const x = document.querySelector('#plRows .plRow .x');
        if (!x) throw new Error('清单里找不到 ✕（测试前提没成立）');
        x.click();
      });
      await probe('level-ceil', '楼层条改层高', () => setLevelCeilUI(250));
      await probe('plan-new', '新建空白户型', () => document.getElementById('btnPlanNew').click());
      await probe('doc-import', '导入户型（确认框「导入」）', () => {
        _docPending = SCHEMA.Project.blankDoc('pt32-导入');
        document.getElementById('docOk').click();
      });
      _docPending = null;
      document.getElementById('docModal').style.display = 'none';
      await probe(
        'layout-import',
        '导入布局（选了文件）',
        () => {
          const inp = document.getElementById('fileJson');
          const dt = new DataTransfer();
          dt.items.add(
            new File([JSON.stringify({ items: [], customCat: [] })], 'pt32.json', { type: 'application/json' })
          );
          inp.files = dt.files;
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        },
        300
      );
      if (three.photo && three.photo.cancel) three.photo.cancel();
      await wait(700);
      for (const r of res)
        T(
          'hunt32-pt-frozen-' + r.key,
          r.ok,
          !running
            ? '光追没在跑，测不到'
            : r.name +
                (r.threw
                  ? '：抛错 ' + r.threw
                  : !r.same
                    ? '：场景被改了'
                    : /取消/.test(r.msg)
                      ? '：拒接，提示「' + r.msg.slice(0, 26) + '…」'
                      : '：没改，但也没说为什么（toast「' + r.msg + '」）')
        );
      // 对照组：光追停了之后撤销照常（挡的是「光追进行中」，不是撤销本身）
      const xU0 = state.items[0] ? state.items[0].x : NaN;
      undoStep();
      await wait(150);
      const xU1 = state.items[0] ? state.items[0].x : NaN;
      T(
        'hunt32-pt-unfrozen-undo-works',
        !three.photo && Math.abs(xU0 - xU1 - 1) < 1e-9,
        '光追停了=' + !three.photo + ' · 撤销一步后 x ' + xU0.toFixed(2) + '→' + xU1.toFixed(2) + '（期望退 1ft）'
      );
      // 收尾：万一哪条没挡住（修前），把户型 / 场景拉回测试开始时，别把后面的断言拖红
      const d0 = JSON.stringify(JSON.parse(s0).d);
      if (PLAN_ID !== plan0 || JSON.stringify(DOC) !== d0) {
        for (let k = 0; PLAN_ID !== plan0 && k < 6; k++) {
          deleteCurrentPlan();
          deleteCurrentPlan();
        }
        const o = JSON.parse(s0);
        DOC = o.d;
        CEIL_H = DOC.ceilingH || CEIL_H;
        geoChanged();
      }
      state.items = [];
      selOnly(null);
      drawFurniture();
      await wait(200);
    }

    T('pt-cleanup', PT === null, PT === null ? '已释放' : '仍占用');
    T(
      'pt-quality-presets',
      !!(PT_QUALITY.draft && PT_QUALITY.normal && PT_QUALITY.fine),
      Object.keys(PT_QUALITY)
        .map((k) => PT_QUALITY[k].label + ':' + PT_QUALITY[k].spp + 'spp')
        .join(' ')
    );
  } catch (e) {
    log.push('EXC ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
  }
  log.push('ERRS: ' + JSON.stringify(window.__EPT.slice(0, 6)));
  const pre = document.createElement('pre');
  pre.id = 'tpt';
  pre.textContent = log.join('\n');
  document.body.appendChild(pre);
}
