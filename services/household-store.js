const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')
const { chinaDateKey } = require('../utils/family-activity')

const STORAGE_KEY = 'cailanzi_household_v1'
const CLOUD_CACHE_TTL_MS = 60 * 1000

class HouseholdStore {
  constructor() {
    this.household = null
    this.state = 'idle'
    this.error = ''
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

  setState(state, error = '') {
    this.state = state
    this.error = error
    this.emit()
  }

  save(household) {
    // Wishes only count for the day they were loaded, so a cached snapshot must carry its own date.
    this.household = { ...household, syncedDate: chinaDateKey() }
    this.lastCloudSyncAt = Date.now()
    wx.setStorageSync(STORAGE_KEY, this.household)
    this.setState('ready')
    return this.household
  }

  // Loads the household once, reuses concurrent requests, and honors a short cache unless force is requested.
  init(options = {}) {
    if (!this.cacheLoaded) {
      const cached = wx.getStorageSync(STORAGE_KEY)
      if (cached && typeof cached === 'object') this.household = cached
      this.cacheLoaded = true
    }
    if (this.initPromise) return this.initPromise
    if (!options.force && this.lastCloudSyncAt && Date.now() - this.lastCloudSyncAt < CLOUD_CACHE_TTL_MS) {
      return Promise.resolve(this.household)
    }
    this.setState('connecting')
    const request = authStore.init()
      .then(() => callCloud('household', 'bootstrap'))
      .then((household) => this.save(household))
      .catch((error) => {
        this.lastCloudSyncAt = Date.now()
        this.setState('offline', getErrorMessage(error))
        return this.household
      })
    const trackedRequest = request.finally(() => {
      if (this.initPromise === trackedRequest) this.initPromise = null
    })
    this.initPromise = trackedRequest
    return this.initPromise
  }

  // Refreshes from the short cache by default; user-initiated refreshes can pass force: true.
  refresh(options = {}) { return this.init({ force: options.force === true }) }

  async createInvite() {
    const result = await callCloud('household', 'createInvite')
    return result
  }

  previewInvite(token) { return callCloud('household', 'previewInvite', { token }) }

  async acceptInvite(token) {
    return this.save(await callCloud('household', 'acceptInvite', { token }))
  }

  async updateName(name) {
    return this.save(await callCloud('household', 'updateHousehold', { payload: { name } }))
  }

  async removeMember(memberOpenId) {
    return this.save(await callCloud('household', 'removeMember', { memberOpenId }))
  }

  async transferOwner(memberOpenId) {
    return this.save(await callCloud('household', 'transferOwner', { memberOpenId }))
  }

  async leave() {
    return this.save(await callCloud('household', 'leaveHousehold'))
  }

  async toggleWish(recipeId, enabled) {
    return this.save(await callCloud('household', 'toggleWish', { recipeId, enabled }))
  }

  // Dishes that household members marked "想吃" today, newest snapshot only.
  todayWishes() {
    const household = this.household
    return household && household.syncedDate === chinaDateKey() && household.mealWishes || []
  }

  wishMeta(recipeId) {
    const wish = this.todayWishes().find((item) => item.recipeId === recipeId)
    return { wantedByMe: Boolean(wish && wish.wantedByMe), wishCount: Number(wish && wish.count || 0) }
  }

  view() {
    const household = this.household || { members: [], recentActivities: [] }
    return {
      household,
      householdState: this.state,
      householdTitle: this.state === 'ready' ? household.name || '我的家庭' : this.state === 'connecting' ? '正在连接家庭厨房' : '当前使用本机厨房',
      householdDetail: this.state === 'offline' ? this.error || '联网后可恢复家庭同步' : `${household.memberCount || 1} 位成员共同维护`,
    }
  }
}

module.exports = { householdStore: new HouseholdStore() }
