const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { ROOT } = require('./helpers')
const { Phone } = require('./phone')
const { wantedText } = require('../utils/dinner-planner')

console.error = () => {}
console.warn = () => {}

const OLD_INVITE = 'a'.repeat(48)
const month = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7)
const food = (id, name) => ({ id, ingredientId: id, name, category: 'other', quantity: 2, unit: '个', stockedAt: `${month}-01`, storageMethod: 'room' })
const toBuy = (id, name) => ({ id: `manual-${id}`, ingredientId: id, name, category: 'other', unit: '个', requiredQuantity: 1, purchaseQuantity: 1, sources: ['手动添加'], checked: false })
const cost = (number, fields) => ({ _id: String(number).padStart(64, '0'), householdId: 'home', type: 'purchase', actorOpenId: 'mom', actorName: '妈妈', names: ['鸡蛋'], amountCents: 100, dateKey: `${month}-01`, ...fields })

// A household as 2.1.0 left it: mom owns it, the others joined later.
function createShared(collections = {}, others = ['dad', 'kid']) {
  const people = ['mom', ...others]
  return createProductionCloud({
    users: people.map((openId) => ({ _id: openId, openId, status: 'active', role: 'user', nickname: `${openId}的昵称`, householdId: 'home' })),
    households: [{ _id: 'home', name: '妈妈的家', status: 'active', ownerOpenId: 'mom', maxMembers: 6, activeInviteToken: OLD_INVITE, inviteRemaining: 3, inviteExpiresAt: new Date(Date.now() + 86400000) }],
    household_members: people.map((openId, index) => ({ _id: openId, openId, householdId: 'home', role: index ? 'member' : 'owner', status: 'active', joinedAt: new Date(2026, 0, index + 1) })),
    kitchen_states: [{ _id: 'home', householdId: 'home', ownerOpenId: 'mom', pantry: [food('rice', '大米')], shopping: [toBuy('milk', '牛奶')], selectedIds: ['braised-pork'], servings: 4, version: 9 }],
    kitchen_expenses: [cost(1), cost(2, { amountCents: 250 })],
    ...collections,
  })
}

async function open(cloud, openId, storage) {
  const phone = new Phone(cloud, openId, { storage })
  const home = phone.open('home')
  await phone.settle()
  return { phone, home, kitchen: phone.load('services/kitchen-store.js').store }
}

async function totalText({ phone }) {
  const page = phone.open('expenses')
  await phone.settle()
  return page.data.summary.totalText
}

const row = (cloud, name, id) => cloud.rows(name).find((item) => item._id === id)
const homeOf = (cloud, openId) => row(cloud, 'household_members', openId).householdId
const names = (rows) => rows.map((item) => item.name)

test('共用的厨房：谁先更新，谁带着一整份副本离开；原来那份留给其他人，一条都不删', async () => {
  for (const openId of ['mom', 'dad']) {
    const cloud = createShared()
    const before = [row(cloud, 'kitchen_states', 'home'), cloud.rows('kitchen_expenses')]
    const person = await open(cloud, openId)
    const own = homeOf(cloud, openId)
    assert.notEqual(own, 'home')
    assert.equal(person.kitchen.householdId, own)
    assert.deepEqual([names(person.kitchen.state.pantry), names(person.kitchen.state.shopping), person.kitchen.state.servings], [['大米'], ['牛奶'], 4])
    assert.equal(await totalText(person), '3.50')
    assert.deepEqual([row(cloud, 'households', own).ownerOpenId, row(cloud, 'users', openId).householdId], [openId, own])

    // The others notice nothing: same kitchen, same records, and always exactly one owner.
    assert.deepEqual([row(cloud, 'kitchen_states', 'home'), cloud.rows('kitchen_expenses').filter((item) => item.householdId === 'home')], before)
    const left = cloud.rows('household_members').filter((item) => item.householdId === 'home')
    assert.deepEqual(left.map((item) => [item._id, item.role]), openId === 'mom' ? [['dad', 'owner'], ['kid', 'member']] : [['mom', 'owner'], ['kid', 'member']])
    assert.equal(row(cloud, 'households', 'home').ownerOpenId, openId === 'mom' ? 'dad' : 'mom')
    const shared = await cloud.call('kid', 'household', { action: 'bootstrap' })
    assert.deepEqual([shared.data.id, shared.data.members.length], ['home', 2])
    assert.ok((await cloud.call(openId === 'mom' ? 'dad' : 'mom', 'household', { action: 'createInvite' })).success)
  }
})

test('分开以后互不影响；最后一个更新的人留着原来的厨房', async () => {
  const cloud = createShared()
  const people = {}
  for (const openId of ['dad', 'mom', 'kid']) people[openId] = await open(cloud, openId)
  assert.equal(new Set(Object.keys(people).map((openId) => homeOf(cloud, openId))).size, 3)
  assert.equal(homeOf(cloud, 'kid'), 'home')
  assert.equal(cloud.rows('kitchen_expenses').length, 6)

  people.dad.kitchen.saveShoppingItem({ name: '啤酒', quantity: 1, unit: '瓶', category: 'other' })
  await people.dad.phone.settle()
  assert.deepEqual(names(row(cloud, 'kitchen_states', homeOf(cloud, 'dad')).shopping).sort(), ['啤酒', '牛奶'].sort())
  for (const openId of ['mom', 'kid']) {
    await people[openId].kitchen.loadCloudData()
    assert.deepEqual(names(people[openId].kitchen.state.shopping), ['牛奶'])
  }

  // Opening the app again changes nothing any more.
  const households = cloud.rows('households').length
  for (const openId of ['dad', 'mom', 'kid']) await open(cloud, openId)
  assert.deepEqual([cloud.rows('households').length, cloud.rows('kitchen_expenses').length], [households, 6])
})

test('分开时，手机上还没同步的改动跟着走，不会丢，也不会写进原来那份', async () => {
  const cloud = createShared()
  const base = row(cloud, 'kitchen_states', 'home')
  const beer = toBuy('beer', '啤酒')
  const keys = new Phone(cloud, 'x').load('services/kitchen-store.js').store
  keys.householdId = 'home'
  const storage = new Map([
    ['cailanzi_household_v1', { id: 'home', name: '妈妈的家', members: [{ nickname: 'mom的昵称' }], recentActivities: [{ actorName: '妈妈' }] }],
    [keys.storeKey(), { ...base, shopping: base.shopping.concat(beer) }],
    [keys.dirtyKey(), true],
    [keys.patchKey(), { pantryUpserts: [], pantryDeletes: [], shoppingUpserts: [beer], shoppingDeletes: [], selectedAdds: [], selectedDeletes: [] }],
  ])

  const { kitchen } = await open(cloud, 'dad', storage)
  assert.deepEqual(names(kitchen.state.shopping).sort(), ['啤酒', '牛奶'].sort())
  assert.deepEqual(names(row(cloud, 'kitchen_states', homeOf(cloud, 'dad')).shopping).sort(), ['啤酒', '牛奶'].sort())
  assert.deepEqual(names(row(cloud, 'kitchen_states', 'home').shopping), ['牛奶'])
  assert.ok(!Array.from(storage.keys()).some((key) => key.endsWith(':home')))
  assert.deepEqual(Object.keys(storage.get('cailanzi_household_v1')).sort(), ['id', 'splitFrom'])
})

test('花费记录很多也全部带走；中途断了再打开接着来，不会重复', async () => {
  const cloud = createShared({ kitchen_expenses: Array.from({ length: 230 }, (_, index) => cost(index + 1)) })
  const write = cloud.write
  let copied = 0
  cloud.write = function (name, id, value) {
    if (name === 'kitchen_expenses' && (copied += 1) > 130) throw new Error('request:fail')
    return write.call(this, name, id, value)
  }
  assert.equal((await cloud.call('dad', 'household', { action: 'bootstrap', solo: true })).success, false)
  assert.equal(homeOf(cloud, 'dad'), 'home')
  cloud.write = write

  const dad = await open(cloud, 'dad')
  const count = (id) => cloud.rows('kitchen_expenses').filter((item) => item.householdId === id).length
  assert.deepEqual([count('home'), count(homeOf(cloud, 'dad'))], [230, 230])
  assert.equal(await totalText(dad), '230.00')
})

test('还没记过花费、也没有厨房数据的家庭也能分开', async () => {
  const cloud = createShared({ kitchen_states: [] })
  cloud.collections.delete('kitchen_expenses')
  const dad = await open(cloud, 'dad')
  assert.notEqual(homeOf(cloud, 'dad'), 'home')
  assert.equal(dad.home.data.dishes.length, 3)
})

test('同一个人两台手机同时更新，只分出一份；数据库报错时谁都不动', async () => {
  const cloud = createShared()
  const [first, second] = await Promise.all([open(cloud, 'dad'), open(cloud, 'dad')])
  await Promise.all([first, second].map(({ kitchen }) => kitchen.loadCloudData()))
  assert.equal(cloud.rows('households').length, 2)
  assert.deepEqual([first.kitchen.householdId, second.kitchen.householdId], [homeOf(cloud, 'dad'), homeOf(cloud, 'dad')])

  const broken = createShared()
  broken.transaction = async () => { throw new Error('request:fail') }
  assert.equal((await broken.call('mom', 'household', { action: 'bootstrap', solo: true })).success, false)
  assert.deepEqual([homeOf(broken, 'mom'), row(broken, 'household_members', 'dad').role, row(broken, 'households', 'home').activeInviteToken], ['home', 'member', OLD_INVITE])
})

test('更新过的人以前发的邀请失效；线上的 2.1.0 照常共用', async () => {
  const cloud = createProductionCloud()
  for (const openId of ['mom', 'dad', 'kid']) await cloud.call(openId, 'auth', { action: 'login' })
  const invite = async (openId) => (await cloud.call(openId, 'household', { action: 'createInvite' })).data.token
  const join = async (openId, token) => (await cloud.call(openId, 'household', { action: 'acceptInvite', token })).success

  const stale = await invite('mom')
  await open(cloud, 'mom')
  assert.equal(await join('dad', stale), false)

  assert.equal(await join('kid', await invite('dad')), true)
  const { data } = await cloud.call('kid', 'household', { action: 'bootstrap' })
  assert.deepEqual([data.id, data.members.length], [homeOf(cloud, 'dad'), 2])
  assert.equal('splitFrom' in (await cloud.call('mom', 'household', { action: 'bootstrap', solo: true })).data, true)
})

test('新版拿不到别人的名字、头像和动态', async () => {
  const cloud = createShared({ family_activities: [{ _id: 'act', householdId: 'home', actorOpenId: 'mom', actorName: 'mom的昵称', type: 'expense_recorded', createdAt: new Date() }] })
  const { phone } = await open(cloud, 'dad')
  for (const name of ['recipes', 'shopping', 'profile', 'pantry', 'preferences', 'reminders', 'expenses']) {
    const page = phone.open(name)
    await phone.settle()
    assert.ok(!/mom的昵称|妈妈/.test(JSON.stringify(page.data)), name)
  }
})

test('自己家上传过的菜谱图不再显示，换回公共封面；云端的照片还在', async () => {
  const cloud = createShared({ recipe_household_images: [{ _id: 'img', householdId: 'home', recipeId: 'tomato-egg', imageFileId: 'cloud://test/recipe-images/ours.jpg', status: 'active' }] }, [])
  const before = cloud.rows('recipe_household_images')
  const { kitchen, phone } = await open(cloud, 'mom')
  const ours = (await cloud.call('mom', 'kitchen', { action: 'bootstrap' })).data.recipes.find((recipe) => recipe.id === 'tomato-egg')
  assert.deepEqual([ours.hasHouseholdImage, ours.imageFileId], [true, 'cloud://test/recipe-images/ours.jpg'])
  assert.equal(kitchen.findRecipe('tomato-egg').imageFileId, ours.catalogImageFileId)
  assert.ok(!JSON.stringify(Array.from(phone.storage.values())).includes('ours.jpg'))
  assert.deepEqual(cloud.rows('recipe_household_images'), before)
})

test('点菜页没有可以填字的地方；以前的家庭邀请链接会回到首页', () => {
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'))
  assert.ok(!app.pages.some((name) => name.includes('family')))
  assert.ok(!/<input|<textarea|chooseAvatar|editor/.test(fs.readFileSync(path.join(ROOT, 'pages/table/index.wxml'), 'utf8')))
  const phone = new Phone(createProductionCloud(), 'guest')
  phone.load('app.js')
  phone.modules.get(path.join(ROOT, 'app.js')).definition.onPageNotFound({ path: 'pages/family/index', query: { invite: OLD_INVITE } })
  assert.equal(phone.route, '/pages/home/index')
})

test('页面里不再有家庭厨房、昵称、头像和传菜谱图的入口', () => {
  const read = (folder) => fs.readdirSync(path.join(ROOT, folder), { recursive: true })
    .filter((name) => /\.(js|wxml)$/.test(name))
    .map((name) => [`${folder}/${name}`, fs.readFileSync(path.join(ROOT, folder, name), 'utf8')])
  const found = ['pages', 'components', 'custom-tab-bar', 'services', 'utils'].flatMap(read)
    .filter(([, text]) => /家庭厨房(?!已切换)|家庭图片|家庭成员|昵称|头像|nickname|avatar|toggleWish|HouseholdRecipeImage|createInvite/i.test(text)).map(([name]) => name)
  assert.deepEqual(found, [])
})

test('几个人想吃的说法', () => {
  assert.deepEqual([[], undefined, ['我'], ['家人'], ['家人', '家人'], ['我', '家人', '家人']].map((list) => wantedText(list)), ['', '', '我想吃', '1 位家人想吃', '2 位家人想吃', '我和 2 位家人想吃'])
})
