const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { householdStore } = require('../../services/household-store')
const { reminderStore } = require('../../services/reminder-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

Page({
  data: {
    headerPaddingTop: 96,
    user: {},
    roleDescription: '',
    avatarText: '菜',
    draftNickname: '',
    draftAvatarUrl: '',
    profileDirty: false,
    savingProfile: false,
    appVersion: '',
    icpRecordNo: '',
    household: {},
    householdTitle: '正在连接家庭厨房',
    householdDetail: '',
    hasPantry: false,
    hasReminders: false,
    reminderText: '',
  },

  onLoad() {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    this.unsubscribeAuth = authStore.subscribe(() => this.refresh())
    this.unsubscribeHousehold = householdStore.subscribe(() => this.refresh())
    store.init()
    authStore.init().then(() => reminderStore.refresh()).then(() => this.refresh())
    householdStore.init().then(() => this.refresh())
    this.refresh()
  },

  onShow() {
    store.init()
    householdStore.refresh().then(async () => {
      const household = householdStore.household
      if (householdStore.state === 'ready' && household && store.householdId && household.id !== store.householdId) await store.switchHousehold()
      this.refresh()
    }).catch(() => {})
    this.refresh()
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
    if (this.unsubscribeAuth) this.unsubscribeAuth()
    if (this.unsubscribeHousehold) this.unsubscribeHousehold()
  },

  refresh() {
    const app = getApp()
    const view = store.profileView()
    const auth = authStore.view()
    const family = householdStore.view()
    const user = auth.user || {}
    const dinnerReminder = reminderStore.preference.dinner
    const nextData = {
      roleDescription: auth.roleDescription,
      user,
      avatarText: user.nickname ? user.nickname.slice(0, 1) : '菜',
      appVersion: app.globalData.appVersion || '1.0.0',
      icpRecordNo: app.globalData.icpRecordNo || '蜀ICP备2025156600号-2X',
      household: family.household,
      householdTitle: family.householdTitle,
      householdDetail: family.householdDetail,
      hasPantry: view.hasPantry,
      hasReminders: view.hasPantry || dinnerReminder.templateReady,
      reminderText: !dinnerReminder.templateReady ? '库存里的食材快到期时提醒' : dinnerReminder.enabled ? `定好菜后，第二天 ${dinnerReminder.time} 提醒` : '菜单提醒已关闭',
    }
    if (!this.data.profileDirty) {
      nextData.draftNickname = user.nickname || ''
      nextData.draftAvatarUrl = user.avatarUrl || ''
    }
    this.setData(nextData)
    updateTabBar(this, 3, view.metrics.shopping)
  },

  inputNickname(event) {
    this.setData({ draftNickname: event.detail.value, profileDirty: true })
  },

  // Automatically persists the nickname after the user finishes editing it.
  finishNicknameEdit() {
    this.queueProfileSave()
  },

  // Immediately persists a newly selected avatar without requiring a save button.
  chooseAvatar(event) {
    const avatarUrl = event.detail && event.detail.avatarUrl
    if (!avatarUrl) return
    this.setData({ draftAvatarUrl: avatarUrl, profileDirty: true })
    this.queueProfileSave()
  },

  // Queues edits made while another profile save is still in flight.
  queueProfileSave() {
    if (!this.data.profileDirty) return
    this.profileSaveQueued = true
    if (!this.data.savingProfile) this.saveProfile()
  },

  // Uploads the avatar when needed, saves the current profile snapshot, and preserves later edits.
  async saveProfile() {
    if (this.data.savingProfile) return
    this.profileSaveQueued = false
    const nickname = String(this.data.draftNickname || '').trim()
    if (!nickname) {
      wx.showToast({ title: '请填写昵称', icon: 'none' })
      return
    }

    const preview = this.data.draftAvatarUrl
    let changedDuringSave = false
    this.setData({ savingProfile: true })
    try {
      let avatarFileId = this.data.user.avatarUrl || ''
      if (preview && !preview.startsWith('cloud://')) avatarFileId = await authStore.uploadAvatar(preview)
      await authStore.updateProfile({ nickname, avatarFileId })
      changedDuringSave = String(this.data.draftNickname || '').trim() !== nickname || this.data.draftAvatarUrl !== preview
      this.setData({ profileDirty: changedDuringSave })
      this.refresh()
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ savingProfile: false })
      if (this.profileSaveQueued || changedDuringSave) this.saveProfile()
    }
  },

  goFamily() { wx.navigateTo({ url: '/pages/family/index' }) },
  goPantry() { wx.navigateTo({ url: '/pages/pantry/index' }) },
  goExpenses() { wx.navigateTo({ url: '/pages/expenses/index' }) },
  goReminders() { wx.navigateTo({ url: '/pages/reminders/index' }) },
  goPreferences() { wx.navigateTo({ url: '/pages/preferences/index' }) },

  async resetData() {
    if (!await authStore.requirePermission('kitchen:write')) return
    wx.showModal({
      title: '清空厨房数据',
      content: '这会清空买菜清单和食材库存，并同步到云端，家人的也会一起清空。今晚菜单和花费记录不受影响。',
      success: ({ confirm }) => {
        if (!confirm) return
        store.resetData()
        wx.showToast({ title: '已清空', icon: 'success' })
      },
    })
  },

  // Enables WeChat forwarding from the profile page while landing recipients on home.
  onShareAppMessage() {
    return createShareAppMessage({

      title: '买菜好难：打开就有今晚的一桌菜',
    })
  },
  // Enables sharing the app entry to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '买菜好难：打开就有今晚的一桌菜' })
  },
})
