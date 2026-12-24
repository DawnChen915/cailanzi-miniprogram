const Module = require('node:module')
const path = require('node:path')
const { ROOT, loadRecipes } = require('./helpers')

// Collections that already exist in production; the dinner ones are left out so tests cover a first deployment.
const EXISTING_COLLECTIONS = ['users', 'households', 'household_members', 'household_invites', 'kitchen_states', 'kitchen_operations', 'operation_logs', 'meal_wishes', 'family_activities', 'recipe_preferences', 'cooking_history', 'custom_recipes', 'recipe_household_images', 'notification_preferences', 'admins']

const SERVER_DATE = Symbol('serverDate')

// WeChat documents at most 50 files per call for both getTempFileURL and deleteFile.
function checkFileCount(fileList) {
  if (fileList.length > 50) throw new Error(`fileList exceeds 50 files: ${fileList.length}`)
}

class Increment { constructor(by) { this.by = by } }

class Condition {
  constructor(type, value) { this.type = type; this.value = value }
  and(other) { return new Condition('all', [this, other]) }
  matches(actual) {
    if (this.type === 'all') return this.value.every((condition) => condition.matches(actual))
    if (this.type === 'lt') return actual < this.value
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
  if (query instanceof Condition) return query.value[query.type === 'or' ? 'some' : 'every']((part) => matches(document, part))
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
    this.files = new Map()
    this.receiptLines = []
    this.sendError = null
    const database = this.database()
    this.sdk = {
      DYNAMIC_CURRENT_ENV: 'test',
      init() {},
      database: () => database,
      getWXContext: () => ({ OPENID: this.openId, ENV: 'test' }),
      openapi: {
        ocr: { printedText: async () => ({ items: this.receiptLines.map((text) => ({ text })) }) },
        subscribeMessage: { send: async (message) => { if (this.sendError) throw this.sendError; this.messages.push(clone(message)) } },
      },
      deleteFile: async ({ fileList }) => { checkFileCount(fileList); fileList.forEach((fileID) => this.files.delete(fileID)); return {} },
      downloadFile: async ({ fileID }) => ({ fileContent: this.files.get(fileID) }),
      getTempFileURL: async ({ fileList }) => { checkFileCount(fileList); return { fileList: fileList.map((fileID) => ({ fileID, status: 0, tempFileURL: `https://files.test/${fileID.slice(8)}` })) } },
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
      doc: (id) => this.reference({ read: () => this.documents(name).get(id), write: (value) => this.write(name, id, value) }, id),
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
        lt: (value) => new Condition('lt', value),
        and: (parts) => new Condition('and', parts),
        or: (parts) => new Condition('or', parts),
        remove: () => undefined,
        inc: (value) => new Increment(value),
      },
      serverDate: () => SERVER_DATE,
      collection,
      createCollection: async (name) => { if (!this.collections.has(name)) this.collections.set(name, new Map()) },
      // Retries a conflict three times at once, like the SDK, and then reports it.
      runTransaction: async (callback) => {
        for (let attempt = 0; ; attempt += 1) {
          try {
            return await this.transaction(callback)
          } catch (error) {
            if (attempt >= 3 || !/TransactionConflict/.test(error.message)) throw error
          }
        }
      },
    }
  }

  write(name, id, value) {
    if (value) this.documents(name).set(id, value)
    else this.documents(name).delete(id)
  }

  reference({ read, write }, id) {
    return {
      get: async () => {
        const document = read()
        if (!document) throw new Error(`document.get:fail document with _id ${id} does not exist`)
        return { data: clone(document) }
      },
      set: async ({ data }) => { read(); write({ ...clone(data), _id: id }); return { _id: id } },
      update: async ({ data }) => {
        const current = read()
        if (current) write(Object.entries(data).reduce((next, [key, value]) => ({ ...next, [key]: value instanceof Increment ? (next[key] || 0) + value.by : clone(value) }), current))
        return { stats: { updated: current ? 1 : 0 } }
      },
      remove: async () => {
        const removed = read() ? 1 : 0
        write(undefined)
        return { stats: { removed } }
      },
    }
  }

  // Writes nothing until the end, and fails when someone else changed one of its documents in the meantime.
  async transaction(callback) {
    const touched = new Map()
    const open = (name, id) => {
      const key = `${name}/${id}`
      if (!touched.has(key)) {
        const before = this.documents(name).get(id)
        touched.set(key, { name, id, before, after: before })
      }
      return touched.get(key)
    }
    const collection = (name) => ({ doc: (id) => this.reference({ read: () => open(name, id).after, write: (value) => { open(name, id).after = value } }, id) })
    const result = await callback({ collection })
    // Committing takes a round trip, during which others may finish first.
    await new Promise((resolve) => setImmediate(resolve))
    const changes = Array.from(touched.values())
    if (changes.some(({ name, id, before }) => this.documents(name).get(id) !== before)) throw new Error('-501001 resource system error. [ResourceUnavailable.TransactionConflict] Transaction is conflict, maybe resource operated by others.')
    changes.filter(({ before, after }) => before !== after).forEach(({ name, id, after }) => this.write(name, id, after))
    return result
  }

  query(name, query, options = {}) {
    const next = (changes) => this.query(name, query, { ...options, ...changes })
    const run = () => {
      let rows = Array.from(this.documents(name).values()).filter((document) => matches(document, query))
      const compare = (left, right) => (options.order || []).reduce((result, [field, direction]) => result || (left[field] > right[field] ? 1 : left[field] < right[field] ? -1 : 0) * (direction === 'desc' ? -1 : 1), 0)
      if (options.order) rows = rows.sort(compare)
      return rows
    }
    return {
      skip: (count) => next({ skip: count }),
      limit: (count) => next({ limit: count }),
      orderBy: (field, direction) => next({ order: (options.order || []).concat([[field, direction]]) }),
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
