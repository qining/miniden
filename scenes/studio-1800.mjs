/* 场景 1 · 月租约 US$1,800 的市中心 studio（488 sq ft）。
   真实户型：Camden NoMa II 的 S4.2，Washington DC，US$1,709/月（含必缴费 US$1,837），2026-12 官网价。
   坐标 = 在官方户型图（1454 px 宽）上量到的像素；41.65 px/ft 由图上标注 12'8" × 19'3" 反推（两处互差 < 1%）。 */
import { plan } from './lib.mjs';

const p = plan({
  name: 'Downtown studio',
  ox: 415,
  oy: 358.5,
  pxPerFt: 41.65,
  ceilingH: 9, // 图上没标；按照片里门（6'8"）与天花的比例估
  source: 'https://www.camdenliving.com/apartments/washington-dc/camden-noma/available-apartments',
});
const T = 15; // 内隔墙 4 3/8"

// 外墙
p.wall(415, 358.5, 577, 358.5, 41);
for (const [a, b] of [
  [577, 701.3],
  [701.3, 825.7],
  [825.7, 950],
])
  p.window(a, 358.5, b, 358.5, 41, { sill: 2.7, head: 8, curtain: { style: 'roller', color: '#e9e7e1' } });
p.wall(950, 358.5, 1066, 358.5, 41);
p.wall(1066, 358.5, 1066, 1082, 36);
p.wall(1066, 1082, 1073.5, 1082, T);
p.wall(1073.5, 1082, 1073.5, 1634, 21);
p.wall(415, 358.5, 415, 1634, 29);
p.wall(415, 1634, 686, 1634, 21);
p.wall(686, 1634, 686, 1592, 56);
p.wallWith(686, 1592, 930, 1592, 20, [{ a: 781, b: 905, door: { kind: 'swing', hinge: 1, side: 1 } }]);
p.wall(930, 1592, 930, 1634, T);
p.wall(930, 1634, 1073.5, 1634, 21);
// 机械间
p.wall(575, 358.5, 575, 507, T);
p.wallWith(415, 507, 575, 507, T, [{ a: 459, b: 562, door: { kind: 'swing', hinge: 0, side: 1 } }]);
// 储物柜 / 洗烘 / 热水器 / 衣柜（东侧一列）
p.wall(945, 992, 1066, 992, 12);
p.wallWith(945, 992, 945, 1082, T, [{ a: 1006, b: 1067, door: { kind: 'swing', hinge: 1, side: -1 } }]);
p.wall(930, 1082, 1066, 1082, T);
p.wallWith(930, 1082, 930, 1592, T, [
  { a: 1097, b: 1205, door: { kind: 'swing', hinge: 1, side: -1 } },
  { a: 1247, b: 1342, door: { kind: 'swing', hinge: 1, side: -1 } },
  { a: 1417, b: 1564, door: { kind: 'double', side: -1 } },
]);
p.wall(930, 1225, 1073.5, 1225, 28);
p.wall(930, 1356, 1073.5, 1356, T);
// 睡眠凹区 / 浴室 / 走廊衣柜
p.wall(415, 1189, 761, 1189, T);
p.wallWith(761, 1075, 761, 1348, T, [{ a: 1235, b: 1316, door: { kind: 'swing', hinge: 0, side: 1 } }]);
p.wall(665, 1348, 761, 1348, T);
p.wallWith(665, 1189, 665, 1634, T, [{ a: 1370, b: 1486, door: { kind: 'swing', hinge: 1, side: -1 } }]);
// 结构柱
p.solid(1006, 379, 1048, 451, '柱');
p.solid(1033, 998, 1048, 1075, '柱');

const grey = { floor: { mat: 'lvpGrey', angle: 90 }, wallColor: '#d9d9d6', base: { c: 'white', h: 10 } };
p.room(
  'Living',
  640,
  800,
  [
    [430, 514],
    [582, 514],
    [582, 379],
    [1048, 379],
    [1048, 986],
    [938, 986],
    [938, 1075],
    [923, 1075],
    [923, 1582],
    [714, 1582],
    [714, 1495],
    [672, 1495],
    [672, 1355],
    [768, 1355],
    [768, 1075],
    [754, 1075],
    [754, 1181],
    [430, 1181],
  ],
  grey
);
p.room(
  'Bath',
  550,
  1300,
  [
    [430, 1197],
    [658, 1197],
    [658, 1622],
    [430, 1622],
  ],
  { floor: { mat: 'tileGrey60x120' }, wallColor: '#e4e4e1', base: { c: 'white', h: 10 } }
);
p.room(
  'W/D',
  1000,
  1150,
  [
    [938, 1090],
    [1063, 1090],
    [1063, 1211],
    [938, 1211],
  ],
  grey
);
p.room(
  'Closet',
  1000,
  1490,
  [
    [938, 1364],
    [1063, 1364],
    [1063, 1623],
    [938, 1623],
  ],
  grey
);

p.fixture('vanity', 430, 1197, 519, 1362, { fa: 'E' });
p.fixture('toilet', 456, 1372, 527, 1481, { dir: 'S', rot: 270 });
p.fixture('tub', 453, 1500, 658, 1620, {});
p.fixture('mirror', 430, 1210, 436, 1350, { fa: 'E' });

// 一字厨房：灶 + 微波炉一体烟机 → 洗碗机 → 水槽 → 冰箱（上方短吊柜）
p.run({
  path: [
    [p.X(1048), p.Y(451)],
    [p.X(1048), p.Y(988)],
  ],
  depth: p.L(88),
  topH: 3,
  door: '#4a3528',
  panel: 'handleless',
  top: 'quartzWhite',
  upper: { h: 90, gap: 45, c: '#f4f5f5' },
  modules: [
    { at: p.L(534 - 451), type: 'cooktop', w: 2.5 },
    { at: p.L(645 - 451), type: 'dishwasher', w: 2 },
    { at: p.L(746 - 451), type: 'sink', w: 1.9 },
    { at: p.L(924 - 451), type: 'fridge', w: 3, over: true }, // 冰箱上方那段短吊柜
    { at: p.L(534 - 451), type: 'hood', w: 2.5, hood: 'micro' },
  ],
});

const it = (ref, x, y, rot, o = {}) => ({ ref, x: p.X(x), y: p.Y(y), rot, ...o });
const items = [
  it('idanas_qm', 545, 1027, 180),
  it('nordli_ns', 710, 1146, 180),
  it('kivik2', 735, 720, 90),
  it('besta120', 459, 765, 270),
  it('tv-65', 435, 765, 270, { z: 3.6 }),
  it('vihals', 740, 465, 0),
  it('vihals-chair-1', 640, 465, 270),
  it('vihals-chair-1', 840, 465, 90),
  // 月租房的洗衣机 / 烘干机是房东配的 = 已有，不进采购预算
  it('washer-27', 1006, 1151, 90, { st: 'own' }),
  it('dryer-27', 1006, 1151, 90, { z: 3.26, st: 'own' }),
  it('dl-6', 845, 1180, 0),
  it('dl-6', 845, 1450, 0),
];

/* 机位：官方 360° 全景截的固定视角（水平 90°、俯 8°、3:2）；dir = 图纸正上方起顺时针 */
const A = { x: p.X(755), y: p.Y(842), eye: 5, hfov: 90, pitch: -8 };
const B = { x: p.X(801), y: p.Y(1410), eye: 5, hfov: 90, pitch: -8 };
export default {
  id: 'studio-1800',
  doc: p.doc,
  items,
  areaSqft: 488,
  dims: [
    ['Studio 12\'8" 到台面前沿', p.X(960) - p.X(430), 12.667],
    ['Studio 19\'3"', p.Y(1181) - p.Y(379), 19.25],
  ],
  shots: [
    { photo: 'photo-living-window.jpg', ...A, dir: 0 },
    { photo: 'photo-kitchen-window-corner.jpg', ...A, dir: 45 },
    { photo: 'photo-kitchen.jpg', ...A, dir: 90 },
    { photo: 'photo-fridge-wd-hall.jpg', ...A, dir: 135 },
    { photo: 'photo-sleeping-area.jpg', ...A, dir: 185 },
    { photo: 'photo-tv-wall.jpg', ...A, dir: 270 },
    { photo: 'photo-from-entry.jpg', ...B, dir: 3 },
  ],
};
