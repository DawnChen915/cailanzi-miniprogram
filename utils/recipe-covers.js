const FALLBACK_COVER_PATH = '/assets/illustrations/recipe-cover-fallback.svg'

const ingredientGroups = {
  beef: ['beef', 'beef-brisket'],
  chicken: ['chicken', 'chicken-breast', 'chicken-wing', 'duck'],
  pork: ['pork', 'pork-belly', 'pork-mince', 'rib'],
  roots: ['potato', 'eggplant', 'winter-melon', 'yam', 'bitter-melon', 'cucumber', 'wood-ear', 'zucchini', 'lotus-root', 'luffa', 'king-oyster-mushroom', 'enoki'],
}

function ingredientIds(recipe) {
  return new Set((recipe && recipe.ingredients || []).map((item) => item && item[0]).filter(Boolean))
}

function hasAny(ids, values) {
  return values.some((value) => ids.has(value))
}

// Selects one curated category cover from recipe ingredients without altering recipe or household image data.
function recipeCoverKey(recipe) {
  const name = String(recipe && recipe.name || '')
  const ids = ingredientIds(recipe)
  if (/汤|羹|粥/.test(name)) return 'soup'
  if (ids.has('dumpling-wrapper') || ids.has('wonton-wrapper')) return 'dumpling'
  if (ids.has('noodle')) return 'noodles'
  if (ids.has('rice')) return 'rice'
  if ((recipe && recipe.ingredients || []).some((item) => item && item[2] === 'aquatic')) return 'seafood'
  if (ids.has('tofu') || ids.has('dried-tofu')) return 'tofu'
  if (hasAny(ids, ingredientGroups.beef)) return 'beef'
  if (hasAny(ids, ingredientGroups.chicken)) return 'chicken'
  if (hasAny(ids, ingredientGroups.pork)) return 'pork'
  if (ids.has('egg')) return 'egg'
  if (hasAny(ids, ingredientGroups.roots)) return 'roots'
  return 'leafy'
}

function recipeCoverPath() {
  return FALLBACK_COVER_PATH
}

module.exports = { recipeCoverKey, recipeCoverPath }
