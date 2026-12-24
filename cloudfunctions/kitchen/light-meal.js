const { createHash } = require('crypto')

const FOCUS_TAGS = ['energy-aware', 'protein-focus']
const SOURCE_ID = 'usda-fdc-sr-legacy-2018-04'
const SOURCE_LABEL = 'USDA FoodData Central · SR Legacy（2018-04）'
const NUTRIENTS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG']

function recipeFingerprint(recipe) {
  const formula = [recipe.base, recipe.ingredients, recipe.steps, recipe.portionNote]
  return createHash('sha256').update(JSON.stringify(formula)).digest('hex')
}

function validNutrients(values) {
  return values && NUTRIENTS.every((key) => Number.isFinite(values[key]) && values[key] >= 0)
}

function hasReviewedNutrition(recipe) {
  const { nutrition, nutritionSourceRefs, ingredients, steps, base, dishKind, portionNote } = recipe
  if (!nutrition || nutrition.basis !== 'perServing' || nutrition.method !== 'ingredient-estimate'
    || nutrition.status !== 'reviewed' || nutrition.sourceId !== SOURCE_ID
    || !/^\d{4}-\d{2}-\d{2}$/.test(nutrition.reviewedOn || '')) return false
  if (!validNutrients(nutrition) || nutrition.energyKcal <= 0 || nutrition.energyKcal > 5000) return false
  if (!['meal', 'dish'].includes(dishKind) || typeof portionNote !== 'string' || !portionNote.trim()) return false
  if (!Number.isInteger(base) || base < 1 || base > 20 || !Array.isArray(steps) || !steps.length) return false
  if (!Array.isArray(ingredients) || !ingredients.length || !Array.isArray(nutritionSourceRefs)
    || ingredients.length !== nutritionSourceRefs.length) return false

  const completeSources = ingredients.every((ingredient, index) => {
    const ref = nutritionSourceRefs[index]
    if (!Array.isArray(ingredient) || !Number.isFinite(ingredient[3]) || ingredient[3] <= 0
      || !ref || ref.ingredientId !== ingredient[0] || !Number.isSafeInteger(ref.fdcId) || ref.fdcId <= 0
      || typeof ref.description !== 'string' || !ref.description.trim()
      || !Number.isFinite(ref.edibleGrams) || ref.edibleGrams <= 0 || !validNutrients(ref.per100g)) return false
    if (ingredient[4] === '克') return ref.edibleGrams === ingredient[3]
    return ingredient[4] === '个' && typeof ref.conversionNote === 'string' && Boolean(ref.conversionNote.trim())
  })
  return completeSources && nutrition.recipeFingerprint === recipeFingerprint(recipe)
}

// A light recipe with a stale or incomplete review stays readable without publishing its estimates or focus tags.
function lightMealFields(recipe) {
  if (!Array.isArray(recipe.dietaryTags) || !recipe.dietaryTags.includes('light')) return null
  const fields = {
    dietaryTags: ['light'],
    dishKind: ['meal', 'dish'].includes(recipe.dishKind) ? recipe.dishKind : '',
    portionNote: typeof recipe.portionNote === 'string' ? recipe.portionNote.trim().slice(0, 200) : '',
    nutrition: null,
  }
  if (!hasReviewedNutrition(recipe)) return fields

  const { energyKcal, proteinG, carbohydrateG, fatG } = recipe.nutrition
  fields.dietaryTags.push(...FOCUS_TAGS.filter((tag) => recipe.dietaryTags.includes(tag)))
  fields.nutrition = { energyKcal, proteinG, carbohydrateG, fatG, sourceLabel: SOURCE_LABEL }
  return fields
}

module.exports = { lightMealFields, recipeFingerprint }
