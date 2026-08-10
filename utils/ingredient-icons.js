const { ingredientIconNames } = require('./ingredient-icon-catalog')
const { ingredientBitmapNames } = require('./ingredient-bitmap-catalog')

const VECTOR_ROOT = '/assets/icons/ingredients'
const BITMAP_ROOT = '/assets/icons/ingredients-bitmap'

// Resolves a pantry or recipe ingredient name, preferring a compact PNG and falling back to the complete SVG library.
function ingredientIconPath(name) {
  const normalizedName = String(name || '').trim().replace(/\s+/g, '')
  const iconName = ingredientIconNames[normalizedName]
  if (!iconName) return ''
  return ingredientBitmapNames[iconName]
    ? `${BITMAP_ROOT}/${iconName}.png`
    : `${VECTOR_ROOT}/${iconName}.svg`
}

module.exports = { ingredientIconPath }
