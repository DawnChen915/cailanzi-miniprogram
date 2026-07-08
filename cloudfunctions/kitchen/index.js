const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command
const states = db.collection('kitchen_states')
const recipeCollection = db.collection('recipes')
const users = db.collection('users')

const USER_PERMISSIONS = ['kitchen:read', 'kitchen:write']

const SEED_RECIPES = [
  { _id: 'tomato-egg', name: '西红柿炒鸡蛋', time: 15, theme: 'tomato', base: 2, sortOrder: 1, published: true, ingredients: [['tomato', '西红柿', 'vegetable', 400, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['scallion', '小葱', 'vegetable', 10, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['西红柿切块，小葱切末，鸡蛋打散。', '热锅加入一半食用油，鸡蛋炒至凝固后盛出。', '加入剩余食用油，将西红柿炒软，可加少量清水。', '倒回鸡蛋翻匀，撒上小葱后出锅。'] },
  { _id: 'pepper-pork', name: '青椒肉丝', time: 20, theme: 'pepper', base: 2, sortOrder: 2, published: true, ingredients: [['pepper', '青椒', 'vegetable', 200, '克'], ['pork', '猪肉', 'meat', 250, '克'], ['garlic', '大蒜', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 15, '毫升']], steps: ['猪肉和青椒切丝，大蒜切末。', '肉丝加入少量生抽抓匀，静置 5 分钟。', '热锅将肉丝炒散，变色后先盛出。', '蒜末爆香，青椒炒至断生，再倒回肉丝和剩余生抽翻匀。'] },
  { _id: 'potato-chicken', name: '土豆烧鸡', time: 40, theme: 'potato', base: 3, sortOrder: 3, published: true, ingredients: [['potato', '土豆', 'vegetable', 320, '克'], ['chicken', '鸡腿肉', 'meat', 360, '克'], ['pepper', '青椒', 'vegetable', 80, '克'], ['ginger', '生姜', 'vegetable', 10, '克']], steps: ['鸡腿肉和土豆切块，青椒切片，生姜切片。', '鸡肉下锅煸至表面微黄，加入姜片炒香。', '加入土豆和没过食材一半的水，中小火焖约 25 分钟。', '汤汁收浓后加入青椒，翻炒 2 分钟出锅。'] },
  { _id: 'lettuce-garlic', name: '蒜蓉生菜', time: 8, theme: 'lettuce', base: 2, sortOrder: 4, published: true, ingredients: [['lettuce', '生菜', 'vegetable', 300, '克'], ['garlic', '大蒜', 'vegetable', 15, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['生菜洗净沥干，大蒜切末。', '锅中烧水，生菜焯约 20 秒后捞出。', '热锅加食用油，小火炒香蒜末。', '将蒜油淋在生菜上，拌匀即可。'] },
  { _id: 'mushroom-bokchoy', name: '香菇青菜', time: 12, theme: 'mushroom', base: 2, sortOrder: 5, published: true, ingredients: [['bokchoy', '小青菜', 'vegetable', 300, '克'], ['mushroom', '香菇', 'vegetable', 120, '克'], ['garlic', '大蒜', 'vegetable', 8, '克']], steps: ['小青菜洗净，香菇切片，大蒜切末。', '香菇先下锅翻炒至变软。', '加入小青菜和蒜末，大火快速翻炒。', '青菜断生后按口味调味并出锅。'] },
  { _id: 'cucumber-egg', name: '黄瓜炒鸡蛋', time: 12, theme: 'cucumber', base: 2, sortOrder: 6, published: true, ingredients: [['cucumber', '黄瓜', 'vegetable', 260, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['garlic', '大蒜', 'vegetable', 6, '克']], steps: ['黄瓜切片，鸡蛋打散，大蒜切末。', '热锅加油，将鸡蛋炒熟后盛出。', '蒜末爆香，加入黄瓜片翻炒约 1 分钟。', '倒回鸡蛋翻匀，按口味调味后出锅。'] },
  // The following home-style recipes are curated and adapted from Anduin2017/HowToCook (Unlicense).
  { _id: 'mapo-tofu', name: '麻婆豆腐', time: 35, theme: 'tomato', base: 2, sortOrder: 7, published: true, ingredients: [['tofu', '豆腐', 'other', 400, '克'], ['pork-mince', '猪肉末', 'meat', 80, '克'], ['garlic', '大蒜', 'vegetable', 10, '克'], ['ginger', '生姜', 'vegetable', 6, '克'], ['chili-sauce', '香辣酱', 'seasoning', 15, '克'], ['soy', '生抽', 'seasoning', 10, '毫升']], steps: ['豆腐切块，大蒜和生姜切末，猪肉剁成肉末。', '热锅加油，小火炒香姜蒜和香辣酱。', '转中火下肉末炒至变色，再轻轻放入豆腐。', '沿锅边加入开水至接近没过豆腐，中火煮约 10 分钟。', '汤汁收浓后按口味调味，轻推均匀后出锅。'] },
  { _id: 'kungpao-chicken', name: '宫保鸡丁', time: 30, theme: 'pepper', base: 2, sortOrder: 8, published: true, ingredients: [['chicken-breast', '鸡胸肉', 'meat', 350, '克'], ['scallion', '大葱', 'vegetable', 120, '克'], ['peanut', '花生米', 'other', 100, '克'], ['dried-chili', '干辣椒', 'seasoning', 10, '克'], ['soy', '生抽', 'seasoning', 10, '毫升'], ['vinegar', '香醋', 'seasoning', 8, '毫升']], steps: ['鸡肉切丁，用生抽、料酒和淀粉抓匀腌制；大葱和干辣椒切段。', '调好由生抽、香醋、白糖和少量淀粉组成的碗汁。', '热锅加油，将鸡丁炒至表面变白。', '加入葱段和干辣椒炒香，再倒入碗汁快速翻匀。', '最后加入熟花生，收浓汤汁后出锅。'] },
  { _id: 'twice-cooked-pork', name: '回锅肉', time: 40, theme: 'pepper', base: 2, sortOrder: 9, published: true, ingredients: [['pork-belly', '五花肉', 'meat', 400, '克'], ['garlic-sprout', '蒜苗', 'vegetable', 120, '克'], ['pepper', '青红椒', 'vegetable', 60, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['bean-paste', '豆瓣酱', 'seasoning', 20, '毫升'], ['soy', '生抽', 'seasoning', 5, '毫升']], steps: ['五花肉冷水下锅，加入姜片煮至筷子可以插入，捞出晾凉。', '五花肉切薄片，青红椒切圈，蒜苗切段。', '热锅下肉片，煸至肥肉透明、肉片微卷。', '加入豆瓣酱、生抽、姜片和青红椒快速翻炒。', '放入蒜苗炒至断生，立即出锅。'] },
  { _id: 'sweet-sour-ribs', name: '糖醋排骨', time: 45, theme: 'potato', base: 2, sortOrder: 10, published: true, ingredients: [['rib', '排骨', 'meat', 500, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['sugar', '白糖', 'seasoning', 40, '克'], ['vinegar', '香醋', 'seasoning', 10, '毫升'], ['soy', '生抽', 'seasoning', 10, '毫升'], ['tomato-sauce', '番茄酱', 'seasoning', 15, '克']], steps: ['排骨和姜片冷水下锅，水开后焯 2 至 3 分钟，捞出洗净。', '排骨煎或炸至表面微黄，捞出控油。', '小火将白糖和少量热水熬至糖完全溶化。', '放入排骨，加入香醋、生抽和番茄酱翻匀，再加开水焖至入味。', '大火快速收汁，使糖醋汁均匀裹住排骨后出锅。'] },
  { _id: 'hand-torn-cabbage', name: '手撕包菜', time: 20, theme: 'lettuce', base: 2, sortOrder: 11, published: true, ingredients: [['cabbage', '包菜', 'vegetable', 500, '克'], ['pork-belly', '五花肉', 'meat', 120, '克'], ['garlic', '大蒜', 'vegetable', 8, '克'], ['dried-chili', '小米辣', 'seasoning', 6, '克'], ['soy', '生抽', 'seasoning', 8, '毫升'], ['vinegar', '香醋', 'seasoning', 8, '毫升']], steps: ['包菜去硬梗后手撕成片，洗净并充分沥干。', '五花肉切薄片，大蒜和辣椒切好备用。', '大火将包菜快速炒至七成熟，先盛出。', '煸香五花肉、蒜和辣椒，再倒回包菜。', '加入生抽和香醋，大火翻炒至入味后出锅。'] },
  { _id: 'di-san-xian', name: '地三鲜', time: 40, theme: 'potato', base: 2, sortOrder: 12, published: true, ingredients: [['eggplant', '茄子', 'vegetable', 250, '克'], ['potato', '土豆', 'vegetable', 200, '克'], ['pepper', '青椒', 'vegetable', 150, '克'], ['garlic', '大蒜', 'vegetable', 15, '克'], ['soy', '生抽', 'seasoning', 15, '毫升'], ['starch', '淀粉', 'seasoning', 10, '克']], steps: ['土豆和茄子切块，青椒撕块；生抽、白糖、淀粉和清水调成碗汁。', '土豆煎至金黄熟透后捞出。', '茄子煎至变软、边缘微焦，青椒快速过油。', '另起底油爆香葱姜蒜，倒入碗汁煮至黏稠。', '放入三种主料快速翻匀，关火后撒蒜末出锅。'] },
  { _id: 'garlic-water-spinach', name: '蒜蓉空心菜', time: 15, theme: 'lettuce', base: 2, sortOrder: 13, published: true, ingredients: [['water-spinach', '空心菜', 'vegetable', 400, '克'], ['garlic', '大蒜', 'vegetable', 20, '克'], ['oil', '食用油', 'seasoning', 25, '毫升'], ['soy', '生抽', 'seasoning', 10, '毫升']], steps: ['空心菜洗净，去掉老梗后切成合适长度，大蒜切末。', '热锅加油，小火将蒜末煸香。', '放入空心菜，转大火不停翻动至叶片变绿变软。', '加入生抽和少量盐，大火快速翻炒约 10 秒后出锅。'] },
  { _id: 'zucchini-egg', name: '西葫芦炒鸡蛋', time: 15, theme: 'cucumber', base: 2, sortOrder: 14, published: true, ingredients: [['zucchini', '西葫芦', 'vegetable', 500, '克'], ['egg', '鸡蛋', 'dairy', 3, '个'], ['tomato', '西红柿', 'vegetable', 100, '克'], ['oil', '食用油', 'seasoning', 15, '毫升']], steps: ['西葫芦切片，西红柿切块，鸡蛋打散。', '热锅加油，将鸡蛋炒至凝固后盛出。', '锅中补少量油，西红柿炒软后加入西葫芦。', '小火焖炒至西葫芦变软，再倒回鸡蛋。', '中火翻匀，按口味调味后出锅。'] },
  { _id: 'corn-rib-soup', name: '玉米排骨汤', time: 75, theme: 'potato', base: 3, sortOrder: 15, published: true, ingredients: [['rib', '排骨', 'meat', 600, '克'], ['corn', '玉米', 'staple', 1, '根'], ['carrot', '胡萝卜', 'vegetable', 1, '根'], ['ginger', '生姜', 'vegetable', 12, '克'], ['scallion', '小葱', 'vegetable', 10, '克']], steps: ['排骨冷水下锅，加入姜和料酒焯水，撇去浮沫后捞出。', '玉米切段，胡萝卜切滚刀块。', '排骨和姜片略煸至表面微黄，加入足量开水。', '先放玉米，小火炖 20 分钟，再放胡萝卜继续炖约 40 分钟。', '出锅前加盐调味，撒上葱花。'] },
  { _id: 'tomato-beef-brisket', name: '西红柿牛腩', time: 90, theme: 'tomato', base: 3, sortOrder: 16, published: true, ingredients: [['beef-brisket', '牛腩', 'meat', 500, '克'], ['tomato', '西红柿', 'vegetable', 600, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['scallion', '小葱', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 15, '毫升']], steps: ['牛腩切块，冷水下锅焯去血沫后洗净。', '另锅加开水、葱姜和料酒，将牛腩炖至筷子可以轻松插入。', '西红柿去皮切小块，热锅加油炒出红色汤汁。', '加入炖好的牛腩和适量原汤，按口味加入生抽、盐和少量糖。', '大火煮至汤汁浓郁，撒葱花出锅。'] },
  { _id: 'steamed-mandarin-fish', name: '清蒸鳜鱼', time: 30, theme: 'cucumber', base: 2, sortOrder: 17, published: true, ingredients: [['mandarin-fish', '鳜鱼', 'aquatic', 500, '克'], ['scallion', '小葱', 'vegetable', 20, '克'], ['ginger', '生姜', 'vegetable', 10, '克'], ['red-pepper', '红辣椒', 'vegetable', 1, '个'], ['soy', '生抽', 'seasoning', 30, '毫升'], ['oil', '食用油', 'seasoning', 20, '毫升']], steps: ['鳜鱼处理干净并打花刀，放姜片后装盘。', '葱和红辣椒切细丝，放清水中浸泡备用。', '蒸锅水开后放入鱼，大火蒸 8 至 10 分钟。', '倒掉盘中蒸出的水，去除姜片，铺上葱椒丝。', '浇上烧热的食用油，再淋生抽或蒸鱼豉油。'] },
  { _id: 'mushroom-chicken', name: '香菇滑鸡', time: 45, theme: 'mushroom', base: 2, sortOrder: 18, published: true, ingredients: [['chicken', '鸡腿肉', 'meat', 500, '克'], ['mushroom', '香菇', 'vegetable', 120, '克'], ['ginger', '生姜', 'vegetable', 8, '克'], ['garlic', '大蒜', 'vegetable', 8, '克'], ['scallion', '小葱', 'vegetable', 10, '克'], ['soy', '生抽', 'seasoning', 30, '毫升']], steps: ['香菇泡发切块并保留香菇水，鸡腿肉切块。', '鸡肉用生抽、料酒和少量盐抓匀。', '热锅将鸡肉煸至表面金黄后盛出。', '底油炒香葱姜蒜和香菇，再倒回鸡肉。', '加入香菇水，中火煮至汤汁收浓，撒葱花出锅。'] },
  { _id: 'braised-winter-melon', name: '红烧冬瓜', time: 25, theme: 'cucumber', base: 2, sortOrder: 19, published: true, ingredients: [['winter-melon', '冬瓜', 'vegetable', 500, '克'], ['ginger', '生姜', 'vegetable', 6, '克'], ['scallion', '小葱', 'vegetable', 8, '克'], ['soy', '生抽', 'seasoning', 15, '毫升'], ['starch', '淀粉', 'seasoning', 10, '克'], ['oil', '食用油', 'seasoning', 20, '毫升']], steps: ['冬瓜去皮切成小块，生姜切末，小葱切花。', '热锅加油，放入冬瓜煎至表面微黄。', '用余油炒香姜末和生抽，再倒回冬瓜。', '加入开水，中火煮至冬瓜软糯入味。', '冬瓜盛出，锅中汤汁用水淀粉勾薄芡后淋上。'] },
  { _id: 'steamed-egg-custard', name: '鸡蛋羹', time: 15, theme: 'tomato', base: 1, sortOrder: 20, published: true, ingredients: [['egg', '鸡蛋', 'dairy', 2, '个'], ['soy', '生抽', 'seasoning', 8, '毫升'], ['sesame-oil', '香油', 'seasoning', 3, '毫升']], steps: ['鸡蛋加少量盐充分打散。', '加入蛋液体积 1 至 1.5 倍的温水，搅拌均匀。', '过滤蛋液并去掉浮沫，碗上盖盘子或耐高温保鲜膜。', '水开后中火蒸 10 分钟，关火再焖 5 分钟。', '蛋羹凝固后取出，淋上生抽和香油。'] },
]
const VALID_CATEGORIES = ['vegetable', 'meat', 'dairy', 'staple', 'seasoning', 'aquatic', 'other']
const VALID_UNITS = ['克', '千克', '斤', '毫升', '升', '个', '根', '颗', '盒', '瓶']
const VALID_LOCATIONS = ['fridge', 'freezer', 'room']

function isMissingDocument(error) {
  return /does not exist|not exist|DATABASE_REQUEST_FAILED/i.test(error && (error.message || error.errMsg) || '')
}

async function requirePermission(openId, permission) {
  let user
  try {
    user = (await users.doc(openId).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
    user = { role: 'user', status: 'active' }
    await users.doc(openId).set({
      data: {
        ...user,
        nickname: '',
        avatarFileId: '',
        loginCount: 0,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
        lastLoginAt: null,
      },
    })
  }

  if (!user || user.status === 'disabled') throw new Error('当前账号已停用')
  if (!USER_PERMISSIONS.includes(permission)) throw new Error('没有此操作权限')
  return user
}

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
  return {
    pantry: seedPantry(),
    shopping: [],
    selectedIds: ['tomato-egg', 'pepper-pork'],
    servings: 2,
    version: 1,
  }
}

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function safeNumber(value, fallback = 0, max = 100000) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(0, number))
}

function safeDate(value) {
  const text = safeText(value, '', 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? text : ''
}

function isExpired(item) {
  return Boolean(item.expireDate) && new Date(`${item.expireDate}T23:59:59`).getTime() < Date.now()
}

function sanitizePantryItem(item, index) {
  return {
    id: safeText(item && item.id, `pantry-${Date.now()}-${index}`, 120),
    ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
    name: safeText(item && item.name, '未命名食材', 40),
    category: VALID_CATEGORIES.includes(item && item.category) ? item.category : 'other',
    quantity: safeNumber(item && item.quantity),
    unit: VALID_UNITS.includes(item && item.unit) ? item.unit : '个',
    location: VALID_LOCATIONS.includes(item && item.location) ? item.location : 'fridge',
    expireDate: safeDate(item && item.expireDate),
    threshold: safeNumber(item && item.threshold),
  }
}

function sanitizeShoppingItem(item, index) {
  return {
    id: safeText(item && item.id, `shopping-${index}`, 160),
    ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
    name: safeText(item && item.name, '未命名食材', 40),
    category: VALID_CATEGORIES.includes(item && item.category) ? item.category : 'other',
    unit: VALID_UNITS.includes(item && item.unit) ? item.unit : '个',
    requiredQuantity: safeNumber(item && item.requiredQuantity),
    purchaseQuantity: safeNumber(item && item.purchaseQuantity),
    sources: Array.isArray(item && item.sources) ? item.sources.slice(0, 20).map((source) => safeText(source, '', 40)) : [],
    checked: Boolean(item && item.checked),
  }
}

function sanitizeState(input) {
  const source = input && typeof input === 'object' ? input : defaultState()
  return {
    pantry: Array.isArray(source.pantry) ? source.pantry.slice(0, 500).map(sanitizePantryItem) : [],
    shopping: Array.isArray(source.shopping) ? source.shopping.slice(0, 500).map(sanitizeShoppingItem) : [],
    selectedIds: Array.isArray(source.selectedIds) ? source.selectedIds.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    servings: Math.min(20, Math.max(1, Math.round(safeNumber(source.servings, 2, 20)))),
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

function pantryAmount(pantry, ingredientId, unit) {
  return pantry
    .filter((item) => !isExpired(item) && item.ingredientId === ingredientId && dimension(item.unit) === dimension(unit))
    .reduce((sum, item) => sum + convert(item.quantity, item.unit, unit), 0)
}

async function ensureSeedRecipes() {
  const result = await recipeCollection.where({
    _id: command.in(SEED_RECIPES.map((recipe) => recipe._id)),
  }).field({ _id: true, steps: true }).get()
  const existing = new Map(result.data.map((recipe) => [recipe._id, recipe]))
  const missing = SEED_RECIPES.filter((recipe) => !existing.has(recipe._id))
  const missingSteps = SEED_RECIPES.filter((recipe) => {
    const current = existing.get(recipe._id)
    return current && (!Array.isArray(current.steps) || !current.steps.length)
  })

  await Promise.all(missing.map((recipe) => {
    const { _id, ...data } = recipe
    return recipeCollection.doc(_id).set({
      data: {
        ...data,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
      },
    })
  }))

  await Promise.all(missingSteps.map((recipe) => recipeCollection.doc(recipe._id).update({
    data: {
      steps: recipe.steps,
      updatedAt: db.serverDate(),
    },
  })))
}

async function listRecipes() {
  const pageSize = 100
  let offset = 0
  let data = []

  do {
    const result = await recipeCollection
      .where({ published: true })
      .skip(offset)
      .limit(pageSize)
      .get()
    data = data.concat(result.data)
    if (result.data.length < pageSize) break
    offset += pageSize
  } while (offset < 1000)

  return data.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)).map((recipe) => ({
    id: recipe._id,
    name: recipe.name,
    time: recipe.time,
    theme: recipe.theme,
    base: recipe.base,
    ingredients: recipe.ingredients,
    steps: Array.isArray(recipe.steps) ? recipe.steps : [],
  }))
}

async function readState(openId) {
  try {
    const result = await states.doc(openId).get()
    return sanitizeState(result.data)
  } catch (error) {
    if (error && /does not exist|not exist|DATABASE_REQUEST_FAILED/i.test(error.message || error.errMsg || '')) return null
    throw error
  }
}

async function writeState(openId, state) {
  const clean = sanitizeState(state)
  clean.version += 1
  await states.doc(openId).set({
    data: {
      ...clean,
      ownerOpenId: openId,
      updatedAt: db.serverDate(),
    },
  })
  return clean
}

async function getRecipesByIds(ids) {
  if (!ids.length) return []
  const result = await recipeCollection.where({
    _id: command.in(ids.slice(0, 50)),
    published: true,
  }).get()
  return result.data.map((recipe) => ({ ...recipe, id: recipe._id }))
}

async function generateShopping(openId, state) {
  const recipes = await getRecipesByIds(state.selectedIds)
  const merged = {}

  recipes.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
    const key = `${ingredient[0]}:${ingredient[4]}`
    const required = ingredient[3] * state.servings / recipe.base
    if (!merged[key]) {
      merged[key] = {
        id: key,
        ingredientId: ingredient[0],
        name: ingredient[1],
        category: ingredient[2],
        unit: ingredient[4],
        requiredQuantity: 0,
        sources: [],
        checked: false,
      }
    }
    merged[key].requiredQuantity += required
    merged[key].sources.push(recipe.name)
  }))

  state.shopping = Object.values(merged)
    .map((item) => ({
      ...item,
      purchaseQuantity: Math.max(0, item.requiredQuantity - pantryAmount(state.pantry, item.ingredientId, item.unit)),
    }))
    .filter((item) => item.purchaseQuantity > 0.001)

  return writeState(openId, state)
}

async function completePurchase(openId, state) {
  const purchased = state.shopping.filter((item) => item.checked)
  if (!purchased.length) throw new Error('请先勾选已经买到的食材')

  purchased.forEach((item) => {
    const existing = state.pantry.find((pantryItem) => pantryItem.ingredientId === item.ingredientId && pantryItem.unit === item.unit)
    if (existing) {
      existing.quantity = Math.round((existing.quantity + item.purchaseQuantity) * 10) / 10
      return
    }
    state.pantry.push({
      id: `purchase-${Date.now()}-${item.ingredientId}`,
      ingredientId: item.ingredientId,
      name: item.name,
      category: item.category,
      quantity: item.purchaseQuantity,
      unit: item.unit,
      location: ['meat', 'aquatic'].includes(item.category) ? 'freezer' : 'fridge',
      expireDate: '',
      threshold: 0,
    })
  })
  const purchasedIds = new Set(purchased.map((item) => item.id))
  state.shopping = state.shopping.filter((item) => !purchasedIds.has(item.id))
  return writeState(openId, state)
}

async function cookSelected(openId, state) {
  const recipes = await getRecipesByIds(state.selectedIds)
  const shortages = []
  recipes.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
    const required = ingredient[3] * state.servings / recipe.base
    if (pantryAmount(state.pantry, ingredient[0], ingredient[4]) + 0.001 < required) shortages.push(ingredient[1])
  }))
  if (shortages.length) throw new Error(`食材不足：${Array.from(new Set(shortages)).slice(0, 4).join('、')}`)

  recipes.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
    let need = ingredient[3] * state.servings / recipe.base
    state.pantry
      .filter((item) => !isExpired(item) && item.ingredientId === ingredient[0] && dimension(item.unit) === dimension(ingredient[4]))
      .forEach((item) => {
        const available = convert(item.quantity, item.unit, ingredient[4])
        const taken = Math.min(need, available)
        item.quantity = Math.max(0, Math.round((item.quantity - convert(taken, ingredient[4], item.unit)) * 10) / 10)
        need -= taken
      })
  }))
  state.pantry = state.pantry.filter((item) => item.quantity > 0.001)
  return writeState(openId, state)
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }

  try {
    const readActions = ['bootstrap']
    const writeActions = ['saveState', 'resetState', 'generateShopping', 'completePurchase', 'cookSelected']
    if (readActions.includes(event.action)) await requirePermission(OPENID, 'kitchen:read')
    else if (writeActions.includes(event.action)) await requirePermission(OPENID, 'kitchen:write')

    if (event.action === 'bootstrap') {
      let state = await readState(OPENID)
      if (!state) state = await writeState(OPENID, event.initialState || defaultState())
      return { success: true, data: { state, recipes: await listRecipes() } }
    }

    if (event.action === 'saveState') {
      return { success: true, data: await writeState(OPENID, event.state) }
    }

    if (event.action === 'resetState') {
      return { success: true, data: await writeState(OPENID, defaultState()) }
    }

    const state = await readState(OPENID)
    if (!state) throw new Error('厨房数据尚未初始化')

    if (event.action === 'generateShopping') {
      return { success: true, data: await generateShopping(OPENID, state) }
    }

    if (event.action === 'completePurchase') {
      return { success: true, data: await completePurchase(OPENID, state) }
    }

    if (event.action === 'cookSelected') {
      return { success: true, data: await cookSelected(OPENID, state) }
    }

    throw new Error('不支持的厨房操作')
  } catch (error) {
    console.error('kitchen function failed', error)
    return { success: false, message: error.message || '厨房云服务暂时不可用' }
  }
}
