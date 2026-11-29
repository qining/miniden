/* S29a 复核第 3 轮 R3-01：页面刚载入、主存（IndexedDB）还在打开的那一段，backend() 报的是 'localStorage'
   （idb 还是 null），app 侧拿它判断「值会不会只存在主存里」就判错了 —— 写闸门没设上，回退文档被写进存档键。
   门面现在直接回答这两个问题：opening() = 主存还没打开完（还不知道主存是谁）；
   remoteUnknown(keys) = 这些键可能有一份只在主存里、页面同步读没看见的值（登记了 warm 还没同步完，
   且主存要么还在打开、要么确实不是 localStorage）。主存打开后发现没有 IndexedDB（降级到 LS）→ 立刻解除。 */
import { describe, it, expect } from 'vitest';
import { createStore, lsBackend, type KVBackend, type StorageLike } from '../../src/storage/store';

function fakeLs(init: Record<string, string> = {}): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(init));
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}
function fakeIdb(init: Record<string, string> = {}): KVBackend & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(init));
  return {
    name: 'indexedDB',
    map,
    read: async (keys: string[]) => {
      const out: Record<string, string> = {};
      for (const k of keys) if (map.has(k)) out[k] = map.get(k)!;
      return out;
    },
    write: async (k: string, v: string) => {
      map.set(k, v);
      return true;
    },
    remove: async (k: string) => {
      map.delete(k);
      return true;
    },
  };
}
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('S29a R3-01 · 主存还在打开时「读不到」不等于「没有」', () => {
  it('IndexedDB 还没打开完：backend() 报 localStorage（旧判据的坑），remoteUnknown 照样为真；读完后解除', async () => {
    const ls = fakeLs(); // LS 镜像不存在（被清过 / 超过镜像上限）
    const idb = fakeIdb({ doc: 'nr17' });
    const d = deferred<KVBackend | null>();
    const s = createStore({ idb: d.promise, ls, debounceMs: 0 });
    const w = s.warm(['doc', 'items']);
    expect(s.opening()).toBe(true);
    expect(s.backend()).toBe('localStorage'); // 这一刻的名字不可信 —— 正是 R3-01 的根因
    expect(s.get('doc')).toBe(null); // 同步读看不见主存里那份
    expect(s.remoteUnknown(['doc'])).toBe(true);
    expect(s.remoteUnknown(['items'])).toBe(true);
    d.resolve(idb);
    await w;
    expect(s.opening()).toBe(false);
    expect(s.backend()).toBe('indexedDB');
    expect(s.remoteUnknown(['doc', 'items'])).toBe(false);
    expect(s.get('doc')).toBe('nr17');
  });

  it('打开完发现没有 IndexedDB（降级到 localStorage）→ 不再「未知」：LS 直读就是那份存放', async () => {
    const ls = fakeLs({ doc: 'ls' });
    const d = deferred<KVBackend | null>();
    const s = createStore({ idb: d.promise, ls, debounceMs: 0 });
    void s.warm(['doc']);
    expect(s.remoteUnknown(['doc'])).toBe(true);
    d.resolve(null);
    await d.promise;
    expect(s.opening()).toBe(false);
    expect(s.backend()).toBe('localStorage');
    expect(s.remoteUnknown(['doc'])).toBe(false);
  });

  it('主存打开了、某键还在读（warm 没跑完）→ 仍未知；没登记 warm 的键不算', async () => {
    const ls = fakeLs();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = fakeIdb({ doc: 'x' });
    const slow: KVBackend = {
      ...base,
      read: async (keys) => {
        await gate;
        return base.read(keys);
      },
    };
    const d = deferred<KVBackend | null>();
    const s = createStore({ idb: d.promise, ls, debounceMs: 0 });
    const w = s.warm(['doc']);
    d.resolve(slow);
    await d.promise;
    expect(s.opening()).toBe(false);
    expect(s.backend()).toBe('indexedDB');
    expect(s.remoteUnknown(['doc'])).toBe(true);
    expect(s.remoteUnknown(['never-registered'])).toBe(false);
    release();
    await w;
    expect(s.remoteUnknown(['doc'])).toBe(false);
  });

  it('同步给出的主存：opening() 一开始就为假，名字同步可读', () => {
    const s = createStore({ idb: fakeIdb(), ls: fakeLs(), debounceMs: 0 });
    void s.warm(['doc']);
    expect(s.opening()).toBe(false);
    expect(s.backend()).toBe('indexedDB');
    expect(s.remoteUnknown(['doc'])).toBe(true);
  });

  it('主存本身就是 localStorage 后端（同一份存放）→ 从不「未知」', async () => {
    const ls = fakeLs();
    const s = createStore({ idb: Promise.resolve(lsBackend(ls)), ls, debounceMs: 0 });
    void s.warm(['doc']);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.opening()).toBe(false);
    expect(s.remoteUnknown(['doc'])).toBe(false);
  });
});
