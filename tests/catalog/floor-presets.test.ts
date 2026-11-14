/* S28-47：地面预设表的不变量。
 *
 * FLOOR_PRESETS 写在 app.html 里（带程序化贴图参数，是 app 数据而不是 src/ 模块），
 * 这里按源码把那张表原样读出来求值，守住三条：
 *   1. id 唯一 —— FLOOR_BY_ID = new Map(...) 遇到重复 id 只留后一条：选择器里出现两张同名卡、
 *      点哪张都铺后一条，旧档的颜色也悄悄变了（S27d 加的第二条 walnutHerring 就是这样把 S16 那条盖掉的）；
 *   2. walnutHerring 是 S16 的那一条（rgb [106,72,48]、seed 3106）—— 旧档外观以它为准；
 *   3. 整屋配色每套方案引用的地面 id 都在表里（套用后不会退回缺省地板）。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = readFileSync(join(root, 'app.html'), 'utf8');

/** 从 app.html 里取出 `<head>[ … ];` 这一段数组字面量并求值（字面量里只有对象 / 数组 / 注释） */
function literal(head: string): Array<Record<string, unknown>> {
  const a = html.indexOf(head);
  if (a < 0) throw new Error('app.html 里找不到 ' + head);
  const b = html.indexOf('\n];', a);
  if (b < 0) throw new Error(head + ' 没有收尾的 ];');
  const src = html.slice(a + head.length - 1, b + 2);
  return new Function('return ' + src)() as Array<Record<string, unknown>>;
}

const FLOOR = literal('const FLOOR_PRESETS=[');
const SCHEMES = literal('var SCHEMES=[');

describe('S28-47 地面预设表', () => {
  it('读得出来（不是空表）', () => {
    expect(FLOOR.length).toBeGreaterThan(40);
  });

  it('id 唯一（Map 化之后不会有哪一条被后一条盖掉）', () => {
    const seen = new Map<string, number>();
    for (const p of FLOOR) seen.set(String(p.id), (seen.get(String(p.id)) || 0) + 1);
    const dup = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
    expect(dup).toEqual([]);
  });

  it('名字也唯一（选择器里不会出现两张同名卡）', () => {
    const names = FLOOR.map((p) => String(p.name));
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it('walnutHerring = S16 那一条（旧档外观不变）', () => {
    const w = FLOOR.filter((p) => p.id === 'walnutHerring');
    expect(w.length).toBe(1);
    expect(w[0]!.rgb).toEqual([106, 72, 48]);
    expect(w[0]!.seed).toBe(3106);
  });

  it('整屋配色引用的地面 id 都在表里', () => {
    const ids = new Set(FLOOR.map((p) => String(p.id)));
    for (const sc of SCHEMES) {
      expect(ids.has(String(sc.floor)), `${String(sc.id)}.floor=${String(sc.floor)}`).toBe(true);
      expect(ids.has(String(sc.wetFloor)), `${String(sc.id)}.wetFloor=${String(sc.wetFloor)}`).toBe(true);
    }
  });
});
