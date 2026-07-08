const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')

Page({
  data: {
    headerPaddingTop: 96,
    metrics: {},
    attention: [],
    suggested: [],
  },

  onLoad() {
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    store.init()
    this.refresh()
  },

  onShow() {
    store.init()
    this.refresh()
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
  },

  refresh() {
    const view = store.homeView()
    this.setData(view)
    updateTabBar(this, 0, view.metrics.shopping)
  },

  async openAdd() {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.requestAdd()
    wx.switchTab({ url: '/pages/pantry/index' })
  },

  goPantry() { wx.switchTab({ url: '/pages/pantry/index' }) },
  goRecipes() { wx.switchTab({ url: '/pages/recipes/index' }) },
})
