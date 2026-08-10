import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COVER_MODEL,
  COVER_OUTPUT_COMPRESSION,
  COVER_OUTPUT_FORMAT,
  COVER_PROMPT_VERSION,
  COVER_QUALITY,
  COVER_SIZE,
  PILOT_RECIPE_IDS,
  RECIPE_VISUALS,
  buildRecipeCoverPrompt,
  getRecipeVesselType,
} from './recipe-cover-catalog.mjs'

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..')
const DATABASE_FILE = path.join(PROJECT_ROOT, 'database', 'recipes.import.json')
const WORK_DIRECTORY = path.join(PROJECT_ROOT, 'tmp', 'imagegen', 'recipe-covers-v2')
const OUTPUT_ROOT = path.join(PROJECT_ROOT, 'output', 'imagegen', 'recipe-covers-v2')
const SOURCE_DIRECTORY = path.join(OUTPUT_ROOT, 'source')
const PREVIEW_DIRECTORY = path.join(OUTPUT_ROOT, 'release-preview')
const CONTACT_SHEET = path.join(OUTPUT_ROOT, 'contact-sheet.jpg')
const CLOUD_COVER_DIRECTORY = path.join(PROJECT_ROOT, 'cloudfunctions', 'admin', 'recipe-covers-v2')
const STATE_FILE = path.join(WORK_DIRECTORY, 'state.json')
const PROCESSOR_SCRIPT = path.join(SCRIPT_DIRECTORY, 'process-recipe-covers.py')

function readJsonLines(filePath) {
  return fs.readFileSync(filePath, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    try {
      return JSON.parse(line)
    } catch (error) {
      throw new Error(`${filePath} 第 ${index + 1} 行不是有效 JSON：${error.message}`)
    }
  })
}

function readState() {
  if (!fs.existsSync(STATE_FILE)) return { attempts: {} }
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function writeJsonLines(filePath, values) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${values.map((value) => JSON.stringify(value)).join('\n')}\n`, 'utf8')
}

function loadRecipes() {
  const recipes = readJsonLines(DATABASE_FILE).filter((recipe) => recipe.published !== false)
  const ids = recipes.map((recipe) => recipe._id)
  const configuredIds = Object.keys(RECIPE_VISUALS)
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index)
  const missingVisuals = ids.filter((id) => !RECIPE_VISUALS[id])
  const staleVisuals = configuredIds.filter((id) => !ids.includes(id))
  if (recipes.length !== 50 || duplicateIds.length || missingVisuals.length || staleVisuals.length) {
    throw new Error([
      `菜谱封面目录必须精确覆盖当前 50 道公开菜谱，实际 ${recipes.length} 道。`,
      duplicateIds.length ? `重复 ID：${duplicateIds.join(', ')}` : '',
      missingVisuals.length ? `缺少视觉配置：${missingVisuals.join(', ')}` : '',
      staleVisuals.length ? `多余视觉配置：${staleVisuals.join(', ')}` : '',
    ].filter(Boolean).join('\n'))
  }
  return recipes
}

function createManifest(recipes, state) {
  return recipes.map((recipe) => {
    const outputFile = `${recipe._id}.webp`
    const sourcePath = path.join(SOURCE_DIRECTORY, outputFile)
    const prompt = buildRecipeCoverPrompt(recipe)
    return {
      recipeId: recipe._id,
      name: recipe.name,
      vesselType: getRecipeVesselType(recipe._id),
      promptVersion: COVER_PROMPT_VERSION,
      promptHash: crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 16),
      prompt,
      outputFile,
      status: fs.existsSync(sourcePath) ? 'generated' : 'pending',
      attempts: Number(state.attempts[recipe._id] || 0),
      model: COVER_MODEL,
      size: COVER_SIZE,
      quality: COVER_QUALITY,
      output_format: COVER_OUTPUT_FORMAT,
      output_compression: COVER_OUTPUT_COMPRESSION,
      out: outputFile,
    }
  })
}

/** Validates the recipe catalog and writes reproducible pilot/full JSONL job manifests. */
function prepare() {
  fs.mkdirSync(SOURCE_DIRECTORY, { recursive: true })
  fs.mkdirSync(PREVIEW_DIRECTORY, { recursive: true })
  const state = readState()
  const manifest = createManifest(loadRecipes(), state)
  const pilot = manifest.filter((item) => PILOT_RECIPE_IDS.includes(item.recipeId))
  const remaining = manifest.filter((item) => !PILOT_RECIPE_IDS.includes(item.recipeId))
  writeJson(path.join(WORK_DIRECTORY, 'manifest.json'), manifest)
  writeJsonLines(path.join(WORK_DIRECTORY, 'pilot.jsonl'), pilot)
  writeJsonLines(path.join(WORK_DIRECTORY, 'remaining.jsonl'), remaining)
  writeJsonLines(path.join(WORK_DIRECTORY, 'all.jsonl'), manifest)
  console.log(`已准备 ${manifest.length} 个任务：样片 ${pilot.length}，后续 ${remaining.length}。`)
  console.log(`任务目录：${WORK_DIRECTORY}`)
  return manifest
}

function firstExistingPath(candidates) {
  return candidates.find((candidate) => candidate && (path.isAbsolute(candidate) ? fs.existsSync(candidate) : true)) || ''
}

function resolvePython() {
  const bundledPython = process.env.USERPROFILE
    ? path.join(process.env.USERPROFILE, '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'python.exe')
    : ''
  return firstExistingPath([process.env.IMAGEGEN_PYTHON, bundledPython, process.platform === 'win32' ? 'python' : 'python3'])
}

function resolveImageGenScript() {
  const candidates = [
    process.env.IMAGE_GEN_SCRIPT,
    process.env.CODEX_HOME ? path.join(process.env.CODEX_HOME, 'skills', '.system', 'imagegen', 'scripts', 'image_gen.py') : '',
    'C:\\codex\\skills\\.system\\imagegen\\scripts\\image_gen.py',
    path.join(os.homedir(), '.codex', 'skills', '.system', 'imagegen', 'scripts', 'image_gen.py'),
  ]
  const script = firstExistingPath(candidates.filter(Boolean))
  if (!script || !fs.existsSync(script)) throw new Error('找不到 imagegen 官方脚本；可通过 IMAGE_GEN_SCRIPT 指定 scripts/image_gen.py。')
  return script
}

function runPython(args, { allowFailure = false } = {}) {
  const python = resolvePython()
  if (!python) throw new Error('找不到 Python；可通过 IMAGEGEN_PYTHON 指定 Python 可执行文件。')
  const result = spawnSync(python, args, { cwd: PROJECT_ROOT, env: process.env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (!allowFailure && result.status !== 0) throw new Error(`Python 命令执行失败，退出码 ${result.status}`)
  return result.status || 0
}

function selectJobs(manifest, scope) {
  if (scope === 'pilot') return manifest.filter((item) => PILOT_RECIPE_IDS.includes(item.recipeId))
  if (scope === 'remaining') return manifest.filter((item) => !PILOT_RECIPE_IDS.includes(item.recipeId))
  if (scope === 'all') return manifest
  const requestedIds = scope.split(',').map((item) => item.trim()).filter(Boolean)
  const selected = manifest.filter((item) => requestedIds.includes(item.recipeId))
  const unknown = requestedIds.filter((id) => !selected.some((item) => item.recipeId === id))
  if (unknown.length) throw new Error(`未知菜谱 ID：${unknown.join(', ')}`)
  return selected
}

function postprocess({ allowPartial, publish }) {
  const args = [
    PROCESSOR_SCRIPT,
    '--jobs', path.join(WORK_DIRECTORY, 'all.jsonl'),
    '--source-dir', SOURCE_DIRECTORY,
    '--out-dir', publish ? CLOUD_COVER_DIRECTORY : PREVIEW_DIRECTORY,
    '--contact-sheet', CONTACT_SHEET,
  ]
  if (allowPartial) args.push('--allow-partial')
  if (publish) args.push('--write-cloud-manifest')
  runPython(args)
}

/** Runs the bundled Image API CLI; distinct recipes remain distinct jobs and transient retries stay inside the official helper. */
function generate(scope, options) {
  const manifest = prepare()
  let selected = selectJobs(manifest, scope)
  if (options.force && ['pilot', 'remaining', 'all'].includes(scope)) {
    throw new Error('--force 只能和明确的菜谱 ID 一起使用，防止误覆盖整批图片。')
  }
  if (!options.force) selected = selected.filter((item) => item.status !== 'generated')
  if (!selected.length) {
    console.log('所选范围没有待生成图片。')
    postprocess({ allowPartial: true, publish: false })
    return
  }
  if (!options.dryRun && !String(process.env.OPENAI_API_KEY || '').trim()) {
    throw new Error('OPENAI_API_KEY 未设置。请在当前 PowerShell 会话中设置后重试；不要把 Key 写进仓库。')
  }

  const state = readState()
  if (!options.dryRun) {
    selected.forEach((item) => { state.attempts[item.recipeId] = Number(state.attempts[item.recipeId] || 0) + 1 })
    writeJson(STATE_FILE, state)
  }
  const activeJobs = selected.map((item) => ({ ...item, attempts: Number(state.attempts[item.recipeId] || item.attempts || 0) }))
  const activeFile = path.join(WORK_DIRECTORY, `active-${scope.replace(/[^a-z0-9_-]+/gi, '-')}.jsonl`)
  writeJsonLines(activeFile, activeJobs)

  const cliArgs = [
    resolveImageGenScript(), 'generate-batch',
    '--input', activeFile,
    '--out-dir', SOURCE_DIRECTORY,
    '--concurrency', '3',
    '--max-attempts', '3',
    '--model', COVER_MODEL,
    '--size', COVER_SIZE,
    '--quality', COVER_QUALITY,
    '--output-format', COVER_OUTPUT_FORMAT,
    '--output-compression', String(COVER_OUTPUT_COMPRESSION),
    '--no-augment',
  ]
  if (options.dryRun) cliArgs.push('--dry-run')
  if (options.force) cliArgs.push('--force')

  console.log(`${options.dryRun ? '校验' : '生成'} ${activeJobs.length} 张菜谱图片，并发数 3。`)
  const exitCode = runPython(cliArgs, { allowFailure: !options.dryRun })
  if (!options.dryRun) postprocess({ allowPartial: true, publish: false })
  if (exitCode) throw new Error(`部分图片生成失败，退出码 ${exitCode}；成功文件已保留，可直接重跑同一命令补齐。`)
}

function publish() {
  prepare()
  postprocess({ allowPartial: false, publish: true })
  console.log(`发布文件已写入：${CLOUD_COVER_DIRECTORY}`)
  console.log('部署 admin 云函数后调用 { action: "seedRecipeCoversV2" } 才会切换数据库记录。')
}

function verify() {
  prepare()
  runPython([
    PROCESSOR_SCRIPT,
    '--jobs', path.join(WORK_DIRECTORY, 'all.jsonl'),
    '--verify-dir', CLOUD_COVER_DIRECTORY,
  ])
}

function doctor() {
  const python = resolvePython()
  const imageGenScript = resolveImageGenScript()
  console.log(`Python：${python}`)
  console.log(`ImageGen CLI：${imageGenScript}`)
  console.log(`OPENAI_API_KEY：${String(process.env.OPENAI_API_KEY || '').trim() ? '已设置' : '未设置'}`)
  const status = runPython(['-c', 'import openai, PIL; print(f"openai={openai.__version__}; pillow={PIL.__version__}")'], { allowFailure: true })
  if (status) throw new Error('缺少 Python 依赖；请先安装 openai 和 pillow。')
}

function printUsage() {
  console.log([
    '用法：',
    '  node scripts/recipe-cover-pipeline.mjs doctor',
    '  node scripts/recipe-cover-pipeline.mjs prepare',
    '  node scripts/recipe-cover-pipeline.mjs generate pilot [--dry-run]',
    '  node scripts/recipe-cover-pipeline.mjs generate remaining',
    '  node scripts/recipe-cover-pipeline.mjs generate <recipeId[,recipeId...]> [--force]',
    '  node scripts/recipe-cover-pipeline.mjs publish',
    '  node scripts/recipe-cover-pipeline.mjs verify',
  ].join('\n'))
}

const [, , command = 'help', scope = ''] = process.argv
const options = { dryRun: process.argv.includes('--dry-run'), force: process.argv.includes('--force') }

try {
  if (command === 'doctor') doctor()
  else if (command === 'prepare') prepare()
  else if (command === 'generate') generate(scope || 'pilot', options)
  else if (command === 'publish') publish()
  else if (command === 'verify') verify()
  else printUsage()
} catch (error) {
  console.error(error.message || error)
  process.exitCode = 1
}
