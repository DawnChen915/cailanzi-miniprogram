const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command
const states = db.collection('kitchen_states')
const recipeCollection = db.collection('recipes')
const users = db.collection('users')

const USER_PERMISSIONS = ['kitchen:read', 'kitchen:write']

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

function defaultState() {
  return {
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
