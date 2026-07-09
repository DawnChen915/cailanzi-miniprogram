const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')

const STORE_KEY = 'cailanzi-mini-kitchen-v3'
const DIRTY_KEY = 'cailanzi-mini-kitchen-dirty-v2'

const categories = {
  vegetable: { label: '蔬菜', emoji: '🥬' },
  meat: { label: '肉类', emoji: '🥩' },
  dairy: { label: '蛋奶', emoji: '🥚' },
  staple: { label: '主食', emoji: '🍚' },
  seasoning: { label: '调味', emoji: '🧂' },
  aquatic: { label: '水产', emoji: '🐟' },
  other: { label: '其他', emoji: '🧺' },
}

const categoryOrder = ['vegetable', 'meat', 'dairy', 'staple', 'seasoning', 'aquatic', 'other']
const units = ['克', '千克', '斤', '毫升', '升', '个', '根', '颗', '盒', '瓶']
const locationOptions = [
  { id: 'fridge', label: '冷藏' },
  { id: 'freezer', label: '冷冻' },
  { id: 'room', label: '常温' },
]

function categoryEmoji(category) {
  return (categories[category] || categories.other).emoji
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
      .map((item) => ({ ...item, categoryEmoji: categoryEmoji(item.category), status: statusText(item), quantityText: quantityText(item.quantity, item.unit) }))
    return { metrics: this.metrics(), attention, suggested: matches.slice().sort((a, b) => b.percentage - a.percentage).slice(0, 3) }
  }

  pantryView(filter = 'all') {
    const pantry = this.state.pantry.filter((item) => filter === 'all' || item.category === filter)
      .sort((a, b) => ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(a)] - ({ expired: 0, expiring: 1, low: 2, enough: 3 }[itemStatus(b)])))
      .map((item) => ({ ...item, categoryEmoji: categoryEmoji(item.category), status: statusText(item), statusClass: itemStatus(item), quantityText: quantityText(item.quantity, item.unit), locationText: (locationOptions.find((option) => option.id === item.location) || locationOptions[0]).label }))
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
    const groups = categoryOrder.map((id) => ({ id, label: categories[id].label, emoji: categories[id].emoji, items: this.state.shopping.filter((item) => item.category === id).map((item) => ({ ...item, amountText: quantityText(item.purchaseQuantity, item.unit) })) })).filter((group) => group.items.length)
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
