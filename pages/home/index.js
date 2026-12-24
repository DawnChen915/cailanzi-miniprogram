const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { householdStore } = require('../../services/household-store')
const { preferenceStore } = require('../../services/preference-store')
const { dinnerStore } = require('../../services/dinner-store')
const { reminderStore } = require('../../services/reminder-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')
const { withCover, coverFileIds } = require('../../utils/recipe-view')
const { askMealChoice } = require('../../utils/meal-choice')
const { resolveCloudImageUrls } = require('../../utils/cloud-image-urls')

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function todayText() {
  const date = new Date()
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]}`
}

Page({
  data: {
    headerPaddingTop: 96,
    todayText: '',
    servings: 2,
    dishes: [],
    wanted: [],
    decided: false,
    shared: false,
    canShare: false,
    recipesReady: false,
    loadFailed: false,
    buyCount: 0,
    reminder: { visible: false, active: false, time: '' },
    detail: null,
  },

  onLoad(options = {}) {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribes = [store, householdStore, dinnerStore, reminderStore].map((source) => source.subscribe(() => this.refresh()))
    // Reminders sent before the pantry left the tab bar still open this page.
    if (options.from === 'expiry-reminder') wx.navigateTo({ url: '/pages/pantry/index' })
  },

  onShow() {
    dinnerStore.init()
    householdStore.refresh()
    authStore.init().then(() => reminderStore.refresh())
    this.refresh()
  },

  onHide() {
    dinnerStore.flush()
    store.flushCloudSave()
  },
  onUnload() {
    this.pageUnloaded = true
    ;(this.unsubscribes || []).forEach((unsubscribe) => unsubscribe())
  },

  onPullDownRefresh() {
    Promise.all([
      store.recipes.length ? null : store.loadCloudData(),
      householdStore.refresh({ force: true }),
      // Someone at home may just have added something they cannot eat.
      preferenceStore.refresh({ force: true }),
      dinnerStore.refresh(),
    ]).finally(() => wx.stopPullDownRefresh())
  },

  refresh() {
    const view = dinnerStore.view()
    const dishes = view.dishes.map(withCover)
    const wanted = view.wanted.map(withCover)
    const data = {
      ...view,
      dishes,
      wanted,
      todayText: todayText(),
      loadFailed: !view.recipesReady && store.sync.state === 'offline',
      buyCount: store.metrics().shopping,
      reminder: reminderStore.dinnerView(),
    }
    if (this.data.detail) data.detail = this.detailView(this.data.detail.id)
    this.setData(data)
    updateTabBar(this, 0, store.metrics().shopping)
    this.resolveImages(view.dishes.concat(view.wanted))
  },

  // Loads cover URLs once per set of dishes, then renders again with the resolved images.
  async resolveImages(recipes) {
    const fileIds = coverFileIds(recipes)
    const key = fileIds.join()
    if (!key || key === this.resolvedImagesKey) return
    this.resolvedImagesKey = key
    await resolveCloudImageUrls(fileIds)
    if (!this.pageUnloaded && key === this.resolvedImagesKey) this.refresh()
  },

  // Runs one menu edit after the permission check and reports rule violations as a toast.
  async edit(action) {
    if (!await authStore.requirePermission('kitchen:write')) return false
    try {
      action()
      return true
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
      return false
    }
  },

  adjustServings(event) { return this.edit(() => dinnerStore.adjustServings(event.currentTarget.dataset.delta)) },
  replan() { return this.edit(() => dinnerStore.replan()) },
  swapDish(event) {
    return this.edit(() => {
      if (!dinnerStore.swap(event.currentTarget.dataset.id)) throw new Error('没有同类的菜可以换了')
    })
  },
  removeDish() {
    const { id } = this.data.detail
    this.closeDetail()
    return this.edit(() => dinnerStore.toggleDish(id))
  },
  async takeWanted(event) {
    const { id } = event.currentTarget.dataset
    const choice = dinnerStore.needsMealChoice(id) ? await askMealChoice(store.findRecipe(id).name) : 'keep'
    return choice && this.edit(() => (choice === 'only' ? dinnerStore.serveOnly(id) : dinnerStore.takeWanted(id)))
  },
  followVotes() { return this.edit(() => dinnerStore.followVotes()) },
  reopen() { return this.edit(() => dinnerStore.reopen()) },

  async decide() {
    // WeChat only shows its consent sheet during the tap itself, so this has to come before anything is awaited.
    const canDecide = this.data.dishes.length > 0 && authStore.hasPermission('kitchen:write')
    const consent = canDecide ? reminderStore.askForDinner() : Promise.resolve(false)
    if (!await this.edit(() => dinnerStore.decide())) return
    await consent
    wx.showToast({ title: '买菜清单已备好', icon: 'success' })
  },
  async remindMe() {
    if (!await reminderStore.askForDinner({ requested: true })) wx.showToast({ title: '没有开启提醒', icon: 'none' })
  },

  detailView(id) {
    const detail = dinnerStore.dishDetail(id)
    return detail && withCover(detail)
  },
  openDetail(event) {
    const detail = this.detailView(event.currentTarget.dataset.id)
    if (!detail) return
    this.setTabBarHidden(true)
    this.setData({ detail })
  },
  closeDetail() {
    this.setData({ detail: null })
    this.setTabBarHidden(false)
  },
  setTabBarHidden(hidden) {
    const tabBar = typeof this.getTabBar === 'function' && this.getTabBar()
    if (tabBar) tabBar.setData({ hidden })
  },
  noop() {},

  goRecipes() { wx.switchTab({ url: '/pages/recipes/index' }) },
  goShopping() { wx.switchTab({ url: '/pages/shopping/index' }) },

  // The share link comes from the cloud, so sharing has to wait until the first sync succeeds.
  shareUnavailable() {
    wx.showToast({ title: '正在连接云端，稍后再发', icon: 'none' })
    dinnerStore.refresh()
  },

  // Forwards tonight's table; relatives open it and choose dishes without joining the household.
  onShareAppMessage() {
    const share = dinnerStore.prepareShare()
    if (!share) return createShareAppMessage({ title: '今晚吃什么？打开就有一桌菜', path: '/pages/home/index' })
    const names = share.recipes.slice(0, 3).map((recipe) => recipe.name).join('、')
    return createShareAppMessage({
      title: share.decided ? `今晚吃：${names}` : `今晚想吃哪道？${names}…点开选`,
      path: `/pages/table/index?id=${share.token}`,
      imageUrl: share.recipes.map((recipe) => withCover(recipe).imageSource).find(Boolean) || '',
    })
  },

  // Moments links cannot carry a private table, so they only introduce the mini program.
  onShareTimeline() {
    return createShareTimeline({ title: '今晚吃什么？打开就有一桌菜' })
  },
})
