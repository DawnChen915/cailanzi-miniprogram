const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command
const users = db.collection('users')
const admins = db.collection('admins')

const ROLE_PERMISSIONS = {
  user: ['kitchen:read', 'kitchen:write', 'orders:read', 'orders:write', 'profile:write'],
  admin: ['kitchen:read', 'kitchen:write', 'orders:read', 'orders:write', 'orders:manage', 'profile:write', 'recipes:write', 'admin:access'],
}

function isMissingDocument(error) {
  return /does not exist|not exist|DATABASE_REQUEST_FAILED/i.test(error && (error.message || error.errMsg) || '')
}

function safeText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

async function isAdmin(openId) {
  try {
    const legacy = await admins.doc(openId).get()
    if (legacy.data && legacy.data.enabled === true) return true
  } catch (error) {
    if (!isMissingDocument(error)) console.warn('admin lookup failed', error)
  }
  try {
    const result = await admins.where({ openId }).limit(5).get()
    return Boolean(result.data && result.data.some((item) => item.enabled === true))
  } catch (error) {
    console.warn('admin field lookup failed', error)
    return false
  }
}

async function readUser(openId) {
  try {
    const result = await users.doc(openId).get()
    return result.data || null
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

async function ensureUser(openId, touchLogin = false) {
  const current = await readUser(openId)
  const role = await isAdmin(openId) ? 'admin' : 'user'

  if (!current) {
    const data = {
      role,
      status: 'active',
      nickname: '',
      avatarFileId: '',
      loginCount: touchLogin ? 1 : 0,
      createdAt: db.serverDate(),
      updatedAt: db.serverDate(),
      lastLoginAt: touchLogin ? db.serverDate() : null,
    }
    await users.doc(openId).set({ data })
    return { _id: openId, ...data }
  }

  const update = { role, updatedAt: db.serverDate() }
  if (touchLogin) {
    update.lastLoginAt = db.serverDate()
    update.loginCount = command.inc(1)
  }
  await users.doc(openId).update({ data: update })
  return { ...current, role }
}

function publicUser(user) {
  const status = user.status === 'disabled' ? 'disabled' : 'active'
  const role = user.role === 'admin' ? 'admin' : 'user'
  return {
    nickname: safeText(user.nickname, 20),
    avatarUrl: safeText(user.avatarFileId, 600),
    role,
    roleLabel: role === 'admin' ? '管理员' : '家庭成员',
    status,
    permissions: status === 'active' ? ROLE_PERMISSIONS[role].slice() : [],
    profileComplete: Boolean(safeText(user.nickname, 20) && safeText(user.avatarFileId, 600)),
  }
}

async function updateProfile(openId, payload = {}) {
  const user = await ensureUser(openId)
  if (user.status === 'disabled') throw new Error('当前账号已停用')

  const nickname = safeText(payload.nickname, 20)
  const avatarFileId = safeText(payload.avatarFileId, 600)
  if (!nickname) throw new Error('请填写昵称')
  if (avatarFileId && !avatarFileId.startsWith('cloud://')) throw new Error('头像地址无效')

  const data = {
    nickname,
    avatarFileId,
    profileCompletedAt: db.serverDate(),
    updatedAt: db.serverDate(),
  }
  await users.doc(openId).update({ data })
  return publicUser({ ...user, ...data })
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }

  try {
    if (event.action === 'login') {
      return { success: true, data: publicUser(await ensureUser(OPENID, true)) }
    }

    if (event.action === 'me') {
      return { success: true, data: publicUser(await ensureUser(OPENID)) }
    }

    if (event.action === 'updateProfile') {
      return { success: true, data: await updateProfile(OPENID, event.profile) }
    }

    throw new Error('不支持的账号操作')
  } catch (error) {
    console.error('auth function failed', error)
    return { success: false, message: error.message || '账号服务暂时不可用' }
  }
}
