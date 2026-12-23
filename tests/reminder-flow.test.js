const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { loadRecipes } = require('./helpers')
const { Phone } = require('./phone')

const DAY = 86400000
const HOUR = 3600000
// 18:00 in China.
const EVENING = Date.parse('2026-12-23T10:00:00Z')
const names = new Map(loadRecipes().map((recipe) => [recipe.id, recipe.name]))
const TEMPLATE = { _id: 'dinner_reminder_template', templateId: 'dinner-template', fields: { thing1: '{menu}', time2: '{date} 18:00', thing3: '点开看做法和买菜清单' } }
console.error = () => {}
console.warn = () => {}

function createCloud(template = TEMPLATE) {
  return createProductionCloud({ app_settings: template ? [template] : [] })
}

async function openHome(cloud, openId, options = {}) {
  const phone = new Phone(cloud, openId, options)
  phone.consent = options.consent || 'accept'
  const home = phone.open('home')
  await phone.settle()
  return { phone, home }
}

async function decide({ phone, home }) {
  await phone.tap(home, 'decide')
  await phone.settle()
}

async function show({ phone, home }) {
  home.onShow()
  await phone.settle()
}

const dishNames = (home) => home.data.dishes.map((dish) => dish.name)
const preference = (cloud, openId) => cloud.rows('notification_preferences').find((item) => item._id === openId)

async function run(cloud) {
  const result = await cloud.runReminders()
  assert.ok(result.success, result.message)
  return result.data.dinner
}

function clock(t, now = EVENING) {
  t.mock.timers.enable({ apis: ['Date'], now })
  return (offset) => t.mock.timers.setTime(EVENING + offset)
}

test('定下今晚的菜，第二天下午 4 点收到明天的菜，点开就是那一桌', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  assert.equal(host.phone.consentAsked, 0)
  await decide(host)
  assert.equal(host.phone.consentAsked, 1)
  assert.equal(host.home.data.decided, true)
  assert.deepEqual(host.home.data.reminder, { visible: true, active: true, time: '16:00' })
  const tonight = dishNames(host.home)

  at(DAY - 2 * HOUR - 60000)
  assert.equal((await run(cloud)).sent, 0)
  at(DAY - 2 * HOUR)
  assert.equal((await run(cloud)).sent, 1)
  at(DAY - 2 * HOUR + 600000)
  assert.equal((await run(cloud)).sent, 0)

  assert.equal(cloud.messages.length, 1)
  const [message] = cloud.messages
  assert.equal(message.touser, 'host')
  assert.equal(message.templateId, 'dinner-template')
  assert.equal(message.page, 'pages/home/index?from=dinner-reminder')
  assert.deepEqual(Object.keys(message.data), ['thing1', 'time2', 'thing3'])
  assert.equal(message.data.time2.value, '2026年12月24日 18:00')
  assert.ok(message.data.thing1.value.length <= 20)
  assert.equal(preference(cloud, 'host').dinnerCount, 0)

  await show(host)
  const today = dishNames(host.home)
  assert.equal(cloud.rows('reminder_sends')[0].names.join(), today.join())
  assert.ok(message.data.thing1.value.startsWith(today[0]))
  assert.equal(today.filter((name) => tonight.includes(name)).length, 0)

  // A new phone and a reinstalled app must open the announced menu as well.
  const newPhone = await openHome(cloud, 'host')
  assert.deepEqual(dishNames(newPhone.home), today)
})

test('同一家的另一个人第二天看到的也是提醒里的那一桌', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  const partner = await openHome(cloud, 'partner')
  const { token } = await host.phone.load('services/household-store.js').householdStore.createInvite()
  await partner.phone.load('services/household-store.js').householdStore.acceptInvite(token)
  await partner.phone.load('services/kitchen-store.js').store.switchHousehold()
  await decide(host)
  at(DAY - 2 * HOUR)
  assert.equal((await run(cloud)).sent, 1)
  await show(partner)
  assert.equal(dishNames(partner.home).join(), cloud.rows('reminder_sends')[0].names.join())
  // Nothing jumps when the page is shown again.
  await show(partner)
  assert.equal(dishNames(partner.home).join(), cloud.rows('reminder_sends')[0].names.join())
})

test('中午已经换过菜，提醒里是换过之后的；已经定好就不再打扰，次数留着', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  at(DAY - 6 * HOUR)
  await show(host)
  const [first] = host.home.data.dishes
  await host.phone.tap(host.home, 'swapDish', { id: first.id })
  await host.phone.settle()
  at(DAY - 2 * HOUR)
  assert.equal((await run(cloud)).sent, 1)
  assert.equal(cloud.rows('reminder_sends')[0].names.join(), dishNames(host.home).join())
  assert.ok(!cloud.rows('reminder_sends')[0].names.includes(first.name))

  await decide(host)
  at(2 * DAY - 6 * HOUR)
  await show(host)
  await decide(host)
  at(2 * DAY - 2 * HOUR)
  assert.equal((await run(cloud)).sent, 0)
  assert.equal(cloud.messages.length, 1)
  assert.equal(preference(cloud, 'host').dinnerCount, 2)
})

test('不同意也照样定菜，一周内不再问；想要时可以自己点“提醒我”', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host', { consent: 'reject' })
  await decide(host)
  assert.equal(host.home.data.decided, true)
  assert.ok(host.phone.toasts.includes('买菜清单已备好'))
  assert.deepEqual(host.home.data.reminder, { visible: true, active: false, time: '16:00' })
  for (const offset of [1, 3, 6]) {
    at(offset * DAY)
    await show(host)
    await decide(host)
  }
  assert.equal(host.phone.consentAsked, 1)
  at(8 * DAY)
  await show(host)
  await decide(host)
  assert.equal(host.phone.consentAsked, 2)
  host.phone.consent = 'accept'
  await host.phone.tap(host.home, 'remindMe')
  await host.phone.settle()
  assert.equal(host.home.data.reminder.active, true)
})

test('一天只问一次，存够三次就不再问', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  await host.phone.tap(host.home, 'reopen')
  await decide(host)
  assert.equal(host.phone.consentAsked, 1)
  for (let offset = 1; offset <= 5; offset += 1) {
    at(offset * DAY)
    await show(host)
    await decide(host)
  }
  assert.equal(host.phone.consentAsked, 3)
  assert.equal(preference(cloud, 'host').dinnerCount, 3)
})

test('没再打开的人最多连收三天，之后不再打扰', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  cloud.collections.get('notification_preferences').get('host').dinnerCount = 9
  for (let offset = 1; offset <= 6; offset += 1) {
    at(offset * DAY - 2 * HOUR)
    await run(cloud)
    // Consents are left, so only the send record keeps the next timer run quiet.
    at(offset * DAY - 2 * HOUR + 600000)
    assert.equal((await run(cloud)).sent, 0)
  }
  assert.equal(cloud.messages.length, 3)
  assert.equal(new Set(cloud.messages.map((message) => message.data.thing1.value)).size, 3)
})

test('提醒设置：改时间、关掉、错过时间不补发', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  const page = host.phone.open('reminders')
  await host.phone.settle()
  assert.equal(page.data.dinner.availableCount, 1)
  assert.equal(page.data.hasPantry, false)
  await host.phone.tap(page, 'pickDinnerTime', {}, { value: '11:30' })
  assert.equal(page.data.dinner.time, '11:30')
  await host.phone.tap(page, 'requestDinner')
  assert.equal(page.data.dinner.availableCount, 2)
  const profile = host.phone.open('profile')
  await host.phone.settle()
  assert.equal(profile.data.hasReminders, true)
  assert.equal(profile.data.reminderText, '定好菜后，第二天 11:30 提醒')

  at(DAY - 6.5 * HOUR)
  assert.equal((await run(cloud)).sent, 1)
  await host.phone.tap(page, 'toggleDinner', {}, { value: false })
  at(2 * DAY - 6.5 * HOUR)
  assert.equal((await run(cloud)).sent, 0)
  await host.phone.tap(page, 'toggleDinner', {}, { value: true })
  at(2 * DAY - 2 * HOUR)
  assert.equal((await run(cloud)).sent, 0)
  assert.equal(preference(cloud, 'host').dinnerCount, 1)
})

test('发送失败下次重试；微信说没有授权了就清零，不再重复尝试', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  at(DAY - 2 * HOUR)
  cloud.sendError = Object.assign(new Error('system error'), { errCode: -1 })
  assert.equal((await run(cloud)).sent, 0)
  assert.equal(preference(cloud, 'host').dinnerCount, 1)
  cloud.sendError = null
  at(DAY - 2 * HOUR + 600000)
  assert.equal((await run(cloud)).sent, 1)

  at(DAY)
  await show(host)
  await decide(host)
  at(2 * DAY - 2 * HOUR)
  cloud.sendError = Object.assign(new Error('user refuse to accept the msg'), { errCode: 43101 })
  assert.equal((await run(cloud)).sent, 0)
  assert.equal(preference(cloud, 'host').dinnerCount, 0)
  assert.equal((await run(cloud)).due, 0)
})

test('模板还没配置时不弹窗、不显示提醒，其他功能不受影响', async (t) => {
  clock(t)
  for (const cloud of [createCloud(null), createCloud({ ...TEMPLATE, fields: { thing1: '没有菜名' } })]) {
    const host = await openHome(cloud, 'host')
    await decide(host)
    assert.equal(host.home.data.decided, true)
    assert.equal(host.phone.consentAsked, 0)
    assert.equal(host.home.data.reminder.visible, false)
    assert.equal((await run(cloud)).configured, false)
    const profile = host.phone.open('profile')
    await host.phone.settle()
    assert.equal(profile.data.hasReminders, false)
  }
  const { phone, home } = await openHome(createCloud(), 'host', { missingFunctions: ['reminders'] })
  await decide({ phone, home })
  assert.equal(home.data.decided, true)
})

test('菜单提醒和临期提醒互不影响', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  await decide(host)
  const { store } = host.phone.load('services/kitchen-store.js')
  const states = cloud.collections.get('kitchen_states')
  states.set(store.householdId, { _id: store.householdId, pantry: [{ ingredientId: 'milk', name: '牛奶', expireDate: '2026-12-24' }] })
  const { templateId } = await cloud.call('host', 'reminders', { action: 'getPreference' }).then((result) => result.data)
  await cloud.call('host', 'reminders', { action: 'registerSubscription', templateId, status: 'accept' })
  await cloud.call('host', 'reminders', { action: 'savePreference', payload: { enabled: true, reminderTime: '15:00', leadDays: 1 } })
  assert.equal(preference(cloud, 'host').dinnerCount, 1)
  cloud.collections.set('reminder_sends', new Map())
  at(DAY - 2 * HOUR)
  await run(cloud)
  assert.deepEqual(cloud.messages.map((message) => message.templateId).sort(), [templateId, 'dinner-template'].sort())
  assert.equal(preference(cloud, 'host').availableCount, 0)
  assert.equal(preference(cloud, 'host').dinnerCount, 0)
})

test('换掉的菜会记到云端，第二天不再出现，新手机也记得', async (t) => {
  const at = clock(t)
  const cloud = createCloud()
  const host = await openHome(cloud, 'host')
  const swapped = []
  for (let round = 0; round < 3; round += 1) {
    swapped.push(host.home.data.dishes[0].id)
    await host.phone.tap(host.home, 'swapDish', { id: host.home.data.dishes[0].id })
  }
  await decide(host)
  assert.deepEqual(cloud.rows('dinner_tables')[0].rejected, swapped)
  at(DAY)
  const { phone, home } = await openHome(cloud, 'host')
  assert.ok(!home.data.dishes.some((dish) => swapped.includes(dish.id)))
  const { recent } = phone.load('services/dinner-store.js').dinnerStore.state
  assert.deepEqual(recent.map((record) => [record.decided, record.rejected]), [[true, swapped]])
  assert.ok(home.data.dishes.every((dish) => names.has(dish.id)))
})
