// 用法：node work/ux/shot.mjs <url> <宽> <高> <输出.png> [页面里执行的 JS（可 async，返回值打印出来）] [截图前再等 ms]
// 例：node work/ux/shot.mjs "file://$PWD/dist/app.html" 1440 900 work/ux/shots/a.png "setView('doll')" 2500
// 死线（S29d 复核第 1 轮 r1-02 / AGENTS §5.1）：整个脚本 SHOT_DEADLINE 秒（缺省 120）内必须结束 —— 到点杀掉 Chrome 整个进程组、删 profile、退出码 124；
// 每条 CDP 命令各自超时（缺省 60s，页面里的 Promise 一直不 resolve 也不会挂着）。端口交给 Chrome 自己挑（--remote-debugging-port=0，
// 从 profile 里的 DevToolsActivePort 读）：本机同时有别的无头 Chrome 时，固定端口区间会撞上、连到别人的浏览器
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, readFileSync, mkdirSync } from 'node:fs';
const CH = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [, , url, w, h, out, js, waitMs] = process.argv;
const DEADLINE_S = +(process.env.SHOT_DEADLINE || 120);
const CMD_TIMEOUT_MS = +(process.env.SHOT_CMD_TIMEOUT || 60000);
const ud = '/tmp/uxshot_' + process.pid + '_' + Date.now();
let chrome = null;
const cleanup = () => {
  if (chrome) {
    try {
      process.kill(-chrome.pid, 'SIGKILL'); // 整个进程组（GPU / 渲染 / crashpad 子进程一起）
    } catch (e) {}
    chrome = null;
  }
  try {
    rmSync(ud, { recursive: true, force: true });
  } catch (e) {}
};
const bail = (code, msg) => {
  if (msg) console.error(msg);
  cleanup();
  process.exit(code);
};
setTimeout(() => bail(124, 'shot.mjs: 死线 ' + DEADLINE_S + 's 到了，Chrome 进程组已杀、profile 已删'), DEADLINE_S * 1000).unref();
process.on('SIGTERM', () => bail(143));
process.on('SIGINT', () => bail(130));
process.on('uncaughtException', (e) => bail(1, 'shot.mjs: ' + ((e && e.stack) || e)));
process.on('unhandledRejection', (e) => bail(1, 'shot.mjs: ' + ((e && e.stack) || e)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(ud, { recursive: true });
chrome = spawn(
  CH,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + ud,
    '--window-size=' + w + ',' + h,
    '--allow-file-access-from-files',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  { stdio: 'ignore', detached: true }
);
let port = null;
for (let k = 0; k < 75 && !port; k++) {
  await sleep(200);
  try {
    port = +readFileSync(ud + '/DevToolsActivePort', 'utf8').split('\n')[0] || null;
  } catch (e) {}
}
if (!port) bail(1, 'shot.mjs: Chrome 没起来（15s 内没有 DevToolsActivePort）');
let tabs = null;
for (let k = 0; k < 50 && !tabs; k++) {
  try {
    tabs = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(3000) })).json();
  } catch (e) {
    await sleep(200);
  }
}
const page = tabs && tabs.find((t) => t.type === 'page');
if (!page) bail(1, 'shot.mjs: 连不上 DevTools（端口 ' + port + '）');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = () => rej(new Error('WebSocket 打不开'));
  setTimeout(() => rej(new Error('WebSocket 15s 没打开')), 15000).unref();
});
let id = 0;
const pend = new Map();
const errs = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown')
    errs.push(
      (
        (d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description) ||
        d.params.exceptionDetails.text ||
        ''
      )
        .split('\n')
        .slice(0, 2)
        .join(' ')
    );
  if (pend.has(d.id)) {
    const p = pend.get(d.id);
    pend.delete(d.id);
    clearTimeout(p.t);
    p.res(d.result);
  }
};
const cdp = (method, params = {}, tmo = CMD_TIMEOUT_MS) =>
  new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => {
      pend.delete(i);
      rej(new Error('CDP ' + method + ' ' + tmo + 'ms 没有回包'));
    }, tmo);
    pend.set(i, { res, t });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
await cdp('Runtime.enable');
await cdp('Page.navigate', { url });
await sleep(3500);
if (js) {
  const r = await cdp('Runtime.evaluate', {
    expression: '(async()=>{' + (/\breturn\b/.test(js) ? js : 'return (' + js + ')') + '})()',
    returnByValue: true,
    awaitPromise: true,
  });
  console.log(JSON.stringify(r.result && r.result.value !== undefined ? r.result.value : r));
}
await sleep(+(waitMs || 800));
const s = await cdp('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(s.data, 'base64'));
if (errs.length) console.log('PAGE ERRORS: ' + errs.join(' || '));
try {
  await cdp('Browser.close', {}, 5000);
} catch (e) {}
try {
  ws.close();
} catch (e) {}
bail(0);
