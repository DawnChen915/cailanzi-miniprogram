const { store } = require('../../services/kitchen-store')
const { preferenceStore } = require('../../services/preference-store')
const { reviewRecipe } = require('../../utils/diet-rules')
const { getHeaderPaddingTop } = require('../../utils/layout')

const commonIngredients = ['花生', '虾', '蟹', '牛奶', '鸡蛋', '香菜', '辣椒', '葱', '姜', '蒜']
const timeOptions = [15, 30, 45, 60, 90]

Page({
  data: {
    headerPaddingTop: 96,
    exclusions: [],
    customIngredient: '',
    familyText: '',
    effectText: '',
    garnishText: '',
    preferredMaxTime: 45,
    preferredTimeIndex: 2,
    timeLabels: ['15分钟内', '30分钟内', '45分钟内', '60分钟内', '90分钟内'],
    favoriteCount: 0,
    hiddenRecipes: [],
    saving: false,
  },

  onLoad() {
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = preferenceStore.subscribe(() => this.refresh())
    store.init()
    preferenceStore.init().then(() => this.refresh())
    this.refresh()
  },

  onShow() { preferenceStore.refresh().catch(() => {}) },
  onUnload() { if (this.unsubscribe) this.unsubscribe() },
  goBack() { wx.navigateBack() },

  refresh() {
    const preference = preferenceStore.data
    const excluded = preference.excludedIngredients || []
    const exclusionNames = commonIngredients.concat(excluded.filter((name) => !commonIngredients.includes(name)))
    const hiddenRecipes = (preference.hiddenIds || []).map((id) => store.findRecipe(id)).filter(Boolean)
    this.setData({
      exclusions: exclusionNames.map((name) => ({ name, selected: excluded.includes(name) })),
      preferredMaxTime: preference.preferredMaxTime,
      preferredTimeIndex: Math.max(0, timeOptions.indexOf(Number(preference.preferredMaxTime))),
      favoriteCount: (preference.favoriteIds || []).filter((id) => store.findRecipe(id)).length,
      hiddenRecipes,
      familyText: (preference.familyExcludedIngredients || []).join('、'),
    })
    this.updateEffect()
  },

  // Shows what the current choices do before they are saved; garnishes only leave a note on the dish.
  updateEffect() {
    const words = this.data.exclusions.filter((item) => item.selected).map((item) => item.name).concat(preferenceStore.data.familyExcludedIngredients || [])
    const reviews = words.length ? store.recipes.map((recipe) => reviewRecipe(recipe, words)) : []
    const usable = reviews.filter((review) => !review.avoided.length)
    const omitting = usable.filter((review) => review.omitted.length)
    const marks = Array.from(new Set(omitting.reduce((result, review) => result.concat(review.omitted), [])))
    this.setData({
      effectText: reviews.length ? `会避开 ${reviews.length - usable.length} 道菜，还能配 ${usable.length} 道` : '',
      garnishText: marks.length ? `其中 ${omitting.length} 道会提示别放${marks.join('、')}。如果是过敏，请再添加“${marks[0]}过敏”，整道菜都会避开。` : '',
    })
  },

  toggleExclusion(event) {
    const name = event.currentTarget.dataset.name
    this.setData({ exclusions: this.data.exclusions.map((item) => item.name === name ? { ...item, selected: !item.selected } : item) })
    this.updateEffect()
  },

  inputCustom(event) { this.setData({ customIngredient: event.detail.value }) },
  addCustom() {
    const name = String(this.data.customIngredient || '').trim().slice(0, 20)
    if (!name) return
    if (this.data.exclusions.some((item) => item.name === name)) return this.setData({ customIngredient: '' })
    this.setData({ exclusions: this.data.exclusions.concat({ name, selected: true }), customIngredient: '' })
    this.updateEffect()
    if (store.recipes.length && !store.recipes.some((recipe) => { const { avoided, omitted } = reviewRecipe(recipe, [name]); return avoided.length || omitted.length })) {
      wx.showToast({ title: `现有菜谱里没有用到“${name}”`, icon: 'none' })
    }
  },

  pickTime(event) {
    const index = Number(event.detail.value)
    this.setData({ preferredTimeIndex: index, preferredMaxTime: timeOptions[index] })
  },

  async saveSettings() {
    if (this.data.saving) return
    this.setData({ saving: true })
    try {
      await preferenceStore.saveDietary({
        excludedIngredients: this.data.exclusions.filter((item) => item.selected).map((item) => item.name),
        preferredMaxTime: this.data.preferredMaxTime,
      })
      wx.showToast({ title: '推荐偏好已保存', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ saving: false })
    }
  },

  async restoreRecipe(event) {
    try {
      await preferenceStore.toggleHidden(event.currentTarget.dataset.id, false)
      wx.showToast({ title: '已恢复推荐', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    }
  },
})
