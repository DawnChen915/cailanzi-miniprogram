const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const admins = db.collection('admins')
const users = db.collection('users')
const orders = db.collection('orders')
const recipes = db.collection('recipes')
const VALID_STATUSES = ['pending', 'confirmed', 'shopping', 'completed', 'cancelled']

function isMissingDocument(error) {
  return /does not exist|not exist|DATABASE_REQUEST_FAILED/i.test(error && (error.message || error.errMsg) || '')
}

async function requireAdmin(openId) {
  try {
    const result = await admins.doc(openId).get()
    if (result.data && result.data.enabled === true) {
      let user = null
      try {
        user = (await users.doc(openId).get()).data
      } catch (error) {
        if (!isMissingDocument(error)) throw error
        user = null
      }
      if (user && user.status === 'disabled') throw new Error('当前账号已停用')
      if (!user) {
        await users.doc(openId).set({
          data: {
            role: 'admin',
            status: 'active',
            nickname: '',
            avatarFileId: '',
            loginCount: 0,
            createdAt: db.serverDate(),
            updatedAt: db.serverDate(),
            lastLoginAt: null,
          },
        })
      } else if (user.role !== 'admin') {
        await users.doc(openId).update({ data: { role: 'admin', updatedAt: db.serverDate() } })
      }
      return result.data
    }
  } catch (error) {
    console.warn('admin lookup failed', error)
    if (error && error.message === '当前账号已停用') throw error
  }
  throw new Error('没有管理员权限')
}

function validateRecipe(payload = {}) {
  const id = typeof payload.id === 'string' ? payload.id.trim().slice(0, 120) : ''
  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : ''
  if (!id || !name) throw new Error('菜谱 ID 和名称不能为空')
  if (!Array.isArray(payload.ingredients) || !payload.ingredients.length) throw new Error('请配置菜谱食材')
  return {
    id,
    data: {
      name,
      time: Math.max(1, Math.min(600, Number(payload.time) || 15)),
      theme: typeof payload.theme === 'string' ? payload.theme.slice(0, 40) : 'default',
      base: Math.max(1, Math.min(20, Number(payload.base) || 2)),
      sortOrder: Math.max(0, Number(payload.sortOrder) || 0),
      published: payload.published !== false,
      ingredients: payload.ingredients.slice(0, 100),
      updatedAt: db.serverDate(),
    },
  }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()

  try {
    await requireAdmin(OPENID)

    if (event.action === 'listOrders') {
      const result = await orders.limit(100).get()
      return { success: true, data: result.data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) }
    }

    if (event.action === 'updateOrderStatus') {
      if (!VALID_STATUSES.includes(event.status)) throw new Error('订单状态无效')
      await orders.doc(event.id).update({ data: { status: event.status, updatedAt: db.serverDate() } })
      return { success: true, data: { id: event.id, status: event.status } }
    }

    if (event.action === 'saveRecipe') {
      const recipe = validateRecipe(event.payload)
      await recipes.doc(recipe.id).set({ data: recipe.data })
      return { success: true, data: { id: recipe.id } }
    }

    throw new Error('不支持的管理员操作')
  } catch (error) {
    console.error('admin function failed', error)
    return { success: false, message: error.message || '管理员云服务暂时不可用' }
  }
}
