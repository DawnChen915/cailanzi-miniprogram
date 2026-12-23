const test = require('node:test')
const assert = require('node:assert/strict')
const { FakeCloud } = require('./fake-cloud')
const { loadRecipes } = require('./helpers')

const DAY = 86400000
const dateKey = (offset = 0) => new Date(Date.now() + 8 * 3600000 + offset * DAY).toISOString().slice(0, 10)
const MENU = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']
const EXTRA = ['cola-chicken-wings', 'di-san-xian', 'tomato-tofu-soup']

console.error = () => {}

function createCloud(extra = {}) {
  return new FakeCloud({
    users: [
      { _id: 'host', nickname: '小林', status: 'active' },
      { _id: 'partner', nickname: '阿俊', status: 'active' },
      { _id: 'other', nickname: '别家', status: 'active' },
      { _id: 'banned', nickname: '停用', status: 'disabled' },
    ],
    households: [{ _id: 'home', name: '小林的家', status: 'active' }, { _id: 'other-home', name: '别人家', status: 'active' }],
    household_members: [
      { _id: 'host', householdId: 'home', status: 'active' },
      { _id: 'partner', householdId: 'home', status: 'active' },
      { _id: 'other', householdId: 'other-home', status: 'active' },
    ],
    family_activities: [],
    admins: [{ _id: 'host', enabled: true }],
    recipes: loadRecipes(),
    custom_recipes: [{ _id: 'custom_1', householdId: 'home', name: '妈妈的狮子头', time: 50, ingredients: [] }, { _id: 'custom_2', householdId: 'other-home', name: '别家私房菜', ingredients: [] }],
    ...extra,
  })
}

async function ok(promise) {
  const result = await promise
  assert.equal(result.success, true, result.message)
  return result.data
}

async function fails(promise, pattern) {
  const result = await promise
  assert.equal(result.success, false)
  assert.match(result.message, pattern)
}

async function share(cloud, overrides = {}) {
  const tonight = await ok(cloud.call('host', 'dinner', { action: 'getTonight' }))
  const table = await ok(cloud.call('host', 'dinner', { action: 'saveTonight', payload: { date: dateKey(), servings: 2, dishes: MENU, candidates: MENU.concat(EXTRA), status: 'open', shared: true, shareToken: tonight.shareToken, ...overrides } }))
  return { token: tonight.shareToken, table }
}

test('首次部署没有集合也能用：读取不报错，保存时自动建集合', async () => {
  const cloud = createCloud()
  const tonight = await ok(cloud.call('host', 'dinner', { action: 'getTonight' }))
  assert.equal(tonight.table, null)
  assert.deepEqual(tonight.recent, [])
  assert.match(tonight.shareToken, /^[0-9a-f]{32}$/)
  await share(cloud)
  assert.equal(cloud.rows('dinner_tables').length, 1)
})

test('没有账号的家人也能打开、点菜，做饭的人能看到是谁点的', async () => {
  const cloud = createCloud()
  const { token } = await share(cloud)
  const opened = await ok(cloud.call('mom', 'dinner', { action: 'openTable', token }))
  assert.equal(opened.hostName, '小林')
  assert.equal(opened.isMember, false)
  assert.equal(opened.expired, false)
  assert.deepEqual(opened.recipes.map((recipe) => recipe.id), MENU.concat(EXTRA))
  await ok(cloud.call('mom', 'dinner', { action: 'vote', payload: { token, recipeIds: ['di-san-xian', 'braised-pork'], nickname: '妈妈' } }))
  await ok(cloud.call('partner', 'dinner', { action: 'vote', payload: { token, recipeIds: ['di-san-xian'], nickname: '阿俊' } }))
  const { table } = await ok(cloud.call('host', 'dinner', { action: 'getTonight' }))
  assert.equal(table.votes.voterCount, 2)
  assert.deepEqual(table.votes.byDish['di-san-xian'], ['妈妈', '阿俊'])
  assert.deepEqual(table.votes.byDish['braised-pork'], ['妈妈'])
})

test('重复提交只算一次，清空选择等于撤回', async () => {
  const cloud = createCloud()
  const { token } = await share(cloud)
  const vote = (recipeIds) => ok(cloud.call('mom', 'dinner', { action: 'vote', payload: { token, recipeIds, nickname: '妈妈' } }))
  await vote(['braised-pork'])
  const changed = await vote(['tomato-egg'])
  assert.deepEqual(changed.votes.byDish, { 'tomato-egg': ['我'] })
  assert.deepEqual(changed.mine.recipeIds, ['tomato-egg'])
  assert.equal((await vote([])).votes.voterCount, 0)
})

test('只能投这桌上的菜，返回内容不带任何人的 openid', async () => {
  const cloud = createCloud()
  const { token } = await share(cloud)
  const result = await ok(cloud.call('mom-openid', 'dinner', { action: 'vote', payload: { token, recipeIds: ['beer-duck', 'braised-pork'], nickname: '妈妈' } }))
  assert.deepEqual(Object.keys(result.votes.byDish), ['braised-pork'])
  const seenByOther = await ok(cloud.call('other', 'dinner', { action: 'openTable', token }))
  const text = JSON.stringify(seenByOther)
  assert.ok(!text.includes('mom-openid') && !text.includes('"host"'))
})

test('乱猜链接、过期、已定菜、停用账号都会被拒绝', async () => {
  const cloud = createCloud()
  const { token } = await share(cloud)
  await fails(cloud.call('mom', 'dinner', { action: 'openTable', token: 'abc' }), /不完整/)
  await fails(cloud.call('mom', 'dinner', { action: 'openTable', token: '0'.repeat(32) }), /还没准备好/)
  await fails(cloud.call('mom', 'dinner', { action: 'openTable', token: { $ne: '' } }), /不完整/)
  await fails(cloud.call('banned', 'dinner', { action: 'vote', payload: { token, recipeIds: MENU } }), /停用/)
  await ok(cloud.call('host', 'dinner', { action: 'saveTonight', payload: { date: dateKey(), servings: 2, dishes: MENU, status: 'decided' } }))
  await fails(cloud.call('mom', 'dinner', { action: 'vote', payload: { token, recipeIds: MENU } }), /已经定好/)
  assert.equal((await ok(cloud.call('mom', 'dinner', { action: 'openTable', token }))).status, 'decided')
  cloud.collections.get('dinner_tables').get(`home_${dateKey()}`).date = dateKey(-1)
  assert.equal((await ok(cloud.call('mom', 'dinner', { action: 'openTable', token }))).expired, true)
  await fails(cloud.call('mom', 'dinner', { action: 'vote', payload: { token, recipeIds: MENU } }), /吃过/)
})

test('两位家人各自分享，两个链接都有效', async () => {
  const cloud = createCloud()
  const first = await ok(cloud.call('host', 'dinner', { action: 'getTonight' }))
  const second = await ok(cloud.call('partner', 'dinner', { action: 'getTonight' }))
  assert.notEqual(first.shareToken, second.shareToken)
  const payload = { date: dateKey(), servings: 2, dishes: MENU, candidates: MENU, status: 'open', shared: true }
  await ok(cloud.call('host', 'dinner', { action: 'saveTonight', payload: { ...payload, shareToken: first.shareToken } }))
  await ok(cloud.call('partner', 'dinner', { action: 'saveTonight', payload: { ...payload, shareToken: second.shareToken } }))
  for (const token of [first.shareToken, second.shareToken]) await ok(cloud.call('mom', 'dinner', { action: 'openTable', token }))
  assert.equal(cloud.rows('dinner_tables').length, 1)
})

test('不能把别人家的私房菜放进自己的菜单，日期不对不能保存', async () => {
  const cloud = createCloud()
  const save = (payload) => cloud.call('host', 'dinner', { action: 'saveTonight', payload: { date: dateKey(), servings: 2, status: 'open', ...payload } })
  const table = await ok(save({ dishes: ['custom_1', 'custom_2', 'braised-pork'] }))
  assert.deepEqual(table.dishes, ['custom_1', 'braised-pork'])
  await fails(save({ dishes: ['custom_2'] }), /还没有选菜/)
  await fails(save({ dishes: MENU, date: dateKey(-1) }), /新的一天/)
  await fails(save({ dishes: MENU, householdId: 'other-home' }), /家庭厨房已切换/)
  await fails(cloud.call('stranger', 'dinner', { action: 'saveTonight', payload: { date: dateKey(), dishes: MENU } }), /登录/)
})

test('定菜后写入一条家庭动态，重新定不会重复', async () => {
  const cloud = createCloud()
  const decide = (dishes) => ok(cloud.call('host', 'dinner', { action: 'saveTonight', payload: { date: dateKey(), servings: 2, dishes, status: 'decided' } }))
  await decide(MENU)
  await decide(['beer-duck'])
  const rows = cloud.rows('family_activities')
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].recipeNames, ['啤酒鸭'])
})

test('以前的菜单只返回最近两个月定下来的，不含今天', async () => {
  const table = (offset, status) => ({ _id: `home_${dateKey(offset)}`, householdId: 'home', date: dateKey(offset), dishes: [`dish${offset}`], rejected: ['swapped'], status })
  const cloud = createCloud({ dinner_tables: [table(0, 'decided'), table(-1, 'decided'), table(-2, 'open'), table(-70, 'decided')], dinner_votes: [] })
  const { recent } = await ok(cloud.call('host', 'dinner', { action: 'getTonight' }))
  assert.deepEqual(recent, [{ date: dateKey(-1), dishes: ['dish-1'], rejected: ['swapped'], decided: true }])
})

test('换掉过什么、后几天配了什么，只有自己家能看到', async () => {
  const cloud = createCloud()
  const { token, table } = await share(cloud, { status: 'decided', rejected: ['cola-chicken-wings'], upcoming: [{ date: dateKey(1), dishes: MENU }, { date: dateKey(9), dishes: MENU }, { date: dateKey(), dishes: MENU }] })
  assert.deepEqual(table.rejected, ['cola-chicken-wings'])
  assert.deepEqual(cloud.rows('dinner_tables')[0].upcoming, [{ date: dateKey(1), dishes: MENU }])
  const seen = await ok(cloud.call('mom', 'dinner', { action: 'openTable', token }))
  assert.ok(!('rejected' in seen) && !('upcoming' in seen) && !('prepared' in seen))
})

test('统计：回头家庭、每周几晚、提醒后有没有回来、每次分享带来的人、客人自己开桌', async () => {
  const table = (householdId, offset, shared, hostOpenId) => ({ _id: `${householdId}_${dateKey(offset)}`, householdId, date: dateKey(offset), dishes: MENU, status: 'decided', shared, hostOpenId })
  const vote = (id, openId, offset, isMember) => ({ _id: id, openId, date: dateKey(offset), tableId: `home_${dateKey(offset)}`, isMember, recipeIds: MENU })
  const cloud = createCloud({
    dinner_tables: [table('home', -8, true, 'host'), table('home', -1, true, 'host'), table('b', -9, false, 'b'), table('mom-home', 0, false, 'mom')],
    dinner_votes: [vote('1', 'mom', -1, false), vote('2', 'dad', -1, false), vote('3', 'partner', -1, true)],
  })
  cloud.collections.get('dinner_tables').set('edited', { ...table('c', 0, false, 'c'), _id: 'edited', status: 'open' })
  cloud.collections.get('dinner_tables').set('home2', { ...table('home', -2, false, 'host') })
  cloud.collections.get('dinner_tables').set('home3', { ...table('home', -3, false, 'host') })
  const reminder = (openId, householdId, offset) => ({ _id: `${openId}${offset}`, type: 'dinner', openId, householdId, date: dateKey(offset) })
  cloud.collections.set('reminder_sends', new Map([reminder('host', 'home', -1), reminder('host', 'home', -4), { _id: 'expiry', householdId: 'home', date: dateKey(-1) }].map((item) => [item._id, item])))
  await fails(cloud.call('partner', 'dinner', { action: 'stats' }), /管理员/)
  const result = await ok(cloud.call('host', 'dinner', { action: 'stats' }))
  assert.equal(result.weeks[0].activeHouseholds, 2)
  assert.equal(result.weeks[0].previousWeekHouseholds, 2)
  assert.equal(result.weeks[0].returningHouseholds, 1)
  assert.equal(result.weeks[0].guestsPerShare, 2)
  assert.equal(result.weeks[0].nightsPerHousehold, 2)
  assert.equal(result.weeks[0].householdsWith3Nights, 1)
  assert.equal(result.weeks[0].remindersSent, 2)
  assert.equal(result.weeks[0].remindersFollowed, 1)
  assert.equal(result.totalGuests, 2)
  assert.equal(result.guestsWhoMadeOwnTable, 1)
})
