const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

Page({
  data: {
    headerPaddingTop: 96,
    servings: 2,
    recipes: [],
    modalOpen: false,
    activeRecipe: null,
  },

  onLoad() {
    showShareMenu()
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
    const view = store.recipesView()
    const data = { servings: view.servings, recipes: view.recipes }
    if (this.data.modalOpen && this.data.activeRecipe) data.activeRecipe = store.recipeDetail(this.data.activeRecipe.id)
    this.setData(data)
    updateTabBar(this, 2, view.metrics.shopping)
  },

  async adjustServings(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.adjustServings(event.currentTarget.dataset.delta)
  },

  async toggleRecipe(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const id = event.detail && event.detail.id ? event.detail.id : event.currentTarget.dataset.id
    store.toggleRecipe(id)
  },

  openRecipe(event) {
    const activeRecipe = store.recipeDetail(event.detail.id)
    if (!activeRecipe) return wx.showToast({ title: '菜谱不存在', icon: 'none' })
    this.setTabBarHidden(true)
    this.setData({ modalOpen: true, activeRecipe })
  },

  closeModal() {
    this.setData({ modalOpen: false, activeRecipe: null })
    this.setTabBarHidden(false)
  },
  setTabBarHidden(hidden) {
    if (typeof this.getTabBar !== 'function') return
    const tabBar = this.getTabBar()
    if (tabBar) tabBar.setData({ hidden })
  },
  noop() {},

  async generateShopping() {
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      const count = store.generateShopping()
      wx.showToast({ title: count ? '已生成采购清单' : '库存充足，无需采购', icon: 'none' })
      wx.switchTab({ url: '/pages/shopping/index' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  async cookSelected() {
    if (!await authStore.requirePermission('kitchen:write')) return
    const plan = store.cookPlan()
    if (!plan.selected.length) return wx.showToast({ title: '请先选择菜谱', icon: 'none' })
    if (plan.incomplete.length) {
      wx.showModal({
        title: '食材还没有备齐',
        content: `${plan.incomplete.map((recipe) => recipe.name).join('、')}仍缺食材，过期库存不会计入可用数量。`,
        confirmText: '生成清单',
        cancelText: '返回检查',
        success: ({ confirm }) => { if (confirm) this.generateShopping() },
      })
      return
    }
    wx.showModal({
      title: '确认完成做菜',
      content: `${plan.selected.map((recipe) => recipe.name).join('、')}将按 ${plan.servings} 人份扣减库存。`,
      confirmText: '确认扣减',
      success: ({ confirm }) => {
        if (!confirm) return
        store.applyCookSelected(plan.selected)
        wx.showToast({ title: '做菜完成，库存已扣减', icon: 'success' })
      },
    })
  },

  // Enables WeChat forwarding from the recipes page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '菜篮子：按现有食材配今晚的菜',
      path: '/pages/recipes/index',
    })
  },

  // Enables sharing the recipes page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '菜篮子：按现有食材配今晚的菜' })
  },
})
