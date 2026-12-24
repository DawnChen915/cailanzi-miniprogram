const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { createSecurity, isMissingDocument, isMissingCollection } = require('./security')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const admins = db.collection('admins')
const users = db.collection('users')
const orders = db.collection('orders')
const recipes = db.collection('recipes')
const RECIPE_COVER_RUNS_COLLECTION = 'recipe_cover_runs'
const recipeCoverRuns = db.collection(RECIPE_COVER_RUNS_COLLECTION)
const VALID_STATUSES = ['pending', 'confirmed', 'shopping', 'completed', 'cancelled']
const RECIPE_COVER_KEYS = ['chicken', 'pork', 'beef', 'seafood', 'egg', 'tofu', 'leafy', 'roots', 'soup', 'noodles', 'rice', 'dumpling']
const RECIPE_COVER_VERSION = 'v1'
const RECIPE_COVER_V2_VERSION = 'v2'
// The storage API accepts at most 50 files per getTempFileURL or deleteFile call.
const CLOUD_FILES_PER_CALL = 50
// A byte-for-byte copy of database/recipes.import.json, because a cloud function can only read its own directory.
const RECIPE_CATALOG_FILE = path.join(__dirname, 'recipes.jsonl')

const coverIngredientGroups = {
  beef: ['beef', 'beef-brisket'],
  chicken: ['chicken', 'chicken-breast', 'chicken-wing', 'duck'],
  pork: ['pork', 'pork-belly', 'pork-mince', 'rib'],
  roots: ['potato', 'eggplant', 'winter-melon', 'yam', 'bitter-melon', 'cucumber', 'wood-ear', 'zucchini', 'lotus-root', 'luffa', 'king-oyster-mushroom', 'enoki'],
}

function recipeIngredientIds(recipe) {
  return new Set((recipe && recipe.ingredients || []).map((item) => item && item[0]).filter(Boolean))
}

function hasAnyIngredient(ids, values) {
  return values.some((value) => ids.has(value))
}

// Mirrors the client cover selection so the cloud catalog and offline fallback always show the same dish family.
function recipeCoverKey(recipe) {
  const name = String(recipe && recipe.name || '')
  const ids = recipeIngredientIds(recipe)
  if (/汤|羹|粥/.test(name)) return 'soup'
  if (ids.has('dumpling-wrapper') || ids.has('wonton-wrapper')) return 'dumpling'
  if (ids.has('noodle')) return 'noodles'
  if (ids.has('rice')) return 'rice'
  if ((recipe && recipe.ingredients || []).some((item) => item && item[2] === 'aquatic')) return 'seafood'
  if (ids.has('tofu') || ids.has('dried-tofu')) return 'tofu'
  if (hasAnyIngredient(ids, coverIngredientGroups.beef)) return 'beef'
  if (hasAnyIngredient(ids, coverIngredientGroups.chicken)) return 'chicken'
  if (hasAnyIngredient(ids, coverIngredientGroups.pork)) return 'pork'
  if (ids.has('egg')) return 'egg'
  if (hasAnyIngredient(ids, coverIngredientGroups.roots)) return 'roots'
  return 'leafy'
}

async function listAllRecipes() {
  const pageSize = 100
  let offset = 0
  let result = []
  do {
    const page = await recipes.skip(offset).limit(pageSize).get()
    result = result.concat(page.data)
    if (page.data.length < pageSize) break
    offset += pageSize
  } while (offset < 1000)
  return result
}

// Uploads the requested category covers and returns their cloud file IDs by key.
async function uploadRecipeCovers(keys) {
  const coverDirectory = path.join(__dirname, 'recipe-covers')
  const uploaded = await Promise.all(keys.map(async (key) => {
    const localPath = path.join(coverDirectory, `${key}.jpg`)
    if (!fs.existsSync(localPath)) throw new Error(`缺少菜谱封面：${key}.jpg`)
    const result = await cloud.uploadFile({
      cloudPath: `recipe-covers/${RECIPE_COVER_VERSION}/${key}.jpg`,
      fileContent: fs.createReadStream(localPath),
    })
    return [key, result.fileID]
  }))
  return uploaded.reduce((result, [key, fileId]) => { result[key] = fileId; return result }, {})
}

// Assigns a category cover to every public recipe, replacing whatever cover it had.
async function seedRecipeCovers() {
  const fileIds = await uploadRecipeCovers(RECIPE_COVER_KEYS)
  const catalog = await listAllRecipes()
  const updates = catalog.map((recipe) => ({ id: recipe._id, key: recipeCoverKey(recipe), fileId: fileIds[recipeCoverKey(recipe)] }))
  for (let index = 0; index < updates.length; index += 20) {
    await Promise.all(updates.slice(index, index + 20).map((item) => recipes.doc(item.id).update({
      data: { imageFileId: item.fileId, coverKey: item.key, coverVersion: RECIPE_COVER_VERSION, updatedAt: db.serverDate() },
    })))
  }
  return { version: RECIPE_COVER_VERSION, uploaded: RECIPE_COVER_KEYS.length, recipesUpdated: updates.length, fileIds }
}

// Adds the catalog recipes this database does not have yet. Existing records, including their covers and
// admin edits, are never written, so the action can be repeated after a timeout.
async function addMissingRecipes() {
  const catalog = fs.readFileSync(RECIPE_CATALOG_FILE, 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line))
  const existing = new Set((await listAllRecipes()).map((recipe) => recipe._id))
  const missing = catalog.filter((recipe) => !existing.has(recipe._id))
  const fileIds = await uploadRecipeCovers(Array.from(new Set(missing.map(recipeCoverKey))))
  for (let index = 0; index < missing.length; index += 20) {
    await Promise.all(missing.slice(index, index + 20).map(({ _id, ...recipe }) => {
      const coverKey = recipeCoverKey(recipe)
      return recipes.doc(_id).set({
        data: { ...recipe, imageFileId: fileIds[coverKey], coverKey, coverVersion: RECIPE_COVER_VERSION, updatedAt: db.serverDate() },
      })
    }))
  }
  return { added: missing.length, names: missing.map((recipe) => recipe.name), total: existing.size + missing.length }
}

function loadRecipeCoverV2Manifest() {
  const coverDirectory = path.join(__dirname, 'recipe-covers-v2')
  const manifestPath = path.join(coverDirectory, 'manifest.json')
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 AI 菜谱封面清单 recipe-covers-v2/manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const files = Array.isArray(manifest.files) ? manifest.files : []
  const ids = files.map((item) => item && item.recipeId)
  if (manifest.version !== RECIPE_COVER_V2_VERSION || !files.length || new Set(ids).size !== files.length) {
    throw new Error('AI 菜谱封面清单必须是不重复的 v2 记录')
  }
  files.forEach((item) => {
    if (!/^[a-z0-9][a-z0-9-]{1,119}$/.test(item.recipeId || '')) throw new Error(`菜谱封面 ID 无效：${item.recipeId}`)
    if (item.fileName !== `${item.recipeId}.webp`) throw new Error(`菜谱封面文件名必须使用 recipeId：${item.recipeId}`)
    const localPath = path.join(coverDirectory, item.fileName)
    if (!fs.existsSync(localPath)) throw new Error(`缺少菜谱封面：${item.fileName}`)
    const fileContent = fs.readFileSync(localPath)
    if (fileContent.length > 150 * 1024) throw new Error(`菜谱封面超过 150 KB：${item.fileName}`)
    const sha256 = crypto.createHash('sha256').update(fileContent).digest('hex')
    if (sha256 !== item.sha256) throw new Error(`菜谱封面哈希不匹配：${item.fileName}`)
  })
  return { coverDirectory, manifest, files }
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length)
  let nextIndex = 0
  async function consume() {
    while (nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, consume))
  return results
}

async function updateRecipeCoverStates(states) {
  const remove = db.command.remove()
  for (let index = 0; index < states.length; index += 20) {
    await Promise.all(states.slice(index, index + 20).map((item) => recipes.doc(item.recipeId).update({
      data: {
        imageFileId: item.imageFileId || remove,
        coverKey: item.coverKey || remove,
        coverVersion: item.coverVersion || remove,
        updatedAt: db.serverDate(),
      },
    })))
  }
}

async function verifyCloudFiles(fileIds) {
  let accessible = 0
  for (let index = 0; index < fileIds.length; index += CLOUD_FILES_PER_CALL) {
    const result = await cloud.getTempFileURL({ fileList: fileIds.slice(index, index + CLOUD_FILES_PER_CALL) })
    const files = result && Array.isArray(result.fileList) ? result.fileList : []
    accessible += files.filter((item) => item.tempFileURL && (item.status === undefined || Number(item.status) === 0)).length
  }
  if (accessible !== fileIds.length) throw new Error(`云端封面验证失败：${fileIds.length - accessible} 个文件不可访问`)
}

async function removeUploadedRecipeCovers(uploaded, protectedFileIds = []) {
  const protectedSet = new Set(protectedFileIds.filter(Boolean))
  const fileList = uploaded.map((item) => item.fileId).filter((fileId) => fileId && !protectedSet.has(fileId))
  try {
    for (let index = 0; index < fileList.length; index += CLOUD_FILES_PER_CALL) {
      await cloud.deleteFile({ fileList: fileList.slice(index, index + CLOUD_FILES_PER_CALL) })
    }
  } catch (error) {
    console.warn('清理未启用的 AI 菜谱封面失败', error)
  }
}

// Creates the release-run collection on first use, then persists the pre-switch rollback snapshot.
async function createRecipeCoverRun(runId, data) {
  try {
    return await recipeCoverRuns.doc(runId).set({ data })
  } catch (error) {
    if (!isMissingCollection(error)) throw error
  }

  try {
    await db.createCollection(RECIPE_COVER_RUNS_COLLECTION)
  } catch (createError) {
    // Another invocation may have created it concurrently; retry the document write before surfacing the create error.
    try {
      return await recipeCoverRuns.doc(runId).set({ data })
    } catch (retryError) {
      throw createError
    }
  }
  return recipeCoverRuns.doc(runId).set({ data })
}

// Uploads and verifies every v2 file before switching recipe records; failures restore the prior catalog mapping.
// Recipes that have no v2 file yet keep the cover they already have.
async function seedRecipeCoversV2() {
  const { coverDirectory, manifest, files } = loadRecipeCoverV2Manifest()
  const catalog = (await listAllRecipes()).filter((recipe) => recipe.published !== false)
  const catalogById = new Map(catalog.map((recipe) => [recipe._id, recipe]))
  const missingInDatabase = files.filter((item) => !catalogById.has(item.recipeId)).map((item) => item.recipeId)
  if (missingInDatabase.length) throw new Error(`AI 菜谱封面与数据库不一致；数据库缺少：${missingInDatabase.join(', ')}`)

  const runId = `recipe-covers-v2-${Date.now()}`
  const previousImages = files.map((item) => {
    const recipe = catalogById.get(item.recipeId)
    return {
      recipeId: item.recipeId,
      imageFileId: typeof recipe.imageFileId === 'string' ? recipe.imageFileId : '',
      coverKey: typeof recipe.coverKey === 'string' ? recipe.coverKey : '',
      coverVersion: typeof recipe.coverVersion === 'string' ? recipe.coverVersion : '',
    }
  })
  await createRecipeCoverRun(runId, {
    version: RECIPE_COVER_V2_VERSION,
    promptVersion: manifest.promptVersion || '',
    model: manifest.model || '',
    status: 'uploading',
    previousImages,
    uploadedImages: [],
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  })

  let uploaded = []
  try {
    uploaded = await mapWithConcurrency(files, 5, async (item) => {
      const result = await cloud.uploadFile({
        cloudPath: `recipe-covers/${RECIPE_COVER_V2_VERSION}/${item.recipeId}.webp`,
        fileContent: fs.createReadStream(path.join(coverDirectory, item.fileName)),
      })
      return { recipeId: item.recipeId, fileId: result.fileID, sha256: item.sha256 }
    })
    await verifyCloudFiles(uploaded.map((item) => item.fileId))
    await recipeCoverRuns.doc(runId).update({
      data: { status: 'verified', uploadedImages: uploaded, updatedAt: db.serverDate() },
    })

    const uploadedById = new Map(uploaded.map((item) => [item.recipeId, item.fileId]))
    await updateRecipeCoverStates(files.map((item) => ({
      recipeId: item.recipeId,
      imageFileId: uploadedById.get(item.recipeId),
      coverKey: item.vesselType,
      coverVersion: RECIPE_COVER_V2_VERSION,
    })))
    await recipeCoverRuns.doc(runId).update({ data: { status: 'active', activatedAt: db.serverDate(), updatedAt: db.serverDate() } })
    return { runId, version: RECIPE_COVER_V2_VERSION, uploaded: uploaded.length, verified: uploaded.length, recipesUpdated: files.length }
  } catch (error) {
    let rollbackError = null
    try {
      await updateRecipeCoverStates(previousImages)
    } catch (restoreError) {
      rollbackError = restoreError
      console.error('恢复旧菜谱封面记录失败', restoreError)
    }
    await removeUploadedRecipeCovers(uploaded, previousImages.map((item) => item.imageFileId))
    await recipeCoverRuns.doc(runId).update({
      data: {
        status: rollbackError ? 'rollback_failed' : 'failed_rolled_back',
        error: String(error.message || error).slice(0, 500),
        rollbackError: rollbackError ? String(rollbackError.message || rollbackError).slice(0, 500) : '',
        uploadedImages: uploaded,
        updatedAt: db.serverDate(),
      },
    })
    if (rollbackError) throw new Error(`AI 封面启用失败，且自动回滚失败：${rollbackError.message || rollbackError}`)
    throw error
  }
}

// Restores the saved pre-v2 mapping for a completed run and removes only newly introduced cloud files.
async function rollbackRecipeCoversV2(runIdInput) {
  const runId = typeof runIdInput === 'string' ? runIdInput.trim().slice(0, 120) : ''
  if (!runId) throw new Error('缺少要回滚的 runId')
  const run = (await recipeCoverRuns.doc(runId).get()).data
  if (!run || run.status !== 'active' || !Array.isArray(run.previousImages)) throw new Error('该封面发布记录不可回滚')
  await updateRecipeCoverStates(run.previousImages)
  await removeUploadedRecipeCovers(run.uploadedImages || [], run.previousImages.map((item) => item.imageFileId))
  await recipeCoverRuns.doc(runId).update({ data: { status: 'rolled_back', rolledBackAt: db.serverDate(), updatedAt: db.serverDate() } })
  return { runId, restored: run.previousImages.length }
}

async function requireAdmin(openId) {
  const admin = await findAdmin(openId)
  if (admin) {
    let user = null
    try {
      user = (await users.doc(openId).get()).data
    } catch (error) {
      if (!isMissingDocument(error)) throw error
      user = null
    }
    if (user && user.status === 'disabled') throw new Error('当前账号已停用')
    if (!user) {
      await users.doc(openId).set({
        data: {
          role: 'admin',
          status: 'active',
          nickname: '',
          avatarFileId: '',
          loginCount: 0,
          createdAt: db.serverDate(),
          updatedAt: db.serverDate(),
          lastLoginAt: null,
        },
      })
    } else if (user.role !== 'admin') {
      await users.doc(openId).update({ data: { role: 'admin', updatedAt: db.serverDate() } })
    }
    return admin
  }
  throw new Error('没有管理员权限')
}

// Supports both legacy OPENID document IDs and console-created records with an auto ID plus openId field.
async function findAdmin(openId) {
  try {
    const legacy = await admins.doc(openId).get()
    if (legacy.data && legacy.data.enabled === true) return legacy.data
  } catch (error) {
    if (!isMissingDocument(error)) console.warn('legacy admin lookup failed', error)
  }
  const result = await admins.where({ openId }).limit(5).get()
  return result.data && result.data.find((item) => item.enabled === true) || null
}

function validateRecipe(payload = {}) {
  const id = typeof payload.id === 'string' ? payload.id.trim().slice(0, 120) : ''
  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : ''
  if (!id || !name) throw new Error('菜谱 ID 和名称不能为空')
  if (!Array.isArray(payload.ingredients) || !payload.ingredients.length) throw new Error('请配置菜谱食材')
  return {
    id,
    data: {
      name,
      time: Math.max(1, Math.min(600, Number(payload.time) || 15)),
      calories: Math.max(0, Math.min(5000, Math.round(Number(payload.calories) || 0))),
      imageFileId: typeof payload.imageFileId === 'string' ? payload.imageFileId.trim().slice(0, 300) : '',
      theme: typeof payload.theme === 'string' ? payload.theme.slice(0, 40) : 'default',
      base: Math.max(1, Math.min(20, Number(payload.base) || 2)),
      sortOrder: Math.max(0, Number(payload.sortOrder) || 0),
      published: payload.published !== false,
      ingredients: payload.ingredients.slice(0, 100),
      steps: Array.isArray(payload.steps) ? payload.steps.slice(0, 30).map((step) => String(step || '').trim().slice(0, 200)).filter(Boolean) : [],
      updatedAt: db.serverDate(),
    },
  }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }

  try {
    await security.guard(OPENID, 'admin', event.action, event)
    if (event.action === 'whoAmI') {
      return { success: true, data: { openId: OPENID, admin: Boolean(await findAdmin(OPENID)) } }
    }

    await requireAdmin(OPENID)

    if (event.action === 'listOrders') {
      const result = await orders.limit(100).get()
      return { success: true, data: result.data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) }
    }

    if (event.action === 'updateOrderStatus') {
      if (!VALID_STATUSES.includes(event.status)) throw new Error('订单状态无效')
      await orders.doc(event.id).update({ data: { status: event.status, updatedAt: db.serverDate() } })
      return { success: true, data: { id: event.id, status: event.status } }
    }

    if (event.action === 'saveRecipe') {
      const recipe = validateRecipe(event.payload)
      await recipes.doc(recipe.id).set({ data: recipe.data })
      return { success: true, data: { id: recipe.id } }
    }

    if (event.action === 'addMissingRecipes') {
      return { success: true, data: await addMissingRecipes() }
    }

    if (event.action === 'seedRecipeCovers') {
      return { success: true, data: await seedRecipeCovers() }
    }

    if (event.action === 'seedRecipeCoversV2') {
      return { success: true, data: await seedRecipeCoversV2() }
    }

    if (event.action === 'rollbackRecipeCoversV2') {
      return { success: true, data: await rollbackRecipeCoversV2(event.runId) }
    }

    throw new Error('不支持的管理员操作')
  } catch (error) {
    console.error('admin function failed', error)
    return { success: false, message: error.message || '管理员云服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
