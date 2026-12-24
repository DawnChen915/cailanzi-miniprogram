const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { createSecurity, isMissingDocument, isMissingCollection } = require('./security')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const command = db.command
const TABLES_COLLECTION = 'dinner_tables'
const VOTES_COLLECTION = 'dinner_votes'
const tables = db.collection(TABLES_COLLECTION)
const votes = db.collection(VOTES_COLLECTION)
const households = db.collection('households')
const members = db.collection('household_members')
const users = db.collection('users')
const admins = db.collection('admins')
const recipeCollection = db.collection('recipes')
const customRecipeCollection = db.collection('custom_recipes')
const reminderSends = db.collection('reminder_sends')

const MAX_DISHES = 12
const MAX_CANDIDATES = 24
const MAX_TOKENS = 10
const MAX_VOTERS = 20
// Long enough to learn what a household likes; older habits fade out.
const RECENT_DAYS = 60
const UPCOMING_DAYS = 3
const PAGE_SIZE = 100

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function safeIds(value, max) {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(value.map((id) => safeText(id, '', 120)).filter(Boolean))).slice(0, max)
}

function safeToken(value) {
  const token = safeText(value, '', 64)
  return /^[0-9a-f]{32}$/.test(token) ? token : ''
}

function newToken() {
  return crypto.randomBytes(16).toString('hex')
}

function chinaDateKey(offsetDays = 0) {
  return new Date(Date.now() + 8 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10)
}

function errorText(error) {
  return error && (error.message || error.errMsg) || ''
}

async function readDocument(collection, id) {
  try {
    return (await collection.doc(id).get()).data || null
  } catch (error) {
    if (isMissingDocument(error) || isMissingCollection(error)) return null
    throw error
  }
}

async function readList(query) {
  try {
    return (await query.get()).data || []
  } catch (error) {
    if (isMissingCollection(error)) return []
    throw error
  }
}

// Creates the two dinner collections on the first write so a fresh deployment needs no console setup.
async function withCollections(write) {
  try {
    return await write()
  } catch (error) {
    if (!isMissingCollection(error)) throw error
  }
  for (const name of [TABLES_COLLECTION, VOTES_COLLECTION]) {
    try { await db.createCollection(name) } catch (error) { console.warn('create collection skipped', name, errorText(error)) }
  }
  return write()
}

// Relatives open a shared table before their account may exist, so only a disabled account is refused here.
async function readCaller(openId) {
  const user = await readDocument(users, openId)
  if (user && user.status === 'disabled') throw new Error('当前账号已停用')
  return user
}

async function householdIdFor(openId) {
  const member = await readDocument(members, openId)
  return member && member.status === 'active' && member.householdId ? member.householdId : openId
}

function tableIdFor(householdId, date) {
  return `${householdId}_${date}`
}

function voteIdFor(tableId, openId) {
  return crypto.createHash('sha256').update(`${tableId}:${openId}`).digest('hex')
}

async function readVotes(tableId) {
  return readList(votes.where({ tableId }).limit(MAX_VOTERS))
}

// Counts wishes per dish and exposes nicknames only; open ids never leave the server.
function summarizeVotes(records, candidateIds, openId) {
  const allowed = new Set(candidateIds)
  const byDish = {}
  records.forEach((record) => {
    ;(record.recipeIds || []).filter((id) => allowed.has(id)).forEach((id) => {
      if (!byDish[id]) byDish[id] = []
      byDish[id].push(record.openId === openId ? '我' : safeText(record.nickname, '', 20) || '家人')
    })
  })
  return { voterCount: records.length, byDish }
}

async function publicTable(table, openId) {
  const candidates = table.candidates && table.candidates.length ? table.candidates : table.dishes
  return {
    date: table.date,
    servings: table.servings,
    dishes: table.dishes,
    candidates,
    status: table.status,
    shared: table.shared === true,
    version: Number(table.version || 1),
    votes: summarizeVotes(await readVotes(table._id), candidates, openId),
  }
}

// Adds what only the household itself may see; relatives with a shared link never receive these fields.
async function householdTable(table, openId) {
  return { ...await publicTable(table, openId), rejected: table.rejected || [], upcoming: table.upcoming || [] }
}

// Returns the menus that were prepared from today on, taken from the newest table that has any.
async function preparedMenus(householdId, date) {
  const recent = await readList(tables.where({ householdId, date: command.gte(chinaDateKey(-UPCOMING_DAYS)) }).limit(UPCOMING_DAYS + 1))
  const newest = recent.sort((left, right) => (left.date < right.date ? 1 : -1)).find((table) => (table.upcoming || []).length)
  return newest ? newest.upcoming.filter((item) => item.date >= date) : []
}

function safeUpcoming(value, date) {
  if (!Array.isArray(value)) return []
  const allowed = Array.from({ length: UPCOMING_DAYS }, (_, index) => chinaDateKey(index + 1))
  return value.filter((item) => item && item.date > date && allowed.includes(item.date))
    .slice(0, UPCOMING_DAYS)
    .map((item) => ({ date: item.date, dishes: safeIds(item.dishes, MAX_DISHES) }))
}

// Returns today's table for the caller's household, plus what was eaten recently for the planner.
async function getTonight(openId) {
  const householdId = await householdIdFor(openId)
  const date = chinaDateKey()
  const table = await readDocument(tables, tableIdFor(householdId, date))
  const history = await readList(tables.where({ householdId, status: 'decided', date: command.gte(chinaDateKey(-RECENT_DAYS)) }).limit(RECENT_DAYS + 1))
  return {
    householdId,
    date,
    table: table ? await householdTable(table, openId) : null,
    upcoming: await preparedMenus(householdId, date),
    // A fresh token costs nothing until the menu is actually shared and saved with it.
    shareToken: table && table.tokens && table.tokens.length ? table.tokens[table.tokens.length - 1] : newToken(),
    recent: history.filter((item) => item.date < date).map((item) => ({ date: item.date, dishes: item.dishes || [], rejected: item.rejected || [], decided: true })),
  }
}

async function readRecipes(ids, householdId) {
  if (!ids.length) return []
  const [published, custom] = await Promise.all([
    readList(recipeCollection.where({ _id: command.in(ids), published: true }).limit(PAGE_SIZE)),
    readList(customRecipeCollection.where({ _id: command.in(ids), householdId }).limit(PAGE_SIZE)),
  ])
  const byId = new Map(published.concat(custom).map((recipe) => [recipe._id, recipe]))
  return ids.map((id) => byId.get(id)).filter(Boolean)
}

async function writeDecidedActivity(table, openId, recipes) {
  try {
    const user = await readDocument(users, openId)
    await db.collection('family_activities').doc(`dinner_${table._id}`).set({
      data: {
        householdId: table.householdId,
        actorOpenId: openId,
        actorName: safeText(user && user.nickname, '', 20) || '家庭成员',
        type: 'dinner_decided',
        detail: '',
        recipeIds: table.dishes,
        recipeNames: recipes.filter((recipe) => table.dishes.includes(recipe._id)).map((recipe) => safeText(recipe.name, '一道菜', 30)),
        targetDate: table.date,
        createdAt: db.serverDate(),
      },
    })
  } catch (error) {
    console.warn('dinner activity write failed', error)
  }
}

// Upserts the single table a household has per day; the share token is appended so older links keep working.
async function saveTonight(openId, payload = {}) {
  const householdId = await householdIdFor(openId)
  if (payload.householdId && safeText(payload.householdId, '', 120) !== householdId) throw new Error('家庭厨房已切换，请刷新后重试')
  const date = chinaDateKey()
  if (payload.date !== date) throw new Error('已经是新的一天，请刷新菜单')
  const requested = safeIds(payload.dishes, MAX_DISHES)
  const requestedCandidates = safeIds(requested.concat(safeIds(payload.candidates, MAX_CANDIDATES)), MAX_CANDIDATES)
  const recipes = await readRecipes(requestedCandidates, householdId)
  const known = new Set(recipes.map((recipe) => recipe._id))
  const dishes = requested.filter((id) => known.has(id))
  if (!dishes.length) throw new Error('今晚还没有选菜')
  const status = payload.status === 'decided' ? 'decided' : 'open'
  const token = payload.shared === true ? safeToken(payload.shareToken) : ''
  if (payload.shared === true && !token) throw new Error('分享链接无效，请刷新后重试')
  const tableId = tableIdFor(householdId, date)
  const upcoming = safeUpcoming(payload.upcoming, date)
  const saved = await withCollections(() => db.runTransaction(async (transaction) => {
    const reference = transaction.collection(TABLES_COLLECTION).doc(tableId)
    let current = null
    try {
      current = (await reference.get()).data || null
    } catch (error) {
      // Only a genuinely absent table may be created; a conflict must abort so existing share links are kept.
      if (!isMissingDocument(error)) throw error
    }
    const tokens = (current && current.tokens || []).filter((item) => item !== token).concat(token || []).slice(-MAX_TOKENS)
    const data = {
      householdId,
      date,
      dishes,
      candidates: requestedCandidates.filter((id) => known.has(id)),
      servings: Math.min(8, Math.max(1, Math.round(Number(payload.servings) || 2))),
      status,
      rejected: safeIds(payload.rejected, MAX_CANDIDATES),
      // Reopening tonight's menu must not cancel the evenings that were already prepared.
      upcoming: upcoming.length ? upcoming : current && current.upcoming || [],
      tokens,
      shared: Boolean(token || (current && current.shared)),
      hostOpenId: token ? openId : current && current.hostOpenId || openId,
      updatedByOpenId: openId,
      version: Number(current && current.version || 0) + 1,
      createdAt: current && current.createdAt || db.serverDate(),
      updatedAt: db.serverDate(),
    }
    await reference.set({ data })
    return { _id: tableId, ...data }
  }))
  if (status === 'decided') await writeDecidedActivity(saved, openId, recipes)
  return householdTable(saved, openId)
}

async function tableByToken(tokenInput) {
  const token = safeToken(tokenInput)
  if (!token) throw new Error('这个链接不完整，请让家人重新发一次')
  const [table] = await readList(tables.where({ tokens: token }).limit(1))
  if (!table) throw new Error('这桌菜还没准备好，请让家人重新发一次')
  return table
}

// Serves a shared table to anyone holding the link; recipe names come from the host's catalog.
async function openTable(openId, token) {
  const caller = await readCaller(openId)
  const table = await tableByToken(token)
  const view = await publicTable(table, openId)
  const [host, household, myHouseholdId, recipes, mine] = await Promise.all([
    readDocument(users, table.hostOpenId),
    readDocument(households, table.householdId),
    householdIdFor(openId),
    readRecipes(view.candidates, table.householdId),
    readDocument(votes, voteIdFor(table._id, openId)),
  ])
  return {
    ...view,
    expired: table.date !== chinaDateKey(),
    isHost: table.hostOpenId === openId,
    isMember: table.householdId === myHouseholdId,
    hostName: safeText(host && host.nickname, '', 20) || safeText(household && household.name, '', 20) || '家人',
    recipes: recipes.map((recipe) => ({
      id: recipe._id,
      name: safeText(recipe.name, '一道菜', 30),
      time: Number(recipe.time || 0),
      dishKind: recipe.dishKind === 'meal' ? 'meal' : '',
      ingredients: (recipe.ingredients || []).map((item) => [item[0], item[1], item[2]]),
      imageFileId: safeText(recipe.imageFileId, '', 300),
    })),
    mine: {
      voted: Boolean(mine),
      recipeIds: mine && mine.recipeIds || [],
      nickname: safeText(mine && mine.nickname, '', 20) || safeText(caller && caller.nickname, '', 20),
    },
  }
}

async function vote(openId, payload = {}) {
  await readCaller(openId)
  const table = await tableByToken(payload.token)
  if (table.date !== chinaDateKey()) throw new Error('这桌已经吃过啦')
  if (table.status === 'decided') throw new Error('今晚的菜已经定好啦')
  const allowed = new Set(table.candidates || table.dishes)
  const recipeIds = safeIds(payload.recipeIds, MAX_CANDIDATES).filter((id) => allowed.has(id))
  const voteId = voteIdFor(table._id, openId)
  const current = await readDocument(votes, voteId)
  if (!recipeIds.length) {
    if (current) await votes.doc(voteId).remove()
    return openTable(openId, payload.token)
  }
  if (!current && (await readVotes(table._id)).length >= MAX_VOTERS) throw new Error('点菜的人太多啦')
  const isMember = table.householdId === await householdIdFor(openId)
  await withCollections(() => votes.doc(voteId).set({
    data: {
      tableId: table._id,
      householdId: table.householdId,
      date: table.date,
      openId,
      isMember,
      nickname: safeText(payload.nickname, '', 20),
      recipeIds,
      createdAt: current && current.createdAt || db.serverDate(),
      updatedAt: db.serverDate(),
    },
  }))
  return openTable(openId, payload.token)
}

async function readAll(collection, condition) {
  let result = []
  for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
    const page = await readList(collection.where(condition).skip(offset).limit(PAGE_SIZE))
    result = result.concat(page)
    if (page.length < PAGE_SIZE) break
  }
  return result
}

// Answers what decides whether this direction works: how many evenings a week a household uses it, whether it
// comes back, whether reminders help with that, and whether shares bring people.
async function stats(openId) {
  const admin = await readDocument(admins, openId)
  if (!admin || admin.enabled !== true) throw new Error('没有管理员权限')
  const since = command.gte(chinaDateKey(-55))
  const [savedTables, allVotes, allReminders] = await Promise.all([
    readAll(tables, { date: since }),
    readAll(votes, { date: since }),
    readAll(reminderSends, { type: 'dinner', date: since }),
  ])
  // A prepared menu that was only edited is saved too, but it is not yet a dinner.
  const allTables = savedTables.filter((item) => item.shared || item.status === 'decided')
  const decidedIds = new Set(allTables.filter((item) => item.status === 'decided').map((item) => item._id))
  const weeks = []
  for (let index = 0; index < 4; index += 1) {
    const from = chinaDateKey(-7 * index - 6)
    const to = chinaDateKey(-7 * index)
    const weekTables = allTables.filter((item) => item.date >= from && item.date <= to)
    const guests = allVotes.filter((item) => item.date >= from && item.date <= to && item.isMember !== true)
    const active = new Set(weekTables.map((item) => item.householdId))
    const previousFrom = chinaDateKey(-7 * index - 13)
    const previous = new Set(allTables.filter((item) => item.date >= previousFrom && item.date < from).map((item) => item.householdId))
    const sharedTables = weekTables.filter((item) => item.shared).length
    const nights = weekTables.filter((item) => item.status === 'decided').reduce((counts, item) => counts.set(item.householdId, (counts.get(item.householdId) || 0) + 1), new Map())
    const nightCounts = Array.from(nights.values())
    const reminders = allReminders.filter((item) => item.date >= from && item.date <= to)
    weeks.push({
      from,
      to,
      activeHouseholds: active.size,
      previousWeekHouseholds: previous.size,
      returningHouseholds: Array.from(previous).filter((id) => active.has(id)).length,
      nightsPerHousehold: active.size ? Math.round(nightCounts.reduce((sum, count) => sum + count, 0) / active.size * 10) / 10 : 0,
      householdsWith3Nights: nightCounts.filter((count) => count >= 3).length,
      remindersSent: reminders.length,
      remindersFollowed: reminders.filter((item) => decidedIds.has(tableIdFor(item.householdId, item.date))).length,
      sharedTables,
      guestVoters: new Set(guests.map((item) => item.openId)).size,
      guestsPerShare: sharedTables ? Math.round(guests.length / sharedTables * 100) / 100 : 0,
    })
  }
  const firstGuestDate = {}
  allVotes.filter((item) => item.isMember !== true).forEach((item) => {
    if (!firstGuestDate[item.openId] || item.date < firstGuestDate[item.openId]) firstGuestDate[item.openId] = item.date
  })
  const guestsWhoMadeOwnTable = Object.keys(firstGuestDate).filter((id) => allTables.some((item) => item.hostOpenId === id && item.date >= firstGuestDate[id])).length
  return { weeks, totalGuests: Object.keys(firstGuestDate).length, guestsWhoMadeOwnTable }
}

async function requireActiveUser(openId) {
  if (!await readCaller(openId)) throw new Error('请先完成微信身份登录')
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }
  try {
    await security.guard(OPENID, 'dinner', event.action, event)
    if (event.action === 'openTable') return { success: true, data: await openTable(OPENID, event.token) }
    if (event.action === 'vote') return { success: true, data: await vote(OPENID, event.payload) }
    await requireActiveUser(OPENID)
    if (event.action === 'getTonight') return { success: true, data: await getTonight(OPENID) }
    if (event.action === 'saveTonight') return { success: true, data: await saveTonight(OPENID, event.payload) }
    if (event.action === 'stats') return { success: true, data: await stats(OPENID) }
    throw new Error('不支持的点菜操作')
  } catch (error) {
    console.error('dinner function failed', error)
    return { success: false, message: error.message || '点菜服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
