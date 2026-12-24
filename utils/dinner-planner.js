// Pure dinner-planning rules: no wx APIs and no storage, so everything here can be unit-tested in Node.

const SLOT_LABELS = { meat: '荤菜', veg: '素菜', soup: '汤', staple: '主食', meal: '完整一餐' }
const PANTRY_BASICS = ['小葱', '大葱', '葱', '生姜', '姜', '大蒜', '蒜']
// Dishes eaten within this many days are only reused when the slot has nothing else left.
const HARD_REPEAT_DAYS = 2
const FULL_REPEAT_DAYS = 7
// One swap is a hint, not a verdict: the effect grows with repetition and stays within these limits.
const TASTE_STEP = 1.5
const TASTE_MIN = 0.1
const TASTE_MAX = 2.5
const UPCOMING_DAYS = 3
// Comes from the tap, so it never belongs on a shopping list.
const WATER = '饮用水'

function classifyRecipe(recipe) {
  // Has its own staple, protein and vegetables, so it never fills one slot of a shared table.
  if (recipe && recipe.dishKind === 'meal') return 'meal'
  // Notes in brackets, as in “排骨汤（少盐）”, must not hide what kind of dish it is.
  const name = String(recipe && recipe.name || '').replace(/[（(].*$/, '').trim()
  const ingredients = recipe && Array.isArray(recipe.ingredients) ? recipe.ingredients : []
  if (/(面|饭|粥|饺子?|馄饨|粉|饼|米线|年糕|汤圆|馒头|包子)$/.test(name)) return 'staple'
  if (/(汤|羹)$/.test(name) && !/蛋羹$/.test(name)) return 'soup'
  if (ingredients.some((item) => ['meat', 'aquatic'].includes(item[2]))) return 'meat'
  return 'veg'
}

function slotsFor(servings) {
  const people = Math.min(8, Math.max(1, Math.round(Number(servings) || 2)))
  if (people === 1) return ['meat', 'veg']
  if (people <= 3) return ['meat', 'veg', 'soup']
  if (people === 4) return ['meat', 'meat', 'veg', 'soup']
  if (people <= 6) return ['meat', 'meat', 'veg', 'veg', 'soup']
  return ['meat', 'meat', 'meat', 'veg', 'veg', 'soup']
}

// Seasonings and scallion/ginger/garlic are assumed to be at home instead of being pushed onto the shopping list.
function isPantryBasic(name, category) {
  return category === 'seasoning' || PANTRY_BASICS.includes(String(name || '').trim())
}

function mainIngredientIds(recipe) {
  return (recipe && recipe.ingredients || []).filter((item) => !isPantryBasic(item[1], item[2])).map((item) => item[0])
}

function dayNumber(dateKey) {
  const [year, month, day] = String(dateKey || '').split('-').map(Number)
  const value = Date.UTC(year, month - 1, day)
  return Number.isFinite(value) ? Math.round(value / 86400000) : NaN
}

function addDays(dateKey, days) {
  return new Date((dayNumber(dateKey) + days) * 86400000).toISOString().slice(0, 10)
}

// Maps recipe id to the number of days since it was last on the menu. A dish that was swapped away counts too,
// because offering it again the next evening is as annoying as repeating a meal.
function daysSinceEaten(recent, today) {
  const current = dayNumber(today)
  return (Array.isArray(recent) ? recent : []).reduce((result, record) => {
    const days = current - dayNumber(record && record.date)
    if (!Number.isFinite(days) || days <= 0) return result
    ;(record.dishes || []).concat(record.rejected || []).forEach((id) => {
      if (result[id] === undefined || days < result[id]) result[id] = days
    })
    return result
  }, {})
}

// Learns from what the household does anyway: dishes swapped away count against, decided dishes count for.
// Main ingredients are learned as well, since with a large catalog a single dish comes up too rarely to learn from.
function learnTaste(recent, recipes) {
  const byId = new Map((recipes || []).map((recipe) => [recipe.id, recipe]))
  const dishes = {}
  const ingredients = {}
  const add = (id, kind) => {
    const recipe = byId.get(id)
    if (!recipe) return
    dishes[id] = (dishes[id] || 0) + (kind === 'kept' ? 1 : -1)
    mainIngredientIds(recipe).forEach((ingredientId) => {
      ingredients[ingredientId] = ingredients[ingredientId] || { kept: 0, rejected: 0 }
      ingredients[ingredientId][kind] += 1
    })
  }
  ;(Array.isArray(recent) ? recent : []).forEach((record) => {
    ;(record.rejected || []).forEach((id) => add(id, 'rejected'))
    if (record.decided) (record.dishes || []).forEach((id) => add(id, 'kept'))
  })
  return { dishes, ingredients }
}

function tasteWeight(recipe, taste) {
  const dish = Math.min(TASTE_MAX, Math.max(TASTE_MIN, TASTE_STEP ** (taste.dishes[recipe.id] || 0)))
  // Ingredients can only lower the odds; raising them would slowly narrow every menu to the same few things.
  const ingredient = mainIngredientIds(recipe).reduce((lowest, id) => {
    const { kept = 0, rejected = 0 } = taste.ingredients[id] || {}
    return Math.min(lowest, ((kept + 2) / (kept + rejected + 2)) ** 2)
  }, 1)
  return dish * Math.max(TASTE_MIN, ingredient)
}

function recipeWeight(recipe, context) {
  const meta = context.metaOf(recipe)
  const days = context.eaten[recipe.id]
  let weight = tasteWeight(recipe, context.taste)
  if (meta.favorite) weight *= 2
  if (meta.liked) weight *= 1.6
  if (meta.disliked) weight *= 0.15
  if (Number(recipe.time || 0) > context.maxTime) weight *= 0.12
  if (days !== undefined && days < FULL_REPEAT_DAYS) weight *= Math.max(0.02, ((days - 1) / FULL_REPEAT_DAYS) ** 2)
  const usedIngredients = new Set(context.menu.reduce((ids, item) => ids.concat(mainIngredientIds(item)), []))
  if (mainIngredientIds(recipe).some((id) => usedIngredients.has(id))) weight *= 0.15
  return weight
}

function pickWeighted(pool, context) {
  if (!pool.length) return null
  const weighted = pool.map((recipe) => ({ recipe, weight: recipeWeight(recipe, context) }))
  const total = weighted.reduce((sum, item) => sum + item.weight, 0)
  let cursor = context.random() * total
  const hit = weighted.find((item) => {
    cursor -= item.weight
    return cursor < 0
  })
  return (hit || weighted[weighted.length - 1]).recipe
}

function createContext(options) {
  return {
    metaOf: options.metaOf || (() => ({})),
    eaten: daysSinceEaten(options.recent, options.today),
    taste: learnTaste(options.recent, options.recipes),
    maxTime: Number(options.maxTime || 45),
    random: options.random || Math.random,
    menu: [],
  }
}

function allowedRecipes(recipes, context) {
  return (recipes || []).filter((recipe) => {
    const meta = context.metaOf(recipe)
    return !meta.hidden && !meta.excluded
  })
}

// Picks one recipe for a slot, relaxing "recently eaten" before giving up on the slot entirely.
function pickForSlot(slot, recipes, excludedIds, context) {
  const pool = recipes.filter((recipe) => classifyRecipe(recipe) === slot && !excludedIds.has(recipe.id))
  const fresh = pool.filter((recipe) => context.eaten[recipe.id] === undefined || context.eaten[recipe.id] > HARD_REPEAT_DAYS)
  return pickWeighted(fresh.length ? fresh : pool, context)
}

// Fills every slot for the requested head count while keeping dishes that already fit.
function planMenu(options) {
  const context = createContext(options)
  const recipes = allowedRecipes(options.recipes, context)
  const byId = new Map((options.recipes || []).map((recipe) => [recipe.id, recipe]))
  const slots = slotsFor(options.servings)
  const remaining = (options.keep || []).map((id) => byId.get(id)).filter(Boolean)
  const avoid = new Set(options.avoid || [])
  const menu = slots.map((slot) => {
    const index = remaining.findIndex((recipe) => classifyRecipe(recipe) === slot)
    return index >= 0 ? remaining.splice(index, 1)[0] : null
  })
  context.menu = menu.filter(Boolean)
  slots.forEach((slot, index) => {
    if (menu[index]) return
    const used = new Set(context.menu.map((recipe) => recipe.id))
    const picked = pickForSlot(slot, recipes, new Set([...used, ...avoid]), context) || pickForSlot(slot, recipes, used, context)
    if (!picked) return
    menu[index] = picked
    context.menu.push(picked)
  })
  return menu.filter(Boolean).map((recipe) => recipe.id)
}

// Plans the next few evenings in one go, each avoiding the ones before it, so a reminder can name real dishes.
// `keepFor(date)` lists dishes that evening should hold on to.
function planUpcoming(options) {
  const recent = (options.recent || []).slice()
  return Array.from({ length: UPCOMING_DAYS }, (_, index) => {
    const date = addDays(options.today, index + 1)
    const dishes = planMenu({ ...options, today: date, recent, keep: options.keepFor ? options.keepFor(date) : [] })
    recent.push({ date, dishes })
    return { date, dishes }
  })
}

// Replaces one dish with another of the same kind; `seen` prevents cycling back until the slot is exhausted.
function swapDish(options) {
  const { dishes = [], id, seen = [] } = options
  const context = createContext(options)
  const recipes = allowedRecipes(options.recipes, context)
  const byId = new Map((options.recipes || []).map((recipe) => [recipe.id, recipe]))
  const current = byId.get(id)
  if (!current || !dishes.includes(id)) return null
  context.menu = dishes.filter((dishId) => dishId !== id).map((dishId) => byId.get(dishId)).filter(Boolean)
  const slot = classifyRecipe(current)
  const inMenu = new Set(dishes)
  const next = pickForSlot(slot, recipes, new Set([...inMenu, ...seen]), context)
  if (next) return { id: next.id, exhausted: false }
  const recycled = pickForSlot(slot, recipes, inMenu, context)
  return recycled ? { id: recycled.id, exhausted: true } : null
}

// Builds what relatives can choose from: tonight's dishes plus one alternative for every dish.
function buildCandidates(options) {
  const { dishes = [] } = options
  const context = createContext(options)
  const recipes = allowedRecipes(options.recipes, context)
  const byId = new Map((options.recipes || []).map((recipe) => [recipe.id, recipe]))
  const menu = dishes.map((id) => byId.get(id)).filter(Boolean)
  const candidates = menu.map((recipe) => recipe.id)
  context.menu = menu.slice()
  menu.forEach((recipe) => {
    const picked = pickForSlot(classifyRecipe(recipe), recipes, new Set(candidates), context)
    if (!picked) return
    candidates.push(picked.id)
    context.menu.push(picked)
  })
  return candidates
}

// Keeps the menu's shape (two meats stay two meats) and fills each kind with the most wanted dishes.
function menuFromVotes({ dishes = [], candidates = [], counts = {}, recipes = [] }) {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  const ordered = dishes.concat(candidates.filter((id) => !dishes.includes(id))).filter((id) => byId.has(id))
  const taken = new Set()
  return dishes.filter((id) => byId.has(id)).map((id) => {
    const slot = classifyRecipe(byId.get(id))
    const best = ordered
      .filter((candidate) => !taken.has(candidate) && classifyRecipe(byId.get(candidate)) === slot)
      .reduce((winner, candidate) => (winner === null || (counts[candidate] || 0) > (counts[winner] || 0) ? candidate : winner), null)
    taken.add(best)
    return best
  })
}

// True when the shared dishes already make a dinner: a meat dish with something beside it.
function isSharedTable(menu) {
  const slots = menu.map(classifyRecipe).filter((slot) => slot !== 'meal')
  return slots.length > 1 && slots.includes('meat')
}

// How many people a complete meal is cooked for. Several complete meals are split between everyone; beside a shared
// table it is what one person eats instead.
function mealPortions(recipe, servings, menu) {
  if (isSharedTable(menu)) return 1
  const meals = menu.filter((item) => classifyRecipe(item) === 'meal').map((item) => item.id)
  const count = Math.max(1, meals.length)
  return Math.max(1, Math.floor(servings / count) + (meals.indexOf(recipe.id) < servings % count ? 1 : 0))
}

// Shared dishes are written as a full dish for `base` people; more of them on the table means a smaller share of each.
function portionFactor(recipe, servings, menu) {
  const base = Math.max(1, Number(recipe && recipe.base || 2))
  const people = Number(servings || base)
  if (classifyRecipe(recipe) === 'meal') return mealPortions(recipe, people, menu) / base
  const shared = menu.filter((item) => classifyRecipe(item) !== 'meal').length
  return people / base * Math.min(1, 2 / Math.max(1, shared))
}

function friendlyQuantity(quantity, unit) {
  const value = Number(quantity) || 0
  if (!['克', '毫升'].includes(unit)) {
    if (['千克', '斤', '升'].includes(unit)) return Math.max(0.1, Math.round(value * 10) / 10)
    return Math.max(1, Math.round(value))
  }
  if (value >= 100) return Math.round(value / 10) * 10
  if (value >= 20) return Math.round(value / 5) * 5
  return Math.max(1, Math.round(value))
}

function dishIngredients(recipe, servings, menu) {
  const factor = portionFactor(recipe, servings, menu)
  return (recipe && recipe.ingredients || []).map((item) => ({
    ingredientId: item[0],
    name: item[1],
    category: item[2],
    quantity: friendlyQuantity(item[3] * factor, item[4]),
    unit: item[4],
  }))
}

// Merges tonight's dishes into one shopping list; no pantry data is involved.
function shoppingItemsFor(recipes, servings) {
  const merged = new Map()
  recipes.forEach((recipe) => {
    const factor = portionFactor(recipe, servings, recipes)
    ;(recipe.ingredients || []).forEach((item) => {
      if (item[1] === WATER) return
      // Some recipes weigh a sauce that others measure by volume; on the list it is one bottle.
      const key = item[2] === 'seasoning' ? item[0] : `${item[0]}:${item[4]}`
      if (!merged.has(key)) merged.set(key, { id: `${item[0]}:${item[4]}`, ingredientId: item[0], name: item[1], category: item[2], unit: item[4], quantity: 0, sources: [] })
      const entry = merged.get(key)
      entry.quantity += item[3] * factor
      if (!entry.sources.includes(recipe.name)) entry.sources.push(recipe.name)
    })
  })
  return Array.from(merged.values()).map((item) => ({ ...item, quantity: friendlyQuantity(item.quantity, item.unit) }))
}

// Says how many people picked a dish. Nobody types a name, so only this person can be told apart.
function wantedText(names = []) {
  const others = names.filter((name) => name !== '我').length
  if (others === names.length) return others ? `${others} 位家人想吃` : ''
  return others ? `我和 ${others} 位家人想吃` : '我想吃'
}

module.exports = {
  wantedText,
  SLOT_LABELS,
  classifyRecipe,
  slotsFor,
  isPantryBasic,
  mainIngredientIds,
  planMenu,
  planUpcoming,
  swapDish,
  buildCandidates,
  menuFromVotes,
  isSharedTable,
  mealPortions,
  dishIngredients,
  shoppingItemsFor,
}
