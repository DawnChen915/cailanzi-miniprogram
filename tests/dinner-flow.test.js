const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { loadRecipes } = require('./helpers')
const { Phone } = require('./phone')

const DAY = 86400000
console.error = () => {}
console.warn = () => {}

const ids = (dishes) => dishes.map((dish) => dish.id)

async function openHome(cloud, openId, options) {
  const phone = new Phone(cloud, openId, options)
  const home = phone.open('home')
  await phone.settle()
  return { phone, home, dinner: phone.load('services/dinner-store.js').dinnerStore, kitchen: phone.load('services/kitchen-store.js').store }
}

// Joins the guest's account to the host's household through the real invite flow.
async function joinHousehold(host, guest) {
  const { token } = await host.phone.load('services/household-store.js').householdStore.createInvite()
  await guest.phone.load('services/household-store.js').householdStore.acceptInvite(token)
  await guest.kitchen.switchHousehold()
  await guest.phone.settle()
}

function shareToken(home) {
  const { path } = home.onShareAppMessage()
  assert.match(path, /^\/pages\/table\/index\?id=[0-9a-f]{32}$/)
  return path.split('id=')[1]
}

async function openTable(cloud, openId, token) {
  const phone = new Phone(cloud, openId)
  const page = phone.open('table', { id: token })
  await phone.settle()
  return { phone, page }
}

const tableDishes = (page) => page.data.groups.flatMap((group) => group.dishes)

test('新用户什么都不填，打开就有一荤一素一汤；当天再打开还是这一桌', async () => {
  const cloud = createProductionCloud()
  const first = await openHome(cloud, 'host')
  assert.deepEqual(first.home.data.dishes.map((dish) => dish.slotLabel), ['荤菜', '素菜', '汤'])
  assert.equal(first.home.data.canShare, true)
  const again = await openHome(cloud, 'host', { storage: first.phone.storage })
  assert.deepEqual(ids(again.home.data.dishes), ids(first.home.data.dishes))
})

test('没有网络时用上次的菜谱照样能配菜、定菜、出清单', async () => {
  const cloud = createProductionCloud()
  const { phone } = await openHome(cloud, 'host')
  phone.storage.delete('cailanzi_dinner_v1')
  const offline = await openHome(cloud, 'host', { storage: phone.storage, online: false })
  assert.equal(offline.home.data.dishes.length, 3)
  assert.equal(offline.home.data.canShare, false)
  assert.equal(offline.home.onShareAppMessage().path, '/pages/home/index')
  offline.dinner.decide()
  assert.ok(offline.home.data.buyCount > 0)
})

test('dinner 云函数还没部署时，除了分享其他都能用', async () => {
  const cloud = createProductionCloud()
  const { phone, home } = await openHome(cloud, 'host', { missingFunctions: ['dinner'] })
  await phone.tap(home, 'swapDish', { id: home.data.dishes[0].id })
  await phone.tap(home, 'decide')
  await phone.settle()
  assert.equal(home.data.decided, true)
  assert.ok(home.data.buyCount > 0)
  assert.equal(home.data.canShare, false)
})

test('换一道、调人数、换一桌', async () => {
  const { phone, home } = await openHome(createProductionCloud(), 'host')
  const before = ids(home.data.dishes)
  await phone.tap(home, 'swapDish', { id: before[1] })
  const swapped = ids(home.data.dishes)
  assert.notEqual(swapped[1], before[1])
  assert.deepEqual([swapped[0], swapped[2]], [before[0], before[2]])
  await phone.tap(home, 'adjustServings', { delta: '1' })
  await phone.tap(home, 'adjustServings', { delta: '1' })
  assert.equal(home.data.servings, 4)
  assert.equal(home.data.dishes.length, 4)
  await phone.tap(home, 'replan')
  assert.equal(ids(home.data.dishes).filter((id) => swapped.includes(id)).length, 0)
})

test('家人免加入点菜，做饭的人看到后按大家选的定', async () => {
  const cloud = createProductionCloud()
  const { phone, home, dinner } = await openHome(cloud, 'host')
  const token = shareToken(home)
  await phone.settle()

  const mom = await openTable(cloud, 'mom', token)
  assert.equal(mom.page.data.mode, 'vote')
  assert.equal(tableDishes(mom.page).length, 6)
  const original = ids(home.data.dishes)
  const wanted = tableDishes(mom.page).find((dish) => dish.slot === 'meat' && !original.includes(dish.id))
  mom.phone.tap(mom.page, 'toggleDish', { id: wanted.id })
  mom.page.inputNickname({ detail: { value: '妈妈' } })
  await mom.page.submit()
  assert.equal(mom.page.data.changed, false)
  assert.equal(tableDishes(mom.page).find((dish) => dish.id === wanted.id).wantedText, '我想吃')
  assert.equal(cloud.rows('household_members').some((member) => member.openId === 'mom'), false)

  await dinner.refresh()
  assert.equal(home.data.voterCount, 1)
  assert.deepEqual(home.data.wanted.map((dish) => [dish.id, dish.wantedText]), [[wanted.id, '妈妈想吃']])
  await phone.tap(home, 'followVotes')
  assert.deepEqual(ids(home.data.dishes), [wanted.id, original[1], original[2]])
  await phone.tap(home, 'decide')
  await phone.settle()

  await mom.page.load()
  assert.equal(mom.page.data.mode, 'decided')
  assert.deepEqual(ids(tableDishes(mom.page)), ids(home.data.dishes))
})

test('分享后又换了菜，家人看到的是最新菜单；页面开着时没提交的选择不会丢', async () => {
  const cloud = createProductionCloud()
  const { phone, home } = await openHome(cloud, 'host')
  const token = shareToken(home)
  await phone.settle()
  const mom = await openTable(cloud, 'mom', token)
  const keep = home.data.dishes[2].id
  mom.phone.tap(mom.page, 'toggleDish', { id: keep })
  await phone.tap(home, 'swapDish', { id: home.data.dishes[0].id })
  await phone.settle()
  await mom.page.load()
  assert.ok(ids(tableDishes(mom.page)).includes(home.data.dishes[0].id))
  assert.equal(mom.page.data.selectedCount, 1)
  assert.equal(mom.page.data.changed, true)
})

test('分享时刚好断网：联网后补存，已经发出去的链接能打开', async () => {
  const cloud = createProductionCloud()
  const { phone, home } = await openHome(cloud, 'host')
  phone.online = false
  const token = shareToken(home)
  await phone.settle()
  assert.equal(home.data.syncFailed, true)
  assert.match((await openTable(cloud, 'mom', token)).page.data.errorText, /还没准备好/)
  const reopened = await openHome(cloud, 'host', { storage: phone.storage })
  assert.equal(reopened.home.data.syncFailed, false)
  assert.equal((await openTable(cloud, 'mom', token)).page.data.mode, 'vote')
})

test('同一家的人看到同一桌菜和同一张清单', async () => {
  const cloud = createProductionCloud()
  const host = await openHome(cloud, 'host')
  const partner = await openHome(cloud, 'partner')
  await joinHousehold(host, partner)
  await host.phone.tap(host.home, 'decide')
  await host.phone.settle()
  await partner.dinner.refresh()
  assert.equal(partner.home.data.decided, true)
  assert.deepEqual(ids(partner.home.data.dishes), ids(host.home.data.dishes))
  await partner.kitchen.loadCloudData()
  assert.deepEqual(partner.kitchen.state.shopping, host.kitchen.state.shopping)
})

test('家庭成员在菜谱里点“想吃”，今晚菜单能看到并换上', async () => {
  const cloud = createProductionCloud()
  const host = await openHome(cloud, 'host')
  const partner = await openHome(cloud, 'partner')
  await joinHousehold(host, partner)
  const recipes = partner.phone.open('recipes')
  await partner.phone.tap(recipes, 'toggleWish', { id: host.home.data.dishes[0].id === 'beer-duck' ? 'braised-pork' : 'beer-duck' })
  await host.phone.load('services/household-store.js').householdStore.refresh({ force: true })
  assert.equal(host.home.data.wanted.length, 1)
  const { id } = host.home.data.wanted[0]
  await host.phone.tap(host.home, 'takeWanted', { id })
  assert.equal(host.home.data.dishes[0].id, id)
  assert.equal(host.home.data.wanted.length, 0)
})

test('第二天自动换新的一桌，不重复昨天的，昨天的链接提示已过期', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-23T10:00:00Z') })
  const cloud = createProductionCloud()
  const { phone, home } = await openHome(cloud, 'host')
  const token = shareToken(home)
  await phone.tap(home, 'decide')
  await phone.settle()
  const yesterday = ids(home.data.dishes)
  t.mock.timers.setTime(Date.parse('2026-12-23T10:00:00Z') + DAY)
  home.onShow()
  await phone.settle()
  assert.equal(home.data.decided, false)
  assert.equal(home.data.shared, false)
  assert.equal(ids(home.data.dishes).filter((id) => yesterday.includes(id)).length, 0)
  assert.equal((await openTable(cloud, 'mom', token)).page.data.mode, 'expired')
  const newPhone = await openHome(cloud, 'host')
  assert.equal(ids(newPhone.home.data.dishes).filter((id) => yesterday.includes(id)).length, 0)
})

test('清单：调料折叠、缺了能加、买过的改菜单后不再出现', async () => {
  const cloud = createProductionCloud()
  const { phone, home, dinner } = await openHome(cloud, 'host')
  dinner.update({ dishes: ['braised-pork', 'tomato-egg', 'seaweed-egg-soup'] })
  await phone.tap(home, 'decide')
  const shopping = phone.open('shopping')
  const names = () => shopping.data.groups.flatMap((group) => group.items.map((item) => item.name)).sort()
  assert.deepEqual(names(), ['五花肉', '紫菜', '西红柿', '鸡蛋'].sort())
  assert.ok(shopping.data.basics.some((item) => item.name === '生抽'))
  assert.equal(phone.tabBar.data.shoppingCount, 4)

  await phone.tap(shopping, 'needBasic', { id: shopping.data.basics.find((item) => item.name === '生抽').id })
  assert.ok(names().includes('生抽'))
  assert.ok(!shopping.data.basics.some((item) => item.name === '生抽'))

  for (const item of shopping.data.groups.flatMap((group) => group.items).filter((entry) => entry.name !== '紫菜')) await phone.tap(shopping, 'toggleShopping', { id: item.id })
  await phone.tap(shopping, 'finishShopping')
  await phone.tap(shopping, 'finishPurchase')
  assert.deepEqual(names(), ['紫菜'])

  dinner.update({ dishes: ['braised-pork', 'tomato-egg', 'tomato-tofu-soup'] })
  assert.ok(!names().includes('五花肉'))
  assert.ok(names().includes('豆腐'))
  await phone.tap(shopping, 'regenerate')
  assert.ok(names().includes('五花肉'))
})

test('手动加的东西和已勾选状态在菜单变化后保留', async () => {
  const { phone, home, dinner, kitchen } = await openHome(createProductionCloud(), 'host')
  kitchen.saveShoppingItem({ name: '牙膏', quantity: 1, unit: '个', category: 'other' })
  dinner.update({ dishes: ['braised-pork', 'tomato-egg'] })
  await phone.tap(home, 'decide')
  kitchen.toggleShopping(kitchen.state.shopping.find((item) => item.name === '五花肉').id)
  dinner.update({ dishes: ['braised-pork', 'di-san-xian'] })
  assert.equal(kitchen.state.shopping.find((item) => item.name === '五花肉').checked, true)
  assert.ok(kitchen.state.shopping.some((item) => item.name === '牙膏'))
})

test('保存清单图片：底部的字不压住最后一样菜，满页和不满页都一样', async () => {
  const drawn = []
  const wx = {
    createCanvasContext: () => {
      const page = { rects: [], texts: [] }
      drawn.push(page)
      return new Proxy({}, { get: (_, name) => (...args) => {
        if (name === 'fillRect') page.rects.push({ top: args[1], bottom: args[1] + args[3] })
        if (name === 'fillText') page.texts.push({ text: args[0], y: args[2] })
        if (name === 'draw') args[1]()
      } })
    },
    canvasToTempFilePath: ({ height, success }) => { drawn[drawn.length - 1].height = height; success({ tempFilePath: 'wxfile://poster.jpg' }) },
    saveImageToPhotosAlbum: ({ success }) => success({}),
  }
  const { phone } = await openHome(createProductionCloud(), 'host', { wx })
  const shopping = phone.open('shopping')
  await phone.settle()
  shopping.setData({ groups: [{ label: '蔬菜', items: Array.from({ length: 27 }, (_, index) => ({ id: `i${index}`, name: `菜${index}`, amountText: '1个', checked: false })) }] })
  await shopping.saveShoppingToLocal()

  assert.equal(drawn.length, 2, '27 样分成两张：24 + 3')
  drawn.forEach((page) => {
    const rows = page.rects.filter((rect) => rect.top >= 250)
    const lastRowBottom = Math.max(...rows.map((rect) => rect.bottom))
    const footer = page.texts.find((item) => item.text.endsWith('小程序生成'))
    assert.ok(footer.y - 19 >= lastRowBottom, `底部的字从 ${footer.y - 19} 开始，最后一行到 ${lastRowBottom}`)
    assert.ok(footer.y < page.height, '底部的字在图片里面')
  })
})

test('老用户升级：库存原样保留，从“我的”能进，配菜不受影响', async () => {
  const pantry = [{ id: 'p1', ingredientId: 'egg', name: '鸡蛋', category: 'dairy', quantity: 6, unit: '个', unitWeight: 0, location: 'fridge', expireDate: '2027-01-01', threshold: 2 }]
  const cloud = createProductionCloud({
    users: [{ _id: 'old', status: 'active', nickname: '老用户', householdId: 'old-home' }],
    households: [{ _id: 'old-home', name: '老用户的家', status: 'active', ownerOpenId: 'old' }],
    household_members: [{ _id: 'old', openId: 'old', householdId: 'old-home', role: 'owner', status: 'active' }],
    kitchen_states: [{ _id: 'old-home', householdId: 'old-home', pantry, shopping: [], selectedIds: ['braised-pork'], servings: 4, version: 7 }],
  })
  const { phone, home, kitchen } = await openHome(cloud, 'old')
  assert.equal(home.data.dishes.length, 4)
  assert.equal(home.data.servings, 4)
  await phone.tap(home, 'decide')
  await phone.settle()
  assert.deepEqual(kitchen.state.pantry.map((item) => [item.name, item.quantity, item.expireDate]), [['鸡蛋', 6, '2027-01-01']])
  const profile = phone.open('profile')
  assert.equal(profile.data.hasPantry, true)
  assert.equal(phone.open('pantry').data.pantry.length, 1)
})

test('菜谱能按食材搜，加减菜会同步到今晚', async () => {
  const { phone, home } = await openHome(createProductionCloud(), 'host')
  const recipes = phone.open('recipes')
  recipes.searchRecipes({ detail: { value: '鸡蛋' } })
  assert.equal(recipes.data.recipes.length, loadRecipes().filter((recipe) => recipe.name.includes('鸡蛋') || recipe.ingredients.some((item) => item[1].includes('鸡蛋'))).length)
  recipes.searchRecipes({ detail: { value: '番茄' } })
  assert.ok(recipes.data.recipes.some((recipe) => recipe.name === '西红柿炒鸡蛋'))
  recipes.searchRecipes({ detail: { value: '' } })
  const extra = recipes.data.recipes.find((recipe) => !recipe.selected)
  await phone.tap(recipes, 'toggleRecipe', { id: extra.id })
  assert.ok(ids(home.data.dishes).includes(extra.id))
  assert.equal(recipes.data.selectedCount, 4)
  for (const id of ids(home.data.dishes)) await phone.tap(recipes, 'toggleRecipe', { id })
  assert.equal(home.data.dishes.length, 0)
  phone.load('services/kitchen-store.js').store.emit()
  assert.equal(home.data.dishes.length, 0)
})

test('把今晚的一道菜设为少推荐，会自动换掉这一道，其余不动', async () => {
  const { phone, home } = await openHome(createProductionCloud(), 'host')
  const before = ids(home.data.dishes)
  await phone.load('services/preference-store.js').preferenceStore.toggleHidden(before[0], true)
  const after = ids(home.data.dishes)
  assert.notEqual(after[0], before[0])
  assert.deepEqual(after.slice(1), before.slice(1))
})
