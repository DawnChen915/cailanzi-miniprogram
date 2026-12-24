const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { createSecurity, isMissingDocument } = require('./security')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const preferences = db.collection('recipe_preferences')
const history = db.collection('cooking_history')
const members = db.collection('household_members')
const recipes = db.collection('recipes')
const customRecipes = db.collection('custom_recipes')
const users = db.collection('users')
const wishes = db.collection('meal_wishes')

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function safeIds(value, max = 100) {
  return Array.isArray(value) ? Array.from(new Set(value.slice(0, max).map((id) => safeText(id, '', 120)).filter(Boolean))) : []
}

async function readDocument(collection, id) {
  try {
    return (await collection.doc(id).get()).data || null
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

async function householdIdFor(openId) {
  const member = await readDocument(members, openId)
  return member && member.status === 'active' ? member.householdId : openId
}

async function requireActiveUser(openId) {
  const user = await readDocument(users, openId)
  if (!user) throw new Error('请先完成微信身份登录')
  if (user.status === 'disabled') throw new Error('当前账号已停用')
  return user
}

function chinaDateKey() {
  const date = new Date(Date.now() + 8 * 3600000)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function normalizePreference(input = {}) {
  return {
    favoriteIds: safeIds(input.favoriteIds),
    hiddenIds: safeIds(input.hiddenIds),
    likedIds: safeIds(input.likedIds),
    dislikedIds: safeIds(input.dislikedIds),
    excludedIngredients: safeIds(input.excludedIngredients, 30).map((item) => safeText(item, '', 20)),
    preferredMaxTime: [15, 30, 45, 60, 90].includes(Number(input.preferredMaxTime)) ? Number(input.preferredMaxTime) : 45,
  }
}

async function readPreference(openId) {
  return normalizePreference(await readDocument(preferences, openId) || {})
}

async function writePreference(openId, next) {
  const clean = normalizePreference(next)
  await preferences.doc(openId).set({ data: { openId, ...clean, updatedAt: db.serverDate() } })
  return clean
}

async function historySummary(householdId) {
  const result = await history.where({ householdId }).orderBy('createdAt', 'desc').limit(100).get()
  const summary = {}
  result.data.forEach((record) => {
    ;(record.recipeIds || []).forEach((recipeId) => {
      if (!summary[recipeId]) summary[recipeId] = { cookedCount: 0, lastCookedAt: record.createdAt || null }
      summary[recipeId].cookedCount += 1
    })
  })
  return summary
}

// One table serves everyone, so what any other active member avoids applies to the whole household.
// Only the ingredients are returned, never who asked for them.
async function familyExclusions(openId, householdId) {
  const active = (await members.where({ householdId, status: 'active' }).limit(100).get()).data
  const others = active.map((member) => member._id).filter((id) => id !== openId)
  if (!others.length) return []
  const saved = (await preferences.where({ _id: db.command.in(others) }).limit(100).get()).data
  return Array.from(new Set(saved.reduce((names, item) => names.concat(normalizePreference(item).excludedIngredients), [])))
}

async function bootstrap(openId) {
  const householdId = await householdIdFor(openId)
  const [preference, summary, familyExcludedIngredients] = await Promise.all([readPreference(openId), historySummary(householdId), familyExclusions(openId, householdId)])
  return { ...preference, familyExcludedIngredients, historySummary: summary }
}

async function toggleInList(openId, field, recipeId, enabled) {
  const current = await readPreference(openId)
  const values = new Set(current[field] || [])
  if (enabled) values.add(safeText(recipeId, '', 120))
  else values.delete(safeText(recipeId, '', 120))
  current[field] = Array.from(values)
  return writePreference(openId, current)
}

async function rateRecipe(openId, recipeId, reaction) {
  const current = await readPreference(openId)
  const id = safeText(recipeId, '', 120)
  current.likedIds = current.likedIds.filter((item) => item !== id)
  current.dislikedIds = current.dislikedIds.filter((item) => item !== id)
  if (reaction === 'like') current.likedIds.push(id)
  if (reaction === 'dislike') current.dislikedIds.push(id)
  return writePreference(openId, current)
}

async function saveDietary(openId, payload = {}) {
  const current = await readPreference(openId)
  current.excludedIngredients = safeIds(payload.excludedIngredients, 30).map((item) => safeText(item, '', 20))
  current.preferredMaxTime = Number(payload.preferredMaxTime)
  return writePreference(openId, current)
}

// Records cooking and its family activity atomically, then clears fulfilled wishes for today.
async function recordCooking(openId, payload = {}) {
  const operationId = safeText(payload.operationId, '', 100)
  if (!operationId) throw new Error('做饭记录编号无效')
  const householdId = await householdIdFor(openId)
  const recipeIds = safeIds(payload.recipeIds, 20)
  if (!recipeIds.length) throw new Error('没有可记录的菜谱')
  const valid = await recipes.where({ _id: db.command.in(recipeIds), published: true }).get()
  const customValid = await customRecipes.where({ _id: db.command.in(recipeIds), householdId }).get()
  const validRecipes = valid.data.concat(customValid.data)
  const validIds = validRecipes.map((recipe) => recipe._id)
  if (!validIds.length) throw new Error('菜谱不存在')
  const user = await readDocument(users, openId)
  const targetDate = chinaDateKey()
  const recordId = crypto.createHash('sha256').update(`${householdId}:${openId}:${operationId}`).digest('hex')
  const fulfilledWishes = await wishes.where({ householdId, targetDate, recipeId: db.command.in(validIds) }).limit(100).get()
  await db.runTransaction(async (transaction) => {
    await transaction.collection('cooking_history').doc(recordId).set({ data: { householdId, actorOpenId: openId, recipeIds: validIds, servings: Math.min(8, Math.max(1, Number(payload.servings || 2))), createdAt: db.serverDate() } })
    await transaction.collection('family_activities').doc(`cook_${recordId}`).set({
      data: {
        householdId,
        actorOpenId: openId,
        actorName: safeText(user && user.nickname, '', 20) || '家庭成员',
        type: 'cooking_completed',
        detail: '',
        recipeIds: validIds,
        recipeNames: validRecipes.map((recipe) => safeText(recipe.name, '一道菜', 30)),
        targetDate,
        createdAt: db.serverDate(),
      },
    })
    for (const wish of fulfilledWishes.data) await transaction.collection('meal_wishes').doc(wish._id).remove()
  })
  return { recipeIds: validIds, historySummary: await historySummary(householdId) }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }
  try {
    await security.guard(OPENID, 'recommendations', event.action, event)
    await requireActiveUser(OPENID)
    if (event.action === 'bootstrap') return { success: true, data: await bootstrap(OPENID) }
    if (event.action === 'toggleFavorite') return { success: true, data: await toggleInList(OPENID, 'favoriteIds', event.recipeId, event.enabled === true) }
    if (event.action === 'toggleHidden') return { success: true, data: await toggleInList(OPENID, 'hiddenIds', event.recipeId, event.enabled === true) }
    if (event.action === 'rateRecipe') return { success: true, data: await rateRecipe(OPENID, event.recipeId, event.reaction) }
    if (event.action === 'saveDietary') return { success: true, data: await saveDietary(OPENID, event.payload) }
    if (event.action === 'recordCooking') return { success: true, data: await recordCooking(OPENID, event.payload) }
    throw new Error('不支持的推荐操作')
  } catch (error) {
    console.error('recommendations function failed', error)
    return { success: false, message: error.message || '偏好服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
