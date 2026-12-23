const cloud = require('wx-server-sdk')
const defaultTemplate = require('./template-config')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command
const preferences = db.collection('notification_preferences')
const members = db.collection('household_members')
const states = db.collection('kitchen_states')
const settings = db.collection('app_settings')
const sends = db.collection('reminder_sends')
const users = db.collection('users')

function safeText(value, fallback = '', maxLength = 80) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function isMissingDocument(error) {
  return /does not exist|not exist|DATABASE_REQUEST_FAILED/i.test(error && (error.message || error.errMsg) || '')
}

async function readDocument(collection, id) {
  try {
    return (await collection.doc(id).get()).data || null
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

function normalizedLeadDays(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(3, Math.max(0, number)) : 1
}

function normalizedReminderTime(value) {
  const matched = String(value || '').match(/^(\d{2}):(\d{2})$/)
  if (!matched || Number(matched[1]) > 23 || Number(matched[2]) > 59) return '19:00'
  return `${matched[1]}:${matched[2]}`
}

async function requireActiveUser(openId) {
  const user = await readDocument(users, openId)
  if (!user) throw new Error('请先完成微信身份登录')
  if (user.status === 'disabled') throw new Error('当前账号已停用')
}

function publicPreference(input, template) {
  const source = input || {}
  return {
    enabled: source.enabled === true,
    reminderTime: normalizedReminderTime(source.reminderTime),
    leadDays: normalizedLeadDays(source.leadDays),
    availableCount: Math.max(0, Number(source.availableCount || 0)),
    subscriptionStatus: source.subscriptionStatus || 'unknown',
    templateId: template && template.templateId ? template.templateId : '',
    templateReady: Boolean(template && template.templateId && template.countKey && template.dateKey && template.nameKey),
  }
}

// Uses the checked-in template by default while allowing a cloud-environment document to override it.
async function getTemplate() {
  const override = await readDocument(settings, 'reminder_template')
  if (!override) return { ...defaultTemplate }
  delete override._id
  const runtimeOverride = {
    ...(override.oneTime === false ? { oneTime: false } : {}),
    ...(['developer', 'trial', 'formal'].includes(override.miniprogramState) ? { miniprogramState: override.miniprogramState } : {}),
  }
  const hasCompleteMapping = override.templateId && override.countKey && override.dateKey && override.nameKey
  return hasCompleteMapping ? { ...defaultTemplate, ...override, ...runtimeOverride } : { ...defaultTemplate, ...runtimeOverride }
}

async function getPreference(openId) {
  return publicPreference(await readDocument(preferences, openId), await getTemplate())
}

async function savePreference(openId, payload = {}) {
  const current = await readDocument(preferences, openId) || {}
  delete current._id
  const reminderTime = normalizedReminderTime(payload.reminderTime)
  const leadDays = normalizedLeadDays(payload.leadDays)
  await preferences.doc(openId).set({
    data: {
      ...current,
      openId,
      enabled: payload.enabled === true,
      reminderTime,
      leadDays,
      updatedAt: db.serverDate(),
    },
  })
  return getPreference(openId)
}

async function registerSubscription(openId, templateId, status) {
  const template = await getTemplate()
  if (!template || !template.templateId || template.templateId !== safeText(templateId, '', 100)) throw new Error('提醒模板配置不一致')
  const accepted = status === 'accept'
  const current = await readDocument(preferences, openId) || {}
  delete current._id
  await preferences.doc(openId).set({
    data: {
      ...current,
      openId,
      enabled: accepted ? true : current.enabled === true,
      reminderTime: normalizedReminderTime(current.reminderTime),
      leadDays: normalizedLeadDays(current.leadDays),
      subscriptionStatus: status,
      availableCount: accepted ? Number(current.availableCount || 0) + 1 : Number(current.availableCount || 0),
      subscribedAt: accepted ? db.serverDate() : current.subscribedAt || null,
      updatedAt: db.serverDate(),
    },
  })
  return getPreference(openId)
}

function chinaNow() {
  const shifted = new Date(Date.now() + 8 * 3600000)
  const pad = (value) => String(value).padStart(2, '0')
  return {
    date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
  }
}

function expiringSummary(pantry, leadDays) {
  const now = Date.now()
  const relevant = (Array.isArray(pantry) ? pantry : []).filter((item) => {
    if (!item.expireDate) return false
    const expiry = new Date(`${item.expireDate}T23:59:59+08:00`).getTime()
    const diff = Math.ceil((expiry - now) / 86400000)
    return diff <= leadDays
  })
  const expired = relevant.filter((item) => new Date(`${item.expireDate}T23:59:59+08:00`).getTime() < now)
  const names = Array.from(new Set(relevant.map((item) => safeText(item.name, '食材', 12))))
  const nearestDate = relevant.map((item) => item.expireDate).filter(Boolean).sort()[0] || ''
  return {
    total: names.length,
    expired: new Set(expired.map((item) => item.ingredientId || item.name)).size,
    names,
    nearestDate,
  }
}

// Maps the aggregate summary to number7/date2/thing1 from template no. 7153.
function templateData(template, summary) {
  const data = {}
  data[template.countKey] = { value: String(summary.total) }
  data[template.dateKey] = { value: summary.nearestDate.replace(/-/g, '/') }
  data[template.nameKey] = { value: safeText(`${summary.names.slice(0, 3).join('、')}${summary.total > 3 ? '等' : ''}`, '食材', 20) }
  return data
}

async function dispatchOne(preference, template, today) {
  const membership = await readDocument(members, preference.openId)
  if (!membership || membership.status !== 'active') return { skipped: 'not-member' }
  const state = await readDocument(states, membership.householdId)
  if (!state) return { skipped: 'no-state' }
  const summary = expiringSummary(state.pantry, normalizedLeadDays(preference.leadDays))
  if (!summary.total) return { skipped: 'nothing-expiring' }
  const sendId = `${preference.openId}_${membership.householdId}_${today}`
  if (await readDocument(sends, sendId)) return { skipped: 'already-sent' }
  await cloud.openapi.subscribeMessage.send({
    touser: preference.openId,
    page: 'pages/pantry/index?from=expiry-reminder',
    lang: 'zh_CN',
    miniprogramState: template.miniprogramState || 'formal',
    templateId: template.templateId,
    data: templateData(template, summary),
  })
  await sends.doc(sendId).set({ data: { openId: preference.openId, householdId: membership.householdId, date: today, summary, sentAt: db.serverDate() } })
  if (template.oneTime !== false) {
    await preferences.doc(preference.openId).update({ data: { availableCount: command.inc(-1), lastSentAt: db.serverDate(), updatedAt: db.serverDate() } })
  }
  return { sent: true }
}

async function dispatchReminders() {
  const template = await getTemplate()
  if (!template || !template.templateId || !template.countKey || !template.dateKey || !template.nameKey) return { configured: false, sent: 0 }
  const now = chinaNow()
  const enabledPreferences = []
  const pageSize = 100
  let offset = 0
  do {
    const page = await preferences.where({ enabled: true }).skip(offset).limit(pageSize).get()
    enabledPreferences.push(...page.data)
    if (page.data.length < pageSize) break
    offset += pageSize
  } while (offset < 10000)
  const duePreferences = enabledPreferences.filter((item) => {
    const due = normalizedReminderTime(item.reminderTime)
    const authorized = template.oneTime === false || Number(item.availableCount || 0) > 0
    return authorized && due <= `${now.hour}:${now.minute}`
  })
  let sent = 0
  const outcomes = []
  for (const preference of duePreferences) {
    try {
      const outcome = await dispatchOne(preference, template, now.date)
      outcomes.push(outcome)
      if (outcome.sent) sent += 1
    } catch (error) {
      console.error('reminder send failed', preference.openId, error)
      outcomes.push({ error: error.message || 'send-failed' })
    }
  }
  return { configured: true, scanned: enabledPreferences.length, due: duePreferences.length, sent, outcomes }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  // Timer invocations have no user OPENID; requiring that property prevents clients spoofing TriggerName.
  if (!OPENID && event.TriggerName === 'dispatch-reminders-every-ten-minutes') {
    try { return { success: true, data: await dispatchReminders() } } catch (error) { return { success: false, message: error.message || '提醒任务失败' } }
  }
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }
  try {
    await requireActiveUser(OPENID)
    if (event.action === 'getPreference') return { success: true, data: await getPreference(OPENID) }
    if (event.action === 'savePreference') return { success: true, data: await savePreference(OPENID, event.payload) }
    if (event.action === 'registerSubscription') return { success: true, data: await registerSubscription(OPENID, event.templateId, event.status) }
    throw new Error('不支持的提醒操作')
  } catch (error) {
    console.error('reminders function failed', error)
    return { success: false, message: error.message || '提醒服务暂时不可用' }
  }
}
