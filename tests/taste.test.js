const test = require('node:test')
const assert = require('node:assert/strict')
const { loadRecipes, seededRandom } = require('./helpers')
const { planMenu, planUpcoming, swapDish } = require('../utils/dinner-planner')

const recipes = loadRecipes()
const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
const day = (offset) => new Date(Date.UTC(2026, 2, 1 + offset)).toISOString().slice(0, 10)
const has = (id, names) => byId.get(id).ingredients.some((item) => names.includes(item[1]))

// A household that never tells the app what it dislikes and simply swaps those dishes away.
function live(days, seed, dislikes, learning) {
  const random = seededRandom(seed)
  const recent = []
  const swaps = []
  const eaten = []
  for (let offset = 0; offset < days; offset += 1) {
    const options = { recipes, servings: 2, today: day(offset), random, recent: learning ? recent : recent.map(({ date, dishes }) => ({ date, dishes })) }
    let dishes = planMenu(options)
    const seen = dishes.slice()
    const rejected = []
    for (let bad = dishes.find(dislikes); bad && rejected.length < 30; bad = dishes.find(dislikes)) {
      const next = swapDish({ ...options, dishes, seen, id: bad })
      if (!next) break
      const replaced = bad
      rejected.push(replaced)
      seen.push(next.id)
      dishes = dishes.map((id) => (id === replaced ? next.id : id))
    }
    swaps.push(rejected.length)
    eaten.push(...dishes)
    recent.push({ date: day(offset), dishes, rejected, decided: true })
  }
  return { swaps, eaten }
}

test('只是换菜，几周后不爱吃的就很少再出现，花样也没有变少', () => {
  const dislikes = (id) => has(id, ['香菇', '木耳', '莲藕'])
  const total = { off: 0, on: 0, varietyOff: 0, varietyOn: 0 }
  for (let seed = 1; seed <= 20; seed += 1) {
    const off = live(42, seed, dislikes, false)
    const on = live(42, seed, dislikes, true)
    total.off += off.swaps.slice(28).reduce((sum, count) => sum + count, 0)
    total.on += on.swaps.slice(28).reduce((sum, count) => sum + count, 0)
    total.varietyOff += new Set(off.eaten.slice(-42)).size
    total.varietyOn += new Set(on.eaten.slice(-42)).size
  }
  assert.ok(total.on < total.off * 0.35, `第 5-6 周换菜 ${total.on} 次，不学习时 ${total.off} 次`)
  assert.ok(total.varietyOn > total.varietyOff * 0.9, `花样 ${total.varietyOn}，不学习时 ${total.varietyOff}`)
})

test('只换过一次不会把菜打入冷宫，偶尔还会出现', () => {
  const target = 'tomato-egg-soup'
  const recent = [{ date: day(0), dishes: [], rejected: [target], decided: true }]
  const count = (history) => {
    const random = seededRandom(3)
    let hits = 0
    for (let round = 0; round < 3000; round += 1) if (planMenu({ recipes, servings: 2, today: day(20), recent: history, random }).includes(target)) hits += 1
    return hits
  }
  const before = count([])
  const after = count(recent)
  assert.ok(after < before * 0.6 && after > before * 0.1, `${before} → ${after}`)
})

test('只看过、没定下来的菜不算喜欢；换掉的菜第二天不会再来', () => {
  const target = 'tomato-egg-soup'
  const rate = (record) => {
    const random = seededRandom(5)
    let hits = 0
    for (let round = 0; round < 3000; round += 1) if (planMenu({ recipes, servings: 2, today: day(30), recent: [{ date: day(1), dishes: [target], ...record }], random }).includes(target)) hits += 1
    return hits
  }
  assert.ok(rate({ decided: true }) > rate({ decided: false }) * 1.2)
  const random = seededRandom(8)
  for (let round = 0; round < 300; round += 1) {
    assert.ok(!planMenu({ recipes, servings: 2, today: day(1), recent: [{ date: day(0), dishes: [], rejected: [target] }], random }).includes(target))
  }
})

test('提前配好的三天互不重复，也不和今晚重复', () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const random = seededRandom(seed)
    const tonight = planMenu({ recipes, servings: 4, today: day(0), recent: [], random })
    const upcoming = planUpcoming({ recipes, servings: 4, today: day(0), recent: [{ date: day(0), dishes: tonight, decided: true }], random })
    assert.deepEqual(upcoming.map((item) => item.date), [day(1), day(2), day(3)])
    const evenings = [tonight].concat(upcoming.map((item) => item.dishes))
    evenings.forEach((dishes, index) => {
      assert.equal(dishes.length, 4)
      evenings.slice(Math.max(0, index - 2), index).forEach((earlier) => assert.ok(!dishes.some((id) => earlier.includes(id))))
    })
  }
})
