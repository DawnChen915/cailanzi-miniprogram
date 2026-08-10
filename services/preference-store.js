const { callCloud } = require('../utils/cloud')
const { authStore } = require('./auth-store')

const STORAGE_KEY = 'cailanzi_recipe_preferences_v1'
const CLOUD_CACHE_TTL_MS = 5 * 60 * 1000

function defaults() {
  return { favoriteIds: [], hiddenIds: [], likedIds: [], dislikedIds: [], excludedIngredients: [], preferredMaxTime: 45, historySummary: {} }
}

class PreferenceStore {
  constructor() {
    this.data = defaults()
    this.listeners = []
    this.initPromise = null
    this.lastCloudSyncAt = 0
    this.cacheLoaded = false
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter((item) => item !== listener) }
  }

  emit() { this.listeners.slice().forEach((listener) => listener()) }

  save(data) {
    this.data = { ...this.data, ...(data || {}) }
    this.lastCloudSyncAt = Date.now()
    wx.setStorageSync(STORAGE_KEY, this.data)
    this.emit()
    return this.data
  }

  // Loads preferences once, reuses concurrent requests, and keeps page switches on the local snapshot.
  init(options = {}) {
    if (!this.cacheLoaded) {
      const cached = wx.getStorageSync(STORAGE_KEY)
      if (cached && typeof cached === 'object') this.data = { ...defaults(), ...cached }
      this.cacheLoaded = true
    }
    if (this.initPromise) return this.initPromise
    if (!options.force && this.lastCloudSyncAt && Date.now() - this.lastCloudSyncAt < CLOUD_CACHE_TTL_MS) {
      return Promise.resolve(this.data)
    }
    const request = authStore.init()
      .then(() => callCloud('recommendations', 'bootstrap'))
      .then((data) => this.save(data))
      .catch(() => {
        this.lastCloudSyncAt = Date.now()
        return this.data
      })
    const trackedRequest = request.finally(() => {
      if (this.initPromise === trackedRequest) this.initPromise = null
    })
    this.initPromise = trackedRequest
    return this.initPromise
  }

  // Refreshes from the longer-lived preference cache unless the caller explicitly bypasses it.
  refresh(options = {}) { return this.init({ force: options.force === true }) }

  async toggleFavorite(recipeId, enabled) { return this.save(await callCloud('recommendations', 'toggleFavorite', { recipeId, enabled })) }
  async toggleHidden(recipeId, enabled) { return this.save(await callCloud('recommendations', 'toggleHidden', { recipeId, enabled })) }
  async rateRecipe(recipeId, reaction) { return this.save(await callCloud('recommendations', 'rateRecipe', { recipeId, reaction })) }
  async saveDietary(payload) { return this.save(await callCloud('recommendations', 'saveDietary', { payload })) }
  async recordCooking(recipeIds, servings) {
    const operationId = `cook-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const result = await callCloud('recommendations', 'recordCooking', { payload: { recipeIds, servings, operationId } })
    return this.save({ historySummary: result.historySummary })
  }

  recipeMeta(recipe) {
    const id = recipe && recipe.id
    const history = this.data.historySummary[id] || {}
    const ingredientNames = (recipe && recipe.ingredients || []).map((item) => String(item[1] || ''))
    const excluded = this.data.excludedIngredients.some((name) => ingredientNames.some((ingredient) => ingredient.includes(name)))
    return {
      favorite: this.data.favoriteIds.includes(id),
      hidden: this.data.hiddenIds.includes(id),
      liked: this.data.likedIds.includes(id),
      disliked: this.data.dislikedIds.includes(id),
      excluded,
      cookedCount: Number(history.cookedCount || 0),
      lastCookedAt: history.lastCookedAt || null,
    }
  }
}

module.exports = { preferenceStore: new PreferenceStore() }
