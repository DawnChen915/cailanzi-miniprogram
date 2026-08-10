const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')
const { householdStore } = require('./household-store')
const { preferenceStore } = require('./preference-store')
const { ingredientIconPath } = require('../utils/ingredient-icons')

const CLOUD_REFRESH_INTERVAL_MS = 60 * 1000

const STORE_KEY = 'cailanzi-mini-kitchen-v3'
const DIRTY_KEY = 'cailanzi-mini-kitchen-dirty-v2'
const PATCH_KEY = 'cailanzi-mini-kitchen-patch-v1'

const categories = {
  vegetable: { label: '蔬菜', emoji: '🥬' },
  fruit: { label: '水果', emoji: '🍎' },
  meat: { label: '肉类', emoji: '🥩' },
  dairy: { label: '蛋奶', emoji: '🥚' },
  staple: { label: '主食', emoji: '🍚' },
  seasoning: { label: '调味', emoji: '🧂' },
  herb: { label: '药材', emoji: '🌿' },
  aquatic: { label: '水产', emoji: '🐟' },
  other: { label: '其他', emoji: '🧺' },
}

const categoryOrder = ['vegetable', 'fruit', 'meat', 'dairy', 'staple', 'seasoning', 'herb', 'aquatic', 'other']
const units = ['克', '千克', '斤', '毫升', '升', '个', '根', '颗', '盒', '瓶']
const locationOptions = [
  { id: 'fridge', label: '冷藏' },
  { id: 'freezer', label: '冷冻' },
  { id: 'room', label: '常温' },
]
const ingredientAliases = {
  番茄: '西红柿',
  番茄果: '西红柿',
  青菜: '小青菜',
  生菜球: '生菜',
  葱: '小葱',
  蒜: '大蒜',
  姜: '生姜',
  五花: '五花肉',
  鸡腿: '鸡腿肉',
  鸡蛋类: '鸡蛋',
}

// Defines safe count-to-weight estimates only for ingredients with a meaningful household count unit.
const ingredientUnitProfiles = {
  tomato: { names: ['西红柿', '番茄'], countUnit: '个', gramsPerUnit: 200 },
  potato: { names: ['土豆'], countUnit: '个', gramsPerUnit: 200 },
  onion: { names: ['洋葱'], countUnit: '个', gramsPerUnit: 250 },
  pepper: { names: ['青椒', '青红椒', '彩椒'], countUnit: '个', gramsPerUnit: 120 },
  carrot: { names: ['胡萝卜'], countUnit: '根', gramsPerUnit: 150 },
  cucumber: { names: ['黄瓜'], countUnit: '根', gramsPerUnit: 200 },
  eggplant: { names: ['茄子'], countUnit: '根', gramsPerUnit: 300 },
  zucchini: { names: ['西葫芦'], countUnit: '根', gramsPerUnit: 300 },
  'bitter-melon': { names: ['苦瓜'], countUnit: '根', gramsPerUnit: 300 },
  corn: { names: ['玉米'], countUnit: '根', gramsPerUnit: 250 },
}

const ingredientProfileIdByName = Object.entries(ingredientUnitProfiles).reduce((result, [ingredientId, profile]) => {
  profile.names.forEach((name) => { result[ingredientNameKey(name)] = ingredientId })
  return result
}, {})

const ingredientCategoryKeywords = [
  { category: 'herb', words: ['药材', '枸杞', '红枣', '党参', '黄芪', '当归', '莲子', '百合', '茯苓', '淮山', '陈皮', '甘草', '西洋参', '人参'] },
  { category: 'fruit', words: ['水果', '苹果', '香蕉', '橙子', '橘子', '柑', '葡萄', '草莓', '蓝莓', '西瓜', '哈密瓜', '猕猴桃', '火龙果', '芒果', '菠萝', '凤梨', '桃', '梨', '柚子', '樱桃', '山竹', '荔枝', '龙眼', '鲜枣'] },
]

const perishableCategories = ['vegetable', 'fruit', 'meat', 'dairy', 'aquatic']

const quickPantryItems = [
  { id: 'quick-egg', name: '鸡蛋', quantity: 6, unit: '个', category: 'dairy', location: 'fridge', threshold: 2 },
  { id: 'quick-tomato', name: '西红柿', quantity: 500, unit: '克', category: 'vegetable', location: 'fridge', threshold: 100 },
  { id: 'quick-potato', name: '土豆', quantity: 500, unit: '克', category: 'vegetable', location: 'room', threshold: 100 },
  { id: 'quick-pepper', name: '青椒', quantity: 300, unit: '克', category: 'vegetable', location: 'fridge', threshold: 100 },
  { id: 'quick-pork', name: '猪肉', quantity: 500, unit: '克', category: 'meat', location: 'freezer', threshold: 100 },
  { id: 'quick-chicken', name: '鸡腿肉', quantity: 500, unit: '克', category: 'meat', location: 'freezer', threshold: 100 },
  { id: 'quick-rice', name: '大米', quantity: 2, unit: '千克', category: 'staple', location: 'room', threshold: 0.5 },
  { id: 'quick-oil', name: '食用油', quantity: 1, unit: '升', category: 'seasoning', location: 'room', threshold: 0.2 },
  { id: 'quick-soy', name: '生抽', quantity: 500, unit: '毫升', category: 'seasoning', location: 'room', threshold: 100 },
  { id: 'quick-garlic', name: '大蒜', quantity: 200, unit: '克', category: 'vegetable', location: 'room', threshold: 50 },
  { id: 'quick-onion', name: '洋葱', quantity: 500, unit: '克', category: 'vegetable', location: 'room', threshold: 100 },
  { id: 'quick-lettuce', name: '生菜', quantity: 300, unit: '克', category: 'vegetable', location: 'fridge', threshold: 100 },
].map((item) => ({ ...item, iconPath: ingredientIconPath(item.name) }))

function categoryEmoji(category) {
  return (categories[category] || categories.other).emoji
}

// Recognizes categories that are not represented in the recipe catalog, such as fruit and medicinal herbs.
function categoryFromIngredientName(name) {
  const normalizedName = String(name || '').trim()
  const matched = ingredientCategoryKeywords.find((item) => item.words.some((word) => normalizedName.includes(word)))
  return matched ? matched.category : ''
}

function dateAfter(days) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function defaultState() {
  return { pantry: [], shopping: [], selectedIds: [], servings: 2, version: 1 }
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
    unitWeight: safeNumber(item && item.unitWeight, 0, 10000),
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

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function collectionPatch(before = [], after = []) {
  const beforeMap = new Map(before.map((item) => [item.id, item]))
  const afterMap = new Map(after.map((item) => [item.id, item]))
  return {
    upserts: after.filter((item) => !beforeMap.has(item.id) || !sameValue(beforeMap.get(item.id), item)).map(clone),
    deletes: before.filter((item) => !afterMap.has(item.id)).map((item) => item.id),
  }
}

// Builds an entity-level patch so family members do not overwrite unrelated rows.
function buildStatePatch(before, after) {
  const pantry = collectionPatch(before && before.pantry, after && after.pantry)
  const shopping = collectionPatch(before && before.shopping, after && after.shopping)
  const patch = {
    pantryUpserts: pantry.upserts,
    pantryDeletes: pantry.deletes,
    shoppingUpserts: shopping.upserts,
    shoppingDeletes: shopping.deletes,
  }
  if (!sameValue(before && before.selectedIds, after && after.selectedIds)) patch.selectedIds = (after.selectedIds || []).slice()
  if (Number(before && before.servings) !== Number(after && after.servings)) patch.servings = Number(after.servings)
  return patch
}

function patchEmpty(patch) {
  const count = (value) => Array.isArray(value) ? value.length : 0
  return !patch || (!count(patch.pantryUpserts) && !count(patch.pantryDeletes) && !count(patch.shoppingUpserts) && !count(patch.shoppingDeletes) && !Object.prototype.hasOwnProperty.call(patch, 'selectedIds') && !Object.prototype.hasOwnProperty.call(patch, 'servings'))
}

function mergeEntityPatch(firstUpserts = [], firstDeletes = [], nextUpserts = [], nextDeletes = []) {
  const upserts = new Map(firstUpserts.map((item) => [item.id, clone(item)]))
  const deletes = new Set(firstDeletes)
  nextDeletes.forEach((id) => { upserts.delete(id); deletes.add(id) })
  nextUpserts.forEach((item) => { deletes.delete(item.id); upserts.set(item.id, clone(item)) })
  return { upserts: Array.from(upserts.values()), deletes: Array.from(deletes) }
}

function mergeStatePatches(first, next) {
  if (!first) return next ? clone(next) : null
  if (!next) return clone(first)
  const pantry = mergeEntityPatch(first.pantryUpserts, first.pantryDeletes, next.pantryUpserts, next.pantryDeletes)
  const shopping = mergeEntityPatch(first.shoppingUpserts, first.shoppingDeletes, next.shoppingUpserts, next.shoppingDeletes)
  const merged = { pantryUpserts: pantry.upserts, pantryDeletes: pantry.deletes, shoppingUpserts: shopping.upserts, shoppingDeletes: shopping.deletes }
  if (Object.prototype.hasOwnProperty.call(next, 'selectedIds')) merged.selectedIds = next.selectedIds.slice()
  else if (Object.prototype.hasOwnProperty.call(first, 'selectedIds')) merged.selectedIds = first.selectedIds.slice()
  if (Object.prototype.hasOwnProperty.call(next, 'servings')) merged.servings = next.servings
  else if (Object.prototype.hasOwnProperty.call(first, 'servings')) merged.servings = first.servings
  return merged
}

function applyStatePatch(input, patch) {
  const state = normalizeState(input)
  if (!patch) return state
  const patchCollection = (items, upserts = [], deletes = []) => {
    const map = new Map(items.map((item) => [item.id, item]))
    deletes.forEach((id) => map.delete(id))
    upserts.forEach((item) => map.set(item.id, item))
    return Array.from(map.values())
  }
  state.pantry = patchCollection(state.pantry, patch.pantryUpserts, patch.pantryDeletes)
  state.shopping = patchCollection(state.shopping, patch.shoppingUpserts, patch.shoppingDeletes)
  if (Object.prototype.hasOwnProperty.call(patch, 'selectedIds')) state.selectedIds = patch.selectedIds.slice()
  if (Object.prototype.hasOwnProperty.call(patch, 'servings')) state.servings = patch.servings
  return normalizeState(state)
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

function ingredientUnitProfile(ingredientId) {
  return ingredientUnitProfiles[ingredientId] || null
}

function canonicalIngredientIdForItem(item) {
  const profileId = ingredientProfileIdByName[ingredientNameKey(item && item.name)]
  return profileId || safeText(item && item.ingredientId, '', 120)
}

function ingredientUnitsCompatible(ingredientId, leftUnit, rightUnit) {
  if (dimension(leftUnit) === dimension(rightUnit)) return true
  const profile = ingredientUnitProfile(ingredientId)
  if (!profile) return false
  return (leftUnit === profile.countUnit && dimension(rightUnit) === 'mass')
    || (rightUnit === profile.countUnit && dimension(leftUnit) === 'mass')
}

function effectiveUnitWeight(ingredientId, unit, override = 0) {
  const profile = ingredientUnitProfile(ingredientId)
  if (!profile || profile.countUnit !== unit) return 0
  const customWeight = Number(override)
  return Number.isFinite(customWeight) && customWeight > 0 ? Math.min(10000, customWeight) : profile.gramsPerUnit
}

// Converts same-dimension units exactly and supported count units through ingredient-specific estimates.
function convertIngredientQuantity(quantity, from, to, ingredientId, unitWeight = 0) {
  if (dimension(from) === dimension(to)) return convert(quantity, from, to)
  const profile = ingredientUnitProfile(ingredientId)
  if (!profile) return NaN
  const gramsPerUnit = effectiveUnitWeight(ingredientId, profile.countUnit, unitWeight)
  if (from === profile.countUnit && dimension(to) === 'mass') return convert(Number(quantity) * gramsPerUnit, '克', to)
  if (dimension(from) === 'mass' && to === profile.countUnit) return base(quantity, from) / gramsPerUnit
  return NaN
}

function pantryIngredientMatches(item, ingredientId) {
  return item && (item.ingredientId === ingredientId || canonicalIngredientIdForItem(item) === ingredientId)
}

function pantryEstimateText(item) {
  const ingredientId = canonicalIngredientIdForItem(item)
  const gramsPerUnit = effectiveUnitWeight(ingredientId, item && item.unit, item && item.unitWeight)
  return gramsPerUnit ? `1${item.unit}≈${Math.round(gramsPerUnit)}克` : ''
}

function fromBase(quantity, unit) {
  if (unit === '千克' || unit === '升') return quantity / 1000
  if (unit === '斤') return quantity / 500
  return quantity
}

function quantityText(quantity, unit) {
  const rounded = Math.round(Number(quantity) * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}${unit}`
}

function ingredientNameKey(name) {
  const text = String(name || '').trim().replace(/\s+/g, '')
  return ingredientAliases[text] || text
}

function stableCustomIngredientId(name, unit) {
  return `custom:${ingredientNameKey(name)}:${dimension(unit)}`
}

function ingredientNamesMatch(inputName, recipeName) {
  const inputKey = ingredientNameKey(inputName)
  const recipeKey = ingredientNameKey(recipeName)
  return inputKey === recipeKey || (recipeKey.length >= 2 && inputKey.includes(recipeKey))
}

function defaultThreshold(unit) {
  if (unit === '克' || unit === '毫升') return 100
  if (unit === '千克' || unit === '斤' || unit === '升') return 0.2
  return 1
}

function adjustmentStep(unit) {
  if (unit === '克' || unit === '毫升') return 50
  if (unit === '千克' || unit === '斤' || unit === '升') return 0.1
  return 1
}

function isEssentialIngredient(ingredient) {
  return ingredient[2] !== 'seasoning' && !['小葱', '生姜', '大蒜'].includes(ingredientNameKey(ingredient[1]))
}

function ingredientAvailability(pantry, ingredient) {
  const required = ingredient.quantity
  const available = pantryAmount(pantry, ingredient.id, ingredient.unit)
  return {
    ...ingredient,
    available,
    short: Math.max(0, required - available),
    ratio: required > 0 ? Math.min(1, available / required) : 1,
  }
}

function receiptIngredientId(item) {
  return canonicalIngredientIdForItem(item) || `name:${ingredientNameKey(item && item.name)}`
}

// Builds a canonical key so count and weight forms of supported ingredients share one shopping row.
function receiptShoppingKey(item) {
  const ingredientId = receiptIngredientId(item)
  if (!ingredientId || ingredientId === 'name:') return ''
  const category = categoryOrder.includes(item && item.category) ? item.category : 'other'
  const unit = units.includes(item && item.unit) ? item.unit : '个'
  const profile = ingredientUnitProfile(ingredientId)
  const normalizedDimension = profile && (dimension(unit) === 'mass' || unit === profile.countUnit) ? 'mass' : dimension(unit)
  return `${ingredientId}:${category}:${normalizedDimension}`
}

function receiptShoppingBaseAmount(item) {
  const quantity = Number(item && (item.quantity !== undefined ? item.quantity : item.purchaseQuantity))
  const unit = units.includes(item && item.unit) ? item.unit : '个'
  const ingredientId = receiptIngredientId(item)
  if (!Number.isFinite(quantity) || quantity <= 0) return 0
  const profile = ingredientUnitProfile(ingredientId)
  if (profile && unit === profile.countUnit) return quantity * effectiveUnitWeight(ingredientId, unit, item && item.unitWeight)
  return base(quantity, unit)
}

function receiptShoppingFromBase(amount, item) {
  const unit = units.includes(item && item.unit) ? item.unit : '个'
  const ingredientId = receiptIngredientId(item)
  const profile = ingredientUnitProfile(ingredientId)
  if (profile && unit === profile.countUnit) return amount / effectiveUnitWeight(ingredientId, unit, item && item.unitWeight)
  return fromBase(amount, unit)
}

// Totals receipt quantities in base units so equivalent units can deduct the same shopping row.
function receiptShoppingAmounts(items = []) {
  return items.reduce((amounts, item) => {
    const key = receiptShoppingKey(item)
    if (!key) return amounts
    const quantity = receiptShoppingBaseAmount(item)
    if (!quantity) return amounts
    amounts[key] = (amounts[key] || 0) + quantity
    return amounts
  }, {})
}

function recipeMark(name) {
  return String(name || '菜').trim().slice(0, 1) || '菜'
}

// Returns presentation-only dish tags without changing recipe data or recommendation scoring.
function recipeTypeTags(recipe) {
  const name = String(recipe && recipe.name || '')
  const tags = ['home']
  if (Number(recipe && recipe.time) <= 30) tags.push('quick')
  if (/汤|羹|粥|煲|炖/.test(name)) tags.push('soup')
  if (/炒|烧|排骨|鸡|肉|鱼|虾|豆腐|茄|宫保|糖醋|红烧/.test(name)) tags.push('rice')
  return tags
}

function itemStatus(item) {
  if (item.expireDate) {
    const expireAt = new Date(`${item.expireDate}T23:59:59`).getTime()
    if (expireAt < Date.now()) return 'expired'
    const diff = Math.ceil((expireAt - Date.now()) / 86400000)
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
  return pantry.filter((item) => itemStatus(item) !== 'expired' && pantryIngredientMatches(item, ingredientId))
    .reduce((sum, item) => {
      const converted = convertIngredientQuantity(item.quantity, item.unit, unit, ingredientId, item.unitWeight)
      return sum + (Number.isFinite(converted) ? converted : 0)
    }, 0)
}

function matchRecipe(recipe, pantry, servings) {
  const needs = recipe.ingredients.map((ingredient) => ({
    id: ingredient[0],
    name: ingredient[1],
    category: ingredient[2],
    quantity: ingredient[3] * servings / recipe.base,
    unit: ingredient[4],
    essential: isEssentialIngredient(ingredient),
  })).map((need) => ingredientAvailability(pantry, need))
  const missing = needs.filter((need) => need.short > 0.001)
  const missingEssential = missing.filter((need) => need.essential)
  const missingSeasoning = missing.filter((need) => !need.essential)
  const totalWeight = needs.reduce((sum, need) => sum + (need.essential ? 3 : 1), 0)
  const stockedWeight = needs.reduce((sum, need) => sum + need.ratio * (need.essential ? 3 : 1), 0)
  const expiringIds = new Set(pantry.filter((item) => itemStatus(item) === 'expiring').map((item) => item.ingredientId))
  const ready = missingEssential.length === 0
  return {
    ...recipe,
    mark: recipeMark(recipe.name),
    typeTags: recipeTypeTags(recipe),
    ready,
    missingCount: missingEssential.length,
    missingSeasoningCount: missingSeasoning.length,
    percentage: totalWeight ? Math.round(stockedWeight / totalWeight * 100) : 100,
    usesExpiring: needs.some((need) => expiringIds.has(need.id)),
    missingText: missingEssential.length
      ? `还缺 ${missingEssential.slice(0, 2).map((need) => need.name).join('、')}${missingEssential.length > 2 ? `等${missingEssential.length}样` : ''}`
      : missingSeasoning.length
        ? `主料齐全，缺 ${missingSeasoning.slice(0, 2).map((need) => need.name).join('、')} 等调味`
        : '主料和调味都已齐全',
  }
}

// Combines practical kitchen fit with the current user's explicit and learned preferences.
function personalizedRecipe(recipe) {
  const meta = preferenceStore.recipeMeta(recipe)
  const household = householdStore.household || {}
  const wish = (household.mealWishes || []).find((item) => item.recipeId === recipe.id)
  const maxTime = Number(preferenceStore.data.preferredMaxTime || 45)
  const cookedAt = meta.lastCookedAt ? new Date(meta.lastCookedAt).getTime() : 0
  const recentlyCooked = cookedAt > 0 && Date.now() - cookedAt < 3 * 86400000
  const score = (recipe.ready ? 35 : 0)
    + (recipe.usesExpiring ? 25 : 0)
    + (meta.favorite ? 20 : 0)
    + (meta.liked ? 15 : 0)
    + Math.min(18, Number(wish && wish.count || 0) * 6)
    - (meta.disliked ? 30 : 0)
    - Number(recipe.missingCount || 0) * 10
    + (Number(recipe.time || 0) <= maxTime ? 8 : -10)
    + Math.min(12, Number(meta.cookedCount || 0) * 3)
    - (recentlyCooked ? 20 : 0)
  return { ...recipe, ...meta, recommendationScore: score, recentlyCooked, wantedByMe: Boolean(wish && wish.wantedByMe), wishCount: Number(wish && wish.count || 0), wishMembers: wish && wish.members || [] }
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
    this.receiptScanRequested = false
    this.quickSetupRequested = false
    this.lastCookState = null
    this.householdId = ''
    this.localBaseline = clone(this.state)
    this.pendingPatch = null
    this.loadingCloud = false
    this.lastCloudLoadAt = 0
  }

  init() {
    if (this.initialized) {
      if (!this.loadingCloud && Date.now() - this.lastCloudLoadAt > CLOUD_REFRESH_INTERVAL_MS) this.loadCloudData()
      return
    }
    this.initialized = true
    const saved = wx.getStorageSync(STORE_KEY)
    this.state = normalizeState(saved || defaultState())
    this.localBaseline = clone(this.state)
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
    const patch = buildStatePatch(this.localBaseline, this.state)
    if (!patchEmpty(patch)) this.pendingPatch = mergeStatePatches(this.pendingPatch, patch)
    this.localBaseline = clone(this.state)
    wx.setStorageSync(this.storeKey(), this.state)
    if (options.cloud !== false) {
      this.localDirty = true
      this.localRevision += 1
      wx.setStorageSync(this.dirtyKey(), true)
      if (this.pendingPatch) wx.setStorageSync(this.patchKey(), this.pendingPatch)
      this.queueCloudSave()
    }
    this.emit()
  }

  async loadCloudData() {
    if (this.loadingCloud) return
    this.loadingCloud = true
    this.setSync('connecting', '正在连接云端', '本地数据可继续使用')
    try {
      await authStore.init()
      const previousHouseholdId = this.householdId
      await householdStore.refresh()
      const household = householdStore.household
      if (householdStore.state === 'ready' && household && household.id && household.id !== this.householdId) {
        this.householdId = household.id
        const householdSaved = wx.getStorageSync(this.storeKey())
        const householdPatch = wx.getStorageSync(this.patchKey())
        if (householdSaved && typeof householdSaved === 'object') this.state = normalizeState(householdSaved)
        else if (previousHouseholdId) this.state = normalizeState(defaultState())
        this.pendingPatch = householdPatch && typeof householdPatch === 'object' ? householdPatch : null
        this.localDirty = Boolean(this.pendingPatch || wx.getStorageSync(this.dirtyKey()) || (!previousHouseholdId && this.localDirty))
        this.localBaseline = clone(this.state)
      }
      if (authStore.user && !authStore.hasPermission('kitchen:read')) throw new Error('当前账号没有厨房数据权限')
      const localState = clone(this.state)
      let shouldUploadLocal = this.localDirty
      const data = await callCloud('kitchen', 'bootstrap', { initialState: this.state })
      if (Array.isArray(data.recipes) && data.recipes.length) this.recipes = data.recipes
      if (data.householdId && this.householdId && data.householdId !== this.householdId) {
        wx.removeStorageSync(this.patchKey())
        wx.removeStorageSync(this.dirtyKey())
        this.householdId = data.householdId
        this.pendingPatch = null
        this.localDirty = false
        shouldUploadLocal = false
        wx.showToast({ title: '家庭已切换，已刷新库存', icon: 'none' })
      } else if (data.householdId) {
        this.householdId = data.householdId
      }
      this.cloudReady = true
      this.lastCloudLoadAt = Date.now()
      const remoteState = normalizeState(data.state || defaultState())
      if (shouldUploadLocal) {
        if (!this.pendingPatch) this.pendingPatch = buildStatePatch(remoteState, localState)
        this.state = applyStatePatch(remoteState, this.pendingPatch)
        this.localBaseline = clone(this.state)
        const beforeReconcile = clone(this.state)
        if (this.reconcilePantryIngredientIds()) {
          this.pendingPatch = mergeStatePatches(this.pendingPatch, buildStatePatch(beforeReconcile, this.state))
          this.localBaseline = clone(this.state)
        }
        this.emit()
        await this.saveCloudState()
        return
      }
      this.state = remoteState
      this.localBaseline = clone(this.state)
      const beforeReconcile = clone(this.state)
      const reconciled = this.reconcilePantryIngredientIds()
      if (reconciled) {
        this.pendingPatch = mergeStatePatches(this.pendingPatch, buildStatePatch(beforeReconcile, this.state))
        this.localBaseline = clone(this.state)
        wx.setStorageSync(this.patchKey(), this.pendingPatch)
      }
      wx.setStorageSync(this.storeKey(), this.state)
      this.setSync('synced', '云端已同步', '换手机也能继续使用当前厨房数据')
      if (reconciled) {
        this.localDirty = true
        this.localRevision += 1
        wx.setStorageSync(this.dirtyKey(), true)
        this.queueCloudSave()
      }
    } catch (error) {
      this.cloudReady = false
      this.setSync('offline', '当前使用本地数据', getErrorMessage(error))
      console.warn('cloud bootstrap failed', error)
    } finally {
      this.loadingCloud = false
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
    let outgoingPatch = null
    let householdChanged = false
    try {
      do {
        this.saveAgain = false
        const revision = this.localRevision
        outgoingPatch = this.pendingPatch
        if (!outgoingPatch || patchEmpty(outgoingPatch)) {
          this.localDirty = false
          wx.removeStorageSync(this.dirtyKey())
          wx.removeStorageSync(this.patchKey())
          break
        }
        this.pendingPatch = null
        wx.removeStorageSync(this.patchKey())
        const saved = await callCloud('kitchen', 'applyPatch', { patch: outgoingPatch, householdId: this.householdId, operationId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` })
        const remoteState = normalizeState(saved && saved.state ? saved.state : saved)
        if (revision === this.localRevision) {
          this.state = remoteState
          this.localBaseline = clone(this.state)
          this.localDirty = false
          wx.removeStorageSync(this.dirtyKey())
        } else {
          this.state = applyStatePatch(remoteState, this.pendingPatch)
          this.localBaseline = clone(this.state)
          this.saveAgain = true
        }
        wx.setStorageSync(this.storeKey(), this.state)
      } while (this.saveAgain && this.cloudReady)
      this.setSync('synced', '云端已同步', '最近修改已经安全保存')
      if (showToast) wx.showToast({ title: '同步完成', icon: 'success' })
    } catch (error) {
      householdChanged = /家庭厨房已切换/.test(getErrorMessage(error))
      if (householdChanged) {
        this.pendingPatch = null
        this.localDirty = false
        wx.removeStorageSync(this.patchKey())
        wx.removeStorageSync(this.dirtyKey())
      } else {
        if (outgoingPatch) this.pendingPatch = mergeStatePatches(outgoingPatch, this.pendingPatch)
        if (this.pendingPatch) wx.setStorageSync(this.patchKey(), this.pendingPatch)
      }
      this.cloudReady = false
      this.setSync('offline', householdChanged ? '家庭厨房正在切换' : '同步失败，已保存在本机', getErrorMessage(error))
      if (householdChanged) wx.showToast({ title: '家庭已切换，请重新操作', icon: 'none' })
      else if (showToast) wx.showToast({ title: '云端暂不可用', icon: 'none' })
    } finally {
      this.savingCloud = false
      if (householdChanged) this.loadCloudData()
    }
  }

  syncNow() {
    return this.cloudReady ? this.saveCloudState(true) : this.loadCloudData()
  }

  storeKey() { return this.householdId ? `${STORE_KEY}:${this.householdId}` : STORE_KEY }
  dirtyKey() { return this.householdId ? `${DIRTY_KEY}:${this.householdId}` : DIRTY_KEY }
  patchKey() { return this.householdId ? `${PATCH_KEY}:${this.householdId}` : PATCH_KEY }

  // Switches local caches after accepting or leaving a household.
  switchHousehold() {
    const household = householdStore.household
    this.householdId = household && household.id ? household.id : ''
    const saved = wx.getStorageSync(this.storeKey())
    this.state = normalizeState(saved || defaultState())
    this.localBaseline = clone(this.state)
    this.pendingPatch = wx.getStorageSync(this.patchKey()) || null
    this.localDirty = Boolean(this.pendingPatch)
    this.cloudReady = false
    this.loadingCloud = false
    this.lastCloudLoadAt = 0
    this.initialized = true
    this.emit()
    return this.loadCloudData()
  }

  metrics() {
    const matches = this.recipes.map((recipe) => matchRecipe(recipe, this.state.pantry, this.state.servings))
    const uniqueCount = (items) => new Set(items.map((item) => item.ingredientId)).size
    return {
      total: uniqueCount(this.state.pantry),
      expiring: uniqueCount(this.state.pantry.filter((item) => ['expiring', 'expired'].includes(itemStatus(item)))),
      low: uniqueCount(this.state.pantry.filter((item) => itemStatus(item) === 'low')),
      ready: matches.filter((recipe) => recipe.ready).length,
      shopping: this.state.shopping.length,
      purchased: this.state.shopping.filter((item) => item.checked).length,
    }
  }

  homeView() {
    const matches = this.recipes.map((recipe) => personalizedRecipe(matchRecipe(recipe, this.state.pantry, this.state.servings)))
    const attention = this.state.pantry.filter((item) => itemStatus(item) !== 'enough')
      .sort((a, b) => ({ expired: 0, expiring: 1, low: 2 }[itemStatus(a)] || 3) - ({ expired: 0, expiring: 1, low: 2 }[itemStatus(b)] || 3))
      .slice(0, 4)
      .map((item) => ({ ...item, iconPath: ingredientIconPath(item.name), categoryEmoji: categoryEmoji(item.category), status: statusText(item), quantityText: quantityText(item.quantity, item.unit) }))
    const suggested = matches.filter((recipe) => !recipe.hidden && !recipe.excluded)
      .sort((a, b) => b.recommendationScore - a.recommendationScore || Number(b.ready) - Number(a.ready) || a.missingCount - b.missingCount || b.percentage - a.percentage)
      .slice(0, 3)
    return { metrics: this.metrics(), attention, suggested, pantryEmpty: this.state.pantry.length === 0 }
  }

  pantryView(filter = 'all') {
    const pantry = this.state.pantry.filter((item) => filter === 'all' || item.category === filter)
      .sort((a, b) => ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(a)] - ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(b)])))
      .map((item) => ({ ...item, iconPath: ingredientIconPath(item.name), categoryEmoji: categoryEmoji(item.category), status: statusText(item), statusClass: itemStatus(item), quantityText: quantityText(item.quantity, item.unit), unitWeightText: pantryEstimateText(item), locationText: (locationOptions.find((option) => option.id === item.location) || locationOptions[0]).label }))
    return {
      pantry,
      categoryFilters: [{ id: 'all', label: `全部 ${this.state.pantry.length}` }].concat(categoryOrder.map((id) => ({ id, label: categories[id].label }))),
      metrics: this.metrics(),
    }
  }

  recipesView(filter = 'all', query = '') {
    const normalizedQuery = String(query || '').trim().toLowerCase()
    const allRecipes = this.recipes.map((recipe) => personalizedRecipe({ ...matchRecipe(recipe, this.state.pantry, this.state.servings), selected: this.state.selectedIds.includes(recipe.id) }))
    // Keep already-selected dishes visible so a private preference cannot create an unreachable shared-menu item.
    const visibleRecipes = allRecipes.filter((recipe) => recipe.selected || (!recipe.hidden && !recipe.excluded))
    const recipeFilters = [
      { id: 'all', label: '推荐' },
      { id: 'ready', label: '能做' },
      { id: 'wanted', label: '想吃' },
      { id: 'favorite', label: '收藏' },
    ]
    const recipes = visibleRecipes.filter((recipe) => {
      if (normalizedQuery && !String(recipe.name || '').toLowerCase().includes(normalizedQuery)) return false
      if (filter === 'wanted') return recipe.wishCount > 0
      if (filter === 'favorite') return recipe.favorite
      if (filter === 'ready') return recipe.ready
      if (['home', 'quick', 'rice', 'soup'].includes(filter)) return (recipe.typeTags || []).includes(filter)
      return true
    }).sort((a, b) => Number(b.selected) - Number(a.selected) || b.recommendationScore - a.recommendationScore || Number(b.ready) - Number(a.ready) || a.missingCount - b.missingCount)
    return {
      servings: this.state.servings,
      recipes,
      recipeFilters,
      selectedCount: this.state.selectedIds.length,
      hiddenPreferenceCount: allRecipes.length - visibleRecipes.length,
      metrics: this.metrics(),
    }
  }

  shoppingView() {
    const groups = categoryOrder.map((id) => ({ id, label: categories[id].label, emoji: categories[id].emoji, items: this.state.shopping.filter((item) => item.category === id).map((item) => ({ ...item, iconPath: ingredientIconPath(item.name), categoryEmoji: categoryEmoji(item.category), amountText: quantityText(item.purchaseQuantity, item.unit) })) })).filter((group) => group.items.length)
    return { groups, metrics: this.metrics() }
  }

  findShopping(id) {
    return this.state.shopping.find((item) => item.id === id)
  }

  purchasePlan() {
    const selected = this.state.shopping.filter((item) => item.checked)
    return { selected, hasPerishable: selected.some((item) => perishableCategories.includes(item.category)) }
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

  // Resolves legacy or free-text pantry rows to the canonical ingredient IDs used by recipes.
  resolveIngredientId(name, category, unit) {
    const normalizedName = ingredientNameKey(name)
    let matched = null
    let nameMatched = null
    this.recipes.some((recipe) => {
      const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : []
      if (!nameMatched) nameMatched = ingredients.find((ingredient) => ingredientNameKey(ingredient[1]) === normalizedName && ingredientUnitsCompatible(ingredient[0], ingredient[4], unit))
      matched = ingredients.find((ingredient) => ingredientNamesMatch(normalizedName, ingredient[1]) && ingredient[2] === category && ingredientUnitsCompatible(ingredient[0], ingredient[4], unit))
      return Boolean(matched)
    })
    return matched ? matched[0] : nameMatched ? nameMatched[0] : stableCustomIngredientId(normalizedName, unit)
  }

  // Migrates legacy IDs, count-unit ingredients and fruit/herb rows to current canonical metadata.
  reconcilePantryIngredientIds() {
    if (!this.state.pantry.length) return false
    let changed = false
    this.state.pantry = this.state.pantry.map((item) => {
      const inferredCategory = categoryFromIngredientName(item.name)
      const category = inferredCategory || item.category
      const ingredientId = this.resolveIngredientId(item.name, category, item.unit)
      const unitWeight = effectiveUnitWeight(ingredientId, item.unit, item.unitWeight)
      if (ingredientId === item.ingredientId && category === item.category && unitWeight === Number(item.unitWeight || 0)) return item
      changed = true
      return { ...item, ingredientId, category, unitWeight }
    })
    return changed
  }

  // Suggests low-effort defaults from the recipe catalog while keeping every field editable.
  suggestPantryDefaults(name) {
    const nameKey = ingredientNameKey(name)
    let matched = null
    this.recipes.some((recipe) => {
      matched = (recipe.ingredients || []).find((ingredient) => ingredientNamesMatch(nameKey, ingredient[1]))
      return Boolean(matched)
    })
    if (!matched) {
      const category = categoryFromIngredientName(name)
      if (!category) return null
      const unit = category === 'herb' ? '克' : '个'
      return {
        category,
        unit,
        location: category === 'herb' ? 'room' : 'fridge',
        threshold: defaultThreshold(unit),
      }
    }
    const category = matched[2]
    const unit = matched[4]
    return {
      category,
      unit,
      location: ['meat', 'aquatic'].includes(category) ? 'freezer' : ['seasoning', 'staple', 'herb'].includes(category) ? 'room' : 'fridge',
      threshold: defaultThreshold(unit),
    }
  }

  // Returns the editable count-to-gram estimate for a known ingredient and selected count unit.
  suggestUnitWeight(name, category, unit, currentWeight = 0) {
    const ingredientId = this.resolveIngredientId(name, category, unit)
    const profile = ingredientUnitProfile(ingredientId)
    if (!profile || profile.countUnit !== unit) return null
    const gramsPerUnit = effectiveUnitWeight(ingredientId, unit, currentWeight)
    return {
      gramsPerUnit,
      hint: `按 1${unit}≈${Math.round(gramsPerUnit)}克估算，可按实际大小调整`,
    }
  }

  adjustPantry(id, delta) {
    this.state.pantry = this.state.pantry.map((item) => item.id === id ? { ...item, quantity: Math.max(0, Math.round((item.quantity + Number(delta) * adjustmentStep(item.unit)) * 10) / 10) } : item)
    this.persist()
  }

  savePantry(form, editingId = '') {
    const name = String(form.name || '').trim().slice(0, 20)
    const quantity = Number(form.quantity)
    const threshold = Number(form.threshold)
    if (!name || !Number.isFinite(quantity) || quantity <= 0) throw new Error('请填写食材名称和数量')
    if (quantity > 100000) throw new Error('食材数量不能超过 100000')
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100000) throw new Error('请填写有效的库存预警值')
    const ingredientId = this.resolveIngredientId(name, form.category, form.unit)
    const inputUnitWeight = Number(form.unitWeight || 0)
    if (!Number.isFinite(inputUnitWeight) || inputUnitWeight < 0 || inputUnitWeight > 10000) throw new Error('请填写有效的单个估重')
    const unitWeight = effectiveUnitWeight(ingredientId, form.unit, inputUnitWeight)
    if (editingId) {
      this.state.pantry = this.state.pantry.map((item) => item.id === editingId ? { ...item, ingredientId, name, quantity, unit: form.unit, unitWeight, category: form.category, location: form.location, expireDate: form.expireDate || '', threshold } : item)
    } else {
      this.state.pantry.push({ id: `manual-${Date.now()}`, ingredientId, name, category: form.category, quantity, unit: form.unit, unitWeight, location: form.location, expireDate: form.expireDate || '', threshold })
    }
    this.persist()
  }

  // Adds confirmed receipt candidates to pantry, merging exact unscheduled duplicates.
  batchSavePantry(items = []) {
    const saved = []
    const now = Date.now()
    items.forEach((form, index) => {
      const name = String(form.name || '').trim().slice(0, 20)
      const quantity = Number(form.quantity)
      const threshold = Number(form.threshold || 0)
      if (!name || !Number.isFinite(quantity) || quantity <= 0) return
      if (quantity > 100000 || !Number.isFinite(threshold) || threshold < 0 || threshold > 100000) return
      const unit = units.includes(form.unit) ? form.unit : '个'
      const category = categoryOrder.includes(form.category) ? form.category : 'other'
      const location = locationOptions.some((option) => option.id === form.location) ? form.location : (['meat', 'aquatic'].includes(category) ? 'freezer' : ['seasoning', 'staple', 'herb'].includes(category) ? 'room' : 'fridge')
      const ingredientId = this.resolveIngredientId(name, category, unit)
      const unitWeight = effectiveUnitWeight(ingredientId, unit, form.unitWeight)
      const existing = this.state.pantry.find((item) => !item.expireDate && item.unit === unit && item.category === category && item.location === location && (item.name === name || item.ingredientId === ingredientId))
      if (existing) {
        existing.quantity = Math.round((existing.quantity + quantity) * 10) / 10
        existing.ingredientId = ingredientId
        existing.unitWeight = unitWeight
      } else {
        this.state.pantry.push({
          id: `receipt-${now}-${index}`,
          ingredientId,
          name,
          category,
          quantity,
          unit,
          unitWeight,
          location,
          expireDate: form.expireDate || '',
          threshold,
        })
      }
      saved.push(name)
    })
    if (!saved.length) throw new Error('没有可入库的食材')
    this.persist()
    return saved.length
  }

  // Seeds a useful first pantry from user-selected common ingredients.
  quickSetupPantry(ids = []) {
    const selected = quickPantryItems.filter((item) => ids.includes(item.id))
    if (!selected.length) throw new Error('请至少选择一种常用食材')
    return this.batchSavePantry(selected)
  }

  // Deducts receipt-stocked amounts from matching shopping rows.
  syncShoppingFromReceipt(items = []) {
    if (!this.state.shopping.length || !Array.isArray(items) || !items.length) return 0
    const purchasedAmounts = receiptShoppingAmounts(items)
    if (!Object.keys(purchasedAmounts).length) return 0
    let changed = 0
    this.state.shopping = this.state.shopping.map((item) => {
      const key = receiptShoppingKey(item)
      const purchased = purchasedAmounts[key] || 0
      if (!purchased) return item
      const required = receiptShoppingBaseAmount(item)
      const remaining = Math.max(0, required - purchased)
      purchasedAmounts[key] = Math.max(0, purchased - required)
      changed += 1
      return { ...item, purchaseQuantity: Math.round(receiptShoppingFromBase(remaining, item) * 10) / 10, checked: false }
    }).filter((item) => item.purchaseQuantity > 0.001)
    if (changed) this.persist()
    return changed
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

  // Validates the row-based custom-recipe editor and resolves every ingredient to matching metadata.
  parseCustomRecipeIngredients(input) {
    const rows = Array.isArray(input) ? input.filter((item) => String(item && item.name || '').trim() || String(item && item.amount || '').trim()) : []
    if (!rows.length) throw new Error('请至少填写一种食材')
    return rows.map((item, index) => {
      const name = String(item && item.name || '').trim().slice(0, 30)
      const amount = Number(item && item.amount)
      const unit = item && item.unit
      if (!name) throw new Error(`请填写第 ${index + 1} 种食材名称`)
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) throw new Error(`请填写第 ${index + 1} 种食材的有效用量`)
      if (!units.includes(unit)) throw new Error(`请选择第 ${index + 1} 种食材的单位`)
      const defaults = this.suggestPantryDefaults(name)
      const category = defaults && defaults.category || categoryFromIngredientName(name) || 'other'
      return [this.resolveIngredientId(name, category, unit), name, category, amount, unit]
    })
  }

  // Saves a household-only recipe and refreshes the in-memory catalog without reloading the page.
  async saveCustomRecipe(form, imageFileId = '') {
    const name = String(form && form.name || '').trim().slice(0, 30)
    const time = Number(form && form.time)
    const base = Number(form && form.base)
    const calorieText = String(form && form.calories || '').trim()
    const calories = calorieText ? Number(calorieText) : 0
    if (!name) throw new Error('请填写餐谱名称')
    if (!Number.isFinite(time) || time < 1 || time > 600) throw new Error('做菜时间请填写 1 到 600 分钟')
    if (!Number.isFinite(base) || base < 1 || base > 20) throw new Error('份数请填写 1 到 20 人')
    if (!Number.isFinite(calories) || calories < 0 || calories > 5000) throw new Error('热量请填写 0 到 5000 千卡')
    const steps = Array.isArray(form && form.steps) ? form.steps.map((item) => String(item && item.text || '').trim()).filter(Boolean) : []
    if (!steps.length) throw new Error('请至少填写一个做法步骤')
    const payload = {
      id: String(form && form.id || ''),
      name,
      time,
      base,
      calories,
      imageFileId: String(imageFileId || ''),
      ingredients: this.parseCustomRecipeIngredients(form && form.ingredients),
      steps,
    }
    const saved = await callCloud('kitchen', 'saveCustomRecipe', { payload })
    const index = this.recipes.findIndex((recipe) => recipe.id === saved.id)
    if (index >= 0) this.recipes.splice(index, 1, saved)
    else this.recipes.unshift(saved)
    this.emit()
    return saved
  }

  // Removes a household custom recipe and clears it from the current menu if selected.
  async deleteCustomRecipe(id) {
    await callCloud('kitchen', 'deleteCustomRecipe', { id })
    this.recipes = this.recipes.filter((recipe) => recipe.id !== id)
    if (this.state.selectedIds.includes(id)) {
      this.state.selectedIds = this.state.selectedIds.filter((recipeId) => recipeId !== id)
      this.persist()
    } else {
      this.emit()
    }
  }

  // Applies a family-visible image override to a public recipe in the local catalog after cloud authorization.
  async saveHouseholdRecipeImage(recipeId, imageFileId) {
    const saved = await callCloud('kitchen', 'saveHouseholdRecipeImage', { recipeId, imageFileId })
    this.recipes = this.recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, ...saved } : recipe)
    this.emit()
    return saved
  }

  // Removes the family image override while retaining a possible catalog-owned default image.
  async deleteHouseholdRecipeImage(recipeId) {
    const saved = await callCloud('kitchen', 'deleteHouseholdRecipeImage', { recipeId })
    this.recipes = this.recipes.map((recipe) => recipe.id === recipeId ? { ...recipe, ...saved } : recipe)
    this.emit()
    return saved
  }

  generateShopping() {
    if (!this.state.selectedIds.length) throw new Error('请先选择菜谱')
    const manualItems = this.state.shopping.filter((item) => String(item.id).startsWith('manual-shopping-'))
    const merged = {}
    this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id)).forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
      const key = `${ingredient[0]}:${ingredient[4]}`
      const required = ingredient[3] * this.state.servings / recipe.base
      if (!merged[key]) merged[key] = { id: key, ingredientId: ingredient[0], name: ingredient[1], category: ingredient[2], unit: ingredient[4], requiredQuantity: 0, sources: [], checked: false }
      merged[key].requiredQuantity += required
      merged[key].sources.push(recipe.name)
    }))
    const generatedItems = Object.values(merged).map((item) => ({ ...item, purchaseQuantity: Math.max(0, item.requiredQuantity - pantryAmount(this.state.pantry, item.ingredientId, item.unit)) })).filter((item) => item.purchaseQuantity > 0.001)
    this.state.shopping = generatedItems.concat(manualItems)
    this.persist()
    return this.state.shopping.length
  }

  toggleShopping(id) {
    this.state.shopping = this.state.shopping.map((item) => item.id === id ? { ...item, checked: !item.checked } : item)
    this.persist()
  }

  // Adds or edits a manually maintained shopping row without requiring a recipe.
  saveShoppingItem(form, editingId = '') {
    const name = String(form.name || '').trim().slice(0, 20)
    const purchaseQuantity = Number(form.quantity)
    const unit = units.includes(form.unit) ? form.unit : '个'
    const category = categoryOrder.includes(form.category) ? form.category : 'other'
    if (!name || !Number.isFinite(purchaseQuantity) || purchaseQuantity <= 0) throw new Error('请填写食材名称和购买数量')
    const ingredientId = this.resolveIngredientId(name, category, unit)
    if (editingId) {
      this.state.shopping = this.state.shopping.map((item) => item.id === editingId ? { ...item, ingredientId, name, category, unit, requiredQuantity: purchaseQuantity, purchaseQuantity } : item)
    } else {
      this.state.shopping.push({ id: `manual-shopping-${Date.now()}`, ingredientId, name, category, unit, requiredQuantity: purchaseQuantity, purchaseQuantity, sources: ['手动添加'], checked: false })
    }
    this.persist()
  }

  deleteShopping(id) {
    this.state.shopping = this.state.shopping.filter((item) => item.id !== id)
    this.persist()
  }

  completePurchase(options = {}) {
    if (!this.state.shopping.length) throw new Error('采购清单为空')
    const purchased = this.state.shopping.filter((item) => item.checked)
    if (!purchased.length) throw new Error('请先勾选已经买到的食材')
    const batchExpireDate = safeDate(options.expireDate)
    purchased.forEach((item, index) => {
      const location = ['meat', 'aquatic'].includes(item.category) ? 'freezer' : ['seasoning', 'staple', 'herb'].includes(item.category) ? 'room' : 'fridge'
      const perishable = perishableCategories.includes(item.category)
      const existing = perishable ? null : this.state.pantry.find((pantryItem) => itemStatus(pantryItem) !== 'expired' && !pantryItem.expireDate && pantryItem.ingredientId === item.ingredientId && pantryItem.unit === item.unit && pantryItem.location === location)
      if (existing) existing.quantity = Math.round((existing.quantity + item.purchaseQuantity) * 10) / 10
      else this.state.pantry.push({ id: `purchase-${Date.now()}-${index}-${item.ingredientId}`, ingredientId: item.ingredientId, name: item.name, category: item.category, quantity: item.purchaseQuantity, unit: item.unit, unitWeight: effectiveUnitWeight(item.ingredientId, item.unit), location, expireDate: perishable ? batchExpireDate : '', threshold: defaultThreshold(item.unit) })
    })
    const purchasedIds = new Set(purchased.map((item) => item.id))
    this.state.shopping = this.state.shopping.filter((item) => !purchasedIds.has(item.id))
    this.persist()
    return purchased.length
  }

  cookPlan() {
    const selected = this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id))
    const incomplete = selected.map((recipe) => matchRecipe(recipe, this.state.pantry, this.state.servings)).filter((recipe) => !recipe.ready)
    return { selected, incomplete, servings: this.state.servings }
  }

  applyCookSelected(selected) {
    this.lastCookState = JSON.parse(JSON.stringify(this.state))
    selected.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
      let need = ingredient[3] * this.state.servings / recipe.base
      this.state.pantry.filter((item) => itemStatus(item) !== 'expired' && pantryIngredientMatches(item, ingredient[0]) && ingredientUnitsCompatible(ingredient[0], item.unit, ingredient[4])).forEach((item) => {
        const available = convertIngredientQuantity(item.quantity, item.unit, ingredient[4], ingredient[0], item.unitWeight)
        const taken = Math.min(need, available)
        const deducted = convertIngredientQuantity(taken, ingredient[4], item.unit, ingredient[0], item.unitWeight)
        item.quantity = Math.max(0, Math.round((item.quantity - deducted) * 10) / 10)
        need -= taken
      })
    }))
    this.state.pantry = this.state.pantry.filter((item) => item.quantity > 0.001)
    this.state.selectedIds = []
    this.persist()
  }

  undoLastCook() {
    if (!this.lastCookState) return false
    this.state = normalizeState(this.lastCookState)
    this.lastCookState = null
    this.persist()
    return true
  }

  recipeDetail(id) {
    const recipe = this.findRecipe(id)
    if (!recipe) return null
    return personalizedRecipe({
      ...recipe,
      mark: recipeMark(recipe.name),
      selected: this.state.selectedIds.includes(recipe.id),
      servings: this.state.servings,
      ingredientsView: recipe.ingredients.map((ingredient) => ({ id: `${ingredient[0]}:${ingredient[4]}`, name: ingredient[1], iconPath: ingredientIconPath(ingredient[1]), categoryEmoji: categoryEmoji(ingredient[2]), amountText: quantityText(ingredient[3] * this.state.servings / recipe.base, ingredient[4]) })),
      steps: Array.isArray(recipe.steps) && recipe.steps.length ? recipe.steps : ['准备好所需食材。', '按家常做法烹饪至食材熟透。'],
    })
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
  requestReceiptScan() { this.receiptScanRequested = true }
  consumeReceiptScanRequest() {
    const requested = this.receiptScanRequested
    this.receiptScanRequested = false
    return requested
  }
  requestQuickSetup() { this.quickSetupRequested = true }
  consumeQuickSetupRequest() {
    const requested = this.quickSetupRequested
    this.quickSetupRequested = false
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
  quickPantryItems,
  perishableCategories,
}
