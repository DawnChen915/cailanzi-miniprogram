const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { Phone } = require('./phone')
const { buildStorageFields, effectiveUseByDate, storageAdviceCatalog, storageAdviceFor } = require('../utils/storage-advice')

console.error = () => {}
console.warn = () => {}

const DAY = 86400000
const pad = (value) => String(value).padStart(2, '0')
const dateText = (offset = 0) => {
  const date = new Date(Date.now() + offset * DAY)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
// The cloud stamps purchases with the date in China, wherever these tests run.
const chinaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)

// Signs in someone who already kept a pantry before the dinner menu existed.
async function openPantryUser(pantry) {
  const cloud = createProductionCloud({
    users: [{ _id: 'old', status: 'active', nickname: '老用户', householdId: 'old-home' }],
    households: [{ _id: 'old-home', name: '老用户的家', status: 'active', ownerOpenId: 'old' }],
    household_members: [{ _id: 'old', openId: 'old', householdId: 'old-home', role: 'owner', status: 'active' }],
    kitchen_states: [{ _id: 'old-home', householdId: 'old-home', pantry, shopping: [], selectedIds: [], servings: 2, version: 7 }],
  })
  const phone = new Phone(cloud, 'old')
  const home = phone.open('home')
  await phone.settle()
  const { store } = phone.load('services/kitchen-store.js')
  const { dinnerStore } = phone.load('services/dinner-store.js')
  return { phone, home, store, dinner: dinnerStore, cloudPantry: () => cloud.rows('kitchen_states').find((row) => row._id === 'old-home').pantry }
}

const row = (fields) => ({ id: 'p1', ingredientId: 'egg', name: '鸡蛋', category: 'dairy', quantity: 6, unit: '个', location: 'fridge', ...fields })
const names = (items) => items.map((item) => item.name).sort()
const confirmLast = (phone) => phone.modals.pop().success({ confirm: true })

// Buys everything visible for a small menu, plus one seasoning that has run out.
async function shopForDinner({ phone, home, dinner }) {
  dinner.update({ dishes: ['braised-pork', 'tomato-egg'] })
  await phone.tap(home, 'decide')
  const shopping = phone.open('shopping')
  await phone.tap(shopping, 'needBasic', { id: shopping.data.basics.find((item) => item.name === '生抽').id })
  for (const item of shopping.data.groups.flatMap((group) => group.items)) await phone.tap(shopping, 'toggleShopping', { id: item.id })
  return shopping
}

test('买好了并记入库存：清单划掉，食材按今天入库，调味品和今天已有的跳过', async () => {
  const user = await openPantryUser([row({ stockedAt: chinaToday() })])
  const { phone, store, dinner } = user
  const shopping = await shopForDinner(user)
  assert.deepEqual(names(shopping.data.groups.flatMap((group) => group.items)), ['五花肉', '生抽', '西红柿', '鸡蛋'].sort())
  assert.equal(shopping.data.hasPantry, true)
  const bought = store.purchasePlan().selected.map((item) => item.id)

  await phone.tap(shopping, 'completePurchase')
  assert.equal(shopping.data.purchaseModalOpen, true)
  assert.equal(phone.tabBar.data.hidden, true)
  phone.tap(shopping, 'closePurchaseModal')
  assert.equal(shopping.data.metrics.purchased, 4)
  assert.equal(store.state.pantry.length, 1)

  await phone.tap(shopping, 'completePurchase')
  await phone.tap(shopping, 'finishPurchase')
  assert.equal(phone.toasts.at(-1), '买好 4 样，入库 2 样')
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(phone.tabBar.data.hidden, false)
  assert.equal(shopping.data.groups.length, 0)
  assert.ok(bought.every((id) => dinner.state.bought.includes(id)))
  assert.deepEqual(names(store.state.pantry), ['五花肉', '西红柿', '鸡蛋'].sort())
  const pork = store.state.pantry.find((item) => item.name === '五花肉')
  assert.equal(pork.stockedAt, chinaToday())
  assert.ok(pork.quantity > 0 && pork.unit)
  await phone.settle()
  assert.deepEqual(names(user.cloudPantry()), ['五花肉', '西红柿', '鸡蛋'].sort())
})

test('只点买好了：清单划掉，库存不动', async () => {
  const user = await openPantryUser([row()])
  const shopping = await shopForDinner(user)
  await user.phone.tap(shopping, 'finishShopping')
  await user.phone.tap(shopping, 'finishPurchase')
  assert.equal(shopping.data.groups.length, 0)
  assert.deepEqual(names(user.store.state.pantry), ['鸡蛋'])
})

test('没有勾选时不会打开入库弹窗', async () => {
  const { phone } = await openPantryUser([row()])
  const shopping = phone.open('shopping')
  await phone.tap(shopping, 'completePurchase')
  assert.equal(shopping.data.purchaseModalOpen, false)
  assert.equal(phone.toasts.at(-1), '请先勾选已经买到的食材')
})

test('库存页能看、能改，旧到期日不会丢；历史调味品隐藏但不删除', async () => {
  const { phone, store, cloudPantry } = await openPantryUser([
    row({ expireDate: dateText(60), threshold: 2, unitWeight: 0 }),
    row({ id: 'salt', ingredientId: 'salt', name: '盐', category: 'seasoning', quantity: 1, unit: '瓶' }),
  ])
  const page = phone.open('pantry')
  assert.deepEqual(page.data.pantry.map((item) => [item.name, item.amountText, item.status]), [['鸡蛋', '6个', '保质期内']])
  assert.equal(page.data.metrics.total, 1)
  assert.equal(page.data.categoryFilters[0].label, '全部 1')

  await phone.tap(page, 'openEdit', { id: 'p1' })
  assert.equal(page.data.modalOpen, true)
  assert.deepEqual([page.data.form.name, page.data.form.quantity, page.data.form.unit, page.data.form.legacyExpiryDate], ['鸡蛋', '6', '个', dateText(60)])
  phone.tap(page, 'inputForm', { field: 'quantity' }, { value: '4' })
  await phone.tap(page, 'savePantry')
  assert.equal(phone.toasts.at(-1), '修改已保存')
  assert.equal(page.data.pantry[0].amountText, '4个')
  assert.equal(store.findPantry('p1').labelExpiryDate, dateText(60))
  assert.equal(store.state.pantry.length, 2)
  await phone.settle()
  assert.equal(cloudPantry().find((item) => item.id === 'p1').quantity, 4)
})

test('手动添加食材会套用存放建议，同一天不能重复入库', async () => {
  const { phone, store } = await openPantryUser([])
  const page = phone.open('pantry')
  for (let round = 0; round < 2; round += 1) {
    await phone.tap(page, 'openAdd')
    assert.equal(page.data.form.stockedAt, dateText())
    phone.tap(page, 'inputForm', { field: 'name' }, { value: '豆腐' })
    assert.equal(page.data.formStorageAdvice.range, '7天')
    await phone.tap(page, 'savePantry')
  }
  assert.match(phone.toasts.at(-1), /已入库/)
  assert.deepEqual(store.state.pantry.map((item) => [item.name, item.storageAdviceId, item.recommendedUseBy]), [['豆腐', 'tofu', dateText(7)]])
})

test('过期食材可以继续保留，也可以一键清空', async () => {
  const { phone, store } = await openPantryUser([
    row({ id: 'fresh', labelExpiryDate: dateText(30) }),
    row({ id: 'keep', ingredientId: 'biscuit', name: '饼干', category: 'snack', labelExpiryDate: dateText(-3) }),
    row({ id: 'drop', ingredientId: 'milk', name: '牛奶', expireDate: dateText(-1) }),
    row({ id: 'soon', ingredientId: 'tofu', name: '豆腐', category: 'other', labelExpiryDate: dateText(1) }),
  ])
  const page = phone.open('pantry')
  assert.deepEqual(page.data.pantry.map((item) => item.statusClass), ['expired', 'expired', 'expiring', 'enough'])
  assert.equal(page.data.expiredCount, 2)

  await phone.tap(page, 'retainExpiredPantry', { id: 'keep' })
  confirmLast(phone)
  assert.equal(page.data.expiredCount, 1)
  await phone.tap(page, 'clearExpiredPantry')
  confirmLast(phone)
  assert.equal(phone.toasts.at(-1), '已清空 1 件')
  assert.deepEqual(store.state.pantry.map((item) => item.id).sort(), ['fresh', 'keep', 'soon'])
  assert.equal(page.data.pantry.find((item) => item.id === 'keep').status, '已保留，不再提醒')

  phone.tap(page, 'pickPantrySort', {}, { value: '3' })
  assert.equal(page.data.pantrySort, 'name')
  phone.tap(page, 'filterPantry', { id: 'snack' })
  assert.deepEqual(names(page.data.pantry), ['饼干'])
})

test('手机和云端的 55 类存放建议一致，旧库存也会补上建议日期', async () => {
  assert.equal(storageAdviceCatalog.length, 55)
  const everyName = storageAdviceCatalog.flatMap((profile) => profile.names)
  assert.equal(new Set(everyName).size, everyName.length)
  const stockedAt = dateText(-1)
  const cloud = createProductionCloud({
    users: [{ _id: 'old', status: 'active', householdId: 'old-home' }],
    households: [{ _id: 'old-home', name: '老用户的家', status: 'active', ownerOpenId: 'old' }],
    household_members: [{ _id: 'old', openId: 'old', householdId: 'old-home', role: 'owner', status: 'active' }],
    kitchen_states: [{ _id: 'old-home', householdId: 'old-home', shopping: [], selectedIds: [], servings: 2, version: 7,
      pantry: everyName.map((name, index) => ({ id: `p${index}`, ingredientId: `i${index}`, name, category: 'other', stockedAt })) }],
  })
  const { success, message, data } = await cloud.call('old', 'kitchen', { action: 'bootstrap' })
  assert.ok(success, message)
  const fromCloud = data.state.pantry.map((item) => [item.name, item.storageMethod, item.storageAdviceId, item.recommendedUseBy])
  assert.deepEqual(fromCloud, everyName.map((name) => {
    const fields = buildStorageFields(name, { stockedAt })
    return [name, fields.storageMethod, fields.storageAdviceId, fields.recommendedUseBy]
  }))
})

test('新增的蔬菜水果有建议日期，没有可靠依据的不编天数', async () => {
  const { phone, store } = await openPantryUser([])
  const page = phone.open('pantry')
  for (const [name, range] of [['白菜', '7～14天'], ['草莓', '7天'], ['可乐', ''], ['葡萄', '']]) {
    await phone.tap(page, 'openAdd')
    phone.tap(page, 'inputForm', { field: 'name' }, { value: name })
    assert.equal(page.data.formStorageAdvice.range, range, name)
    await phone.tap(page, 'savePantry')
  }
  const saved = Object.fromEntries(store.state.pantry.map((item) => [item.name, item.recommendedUseBy]))
  assert.deepEqual(saved, { 白菜: dateText(7), 草莓: dateText(7), 可乐: '', 葡萄: '' })
  assert.equal(storageAdviceFor('蒜苗').id, 'garlic-sprout')
  assert.equal(storageAdviceFor('鱼豆腐'), null)
})

test('自己填过的到期日优先于系统建议日期', () => {
  assert.equal(effectiveUseByDate({ expireDate: '2026-09-05', recommendedUseBy: '2026-09-03' }), '2026-09-05')
  assert.equal(effectiveUseByDate({ labelExpiryDate: '无效', recommendedUseBy: '2026-09-03' }), '2026-09-03')
})
