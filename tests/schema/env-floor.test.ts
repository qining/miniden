/* 住在几楼 env.floor（可选，1–60 的整数）：sanitize 原样留着 ⇔ validate 不报 ⇔ JSON Schema 收；坏值只修这个字段；旧档（没有它）一个字节不变 */
import { describe, expect, it } from 'vitest';
import { blankDoc, validate, repairDoc, projectSchema, ENV_FLOOR_MAX } from '../../src/schema/project';
import { sanitizeDoc, ENV_FLOOR } from '../../src/schema/finish';

type Rec = Record<string, any>;
const doc = (floor?: unknown): Rec => {
  const d = blankDoc('几楼') as unknown as Rec;
  if (floor !== undefined) d.env.floor = floor;
  return d;
};
const paths = (d: Rec) => validate(d as never).map((e) => e.path);

describe('env.floor', () => {
  it('不写 = 自动：洗完一个字节不变、validate 不报、空白文档里没有这一项', () => {
    const d = doc(),
      before = JSON.stringify(d);
    expect(d.env).toEqual({ preset: 'seattle-city', mode: 'day' });
    expect(sanitizeDoc(d)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
    expect(paths(d)).toEqual([]);
  });
  it('合法：1 / 25 / 60 原样留着', () => {
    for (const v of [1, 25, ENV_FLOOR_MAX]) {
      const d = doc(v),
        before = JSON.stringify(d);
      expect(sanitizeDoc(d)).toEqual([]);
      expect(JSON.stringify(d)).toBe(before);
      expect(paths(d)).toEqual([]);
    }
  });
  it('坏值：validate 报 env.floor；数取整夹进范围、不是数就丢掉，preset / mode 不动', () => {
    for (const [v, want] of [
      [0, 1],
      [-3, 1],
      [99, 60],
      [12.4, 12],
      ['12', undefined],
      [null, undefined],
      [{}, undefined],
    ] as Array<[unknown, number | undefined]>) {
      const d = doc(v);
      d.env.preset = 'forest';
      d.env.mode = 'night';
      expect(paths(d)).toContain('env.floor');
      expect(sanitizeDoc(d).map((e) => e.path)).toEqual(['env.floor']);
      expect(d.env.floor).toBe(want);
      expect([d.env.preset, d.env.mode]).toEqual(['forest', 'night']);
      expect(paths(d)).toEqual([]);
    }
  });
  it('repairDoc 只动这个字段；两处的范围是同一个；JSON Schema 收 1–60 的整数、不必填', () => {
    const d = doc(500);
    d.env.preset = 'seaview';
    expect(repairDoc(d).ok).toBe(true);
    expect(d.env).toEqual({ preset: 'seaview', mode: 'day', floor: 60 });
    expect(ENV_FLOOR[1]).toBe(ENV_FLOOR_MAX);
    const env = (projectSchema() as Rec).properties.env;
    expect(env.properties.floor).toEqual({ type: 'integer', minimum: ENV_FLOOR[0], maximum: ENV_FLOOR_MAX });
    expect(env.required).toEqual(['preset', 'mode']);
  });
});
