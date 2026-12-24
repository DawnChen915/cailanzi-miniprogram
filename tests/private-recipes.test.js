const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const { createProductionCloud } = require('./fake-cloud')
const { ROOT } = require('./helpers')
const { Phone } = require('./phone')

console.error = () => {}
console.warn = () => {}

const OLD = { _id: 'custom_1', name: '妈妈的狮子头', time: 50, base: 2, theme: 'custom', imageFileId: '', ingredients: [['pork-mince', '猪肉末', 'meat', 500, '克']], steps: ['捏成丸子，小火炖熟。'] }

async function openPhone(cloud, storage) {
  const phone = new Phone(cloud, 'host', { storage })
  const home = phone.open('home')
  await phone.settle()
  return {
    phone,
    home,
    kitchen: phone.load('services/kitchen-store.js').store,
    dinner: phone.load('services/dinner-store.js').dinnerStore,
    preference: phone.load('services/preference-store.js').preferenceStore,
  }
}

async function createFamily() {
  const cloud = createProductionCloud({ custom_recipes: [] })
  const { phone, kitchen } = await openPhone(cloud)
  cloud.collections.get('custom_recipes').set(OLD._id, { ...OLD, householdId: kitchen.householdId })
  return { cloud, storage: phone.storage }
}

test('以前建过私房菜的家庭：新版看不到，收藏、菜单和手机缓存里留着的也不会出错', async () => {
  const { cloud, storage } = await createFamily()
  const { data } = await cloud.call('host', 'kitchen', { action: 'bootstrap' })
  assert.equal(data.recipes.filter((recipe) => recipe.custom).length, 1)
  // What 2.1.0 left behind: the private recipe in the cached catalog, tonight's menu, the favourites and a wish.
  storage.set('cailanzi-mini-recipes-v1', data.recipes)
  assert.ok((await cloud.call('host', 'household', { action: 'toggleWish', recipeId: OLD._id, enabled: true })).success)
  for (const status of ['open', 'decided']) {
    const menu = storage.get('cailanzi_dinner_v1')
    storage.set('cailanzi_dinner_v1', { ...menu, planned: true, status, dishes: [OLD._id, 'braised-pork'] })
    const { phone, home, kitchen, dinner, preference } = await openPhone(cloud, storage)
    await preference.toggleFavorite(OLD._id, true)
    await preference.toggleFavorite('beer-duck', true)
    const pages = ['recipes', 'shopping', 'preferences', 'family'].map((name) => phone.open(name))
    await phone.settle()
    assert.equal(kitchen.findRecipe(OLD._id), undefined)
    assert.equal(storage.get('cailanzi-mini-recipes-v1').some((recipe) => recipe.custom), false)
    assert.equal(pages[0].data.recipes.length, 112)
    assert.equal(pages[2].data.favoriteCount, 1)
    assert.ok(home.data.dishes.some((dish) => dish.id === 'braised-pork'))
    ;[home.data.dishes, home.data.wanted].forEach((dishes) => assert.ok(!dishes.some((dish) => dish.id === OLD._id)))
    dinner.swap('braised-pork')
    await phone.settle()
    assert.ok(home.data.dishes.length > 0)
  }
})

test('线上的 2.1.0 更新之前，私房菜照常能看、能建、能改、能删', async () => {
  const { cloud } = await createFamily()
  const call = async (action, body) => {
    const result = await cloud.call('host', 'kitchen', { action, ...body })
    assert.ok(result.success, result.message)
    return result.data
  }
  const names = async () => (await call('bootstrap')).recipes.filter((recipe) => recipe.custom).map((recipe) => recipe.name).sort()
  const saved = await call('saveCustomRecipe', { payload: { ...OLD, id: '', name: '外婆的汤圆' } })
  assert.deepEqual(await names(), ['外婆的汤圆', OLD.name].sort())
  await call('saveCustomRecipe', { payload: { ...OLD, id: saved.id, name: '外婆的元宵' } })
  await call('deleteCustomRecipe', { id: OLD._id })
  assert.deepEqual(await names(), ['外婆的元宵'])
})

test('页面和组件里不再有私房菜的入口和文字', () => {
  const read = (folder) => fs.readdirSync(path.join(ROOT, folder), { recursive: true })
    .filter((name) => /\.(js|wxml|wxss)$/.test(name))
    .map((name) => [`${folder}/${name}`, fs.readFileSync(path.join(ROOT, folder, name), 'utf8')])
  const found = ['pages', 'components', 'services', 'utils'].flatMap(read).filter(([, text]) => /私房菜|家庭自建|[a-z]CustomRecipe/.test(text)).map(([name]) => name)
  assert.deepEqual(found, [])
})
