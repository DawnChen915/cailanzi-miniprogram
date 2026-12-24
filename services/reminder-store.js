const { callCloud } = require('../utils/cloud')
const { chinaDateKey } = require('../utils/family-activity')

const STORAGE_KEY = 'cailanzi_dinner_reminder_v1'
const DECLINE_PAUSE_DAYS = 7
// The cloud prepares three evenings ahead, so more saved consents than that could not be used anyway.
const MAX_SAVED_CONSENTS = 3

function emptyDinner() { return { enabled: true, time: '16:00', availableCount: 0, templateId: '', templateReady: false } }

class ReminderStore {
  constructor() {
    this.preference = { enabled: false, reminderTime: '19:00', leadDays: 1, availableCount: 0, templateId: '', templateReady: false, dinner: emptyDinner() }
    this.listeners = []
    this.loadedOn = ''
  }

  subscribe(listener) {
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter((item) => item !== listener) }
  }

  // An older cloud function does not know about dinner reminders, which then simply stay hidden.
  adopt(preference) {
    this.preference = { ...preference, dinner: preference.dinner || emptyDinner() }
    this.listeners.slice().forEach((listener) => listener())
    return this.preference
  }

  async load() {
    const preference = this.adopt(await callCloud('reminders', 'getPreference'))
    this.loadedOn = chinaDateKey()
    return preference
  }

  // Loads quietly once a day; the home page works the same without reminders.
  async refresh() {
    if (this.loadedOn === chinaDateKey()) return
    try { await this.load() } catch (error) { console.warn('reminder preference load failed', error) }
  }

  async save(payload) {
    return this.adopt(await callCloud('reminders', 'savePreference', { payload }))
  }

  saveDinner(dinner) {
    const { enabled, reminderTime, leadDays } = this.preference
    return this.save({ enabled, reminderTime, leadDays, dinner: { enabled: this.preference.dinner.enabled, time: this.preference.dinner.time, ...dinner } })
  }

  async register(status, templateId = this.preference.templateId) {
    return this.adopt(await callCloud('reminders', 'registerSubscription', { templateId, status }))
  }

  // Avoids nagging: at most one question a day, none while enough consents are saved or shortly after a refusal.
  shouldAskForDinner() {
    const { enabled, availableCount } = this.preference.dinner
    const { askedOn = '', declinedOn = '' } = wx.getStorageSync(STORAGE_KEY) || {}
    return enabled && availableCount < MAX_SAVED_CONSENTS && askedOn !== chinaDateKey()
      && !(declinedOn && Date.now() - new Date(declinedOn).getTime() < DECLINE_PAUSE_DAYS * 86400000)
  }

  // Opens WeChat's consent sheet and resolves to whether a reminder was added. It never rejects, and callers must
  // reach it synchronously from a tap, because WeChat refuses to show the sheet otherwise.
  askForDinner({ requested = false } = {}) {
    const { templateReady, templateId } = this.preference.dinner
    if (!templateReady || typeof wx.requestSubscribeMessage !== 'function') return Promise.resolve(false)
    if (!requested && !this.shouldAskForDinner()) return Promise.resolve(false)
    return new Promise((resolve) => {
      wx.requestSubscribeMessage({
        tmplIds: [templateId],
        success: (result) => resolve(this.finishDinnerRequest(result[templateId] === 'accept')),
        fail: () => resolve(this.finishDinnerRequest(false)),
      })
    })
  }

  async finishDinnerRequest(accepted) {
    const today = chinaDateKey()
    wx.setStorageSync(STORAGE_KEY, { askedOn: today, declinedOn: accepted ? '' : today })
    if (!accepted) return false
    try {
      await this.register('accept', this.preference.dinner.templateId)
      return true
    } catch (error) {
      console.warn('dinner reminder registration failed', error)
      return false
    }
  }

  // What the home page may promise once dinner is decided.
  dinnerView() {
    const { enabled, templateReady, availableCount, time } = this.preference.dinner
    return { visible: templateReady && enabled, active: availableCount > 0, time }
  }
}

module.exports = { reminderStore: new ReminderStore() }
