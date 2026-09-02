const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')
const { householdStore } = require('./household-store')
const { preferenceStore } = require('./preference-store')
const { ingredientIconPath } = require('../utils/ingredient-icons')
const {
  buildStorageFields,
  calculateShelfLifeExpiryDate,
  effectiveUseByDate,
  explicitExpiryDate,
  storageAdviceFor,
  storageAdviceView,
  todayText,
} = require('../utils/storage-advice')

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
  snack: { label: '零食', emoji: '🍪' },
  other: { label: '其他', emoji: '🧺' },
}

const categoryOrder = ['vegetable', 'fruit', 'meat', 'dairy', 'staple', 'snack', 'seasoning', 'herb', 'aquatic', 'other']
const managedCategoryOrder = categoryOrder.filter((id) => id !== 'seasoning')
const units = [
  '克', '千克', '斤', '毫升', '升',
  '个', '根', '颗', '枚', '只', '把', '捆', '束', '瓣', '片', '块', '条', '张', '串',
  '盒', '瓶', '袋', '包', '罐', '听', '份', '盘', '碗', '杯', '桶', '箱', '提', '板', '卷',
]
const locationOptions = [
  { id: 'fridge', label: '冷藏' },
  { id: 'freezer', label: '冷冻' },
  { id: 'room', label: '常温' },
]
const ingredientAliases = {
  番茄: '西红柿',
  番茄果: '西红柿',
  马铃薯: '土豆',
  青瓜: '黄瓜',
  青菜: '小青菜',
  生菜球: '生菜',
  葱: '小葱',
  蒜: '大蒜',
  蒜头: '大蒜',
  姜: '生姜',
  姜块: '生姜',
  五花: '五花肉',
  鸡腿: '鸡腿肉',
  鲜鸡蛋: '鸡蛋',
  鸡蛋类: '鸡蛋',
  嫩豆腐: '豆腐',
  老豆腐: '豆腐',
}

// Maps common legacy names to recipe IDs without carrying old quantity estimates forward.
const ingredientIdNames = {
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

const ingredientIdByName = Object.entries(ingredientIdNames).reduce((result, [ingredientId, names]) => {
  names.forEach((name) => { result[ingredientNameKey(name)] = ingredientId })
  return result
}, {})

const ingredientCategoryKeywords = [
  { category: 'snack', words: ['零食', '饼干', '曲奇', '薯片', '薯条', '糖果', '巧克力', '坚果', '果冻', '辣条', '蛋糕', '威化', '海苔', '爆米花'] },
  { category: 'herb', words: ['药材', '枸杞', '红枣', '党参', '黄芪', '当归', '莲子', '百合', '茯苓', '淮山', '陈皮', '甘草', '西洋参', '人参'] },
  { category: 'fruit', words: ['水果', '苹果', '香蕉', '橙子', '橘子', '柑', '葡萄', '草莓', '蓝莓', '西瓜', '哈密瓜', '猕猴桃', '火龙果', '芒果', '菠萝', '凤梨', '桃', '梨', '柚子', '樱桃', '山竹', '荔枝', '龙眼', '鲜枣'] },
]

const perishableCategories = ['vegetable', 'fruit', 'meat', 'dairy', 'aquatic']

const quickPantryItems = [
  { id: 'quick-egg', name: '鸡蛋', category: 'dairy', location: 'fridge' },
  { id: 'quick-tomato', name: '西红柿', category: 'vegetable', location: 'room' },
  { id: 'quick-potato', name: '土豆', category: 'vegetable', location: 'room' },
  { id: 'quick-pepper', name: '青椒', category: 'vegetable', location: 'fridge' },
  { id: 'quick-pork', name: '猪肉', category: 'meat', location: 'freezer' },
  { id: 'quick-chicken', name: '鸡腿肉', category: 'meat', location: 'freezer' },
  { id: 'quick-rice', name: '大米', category: 'staple', location: 'room' },
  { id: 'quick-garlic', name: '大蒜', category: 'vegetable', location: 'room' },
  { id: 'quick-onion', name: '洋葱', category: 'vegetable', location: 'room' },
  { id: 'quick-lettuce', name: '生菜', category: 'vegetable', location: 'fridge' },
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
  return { pantry: [], shopping: [], selectedIds: [], servings: 2, schemaVersion: 3, version: 1 }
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

function shelfLifeFields(form = {}) {
  const rawProductionDate = String(form.productionDate || '').trim()
  const rawValue = String(form.shelfLifeValue == null ? '' : form.shelfLifeValue).trim()
  const shelfLifeUnit = ['day', 'month', 'year'].includes(form.shelfLifeUnit) ? form.shelfLifeUnit : 'day'
  const hasShelfLifeInput = Boolean(rawProductionDate || rawValue)
  if (!hasShelfLifeInput) {
    return {
      productionDate: '',
      shelfLifeValue: 0,
      shelfLifeUnit: '',
      labelExpiryDate: safeDate(form.legacyExpiryDate || form.labelExpiryDate || form.expireDate),
    }
  }
  if (!safeDate(rawProductionDate)) throw new Error('请选择有效的生产日期')
  const shelfLifeValue = Number(rawValue)
  if (!Number.isInteger(shelfLifeValue) || shelfLifeValue < 1) throw new Error('保质时长需填写正整数')
  const limits = { day: 3650, month: 120, year: 10 }
  if (shelfLifeValue > limits[shelfLifeUnit]) throw new Error(`保质时长不能超过${limits[shelfLifeUnit]}${{ day: '天', month: '个月', year: '年' }[shelfLifeUnit]}`)
  const labelExpiryDate = calculateShelfLifeExpiryDate(rawProductionDate, shelfLifeValue, shelfLifeUnit)
  if (!labelExpiryDate) throw new Error('无法计算保质期，请检查填写内容')
  return { productionDate: rawProductionDate, shelfLifeValue, shelfLifeUnit, labelExpiryDate }
}

function expirySignature(item = {}) {
  return [safeDate(item.productionDate), Number(item.shelfLifeValue || 0), item.shelfLifeUnit || '', explicitExpiryDate(item)].join('|')
}

function normalizeState(input) {
  const source = input && typeof input === 'object' ? input : defaultState()
  const pantry = Array.isArray(source.pantry) ? source.pantry.slice(0, 500).map((item, index) => {
    const name = safeText(item && item.name, '未命名食材', 40)
    const legacyExpireDate = safeDate(item && item.expireDate)
    const stockedAt = safeDate(item && item.stockedAt)
    const suggested = buildStorageFields(name, {
      stockedAt: stockedAt || todayText(),
      storageMethod: item && (item.storageMethod || item.location),
      labelExpiryDate: safeDate(item && item.labelExpiryDate) || legacyExpireDate,
    })
    const productionDate = safeDate(item && item.productionDate)
    const shelfLifeUnit = ['day', 'month', 'year'].includes(item && item.shelfLifeUnit) ? item.shelfLifeUnit : ''
    const shelfLifeValue = Math.round(safeNumber(item && item.shelfLifeValue, 0, 3650))
    const calculatedExpiryDate = calculateShelfLifeExpiryDate(productionDate, shelfLifeValue, shelfLifeUnit)
    const labelExpiryDate = calculatedExpiryDate || safeDate(item && item.labelExpiryDate) || legacyExpireDate
    return {
      id: safeText(item && item.id, `pantry-${Date.now()}-${index}`, 120),
      ingredientId: safeText(item && item.ingredientId, `custom-${index}`, 120),
      name,
      category: categoryOrder.includes(item && item.category) ? item.category : 'other',
      ...(item && Object.prototype.hasOwnProperty.call(item, 'quantity') ? { quantity: safeNumber(item.quantity) } : {}),
      ...(item && units.includes(item.unit) ? { unit: item.unit } : {}),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'unitWeight') ? { unitWeight: safeNumber(item.unitWeight, 0, 10000) } : {}),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'location') ? { location: locationOptions.some((option) => option.id === item.location) ? item.location : suggested.storageMethod } : {}),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'expireDate') ? { expireDate: legacyExpireDate } : {}),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'threshold') ? { threshold: safeNumber(item.threshold) } : {}),
      stockedAt,
      storageMethod: suggested.storageMethod,
      storageAdviceId: safeText(item && item.storageAdviceId, suggested.storageAdviceId, 120),
      recommendedUseBy: safeDate(item && item.recommendedUseBy) || (stockedAt ? suggested.recommendedUseBy : ''),
      labelExpiryDate,
      productionDate: calculatedExpiryDate ? productionDate : '',
      shelfLifeValue: calculatedExpiryDate ? shelfLifeValue : 0,
      shelfLifeUnit: calculatedExpiryDate ? shelfLifeUnit : '',
      expiryReminderIgnored: Boolean(labelExpiryDate && item && item.expiryReminderIgnored),
    }
  }) : []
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
    schemaVersion: 3,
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
  const beforeSelected = new Set(before && before.selectedIds || [])
  const afterSelected = new Set(after && after.selectedIds || [])
  const patch = {
    pantryUpserts: pantry.upserts,
    pantryDeletes: pantry.deletes,
    shoppingUpserts: shopping.upserts,
    shoppingDeletes: shopping.deletes,
    selectedAdds: Array.from(afterSelected).filter((id) => !beforeSelected.has(id)),
    selectedDeletes: Array.from(beforeSelected).filter((id) => !afterSelected.has(id)),
  }
  if (Number(before && before.servings) !== Number(after && after.servings)) patch.servings = Number(after.servings)
  return patch
}

function patchEmpty(patch) {
  const count = (value) => Array.isArray(value) ? value.length : 0
  return !patch || (!count(patch.pantryUpserts) && !count(patch.pantryDeletes) && !count(patch.shoppingUpserts) && !count(patch.shoppingDeletes) && !count(patch.selectedAdds) && !count(patch.selectedDeletes) && !Object.prototype.hasOwnProperty.call(patch, 'selectedIds') && !Object.prototype.hasOwnProperty.call(patch, 'servings'))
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
  if (Object.prototype.hasOwnProperty.call(next, 'selectedIds')) {
    merged.selectedIds = next.selectedIds.slice()
  } else if (Object.prototype.hasOwnProperty.call(first, 'selectedIds')) {
    const selected = new Set(first.selectedIds)
    ;(next.selectedDeletes || []).forEach((id) => selected.delete(id))
    ;(next.selectedAdds || []).forEach((id) => selected.add(id))
    merged.selectedIds = Array.from(selected)
  } else {
    const selection = mergeEntityPatch(
      (first.selectedAdds || []).map((id) => ({ id })),
      first.selectedDeletes || [],
      (next.selectedAdds || []).map((id) => ({ id })),
      next.selectedDeletes || [],
    )
    merged.selectedAdds = selection.upserts.map((item) => item.id)
    merged.selectedDeletes = selection.deletes
  }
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
  const selectedIds = new Set(state.selectedIds)
  ;(patch.selectedDeletes || []).forEach((id) => selectedIds.delete(id))
  ;(patch.selectedAdds || []).forEach((id) => selectedIds.add(id))
  state.selectedIds = Array.from(selectedIds).slice(0, 50)
  if (Object.prototype.hasOwnProperty.call(patch, 'servings')) state.servings = patch.servings
  return normalizeState(state)
}

function dimension(unit) {
  if (['克', '千克', '斤'].includes(unit)) return 'mass'
  if (['毫升', '升'].includes(unit)) return 'volume'
  return `count:${unit}`
}

function canonicalIngredientIdForItem(item) {
  const profileId = ingredientIdByName[ingredientNameKey(item && item.name)]
  return profileId || safeText(item && item.ingredientId, '', 120)
}

function pantryIngredientMatches(item, ingredientId) {
  return item && (item.ingredientId === ingredientId || canonicalIngredientIdForItem(item) === ingredientId)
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

function isEssentialIngredient(ingredient) {
  return ingredient[2] !== 'seasoning' && !['小葱', '大葱', '香葱', '生姜', '姜块', '大蒜', '蒜头'].includes(ingredientNameKey(ingredient[1]))
}

function ingredientAvailability(pantry, ingredient) {
  const available = pantryHasIngredient(pantry, ingredient.id) ? 1 : 0
  return {
    ...ingredient,
    available,
    short: available ? 0 : 1,
  }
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

function dateStatus(dateText) {
  if (!dateText) return 'enough'
  const expireAt = new Date(`${dateText}T23:59:59`).getTime()
  if (expireAt < Date.now()) return 'expired'
  return Math.ceil((expireAt - Date.now()) / 86400000) <= 2 ? 'expiring' : 'enough'
}

function itemStatus(item) {
  const expiryDate = explicitExpiryDate(item)
  if (expiryDate) {
    if (item && item.expiryReminderIgnored) return 'retained'
    return dateStatus(expiryDate)
  }
  return dateStatus(safeDate(item && item.recommendedUseBy)) === 'enough' ? 'enough' : 'advisory'
}

function statusText(item) {
  const status = itemStatus(item)
  if (status === 'retained') return '已保留，不再提醒'
  if (status === 'expired') {
    const days = Math.max(1, Math.ceil((Date.now() - new Date(`${explicitExpiryDate(item)}T23:59:59`).getTime()) / 86400000))
    return `已过期 ${days} 天`
  }
  if (status === 'expiring') {
    const days = Math.max(0, Math.ceil((new Date(`${explicitExpiryDate(item)}T23:59:59`).getTime() - Date.now()) / 86400000))
    return days ? `保质期还有${days}天` : '保质期至今天'
  }
  if (status === 'advisory') {
    const date = safeDate(item && item.recommendedUseBy)
    const days = Math.ceil((new Date(`${date}T23:59:59`).getTime() - Date.now()) / 86400000)
    return days > 0 ? `建议${days}天内食用` : days === 0 ? '建议今天食用' : '已到建议食用期，请检查状态'
  }
  if (explicitExpiryDate(item)) return '保质期内'
  return effectiveUseByDate(item) ? '建议期内' : ''
}

const pantryStatusOrder = { expired: 0, expiring: 1, advisory: 2, enough: 3, retained: 4 }

// Keeps every pantry sorting mode deterministic while retaining earlier batches as tie-breakers.
function comparePantryItems(a, b, sortBy) {
  const aDate = safeDate(a.stockedAt) || effectiveUseByDate(a) || ''
  const bDate = safeDate(b.stockedAt) || effectiveUseByDate(b) || ''
  const nameDifference = ingredientNameKey(a.name).localeCompare(ingredientNameKey(b.name))
  if (sortBy === 'newest') return (bDate || '0000-00-00').localeCompare(aDate || '0000-00-00') || nameDifference
  if (sortBy === 'oldest') return (aDate || '9999-12-31').localeCompare(bDate || '9999-12-31') || nameDifference
  if (sortBy === 'name') return nameDifference || (aDate || '9999-12-31').localeCompare(bDate || '9999-12-31')
  const statusDifference = pantryStatusOrder[itemStatus(a)] - pantryStatusOrder[itemStatus(b)]
  return statusDifference || (aDate || '9999-12-31').localeCompare(bDate || '9999-12-31') || nameDifference
}

function isManagedPantryItem(item) {
  return item && item.category !== 'seasoning'
}

// Excludes explicitly expired batches from recipe matching even when the user keeps them for later handling.
function isUsablePantryItem(item) {
  const expiryDate = explicitExpiryDate(item)
  return isManagedPantryItem(item) && (!expiryDate || expiryDate >= todayText())
}

function pantryHasIngredient(pantry, ingredientId) {
  return pantry.some((item) => isUsablePantryItem(item) && pantryIngredientMatches(item, ingredientId))
}

// Treats the same ingredient bought on different dates as separate pantry batches.
function pantryHasBatch(pantry, ingredientId, name, stockedAt, ignoredId = '') {
  const nameKey = ingredientNameKey(name)
  const date = safeDate(stockedAt)
  return pantry.some((item) => item.id !== ignoredId && isManagedPantryItem(item)
    && (pantryIngredientMatches(item, ingredientId) || ingredientNameKey(item.name) === nameKey)
    && safeDate(item.stockedAt) === date)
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
  const missing = needs.filter((need) => need.short > 0)
  const missingEssential = missing.filter((need) => need.essential)
  const essentialNeeds = needs.filter((need) => need.essential)
  const stockedEssential = essentialNeeds.filter((need) => need.available).length
  const expiringIds = new Set(pantry.filter((item) => isManagedPantryItem(item) && ['expiring', 'advisory'].includes(itemStatus(item))).map((item) => item.ingredientId))
  const ready = missingEssential.length === 0
  return {
    ...recipe,
    mark: recipeMark(recipe.name),
    typeTags: recipeTypeTags(recipe),
    ready,
    missingCount: missingEssential.length,
    percentage: essentialNeeds.length ? Math.round(stockedEssential / essentialNeeds.length * 100) : 100,
    usesExpiring: needs.some((need) => expiringIds.has(need.id)),
    missingText: missingEssential.length
      ? `还缺 ${missingEssential.slice(0, 2).map((need) => need.name).join('、')}${missingEssential.length > 2 ? `等${missingEssential.length}样` : ''}`
      : '主要食材已齐',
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
        wx.showToast({ title: '家庭已切换，已刷新家中食材', icon: 'none' })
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
    const matches = this.recipes.map((recipe) => personalizedRecipe(matchRecipe(recipe, this.state.pantry, this.state.servings)))
    const managedPantry = this.state.pantry.filter(isManagedPantryItem)
    const actionableExpired = managedPantry.filter((item) => itemStatus(item) === 'expired')
    return {
      total: managedPantry.length,
      expiring: managedPantry.filter((item) => ['expired', 'expiring', 'advisory'].includes(itemStatus(item))).length,
      expired: actionableExpired.length,
      ready: matches.filter((recipe) => recipe.ready && (recipe.custom || (!recipe.hidden && !recipe.excluded))).length,
      shopping: this.state.shopping.length,
      purchased: this.state.shopping.filter((item) => item.checked).length,
    }
  }

  homeView() {
    const matches = this.recipes.map((recipe) => personalizedRecipe(matchRecipe(recipe, this.state.pantry, this.state.servings)))
    const managedPantry = this.state.pantry.filter(isManagedPantryItem)
    const attention = managedPantry.filter((item) => ['expired', 'expiring', 'advisory'].includes(itemStatus(item)))
      .sort((a, b) => ({ expired: 0, expiring: 1, advisory: 2 }[itemStatus(a)] || 3) - ({ expired: 0, expiring: 1, advisory: 2 }[itemStatus(b)] || 3))
      .slice(0, 4)
      .map((item) => ({ ...item, iconPath: ingredientIconPath(item.name), categoryEmoji: categoryEmoji(item.category), status: statusText(item), storageText: storageAdviceView(item).methodLabel }))
    const suggested = matches.filter((recipe) => !recipe.hidden && !recipe.excluded)
      .sort((a, b) => b.recommendationScore - a.recommendationScore || Number(b.ready) - Number(a.ready) || a.missingCount - b.missingCount || b.percentage - a.percentage)
      .slice(0, 3)
    return { metrics: this.metrics(), attention, suggested, pantryEmpty: managedPantry.length === 0 }
  }

  pantryView(filter = 'all', sortBy = 'status') {
    const managedPantry = this.state.pantry.filter(isManagedPantryItem)
    const pantry = managedPantry.filter((item) => filter === 'all' || item.category === filter)
      .sort((a, b) => comparePantryItems(a, b, sortBy))
      .map((item) => {
        const advice = storageAdviceView(item)
        const useByDate = effectiveUseByDate(item)
        const stockedAt = safeDate(item.stockedAt)
        const hasQuantity = Object.prototype.hasOwnProperty.call(item, 'quantity') && Number.isFinite(Number(item.quantity)) && units.includes(item.unit)
        return {
          ...item,
          iconPath: ingredientIconPath(item.name),
          categoryEmoji: categoryEmoji(item.category),
          status: statusText(item),
          statusClass: itemStatus(item),
          storageText: `${advice.methodLabel}${advice.temperature ? ` ${advice.temperature}` : ''}`,
          amountText: hasQuantity ? quantityText(item.quantity, item.unit) : '数量未记录',
          amountMissing: !hasQuantity,
          adviceText: advice.range ? `建议 ${advice.range}` : '暂无具体时长建议',
          useByText: useByDate ? `${explicitExpiryDate(item) ? '保质期至' : '建议日期'} ${useByDate}` : '',
          stockedAtText: stockedAt ? `入库 ${stockedAt.slice(5)}` : '入库日期未记录',
          listMetaText: `${stockedAt ? `入库 ${stockedAt.slice(5)}` : '入库日期未记录'} · ${advice.methodLabel}`,
          canKeepExpired: itemStatus(item) === 'expired',
          adviceTip: advice.tip,
          sourceText: advice.sourceText,
        }
      })
    return {
      pantry,
      categoryFilters: [{ id: 'all', label: `全部 ${managedPantry.length}` }].concat(managedCategoryOrder.map((id) => ({ id, label: categories[id].label }))),
      metrics: this.metrics(),
      expiredCount: managedPantry.filter((item) => itemStatus(item) === 'expired').length,
    }
  }

  recipesView(filter = 'all', query = '', type = 'public') {
    const normalizedQuery = String(query || '').trim().toLowerCase()
    const allRecipes = this.recipes.map((recipe) => personalizedRecipe({ ...matchRecipe(recipe, this.state.pantry, this.state.servings), selected: this.state.selectedIds.includes(recipe.id) }))
    const typedRecipes = allRecipes.filter((recipe) => type === 'private' ? recipe.custom : !recipe.custom)
    // Keep already-selected dishes visible so a private preference cannot create an unreachable shared-menu item.
    const visibleRecipes = type === 'private' ? typedRecipes : typedRecipes.filter((recipe) => recipe.selected || (!recipe.hidden && !recipe.excluded))
    const recipeFilters = [
      { id: 'all', label: type === 'private' ? '全部' : '推荐' },
      { id: 'ready', label: '能做' },
      { id: 'wanted', label: '想吃' },
      { id: 'favorite', label: '收藏' },
    ]
    const recipes = visibleRecipes.filter((recipe) => {
      const searchable = `${recipe.name || ''} ${(recipe.ingredients || []).map((item) => item[1]).join(' ')}`.toLowerCase()
      if (normalizedQuery && !searchable.includes(normalizedQuery)) return false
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
      recipeTypes: [
        { id: 'public', label: '精选菜谱', count: allRecipes.filter((recipe) => !recipe.custom).length },
        { id: 'private', label: '我家私房菜', count: allRecipes.filter((recipe) => recipe.custom).length },
      ],
      selectedCount: this.state.selectedIds.length,
      hiddenPreferenceCount: type === 'private' ? 0 : typedRecipes.length - visibleRecipes.length,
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
    const normalizedUnit = units.includes(unit) ? unit : '个'
    let matched = null
    let nameMatched = null
    this.recipes.some((recipe) => {
      const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : []
      if (!nameMatched) nameMatched = ingredients.find((ingredient) => ingredientNameKey(ingredient[1]) === normalizedName)
      matched = ingredients.find((ingredient) => ingredientNamesMatch(normalizedName, ingredient[1]) && ingredient[2] === category)
      return Boolean(matched)
    })
    return matched ? matched[0] : nameMatched ? nameMatched[0] : stableCustomIngredientId(normalizedName, normalizedUnit)
  }

  // Migrates legacy IDs and fruit/herb rows to current canonical metadata.
  reconcilePantryIngredientIds() {
    if (!this.state.pantry.length) return false
    let changed = false
    this.state.pantry = this.state.pantry.map((item) => {
      const inferredCategory = categoryFromIngredientName(item.name)
      const category = inferredCategory || item.category
      const resolvedIngredientId = this.resolveIngredientId(item.name, category, item.unit)
      const ingredientId = resolvedIngredientId.startsWith('custom:') && String(item.ingredientId || '').startsWith('custom:')
        ? item.ingredientId
        : resolvedIngredientId
      if (ingredientId === item.ingredientId && category === item.category) return item
      changed = true
      return { ...item, ingredientId, category }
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
      const advice = storageAdviceFor(name)
      const storage = buildStorageFields(name, { storageMethod: advice ? '' : ['snack', 'herb'].includes(category) ? 'room' : 'fridge' })
      return {
        category,
        unit,
        location: storage.storageMethod,
        ...storage,
      }
    }
    const category = matched[2]
    const unit = matched[4]
    const advice = storageAdviceFor(name)
    const storage = buildStorageFields(name, { storageMethod: advice ? '' : ['meat', 'aquatic'].includes(category) ? 'freezer' : ['staple', 'snack', 'herb'].includes(category) ? 'room' : 'fridge' })
    return {
      category,
      unit,
      location: storage.storageMethod,
      ...storage,
    }
  }

  storageSuggestion(name, options = {}) {
    const defaults = this.suggestPantryDefaults(name) || {}
    const storage = buildStorageFields(name, {
      stockedAt: options.stockedAt || defaults.stockedAt,
      storageMethod: options.storageMethod || defaults.storageMethod || defaults.location,
      labelExpiryDate: options.labelExpiryDate,
    })
    return { ...storage, view: storageAdviceView({ name, ...storage }) }
  }

  savePantry(form, editingId = '') {
    const name = String(form.name || '').trim().slice(0, 20)
    if (!name) throw new Error('请填写食材名称')
    const quantity = Number(form.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) throw new Error('请填写有效的食材数量')
    const normalizedQuantity = Math.round(quantity * 1000) / 1000
    const category = managedCategoryOrder.includes(form.category) ? form.category : 'other'
    if (form.category === 'seasoning') throw new Error('调味品不纳入食材管理，可直接加入采购清单')
    const unit = units.includes(form.unit) ? form.unit : '个'
    const ingredientId = this.resolveIngredientId(name, category, unit)
    const shelfLife = shelfLifeFields(form)
    const storage = buildStorageFields(name, {
      stockedAt: safeDate(form.stockedAt) || todayText(),
      storageMethod: form.storageMethod || form.location,
      labelExpiryDate: shelfLife.labelExpiryDate,
    })
    if (editingId) {
      const existingItem = this.state.pantry.find((item) => item.id === editingId)
      if (pantryHasBatch(this.state.pantry, ingredientId, name, storage.stockedAt, editingId)) throw new Error(`${name}在${storage.stockedAt}已有一条入库记录`)
      const expiryReminderIgnored = Boolean(existingItem && existingItem.expiryReminderIgnored && expirySignature(existingItem) === expirySignature(shelfLife))
      this.state.pantry = this.state.pantry.map((item) => item.id === editingId ? {
        ...item,
        ingredientId,
        name,
        category,
        quantity: normalizedQuantity,
        unit,
        ...(Object.prototype.hasOwnProperty.call(item, 'location') ? { location: storage.storageMethod } : {}),
        ...(Object.prototype.hasOwnProperty.call(item, 'expireDate') ? { expireDate: storage.labelExpiryDate } : {}),
        ...storage,
        ...shelfLife,
        expiryReminderIgnored,
      } : item)
    } else {
      if (pantryHasBatch(this.state.pantry, ingredientId, name, storage.stockedAt)) throw new Error(`${name}在${storage.stockedAt}已入库，可点击现有记录修改`)
      this.state.pantry.push({ id: `manual-${Date.now()}`, ingredientId, name, category, quantity: normalizedQuantity, unit, ...storage, ...shelfLife, expiryReminderIgnored: false })
    }
    this.persist()
  }

  // Adds dated receipt batches; seasonings and same-day duplicates are skipped.
  batchSavePantry(items = [], options = {}) {
    const saved = []
    const now = Date.now()
    items.forEach((form, index) => {
      const name = String(form.name || '').trim().slice(0, 20)
      if (!name) return
      const suggestedDefaults = this.suggestPantryDefaults(name) || {}
      const unit = units.includes(form.unit) ? form.unit : (units.includes(suggestedDefaults.unit) ? suggestedDefaults.unit : '个')
      const rawQuantity = form.quantity == null ? form.purchaseQuantity : form.quantity
      const quantity = Number(rawQuantity)
      const normalizedQuantity = Number.isFinite(quantity) && quantity > 0 && quantity <= 100000 ? Math.round(quantity * 1000) / 1000 : 1
      const category = categoryOrder.includes(form.category) ? form.category : 'other'
      if (category === 'seasoning') return
      const ingredientId = this.resolveIngredientId(name, category, unit)
      const stockedAt = safeDate(form.stockedAt) || todayText()
      if (pantryHasBatch(this.state.pantry, ingredientId, name, stockedAt)) return
      const storage = buildStorageFields(name, {
        stockedAt,
        storageMethod: form.storageMethod || form.location,
        labelExpiryDate: safeDate(form.labelExpiryDate || form.expireDate),
      })
      this.state.pantry.push({
        id: `receipt-${now}-${index}`,
        ingredientId,
        name,
        category,
        quantity: normalizedQuantity,
        unit,
        ...storage,
        productionDate: '',
        shelfLifeValue: 0,
        shelfLifeUnit: '',
        expiryReminderIgnored: false,
      })
      saved.push(name)
    })
    if (saved.length && options.persist !== false) this.persist()
    return saved.length
  }

  // Seeds a useful first pantry from user-selected common ingredients.
  quickSetupPantry(ids = []) {
    const selected = quickPantryItems.filter((item) => ids.includes(item.id))
    if (!selected.length) throw new Error('请至少选择一种常用食材')
    return this.batchSavePantry(selected)
  }

  // Kept as a compatibility no-op: pantry intake no longer mutates the independent shopping list.
  syncShoppingFromReceipt() { return 0 }

  deletePantry(id) {
    this.state.pantry = this.state.pantry.filter((item) => item.id !== id)
    this.persist()
  }

  retainExpiredPantry(id) {
    const item = this.findPantry(id)
    if (!item || itemStatus(item) !== 'expired') return false
    this.state.pantry = this.state.pantry.map((row) => row.id === id ? { ...row, expiryReminderIgnored: true } : row)
    this.persist()
    return true
  }

  clearExpiredPantry() {
    const expiredIds = new Set(this.state.pantry.filter((item) => isManagedPantryItem(item) && itemStatus(item) === 'expired').map((item) => item.id))
    if (!expiredIds.size) return 0
    this.state.pantry = this.state.pantry.filter((item) => !expiredIds.has(item.id))
    this.persist()
    return expiredIds.size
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
    if (!name) throw new Error('请填写私房菜名称')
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
    const selectedRecipes = this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id))
    if (!selectedRecipes.length) throw new Error('所选菜谱已失效，请重新选择')
    selectedRecipes.forEach((recipe) => recipe.ingredients.filter(isEssentialIngredient).forEach((ingredient) => {
      if (pantryHasIngredient(this.state.pantry, ingredient[0])) return
      const key = `${ingredient[0]}:${ingredient[4]}`
      const required = ingredient[3] * this.state.servings / recipe.base
      if (!merged[key]) merged[key] = { id: key, ingredientId: ingredient[0], name: ingredient[1], category: ingredient[2], unit: ingredient[4], requiredQuantity: 0, sources: [], checked: false }
      merged[key].requiredQuantity += required
      merged[key].sources.push(recipe.name)
    }))
    const generatedItems = Object.values(merged).map((item) => ({ ...item, purchaseQuantity: item.requiredQuantity }))
    this.state.shopping = generatedItems.concat(manualItems)
    this.persist()
    return generatedItems.length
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
    const added = options.addToPantry ? this.batchSavePantry(purchased.map((item) => {
      const advice = storageAdviceFor(item.name)
      return {
        ...item,
        stockedAt: todayText(),
        storageMethod: advice && advice.defaultMethod || (['staple', 'snack', 'herb'].includes(item.category) ? 'room' : 'fridge'),
      }
    }), { persist: false }) : 0
    const purchasedIds = new Set(purchased.map((item) => item.id))
    this.state.shopping = this.state.shopping.filter((item) => !purchasedIds.has(item.id))
    this.persist()
    return { completed: purchased.length, added }
  }

  cookPlan() {
    const selected = this.recipes.filter((recipe) => this.state.selectedIds.includes(recipe.id))
    return { selected, servings: this.state.servings }
  }

  applyCookSelected(selected) {
    this.state.selectedIds = []
    this.persist()
    return Array.isArray(selected) ? selected.length : 0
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
  managedCategoryOrder,
  units,
  locationOptions,
  dateAfter,
  quickPantryItems,
  perishableCategories,
  __test__: {
    KitchenStore,
    applyStatePatch,
    buildStatePatch,
    mergeStatePatches,
    normalizeState,
  },
}
