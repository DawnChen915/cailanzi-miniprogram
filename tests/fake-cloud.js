const Module = require('node:module')
const path = require('node:path')
const { ROOT, loadRecipes } = require('./helpers')

// Collections that already exist in production; the dinner ones are left out so tests cover a first deployment.
const EXISTING_COLLECTIONS = ['users', 'households', 'household_members', 'household_invites', 'kitchen_states', 'kitchen_operations', 'operation_logs', 'meal_wishes', 'family_activities', 'recipe_preferences', 'cooking_history', 'custom_recipes', 'recipe_household_images', 'notification_preferences', 'admins']

const SERVER_DATE = Symbol('serverDate')

class Increment { constructor(by) { this.by = by } }

class Condition {
  constructor(type, value) { this.type = type; this.value = value }
  matches(actual) {
    if (this.type === 'in') return this.value.includes(actual)
    if (this.type === 'gte') return actual >= this.value
    if (this.type === 'gt') return actual > this.value
    throw new Error(`unsupported condition ${this.type}`)
  }
}

function clone(value) {
  if (value === SERVER_DATE) return new Date()
  if (value instanceof Date) return new Date(value)
  if (Array.isArray(value)) return value.map(clone)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, clone(item)]))
  return value
}

function matches(document, query) {
  return Object.entries(query).every(([key, expected]) => {
    const actual = document[key]
    if (expected instanceof Condition) return expected.matches(actual)
    // Cloud databases treat a scalar condition on an array field as "contains".
    return Array.isArray(actual) && !Array.isArray(expected) ? actual.includes(expected) : actual === expected
  })
}

// In-memory stand-in for wx-server-sdk that runs the real cloud functions, including missing-collection errors.
class FakeCloud {
  constructor(collections = {}) {
    this.collections = new Map(Object.entries(collections).map(([name, documents]) => [name, new Map(documents.map((item) => [item._id, clone(item)]))]))
    this.openId = ''
    this.sequence = 0
    this.functions = new Map()
    this.messages = []
    this.sendError = null
    const database = this.database()
    this.sdk = {
      DYNAMIC_CURRENT_ENV: 'test',
      init() {},
      database: () => database,
      getWXContext: () => ({ OPENID: this.openId }),
      openapi: { subscribeMessage: { send: async (message) => { if (this.sendError) throw this.sendError; this.messages.push(clone(message)) } } },
      deleteFile: async () => ({}),
      uploadFile: async ({ cloudPath, fileContent }) => {
        fileContent.destroy()
        return { fileID: `cloud://test/${cloudPath}` }
      },
    }
  }

  documents(name) {
    if (!this.collections.has(name)) throw new Error(`collection.get:fail -502005 database collection not exists. ${name}`)
    return this.collections.get(name)
  }

  rows(name) { return this.collections.has(name) ? Array.from(this.collections.get(name).values()).map(clone) : [] }

  database() {
    const collection = (name) => ({
      doc: (id) => ({
        get: async () => {
          const document = this.documents(name).get(id)
          if (!document) throw new Error(`document.get:fail document with _id ${id} does not exist`)
          return { data: clone(document) }
        },
        set: async ({ data }) => { this.documents(name).set(id, { ...clone(data), _id: id }); return { _id: id } },
        update: async ({ data }) => {
          const current = this.documents(name).get(id)
          if (current) Object.entries(data).forEach(([key, value]) => { current[key] = value instanceof Increment ? (current[key] || 0) + value.by : clone(value) })
          return { stats: { updated: current ? 1 : 0 } }
        },
        remove: async () => ({ stats: { removed: this.documents(name).delete(id) ? 1 : 0 } }),
      }),
      add: async ({ data }) => {
        const id = data._id || `auto-${this.sequence += 1}`
        if (this.documents(name).has(id)) throw new Error('collection.add:fail -502001 duplicate key error')
        this.documents(name).set(id, { ...clone(data), _id: id })
        return { _id: id }
      },
      where: (query) => this.query(name, query),
      limit: (count) => this.query(name, {}).limit(count),
      skip: (count) => this.query(name, {}).skip(count),
    })
    return {
      command: {
        in: (value) => new Condition('in', value),
        gte: (value) => new Condition('gte', value),
        gt: (value) => new Condition('gt', value),
        inc: (value) => new Increment(value),
      },
      serverDate: () => SERVER_DATE,
      collection,
      createCollection: async (name) => { if (!this.collections.has(name)) this.collections.set(name, new Map()) },
      runTransaction: (callback) => callback({ collection }),
    }
  }

  query(name, query, options = {}) {
    const next = (changes) => this.query(name, query, { ...options, ...changes })
    const run = () => {
      let rows = Array.from(this.documents(name).values()).filter((document) => matches(document, query))
      if (options.order) {
        const [field, direction] = options.order
        rows = rows.sort((left, right) => (left[field] > right[field] ? 1 : left[field] < right[field] ? -1 : 0) * (direction === 'desc' ? -1 : 1))
      }
      return rows
    }
    return {
      skip: (count) => next({ skip: count }),
      limit: (count) => next({ limit: count }),
      orderBy: (field, direction) => next({ order: [field, direction] }),
      get: async () => ({ data: run().slice(options.skip || 0, (options.skip || 0) + (options.limit || 100)).map(clone) }),
      count: async () => ({ total: run().length }),
    }
  }

  // Loads a cloud function with this instance injected as its wx-server-sdk.
  load(name) {
    if (this.functions.has(name)) return this.functions.get(name)
    const filename = path.join(ROOT, 'cloudfunctions', name, 'index.js')
    delete require.cache[filename]
    const originalLoad = Module._load
    Module._load = (request, ...rest) => (request === 'wx-server-sdk' ? this.sdk : originalLoad(request, ...rest))
    try {
      this.functions.set(name, require(filename))
    } finally {
      Module._load = originalLoad
    }
    return this.functions.get(name)
  }

  // Runs the reminder timer; timer invocations carry no user identity.
  runReminders() { return this.call('', 'reminders', { TriggerName: 'dispatch-reminders-every-ten-minutes' }) }

  // Invokes a function as one WeChat user, exactly like wx.cloud.callFunction would.
  async call(openId, name, data) {
    const handler = this.load(name)
    this.openId = openId
    return JSON.parse(JSON.stringify(await handler.main(JSON.parse(JSON.stringify(data)))))
  }
}

function createProductionCloud(collections = {}) {
  const empty = Object.fromEntries(EXISTING_COLLECTIONS.map((name) => [name, []]))
  return new FakeCloud({ ...empty, recipes: loadRecipes(), ...collections })
}

module.exports = { FakeCloud, createProductionCloud }
