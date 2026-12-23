const test = require('node:test')
const assert = require('node:assert/strict')
const { loadRecipes, seededRandom } = require('./helpers')
const planner = require('../utils/dinner-planner')

const recipes = loadRecipes()
const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
const shape = (ids) => ids.map((id) => planner.classifyRecipe(byId.get(id)))
const dateAfter = (days) => new Date(Date.UTC(2026, 11, 1) + days * 86400000).toISOString().slice(0, 10)

test('菜谱分类：蛋羹不是汤，面饺粥是主食', () => {
  const slot = (name) => planner.classifyRecipe(recipes.find((recipe) => recipe.name === name))
  assert.equal(slot('鸡蛋羹'), 'veg')
  assert.equal(slot('紫菜蛋花汤'), 'soup')
  assert.equal(slot('玉米排骨汤'), 'soup')
  assert.equal(slot('牛肉面'), 'staple')
  assert.equal(slot('猪肉白菜饺子'), 'staple')
  assert.equal(slot('皮蛋瘦肉粥'), 'staple')
  assert.equal(slot('红烧肉'), 'meat')
  assert.equal(slot('清蒸鲈鱼'), 'meat')
  assert.equal(slot('地三鲜'), 'veg')
})

test('每种人数都能配满且不重复', () => {
  for (let servings = 1; servings <= 8; servings += 1) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const menu = planner.planMenu({ recipes, servings, today: dateAfter(0), random: seededRandom(seed) })
      assert.deepEqual(shape(menu), planner.slotsFor(servings))
      assert.equal(new Set(menu).size, menu.length)
    }
  }
})

test('连续 60 天，前两天吃过的菜不会再出现', () => {
  const random = seededRandom(7)
  const recent = []
  const used = new Set()
  for (let day = 0; day < 60; day += 1) {
    const today = dateAfter(day)
    const dishes = planner.planMenu({ recipes, servings: 2, today, recent, random })
    const blocked = new Set(recent.slice(-2).flatMap((record) => record.dishes))
    dishes.forEach((id) => { assert.ok(!blocked.has(id), `${today} 重复了 ${id}`); used.add(id) })
    recent.push({ date: today, dishes })
  }
  assert.ok(used.size >= 25, `60 天只用到 ${used.size} 道菜`)
})

test('忌口和减少推荐的菜不会被配上，也不会换出来', () => {
  const metaOf = (recipe) => ({ excluded: recipe.ingredients.some((item) => item[1] === '鸡蛋'), hidden: recipe.id === 'braised-pork' })
  for (let seed = 1; seed <= 100; seed += 1) {
    const options = { recipes, servings: 6, today: dateAfter(0), metaOf, random: seededRandom(seed) }
    const dishes = planner.planMenu(options)
    const swapped = planner.swapDish({ ...options, dishes, id: dishes[0], seen: dishes })
    dishes.concat(swapped.id, planner.buildCandidates({ ...options, dishes })).forEach((id) => {
      assert.ok(id !== 'braised-pork')
      assert.ok(!byId.get(id).ingredients.some((item) => item[1] === '鸡蛋'))
    })
  }
})

test('换一道：同类替换，把同类都看完后才会重来', () => {
  const vegetables = recipes.filter((recipe) => planner.classifyRecipe(recipe) === 'veg')
  let dishes = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']
  const seen = dishes.slice()
  const random = seededRandom(3)
  for (let index = 0; index < vegetables.length - 1; index += 1) {
    const result = planner.swapDish({ recipes, dishes, id: dishes[1], seen, today: dateAfter(0), random })
    assert.equal(result.exhausted, false)
    assert.equal(planner.classifyRecipe(byId.get(result.id)), 'veg')
    assert.ok(!seen.includes(result.id))
    seen.push(result.id)
    dishes = [dishes[0], result.id, dishes[2]]
  }
  assert.equal(planner.swapDish({ recipes, dishes, id: dishes[1], seen, today: dateAfter(0), random }).exhausted, true)
})

test('调整人数时保留已经选好的菜', () => {
  const keep = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']
  const more = planner.planMenu({ recipes, servings: 4, keep, today: dateAfter(0), random: seededRandom(5) })
  assert.equal(more.length, 4)
  keep.forEach((id) => assert.ok(more.includes(id)))
  const fewer = planner.planMenu({ recipes, servings: 1, keep, today: dateAfter(0), random: seededRandom(5) })
  assert.deepEqual(fewer, ['braised-pork', 'tomato-egg'])
})

test('备选菜：每道菜多给一个同类选择', () => {
  const dishes = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']
  const candidates = planner.buildCandidates({ recipes, dishes, today: dateAfter(0), random: seededRandom(9) })
  assert.deepEqual(candidates.slice(0, 3), dishes)
  assert.deepEqual(shape(candidates.slice(3)), ['meat', 'veg', 'soup'])
  assert.equal(new Set(candidates).size, 6)
})

test('按票数定菜：保持荤素结构，平票时保留原来的菜', () => {
  const dishes = ['braised-pork', 'tomato-egg', 'seaweed-egg-soup']
  const candidates = dishes.concat('cola-chicken-wings', 'di-san-xian', 'tomato-tofu-soup')
  assert.deepEqual(planner.menuFromVotes({ dishes, candidates, recipes, counts: {} }), dishes)
  assert.deepEqual(
    planner.menuFromVotes({ dishes, candidates, recipes, counts: { 'cola-chicken-wings': 2, 'braised-pork': 1, 'tomato-egg': 1, 'di-san-xian': 1 } }),
    ['cola-chicken-wings', 'tomato-egg', 'seaweed-egg-soup'],
  )
  assert.deepEqual(
    planner.menuFromVotes({ dishes: ['braised-pork', 'beer-duck'], candidates: ['braised-pork', 'beer-duck', 'cola-chicken-wings'], recipes, counts: { 'cola-chicken-wings': 1 } }),
    ['cola-chicken-wings', 'braised-pork'],
  )
})

test('清单用量：菜多时每道减量，按人数放大，个数取整', () => {
  const pick = (...ids) => ids.map((id) => byId.get(id))
  const alone = planner.shoppingItemsFor(pick('tomato-egg'), 2)
  assert.equal(alone.find((item) => item.name === '西红柿').quantity, 400)
  const three = planner.shoppingItemsFor(pick('tomato-egg', 'braised-pork', 'seaweed-egg-soup'), 2)
  const eggs = three.filter((item) => item.name === '鸡蛋')
  assert.equal(eggs.length, 1)
  assert.equal(eggs[0].quantity, 3)
  assert.deepEqual(eggs[0].sources, ['西红柿炒鸡蛋', '紫菜蛋花汤'])
  assert.equal(three.find((item) => item.name === '西红柿').quantity, 270)
  three.forEach((item) => assert.ok(Number.isInteger(item.quantity), `${item.name} ${item.quantity}`))
})

test('调料和葱姜蒜算家里常备', () => {
  assert.equal(planner.isPantryBasic('生抽', 'seasoning'), true)
  assert.equal(planner.isPantryBasic('小葱', 'vegetable'), true)
  assert.equal(planner.isPantryBasic('洋葱', 'vegetable'), false)
  assert.equal(planner.isPantryBasic('五花肉', 'meat'), false)
})
