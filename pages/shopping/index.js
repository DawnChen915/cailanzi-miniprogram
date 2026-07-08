const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')

Page({
  data: {
    headerPaddingTop: 96,
    groups: [],
    metrics: {},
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
    const view = store.shoppingView()
    this.setData(view)
    updateTabBar(this, 3, view.metrics.shopping)
  },

  async regenerate() {
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      const count = store.generateShopping()
      wx.showToast({ title: count ? '采购清单已更新' : '库存充足，无需采购', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  async toggleShopping(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.toggleShopping(event.currentTarget.dataset.id)
  },

  async completePurchase() {
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      const count = store.completePurchase()
      wx.showToast({ title: `已入库 ${count} 项`, icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  goRecipes() { wx.switchTab({ url: '/pages/recipes/index' }) },
})
