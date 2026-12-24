const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { loadRecipes } = require('./helpers')
const { Phone } = require('./phone')
const { isAvoided, reviewRecipe } = require('../utils/diet-rules')

const DAY = 86400000
const HOUR = 3600000
const EVENING = Date.parse('2026-12-23T10:00:00Z')
const recipes = loadRecipes()
const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
const byName = new Map(recipes.map((recipe) => [recipe.name, recipe]))
const TEMPLATE = { _id: 'dinner_reminder_template', templateId: 'dinner-template', fields: { thing1: '{menu}' } }
console.error = () => {}
console.warn = () => {}

const avoidedIn = (recipe, words) => reviewRecipe(recipe, words).avoided
const hits = (dishes, word) => dishes.filter((dish) => avoidedIn(byId.get(dish.id), [word]).length).map((dish) => dish.name)

async function openHome(cloud, openId) {
  const phone = new Phone(cloud, openId)
  const home = phone.open('home')
  await phone.settle()
  return { phone, home, dinner: phone.load('services/dinner-store.js').dinnerStore }
}

async function show({ phone, home }) {
  home.onShow()
  await phone.settle()
}

async function pull({ phone, home }) {
  home.onPullDownRefresh()
  await phone.settle()
}

async function openFamily(cloud) {
  const host = await openHome(cloud, 'host')
  const mate = await openHome(cloud, 'mate')
  const { token } = await host.phone.load('services/household-store.js').householdStore.createInvite()
  const family = mate.phone.open('family', { token })
  await mate.phone.settle()
  if (!family.data.invitePreview) family.setData({ invitePreview: { token } })
  await family.acceptInvite()
  mate.phone.stack = [mate.home]
  await mate.phone.settle()
  return { host, mate }
}

// Uses the real settings page, exactly as a person would.
async function avoid({ phone, home }, names) {
  const page = phone.open('preferences')
  await phone.settle()
  names.forEach((name) => {
    if (page.data.exclusions.some((item) => item.name === name)) phone.tap(page, 'toggleExclusion', { name })
    else {
      page.inputCustom({ detail: { value: name } })
      page.addCustom()
    }
  })
  await phone.tap(page, 'saveSettings')
  await phone.settle()
  phone.stack = [home]
  return page
}

test('忌口按实际含义匹配，不只看字面', () => {
  const yes = { 辣椒: ['香辣酱', '豆瓣酱', '小米辣', '干辣椒', '红辣椒'], 鸡蛋: ['皮蛋', '鸡蛋'], 猪肉: ['五花肉', '排骨', '瘦肉', '猪肉末', '里脊肉'], 牛肉: ['牛腩', '肥牛'], 鸡肉: ['鸡翅', '鸡腿肉'], 番茄: ['西红柿', '番茄酱'], 牛奶: ['黄油', '淡奶油'], 坚果: ['花生米', '松子仁'], 海鲜: ['虾皮', '蚝油', '带鱼'], 葱: ['小葱', '大葱'], 蒜: ['大蒜', '蒜苗'], 不吃辣: ['小米辣'], 海鲜过敏: ['蛤蜊'], 蘑菇: ['香菇', '杏鲍菇'] }
  const no = { 辣椒: ['青椒', '白胡椒粉'], 鸡肉: ['鸡蛋', '鸡腿菇', '鸡毛菜'], 鸡: ['鸡蛋'], 牛肉: ['牛奶', '牛肝菌', '牛油果'], 牛奶: ['奶白菜'], 猪肉: ['羊排骨', '牛里脊', '牛肉末'], 蟹: ['蟹味菇'], 海鲜: ['海鲜菇', '海带', '紫菜'], 虾: ['蚝油'], 土豆: ['豆角'] }
  Object.entries(yes).forEach(([word, names]) => names.forEach((name) => assert.ok(isAvoided(word, name), `${word} 应该避开 ${name}`)))
  Object.entries(no).forEach(([word, names]) => names.forEach((name) => assert.ok(!isAvoided(word, name), `${word} 不该避开 ${name}`)))
  assert.ok(isAvoided('海鲜', '某种水产', 'aquatic'))
  assert.ok(isAvoided('肉', '鸭胗', 'meat'))
  assert.ok(!isAvoided('', '鸡蛋') && !isAvoided('辣椒', ''))
})

test('常用忌口不会漏掉菜谱里的菜，步骤里也没有提到', () => {
  const words = { 花生: /花生/, 虾: /虾/, 蟹: /蟹/, 牛奶: /牛奶|奶油|黄油|芝士/, 鸡蛋: /蛋/, 香菜: /香菜/, 辣椒: /辣|豆瓣酱|剁椒/, 葱: /葱/, 姜: /姜/, 蒜: /蒜/, 猪肉: /猪肉|五花肉|瘦肉|排骨/, 牛肉: /牛肉|牛腩/, 鸡肉: /鸡(?!蛋)/, 海鲜: /虾|鱼(?!香)|蛤蜊|蚝油/ }
  Object.entries(words).forEach(([word, pattern]) => {
    recipes.filter((recipe) => { const { avoided, omitted } = reviewRecipe(recipe, [word]); return !avoided.length && !omitted.length }).forEach((recipe) => {
      const text = recipe.ingredients.map((item) => item[1]).concat(recipe.steps).join(' ')
      // “酸辣” names a flavour that comes from pepper and vinegar here.
      assert.doesNotMatch(text.replace(/酸辣/g, ''), pattern, `忌口${word}时仍会配到${recipe.name}`)
    })
  })
  ;['麻婆豆腐', '回锅肉', '手撕包菜', '小炒藕丁', '家常豆腐'].forEach((name) => assert.deepEqual(avoidedIn(byName.get(name), ['辣椒']), ['辣椒']))
})

test('家人在自己手机上设了忌口，做饭的人怎么换都不会再配到', async () => {
  for (let round = 0; round < 8; round += 1) {
    const cloud = createProductionCloud()
    const { host, mate } = await openFamily(cloud)
    await avoid(mate, ['鸡蛋', '辣椒'])
    await pull(host)
    for (let turn = 0; turn < 6; turn += 1) {
      assert.deepEqual(hits(host.home.data.dishes, '鸡蛋').concat(hits(host.home.data.dishes, '辣椒')), [])
      if (turn % 2) await host.phone.tap(host.home, 'replan')
      else await host.phone.tap(host.home, 'swapDish', { id: host.home.data.dishes[turn % 3].id })
    }
    host.home.onShareAppMessage()
    await host.phone.tap(host.home, 'decide')
    await host.phone.settle()
    const [table] = cloud.rows('dinner_tables')
    const planned = table.dishes.concat(table.candidates, table.upcoming.flatMap((item) => item.dishes)).map((id) => ({ id, name: byId.get(id).name }))
    assert.deepEqual(hits(planned, '鸡蛋').concat(hits(planned, '辣椒')), [])
  }
})

test('只告诉家人忌口什么，不说是谁；退出家庭后不再影响', async () => {
  const cloud = createProductionCloud()
  const { host, mate } = await openFamily(cloud)
  await avoid(mate, ['虾'])
  const result = await cloud.call('host', 'recommendations', { action: 'bootstrap' })
  assert.deepEqual(result.data.familyExcludedIngredients, ['虾'])
  assert.deepEqual(result.data.excludedIngredients, [])
  assert.ok(!JSON.stringify(result).includes('mate'))
  assert.deepEqual((await cloud.call('stranger', 'auth', { action: 'login' }) && await cloud.call('stranger', 'recommendations', { action: 'bootstrap' })).data.familyExcludedIngredients, [])

  await pull(host)
  const page = await avoid(host, ['香菜'])
  assert.equal(page.data.familyText, '虾')
  assert.equal(page.data.effectText, '会避开 4 道菜，还能配 108 道')
  assert.deepEqual(cloud.rows('recipe_preferences').find((item) => item._id === 'host').excludedIngredients, ['香菜'])

  await mate.phone.load('services/household-store.js').householdStore.leave()
  assert.deepEqual((await cloud.call('host', 'recommendations', { action: 'bootstrap' })).data.familyExcludedIngredients, [])
})

test('后来才加的忌口：没定的菜换掉，已经定好的只标出来', async () => {
  const cloud = createProductionCloud()
  const { host, mate } = await openFamily(cloud)
  host.dinner.update({ dishes: ['tomato-egg', 'braised-pork', 'seaweed-egg-soup'] })
  await avoid(mate, ['鸡蛋'])
  await pull(host)
  assert.deepEqual(hits(host.home.data.dishes, '鸡蛋'), [])
  assert.equal(host.home.data.dishes.length, 3)
  assert.ok(host.home.data.dishes.some((dish) => dish.id === 'braised-pork'))
  assert.deepEqual(host.dinner.state.rejected, [])

  await host.phone.tap(host.home, 'decide')
  await host.phone.settle()
  await avoid(mate, ['猪肉'])
  await pull(host)
  const pork = host.home.data.dishes.find((dish) => dish.id === 'braised-pork')
  assert.equal(pork.avoidText, '有人忌口：猪肉')
  assert.ok(host.home.data.dishes.filter((dish) => !avoidedIn(byId.get(dish.id), ['猪肉', '鸡蛋']).length).every((dish) => dish.avoidText === ''))
  await show(mate)
  assert.equal(mate.home.data.dishes.find((dish) => dish.id === 'braised-pork').avoidText, '有人忌口：猪肉')
})

test('明天的菜已经配好之后才加忌口，提醒里和点开后也都避开', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: EVENING })
  for (const who of ['host', 'mate']) {
    t.mock.timers.setTime(EVENING)
    const cloud = createProductionCloud({ app_settings: [TEMPLATE] })
    const family = await openFamily(cloud)
    await pull(family.host)
    await family.host.phone.tap(family.host.home, 'decide')
    await family.host.phone.settle()
    // Puts egg dishes into the prepared evenings so the test does not depend on luck.
    const table = cloud.collections.get('dinner_tables').values().next().value
    table.upcoming.forEach((item, index) => { item.dishes = [['tomato-egg', 'braised-pork', 'seaweed-egg-soup'], ['pepper-egg', 'cola-chicken-wings', 'spinach-egg-soup'], ['spinach-egg', 'beer-duck', 'corn-egg-soup']][index].filter((id) => byId.has(id)) })
    const before = table.dishes.slice()
    await avoid(family[who], ['鸡蛋'])
    const [saved] = cloud.rows('dinner_tables')
    assert.deepEqual(saved.dishes, before)
    assert.equal(saved.status, 'decided')
    assert.equal(saved.upcoming.length, 3)
    saved.upcoming.forEach((item) => assert.deepEqual(hits(item.dishes.map((id) => ({ id, name: id })), '鸡蛋'), []))
    assert.ok(saved.upcoming[0].dishes.includes('braised-pork'))

    t.mock.timers.setTime(EVENING + DAY - 2 * HOUR)
    const run = await cloud.runReminders()
    assert.equal(run.data.dinner.sent, 1)
    for (const person of [family.host, family.mate]) {
      await show(person)
      assert.equal(person.home.data.dishes.map((dish) => dish.name).join(), cloud.rows('reminder_sends')[0].names.join())
    }
  }
})

test('隔夜没打开的手机不会用旧菜单盖掉家人今天的改动', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: EVENING })
  const cloud = createProductionCloud()
  const { host, mate } = await openFamily(cloud)
  await pull(host)
  await host.phone.tap(host.home, 'decide')
  await host.phone.settle()
  await show(mate)
  t.mock.timers.setTime(EVENING + DAY)
  await show(host)
  await host.phone.tap(host.home, 'swapDish', { id: host.home.data.dishes[0].id })
  await avoid(host, ['鸡蛋'])
  await host.phone.tap(host.home, 'decide')
  await host.phone.settle()
  const decided = cloud.rows('dinner_tables').find((table) => table.date === '2026-12-24')
  await show(mate)
  assert.deepEqual(cloud.rows('dinner_tables').find((table) => table.date === '2026-12-24').dishes, decided.dishes)
  assert.deepEqual(mate.home.data.dishes.map((dish) => dish.id), decided.dishes)
})

test('写了菜谱里没有的食材会告诉用户', async () => {
  const cloud = createProductionCloud()
  const host = await openHome(cloud, 'host')
  await avoid(host, ['榴莲'])
  assert.ok(host.phone.toasts.includes('现有菜谱里没有用到“榴莲”'))
})

test('葱姜蒜香菜是配料时照样配，是主角或写了过敏就整道避开', () => {
  const review = (name, words) => reviewRecipe(byName.get(name), words)
  assert.deepEqual(review('西红柿炒鸡蛋', ['葱']), { avoided: [], omitted: ['葱'], omittedIds: byName.get('西红柿炒鸡蛋').ingredients.filter((item) => item[1] === '小葱').map((item) => item[0]) })
  assert.deepEqual(review('萝卜羊肉汤', ['葱', '姜', '香菜']).omitted.sort(), ['葱', '姜', '香菜'].sort())
  ;[['蒜蓉虾', '蒜'], ['蒜蓉西兰花', '蒜'], ['回锅肉', '蒜'], ['葱煎豆腐', '葱'], ['葱油拌面', '葱'], ['洋葱牛肉', '葱'], ['宫保鸡丁', '葱'], ['西红柿炒鸡蛋', '葱过敏'], ['地三鲜', '蒜过敏']].forEach(([name, word]) => assert.deepEqual(review(name, [word]).avoided, [word], `${name} 应该因${word}避开`))
  // The point of the rule: a family with one picky eater keeps nearly the whole catalog.
  const left = (words) => recipes.filter((recipe) => !review(recipe.name, words).avoided.length).length
  assert.ok(left(['葱']) >= 90 && left(['葱', '姜', '蒜', '香菜']) >= 85, `${left(['葱'])} ${left(['葱', '姜', '蒜', '香菜'])}`)
})

test('不放的配料：首页和做法里提示，买菜清单里没有；后来才加也会从清单去掉', async () => {
  const cloud = createProductionCloud()
  const { host, mate } = await openFamily(cloud)
  host.dinner.update({ dishes: ['tomato-egg', 'radish-lamb-soup'] })
  await avoid(mate, ['葱'])
  await pull(host)
  assert.deepEqual(host.home.data.dishes.map((dish) => dish.id), ['tomato-egg', 'radish-lamb-soup'])
  assert.deepEqual(host.home.data.dishes.map((dish) => dish.avoidText), ['别放葱（有人不吃）', '别放葱（有人不吃）'])
  host.phone.tap(host.home, 'openDetail', { id: 'tomato-egg' })
  assert.equal(host.home.data.detail.omitNotice, '有人不吃葱，做的时候别放。')
  assert.deepEqual(host.home.data.detail.ingredientsView.filter((item) => item.omitted).map((item) => item.name), ['小葱'])

  await host.phone.tap(host.home, 'decide')
  await host.phone.settle()
  const { store } = host.phone.load('services/kitchen-store.js')
  const shopping = () => store.state.shopping.map((item) => item.name)
  assert.ok(!shopping().some((name) => name.includes('葱')))
  assert.ok(shopping().includes('香菜') && shopping().includes('西红柿'))

  // Something bought in the meantime must not come back when the list is trimmed.
  host.phone.tap(host.home, 'closeDetail')
  store.state.shopping = store.state.shopping.filter((item) => item.name !== '西红柿')
  await avoid(mate, ['香菜'])
  await pull(host)
  assert.ok(!shopping().includes('香菜') && !shopping().includes('西红柿') && shopping().includes('羊肉'))
  assert.equal(host.home.data.decided, true)

  const page = host.phone.open('preferences')
  await host.phone.settle()
  assert.match(page.data.garnishText, /提示别放葱、?香?菜?.*请再添加“葱过敏”/)
  const recipePage = host.phone.open('recipes')
  await host.phone.settle()
  recipePage.openRecipe({ detail: { id: 'tomato-egg' } })
  assert.equal(recipePage.data.activeRecipe.omitNotice, '有人不吃葱，做的时候别放。')
})
