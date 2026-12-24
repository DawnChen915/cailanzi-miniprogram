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

// Refuses an oversized avatar before it uses up an upload; the cloud checks the size again.
function fileSize(filePath) {
  if (typeof wx.getFileInfo !== 'function') return Promise.resolve(0)
  return new Promise((resolve) => {
    wx.getFileInfo({ filePath, success: ({ size }) => resolve(Number(size) || 0), fail: () => resolve(0) })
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
    if (!['jpg', 'jpeg', 'png'].includes(extension)) throw new Error('头像仅支持 JPG 或 PNG')
    if (await fileSize(filePath) > 2 * 1024 * 1024) throw new Error('头像不能超过 2MB')
    const { cloudPath } = await callCloud('auth', 'createUploadPath', { extension })
    return uploadFile(cloudPath, filePath)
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
      : '今晚菜单、菜谱和买菜清单'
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
