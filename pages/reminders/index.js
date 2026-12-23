const { reminderStore } = require('../../services/reminder-store')
const { store } = require('../../services/kitchen-store')
const { getHeaderPaddingTop } = require('../../utils/layout')

Page({
  data: {
    headerPaddingTop: 96,
    loading: true,
    loadFailed: false,
    hasPantry: false,
    dinner: reminderStore.preference.dinner,
    saving: false,
    enabled: false,
    reminderTime: '19:00',
    leadDays: 1,
    leadOptions: ['到期当天', '提前1天', '提前2天', '提前3天'],
    availableCount: 0,
    templateId: '',
    templateReady: false,
    subscriptionStatus: 'unknown',
  },

  onLoad() {
    this.setData({ headerPaddingTop: getHeaderPaddingTop(), hasPantry: store.state.pantry.length > 0 })
    this.load()
  },

  async load() {
    try {
      this.setData({ ...(await reminderStore.load()), loading: false })
    } catch (error) {
      this.setData({ loading: false, loadFailed: true })
      wx.showToast({ title: error.message || '提醒设置加载失败', icon: 'none' })
    }
  },

  goBack() { wx.navigateBack() },

  // The menu reminder has only two settings, so each one is saved as soon as it changes.
  async saveDinner(changes) {
    const { dinner } = this.data
    this.setData({ dinner: { ...dinner, ...changes } })
    try {
      const { dinner: saved } = await reminderStore.saveDinner(changes)
      this.setData({ dinner: saved })
    } catch (error) {
      this.setData({ dinner })
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    }
  },
  toggleDinner(event) { return this.saveDinner({ enabled: event.detail.value }) },
  pickDinnerTime(event) { return this.saveDinner({ time: event.detail.value }) },
  async requestDinner() {
    const accepted = await reminderStore.askForDinner({ requested: true })
    this.setData({ dinner: reminderStore.preference.dinner })
    wx.showToast({ title: accepted ? '好，多提醒一次' : '没有开启提醒', icon: 'none' })
  },

  toggleEnabled(event) { this.setData({ enabled: event.detail.value }) },
  pickTime(event) { this.setData({ reminderTime: event.detail.value }) },
  pickLead(event) { this.setData({ leadDays: Number(event.detail.value) }) },

  async saveSettings() {
    if (this.data.saving) return
    this.setData({ saving: true })
    try {
      const preference = await reminderStore.save({ enabled: this.data.enabled, reminderTime: this.data.reminderTime, leadDays: this.data.leadDays })
      this.setData(preference)
      wx.showToast({ title: '提醒设置已保存', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ saving: false })
    }
  },

  requestReminder() {
    if (!this.data.templateReady || !this.data.templateId) {
      wx.showToast({ title: '请先配置订阅消息模板', icon: 'none' })
      return
    }
    wx.requestSubscribeMessage({
      tmplIds: [this.data.templateId],
      success: async (result) => {
        const status = result[this.data.templateId] || 'reject'
        try {
          const preference = await reminderStore.register(status)
          this.setData(preference)
          wx.showToast({ title: status === 'accept' ? '下一次提醒已开启' : '未开启消息提醒', icon: 'none' })
        } catch (error) {
          wx.showToast({ title: error.message || '订阅状态保存失败', icon: 'none' })
        }
      },
      fail: () => wx.showToast({ title: '暂时无法申请提醒', icon: 'none' }),
    })
  },
})
