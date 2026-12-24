const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createProductionCloud } = require('./fake-cloud')
const { ROOT } = require('./helpers')
const { Phone } = require('./phone')
const { parseAmountCents, purchaseFingerprint, sameFingerprint } = require('../utils/expense')

console.error = () => {}
console.warn = () => {}

const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
const member = (openId, householdId, role) => ({ _id: openId, openId, householdId, role, status: 'active' })
const recordId = (number) => String(number).padStart(64, '0')
const expense = (number, fields) => ({ _id: recordId(number), householdId: 'home', type: 'purchase', actorOpenId: 'mom', actorName: '妈妈', names: ['鸡蛋'], amountCents: 100, dateKey: '2026-02-10', ...fields })

function createHome(collections = {}) {
  return createProductionCloud({
    users: [{ _id: 'mom', status: 'active', nickname: '妈妈', householdId: 'home' }, { _id: 'dad', status: 'active', nickname: '爸爸', householdId: 'home' }, { _id: 'neighbor', status: 'active', nickname: '邻居', householdId: 'next-door' }],
    households: [{ _id: 'home', name: '我家', status: 'active', ownerOpenId: 'mom', memberCount: 2 }, { _id: 'next-door', name: '隔壁', status: 'active', ownerOpenId: 'neighbor', memberCount: 1 }],
    household_members: [member('mom', 'home', 'owner'), member('dad', 'home', 'member'), member('neighbor', 'next-door', 'owner')],
    ...collections,
  })
}

async function openPhone(cloud, openId = 'mom') {
  const phone = new Phone(cloud, openId)
  const home = phone.open('home')
  await phone.settle()
  const { store } = phone.load('services/kitchen-store.js')
  const { dinnerStore } = phone.load('services/dinner-store.js')
  return { phone, home, store, dinner: dinnerStore }
}

// Decides a two-dish menu and ticks everything on the list.
async function shopForDinner(user, dishes = ['braised-pork', 'tomato-egg']) {
  user.dinner.update({ dishes })
  await user.phone.tap(user.home, 'decide')
  const shopping = user.phone.open('shopping')
  for (const item of shopping.data.groups.flatMap((group) => group.items)) await user.phone.tap(shopping, 'toggleShopping', { id: item.id })
  return shopping
}

async function finish({ phone }, shopping, amount = '') {
  await phone.tap(shopping, 'finishShopping')
  phone.tap(shopping, 'inputPurchaseAmount', {}, { value: amount })
  await phone.tap(shopping, 'finishPurchase')
}

async function openReport({ phone }) {
  const page = phone.open('expenses')
  await phone.settle()
  return page
}

test('买好了填上金额：清单划掉，花费进报告，家人看到同样的数', async () => {
  const cloud = createHome()
  assert.equal(cloud.collections.has('kitchen_expenses'), false)
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  const bought = shopping.data.groups.flatMap((group) => group.items).map((item) => item.id)
  await finish(mom, shopping, '52.3')

  assert.equal(mom.phone.toasts.at(-1), '买到的已划掉，花费已记')
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(mom.phone.tabBar.data.hidden, false)
  assert.equal(shopping.data.groups.length, 0)
  assert.ok(bought.every((id) => mom.dinner.state.bought.includes(id)))
  const [record, ...others] = cloud.rows('kitchen_expenses')
  assert.equal(others.length, 0)
  assert.deepEqual([record.householdId, record.type, record.amountCents, record.dateKey, record.actorName, record.completed, record.added], ['home', 'purchase', 5230, today(), '妈妈', bought.length, 0])
  await mom.phone.settle()
  assert.equal(cloud.rows('kitchen_states').find((row) => row._id === 'home').shopping.some((item) => bought.includes(item.id)), false)

  const dad = await openPhone(cloud, 'dad')
  const report = await openReport(dad)
  assert.deepEqual([report.data.error, report.data.summary.totalText, report.data.summary.count, report.data.summary.averageText], ['', '52.30', 1, '52.30'])
  const day = report.data.calendarDays.find((item) => item.dateKey === today())
  assert.deepEqual([day.today, day.count, day.amountText], [true, 1, '52.30'])
  dad.phone.tap(report, 'openDay', { date: today() })
  await dad.phone.settle()
  assert.deepEqual(report.data.rows.map((row) => [row.actorName, row.amountText]), [['妈妈', '52.30']])
  assert.match(report.data.rows[0].namesText, /五花肉/)

  dad.phone.open('family')
  await dad.phone.settle()
  const { decorateActivities } = dad.phone.load('utils/family-activity.js')
  const { householdStore } = dad.phone.load('services/household-store.js')
  assert.ok(decorateActivities(householdStore.household.recentActivities, householdStore.household).some((item) => /^妈妈买了.*等\d+样|^妈妈买了/.test(item.text)))
})

test('不填金额也算一次，0 元是有效金额，填错了不会提交', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.tap(shopping, 'finishShopping')
  for (const wrong of ['-1', '1.234', '1000000', 'abc']) {
    mom.phone.tap(shopping, 'inputPurchaseAmount', {}, { value: wrong })
    await mom.phone.tap(shopping, 'finishPurchase')
    assert.match(mom.phone.toasts.at(-1), /金额需为/)
    assert.equal(shopping.data.purchaseModalOpen, true)
  }
  assert.equal(cloud.rows('kitchen_expenses').length, 0)
  mom.phone.tap(shopping, 'closePurchaseModal')
  await finish(mom, shopping)
  assert.equal(mom.phone.toasts.at(-1), '都买齐啦')
  mom.dinner.rebuildShopping()
  for (const item of shopping.data.groups.flatMap((group) => group.items)) await mom.phone.tap(shopping, 'toggleShopping', { id: item.id })
  await finish(mom, shopping, '0')
  assert.deepEqual(cloud.rows('kitchen_expenses').map((row) => row.amountCents), [null, 0])
  const { summary, calendarDays } = (await openReport(mom)).data
  assert.deepEqual([summary.count, summary.recordedCount, summary.missingCount, summary.totalText], [2, 1, 1, '0.00'])
  assert.deepEqual([calendarDays.find((item) => item.today).amountText, calendarDays.find((item) => item.today).missing], ['0.00', true])
  assert.equal(parseAmountCents('12.30'), 1230)
  assert.equal(parseAmountCents(' '), null)
})

test('云端记好了但回复丢了：再点一次只记一笔', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  const bought = shopping.data.groups.flatMap((group) => group.items).map((item) => item.id)
  mom.phone.lostReplies = ['completePurchase']
  await finish(mom, shopping, '30')
  assert.equal(mom.phone.toasts.at(-1), '没收到云端回复，请再点一次')
  assert.equal(shopping.data.purchaseModalOpen, true)
  assert.equal(shopping.data.purchaseAmount, '30')
  assert.ok(shopping.data.groups.length)

  mom.phone.lostReplies = []
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(shopping.data.groups.length, 0)
  assert.ok(bought.every((id) => mom.dinner.state.bought.includes(id)))
  assert.deepEqual(cloud.rows('kitchen_expenses').map((row) => row.amountCents), [3000])
})

test('确认时刚好断网：再点一次就能先划掉；可能已经入库的不会重复入库', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  mom.phone.online = false
  await finish(mom, shopping)
  assert.equal(mom.phone.toasts.at(-1), '没收到云端回复，请再点一次')
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(mom.phone.toasts.at(-1), '没连上网，先在本机划掉了')
  assert.equal(shopping.data.groups.length, 0)

  mom.phone.online = true
  await mom.store.syncNow()
  mom.dinner.rebuildShopping()
  for (const item of shopping.data.groups.flatMap((group) => group.items)) await mom.phone.tap(shopping, 'toggleShopping', { id: item.id })
  await mom.phone.settle()
  mom.phone.lostReplies = ['completePurchase']
  await mom.phone.tap(shopping, 'completePurchase')
  await mom.phone.tap(shopping, 'finishPurchase')
  mom.phone.online = false
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(mom.phone.toasts.at(-1), '没连上网，等有网了再点一次')
  assert.equal(shopping.data.purchaseModalOpen, true)
  assert.equal(mom.store.state.pantry.length, 0)
  mom.phone.online = true
  mom.phone.lostReplies = []
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(shopping.data.purchaseModalOpen, false)
  const pantry = mom.store.state.pantry.map((item) => item.name)
  assert.ok(pantry.length > 0)
  assert.equal(new Set(pantry).size, pantry.length)
  assert.equal(cloud.rows('kitchen_expenses').length, 1)
})

test('回复丢了又关掉弹窗：断网不会重复入库，联网后接着完成原来那一次', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  const stocked = () => cloud.rows('kitchen_states').find((row) => row._id === 'home').pantry.map((item) => item.name)
  const buy = async () => {
    await mom.phone.tap(shopping, 'completePurchase')
    await mom.phone.tap(shopping, 'finishPurchase')
  }
  mom.phone.lostReplies = ['completePurchase']
  await buy()
  mom.phone.online = false
  mom.phone.tap(shopping, 'closePurchaseModal')
  await mom.phone.settle()
  await buy()
  assert.equal(mom.store.state.pantry.length, 0)
  assert.equal(mom.phone.toasts.at(-1), '没连上网，等有网了再点一次')
  assert.equal(shopping.data.purchaseResumed, true)

  mom.phone.online = true
  mom.phone.lostReplies = []
  await mom.phone.tap(shopping, 'finishPurchase')
  await mom.phone.settle()
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.ok(stocked().length > 0)
  assert.equal(new Set(stocked()).size, stocked().length)
  assert.equal(cloud.rows('kitchen_expenses').length, 1)
  assert.equal(mom.store.unsettledPurchase(), null)
})

test('请求没到云端就关了小程序：再打开还能接着确认，也能正常买下一批', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  mom.phone.online = false
  await finish(mom, shopping, '18')
  assert.equal(cloud.rows('kitchen_expenses').length, 0)

  const restarted = new Phone(cloud, 'mom', { storage: mom.phone.storage })
  restarted.open('home')
  await restarted.settle()
  const page = restarted.open('shopping')
  await restarted.settle()
  await restarted.tap(page, 'finishShopping')
  assert.deepEqual([page.data.purchaseResumed, page.data.purchaseAmount], [true, '18'])
  await restarted.tap(page, 'finishPurchase')
  assert.equal(page.data.groups.length, 0)

  restarted.load('services/dinner-store.js').dinnerStore.rebuildShopping()
  for (const item of page.data.groups.flatMap((group) => group.items)) await restarted.tap(page, 'toggleShopping', { id: item.id })
  await restarted.tap(page, 'finishShopping')
  assert.deepEqual([page.data.purchaseResumed, page.data.purchaseAmount], [false, ''])
  restarted.tap(page, 'inputPurchaseAmount', {}, { value: '7' })
  await restarted.tap(page, 'finishPurchase')
  assert.deepEqual(cloud.rows('kitchen_expenses').map((row) => row.amountCents), [1800, 700])
})

test('回复丢了再改金额：以最后填的为准，迟到的旧请求不会改回去', async () => {
  for (const [before, after, cents] of [['', '35', 3500], ['30', '35', 3500], ['30', '', null]]) {
    const cloud = createHome()
    const mom = await openPhone(cloud)
    const shopping = await shopForDinner(mom)
    const sent = []
    const call = cloud.call.bind(cloud)
    cloud.call = (openId, name, data) => { if (data.action === 'completePurchase') sent.push(data); return call(openId, name, data) }
    mom.phone.lostReplies = ['completePurchase']
    await finish(mom, shopping, before)
    mom.phone.lostReplies = []
    mom.phone.tap(shopping, 'inputPurchaseAmount', {}, { value: after })
    await mom.phone.tap(shopping, 'finishPurchase')
    const amounts = () => cloud.rows('kitchen_expenses').map((row) => row.amountCents)
    assert.deepEqual(amounts(), [cents])
    assert.ok((await call('mom', 'kitchen', sent[0])).success)
    assert.deepEqual(amounts(), [cents])
  }
})

test('回复丢了又改了菜单：买过的不会回到清单，新加的菜照样出现', async () => {
  for (const refreshFirst of [true, false]) {
    const cloud = createHome()
    const mom = await openPhone(cloud)
    const shopping = await shopForDinner(mom)
    await mom.phone.settle()
    const visible = () => shopping.data.groups.flatMap((group) => group.items).map((item) => item.name)
    const bought = visible()
    mom.phone.lostReplies = ['completePurchase']
    await finish(mom, shopping, '30')
    mom.phone.lostReplies = []
    if (refreshFirst) {
      mom.phone.tap(shopping, 'closePurchaseModal')
      await mom.phone.settle()
      assert.deepEqual(visible(), [])
    }
    mom.dinner.update({ dishes: ['braised-pork', 'tomato-egg', 'tomato-tofu-soup'] })
    await mom.store.syncNow()
    await mom.phone.settle()
    assert.ok(visible().includes('豆腐'))
    assert.deepEqual(visible().filter((name) => bought.includes(name)), [], refreshFirst ? '先刷新' : '先改菜单')
    assert.equal(cloud.rows('kitchen_expenses').length, 1)
  }
})

test('昨天没确认的那一批，不会让今天要买的菜从清单上消失', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  mom.phone.lostReplies = ['completePurchase']
  await finish(mom, shopping)
  mom.phone.lostReplies = []
  const key = mom.store.purchaseKey()
  mom.phone.storage.set(key, { ...mom.phone.storage.get(key), dateKey: '2026-01-01' })
  mom.phone.tap(shopping, 'closePurchaseModal')
  await mom.phone.settle()
  assert.equal(mom.store.unsettledPurchase(), null)
  assert.deepEqual(mom.dinner.state.bought, [])
})

test('刷新比“买好了”晚到：划掉的菜不会回来，期间的新改动也不丢', async () => {
  for (const editing of [false, true]) {
    const cloud = createHome()
    const mom = await openPhone(cloud)
    const shopping = await shopForDinner(mom)
    await mom.phone.settle()
    const callFunction = mom.phone.wx.cloud.callFunction
    let release
    const held = new Promise((resolve) => { release = resolve })
    let load
    mom.phone.wx.cloud.callFunction = async (request) => {
      if (request.name === 'kitchen' && request.data.action === 'bootstrap') {
        const answer = await callFunction(request)
        await held
        return answer
      }
      if (request.data.action === 'completePurchase' && !load) {
        load = mom.store.loadCloudData()
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      return callFunction(request)
    }
    await finish(mom, shopping, '12')
    assert.equal(shopping.data.groups.length, 0)
    if (editing) mom.store.saveShoppingItem({ name: '牛奶', quantity: 1, unit: '盒', category: 'dairy' })
    release()
    await load
    const expected = editing ? ['牛奶'] : []
    const listed = (state) => state.shopping.filter((item) => item.checked || item.name === '牛奶').map((item) => item.name)
    assert.deepEqual(listed(mom.store.state), expected)
    await mom.store.syncNow()
    await mom.phone.settle()
    assert.deepEqual(listed(mom.store.state), expected)
    assert.deepEqual(listed(cloud.rows('kitchen_states').find((row) => row._id === 'home')), expected)
  }
})

test('连着翻看两年多的花费，账号不会被停用', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const page = await openReport(mom)
  for (let index = 0; index < 30; index += 1) {
    mom.phone.tap(page, 'pickPeriod', {}, { value: `${2024 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}` })
    await mom.phone.settle()
    assert.equal(page.data.error, '')
  }
  assert.ok((await cloud.call('mom', 'kitchen', { action: 'bootstrap' })).success)
})

test('100 道菜的清单都能在云端核对通过', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const ids = mom.store.recipes.map((recipe) => recipe.id)
  for (let index = 0; index < ids.length; index += 12) {
    const shopping = await shopForDinner(mom, ids.slice(index, index + 12))
    for (const item of shopping.data.basics.slice()) await mom.phone.tap(shopping, 'needBasic', { id: item.id })
    for (const item of mom.store.state.shopping.filter((row) => !row.checked)) await mom.phone.tap(shopping, 'toggleShopping', { id: item.id })
    await finish(mom, shopping, '1')
    assert.equal(shopping.data.purchaseModalOpen, false, mom.phone.toasts.at(-1))
  }
  assert.equal(cloud.rows('kitchen_expenses').length, Math.ceil(ids.length / 12))
})

test('连点两下确认只提交一次，保存中不能关掉弹窗', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.tap(shopping, 'finishShopping')
  mom.phone.tap(shopping, 'inputPurchaseAmount', {}, { value: '8' })
  const first = mom.phone.tap(shopping, 'finishPurchase')
  mom.phone.tap(shopping, 'closePurchaseModal')
  assert.equal(shopping.data.purchaseModalOpen, true)
  await Promise.all([first, mom.phone.tap(shopping, 'finishPurchase')])
  assert.equal(cloud.rows('kitchen_expenses').length, 1)
})

test('没有网络：不填金额照样划掉清单；填了金额先问，不会悄悄丢掉', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  mom.phone.online = false
  // Ticking something off after losing the signal is what makes the phone notice.
  const first = shopping.data.groups[0].items[0].id
  await mom.phone.tap(shopping, 'toggleShopping', { id: first })
  await mom.phone.tap(shopping, 'toggleShopping', { id: first })
  await finish(mom, shopping, '66')
  assert.equal(shopping.data.purchaseModalOpen, true)
  const modal = mom.phone.modals.pop()
  assert.match(modal.title, /花费还没记/)
  assert.ok(modal.confirmText.length <= 4 && modal.cancelText.length <= 4)
  modal.success({ confirm: false })
  assert.equal(shopping.data.purchaseAmount, '66')
  assert.ok(shopping.data.groups.length)

  mom.phone.online = true
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(shopping.data.groups.length, 0)
  assert.deepEqual(cloud.rows('kitchen_expenses').map((row) => row.amountCents), [6600])

  mom.dinner.rebuildShopping()
  await mom.phone.settle()
  mom.phone.online = false
  for (const item of shopping.data.groups.flatMap((group) => group.items)) await mom.phone.tap(shopping, 'toggleShopping', { id: item.id })
  await finish(mom, shopping)
  assert.equal(mom.phone.toasts.at(-1), '没连上网，先在本机划掉了')
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(shopping.data.groups.length, 0)
  mom.phone.online = true
  await mom.store.syncNow()
  await mom.phone.settle()
  assert.equal(cloud.rows('kitchen_expenses').length, 1)
  assert.equal(cloud.rows('kitchen_states').find((row) => row._id === 'home').shopping.some((item) => item.checked), false)
})

test('家人刚好改了勾选：不会把钱记到另一批菜上；改了别的不受影响', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  const dad = await openPhone(cloud, 'dad')
  const dadShopping = dad.phone.open('shopping')
  await mom.phone.tap(shopping, 'finishShopping')
  mom.phone.tap(shopping, 'inputPurchaseAmount', {}, { value: '20' })

  dad.store.saveShoppingItem({ name: '牛奶', quantity: 1, unit: '盒', category: 'dairy' })
  await dad.phone.tap(dadShopping, 'toggleShopping', { id: dad.store.state.shopping.find((item) => item.checked).id })
  await dad.phone.settle()
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.match(mom.phone.toasts.at(-1), /勾选的食材已变化/)
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(cloud.rows('kitchen_expenses').length, 0)
  assert.ok(mom.store.state.shopping.some((item) => item.name === '牛奶'))

  await mom.phone.tap(shopping, 'finishShopping')
  dad.store.saveShoppingItem({ name: '酸奶', quantity: 1, unit: '盒', category: 'dairy' })
  await dad.phone.settle()
  await mom.phone.tap(shopping, 'finishPurchase')
  assert.equal(cloud.rows('kitchen_expenses').length, 1)
  const left = cloud.rows('kitchen_states').find((row) => row._id === 'home').shopping
  assert.ok(['牛奶', '酸奶'].every((name) => left.some((item) => item.name === name)))
  assert.ok(left.every((item) => !item.checked))
})

test('记账和划清单要么都成功，要么都不变', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  await mom.phone.settle()
  cloud.collections.delete('family_activities')
  const before = cloud.rows('kitchen_states')
  await finish(mom, shopping, '10')
  assert.equal(shopping.data.purchaseModalOpen, true)
  assert.ok(shopping.data.groups.length)
  assert.equal(cloud.rows('kitchen_expenses').length, 0)
  assert.deepEqual(cloud.rows('kitchen_states'), before)
})

test('云函数还是旧版：清单照样划掉，并说明花费没有记上', async () => {
  const cloud = createHome()
  const mom = await openPhone(cloud)
  const shopping = await shopForDinner(mom)
  const call = cloud.call.bind(cloud)
  cloud.call = async (openId, name, data) => {
    if (name !== 'kitchen' || !['completePurchase', 'expenseReport'].includes(data.action)) return call(openId, name, data)
    if (data.action === 'expenseReport') return { success: false, message: '不支持的厨房操作' }
    const state = cloud.rows('kitchen_states').find((row) => row._id === 'home')
    return { success: true, data: { ...state, shopping: state.shopping.filter((item) => !item.checked), version: state.version + 1 } }
  }
  await finish(mom, shopping, '10')
  assert.equal(shopping.data.groups.length, 0)
  assert.match(mom.phone.modals.at(-1).content, /暂时记不了花费/)
  const report = await openReport(mom)
  assert.equal(report.data.error, '云端还没更新，暂时看不了花费报告')
})

test('月历和年报的总额完整，不混进别家、别的月份和做饭花费', async () => {
  const many = Array.from({ length: 130 }, (_, index) => expense(index + 1, { dateKey: `2026-02-${String(index % 28 + 1).padStart(2, '0')}` }))
  const cloud = createHome({ kitchen_expenses: many.concat(
    expense(201, { dateKey: '2026-01-31', amountCents: 7 }), expense(202, { dateKey: '2026-03-01', amountCents: 9 }), expense(203, { dateKey: '2027-01-01' }),
    expense(204, { dateKey: '2026-02-28', amountCents: null }), expense(205, { householdId: 'next-door', amountCents: 99900 }), expense(206, { type: 'cooking', amountCents: 88800 }),
  ) })
  const mom = await openPhone(cloud)
  const page = await openReport(mom)
  mom.phone.tap(page, 'pickPeriod', {}, { value: '2026-02' })
  await mom.phone.settle()
  assert.equal(page.data.periodLabel, '2026年2月')
  assert.deepEqual([page.data.summary.totalText, page.data.summary.count, page.data.summary.missingCount, page.data.summary.averageText], ['130.00', 131, 1, '1.00'])
  assert.equal(page.data.calendarDays.length % 7, 0)
  assert.deepEqual(page.data.calendarDays.filter((item) => !item.blank).map((item) => item.day), Array.from({ length: 28 }, (_, index) => index + 1))
  assert.equal(page.data.calendarDays.findIndex((item) => item.day === 1), 6)
  assert.equal(page.data.calendarDays.find((item) => item.day === 28).missing, true)

  mom.phone.tap(page, 'pickPeriod', {}, { value: '2024-02' })
  await mom.phone.settle()
  assert.equal(page.data.calendarDays.filter((item) => !item.blank).length, 29)
  assert.equal(page.data.summary.count, 0)

  mom.phone.tap(page, 'changeMode', { mode: 'year' })
  await mom.phone.settle()
  mom.phone.tap(page, 'pickPeriod', {}, { value: '2026' })
  await mom.phone.settle()
  assert.deepEqual(page.data.buckets.map((item) => item.totalText).slice(0, 4), ['0.07', '130.00', '0.09', '0.00'])
  assert.equal(page.data.summary.totalText, '130.16')
  mom.phone.tap(page, 'openMonth', { month: '2026-03' })
  await mom.phone.settle()
  assert.deepEqual([page.data.mode, page.data.summary.totalText], ['month', '0.09'])
})

test('当天明细能翻页，切换日期不会被慢的请求盖掉', async () => {
  const cloud = createHome({ kitchen_expenses: Array.from({ length: 45 }, (_, index) => expense(index + 1, { amountCents: index })).concat(expense(100, { dateKey: '2026-02-11', amountCents: 555 })) })
  const mom = await openPhone(cloud)
  const page = await openReport(mom)
  mom.phone.tap(page, 'pickPeriod', {}, { value: '2026-02' })
  await mom.phone.settle()
  mom.phone.tap(page, 'openDay', { date: '2026-02-10' })
  await mom.phone.settle()
  assert.equal(page.data.rows.length, 30)
  mom.phone.tap(page, 'moreRecords')
  await mom.phone.settle()
  assert.equal(new Set(page.data.rows.map((row) => row.id)).size, 45)
  assert.equal(page.data.nextCursor, null)

  mom.phone.tap(page, 'openDay', { date: '2026-02-10' })
  mom.phone.tap(page, 'openDay', { date: '2026-02-11' })
  await mom.phone.settle()
  assert.deepEqual(page.data.rows.map((row) => row.amountText), ['5.55'])
  mom.phone.tap(page, 'closeDetails')
  mom.phone.tap(page, 'openDay', { date: '2026-02-12' })
  assert.deepEqual([page.data.detailOpen, page.data.loadingRecords, page.data.rows.length], [true, false, 0])
})

test('别家的人看不到也写不进，停用的账号不能看', async () => {
  const cloud = createHome({ kitchen_expenses: [expense(1)] })
  const options = { mode: 'year', period: '2026' }
  assert.equal((await cloud.call('neighbor', 'kitchen', { action: 'expenseReport', options })).data.recordCount, 0)
  for (const action of ['expenseReport', 'expenseRecords', 'completePurchase']) assert.match((await cloud.call('neighbor', 'kitchen', { action, householdId: 'home', options })).message, /已切换/)
  cloud.collections.get('users').get('dad').status = 'disabled'
  assert.equal((await cloud.call('dad', 'kitchen', { action: 'expenseReport', options })).success, false)
  assert.equal((await cloud.call('mom', 'kitchen', { action: 'expenseReport', options: { mode: 'month', period: '2026-13' } })).message, '报告日期无效')
})

test('手机和云函数用同一份金额规则；核对清单不受中文排序影响', () => {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
  assert.equal(read('utils/expense.js'), read('cloudfunctions/kitchen/expense.js'))
  const rows = ['tofu:盒', 'tofu:块'].map((id) => ({ id, ingredientId: 'tofu', name: '豆腐', category: 'other', purchaseQuantity: 1, unit: id.slice(-1), checked: true }))
  const sent = purchaseFingerprint(rows)
  assert.equal(sameFingerprint(JSON.stringify(JSON.parse(sent).reverse()), sent), true)
  assert.equal(sameFingerprint(purchaseFingerprint(rows.slice(1)), sent), false)
  assert.equal(sameFingerprint(undefined, '[]'), false)
})
