const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { loadRecipes, seededRandom } = require('./helpers')
const { Phone } = require('./phone')
const planner = require('../utils/dinner-planner')

console.error = () => {}
console.warn = () => {}

const recipes = loadRecipes()
const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
const light = recipes.filter((recipe) => (recipe.dietaryTags || []).includes('light'))
const meals = light.filter((recipe) => recipe.dishKind === 'meal')
const kindOf = (id) => planner.classifyRecipe(byId.get(id))
const RICE = 'light-lemon-chicken-brown-rice'
const SOBA = 'light-shrimp-egg-soba'
const TABLE = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']

async function openPhone(cloud, openId = 'host') {
  const phone = new Phone(cloud, openId)
  const home = phone.open('home')
  await phone.settle()
  return { phone, home, dinner: phone.load('services/dinner-store.js').dinnerStore, kitchen: phone.load('services/kitchen-store.js').store }
}

test('12 道轻食：6 道完整一餐，营养能从食材重新算出来', () => {
  assert.equal(light.length, 12)
  assert.equal(meals.length, 6)
  assert.deepEqual(light.filter((recipe) => !meals.includes(recipe)).map((recipe) => kindOf(recipe.id)), ['meat', 'meat', 'meat', 'meat', 'veg', 'soup'])
  light.forEach((recipe) => Object.entries({ energyKcal: 0, proteinG: 1, carbohydrateG: 1, fatG: 1 }).forEach(([key, digits]) => {
    const total = recipe.nutritionSourceRefs.reduce((sum, ref) => sum + ref.per100g[key] * ref.edibleGrams / 100, 0) / recipe.base
    assert.ok(Math.abs(total - recipe.nutrition[key]) <= 0.51 / 10 ** digits, `${recipe.name} ${key} ${total}`)
  }))
})

test('云端给出核算过的营养；配方被改过就不再显示，也不拿粗估值冒充', async () => {
  const edits = { [RICE]: { ingredients: byId.get(RICE).ingredients.slice(1) }, 'light-steamed-fish': { steps: ['多放一勺油。'] } }
  const cloud = createProductionCloud({ recipes: recipes.map((recipe) => ({ ...recipe, ...edits[recipe.id] })) })
  await cloud.call('cook', 'auth', { action: 'login' })
  const { data } = await cloud.call('cook', 'kitchen', { action: 'bootstrap' })
  const soba = data.recipes.find((recipe) => recipe.id === SOBA)
  assert.deepEqual([soba.dishKind, soba.calories, soba.caloriesEstimated, soba.nutrition.proteinG], ['meal', 439, true, 34.4])
  assert.equal('nutritionSourceRefs' in soba, false)
  Object.keys(edits).forEach((id) => {
    const changed = data.recipes.find((recipe) => recipe.id === id)
    assert.deepEqual([changed.dishKind, changed.calories, changed.nutrition], [byId.get(id).dishKind, 0, null])
  })
  assert.equal(data.recipes.find((recipe) => recipe.id === 'tomato-egg').nutrition, undefined)
})

test('完整一餐不会自动配进菜单、明后天的菜单，也不会换出来；单道轻食可以', () => {
  const picked = new Set()
  for (let seed = 1; seed <= 150; seed += 1) {
    const options = { recipes, servings: seed % 8 + 1, today: '2026-12-24', random: seededRandom(seed) }
    const dishes = planner.planMenu(options)
    planner.planUpcoming(options).forEach((day) => dishes.push(...day.dishes))
    dishes.push(planner.swapDish({ ...options, dishes: TABLE, seen: TABLE, id: TABLE[seed % 3] }).id)
    dishes.forEach((id) => { assert.notEqual(kindOf(id), 'meal', byId.get(id).name); picked.add(id) })
  }
  assert.ok(light.some((recipe) => picked.has(recipe.id)))
  const other = planner.swapDish({ recipes, dishes: [RICE], seen: [RICE], id: RICE, today: '2026-12-24', random: seededRandom(1) })
  assert.equal(kindOf(other.id), 'meal')
})

test('完整一餐按人份算：几道一起时分着做，桌上已有荤菜和别的菜时只做一人份', () => {
  const amounts = (servings, ...ids) => {
    const menu = ids.map((id) => byId.get(id))
    const list = planner.shoppingItemsFor(menu, servings)
    ids.forEach((id) => planner.dishIngredients(byId.get(id), servings, menu).forEach((item) => assert.ok(item.name === '饮用水' || list.some((row) => row.name === item.name), item.name)))
    return (name) => (list.find((row) => row.name === name) || { quantity: 0 }).quantity
  }
  assert.equal(amounts(1, RICE)('鸡胸肉'), 140)
  assert.equal(amounts(3, RICE)('鸡胸肉'), 420)
  assert.deepEqual(['鸡胸肉', '虾仁'].map(amounts(3, RICE, SOBA)), [280, 120])
  assert.deepEqual(['鸡胸肉', '虾仁'].map(amounts(1, RICE, SOBA)), [140, 120])
  assert.deepEqual(['鸡胸肉', '冬瓜'].map(amounts(2, RICE, 'light-mushroom-wintermelon-soup')), [280, 440])
  assert.deepEqual(['鸡胸肉', '五花肉', '西红柿'].map(amounts(3, RICE, ...TABLE)), [140].concat(['五花肉', '西红柿'].map(amounts(3, ...TABLE))))
})

test('清单里没有饮用水，同一种调料不会因为单位不同列两行', () => {
  const list = planner.shoppingItemsFor(['light-chicken-whole-wheat-wrap', 'pepper-pork', 'light-mushroom-wintermelon-soup'].map((id) => byId.get(id)), 2)
  assert.ok(!list.some((item) => /水$/.test(item.name)))
  assert.equal(list.filter((item) => item.name === '生抽').length, 1)
  assert.equal(new Set(list.map((item) => item.id)).size, list.length)
})

test('菜谱页有“轻食”筛选，详情里有每人份营养；云端没有轻食时不显示筛选', async () => {
  const { phone } = await openPhone(createProductionCloud())
  const page = phone.open('recipes')
  await phone.settle()
  assert.deepEqual(page.data.recipeFilters.map((item) => item.label), ['全部', '荤菜', '素菜', '汤', '主食', '轻食', '收藏'])
  phone.tap(page, 'filterRecipes', { id: 'light' })
  assert.equal(page.data.recipes.length, 12)
  assert.equal(page.data.recipes.filter((recipe) => recipe.slotLabel === '完整一餐').length, 6)
  assert.equal(page.data.recipes.find((recipe) => recipe.id === RICE).calorieText, '约 486 千卡/人')
  page.openRecipe({ detail: { id: RICE } })
  assert.deepEqual(page.data.activeRecipe.nutritionView.items.map((item) => item.value), [486, 40.3, 56.4, 11.2])
  assert.deepEqual([page.data.activeRecipe.slotLabel, page.data.activeRecipe.servings], ['完整一餐', 1])
  assert.doesNotMatch(page.data.activeRecipe.nutritionView.note, /只算这一道菜/)
  page.openRecipe({ detail: { id: 'light-broccoli-chicken' } })
  assert.match(page.data.activeRecipe.nutritionView.note, /只算这一道菜/)
  page.openRecipe({ detail: { id: 'tomato-egg' } })
  assert.equal(page.data.activeRecipe.nutritionView, null)

  const older = await openPhone(createProductionCloud({ recipes: recipes.filter((recipe) => !light.includes(recipe)) }))
  const olderPage = older.phone.open('recipes')
  await older.phone.settle()
  assert.ok(!olderPage.data.recipeFilters.some((item) => item.id === 'light'))
})

test('把完整一餐加到已有的一桌：可以只吃它、都留着，或者当没点过', async () => {
  const { phone, home, dinner, kitchen } = await openPhone(createProductionCloud())
  dinner.update({ dishes: TABLE, servings: 3 })
  const page = phone.open('recipes')
  await phone.settle()
  const add = async (id, answer) => {
    const count = phone.modals.length
    const done = phone.tap(page, 'toggleRecipe', { id })
    await new Promise((resolve) => setImmediate(resolve))
    if (answer) phone.modals.at(-1).success(answer)
    await done
    return phone.modals.length - count
  }
  assert.equal(await add(RICE, { confirm: false }), 1)
  assert.ok(phone.modals.at(-1).confirmText.length <= 4 && phone.modals.at(-1).cancelText.length <= 4)
  assert.deepEqual(dinner.state.dishes, TABLE)

  await add(RICE, { confirm: false, cancel: true })
  assert.deepEqual(dinner.state.dishes, TABLE.concat(RICE))
  assert.deepEqual(home.data.dishes.map((dish) => dish.portionText), ['', '', '', '1 人份'])
  phone.tap(home, 'openDetail', { id: RICE })
  assert.equal(home.data.detail.amountTitle, '今晚 1 人的用量')
  assert.equal(home.data.detail.ingredientsView.find((item) => item.name === '鸡胸肉').amountText, '140克')
  phone.tap(home, 'openDetail', { id: 'braised-pork' })
  assert.equal(home.data.detail.amountTitle, '今晚 3 人的用量')
  assert.equal(await add(RICE), 0)

  await add(RICE, { confirm: true })
  assert.deepEqual(dinner.state.dishes, [RICE])
  assert.equal(phone.toasts.at(-1), '今晚只吃它')
  await phone.tap(home, 'adjustServings', { delta: 1 })
  assert.deepEqual([dinner.state.dishes, home.data.dishes[0].portionText], [[RICE], '4 人份'])

  assert.equal(await add(SOBA), 0)
  assert.deepEqual(home.data.dishes.map((dish) => dish.portionText), ['2 人份', '2 人份'])
  await phone.tap(home, 'decide')
  const bought = (name) => kitchen.state.shopping.find((item) => item.name === name).purchaseQuantity
  assert.deepEqual([bought('鸡胸肉'), bought('虾仁')], [280, 240])
  assert.ok(!kitchen.state.shopping.some((item) => item.name === '饮用水'))

  await phone.tap(home, 'reopen')
  await phone.tap(home, 'replan')
  assert.deepEqual(home.data.dishes.map((dish) => dish.slotLabel).sort(), ['汤', '素菜', '荤菜', '荤菜'])
})

test('家人想吃完整一餐时，“换上”同样会先问', async () => {
  const { phone, home, dinner } = await openPhone(createProductionCloud())
  const { householdStore } = phone.load('services/household-store.js')
  dinner.update({ dishes: TABLE })
  await householdStore.toggleWish(SOBA, true)
  await phone.settle()
  assert.deepEqual(home.data.wanted.map((dish) => dish.id), [SOBA])
  const done = phone.tap(home, 'takeWanted', { id: SOBA })
  phone.modals.at(-1).success({ confirm: true })
  await done
  assert.deepEqual(dinner.state.dishes, [SOBA])
})

test('发给家人选：完整一餐单独一组，备选也是完整一餐', async () => {
  const cloud = createProductionCloud()
  const { phone, home, dinner } = await openPhone(cloud)
  dinner.update({ dishes: [RICE] })
  const token = home.onShareAppMessage().path.split('id=')[1]
  await phone.settle()
  const mom = new Phone(cloud, 'mom')
  const page = mom.open('table', { id: token })
  await mom.settle()
  assert.deepEqual(page.data.groups.map((group) => [group.label, group.dishes.length]), [['完整一餐', 2]])
})

test('不吃海鲜时，轻食里也看不到虾和鱼', async () => {
  const { phone } = await openPhone(createProductionCloud())
  const { preferenceStore } = phone.load('services/preference-store.js')
  await preferenceStore.save({ ...preferenceStore.data, excludedIngredients: ['海鲜'] })
  await phone.settle()
  const page = phone.open('recipes')
  await phone.settle()
  phone.tap(page, 'filterRecipes', { id: 'light' })
  assert.equal(page.data.recipes.length, 8)
  assert.ok(!page.data.recipes.some((recipe) => /虾|鱼/.test(recipe.name)))
})

test('线上已有 100 道菜时，补菜谱再发布封面，112 道都有专属封面', async () => {
  const cloud = createProductionCloud({ recipes: recipes.filter((recipe) => !light.includes(recipe)), admins: [{ _id: 'boss', enabled: true }] })
  assert.match((await cloud.call('boss', 'admin', { action: 'seedRecipeCoversV2' })).message, /数据库缺少：light-/)
  assert.equal((await cloud.call('boss', 'admin', { action: 'addMissingRecipes' })).data.added, 12)
  const { success, data, message } = await cloud.call('boss', 'admin', { action: 'seedRecipeCoversV2' })
  assert.ok(success, message)
  assert.deepEqual([data.uploaded, data.recipesUpdated], [112, 112])
  cloud.rows('recipes').forEach((recipe) => assert.equal(recipe.imageFileId, `cloud://test/recipe-covers/v2/${recipe._id}.webp`))
})

test('有一张封面读不到就全部换回原来的；发布后也能整批换回去并删掉新图', async () => {
  const cloud = createProductionCloud({ admins: [{ _id: 'boss', enabled: true }] })
  const covers = () => cloud.rows('recipes').map((recipe) => recipe.imageFileId || '')
  const before = covers()
  const { getTempFileURL, deleteFile } = cloud.sdk
  const deleted = []
  cloud.sdk.deleteFile = async (request) => { const result = await deleteFile(request); deleted.push(...request.fileList); return result }
  // The unreadable picture is the last one, so it is only noticed when every batch gets checked.
  cloud.sdk.getTempFileURL = async (request) => {
    const { fileList } = await getTempFileURL(request)
    return { fileList: request.fileList.length < 50 ? fileList.map((item, index) => (index === fileList.length - 1 ? { ...item, status: 1, tempFileURL: '' } : item)) : fileList }
  }
  assert.match((await cloud.call('boss', 'admin', { action: 'seedRecipeCoversV2' })).message, /1 个文件不可访问/)
  assert.deepEqual(covers(), before)
  assert.equal(cloud.rows('recipe_cover_runs')[0].status, 'failed_rolled_back')
  assert.equal(new Set(deleted).size, 112)

  cloud.sdk.getTempFileURL = getTempFileURL
  deleted.length = 0
  const { success, data, message } = await cloud.call('boss', 'admin', { action: 'seedRecipeCoversV2' })
  assert.ok(success, message)
  assert.equal((await cloud.call('boss', 'admin', { action: 'rollbackRecipeCoversV2', runId: data.runId })).data.restored, 112)
  assert.deepEqual(covers(), before)
  assert.equal(new Set(deleted).size, 112)
})
