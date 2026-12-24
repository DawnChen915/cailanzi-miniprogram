# 菜篮子轻维护后续路线图

## 第一阶段边界

当前版本的食材管理记录“批次数量 + 存放方式 + 入库日期 + 可选保质期”。同种食材按入库日期分批，数量用于库存展示与人工维护；低库存阈值和做菜扣减仍只保留历史字段兼容，菜谱匹配继续只判断食材是否存在。历史 `seasoning` 记录继续留在云端，但客户端列表、统计、提醒、快捷入库和菜谱匹配均不展示或使用。

早期版本先覆盖20类核心食材，之后补齐常见生鲜、主食、干货和水果；当前共有55类离线存放档案。建议日期按范围下限生成，只在应用内温和提示尽快食用；订阅消息、临期/过期判定和一键清空仅使用明确保质期，任何建议都不是安全保证。

## 来源与复核规则

- USDA FSIS FoodKeeper 开放数据：[Data.gov 数据集](https://catalog.data.gov/dataset/fsis-foodkeeper-data)。用于可对应食材的常温、冷藏和冷冻时长。
- 美国政府冷藏指南：[FoodSafety.gov Cold Food Storage Chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts)。用于肉、禽、水产等低温条件交叉核对。
- 中国官方原则：[国家卫健委家庭食品安全提示](https://www.nhc.gov.cn/sps/c100087/202204/835f7abc9a7b40fe97c0a7264c9631e8.shtml)、[《中华人民共和国食品安全法》](https://www.nhc.gov.cn/fzs/c100048/201808/31b2202291464a5fb9e1f64bebc4d877.shtml)及[GB 7718-2025问答](https://www.nhc.gov.cn/sps/c100087/202509/bc824a504ec34c27883da73f14c20d44.shtml)。用于“按包装标示的贮存条件保存、包装日期优先”和“建议食用期不等同于安全保证”等本地化表述，不用于推导散装生鲜的具体天数。
- 每条档案必须记录来源机构、链接、原始食材映射、温度条件和复核日期。无法可靠对应的食材只给存放位置，不生成天数。
- 食材名称只做离线档案的精确别名匹配；不能因“蒜苗”包含“蒜”或“鱼豆腐”包含“鱼”而套用期限。
- 原有档案的复核日期为2026-08-30；本次新增水果档案于2026-09-23复核。建议每12个月复核一次，或在上游数据更新时提前复核。
- 本次复核时，Data.gov 标注 FoodKeeper 数据集最近更新为 2025-01-22；FoodSafety.gov 冷藏表标注最近复核为 2023-09-19。肉、蛋、水产档案直接记录冷藏表为来源，其他可映射食材记录 FoodKeeper 数据集为来源。

## 当前离线档案与常见水果补充

当前共有55个离线存放档案。客户端与 `kitchen` 云函数必须保持档案 ID、默认方式和建议日期一致。下表是最初50道菜谱里的食材映射；新增的常见水果档案见后表。

菜谱扩充到100道后，还有21种非调味食材没有档案，暂不生成建议日期：白萝卜、金针菇、虾皮、丝瓜、菠菜、香菜、黄豆芽、榨菜、鲫鱼、羊肉、海带、油麦菜、粉丝、松子仁、菜心、豆腐干、杏鲍菇、豆角、娃娃菜、绿豆芽、荷兰豆。

| 食材 | 落地档案 ID | 默认方式与期限规则 | 来源与安全说明 | 状态 |
| --- | --- | --- | --- | --- |
| 白菜、包菜 | `cabbage` | 冷藏 7～14天 | FoodKeeper cabbage 类目 | 已落地 |
| 大米、米饭 | `rice` / `cooked-rice` | 生米常温防虫180～360天；米饭冷藏3～4天 | 生熟拆分，米饭彻底热透 | 已落地 |
| 冬瓜 | `winter-melon` | 整瓜常温不编天数；切开去瓤冷藏 3～5天 | FoodKeeper squash 类目 | 已落地 |
| 蛤蜊 | `clam` | 冷藏 1～2天 | FoodSafety.gov shellfish；活体透气冷藏 | 已落地 |
| 花菜 | `cauliflower` | 冷藏 5～7天 | FoodKeeper cauliflower 类目 | 已落地 |
| 花生米 | `peanut` | 常温 60～120天 | 整粒密封防潮防黄曲霉素，发霉禁食 | 已落地 |
| 馄饨皮、饺子皮 | `dumpling-wrapper` | 冷藏 2～3天，冷冻 30～60天 | 生面皮防粘冷冻或短冷藏 | 已落地 |
| 茄子 | `eggplant` | 冷藏 4～7天 | FoodKeeper eggplant 类目 | 已落地 |
| 韭菜、空心菜 | `chinese-leafy` | 冷藏 2～4天 | 纸包立放冷藏 | 已落地 |
| 可乐、啤酒 | `beverage` | 常温/冷藏不推导通用天数 | 预包装标签优先；开封加盖冷藏24小时内 | 已落地 |
| 苦瓜 | `bitter-melon` | 冷藏 3～5天 | 纸袋冷藏防冻伤 | 已落地 |
| 莲藕 | `lotus-root` | 冷藏 5～7天 | 切开浸水冷藏防氧化 | 已落地 |
| 面条 | `fresh-noodles` | 鲜面冷藏 2～3天，冷冻 60～90天 | 生湿面分团冷冻；干面按包装常温 | 已落地 |
| 木耳 | `wood-ear` | 干木耳常温防潮；冷藏仅限泡发后1～2天 | **高优先级食品安全**：常温泡发禁超4小时，严防米酵菌酸 | 已落地 |
| 皮蛋 | `century-egg` | 常温避光通风，不生成固定天数 | 包装标签优先；忌放冰箱以防变质 | 已落地 |
| 芹菜 | `celery` | 冷藏 7～14天 | FoodKeeper celery 类目 | 已落地 |
| 山药 | `yam` | 常温整根 30～60天；切块冷藏 7～14天 | FoodKeeper yam 候选；切开冷冻防氧化 | 已落地 |
| 瘦肉 | `pork` | 归入猪肉冷藏 3～5天，冷冻 120～360天 | 部位名称归一化 | 已落地 |
| 蒜苗 | `garlic-sprout` | 冷藏 5～7天 | 独立蒜苗档案，与大蒜常温区分 | 已落地 |
| 西葫芦 | `zucchini` | 冷藏 4～5天 | FoodKeeper summer squash 类目 | 已落地 |
| 鸭肉 | `duck` | 冷藏 1～2天，冷冻 180～270天 | FoodSafety.gov poultry 冷藏表 | 已落地 |
| 玉米 | `corn` | 鲜玉米冷藏 1～2天，熟/焯水冷冻 240～360天 | 鲜玉米糖分易失，尽快烹调 | 已落地 |
| 紫菜 | `seaweed` | 常温干燥避光，不生成固定天数 | 包装标签优先；干货防潮 | 已落地 |
| 大葱 | `scallion` | 冷藏 7天 | 擦干表面水分冷藏 | 已落地 |
| 红辣椒、青红椒 | `pepper` | 冷藏 4～14天，冷冻 180～240天 | 统一归入辣椒大类 | 已落地 |
| 五花肉、排骨 | `pork` | 冷藏 3～5天，冷冻 120～360天 | 按部位密封分装冷冻 | 已落地 |
| 鳜鱼、带鱼 | `fish` | 冷藏 1～3天，冷冻 60～240天 | FoodSafety.gov 鱼类冷藏冷冻标准 | 已落地 |

### 常见水果补充

本次补入水果档案时，采用 [Utah State University Extension 的家庭储存资料](https://extension.usu.edu/fscreate/files/2017-18-staff/FarmersMarketCookbook_2018.pdf)、[Food Storage in Home](https://extension.usu.edu/preserve-the-harvest/research/food-storage-in-home) 和 [Penn State Extension 的储存卡](https://extension.psu.edu/farmers-market-storage-postcard)。配置中的推荐日期取区间较短值，并只表示建议食用期；成熟度、储藏温度和实际状态会影响品质。

| 食材 | 档案 ID | 存放方式与期限 | 来源 |
| --- | --- | --- | --- |
| 苹果 | `apple` | 冷藏 30～60天 | Utah State University Extension，苹果 1～2个月 |
| 杏 | `apricot` | 冷藏 7～14天 | Utah State University Extension，杏 1～2周 |
| 桃 | `peach` | 冷藏 14～21天 | Utah State University Extension，桃 2～3周 |
| 梨 | `pear` | 冷藏 21～28天 | Utah State University Extension，梨 3～4周 |
| 哈密瓜、甜瓜、西瓜 | `melon` | 冷藏 7～14天 | Utah State University Extension，甜瓜类 1～2周 |
| 樱桃 | `cherry` | 冷藏 7～14天 | Utah State University Extension，樱桃 1～2周 |
| 树莓、覆盆子 | `raspberry` | 冷藏 7天 | Utah State University Extension，树莓 1周 |
| 草莓 | `strawberry` | 冷藏 7天 | Utah State University Extension，草莓 1周 |
| 蓝莓、黑莓 | `berry` | 冷藏 7～14天 | Utah State University Extension，鲜浆果 1～2周 |
| 香蕉 | `banana` | 阴凉常温 7天 | Utah State University Extension，60～70°F 常温 1周 |
| 橙子、橘子、柑、柚子 | `citrus` | 阴凉常温 7～10天 | Penn State Extension，柑橘室温最多约10天 |
| 芒果 | `mango` | 阴凉常温 3～5天 | Penn State Extension，芒果室温 3～5天 |

葡萄、猕猴桃、菠萝、荔枝、龙眼等未列出固定期限的水果，仍按包装标注和实际状态处理；获得可对应的储存条件与可靠来源后再添加具体天数。

## 历史调味品处理

第一阶段不物理删除数据。第二阶段先统计每个家庭的历史 `seasoning` 数量和最近更新时间，再提供：继续隐藏、导出后清理、永久删除三种管理员操作。任何批量清理都要记录操作日志，并先在测试环境验证恢复方案。

## 第二阶段验收清单

- 为所有离线档案保存来源、适用食材、储存条件和复核日期；不把相似名称或复合食品模糊套入期限。
- 验证同义词、不同形态（整颗/切开、生/熟、开封/未开封）不会误用同一时长。
- 用旧数量、旧 `expireDate`、调味品和重复食材数据完成非破坏性升级回归。
- 验证离线编辑、云端补丁合并、双家庭成员并发和食用提醒订阅消息。
- 双成员同时选菜采用 `selectedAdds/selectedDeletes` 增量合并；旧客户端的整组 `selectedIds` 继续兼容。
- 在微信开发者工具编译；部署新版 `kitchen`、`reminders` 云函数后进行真机验收。
- 观察两周“添加食材、编辑日期、完成采购、生成清单、记为做过”的使用频次，再决定是否进一步减少字段。
