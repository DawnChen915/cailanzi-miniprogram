const { store, units } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { preferenceStore } = require('../../services/preference-store')
const { householdStore } = require('../../services/household-store')
const { dinnerStore } = require('../../services/dinner-store')
const { callCloud } = require('../../utils/cloud')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')
const { withCover, coverFileIds } = require('../../utils/recipe-view')
const { askMealChoice } = require('../../utils/meal-choice')
const { resolveCloudImageUrls } = require('../../utils/cloud-image-urls')

// Formats only the existing per-person calorie field so card metadata never falls back to cooking time.
function recipeCalorieText(recipe) {
  const calories = Number(recipe && recipe.calories)
  if (!Number.isFinite(calories) || calories <= 0) return '热量待补充'
  return `${recipe.caloriesEstimated ? '约 ' : ''}${Math.round(calories)} 千卡/人`
}

// Only light recipes come with reviewed figures; everything else shows the rough calorie estimate alone.
function nutritionView({ nutrition, dishKind }) {
  if (!nutrition) return null
  return {
    items: [
      { label: '热量', value: nutrition.energyKcal, unit: '千卡' },
      { label: '蛋白质', value: nutrition.proteinG, unit: '克' },
      { label: '碳水', value: nutrition.carbohydrateG, unit: '克' },
      { label: '脂肪', value: nutrition.fatG, unit: '克' },
    ],
    note: `按配方估算，已算上油和酱料${dishKind === 'dish' ? '，只算这一道菜' : ''}。数据来源：${nutrition.sourceLabel}`,
  }
}

function decorateRecipe(recipe) {
  return recipe ? { ...withCover(recipe), calorieText: recipeCalorieText(recipe), nutritionView: nutritionView(recipe) } : null
}

function emptyCustomForm() {
  return {
    id: '',
    name: '',
    time: '30',
    calories: '',
    base: '2',
    imageFileId: '',
    imagePreview: '',
    ingredients: [{ name: '', amount: '', unit: '克' }],
    steps: [{ text: '' }],
  }
}

// Opens the system album/camera picker and returns one compressed image path.
function chooseRecipeImage() {
  return new Promise((resolve, reject) => {
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: (res) => resolve(res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath),
        fail: reject,
      })
      return
    }
    wx.chooseImage({
      count: 1,
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => resolve(res.tempFilePaths && res.tempFilePaths[0]),
      fail: reject,
    })
  })
}

// Requests a caller-scoped path from the server, then uploads the selected dish image.
async function uploadRecipeImage(filePath) {
  if (!wx.cloud || !filePath) return Promise.reject(new Error('当前微信基础库不支持云开发'))
  const extension = (String(filePath).match(/\.(png|jpg|jpeg)$/i) || [])[1] || 'jpg'
  const issued = await callCloud('kitchen', 'createUploadPath', { kind: 'recipe-image', extension })
  if (!issued || !issued.cloudPath) throw new Error('无法创建安全的菜谱图片上传路径')
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath: issued.cloudPath,
      filePath,
      success: ({ fileID }) => resolve(fileID),
      fail: reject,
    })
  })
}

// Explicitly compresses camera/album images because picker compression is not reliable on every base library.
function compressRecipeImage(filePath) {
  if (!wx.compressImage || !filePath) return Promise.resolve(filePath)
  return new Promise((resolve) => {
    wx.compressImage({
      src: filePath,
      quality: 60,
      success: (res) => resolve(res.tempFilePath || filePath),
      fail: () => resolve(filePath),
    })
  })
}

function recipeImageSize(filePath) {
  if (!wx.getFileInfo || !filePath) return Promise.resolve(0)
  return new Promise((resolve) => {
    wx.getFileInfo({ filePath, success: (res) => resolve(Number(res.size || 0)), fail: () => resolve(0) })
  })
}

// Produces the upload-ready image and blocks unexpectedly large files after compression.
async function prepareRecipeImage(filePath) {
  const compressedPath = await compressRecipeImage(filePath)
  const size = await recipeImageSize(compressedPath)
  if (size > 5 * 1024 * 1024) throw new Error('图片压缩后仍超过 5MB，请重新选择')
  return compressedPath
}

Page({
  data: {
    headerPaddingTop: 96,
    recipes: [],
    recipeFilters: [],
    recipeFilter: 'all',
    recipeQuery: '',
    selectedCount: 0,
    dinnerDecided: false,
    hiddenPreferenceCount: 0,
    modalOpen: false,
    activeRecipe: null,
    activeImageSource: '',
    wishUpdating: false,
    customModalOpen: false,
    customForm: emptyCustomForm(),
    customImagePath: '',
    customSaving: false,
    unitOptions: units,
    publicImageUploading: false,
  },

  onLoad() {
    this.pageUnloaded = false
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribes = [store, preferenceStore, householdStore, dinnerStore].map((source) => source.subscribe(() => this.refresh()))
  },

  onShow() {
    dinnerStore.init()
    householdStore.refresh()
    this.refresh()
  },

  onHide() {
    dinnerStore.flush()
    store.flushCloudSave()
  },
  onUnload() {
    this.pageUnloaded = true
    this.imageResolveRequestId = (this.imageResolveRequestId || 0) + 1
    ;(this.unsubscribes || []).forEach((unsubscribe) => unsubscribe())
  },

  refresh(skipImageResolution = false) {
    const selectedIds = dinnerStore.state.dishes
    const view = store.recipesView(this.data.recipeFilter, this.data.recipeQuery, selectedIds)
    const data = {
      recipes: view.recipes.map(decorateRecipe),
      recipeFilters: view.recipeFilters,
      hiddenPreferenceCount: view.hiddenPreferenceCount,
      selectedCount: dinnerStore.recipesOf(selectedIds).length,
      dinnerDecided: dinnerStore.state.status === 'decided',
    }
    if (this.data.modalOpen && this.data.activeRecipe) {
      data.activeRecipe = this.activeRecipeView(this.data.activeRecipe.id)
      data.activeImageSource = data.activeRecipe && data.activeRecipe.imageSource || ''
    }
    this.setData(data)
    updateTabBar(this, 1, view.metrics.shopping)
    if (!skipImageResolution) this.resolveRecipeImages(view.recipes)
  },

  activeRecipeView(id) { return decorateRecipe(store.recipeDetail(id, dinnerStore.state.dishes.includes(id))) },

  // Exchanges permanent cloud file IDs for temporary HTTPS URLs without ever storing expiring URLs in recipe data.
  async resolveRecipeImages(recipes) {
    const requestId = (this.imageResolveRequestId || 0) + 1
    this.imageResolveRequestId = requestId
    await resolveCloudImageUrls(coverFileIds(recipes))
    if (!this.pageUnloaded && requestId === this.imageResolveRequestId) this.refresh(true)
  },

  async toggleRecipe(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const id = event.detail && event.detail.id ? event.detail.id : event.currentTarget.dataset.id
    try {
      const choice = dinnerStore.needsMealChoice(id) ? await askMealChoice(store.findRecipe(id).name) : 'keep'
      if (!choice) return
      if (choice === 'only') {
        dinnerStore.serveOnly(id)
        wx.showToast({ title: '今晚只吃它', icon: 'none' })
        return
      }
      wx.showToast({ title: dinnerStore.toggleDish(id) ? '已加入今晚' : '已移出今晚', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  async toggleWish(event) {
    if (this.data.wishUpdating) return
    const id = event.detail && event.detail.id ? event.detail.id : event.currentTarget.dataset.id
    const { wantedByMe } = householdStore.wishMeta(id)
    this.setData({ wishUpdating: true })
    try {
      await householdStore.toggleWish(id, !wantedByMe)
      wx.showToast({ title: wantedByMe ? '已取消想吃' : '家人会看到你想吃', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    } finally {
      this.setData({ wishUpdating: false })
    }
  },

  filterRecipes(event) {
    this.setData({ recipeFilter: event.currentTarget.dataset.id }, () => this.refresh())
  },

  searchRecipes(event) {
    this.setData({ recipeQuery: event.detail.value }, () => this.refresh())
  },

  goPreferences() { wx.navigateTo({ url: '/pages/preferences/index' }) },

  openRecipe(event) {
    const activeRecipe = this.activeRecipeView(event.detail.id)
    if (!activeRecipe) return wx.showToast({ title: '菜谱不存在', icon: 'none' })
    this.setTabBarHidden(true)
    this.setData({ modalOpen: true, activeRecipe, activeImageSource: activeRecipe.imageSource || '' })
  },

  closeModal() {
    this.setData({ modalOpen: false, activeRecipe: null, activeImageSource: '' })
    if (!this.data.customModalOpen) this.setTabBarHidden(false)
  },
  setTabBarHidden(hidden) {
    if (typeof this.getTabBar !== 'function') return
    const tabBar = this.getTabBar()
    if (tabBar) tabBar.setData({ hidden })
  },
  noop() {},
  handleDetailImageError() {
    const catalogImage = this.data.activeRecipe && this.data.activeRecipe.catalogImageSource || ''
    this.setData({ activeImageSource: this.data.activeImageSource !== catalogImage ? catalogImage : '' })
  },

  async openCustomRecipe() {
    if (!await authStore.requirePermission('kitchen:write')) return
    this.setTabBarHidden(true)
    this.setData({ customModalOpen: true, customForm: emptyCustomForm(), customImagePath: '' })
  },

  async editCustomRecipe() {
    if (!await authStore.requirePermission('kitchen:write')) return
    const recipe = this.data.activeRecipe
    if (!recipe || !recipe.custom) return
    const ingredients = (recipe.ingredients || []).map((item) => ({ name: item[1], amount: String(item[3]), unit: item[4] }))
    const steps = (recipe.steps || []).map((text) => ({ text }))
    this.setData({
      modalOpen: false,
      activeRecipe: null,
      customModalOpen: true,
      customImagePath: '',
      customForm: {
        id: recipe.id,
        name: recipe.name,
        time: String(recipe.time || 30),
        calories: recipe.calories && !recipe.caloriesEstimated ? String(recipe.calories) : '',
        base: String(recipe.base || 2),
        imageFileId: recipe.imageFileId || '',
        imagePreview: recipe.imageSource || recipe.catalogImageSource || '',
        ingredients: ingredients.length ? ingredients : [{ name: '', amount: '', unit: '克' }],
        steps: steps.length ? steps : [{ text: '' }],
      },
    })
  },

  closeCustomModal() {
    if (this.data.customSaving) return
    this.setData({ customModalOpen: false, customForm: emptyCustomForm(), customImagePath: '' })
    this.setTabBarHidden(false)
  },

  inputCustomForm(event) {
    const field = event.currentTarget.dataset.field
    this.setData({ [`customForm.${field}`]: event.detail.value })
  },

  inputCustomIngredient(event) {
    const { index, field } = event.currentTarget.dataset
    this.setData({ [`customForm.ingredients[${index}].${field}`]: event.detail.value })
  },

  pickCustomIngredientUnit(event) {
    const index = Number(event.currentTarget.dataset.index)
    const unit = units[Number(event.detail.value)]
    if (unit) this.setData({ [`customForm.ingredients[${index}].unit`]: unit })
  },

  addCustomIngredient() {
    this.setData({ 'customForm.ingredients': this.data.customForm.ingredients.concat({ name: '', amount: '', unit: '克' }) })
  },

  removeCustomIngredient(event) {
    const index = Number(event.currentTarget.dataset.index)
    const ingredients = this.data.customForm.ingredients.slice()
    if (ingredients.length === 1) ingredients[0] = { name: '', amount: '', unit: '克' }
    else ingredients.splice(index, 1)
    this.setData({ 'customForm.ingredients': ingredients })
  },

  inputCustomStep(event) {
    const index = Number(event.currentTarget.dataset.index)
    this.setData({ [`customForm.steps[${index}].text`]: event.detail.value })
  },

  addCustomStep() {
    this.setData({ 'customForm.steps': this.data.customForm.steps.concat({ text: '' }) })
  },

  removeCustomStep(event) {
    const index = Number(event.currentTarget.dataset.index)
    const steps = this.data.customForm.steps.slice()
    if (steps.length === 1) steps[0] = { text: '' }
    else steps.splice(index, 1)
    this.setData({ 'customForm.steps': steps })
  },

  async chooseCustomImage() {
    try {
      const filePath = await prepareRecipeImage(await chooseRecipeImage())
      if (filePath) this.setData({ customImagePath: filePath, 'customForm.imagePreview': filePath })
    } catch (error) {
      if (!/cancel/i.test(error && error.errMsg || '')) wx.showToast({ title: error.message || '图片选择失败', icon: 'none' })
    }
  },

  async changeHouseholdRecipeImage() {
    const recipe = this.data.activeRecipe
    if (!recipe || recipe.custom || this.data.publicImageUploading || !await authStore.requirePermission('kitchen:write')) return
    let uploadedFileId = ''
    this.setData({ publicImageUploading: true })
    try {
      const filePath = await prepareRecipeImage(await chooseRecipeImage())
      if (!filePath) return
      wx.showLoading({ title: '正在上传', mask: true })
      uploadedFileId = await uploadRecipeImage(filePath)
      await store.saveHouseholdRecipeImage(recipe.id, uploadedFileId)
      wx.showToast({ title: '家庭图片已更新', icon: 'success' })
    } catch (error) {
      if (uploadedFileId && wx.cloud && wx.cloud.deleteFile) wx.cloud.deleteFile({ fileList: [uploadedFileId], fail: () => {} })
      if (!/cancel/i.test(error && error.errMsg || '')) wx.showToast({ title: error.message || '图片上传失败', icon: 'none' })
    } finally {
      wx.hideLoading()
      this.setData({ publicImageUploading: false })
    }
  },

  deleteHouseholdRecipeImage() {
    const recipe = this.data.activeRecipe
    if (!recipe || recipe.custom || !recipe.hasHouseholdImage) return
    wx.showModal({
      title: '移除家庭图片',
      content: '移除后，家庭成员将恢复看到公共菜谱的默认图片或文字封面。',
      confirmText: '移除',
      success: async ({ confirm }) => {
        if (!confirm || !await authStore.requirePermission('kitchen:write')) return
        try {
          await store.deleteHouseholdRecipeImage(recipe.id)
          wx.showToast({ title: '家庭图片已移除', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '移除失败', icon: 'none' })
        }
      },
    })
  },

  removeCustomImage() {
    this.setData({ customImagePath: '', 'customForm.imageFileId': '', 'customForm.imagePreview': '' })
  },

  async saveCustomRecipe() {
    if (this.data.customSaving || !await authStore.requirePermission('kitchen:write')) return
    const editing = Boolean(this.data.customForm.id)
    this.setData({ customSaving: true })
    let uploadedFileId = ''
    try {
      const imageFileId = this.data.customImagePath
        ? (uploadedFileId = await uploadRecipeImage(this.data.customImagePath))
        : this.data.customForm.imageFileId
      await store.saveCustomRecipe(this.data.customForm, imageFileId)
      this.setData({ customModalOpen: false, customForm: emptyCustomForm(), customImagePath: '' })
      this.setTabBarHidden(false)
      wx.showToast({ title: editing ? '餐谱已更新' : '餐谱已保存', icon: 'success' })
    } catch (error) {
      if (uploadedFileId && wx.cloud && wx.cloud.deleteFile) wx.cloud.deleteFile({ fileList: [uploadedFileId], fail: () => {} })
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ customSaving: false })
    }
  },

  deleteCustomRecipe() {
    const recipe = this.data.activeRecipe
    if (!recipe || !recipe.custom) return
    wx.showModal({
      title: '删除自定义餐谱',
      content: `确定删除“${recipe.name}”吗？删除后家庭成员也无法再看到。`,
      confirmText: '删除',
      confirmColor: '#b44134',
      success: async ({ confirm }) => {
        if (!confirm || !await authStore.requirePermission('kitchen:write')) return
        try {
          await store.deleteCustomRecipe(recipe.id)
          this.closeModal()
          wx.showToast({ title: '餐谱已删除', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '删除失败', icon: 'none' })
        }
      },
    })
  },

  async toggleFavorite() {
    const recipe = this.data.activeRecipe
    if (!recipe) return
    try {
      await preferenceStore.toggleFavorite(recipe.id, !recipe.favorite)
      wx.showToast({ title: recipe.favorite ? '已取消收藏' : '已收藏', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    }
  },

  async rateRecipe(event) {
    const recipe = this.data.activeRecipe
    if (!recipe) return
    const reaction = event.currentTarget.dataset.reaction
    const next = recipe[reaction === 'like' ? 'liked' : 'disliked'] ? '' : reaction
    try {
      await preferenceStore.rateRecipe(recipe.id, next)
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    }
  },

  async hideRecipe() {
    const recipe = this.data.activeRecipe
    if (!recipe) return
    try {
      await preferenceStore.toggleHidden(recipe.id, true)
      this.closeModal()
      wx.showToast({ title: '以后少推荐这道菜', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    }
  },

  goTonight() { wx.switchTab({ url: '/pages/home/index' }) },

  // Enables WeChat forwarding from the recipes page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '菜篮子：家常菜谱，挑几道今晚吃',
      path: '/pages/recipes/index',
    })
  },

  // Enables sharing the recipes page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '菜篮子：家常菜谱，挑几道今晚吃' })
  },
})