const { callCloud } = require('../utils/cloud')

class ReminderStore {
  constructor() {
    this.preference = { enabled: false, reminderTime: '19:00', leadDays: 1, availableCount: 0, templateId: '', templateReady: false }
  }

  async load() {
    this.preference = await callCloud('reminders', 'getPreference')
    return this.preference
  }

  async save(payload) {
    this.preference = await callCloud('reminders', 'savePreference', { payload })
    return this.preference
  }

  async register(status) {
    this.preference = await callCloud('reminders', 'registerSubscription', { templateId: this.preference.templateId, status })
    return this.preference
  }
}

module.exports = { reminderStore: new ReminderStore() }
