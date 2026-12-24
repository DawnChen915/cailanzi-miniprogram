const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { ROOT } = require('./helpers')
const { createProductionCloud } = require('./fake-cloud')
const { Phone } = require('./phone')

const NOON = Date.parse('2026-12-24T04:00:10Z')
const MINUTE = 60000
const DAY = 86400000
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const JPG = Buffer.from('ffd8ffe000104a464946ffd9', 'hex')
console.error = () => {}
console.warn = () => {}

const freeze = (t) => t.mock.timers.enable({ apis: ['Date'], now: NOON })
const call = (cloud, openId, name, action, payload = {}) => cloud.call(openId, name, { action, ...payload })
const succeeded = (results) => results.filter((result) => result.success).length

async function signIn(cloud, ...openIds) {
  for (const openId of openIds) assert.ok((await call(cloud, openId, 'auth', 'login')).success)
}

async function family(cloud, host, ...others) {
  await signIn(cloud, host, ...others)
  const { data: { token } } = await call(cloud, host, 'household', 'createInvite')
  for (const openId of others) assert.ok((await call(cloud, openId, 'household', 'acceptInvite', { token })).success)
  return token
}

// Asks for a path and uploads the bytes to it, like the app does.
async function upload(cloud, openId, name, bytes, payload) {
  const { success, data, message } = await call(cloud, openId, name, 'createUploadPath', payload)
  assert.ok(success, message)
  const fileID = `cloud://test/${data.cloudPath}`
  cloud.files.set(fileID, bytes)
  return fileID
}

test('8 个云函数都接了限流，每个操作都有上限，各份保护代码一致', () => {
  execFileSync(process.execPath, ['scripts/sync-cloud-security.cjs', '--check'], { cwd: ROOT })
  const source = fs.readFileSync(path.join(ROOT, 'cloudfunctions/_shared/security.js'), 'utf8')
  const limits = new Function(`return ${source.match(/ACTIONS = Object\.freeze\((\{[\s\S]*?\n\})\)/)[1]}`)()
  assert.equal(Object.keys(limits).length, 8)
  Object.entries(limits).forEach(([name, actions]) => {
    const code = fs.readFileSync(path.join(ROOT, 'cloudfunctions', name, 'index.js'), 'utf8')
    const handled = new Set(Array.from(code.matchAll(/event\.action === '(\w+)'/g), (match) => match[1]))
    assert.deepEqual(Object.keys(actions).sort(), Array.from(handled).sort(), name)
  })
})

test('第一次部署没建集合也能用；打开小程序时几个请求同时到，一个都不会被误拒', async (t) => {
  freeze(t)
  const cloud = createProductionCloud({ orders: [] })
  await signIn(cloud, 'host')
  const opening = [['auth', 'login'], ['household', 'bootstrap'], ['kitchen', 'bootstrap'], ['recommendations', 'bootstrap'], ['reminders', 'getPreference'], ['dinner', 'getTonight'], ['auth', 'me'], ['orders', 'listMine']]
  const results = await Promise.all(opening.map(([name, action]) => call(cloud, 'host', name, action)))
  assert.deepEqual(results.filter((result) => !result.success), [])
  assert.equal(cloud.rows('security_counters')[0].total, opening.length + 1)
})

test('没登录过的家人也受限流：超过上限停一分钟，别人不受影响，到点自动恢复', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await signIn(cloud, 'host')
  const dishes = cloud.rows('recipes').slice(0, 3).map((recipe) => recipe._id)
  const shareToken = 'a'.repeat(32)
  assert.ok((await call(cloud, 'host', 'dinner', 'saveTonight', { payload: { date: '2026-12-24', servings: 2, dishes, shared: true, shareToken } })).success)
  const open = (openId) => call(cloud, openId, 'dinner', 'openTable', { token: shareToken })
  for (let count = 0; count < 60; count += 1) assert.ok((await open('guest')).success)
  const refused = await open('guest')
  assert.deepEqual([refused.success, refused.code, refused.retryAfterSeconds, refused.message], [false, 'RATE_LIMITED', 60, '操作太频繁了，请 60 秒后再试'])
  assert.equal((await call(cloud, 'guest', 'dinner', 'vote', { payload: { token: shareToken, recipeIds: dishes } })).code, 'RATE_LIMITED')
  assert.deepEqual(cloud.rows('dinner_votes'), [])
  assert.ok((await open('mom')).success)
  t.mock.timers.setTime(NOON + 30000)
  assert.equal((await open('guest')).retryAfterSeconds, 30)
  t.mock.timers.setTime(NOON + MINUTE)
  assert.ok((await open('guest')).success)
})

test('换着操作刷也有总上限；不认识的操作和过大的请求直接拒绝，不碰数据', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await signIn(cloud, 'host')
  const actions = [['auth', 'me'], ['household', 'bootstrap'], ['reminders', 'getPreference']]
  const results = []
  for (let count = 0; count < 125; count += 1) results.push(await call(cloud, 'host', ...actions[count % 3]))
  assert.equal(succeeded(results), 119)
  assert.equal((await call(cloud, 'mom', 'admin', 'dropEverything')).code, 'UNSUPPORTED_ACTION')
  assert.equal((await call(cloud, 'mom', 'admin', 'constructor')).code, 'UNSUPPORTED_ACTION')
  assert.equal((await call(cloud, 'mom', 'kitchen', 'saveState', { state: '菜'.repeat(100000) })).code, 'PAYLOAD_TOO_LARGE')
  assert.deepEqual(cloud.rows('users').map((user) => user._id), ['host'])
})

test('限流记录读不了时拒绝请求；数据库临时出错不会把老账号当新用户重建', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await signIn(cloud, 'host')
  assert.ok((await call(cloud, 'host', 'auth', 'updateProfile', { profile: { nickname: '小林' } })).success)
  const documents = cloud.documents.bind(cloud)
  for (const broken of ['security_counters', 'users']) {
    cloud.documents = (name) => { if (name === broken) throw new Error('document.get:fail -502001 database request fail. DATABASE_REQUEST_FAILED'); return documents(name) }
    assert.equal((await call(cloud, 'host', 'auth', 'login')).code, 'SECURITY_UNAVAILABLE')
    assert.equal((await call(cloud, 'host', 'kitchen', 'bootstrap')).code, 'SECURITY_UNAVAILABLE')
  }
  cloud.documents = documents
  assert.equal((await call(cloud, 'host', 'auth', 'login')).data.nickname, '小林')
})

test('停用的账号只能看到自己被停用，不能再写入、上传或点菜', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await signIn(cloud, 'host')
  cloud.collections.get('users').get('host').status = 'disabled'
  assert.equal((await call(cloud, 'host', 'auth', 'login')).data.status, 'disabled')
  for (const [name, action] of [['auth', 'createUploadPath'], ['kitchen', 'bootstrap'], ['household', 'createInvite'], ['dinner', 'openTable'], ['orders', 'create']]) {
    assert.equal((await call(cloud, 'host', name, action, { extension: 'png' })).code, 'ACCOUNT_DISABLED', name)
  }
})

test('换头像：先领凭证再上传；旧头像不受影响，别人的和伪造的地址不认', async (t) => {
  freeze(t)
  const old = 'cloud://test/avatars/1700000000000-abc.jpeg'
  const cloud = createProductionCloud({ users: [{ _id: 'host', status: 'active', role: 'user', nickname: '小林', avatarFileId: old }] })
  const phone = new Phone(cloud, 'host')
  const { authStore } = phone.load('services/auth-store.js')
  await authStore.init()
  assert.equal((await authStore.updateProfile({ nickname: '林林', avatarFileId: old })).avatarUrl, old)
  assert.equal((await call(cloud, 'host', 'auth', 'updateProfile', { profile: { nickname: '小林' } })).data.avatarUrl, old)

  phone.files.set('wxfile://new.jpeg', JPG)
  const avatarFileId = await authStore.uploadAvatar('wxfile://new.jpeg')
  assert.match(avatarFileId, /^cloud:\/\/test\/avatars\/[a-f0-9]{32}\/\d+-[a-f0-9]{24}\.jpeg$/)
  assert.equal((await authStore.updateProfile({ nickname: '小林', avatarFileId })).avatarUrl, avatarFileId)

  phone.files.set('wxfile://big.png', Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]))
  await assert.rejects(authStore.uploadAvatar('wxfile://big.png'), /不能超过 2MB/)
  await assert.rejects(authStore.uploadAvatar('wxfile://new.webp'), /仅支持/)
  assert.equal(cloud.rows('security_uploads').length, 1)

  await signIn(cloud, 'mate')
  const save = (openId, fileID) => call(cloud, openId, 'auth', 'updateProfile', { profile: { nickname: '甲', avatarFileId: fileID } })
  assert.match((await save('mate', avatarFileId)).message, /不属于当前用户/)
  assert.match((await save('host', avatarFileId.replace(/-[a-f0-9]{24}/, `-${'b'.repeat(24)}`))).message, /凭证无效/)
  assert.match((await save('host', 'cloud://other/avatars/x.png')).message, /不属于当前云环境/)
  assert.equal(cloud.rows('users').find((user) => user._id === 'host').avatarFileId, avatarFileId)
})

test('菜谱图：格式看内容不看后缀；不是图片、过大、过期、别家领的凭证都不收', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await family(cloud, 'host', 'mate')
  await signIn(cloud, 'other')
  const image = (bytes) => upload(cloud, 'host', 'kitchen', bytes, { kind: 'recipe-image', extension: 'png' })
  const save = (openId, imageFileId) => call(cloud, openId, 'kitchen', 'saveHouseholdRecipeImage', { recipeId: 'tomato-egg', imageFileId })
  const first = await image(JPG)
  assert.ok((await save('host', first)).success)
  assert.ok((await save('host', first)).success)
  const seen = (await call(cloud, 'mate', 'kitchen', 'bootstrap')).data.recipes.find((recipe) => recipe.id === 'tomato-egg')
  assert.equal(seen.imageFileId, first)

  assert.match((await save('host', await image(Buffer.from('<html>')))).message, /仅支持 JPG 或 PNG/)
  assert.match((await save('host', await image(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])))).message, /不能超过 5MB/)
  assert.match((await save('other', first)).message, /不属于当前用户/)
  assert.match((await call(cloud, 'host', 'kitchen', 'createUploadPath', { kind: 'avatar', extension: 'png' })).message, /不支持/)
  assert.match((await call(cloud, 'host', 'kitchen', 'createUploadPath', { kind: 'recipe-image', extension: 'gif' })).message, /仅支持/)
  const late = await image(PNG)
  t.mock.timers.setTime(NOON + DAY)
  assert.match((await save('host', late)).message, /已过期/)
  assert.ok(cloud.files.has(first))
  assert.equal((await call(cloud, 'mate', 'kitchen', 'bootstrap')).data.recipes.find((recipe) => recipe.id === 'tomato-egg').imageFileId, first)
})

test('小票：一张只能识别一次，识别完就删；坏图片也算一次；次数按北京时间清零', async (t) => {
  freeze(t)
  const cloud = createProductionCloud({ app_settings: [{ _id: 'security', ocrUserDailyLimit: 2 }] })
  await signIn(cloud, 'host')
  cloud.receiptLines = ['西红柿 500g', '鸡蛋 10个']
  const receipt = (bytes) => upload(cloud, 'host', 'kitchen', bytes, { kind: 'receipt', extension: 'jpg' })
  const scan = (fileID) => call(cloud, 'host', 'kitchen', 'scanReceipt', { fileID })
  const first = await receipt(JPG)
  const { data } = await scan(first)
  assert.deepEqual([data.candidates.map((item) => item.name), data.debug.quota], [['西红柿', '鸡蛋'], { used: 1, limit: 2 }])
  assert.equal(cloud.files.has(first), false)
  cloud.files.set(first, JPG)
  assert.equal((await scan(first)).code, 'UPLOAD_ALREADY_USED')
  assert.match((await scan(await receipt(Buffer.from('not a picture')))).message, /仅支持/)
  assert.equal((await scan(await receipt(JPG))).code, 'QUOTA_EXCEEDED')
  assert.ok((await call(cloud, 'host', 'kitchen', 'scanReceipt', { lines: ['生菜 400g'] })).success)
  t.mock.timers.setTime(Date.parse('2026-12-24T16:00:01Z'))
  assert.ok((await scan(await receipt(JPG))).success)
})

test('没通过检查的图片不会留在云存储，已经在用的不会被误删', async (t) => {
  freeze(t)
  const settings = { _id: 'security', ocrUserDailyLimit: 1 }
  const cloud = createProductionCloud({ app_settings: [settings] })
  await family(cloud, 'host', 'mate')
  const bad = Buffer.from('not a picture')
  const receipt = (bytes) => upload(cloud, 'host', 'kitchen', bytes, { kind: 'receipt', extension: 'jpg' })
  const dish = (bytes) => upload(cloud, 'host', 'kitchen', bytes, { kind: 'recipe-image', extension: 'png' })
  const scan = (fileID, openId = 'host') => call(cloud, openId, 'kitchen', 'scanReceipt', { fileID })
  const save = (imageFileId, openId = 'host') => call(cloud, openId, 'kitchen', 'saveHouseholdRecipeImage', { recipeId: 'tomato-egg', imageFileId })
  const gone = async (fileID, result) => {
    assert.equal((await result).success, false)
    assert.equal(cloud.files.has(fileID), false)
  }

  const mine = await receipt(JPG)
  assert.equal((await scan(mine, 'mate')).success, false)
  assert.ok(cloud.files.has(mine))
  const unreadable = await receipt(bad)
  await gone(unreadable, scan(unreadable))
  await gone(mine, scan(mine))
  const photo = await dish(bad)
  await gone(photo, save(photo))
  const avatarFileId = await upload(cloud, 'host', 'auth', bad, { extension: 'png' })
  await gone(avatarFileId, call(cloud, 'host', 'auth', 'updateProfile', { profile: { nickname: '小林', avatarFileId } }))

  const used = await dish(PNG)
  assert.equal((await save(used, 'mate')).success, false)
  assert.ok((await save(used)).success)
  const late = await dish(PNG)
  cloud.collections.get('app_settings').set('security', { ...settings, uploadsEnabled: false })
  await gone(late, save(late))
  assert.equal((await save(used)).success, false)
  assert.ok(cloud.files.has(used))
  cloud.collections.get('app_settings').set('security', settings)

  // Two requests for one picture: the slower one fails to read it after the first has already put it to use.
  const shared = await dish(PNG)
  const downloadFile = cloud.sdk.downloadFile
  let downloads = 0
  cloud.sdk.downloadFile = async (request) => {
    downloads += 1
    if (downloads > 1) return downloadFile(request)
    assert.ok((await save(shared)).success)
    return { fileContent: null }
  }
  assert.equal((await save(shared)).success, false)
  cloud.sdk.downloadFile = downloadFile
  assert.ok(cloud.files.has(shared))
})

test('全家同时扫小票也不会超出家庭额度；开关和配置随改随生效', async (t) => {
  freeze(t)
  const settings = { _id: 'security', ocrHouseholdDailyLimit: 3 }
  const cloud = createProductionCloud({ app_settings: [settings] })
  await family(cloud, 'host', 'mate')
  const files = []
  for (const openId of ['host', 'mate', 'host', 'mate', 'host']) files.push([openId, await upload(cloud, openId, 'kitchen', JPG, { kind: 'receipt', extension: 'jpg' })])
  const results = await Promise.all(files.map(([openId, fileID]) => call(cloud, openId, 'kitchen', 'scanReceipt', { fileID })))
  assert.equal(succeeded(results), 3)
  assert.ok(results.filter((result) => !result.success).every((result) => result.code === 'QUOTA_EXCEEDED'))

  const apply = (openId = 'host') => call(cloud, openId, 'kitchen', 'createUploadPath', { kind: 'recipe-image', extension: 'png' })
  const change = (changes) => cloud.collections.get('app_settings').set('security', { ...settings, ...changes })
  change({ uploadsEnabled: false })
  assert.equal((await apply()).code, 'FEATURE_DISABLED')
  change({ uploadGlobalDailyLimit: 5 })
  assert.equal((await apply()).code, 'QUOTA_EXCEEDED')
  change({ uploadGlobalDailyLimit: '很多' })
  assert.equal((await apply()).code, 'INVALID_SECURITY_CONFIG')
  change({})
  assert.ok((await apply()).success)
})

test('同一次同步重复提交只算一次，没有编号的不收', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  await signIn(cloud, 'host')
  const patch = { shoppingUpserts: [{ id: 'a', ingredientId: 'tomato', name: '西红柿', category: 'vegetable', purchaseQuantity: 1, unit: '个' }] }
  const send = (operationId) => call(cloud, 'host', 'kitchen', 'applyPatch', { patch, operationId })
  await call(cloud, 'host', 'kitchen', 'bootstrap')
  const version = () => cloud.rows('kitchen_states')[0].version
  const before = version()
  const results = await Promise.all([send('one'), send('one'), send('one')])
  assert.equal(succeeded(results), 3)
  assert.equal(version(), before + 1)
  assert.deepEqual([cloud.rows('kitchen_operations').length, cloud.rows('operation_logs').filter((log) => log.action === 'kitchen_updated').length], [1, 1])
  assert.equal((await send('')).success, false)
})

test('邀请：回复丢了可以重试；转让户主中途换了人就拒绝，始终只有一位户主', async (t) => {
  freeze(t)
  const cloud = createProductionCloud()
  const token = await family(cloud, 'host', 'mate', 'kid')
  cloud.collections.get('household_invites').get(token).status = 'exhausted'
  assert.ok((await call(cloud, 'mate', 'household', 'acceptInvite', { token })).success)
  await signIn(cloud, 'other')
  assert.equal((await call(cloud, 'other', 'household', 'acceptInvite', { token })).success, false)
  assert.match((await call(cloud, 'other', 'household', 'previewInvite', { token: { $ne: '' } })).message, /已失效/)

  // Another phone hands the household to mate after this request was checked, but before it is written.
  const members = cloud.collections.get('household_members')
  const transaction = cloud.transaction
  let started = 0
  cloud.transaction = function (callback) {
    started += 1
    if (started === 2) {
      members.set('host', { ...members.get('host'), role: 'member' })
      members.set('mate', { ...members.get('mate'), role: 'owner' })
    }
    return transaction.call(this, callback)
  }
  assert.match((await call(cloud, 'host', 'household', 'transferOwner', { memberOpenId: 'kid' })).message, /已不是户主/)
  const home = members.get('host').householdId
  assert.deepEqual(cloud.rows('household_members').filter((member) => member.householdId === home && member.role === 'owner').map((member) => member._id), ['mate'])
})
