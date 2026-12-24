const { callCloud, getErrorMessage } = require('../utils/cloud')
const { authStore } = require('./auth-store')

const STORAGE_KEY = 'cailanzi_household_v1'
const CLOUD_CACHE_TTL_MS = 60 * 1000

// The cloud files every kitchen under a household ID. Since 2.2.0 a household has one person, so only its ID matters here.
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
    // Snapshots cached by 2.1.0 also held members and their activities; none of that is kept.
    this.household = { id: household.id, splitFrom: household.splitFrom || '' }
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
      .then(() => callCloud('household', 'bootstrap', { solo: true }))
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
}

module.exports = { householdStore: new HouseholdStore() }
