/* =====================================================================
   src/catalog/variants.ts — 同款不同色合成一张卡（S31-2，docs/research/19 §2.6）

   同款的判据，按顺序：
     1. 条目写了 group：同一来源、同一分类、同一尺寸、同一个 group = 同款（价格、模型可以不同）；
     2. 没写的按「模型、宽深高、价格相同，且名字去掉最后一段配色以后相同」推。
   尺寸不同（两座 / 三座、收起 / 拉开）永远不是同款：要不要买、放不放得下都不一样，各占一张卡。
   推不准就不合：没有自己的模型（走通用建模）、配色那一段带尺寸或状态字样、颜色字段一模一样，都不推。
   户型文档、清单、目录包里记的仍是具体条目 id；这里只决定目录怎么显示。

   纯度：不 import three / document（R7）。
   ===================================================================== */

export interface VariantSource {
  id: string;
  cat: string;
  name: string;
  w: number;
  d: number;
  h: number;
  kind?: string;
  model?: string;
  price?: number;
  priceCA?: number;
  color?: string;
  color2?: string;
  wood?: string;
  group?: string;
  sourcePack?: string;
}

export interface VariantGroup<T extends VariantSource = VariantSource> {
  key: string;
  /** 目录原序 */
  items: T[];
}

/** 名字拆成「款名」和「配色」：最后一个「·」后面那一段；没有「·」= 整个都是款名 */
export function splitVariantName(name: string): { base: string; tint: string } {
  const i = name.lastIndexOf('·');
  if (i < 0) return { base: name.trim(), tint: '' };
  return { base: name.slice(0, i).trim(), tint: name.slice(i + 1).trim() };
}

/** 这一段不像配色：带数字（尺寸 / 件数）或说的是另一种摆法、另一个朝向、多带了东西 */
const NOT_TINT =
  /\d|收起|拉开|展开|放平|折叠|左|右|单|双|带|含|不含|无|加[高宽深长]|套装|\b(left|right|with|without|open|closed)\b/i;

/** 颜色那几个字段的签名：一模一样 = 分不出是哪个色，不当同款推 */
const tintSig = (e: VariantSource): string => [e.color || '', e.color2 || '', e.wood || ''].join('|').toLowerCase();

const sizeKey = (e: VariantSource): string => [e.w, e.d, e.h].join('x');

/** 同款的键；'' = 不和别的条目合 */
export function variantKey(e: VariantSource): string {
  const src = e.sourcePack || '';
  if (e.group) return JSON.stringify(['g', src, e.cat, sizeKey(e), e.group]);
  if (!e.model) return '';
  const { base, tint } = splitVariantName(e.name);
  if (tint && NOT_TINT.test(tint)) return '';
  const price = e.price ? 'u' + e.price : e.priceCA ? 'c' + e.priceCA : '';
  return JSON.stringify(['i', src, e.cat, sizeKey(e), e.kind || '', e.model, price, base]);
}

/** 整份目录分组：每个条目恰好在一组里，组的先后 = 组里第一条在目录里的先后 */
export function groupVariants<T extends VariantSource>(entries: Iterable<T>): VariantGroup<T>[] {
  const out: VariantGroup<T>[] = [];
  const by = new Map<string, { g: VariantGroup<T>; sigs: Set<string> }>();
  for (const e of entries) {
    const key = variantKey(e);
    const sig = tintSig(e);
    const hit = key ? by.get(key) : undefined;
    if (hit && (e.group || !hit.sigs.has(sig))) {
      hit.g.items.push(e);
      hit.sigs.add(sig);
      continue;
    }
    const g: VariantGroup<T> = { key: hit || !key ? 'id:' + e.id : key, items: [e] };
    out.push(g);
    if (key && !hit) by.set(key, { g, sigs: new Set([sig]) });
  }
  return out;
}

/** 这个条目的配色叫什么：名字最后一段；没写配色的那一个 = 「标准色」 */
export const variantTint = (e: VariantSource): string => splitVariantName(e.name).tint || '标准色';
