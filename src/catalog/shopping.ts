/* =====================================================================
   src/catalog/shopping.ts — S20：采购清单导出（纯函数，不碰 DOM / 存储）

   gap 审计 G13（docs/research/11-home-furnishing-gaps.md）：homeowner 摆完一屋子家具，下一步是「买」——
   要一张能贴进聊天 / 备忘录、能用 Excel 打开的清单（楼层、数量、单价、链接）。

   分工：app.html 把摆放的每一件解析成 ShopInput（目录条目 / 价格 / 楼层 / 没价的原因都按 app 的口径给），
   这里只做聚合（同一层 × 同一件 = 一行）、排序、合计与两种输出格式。计件与合计口径和界面
   「采购 N 件 · 合计约 …（…）」一致：
     · 公寓自带的灯具不进行、不进采购件数（尾巴里写件数）；
     · 目录里没有的件单独成行、不计价、不进采购件数（尾巴里写件数）；
     · 汇率折算的单价算进合计，但标 ≈；caVar（加拿大在售的是另一配置）标 *；
     · 没价的件照样进采购件数（加元视图下「加拿大无售」与「无价」分开数）。

   S28-11（research/17 §2.2 / §3.8）：每件家具有个状态 —— 要买（缺省）/ 已有 / 候选：
     · 合计与采购件数只算「要买」；「已有」成行、不计价；「候选」成行、带单价，单独合计成「如果都买 +US$x」；
     · 每行带房间（家具中心所在的房间，不在任何房间里 =「未分房间」），同一件摆在两个房间 = 两行；
     · 按房间小计（只算要买）：CSV 在合计行之前一段，文本在每个房间的小标题上。
   不传 status / room 的调用方（旧口径）输出与以前一致（房间小计也不出）。
   S28f-1 复核第 3 轮 R3ADV-05：一件都不在有名字的房间里（空白户型：全是 ROOM_NONE）= 不分房间，与不传 room 同一个输出 ——
   与清单页签同一个判据（那里不出房间标签、不出按房间小计）；以前 CSV 多一行「未分房间 · 房间小计」（= 合计）、文本里每件已有 / 候选后面挂「（未分房间）」。
   S28f-2 · S28-48（research/17 §2 / §3.8）：CSV 在「数量」之后多一列「单位」（家具 / 小计 / 合计 = 件；地板 = m² / sq ft；装修 = L / gal / 卷 / m² / ft² / m / ft），
   以前地板与装修的用量放在「数量」列而单位只写在备注里，表格里没法直接加；地板行填上楼层（ShopFloor.level，多层户型由调用方逐层给）；
   文本合计里有汇率折算的件时写「合计 ≈US$x」（以前「合计约 ≈US$x」两个「约」叠在一起）。
   ===================================================================== */

/** S28-11：不在任何房间里的件写这个名字（app.html 的清单页签与导出都用它） */
export const ROOM_NONE = '未分房间';

export type ShopStatus = 'buy' | 'own' | 'maybe';
export const SHOP_STATUS_LABEL: Record<ShopStatus, string> = { buy: '要买', own: '已有', maybe: '候选' };
/** 一层里的行序：要买 → 候选 → 已有 → 目录里没有 */
const STATUS_RANK: Record<ShopStatus, number> = { buy: 0, maybe: 1, own: 2 };

export interface ShopPrice {
  /** 当前币种下的单价 */
  v: number;
  /** false = 当地没有实际标价，按汇率折算 */
  exact: boolean;
  /** true = 加拿大在售的是同型号的另一配置（caVar） */
  variant?: boolean;
}

export interface ShopInput {
  /** 'buy' = 要买的件；'builtin' = 公寓自带（固定灯具，不计价）；'ghost' = 目录里没有这件 */
  kind: 'buy' | 'builtin' | 'ghost';
  /** 聚合键：目录 id；自定义件用「名称 + 尺寸」；目录里没有的件用它引用的 id */
  key: string;
  /** 楼层名（单层户型 = ''） */
  level: string;
  /** 楼层排序（低层在前） */
  levelOrder: number;
  cat: string;
  /** 分类排序（目录 CAT_ORDER 里的序；没列的放最后） */
  catOrder: number;
  name: string;
  /** 宽 × 深 × 高（cm）；未知 = null */
  dims: { w: number; d: number; h: number } | null;
  url?: string;
  price: ShopPrice | null;
  /** 没价时的原因（'通用尺寸件，不计价' / '无价' …）；有价时忽略 */
  noPriceWhy?: string;
  /** 没价是因为「加拿大无售」（加元视图）：尾巴里与「无价」分开数 */
  caNA?: boolean;
  /** 额外备注（如 caVar 的说明文本） */
  note?: string;
  /** S28-11：要买（缺省）/ 已有 / 候选；只对 kind='buy' 有意义 */
  status?: ShopStatus;
  /** 已买：还算「要买」那一档（进合计），只在状态列写明 */
  paid?: boolean;
  /** S28-11：家具中心所在的房间名（「未分房间」由调用方给）；不传 = 不分房间（旧口径） */
  room?: string;
  /** 房间排序（同一层里） */
  roomOrder?: number;
}

/** S28-11：一个房间（同一层）里「要买」的件数与小计 */
export interface ShopRoomSum {
  level: string;
  /** 楼层排序 —— S28f-2 复核第 3 轮 R3-04：文本的房间小计头按它查表，两层同名（旧档）又各有同名房间时各是各的 */
  levelOrder: number;
  room: string;
  qty: number;
  total: number;
  approx: boolean;
}

export interface ShopRow {
  level: string;
  /** 楼层排序（低层在前）—— S28f-2 复核第 2 轮 ADV-04：文本按它分层头，两层同名时不归并 */
  levelOrder: number;
  cat: string;
  name: string;
  qty: number;
  /** 单价；没价 = null */
  unit: number | null;
  /** 小计 = 单价 × 数量；没价 = null */
  subtotal: number | null;
  approx: boolean;
  variant: boolean;
  dims: string;
  url: string;
  /** 没价的原因 / 目录里没有（有价时为空） */
  why: string;
  /** 额外备注 */
  extra: string;
  ghost: boolean;
  /** S28-11 */
  status: ShopStatus;
  paid?: boolean;
  room: string;
}

export interface ShopList {
  rows: ShopRow[];
  /** 合计（有价的件；含汇率折算） */
  total: number;
  /** 采购件数（不含公寓自带、不含目录里没有的） */
  buy: number;
  approx: number;
  variant: number;
  /** 没价：加拿大无售 */
  na: number;
  /** 没价：其它原因 */
  unknown: number;
  builtin: number;
  ghost: number;
  /** 出现了几个楼层（按层序数，不按层名：两层同名也算两层）。S28f-2 复核第 2 轮 ADV-03 起文本的层头不看它，看行上有没有层名 */
  levels: number;
  /** S28-11：已有（不计价、不进采购件数） */
  own: number;
  /** S28-11：候选（不进合计、不进采购件数）；maybeTotal = 如果都买再加多少（有价的那些），maybeApprox = 其中按汇率折算的件数 */
  maybe: number;
  maybeTotal: number;
  maybeApprox: number;
  /** S28-11：按房间小计（只算要买；层序 → 房间序）。调用方没给房间时为空 */
  rooms: ShopRoomSum[];
}

const num = (v: number) => +v.toFixed(1);
/** 行里的尺寸一律按 cm 记（聚合键不随单位变）；导出时按界面选的单位写 */
export type LenUnit = 'cm' | 'in';
const dimsIn = (dims: string, u?: LenUnit) =>
  u === 'in' && dims
    ? dims
        .split('×')
        .map((v) => String(num(Number(v) / 2.54)))
        .join('×')
    : dims;
const dimStr = (d: ShopInput['dims']) => (d ? `${num(d.w)}×${num(d.d)}×${num(d.h)}` : '');

/** 聚合 + 排序 + 合计 */
export function buildShoppingList(inputs: readonly ShopInput[]): ShopList {
  const out: ShopList = {
    rows: [],
    total: 0,
    buy: 0,
    approx: 0,
    variant: 0,
    na: 0,
    unknown: 0,
    builtin: 0,
    ghost: 0,
    levels: 0,
    own: 0,
    maybe: 0,
    maybeTotal: 0,
    maybeApprox: 0,
    rooms: [],
  };
  const groups = new Map<string, { inp: ShopInput; qty: number; st: ShopStatus }>();
  const levelSet = new Set<number>();
  const roomSums = new Map<string, ShopRoomSum & { lo: number; ro: number }>();
  /* R3ADV-05：有一件在有名字的房间里才分房间（全是「未分房间」= 空白户型，当作没给房间） */
  const named = inputs.some((i) => i.kind === 'buy' && i.room !== undefined && i.room !== ROOM_NONE);
  const src = named
    ? inputs
    : inputs.map((i) => (i.room === undefined ? i : { ...i, room: undefined, roomOrder: undefined }));
  for (const inp of src) {
    if (inp.kind === 'builtin') {
      out.builtin++;
      continue;
    }
    levelSet.add(inp.levelOrder);
    const st: ShopStatus = inp.kind === 'buy' && (inp.status === 'own' || inp.status === 'maybe') ? inp.status : 'buy';
    const priced = inp.kind === 'buy' && !!inp.price && Number.isFinite(inp.price.v);
    if (inp.kind === 'ghost') out.ghost++;
    else if (st === 'own') out.own++;
    else if (st === 'maybe') {
      out.maybe++;
      if (priced && inp.price) {
        out.maybeTotal += inp.price.v;
        if (!inp.price.exact) out.maybeApprox++;
      }
    } else {
      out.buy++;
      if (priced && inp.price) {
        out.total += inp.price.v;
        if (!inp.price.exact) out.approx++;
        if (inp.price.variant) out.variant++;
      } else if (inp.caNA) out.na++;
      else out.unknown++;
      if (inp.room !== undefined) {
        const rk = [inp.levelOrder, inp.level, inp.room].join('\u0000');
        let r = roomSums.get(rk);
        if (!r) {
          r = {
            level: inp.level,
            levelOrder: inp.levelOrder,
            room: inp.room,
            qty: 0,
            total: 0,
            approx: false,
            lo: inp.levelOrder,
            ro: inp.roomOrder ?? 0,
          };
          roomSums.set(rk, r);
        }
        r.qty++;
        if (priced && inp.price) {
          r.total += inp.price.v;
          if (!inp.price.exact) r.approx = true;
        }
      }
    }
    const k = [inp.kind, st, inp.levelOrder, inp.level, inp.roomOrder ?? 0, inp.room ?? '', inp.key].join('\u0000');
    const g = groups.get(k);
    if (g) g.qty++;
    else groups.set(k, { inp, qty: 1, st });
  }
  out.levels = levelSet.size;
  out.rooms = [...roomSums.values()]
    .sort((a, b) => a.lo - b.lo || a.ro - b.ro || a.room.localeCompare(b.room))
    .map(({ level, levelOrder, room, qty, total, approx }) => ({ level, levelOrder, room, qty, total, approx }));
  const rank = (g: { inp: ShopInput; st: ShopStatus }) => (g.inp.kind === 'ghost' ? 3 : STATUS_RANK[g.st]);
  const list = [...groups.values()];
  list.sort(
    (a, b) =>
      a.inp.levelOrder - b.inp.levelOrder ||
      rank(a) - rank(b) ||
      (a.inp.roomOrder ?? 0) - (b.inp.roomOrder ?? 0) ||
      (a.inp.room ?? '').localeCompare(b.inp.room ?? '') ||
      a.inp.catOrder - b.inp.catOrder ||
      a.inp.cat.localeCompare(b.inp.cat) ||
      a.inp.name.localeCompare(b.inp.name)
  );
  for (const { inp, qty, st } of list) {
    const ghost = inp.kind === 'ghost';
    /* 已有：不计价（单价也不写，免得被当成要花的钱）；候选：照写单价与小计，但不进合计 */
    const p = !ghost && st !== 'own' && inp.price && Number.isFinite(inp.price.v) ? inp.price : null;
    out.rows.push({
      level: inp.level,
      levelOrder: inp.levelOrder,
      cat: inp.cat,
      name: inp.name,
      qty,
      unit: p ? p.v : null,
      subtotal: p ? p.v * qty : null,
      approx: !!p && !p.exact,
      variant: !!p && !!p.variant,
      dims: dimStr(inp.dims),
      url: inp.url || '',
      why: ghost
        ? '目录里没有这件（不计价）'
        : st === 'own'
          ? '已有，不计价'
          : p
            ? ''
            : inp.caNA
              ? '加拿大无售'
              : inp.noPriceWhy || '无价',
      extra: inp.note || '',
      ghost,
      status: st,
      ...(inp.paid && st === 'buy' ? { paid: true } : {}),
      room: inp.room ?? '',
    });
  }
  return out;
}

/** 合计尾巴：与界面「采购 N 件 · 合计约 …（…）」同一组说明、同一顺序 */
export function shoppingTail(list: ShopList): string[] {
  const tail: string[] = [];
  if (list.approx) tail.push(`${list.approx} 件按汇率折算`);
  if (list.variant) tail.push(`${list.variant} 件带 * = 加拿大在售的是另一配置`);
  if (list.na) tail.push(`${list.na} 件加拿大无售`);
  if (list.unknown) tail.push(`${list.unknown} 件无价`);
  if (list.builtin) tail.push(`${list.builtin} 件房子自带的灯不计价`);
  if (list.ghost) tail.push(`${list.ghost} 件目录里没有（不计价）`);
  if (list.own) tail.push(`${list.own} 件已有不计价`);
  if (list.maybe) tail.push(`${list.maybe} 件候选不计入合计`);
  return tail;
}

/** S28-11：「如果候选都买」那一句（没有候选 = ''）——界面、文本、CSV 同一种写法 */
export function shoppingMaybeLine(list: ShopList, money: (v: number) => string): string {
  if (!list.maybe) return '';
  return `候选 ${list.maybe} 件 · 如果都买 +${list.maybeApprox ? '≈' : ''}${money(list.maybeTotal)}`;
}

/** CSV 单元格：一律加引号、引号成对转义；`= + - @`（及制表 / 回车）开头的前面加 `'`，
    防 Excel / Numbers 把它当公式执行（CSV 注入：自定义件的名字是用户输入） */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? '' : typeof v === 'number' ? (Number.isFinite(v) ? String(+v.toFixed(2)) : '') : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

/** 地板用量（S16：按地板预设汇总的房间面积）。界面上它是同一张清单的最后一节，导出不能少了它（E19 轮㊲） */
export interface ShopFloor {
  /** 预设名（「自然橡木 · 人字拼」） */
  name: string;
  /** 面积（数，单位见 unit）——CSV 的「数量」列放它，表格里能直接加 */
  area: number;
  /** 面积单位（'m²' / 'sq ft'） */
  unit: string;
  /** 与界面同一种写法的面积（「10.4 m²」），纯文本用 */
  areaText: string;
  /** 用在哪几间 */
  rooms: string[];
  /** S28-48：哪一层（单层户型 = 空 / 缺省）——CSV 的楼层列；纯文本多层时每行带【层名】 */
  level?: string;
}

/** S27d：装修用量的一行（涂料 / 墙纸 / 墙砖 / 护墙板 / 踢脚线）——估算、不含损耗、不计价 */
export interface ShopDeco {
  /** 类别（「涂料」「墙纸」「墙砖」「护墙板」「踢脚线」） */
  cat: string;
  name: string;
  /** 数量（数）+ 单位（L / gal / 卷 / m² / ft² / m / ft） */
  qty: number;
  unit: string;
  /** 涂料是「约」 */
  approx?: boolean;
  /** 计算依据（「2 遍 · 41.6 m²」） */
  basis: string;
  /** 用在哪（房间 / 墙） */
  where: string;
  /** S28-01：哪一层（单层户型 = 空 / 缺省）——CSV 的楼层列；纯文本跨层时按层分组 */
  level?: string;
}

export const DECO_USAGE_TITLE = '装修用量（估算，不含损耗、不计价）';

export interface CsvOpts {
  /** 单价列的币种标签（'US$' / 'CA$'） */
  currency: string;
  /** 尺寸列的单位（缺省 cm） */
  lenUnit?: LenUnit;
  /** 价格口径（可选）：查价时间、含不含税 —— 最后一行 */
  note?: string;
  /** 地板用量（可选）：排在合计行之前，分类 =「地板」、数量 = 面积 */
  floors?: readonly ShopFloor[];
  /** S27d 装修用量（可选）：排在地板之后、合计行之前；不进合计 */
  deco?: readonly ShopDeco[];
}

/** CSV：带 BOM（Excel 打开中文不乱码）、CRLF 行尾；最后一行是合计（备注列 = 合计尾巴） */
export function shoppingCSV(list: ShopList, opts: CsvOpts): string {
  /* S28-11：房间、状态两列（排在楼层之后）；按房间小计一段排在合计行之前；候选合计一行排在合计行之后 */
  const head = [
    '楼层',
    '房间',
    '状态',
    '分类',
    '名称',
    '数量',
    '单位',
    `单价（${opts.currency}）`,
    `小计（${opts.currency}）`,
    `尺寸（${opts.lenUnit === 'in' ? '英寸' : 'cm'}，宽×深×高）`,
    '链接',
    '备注',
  ];
  const lines = [head.map(csvCell).join(',')];
  for (const r of list.rows) {
    const note = [
      r.status === 'maybe' ? '候选：不计入合计' : '',
      r.approx ? '≈ 按汇率折算' : '',
      r.variant ? '* 加拿大在售的是另一配置' : '',
      r.why,
      r.extra,
    ]
      .filter(Boolean)
      .join('；');
    lines.push(
      [
        r.level,
        r.room,
        r.ghost ? '' : r.paid ? '已买' : SHOP_STATUS_LABEL[r.status],
        r.cat,
        r.name,
        r.qty,
        '件',
        r.unit,
        r.subtotal,
        dimsIn(r.dims, opts.lenUnit),
        r.url,
        note,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  for (const f of opts.floors || [])
    lines.push(
      [
        f.level || '',
        '',
        '',
        '地板',
        f.name,
        f.area,
        f.unit,
        '',
        '',
        '',
        '',
        `按房间面积（${f.unit}），不含损耗；用在：${f.rooms.join('、')}`,
      ]
        .map(csvCell)
        .join(',')
    );
  for (const d of opts.deco || [])
    lines.push(
      [
        d.level || '',
        '',
        '',
        d.cat,
        d.name,
        d.qty,
        d.unit,
        '',
        '',
        '',
        '',
        `${d.approx ? '约 ' : ''}${d.qty} ${d.unit}；${d.basis}；不含损耗、不计价；用在：${d.where}`,
      ]
        .map(csvCell)
        .join(',')
    );
  for (const rs of list.rooms)
    lines.push(
      [
        rs.level,
        rs.room,
        '小计',
        '',
        '房间小计',
        rs.qty,
        '件',
        '',
        rs.total,
        '',
        '',
        `只算要买的${rs.approx ? '；含按汇率折算的件' : ''}`,
      ]
        .map(csvCell)
        .join(',')
    );
  lines.push(
    ['', '', '', '', '合计', list.buy, '件', '', list.total, '', '', shoppingTail(list).join('；')]
      .map(csvCell)
      .join(',')
  );
  if (list.maybe)
    lines.push(
      [
        '',
        '',
        '候选',
        '',
        '如果候选都买',
        list.maybe,
        '件',
        '',
        list.maybeTotal,
        '',
        '',
        `不计入合计${list.maybeApprox ? '；含按汇率折算的件' : ''}`,
      ]
        .map(csvCell)
        .join(',')
    );
  if (opts.note) lines.push(['', '', '', '', '说明', '', '', '', '', '', '', opts.note].map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export interface TextOpts {
  title: string;
  /** 金额格式化（调用方给，带币种符号，如 US$69.99） */
  money: (v: number) => string;
  /** 价格口径（可选）：查价时间、含不含税 —— 写在合计行下面 */
  note?: string;
  /** 地板用量（可选）：合计行之后单独一节，与界面同一个标题 */
  floors?: readonly ShopFloor[];
  /** S27d 装修用量（可选）：地板之后再一节 */
  deco?: readonly ShopDeco[];
}

/** 纯文本（贴进聊天 / 备忘录）：一件一行，多层时按楼层分组；≈ / * 的含义写在合计尾巴里 */
export function shoppingText(list: ShopList, opts: TextOpts): string {
  const L: string[] = [opts.title];
  /* S28f-2 复核第 2 轮 ADV-03：多层户型里每一行都带着层名、单层一律空 —— 行上有层名就写层头（哪怕家具都在一层；与 CSV 的楼层列 / 地面 · 装修用量的层头同一口径）。
     ADV-04：按层序分组，两层同名时各写一次 */
  const byLevel = list.rows.some((r) => r.level);
  let lastLevel: string | null = null;
  /* S28-11：要买的件分了不止一个房间 → 每个房间一个小标题（带小计）；候选 / 已有各一个小标题。只有一个房间（或调用方没给房间）= 不加，与以前一致 */
  const byRoom = list.rooms.length > 1;
  /* R3-04：键带层序 —— 只按层名 + 房间名查表时，两层同名又各有「客厅」，第一层的小计头写的是第二层的件数与金额 */
  const roomKey = (r: { levelOrder: number; level: string; room: string }) =>
    r.levelOrder + '\u0000' + r.level + '\u0000' + r.room;
  const roomSum = new Map(list.rooms.map((r) => [roomKey(r), r]));
  let lastGroup: string | null = null;
  for (const r of list.rows) {
    const lvKey = r.levelOrder + '\u0000' + r.level;
    if (byLevel && lvKey !== lastLevel) {
      L.push('', `【${r.level || '未分层'}】`);
      lastLevel = lvKey;
      lastGroup = null;
    }
    const grp = r.ghost ? 'ghost' : r.status === 'buy' ? 'buy\u0000' + r.room : r.status;
    if (grp !== lastGroup) {
      if (r.status === 'buy' && !r.ghost && byRoom) {
        const rs = roomSum.get(roomKey(r));
        L.push(`〔${r.room}${rs ? ` · ${rs.qty} 件 · 小计 ${rs.approx ? '≈' : ''}${opts.money(rs.total)}` : ''}〕`);
      } else if (!r.ghost && r.status === 'maybe') L.push('〔候选 · 不计入合计〕');
      else if (!r.ghost && r.status === 'own') L.push('〔已有 · 不计价〕');
      lastGroup = grp;
    }
    const pre = r.approx ? '≈' : '';
    const star = r.variant ? '*' : '';
    let price = '';
    if (r.unit != null && r.subtotal != null)
      price =
        ' — ' + pre + opts.money(r.unit) + star + (r.qty > 1 ? ` × ${r.qty} = ${pre}${opts.money(r.subtotal)}` : '');
    else if (r.qty > 1) price = ` × ${r.qty}`;
    const where = r.status !== 'buy' && r.room && !r.ghost ? r.room : '';
    const note = [r.paid ? '已买' : '', where, r.status === 'own' ? '' : r.why, r.extra].filter(Boolean).join('；');
    L.push(`· ${r.name}${price}${note ? `（${note}）` : ''}${r.url ? ' ' + r.url : ''}`);
  }
  const tail = shoppingTail(list);
  const maybe = shoppingMaybeLine(list, opts.money);
  L.push(
    '',
    `采购 ${list.buy} 件 · 合计${list.approx ? ' ≈' : '约 '}${opts.money(list.total)}` +
      (tail.length ? `（${tail.join('、')}）` : '') +
      (maybe ? ' · ' + maybe : '')
  );
  if (opts.note) L.push(opts.note);
  if (opts.floors && opts.floors.length) {
    L.push('', '地面用量（按房间面积，不含损耗）');
    for (const f of opts.floors)
      L.push(`· ${f.level ? `【${f.level}】` : ''}${f.name} — ${f.areaText}（${f.rooms.join('、')}）`);
  }
  if (opts.deco && opts.deco.length) {
    L.push('', DECO_USAGE_TITLE);
    // S28-01：跨层时按层分组（与家具那几节同一个写法）；单层照旧一行一行。
    // S28f-2 复核第 1 轮 QA-04：行上带着层名就是多层户型（decoUsage 只在多层时填 level）—— 只有一层有用量也写层头，与 CSV / 打印清单页同一口径
    const byLevel = opts.deco.some((d) => d.level);
    let lastLv: string | null = null;
    for (const d of opts.deco) {
      if (byLevel && (d.level || '') !== lastLv) {
        lastLv = d.level || '';
        L.push(`【${lastLv || '未分层'}】`);
      }
      L.push(`· ${d.cat} · ${d.name} — ${d.approx ? '约 ' : ''}${d.qty} ${d.unit}（${d.basis}；${d.where}）`);
    }
  }
  return L.join('\n');
}
