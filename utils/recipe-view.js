const { recipeCoverPath } = require('./recipe-covers')
const { cloudImageSource } = require('./cloud-image-urls')

// Adds render-safe image sources; unresolved cloud files fall back to the bundled cover.
function withCover(recipe) {
  const catalogImageSource = cloudImageSource(recipe.catalogImageFileId)
  return { ...recipe, imageSource: cloudImageSource(recipe.imageFileId) || catalogImageSource, catalogImageSource, coverPath: recipeCoverPath(recipe) }
}

function coverFileIds(recipes) {
  return (recipes || []).reduce((result, recipe) => result.concat(recipe.imageFileId || [], recipe.catalogImageFileId || []), [])
}

module.exports = { withCover, coverFileIds }
