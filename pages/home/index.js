const { store } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { preferenceStore } = require('../../services/preference-store')
const { householdStore } = require('../../services/household-store')
const { decorateActivities } = require('../../utils/family-activity')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

Page({
  data: {
    headerPaddingTop: 96,
    metrics: {},
    attention: [],
    suggested: [],
    familyFeedVisible: false,
    familyName: '',
    familyWishes: [],
    familyCooked: [],
  },

  onLoad() {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    this.unsubscribePreferences = preferenceStore.subscribe(() => this.refresh())
    this.unsubscribeHousehold = householdStore.subscribe(() => this.refresh())
    store.init()
    preferenceStore.init()
    householdStore.init()
    this.refresh()
  },

  onShow() {
    store.init()
    preferenceStore.refresh()
    householdStore.refresh()
    this.refresh()
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
    if (this.unsubscribePreferences) this.unsubscribePreferences()
    if (this.unsubscribeHousehold) this.unsubscribeHousehold()
  },

  refresh() {
    const view = store.homeView()
    const household = householdStore.household || { mealWishes: [], recentActivities: [] }
    const activities = decorateActivities(household.recentActivities, household)
    const familyWishes = (household.mealWishes || []).slice(0, 3).map((wish) => {
      const names = (wish.members || []).map((member) => member.isSelf ? '我' : member.nickname)
      return { ...wish, mark: String(wish.recipeName || '菜').slice(0, 1), memberText: wish.count > 2 ? `${names.slice(0, 2).join('、')}等${wish.count}人想吃` : `${names.join('、')}想吃` }
    })
    const familyCooked = activities.filter((activity) => activity.type === 'cooking_completed' && activity.isToday).slice(0, 2)
    this.setData({ ...view, familyFeedVisible: Number(household.memberCount || 1) > 1, familyName: household.name || '家庭厨房', familyWishes, familyCooked })
    updateTabBar(this, 0, view.metrics.shopping)
  },

  async openAdd() {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.requestAdd()
    wx.switchTab({ url: '/pages/pantry/index' })
  },

  goPantry() { wx.switchTab({ url: '/pages/pantry/index' }) },
  goRecipes() { wx.switchTab({ url: '/pages/recipes/index' }) },
  goFamily() { wx.navigateTo({ url: '/pages/family/index' }) },
  onPullDownRefresh() {
    Promise.all([householdStore.refresh({ force: true }), preferenceStore.refresh({ force: true })]).finally(() => {
      this.refresh()
      wx.stopPullDownRefresh()
    })
  },
  quickSetup() {
    store.requestQuickSetup()
    wx.switchTab({ url: '/pages/pantry/index' })
  },

  // Enables WeChat forwarding from the home page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '菜篮子：今天吃什么先看家里有什么',
      path: '/pages/home/index',
    })
  },

  // Enables sharing the home page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '菜篮子：今天吃什么先看家里有什么' })
  },
})
