const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')
const { householdStore } = require('./household-store')
const { preferenceStore } = require('./preference-store')
const { ingredientIconPath } = require('../utils/ingredient-icons')
const { SLOT_LABELS, classifyRecipe, isPantryBasic, mainIngredientIds } = require('../utils/dinner-planner')

const CLOUD_REFRESH_INTERVAL_MS = 60 * 1000

const STORE_KEY = 'cailanzi-mini-kitchen-v3'
const DIRTY_KEY = 'cailanzi-mini-kitchen-dirty-v2'
const PATCH_KEY = 'cailanzi-mini-kitchen-patch-v1'
const RECIPES_KEY = 'cailanzi-mini-recipes-v1'
const MANUAL_SHOPPING_PREFIX = 'manual-shopping-'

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

function isManualShopping(item) {
  return String(item && item.id || '').startsWith(MANUAL_SHOPPING_PREFIX)
}

// Seasonings generated from recipes are folded away; anything the user added by hand always stays on the list.
function isFoldedBasic(item) {
  return !isManualShopping(item) && isPantryBasic(ingredientNameKey(item.name), item.category)
}

function recipeMatchesQuery(recipe, query) {
  if (!query) return true
  const key = ingredientNameKey(query).toLowerCase()
  const matches = (text) => String(text || '').toLowerCase().includes(query) || ingredientNameKey(text).toLowerCase().includes(key)
  return matches(recipe.name) || (recipe.ingredients || []).some((item) => matches(item[1]))
}

class KitchenStore {
  constructor() {
    this.initialized = false
    this.state = defaultState()
    // 菜谱以云数据库 recipes 集合为准，由 kitchen/bootstrap 读取；本地缓存只用于让首页立即有内容。
    this.recipes = []
    this.listeners = []
    this.sync = { state: 'connecting', title: '正在连接云端', detail: '本地数据可继续使用' }
    this.cloudReady = false
    this.localDirty = false
    this.localRevision = 0
    this.savingCloud = false
    this.saveAgain = false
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
    const cachedRecipes = wx.getStorageSync(RECIPES_KEY)
    if (Array.isArray(cachedRecipes)) this.recipes = cachedRecipes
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
      if (Array.isArray(data.recipes) && data.recipes.length) {
        this.recipes = data.recipes
        wx.setStorageSync(RECIPES_KEY, this.recipes)
      }
      if (data.householdId && this.householdId && data.householdId !== this.householdId) {
        wx.removeStorageSync(this.patchKey())
        wx.removeStorageSync(this.dirtyKey())
        this.householdId = data.householdId
        this.pendingPatch = null
        this.localDirty = false
        shouldUploadLocal = false
        wx.showToast({ title: '家庭已切换，已刷新数据', icon: 'none' })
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
    const toBuy = this.state.shopping.filter((item) => !isFoldedBasic(item))
    return {
      total: new Set(this.state.pantry.map((item) => item.ingredientId)).size,
      shopping: toBuy.filter((item) => !item.checked).length,
      purchased: this.state.shopping.filter((item) => item.checked).length,
    }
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

  // Lists the catalog for browsing; tonight's dishes stay on top and preferences only reorder or hide the rest.
  recipesView(filter = 'all', query = '', selectedIds = []) {
    const normalizedQuery = String(query || '').trim().toLowerCase()
    const selected = new Set(selectedIds)
    const allRecipes = this.recipes.map((recipe) => {
      const mainIds = new Set(mainIngredientIds(recipe))
      const meta = preferenceStore.recipeMeta(recipe)
      return {
        ...recipe,
        ...meta,
        ...householdStore.wishMeta(recipe.id),
        slot: classifyRecipe(recipe),
        slotLabel: SLOT_LABELS[classifyRecipe(recipe)],
        mainText: (recipe.ingredients || []).filter((item) => mainIds.has(item[0]) && !meta.omittedIds.includes(item[0])).map((item) => item[1]).slice(0, 4).join('、'),
        selected: selected.has(recipe.id),
      }
    })
    const visibleRecipes = allRecipes.filter((recipe) => recipe.selected || (!recipe.hidden && !recipe.excluded))
    const score = (recipe) => (recipe.favorite ? 4 : 0) + (recipe.liked ? 2 : 0) - (recipe.disliked ? 6 : 0)
    const recipes = visibleRecipes.filter((recipe) => {
      if (!recipeMatchesQuery(recipe, normalizedQuery)) return false
      if (filter === 'favorite') return recipe.favorite
      return filter === 'all' || recipe.slot === filter
    }).sort((a, b) => Number(b.selected) - Number(a.selected) || score(b) - score(a))
    return {
      recipes,
      recipeFilters: [{ id: 'all', label: '全部' }]
        .concat(Object.keys(SLOT_LABELS).map((id) => ({ id, label: SLOT_LABELS[id] })), { id: 'favorite', label: '收藏' }),
      hiddenPreferenceCount: allRecipes.length - visibleRecipes.length,
      metrics: this.metrics(),
    }
  }

  shoppingView() {
    const decorate = (item) => ({
      ...item,
      iconPath: ingredientIconPath(item.name),
      categoryEmoji: categoryEmoji(item.category),
      amountText: quantityText(item.purchaseQuantity, item.unit),
      sourceText: isManualShopping(item) ? '' : (item.sources || []).join('、'),
    })
    const toBuy = this.state.shopping.filter((item) => !isFoldedBasic(item))
    const groups = categoryOrder.map((id) => ({
      id,
      label: categories[id].label,
      emoji: categories[id].emoji,
      items: toBuy.filter((item) => item.category === id).map(decorate),
    })).filter((group) => group.items.length)
    return { groups, basics: this.state.shopping.filter(isFoldedBasic).map(decorate), hasPantry: this.state.pantry.length > 0, metrics: this.metrics() }
  }

  findShopping(id) {
    return this.state.shopping.find((item) => item.id === id)
  }

  purchasePlan() {
    const selected = this.state.shopping.filter((item) => item.checked)
    return { selected, hasPerishable: selected.some((item) => perishableCategories.includes(item.category)) }
  }

  profileView() {
    return { syncState: this.sync.state, syncTitle: this.sync.title, syncDetail: this.sync.detail, hasPantry: this.state.pantry.length > 0, metrics: this.metrics() }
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

  // Remembers how many people usually eat; the dinner store uses it as each day's starting point.
  setServings(servings) {
    this.state.servings = servings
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

  // Removes a household custom recipe; the dinner store drops it from tonight's menu when recipes change.
  async deleteCustomRecipe(id) {
    await callCloud('kitchen', 'deleteCustomRecipe', { id })
    this.recipes = this.recipes.filter((recipe) => recipe.id !== id)
    this.emit()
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

  // Replaces recipe-generated rows with tonight's needs while keeping manual rows and items already ticked off.
  setDinnerShopping(items) {
    const manualItems = this.state.shopping.filter(isManualShopping)
    const checkedIds = new Set(this.state.shopping.filter((item) => item.checked).map((item) => item.id))
    const manualIngredients = new Set(manualItems.map((item) => item.ingredientId))
    const generated = items.map((item) => ({
      id: item.id,
      ingredientId: item.ingredientId,
      name: item.name,
      category: item.category,
      unit: item.unit,
      requiredQuantity: item.quantity,
      purchaseQuantity: item.quantity,
      sources: item.sources,
      checked: checkedIds.has(item.id),
    })).filter((item) => !(isFoldedBasic(item) && manualIngredients.has(item.ingredientId)))
    this.state.shopping = generated.concat(manualItems)
    this.persist()
    return this.metrics().shopping
  }

  // Drops generated rows that will be left out of tonight's dishes; anything added by hand stays.
  dropDinnerShopping(ids) {
    const shopping = this.state.shopping.filter((item) => isManualShopping(item) || !ids.includes(item.id))
    if (shopping.length === this.state.shopping.length) return
    this.state.shopping = shopping
    this.persist()
  }

  // Moves one assumed-at-home seasoning onto the visible list when the user says it has run out.
  needBasic(id) {
    this.state.shopping = this.state.shopping.map((item) => item.id === id ? { ...item, id: `${MANUAL_SHOPPING_PREFIX}${Date.now()}`, sources: ['家里没有了'], checked: false } : item)
    this.persist()
  }

  // Finishes a shopping trip by dropping ticked rows; nothing has to be recorded anywhere else.
  clearPurchased() {
    const purchased = this.state.shopping.filter((item) => item.checked)
    if (!purchased.length) throw new Error('请先勾选已经买到的食材')
    this.state.shopping = this.state.shopping.filter((item) => !item.checked)
    this.persist()
    return purchased.length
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
      this.state.shopping.push({ id: `${MANUAL_SHOPPING_PREFIX}${Date.now()}`, ingredientId, name, category, unit, requiredQuantity: purchaseQuantity, purchaseQuantity, sources: ['手动添加'], checked: false })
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

  // Shows a recipe exactly as written, for its own number of servings.
  recipeDetail(id, selected = false) {
    const recipe = this.findRecipe(id)
    if (!recipe) return null
    return {
      ...recipe,
      ...preferenceStore.recipeMeta(recipe),
      ...householdStore.wishMeta(recipe.id),
      selected,
      servings: recipe.base,
      ingredientsView: this.ingredientsView((recipe.ingredients || []).map((item) => ({ ingredientId: item[0], name: item[1], category: item[2], quantity: item[3], unit: item[4] })), preferenceStore.recipeMeta(recipe).omittedIds),
      steps: this.recipeSteps(recipe),
    }
  }

  // Garnishes someone at home avoids stay listed but are marked, so nobody adds them out of habit.
  ingredientsView(ingredients, omittedIds = []) {
    return ingredients.map((item) => ({ id: `${item.ingredientId}:${item.unit}`, name: item.name, omitted: omittedIds.includes(item.ingredientId), iconPath: ingredientIconPath(item.name), categoryEmoji: categoryEmoji(item.category), amountText: quantityText(item.quantity, item.unit) }))
  }

  recipeSteps(recipe) {
    return Array.isArray(recipe.steps) && recipe.steps.length ? recipe.steps : ['准备好所需食材。', '按家常做法烹饪至食材熟透。']
  }

  resetData() {
    this.state = defaultState()
    this.persist()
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
