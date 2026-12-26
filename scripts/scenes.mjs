#!/usr/bin/env node
/* 真实户型场景：装进页面 → 平面图截图 → 按实拍机位出 3D 图 → 与照片并排（照片只在本地 private/scenes/<id>/）。
   用法：node scripts/scenes.mjs <场景 id> [--pt]（--pt = 光追出图，慢）  产物：work/scenes/<id>/（gitignore） */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../..');
const id = process.argv[2];
const PT = process.argv.includes('--pt');
const scene = (await import(pathToFileURL(join(root, 'scenes', id + '.mjs')).href)).default;
const out = join(root, 'work', 'scenes', id);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prof = mkdtempSync(join(tmpdir(), 'scene-'));
const CH = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(
  CH,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + prof,
    '--window-size=1680,1050',
    '--allow-file-access-from-files',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  { stdio: 'ignore', detached: true }
);
const stop = (code) => {
  try {
    process.kill(-chrome.pid, 'SIGKILL');
  } catch {
    /* 已经退了 */
  }
  rmSync(prof, { recursive: true, force: true, maxRetries: 5 });
  process.exit(code);
};
setTimeout(() => (console.error('scenes: 死线到了'), stop(124)), 900000).unref();
process.on('uncaughtException', (e) => (console.error(e), stop(1)));
process.on('unhandledRejection', (e) => (console.error(e), stop(1)));

let port = 0;
for (let k = 0; k < 100 && !port; k++) {
  await sleep(150);
  if (existsSync(join(prof, 'DevToolsActivePort')))
    port = +readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0];
}
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pend = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown')
    console.log('PAGE ERROR', d.params.exceptionDetails.exception?.description?.slice(0, 300));
  if (pend.has(d.id)) {
    pend.get(d.id)(d);
    pend.delete(d.id);
  }
};
const cdp = (method, params = {}) =>
  new Promise((res, rej) => {
    pend.set(++seq, (d) => (d.error ? rej(new Error(method + ' ' + d.error.message)) : res(d.result)));
    ws.send(JSON.stringify({ id: seq, method, params }));
  });
const ev = async (expression) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const shot = async (file, clip) => {
  const s = await cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  writeFileSync(join(out, file), Buffer.from(s.data, 'base64'));
};
await cdp('Runtime.enable');
await cdp('Page.navigate', { url: pathToFileURL(join(root, 'app.html')).href });
await sleep(3000);

const payload = {
  miniden: 'backup',
  doc: scene.doc,
  furniture: { items: scene.items.map((i, k) => ({ uid: k + 1, ...i })), customCat: scene.customCat || [], unit: 'ft' },
};
const rep = await ev(`(async()=>{
  const cr=document.querySelector('#firstRun'); if(cr) cr.style.display='none';
  const r=importDocFromJSON(${JSON.stringify(JSON.stringify(payload))});
  if(r.errs.length) return {errs:r.errs.slice(0,8)};
  applyImportedDoc(r.doc, {furniture:r.furniture});
  setView('2d'); fit2DToContent(); await new Promise(f=>setTimeout(f,500));
  return {fixed:r.fixed, items:state.items.length, levels:(DOC.levels||[]).map(l=>l.id), rooms:effRooms().map(x=>[x.label, x.poly?+(Math.abs(x.poly.reduce((s,p,i,a)=>{const q=a[(i+1)%a.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2).toFixed(1):null])};
})()`);
console.log(JSON.stringify(rep));
if (rep.errs) stop(1);
/* 逐层：平面图截图 + 房间净面积合计 / 外轮廓毛面积 + 标红的家具和洁具（为什么红） */
const planCheck = async (file, lv) => {
  const r = await ev(`(async()=>{
    ${lv ? `switchLevel(${JSON.stringify(lv)}, true); fit2DToContent();` : ''} await new Promise(f=>setTimeout(f,400));
    const A=(P)=>P?Math.abs(P.reduce((s,p,i,a)=>{const q=a[(i+1)%a.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2:0;
    return {net:+effRooms().reduce((s,x)=>s+A(x.poly),0).toFixed(0), gross:+A(floorPts()).toFixed(0),
      red:[...furnWhy].map(([u,w])=>{const i=state.items.find(x=>x.uid===u);return i.ref+' @'+i.x.toFixed(1)+','+i.y.toFixed(1)+' '+w.join('+');}),
      warn:[...furnWarn].map(([u,w])=>state.items.find(x=>x.uid===u).ref+' '+w.join('+')),
      fixtureClash:document.querySelectorAll('.fxClashBox').length};
  })()`);
  console.log(`${file} 净 ${r.net} / 毛 ${r.gross} sq ft${r.fixtureClash ? ` · 洁具重叠 ${r.fixtureClash}` : ''}`);
  for (const t of r.red) console.log('  红：' + t);
  for (const t of r.warn) console.log('  黄：' + t);
  await shot(file);
};
for (const [n, got, want] of scene.dims)
  console.log(`${n}: ${got.toFixed(2)} ft（图上 ${want.toFixed(2)}，差 ${(((got - want) / want) * 100).toFixed(1)}%）`);
if (rep.levels.length) {
  for (const [i, lv] of rep.levels.entries()) await planCheck(`plan-${i + 1}.png`, lv);
  await ev(`switchLevel(${JSON.stringify(rep.levels[0])}, true)`);
} else await planCheck('plan.png');
await ev(`setView('fp')`);
for (let k = 0; k < 60 && !(await ev(`!!(three && three.camMode==='fp' && three.staticGroup && !geoDirty3D)`)); k++)
  await sleep(300);
await sleep(1500);
const pairs = [];
/* 照片的宽高比（机位的 hfov 按整幅宽算）：读 JPEG 头里的尺寸，读不到就按 3:2 */
const jpgAspect = (file) => {
  if (!existsSync(file)) return 1.5;
  const b = readFileSync(file);
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2))
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1]))
      return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5);
  return 1.5;
};
/* 场景级 flipPhotos（样板房是镜像的）或单张 flip：照片在对照页里左右翻转；机位按翻转后的照片量 */
/* near（ft）：效果图 / 长焦实拍的机位常在墙外面，用近裁面把挡在前面的那堵墙切掉 */
const flipped = (s) => !!(s.flip ?? scene.flipPhotos);
for (const s of scene.shots) {
  const name = s.photo.replace(/\.\w+$/, '');
  const asp = jpgAspect(join(root, 'private', 'scenes', id, s.photo));
  if (s.lv) await ev(`switchLevel(${JSON.stringify(s.lv)}, true)`);
  const clip = await ev(`(async()=>{
    const c=three.canvas, r=c.getBoundingClientRect(), w=Math.min(r.width, r.height*${asp}), h=w/${asp};
    if(!document.querySelector('#sceneHide')){ const st=document.createElement('style'); st.id='sceneHide'; c.dataset.keep='1'; st.textContent='body.sceneShot *{visibility:hidden!important} body.sceneShot #'+c.id+'{visibility:visible!important}'; document.head.appendChild(st); }
    document.body.classList.add('sceneShot');
    if(three.walk){ clearInterval(three.walk.iv); three.walk=null; }
    const vf=2*Math.atan(Math.tan(${s.hfov}*Math.PI/360)/${asp}*(r.height/h))*180/Math.PI;
    three.cam.fov=vf; three.cam.near=${s.near || 0.05}; three.cam.updateProjectionMatrix();
    three.cam.position.set(${s.x}, curElev()+${s.eye}, ${s.y});
    const t=${s.dir}*Math.PI/180; three.fpYaw=Math.atan2(Math.sin(t), -Math.cos(t)); three.fpPitch=${s.pitch}*Math.PI/180; fpAim();
    if(three.interact) three.interact(); if(typeof requestRender==='function') requestRender();
    await new Promise(f=>setTimeout(f,500));
    return {x:r.left+(r.width-w)/2, y:r.top+(r.height-h)/2, width:w, height:h};
  })()`);
  await shot(name + '.render.png', clip);
  if (PT) {
    const d = await ev(
      `new Promise(f=>ptRender(256,{size:[900,${Math.round(900 / asp)}],quality:'normal',onDone:(o)=>f(o.toDataURL?o.toDataURL('image/png'):String(o))}))`
    );
    if (d.startsWith('data:')) writeFileSync(join(out, name + '.pt.png'), Buffer.from(d.split(',')[1], 'base64'));
  }
  pairs.push([name, flipped(s)]);
}
const ph = (n) => pathToFileURL(join(root, 'private', 'scenes', id, n + '.jpg')).href;
writeFileSync(
  join(out, 'compare.html'),
  `<!doctype html><meta charset="utf-8"><title>${id}</title><style>body{font:14px system-ui;background:#222;color:#eee;margin:16px}.r{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 18px}img{width:100%}</style><h2>${id} · 左实拍，右 MiniDen</h2>` +
    pairs
      .map(
        ([n, f]) =>
          `<div>${n}${f ? '（照片已左右翻转）' : ''}</div><div class="r"><img${f ? ' style="transform:scaleX(-1)"' : ''} src="${ph(n)}"><img src="${n}${PT ? '.pt' : '.render'}.png"></div>`
      )
      .join('')
);
console.log(pathToFileURL(join(out, 'compare.html')).href);
stop(0);
