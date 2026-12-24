const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')

// Loads the shipped public catalog in the same shape that kitchen/bootstrap returns to the client.
function loadRecipes() {
  return fs.readFileSync(path.join(ROOT, 'database/recipes.import.json'), 'utf8').trim().split('\n')
    .map((line) => JSON.parse(line))
    .map((recipe) => ({ ...recipe, id: recipe._id }))
}

// Small deterministic generator so planner tests never flake.
function seededRandom(seed = 1) {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6D2B79F5) >>> 0
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

module.exports = { ROOT, loadRecipes, seededRandom }
