/* 场景 2 · 月租约 US$4,456 的高层两房两卫（标称 1,087 sq ft）。
   真实户型：Camden Central 的 Picasso，St. Petersburg FL，1507 室，2026-12-26 官网价。
   坐标 = 官方户型图（1700 px 宽）上量到的像素；30.3 px/ft 由图上标注反推，几处标注互差约 3%（图本身的误差）。
   面积口径：房间轮廓净和 952；外轮廓（含墙与结构墩、不含阳台）1,139，标称 1,087 比它少 4.6% ≈ 外墙和分户墙算到墙中线。
   【已知出入】图上厨房自北向南是 水槽-洗碗机-灶，样板间实拍是 洗碗机-水槽-灶：按图摆，看照片时别当成渲染错；
   照片里的窗比图上窄（主卧窗约 4.7 ft，图上 5.9 ft）、梁下有吊顶（图和工具都没有）；次卧照片的朝向按窗角反解是 5°，不是素材里写的 345°。 */
import { plan } from './lib.mjs';

const p = plan({
  name: 'High-rise 2B2B',
  ox: 278,
  oy: 617,
  pxPerFt: 30.3,
  ceilingH: 9.3, // 图上没标；由起居窗墙那张照片（8 ft 阳台门 + 房间宽）反算
  source: 'https://www.camdenliving.com/apartments/st-petersburg-fl/camden-central/available-apartments',
});
const T = 10.5; // 内隔墙 4 1/8"
const sw = (hinge, side, o = {}) => ({ kind: 'swing', hinge, side, panel: 'six', ...o });
const win = { sill: 2.2, head: 8, frame: '#3a3c42', muntin: 'colonial' };

p.outline([
  [278, 617],
  [663, 617],
  [663, 778],
  [1033, 778],
  [1033, 617],
  [1422, 617],
  [1422, 1583],
  [278, 1583],
]);

// 外墙
p.wall(278, 628, 383, 628, 22);
p.window(383, 628, 564, 628, 22, { ...win, curtain: { style: 'sheer', color: '#d5d5d6' } });
p.wall(564, 628, 608, 628, 22);
p.wall(1033, 628, 1123, 628, 22);
p.window(1123, 628, 1303, 628, 22, { ...win, curtain: { style: 'drape', color: '#a3a29c' } });
p.wall(1303, 628, 1422, 628, 22);
p.wall(289.5, 617, 289.5, 1245, 23);
p.wall(293, 1245, 293, 1583, 30);
p.wall(1403.5, 617, 1403.5, 1124, 37);
p.wall(1407, 1124, 1407, 1583, 30);
p.wallWith(278, 1572, 1422, 1572, 22, [{ a: 727, b: 827, door: sw(0, 1) }]);
// 阳台凹进去的那段外墙 + 阳台两侧
p.solid(608, 617, 663, 773, '结构柱', { column: true });
p.wall(638, 789, 719, 789, 22);
p.window(719, 789, 902, 789, 22, { ...win, curtain: { style: 'blindWood', color: '#f0efec' } });
p.wallWith(902, 789, 1056, 789, 22, [{ a: 902, b: 986, door: sw(1, 1, { color: '#4a4d54', panel: 'flat' }) }]);
p.wall(1044.5, 617, 1044.5, 800, 23);
p.patio(663, 617, 1033, 778);
// 结构墩
p.solid(278, 1475, 363, 1583, '结构墩', { column: true });
p.solid(527, 1526, 680, 1583, '结构墩', { column: true });
p.solid(1359, 1496, 1422, 1583, '结构墩', { column: true });

// 次卧 / 储物 / 洗烘 / 空调机
p.wall(643, 773, 643, 1133, T);
p.wallWith(278, 1022, 648, 1022, T, [
  { a: 413, b: 503, door: sw(0, 1) },
  { a: 544, b: 630, door: sw(1, 1) },
]);
p.wall(517, 1022, 517, 1133, T);
p.wall(512, 1128, 648, 1128, T);
p.wallWith(400, 1017, 400, 1256, T, [
  { a: 1038, b: 1117, door: sw(0, 1) },
  { a: 1147, b: 1225, door: sw(1, 1) },
]);
p.wall(278, 1128, 400, 1128, T);
// 次卫
p.wallWith(278, 1250.5, 527, 1250.5, T, [{ a: 418, b: 506, door: sw(1, -1) }]);
p.wall(522, 1245, 522, 1583, T);
// 主卧 / 主卫 / 衣帽间
p.wall(1050.5, 800, 1050.5, 1017, T);
p.wall(1045, 1011.5, 1119, 1011.5, T);
p.wallWith(1114, 1011.5, 1114, 1134, T, [{ a: 1027, b: 1114, door: sw(1, 1) }]);
p.wallWith(1042, 1129, 1422, 1129, T, [{ a: 1235, b: 1323, door: sw(0, -1) }]);
p.wall(1116, 1129, 1116, 1572, 22);
p.wall(1116, 1236, 1227, 1236, 22);
p.wallWith(1116, 1403.5, 1407, 1403.5, T, [{ a: 1220, b: 1322, door: { kind: 'double', side: -1 } }]);
// 食品柜
p.wall(841.5, 1486, 841.5, 1572, 11);
p.wall(897, 1486, 897, 1572, 4);
p.wallWith(841.5, 1488, 897, 1488, 4, [{ a: 847, b: 895, door: sw(0, 1) }]);

const base = { c: 'white', h: 13 };
const grey = { floor: { mat: 'greyWash', angle: 0 }, wallColor: '#dcdbd8', base };
const carpet = { floor: { mat: 'carpetGrey' }, wallColor: '#d8d7d5', base };
const tile = { floor: { mat: 'tileGrey60x120' }, wallColor: '#e6e5e2', base };
const splash = (a, b) => ({
  a: [p.X(a[0]), p.Y(a[1])],
  b: [p.X(b[0]), p.Y(b[1])],
  tile: { mat: 'subwayWhite', h: 'splash' },
});
const box = (x1, y1, x2, y2) => [
  [x1, y1],
  [x2, y1],
  [x2, y2],
  [x1, y2],
];
p.room(
  'Living',
  846,
  930,
  [
    [648, 800],
    [1045, 800],
    [1045, 1017],
    [1109, 1017],
    [1109, 1124],
    [1042, 1124],
    [1042, 1133],
    [648, 1133],
  ],
  grey
);
p.room(
  'Kitchen / Dining',
  700,
  1290,
  [
    [405, 1027],
    [512, 1027],
    [512, 1133],
    [1105, 1134],
    [1105, 1561],
    [899, 1561],
    [899, 1486],
    [836, 1486],
    [836, 1561],
    [680, 1561],
    [680, 1526],
    [527, 1526],
    [527, 1245],
    [405, 1245],
  ],
  { ...grey, faces: [splash([1105, 1134], [1105, 1561]), splash([1105, 1561], [899, 1561])] }
);
p.room(
  'Bedroom 2',
  460,
  960,
  [
    [301, 639],
    [608, 639],
    [608, 773],
    [638, 773],
    [638, 1017],
    [301, 1017],
  ],
  carpet
);
p.room(
  'Primary bedroom',
  1230,
  1040,
  [
    [1056, 639],
    [1385, 639],
    [1385, 1124],
    [1119, 1124],
    [1119, 1006],
    [1056, 1006],
  ],
  carpet
);
p.room(
  'Bath 2',
  440,
  1350,
  [
    [308, 1256],
    [517, 1256],
    [517, 1561],
    [363, 1561],
    [363, 1475],
    [308, 1475],
  ],
  tile
);
p.room('Primary bath', 1275, 1330, box(1127, 1134, 1392, 1398), tile);
p.room(
  'Walk-in closet',
  1240,
  1480,
  [
    [1127, 1409],
    [1392, 1409],
    [1392, 1496],
    [1359, 1496],
    [1359, 1561],
    [1127, 1561],
  ],
  carpet
);
p.room('Closet', 580, 1100, box(522, 1027, 638, 1123), carpet);
p.room('W/D', 348, 1050, box(301, 1027, 395, 1123), tile);
p.room('A/C', 348, 1190, box(301, 1133, 395, 1245), tile);

// 洁具
const cab = '#4b4947';
p.fx('shower', 1127, 1134, 1220, 1225, 'E', { form: 'rect', frame: 'chrome' });
p.fx('tub', 1127, 1247, 1217, 1398, 'W');
p.fx('vanity', 1335, 1134, 1392, 1308, 'E', { cab });
p.fx('toilet', 1317, 1322, 1392, 1374, 'E');
p.fx('mirror', 1389, 1147, 1392, 1207, 'E', { shape: 'rect', msize: '60x90', mz: 100 });
p.fx('mirror', 1389, 1235, 1392, 1295, 'E', { shape: 'rect', msize: '60x90', mz: 100 });
p.fx('vanity', 308, 1256, 363, 1389, 'W', { cab, wcm: 119 });
p.fx('toilet', 308, 1398, 383, 1452, 'W');
p.fx('mirror', 308, 1292, 311, 1352, 'W', { shape: 'rect', msize: '60x90', mz: 100 });
p.fixture('tub', 363, 1483, 517, 1561, { fa: 'W' });

// 厨房：东墙一字 + 拐到南墙，冰箱与食品柜在南墙；岛台
const kit = { door: '#4a4b52', panel: 'shaker', top: 'marble', topH: 3 };
p.run({
  path: [
    [p.X(1105), p.Y(1134)],
    [p.X(1105), p.Y(1561)],
    [p.X(897), p.Y(1561)],
  ],
  depth: p.L(62),
  ...kit,
  upper: { h: 107, gap: 45, c: 'same' },
  modules: [
    { at: p.L(1252 - 1134), type: 'sink', w: 2.3 },
    { at: p.L(1327 - 1134), type: 'dishwasher', w: 2 },
    { at: p.L(1399 - 1134), type: 'cooktop', w: 2.5 },
    { at: p.L(1399 - 1134), type: 'hood', w: 2.5, hood: 'micro' },
    { at: p.L(1561 - 1134 + 1105 - 944), type: 'fridgeIn', w: 3 },
  ],
});
p.counter([846, 1221], [846, 1373], 93, kit);

// 起居
p.it('stoense23', 806, 965, 90);
p.it('kivik3', 696, 965, 270);
p.it('listerby_ct', 813, 1000, 90);
p.it('saltsjobaden-3', 806, 851, 0);
p.it('colin-0', 1020, 905, 90);
p.it('tv-55', 1041.5, 905, 90, { z: 4.2 });
p.it('gladom', 675, 1105, 0);
p.it('arstid-1', 670, 825, 0);
p.it('blodflaeder-seine', 650, 965, 270, { z: 4.4 });
// 用餐
p.it('docksta', 632, 1390, 0);
p.it('teodores', 632, 1326, 0);
p.it('teodores', 696, 1390, 90);
p.it('teodores', 632, 1454, 180);
p.it('teodores', 568, 1390, 270);
p.it('lack_tv', 603, 1508, 180);
p.it('blodflaeder-seine', 529, 1390, 270, { z: 4 });
p.fx('mirror', 563, 1523, 643, 1526, 'S', { shape: 'round', msize: 'd80', mz: 125 });
// 岛台与电器
p.it('bergmund_bar', 819, 1262, 270);
p.it('bergmund_bar', 819, 1332, 270);
// 月租房的洗衣机 / 烘干机是房东配的 = 已有，不进采购预算
p.it('washer-27', 341, 1075, 270, { st: 'own' });
p.it('dryer-27', 341, 1075, 270, { z: 3.26, st: 'own' });
// 主卧
p.it('songesand_qm', 1281, 785, 90);
p.it('nordli_ns', 1360, 681, 90);
p.it('nordli_ns', 1360, 889, 90);
p.it('micke', 1359, 969, 90);
p.it('orfjall-1', 1297, 956, 270);
p.it('hauga6', 1080, 850, 270);
/* 样板间在床尾窗角摆了一把单椅；照尺寸量，摆上它靠窗那侧就下不了床（缝只有 33 cm），场景里不摆 */
p.it('blodflaeder-seine', 1383, 775, 90, { z: 4.8 });
// 次卧
p.it('songesand_qm', 405, 785, 270);
p.it('nordli_ns', 326, 681, 270);
p.it('nordli_ns', 326, 889, 270);
p.it('hauga6', 614, 850, 90);
p.it('sansevieria-8', 590, 662, 0);
p.it('blodflaeder-seine', 303, 785, 270, { z: 4.6 });
// 衣帽间
p.it('rigga', 1184, 1534, 180);
p.it('rigga', 1300, 1534, 180);
for (const [x, y] of [
  [846, 900],
  [700, 1300],
  [960, 1300],
  [455, 1150],
  [780, 1500],
  [1275, 1190],
  [1275, 1330],
  [440, 1320],
])
  p.it('dl-6', x, y);

/* 机位：官方 360° 全景截的固定视角（水平 90°、俯 8°）；位置和朝向由窗角 / 墙角 / 台面角在照片里的像素反解 */
const cam = (x, y, dir, eye = 5.3) => ({ x: p.X(x), y: p.Y(y), eye, hfov: 90, pitch: -8, dir });
export default {
  id: 'condo-2b2b-4500',
  doc: p.doc,
  items: p.items,
  areaSqft: 1087,
  dims: [
    ['次卧 11\'3"', p.L(638 - 301), 11.25],
    ['次卧 12\'4"', p.L(1017 - 639), 12.333],
    ['主卧 11\'0"', p.L(1385 - 1056), 11],
    ['主卧 16\'0"', p.L(1124 - 639), 16],
    ['起居 12\'10"', p.L(1045 - 648), 12.833],
    ['厨餐 19\'0"', p.L(1105 - 527), 19],
    ['厨餐 13\'11"', p.L(1561 - 1133), 13.917],
  ],
  shots: [
    { photo: 'photo-living-window.jpg', ...cam(893, 1056, 353) },
    { photo: 'photo-living-tv.jpg', ...cam(893, 1056, 58) },
    { photo: 'photo-kitchen-from-living.jpg', ...cam(893, 1056, 163) },
    { photo: 'photo-dining-from-living.jpg', ...cam(893, 1056, 233) },
    { photo: 'photo-from-entry.jpg', ...cam(771, 1427, 6) },
    { photo: 'photo-bedroom1-window.jpg', ...cam(1228, 1008, 354) },
    { photo: 'photo-bedroom2-window.jpg', ...cam(489, 957, 5) },
    { photo: 'photo-bath1.jpg', ...cam(1231, 1332, 52) },
  ],
};
