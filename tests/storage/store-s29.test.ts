/* S29-03（research/18 §2.3）：localStorage 镜像写失败 / 被跳过时，LS 里还留着更旧的一份。
   IndexedDB 之后只要写失败一次（降级标记），下次载入就以 LS 为准 —— 用旧副本盖掉主存里更新的存档，
   而且把它回灌进主存（不可逆）。另一半：flush 失败没有任何回调，状态灯一直写「已保存」。
   修：主存写成功、写进去的就是当前值时，把 LS 里那份旧副本删掉；flush 有写失败 → onFlushFail 回调。 */
import { describe, it, expect } from 'vitest';
import { createStore, type KVBackend, type StorageLike } from '../../src/storage/store';

function fakeLs(): StorageLike & { map: Map<string, string>; full: boolean } {
  const map = new Map<string, string>();
  const o = {
    map,
    full: false,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      /* 配额满：只拒「把某个键写大 / 新增」，删除和小键（降级标记 / ahead 清单）照常 */
      if (o.full && k.startsWith('doc')) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
  return o;
}
function fakeIdb(): KVBackend & { map: Map<string, string>; failWrites: boolean } {
  const map = new Map<string, string>();
  const b = {
    name: 'indexedDB',
    map,
    failWrites: false,
    read: async (keys: string[]) => {
      const out: Record<string, string> = {};
      for (const k of keys) if (map.has(k)) out[k] = map.get(k)!;
      return out;
    },
    write: async (k: string, v: string) => {
      if (b.failWrites) return false;
      map.set(k, v);
      return true;
    },
    remove: async (k: string) => {
      if (b.failWrites) return false;
      map.delete(k);
      return true;
    },
  };
  return b;
}

describe('S29-03 · LS 旧副本不许在降级后盖掉主存里更新的存档', () => {
  it('三步序列：A 两边写成 → LS 写失败、B 只进主存 → 主存写失败一次 → 重建：读回 B，绝不是 A', async () => {
    const ls = fakeLs();
    const idb = fakeIdb();
    const a = createStore({ idb, ls, warmKeys: ['doc', 'other'], debounceMs: 10000 });
    await a.warm();
    a.set('doc', 'A');
    await a.flush();
    expect(ls.map.get('doc')).toBe('A');
    expect(idb.map.get('doc')).toBe('A');
    ls.full = true; // LS 配额满
    a.set('doc', 'B');
    await a.flush(); // B 进了主存
    expect(idb.map.get('doc')).toBe('B');
    expect(ls.map.has('doc')).toBe(false); // 旧副本 A 不再留着
    idb.failWrites = true; // 之后主存写失败一次（降级标记）
    a.set('other', 'x');
    await a.flush();
    expect(a.degraded()).toBe(true);
    idb.failWrites = false;
    const b = createStore({ idb, ls, warmKeys: ['doc', 'other'], debounceMs: 10000 });
    await b.warm();
    expect(b.get('doc')).toBe('B');
    expect(idb.map.get('doc')).toBe('B'); // 主存没有被旧副本回灌
  });

  it('B 写主存也失败：flush 明确报错（onFlushFail 拿到这个键），之后读回的是两边一致的旧值', async () => {
    const ls = fakeLs();
    const idb = fakeIdb();
    const a = createStore({ idb, ls, warmKeys: ['doc'], debounceMs: 10000 });
    const failed: string[][] = [];
    a.onFlushFail((keys) => failed.push(keys));
    await a.warm();
    a.set('doc', 'A');
    await a.flush();
    expect(failed).toEqual([]);
    ls.full = true;
    idb.failWrites = true;
    a.set('doc', 'B');
    await a.flush();
    expect(failed).toEqual([['doc']]);
  });

  it('镜像被跳过（超过 mirrorLimit）：主存写成后 LS 里不再有这个键的旧值', async () => {
    const ls = fakeLs();
    const idb = fakeIdb();
    const a = createStore({ idb, ls, warmKeys: ['doc'], debounceMs: 10000, mirrorLimit: 10 });
    await a.warm();
    a.set('doc', 'small');
    await a.flush();
    expect(ls.map.get('doc')).toBe('small');
    a.set('doc', 'x'.repeat(50));
    await a.flush();
    expect(ls.map.has('doc')).toBe(false);
    expect(idb.map.get('doc')).toBe('x'.repeat(50));
    // 再写回小的：照常镜像
    a.set('doc', 'tiny');
    await a.flush();
    expect(ls.map.get('doc')).toBe('tiny');
  });

  it('没有主存（只有 localStorage）时镜像失败：不删 LS 里那份（那是唯一一份存档）', async () => {
    const ls = fakeLs();
    const a = createStore({ idb: null, ls, warmKeys: ['doc'], debounceMs: 10000 });
    await a.warm();
    a.set('doc', 'A');
    await a.flush();
    ls.full = true;
    a.set('doc', 'B');
    await a.flush();
    expect(ls.map.get('doc')).toBe('A');
  });

  it('flush 中途又写了一次：只在写进主存的就是最新值时才删 LS 旧副本', async () => {
    const ls = fakeLs();
    const idb = fakeIdb();
    const a = createStore({ idb, ls, warmKeys: ['doc'], debounceMs: 10000, mirrorLimit: 10 });
    await a.warm();
    a.set('doc', 'A');
    await a.flush();
    a.set('doc', 'y'.repeat(20)); // 跳过镜像
    a.set('doc', 'B'); // 又镜像成功
    await a.flush();
    expect(ls.map.get('doc')).toBe('B');
  });
});
