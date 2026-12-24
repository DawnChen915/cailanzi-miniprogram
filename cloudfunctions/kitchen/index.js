const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { parseAmountCents, purchaseFingerprint, sameFingerprint } = require('./expense')
const { expenseReport, expenseRecords } = require('./expense-report')
const { lightMealFields } = require('./light-meal')
const { createSecurity, isMissingDocument, isMissingCollection } = require('./security')
const { createUploads } = require('./uploads')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const uploads = createUploads(db, cloud)
const command = db.command
const states = db.collection('kitchen_states')
const recipeCollection = db.collection('recipes')
const customRecipeCollection = db.collection('custom_recipes')
const householdRecipeImageCollection = db.collection('recipe_household_images')
const users = db.collection('users')
const householdMembers = db.collection('household_members')
const mealWishes = db.collection('meal_wishes')
const expenses = db.collection('kitchen_expenses')

const USER_PERMISSIONS = ['kitchen:read', 'kitchen:write']

const VALID_CATEGORIES = ['vegetable', 'fruit', 'meat', 'dairy', 'staple', 'snack', 'seasoning', 'herb', 'aquatic', 'other']
const VALID_UNITS = [
  '克', '千克', '斤', '毫升', '升',
  '个', '根', '颗', '枚', '只', '把', '捆', '束', '瓣', '片', '块', '条', '张', '串',
  '盒', '瓶', '袋', '包', '罐', '听', '份', '盘', '碗', '杯', '桶', '箱', '提', '板', '卷',
]
const VALID_LOCATIONS = ['fridge', 'freezer', 'room']
const STORAGE_ADVICE_DEFAULTS = [
  { id: 'scallion', names: ['小葱', '葱', '香葱', '大葱'], method: 'fridge', days: 7 },
  { id: 'ginger', names: ['生姜', '姜', '姜块'], method: 'fridge', days: 14 },
  { id: 'garlic', names: ['大蒜', '蒜', '蒜头'], method: 'room', days: 30 },
  { id: 'egg', names: ['鸡蛋', '鲜鸡蛋'], method: 'fridge', days: 21 },
  { id: 'tofu', names: ['豆腐', '嫩豆腐', '老豆腐'], method: 'fridge', days: 7 },
  { id: 'bok-choy', names: ['小青菜', '青菜', '上海青', '油菜'], method: 'fridge', days: 3 },
  { id: 'lettuce', names: ['生菜', '莴苣叶', '叶生菜'], method: 'fridge', days: 3 },
  { id: 'tomato', names: ['西红柿', '番茄'], method: 'room', days: null },
  { id: 'pepper', names: ['青椒', '红辣椒', '彩椒', '甜椒', '青红椒'], method: 'fridge', days: 4 },
  { id: 'cucumber', names: ['黄瓜', '青瓜'], method: 'fridge', days: 4 },
  { id: 'potato', names: ['土豆', '马铃薯'], method: 'room', days: 30 },
  { id: 'carrot', names: ['胡萝卜'], method: 'fridge', days: 14 },
  { id: 'onion', names: ['洋葱', '黄洋葱', '红洋葱'], method: 'room', days: 30 },
  { id: 'mushroom', names: ['香菇', '蘑菇', '鲜香菇'], method: 'fridge', days: 3 },
  { id: 'pork', names: ['猪肉', '五花肉', '排骨', '瘦肉'], method: 'fridge', days: 3 },
  { id: 'ground-meat', names: ['猪肉末', '肉馅', '肉末', '牛肉末'], method: 'fridge', days: 1 },
  { id: 'chicken', names: ['鸡腿肉', '鸡胸肉', '鸡翅', '鸡肉'], method: 'fridge', days: 1 },
  { id: 'beef', names: ['牛肉', '牛腩'], method: 'fridge', days: 3 },
  { id: 'fish', names: ['鱼', '鱼片', '鲈鱼', '鳜鱼', '带鱼'], method: 'fridge', days: 1 },
  { id: 'shrimp', names: ['虾', '鲜虾'], method: 'fridge', days: 3 },
  // 第二阶段新增
  { id: 'cabbage', names: ['包菜', '白菜', '圆白菜', '卷心菜', '大白菜'], method: 'fridge', days: 7 },
  { id: 'chinese-leafy', names: ['空心菜', '韭菜'], method: 'fridge', days: 2 },
  { id: 'cauliflower', names: ['花菜', '菜花', '西兰花'], method: 'fridge', days: 5 },
  { id: 'eggplant', names: ['茄子', '圆茄子', '长茄子'], method: 'fridge', days: 4 },
  { id: 'celery', names: ['芹菜', '西芹'], method: 'fridge', days: 7 },
  { id: 'zucchini', names: ['西葫芦'], method: 'fridge', days: 4 },
  { id: 'bitter-melon', names: ['苦瓜'], method: 'fridge', days: 3 },
  { id: 'winter-melon', names: ['冬瓜'], method: 'room', days: null },
  { id: 'lotus-root', names: ['莲藕', '藕'], method: 'fridge', days: 5 },
  { id: 'yam', names: ['山药', '铁棍山药'], method: 'room', days: 30 },
  { id: 'garlic-sprout', names: ['蒜苗', '蒜苔'], method: 'fridge', days: 5 },
  { id: 'corn', names: ['玉米', '鲜玉米'], method: 'fridge', days: 1 },
  { id: 'duck', names: ['鸭肉', '鸭腿', '鸭翅'], method: 'fridge', days: 1 },
  { id: 'clam', names: ['蛤蜊', '花蛤', '文蛤'], method: 'fridge', days: 1 },
  { id: 'rice', names: ['大米', '生米'], method: 'room', days: 180 },
  { id: 'cooked-rice', names: ['米饭', '熟米饭'], method: 'fridge', days: 3 },
  { id: 'fresh-noodles', names: ['面条', '鲜面条', '生面条'], method: 'fridge', days: 2 },
  { id: 'dumpling-wrapper', names: ['饺子皮', '馄饨皮'], method: 'fridge', days: 2 },
  { id: 'wood-ear', names: ['木耳', '黑木耳'], method: 'room', days: null },
  { id: 'peanut', names: ['花生米', '生花生米'], method: 'room', days: 60 },
  { id: 'seaweed', names: ['紫菜'], method: 'room', days: null },
  { id: 'century-egg', names: ['皮蛋', '松花蛋'], method: 'room', days: null },
  { id: 'beverage', names: ['可乐', '啤酒'], method: 'room', days: null },
  { id: 'apple', names: ['苹果'], method: 'fridge', days: 30 },
  { id: 'apricot', names: ['杏', '杏子'], method: 'fridge', days: 7 },
  { id: 'peach', names: ['桃', '桃子', '水蜜桃'], method: 'fridge', days: 14 },
  { id: 'pear', names: ['梨', '雪梨', '香梨'], method: 'fridge', days: 21 },
  { id: 'melon', names: ['哈密瓜', '甜瓜', '香瓜', '西瓜'], method: 'fridge', days: 7 },
  { id: 'cherry', names: ['樱桃', '车厘子'], method: 'fridge', days: 7 },
  { id: 'raspberry', names: ['树莓', '覆盆子'], method: 'fridge', days: 7 },
  { id: 'strawberry', names: ['草莓'], method: 'fridge', days: 7 },
  { id: 'berry', names: ['蓝莓', '黑莓'], method: 'fridge', days: 7 },
  { id: 'banana', names: ['香蕉'], method: 'room', days: 7 },
  { id: 'citrus', names: ['橙子', '橘子', '柑', '柚子'], method: 'room', days: 7 },
  { id: 'mango', names: ['芒果'], method: 'room', days: 3 },
]
// Keeps legacy count-unit pantry IDs aligned with recipe ingredient IDs without using quantities for matching.
const INGREDIENT_ID_NAMES = {
  tomato: ['西红柿', '番茄'],
  potato: ['土豆'],
  onion: ['洋葱'],
  pepper: ['青椒', '青红椒', '彩椒'],
  carrot: ['胡萝卜'],
  cucumber: ['黄瓜'],
  eggplant: ['茄子'],
  zucchini: ['西葫芦'],
  'bitter-melon': ['苦瓜'],
  corn: ['玉米'],
}
const INGREDIENT_PROFILE_ID_BY_NAME = Object.entries(INGREDIENT_ID_NAMES).reduce((result, [ingredientId, names]) => {
  names.forEach((name) => { result[name] = ingredientId })
  return result
}, {})
const PANTRY_NAME_ALIASES = {
  番茄: '西红柿',
  番茄果: '西红柿',
  马铃薯: '土豆',
  青瓜: '黄瓜',
  葱: '小葱',
  蒜: '大蒜',
  蒜头: '大蒜',
  姜: '生姜',
  姜块: '生姜',
  鲜鸡蛋: '鸡蛋',
  嫩豆腐: '豆腐',
  老豆腐: '豆腐',
}
const RECEIPT_SKIP_WORDS = ['合计', '小计', '实付', '实收', '应付', '应收', '找零', '优惠', '折扣', '折让', '会员', '积分', '支付', '付款', '微信', '支付宝', '现金', '银行卡', '流水', '单号', '门店', '地址', '电话', '收银', '欢迎', '发票', '税', '日期', '时间', '原价', '售价', '商品', '品名', '数量', '件数', '单价', '金额', '总价', '条码', '编码', '规格', '备注', '注信息']
const CATEGORY_KEYWORDS = [
  { category: 'snack', words: ['零食', '饼干', '曲奇', '薯片', '薯条', '糖果', '巧克力', '坚果', '果冻', '辣条', '蛋糕', '威化', '海苔', '爆米花'] },
  { category: 'herb', words: ['药材', '枸杞', '红枣', '党参', '黄芪', '当归', '莲子', '百合', '茯苓', '淮山', '陈皮', '甘草', '西洋参', '人参'] },
  { category: 'fruit', words: ['水果', '苹果', '香蕉', '橙子', '橘子', '柑', '葡萄', '草莓', '蓝莓', '西瓜', '哈密瓜', '猕猴桃', '火龙果', '芒果', '菠萝', '凤梨', '桃', '梨', '柚子', '樱桃', '山竹', '荔枝', '龙眼', '鲜枣'] },
  { category: 'other', words: ['豆腐', '花生', '紫菜', '啤酒', '可乐', '皮蛋'] },
  { category: 'vegetable', words: ['菜', '葱', '姜', '蒜', '椒', '二荆条', '番茄', '西红柿', '土豆', '萝卜', '胡萝卜', '黄瓜', '白菜', '生菜', '菠菜', '油麦', '西兰花', '芹菜', '茄子', '蘑菇', '香菇', '花菇', '豆角', '豆芽', '洋葱', '冬瓜', '南瓜'] },
  { category: 'meat', words: ['肉', '鸡', '鸭', '牛', '羊', '猪', '排骨', '火腿', '香肠', '培根', '五花', '里脊', '鸡翅', '鸡腿'] },
  { category: 'dairy', words: ['蛋', '奶', '酸奶', '芝士', '奶酪', '黄油'] },
  { category: 'staple', words: ['米', '面', '粉', '馒头', '面包', '饼', '粥', '燕麦', '玉米', '红薯', '紫薯'] },
  { category: 'seasoning', words: ['盐', '糖', '酱', '醋', '油', '料酒', '蚝油', '味精', '鸡精', '胡椒', '花椒', '八角'] },
  { category: 'aquatic', words: ['鱼', '虾', '蟹', '贝', '蛤', '鱿鱼', '带鱼', '鲫鱼', '鲈鱼'] },
]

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

function defaultState() {
  return {
    schemaVersion: 3,
    pantry: [],
    shopping: [],
    selectedIds: [],
    servings: 2,
    version: 1,
  }
}

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

// Builds an opaque caller namespace so clients cannot choose another user's upload directory.
function callerUploadNamespace(openId, kind) {
  const roots = { receipt: 'receipts', 'recipe-image': 'recipe-images' }
  const root = roots[kind]
  if (!root || !openId) return ''
  const callerKey = crypto.createHash('sha256').update(openId).digest('hex').slice(0, 32)
  return `${root}/${callerKey}`
}

// Issues a path for one receipt or dish photo; avatars get theirs from the auth function.
async function createUploadPath(openId, householdId, kind, extension) {
  if (!['receipt', 'recipe-image'].includes(kind)) throw new Error('不支持的上传类型')
  return uploads.issue(openId, householdId, kind, extension)
}

function cloudFilePath(fileId) {
  const matched = safeText(fileId, '', 400).match(/^cloud:\/\/[^/]+\/(.+)$/)
  return matched ? matched[1] : ''
}

// Verifies a permanent file ID is a direct child of the current caller's server-issued namespace.
function isCallerUpload(fileId, openId, kind) {
  const namespace = callerUploadNamespace(openId, kind)
  const path = cloudFilePath(fileId)
  const prefix = `${namespace}/`
  if (!namespace || !path.startsWith(prefix)) return false
  const fileName = path.slice(prefix.length)
  return Boolean(fileName && !fileName.includes('/') && !fileName.includes('..') && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}$/.test(fileName))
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

function todayText() {
  const shifted = new Date(Date.now() + 8 * 3600000)
  return shifted.toISOString().slice(0, 10)
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T12:00:00+08:00`)
  if (Number.isNaN(date.getTime())) return ''
  date.setUTCDate(date.getUTCDate() + Number(days || 0))
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10)
}

// Mirrors the client calendar calculation so persisted expiry dates are deterministic.
function calculateShelfLifeExpiryDate(productionDate, value, unit) {
  const normalizedDate = safeDate(productionDate)
  const amount = Number(value)
  const limits = { day: 3650, month: 120, year: 10 }
  if (!normalizedDate || !Number.isInteger(amount) || amount < 1 || amount > (limits[unit] || 0)) return ''
  if (unit === 'day') return addDays(normalizedDate, amount)
  const [year, month, day] = normalizedDate.split('-').map(Number)
  const targetMonthIndex = month - 1 + (unit === 'year' ? amount * 12 : amount)
  const targetYear = year + Math.floor(targetMonthIndex / 12)
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const pad = (part) => String(part).padStart(2, '0')
  return `${targetYear}-${pad(targetMonth + 1)}-${pad(Math.min(day, lastDay))}`
}

function storageDefaultFor(name) {
  const normalized = safeText(name, '', 40).replace(/[\s·•()（）]/g, '')
  return STORAGE_ADVICE_DEFAULTS.find((profile) => profile.names.includes(normalized)) || null
}

function sanitizePantryItem(item, index) {
  const legacyExpireDate = safeDate(item && item.expireDate)
  const stockedAt = safeDate(item && item.stockedAt)
  const profile = storageDefaultFor(item && item.name)
  const storageMethod = VALID_LOCATIONS.includes(item && item.storageMethod)
    ? item.storageMethod
    : VALID_LOCATIONS.includes(item && item.location) ? item.location : profile ? profile.method : 'fridge'
  const productionDate = safeDate(item && item.productionDate)
  const shelfLifeUnit = ['day', 'month', 'year'].includes(item && item.shelfLifeUnit) ? item.shelfLifeUnit : ''
  const shelfLifeValue = Math.round(safeNumber(item && item.shelfLifeValue, 0, 3650))
  const calculatedExpiryDate = calculateShelfLifeExpiryDate(productionDate, shelfLifeValue, shelfLifeUnit)
  const labelExpiryDate = calculatedExpiryDate || safeDate(item && item.labelExpiryDate) || legacyExpireDate
  return {
    id: safeText(item && item.id, `pantry-${Date.now()}-${index}`, 120),
    ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
    name: safeText(item && item.name, '未命名食材', 40),
    category: VALID_CATEGORIES.includes(item && item.category) ? item.category : 'other',
    ...(item && Object.prototype.hasOwnProperty.call(item, 'quantity') ? { quantity: safeNumber(item.quantity) } : {}),
    ...(item && VALID_UNITS.includes(item.unit) ? { unit: item.unit } : {}),
    ...(item && Object.prototype.hasOwnProperty.call(item, 'unitWeight') ? { unitWeight: safeNumber(item.unitWeight, 0, 10000) } : {}),
    ...(item && Object.prototype.hasOwnProperty.call(item, 'location') ? { location: storageMethod } : {}),
    ...(item && Object.prototype.hasOwnProperty.call(item, 'expireDate') ? { expireDate: legacyExpireDate } : {}),
    ...(item && Object.prototype.hasOwnProperty.call(item, 'threshold') ? { threshold: safeNumber(item.threshold) } : {}),
    stockedAt,
    storageMethod,
    storageAdviceId: safeText(item && item.storageAdviceId, profile && profile.id || '', 80),
    recommendedUseBy: safeDate(item && item.recommendedUseBy) || (stockedAt && profile && storageMethod === profile.method && Number.isFinite(profile.days) ? addDays(stockedAt, profile.days) : ''),
    labelExpiryDate,
    productionDate: calculatedExpiryDate ? productionDate : '',
    shelfLifeValue: calculatedExpiryDate ? shelfLifeValue : 0,
    shelfLifeUnit: calculatedExpiryDate ? shelfLifeUnit : '',
    expiryReminderIgnored: Boolean(labelExpiryDate && item && item.expiryReminderIgnored),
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
    schemaVersion: 3,
    pantry: Array.isArray(source.pantry) ? source.pantry.slice(0, 500).map(sanitizePantryItem) : [],
    shopping: Array.isArray(source.shopping) ? source.shopping.slice(0, 500).map(sanitizeShoppingItem) : [],
    selectedIds: Array.isArray(source.selectedIds) ? source.selectedIds.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    servings: Math.min(20, Math.max(1, Math.round(safeNumber(source.servings, 2, 20)))),
    version: Math.max(1, Math.round(safeNumber(source.version, 1, 1000000000))),
  }
}

function sanitizePatch(input = {}) {
  return {
    pantryUpserts: Array.isArray(input.pantryUpserts) ? input.pantryUpserts.slice(0, 500).map(sanitizePantryItem) : [],
    pantryDeletes: Array.isArray(input.pantryDeletes) ? input.pantryDeletes.slice(0, 500).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    shoppingUpserts: Array.isArray(input.shoppingUpserts) ? input.shoppingUpserts.slice(0, 500).map(sanitizeShoppingItem) : [],
    shoppingDeletes: Array.isArray(input.shoppingDeletes) ? input.shoppingDeletes.slice(0, 500).map((id) => safeText(id, '', 160)).filter(Boolean) : [],
    selectedAdds: Array.isArray(input.selectedAdds) ? input.selectedAdds.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    selectedDeletes: Array.isArray(input.selectedDeletes) ? input.selectedDeletes.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    ...(Object.prototype.hasOwnProperty.call(input, 'selectedIds') ? { selectedIds: Array.isArray(input.selectedIds) ? input.selectedIds.slice(0, 50).map((id) => safeText(id, '', 120)).filter(Boolean) : [] } : {}),
    ...(Object.prototype.hasOwnProperty.call(input, 'servings') ? { servings: Math.min(8, Math.max(1, Math.round(safeNumber(input.servings, 2, 8)))) } : {}),
  }
}

function applyPatchToState(input, patchInput) {
  const state = sanitizeState(input)
  const patch = sanitizePatch(patchInput)
  const applyCollection = (items, upserts, deletes) => {
    const map = new Map(items.map((item) => [item.id, item]))
    deletes.forEach((id) => map.delete(id))
    upserts.forEach((item) => map.set(item.id, item))
    return Array.from(map.values())
  }
  state.pantry = applyCollection(state.pantry, patch.pantryUpserts, patch.pantryDeletes)
  state.shopping = applyCollection(state.shopping, patch.shoppingUpserts, patch.shoppingDeletes)
  if (Object.prototype.hasOwnProperty.call(patch, 'selectedIds')) state.selectedIds = patch.selectedIds
  const selectedIds = new Set(state.selectedIds)
  patch.selectedDeletes.forEach((id) => selectedIds.delete(id))
  patch.selectedAdds.forEach((id) => selectedIds.add(id))
  state.selectedIds = Array.from(selectedIds).slice(0, 50)
  if (Object.prototype.hasOwnProperty.call(patch, 'servings')) state.servings = patch.servings
  return sanitizeState(state)
}

function normalizeReceiptLine(line) {
  return safeText(line, '', 120)
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[|｜]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function categoryFromName(name) {
  if (/(?:食用油|菜籽油|花生油|玉米油|橄榄油|芝麻油|香油|辣椒油|酱油|蚝油|料酒|味精|鸡精|胡椒粉|花椒粉|食盐|[^菜]盐|白糖|红糖|冰糖|[^菜]酱|[^菜]醋)$/.test(name)) return 'seasoning'
  const matched = CATEGORY_KEYWORDS.find((item) => item.words.some((word) => name.includes(word)))
  return matched ? matched.category : 'other'
}

function defaultLocation(category) {
  if (['meat', 'aquatic'].includes(category)) return 'freezer'
  if (['seasoning', 'staple', 'snack', 'herb'].includes(category)) return 'room'
  return 'fridge'
}

function normalizeReceiptUnit(unit) {
  const text = String(unit || '').toLowerCase()
  if (['kg', '千克', '公斤'].includes(text)) return '千克'
  if (['g', '克'].includes(text)) return '克'
  if (['斤', '市斤'].includes(text)) return '斤'
  if (['ml', '毫升'].includes(text)) return '毫升'
  if (['l', '升'].includes(text)) return '升'
  if (VALID_UNITS.includes(text)) return text
  return '个'
}

function isPackageReceiptUnit(unit) {
  return ['盒', '瓶', '袋', '包', '罐', '听', '桶', '箱', '提', '板'].includes(String(unit || '').toLowerCase())
}

function cleanReceiptName(name) {
  return safeText(name, '', 30)
    .replace(/[¥￥]\s*\d+(?:\.\d+)?/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*[元¥￥]$/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*$/g, ' ')
    .replace(/^[\d\s*×xX.、-]+/, '')
    .replace(/[\\/]\s*[A-Za-z]?\d{3,}.*$/, '')
    .replace(/\s*[A-Za-z]?\d{5,}.*$/, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9（）()·\-]/g, '')
    .replace(/^(特价|散称|称重|促销|自营|精品|新鲜)/g, '')
    .replace(/(特价|散称|称重|促销|自营|精品|新鲜)$/g, '')
    .trim()
    .slice(0, 20)
}

// Rejects totals, payment metadata, timestamps, barcodes and separator rows before candidate creation.
function isReceiptMetadataLine(line) {
  const text = normalizeReceiptLine(line)
  if (!text) return true
  if (RECEIPT_SKIP_WORDS.some((word) => text.includes(word))) return true
  if (/^(?:[-_=*·.]{2,}|[A-Za-z]?\d{8,})$/.test(text)) return true
  if (/^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}/.test(text) || /^\d{1,2}:\d{2}/.test(text)) return true
  if (/^\d{1,2}\/\d{4}-\d{1,2}-\d{1,2}/.test(text)) return true
  return false
}

// Parses supermarket receipt columns such as "061535 0.544 7.19 3.91".
function receiptTableQuantity(text) {
  const normalized = normalizeReceiptLine(text)
  if (RECEIPT_SKIP_WORDS.some((word) => word !== '原价' && normalized.includes(word))) return null
  const codeMatch = normalized.match(/(\d{5,})\s+(.+)$/)
  const valueText = codeMatch ? codeMatch[2] : normalized
  const values = (valueText.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(Number.isFinite)
  if (!values.length) return null
  let quantity = values[0]
  let source = 'quantity-column'
  if (!codeMatch) {
    if (values.length < 3) return null
    const price = values[values.length - 3]
    quantity = values[values.length - 2]
    const subtotal = values[values.length - 1]
    const tolerance = Math.max(0.08, subtotal * 0.03)
    if (Math.abs(price * quantity - subtotal) > tolerance) return null
    source = 'price-row'
  }
  if (quantity <= 0 || quantity > 1000) return null
  return {
    quantity,
    unit: Number.isInteger(quantity) ? '个' : '千克',
    reviewTip: Number.isInteger(quantity)
      ? `根据小票${source === 'price-row' ? '价格行' : '数量列'}推测为件数`
      : `根据小票${source === 'price-row' ? '价格行' : '称重列'}推测为千克`,
  }
}

// Extracts an inline product name before the barcode/product-code column.
function receiptTableName(text) {
  const normalized = normalizeReceiptLine(text)
  const codeMatch = normalized.match(/^(.*?)\s*[A-Za-z]?\d{5,}\s+/)
  return codeMatch ? cleanReceiptName(codeMatch[1]) : ''
}

// Builds an editable candidate from an inline or adjacent supermarket price-table row.
function parseReceiptTableLine(line, index, fallbackName = '') {
  const table = receiptTableQuantity(line)
  const name = receiptTableName(line) || cleanReceiptName(fallbackName)
  if (!table || !name || name.length < 2) return null
  const category = categoryFromName(name)
  return {
    id: `receipt-table-${index}`,
    rawText: normalizeReceiptLine(`${fallbackName} ${line}`),
    name,
    quantity: Math.round(table.quantity * 1000) / 1000,
    unit: table.unit,
    category,
    location: defaultLocation(category),
    threshold: 0,
    checked: true,
    confidence: 'medium',
    reviewTip: table.reviewTip,
  }
}

// Finds the nearest product-name row above a price row, skipping barcode and separator rows emitted by OCR.
function receiptProductNameBefore(lines, priceIndex) {
  for (let distance = 1; distance <= 4 && priceIndex - distance >= 0; distance += 1) {
    const line = lines[priceIndex - distance]
    if (isReceiptMetadataLine(line) || receiptTableQuantity(line)) continue
    const name = receiptTableName(line) || cleanReceiptName(line)
    if (name.length >= 2 && /[\u4e00-\u9fa5]/.test(name)) return line
  }
  return ''
}

// Chooses the likely product name when quantity/unit appears before or after the name.
function nameAroundUnit(text, unitMatch) {
  if (!unitMatch) return text.replace(/\d+(?:\.\d+)?/g, ' ')
  const before = cleanReceiptName(text.slice(0, unitMatch.index))
  if (before) return before
  const afterStart = unitMatch.index + unitMatch[0].length
  return cleanReceiptName(text.slice(afterStart))
}

// Extracts count-style receipt quantities such as "2x 鸡蛋" or "鸡蛋 x2".
function countFromReceiptLine(text) {
  const suffix = text.match(/[xX×]\s*(\d+(?:\.\d+)?)/)
  if (suffix) return { quantity: Number(suffix[1]), match: suffix }
  const prefix = text.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*[xX×]/)
  if (prefix) return { quantity: Number(prefix[1]), match: prefix }
  return null
}

function nameAroundCount(text, countMatch) {
  if (!countMatch) return nameAroundUnit(text, null)
  const before = cleanReceiptName(text.slice(0, countMatch.index))
  const after = cleanReceiptName(text.slice(countMatch.index + countMatch[0].length))
  return before || after
}

function chineseWeightFromReceiptLine(text) {
  const match = text.match(/(半|一|二|两|三)\s*(市斤|斤)/)
  if (!match) return null
  const quantityMap = { 半: 0.5, 一: 1, 二: 2, 两: 2, 三: 3 }
  return { quantity: quantityMap[match[1]], unit: '斤', match }
}

// Parses one OCR text line into an editable pantry candidate when it looks like a receipt item.
function parseReceiptLine(line, index) {
  const text = normalizeReceiptLine(line)
  if (!text || text.length < 2) return null
  if (isReceiptMetadataLine(text)) return null

  const unitMatch = text.match(/(\d+(?:\.\d+)?)\s*(kg|KG|Kg|千克|公斤|市斤|斤|g|G|克|ml|ML|Ml|毫升|L|l|升|个|根|颗|枚|只|把|捆|束|瓣|片|块|条|张|串|盒|瓶|袋|包|罐|听|份|盘|碗|杯|桶|箱|提|板|卷)/)
  const chineseWeightMatch = chineseWeightFromReceiptLine(text)
  const countMatch = countFromReceiptLine(text)
  const name = cleanReceiptName(unitMatch ? nameAroundUnit(text, unitMatch) : (chineseWeightMatch ? nameAroundUnit(text, chineseWeightMatch.match) : nameAroundCount(text, countMatch && countMatch.match)))
  if (!name || name.length < 2) return null

  const quantity = unitMatch ? Number(unitMatch[1]) : (chineseWeightMatch ? chineseWeightMatch.quantity : (countMatch ? countMatch.quantity : 1))
  const unit = unitMatch ? normalizeReceiptUnit(unitMatch[2]) : (chineseWeightMatch ? chineseWeightMatch.unit : '个')
  const packageUnit = unitMatch && isPackageReceiptUnit(unitMatch[2])
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) return null
  const category = categoryFromName(name)

  return {
    id: `receipt-${index}`,
    rawText: text,
    name,
    quantity: Math.round(quantity * 1000) / 1000,
    unit,
    category,
    location: defaultLocation(category),
    threshold: 0,
    checked: Boolean(unitMatch || chineseWeightMatch || countMatch),
    confidence: unitMatch || chineseWeightMatch || countMatch ? (packageUnit ? 'low' : 'high') : 'low',
    reviewTip: packageUnit ? '识别到包装单位，请确认数量' : '',
  }
}

// Extracts OCR text lines from several known WeChat/Tencent OCR response shapes.
function extractOcrLines(result) {
  const lines = []
  const visited = new Set()

  function pushText(value) {
    const line = normalizeReceiptLine(value)
    if (!line || visited.has(line)) return
    visited.add(line)
    lines.push(line)
  }

  function walk(value, depth = 0) {
    if (!value || depth > 4 || lines.length >= 160) return
    if (typeof value === 'string') {
      pushText(value)
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1))
      return
    }
    if (typeof value !== 'object') return

    const text = value.text || value.itemstring || value.itemString || value.words || value.Words || value.content || value.Content || value.Text || value.detectedText || value.DetectedText
    if (text) pushText(text)

    ;['items', 'Items', 'words_result', 'WordsResult', 'textDetections', 'TextDetections', 'detections', 'Detections', 'result', 'Result', 'data', 'Data'].forEach((key) => {
      if (value[key]) walk(value[key], depth + 1)
    })
  }

  walk(result)
  return lines.filter((line) => !/^(ok|0|success)$/i.test(line)).slice(0, 120)
}

// Builds candidate items from single lines and adjacent line pairs, then de-duplicates them.
function buildReceiptCandidates(lines) {
  const seen = new Set()
  const candidates = []

  function addCandidate(item) {
    if (!item || item.category === 'seasoning') return
    const key = `${item.name}:${item.quantity}:${item.unit}`
    if (seen.has(key)) return
    const sameNameIndex = candidates.findIndex((candidate) => candidate.name === item.name)
    if (sameNameIndex >= 0 && candidates[sameNameIndex].confidence !== 'low' && item.confidence === 'low') return
    if (sameNameIndex >= 0 && candidates[sameNameIndex].confidence === 'low' && item.confidence !== 'low') {
      seen.delete(`${candidates[sameNameIndex].name}:${candidates[sameNameIndex].quantity}:${candidates[sameNameIndex].unit}`)
      candidates.splice(sameNameIndex, 1)
    }
    seen.add(key)
    candidates.push({ ...item, id: `receipt-${candidates.length}` })
  }

  lines.forEach((line, index) => {
    addCandidate(parseReceiptTableLine(line, `inline-${index}`))
    const fallbackName = receiptProductNameBefore(lines, index)
    if (fallbackName) addCandidate(parseReceiptTableLine(line, `table-pair-${index}`, fallbackName))
  })
  lines.forEach((line, index) => addCandidate(parseReceiptLine(line, index)))
  lines.forEach((line, index) => {
    const next = lines[index + 1]
    if (!next) return
    const firstHasName = /[\u4e00-\u9fa5A-Za-z]/.test(line)
    const secondHasQuantity = /\d+(?:\.\d+)?\s*(kg|KG|Kg|千克|公斤|市斤|斤|g|G|克|ml|ML|Ml|毫升|L|l|升|个|根|颗|枚|只|把|捆|束|瓣|片|块|条|张|串|盒|瓶|袋|包|罐|听|份|盘|碗|杯|桶|箱|提|板|卷)/.test(next) || Boolean(chineseWeightFromReceiptLine(next))
    if (firstHasName && secondHasQuantity) addCandidate(parseReceiptLine(`${line} ${next}`, `pair-${index}`))
  })

  return candidates.slice(0, 30)
}

// Spends the receipt's upload ticket and one recognition from every daily limit before the paid call, so a
// picture that keeps failing cannot be tried again for free.
async function reserveReceiptScan(openId, householdId, fileId) {
  const settings = await security.getSettings()
  security.assertFeature(settings, 'uploads')
  return security.reserveDaily({ feature: 'ocr', openId, householdId, settings, receiptTicket: uploads.receiptTicket(fileId) })
}

async function scanReceipt(openId, householdId, event) {
  let lines = Array.isArray(event.lines) ? event.lines.map(normalizeReceiptLine).filter(Boolean).slice(0, 120) : []
  let quota = null
  if (!lines.length) {
    const fileID = safeText(event.fileID, '', 240)
    if (!isCallerUpload(fileID, openId, 'receipt')) throw new Error('小票图片不属于当前用户或上传路径已失效')
    try {
      if (!cloud.openapi || !cloud.openapi.ocr || !cloud.openapi.ocr.printedText) throw new Error('当前云环境未开启 OCR 云调用')
      quota = await reserveReceiptScan(openId, householdId, fileID)
      const { buffer, contentType } = await uploads.validate(fileID, openId, householdId, 'receipt')
      const ocrResult = await cloud.openapi.ocr.printedText({
        type: 'photo',
        img: {
          contentType,
          value: buffer,
        },
      })
      lines = extractOcrLines(ocrResult)
    } finally {
      await uploads.removeReceipt(fileID, openId)
    }
  }

  const candidates = buildReceiptCandidates(lines)

  return {
    lines,
    candidates,
    debug: {
      lineCount: lines.length,
      candidateCount: candidates.length,
      quota,
    },
  }
}

function canonicalIngredientIdForItem(item) {
  const normalizedName = String(item && item.name || '').trim().replace(/\s+/g, '')
  return INGREDIENT_PROFILE_ID_BY_NAME[normalizedName] || safeText(item && item.ingredientId, '', 120)
}

function pantryIngredientMatches(item, ingredientId) {
  return item && (item.ingredientId === ingredientId || canonicalIngredientIdForItem(item) === ingredientId)
}

// Mirrors client availability: explicit expiry blocks matching, while advisory dates remain informational.
function pantryItemIsUsable(item) {
  const expiryDate = safeDate(item && (item.labelExpiryDate || item.expireDate))
  return item && item.category !== 'seasoning' && (!expiryDate || expiryDate >= todayText())
}

function pantryContainsIngredient(pantry, ingredient) {
  const name = pantryNameKey(ingredient && ingredient.name)
  return pantry.some((item) => pantryItemIsUsable(item) && (pantryIngredientMatches(item, ingredient.ingredientId) || pantryNameKey(item.name) === name))
}

// Purchase intake de-duplicates only the same ingredient on the same intake date.
function pantryContainsBatch(pantry, ingredient, stockedAt) {
  const name = pantryNameKey(ingredient && ingredient.name)
  const date = safeDate(stockedAt)
  return pantry.some((item) => item.category !== 'seasoning'
    && (pantryIngredientMatches(item, ingredient.ingredientId) || pantryNameKey(item.name) === name)
    && safeDate(item.stockedAt) === date)
}

function pantryNameKey(name) {
  const normalizedName = safeText(name, '', 40).replace(/\s+/g, '')
  return PANTRY_NAME_ALIASES[normalizedName] || normalizedName
}

function isEssentialIngredient(ingredient) {
  return ingredient[2] !== 'seasoning' && !['小葱', '葱', '香葱', '大葱', '生姜', '姜', '姜块', '大蒜', '蒜', '蒜头'].includes(ingredient[1])
}

function ingredientCalories(ingredient) {
  if (!Array.isArray(ingredient)) return 0
  const name = safeText(ingredient[1], '', 30)
  const category = ingredient[2]
  const quantity = safeNumber(ingredient[3], 0, 100000)
  const unit = ingredient[4]
  if (!quantity) return 0
  if (['个', '根', '颗', '盒', '瓶'].includes(unit)) {
    if (name.includes('蛋')) return quantity * 75
    if (name.includes('玉米')) return quantity * 110
    if (/(饺子|馄饨)皮/.test(name)) return quantity * 25
    if (name.includes('牛奶') || name.includes('酸奶')) return quantity * 120
    return quantity * (category === 'fruit' ? 70 : category === 'staple' ? 100 : 45)
  }
  const grams = quantity * (unit === '千克' || unit === '升' ? 1000 : unit === '斤' ? 500 : 1)
  let density = 0.35
  // “油麦菜”, “酱油” and “蚝油” contain the character for oil without being cooking fat.
  if (/油/.test(name) && !/油麦|油菜|油豆|酱油|蚝油/.test(name)) density = 9
  else if (/花生|芝麻|松子|坚果/.test(name)) density = 6
  else if (/糖|蜂蜜/.test(name)) density = 4
  else if (/大米|面粉|面条|粉丝|燕麦|面包/.test(name)) density = 3.5
  else if (/五花肉|香肠|腊肉|培根/.test(name)) density = 4
  else if (/猪肉|牛肉|羊肉|排骨/.test(name)) density = 2.5
  else if (/鸡|鸭/.test(name)) density = 2
  else if (/蛋/.test(name)) density = 1.45
  else if (/豆腐干|香干|豆干/.test(name)) density = 1.6
  else if (/豆腐/.test(name)) density = 0.8
  else if (/鱼|虾|蟹|贝/.test(name) || category === 'aquatic') density = 1.2
  else if (category === 'dairy') density = 0.75
  else if (category === 'staple') density = 1.1
  else if (category === 'meat') density = 2.2
  else if (category === 'seasoning') density = 0.5
  return grams * density
}

// Supplies a rounded per-serving estimate when the public catalog has no curated calorie value.
function recipeCalories(recipe) {
  const curated = safeNumber(recipe.calories, 0, 5000)
  if (curated > 0) return { calories: Math.round(curated), caloriesEstimated: false }
  const total = (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).reduce((sum, ingredient) => sum + ingredientCalories(ingredient), 0)
  const perServing = total / Math.max(1, safeNumber(recipe.base, 2, 20))
  return { calories: Math.max(10, Math.min(5000, Math.round(perServing / 10) * 10)), caloriesEstimated: true }
}

function publicRecipe(recipe, custom = false, householdImage = null) {
  const lightMeal = custom ? null : lightMealFields(recipe)
  // A light recipe never falls back to the rough estimate, which would look like a reviewed figure.
  const calorieData = lightMeal ? { calories: lightMeal.nutrition ? lightMeal.nutrition.energyKcal : 0, caloriesEstimated: true } : recipeCalories(recipe)
  const catalogImageFileId = safeText(recipe.imageFileId, '', 300)
  const householdImageFileId = safeText(householdImage && householdImage.imageFileId, '', 300)
  return {
    id: recipe._id,
    name: recipe.name,
    time: recipe.time,
    ...calorieData,
    ...lightMeal,
    imageFileId: householdImageFileId || catalogImageFileId,
    catalogImageFileId,
    hasHouseholdImage: Boolean(householdImageFileId),
    theme: recipe.theme,
    base: recipe.base,
    ingredients: recipe.ingredients,
    steps: Array.isArray(recipe.steps) ? recipe.steps : [],
    custom,
  }
}

async function listRecipes(householdId) {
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

  const customResult = await customRecipeCollection.where({ householdId }).orderBy('updatedAt', 'desc').limit(100).get()
  const householdImageResult = await householdRecipeImageCollection.where({ householdId }).limit(100).get()
  const householdImages = new Map(householdImageResult.data.map((item) => [item.recipeId, item]))
  const publicRecipes = data.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)).map((recipe) => publicRecipe(recipe, false, householdImages.get(recipe._id)))
  const customRecipes = customResult.data.map((recipe) => publicRecipe(recipe, true))
  return customRecipes.concat(publicRecipes)
}

function sanitizeRecipeIngredient(ingredient, index) {
  if (!Array.isArray(ingredient)) return null
  const name = safeText(ingredient[1], '', 30)
  const unit = VALID_UNITS.includes(ingredient[4]) ? ingredient[4] : ''
  const amount = safeNumber(ingredient[3], 0, 100000)
  if (!name || !unit || amount <= 0) return null
  return [
    safeText(ingredient[0], `custom:${name}:${unit}:${index}`, 120),
    name,
    VALID_CATEGORIES.includes(ingredient[2]) ? ingredient[2] : 'other',
    amount,
    unit,
  ]
}

function isLegacyRecipeImage(fileId) {
  const path = cloudFilePath(fileId)
  if (!path.startsWith('recipe-images/')) return false
  const fileName = path.slice('recipe-images/'.length)
  return Boolean(fileName && !fileName.includes('/') && !fileName.includes('..') && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}$/.test(fileName))
}

// Private recipes are closed since 2.2.0. Listing, saving and deleting them stays only for phones still on 2.1.0.
// Validates a household recipe before it is written; imageFileId has already passed cloud-file checks.
function sanitizeCustomRecipe(payload = {}, imageFileId = '') {
  const name = safeText(payload.name, '', 30)
  const ingredients = Array.isArray(payload.ingredients) ? payload.ingredients.slice(0, 50).map(sanitizeRecipeIngredient).filter(Boolean) : []
  const steps = Array.isArray(payload.steps) ? payload.steps.slice(0, 20).map((step) => safeText(step, '', 200)).filter(Boolean) : []
  if (!name) throw new Error('请填写餐谱名称')
  if (!ingredients.length) throw new Error('请至少填写一种食材')
  if (!steps.length) throw new Error('请至少填写一个做法步骤')
  return {
    name,
    time: Math.min(600, Math.max(1, Math.round(safeNumber(payload.time, 30, 600)))),
    calories: Math.round(safeNumber(payload.calories, 0, 5000)),
    imageFileId,
    theme: 'custom',
    base: Math.min(20, Math.max(1, Math.round(safeNumber(payload.base, 2, 20)))),
    ingredients,
    steps,
  }
}

// Deletes a recipe image only when its stored uploader namespace matches; legacy flat paths are DB-trusted only.
async function removeCloudFile(fileId, ownerOpenId = '', allowLegacy = false) {
  if (!isCallerUpload(fileId, ownerOpenId, 'recipe-image') && !(allowLegacy && isLegacyRecipeImage(fileId))) return
  try {
    await cloud.deleteFile({ fileList: [fileId] })
  } catch (error) {
    console.warn('delete custom recipe image failed', error)
  }
}

function householdRecipeImageId(householdId, recipeId) {
  return `${householdId}_${recipeId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 240)
}

// Saves one family-visible image override for a public recipe and removes the replaced cloud file.
async function saveHouseholdRecipeImage(householdId, openId, recipeIdInput, imageFileIdInput) {
  const recipeId = safeText(recipeIdInput, '', 120)
  if (!recipeId || !imageFileIdInput) throw new Error('请选择要上传的做菜图片')
  const imageFileId = (await uploads.validate(safeText(imageFileIdInput, '', 300), openId, householdId, 'recipe-image')).fileId
  let recipe = null
  try {
    recipe = (await recipeCollection.doc(recipeId).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  if (!recipe || recipe.published !== true) throw new Error('公共菜谱不存在')
  const documentId = householdRecipeImageId(householdId, recipeId)
  let previous = null
  try {
    previous = (await householdRecipeImageCollection.doc(documentId).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  await householdRecipeImageCollection.doc(documentId).set({
    data: { householdId, recipeId, imageFileId, imageUploadedByOpenId: openId, updatedByOpenId: openId, updatedAt: db.serverDate() },
  })
  if (previous && previous.imageFileId && previous.imageFileId !== imageFileId) {
    await removeCloudFile(previous.imageFileId, previous.imageUploadedByOpenId, !previous.imageUploadedByOpenId)
  }
  return { recipeId, imageFileId, catalogImageFileId: safeText(recipe.imageFileId, '', 300), hasHouseholdImage: true }
}

// Removes the family's public-recipe image and restores the catalog image for every member.
async function deleteHouseholdRecipeImage(householdId, recipeIdInput) {
  const recipeId = safeText(recipeIdInput, '', 120)
  if (!recipeId) throw new Error('请选择公共菜谱')
  const documentId = householdRecipeImageId(householdId, recipeId)
  let previous = null
  try {
    previous = (await householdRecipeImageCollection.doc(documentId).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  if (!previous || previous.householdId !== householdId) throw new Error('家庭图片不存在')
  await householdRecipeImageCollection.doc(documentId).remove()
  await removeCloudFile(previous.imageFileId, previous.imageUploadedByOpenId, !previous.imageUploadedByOpenId)
  let recipe = null
  try {
    recipe = (await recipeCollection.doc(recipeId).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  return { recipeId, imageFileId: safeText(recipe && recipe.imageFileId, '', 300), catalogImageFileId: safeText(recipe && recipe.imageFileId, '', 300), hasHouseholdImage: false }
}

// Creates or updates a recipe that is visible only inside the current household.
async function saveCustomRecipe(householdId, openId, payload = {}) {
  const requestedId = safeText(payload.id, '', 120)
  const id = requestedId || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  let previous = null
  if (requestedId) {
    try {
      previous = (await customRecipeCollection.doc(id).get()).data
    } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    if (!previous || previous.householdId !== householdId) throw new Error('自定义餐谱不存在')
  }
  const requestedImageFileId = safeText(payload.imageFileId, '', 300)
  const keepsPreviousImage = Boolean(previous && requestedImageFileId && requestedImageFileId === previous.imageFileId)
  const imageFileId = keepsPreviousImage
    ? previous.imageFileId
    : requestedImageFileId ? (await uploads.validate(requestedImageFileId, openId, householdId, 'recipe-image')).fileId : ''
  const imageUploadedByOpenId = keepsPreviousImage ? previous.imageUploadedByOpenId || '' : imageFileId ? openId : ''
  const clean = sanitizeCustomRecipe(payload, imageFileId)
  await customRecipeCollection.doc(id).set({
    data: {
      ...clean,
      householdId,
      imageUploadedByOpenId,
      createdByOpenId: previous && previous.createdByOpenId || openId,
      createdAt: previous && previous.createdAt || db.serverDate(),
      updatedByOpenId: openId,
      updatedAt: db.serverDate(),
    },
  })
  if (previous && previous.imageFileId && previous.imageFileId !== clean.imageFileId) {
    await removeCloudFile(previous.imageFileId, previous.imageUploadedByOpenId, !previous.imageUploadedByOpenId)
  }
  return publicRecipe({ _id: id, ...clean }, true)
}

// Deletes only recipes owned by the current household and cleans up their image.
async function deleteCustomRecipe(householdId, openId, idInput) {
  const id = safeText(idInput, '', 120)
  if (!id) throw new Error('请选择要删除的餐谱')
  let recipe = null
  try {
    recipe = (await customRecipeCollection.doc(id).get()).data
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  if (!recipe || recipe.householdId !== householdId) throw new Error('自定义餐谱不存在')
  await customRecipeCollection.doc(id).remove()
  const wishResult = await mealWishes.where({ householdId, recipeId: id }).limit(100).get()
  for (const wish of wishResult.data) await mealWishes.doc(wish._id).remove()
  const state = await readState(householdId)
  if (state && state.selectedIds.includes(id)) {
    state.selectedIds = state.selectedIds.filter((recipeId) => recipeId !== id)
    await writeState(householdId, state, openId)
  }
  await removeCloudFile(recipe.imageFileId, recipe.imageUploadedByOpenId, !recipe.imageUploadedByOpenId)
  return { id }
}

async function resolveHouseholdId(openId) {
  try {
    const result = await householdMembers.doc(openId).get()
    if (result.data && result.data.status === 'active' && result.data.householdId) return result.data.householdId
  } catch (error) {
    if (!isMissingDocument(error)) throw error
  }
  return openId
}

async function readState(householdId) {
  try {
    const result = await states.doc(householdId).get()
    return sanitizeState(result.data)
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

async function writeState(householdId, state, actorOpenId = '') {
  const clean = sanitizeState(state)
  clean.version += 1
  await states.doc(householdId).set({
    data: {
      ...clean,
      householdId,
      updatedByOpenId: actorOpenId,
      updatedAt: db.serverDate(),
    },
  })
  return clean
}

// Applies only changed entities, so unrelated family edits survive. The operation record is written in the same
// transaction, so a patch that is sent again after a lost reply never counts twice.
async function applyHouseholdPatch(householdId, actorOpenId, patchInput, operationIdInput) {
  const operationId = safeText(operationIdInput, '', 80)
  if (!operationId) throw new Error('同步记录编号无效')
  const recordId = crypto.createHash('sha256').update(`patch:${householdId}:${actorOpenId}:${operationId}`).digest('hex')
  const patch = sanitizePatch(patchInput)
  const changedCount = patch.pantryUpserts.length + patch.pantryDeletes.length + patch.shoppingUpserts.length + patch.shoppingDeletes.length + patch.selectedAdds.length + patch.selectedDeletes.length + (Object.prototype.hasOwnProperty.call(patch, 'servings') ? 1 : 0)
  return db.runTransaction(async (transaction) => {
    const stateRef = transaction.collection('kitchen_states').doc(householdId)
    const operationRef = transaction.collection('kitchen_operations').doc(recordId)
    const read = async (reference) => {
      try {
        return (await reference.get()).data || null
      } catch (error) {
        if (isMissingDocument(error)) return null
        throw error
      }
    }
    const recorded = await read(operationRef)
    const stored = await read(stateRef)
    const current = stored ? sanitizeState(stored) : defaultState()
    if (recorded) return { state: current, duplicate: true }
    const next = applyPatchToState(current, patch)
    next.version = Math.max(Number(current.version || 1) + 1, Number(next.version || 1))
    await stateRef.set({ data: { ...next, householdId, updatedByOpenId: actorOpenId, updatedAt: db.serverDate() } })
    await operationRef.set({ data: { householdId, actorOpenId, operationId, version: next.version, createdAt: db.serverDate() } })
    await transaction.collection('operation_logs').doc(`patch_${recordId}`).set({
      data: { householdId, actorOpenId, action: 'kitchen_updated', detail: `更新了 ${changedCount || 1} 项厨房数据`, createdAt: db.serverDate() },
    })
    return { state: next, duplicate: false }
  })
}

async function getRecipesByIds(householdId, ids) {
  if (!ids.length) return []
  const result = await recipeCollection.where({
    _id: command.in(ids.slice(0, 50)),
    published: true,
  }).get()
  const customResult = await customRecipeCollection.where({
    _id: command.in(ids.slice(0, 50)),
    householdId,
  }).get()
  return result.data.concat(customResult.data).map((recipe) => ({ ...recipe, id: recipe._id }))
}

async function generateShopping(householdId, state, actorOpenId = '') {
  const recipes = await getRecipesByIds(householdId, state.selectedIds)
  const merged = {}
  const manualItems = state.shopping.filter((item) => String(item.id).startsWith('manual-shopping-'))

  recipes.forEach((recipe) => recipe.ingredients.filter(isEssentialIngredient).forEach((ingredient) => {
    if (pantryContainsIngredient(state.pantry, { ingredientId: ingredient[0], name: ingredient[1] })) return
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

  const generatedItems = Object.values(merged)
    .map((item) => ({
      ...item,
      purchaseQuantity: item.requiredQuantity,
    }))
    .filter((item) => item.purchaseQuantity > 0.001)
  state.shopping = generatedItems.concat(manualItems)

  return writeState(householdId, state, actorOpenId)
}

// Creates the expense collection on first use, so an update needs no manual database step.
async function withExpenses(run) {
  try {
    return await run()
  } catch (error) {
    if (!isMissingCollection(error)) throw error
  }
  try { await db.createCollection('kitchen_expenses') } catch (error) { console.warn('create expense collection skipped', error) }
  return run()
}

// Adds bought food to the pantry as today's batches; seasonings and food already stocked today are skipped.
function stockPurchased(state, purchased, stockedAt, recordId) {
  let added = 0
  purchased.filter((item) => item.category !== 'seasoning').forEach((item, index) => {
    if (pantryContainsBatch(state.pantry, item, stockedAt)) return
    const profile = storageDefaultFor(item.name)
    state.pantry.push({
      id: `purchase-${recordId.slice(0, 20)}-${index}`,
      ingredientId: item.ingredientId,
      name: item.name,
      category: item.category,
      quantity: safeNumber(item.purchaseQuantity, 1, 100000) || 1,
      unit: VALID_UNITS.includes(item.unit) ? item.unit : '个',
      stockedAt,
      storageMethod: profile ? profile.method : ['staple', 'snack', 'herb'].includes(item.category) ? 'room' : 'fridge',
      storageAdviceId: profile && profile.id || '',
      recommendedUseBy: profile && Number.isFinite(profile.days) ? addDays(stockedAt, profile.days) : '',
      labelExpiryDate: '',
      productionDate: '',
      shelfLifeValue: 0,
      shelfLifeUnit: '',
      expiryReminderIgnored: false,
    })
    added += 1
  })
  return added
}

// Crosses off the ticked rows, optionally stocks them, and records the cost in one transaction.
// The record ID comes from the operation ID, so a phone that lost the reply can safely ask again. A later try may
// correct the amount; the try number keeps an earlier request that arrives late from undoing that.
async function completePurchase(householdId, options = {}, actorOpenId = '') {
  const operationId = safeText(options.operationId, '', 100)
  if (!operationId) throw new Error('采购记录编号无效')
  const amountCents = parseAmountCents(options.amount)
  const attempt = Number.isSafeInteger(options.attempt) && options.attempt > 0 ? options.attempt : 0
  const recordId = crypto.createHash('sha256').update(`purchase:${householdId}:${actorOpenId}:${operationId}`).digest('hex')
  const actor = (await users.doc(actorOpenId).get()).data
  const actorName = safeText(actor && actor.nickname, '', 20) || '家庭成员'
  const today = todayText()
  await withExpenses(() => expenses.limit(1).get())
  return db.runTransaction(async (transaction) => {
    const stateRef = transaction.collection('kitchen_states').doc(householdId)
    const expenseRef = transaction.collection('kitchen_expenses').doc(recordId)
    const state = sanitizeState((await stateRef.get()).data)
    let recorded = null
    try {
      recorded = (await expenseRef.get()).data
    } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    if (recorded) {
      if (attempt > Number(recorded.attempt || 0) && amountCents !== recorded.amountCents) await expenseRef.update({ data: { amountCents, attempt } })
      return { state, completed: recorded.completed, added: recorded.added, names: recorded.names }
    }

    const purchased = state.shopping.filter((item) => item.checked)
    if (!sameFingerprint(options.fingerprint, purchaseFingerprint(state.shopping))) throw new Error('勾选的食材已变化，请核对后重新填写')
    if (!purchased.length) throw new Error('请先勾选已经买到的食材')
    const added = options.addToPantry === true ? stockPurchased(state, purchased, today, recordId) : 0
    state.shopping = state.shopping.filter((item) => !item.checked)
    state.version += 1
    const completed = purchased.length
    const names = purchased.map((item) => item.name)
    await stateRef.set({ data: { ...state, householdId, updatedByOpenId: actorOpenId, updatedAt: db.serverDate() } })
    await expenseRef.set({
      data: { householdId, actorOpenId, actorName, type: 'purchase', amountCents, attempt, dateKey: today, names, completed, added, createdAt: db.serverDate() },
    })
    await transaction.collection('family_activities').doc(`purchase_${recordId}`).set({
      data: {
        householdId,
        actorOpenId,
        actorName,
        type: 'purchase_completed',
        detail: `${names.slice(0, 3).join('、')}${names.length > 3 ? `等${names.length}样` : ''}`,
        createdAt: db.serverDate(),
      },
    })
    return { state, completed, added, names }
  })
}

async function cookSelected(householdId, state, actorOpenId = '') {
  state.selectedIds = []
  return writeState(householdId, state, actorOpenId)
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }

  try {
    await security.guard(OPENID, 'kitchen', event.action, event)
    const readActions = ['bootstrap', 'expenseReport', 'expenseRecords']
    const writeActions = ['saveState', 'applyPatch', 'resetState', 'generateShopping', 'completePurchase', 'cookSelected', 'createUploadPath', 'scanReceipt', 'saveCustomRecipe', 'deleteCustomRecipe', 'saveHouseholdRecipeImage', 'deleteHouseholdRecipeImage']
    if (readActions.includes(event.action)) await requirePermission(OPENID, 'kitchen:read')
    else if (writeActions.includes(event.action)) await requirePermission(OPENID, 'kitchen:write')

    const householdId = await resolveHouseholdId(OPENID)
    if (['completePurchase', 'expenseReport', 'expenseRecords'].includes(event.action) && event.householdId && event.householdId !== householdId) throw new Error('家庭厨房已切换，请刷新后重试')

    if (event.action === 'expenseReport') {
      return { success: true, data: await withExpenses(() => expenseReport(db, householdId, event.options)) }
    }

    if (event.action === 'expenseRecords') {
      return { success: true, data: await withExpenses(() => expenseRecords(db, householdId, event.options)) }
    }

    if (event.action === 'createUploadPath') {
      return { success: true, data: await createUploadPath(OPENID, householdId, event.kind, event.extension) }
    }

    if (event.action === 'bootstrap') {
      let state = await readState(householdId)
      if (!state) state = await writeState(householdId, event.initialState || defaultState(), OPENID)
      return { success: true, data: { householdId, state, recipes: await listRecipes(householdId) } }
    }

    if (event.action === 'saveState') {
      return { success: true, data: await writeState(householdId, event.state, OPENID) }
    }

    if (event.action === 'applyPatch') {
      if (event.householdId && safeText(event.householdId, '', 120) !== householdId) throw new Error('家庭厨房已切换，请刷新后重试')
      return { success: true, data: await applyHouseholdPatch(householdId, OPENID, event.patch, event.operationId) }
    }

    if (event.action === 'resetState') {
      return { success: true, data: await writeState(householdId, defaultState(), OPENID) }
    }

    if (event.action === 'scanReceipt') {
      return { success: true, data: await scanReceipt(OPENID, householdId, event) }
    }

    if (event.action === 'saveCustomRecipe') {
      return { success: true, data: await saveCustomRecipe(householdId, OPENID, event.payload) }
    }

    if (event.action === 'deleteCustomRecipe') {
      return { success: true, data: await deleteCustomRecipe(householdId, OPENID, event.id) }
    }

    if (event.action === 'saveHouseholdRecipeImage') {
      return { success: true, data: await saveHouseholdRecipeImage(householdId, OPENID, event.recipeId, event.imageFileId) }
    }

    if (event.action === 'deleteHouseholdRecipeImage') {
      return { success: true, data: await deleteHouseholdRecipeImage(householdId, event.recipeId) }
    }

    const state = await readState(householdId)
    if (!state) throw new Error('厨房数据尚未初始化')

    if (event.action === 'generateShopping') {
      return { success: true, data: await generateShopping(householdId, state, OPENID) }
    }

    if (event.action === 'completePurchase') {
      return { success: true, data: await completePurchase(householdId, event.options || {}, OPENID) }
    }

    if (event.action === 'cookSelected') {
      return { success: true, data: await cookSelected(householdId, state, OPENID) }
    }

    throw new Error('不支持的厨房操作')
  } catch (error) {
    console.error('kitchen function failed', error)
    return { success: false, message: error.message || '厨房云服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
