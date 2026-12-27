/* =====================================================================
   src/catalog/brand.ts — 品牌 / 店（S31，docs/research/19 §2.4 / §2.6）

   条目上两个可选字段：brand = 谁家的东西；store = 在哪买（只在与品牌不同时写）。
   没写的按商品链接的域名推：品牌自己的站 → 那个品牌；百货 / 平台 → 只知道在哪买，品牌留空。
   域名不在表里 = 不知道，返回空串（不猜；不拿域名当名字显示）。

   纯度：不 import three / document（R7）。
   ===================================================================== */

export interface BrandSource {
  brand?: unknown;
  store?: unknown;
  url?: unknown;
  name?: unknown;
  noPrice?: unknown;
}

/** 品牌自己的站：域名 = 品牌 = 店 */
export const BRAND_HOSTS: Readonly<Record<string, string>> = {
  'ikea.com': 'IKEA',
  'sapienschild.com': 'SAPIENS',
  'figgyplay.com': 'Figgy',
  'epickidzplay.com': 'Epic Kidz',
  'avenlur.ca': 'Avenlur',
  'avenlur.com': 'Avenlur',
  'kiddiecouch.com': 'Kiddie Couch',
  'microkickboard.com': 'Micro',
  'giantex.com': 'Giantex',
  'wunderkids.com': 'Wunderkids',
  'honeywellsmartlighting.com': 'Honeywell',
  'quadroworld.com': 'QUADRO',
  'littletikes.com': 'Little Tikes',
  'step2.com': 'Step2',
  'lg.com': 'LG',
  'hape.com': 'Hape',
  'blueberryandthird.com': 'Blueberry & Third',
  'deltachildren.com': 'Delta Children',
  'costway.com': 'Costway',
  'getsuperspace.com': 'Superspace',
  'nuby.com': 'Nuby',
  'geappliances.com': 'GE',
  'touchstonehomeproducts.com': 'Touchstone',
  'napoleon.com': 'Napoleon',
  'westelm.com': 'West Elm',
  'potterybarn.com': 'Pottery Barn',
  'crateandbarrel.com': 'Crate & Barrel',
  'cb2.com': 'CB2',
  'burrow.com': 'Burrow',
  'babyletto.com': 'Babyletto',
  'maxandlily.com': 'Max & Lily',
  'castlery.com': 'Castlery',
  'branchfurniture.com': 'Branch',
  'ashleyfurniture.com': 'Ashley',
  'article.com': 'Article',
  'anthropologie.com': 'Anthropologie',
  'hermanmiller.com': 'Herman Miller',
  'loloirugs.com': 'Loloi',
};

/** 百货 / 平台：只知道在哪买 */
export const STORE_HOSTS: Readonly<Record<string, string>> = {
  'amazon.com': 'Amazon',
  'amazon.ca': 'Amazon',
  'costco.com': 'Costco',
  'costco.ca': 'Costco',
  'bestbuy.com': 'Best Buy',
  'bestbuy.ca': 'Best Buy',
  'microcenter.com': 'Micro Center',
  'target.com': 'Target',
  'homedepot.com': 'Home Depot',
  'homedepot.ca': 'Home Depot',
  'walmart.com': 'Walmart',
  'walmart.ca': 'Walmart',
  'wayfair.com': 'Wayfair',
  'wayfair.ca': 'Wayfair',
};

/** 中文名 / 缩写 → 上面表里的写法（搜索词用） */
export const BRAND_ALIAS: Readonly<Record<string, string>> = {
  宜家: 'IKEA',
  好市多: 'Costco',
  开市客: 'Costco',
  塔吉特: 'Target',
  亚马逊: 'Amazon',
  百思买: 'Best Buy',
  家得宝: 'Home Depot',
  沃尔玛: 'Walmart',
  霍尼韦尔: 'Honeywell',
  小泰克: 'Little Tikes',
  pb: 'Pottery Barn',
};

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 链接的域名，按注册域逐级往上对表（us.nuby.com → nuby.com） */
function fromHost(url: unknown, table: Readonly<Record<string, string>>): string {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(str(url));
  if (!m) return '';
  let h = m[1].toLowerCase();
  for (;;) {
    if (own(table, h)) return table[h];
    const i = h.indexOf('.');
    if (i < 0) return '';
    h = h.slice(i + 1);
  }
}

/** 「通用尺寸」又不计价的条目：链接只是尺寸参考的机型，不是卖的那一件 —— 不按链接推品牌 / 店（写明了的照写） */
const refOnly = (e: BrandSource): boolean => e.noPrice === true && /通用尺寸/.test(str(e.name));

export const brandOf = (e: BrandSource): string => str(e.brand) || (refOnly(e) ? '' : fromHost(e.url, BRAND_HOSTS));
export const storeOf = (e: BrandSource): string =>
  str(e.store) || (refOnly(e) ? '' : fromHost(e.url, STORE_HOSTS) || fromHost(e.url, BRAND_HOSTS));

/** 这一条的品牌与店，去重（筛选按它数、按它比；都不知道 = 空数组） */
export function brandLabels(e: BrandSource): string[] {
  const b = brandOf(e);
  const s = storeOf(e);
  return b && s && b !== s ? [b, s] : b || s ? [b || s] : [];
}

/** 折好的一个搜索词（小写、去变音）命不命中这个品牌 / 店名：
    中文名 / 缩写整词比；拉丁词从词头比（「sofa」不该因为名字中间碰巧有这几个字母就命中），连写也认（bestbuy、westelm） */
export function brandHit(label: string, tk: string): boolean {
  if (tk.length < 2) return false;
  if (own(BRAND_ALIAS, tk)) return BRAND_ALIAS[tk] === label;
  const words = label
    .toLowerCase()
    .split(/[^a-z0-9㐀-鿿]+/)
    .filter(Boolean);
  return words.some((w) => w.startsWith(tk)) || (tk.length >= 4 && words.join('').startsWith(tk));
}

/** 「宜家沙发」「ikea沙发」不带空格也拆成两个词；不是店名打头的原样返回 */
export function splitBrandToken(tk: string): string[] {
  for (const a of Object.keys(BRAND_ALIAS)) {
    if (/^[a-z]/.test(a)) continue;
    if (tk.length > a.length && tk.startsWith(a)) return [a, tk.slice(a.length)];
  }
  const m = /^([a-z0-9]+)([㐀-鿿].*)$/.exec(tk);
  if (m) {
    const known = [...Object.values(BRAND_HOSTS), ...Object.values(STORE_HOSTS)];
    if (known.some((l) => l.toLowerCase().replace(/[^a-z0-9]+/g, '') === m[1])) return [m[1], m[2]];
  }
  return [tk];
}

/* ---------- 价位档 ----------
   按界面上显示的整数比（$99.99 卡片上写 US$100，就算 100 这一档）；null = 没有价格 */
export const PRICE_TIERS: ReadonlyArray<{ id: string; lo: number; hi: number }> = [
  { id: 'p0', lo: 0, hi: 100 },
  { id: 'p1', lo: 100, hi: 300 },
  { id: 'p2', lo: 300, hi: 800 },
  { id: 'p3', lo: 800, hi: 2000 },
  { id: 'p4', lo: 2000, hi: Infinity },
];
export function priceTier(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return 'na';
  const r = Math.round(v);
  return (PRICE_TIERS.find((t) => r >= t.lo && r < t.hi) || { id: 'na' }).id;
}

/* ---------- 浏览器偏好：一串条目 id ---------- */
export const RECENT_MAX = 12;
export const FAV_MAX = 500;
/** 读回来的 JSON → 干净的 id 列表（不是数组 / 坏项 / 重复都丢掉；坏 JSON = null，调用方留着内存里那份） */
export function parseIdList(raw: string | null, max: number): string[] | null {
  if (raw == null) return null;
  let a: unknown;
  try {
    a = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(a)) return null;
  const ok = a.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120);
  return Array.from(new Set(ok)).slice(0, max);
}
/** 新的在最前，去重，封顶 */
export const pushId = (list: readonly string[], id: string, max: number): string[] =>
  [id, ...list.filter((x) => x !== id)].slice(0, max);
