# 19 · 北美家具店流行款入库（40 件）与目录管理设计

> 日期：2026-12-26（价格与页面都在这一天查询）。只做调研和设计，没有改产品代码。
> 对象：分支 `ux-1`，提交 `2ef41a1` 的 `app.html`。
> 判据：ADR-0006（房主用、决策级精度、单文件离线、运行时零网络）；规模口径接 [research/08](08-catalog-scalability.md)（规划 5,000 件）。

## 0. 摘要

1. **目录偏科**：328 条里约四成（128 条）是儿童用品、游乐器材和 SAPIENS 地板床，多半是配色变体；成人家具几乎只有 IKEA，$1,500 以上的只有 2 条。
2. **选了 40 件，分 4 批**。尺寸：24 件在商品页或官方规格页上读到，16 件来自搜索摘要。4 件没有可靠价格，入库时不写价。
3. **有品牌和价格数据，却没法用**：没有品牌 / 店字段，搜不到店名，也不能按价位筛或排序。第一版先补这些，再加收藏、最近用过、配色合并。
4. **眼下不需要虚拟滚动**：实测 1,000 条全部展开，重建加排版约 22 ms。真正慢的是缩略图首次渲染。
5. 第一版不改存档格式，只加可选字段；要用户拍板的事在 §2.10。

## 0.1 现状

### 数量

| 指标 | 数值 | 口径 |
|---|---|---|
| 条目 | 328 条，25 个分类 | 解析 `CATALOG` |
| 去掉只是换颜色的重复 | 239 组 | 模型、宽深高、美元价都相同算一组 |
| 专属模型 | 185 个 | `MODELS[...]` 注册数 |
| 数据体积 | 116,649 B，**每条 356 B** | `CATALOG` 数组源码 |
| 模型代码 | **平均 2.6 KB**，中位 1.9 KB，九成在 5.7 KB 以内 | 相邻注册行之间的字节数，含辅助函数和注释 |
| 包体 | `app.html` 2,830 / 3,027 KB（93.5%） | `scripts/size-budget.mjs` |

### 按品类

| 品类 | 条数 | 品类 | 条数 | 品类 | 条数 |
|---|---|---|---|---|---|
| 床 / 婴儿床 | 43（28 条是 SAPIENS 地板床） | 电视 / 家电 | 10 | 儿童桌 / 活动 | 5 |
| 儿童沙发 | 42（4 款） | 绿植 / 装饰 | 10 | 入户 / 衣物 | 4 |
| 落地灯 | 31 | 餐桌 | 9 | 壁炉 | 4 |
| 收纳 / 搁架 | 27 | 餐椅 / 吧凳 | 9 | 床头柜 | 3 |
| 骑乘玩具 | 25 | 办公椅 | 8 | 衣柜 | 3 |
| 沙发 / 单椅 | 22 | 茶几 / 边几 | 7 | 台灯 | 3 |
| 儿童游乐架 | 14 | 书桌 | 7 | 儿童玩具 | 3 |
| 地毯 / 爬行垫 | 11 | 手推车 | 7 | | |
| 运动器材 | 11 | 固定灯具 | 10 | | |

### 按品牌 / 店

目录**没有品牌字段**，下表按商品链接的域名统计。

| 来源 | 条数 | 来源 | 条数 |
|---|---|---|---|
| ikea.com | 156 | epickidzplay.com | 10 |
| sapienschild.com | 28 | avenlur.ca | 10 |
| amazon.com / .ca | 24 | kiddiecouch.com | 9 |
| 没有链接（通用件、自带灯、几条床架带床垫） | 21 | costco.com / .ca | 5 |
| figgyplay.com | 19 | bestbuy.com | 4 |
| | | 其余 21 个域名 | 42 |

选品范围内的店里，只有 Costco、Amazon、Target 有条目；Amazon 和 Target 的都是儿童用品。Wayfair、West Elm、Crate & Barrel、Pottery Barn、Article、Ashley、Burrow、Castlery 等都是 0。

### 按价位（美元标价）

| 不到 $100 | $100–299 | $300–799 | $800–1,499 | $1,500–2,999 | $3,000+ | 只有加元价 | 没有价格 |
|---|---|---|---|---|---|---|---|
| 82 | 86 | 95 | 17 | 2 | 0 | 14 | 32 |

### 已有能力

| 能力 | 现状 |
|---|---|
| 分类 | 9 个芯片（全部 / 卧室 / 客厅 / …），点了是**跳到**那一段，不是筛选；25 个可折叠分组，缺省只展开第一组 |
| 搜索 | 名字、分类、英文类名、中英同义词，两三个词的词组，重音折叠；零结果给最接近的几件和去处 |
| 筛选 | 只有宽 ≤ / 深 ≤，和「不比选中的大」 |
| 换一件 | 只看同类，按尺寸接近排序 |
| 家具包 | 设置 ⚙ 里导入、移除（两步确认）；内置条目优先；没有启停 |
| 采购清单 | 预算、按房间、导出；没有按店汇总 |
| 没有的 | 品牌 / 店、价位、颜色、风格筛选，手动排序，收藏，最近用过，比较，隐藏 |

### 缺货

- **完全没有**：餐边柜（搜索时直说「目录里没有餐边柜」）、酒柜、圆形伸缩餐桌、上下铺（UTÅKER 是叠放床架）、现代款哺乳椅、造型落地镜。
- **只有 IKEA 或只有一两款**：中高价沙发、King 床（只有 MALM）、床头柜（3 款，都不到 $100）、吧凳（3 款）、玄关桌、圆茶几、皮沙发（整件三人位没有）。
- **数量够、风格单一**：餐桌 9 条都是 IKEA；办公椅只有 4 款，也都是 IKEA。

## 1. 选品：40 件，分 4 批

### 1.1 核实口径

| 标记 | 意思 |
|---|---|
| ① | 打开商品页、打印版商品页或官方规格页读到 |
| ② | 只在搜索结果摘要里看到，没能打开原页 |
| ③ | 没核实到，或来源太旧、对不上具体款式；不能当数据用 |

- Article、Crate & Barrel、CB2、Living Spaces、Room & Board、Anthropologie 返回 403，Wayfair 返回 429，Costco 返回 429，Walmart 要求人机验证，Ashley 页面没有加载出商品。都没有绕过，改用搜索摘要，记 ②。
- West Elm 和 Pottery Barn 的打印版商品页能打开，但看不到评价数。它们的 “Best Seller / Bestseller” 标贴得很宽，只能算弱依据。
- 摘要里的价格可能是旧快照。**②的价格入库前要再查一次**，查不到就不写价。
- 促销价和原价都列了，写哪个见 §2.10。
- 厘米由英寸 × 2.54 得出，保留一位小数。
- **没有逐件看商品图**。「一眼认出」和「建模」两行只是起点，动工前仍按 §8.1 第 0 步看官方图；与图不符以图为准。「参考 `xxx`」是指借鉴那个模型的结构，不代表能直接复用。

### 1.2 总表

| # | 批 | 品牌 / 店 | 品名 | 品类 | 宽×深×高 cm | 价格（美元） | 尺寸 · 价格 · 流行 |
|---|---|---|---|---|---|---|---|
| 1 | 1 | Pottery Barn | Benchwright Extendable Dining Table 74"–104" | 餐桌 | 188×101.6×76.2 | $2,159（促销；原价 $2,399） | ① · ① · ② |
| 2 | 1 | West Elm | Mid-Century Bed（King） | 床 | 203.2×213.4×118.7 | $1,499 | ① · ① · ② |
| 3 | 1 | Burrow | Nomad Sofa（3 座） | 沙发 | 215.9×88.9×83.8 | $1,364（促销；原价 $1,949） | ① · ① · ① |
| 4 | 1 | Costco · Thomasville | Tisdale Modular Sectional 6-piece with Storage Ottoman | 转角沙发 | 361.9×181.1×93.2 | $1,849.99（Taupe，线上；其它颜色和门店价不同） | ② · ② · ③ |
| 5 | 1 | Target · Threshold / Studio McGee | Kaysville Curved Back Wood Dining Chair（2 把装） | 餐椅 | 48.3×47.6×77.5 | $200 / 2 把（每把 $100） | ① · ① · ① |
| 6 | 1 | Target · Threshold / Studio McGee | Linden Modified Windsor Counter Height Barstool | 吧凳 | 44.5×49.5×94 | $120 | ① · ① · ① |
| 7 | 1 | Wayfair · Grain Wood Furniture | Shaker 20" W Pine Solid Wood Nightstand | 床头柜 | 50.8×40.6×58.4 | $169 | ② · ② · ② |
| 8 | 1 | Target · Threshold / Studio McGee | 32" Arbon Coffee Table（圆） | 茶几 | 81.3×81.3×40.6 | $400（搜索摘要曾见 $380） | ① · ① · ① |
| 9 | 1 | Loloi | Layla LAY-03 Olive / Charcoal 9'×12' | 地毯 | 365.8×274.3×0.3 | $669（High Fashion Home；7'6″×9'6″ $369） | ② · ② · ② |
| 10 | 1 | Zinus | Shalini Upholstered Platform Bed（Queen） | 床 | 161×204.5×103.4 | $257（Walmart，Dark Grey；Beige 曾见 $148） | ② · ② · ② |
| 11 | 2 | Castlery | Hamilton Chaise Sectional | 转角沙发 | 277.9×170.9×82 | $2,999 | ① 宽深 / ② 高 · ① · ① |
| 12 | 2 | Crate & Barrel | Lounge Deep 93" Sofa | 沙发 | 236.2×116.8×94 | $2,349 | ② · ② · ② |
| 13 | 2 | West Elm | Harmony Sofa 92" | 沙发 | 233.7×104.1×88.9 | 不写价（只见全尺寸区间 $1,999–3,099，对不上单一尺寸） | ① · ③ · ② |
| 14 | 2 | West Elm | Mid-Century 6-Drawer Dresser 56" | 斗柜 | 142.2×45.7×91.4 | $1,399（促销，Acorn；原价 $1,499） | ① · ① · ② |
| 15 | 2 | West Elm | Mid-Century Media Console 80" | 电视柜 | 203.2×48.3×68.6 | $1,599（促销；原价 $1,799） | ① · ① · ② |
| 16 | 2 | Target · Threshold / Studio McGee | Vernon Upholstered Barrel Accent Chair | 单椅 | 74.4×64.8×73.9 | $350 | ① · ① · ① |
| 17 | 2 | West Elm | Cozy Swivel Chair | 单椅 | 98×89.9×72.9 | $579 起（随面料，到 $1,598） | ① · ② · ② |
| 18 | 2 | Target · Threshold / Studio McGee | East Bluff Woven Drawer Console Table | 玄关桌 | 152.4×35.6×74.9 | $350 | ① · ① · ① |
| 19 | 2 | Pottery Barn | Livingston Bookcase 35"（玻璃门款） | 书柜 | 88.9×53.3×203.2 | $1,730（促销，Montauk White；原价 $1,923） | ① · ① · ② |
| 20 | 2 | Pottery Barn | Benchwright Buffet 66" | 餐边柜 | 167.6×48.3×91.4 | $2,069（促销；原价 $2,299） | ① · ① · ② |
| 21 | 3 | Pottery Barn | Benchwright Round Pedestal Extendable Dining Table 48"–72" | 餐桌（圆） | 121.9×121.9×76.2 | $1,889（促销；原价 $2,099） | ① · ① · ② |
| 22 | 3 | Article | Sven 88" Tufted Leather Sofa, Charme Tan | 沙发 | 223.5×96.5×86.4 | 不写价（只有第三方说 $1,699） | ② · ③ · ③ |
| 23 | 3 | Novogratz | Brittany Futon Sofa Bed | 沙发床 | 207×87.6×80 | $159.97–249.98（Walmart，随颜色） | ② · ② · ② |
| 24 | 3 | Ashley | Altari Sofa | 沙发 | 215.9×96.5×94 | 不写价（官网摘要 $599.99 是六年多以前的页面） | ② · ③ · ② |
| 25 | 3 | Target · Room Essentials | Wood and Metal Round Side Table | 边几 | 45.7×45.7×56.9 | $24（促销；原价 $30） | ① · ① · ① |
| 26 | 3 | Target · Threshold / Studio McGee | Thatcher Wood Bench | 玄关凳 | 91.4×25.4×45.7 | $120 | ① · ① · ① |
| 27 | 3 | Target · Threshold | 72" Loring 5 Shelf Ladder Bookshelf | 搁架 | 77.5×34.3×182.9 | $150 | ① · ① · ① |
| 28 | 3 | Burrow | Serif Square Coffee Table | 茶几 | 86.4×86.4×41.9 | $376（促销；原价 $579） | ① · ① · ① |
| 29 | 3 | West Elm | Mid-Century Mini Desk 36" | 书桌 | 91.4×50.8×76.2 | $499 | ① · ① · ③ |
| 30 | 3 | Branch | Ergonomic Chair | 办公椅 | 63.5×61×96.5–106.7 | $369 | ② · ② · ② |
| 31 | 4 | Anthropologie | Gleaming Primrose 7' Floor Mirror | 落地镜 | 163.2×5.7×213.4 | $1,598 | ② · ② · ② |
| 32 | 4 | Herman Miller | Aeron Chair（Size B） | 办公椅 | 71.9×71.9×104.4 | $2,305（页面所选配置；区间 $1,775–2,840） | ① · ① · ② |
| 33 | 4 | West Elm | Slope Leather Counter Stool | 吧凳 | 48.3×55.1×91.4 | $499–549（随皮料） | ① · ② · ③ |
| 34 | 4 | West Elm | Slope Leather Dining Chair（2 把装） | 餐椅 | 48.3×62×84.6 | $799–899 / 2 把 | ① · ② · ③ |
| 35 | 4 | Crate & Barrel | Maxine Bar Cabinet | 酒柜 | 91.4×50.8×106.7 | $2,199 | ② · ② · ② |
| 36 | 4 | Babyletto | Hudson 3-in-1 Convertible Crib | 婴儿床 | 136.5×75.6×88.9 | $399（Target，Grey） | ② · ② · ② |
| 37 | 4 | Babyletto | Kiwi Electronic Recliner & Swivel Glider | 单椅（哺乳椅） | 73.7×96.5×104.1 | $899 | ② · ② · ② |
| 38 | 4 | Max & Lily | Twin over Full Bunk Bed（Scandinavian） | 上下铺 | 203.2×148.6×165.1 | $589.49–649.99（Walmart，随颜色） | ② · ② · ② |
| 39 | 4 | Crate & Barrel | Lounge Storage Ottoman | 脚凳 | 109.2×68.6×43.2 | $636 | ② · ② · ② |
| 40 | 4 | West Elm | Andes 3-Piece L-Shaped Sectional 101" | 转角沙发 | 256.5×256.5×78.7 | 不写价（没读到这一款的价） | ② · ③ · ② |

合计：尺寸 ① 24 件、② 16 件；价格 ① 20 件、② 16 件、③ 4 件（不写价）；流行依据 ① 11 件、② 24 件、③ 5 件。

**给四套户型用**

| 户型 | 主要用到 |
|---|---|
| $1,800 studio | #23 沙发床、#10 软包床、#25 边几、#27 梯形搁架、#29 小书桌、#5 餐椅 |
| $4,500 2b2b | #3 或 #13 沙发、#8 茶几、#15 电视柜、#14 斗柜、#21 圆餐桌、#30 办公椅 |
| $1.3M townhouse | #4 或 #11 转角沙发、#1 餐桌、#6 吧凳、#36 婴儿床、#37 哺乳椅、#18 玄关桌 |
| $3.2M 独栋 | #40 转角沙发、#20 餐边柜、#19 书柜并排、#31 落地镜、#35 酒柜、#2 King 床 |


### 1.3 第 1 批：四套户型都缺的主件

**#1 Pottery Barn — Benchwright Extendable Dining Table 74"–104"**（餐桌）

- 宽×深×高：74 × 40 × 30 in = **188 × 101.6 × 76.2 cm** [①]
- 构造尺寸（英寸）：拉开 89 / 104″（两块 15″ 加板）；桌腿 3.5″ 见方、高 27.5″；腿距 56×29.5″ [①]
- 材质与颜色：杨木皮 + MDF，铸铁件；Blackened Oak / Rustic Mahogany / Seadrift / Gray Wash
- 价格：$2,159（促销；原价 $2,399） [①]
- 流行依据：商品页带 Bestseller 标 [②]
- 一眼认出：粗方腿 + 两侧外露铁拉杆和花篮螺丝，厚拼板桌面带做旧痕
- 建模：参考 `karskar`（收起 / 拉开两条目），拉杆新做
- <https://www.potterybarn.com/products/benchwright-extending-dining-table-blackened-oak/pip-print.html>

**#2 West Elm — Mid-Century Bed（King）**（床）

- 宽×深×高：80 × 84 × 46.75 in = **203.2 × 213.4 × 118.7 cm** [①]
- 构造尺寸（英寸）：床侧板高 5.5″、上沿离地 13.5″；床下净空 8″（Queen = 64×84×46.75） [①]
- 材质与颜色：实木 + 人造板；Acorn / Cerused White / Dark Walnut
- 价格：$1,499 [①]
- 流行依据：系列页带 Best Seller 标；Apartment Therapy 评测归为该系列畅销款 [②]
- 一眼认出：平板床头略后仰、细锥形腿、床下通透
- 建模：参考 `malm` 的拆法 + `mattressOn()`，腿和床头新做
- <https://www.westelm.com/products/mid-century-bedframe-acorn-h001/pip-print.html>

**#3 Burrow — Nomad Sofa（3 座）**（沙发）

- 宽×深×高：85 × 35 × 33 in = **215.9 × 88.9 × 83.8 cm** [①]
- 构造尺寸（英寸）：座高 17、座深 22、扶手高 24、腿高 7″；扶手宽未核实 [①]
- 材质与颜色：烯烃面料；实木框、胡桃木腿
- 价格：$1,364（促销；原价 $1,949） [①]
- 流行依据：页面 1,636 条评价、4.7 分 [①]
- 一眼认出：拉点靠垫、细高木腿、座下通透；座垫分块待看图
- 建模：参考 `morabo` / `ekholma`，分块靠垫新做
- <https://burrow.com/products/nomad-sofa>

**#4 Costco · Thomasville — Tisdale Modular Sectional 6-piece with Storage Ottoman**（转角沙发）

- 宽×深×高：142.5 × 71.3 × 36.7 in = **361.9 × 181.1 × 93.2 cm** [②]
- 构造尺寸（英寸）：座高 19.2、座深 24.5；无扶手单元 33.5×37.7 ×3、转角 37.7×37.7 ×2、储物脚凳 34.2×34.2×19.2 [②]
- 材质与颜色：涤纶面料、深咖实木脚；Taupe / Beige / 浅灰 bouclé
- 价格：$1,849.99（Taupe，线上；其它颜色和门店价不同） [②]
- 流行依据：没看到评价数；只看到多个颜色 / 货号同时在售 [③]
- 一眼认出：单元之间有明显竖缝，靠垫饱满、没有露出的长腿；脚凳可放在任一侧补成贵妃位
- 建模：`b3Sectional()` + 脚凳；`L_FOOT` 登记两段进深
- <https://www.costco.com/p/-/thomasville-tisdale-modular-sectional-6-piece-taupe-with-storage-ottoman/4000314022>

**#5 Target · Threshold / Studio McGee — Kaysville Curved Back Wood Dining Chair（2 把装）**（餐椅）

- 宽×深×高：19 × 18.75 × 30.5 in = **48.3 × 47.6 × 77.5 cm** [①]
- 构造尺寸（英寸）：座高 18；座面 18×17.1；背板 19×12.5；腿距 16″ [①]
- 材质与颜色：橡胶木框；Natural / Black / Walnut
- 价格：$200 / 2 把（每把 $100） [①]
- 流行依据：519 条评价、4.42 分 [①]
- 一眼认出：一整片弯曲背板环抱两根后腿，座面微凹
- 建模：新模型（弯板用 `C.ext`）；3 色共用
- <https://www.target.com/p/2pk-kaysville-curved-back-wood-dining-chair-natural-threshold-8482-designed-with-studio-mcgee/-/A-79553106>

**#6 Target · Threshold / Studio McGee — Linden Modified Windsor Counter Height Barstool**（吧凳）

- 宽×深×高：17.5 × 19.5 × 37 in = **44.5 × 49.5 × 94 cm** [①]
- 构造尺寸（英寸）：座高 24；背高 13–14″（页面两处不一；深度另写 20.79″） [①]
- 材质与颜色：橡胶木；Natural
- 价格：$120 [①]
- 流行依据：126 条评价、4.42 分 [①]
- 一眼认出：温莎椅的竖杆靠背 + 外撇圆腿 + 踏脚横杆
- 建模：新模型；杆件用 `C.tube`
- <https://www.target.com/p/linden-modified-windsor-wood-counter-height-barstool-threshold-designed-with-studio-mcgee/-/A-79653300>

**#7 Wayfair · Grain Wood Furniture — Shaker 20" W Pine Solid Wood Nightstand**（床头柜）

- 宽×深×高：20 × 16 × 23 in = **50.8 × 40.6 × 58.4 cm** [②]
- 构造尺寸（英寸）：腿高 3；两抽；抽屉内 13.25×13.5×5″ [②]
- 材质与颜色：松木；Walnut / Natural / Cherry / Espresso
- 价格：$169 [②]
- 流行依据：3,898 条评价、4.6 分 [②]
- 一眼认出：方正两抽、圆木拉手、凹进的底座短腿
- 建模：参考 `storklinta`，拉手和腿新做；4 色共用
- <https://www.wayfair.com/furniture/pdp/grain-wood-furniture-grnw1006.html>

**#8 Target · Threshold / Studio McGee — 32" Arbon Coffee Table（圆）**（茶几）

- 宽×深×高：32 × 32 × 16 in = **81.3 × 81.3 × 40.6 cm** [①]
- 构造尺寸（英寸）：柱墩底座；底座直径未核实 [①]
- 材质与颜色：氧化镁（仿石）；White（页面文案又写 gray distressed）
- 价格：$400（搜索摘要曾见 $380） [①]
- 流行依据：200 条评价、4.14 分 [①]
- 一眼认出：一整块仿石圆台，粗底座，哑光麻面
- 建模：`C.lathe` 一个件 + 已有斑点贴图
- <https://www.target.com/p/32-arbon-coffee-table-threshold-designed-with-studio-mcgee/-/A-89238563>

**#9 Loloi — Layla LAY-03 Olive / Charcoal 9'×12'**（地毯）

- 宽×深×高：144 × 108 × 0.13 in = **365.8 × 274.3 × 0.3 cm** [②]
- 构造尺寸（英寸）：绒高 0.13″；7'6″×9'6″ 同款可作第二条目 [②]
- 材质与颜色：机织涤纶印花、棉帆布底；橄榄 / 炭灰
- 价格：$669（High Fashion Home；7'6″×9'6″ $369） [②]
- 流行依据：亚马逊 10,181 个评分、4.3 分（各尺寸合计） [②]
- 一眼认出：褪色的波斯团花 + 多层边框，整体灰绿发旧
- 建模：`b3Rug()` 加一种图案，画面自己生成、不描原图
- <https://www.loloirugs.com/products/lay-03-olive-charcoal>

**#10 Zinus — Shalini Upholstered Platform Bed（Queen）**（床）

- 宽×深×高：63.4 × 80.5 × 40.7 in = **161 × 204.5 × 103.4 cm** [②]
- 构造尺寸（英寸）：床框宽 60、高 14；腿高 6.9；床头高出床框 26.7″ [②]
- 材质与颜色：织物软包；Dark Grey / Sage Grey / Beige
- 价格：$257（Walmart，Dark Grey；Beige 曾见 $148） [②]
- 流行依据：425 条评价、4.6 分（Walmart，Dark Grey） [②]
- 一眼认出：床头菱形绗缝；床头比床框宽一截
- 建模：参考 `idanas`，菱形绗缝用法线贴图；3 色共用
- <https://www.walmart.com/ip/Zinus-Shalini-41-Upholstered-Platform-Bed-Frame-Dark-Grey-Queen/55178836>

**入库更正（2026-12-26，对着官方图和商品页复查；与上面不一致的以这里为准）**

- #1：74″ 款是**一根**直拉杆 + 花篮螺丝（两根斜拉杆的是 86″ 以上）；腿沿长边外撇。
- #4：座垫与背垫之外，每单元底座上还有一道窄箍带；一头转角的侧板就是扶手，回头段敞开。标价按颜色不同：Taupe $1,849.99、Beige $1,799.99（②）。
- #5：不是「一整片弯背板」—— 是牛角形弯搭脑 + 一根弯横档 + 两根圆后柱。
- #6：腿是**方截面**，前腿近乎竖直、后腿外撇；座下有 X 形斜撑。
- #7：拉手是古铜色金属圆钮；四角方柱直落成腿，没有凹进的底座。
- #9：价格改记亚马逊平时价 $270（两个价格记录站一致）；实物厚 0.3 cm，目录下限 1 cm。
- #10：总长是 84″（213.4 cm），80.5″ 只是床框，不含床头板。米色款只查到促销价，不写价。

### 1.4 第 2 批：中高价客厅、卧室和收纳主件

**#11 Castlery — Hamilton Chaise Sectional**（转角沙发）

- 宽×深×高：109.4 × 67.3 × 32.3 in = **277.9 × 170.9 × 82 cm** [① 宽深 / ② 高]
- 构造尺寸（英寸）：座高 16.5、腿高 1.8、扶手高 23、座深 23.6、贵妃深 52.4、可坐宽 92.9″（加拿大站同款页，摘要） [②]
- 材质与颜色：Performance Marcel 面料、不锈钢脚；Brilliant White / Smoke Grey / Cream
- 价格：$2,999 [①]
- 流行依据：页面标 Bestseller、649 条评价 [①]
- 一眼认出：低矮、方扁扶手、几乎贴地的金属脚；左右贵妃靠镜像
- 建模：`b3Sectional()`；登记 `L_FOOT`
- <https://www.castlery.com/us/products/hamilton-chaise-sectional-sofa>

**#12 Crate & Barrel — Lounge Deep 93" Sofa**（沙发）

- 宽×深×高：93 × 46 × 37 in = **236.2 × 116.8 × 94 cm** [②]
- 构造尺寸（英寸）：窄轨道扶手；座高、扶手宽未核实（有一版页面高写 25″，疑似不含靠垫） [③]
- 材质与颜色：多种面料
- 价格：$2,349 [②]
- 流行依据：3,058 条评价、4.5 分（较旧的页面快照） [②]
- 一眼认出：特别深（117 cm）、大靠垫松软堆叠、窄方扶手
- 建模：参考 `kivik`；动工前要补到座高
- <https://www.crateandbarrel.com/lounge-deep-93-sofa/s321941>

**#13 West Elm — Harmony Sofa 92"**（沙发）

- 宽×深×高：92 × 41 × 35 in = **233.7 × 104.1 × 88.9 cm** [①]
- 构造尺寸（英寸）：座宽 82、座深 21、座高 20、背高 28、扶手高 22、腿高 5″ [①]
- 材质与颜色：实木 + 人造板框、羽绒混纺靠垫；Dark Walnut / Blonde 腿
- 价格：不写价（只见全尺寸区间 $1,999–3,099，对不上单一尺寸） [③]
- 流行依据：系列页带 Best Seller 标 [②]
- 一眼认出：圆润蓬松的扶手和靠垫、两块座垫、短木腿
- 建模：参考 `kivik`，枕形扶手新做
- <https://www.westelm.com/products/harmony-sofa-h2479/pip-print.html>

**#14 West Elm — Mid-Century 6-Drawer Dresser 56"**（斗柜）

- 宽×深×高：56 × 18 × 36 in = **142.2 × 45.7 × 91.4 cm** [①]
- 构造尺寸（英寸）：底部净空 8；上排 2 抽 25×5.2、下 4 抽 25×6.6″ [①]
- 材质与颜色：实木 + 相思木皮；Acorn / Cerused White / Dark Walnut；深铜五金
- 价格：$1,399（促销，Acorn；原价 $1,499） [①]
- 流行依据：系列里多款斗柜带 Best Seller 标 [②]
- 一眼认出：细锥形外撇腿、上矮下高两种抽屉、小圆铜拉手
- 建模：参考 `storklinta6`；与 #2、#15、#29 共用腿和木色
- <https://www.westelm.com/products/mid-century-6-drawer-dresser-g815/pip-print.html>

**#15 West Elm — Mid-Century Media Console 80"**（电视柜）

- 宽×深×高：80 × 19 × 27 in = **203.2 × 48.3 × 68.6 cm** [①]
- 构造尺寸（英寸）：腿高 5.5；三抽 + 一柜（25.7×15.5×17.3″） [①]
- 材质与颜色：桉木 / 白蜡 + 木皮；Acorn / Cerused White；深铜五金
- 价格：$1,599（促销；原价 $1,799） [①]
- 流行依据：Apartment Therapy 评为 “Best Mid-Century” [②]
- 一眼认出：长低柜 + 细锥腿；抽屉与柜门分区不对称
- 建模：参考 `besta180`；同系列共用件
- <https://www.westelm.com/products/mid-century-media-console-acorn-h1493/pip-print.html>

**#16 Target · Threshold / Studio McGee — Vernon Upholstered Barrel Accent Chair**（单椅）

- 宽×深×高：29.3 × 25.5 × 29.1 in = **74.4 × 64.8 × 73.9 cm** [①]
- 构造尺寸（英寸）：座高 18；座面 21×20″（②）；其它卖家的尺寸略有出入 [①]
- 材质与颜色：胶合板框；Olive / Dark Gray / Light Brown Velvet、Natural Linen、Cream 等 6 种
- 价格：$350 [①]
- 流行依据：772 条评价、4.65 分 [①]
- 一眼认出：半圆桶背一气连到扶手，座垫单独一块
- 建模：参考 `murphy`；多色共用
- <https://www.target.com/p/vernon-upholstered-barrel-accent-chair-olive-velvet-threshold-8482-designed-with-studio-mcgee/-/A-86510254>

**#17 West Elm — Cozy Swivel Chair**（单椅）

- 宽×深×高：38.6 × 35.4 × 28.7 in = **98 × 89.9 × 72.9 cm** [①]
- 构造尺寸（英寸）：座高 16.5；座面 29.5×24.8″（②）；扶手高未核实 [①]
- 材质与颜色：多种面料（bouclé、亚麻、丝绒…）
- 价格：$579 起（随面料，到 $1,598） [②]
- 流行依据：系列页带 Best Seller 标 [②]
- 一眼认出：比 Vernon 大一圈，低矮的一人半圆窝椅，隐藏转盘底
- 建模：参考 `murphy`，比例和靠垫不同
- <https://www.westelm.com/products/cozy-swivel-chair-h3797/pip-print.html>

**#18 Target · Threshold / Studio McGee — East Bluff Woven Drawer Console Table**（玄关桌）

- 宽×深×高：60 × 14 × 29.5 in = **152.4 × 35.6 × 74.9 cm** [①]
- 构造尺寸（英寸）：桌裙下沿离地 24.2；桌面厚 16 mm；底部一层搁板；抽屉 3 个（来自页面评价摘要） [①]
- 材质与颜色：藤编 + 人造板；Black / Brown
- 价格：$350 [①]
- 流行依据：877 条评价、4.4 分 [①]
- 一眼认出：藤编抽屉面 + 黑框 + 底层通长搁板
- 建模：新模型；藤编做一张程序化贴图，后面多件能用
- <https://www.target.com/p/east-bluff-woven-drawer-console-table-black-threshold-8482-designed-with-studio-mcgee/-/A-78140507>

**#19 Pottery Barn — Livingston Bookcase 35"（玻璃门款）**（书柜）

- 宽×深×高：35 × 21 × 80 in = **88.9 × 53.3 × 203.2 cm** [①]
- 构造尺寸（英寸）：上架 35×14×50 两块活动层板；下柜 35×21×29；双层台面厚 2″（价表另写高 81″） [①]
- 材质与颜色：柳桉木（meranti）+ 木皮、钢化玻璃门；Montauk White / Gray Wash / Dusty Charcoal 等 5 色
- 价格：$1,730（促销，Montauk White；原价 $1,923） [①]
- 流行依据：分类页带 Bestseller 标 [②]
- 一眼认出：上浅下深两段式、顶部线脚、玻璃柜门；并排 2–3 个就是一面书墙
- 建模：新模型；玻璃用现有材质
- <https://www.potterybarn.com/products/livingston-lateral-file-bookcase/pip-print.html>

**#20 Pottery Barn — Benchwright Buffet 66"**（餐边柜）

- 宽×深×高：66 × 19 × 36 in = **167.6 × 48.3 × 91.4 cm** [①]
- 构造尺寸（英寸）：台面厚 1.5；底部净空 6.5；3 抽 2 门；门 18.5×26″ [①]
- 材质与颜色：实木 + 木皮；Seadrift / Rustic Mahogany / Blackened Oak
- 价格：$2,069（促销；原价 $2,299） [①]
- 流行依据：分类页带 Bestseller 标 [②]
- 一眼认出：中间三抽、两侧框板门、做旧木纹
- 建模：参考 `hauga6` + 门板；与 #1 共用木料
- <https://www.potterybarn.com/products/benchwright-buffet/pip-print.html>

### 1.5 第 3 批：小户型与预算件

**#21 Pottery Barn — Benchwright Round Pedestal Extendable Dining Table 48"–72"**（餐桌（圆））

- 宽×深×高：48 × 48 × 30 in = **121.9 × 121.9 × 76.2 cm** [①]
- 构造尺寸（英寸）：拉开 72×48；加板 24″；底座 38.5″ 见方、高 27″；桌沿外悬 5″ [①]
- 材质与颜色：硬木皮；Seadrift / Rustic Mahogany / Blackened Oak / Gray Wash
- 价格：$1,889（促销；原价 $2,099） [①]
- 流行依据：商品页带 Bestseller 标 [②]
- 一眼认出：八根斜撑组成的柱墩底座
- 建模：桌面参考 `docksta`，底座新做
- <https://www.potterybarn.com/products/benchwright-pedestal-dining-table/pip-print.html>

**#22 Article — Sven 88" Tufted Leather Sofa, Charme Tan**（沙发）

- 宽×深×高：88 × 38 × 34 in = **223.5 × 96.5 × 86.4 cm** [②]
- 构造尺寸（英寸）：座高 19、座深 24、扶手高 27″（第三方评测）；扶手宽、腿高未核实 [②]
- 材质与颜色：皮革；Charme Tan
- 价格：不写价（只有第三方说 $1,699） [③]
- 流行依据：页面有顾客评价，但没看到总数 [③]
- 一眼认出：焦糖色皮、整条座垫拉点、两端圆柱枕、细腿
- 建模：参考 `ekenaset` 的皮料；拉点座垫新做
- <https://www.article.com/product/24178/sven-88-tufted-leather-sofa-charme-tan>

**#23 Novogratz — Brittany Futon Sofa Bed**（沙发床）

- 宽×深×高：81.5 × 34.5 × 31.5 in = **207 × 87.6 × 80 cm** [②]
- 构造尺寸（英寸）：座高 16、座深 23.5、扶手高 25；放平 70.5×43.5×16″ [②]
- 材质与颜色：亚麻 / 仿皮，木腿；灰、黑、粉、驼、绿等
- 价格：$159.97–249.98（Walmart，随颜色） [②]
- 流行依据：Walmart Business 页 1,339 条评价 [②]
- 一眼认出：靠背中间一道竖缝、横向绗缝线、圆锥木腿
- 建模：新模型；沙发 / 放平各一条目
- <https://www.walmart.com/ip/Novogratz-Brittany-Futon-Pink-Linen/55779902>

**#24 Ashley — Altari Sofa**（沙发）

- 宽×深×高：85 × 38 × 37 in = **215.9 × 96.5 × 94 cm** [②]
- 构造尺寸（英寸）：座高 20、座深 20、座宽 70、扶手高 26、腿高 3″ [②]
- 材质与颜色：织物；Alloy / Slate
- 价格：不写价（官网摘要 $599.99 是六年多以前的页面） [③]
- 流行依据：官网 416 条评价、4.6 分 [②]
- 一眼认出：外形要点待看图（只核到尺寸）
- 建模：参考 `uppland`
- <https://www.ashleyfurniture.com/p/altari_sofa/8721338.html>

**#25 Target · Room Essentials — Wood and Metal Round Side Table**（边几）

- 宽×深×高：18 × 18 × 22.4 in = **45.7 × 45.7 × 56.9 cm** [①]
- 构造尺寸（英寸）：上下两层；桌面厚 1；下层板直径 15、层间 16.3″（②） [①]
- 材质与颜色：钢框 + 贴面板；Black / Natural
- 价格：$24（促销；原价 $30） [①]
- 流行依据：1,519 条评价、4.74 分；页内推荐位标 Bestseller [①]
- 一眼认出：细钢框、两层圆板
- 建模：`C.cyl` + `C.tube`，很小；2 色共用
- <https://www.target.com/p/wood-and-metal-round-end-table-room-essentials/-/A-82624067>

**#26 Target · Threshold / Studio McGee — Thatcher Wood Bench**（玄关凳）

- 宽×深×高：36 × 10 × 18 in = **91.4 × 25.4 × 45.7 cm** [①]
- 构造尺寸（英寸）：座面 36×10″ [①]
- 材质与颜色：橡胶木；Black / Natural
- 价格：$120 [①]
- 流行依据：269 条评价、4.47 分 [①]
- 一眼认出：窄长板凳、细腿，进门处用
- 建模：新模型，很小；2 色共用
- <https://www.target.com/p/thatcher-wood-bench-threshold-designed-with-studio-mcgee/-/A-82745475>

**#27 Target · Threshold — 72" Loring 5 Shelf Ladder Bookshelf**（搁架）

- 宽×深×高：30.5 × 13.5 × 72 in = **77.5 × 34.3 × 182.9 cm** [①]
- 构造尺寸（英寸）：5 层；层板 28.9×13.5、厚约 1、层距 14.2；底层离地 4″ [①]
- 材质与颜色：黑色金属框 + 贴面板；Vintage Oak / Walnut / White
- 价格：$150 [①]
- 流行依据：240 条评价、3.9 分 [①]
- 一眼认出：黑色细框 + 浅木层板，背后空
- 建模：参考 `vittsjo_sh`；3 色共用
- <https://www.target.com/p/72-loring-5-shelf-ladder-bookshelf-threshold/-/A-88939281>

**#28 Burrow — Serif Square Coffee Table**（茶几）

- 宽×深×高：34 × 34 × 16.5 in = **86.4 × 86.4 × 41.9 cm** [①]
- 构造尺寸（英寸）：双层，层间净高 8；四根圆柱腿，直径未核实 [①]
- 材质与颜色：白蜡木皮（页面另一处写实木）；Walnut / Oak
- 价格：$376（促销；原价 $579） [①]
- 流行依据：93 条评价、4.9 分 [①]
- 一眼认出：方桌面圆角 + 粗圆柱腿 + 下层板
- 建模：新模型，简单；2 色共用
- <https://burrow.com/products/serif-square-coffee-table>

**#29 West Elm — Mid-Century Mini Desk 36"**（书桌）

- 宽×深×高：36 × 20 × 30 in = **91.4 × 50.8 × 76.2 cm** [①]
- 构造尺寸（英寸）：一抽 34×16×3；腿距 31.8×15.9；桌下净空 25″ [①]
- 材质与颜色：桉木 / 白蜡 + 木皮；Acorn / White / Cerused White
- 价格：$499 [①]
- 流行依据：没找到这一件的畅销标或评价数 [③]
- 一眼认出：一只通长抽屉 + 细锥腿，studio 放得下
- 建模：与同系列共用腿、木色
- <https://www.westelm.com/products/mid-century-mini-desk-acorn-h833/pip-print.html>

**#30 Branch — Ergonomic Chair**（办公椅）

- 宽×深×高：25 × 24 × 38–42 in = **63.5 × 61 × 96.5–106.7 cm** [②]
- 构造尺寸（英寸）：座高 17–21、座深 18–22；扶手高 26–29、外宽 25–29；底盘直径 27.6″ [②]
- 材质与颜色：网背 + 布面座；颜色未核实
- 价格：$369 [②]
- 流行依据：官网 7,240 个评分、4.5 分 [②]
- 一眼认出：网背、独立腰托、五星脚
- 建模：参考 `markus` 的五星脚；占地按扶手 / 底盘取大
- <https://www.branchfurniture.com/products/ergonomic-chair>

### 1.6 第 4 批：儿童房、招牌款与补位

**#31 Anthropologie — Gleaming Primrose 7' Floor Mirror**（落地镜）

- 宽×深×高：64.25 × 2.25 × 84 in = **163.2 × 5.7 × 213.4 cm** [②]
- 构造尺寸（英寸）：斜靠时底边离墙 5″；重 200 lb [②]
- 材质与颜色：树脂 + 铁 + 人造板；Gold / Antique Black
- 价格：$1,598 [②]
- 流行依据：约 1,141 个评分、4.69 分 [②]
- 一眼认出：顶部卷草花饰、镀金细框；花饰只做简化起伏
- 建模：参考 `knapper` 的镜面约定；花饰新做
- <https://www.anthropologie.com/shop/gleaming-primrose-7-floor-mirror?color=007>

**#32 Herman Miller — Aeron Chair（Size B）**（办公椅）

- 宽×深×高：28.3 × 28.3 × 41.1 in = **71.9 × 71.9 × 104.4 cm** [①]
- 构造尺寸（英寸）：规格页：高 36.8–41.1、深 27.5–28.3、座高 14.8–22.8；固定扶手高出座面 8.5″ [①]
- 材质与颜色：Pellicle 网面；Onyx / Graphite / Mineral / Nightfall / Jasper
- 价格：$2,305（页面所选配置；区间 $1,775–2,840） [①]
- 流行依据：维基百科引述为全美最畅销的单款椅；商店页 4.1 分、没有总数 [②]
- 一眼认出：整张网座网背、外露弧形框、后置腰托
- 建模：参考 `markus` 五星脚；网面新做一张透明贴图
- <https://store.hermanmiller.com/office-chairs-aeron/aeron-chair/2195348.html?lang=en_US>

**#33 West Elm — Slope Leather Counter Stool**（吧凳）

- 宽×深×高：19 × 21.7 × 36 in = **48.3 × 55.1 × 91.4 cm** [①]
- 构造尺寸（英寸）：座高 26、背高 16；吧台款座高 30（②） [①]
- 材质与颜色：真皮 / 仿皮 + 粉末喷涂铁腿；14 色
- 价格：$499–549（随皮料） [②]
- 流行依据：没找到这一件的畅销标或评价数 [③]
- 一眼认出：座背一片连续的弯曲皮壳 + 细铁腿
- 建模：与下一件共用壳体，改腿高
- <https://www.westelm.com/products/slope-leather-bar-counter-stools-h1752/pip-print.html>

**#34 West Elm — Slope Leather Dining Chair（2 把装）**（餐椅）

- 宽×深×高：19 × 24.4 × 33.3 in = **48.3 × 62 × 84.6 cm** [①]
- 构造尺寸（英寸）：座高 19.75、背高 16″ [①]
- 材质与颜色：真皮 / 仿皮 + 铁腿；13 色
- 价格：$799–899 / 2 把 [②]
- 流行依据：没找到这一件的畅销标或评价数 [③]
- 一眼认出：同上，矮腿
- 建模：同上；先出黑、鞍棕、白 3 色
- <https://www.westelm.com/products/leather-slope-dining-chair-h1529/pip-print.html>

**#35 Crate & Barrel — Maxine Bar Cabinet**（酒柜）

- 宽×深×高：36 × 20 × 42 in = **91.4 × 50.8 × 106.7 cm** [②]
- 构造尺寸（英寸）：全打开约 72″ 宽（转售页）；腿高未核实 [②]
- 材质与颜色：胡桃木皮、黑色层压板、黄铜五金
- 价格：$2,199 [②]
- 流行依据：31 条评价、4.6 分（量不大） [②]
- 一眼认出：对开门、黄铜细框、内有酒架杯架；按关门占地
- 建模：新模型；关门态即可
- <https://www.crateandbarrel.com/maxine-bar-cabinet/s318685>

**#36 Babyletto — Hudson 3-in-1 Convertible Crib**（婴儿床）

- 宽×深×高：53.75 × 29.75 × 35 in = **136.5 × 75.6 × 88.9 cm** [②]
- 构造尺寸（英寸）：内径 52×28；床板四档 18.3 / 21.1 / 24 / 26.9″ [②]
- 材质与颜色：松木；White / Grey / Washed Natural / Black 等
- 价格：$399（Target，Grey） [②]
- 流行依据：Babylist 70 个评分、4.2 分 [②]
- 一眼认出：圆角框 + 圆柱栏杆 + 小圆腿
- 建模：参考 `sniglar-crib`；3–4 色共用
- <https://babyletto.com/products/hudson-3-in-1-convertible-crib-with-toddler-bed-conversion-kit>

**#37 Babyletto — Kiwi Electronic Recliner & Swivel Glider**（单椅（哺乳椅））

- 宽×深×高：29 × 38 × 41 in = **73.7 × 96.5 × 104.1 cm** [②]
- 构造尺寸（英寸）：座高 20.25、座面 21.75×22；全放平长 64″（另有卖家写深 36″） [②]
- 材质与颜色：多种面料 + 金属 / 浅木底
- 价格：$899 [②]
- 流行依据：Wayfair 614 条评价、4.7 分 [②]
- 一眼认出：窄身、高背、方扶手、转盘底
- 建模：参考 `aldryn`；note 写放平要 163 cm
- <https://babyletto.com/products/kiwi-electronic-recliner-and-swivel-glider-with-usb-port>

**#38 Max & Lily — Twin over Full Bunk Bed（Scandinavian）**（上下铺）

- 宽×深×高：80 × 58.5 × 65 in = **203.2 × 148.6 × 165.1 cm** [②]
- 构造尺寸（英寸）：承重 400 lb；护栏高、下铺离地未核实 [②]
- 材质与颜色：实木；White/Blonde 等
- 价格：$589.49–649.99（Walmart，随颜色） [②]
- 流行依据：376 条评价、4.7 分 [②]
- 一眼认出：上窄下宽、北欧风实木框；梯子样式待看图
- 建模：新模型；`vSpan()` 按整高算
- <https://www.walmart.com/ip/Max-Lily-Bunk-Bed-Twin-over-Full-Size-Solid-Wood-Scandinavian-Style-Bunk-Beds-for-Kids/2086901015>

**#39 Crate & Barrel — Lounge Storage Ottoman**（脚凳）

- 宽×深×高：43 × 27 × 17 in = **109.2 × 68.6 × 43.2 cm** [②]
- 构造尺寸（英寸）：带轮、掀盖储物；盖厚未核实 [②]
- 材质与颜色：织物软包
- 价格：$636 [②]
- 流行依据：标 best seller，107 条评价、4.6 分 [②]
- 一眼认出：软包长方块，盖缝一圈
- 建模：参考 `inndyr`；占位小、常用
- <https://www.crateandbarrel.com/lounge-storage-ottoman/s321867>

**#40 West Elm — Andes 3-Piece L-Shaped Sectional 101"**（转角沙发）

- 宽×深×高：101 × 101 × 31 in = **256.5 × 256.5 × 78.7 cm** [②]
- 构造尺寸（英寸）：座高 18、座深 21、背高 28、扶手高 22（另一页写 23.5）、腿高 7.5；单段进深 34″ [②]
- 材质与颜色：多种面料；Dark Pewter / Blackened Brass 金属腿
- 价格：不写价（没读到这一款的价） [③]
- 流行依据：沙发分类页带 Best Seller 标 [②]
- 一眼认出：细长金属腿、薄扶手、低背，等边 L
- 建模：`b3Sectional()` 改细腿；登记 `L_FOOT`
- <https://www.westelm.com/products/andes-l-shape-sectional-h1816/pip-print.html>

### 1.7 备选

入选款做不了时用；都有尺寸，但各有一个缺口。

| 款 | 尺寸（英寸） | 价格 | 没入选的原因 |
|---|---|---|---|
| Castlery Seb Sideboard | 63 × 17.7 × 30.7 或 32.2 | $1,299 ① | 标 Bestseller、1,982 条评价 ①，但官网自己两处高度不一致 |
| Castlery Dawson Sofa | 89.8 × 44.9 ① × 31.9 ② | $2,298 ① | 603 条评价 ①；沙发已经够多 |
| Pottery Barn York Slope Arm 81" | 81 × 38 × 36 ① | 81" 单价没读到 | 同上 |
| Pottery Barn Sausalito Cane Bed（King） | 81.5 × 85 × 50 ① | $2,099 ① | 没看到床的畅销标；想要藤编床时首选 |
| Living Spaces Voyage 94" 餐桌 | 94 × 40 × 30 ② | $1,295 ② | 375 条评价 ②；餐桌已有两件 |
| Room & Board Metro 88" | 88 × 38 × 34 ② | $1,999 起 ② | 沙发已经够多 |
| Costco Tresanti Geller 47" 升降桌 | 47.3 × 25.5，高 29.3–47 ② | $269.99–329.99 ② | 与 TROTTEN 升降桌功能接近 |

### 1.8 入库成本

- 条目：每件先出 1–3 个主要配色，40 件约 70 条 × 356 B ≈ **25 KB**。
- 模型：估 34 个新模型（同款共用后）。按平均 2.6 KB ≈ **90 KB**；若都偏复杂、按 5.7 KB，约 195 KB。
- 当前离预算还有约 197 KB。按平均值，40 件加第一版界面（§2.8）能放下；按偏复杂的估算会超，做完第 2 批要重新量一次。
- `KNOWN_KINDS` 已有的类型能覆盖大多数件。餐边柜、酒柜、玄关桌可先用 `accentConsole`；上下铺先用 `bed` 加专属模型，2D 图例单独处理。
- #20 入库时，同一个提交里要删掉 `SEARCH_NOTE` 的「目录里没有餐边柜」。

## 2. 目录管理设计

### 2.1 三种用法

| 谁 | 怎么找 | 现在卡在哪 | 方案 |
|---|---|---|---|
| 新手 | 点「客厅」往下看 | 芯片只是跳转，往下滑就进了别的房间；同款十几个配色占满屏幕 | 芯片改成只看这个房间；同款配色合成一张卡 |
| 老手 | 搜 “west elm dresser”，或已知要 80″ 的柜子 | 店名搜不到；放过的件要重新找 | 品牌进搜索；收藏、最近用过；尺寸筛选保留 |
| 预算型 | 先定价位，再看 Target、IKEA | 没有价位、店筛选，也不能按价格排 | 价位、店筛选；价格从低到高 |

### 2.2 总原则

- 目录栏宽 240–400 px（实测 1366 窗口是 328 px，1700 窗口是 400 px），**常驻的控件只多一行**，其余收进「筛选」。
- 筛选条件在同一组里是「或」，不同组之间是「且」。生效的条件一律显示成可点掉的小标签，避免「东西怎么没了」。
- 缺省状态 = 没有筛选、目录原序，与现在一致。
- 「换一件」时沿用同一套筛选，但仍锁定同类。

### 2.3 各项放哪、缺省怎样

| 功能 | 位置 | 缺省 | 规则 | 版本 |
|---|---|---|---|---|
| 房间（大类） | 搜索框下的芯片，沿用现有 9 个 | 全部 | 点一下只看这个房间，再点取消 | 第一版 |
| 分类（小类） | 列表分组标题，沿用 25 类 | 展开第一组 | 标题加件数 | 第一版 |
| 分类内再分 | 分组里的小标题 | 不显示 | 一个分类超过 30 组时，按 `kind` 分「沙发 / 转角 / 单椅」 | 以后 |
| 店 / 品牌 | 「筛选」里的多选 | 不限 | 按件数排，先显示 6 个，其余点「更多」 | 第一版 |
| 价位 | 「筛选」里的 5 档 | 不限 | 不到 100、100–300、300–800、800–2,000、2,000 以上；跟着币种走；没有价格的单独一档「未标价」 | 第一版 |
| 尺寸 | 「筛选」，沿用现有 | 不限 | 加「可以转 90° 放」，缺省不勾 | 第一版 |
| 颜色 | 「筛选」里的 8 个色块 | 不限 | 由 `color` 算色系，不加字段 | 以后 |
| 风格 | 「筛选」 | 不限 | 要人工标，先积累数据 | 以后 |
| 排序 | 「筛选」最上面 | 目录原序 | 价格低到高 / 高到低、宽度小到大；组内排序；搜索时仍先按相关度 | 第一版 |
| 收藏 | 卡片右上角星标（悬停或键盘聚焦时出现，已收藏常显）；芯片「★ 收藏」 | 没有收藏时不显示芯片 | 存在这台浏览器，不跟户型走 | 第一版 |
| 最近用过 | 芯片「最近」 | 没有时不显示 | 最近放进户型的 12 款，去重 | 第一版 |
| 同款配色合并 | 卡片底部色点，最多 5 个 + 「+14」 | 合并 | 点色点换这张卡的配色，点卡片放当前配色 | 第一版 |
| 比较 | 选 2–3 件后弹对话框 | 无 | 目录栏太窄，不在栏里比 | 以后 |
| 隐藏店 / 分类 / 单件 | 卡片右键「不看这件 / 这家店」；「筛选」底部「已隐藏 N · 管理」 | 不隐藏 | 直接搜到名字时仍提示「有 2 件被隐藏」 | 以后 |
| 家具包启停 | 设置 ⚙ → 目录扩展包，每个包一个开关 | 启用 | 停用 = 不出现在目录，但**已经摆好的照常显示和计价** | 有第一个官方包时 |

### 2.4 搜索

第一版只改三处：

1. 店名、品牌进搜索范围，排在名字之后、同义词之前。
2. 加店名别名：`cb2`、`crate`、`pb` / `pottery barn`、`westelm`、`宜家`、`好市多`、`塔吉特`。
3. 补同义词：餐边柜 / sideboard / buffet / credenza，酒柜 / bar cabinet，玄关桌 / console，上下铺 / bunk，脚凳 / ottoman，转角 / sectional，懒人椅 / recliner。

现有规则要守住：每个同义词都要有命中，且命中数不超过目录的三分之一。以后再考虑 `72"`、`<$500` 这类写法。

### 2.5 线框图（目录栏 328 px）

缺省：

```text
┌──────────────────────────────────────┐
│ 家具目录                      收起 ◂ │
│ [ 搜家具、品牌，如 沙发 / ikea ] [筛选▾]│
│ (全部)(卧室)(客厅)(餐厅)(书房)(儿童) │
│ (收纳)(灯具)(地毯与装饰)             │
│ (★ 收藏 6)(最近 12)                  │ ← 有内容才出现
├──────────────────────────────────────┤
│ 沙发 / 单椅 · 18                   ▾ │
│ ┌───────────────┐ ┌───────────────┐  │
│ │   [缩略图]  ☆ │ │   [缩略图]  ★ │  │
│ │ Nomad Sofa    │ │ Hamilton 贵妃 │  │
│ │ Burrow        │ │ Castlery      │  │
│ │ 216×89 $1,364 │ │ 278×171 $2,999│  │
│ │ ● ● ○         │ │ ● ● ●         │  │ ← 同款配色
│ └───────────────┘ └───────────────┘  │
│ 茶几 / 边几 · 11                   ▸ │
└──────────────────────────────────────┘
```

「筛选」展开：

```text
┌──────────────────────────────────────┐
│ [ west elm            ] [筛选 · 3 ▴] │
│ ┌──────────────────────────────────┐ │
│ │ 排序 [ 价格从低到高          ▾ ] │ │
│ │ 价位 (<100)(100–300)[300–800]    │ │
│ │      (800–2k)(2k+)(未标价)       │ │
│ │ 店   [✓]IKEA 156  [ ]Target 9    │ │
│ │      [✓]West Elm 9 [ ]Costco 5   │ │
│ │      更多 14 家 ▾                │ │
│ │ 放得下 宽≤[200] 深≤[ ] cm        │ │
│ │      [ ]可以转 90° [不比选中的大]│ │
│ │ 12 件               [全部清除]   │ │
│ └──────────────────────────────────┘ │
│ 300–800 ×   IKEA、West Elm ×  宽≤200 ×│ ← 收起后也留着
├──────────────────────────────────────┤
```

比较（以后，独立对话框，不占目录栏）：

```text
┌─ 比较 3 件 ─────────────────────────────────────┐
│              Nomad       Harmony 92  Lounge 93  │
│ [缩略图]     [    ]      [    ]      [    ]     │
│ 宽 × 深 cm   216 × 89    234 × 104   236 × 117  │
│ 座高         43          51          未核实     │
│ 价格         $1,364      未标价      $2,349     │
│ 放在选中处   放得下      深多 4 cm   深多 17 cm │
│              [放进去]    [放进去]    [放进去]   │
└─────────────────────────────────────────────────┘
```

图中的件数和「放不放得下」是示意。

### 2.6 新字段（都可选，旧数据不变）

| 字段 | 类型 | 用途 | 旧条目怎么办 |
|---|---|---|---|
| `brand` | 文本，≤ 40 字 | 卡片第二行、搜索 | 不回填；没有就用域名对照表推（ikea.com → IKEA） |
| `store` | 文本，≤ 40 字 | 店筛选；只在与品牌不同时写（Loloi 在 Amazon 买） | 同上，再没有 = 「通用」 |
| `priceAt` | `YYYY-MM` | 卡片提示「2026-12 查的价」 | 没有就不显示 |
| `styles` | 文本数组，≤ 3 个，限定词表 | 风格筛选（以后） | 没有 = 不参与 |

- 都加进 `schema.ts` 的 `KNOWN_FIELDS`，格式不对只警告、不拒收整条。旧版本读到新字段会当「未知字段」保留，不会报错。
- 同款配色合并不加字段：模型、宽深高、价格都相同就合并，合并后 328 → 239 张卡。推导错的个例再考虑加显式字段。
- 收藏、最近用过、隐藏是浏览器偏好，各用一个小键（如 `md_cat_fav_v1`）走 `STORE`，要进开机预热名单和完整备份。收藏的条目不在了（包被移除）就跳过，不删记录。
- 包启停：`PackMeta` 加可选 `off?: true`。停用的包**仍要载入模型和条目**，只是不进列表；否则已摆的家具会变成「找不到商品」。

### 2.7 性能

实测：本机，`dist/app.html`，窗口 1700 × 900，无头 Chrome，每项 7 次取中位数。1,000 条和 2,000 条是复制现有条目凑的。

| 条目数 | 缺省折叠：重建 + 排版 | 全部展开：重建 + 排版 | 搜 “sofa” |
|---|---|---|---|
| 328 | 1.6 + 0.3 ms | 2.0 + 5.7 ms | 0.4 ms |
| 500 | 2.3 + 0.2 ms | 2.8 + 8.2 ms | 0.6 ms |
| 1,000 | 4.4 + 0.2 ms | 4.8 + 17.3 ms | 0.8 ms |
| 2,000 | 8.5 + 0.3 ms | 12.2 + 35.0 ms | 1.8 ms |

缩略图另测（本机显卡，47 个不同模型的首次渲染）：中位 7.7 ms，九成在 85 ms 以内，最慢 319 ms；每张约 46 KB。

结论：

- **1,000 条以内不做虚拟滚动**。它会牵动拖放、键盘、黄金截图和跳转定位，收益却只有十几毫秒。到 2,000 条，或在低端机上量到一次输入超过 50 ms 再做。这修正了 research/08 §3.3「1000+ 就要虚拟滚动」的判断。
- 第一版：折叠的分组不生成卡片，展开时才生成；星标、色点只改那一张卡，不重建整个列表。
- 第一版：滚动回调里现在每次都用 `catalogAll().find()` 线性查找，改成按 id 查表。
- 缩略图：继续「滚到才画」+ 队列。缓存上限 300 张，目录超过 300 组后来回滚动会重画；届时把缩略图存进 IndexedDB（键带模型版本），不要只放大内存上限（300 张已约 14 MB）。
- 色点直接用 `color` 画，不为每个配色渲染缩略图；点了才渲染那一张。
- 验收：`npm run slo` 的「目录 1000 条重建」保留，另加「1,000 条全展开时连续输入」一项。

### 2.8 包体

| 内容 | 估算 |
|---|---|
| 第一版界面和逻辑 | 15–25 KB（按本仓库同类功能的量级估，未实测） |
| 域名 → 品牌对照表、店名别名、同义词 | 约 3 KB |
| 新条目的 `brand` + `priceAt` | 每条约 40 B，70 条约 3 KB |
| 40 件家具 | 约 115 KB（§1.8） |
| **合计** | **约 136–146 KB，剩余预算约 197 KB** |

再往后每 100 条（按 60 个新模型算）约 190 KB。这 40 件之后，新增的大批条目应放进**官方目录包**，不再进核心文件；research/08 定的核心上限是 500 条。

### 2.9 第一版与以后

**第一版（7 项）**

1. 品牌 / 店：字段、域名对照、卡片显示、搜索、筛选
2. 价位筛选（含「未标价」）
3. 排序：价格、宽度
4. 尺寸筛选加「可以转 90°」；生效条件显示成可点掉的标签
5. 同款配色合并成一张卡
6. 收藏和最近用过
7. 芯片改成只看这个房间，分组标题带件数

**以后**，按触发条件做：颜色筛选（第一版用过之后仍有人要）、隐藏（目录超过 500 条）、包启停（出第一个官方包）、比较、分类内再分、风格、缩略图落盘、虚拟滚动（2,000 条）。

**不做**：联网查价、评价星级（会过期）、商品照片（版权和体积）、按用户推荐。

**会改变现有习惯的**

| 改动 | 现在 | 以后 | 怎么缓和 |
|---|---|---|---|
| 房间芯片 | 跳到那一段，其余还在 | 只看这个房间 | 选中态明显；再点一次或点「全部」恢复 |
| 同款配色 | 每个配色一张卡 | 一张卡带色点 | 搜颜色名（如「沙色」）时直接显示那个配色 |
| 卡片多一行 | 名字、尺寸、价格 | 加品牌 | 没有品牌的卡不留空行 |

这三项都会动目录的黄金截图和一部分测试（`bench` 与 E2E 里有 27 行引用芯片或筛选），要与功能同一个提交更新。

### 2.10 需要用户决定

1. **写促销价还是原价**。建议写原价、note 里注明促销价和日期：促销几周就过期，预算偏高比偏低安全。
2. **40 件放哪**。建议都进核心文件（共约 400 条，在 500 条上限内），之后的走官方包。
3. **同款配色合并**。建议做，这是让目录变短最有效的一项；但早先明确要求过「每个配色都能挑」，合并后仍能挑，只是多点一下。
4. **房间芯片从跳转改成筛选**。建议改。
5. **价格未核实的 4 件**（#13、#22、#24、#40）：先入库不写价，还是等查到再入。建议先入。

## 3. 没做到的

- 16 件尺寸、16 件价格只有搜索摘要；入库前要打开原页复核。
- #12 的座高没查到，动工前必须补；其余缺的构造尺寸已在各条写「未核实」。
- 5 件没有找到流行依据（#4、#22、#29、#33、#34），是按品类缺口选的。
- 没查加拿大价格（`priceCA` / `caNA`），入库流程要求补。
- 没逐件看商品图，也没采集完整配色。
- 性能只在一台开发机上测过，没有低端机数据。
