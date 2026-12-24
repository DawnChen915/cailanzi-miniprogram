const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, loadRecipes, seededRandom } = require('./helpers')
const { createProductionCloud } = require('./fake-cloud')
const { classifyRecipe, isPantryBasic, planMenu } = require('../utils/dinner-planner')
const { recipeCoverKey } = require('../utils/recipe-covers')

const CATEGORIES = ['vegetable', 'fruit', 'meat', 'dairy', 'staple', 'seasoning', 'herb', 'aquatic', 'other']
const UNITS = ['克', '千克', '斤', '毫升', '升', '个', '根', '颗', '盒', '瓶']
const recipes = loadRecipes()
const light = recipes.filter((recipe) => (recipe.dietaryTags || []).includes('light'))
const added = recipes.filter((recipe) => recipe.sortOrder > 50 && !light.includes(recipe))

test('每道菜的数据完整，没有重复', () => {
  assert.equal(new Set(recipes.map((recipe) => recipe._id)).size, recipes.length)
  assert.equal(new Set(recipes.map((recipe) => recipe.name)).size, recipes.length)
  assert.equal(new Set(recipes.map((recipe) => recipe.sortOrder)).size, recipes.length)
  recipes.forEach((recipe) => {
    assert.match(recipe._id, /^[a-z0-9][a-z0-9-]+$/)
    assert.ok(recipe.published === true && recipe.time >= 5 && recipe.time <= 120 && recipe.base >= 1 && recipe.base <= 4, recipe.name)
    assert.ok(recipe.steps.length >= 3 && recipe.steps.every((step) => step && step.length <= 100), `${recipe.name} 的步骤不合适`)
    recipe.ingredients.forEach(([id, name, category, quantity, unit]) => {
      assert.ok(id && name && CATEGORIES.includes(category) && UNITS.includes(unit) && quantity > 0, `${recipe.name} 的 ${name} 有问题`)
    })
    assert.equal(new Set(recipe.ingredients.map((item) => item[0])).size, recipe.ingredients.length, `${recipe.name} 有重复食材`)
  })
})

// Two units for one ingredient would split it into two rows on the shopping list.
test('同一种食材只用一种单位和分类', () => {
  const seen = {}
  // Light recipes keep the weights their nutrition was worked out from; the list merges sauces regardless of unit.
  recipes.filter((recipe) => !light.includes(recipe)).forEach((recipe) => recipe.ingredients.forEach(([id, name, category, , unit]) => {
    seen[id] = seen[id] || { category, unit }
    assert.deepEqual({ category, unit }, seen[id], `${recipe.name} 的 ${name} 和别的菜不一致`)
  }))
})

test('新菜的主料都写进了步骤，步骤里不会用到没列出的主料', () => {
  const names = new Set(recipes.flatMap((recipe) => recipe.ingredients.filter((item) => !isPantryBasic(item[1], item[2])).map((item) => item[1])))
  // The part of an ingredient name that a cook would say, e.g. “鸡块” for “鸡腿肉”.
  const spoken = { 鸡腿肉: /鸡/, 猪肉末: /猪肉末|肉馅/, 松子仁: /松子仁/ }
  added.forEach((recipe) => {
    const text = recipe.steps.join('')
    const own = recipe.ingredients.map((item) => item[1])
    own.filter((name) => !['小葱', '大葱', '食用油'].includes(name)).forEach((name) => assert.ok(spoken[name] ? spoken[name].test(text) : text.includes(name) || (/蒜|姜|糖|椒|醋|粉/.test(name) && text.includes(name.slice(-1))), `${recipe.name} 的步骤没有提到${name}`))
    names.forEach((name) => {
      if (text.includes(name)) assert.ok(own.some((item) => item.includes(name) || name.includes(item)), `${recipe.name} 的步骤用到了没列出的${name}`)
    })
  })
})

test('豆角、黄豆芽和蛤蜊的步骤带有安全提醒', () => {
  const warning = { 豆角: /没熟会中毒/, 荷兰豆: /炒熟透/, 黄豆芽: /一定要煮熟/, 蛤蜊: /不开口的不要吃/ }
  added.forEach((recipe) => recipe.ingredients.forEach((item) => {
    if (warning[item[1]]) assert.match(recipe.steps.join(''), warning[item[1]], recipe.name)
  }))
})

test('新增的都是汤和素菜，素菜里没有肉和水产', () => {
  const kinds = added.map(classifyRecipe)
  assert.equal(kinds.filter((kind) => kind === 'soup').length, 25)
  assert.equal(kinds.filter((kind) => kind === 'veg').length, 25)
})

test('名字里带“汤”不一定是汤', () => {
  const kind = (name, category) => classifyRecipe({ name, ingredients: [['x', 'x', category, 1, '克']] })
  assert.equal(kind('上汤娃娃菜', 'vegetable'), 'veg')
  assert.equal(kind('酸汤肥牛', 'meat'), 'meat')
  assert.equal(kind('排骨汤（少盐）', 'meat'), 'soup')
  assert.equal(kind('鸡蛋羹', 'dairy'), 'veg')
  assert.equal(kind('玉米蛋花羹', 'dairy'), 'soup')
})

test('连续三周每天配菜，汤和素菜很少在一周内重复', () => {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  ;[2, 4, 6].forEach((servings) => ['soup', 'veg'].forEach((kind) => {
    let total = 0
    let repeated = 0
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = seededRandom(seed)
      const recent = []
      for (let day = 1; day <= 21; day += 1) {
        const today = `2026-03-${String(day).padStart(2, '0')}`
        const dishes = planMenu({ recipes, servings, today, recent, random })
        const picked = dishes.filter((id) => classifyRecipe(byId.get(id)) === kind)
        assert.ok(!picked.some((id) => recent.slice(-2).some((record) => record.dishes.includes(id))), '前两天刚吃过')
        total += picked.length
        repeated += picked.filter((id) => recent.slice(-6).some((record) => record.dishes.includes(id))).length
        recent.push({ date: today, dishes })
      }
    }
    assert.ok(repeated / total < 0.08, `${servings} 人的${kind}一周内重复 ${Math.round(repeated / total * 100)}%`)
  }))
})

test('热量估算不会把油麦菜当成食用油', async () => {
  const cloud = createProductionCloud()
  await cloud.call('cook', 'auth', { action: 'login' })
  const { success, data, message } = await cloud.call('cook', 'kitchen', { action: 'bootstrap' })
  assert.ok(success, message)
  assert.equal(data.recipes.length, recipes.length)
  data.recipes.forEach((recipe) => assert.ok(recipe.calories >= 30 && recipe.calories <= 1000, `${recipe.name} ${recipe.calories} 千卡`))
  assert.ok(data.recipes.find((recipe) => recipe.id === 'sesame-romaine').calories < 200)
})

test('admin 云函数里的菜谱和 database 里的完全一致', () => {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
  assert.equal(read('cloudfunctions/admin/recipes.jsonl'), read('database/recipes.import.json'), '改过菜谱后，请把 database/recipes.import.json 复制到 cloudfunctions/admin/recipes.jsonl')
})

test('补齐菜谱只新增缺少的，不动已有菜谱和封面', async () => {
  const existing = recipes.filter((recipe) => recipe.sortOrder <= 50).map(({ id, ...recipe }) => ({ ...recipe, imageFileId: `cloud://prod/recipe-covers/v2/${id}.webp`, coverVersion: 'v2' }))
  existing[0] = { ...existing[0], name: '管理员改过的名字', published: false }
  const cloud = createProductionCloud({ recipes: existing, admins: [{ _id: 'boss', enabled: true }] })
  const before = cloud.rows('recipes')

  assert.equal((await cloud.call('stranger', 'admin', { action: 'addMissingRecipes' })).success, false)
  assert.deepEqual(cloud.rows('recipes'), before)

  const { success, data, message } = await cloud.call('boss', 'admin', { action: 'addMissingRecipes' })
  assert.ok(success, message)
  assert.equal(data.added, recipes.length - 50)
  assert.equal(data.total, recipes.length)
  assert.deepEqual(cloud.rows('recipes').slice(0, 50), before)
  cloud.rows('recipes').slice(50).forEach((recipe) => {
    const { _id, imageFileId, coverKey, coverVersion, updatedAt, ...rest } = recipe
    const { id, _id: sameId, ...source } = recipes.find((item) => item.id === _id)
    assert.deepEqual(rest, source)
    assert.equal(coverKey, recipeCoverKey(source))
    assert.equal(imageFileId, `cloud://test/recipe-covers/v1/${coverKey}.jpg`)
  })

  const again = await cloud.call('boss', 'admin', { action: 'addMissingRecipes' })
  assert.equal(again.data.added, 0)
  assert.equal(cloud.rows('recipes').length, recipes.length)
})
