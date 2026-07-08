const { callCloud, getErrorMessage } = require('../utils/cloud')

const STORAGE_KEY = 'cailanzi_auth_user_v1'

function wxLogin() {
  if (typeof wx.login !== 'function') return Promise.resolve()
  return new Promise((resolve, reject) => {
    wx.login({ success: resolve, fail: reject })
  })
}

function uploadFile(cloudPath, filePath) {
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: ({ fileID }) => resolve(fileID),
      fail: reject,
    })
  })
}

class AuthStore {
  constructor() {
    this.user = null
    this.state = 'idle'
    this.error = ''
    this.listeners = []
    this.initPromise = null
  }

  init() {
    if (this.initPromise) return this.initPromise
    const cached = wx.getStorageSync(STORAGE_KEY)
    if (cached && typeof cached === 'object') this.user = cached
    this.initPromise = this.login({ silent: true })
    return this.initPromise
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter((item) => item !== listener) }
  }

  emit() {
    this.listeners.slice().forEach((listener) => listener())
  }

  setState(state, error = '') {
    this.state = state
    this.error = error
    this.emit()
  }

  saveUser(user) {
    this.user = user
    wx.setStorageSync(STORAGE_KEY, user)
    this.setState(user.status === 'disabled' ? 'disabled' : 'ready')
    return user
  }

  async login(options = {}) {
    if (!wx.cloud) {
      this.setState('offline', '当前微信版本不支持云开发')
      return this.user
    }

    this.setState('connecting')
    try {
      await wxLogin()
      return this.saveUser(await callCloud('auth', 'login'))
    } catch (error) {
      this.setState('offline', getErrorMessage(error))
      if (!options.silent) wx.showToast({ title: '登录暂时不可用', icon: 'none' })
      return this.user
    }
  }

  hasPermission(permission) {
    return Boolean(this.user && Array.isArray(this.user.permissions) && this.user.permissions.includes(permission))
  }

  async requirePermission(permission) {
    if (!this.initPromise) await this.init()
    else await this.initPromise

    if (this.hasPermission(permission)) return true
    const title = this.user && this.user.status === 'disabled' ? '当前账号已停用' : '当前账号没有此操作权限'
    wx.showToast({ title, icon: 'none' })
    return false
  }

  async uploadAvatar(filePath) {
    if (!wx.cloud || !filePath) throw new Error('请选择头像')
    const extensionMatch = String(filePath).match(/\.([a-zA-Z0-9]+)(?:\?|$)/)
    const extension = extensionMatch ? extensionMatch[1].toLowerCase() : 'png'
    const random = Math.random().toString(36).slice(2, 10)
    return uploadFile(`avatars/${Date.now()}-${random}.${extension}`, filePath)
  }

  async updateProfile(profile) {
    if (!await this.requirePermission('profile:write')) throw new Error('没有修改资料的权限')
    this.setState('connecting')
    try {
      return this.saveUser(await callCloud('auth', 'updateProfile', { profile }))
    } catch (error) {
      this.setState('offline', getErrorMessage(error))
      throw error
    }
  }

  view() {
    const user = this.user || {}
    const roleDescription = user.role === 'admin'
      ? '可管理厨房数据、菜谱和订单'
      : '可管理自己的库存、菜谱和采购清单'
    return {
      user,
      authState: this.state,
      authTitle: this.state === 'ready' ? '微信身份已连接' : this.state === 'disabled' ? '账号已停用' : this.state === 'connecting' ? '正在验证微信身份' : '暂时离线使用',
      authDetail: this.state === 'offline' ? this.error || '恢复网络后可重新登录' : roleDescription,
      roleDescription,
    }
  }
}

module.exports = {
  authStore: new AuthStore(),
}
