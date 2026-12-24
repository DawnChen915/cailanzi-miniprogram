const { store } = require('../../services/kitchen-store')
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
    this.setTabBarHidden(false)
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

  async changeHouseholdRecipeImage() {
    const recipe = this.data.activeRecipe
    if (!recipe || this.data.publicImageUploading || !await authStore.requirePermission('kitchen:write')) return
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
    if (!recipe || !recipe.hasHouseholdImage) return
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
      title: '买菜好难：家常菜谱，挑几道今晚吃',
      path: '/pages/recipes/index',
    })
  },

  // Enables sharing the recipes page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '买菜好难：家常菜谱，挑几道今晚吃' })
  },
})