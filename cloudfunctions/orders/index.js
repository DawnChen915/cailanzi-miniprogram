const cloud = require('wx-server-sdk')
const { createSecurity, isMissingDocument } = require('./security')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const command = db.command
const orders = db.collection('orders')
const recipes = db.collection('recipes')
const users = db.collection('users')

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
  const allowed = user.role === 'admin'
    ? ['orders:read', 'orders:write', 'orders:manage']
    : ['orders:read', 'orders:write']
  if (!allowed.includes(permission)) throw new Error('没有此操作权限')
  return user
}

function text(value, label, maxLength) {
  const result = typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
  if (!result) throw new Error(`请填写${label}`)
  return result
}

function calculateItems(recipeList, servings) {
  const items = new Map()
  recipeList.forEach((recipe) => recipe.ingredients.forEach((ingredient) => {
    const key = `${ingredient[0]}:${ingredient[4]}`
    const amount = ingredient[3] * servings / recipe.base
    const current = items.get(key)
    if (current) {
      current.amount += amount
      current.sources.push(recipe.name)
      return
    }
    items.set(key, {
      ingredientId: ingredient[0],
      name: ingredient[1],
      category: ingredient[2],
      amount,
      unit: ingredient[4],
      sources: [recipe.name],
    })
  }))
  return Array.from(items.values())
}

function estimateTotal(items) {
  const prices = { vegetable: 0.018, fruit: 0.02, meat: 0.055, dairy: 0.025, aquatic: 0.06, staple: 0.012, seasoning: 0.01, herb: 0.02, other: 0.02 }
  return items.reduce((sum, item) => sum + item.amount * (prices[item.category] || prices.other), 0).toFixed(2)
}

async function createOrder(openId, payload = {}) {
  const recipeIds = Array.isArray(payload.recipeIds) ? payload.recipeIds.slice(0, 30).filter((id) => typeof id === 'string') : []
  if (!recipeIds.length) throw new Error('请至少选择一道菜谱')
  const servings = Math.min(20, Math.max(1, Math.round(Number(payload.servings) || 2)))
  const recipeResult = await recipes.where({ _id: command.in(recipeIds), published: true }).get()
  if (recipeResult.data.length !== new Set(recipeIds).size) throw new Error('部分菜谱不存在或已下架')
  const items = calculateItems(recipeResult.data, servings)
  const order = {
    ownerOpenId: openId,
    customerName: text(payload.customerName, '联系人', 40),
    phone: text(payload.phone, '手机号', 30),
    address: text(payload.address, '配送地址', 200),
    note: typeof payload.note === 'string' ? payload.note.trim().slice(0, 300) : '',
    recipeIds,
    recipeNames: recipeResult.data.map((recipe) => recipe.name),
    items,
    servings,
    status: 'pending',
    estimatedTotal: estimateTotal(items),
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  }
  const result = await orders.add({ data: order })
  return { id: result._id, ...order }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }

  try {
    await security.guard(OPENID, 'orders', event.action, event)
    const readActions = ['listMine', 'detail']
    const writeActions = ['create', 'cancel']
    if (readActions.includes(event.action)) await requirePermission(OPENID, 'orders:read')
    else if (writeActions.includes(event.action)) await requirePermission(OPENID, 'orders:write')

    if (event.action === 'create') {
      return { success: true, data: await createOrder(OPENID, event.payload) }
    }

    if (event.action === 'listMine') {
      const result = await orders.where({ ownerOpenId: OPENID }).limit(50).get()
      return { success: true, data: result.data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) }
    }

    if (event.action === 'detail') {
      const result = await orders.where({ _id: event.id, ownerOpenId: OPENID }).limit(1).get()
      if (!result.data.length) throw new Error('订单不存在')
      return { success: true, data: result.data[0] }
    }

    if (event.action === 'cancel') {
      const result = await orders.where({ _id: event.id, ownerOpenId: OPENID, status: 'pending' }).update({
        data: { status: 'cancelled', updatedAt: db.serverDate() },
      })
      if (!result.stats.updated) throw new Error('订单不存在或当前状态不能取消')
      return { success: true, data: { id: event.id, status: 'cancelled' } }
    }

    throw new Error('不支持的订单操作')
  } catch (error) {
    console.error('orders function failed', error)
    return { success: false, message: error.message || '订单云服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
