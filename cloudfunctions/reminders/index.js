const cloud = require('wx-server-sdk')
const defaultTemplate = require('./template-config')
const defaultDinnerTemplate = require('./dinner-template-config')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command
const preferences = db.collection('notification_preferences')
const members = db.collection('household_members')
const states = db.collection('kitchen_states')
const settings = db.collection('app_settings')
const sends = db.collection('reminder_sends')
const users = db.collection('users')
const dinnerTables = db.collection('dinner_tables')
const recipes = db.collection('recipes')
const customRecipes = db.collection('custom_recipes')

const DEFAULT_DINNER_TIME = '16:00'
// A late “what's for dinner” is useless, so a reminder that cannot be sent within this time is dropped.
const DINNER_WINDOW_MINUTES = 120
const PREPARED_DAYS = 3
const DINNER_BATCH = 10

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

function normalizedReminderTime(value, fallback = '19:00') {
  const matched = String(value || '').match(/^(\d{2}):(\d{2})$/)
  if (!matched || Number(matched[1]) > 23 || Number(matched[2]) > 59) return fallback
  return `${matched[1]}:${matched[2]}`
}

async function requireActiveUser(openId) {
  const user = await readDocument(users, openId)
  if (!user) throw new Error('请先完成微信身份登录')
  if (user.status === 'disabled') throw new Error('当前账号已停用')
}

function dinnerPreference(source, template) {
  const ready = isDinnerTemplateReady(template)
  return {
    enabled: source.dinnerEnabled !== false,
    time: normalizedReminderTime(source.dinnerTime, DEFAULT_DINNER_TIME),
    availableCount: Math.max(0, Number(source.dinnerCount || 0)),
    templateId: ready ? template.templateId : '',
    templateReady: ready,
  }
}

function publicPreference(input, template, dinnerTemplate) {
  const source = input || {}
  return {
    enabled: source.enabled === true,
    reminderTime: normalizedReminderTime(source.reminderTime),
    leadDays: normalizedLeadDays(source.leadDays),
    availableCount: Math.max(0, Number(source.availableCount || 0)),
    subscriptionStatus: source.subscriptionStatus || 'unknown',
    templateId: template && template.templateId ? template.templateId : '',
    templateReady: Boolean(template && template.templateId && template.countKey && template.dateKey && template.nameKey),
    dinner: dinnerPreference(source, dinnerTemplate),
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

function isDinnerTemplateReady(template) {
  const fields = template && template.fields
  return Boolean(template && safeText(template.templateId) && fields && typeof fields === 'object' && Object.values(fields).some((text) => String(text).includes('{menu}')))
}

async function getDinnerTemplate() {
  const override = await readDocument(settings, 'dinner_reminder_template') || {}
  return {
    templateId: safeText(override.templateId) || defaultDinnerTemplate.templateId,
    fields: override.fields && typeof override.fields === 'object' ? override.fields : defaultDinnerTemplate.fields,
    miniprogramState: ['developer', 'trial', 'formal'].includes(override.miniprogramState) ? override.miniprogramState : defaultDinnerTemplate.miniprogramState,
  }
}

async function getPreference(openId) {
  const [preference, template, dinnerTemplate] = await Promise.all([readDocument(preferences, openId), getTemplate(), getDinnerTemplate()])
  return publicPreference(preference, template, dinnerTemplate)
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
      ...(payload.dinner ? { dinnerEnabled: payload.dinner.enabled === true, dinnerTime: normalizedReminderTime(payload.dinner.time, DEFAULT_DINNER_TIME) } : {}),
      updatedAt: db.serverDate(),
    },
  })
  return getPreference(openId)
}

// Every “allow” is worth exactly one message, so accepted consents are counted and used up one by one.
async function registerDinnerSubscription(openId, accepted) {
  const current = await readDocument(preferences, openId) || {}
  delete current._id
  await preferences.doc(openId).set({
    data: {
      ...current,
      openId,
      dinnerEnabled: accepted ? true : current.dinnerEnabled !== false,
      dinnerTime: normalizedReminderTime(current.dinnerTime, DEFAULT_DINNER_TIME),
      dinnerCount: Math.max(0, Number(current.dinnerCount || 0)) + (accepted ? 1 : 0),
      updatedAt: db.serverDate(),
    },
  })
  return getPreference(openId)
}

async function registerSubscription(openId, templateId, status) {
  const dinnerTemplate = await getDinnerTemplate()
  if (isDinnerTemplateReady(dinnerTemplate) && dinnerTemplate.templateId === safeText(templateId, '', 100)) {
    return registerDinnerSubscription(openId, status === 'accept')
  }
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

function dateBefore(date, days) {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() - days * 86400000).toISOString().slice(0, 10)
}

function minutesOf(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

// Fits as many dish names as WeChat's 20 characters allow and says how many there are when some are left out.
function menuText(names, limit = 20) {
  const full = names.join('、')
  if (full.length <= limit) return full
  const suffix = `等${names.length}道菜`
  for (let count = names.length - 1; count > 0; count -= 1) {
    const text = `${names.slice(0, count).join('、')}${suffix}`
    if (text.length <= limit) return text
  }
  return `今晚配好了${names.length}道菜`
}

function dinnerTemplateData(template, names, date) {
  const [year, month, day] = date.split('-').map(Number)
  return Object.keys(template.fields).reduce((data, key) => {
    const text = String(template.fields[key]).replace('{menu}', () => menuText(names)).replace('{date}', `${year}年${month}月${day}日`)
    return { ...data, [key]: { value: key.startsWith('thing') ? text.slice(0, 20) : text } }
  }, {})
}

// Finds what tonight's page will show: today's edited menu, or the one prepared when an earlier dinner was decided.
async function dinnerNames(householdId, today) {
  const tables = (await dinnerTables.where({ householdId, date: command.gte(dateBefore(today, PREPARED_DAYS)) }).limit(PREPARED_DAYS + 1).get()).data
    .sort((left, right) => (left.date < right.date ? 1 : -1))
  const tonight = tables.find((table) => table.date === today)
  if (tonight && tonight.status === 'decided') return { skipped: 'already-decided' }
  const prepared = tables.map((table) => (table.upcoming || []).find((item) => item.date === today)).find(Boolean)
  const ids = tonight ? tonight.dishes : prepared ? prepared.dishes : []
  if (!ids.length) return { skipped: 'no-menu' }
  const [published, custom] = await Promise.all([
    recipes.where({ _id: command.in(ids), published: true }).limit(100).get(),
    customRecipes.where({ _id: command.in(ids), householdId }).limit(100).get(),
  ])
  const byId = new Map(published.data.concat(custom.data).map((recipe) => [recipe._id, safeText(recipe.name, '', 30)]))
  const names = ids.map((id) => byId.get(id)).filter(Boolean)
  return names.length ? { names } : { skipped: 'no-menu' }
}

// Reserves today's message before sending it, so two overlapping runs can never remind the same person twice.
async function claimSend(sendId, data) {
  const add = () => sends.add({ data: { _id: sendId, ...data } })
  try {
    await add()
  } catch (error) {
    if (!/-502005|COLLECTION_NOT_EXIST|collection not exist/i.test(error && (error.message || error.errMsg) || '')) throw error
    await db.createCollection('reminder_sends')
    await add()
  }
}

async function dispatchDinnerOne(preference, template, today) {
  const { openId } = preference
  const user = await readDocument(users, openId)
  if (!user || user.status === 'disabled') return { skipped: 'no-user' }
  const membership = await readDocument(members, openId)
  const householdId = membership && membership.status === 'active' && membership.householdId ? membership.householdId : openId
  const sendId = `dinner_${openId}_${today}`
  if (await readDocument(sends, sendId)) return { skipped: 'already-sent' }
  const { names, skipped } = await dinnerNames(householdId, today)
  if (skipped) return { skipped }
  await claimSend(sendId, { type: 'dinner', openId, householdId, date: today, names, sentAt: db.serverDate() })
  try {
    await cloud.openapi.subscribeMessage.send({
      touser: openId,
      page: 'pages/home/index?from=dinner-reminder',
      lang: 'zh_CN',
      miniprogramState: template.miniprogramState,
      templateId: template.templateId,
      data: dinnerTemplateData(template, names, today),
    })
  } catch (error) {
    await sends.doc(sendId).remove()
    // 43101 means the person has no consent left on WeChat's side, whatever our own count says.
    if (Number(error && error.errCode) === 43101) await preferences.doc(openId).update({ data: { dinnerCount: 0, updatedAt: db.serverDate() } })
    throw error
  }
  await preferences.doc(openId).update({ data: { dinnerCount: command.inc(-1), updatedAt: db.serverDate() } })
  return { sent: true }
}

async function dispatchDinnerReminders() {
  const template = await getDinnerTemplate()
  if (!isDinnerTemplateReady(template)) return { configured: false, sent: 0 }
  const now = chinaNow()
  const minutes = minutesOf(`${now.hour}:${now.minute}`)
  const waiting = []
  for (let offset = 0; offset < 10000; offset += 100) {
    const page = (await preferences.where({ dinnerEnabled: true, dinnerCount: command.gt(0) }).skip(offset).limit(100).get()).data
    waiting.push(...page)
    if (page.length < 100) break
  }
  const due = waiting.filter((item) => {
    const late = minutes - minutesOf(normalizedReminderTime(item.dinnerTime, DEFAULT_DINNER_TIME))
    return late >= 0 && late < DINNER_WINDOW_MINUTES
  })
  const outcomes = []
  for (let index = 0; index < due.length; index += DINNER_BATCH) {
    outcomes.push(...await Promise.all(due.slice(index, index + DINNER_BATCH).map((item) => dispatchDinnerOne(item, template, now.date).catch((error) => {
      console.error('dinner reminder failed', item.openId, error)
      return { error: error.message || error.errMsg || 'send-failed' }
    }))))
  }
  return { configured: true, due: due.length, sent: outcomes.filter((item) => item.sent).length, outcomes }
}

// The two reminders are independent: a problem with one must not hold back the other.
async function dispatchAll() {
  const [dinner, expiry] = await Promise.allSettled([dispatchDinnerReminders(), dispatchReminders()])
  const failed = [dinner, expiry].find((item) => item.status === 'rejected')
  if (failed) {
    console.error('reminder dispatch failed', failed.reason)
    return { success: false, message: failed.reason.message || '提醒任务失败' }
  }
  return { success: true, data: { ...expiry.value, dinner: dinner.value } }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  // Timer invocations have no user OPENID; requiring that property prevents clients spoofing TriggerName.
  if (!OPENID && event.TriggerName === 'dispatch-reminders-every-ten-minutes') {
    return dispatchAll()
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
