// Decides whether an ingredient falls under something a household avoids. No wx APIs, so it can be tested in Node.
// People write “猪肉” or “海鲜”, while recipes say “排骨” or “蛤蜊”; when in doubt a dish is avoided rather than served.

// Vegetables and mushrooms that are merely named after an animal, milk or seafood.
const PLANT_NAMES = /菇|菌|鸡枞|牛油果|牛蒡|奶白菜|奶油生菜|鸡毛菜|鸡头米|鱼腥草|贝贝南瓜/
const SHELLFISH = /蛤|贝|蚝|螺|蛏|蚬|鲍/
const OTHER_MEAT = /牛|羊|鸡|鸭|鹅|鱼/

const ANIMAL_GROUPS = [
  { words: ['牛奶', '奶', '奶制品', '乳制品', '乳糖'], test: (name) => /奶|黄油|芝士/.test(name) },
  { words: ['海鲜', '水产', '河鲜'], test: (name, category) => category === 'aquatic' || SHELLFISH.test(name) || /虾|蟹|鱼|鱿|海参|海蜇/.test(name) },
  { words: ['贝类', '贝'], test: (name) => SHELLFISH.test(name) },
  { words: ['鱼'], test: (name) => /鱼/.test(name) },
  { words: ['虾'], test: (name) => /虾/.test(name) },
  { words: ['蟹', '螃蟹'], test: (name) => /蟹/.test(name) },
  { words: ['猪肉', '猪'], test: (name) => /猪|五花肉|培根|火腿|腊肉|腊肠|香肠/.test(name) || (/排骨|里脊|瘦肉|肥肉|肉末|肉馅|肉丝|肉片/.test(name) && !OTHER_MEAT.test(name)) },
  { words: ['牛肉', '牛'], test: (name) => /牛(?!奶|蛙)/.test(name) },
  { words: ['羊肉', '羊'], test: (name) => /羊/.test(name) },
  { words: ['鸡肉', '鸡'], test: (name) => /鸡(?!蛋)/.test(name) },
  { words: ['肉', '肉类', '荤', '荤菜'], test: (name, category) => ['meat', 'aquatic'].includes(category) || /肉|排骨|里脊|牛腩|肥牛|鸡翅|鸡腿|火腿|培根|香肠|腊肠|鱼|虾|蟹/.test(name) },
]

const OTHER_GROUPS = [
  { words: ['辣椒', '辣', '辛辣'], test: (name) => /辣|豆瓣酱|剁椒|泡椒|尖椒|线椒|小米椒|杭椒|红油|老干妈|火锅底料/.test(name) },
  { words: ['鸡蛋', '蛋', '蛋类'], test: (name) => /蛋/.test(name) },
  { words: ['坚果'], test: (name) => /坚果|花生|核桃|杏仁|腰果|松子|开心果|榛|夏威夷果/.test(name) },
  { words: ['西红柿', '番茄'], test: (name) => /西红柿|番茄/.test(name) },
  { words: ['土豆', '马铃薯'], test: (name) => /土豆|马铃薯/.test(name) },
  { words: ['豆制品'], test: (name) => /豆腐|豆干|香干|腐竹|豆皮|千张|豆浆|素鸡/.test(name) },
  { words: ['蘑菇', '菌菇', '菌类', '菇'], test: (name) => /菇|菌|木耳|银耳/.test(name) },
]

// Small garnishes can simply be left out, so they do not have to cost a family the whole dish.
const GARNISHES = [
  { mark: '葱', names: ['葱', '小葱', '大葱', '香葱', '葱花', '葱白'] },
  { mark: '姜', names: ['姜', '生姜', '老姜', '姜片', '姜丝'] },
  { mark: '蒜', names: ['蒜', '大蒜', '蒜末', '蒜瓣', '蒜头'] },
  { mark: '香菜', names: ['香菜', '芫荽'] },
]
// More than this per person, or a dish named after it such as “蒜蓉虾”, makes it a main ingredient again.
const GARNISH_MAX_GRAMS = 30

// Returns the garnish an ingredient stands for when the dish still works without it.
function garnishMark(recipe, [, name, , quantity, unit]) {
  const garnish = GARNISHES.find((item) => item.names.includes(name))
  if (!garnish || String(recipe.name || '').includes(garnish.mark)) return ''
  return unit === '克' && quantity / Math.max(1, Number(recipe.base) || 1) > GARNISH_MAX_GRAMS ? '' : garnish.mark
}

// “不吃海鲜” and “海鲜过敏” both mean 海鲜.
function cleanWord(word) {
  const text = String(word || '').trim()
  return text.replace(/^(不能吃|不吃|不要|别放|忌口|忌)/, '').replace(/过敏$/, '') || text
}

function isAvoided(word, ingredientName, category) {
  const target = cleanWord(word)
  const name = String(ingredientName || '')
  if (!target || !name) return false
  const animal = ANIMAL_GROUPS.find((group) => group.words.includes(target))
  if (animal) return !PLANT_NAMES.test(name) && animal.test(name, category)
  const group = OTHER_GROUPS.find((item) => item.words.includes(target))
  return name.includes(target) || Boolean(group && group.test(name))
}

// Sorts what a household avoids into reasons to skip a dish and garnishes to leave out of it.
// Someone who writes “蒜过敏” never gets the dish at all, because leaving garlic out by hand can be forgotten.
function reviewRecipe(recipe, words) {
  const ingredients = recipe && Array.isArray(recipe.ingredients) ? recipe.ingredients : []
  const avoided = new Set()
  const omitted = new Set()
  const omittedIds = new Set()
  ;(words || []).forEach((word) => ingredients.forEach((item) => {
    if (!isAvoided(word, item[1], item[2])) return
    const mark = /过敏/.test(word) ? '' : garnishMark(recipe, item)
    if (!mark) return avoided.add(word)
    omitted.add(mark)
    return omittedIds.add(item[0])
  }))
  return { avoided: Array.from(avoided), omitted: Array.from(omitted), omittedIds: Array.from(omittedIds) }
}

module.exports = { isAvoided, reviewRecipe }
