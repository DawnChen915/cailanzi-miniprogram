import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envPath = path.join(root, '.env')
const localConfigPath = path.join(root, 'utils', 'local-config.js')
const projectConfigPath = path.join(root, 'project.config.json')

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).map((line) => {
    const separator = line.indexOf('=')
    return separator < 0 ? [line, ''] : [line.slice(0, separator).trim(), line.slice(separator + 1).trim()]
  }))
}

const env = parseEnv(await readFile(envPath, 'utf8'))
const requiredKeys = ['WX_APPID', 'CLOUD_ENV_ID', 'API_BASE_URL']
const missingKeys = requiredKeys.filter((key) => !env[key])
if (missingKeys.length > 0) {
  throw new Error(`Missing values in .env: ${missingKeys.join(', ')}`)
}

const localConfig = `module.exports = Object.freeze({\n  cloudEnvId: ${JSON.stringify(env.CLOUD_ENV_ID)},\n  apiBaseUrl: ${JSON.stringify(env.API_BASE_URL)},\n})\n`
await writeFile(localConfigPath, localConfig, 'utf8')

const projectConfig = JSON.parse(await readFile(projectConfigPath, 'utf8'))
projectConfig.appid = env.WX_APPID
await writeFile(projectConfigPath, `${JSON.stringify(projectConfig, null, 2)}\n`, 'utf8')

console.log('Generated utils/local-config.js and updated project.config.json')