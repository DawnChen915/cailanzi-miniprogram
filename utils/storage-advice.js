const SOURCE = Object.freeze({
  id: 'usda-foodkeeper-data',
  organization: 'USDA FSIS FoodKeeper',
  title: 'FoodKeeper Data',
  url: 'https://catalog.data.gov/dataset/fsis-foodkeeper-data',
  reviewedAt: '2026-08-30',
  note: '建议时间仅作家庭储存参考；预包装食品以包装标注为准。',
})

const COLD_STORAGE_SOURCE = Object.freeze({
  id: 'foodsafety-cold-storage-chart',
  organization: 'FoodSafety.gov',
  title: 'Cold Food Storage Chart',
  url: 'https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts',
  reviewedAt: '2026-08-30',
  sourceReviewedAt: '2023-09-19',
  note: '冷冻时长主要反映品质；持续保持≤-18℃时需同时遵循包装与实际状态。',
})

const PRODUCE_STORAGE_SOURCE = Object.freeze({
  id: 'usu-produce-storage-tips',
  organization: 'Utah State University Extension',
  title: 'Produce Storage Tips',
  url: 'https://extension.usu.edu/fscreate/files/2017-18-staff/FarmersMarketCookbook_2018.pdf',
  reviewedAt: '2026-09-23',
  sourceReviewedAt: '2018',
  note: '品质期限参考；成熟度、温度和采后处理会影响实际保存时间。',
})

const USU_HOME_STORAGE_SOURCE = Object.freeze({
  id: 'usu-food-storage-in-home',
  organization: 'Utah State University Extension',
  title: 'Food Storage in Home',
  url: 'https://extension.usu.edu/preserve-the-harvest/research/food-storage-in-home',
  reviewedAt: '2026-09-23',
  note: '表列条件可能不同于普通家庭储藏；推荐时长按适用温度和食材类别使用。',
})

const PENN_STATE_STORAGE_SOURCE = Object.freeze({
  id: 'penn-state-farmers-market-storage',
  organization: 'Penn State Extension',
  title: 'Farmers Market Storage Postcard',
  url: 'https://extension.psu.edu/farmers-market-storage-postcard',
  reviewedAt: '2026-09-23',
  sourceReviewedAt: '2018',
  note: '室温期限仅作品质参考；成熟后可转冷藏并检查实际状态。',
})

const METHOD_LABELS = Object.freeze({ room: '常温', fridge: '冷藏', freezer: '冷冻' })
const SHELF_LIFE_LIMITS = Object.freeze({ day: 3650, month: 120, year: 10 })

const dayRange = (minDays, maxDays, temperature, tip) => ({ minDays, maxDays, temperature, tip })

// 首期只收录能对应到权威来源条件的常见易腐食材；未命中的食材不生成具体天数。
const storageAdviceCatalog = [
  { id: 'scallion', names: ['小葱', '葱', '香葱', '大葱'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 7, '≤4℃', '擦干表面水分后包裹冷藏。') } },
  { id: 'ginger', names: ['生姜', '姜', '姜块'], defaultMethod: 'fridge', methods: { room: dayRange(2, 5, '阴凉干燥处', '保持干燥，避免密封积水。'), fridge: dayRange(14, 21, '≤4℃', '保持完整和干燥，密封冷藏。'), freezer: dayRange(180, 180, '≤-18℃', '切块密封冷冻，按需取用。') } },
  { id: 'garlic', names: ['大蒜', '蒜', '蒜头'], defaultMethod: 'room', methods: { room: dayRange(30, 30, '阴凉干燥处', '整头通风避光保存。'), fridge: dayRange(3, 14, '≤4℃', '单瓣密封冷藏并保持干燥。') } },
  { id: 'egg', names: ['鸡蛋', '鲜鸡蛋'], defaultMethod: 'fridge', methods: { fridge: dayRange(21, 35, '≤4℃', '连壳冷藏，避免放在温度波动较大的门架。') }, source: COLD_STORAGE_SOURCE },
  { id: 'tofu', names: ['豆腐', '嫩豆腐', '老豆腐'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 7, '≤4℃', '开封后密封冷藏，并优先按包装标注食用。'), freezer: dayRange(150, 150, '≤-18℃', '冷冻会改变口感，更适合炖煮。') } },
  { id: 'bok-choy', names: ['小青菜', '青菜', '上海青', '油菜'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 7, '≤4℃', '不清洗或充分沥干后，用透气袋冷藏。') } },
  { id: 'lettuce', names: ['生菜', '莴苣叶', '叶生菜'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 7, '≤4℃', '保持干燥，用厨房纸包裹后冷藏。') } },
  { id: 'tomato', names: ['西红柿', '番茄'], defaultMethod: 'room', methods: { room: dayRange(null, null, '成熟前常温', '常温放至成熟，不按固定天数判断；成熟后尽快食用。'), fridge: dayRange(7, 7, '≤4℃', '成熟后可冷藏约7天，冷藏可能影响风味。') } },
  { id: 'pepper', names: ['青椒', '红辣椒', '彩椒', '甜椒', '青红椒'], defaultMethod: 'fridge', methods: { fridge: dayRange(4, 14, '≤4℃', '保持完整和干燥后冷藏。'), freezer: dayRange(180, 240, '≤-18℃', '切块冷冻，解冻后口感会变软。') } },
  { id: 'cucumber', names: ['黄瓜', '青瓜'], defaultMethod: 'fridge', methods: { fridge: dayRange(4, 6, '≤4℃', '擦干后包裹冷藏，避免冻伤。') } },
  { id: 'potato', names: ['土豆', '马铃薯'], defaultMethod: 'room', methods: { room: dayRange(30, 60, '阴凉避光处', '整颗避光、通风保存；发芽或明显变绿时不要食用。') } },
  { id: 'carrot', names: ['胡萝卜'], defaultMethod: 'fridge', methods: { fridge: dayRange(14, 21, '≤4℃', '去除缨叶、保持干燥后冷藏。'), freezer: dayRange(300, 360, '≤-18℃', '焯水后分装冷冻。') } },
  { id: 'onion', names: ['洋葱', '黄洋葱', '红洋葱'], defaultMethod: 'room', methods: { room: dayRange(30, 30, '阴凉干燥处', '仅适用于整颗洋葱，通风避光保存；切开后密封冷藏并尽快食用。') } },
  { id: 'mushroom', names: ['香菇', '蘑菇', '鲜香菇'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 7, '≤4℃', '不要浸水，用纸袋或透气包装冷藏。') } },
  { id: 'pork', names: ['猪肉', '五花肉', '排骨', '瘦肉'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 5, '≤4℃', '密封放在冰箱下层，防止汁液污染其他食材。'), freezer: dayRange(120, 360, '≤-18℃', '按单次用量密封分装，避免反复冻融。') }, source: COLD_STORAGE_SOURCE },
  { id: 'ground-meat', names: ['猪肉末', '肉馅', '肉末', '牛肉末'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 2, '≤4℃', '绞肉更易变质，应密封冷藏并尽快烹调。'), freezer: dayRange(90, 120, '≤-18℃', '薄片分装冷冻，避免反复冻融。') }, source: COLD_STORAGE_SOURCE },
  { id: 'chicken', names: ['鸡腿肉', '鸡胸肉', '鸡翅', '鸡肉'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 2, '≤4℃', '密封放在冰箱下层，防止交叉污染。'), freezer: dayRange(270, 270, '≤-18℃', '本档案按鸡肉分割件记录；按单次用量密封分装。') }, source: COLD_STORAGE_SOURCE },
  { id: 'beef', names: ['牛肉', '牛腩'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 5, '≤4℃', '密封放在冰箱下层，避免汁液外漏。'), freezer: dayRange(120, 360, '≤-18℃', '按部位和单次用量密封分装。') }, source: COLD_STORAGE_SOURCE },
  { id: 'fish', names: ['鱼', '鱼片', '鲈鱼', '鳜鱼', '带鱼'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 3, '≤4℃', '处理后密封冷藏，尽快烹调。'), freezer: dayRange(60, 240, '≤-18℃', '鱼种不同会影响品质期限；吸干表面水分后密封冷冻。') }, source: COLD_STORAGE_SOURCE },
  { id: 'shrimp', names: ['虾', '鲜虾'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 5, '≤4℃', '密封冷藏并尽快烹调。'), freezer: dayRange(180, 540, '≤-18℃', '清理后密封冷冻，避免反复冻融。') }, source: COLD_STORAGE_SOURCE },
  // 第二阶段新增：全面覆盖常见生鲜、主食与干货
  { id: 'cabbage', names: ['包菜', '白菜', '圆白菜', '卷心菜', '大白菜'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '用保鲜膜包裹根部密封冷藏。') } },
  { id: 'chinese-leafy', names: ['空心菜', '韭菜'], defaultMethod: 'fridge', methods: { fridge: dayRange(2, 4, '≤4℃', '擦干水汽，用厨房纸包裹后立放冷藏。') } },
  { id: 'cauliflower', names: ['花菜', '菜花', '西兰花'], defaultMethod: 'fridge', methods: { fridge: dayRange(5, 7, '≤4℃', '保持干燥，透气袋冷藏。') } },
  { id: 'eggplant', names: ['茄子', '圆茄子', '长茄子'], defaultMethod: 'fridge', methods: { fridge: dayRange(4, 7, '≤4℃', '避免受潮与压碰，包裹冷藏。') } },
  { id: 'celery', names: ['芹菜', '西芹'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '去除老叶，用铝箔纸或保鲜袋密封冷藏。') } },
  { id: 'zucchini', names: ['西葫芦'], defaultMethod: 'fridge', methods: { fridge: dayRange(4, 5, '≤4℃', '保持表皮干燥，袋装冷藏。') } },
  { id: 'bitter-melon', names: ['苦瓜'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 5, '≤4℃', '纸袋包装冷藏，避免低温冻伤。') } },
  { id: 'winter-melon', names: ['冬瓜'], defaultMethod: 'room', methods: { room: dayRange(null, null, '阴凉通风处', '仅整瓜可阴凉存放；切开后必须去籽去瓤密封冷藏。'), fridge: dayRange(3, 5, '≤4℃', '切块去瓤后保鲜膜贴合冷藏。') } },
  { id: 'lotus-root', names: ['莲藕', '藕'], defaultMethod: 'fridge', methods: { fridge: dayRange(5, 7, '≤4℃', '未切开带泥常温或冷藏；切开后浸清水冷藏防氧化。') } },
  { id: 'yam', names: ['山药', '铁棍山药'], defaultMethod: 'room', methods: { room: dayRange(30, 60, '阴凉干燥避光', '整根常温通风避光；切开截面需包裹冷藏。'), fridge: dayRange(7, 14, '≤4℃', '去皮切块可浸柠檬水或焯水后分装冷冻。') } },
  { id: 'garlic-sprout', names: ['蒜苗', '蒜苔'], defaultMethod: 'fridge', methods: { fridge: dayRange(5, 7, '≤4℃', '去除枯叶，直立冷藏保鲜。') } },
  { id: 'corn', names: ['玉米', '鲜玉米'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 2, '≤4℃', '鲜玉米糖分流失快，建议尽快烹煮；熟玉米冷藏3~4天。'), freezer: dayRange(240, 360, '≤-18℃', '焯水沥干后分装冷冻。') } },
  { id: 'duck', names: ['鸭肉', '鸭腿', '鸭翅'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 2, '≤4℃', '生禽肉密封放冰箱底层，防止汁液交叉污染。'), freezer: dayRange(180, 270, '≤-18℃', '按单次用量密封冷冻。') }, source: COLD_STORAGE_SOURCE },
  { id: 'clam', names: ['蛤蜊', '花蛤', '文蛤'], defaultMethod: 'fridge', methods: { fridge: dayRange(1, 2, '≤4℃', '活体贝类透气冷藏并尽快食用，烹饪前挑出开口死贝。') }, source: COLD_STORAGE_SOURCE },
  { id: 'rice', names: ['大米', '生米'], defaultMethod: 'room', methods: { room: dayRange(180, 360, '干燥阴凉避光', '生米密封防潮防虫；煮熟后的米饭冷藏仅限3~4天。') } },
  { id: 'cooked-rice', names: ['米饭', '熟米饭'], defaultMethod: 'fridge', methods: { fridge: dayRange(3, 4, '≤4℃', '密封冷藏尽快食用，食用前彻底热透。') } },
  { id: 'fresh-noodles', names: ['面条', '鲜面条', '生面条'], defaultMethod: 'fridge', methods: { fridge: dayRange(2, 3, '≤4℃', '生鲜湿面条密封冷藏；干挂面常温干燥保存。'), freezer: dayRange(60, 90, '≤-18℃', '分团冷冻，下锅无需解冻。') } },
  { id: 'dumpling-wrapper', names: ['饺子皮', '馄饨皮'], defaultMethod: 'fridge', methods: { fridge: dayRange(2, 3, '≤4℃', '密封冷藏防干裂；建议2~3天内包制或冷冻保存。'), freezer: dayRange(30, 60, '≤-18℃', '撒粉防粘后密封冷冻。') } },
  { id: 'wood-ear', names: ['木耳', '黑木耳'], defaultMethod: 'room', methods: { room: dayRange(null, null, '干燥避光处', '干木耳常温密封防潮。泡发不可久置常温（超4小时勿食），谨防米酵菌酸中毒！'), fridge: dayRange(1, 2, '≤4℃', '泡发后如未烹饪需冷藏且不超过24小时。') } },
  { id: 'peanut', names: ['花生米', '生花生米'], defaultMethod: 'room', methods: { room: dayRange(60, 120, '干燥阴凉通风', '整粒密封防潮，防止黄曲霉素产生；发霉严禁食用。') } },
  { id: 'seaweed', names: ['紫菜'], defaultMethod: 'room', methods: { room: dayRange(null, null, '干燥密封避光', '干紫菜对湿度敏感，开封后务必严密密封或冷藏防潮，以包装标注为准。') } },
  { id: 'century-egg', names: ['皮蛋', '松花蛋'], defaultMethod: 'room', methods: { room: dayRange(null, null, '常温避光通风', '皮蛋忌放冰箱冷藏防脱水改变胶质状态；开壳后尽快食用，保质期以包装为准。') } },
  { id: 'beverage', names: ['可乐', '啤酒'], defaultMethod: 'room', methods: { room: dayRange(null, null, '常温阴凉或冷藏', '预包装饮品严格以罐体/瓶身保质期为准；开封后加盖冷藏并在24小时内饮毕。') } },
  { id: 'apple', names: ['苹果'], defaultMethod: 'fridge', methods: { fridge: dayRange(30, 60, '≤4℃', '冷藏可延长品质保持时间；与易受乙烯影响的叶菜分开放置。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'apricot', names: ['杏', '杏子'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '放至成熟后冷藏，避免挤压并及时检查软烂。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'peach', names: ['桃', '桃子', '水蜜桃'], defaultMethod: 'fridge', methods: { fridge: dayRange(14, 21, '≤4℃', '未熟时可先常温催熟，成熟后冷藏。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'pear', names: ['梨', '雪梨', '香梨'], defaultMethod: 'fridge', methods: { fridge: dayRange(21, 28, '≤4℃', '未熟时可先常温催熟，成熟后冷藏。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'melon', names: ['哈密瓜', '甜瓜', '香瓜', '西瓜'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '成熟后冷藏；切开后密封冷藏并尽快食用。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'cherry', names: ['樱桃', '车厘子'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '冷藏保存，食用前再清洗，并及时检查霉烂。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'raspberry', names: ['树莓', '覆盆子'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 7, '≤4℃', '不清洗后存放，透气冷藏并尽快食用。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'strawberry', names: ['草莓'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 7, '≤4℃', '不清洗后存放，透气冷藏并尽快食用。') }, source: PRODUCE_STORAGE_SOURCE },
  { id: 'berry', names: ['蓝莓', '黑莓'], defaultMethod: 'fridge', methods: { fridge: dayRange(7, 14, '≤4℃', '透气冷藏，食用前再清洗并及时检查软烂。') }, source: USU_HOME_STORAGE_SOURCE },
  { id: 'banana', names: ['香蕉'], defaultMethod: 'room', methods: { room: dayRange(7, 7, '18～21℃阴凉处', '通风常温放至成熟；冷藏会使果皮变黑，果肉状态仍需检查。') }, source: USU_HOME_STORAGE_SOURCE },
  { id: 'citrus', names: ['橙子', '橘子', '柑', '柚子'], defaultMethod: 'room', methods: { room: dayRange(7, 10, '约21℃阴凉处', '室温放置后可转冷藏；避免受潮并检查霉斑。') }, source: PENN_STATE_STORAGE_SOURCE },
  { id: 'mango', names: ['芒果'], defaultMethod: 'room', methods: { room: dayRange(3, 5, '约21℃阴凉处', '常温放至成熟；成熟后转冷藏。') }, source: PENN_STATE_STORAGE_SOURCE },
].map((item) => Object.freeze({ ...item, source: item.source || SOURCE }))

function normalizeIngredientName(value) {
  return String(value || '').trim().replace(/[\s·•()（）]/g, '').toLowerCase()
}

const adviceByName = storageAdviceCatalog.reduce((result, item) => {
  item.names.forEach((name) => { result[normalizeIngredientName(name)] = item })
  return result
}, {})

function storageAdviceFor(name) {
  const key = normalizeIngredientName(name)
  return adviceByName[key] || null
}

function todayText(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 10)
}

function addDays(dateText, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText || ''))) return ''
  const date = new Date(`${dateText}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  date.setDate(date.getDate() + Number(days || 0))
  return todayText(date)
}

function safeDate(value) {
  const text = String(value || '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? text : ''
}

// Calculates a packaging expiry date with calendar-aware month/year clamping.
function calculateShelfLifeExpiryDate(productionDate, value, unit) {
  const normalizedDate = safeDate(productionDate)
  const amount = Number(value)
  if (!normalizedDate || !Number.isInteger(amount) || amount < 1 || amount > (SHELF_LIFE_LIMITS[unit] || 0)) return ''
  const [year, month, day] = normalizedDate.split('-').map(Number)
  if (unit === 'day') return addDays(normalizedDate, amount)
  const months = unit === 'year' ? amount * 12 : amount
  const targetMonthIndex = month - 1 + months
  const targetYear = year + Math.floor(targetMonthIndex / 12)
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12
  const lastDay = new Date(targetYear, targetMonth + 1, 0, 12).getDate()
  return todayText(new Date(targetYear, targetMonth, Math.min(day, lastDay), 12))
}

function explicitExpiryDate(item) {
  return safeDate(item && item.labelExpiryDate) || safeDate(item && item.expireDate)
}

function buildStorageFields(name, options = {}) {
  const advice = storageAdviceFor(name)
  const stockedAt = options.stockedAt || todayText()
  const requestedMethod = ['room', 'fridge', 'freezer'].includes(options.storageMethod) ? options.storageMethod : ''
  const storageMethod = requestedMethod || advice && advice.defaultMethod || 'fridge'
  const method = advice && advice.methods[storageMethod]
  return {
    stockedAt,
    storageMethod,
    storageAdviceId: advice ? advice.id : '',
    recommendedUseBy: method && Number.isFinite(method.minDays) ? addDays(stockedAt, method.minDays) : '',
    labelExpiryDate: options.labelExpiryDate || '',
  }
}

function effectiveUseByDate(item) {
  return safeDate(item && item.labelExpiryDate)
    || safeDate(item && item.expireDate)
    || safeDate(item && item.recommendedUseBy)
}

function storageAdviceView(item) {
  const advice = storageAdviceFor(item && item.name)
  const methodId = item && item.storageMethod || advice && advice.defaultMethod || 'fridge'
  const method = advice && advice.methods[methodId]
  const source = advice && advice.source
  const range = method && Number.isFinite(method.minDays) ? (method.minDays === method.maxDays ? `${method.minDays}天` : `${method.minDays}～${method.maxDays}天`) : ''
  return {
    advice,
    hasMethodAdvice: Boolean(method),
    methodId,
    methodLabel: METHOD_LABELS[methodId] || '冷藏',
    temperature: method && method.temperature || '',
    range,
    tip: method && method.tip || '请按食材包装或实际状态选择合适的存放方式。',
    sourceText: source ? `${source.organization} · 复核于 ${source.reviewedAt}` : '',
    sourceUrl: source ? source.url : '',
  }
}

module.exports = {
  METHOD_LABELS,
  SHELF_LIFE_LIMITS,
  COLD_STORAGE_SOURCE,
  SOURCE,
  addDays,
  buildStorageFields,
  calculateShelfLifeExpiryDate,
  effectiveUseByDate,
  explicitExpiryDate,
  safeDate,
  storageAdviceCatalog,
  storageAdviceFor,
  storageAdviceView,
  todayText,
}
