const { recipeCoverPath } = require('./recipe-covers')
const { cloudImageSource } = require('./cloud-image-urls')

// Adds render-safe image sources; unresolved cloud files fall back to the bundled cover.
function withCover(recipe) {
  return { ...recipe, imageSource: cloudImageSource(recipe.imageFileId), coverPath: recipeCoverPath(recipe) }
}

function coverFileIds(recipes) {
  return (recipes || []).map((recipe) => recipe.imageFileId).filter(Boolean)
}

module.exports = { withCover, coverFileIds }
