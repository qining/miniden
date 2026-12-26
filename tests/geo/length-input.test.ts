/* 长度输入：全 app 一份解析（parseDistance）—— 新手会打的每一种写法都认，认不出的说认不出，不悄悄丢字符 */
import { describe, expect, it } from 'vitest';
import { maybeFeet, parseDistance } from '../../src/geo/image-trace';

const ft = (n: number) => n * 0.3048;

describe('同一套写法', () => {
  it.each([
    [`26'`, ft(26)],
    [`19'6"`, ft(19.5)],
    [`19' 6`, ft(19.5)],
    [`19'6''`, ft(19.5)],
    [`5ft 3in`, ft(5.25)],
    [`12'-6"`, ft(12.5)],
    [`2.4m`, 2.4],
    [`240cm`, 2.4],
    [`240 cm`, 2.4],
    ['１９＇６＂', ft(19.5)],
    ['19‘6“', ft(19.5)],
    ['2，4m', 2.4],
    [`36"`, 0.9144],
  ])('%s', (raw, m) => {
    for (const u of ['cm', 'in', 'm'] as const) expect(parseDistance(raw, u)).toBeCloseTo(m, 6);
  });
  it('没写单位：按调用方给的单位', () => {
    expect(parseDistance('26', 'in')).toBeCloseTo(26 * 0.0254, 9);
    expect(parseDistance('26', 'cm')).toBeCloseTo(0.26, 9);
  });
  it('0 只在说明允许时算数（窗台 / 离地）；认不出、负数一律 null', () => {
    expect(parseDistance('0', 'cm')).toBeNull();
    expect(parseDistance('0', 'cm', true)).toBe(0);
    for (const bad of ['abc', '-5', '12x', '1 2 3', `6'7'`, '26 apples', ''])
      expect(parseDistance(bad, 'in', true)).toBeNull();
  });
});

describe('maybeFeet：一居室标成 26 米宽 → 问一句是不是英尺', () => {
  it('长边 26 m → 按英尺 7.9 m', () => expect(maybeFeet(26, 1000, 1000, 800)).toBeCloseTo(ft(26), 6));
  it('12 m 的公寓、70 m 的楼都不问', () => {
    expect(maybeFeet(12, 1000, 1000, 800)).toBeNull();
    expect(maybeFeet(70, 1000, 1000, 800)).toBeNull();
  });
});
