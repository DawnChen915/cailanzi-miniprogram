const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')

const STORE_KEY = 'cailanzi-mini-kitchen-v2'
const DIRTY_KEY = 'cailanzi-mini-kitchen-dirty-v1'

const categories = {
  vegetable: { label: '蔬菜' },
  meat: { label: '肉类' },
  dairy: { label: '蛋奶' },
  staple: { label: '主食' },
  seasoning: { label: '调味' },
  aquatic: { label: '水产' },
  other: { label: '其他' },
}

const categoryOrder = ['vegetable', 'meat', 'dairy', 'staple', 'seasoning', 'aquatic', 'other']
const units = ['克', '千克', '斤', '毫升', '升', '个', '根', '颗', '盒', '瓶']
const locationOptions = [
  { id: 'fridge', label: '冷藏' },
  { id: 'freezer', label: '冷冻' },
  { id: 'room', label: '常温' },
]

const DEFAULT_RECIPES = [
  { id: 'tomato-egg', name: '西红柿炒鸡蛋', time: 15, theme: 'tomato', base: 2, ingredients: [['tomato', '西红柿', 'vegetable', 400, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['scallion', '小葱', 'vegetable', 10, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['西红柿切块，小葱切末，鸡蛋打散。', '热锅加入一半食用油，鸡蛋炒至凝固后盛出。', '加入剩余食用油，将西红柿炒软，可加少量清水。', '倒回鸡蛋翻匀，撒上小葱后出锅。'] },
  { id: 'pepper-pork', name: '青椒肉丝', time: 20, theme: 'pepper', base: 2, ingredients: [['pepper', '青椒', 'vegetable', 200, '克'], ['pork', '猪肉', 'meat', 250, '克'], ['garlic', '大蒜', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 15, '毫升']], steps: ['猪肉和青椒切丝，大蒜切末。', '肉丝加入少量生抽抓匀，静置 5 分钟。', '热锅将肉丝炒散，变色后先盛出。', '蒜末爆香，青椒炒至断生，再倒回肉丝和剩余生抽翻匀。'] },
  { id: 'potato-chicken', name: '土豆烧鸡', time: 40, theme: 'potato', base: 3, ingredients: [['potato', '土豆', 'vegetable', 320, '克'], ['chicken', '鸡腿肉', 'meat', 360, '克'], ['pepper', '青椒', 'vegetable', 80, '克'], ['ginger', '生姜', 'vegetable', 10, '克']], steps: ['鸡腿肉和土豆切块，青椒切片，生姜切片。', '鸡肉下锅煸至表面微黄，加入姜片炒香。', '加入土豆和没过食材一半的水，中小火焖约 25 分钟。', '汤汁收浓后加入青椒，翻炒 2 分钟出锅。'] },
  { id: 'lettuce-garlic', name: '蒜蓉生菜', time: 8, theme: 'lettuce', base: 2, ingredients: [['lettuce', '生菜', 'vegetable', 300, '克'], ['garlic', '大蒜', 'vegetable', 15, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['生菜洗净沥干，大蒜切末。', '锅中烧水，生菜焯约 20 秒后捞出。', '热锅加食用油，小火炒香蒜末。', '将蒜油淋在生菜上，拌匀即可。'] },
  { id: 'mushroom-bokchoy', name: '香菇青菜', time: 12, theme: 'mushroom', base: 2, ingredients: [['bokchoy', '小青菜', 'vegetable', 300, '克'], ['mushroom', '香菇', 'vegetable', 120, '克'], ['garlic', '大蒜', 'vegetable', 8, '克']], steps: ['小青菜洗净，香菇切片，大蒜切末。', '香菇先下锅翻炒至变软。', '加入小青菜和蒜末，大火快速翻炒。', '青菜断生后按口味调味并出锅。'] },
  { id: 'cucumber-egg', name: '黄瓜炒鸡蛋', time: 12, theme: 'cucumber', base: 2, ingredients: [['cucumber', '黄瓜', 'vegetable', 260, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['garlic', '大蒜', 'vegetable', 6, '克']], steps: ['黄瓜切片，鸡蛋打散，大蒜切末。', '热锅加油，将鸡蛋炒熟后盛出。', '蒜末爆香，加入黄瓜片翻炒约 1 分钟。', '倒回鸡蛋翻匀，按口味调味后出锅。'] },
  // The following home-style recipes are curated and adapted from Anduin2017/HowToCook (Unlicense).
  { id: 'mapo-tofu', name: '麻婆豆腐', time: 35, theme: 'tomato', base: 2, ingredients: [['tofu', '豆腐', 'other', 400, '克'], ['pork-mince', '猪肉末', 'meat', 80, '克'], ['garlic', '大蒜', 'vegetable', 10, '克'], ['ginger', '生姜', 'vegetable', 6, '克'], ['chili-sauce', '香辣酱', 'seasoning', 15, '克'], ['soy', '生抽', 'seasoning', 10, '毫升']], steps: ['豆腐切块，大蒜和生姜切末，猪肉剁成肉末。', '热锅加油，小火炒香姜蒜和香辣酱。', '转中火下肉末炒至变色，再轻轻放入豆腐。', '沿锅边加入开水至接近没过豆腐，中火煮约 10 分钟。', '汤汁收浓后按口味调味，轻推均匀后出锅。'] },
  { id: 'kungpao-chicken', name: '宫保鸡丁', time: 30, theme: 'pepper', base: 2, ingredients: [['chicken-breast', '鸡胸肉', 'meat', 350, '克'], ['scallion', '大葱', 'vegetable', 120, '克'], ['peanut', '花生米', 'other', 100, '克'], ['dried-chili', '干辣椒', 'seasoning', 10, '克'], ['soy', '生抽', 'seasoning', 10, '毫升'], ['vinegar', '香醋', 'seasoning', 8, '毫升']], steps: ['鸡肉切丁，用生抽、料酒和淀粉抓匀腌制；大葱和干辣椒切段。', '调好由生抽、香醋、白糖和少量淀粉组成的碗汁。', '热锅加油，将鸡丁炒至表面变白。', '加入葱段和干辣椒炒香，再倒入碗汁快速翻匀。', '最后加入熟花生，收浓汤汁后出锅。'] },
  { id: 'twice-cooked-pork', name: '回锅肉', time: 40, theme: 'pepper', base: 2, ingredients: [['pork-belly', '五花肉', 'meat', 400, '克'], ['garlic-sprout', '蒜苗', 'vegetable', 120, '克'], ['pepper', '青红椒', 'vegetable', 60, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['bean-paste', '豆瓣酱', 'seasoning', 20, '毫升'], ['soy', '生抽', 'seasoning', 5, '毫升']], steps: ['五花肉冷水下锅，加入姜片煮至筷子可以插入，捞出晾凉。', '五花肉切薄片，青红椒切圈，蒜苗切段。', '热锅下肉片，煸至肥肉透明、肉片微卷。', '加入豆瓣酱、生抽、姜片和青红椒快速翻炒。', '放入蒜苗炒至断生，立即出锅。'] },
  { id: 'sweet-sour-ribs', name: '糖醋排骨', time: 45, theme: 'potato', base: 2, ingredients: [['rib', '排骨', 'meat', 500, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['sugar', '白糖', 'seasoning', 40, '克'], ['vinegar', '香醋', 'seasoning', 10, '毫升'], ['soy', '生抽', 'seasoning', 10, '毫升'], ['tomato-sauce', '番茄酱', 'seasoning', 15, '克']], steps: ['排骨和姜片冷水下锅，水开后焯 2 至 3 分钟，捞出洗净。', '排骨煎或炸至表面微黄，捞出控油。', '小火将白糖和少量热水熬至糖完全溶化。', '放入排骨，加入香醋、生抽和番茄酱翻匀，再加开水焖至入味。', '大火快速收汁，使糖醋汁均匀裹住排骨后出锅。'] },
  { id: 'hand-torn-cabbage', name: '手撕包菜', time: 20, theme: 'lettuce', base: 2, ingredients: [['cabbage', '包菜', 'vegetable', 500, '克'], ['pork-belly', '五花肉', 'meat', 120, '克'], ['garlic', '大蒜', 'vegetable', 8, '克'], ['dried-chili', '小米辣', 'seasoning', 6, '克'], ['soy', '生抽', 'seasoning', 8, '毫升'], ['vinegar', '香醋', 'seasoning', 8, '毫升']], steps: ['包菜去硬梗后手撕成片，洗净并充分沥干。', '五花肉切薄片，大蒜和辣椒切好备用。', '大火将包菜快速炒至七成熟，先盛出。', '煸香五花肉、蒜和辣椒，再倒回包菜。', '加入生抽和香醋，大火翻炒至入味后出锅。'] },
  { id: 'di-san-xian', name: '地三鲜', time: 40, theme: 'potato', base: 2, ingredients: [['eggplant', '茄子', 'vegetable', 250, '克'], ['potato', '土豆', 'vegetable', 200, '克'], ['pepper', '青椒', 'vegetable', 150, '克'], ['garlic', '大蒜', 'vegetable', 15, '克'], ['soy', '生抽', 'seasoning', 15, '毫升'], ['starch', '淀粉', 'seasoning', 10, '克']], steps: ['土豆和茄子切块，青椒撕块；生抽、白糖、淀粉和清水调成碗汁。', '土豆煎至金黄熟透后捞出。', '茄子煎至变软、边缘微焦，青椒快速过油。', '另起底油爆香葱姜蒜，倒入碗汁煮至黏稠。', '放入三种主料快速翻匀，关火后撒蒜末出锅。'] },
  { id: 'garlic-water-spinach', name: '蒜蓉空心菜', time: 15, theme: 'lettuce', base: 2, ingredients: [['water-spinach', '空心菜', 'vegetable', 400, '克'], ['garlic', '大蒜', 'vegetable', 20, '克'], ['oil', '食用油', 'seasoning', 25, '毫升'], ['soy', '生抽', 'seasoning', 10, '毫升']], steps: ['空心菜洗净，去掉老梗后切成合适长度，大蒜切末。', '热锅加油，小火将蒜末煸香。', '放入空心菜，转大火不停翻动至叶片变绿变软。', '加入生抽和少量盐，大火快速翻炒约 10 秒后出锅。'] },
  { id: 'zucchini-egg', name: '西葫芦炒鸡蛋', time: 15, theme: 'cucumber', base: 2, ingredients: [['zucchini', '西葫芦', 'vegetable', 500, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['tomato', '西红柿', 'vegetable', 100, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['西葫芦切片，西红柿切块，鸡蛋打散。', '热锅加油，将鸡蛋炒至凝固后盛出。', '锅中补少量油，西红柿炒软后加入西葫芦。', '小火焖炒至西葫芦变软，再倒回鸡蛋。', '中火翻匀，按口味调味后出锅。'] },
  { id: 'corn-rib-soup', name: '玉米排骨汤', time: 75, theme: 'potato', base: 3, ingredients: [['rib', '排骨', 'meat', 600, '克'], ['corn', '玉米', 'staple', 1, '根'], ['carrot', '胡萝卜', 'vegetable', 1, '根'], ['ginger', '生姜', 'vegetable', 12, '克'], ['scallion', '小葱', 'vegetable', 10, '克']], steps: ['排骨冷水下锅，加入姜和料酒焯水，撇去浮沫后捞出。', '玉米切段，胡萝卜切滚刀块。', '排骨和姜片略煸至表面微黄，加入足量开水。', '先放玉米，小火炖 20 分钟，再放胡萝卜继续炖约 40 分钟。', '出锅前加盐调味，撒上葱花。'] },
  { id: 'tomato-beef-brisket', name: '西红柿牛腩', time: 90, theme: 'tomato', base: 3, ingredients: [['beef-brisket', '牛腩', 'meat', 500, '克'], ['tomato', '西红柿', 'vegetable', 600, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['scallion', '小葱', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 15, '毫升']], steps: ['牛腩切块，冷水下锅焯去血沫后洗净。', '另锅加开水、葱姜和料酒，将牛腩炖至筷子可以轻松插入。', '西红柿去皮切小块，热锅加油炒出红色汤汁。', '加入炖好的牛腩和适量原汤，按口味加入生抽、盐和少量糖。', '大火煮至汤汁浓郁，撒葱花出锅。'] },
  { id: 'steamed-mandarin-fish', name: '清蒸鳜鱼', time: 30, theme: 'cucumber', base: 2, ingredients: [['mandarin-fish', '鳜鱼', 'aquatic', 500, '克'], ['scallion', '小葱', 'vegetable', 20, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['red-pepper', '红辣椒', 'vegetable', 1, '个'], ['soy', '生抽', 'seasoning', 30, '毫升'], ['oil', '食用油', 'seasoning', 20, '毫升']], steps: ['鳜鱼处理干净并打花刀，放姜片后装盘。', '葱和红辣椒切细丝，放清水中浸泡备用。', '蒸锅水开后放入鱼，大火蒸 8 至 10 分钟。', '倒掉盘中蒸出的水，去除姜片，铺上葱椒丝。', '浇上烧热的食用油，再淋生抽或蒸鱼豉油。'] },
  { id: 'mushroom-chicken', name: '香菇滑鸡', time: 45, theme: 'mushroom', base: 2, ingredients: [['chicken', '鸡腿肉', 'meat', 500, '克'], ['mushroom', '香菇', 'vegetable', 120, '克'], ['ginger', '生姜', 'vegetable', 8, '克'], ['garlic', '大蒜', 'vegetable', 8, '克'], ['scallion', '小葱', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 30, '毫升']], steps: ['香菇泡发切块并保留香菇水，鸡腿肉切块。', '鸡肉用生抽、料酒和少量盐抓匀。', '热锅将鸡肉煸至表面金黄后盛出。', '底油炒香葱姜蒜和香菇，再倒回鸡肉。', '加入香菇水，中火煮至汤汁收浓，撒葱花出锅。'] },
  { id: 'braised-winter-melon', name: '红烧冬瓜', time: 25, theme: 'cucumber', base: 2, ingredients: [['winter-melon', '冬瓜', 'vegetable', 500, '克'], ['ginger', '生姜', 'vegetable', 6, '克'], ['scallion', '小葱', 'vegetable', 8, '克'], ['soy', '生抽', 'seasoning', 15, '毫升'], ['starch', '淀粉', 'seasoning', 10, '克'], ['oil', '食用油', 'seasoning', 20, '毫升']], steps: ['冬瓜去皮切成小块，生姜切末，小葱切花。', '热锅加油，放入冬瓜煎至表面微黄。', '用余油炒香姜末和生抽，再倒回冬瓜。', '加入开水，中火煮至冬瓜软糯入味。', '冬瓜盛出，锅中汤汁用水淀粉勾薄芡后淋上。'] },
  { id: 'steamed-egg-custard', name: '鸡蛋羹', time: 15, theme: 'tomato', base: 1, ingredients: [['egg', '鸡蛋', 'dairy', 2, '个'], ['soy', '生抽', 'seasoning', 8, '毫升'], ['sesame-oil', '香油', 'seasoning', 3, '毫升']], steps: ['鸡蛋加少量盐充分打散。', '加入蛋液体积 1 至 1.5 倍的温水，搅拌均匀。', '过滤蛋液并去掉浮沫，碗上盖盘子或耐高温保鲜膜。', '水开后中火蒸 10 分钟，关火再焖 5 分钟。', '蛋羹凝固后取出，淋上生抽和香油。'] },
]

function dateAfter(days) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function seedPantry() {
  return [
    ['egg', '鸡蛋', 'dairy', 6, '个', 'fridge', 13, 4], ['tomato', '西红柿', 'vegetable', 250, '克', 'fridge', 4, 300],
    ['pork', '猪肉', 'meat', 100, '克', 'freezer', 28, 200], ['lettuce', '生菜', 'vegetable', 300, '克', 'fridge', 1, 200],
    ['soy', '生抽', 'seasoning', 200, '毫升', 'room', null, 80], ['oil', '食用油', 'seasoning', 1.2, '升', 'room', null, 0.5],
    ['potato', '土豆', 'vegetable', 0.8, '千克', 'room', 12, 0.5], ['scallion', '小葱', 'vegetable', 20, '克', 'fridge', 3, 15],
    ['garlic', '大蒜', 'vegetable', 60, '克', 'room', 20, 30], ['ginger', '生姜', 'vegetable', 50, '克', 'fridge', 10, 25],
    ['chicken', '鸡腿肉', 'meat', 500, '克', 'freezer', 24, 300], ['bokchoy', '小青菜', 'vegetable', 120, '克', 'fridge', 2, 180],
  ].map((item, index) => ({
    id: `pantry-${item[0]}-${index}`,
    ingredientId: item[0],
    name: item[1],
    category: item[2],
    quantity: item[3],
    unit: item[4],
    location: item[5],
    expireDate: item[6] === null ? '' : dateAfter(item[6]),
    threshold: item[7],
  }))
}

function defaultState() {
  return { pantry: seedPantry(), shopping: [], selectedIds: ['tomato-egg', 'pepper-pork'], servings: 2, version: 1 }
}

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function safeNumber(value, fallback = 0, max = 100000) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(0, number)) : fallback
}

function safeDate(value) {
  const text = safeText(value, '', 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? text : ''
}

function normalizeState(input) {
  const source = input && typeof input === 'object' ? input : defaultState()
  const pantry = Array.isArray(source.pantry) ? source.pantry.slice(0, 500).map((item, index) => ({
    id: safeText(item && item.id, `pantry-${Date.now()}-${index}`, 120),
    ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
    name: safeText(item && item.name, '未命名食材', 40),
    category: categoryOrder.includes(item && item.category) ? item.category : 'other',
    quantity: safeNumber(item && item.quantity),
    unit: units.includes(item && item.unit) ? item.unit : '个',
    location: locationOptions.some((option) => option.id === (item && item.location)) ? item.location : 'fridge',
    expireDate: safeDate(item && item.expireDate),
    threshold: safeNumber(item && item.threshold),
  })) : []
  const shopping = Array.isArray(source.shopping) ? source.shopping.slice(0, 500).map((item, index) => ({
    id: safeText(item && item.id, `shopping-${index}`, 160),
    ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
    name: safeText(item && item.name, '未命名食材', 40),
    category: categoryOrder.includes(item && item.category) ? item.category : 'other',
    unit: units.includes(item && item.unit) ? item.unit : '个',
    requiredQuantity: safeNumber(item && item.requiredQuantity),
    purchaseQuantity: safeNumber(item && item.purchaseQuantity),
    sources: Array.isArray(item && item.sources) ? item.sources.slice(0, 20).map((sourceName) => safeText(sourceName, '', 40)) : [],
    checked: Boolean(item && item.checked),
  })) : []
  return {
    pantry,
    shopping,
    selectedIds: Array.isArray(source.selectedIds) ? source.selectedIds.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    servings: Math.min(8, Math.max(1, Math.round(safeNumber(source.servings, 2, 8)))),
    version: Math.max(1, Math.round(safeNumber(source.version, 1, 1000000000))),
  }
}

function base(quantity, unit) {
  if (unit === '千克' || unit === '升') return quantity * 1000
  if (unit === '斤') return quantity * 500
  return quantity
}

function dimension(unit) {
  if (['克', '千克', '斤'].includes(unit)) return 'mass'
  if (['毫升', '升'].includes(unit)) return 'volume'
  return `count:${unit}`
}

function convert(quantity, from, to) {
  if (dimension(from) !== dimension(to)) return NaN
  return base(quantity, from) / (to === '千克' || to === '升' ? 1000 : to === '斤' ? 500 : 1)
}

function quantityText(quantity, unit) {
  const rounded = Math.round(Number(quantity) * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}${unit}`
}

function recipeMark(name) {
  return String(name || '菜').trim().slice(0, 1) || '菜'
}

function itemStatus(item) {
  if (item.expireDate) {
    const diff = Math.ceil((new Date(`${item.expireDate}T23:59:59`).getTime() - Date.now()) / 86400000)
    if (diff < 0) return 'expired'
    if (diff <= 2) return 'expiring'
  }
  return item.quantity <= item.threshold ? 'low' : 'enough'
}

function statusText(item) {
  const status = itemStatus(item)
  if (status === 'expired') return '已过期'
  if (status === 'low') return '库存较少'
  if (status === 'expiring') {
    const days = Math.max(0, Math.ceil((new Date(`${item.expireDate}T23:59:59`).getTime() - Date.now()) / 86400000))
    return days ? `${days}天内到期` : '今天到期'
  }
  return '充足'
}

function pantryAmount(pantry, ingredientId, unit) {
  return pantry.filter((item) => itemStatus(item) !== 'expired' && item.ingredientId === ingredientId && dimension(item.unit) === dimension(unit))
    .reduce((sum, item) => sum + convert(item.quantity, item.unit, unit), 0)
}

function matchRecipe(recipe, pantry, servings) {
  const needs = recipe.ingredients.map((ingredient) => ({ id: ingredient[0], name: ingredient[1], category: ingredient[2], quantity: ingredient[3] * servings / recipe.base, unit: ingredient[4] }))
  const missing = needs.map((need) => ({ ...need, short: Math.max(0, need.quantity - pantryAmount(pantry, need.id, need.unit)) })).filter((need) => need.short > 0.001)
  const total = needs.reduce((sum, need) => sum + base(need.quantity, need.unit), 0)
  const stocked = needs.reduce((sum, need) => sum + Math.min(base(need.quantity, need.unit), base(pantryAmount(pantry, need.id, need.unit), need.unit)), 0)
  return {
    ...recipe,
    mark: recipeMark(recipe.name),
    percentage: total ? Math.round(stocked / total * 100) : 100,
    missingText: missing.length ? `还缺 ${missing.slice(0, 2).map((need) => need.name).join('、')}` : '现有食材可以直接制作',
  }
}

class KitchenStore {
  constructor() {
    this.initialized = false
    this.state = defaultState()
    // 菜谱以云数据库 recipes 集合为准，JSON 导入后由 kitchen/bootstrap 读取。
    this.recipes = []
    this.listeners = []
    this.sync = { state: 'connecting', title: '正在连接云端', detail: '本地数据可继续使用' }
    this.cloudReady = false
    this.localDirty = false
    this.localRevision = 0
    this.savingCloud = false
    this.saveAgain = false
    this.addRequested = false
  }

  init() {
    if (this.initialized) return
    this.initialized = true
    const saved = wx.getStorageSync(STORE_KEY)
    this.state = normalizeState(saved || defaultState())
    this.localDirty = Boolean(wx.getStorageSync(DIRTY_KEY))
    wx.setStorageSync(STORE_KEY, this.state)
    this.emit()
    this.loadCloudData()
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter((item) => item !== listener) }
  }

  emit() {
    this.listeners.slice().forEach((listener) => listener())
  }

  setSync(state, title, detail) {
    this.sync = { state, title, detail }
    this.emit()
  }

  persist(options = {}) {
    wx.setStorageSync(STORE_KEY, this.state)
    if (options.cloud !== false) {
      this.localDirty = true
      this.localRevision += 1
      wx.setStorageSync(DIRTY_KEY, true)
      this.queueCloudSave()
    }
    this.emit()
  }

  async loadCloudData() {
    this.setSync('connecting', '正在连接云端', '本地数据可继续使用')
    try {
      await authStore.init()
      if (authStore.user && !authStore.hasPermission('kitchen:read')) throw new Error('当前账号没有厨房数据权限')
      const localState = JSON.parse(JSON.stringify(this.state))
      const shouldUploadLocal = this.localDirty
      const data = await callCloud('kitchen', 'bootstrap', { initialState: this.state })
      if (Array.isArray(data.recipes) && data.recipes.length) this.recipes = data.recipes
      this.cloudReady = true
      if (shouldUploadLocal) {
        this.state = localState
        this.emit()
        await this.saveCloudState()
        return
      }
      if (data.state) this.state = normalizeState(data.state)
      wx.setStorageSync(STORE_KEY, this.state)
      this.setSync('synced', '云端已同步', '换手机也能继续使用当前厨房数据')
    } catch (error) {
      this.cloudReady = false
      this.setSync('offline', '当前使用本地数据', getErrorMessage(error))
      console.warn('cloud bootstrap failed', error)
    }
  }

  queueCloudSave() {
    if (!this.cloudReady) return
    if (this.savingCloud) {
      this.saveAgain = true
      return
    }
    if (this.syncTimer) clearTimeout(this.syncTimer)
    this.setSync('connecting', '正在同步', '稍候即可保存到云端')
    this.syncTimer = setTimeout(() => this.saveCloudState(), 350)
  }

  flushCloudSave() {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer)
      this.syncTimer = null
    }
    if (this.cloudReady && this.localDirty) this.saveCloudState()
  }

  async saveCloudState(showToast = false) {
    if (!this.cloudReady) {
      if (showToast) this.loadCloudData()
      return
    }
    if (this.savingCloud) {
      this.saveAgain = true
      return
    }
    this.savingCloud = true
    try {
      do {
        this.saveAgain = false
        const revision = this.localRevision
        const snapshot = JSON.parse(JSON.stringify(this.state))
        const saved = await callCloud('kitchen', 'saveState', { state: snapshot })
        if (saved && saved.version) this.state.version = saved.version
        if (revision === this.localRevision) {
          this.localDirty = false
          wx.removeStorageSync(DIRTY_KEY)
        } else {
          this.saveAgain = true
        }
        wx.setStorageSync(STORE_KEY, this.state)
      } while (this.saveAgain && this.cloudReady)
      this.setSync('synced', '云端已同步', '最近修改已经安全保存')
      if (showToast) wx.showToast({ title: '同步完成', icon: 'success' })
    } catch (error) {
      this.cloudReady = false
      this.setSync('offline', '同步失败，已保存在本机', getErrorMessage(error))
      if (showToast) wx.showToast({ title: '云端暂不可用', icon: 'none' })
    } finally {
      this.savingCloud = false
    }
  }

  syncNow() {
    return this.cloudReady ? this.saveCloudState(true) : this.loadCloudData()
  }

  metrics() {
    const matches = this.recipes.map((recipe) => matchRecipe(recipe, this.state.pantry, this.state.servings))
    return {
      total: this.state.pantry.length,
      expiring: this.state.pantry.filter((item) => ['expiring', 'expired'].includes(itemStatus(item))).length,
      low: this.state.pantry.filter((item) => itemStatus(item) === 'low').length,
      ready: matches.filter((recipe) => recipe.percentage === 100).length,
      shopping: this.state.shopping.length,
      purchased: this.state.shopping.filter((item) => item.checked).length,
    }
  }

  homeView() {
    const matches = this.recipes.map((recipe) => matchRecipe(recipe, this.state.pantry, this.state.servings))
    const attention = this.state.pantry.filter((item) => itemStatus(item) !== 'enough')
      .sort((a, b) => ({ expired: 0, expiring: 1, low: 2 }[itemStatus(a)] || 3) - ({ expired: 0, expiring: 1, low: 2 }[itemStatus(b)] || 3))
      .slice(0, 4)
      .map((item) => ({ ...item, status: statusText(item), quantityText: quantityText(item.quantity, item.unit) }))
    return { metrics: this.metrics(), attention, suggested: matches.slice().sort((a, b) => b.percentage - a.percentage).slice(0, 3) }
  }

  pantryView(filter = 'all') {
    const pantry = this.state.pantry.filter((item) => filter === 'all' || item.category === filter)
      .sort((a, b) => ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(a)] - ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(b)])))
      .map((item) => ({ ...item, status: statusText(item), statusClass: itemStatus(item), quantityText: quantityText(item.quantity, item.unit), locationText: (locationOptions.find((option) => option.id === item.location) || locationOptions[0]).label }))
    return {
      pantry,
      categoryFilters: [{ id: 'all', label: `全部 ${this.state.pantry.length}` }].concat(categoryOrder.map((id) => ({ id, label: categories[id].label }))),
      metrics: this.metrics(),
    }
  }

  recipesView() {
    return {
      servings: this.state.servings,
      recipes: this.recipes.map((recipe) => ({ ...matchRecipe(recipe, this.state.pantry, this.state.servings), selected: this.state.selectedIds.includes(recipe.id) })),
      metrics: this.metrics(),
    }
  }

  shoppingView() {
    const groups = categoryOrder.map((id) => ({ id, label: categories[id].label, items: this.state.shopping.filter((item) => item.category === id).map((item) => ({ ...item, amountText: quantityText(item.purchaseQuantity, item.unit) })) })).filter((group) => group.items.length)
    return { groups, metrics: this.metrics() }
  }

  profileView() {
    return { syncState: this.sync.state, syncTitle: this.sync.title, syncDetail: this.sync.detail, metrics: this.metrics() }
  }

  findPantry(id) {
    return this.state.pantry.find((item) => item.id === id)
  }

  findRecipe(id) {
    return this.recipes.find((recipe) => recipe.id === id)
  }

  adjustPantry(id, delta) {
    this.state.pantry = this.state.pantry.map((item) => item.id === id ? { ...item, quantity: Math.max(0, Math.round((item.quantity + Number(delta)) * 10) / 10) } : item)
    this.persist()
  }

  savePantry(form, editingId = '') {
    const name = String(form.name || '').trim().slice(0, 20)
    const quantity = Number(form.quantity)
    const threshold = Number(form.threshold)
    if (!name || !Number.isFinite(quantity) || quantity <= 0) throw new Error('请填写食材名称和数量')
    if (quantity > 100000) throw new Error('食材数量不能超过 100000')
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100000) throw new Error('请填写有效的库存预警值')
    if (editingId) {
      this.state.pantry = this.state.pantry.map((item) => item.id === editingId ? { ...item, name, quantity, unit: form.unit, category: form.category, location: form.location, expireDate: form.expireDate || '', threshold } : item)
    } else {
      this.state.pantry.push({ id: `manual-${Date.now()}`, ingredientId: `custom-${Date.now()}`, name, category: form.category, quantity, unit: form.unit, location: form.location, expireDate: form.expireDate || '', threshold })
    }
    this.persist()
  }

  deletePantry(id) {
    this.state.pantry = this.state.pantry.filter((item) => item.id !== id)
    this.persist()
  }

  adjustServings(delta) {
    this.state.servings = Math.min(8, Math.max(1, this.state.servings + Number(delta)))
    this.persist()
  }

  toggleRecipe(id) {
    this.state.selectedIds = this.state.selectedIds.includes(id) ? this.state.selectedIds.filter((recipeId) => recipeId !== id) : this.state.selectedIds.concat(id)
    this.persist()
  }

  generateShopping() {
    if (!this.state.selectedIds.length) throw new Error('请先选择菜谱')
    const merged = {}
    this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id)).forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
      const key = `${ingredient[0]}:${ingredient[4]}`
      const required = ingredient[3] * this.state.servings / recipe.base
      if (!merged[key]) merged[key] = { id: key, ingredientId: ingredient[0], name: ingredient[1], category: ingredient[2], unit: ingredient[4], requiredQuantity: 0, sources: [], checked: false }
      merged[key].requiredQuantity += required
      merged[key].sources.push(recipe.name)
    }))
    this.state.shopping = Object.values(merged).map((item) => ({ ...item, purchaseQuantity: Math.max(0, item.requiredQuantity - pantryAmount(this.state.pantry, item.ingredientId, item.unit)) })).filter((item) => item.purchaseQuantity > 0.001)
    this.persist()
    return this.state.shopping.length
  }

  toggleShopping(id) {
    this.state.shopping = this.state.shopping.map((item) => item.id === id ? { ...item, checked: !item.checked } : item)
    this.persist()
  }

  completePurchase() {
    if (!this.state.shopping.length) throw new Error('采购清单为空')
    const purchased = this.state.shopping.filter((item) => item.checked)
    if (!purchased.length) throw new Error('请先勾选已经买到的食材')
    purchased.forEach((item) => {
      const existing = this.state.pantry.find((pantryItem) => pantryItem.ingredientId === item.ingredientId && pantryItem.unit === item.unit)
      if (existing) existing.quantity = Math.round((existing.quantity + item.purchaseQuantity) * 10) / 10
      else this.state.pantry.push({ id: `purchase-${Date.now()}-${item.ingredientId}`, ingredientId: item.ingredientId, name: item.name, category: item.category, quantity: item.purchaseQuantity, unit: item.unit, location: ['meat', 'aquatic'].includes(item.category) ? 'freezer' : 'fridge', expireDate: '', threshold: 0 })
    })
    const purchasedIds = new Set(purchased.map((item) => item.id))
    this.state.shopping = this.state.shopping.filter((item) => !purchasedIds.has(item.id))
    this.persist()
    return purchased.length
  }

  cookPlan() {
    const selected = this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id))
    const incomplete = selected.map((recipe) => matchRecipe(recipe, this.state.pantry, this.state.servings)).filter((recipe) => recipe.percentage < 100)
    return { selected, incomplete, servings: this.state.servings }
  }

  applyCookSelected(selected) {
    selected.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
      let need = ingredient[3] * this.state.servings / recipe.base
      this.state.pantry.filter((item) => itemStatus(item) !== 'expired' && item.ingredientId === ingredient[0] && dimension(item.unit) === dimension(ingredient[4])).forEach((item) => {
        const available = convert(item.quantity, item.unit, ingredient[4])
        const taken = Math.min(need, available)
        item.quantity = Math.max(0, Math.round((item.quantity - convert(taken, ingredient[4], item.unit)) * 10) / 10)
        need -= taken
      })
    }))
    this.state.pantry = this.state.pantry.filter((item) => item.quantity > 0.001)
    this.persist()
  }

  recipeDetail(id) {
    const recipe = this.findRecipe(id)
    if (!recipe) return null
    return {
      ...recipe,
      mark: recipeMark(recipe.name),
      selected: this.state.selectedIds.includes(recipe.id),
      servings: this.state.servings,
      ingredientsView: recipe.ingredients.map((ingredient) => ({ id: `${ingredient[0]}:${ingredient[4]}`, name: ingredient[1], amountText: quantityText(ingredient[3] * this.state.servings / recipe.base, ingredient[4]) })),
      steps: Array.isArray(recipe.steps) && recipe.steps.length ? recipe.steps : ['准备好所需食材。', '按家常做法烹饪至食材熟透。'],
    }
  }

  resetData() {
    this.state = defaultState()
    this.persist()
  }

  requestAdd() { this.addRequested = true }
  consumeAddRequest() {
    const requested = this.addRequested
    this.addRequested = false
    return requested
  }
}

module.exports = {
  store: new KitchenStore(),
  categories,
  categoryOrder,
  units,
  locationOptions,
  dateAfter,
}
