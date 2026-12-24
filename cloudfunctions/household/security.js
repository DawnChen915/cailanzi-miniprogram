const crypto = require('crypto')

const COUNTERS = 'security_counters'
const TICKETS = 'security_uploads'
const MINUTE = 60 * 1000
const MAX_EVENT_BYTES = 256 * 1024
const MAX_ATTEMPTS = 6
const DEFAULT_SETTINGS = Object.freeze({
  ocrEnabled: true,
  uploadsEnabled: true,
  ocrUserDailyLimit: 30,
  ocrHouseholdDailyLimit: 90,
  ocrGlobalDailyLimit: 300,
  uploadUserDailyLimit: 50,
  uploadHouseholdDailyLimit: 150,
  uploadGlobalDailyLimit: 1000,
})

// Only listed operations can consume server resources. New operations must declare their limit here.
const ACTIONS = Object.freeze({
  auth: { login: 40, me: 60, updateProfile: 40, createUploadPath: 10 },
  kitchen: {
    bootstrap: 60, saveState: 40, applyPatch: 40, resetState: 3,
    scanReceipt: 6, saveCustomRecipe: 40, deleteCustomRecipe: 40,
    saveHouseholdRecipeImage: 40, deleteHouseholdRecipeImage: 40,
    generateShopping: 40, completePurchase: 20, cookSelected: 20, createUploadPath: 10,
    expenseReport: 60, expenseRecords: 60,
  },
  household: {
    bootstrap: 60, createInvite: 6, previewInvite: 60, acceptInvite: 6,
    updateHousehold: 40, removeMember: 40, transferOwner: 40,
    leaveHousehold: 40, toggleWish: 40,
  },
  // Trying dishes one after another saves the menu every time, so saving allows about one per second.
  dinner: { getTonight: 60, saveTonight: 60, openTable: 60, vote: 20, stats: 6 },
  recommendations: {
    bootstrap: 60, toggleFavorite: 40, toggleHidden: 40, rateRecipe: 40,
    saveDietary: 40, recordCooking: 20,
  },
  reminders: { getPreference: 60, savePreference: 40, registerSubscription: 40 },
  orders: { create: 40, listMine: 60, detail: 60, cancel: 40 },
  admin: {
    whoAmI: 60, listOrders: 60, updateOrderStatus: 40, saveRecipe: 40, addMissingRecipes: 40,
    seedRecipeCovers: 40, seedRecipeCoversV2: 40, rollbackRecipeCoversV2: 40,
  },
})

function securityError(code, message, retryAfterSeconds) {
  const error = new Error(message)
  error.code = code
  if (Number.isFinite(retryAfterSeconds)) error.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds))
  return error
}

function errorDetail(error) {
  return error ? `${error.code || error.errCode || ''} ${error.message || ''} ${error.errMsg || ''}` : ''
}

function isMissingCollection(error) {
  return /-502005|COLLECTION_NOT_EXIST|Db or Table not exist|collection not exist/i.test(errorDetail(error))
}

function isTransactionConflict(error) {
  return /TRANSACTION_?(?:CONFLICT|BUSY)|transaction is (?:conflict|busy)/i.test(errorDetail(error))
}

// A failed collection, network or permission request is not an absent document.
function isMissingDocument(error) {
  if (!error) return false
  const code = String(error.code || error.errCode || '')
  const message = `${error.message || ''} ${error.errMsg || ''}`
  const detail = errorDetail(error)
  if (/COLLECTION|DATABASE_NOT_FOUND|PERMISSION|NETWORK|TIMEOUT|Db or Table not exist|database collection not exists|-502005/i.test(detail)) return false
  if (/^(DOCUMENT_NOT_FOUND|DATABASE_DOCUMENT_NOT_EXIST|DATABASE_DOCUMENT_NOT_FOUND)$/i.test(code)) return true
  return /\b(?:document|doc)\b[^\n]*(?:does not exist|not exist|not found)|(?:does not exist|not exist|not found)[^\n]*\b(?:document|doc)\b/i.test(message)
}

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function requireIdentifier(value) {
  if (typeof value !== 'string' || !value || value.length > 256) throw securityError('INVALID_IDENTITY', '无法识别当前用户或家庭')
  return value
}

async function readDocument(reference) {
  try {
    const result = await reference.get()
    if (result && ((result.code && result.code !== 'SUCCESS') || result.errCode)) throw result
    if (!result || !Object.prototype.hasOwnProperty.call(result, 'data')) throw securityError('SECURITY_UNAVAILABLE', '安全服务暂时不可用，请稍后重试')
    if (Array.isArray(result.data)) return result.data[0] || null
    return result.data || null
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

function normalizeSettings(settings) {
  if (settings !== undefined && settings !== null && (typeof settings !== 'object' || Array.isArray(settings))) throw securityError('INVALID_SECURITY_CONFIG', '安全配置无效，请联系管理员')
  const result = { ...DEFAULT_SETTINGS }
  for (const name of Object.keys(DEFAULT_SETTINGS)) {
    if (!settings || !Object.prototype.hasOwnProperty.call(settings, name)) continue
    const value = settings[name]
    const valid = name.endsWith('Enabled') ? typeof value === 'boolean' : Number.isSafeInteger(value) && value >= 0
    if (!valid) throw securityError('INVALID_SECURITY_CONFIG', '安全配置无效，请联系管理员')
    result[name] = value
  }
  return result
}

function assertFeature(settings, feature) {
  if (!['ocr', 'uploads'].includes(feature)) throw securityError('INVALID_FEATURE', '不支持的操作')
  const config = normalizeSettings(settings)
  if (!config[feature === 'ocr' ? 'ocrEnabled' : 'uploadsEnabled']) throw securityError('FEATURE_DISABLED', feature === 'ocr' ? '小票识别暂时停用' : '图片上传暂时停用')
}

function checkedCount(value) {
  if (value === undefined) return 0
  if (!Number.isSafeInteger(value) || value < 0) throw securityError('INVALID_SECURITY_COUNTER', '安全记录异常，请联系管理员')
  return value
}

// No daily counter IDs contain a date: each scope updates one document when the China calendar day changes.
function chinaDate(milliseconds) {
  return new Date(milliseconds + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function mapDatabaseError(error) {
  if (error && error.code && /^[A-Z_]+$/.test(error.code) && ['RATE_LIMITED', 'ACCOUNT_DISABLED', 'QUOTA_EXCEEDED', 'FEATURE_DISABLED', 'INVALID_SECURITY_CONFIG', 'INVALID_SECURITY_COUNTER', 'SECURITY_UNAVAILABLE', 'USER_NOT_FOUND', 'UPLOAD_ALREADY_USED', 'INVALID_UPLOAD_TICKET', 'UPLOAD_TICKET_EXPIRED'].includes(error.code)) return error
  // The caller only sees the general message, so the cause has to be in the function log.
  console.error('security check failed', error)
  return securityError('SECURITY_UNAVAILABLE', '安全服务暂时不可用，请稍后重试')
}

/** Create independent cloud-function guards sharing persistent atomic counters. `now` is injectable for tests. */
function createSecurity(db, { now = Date.now } = {}) {
  if (!db || typeof db.runTransaction !== 'function') throw new TypeError('A transactional database is required')

  // Opening the app calls several functions at once and they all update the same counter, so a conflict waits a random
  // moment and tries again. The two collections are created on first use.
  async function transact(run) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await db.runTransaction(run)
      } catch (error) {
        const missing = isMissingCollection(error)
        if (attempt >= MAX_ATTEMPTS || !(missing || isTransactionConflict(error))) throw error
        if (missing) {
          for (const name of [COUNTERS, TICKETS]) {
            try { await db.createCollection(name) } catch (createError) { console.warn('create collection skipped', name, createError) }
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 20 * 2 ** attempt))
      }
    }
  }

  /** Reject unknown/oversized calls, then atomically enforce a user total and function-action minute limit. */
  async function guard(openId, functionName, action, event) {
    requireIdentifier(openId)
    const actions = Object.prototype.hasOwnProperty.call(ACTIONS, functionName) ? ACTIONS[functionName] : null
    if (!actions || !Object.prototype.hasOwnProperty.call(actions, action)) throw securityError('UNSUPPORTED_ACTION', '不支持的操作')
    let serialized
    try { serialized = JSON.stringify(event === undefined ? {} : event) } catch (error) { throw securityError('INVALID_PAYLOAD', '请求数据无效') }
    if (serialized === undefined) throw securityError('INVALID_PAYLOAD', '请求数据无效')
    if (Buffer.byteLength(serialized, 'utf8') > MAX_EVENT_BYTES) throw securityError('PAYLOAD_TOO_LARGE', '请求数据过大，请减少内容后重试')
    try {
      const outcome = await transact(async (transaction) => {
        const reference = transaction.collection(COUNTERS).doc(`rate_${hash(openId)}`)
        const stored = await readDocument(reference)
        const time = now()
        const blockedUntil = stored && stored.blockedUntil || 0
        if (!Number.isSafeInteger(blockedUntil) || blockedUntil < 0) throw securityError('INVALID_SECURITY_COUNTER', '安全记录异常，请联系管理员')
        if (blockedUntil > time) return { retryAfterSeconds: Math.ceil((blockedUntil - time) / 1000) }
        const minute = Math.floor(time / MINUTE)
        const sameWindow = stored && stored.minute === minute
        const total = sameWindow ? checkedCount(stored.total) : 0
        const actionCounts = sameWindow && stored.actionCounts || {}
        const key = `${functionName}_${action}`
        const actionCount = checkedCount(actionCounts[key])
        // Returning rather than throwing commits the block before a rejected call reaches its caller.
        if (total >= 120 || actionCount >= actions[action]) {
          await reference.set({ data: { kind: 'rate', minute, total, actionCounts, blockedUntil: time + MINUTE, updatedAt: db.serverDate() } })
          return { retryAfterSeconds: 60 }
        }
        await reference.set({ data: { kind: 'rate', minute, total: total + 1, actionCounts: { ...actionCounts, [key]: actionCount + 1 }, blockedUntil: 0, updatedAt: db.serverDate() } })
        return {}
      })
      if (outcome.retryAfterSeconds) throw securityError('RATE_LIMITED', `操作太频繁了，请 ${outcome.retryAfterSeconds} 秒后再试`, outcome.retryAfterSeconds)
      const user = await readDocument(db.collection('users').doc(openId))
      if (user && user.status === 'disabled' && !(functionName === 'auth' && ['login', 'me'].includes(action))) throw securityError('ACCOUNT_DISABLED', '当前账号已停用')
    } catch (error) { throw mapDatabaseError(error) }
  }

  /** Read current operator switches every call. Only confirmed absent settings receive the default limits. */
  async function getSettings() {
    try { return normalizeSettings(await readDocument(db.collection('app_settings').doc('security'))) } catch (error) {
      if (isMissingCollection(error)) return normalizeSettings()
      throw mapDatabaseError(error)
    }
  }

  /** Reserve one billable operation atomically; an optional server-issued receipt ticket can be spent only once. */
  async function reserveDaily({ feature, openId, householdId, settings, receiptTicket }) {
    requireIdentifier(openId)
    if (feature === 'uploads' && !householdId) householdId = `personal:${openId}`
    requireIdentifier(householdId)
    const config = normalizeSettings(settings)
    assertFeature(config, feature)
    const prefix = feature === 'ocr' ? 'ocr' : 'upload'
    const limits = [config[`${prefix}UserDailyLimit`], config[`${prefix}HouseholdDailyLimit`], config[`${prefix}GlobalDailyLimit`]]
    if (limits.some((limit) => limit === 0)) throw securityError('QUOTA_EXCEEDED', feature === 'ocr' ? '小票识别额度暂时不可用' : '图片上传额度暂时不可用')
    try {
      return await transact(async (transaction) => {
        const today = chinaDate(now())
        const userRef = transaction.collection('users').doc(openId)
        const user = await readDocument(userRef)
        if (!user) throw securityError('USER_NOT_FOUND', '请先登录')
        if (user.status === 'disabled') throw securityError('ACCOUNT_DISABLED', '当前账号已停用')
        let receiptRef
        if (feature === 'ocr' && receiptTicket !== undefined) {
          const input = receiptTicket
          const parsed = input && typeof input.fileId === 'string' && /^cloud:\/\/([^/]+)\/([^?#]+)$/.exec(input.fileId)
          if (!input || typeof input.environmentId !== 'string' || !input.environmentId || typeof input.cloudPath !== 'string' || !input.cloudPath || input.id !== hash(`${input.environmentId}:${input.cloudPath}`) || !parsed || parsed[2] !== input.cloudPath || (parsed[1] !== input.environmentId && !parsed[1].startsWith(`${input.environmentId}.`))) throw securityError('INVALID_UPLOAD_TICKET', '上传凭证无效，请重新上传图片')
          receiptRef = transaction.collection(TICKETS).doc(input.id)
          const ticket = await readDocument(receiptRef)
          if (!ticket || ticket.openId !== openId || ticket.householdId !== householdId || ticket.kind !== 'receipt' || ticket.cloudPath !== input.cloudPath || ticket.environmentId !== input.environmentId || (ticket.fileId && ticket.fileId !== input.fileId)) throw securityError('INVALID_UPLOAD_TICKET', '上传凭证无效，请重新上传图片')
          if (!Number.isFinite(ticket.expiresAt) || ticket.expiresAt <= now()) throw securityError('UPLOAD_TICKET_EXPIRED', '上传凭证已过期，请重新上传图片')
          if (ticket.ocrAttemptedAt !== undefined && ticket.ocrAttemptedAt !== null) throw securityError('UPLOAD_ALREADY_USED', '这张小票已处理，请重新上传')
        }
        const scopes = [['user', openId], ['household', householdId], ['global', 'all']]
        const refs = scopes.map(([scope, value]) => transaction.collection(COUNTERS).doc(`quota_${feature}_${scope}_${hash(value)}`))
        const records = []
        for (const ref of refs) records.push(await readDocument(ref))
        const counts = records.map((record) => record && record.date === today ? checkedCount(record.count) : 0)
        // The user document is read inside this same transaction, so old and newly deployed OCR counters agree.
        if (feature === 'ocr' && user.receiptScanDate === today) {
          const legacyCount = typeof user.receiptScanCount === 'string' && /^\d+$/.test(user.receiptScanCount) ? Number(user.receiptScanCount) : user.receiptScanCount
          counts[0] = Math.max(counts[0], checkedCount(legacyCount))
        }
        if (counts.some((count, index) => count >= limits[index])) throw securityError('QUOTA_EXCEEDED', feature === 'ocr' ? '今日小票识别额度已用完' : '今日图片上传额度已用完')
        for (let index = 0; index < refs.length; index += 1) {
          await refs[index].set({ data: { kind: 'quota', feature, scope: scopes[index][0], date: today, count: counts[index] + 1, updatedAt: db.serverDate() } })
        }
        if (feature === 'ocr') await userRef.update({ data: { receiptScanDate: today, receiptScanCount: counts[0] + 1, receiptScanLastAt: db.serverDate() } })
        // Spending the ticket and charging quota share this transaction, including conflict retries and rollbacks.
        if (receiptRef) await receiptRef.update({ data: { ocrAttemptedAt: db.serverDate() } })
        return { used: counts[0] + 1, limit: limits[0] }
      })
    } catch (error) { throw mapDatabaseError(error) }
  }

  return { guard, getSettings, assertFeature, reserveDaily }
}

module.exports = { createSecurity, isMissingDocument, isMissingCollection }
