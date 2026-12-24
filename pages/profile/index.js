const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { reminderStore } = require('../../services/reminder-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

Page({
  data: {
    headerPaddingTop: 96,
    user: {},
    roleDescription: '',
    appVersion: '',
    icpRecordNo: '',
    hasPantry: false,
    hasReminders: false,
    reminderText: '',
  },

  onLoad() {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    this.unsubscribeAuth = authStore.subscribe(() => this.refresh())
    store.init()
    authStore.init().then(() => reminderStore.refresh()).then(() => this.refresh())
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
    const app = getApp()
    const view = store.profileView()
    const auth = authStore.view()
    const dinnerReminder = reminderStore.preference.dinner
    this.setData({
      roleDescription: auth.roleDescription,
      user: auth.user,
      appVersion: app.globalData.appVersion || '1.0.0',
      icpRecordNo: app.globalData.icpRecordNo || '蜀ICP备2025156600号-2X',
      hasPantry: view.hasPantry,
      hasReminders: view.hasPantry || dinnerReminder.templateReady,
      reminderText: !dinnerReminder.templateReady ? '库存里的食材快到期时提醒' : dinnerReminder.enabled ? `定好菜后，第二天 ${dinnerReminder.time} 提醒` : '菜单提醒已关闭',
    })
    updateTabBar(this, 3, view.metrics.shopping)
  },

  goPantry() { wx.navigateTo({ url: '/pages/pantry/index' }) },
  goExpenses() { wx.navigateTo({ url: '/pages/expenses/index' }) },
  goReminders() { wx.navigateTo({ url: '/pages/reminders/index' }) },
  goPreferences() { wx.navigateTo({ url: '/pages/preferences/index' }) },

  async resetData() {
    if (!await authStore.requirePermission('kitchen:write')) return
    wx.showModal({
      title: '清空厨房数据',
      content: '这会清空买菜清单和食材库存，并同步到云端。今晚菜单和花费记录不受影响。',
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
