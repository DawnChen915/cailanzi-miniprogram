const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')

Page({
  data: {
    headerPaddingTop: 96,
    syncState: 'connecting',
    syncTitle: '正在连接云端',
    syncDetail: '本地数据可继续使用',
    authState: 'connecting',
    authTitle: '正在验证微信身份',
    authDetail: '',
    user: {},
    roleDescription: '',
    avatarText: '菜',
    draftNickname: '',
    draftAvatarUrl: '',
    profileDirty: false,
    savingProfile: false,
  },

  onLoad() {
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    this.unsubscribeAuth = authStore.subscribe(() => this.refresh())
    store.init()
    authStore.init().then(() => this.refresh())
    this.refresh()
  },

  onShow() {
    store.init()
    this.refresh()
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
    if (this.unsubscribeAuth) this.unsubscribeAuth()
  },

  refresh() {
    const view = store.profileView()
    const auth = authStore.view()
    const user = auth.user || {}
    const nextData = {
      syncState: view.syncState,
      syncTitle: view.syncTitle,
      syncDetail: view.syncDetail,
      authState: auth.authState,
      authTitle: auth.authTitle,
      authDetail: auth.authDetail,
      roleDescription: auth.roleDescription,
      user,
      avatarText: user.nickname ? user.nickname.slice(0, 1) : '菜',
    }
    if (!this.data.profileDirty) {
      nextData.draftNickname = user.nickname || ''
      nextData.draftAvatarUrl = user.avatarUrl || ''
    }
    this.setData(nextData)
    updateTabBar(this, 4, view.metrics.shopping)
  },

  inputNickname(event) {
    this.setData({ draftNickname: event.detail.value, profileDirty: true })
  },

  chooseAvatar(event) {
    const avatarUrl = event.detail && event.detail.avatarUrl
    if (avatarUrl) this.setData({ draftAvatarUrl: avatarUrl, profileDirty: true })
  },

  async saveProfile() {
    if (this.data.savingProfile) return
    const nickname = String(this.data.draftNickname || '').trim()
    if (!nickname) {
      wx.showToast({ title: '请填写昵称', icon: 'none' })
      return
    }

    this.setData({ savingProfile: true })
    try {
      let avatarFileId = this.data.user.avatarUrl || ''
      const preview = this.data.draftAvatarUrl
      if (preview && !preview.startsWith('cloud://')) avatarFileId = await authStore.uploadAvatar(preview)
      await authStore.updateProfile({ nickname, avatarFileId })
      this.setData({ profileDirty: false })
      this.refresh()
      wx.showToast({ title: '资料已保存', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ savingProfile: false })
    }
  },

  retryLogin() { authStore.login() },

  async syncNow() {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.syncNow()
  },

  async resetData() {
    if (!await authStore.requirePermission('kitchen:write')) return
    wx.showModal({
      title: '恢复示例数据',
      content: '这会替换当前库存和采购清单，并同步到云端。',
      success: ({ confirm }) => {
        if (!confirm) return
        store.resetData()
        wx.showToast({ title: '示例数据已恢复', icon: 'success' })
      },
    })
  },
})
