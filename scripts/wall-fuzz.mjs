#!/usr/bin/env node
/* 改户型的随机拖动：固定种子，在真页面里用编辑器自己的指针处理器拖墙身 / 拖墙角 / 改长度 / 方向键，每一步都查：
 *   - 搭着的墙端头拖完还搭着；围出来的块数不变少；房间数 = 区域数，每间面积 = 对应的那块；
 *   - 该动的能动：不带斜墙那套联动、房间又一块不少时能走多远，实际就得走多远（只查「结果对不对」，动不了也算对）；
 *   - 没有零长的墙、没有 NaN、validate 0 错；撤销 / 重做 / Esc 逐字节一致。
 *
 *   node scripts/wall-fuzz.mjs --seeds=1-20 --steps=16              合成指针事件（快）
 *   node scripts/wall-fuzz.mjs --seeds=1-3 --real                   真鼠标（CDP Input）
 *   node scripts/wall-fuzz.mjs --seeds=7 --layout=slant --verbose   只跑一种户型
 * 环境：CHROME=/path/to/chrome；--page=app.html（缺省）。退出码：有问题 → 1。
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../..');
const val = (k, d) => {
  const a = process.argv.find((x) => x.startsWith('--' + k + '='));
  return a ? a.slice(k.length + 3) : d;
};
const has = (k) => process.argv.includes('--' + k);
const [s0, s1] = val('seeds', '1-6').split('-').map(Number);
const STEPS = +val('steps', 16);
const ONLY = val('layout', '');
const REAL = has('real');
const PAGE = pathToFileURL(resolve(root, val('page', 'app.html'))).href;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 户型：点列 = 画墙链（ft）；wd = 墙厚 cm；exact = 直接写几何（画出头的墙角、厚薄不一、斜墙被窗断开） */
const Q = [
  [0, 0],
  [16, 0],
  [16, 12],
  [0, 12],
  [0, 0],
];
const box = (w, h, o, t) => [
  [-o, 0, w + o, 0, t],
  [w, -o, w, h + o, t],
  [w + o, h, -o, h, t],
  [0, h + o, 0, -o, t],
];
const LAYOUTS = {
  rect2: [
    Q,
    [
      [8, 0],
      [8, 12],
    ],
  ],
  cross: [
    Q,
    [
      [7, 0],
      [7, 12],
    ],
    [
      [7, 5],
      [16, 5],
    ],
    [
      [0, 8],
      [7, 8],
    ],
  ],
  L: [
    [
      [0, 0],
      [16, 0],
      [16, 6],
      [9, 6],
      [9, 12],
      [0, 12],
      [0, 0],
    ],
    [
      [5, 0],
      [5, 12],
    ],
  ],
  U: [
    [
      [0, 0],
      [16, 0],
      [16, 12],
      [11, 12],
      [11, 6],
      [5, 6],
      [5, 12],
      [0, 12],
      [0, 0],
    ],
    [
      [5, 6],
      [5, 0],
    ],
  ],
  slant: [
    [
      [0, 0],
      [13, 0],
      [16, 12],
      [0, 12],
      [0, 0],
    ],
    [
      [0, 6],
      [14.5, 6],
    ],
  ],
  trapezoid: [
    [
      [3, 0],
      [13, 0],
      [16, 12],
      [0, 12],
      [3, 0],
    ],
    [
      [1.5, 6],
      [14.5, 6],
    ],
    [
      [8, 6],
      [8, 12],
    ],
  ],
  bay: [
    [
      [0, 0],
      [12, 0],
      [16, 4],
      [16, 8],
      [12, 12],
      [0, 12],
      [0, 0],
    ],
    [
      [0, 6],
      [16, 6],
    ],
    [
      [6, 0],
      [6, 6],
    ],
  ],
  tilt: [
    [
      [3, 0],
      [16, 3],
      [13, 14],
      [0, 11],
      [3, 0],
    ],
    [
      [9.5, 1.5],
      [6.5, 12.5],
    ],
  ],
  /* 斜外墙中间是一扇窗（墙｜窗｜墙同一直线），隔墙搭在窗旁边的实墙上 */
  window: {
    exact: [
      [0, 0, 13, 0, 12],
      [13, 0, 13.75, 3, 12],
      [13.75, 3, 14.75, 7, 12, 'g'],
      [14.75, 7, 16, 12, 12],
      [16, 12, 0, 12, 12],
      [0, 12, 0, 0, 12],
      [0, 8.6, 15.15, 8.6, 9],
    ],
  },
  /* 导入图纸常见的样子：外墙厚、隔墙薄、墙角各自伸到对方外皮、隔墙停在墙面上 */
  over: { exact: [...box(18, 12, 0.4, 24), [7, 0.4, 7, 11.6, 10], [7.16, 5, 17.6, 5, 10], [12, 5.16, 12, 11.6, 8]] },
  overslant: {
    exact: [
      [-0.4, 0, 14.4, 0, 24],
      [13.9, -0.39, 17.1, 12.39, 24],
      [17.4, 12, -0.4, 12, 24],
      [0, 12.4, 0, -0.4, 24],
      [0.4, 6, 15.1, 6, 10],
      [7, 6.16, 7, 11.6, 10],
    ],
  },
  /* 照着图纸描出来的那种（坐标是编的）：外墙厚、隔墙厚薄不一，端头有的画到对方外皮、有的停在墙面上、有的差一两厘米，
     切掉一角的斜外墙，几寸长的短墙和墙垛，窗和门洞把一面墙断成好几段 */
  survey: {
    exact: [
      [-0.35, 0, 9, 0, 21],
      [9, 0, 14.2, 0, 21, 'g'],
      [14.2, 0, 23.1, 0, 21],
      [23, -0.1, 28, 5.2, 21],
      [28, 5.1, 28, 11, 21],
      [28, 11, 28, 15.4, 21, 'g'],
      [28, 15.4, 28, 20.3, 21],
      [28.35, 20, 17.5, 20, 21],
      [17.5, 20, 13.1, 20, 21, 'g'],
      [13.1, 20, -0.35, 20, 21],
      [0, 20.35, 0, -0.35, 21],
      [0.35, 8.1, 3.2, 8.1, 11],
      [3.2, 8.1, 5.9, 8.1, 11, 'o'],
      [5.9, 8.1, 10.55, 8.1, 11],
      [10.6, 0.34, 10.6, 8.26, 11],
      [10.6, 8.1, 10.6, 9.4, 14],
      [10.5, 9.4, 12.1, 9.4, 9],
      [12.1, 9.42, 12.1, 12.9, 9],
      [10.62, 12.9, 12.24, 12.9, 9],
      [10.6, 12.75, 10.6, 19.66, 11],
      [0.34, 13.6, 6.1, 13.6, 9],
      [6.1, 13.45, 6.1, 16.2, 9],
      [6.1, 16.2, 6.1, 19.67, 9],
      [6.24, 16.2, 10.42, 16.2, 7],
      [17.3, 0.35, 17.3, 6.4, 11],
      [17.3, 6.4, 18.5, 6.4, 11],
      [18.5, 6.25, 18.5, 9.1, 11],
      [18.35, 9.1, 27.66, 9.1, 11],
      [21.4, 9.28, 21.4, 14.2, 9],
      [21.25, 14.2, 27.65, 14.2, 9],
      [15.2, 13.1, 16.1, 13.1, 16],
      [15.2, 13.1, 15.2, 13.9, 16],
      [23.2, 14.35, 23.2, 15.1, 9],
    ],
  },
  surveytilt: {
    exact: [
      [0, 0, 12.2, 2.1, 26],
      [12, 1.9, 24.3, 2.05, 20],
      [24, 1.7, 24, 16.4, 20],
      [24.35, 16, 9.8, 16, 20],
      [9.8, 16, 7.4, 16, 20, 'g'],
      [7.4, 16, 1.7, 16, 26],
      [1.96, 16.4, -0.1, -0.4, 26],
      [1.35, 7.9, 7.6, 7.9, 10],
      [7.6, 7.72, 7.6, 9.3, 10],
      [7.6, 9.3, 7.6, 12.2, 10, 'd'],
      [7.6, 12.2, 7.6, 15.66, 10],
      [9.2, 2.05, 9.9, 7.75, 13],
      [7.62, 7.9, 14.3, 7.9, 10],
      [14.3, 2.35, 14.3, 5.1, 10],
      [14.3, 5.1, 14.3, 8.05, 10, 'o'],
      [14.3, 7.9, 15.1, 7.9, 10],
      [15.1, 7.75, 15.1, 11.3, 8],
      [14.97, 11.3, 23.66, 11.3, 12],
      [18.9, 11.5, 18.9, 15.67, 8],
      [18.9, 13.4, 23.67, 13.55, 8],
      [11.1, 12.2, 11.1, 13.4, 18],
      [11.1, 13.4, 12.6, 13.4, 18],
    ],
  },
  dxf: { file: 'tests/fixtures/apartment-mm.dxf' },
  dxfcm: { file: 'tests/fixtures/apartment-cm.dxf', shear: 0.12 },
  dxfskew: { file: 'tests/fixtures/apartment-mm.dxf', shear: -0.3 },
};

/* ---------- 页面里的助手 ---------- */
const HELPERS = `(()=>{
  const cap=Element.prototype.setPointerCapture; Element.prototype.setPointerCapture=function(i){ try{ cap.call(this,i); }catch(e){} };
  const tick=()=>new Promise(r=>setTimeout(r,0));
  const px=(x,y)=>{ const p=new DOMPoint(x*S,y*S).matrixTransform(svg.getScreenCTM()); return [p.x,p.y]; };
  const fire=(t,x,y,o)=>{ const e=document.elementFromPoint(x,y); if(!e || !svg.contains(e) && e!==svg) return false;
    e.dispatchEvent(new PointerEvent(t, Object.assign({clientX:x,clientY:y,bubbles:true,cancelable:true,pointerId:1,isPrimary:true,button:0,buttons:t==='pointerup'?0:1}, o||{}))); return true; };
  const K=0.092903;
  window.__wf={ px, fire, tick,
    async load(L){
      if(PLAN_ID===BUILTIN_PLAN_ID || L.file){ if(PLAN_ID!==BUILTIN_PLAN_ID) switchPlan(BUILTIN_PLAN_ID, true); }
      while(PLAN_REG.plans.length>12){ const p=PLAN_REG.plans.find(q=>q.id!==BUILTIN_PLAN_ID && q.id!==PLAN_ID); if(!p) break; PLAN_REG.plans.splice(PLAN_REG.plans.indexOf(p),1); }
      if(L.file){ const imp=window.MINIDEN_GEO.importDxf(new window.DxfParser().parseSync(L.text), {name:'fuzz'}); applyImportedDoc(imp.doc, imp.info);
        if(L.shear){ for(const w of [...DOC.walls,...DOC.windows]){ const g=w.geom; g.x1+=g.y1*L.shear; g.x2+=g.y2*L.shear; } for(const d of DOC.doors) for(const g of [d.geom,d.gapGeom]) if(g){ g.x1+=g.y1*L.shear; g.x2+=g.y2*L.shear; } }
        __wf.close();
      } else { document.querySelector('#btnPlanNew').click(); await tick(); for(const k of ['walls','windows','doors','rooms']) DOC[k]=[];
        if(L.exact) for(const w of L.exact) pushUserWall(4+w[0],4+w[1],4+w[2],4+w[3], w[5]||'w', cmToWd(w[4]));
        else for(const c of L) for(let i=0;i+1<c.length;i++) pushUserWall(4+c[i][0],4+c[i][1],4+c[i+1][0],4+c[i+1][1],'w',cmToWd(12)); }
      if(!wallEdit.on) document.querySelector('#btnWallEdit').click();
      await tick(); geoChanged(); DOC.rooms=[]; autoRoomsAfterDraw([]); fit2DToContent(); await new Promise(r=>setTimeout(r,160)); zoom(1.6);   /* 画布尺寸变了会自己重新取景一次（70ms），等它过去 */ document.querySelector('#wtoolSeg button[data-t="select"]').click(); await tick(); undoRing.length=0; },
    /* 图里没画到头的隔墙接到前面那面墙上：多围出几间 */
    close(){ for(const q of wnetSegs()) for(const k of [0,1]){ const P=wnetEnd(q,k), u=wnetUnit(q), sg=k ? 1 : -1; if(__wf.joints(0).includes(q.id+'/'+k)) continue; let best=1e9;
      for(const b of wnetSegs()){ if(b.id===q.id) continue; const v=[b.x2-b.x1,b.y2-b.y1], c=u[0]*v[1]-u[1]*v[0]; if(Math.abs(c)<0.02){ for(const j of [0,1]){ const B=wnetEnd(b,j), t=((B[0]-P[0])*u[0]+(B[1]-P[1])*u[1])*sg; if(t>0.1 && Math.hypot(B[0]-P[0]-u[0]*t*sg, B[1]-P[1]-u[1]*t*sg)<0.1) best=Math.min(best,t); } continue; } const a=[b.x1-P[0],b.y1-P[1]], t=(a[0]*v[1]-a[1]*v[0])/c*sg, m=(a[0]*u[1]-a[1]*u[0])/c; if(t>0.1 && m>0 && m<1) best=Math.min(best,t); }
      if(best<50){ const e=entById(q.id).geom; e['x'+(k+1)]+=u[0]*best*sg; e['y'+(k+1)]+=u[1]*best*sg; } } },
    walls(){ return effWalls().filter(s=>s.t==='w'||s.t==='i').map(s=>[s._id,s.x1,s.y1,s.x2,s.y2]); },
    joints(slack){ const A=wnetSegs(), out=[], on=(P,b,h)=>{ const z=wnetAt(P,b), e=Math.max(wnetHalf(b),h)+WNET_TOL+slack; return z.off<=wnetHalf(b)+WNET_TOL+slack && z.t>-e && z.t<z.L+e; }; for(const a of A) for(const k of [0,1]){ const P=wnetEnd(a,k); if(A.some(b=>b!==a && on(P,b,wnetHalf(a)))) out.push(a.id+'/'+k); } return out; },
    corner(id,k){ const A=wnetSegs(), a=A.find(q=>q.id===id), P=wnetEnd(a,k); return A.some(b=>b!==a && [0,1].some(j=>{ const E=wnetEnd(b,j); return Math.hypot(E[0]-P[0],E[1]-P[1])<=WNET_TOL; })) && !A.some(b=>b!==a && wnetInner(wnetAt(P,b),a,b) && wnetAt(P,b).off<=wnetHalf(b)+WNET_TOL); },
    st(){ const rg=roomRegionsAll(), rs=effRooms(), used=new Set(), bad=[];
      for(const r of rs){ const i=r.poly ? rg.findIndex((q,i)=>!used.has(i) && (a=>Math.abs(q.area-a)<0.02*q.area+0.1 || Math.abs(GEO_PTS.polyArea(q.poly)-a)<0.02*q.area+0.1)(roomArea(r)) && samePoly(q.poly,r.poly)) : -1; if(i<0) bad.push(r.label+' '+(r.poly ? (roomArea(r)*K).toFixed(2) : '没范围')); else used.add(i); }
      const W=effWalls(), short=W.filter(w=>!(Math.hypot(w.x2-w.x1,w.y2-w.y1)>0.05)).map(w=>w._id);
      return {bad, short, nr:rs.length, ng:rg.filter((q,i)=>used.has(i) || q.area*K>=0.5).length, regs:rg.map(q=>+(q.area*K).toFixed(2)), rooms:rs.map(r=>r.label+' '+(r.poly?(roomArea(r)*K).toFixed(2):'-')), u:undoRing.length, g:JSON.stringify([DOC.walls,DOC.windows,DOC.doors,DOC.rooms,DOC.hidden]), j:__wf.joints(0), jl:__wf.joints(0.1), v:SCHEMA.Project.validate(JSON.parse(JSON.stringify(DOC))).length, msg:(document.querySelector('#wMsg')||{}).textContent||'', err:window.__ERRS2||[] }; },
    sel(id){ wallEdit.sel={kind:'w',id}; wallEdit.solo=false; drawWallEdit(); updateWallBarFromSel(); },
    hit(id,x,y){ const p=px(x,y); return this.pick(p); },
    end(k){ const h=document.querySelector('.wEnd[data-end="'+k+'"]'); if(!h) return null; const r=h.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]; },
    async drag(a,b,esc){ const n=6; if(!fire('pointerdown',a[0],a[1])) return 'miss'; await tick();
      const up=(t,x,y)=>svg.dispatchEvent(new PointerEvent(t,{clientX:x,clientY:y,bubbles:true,cancelable:true,pointerId:1,isPrimary:true,button:0,buttons:t==='pointerup'?0:1}));   /* 按下以后是指针捕获：出了画布也收得到 */
      for(let i=1;i<=n;i++) up('pointermove', a[0]+(b[0]-a[0])*i/n, a[1]+(b[1]-a[1])*i/n);
      if(esc){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true})); await tick(); }
      up('pointerup',b[0],b[1]); await tick(); return ''; },
    /* 该动多少：只按「相连的端点跟着」那套联动（不带斜墙的滑 / 伸缩）能走多远，而且真走过去房间一块不少 */
    can(id,mode,k,d){ const s=selSegLive(entById(id)), u=wnetUnit(s), n=[-u[1],u[0]], cnt=()=>roomRegionsAll().filter(q=>q.area>2.7).length, n0=cnt();
      const out=k===1?u:[-u[0],-u[1]], dir=mode==='body' ? n : mode==='len' ? (d<0 ? [-out[0],-out[1]] : out) : null, net=wnetLink(id, mode==='body' ? 'translate' : 'end', mode==='body' ? null : k, dir, false, null, true);
      let v=d; if(dir){ const g=wnetRange1(net), want=mode==='body' ? d[0]*n[0]+d[1]*n[1] : Math.abs(d), at=Math.max(g.lo, Math.min(g.hi, want)); if(mode==='len' && at<want-0.01) return 0; v=[dir[0]*at, dir[1]*at]; } else if(!wnetFits(net,d) || net.segs.some(q=>q.id!==id && wnetOpen(q) && wnetFlat(q,s) && [0,1].some(j=>Math.hypot(wnetEnd(q,j)[0]-wnetEnd(s,k)[0], wnetEnd(q,j)[1]-wnetEnd(s,k)[1])<=WNET_TOL))) return 0;   /* 接着同一直线上的窗 / 门洞：只沿墙滑 */
      const N=Math.max(4, Math.ceil(Math.hypot(v[0],v[1])/0.15)), fit=Array.from({length:N},(_,i)=>(i+1)/N).every(f=>{ wnetApply(net,[v[0]*f,v[1]*f]); const ok=cnt()>=n0; wnetApply(net,null); return ok && wnetKeeps(net,[v[0]*f,v[1]*f]); }); return fit ? Math.hypot(v[0],v[1]) : 0; },
    len(id,k,d){ this.sel(id); return lenEditMove(id,k,d,false); },
    nudge(id,dx,dy){ this.sel(id); nudgeWall(id,dx,dy,false); }
  };
  window.__ERRS2=[]; addEventListener('error',e=>__ERRS2.push(e.message));
  function zoom(f){ const v=svg.viewBox.baseVal, w=v.width*f, h=v.height*f; svg.setAttribute('viewBox',[v.x-(w-v.width)/2,v.y-(h-v.height)/2,w,h].join(' ')); drawWallEdit(); }
  return 1; })()`;

/* ---------- Chrome ---------- */
const ud = mkdtempSync(join(tmpdir(), 'wallfuzz-'));
const ch = spawn(
  CHROME,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + ud,
    '--window-size=1700,1100',
    '--allow-file-access-from-files',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--no-first-run',
    'about:blank',
  ],
  { stdio: 'ignore', detached: true }
);
const quit = (code) => {
  try {
    process.kill(-ch.pid, 'SIGKILL');
  } catch {
    /* 已经退了 */
  }
  try {
    rmSync(ud, { recursive: true, force: true });
  } catch {
    /* 留给系统清 */
  }
  process.exit(code);
};
process.on('SIGTERM', () => quit(143));
process.on('SIGINT', () => quit(130));
/* 页面里抛了没接住的异常也要把自己起的 Chrome 收掉 */
for (const e of ['uncaughtException', 'unhandledRejection'])
  process.on(e, (err) => {
    console.error(err);
    quit(1);
  });
let port;
for (let k = 0; k < 200 && !port; k++) {
  await sleep(100);
  try {
    port = +readFileSync(join(ud, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  } catch {
    /* 还没起来 */
  }
}
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const wait = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (wait.has(d.id)) {
    wait.get(d.id)(d);
    wait.delete(d.id);
  }
};
const cdp = (method, params = {}) =>
  new Promise((r) => {
    wait.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async (s) => {
  const r = (await cdp('Runtime.evaluate', { expression: s, returnByValue: true, awaitPromise: true })).result;
  if (r.exceptionDetails)
    throw new Error((r.exceptionDetails.exception || {}).description + ' :: ' + String(s).slice(0, 200));
  return r.result.value;
};
const J = JSON.stringify;
await cdp('Page.enable');
await cdp('Page.navigate', { url: PAGE });
await sleep(2500);
await ev(
  `(()=>{const b=[...document.querySelectorAll('button')].find(e=>/用示例户型开始/.test(e.textContent)&&e.getBoundingClientRect().width);if(b)b.click()})()`
);
await ev(HELPERS);

const mouse = (type, p, down) =>
  cdp('Input.dispatchMouseEvent', {
    type,
    x: p[0],
    y: p[1],
    button: type === 'mouseMoved' && !down ? 'none' : 'left',
    buttons: down ? 1 : 0,
    clickCount: type === 'mouseMoved' ? 0 : 1,
  });
async function realDrag(a, b, esc) {
  await mouse('mouseMoved', a);
  await mouse('mousePressed', a, true);
  for (let i = 1; i <= 6; i++)
    await mouse('mouseMoved', [a[0] + ((b[0] - a[0]) * i) / 6, a[1] + ((b[1] - a[1]) * i) / 6], true);
  if (esc) {
    for (const type of ['rawKeyDown', 'keyUp'])
      await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  }
  await mouse('mouseReleased', b);
  await sleep(40);
  return '';
}

/* ---------- 随机一步 ---------- */
let bad = 0;
let done = 0;
let moved = 0;
let slivers = 0;
let loose = 0;
let able = 0;
const count = {};
for (let seed0 = s0; seed0 <= (s1 || s0); seed0++) {
  for (const [name, L] of Object.entries(LAYOUTS)) {
    if (ONLY && !ONLY.split(',').includes(name)) continue;
    let s = (seed0 * 7919 + name.length * 104729 + name.charCodeAt(0)) & 0x7fffffff;
    const rnd = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
    for (let i = 0; i < 5; i++) rnd();
    const arg = L.file ? { ...L, text: readFileSync(join(root, L.file), 'utf8') } : L;
    await ev(`__wf.load(${J(arg)})`);
    let p = await ev('__wf.st()');
    if (p.bad.length || p.nr !== p.ng) {
      console.log(`起点就不对 ${name}`, J({ bad: p.bad, rooms: p.rooms, regs: p.regs }));
      bad++;
      continue;
    }
    for (let k = 0; k < STEPS; k++) {
      const W = await ev('__wf.walls()');
      const w = W[Math.floor(rnd() * W.length)];
      const r = rnd();
      const len = Math.hypot(w[3] - w[1], w[4] - w[2]);
      const n = [-(w[4] - w[2]) / len, (w[3] - w[1]) / len];
      const amt = (rnd() - 0.5) * 10;
      const d = rnd() < 0.5 ? [n[0] * amt, n[1] * amt] : [amt, (rnd() - 0.5) * 10];
      const f = 0.25 + rnd() * 0.5;
      const esc = rnd() < 0.08;
      const e = rnd() < 0.5 ? 0 : 1;
      let op;
      let why = '';
      let can = 0;
      const scale = await ev('svg.getScreenCTM().a');
      let hitOk;
      if (r < 0.5) {
        op = `拖墙身 ${w[0]} @${f.toFixed(2)} (${d.map((v) => v.toFixed(2))})${esc ? ' Esc' : ''}`;
        const m = [w[1] + (w[3] - w[1]) * f, w[2] + (w[4] - w[2]) * f];
        const a = await ev(`(__wf.sel(${J(w[0])}), __wf.px(${m}))`);
        const b = await ev(`__wf.px(${m[0] + d[0]},${m[1] + d[1]})`);
        hitOk = await ev(
          `(()=>{const e=document.elementFromPoint(${a}); return !!e && !e.classList.contains('wEnd')})()`
        );
        can = hitOk && !esc ? await ev(`__wf.can(${J(w[0])},'body',null,${J(d)})`) : 0;
        why = !hitOk ? 'miss' : REAL ? await realDrag(a, b, esc) : await ev(`__wf.drag(${J(a)},${J(b)},${esc})`);
        const sel = await ev(`(wallEdit.sel||{}).id`);
        if (sel !== w[0]) op += ' → 实际 ' + sel;
        count.body = (count.body || 0) + 1;
      } else if (r < 0.8) {
        if (!(await ev(`__wf.corner(${J(w[0])},${e})`))) continue; // 搭在别的墙身上的那一头：拖它就是要拆开
        op = `拖墙角 ${w[0]}/${e} (${d.map((v) => v.toFixed(2))})${esc ? ' Esc' : ''}`;
        const a = await ev(`(__wf.sel(${J(w[0])}), __wf.end(${e}))`);
        const P = e ? [w[3], w[4]] : [w[1], w[2]];
        if (a && !esc) can = await ev(`__wf.can(${J(w[0])},'corner',${e},${J(d)})`);
        const b = await ev(`__wf.px(${P[0] + d[0]},${P[1] + d[1]})`);
        why = !a ? 'miss' : REAL ? await realDrag(a, b, esc) : await ev(`__wf.drag(${J(a)},${J(b)},${esc})`);
        count.corner = (count.corner || 0) + 1;
      } else if (r < 0.9) {
        if (!(await ev(`__wf.corner(${J(w[0])},${e})`))) continue; // 改短一段搭着的隔墙 = 留个口子，本来就是要通开
        op = `改长度 ${w[0]}/${e} ${(amt / 2).toFixed(2)}`;
        can = await ev(`__wf.can(${J(w[0])},'len',${e},${amt / 2})`);
        await ev(`__wf.len(${J(w[0])},${e},${amt / 2})`);
        count.len = (count.len || 0) + 1;
      } else {
        const q = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ][Math.floor(rnd() * 4)];
        op = `方向键 ${w[0]} ${q} ×10`;
        for (let i = 0; i < 10; i++) await ev(`__wf.nudge(${J(w[0])},${q[0] / 3},${q[1] / 3})`);
        count.nudge = (count.nudge || 0) + 1;
      }
      done++;
      const q = await ev('__wf.st()');
      if (q.g !== p.g) moved++;
      const issue = [];
      const free = p.j.filter((x) => !q.jl.includes(x) && W.some((v) => v[0] === x.split('/')[0]));
      const alive = new Set((await ev('wnetSegs().map(q=>q.id)')) || []);
      const lost = free.filter((x) => alive.has(x.split('/')[0]));
      /* 端头离开了、但房间一块不少、面积都对：以前就能这样挪（端头穿过去一点 / 差几厘米没碰上），只记数 */
      if (lost.length && (q.ng < p.ng || q.nr !== q.ng || q.bad.length)) issue.push('端头脱开 ' + lost);
      else if (lost.length) loose++;
      const w1 = (await ev('__wf.walls()')).find((v) => v[0] === w[0]);
      const sel1 = r < 0.8 ? await ev(`(wallEdit.sel||{}).id`) : w[0];
      const steady = Math.abs((await ev('svg.getScreenCTM().a')) - scale) < 1e-6; // 拖到一半重新取景了：屏幕上拖的距离对不上，不比
      if (steady && can > 0.3 && !p.regs.some((v) => v < 0.5) && w1 && !why && sel1 === w[0]) {
        const go = Math.max(Math.hypot(w1[1] - w[1], w1[2] - w[2]), Math.hypot(w1[3] - w[3], w1[4] - w[4]));
        if (r < 0.5 || (r >= 0.8 && r < 0.9) ? go < can * 0.9 - 0.05 : go < 0.05)
          issue.push(`该动没动：能走 ${can.toFixed(2)} ft，只走了 ${go.toFixed(2)}`);
        able++;
      }
      if (q.ng < p.ng) issue.push(`区域少了 ${p.ng}→${q.ng}`);
      if (q.nr !== q.ng) issue.push(`房间 ${q.nr} ≠ 区域 ${q.ng}`);
      if (q.bad.length) issue.push('面积对不上 ' + q.bad);
      if (q.short.length) issue.push('零长墙 ' + q.short);
      if (q.v) issue.push('validate ' + q.v);
      if (q.err.length > p.err.length || /编辑器错误/.test(q.msg)) issue.push('异常 ' + (q.err.at(-1) || q.msg));
      if (esc && q.g !== p.g && r < 0.8) issue.push('Esc 没退回原样');
      if (q.g !== p.g) {
        const steps = Math.max(1, q.u - p.u); // 上一步是 Esc 时那份快照就是现在的样子，环不长也撤得回来
        for (let i = 0; i < steps; i++) await ev('undoStep()');
        if ((await ev('__wf.st()')).g !== p.g) issue.push('撤销不一致');
        for (let i = 0; i < steps; i++) await ev('redoStep()');
        if ((await ev('__wf.st()')).g !== q.g) issue.push('重做不一致');
      }
      /* 不到 0.5 m² 的碎间（程序自己都不当房间建）被挤没了：旧轮廓留着，另记一笔，不算脱开 */
      const small = (r) => parseFloat(r.split(' ')[2]) < 0.5;
      if (
        issue.length &&
        q.bad.length &&
        issue.every((t) => /区域|面积|脱开/.test(t)) &&
        q.bad.every((b) => p.rooms.some((r) => r.startsWith(b.split(' ').slice(0, 2).join(' ')) && small(r)))
      ) {
        slivers++;
        await ev(`__wf.load(${J(arg)})`);
        p = await ev('__wf.st()');
        continue;
      }
      if (issue.length) {
        bad++;
        console.log(
          `✗ ${name} 种子 ${seed0} 第 ${k} 步 ${op}${why ? ' [' + why + ']' : ''}\n    ${issue.join(' ｜ ')}`
        );
        console.log(`    ${J(p.rooms)} ${J(p.regs)} → ${J(q.rooms)} ${J(q.regs)}`);
        if (has('verbose'))
          console.log(
            '    墙 ' +
              J(W.map((v) => [v[0], ...v.slice(1).map((z) => +z.toFixed(3))])) +
              '\n    成 ' +
              J((await ev('__wf.walls()')).map((v) => [v[0], ...v.slice(1).map((z) => +z.toFixed(3))])) +
              '\n    提示 ' +
              q.msg
          );
        await ev(`__wf.load(${J(arg)})`);
        p = await ev('__wf.st()');
        continue;
      }
      if (q.ng > p.ng) {
        // 两面本来不相连的墙碰上了，多围出一块：再挪开它就没了，不是脱开 —— 重新来
        await ev(`__wf.load(${J(arg)})`);
        p = await ev('__wf.st()');
        continue;
      }
      if (has('verbose')) console.log(`  ${name} ${seed0}#${k} ${op}${why ? ' [' + why + ']' : ''} ${J(q.regs)}`);
      if (q.u > 40) await ev('undoRing.length=0');
      p = await ev('__wf.st()');
    }
  }
}
console.log(
  `随机拖动 ${done} 步（${J(count)}，真的改了几何 ${moved}）· 不到 0.5 m² 的碎间被挤没 ${slivers} · 端头离开但房间完整 ${loose} · 核对过「该动能动」${able} 步 · 出问题 ${bad}`
);
quit(bad ? 1 : 0);
