#!/usr/bin/env node
/* E21 可见 E2E：headful Chrome + CDP 真实输入（trusted pointer / 真实键盘 / 真实刷新）
 *
 * 与 bench 的分工（AGENTS §3）：
 *   bench  = 断言密度（headless、合成 PointerEvent、虚拟时间、可 CI 跑 700+ 条）
 *   e2e    = 真实用户路径（headful、真实鼠标键盘、真实时间、真实刷新、人可看着）
 * 为什么需要它：bench 的 dispatchEvent 是 untrusted 事件、不经过浏览器输入管线，
 * 也不会触发 pointer capture / hover / focus / 真实 dblclick / 真实文件选择 / 页面刷新。
 *
 * 用法：
 *   node scripts/e2e.mjs                    headful（人可看着），默认两个入口：dist/planner + dist/app
 *   node scripts/e2e.mjs --flow=units       只跑一条（逗号分隔可跑几条）
 *   node scripts/e2e.mjs --fast             不减速（CI / 快速回归）
 *   node scripts/e2e.mjs --public           只跑公开入口 dist/app.html（generic 户型）
 *   node scripts/e2e.mjs --entry=all        四个入口全跑：dist/planner · dist/app · planner.html · app.html
 *   node scripts/e2e.mjs --entry=src-app    只跑入库的源文件 app.html（外链 lib/，generic 户型）
 *   node scripts/e2e.mjs --ci               headless=new + swiftshader + fast + 入口 dist/app.html + app.html
 *   node scripts/e2e.mjs --scenes           只跑住户场景（scripts/scene-flows.mjs：五套真实户型）；--profile=a 换一个 profile 目录、配 --port 可以几条同时跑
 *   node scripts/e2e.mjs --ci --shard=2/8   只跑第 2 份（共 8 份）
 * 产物（全部 gitignore）：work/e2e/report.html（逐步截图 + 断言，人可审）、log.json、shots/
 */
import { PNG } from 'pngjs';
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../..');
const argv = process.argv.slice(2);
const has = (k) => argv.some((a) => a === k || a.startsWith(k + '='));
const val = (k, d) => {
  const a = argv.find((x) => x.startsWith(k + '='));
  return a ? a.slice(k.length + 1) : d;
};
const CI = has('--ci');
const FAST = CI || has('--fast');
const PUBLIC = CI || has('--public');
const KEEP_STATE = has('--keep-state'); // 调试用：保留上一个 flow 的状态
const ONLY = val('--flow', null);
const SPEED = Number(val('--speed', FAST ? 0 : 620)); // 每步之间给人眼留出时间
const PORT = Number(val('--port', 9411));
const TAG = val('--profile', ''); // 几个进程同时跑时各用各的 profile 与产物目录
const PROFILE = join(root, 'work', 'e2e-profile' + (TAG && '-' + TAG));
const OUT = join(root, 'work', 'e2e', TAG);
const SHOTS = join(OUT, 'shots');
const CHROME_MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_CI = process.env.CHROME || process.env.CHROME_BIN || '/usr/bin/chromium-browser';

/* 入口口径（E18：一个事实来源 app.html → 两个入口）。
   默认跑「两个入口都跑」——同一套流程在个人入口与公开入口上各跑一遍，
   换户型就坏的断言当场暴露（bench 的 source/dist/dist-generic 三份同理）。
   --entry= 可指定：planner | app | src-planner | src-app | both | all（逗号可组合） */
const ENTRY_ALIAS = {
  planner: ['dist/planner.html'],
  app: ['dist/app.html'],
  'src-planner': ['planner.html'],
  'src-app': ['app.html'],
  both: ['dist/planner.html', 'dist/app.html'],
  all: ['dist/planner.html', 'dist/app.html', 'planner.html', 'app.html'],
};
function resolveEntries() {
  const raw = val('--entry', null) || (CI ? 'app,src-app' : PUBLIC ? 'app' : 'both');
  const out = [];
  for (const part of String(raw).split(',')) {
    const k = part.trim();
    if (!k) continue;
    const list = ENTRY_ALIAS[k];
    if (!list) {
      console.error('--entry 不认识：' + k + '（可选 ' + Object.keys(ENTRY_ALIAS).join(' | ') + '）');
      process.exit(2);
    }
    for (const e of list) if (!out.includes(e)) out.push(e);
  }
  return out;
}
const ENTRIES = resolveEntries();

function chromeArgs(entryPath) {
  const a = [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    // 不让 Chrome 自己开自己的页面（实测 headless=new 下它开过 chrome://settings/help，
    // 那张标签会把我们的页面挤成后台，输入事件的确认就回不来）
    '--disable-component-update',
    '--disable-background-networking',
    '--disable-features=SigninPromo,DesktopFirstRun',
    '--allow-file-access-from-files',
    '--window-size=1500,1000',
    '--window-position=60,60',
  ];
  if (CI) a.push('--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu');
  a.push('file://' + entryPath);
  return a;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runEntry(entry) {
  const entryPath = join(root, entry);
  const slug = entry.replace(/[^A-Za-z0-9._-]/g, '_');
  rmSync(PROFILE, { recursive: true, force: true }); // 每个入口一个干净 profile
  mkdirSync(SHOTS, { recursive: true });

  const bin = process.env.CHROME_BIN || (CI ? CHROME_CI : CHROME_MAC);
  const proc = spawn(bin, chromeArgs(entryPath), { stdio: ['ignore', 'pipe', 'pipe'] });
  const chromeLog = [];
  proc.stdout.on('data', (d) => chromeLog.push(String(d)));
  proc.stderr.on('data', (d) => chromeLog.push(String(d)));
  let exited = null;
  let firstRunSeen = false;
  proc.on('exit', (code, sig) => {
    exited = { code, sig };
  });

  // 等 DevTools 端点（并确认它就是我们刚启动的那个页面）
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(250);
    if (exited) break;
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const j = await r.json();
      const p = j.find((t) => t.type === 'page' && t.url.includes('/work/e2e') === false && t.url.endsWith(entry));
      if (p) target = p;
    } catch {
      /* 还没起来 */
    }
  }
  if (!target) {
    console.error('无法连上 DevTools（Chrome 没起来或端口被占）');
    console.error(chromeLog.join('').slice(-1200));
    proc.kill('SIGKILL');
    process.exit(2);
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('CDP WebSocket 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  const events = [];
  let keepFirstRun = false;
  const dismissFirstRun = async () => {
    try {
      const seen = await Promise.race([
        (async () => {
          const r = await cdp('Runtime.evaluate', {
            expression:
              `(()=>{const e=document.querySelector('#firstRun'); if(!e) return false;` +
              `const cs=getComputedStyle(e); if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0) return false;` +
              `const r=e.getBoundingClientRect(); return r.width>=8&&r.height>=8;})()`,
            returnByValue: true,
          });
          return !!(r.result && r.result.value);
        })(),
        sleep(1500).then(() => false),
      ]);
      firstRunSeen = firstRunSeen || seen;
      if (seen) {
        await cdp('Runtime.evaluate', {
          expression: `(()=>{const b=document.querySelector('#frStart'); if(b) b.click();})()`,
          returnByValue: true,
        });
        await sleep(200);
      }
      return seen;
    } catch {
      return false;
    }
  };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.method + ': ' + m.error.message));
      else res(m.result);
    } else if (m.method) {
      events.push(m);
      if (m.method === 'Page.javascriptDialogOpening') handleDialog(m.params);
      // 页面自己没了（渲染进程崩 / 被系统杀）：当场说清楚，不然后面只看得到「等待超时」「Not attached」
      if (/targetCrashed|Inspector\.detached/.test(m.method))
        console.log(
          `  CRASH ${m.method} ${JSON.stringify(m.params || {})} · Chrome 最后说：${chromeLog
            .join('')
            .split('\n')
            .filter((l) => /ERROR|FATAL|memory|crash|GPU/i.test(l))
            .slice(-4)
            .join(' ¦ ')
            .slice(0, 900)}`
        );
    }
  };

  /* 真实 confirm()/alert()：headless bench 里这类弹窗会把页面永久卡死（AGENTS §5.1），
     真实浏览器里它是一次**用户确认**。E2E 记录它出现过（这是 UX 断言），再代为应答。 */
  let dialogMode = 'accept';
  const dialogLog = [];
  const handleDialog = (p) => {
    dialogLog.push({ type: p.type, message: p.message });
    console.log(`  DIALOG ${p.type}: ${String(p.message).slice(0, 90)}`);
    const accept = dialogMode === 'accept';
    dialogMode = 'accept';
    cdp('Page.handleJavaScriptDialog', { accept, promptText: accept ? p.defaultPrompt || '' : undefined }).catch(
      () => {}
    );
  };
  /* 每个 CDP 调用都必须能失败。实测：headless=new 下 Chrome 会自己在同一个 profile 里开一张额外页面
     （chrome://settings/help），我们的页面变成后台标签后 Chrome 不再给它提交帧，
     `Input.dispatchMouseEvent` 的确认就永远不回来 —— 驱动挂在第一个滚轮调用上 8 分钟、CPU 0%，
     而页面本身对 `Runtime.evaluate` / `Page.captureScreenshot` 完全响应。
     挂死的调用必须报错并指名方法，不能把整个 CI 步骤挂到 job 超时。 */
  const cdp = (method, params = {}, ms = 30000) =>
    new Promise((res, rej) => {
      const id = ++seq;
      const done = (fn) => (v) => {
        clearTimeout(timer);
        fn(v);
      };
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        rej(new Error(`CDP 调用超时（${method}，${ms}ms）——页面可能不是前台标签，或已停止提交帧`));
      }, ms);
      pending.set(id, { res: done(res), rej: done(rej) });
      ws.send(JSON.stringify({ id, method, params }));
    });

  /* 额外页面会把我们的页面挤成后台标签（见上）。每张流程开头把它关掉。 */
  const ensureSingleTab = async () => {
    try {
      // 自己的 targetId 要从这个会话里问（/json/list 的 id 与 Target 域的 targetId 实测可以不一致，
      // 拿错的那个就会把自家页面关掉）；再加一道保险：URL 是我们入口的绝不关。
      const me = await cdp('Target.getTargetInfo', {}, 8000);
      const myId = me && me.targetInfo && me.targetInfo.targetId;
      const r = await cdp('Target.getTargets', {}, 8000);
      const others = (r.targetInfos || []).filter(
        (x) => x.type === 'page' && x.targetId !== myId && !String(x.url || '').endsWith(entry)
      );
      for (const o of others) {
        await cdp('Target.closeTarget', { targetId: o.targetId }, 8000).catch(() => {});
      }
      if (others.length) console.log(`  关掉 ${others.length} 张额外页面（${others.map((o) => o.url).join(', ')}）`);
    } catch {
      /* Target 域读不到就算了：cdp 超时是兜底 */
    }
  };

  await cdp('Page.enable');
  await cdp('Inspector.enable');
  await cdp('Runtime.enable');
  await cdp('DOM.enable');
  const DL = join(OUT, 'downloads');
  mkdirSync(DL, { recursive: true });
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });

  /* ---------- 测试 API ---------- */
  let vpChanged = false; // S28d：流程换过视口 → 结束时换回 1500×1000
  const results = [];
  let shotNo = 0;
  let currentFlow = null;
  let currentStep; // 每个 flow 开头重置；catch 里读它定位「停在哪一步」
  let failures = 0;

  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails.exception
        ? r.exceptionDetails.exception.description || r.exceptionDetails.exception.value
        : r.exceptionDetails.text;
      throw new Error('页面内表达式异常: ' + String(d).slice(0, 300));
    }
    return r.result ? r.result.value : undefined;
  };

  const banner = async (text) => {
    await ev(
      `(()=>{let d=document.getElementById('__e2e');
        if(!d){d=document.createElement('div');d.id='__e2e';
          d.style.cssText='position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:2147483647;\\
            pointer-events:none;background:#ffd45e;color:#111;font:600 15px/1.35 system-ui;padding:7px 14px;\\
            border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.5);max-width:70vw';
          document.body.appendChild(d);}
        d.textContent=${JSON.stringify(text)};return true})()`
    );
  };

  const shot = async (label) => {
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    const name = String(++shotNo).padStart(3, '0') + '-' + slug + '-' + label.replace(/[^A-Za-z0-9._-]/g, '_') + '.png';
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
    return name;
  };

  /* 人眼可见性第三层探针（AGENTS §8.4）：截一块屏幕区域，数「看起来是红色」的像素占比。
     elementFromPoint 量不到 pointer-events:none 的叠加层（比如被挡住的点位的红晕），像素才是用户看到的东西。 */
  const redRatio = async (rect) => {
    const clip = {
      x: Math.max(0, rect.x),
      y: Math.max(0, rect.y),
      width: Math.max(1, rect.w),
      height: Math.max(1, rect.h),
      scale: 1,
    };
    const r = await cdp('Page.captureScreenshot', { format: 'png', clip });
    const png = PNG.sync.read(Buffer.from(r.data, 'base64'));
    let red = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const R = png.data[i],
        G = png.data[i + 1],
        B = png.data[i + 2];
      if (R > 170 && G < 120 && B < 120 && R - G > 70) red++;
    }
    return red / (png.width * png.height);
  };

  /* 一块屏幕区域的平均颜色（判断「这块地方的颜色真的变了」用） */
  const meanColor = async (rect) => {
    const clip = {
      x: Math.max(0, rect.x),
      y: Math.max(0, rect.y),
      width: Math.max(1, rect.w),
      height: Math.max(1, rect.h),
      scale: 1,
    };
    const r = await cdp('Page.captureScreenshot', { format: 'png', clip });
    const png = PNG.sync.read(Buffer.from(r.data, 'base64'));
    let R = 0,
      G = 0,
      B = 0;
    const n = png.width * png.height;
    for (let i = 0; i < png.data.length; i += 4) {
      R += png.data[i];
      G += png.data[i + 1];
      B += png.data[i + 2];
    }
    return [R / n, G / n, B / n];
  };

  const t = {
    get flow() {
      return currentFlow;
    },
    redRatio,
    meanColor,
    async step(label, note) {
      currentStep = label;
      await banner(`${currentFlow} · ${label}${note ? ' — ' + note : ''}`);
      if (SPEED) await sleep(SPEED);
      return label;
    },
    async done(label, note) {
      currentStep = label;
      await banner(`${currentFlow} · ${label}${note ? ' — ' + note : ''}`);
      if (SPEED) await sleep(SPEED);
    },
    assert(name, cond, detail) {
      const ok = !!cond;
      if (!ok) failures++;
      results.push({ flow: currentFlow, kind: 'assert', name, ok, detail: detail == null ? '' : String(detail) });
      console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail != null ? ' | ' + detail : ''}`);
      return ok;
    },
    info(name, detail) {
      results.push({ flow: currentFlow, kind: 'info', name, ok: true, detail: String(detail) });
      console.log(`  INFO ${name} | ${detail}`);
    },
    eval: ev,
    /** 3D 场景会异步重建（three 会短暂为 null）：读它要带重试 */
    async evalRetry(expr, ms = 15000, why = 'evalRetry') {
      const t0 = Date.now();
      for (;;) {
        try {
          const v = await ev(expr);
          if (v !== undefined && v !== null) return v;
        } catch {
          /* 场景正在重建 */
        }
        if (Date.now() - t0 > ms) throw new Error(why + '：读取失败（' + ms + 'ms）');
        await sleep(300);
      }
    },
    async waitFor(expr, ms = 8000, why = expr) {
      const t0 = Date.now();
      for (;;) {
        let v;
        try {
          // Boolean() 包一层：表达式返回对象（如 THREE.Scene）时 returnByValue 序列化不了，
          // 直接取会拿到 undefined → 明明成立却永远等不到
          v = await ev(`(()=>{try{return Boolean(${expr})}catch(e){return false}})()`);
        } catch {
          v = false;
        }
        if (v) return true;
        if (Date.now() - t0 > ms) throw new Error('等待超时（' + ms + 'ms）：' + why);
        await sleep(120);
      }
    },
    async reload() {
      await cdp('Page.reload', { ignoreCache: true });
      await t.waitForReady();
    },
    /** 干净存档起步：清 localStorage + IndexedDB 再重载（流程之间 / 运行之间都确定） */
    async freshState() {
      await cdp('Runtime.evaluate', {
        expression: `(()=>{try{localStorage.clear()}catch(e){}try{indexedDB.deleteDatabase('miniden-planner')}catch(e){}})()`,
        awaitPromise: true,
      });
      await cdp('Page.reload', { ignoreCache: true });
      await t.waitForReady();
    },
    async waitForReady() {
      await t.waitFor(
        `(()=>{try{return !!(window.MINIDEN_STORE && typeof state!=='undefined' && document.querySelector('#svg2d')
          && document.querySelectorAll('.catCard').length>0 && document.querySelector('#totals'));}catch(e){return false}})()`,
        /* 软件 GL（CI / --ci）下大户型进 3D 主线程要占二十秒上下，紧接着刷新得等那批 GPU 活做完；机器满载时 20s 不够
           （2026-12-26 实测：同一步有显卡时 0.15s，软件 GL 空载 0.5–1s、四路并行时超过 20s）。真卡死照样会红 */
        CI ? 90000 : 20000,
        '页面就绪'
      );
      // 目录缩略图同步渲完（#ui 态之外靠 IO，这里等它渲出若干张再往下走）
      await t
        .waitFor(`document.querySelectorAll('.catCard .ph.has').length>=1`, 12000, '目录缩略图首张渲出')
        .catch(() => {});
      // E26 首次引导卡：干净 profile 首次打开会出现，它会盖住画布中心。
      // 默认替流程把它关掉（否则每条流程的点击都打在卡上）；
      // 要验这张卡本身的流程先置 t.keepFirstRun = true，自己处理它。
      if (!keepFirstRun) await dismissFirstRun();
      else keepFirstRun = false;
    },
    /** E26：首次引导卡现在是否可见（不自动关时用它读） */
    async firstRunVisible() {
      return await ev(
        `(()=>{const e=document.querySelector('#firstRun'); if(!e) return false;
          const cs=getComputedStyle(e); if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0) return false;
          const r=e.getBoundingClientRect(); return r.width>=8 && r.height>=8;})()`
      );
    },
    get keepFirstRun() {
      return keepFirstRun;
    },
    set keepFirstRun(v) {
      keepFirstRun = !!v;
    },
    async rectOf(sel) {
      const r = await ev(
        `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;
          const b=e.getBoundingClientRect();
          if(b.width<1||b.height<1)return null;
          return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height,text:(e.textContent||'').trim().slice(0,60)};})()`
      );
      if (!r) throw new Error('元素不可见或不存在: ' + sel);
      return r;
    },
    /** 户型坐标（ft）→ 屏幕坐标：与 bench 的 SPT 同一套映射，但走真实 CTM */
    async planPoint(fx, fy) {
      const p = await ev(
        `(()=>{const s=document.querySelector('#svg2d');const ctm=s.getScreenCTM();if(!ctm)return null;
          const q=new DOMPoint(${fx}*S, ${fy}*S).matrixTransform(ctm);return {x:q.x,y:q.y};})()`
      );
      if (!p) throw new Error('svg2d 屏幕 CTM 取不到');
      return p;
    },
    async mouse(type, x, y, extra) {
      await cdp('Input.dispatchMouseEvent', Object.assign({ type, x: Math.round(x), y: Math.round(y) }, extra || {}));
    },
    /** F3（facelift）：目标在一个关着的下拉菜单里 → 先真实点开它的按钮（文件 ▾ / 户型 ▾ / 楼层 ▾ / 方案 ▾ / ⚙ / ? / 场景 / 底图） */
    async openMenuFor(sel) {
      for (let k = 0; k < 2; k++) {
        const opener = await ev(
          `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e || typeof MENUS==='undefined') return null;
            const m=e.closest('.menu,#layPanel'); if(!m || getComputedStyle(m).display!=='none') return null;
            const id=Object.keys(MENUS).find(x=>document.querySelector(MENUS[x])===m); return id ? '#'+id : null;})()`
        );
        if (!opener) {
          // F1：工具按钮在另一个分区的工具组里 → 先点那个分区（装修 / 改户型）；F4：清单 / 检视在右栏另一个标签页 → 先点那个标签
          const area = await ev(
            `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e || e.offsetParent) return null;
              if(e.closest('#decoToolSeg')) return '#modeDeco'; if(e.closest('#wtoolSeg')) return '#btnWallEdit';
              if(e.closest('#tabListPane')) return '#tabList'; if(e.closest('#tabInspPane')) return '#tabInsp'; return null;})()`
          );
          if (area) {
            await t.click(area);
            await sleep(80);
          }
          return;
        }
        await t.click(opener);
        await sleep(80);
      }
    },
    /* 目录里同款不同色是一张卡（S31-2）：要的那个颜色没显示就真点它的色点（藏在「+N」里先点开），返回这张卡的选择器 */
    async pickCard(ref, why = ref) {
      const card = `.catCard:has(.ph[data-thumb="${ref}"])`;
      const id = JSON.stringify(ref);
      await t.waitFor(
        `[...document.querySelectorAll('.catCard .ph')].some(e=>catSameGroup(e.dataset.thumb, ${id}))`,
        8000,
        '目录里有 ' + why
      );
      if (!(await t.eval(`!!document.querySelector(${JSON.stringify(card)})`))) {
        const dot = `.catCard .vd[data-v="${ref}"]`;
        if (!(await t.eval(`!!document.querySelector(${JSON.stringify(dot)})`))) {
          const cur = await t.eval(
            `[...document.querySelectorAll('.catCard .ph')].find(e=>catSameGroup(e.dataset.thumb, ${id})).dataset.thumb`
          );
          await t.click(`.catCard:has(.ph[data-thumb="${cur}"]) .vdMore`);
        }
        await t.click(dot);
        await t.waitFor(`!!document.querySelector(${JSON.stringify(card)})`, 4000, '卡片换成 ' + ref);
      }
      return card;
    },
    async click(target, opt = {}) {
      if (typeof target === 'string') await t.openMenuFor(target);
      const p = typeof target === 'string' ? await t.rectOf(target) : target;
      if (typeof target === 'string') {
        // 遮挡检查（AGENTS §8.4 三层探针的几何 + 遮挡两层）：
        // 目标中点上最上层的必须是它自己（或它的祖先/后代），否则先滚进视野再试一次。
        const probe = () =>
          t.eval(
            `(()=>{const e=document.elementFromPoint(${p.x},${p.y});const w=document.querySelector(${JSON.stringify(target)});
              if(!e||!w)return 'missing';
              // 只接受「这个点真的打在目标本身或它的子孙上」；
              // 返回祖先容器 = 目标被裁剪/滚出可视区了（rect 还在但看不见）
              if(e===w||w.contains(e))return 'ok';
              return '被盖：最上层=' + (e.id || e.className || e.tagName) + ' 目标=' + (w.id || w.className);})()`
          );
        let st = await probe();
        if (st !== 'ok') {
          await t.eval(
            `document.querySelector(${JSON.stringify(target)}).scrollIntoView({block:'center',inline:'nearest'})`
          );
          await sleep(150);
          const p2 = await t.rectOf(target);
          p.x = p2.x;
          p.y = p2.y;
          st = await probe();
          if (st !== 'ok') throw new Error('点击目标不可达：' + target + ' → ' + st);
        }
      }
      await t.mouse('mouseMoved', p.x, p.y);
      const cc = opt.double ? 2 : 1;
      await t.mouse('mousePressed', p.x, p.y, { button: 'left', buttons: 1, clickCount: cc });
      await t.mouse('mouseReleased', p.x, p.y, { button: 'left', buttons: 0, clickCount: cc });
      if (SPEED) await sleep(Math.min(SPEED, 260));
      return p;
    },
    async drag(from, to, opt = {}) {
      const a = typeof from === 'string' ? await t.rectOf(from) : from;
      const b = typeof to === 'string' ? await t.rectOf(to) : to;
      await t.mouse('mouseMoved', a.x, a.y);
      await t.mouse('mousePressed', a.x, a.y, { button: 'left', buttons: 1, clickCount: 1 });
      const steps = opt.steps || 12;
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        await t.mouse('mouseMoved', a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, { button: 'left', buttons: 1 });
        if (SPEED) await sleep(24);
      }
      await t.mouse('mouseReleased', b.x, b.y, { button: 'left', buttons: 0, clickCount: 1 });
      if (SPEED) await sleep(Math.min(SPEED, 300));
    },
    async key(key, code, vk, mods) {
      const base = {
        key,
        code: code || key,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
        ...(mods ? { modifiers: mods } : {}),
      };
      /* 真实键盘的回车 keyDown 带 text "\r"（会产生 keypress）；不带的话 Blink 不会在回车时给
         文本 / 数字框补发 change —— 驱动发的是一个真键盘发不出来的回车（S14 实测：探针页
         无 text → change 0 次，带 text → 1 次）。 */
      const text = key === 'Enter' && !mods ? { text: '\r', unmodifiedText: '\r' } : {};
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...text });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      if (SPEED) await sleep(120);
    },
    /** 只按下 / 只松开（室内走路这类「按着才生效」的键：中间可以读状态） */
    async keyDown(key, code, vk, mods) {
      await cdp('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code: code || key,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
        ...(mods ? { modifiers: mods } : {}),
      });
    },
    async keyUp(key, code, vk, mods) {
      await cdp('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code: code || key,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
        ...(mods ? { modifiers: mods } : {}),
      });
    },
    async type(sel, text) {
      await t.openMenuFor(sel);
      const r = await t.rectOf(sel);
      await t.click({ x: r.x, y: r.y });
      // 先清空：Input.insertText 是在光标处**插入**，不清空就会接在旧值后面
      await ev(
        `(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()`
      );
      await ev(`document.querySelector(${JSON.stringify(sel)}).focus()`);
      await cdp('Input.insertText', { text });
      await ev(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new Event('input',{bubbles:true}))`);
      if (SPEED) await sleep(Math.min(SPEED, 300));
    },
    /** 真实文件选择：把文件塞进 <input type=file>（走站点自己的 change 处理） */
    async setFiles(sel, paths) {
      const doc = await cdp('DOM.getDocument', { depth: -1 });
      const q = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel });
      if (!q.nodeId) throw new Error('找不到 file input: ' + sel);
      await cdp('DOM.setFileInputFiles', { files: paths, nodeId: q.nodeId });
      if (SPEED) await sleep(Math.min(SPEED, 400));
    },
    async shot(label) {
      return await shot(label);
    },
    /** S28d：原样转发一个 CDP 调用（触摸 / 区域设置这类驱动没有封装的输入） */
    cdp,
    /** S28d：换视口尺寸（1280 / 1440 / 1920 三种宽度逐个量）；流程结束时驱动自动换回 1500×1000 */
    async viewport(w, h) {
      vpChanged = !(w === 1500 && h === 1000);
      await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(150);
    },
    /** S28d：真实滚轮（CDP mouseWheel；modifiers：Alt 1 · Ctrl 2 · Meta 4 · Shift 8） */
    async wheel(x, y, dx, dy, mods) {
      await cdp('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: Math.round(x),
        y: Math.round(y),
        deltaX: dx,
        deltaY: dy,
        ...(mods ? { modifiers: mods } : {}),
      });
    },
    /** S28d：真实触摸（Input.dispatchTouchEvent：touchStart / touchMove / touchEnd，points = [{x, y, id}]） */
    async touch(type, points) {
      await cdp('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p) => ({
          x: Math.round(p.x),
          y: Math.round(p.y),
          id: p.id,
          radiusX: 4,
          radiusY: 4,
          force: 1,
        })),
      });
    },
    get speed() {
      return SPEED;
    },
    /** 下一次 confirm() 选「取消」（默认「确定」） */
    dialog(mode) {
      dialogMode = mode;
    },
    get dialogs() {
      return dialogLog.slice();
    },
    downloads: DL,
    /** 真实导入用的 DXF（仓库自带 fixture，无个人数据） */
    fixtureDxf: [join(root, 'tests', 'fixtures', 'apartment-mm.dxf')],
    /** 真实导入用的目录包（仓库自带的示例包，无个人数据） */
    fixturePack: [join(root, 'examples', 'packs', 'demo-side-tables.json')],
    fixtureLayout: [join(root, 'examples', 'layouts', 'demo-layout.json')],
    /** 把这一页切到前台（后台标签不提交帧，Input.dispatchMouseEvent 的确认就回不来；两个标签页的流程每次动手前先切） */
    async front() {
      await cdp('Page.bringToFront');
      await sleep(150);
    },
    /** S28b 复核 R1-05：同一个 profile 再开一个标签页（同一个入口），给多标签页流程用。
       返回一个精简的驱动：eval / waitFor / click（真实鼠标 + 遮挡检查）/ reload / front / close。
       每条流程开头的 ensureSingleTab 会把它关掉；流程自己也要 close。 */
    async openTab() {
      const url = await ev('location.href');
      const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
      let info = null;
      for (let i = 0; i < 40 && !info; i++) {
        await sleep(150);
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        info = list.find((x) => x.id === targetId) || null;
      }
      if (!info) throw new Error('第二个标签页没开出来');
      const ws2 = new WebSocket(info.webSocketDebuggerUrl);
      await new Promise((res, rej) => {
        ws2.onopen = res;
        ws2.onerror = () => rej(new Error('第二个标签页的 CDP 连不上'));
      });
      let n = 0;
      const pend = new Map();
      ws2.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.method === 'Page.javascriptDialogOpening')
          call('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
        if (d.id && pend.has(d.id)) {
          const f = pend.get(d.id);
          pend.delete(d.id);
          if (d.error) f.rej(new Error(d.error.message));
          else f.res(d.result);
        }
      };
      const call = (method, params = {}, ms = 30000) =>
        new Promise((res, rej) => {
          const id = ++n;
          const timer = setTimeout(() => {
            if (!pend.has(id)) return;
            pend.delete(id);
            rej(new Error(`第二个标签页 CDP 调用超时（${method}）`));
          }, ms);
          pend.set(id, {
            res: (v) => {
              clearTimeout(timer);
              res(v);
            },
            rej: (e) => {
              clearTimeout(timer);
              rej(e);
            },
          });
          ws2.send(JSON.stringify({ id, method, params }));
        });
      const ev2 = async (expression) => {
        const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails)
          throw new Error('第二个标签页表达式异常: ' + String(r.exceptionDetails.text).slice(0, 200));
        return r.result ? r.result.value : undefined;
      };
      const tab = {
        eval: ev2,
        async waitFor(expr, ms = 8000, why = expr) {
          const t0 = Date.now();
          for (;;) {
            let v;
            try {
              v = await ev2(`(()=>{try{return Boolean(${expr})}catch(e){return false}})()`);
            } catch {
              v = false;
            }
            if (v) return true;
            if (Date.now() - t0 > ms) throw new Error('第二个标签页等待超时（' + ms + 'ms）：' + why);
            await sleep(120);
          }
        },
        async ready() {
          await tab.waitFor(
            `window.MINIDEN_STORE && typeof state!=='undefined' && document.querySelector('#svg2d') && document.querySelectorAll('.catCard').length>0`,
            20000,
            '第二个标签页就绪'
          );
          await ev2(`(()=>{const b=document.querySelector('#frStart'); if(b && b.offsetParent) b.click();})()`);
          await sleep(300);
        },
        async front() {
          await call('Page.bringToFront');
          await sleep(150);
        },
        async click(sel) {
          const r = await ev2(
            `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const b=e.getBoundingClientRect();
              if(b.width<1||b.height<1) return null; const x=b.x+b.width/2, y=b.y+b.height/2, h=document.elementFromPoint(x,y);
              return {x, y, ok: !!h && (h===e || e.contains(h)), top: h ? (h.id || h.className || h.tagName) : ''};})()`
          );
          if (!r) throw new Error('第二个标签页：元素不可见 ' + sel);
          if (!r.ok) throw new Error('第二个标签页：点击目标被盖住 ' + sel + ' → ' + r.top);
          const m = (type, extra) =>
            call(
              'Input.dispatchMouseEvent',
              Object.assign({ type, x: Math.round(r.x), y: Math.round(r.y) }, extra || {})
            );
          await m('mouseMoved');
          await m('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
          await m('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 });
          return r;
        },
        async reload() {
          await call('Page.reload', { ignoreCache: true });
          await sleep(500);
          await tab.ready();
        },
        async close() {
          try {
            ws2.close();
          } catch {
            /* 已经关了 */
          }
          await cdp('Target.closeTarget', { targetId }).catch(() => {});
        },
      };
      await call('Page.enable');
      await call('Runtime.enable');
      await call('Emulation.setDeviceMetricsOverride', {
        width: 1500,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await call('Page.bringToFront');
      await call('Page.navigate', { url });
      await sleep(500);
      await tab.ready();
      return tab;
    },
    /** 写一份临时包文件并返回路径：「第二次导入」类场景（升级 / 同版本换内容）需要真实的文件选择 */
    tmpPack(name, obj) {
      const dir = join(root, 'work', 'e2e-tmp');
      mkdirSync(dir, { recursive: true });
      const p = join(dir, name);
      writeFileSync(p, JSON.stringify(obj, null, 2));
      return [p];
    },
  };

  /* ---------- 跑流程 ---------- */
  const { FLOWS: FEATURE_FLOWS } = await import('./e2e-flows.mjs');
  const { SCENE_FLOWS } = await import('./scene-flows.mjs');
  // 场景向（真实户型 × 住户）：--scenes 只跑它们；CI 与缺省跟功能向的一起跑
  const FLOWS = has('--scenes') ? SCENE_FLOWS : FEATURE_FLOWS.concat(SCENE_FLOWS);
  // ciSkip：演示类长流程（含光追这类真 GPU 步骤）在 CI 上跑只会变慢，不会多抓住什么——
  // 同一条路径的断言密度已经在 bench 里了。本地 / 手动跑照跑。
  const pool = CI ? FLOWS.filter((f) => !f.ciSkip) : FLOWS;
  // --shard=2/8：只跑第 2 份（按次序取模分，长短流程自然打散）。CI 用它把两个入口的全套拆到几台机器上
  const [shI, shN] = val('--shard', '1/1').split('/').map(Number);
  if (!(shN >= 1 && shI >= 1 && shI <= shN)) throw new Error('--shard 要写成 i/n，例如 2/8');
  const flows = ONLY
    ? FLOWS.filter((f) => ONLY.split(',').includes(f.name))
    : pool.filter((_, i) => i % shN === shI - 1);
  if (!flows.length) {
    console.error('没有匹配的 flow（可选：' + FLOWS.map((f) => f.name).join(', ') + '）');
    ws.close();
    proc.kill('SIGKILL');
    process.exit(2);
  }

  console.log(
    'E21 E2E · ' + (CI ? 'headless(CI)' : 'headful（可看着）') + ' · 入口 ' + entry + ' · 每步 ' + SPEED + 'ms'
  );
  await t.waitForReady();

  for (const f of flows) {
    currentFlow = f.name;
    currentStep = null;
    console.log('\n— ' + f.name + (f.title ? ' · ' + f.title : ''));
    try {
      await ensureSingleTab();
      if (!KEEP_STATE) await t.freshState();
      await f.run(t);
      await shot(f.name + '_end');
      if (vpChanged) await t.viewport(1500, 1000);
    } catch (e) {
      failures++;
      results.push({
        flow: f.name,
        kind: 'error',
        name: 'flow 异常（停在步骤：' + (currentStep || '未开始') + '）',
        ok: false,
        detail: e.message,
      });
      console.log('  FAIL flow ' + f.name + ' 异常: ' + e.message);
      try {
        await shot(f.name + '_ERROR');
      } catch {
        /* 页面可能已经不可用 */
      }
      if (vpChanged) await t.viewport(1500, 1000).catch(() => {});
    }
    // 每条流程结束后真实刷新：既复位状态，也顺带验持久化路径
    if (!f.noReload) {
      try {
        await t.reload();
      } catch (e) {
        failures++;
        console.log('  FAIL 刷新复位失败: ' + e.message);
      }
    }
  }

  ws.close();
  proc.kill('SIGKILL');
  await sleep(400);
  rmSync(PROFILE, { recursive: true, force: true });

  const passed = results.filter((r) => r.kind === 'assert' && r.ok).length;
  const total = results.filter((r) => r.kind === 'assert').length;
  console.log('\n[' + entry + '] ' + passed + '/' + total + ' 断言通过 · 失败 ' + failures);
  return { entry, slug, results, passed, total, failures, shotNo };
}

/* ---------- 多入口：同一套流程逐个入口各跑一遍，合并成一份报告（E18 口径） ---------- */
async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(SHOTS, { recursive: true });

  const have = ENTRIES.filter((e) => existsSync(join(root, e)));
  for (const m of ENTRIES) if (!have.includes(m)) console.log('跳过入口（文件不存在，先 npm run build）：' + m);
  if (!have.length) {
    console.error('没有可跑的入口（先 npm run build）');
    process.exit(2);
  }

  const runs = [];
  for (const e of have) runs.push(await runEntry(e));

  const results = runs.flatMap((r) => r.results.map((x) => ({ ...x, entry: r.entry })));
  const passed = runs.reduce((a, r) => a + r.passed, 0);
  const total = runs.reduce((a, r) => a + r.total, 0);
  const failures = runs.reduce((a, r) => a + r.failures, 0);
  writeFileSync(join(OUT, 'log.json'), JSON.stringify({ entries: have, ci: CI, speed: SPEED, results }, null, 1));

  const byFlow = new Map();
  for (const r of results) {
    const k = r.entry + ' · ' + r.flow;
    if (!byFlow.has(k)) byFlow.set(k, []);
    byFlow.get(k).push(r);
  }
  const allShots = existsSync(SHOTS) ? (await import('node:fs')).readdirSync(SHOTS) : [];
  let html =
    `<!doctype html><meta charset="utf-8"><title>MiniDen E2E 报告</title>` +
    `<style>body{background:#12151a;color:#e8e6e1;font:14px/1.5 system-ui;margin:24px}` +
    `h1{font-size:20px} h2{margin:26px 0 8px;font-size:15px;color:#9fb3c8}` +
    `.a{padding:6px 10px;border-left:4px solid #26e0a8;margin:4px 0;background:#181c22}` +
    `.a.f{border-color:#e05656;background:#241a1c} .i{border-color:#7fb8ff;opacity:.85}` +
    `img{max-width:520px;border:1px solid #2a2f36;margin:6px 8px 6px 0;vertical-align:top}` +
    `pre{white-space:pre-wrap;margin:0;font:12px/1.4 ui-monospace}</style>` +
    `<h1>E2E 报告 · 入口 ${have.join(' + ')} · ${CI ? 'CI(headless)' : 'headful'}</h1>` +
    `<p>断言 ${passed}/${total} 通过 · 失败 ${failures} · 截图 ${runs.reduce((a, r) => a + r.shotNo, 0)} 张 · 每步 ${SPEED}ms</p>`;
  for (const r of runs) {
    html += `<p><b>${r.entry}</b>：${r.passed}/${r.total} 通过 · 失败 ${r.failures}</p>`;
  }
  for (const [flow, rows] of byFlow) {
    html += `<h2>${flow}</h2>`;
    for (const r of rows) {
      const cls = r.kind === 'info' ? 'i' : r.ok ? 'a' : 'a f';
      html += `<div class="${cls}">${r.ok ? 'PASS' : r.kind === 'info' ? 'INFO' : 'FAIL'} ${r.name}<pre>${(r.detail || '').replace(/</g, '&lt;')}</pre></div>`;
    }
    const run = runs.find((x) => x.entry === rows[0].entry);
    const key = run.slug + '-' + rows[0].flow.replace(/[^A-Za-z0-9._-]/g, '_');
    for (const n of allShots.filter((n) => n.includes(key))) html += `<img src="shots/${n}" alt="${n}">`;
  }
  writeFileSync(join(OUT, 'report.html'), html);

  console.log('\nE2E 合计: ' + passed + '/' + total + ' 断言通过 · 失败 ' + failures + ' · 入口 ' + have.join(' + '));
  console.log('报告：file://' + join(OUT, 'report.html'));
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error('E2E 驱动失败: ' + e.message);
  process.exit(2);
});
