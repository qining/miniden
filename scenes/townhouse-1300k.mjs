/* 场景 3 · 约 US$1,300,000 的三层联排（标称 2,319 sq ft，双车库在一层）。
   真实户型：Toll Brothers 的 Grayland，Cross Kirkland Towns，Kirkland WA，2026-12-25 官网起价 US$1,299,995。
   坐标 = 三张官方户型图（1400 px 宽）上量到的像素；52.2 px/ft，标注互差 0.3%。
   三层对齐：按楼梯间和外墙，一层图 = 二层图 +(2, 28) px，三层图 = 二层图 +(3, 9) px。
   【已知出入】Flex 图上标 9'，墙间净宽只有 8.4 ft（9' 应含隔墙厚），按图不按字；照片全是官方效果图，厨房里没画 PTRY 高柜。
   面积口径：三层外轮廓（含墙）940 + 892 + 1,025；减去车库连墙 469 和三层楼梯洞 70 = 2,318，与标称 2,319 一致
   （标称 = 含墙的居住面积，不含车库、门廊、露台；楼梯只算一次）。房间净面积合计 2,544，其中车库 430。
   app 里没有、用近似件顶的：车库门（推拉门）、楼梯扶手与半墙（没画）。 */
import { plan, stack } from './lib.mjs';

const SRC = 'https://www.tollbrothers.com/luxury-homes-for-sale/Washington/Cross-Kirkland-Towns/Grayland';
const floor = (name, ox, oy, lv) => plan({ name, ox, oy, pxPerFt: 52.2, ceilingH: 9, source: SRC, lv });
const g = floor('1F', 70, 62, 'lv1');
const m = floor('2F', 68, 34, 'lv2');
const u = floor('3F', 71, 43, 'lv3');

const sw = (hinge, side, o = {}) => ({ kind: 'swing', hinge, side, panel: 'shaker', ...o });
const box = (x1, y1, x2, y2) => [
  [x1, y1],
  [x2, y1],
  [x2, y2],
  [x1, y2],
];
const base = { c: 'white', h: 14 };
const wood = { floor: { mat: 'lvpOak', angle: 0 }, wallColor: '#ece8e1', base };
const carpet = { floor: { mat: 'carpetGrey' }, wallColor: '#ece8e1', base };
const tile = { floor: { mat: 'marbleGrey' }, wallColor: '#ece8e1', base };
const white = '#f1f0ec';
const lights = (p, pts) => pts.forEach(([x, y]) => p.it('dl-6', x, y));

/* ================= 一层：套房 + 门厅 + 双车库 ================= */
g.outline([
  [70, 62],
  [1340, 62],
  [1340, 2235],
  [321, 2235],
  [321, 1443],
  [70, 1443],
]);
g.wall(70, 94, 370, 94, 64);
g.window(370, 94, 526, 94, 64, { sill: 2.4, head: 8, style: 'hung', frame: white });
g.wall(526, 94, 1340, 94, 64);
g.wall(94.5, 62, 94.5, 665, 49);
g.wall(100, 665, 100, 797, 60);
g.wall(78.5, 797, 78.5, 1443, 17);
g.wall(1316, 62, 1316, 797, 48);
g.wall(1332, 797, 1332, 2235, 16);
g.wallWith(1023, 126, 1023, 790, 16, [
  { a: 139, b: 260, door: sw(0, 1) },
  { a: 648, b: 768, door: sw(1, 1) },
]);
g.wall(1023, 545, 1316, 545, 16);
g.wall(119, 669, 458, 669, 16);
g.wall(286, 669, 286, 798, 16);
g.wall(449.5, 669, 449.5, 798, 17);
g.wallWith(278, 790, 1340, 790, 16, [
  { a: 307, b: 428, door: sw(1, -1) },
  { a: 475, b: 605, door: sw(0, 1) },
]);
g.wallWith(321, 992.5, 1340, 992.5, 25, [{ a: 395, b: 533, door: sw(0, 1) }]);
g.wall(333.5, 992.5, 333.5, 2235, 25);
g.wallWith(70, 1430.5, 346, 1430.5, 25, [{ a: 113, b: 269, door: sw(0, 1, { color: '#3b3f45' }) }]);
// 车库门：目录里没有卷帘门，用双扇推拉门占住 16 ft 的洞口
g.wallWith(321, 2218.5, 1340, 2218.5, 33, [{ a: 414, b: 1250, door: { kind: 'slide', side: 1 } }]);
g.patio(70, 1443, 321, 1995);
// 楼梯：东侧平台折返，上到二层
g.stair(
  [
    [721, 889],
    [1233, 889],
    [1233, 1088],
    [902, 1088],
  ],
  180,
  { steps: 16 }
);

g.room(
  'Bedroom suite',
  580,
  430,
  [
    [119, 126],
    [1015, 126],
    [1015, 782],
    [458, 782],
    [458, 661],
    [119, 661],
  ],
  carpet
);
g.room('Bath', 1100, 340, box(1031, 126, 1292, 537), tile);
g.room('Walk-in closet', 1170, 690, box(1031, 553, 1292, 782), carpet);
g.room('Closet', 367, 730, box(294, 677, 441, 782), carpet);
g.room(
  'Foyer',
  200,
  1230,
  [
    [130, 677],
    [278, 677],
    [278, 798],
    [1324, 798],
    [1324, 980],
    [321, 980],
    [321, 1418],
    [87, 1418],
    [87, 797],
    [130, 797],
  ],
  wood
);
g.room('2-car garage', 840, 1700, box(346, 1005, 1324, 2202), {
  floor: { mat: 'concrete' },
  wallColor: '#e9e8e5',
});

g.fx('vanity', 1196, 126, 1292, 258, 'E', { cab: '#4a4a4a' });
g.fx('toilet', 1158, 300, 1292, 382, 'E');
g.fx('shower', 1031, 407, 1292, 537, 'N', { form: 'rect', frame: 'black' });
g.fx('mirror', 1287, 141, 1292, 243, 'E', { shape: 'rect', msize: '60x90', mz: 100 });

g.it('malm_qm', 300, 400, 270);
g.it('nordli_ns', 160, 215, 270);
g.it('nordli_ns', 160, 585, 270);
g.it('storklinta6', 974, 455, 90);
g.it('tv-55', 1009, 455, 90, { z: 4 });
g.it('rigga', 1190, 600, 0);
g.it('nipasen', 204, 707, 0);
g.it('stall', 102, 1120, 270);
g.it('billy', 370, 1300, 270);
g.it('billy', 370, 1445, 270);
g.it('strider12-blue', 480, 1650, 90);
lights(g, [
  [400, 400],
  [800, 400],
  [1160, 330],
  [200, 1100],
  [540, 890],
  [840, 1400],
  [840, 1900],
]);

/* ================= 二层：起居 / 餐 / 厨 ================= */
// 右边多给几个共线点：岛台柜体朝哪边是按「轮廓顶点的平均位置」猜的，顶点不够偏右时岛台会翻到西边
m.outline([
  [68, 34],
  [825, 34],
  [825, 745],
  [1338, 745],
  [1338, 1000],
  [1338, 1250],
  [1338, 1500],
  [1338, 1750],
  [1338, 2000],
  [1338, 2286],
  [319, 2286],
  [319, 2024],
  [68, 2024],
]);
const hung = { style: 'hung', frame: white, sill: 2.35, head: 8 };
m.wall(68, 46.5, 196, 46.5, 25);
m.window(196, 46.5, 353, 46.5, 25, hung);
m.wall(353, 46.5, 368, 46.5, 25);
m.window(368, 46.5, 524, 46.5, 25, hung);
m.wall(524, 46.5, 541, 46.5, 25);
m.window(541, 46.5, 697, 46.5, 25, hung);
m.wall(697, 46.5, 825, 46.5, 25);
m.wall(76, 34, 76, 2024, 16);
m.solid(84, 257, 175, 571, '壁炉', { column: true });
m.wall(812.5, 34, 812.5, 76, 25);
m.window(812.5, 76, 812.5, 390, 25, { style: 'slide', frame: white, sill: 3.25, head: 7.9 });
m.wall(812.5, 390, 812.5, 415, 25);
m.window(812.5, 415, 812.5, 727, 25, { style: 'slide', fullHeight: true, sill: 0, head: 9, frame: white });
m.wall(812.5, 727, 812.5, 770, 25);
m.wall(800, 757.5, 1338, 757.5, 25);
m.wall(1329.5, 34, 1329.5, 1444, 17);
m.wall(1325.5, 1444, 1325.5, 2286, 25);
m.patio(825, 34, 1321, 745);
// 楼梯间与 powder
m.wall(938, 961, 1139, 961, 16);
m.wall(892, 1159, 1338, 1159, 16);
m.solid(892, 1151, 982, 1263, '管井', { column: true });
m.wallWith(974.5, 1167, 974.5, 1444, 16, [{ a: 1285, b: 1406, door: sw(1, 1) }]);
m.wall(892, 1440, 1338, 1440, 24);
// Flex 与储藏室
m.wall(68, 1464.5, 546, 1464.5, 17);
m.wallWith(533.5, 1456, 533.5, 2015, 25, [{ a: 1577, b: 1895 }]);
m.wall(68, 2011.5, 110, 2011.5, 25);
m.window(110, 2011.5, 266, 2011.5, 25, { ...hung, style: 'fixed', sill: 3.1, head: 7.8 });
m.wall(266, 2011.5, 343, 2011.5, 25);
m.wall(343, 2007, 546, 2007, 16);
m.wall(331, 2011.5, 331, 2286, 24);
m.wallWith(538, 2007, 538, 2286, 16, [{ a: 2033, b: 2153, door: sw(0, -1) }]);
m.wall(319, 2273.5, 579, 2273.5, 25);
for (const [a, b, c] of [
  [579, 735, 751],
  [751, 907, 924],
  [924, 1080, 1338],
]) {
  m.window(a, 2273.5, b, 2273.5, 25, { ...hung, sill: 2.45 });
  m.wall(b, 2273.5, c, 2273.5, 25);
}
m.stair(
  [
    [809, 861],
    [1230, 861],
    [1230, 1060],
    [809, 1060],
  ],
  180,
  { steps: 16 }
);

m.room(
  'Great room',
  440,
  640,
  [
    [84, 59],
    [800, 59],
    [800, 770],
    [84, 770],
    [84, 571],
    [175, 571],
    [175, 257],
    [84, 257],
  ],
  wood
);
m.room(
  'Dining',
  430,
  960,
  [
    [84, 770],
    [1321, 770],
    [1321, 1151],
    [892, 1151],
    [892, 1456],
    [84, 1456],
  ],
  wood
);
const bs = (a, b) => ({
  a: [m.X(a[0]), m.Y(a[1])],
  b: [m.X(b[0]), m.Y(b[1])],
  tile: { mat: 'slabMarble', h: 'splash' },
});
m.room('Kitchen', 660, 1560, box(546, 1456, 1313, 2261), { ...wood, faces: [bs([1313, 1456], [1313, 2261])] });
m.room('Flex / office', 300, 1500, box(84, 1473, 521, 1999), wood);
m.room('Powder', 1150, 1380, box(982, 1167, 1321, 1428), wood);
m.room('Pantry', 430, 2200, box(343, 2015, 530, 2261), wood);

const kit = { door: '#eeece5', panel: 'flat', top: 'marble', topH: 3 };
// 一整面墙：食品柜 → 嵌入式冰箱 → 灶台 + 烟机 → 微波炉 / 烤箱高柜
m.counter([1313, 1456], [1313, 2261], 105, {
  ...kit,
  upper: { h: 100, gap: 48, c: 'same' },
  modules: [
    { at: m.L(25), type: 'tall', w: m.L(50) },
    { at: m.L(50 + 90), type: 'fridgeIn', w: m.L(180) },
    { at: m.L(1914 - 1456), type: 'cooktop', w: 3 },
    { at: m.L(1914 - 1456), type: 'hood', w: 3, hood: 'under' },
    { at: m.L(2202 - 1456), type: 'oven', oven: 'combo', w: m.L(118) },
  ],
});
// 岛台：柜体 3 ft 深 + 西侧 1 ft 悬挑台面（悬挑 = 柜体高压到几乎没有的一条台面）
m.counter([842, 1661], [842, 2053], 158, {
  ...kit,
  door: '#4c4b4a',
  modules: [
    { at: m.L(1767 - 1661), type: 'dishwasher', w: 2 },
    { at: m.L(1897 - 1661), type: 'sink', w: 2.3 },
  ],
});
m.counter([790, 1661], [790, 2053], 52, { top: 'marble', h: 0.02 });

m.fx('vanity', 1037, 1167, 1131, 1244, 'N', { form: 'pedestal', wcm: undefined });
m.fx('toilet', 1204, 1167, 1286, 1300, 'N');
m.fx('mirror', 1033, 1167, 1135, 1172, 'N', { shape: 'round', msize: 'd60', mz: 125 });

m.it('tatarlonn', 440, 350, 90);
m.it('soderhamn3', 711, 300, 90);
m.it('morabo1-0', 300, 138, 0);
m.it('morabo1-0', 465, 138, 0);
m.it('listerby_ct', 490, 372, 90);
m.it('gladom', 700, 520, 0);
m.it('blidvader-0', 700, 520, 0, { z: 1.739 });
m.it('fp-gas36', 195, 414, 270); // 壁炉嵌在烟囱柱里，电视挂在壁炉台上方
m.it('tv-65', 181, 414, 270, { z: 4.757 });
m.it('ficus-lyrata-12', 152, 166, 0);
m.it('ficus-lyrata-12', 152, 645, 0);
m.it('karskar240', 430, 1115, 0);
for (const x of [300, 430, 560]) {
  m.it('lisabo_ch', x, 1003, 0);
  m.it('lisabo_ch', x, 1227, 180);
}
m.it('branch-6', 430, 1115, 0);
m.it('besta180', 120, 1115, 270);
m.it('art-wide-a', 87, 1115, 270, { z: 3.4 });
m.it('tiphede', 270, 1735, 90);
m.it('lagkapten140', 260, 1690, 0);
m.it('dyvlinge-1', 260, 1562, 0);
m.it('murphy-1', 170, 1870, 180);
m.it('murphy-1', 330, 1870, 180);
m.it('uppvind-0', 128, 1512, 0);
m.it('blodflaeder-seine', 87, 1735, 270, { z: 4 });
for (const y of [1740, 1857, 1974]) m.it('skogsta_st', 758, y, 270);
// 有顶露台的户外餐桌
m.it('lisabo140', 1080, 380, 90);
for (const y of [320, 440]) {
  m.it('lisabo_ch', 985, y, 270);
  m.it('lisabo_ch', 1175, y, 90);
}
lights(m, [
  [300, 300],
  [620, 300],
  [620, 640],
  [700, 1300],
  [880, 1640],
  [1090, 1640],
  [1090, 2090],
  [700, 2090],
  [300, 1735],
]);

/* ================= 三层：卧室 ================= */
u.outline([
  [71, 43],
  [1341, 43],
  [1341, 2294],
  [321, 2294],
  [321, 2032],
  [71, 2032],
]);
u.wall(71, 55.5, 315, 55.5, 25);
u.window(315, 55.5, 471, 55.5, 25, { style: 'fixed', frame: white, sill: 4.5, head: 7.95, frost: true });
u.wall(471, 55.5, 755, 55.5, 25);
u.window(755, 55.5, 1173, 55.5, 25, { style: 'slide', panes: 3, frame: white, sill: 3.1, head: 7.95 });
u.wall(1173, 55.5, 1341, 55.5, 25);
u.wall(79, 43, 79, 1069, 16);
u.wall(91, 1069, 91, 1398, 40);
u.wall(79, 1398, 79, 2032, 16);
u.wall(1333, 43, 1333, 1660, 16);
u.wall(1328.5, 1660, 1328.5, 2294, 25);
u.wall(71, 2019.5, 113, 2019.5, 25);
u.window(113, 2019.5, 269, 2019.5, 25, { style: 'hung', frame: white, sill: 2.4, head: 8 });
u.wall(269, 2019.5, 346, 2019.5, 25);
u.wallWith(346, 2015.5, 630, 2015.5, 16, [{ a: 414, b: 535, door: sw(1, -1) }]);
u.wall(333.5, 2019.5, 333.5, 2294, 25);
u.wall(556, 2015.5, 556, 2294, 16);
u.wall(321, 2281.5, 582, 2281.5, 25);
for (const [a, b, c] of [
  [582, 738, 754],
  [754, 910, 926],
  [926, 1083, 1341],
]) {
  u.window(a, 2281.5, b, 2281.5, 25, { style: 'hung', frame: white, sill: 2.4, head: 8 });
  u.wall(b, 2281.5, c, 2281.5, 25);
}
u.wallWith(617.5, 43, 617.5, 639.5, 25, [{ a: 85, b: 215, door: sw(0, -1) }]);
u.wallWith(622, 639.5, 622, 2015.5, 16, [
  { a: 1234, b: 1364, door: sw(1, -1) },
  { a: 1433, b: 1562, door: sw(0, -1) },
]);
u.wall(79, 337, 277, 337, 16);
u.wallWith(269, 337, 269, 639.5, 16, [{ a: 362, b: 483, door: sw(0, -1) }]);
u.wallWith(79, 639.5, 622, 639.5, 17, [{ a: 328, b: 458, door: sw(1, -1) }]);
u.solid(87, 648, 155, 715, '管井', { column: true });
u.wall(71, 1069, 622, 1069, 16);
u.wall(71, 1398, 622, 1398, 16);
u.wallWith(622, 771, 1333, 771, 16, [{ a: 647, b: 795, door: sw(0, 1) }]);
u.wall(812, 1171.5, 1341, 1171.5, 25);
u.wallWith(820, 1171.5, 820, 1660, 16, [
  { a: 1306, b: 1427, door: sw(1, 1) },
  { a: 1498, b: 1619, door: sw(1, -1) },
]);
u.wall(820, 1452.5, 1333, 1452.5, 17);
u.wall(914, 1452.5, 914, 1660, 16);
u.wallWith(622, 1660, 1341, 1660, 16, [
  { a: 656, b: 786, door: sw(0, -1) },
  { a: 945, b: 1066, door: sw(0, 1) },
]);

u.room('Primary bedroom', 960, 250, box(630, 68, 1325, 763), carpet);
u.room(
  'Primary bath',
  400,
  200,
  [
    [87, 68],
    [605, 68],
    [605, 631],
    [277, 631],
    [277, 329],
    [87, 329],
  ],
  tile
);
u.room('WC', 174, 440, box(87, 345, 261, 631), tile);
u.room(
  'Walk-in closet',
  340,
  820,
  [
    [155, 648],
    [614, 648],
    [614, 1061],
    [87, 1061],
    [87, 715],
    [155, 715],
  ],
  carpet
);
u.room('Laundry', 400, 1180, box(111, 1077, 614, 1390), tile);
u.room('Bedroom 3', 500, 1640, box(87, 1406, 614, 2007), carpet);
u.room('Closet', 450, 2150, box(346, 2024, 548, 2269), carpet);
u.room(
  'Bedroom 4',
  860,
  1860,
  [
    [630, 1668],
    [1316, 1668],
    [1316, 2269],
    [564, 2269],
    [564, 2024],
    [630, 2024],
  ],
  carpet
);
u.room(
  'Hall',
  720,
  1240,
  [
    [630, 779],
    [1325, 779],
    [1325, 1159],
    [812, 1159],
    [812, 1652],
    [630, 1652],
  ],
  carpet
);
u.room('Bath', 960, 1400, box(828, 1184, 1325, 1444), tile);
u.room('Closet', 1200, 1560, box(922, 1461, 1325, 1652), carpet);
u.room('Linen', 867, 1560, box(828, 1461, 906, 1652), carpet);

const dark = '#474747';
u.fx('shower', 87, 68, 236, 329, 'E', { form: 'rect', frame: 'black' });
u.fx('vanity', 510, 265, 605, 631, 'E', { cab: dark });
u.fx('mirror', 600, 277, 605, 619, 'E', { shape: 'rect', msize: '200x115', mz: 94 });
u.fx('toilet', 133, 498, 215, 631, 'S');
u.fx('vanity', 828, 1184, 1039, 1279, 'N', { cab: dark });
u.fx('mirror', 865, 1184, 1002, 1189, 'N', { shape: 'rect', msize: '80x90', mz: 100 });
u.fx('toilet', 1076, 1184, 1158, 1317, 'N');
u.fx('tub', 1194, 1184, 1325, 1444, 'W');

u.it('idanas_qm', 1131, 480, 90);
u.it('nordli_ns', 1284, 302, 90);
u.it('nordli_ns', 1284, 658, 90);
u.it('fagel6', 676, 440, 270);
u.it('tv-65', 636, 440, 270, { z: 4.3 });
u.it('art-pair', 1322, 480, 90, { z: 4.6 });
u.it('arstid-t0', 1284, 302, 90, { z: 1.772 });
u.it('arstid-t0', 1284, 658, 90, { z: 1.772 });
u.it('wardrobe-150', 217, 1009, 180);
u.it('wardrobe-150', 480, 1009, 180);
u.it('washer-27', 178, 1155, 270);
u.it('dryer-27', 178, 1280, 270);
u.it('sap-cf-m', 255, 1604, 270);
u.it('kallax24', 160, 1441, 0);
u.it('micke', 191, 1963, 180);
u.it('orfjall-1', 191, 1860, 0);
u.it('songesand_qm', 1137, 1990, 90);
u.it('nordli_ns', 1275, 1812, 90);
u.it('nordli_ns', 1275, 2168, 90);
u.it('hauga6', 605, 2146, 270);
u.it('rigga', 1220, 1505, 0);
u.it('rigga', 447, 2220, 180);
lights(u, [
  [860, 250],
  [860, 600],
  [440, 200],
  [440, 500],
  [340, 850],
  [360, 1240],
  [720, 1000],
  [720, 1450],
  [440, 1700],
  [850, 1950],
  [1000, 1350],
]);

g.doc.env.preset = 'suburban'; // 窗外是郊区，不是市中心高楼
const floors = [
  { id: 'lv1', name: '一层', elev: 0, p: g },
  { id: 'lv2', name: '二层', elev: 10, p: m },
  { id: 'lv3', name: '三层', elev: 20, p: u },
];
/* 机位：由窗框 / 墙角 / 台面角在效果图里的像素反解；几张的机位在墙外（效果图常用做法），near 把挡在前面的墙切掉 */
const cam = (p, lv, x, y, eye, dir, pitch, hfov, near) => ({ lv, x: p.X(x), y: p.Y(y), eye, dir, pitch, hfov, near });
export default {
  id: 'townhouse-1300k',
  doc: stack('3-story townhouse', floors),
  items: [...g.items, ...m.items, ...u.items],
  areaSqft: 2319,
  dims: [
    ['一层套房 17\'2"', g.L(1015 - 119), 17.167],
    ['一层套房 12\'7"（到壁橱后墙）', g.L(782 - 126), 12.583],
    ['车库 22\'11"', g.L(2202 - 1005), 22.917],
    ['车库 18\'9"', g.L(1324 - 346), 18.75],
    ['起居 13\'9"', m.L(800 - 84), 13.75],
    ['厨房 14\'8"', m.L(1313 - 546), 14.667],
    ['Flex 10\'1"', m.L(1999 - 1473), 10.083],
    ['主卧 13\'4"', u.L(1325 - 630), 13.333],
    ['卧室 3 11\'6"', u.L(2007 - 1406), 11.5],
    ['卧室 3 10\'1"', u.L(614 - 87), 10.083],
    ["衣帽间 8'", u.L(1061 - 648), 8],
  ],
  shots: [
    { photo: 'photo-great-room.jpg', ...cam(m, 'lv2', 460, 1039, 4.5, 359, -3.7, 73.5) },
    { photo: 'photo-kitchen.jpg', ...cam(m, 'lv2', 381, 1307, 5, 133.8, -4.3, 62.2, 5.9) },
    { photo: 'photo-covered-deck.jpg', ...cam(m, 'lv2', 1672, 409, 4.2, 270, -2.4, 67.6, 6.8) },
    { photo: 'photo-flex-room.jpg', ...cam(m, 'lv2', 843, 1723, 4, 270, -0.2, 72.3, 6.3) },
    { photo: 'photo-primary-bedroom-suite.jpg', ...cam(u, 'lv3', 996, 1110, 3.2, 0.6, -0.2, 72.9, 6.7) },
    { photo: 'photo-primary-bath.jpg', ...cam(u, 'lv3', 388, -48, 4.4, 180, -3.3, 76.4, 2.3) },
  ],
};
