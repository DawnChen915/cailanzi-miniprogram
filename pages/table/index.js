const { callCloud } = require('../../utils/cloud')
const { getHeaderPaddingTop } = require('../../utils/layout')
const { createShareAppMessage } = require('../../utils/share')
const { SLOT_LABELS, classifyRecipe } = require('../../utils/dinner-planner')
const { withCover, coverFileIds } = require('../../utils/recipe-view')
const { resolveCloudImageUrls } = require('../../utils/cloud-image-urls')

function sameSet(left, right) {
  return left.length === right.length && left.every((id) => right.includes(id))
}

// Server messages are written for people; raw network errors are not, so they get a plain replacement.
function readableError(error) {
  const message = String(error && error.message || '')
  return /[\u4e00-\u9fa5]/.test(message) ? message : '网络不太顺，请再试一次'
}

// The page relatives land on from a shared card. It never requires joining the household.
Page({
  data: {
    headerPaddingTop: 96,
    loading: true,
    errorText: '',
    table: null,
    mode: 'vote',
    groups: [],
    nickname: '',
    selectedCount: 0,
    changed: false,
    submitting: false,
  },

  onLoad(options = {}) {
    this.token = String(options.id || '')
    this.selectedIds = []
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    if (wx.showShareMenu) wx.showShareMenu({ menus: ['shareAppMessage'] })
  },

  // Reloading on every show keeps other people's choices fresh when returning from the chat.
  onShow() { this.load() },
  onUnload() { this.pageUnloaded = true },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()) },

  async load() {
    try {
      this.applyTable(await callCloud('dinner', 'openTable', { token: this.token }))
    } catch (error) {
      if (this.data.table) wx.showToast({ title: '刷新失败，请稍后再试', icon: 'none' })
      else this.setData({ loading: false, errorText: readableError(error) })
    }
  },

  // Keeps choices the visitor has not submitted yet when fresh data arrives.
  applyTable(table, submitted = false) {
    if (submitted || !this.data.changed) this.selectedIds = table.mine.recipeIds.slice()
    else this.selectedIds = this.selectedIds.filter((id) => table.candidates.includes(id))
    this.savedIds = table.mine.recipeIds.slice()
    const mode = table.expired ? 'expired' : table.status === 'decided' ? 'decided' : 'vote'
    this.setData({ loading: false, errorText: '', table, mode, nickname: this.data.nickname || table.mine.nickname })
    this.render()
    resolveCloudImageUrls(coverFileIds(table.recipes)).then(() => { if (!this.pageUnloaded) this.render() })
  },

  render() {
    const { table, mode } = this.data
    const visibleIds = mode === 'vote' ? table.candidates : table.dishes
    const byId = new Map(table.recipes.map((recipe) => [recipe.id, recipe]))
    const dishes = visibleIds.map((id) => byId.get(id)).filter(Boolean).map((recipe) => {
      const names = table.votes.byDish[recipe.id] || []
      return { ...withCover(recipe), slot: classifyRecipe(recipe), selected: this.selectedIds.includes(recipe.id), wantedText: names.length ? `${names.join('、')}想吃` : '' }
    })
    this.setData({
      groups: Object.keys(SLOT_LABELS).map((slot) => ({ slot, label: SLOT_LABELS[slot], dishes: dishes.filter((dish) => dish.slot === slot) })).filter((group) => group.dishes.length),
      selectedCount: this.selectedIds.length,
      changed: !sameSet(this.selectedIds, this.savedIds),
    })
  },

  toggleDish(event) {
    if (this.data.mode !== 'vote' || this.data.submitting) return
    const { id } = event.currentTarget.dataset
    this.selectedIds = this.selectedIds.includes(id) ? this.selectedIds.filter((item) => item !== id) : this.selectedIds.concat(id)
    this.render()
  },

  inputNickname(event) { this.setData({ nickname: event.detail.value }) },

  async submit() {
    if (this.data.submitting) return
    if (!this.data.changed) return wx.showToast({ title: this.data.selectedCount ? '已经告诉家人了' : '先点一道想吃的', icon: 'none' })
    this.setData({ submitting: true })
    try {
      const recipeIds = this.selectedIds
      const table = await callCloud('dinner', 'vote', { payload: { token: this.token, recipeIds, nickname: String(this.data.nickname || '').trim() } })
      this.applyTable(table, true)
      wx.showToast({ title: recipeIds.length ? '选好啦' : '已撤回', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: readableError(error), icon: 'none' })
      // The host may have decided while this page was open.
      this.load()
    } finally {
      this.setData({ submitting: false })
    }
  },

  goHome() { wx.switchTab({ url: '/pages/home/index' }) },

  onShareAppMessage() {
    const { table, mode } = this.data
    if (!table || mode === 'expired') return createShareAppMessage({ title: '今晚吃什么？打开就有一桌菜', path: '/pages/home/index' })
    return createShareAppMessage({
      title: mode === 'decided' ? '今晚的菜定好啦' : '今晚想吃哪道？点开选',
      path: `/pages/table/index?id=${this.token}`,
    })
  },
})
