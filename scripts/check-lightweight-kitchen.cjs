const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const memory = new Map()
global.wx = {
  getStorageSync: (key) => memory.get(key),
  setStorageSync: (key, value) => memory.set(key, value),
  removeStorageSync: (key) => memory.delete(key),
  showToast: () => {},
}

function loadCloudKitchenTestApi() {
  const filePath = path.resolve(__dirname, '../cloudfunctions/kitchen/index.js')
  const source = `${fs.readFileSync(filePath, 'utf8')}\nmodule.exports.__test__ = { applyPatchToState, buildReceiptCandidates, pantryContainsBatch, pantryContainsIngredient, sanitizeState, storageDefaultFor, isEssentialIngredient };`
  const fakeCollection = {}
  const fakeDb = { command: {}, collection: () => fakeCollection, runTransaction: async () => {} }
  const fakeCloud = { DYNAMIC_CURRENT_ENV: 'test', init: () => {}, database: () => fakeDb }
  const cloudModule = { exports: {} }
  const wrapper = vm.runInNewContext(`(function (require, module, exports) { ${source}\n})`, { console, Date, Math, Buffer, setTimeout, clearTimeout }, { filename: filePath })
  wrapper((name) => name === 'wx-server-sdk' ? fakeCloud : require(name.startsWith('.') ? path.join(path.dirname(filePath), name) : name), cloudModule, cloudModule.exports)
  return cloudModule.exports.__test__
}

const {
  buildStorageFields,
  calculateShelfLifeExpiryDate,
  effectiveUseByDate,
  storageAdviceCatalog,
  storageAdviceFor,
} = require('../utils/storage-advice')
const { store, __test__ } = require('../services/kitchen-store')
const { preferenceStore } = require('../services/preference-store')
const { effectiveReminderDate, expiringSummary } = require('../cloudfunctions/reminders/summary')
const cloudKitchen = loadCloudKitchenTestApi()

assert.strictEqual(storageAdviceCatalog.length, 55, '离线存放档案应包含55类食材')
storageAdviceCatalog.forEach((profile) => {
  assert(profile.source && profile.source.organization && profile.source.url && profile.source.reviewedAt, `${profile.id}必须保留来源机构、链接和复核日期`)
  const cloudProfile = cloudKitchen.storageDefaultFor(profile.names[0])
  assert(cloudProfile, `${profile.id}必须同步到云函数存放建议`)
  assert.strictEqual(cloudProfile.id, profile.id, `${profile.id}客户端与云函数ID必须一致`)
  assert.strictEqual(cloudProfile.method, profile.defaultMethod, `${profile.id}客户端与云函数默认存放方式必须一致`)
  assert.strictEqual(cloudProfile.days, profile.methods[profile.defaultMethod].minDays, `${profile.id}客户端与云函数建议天数必须一致`)
})
assert.strictEqual(storageAdviceFor('猪肉末').id, 'ground-meat', '肉馅不能误用整块猪肉时长')
assert.strictEqual(storageAdviceFor('蒜苗').id, 'garlic-sprout', '蒜苗应使用独立蒜苗档案，不能误套大蒜档案')
assert(storageAdviceFor('木耳').methods.room.tip.includes('米酵菌酸'), '木耳必须包含米酵菌酸安全提示')
assert.strictEqual(storageAdviceFor('可乐').methods.room.minDays, null, '可乐等预包装饮料不应编造通用保质天数')
assert.strictEqual(storageAdviceFor('熟米饭').id, 'cooked-rice', '熟米饭应与生米区分')
assert.strictEqual(storageAdviceFor('鱼豆腐'), null, '复合食品不能按名称片段误套期限')
assert.strictEqual(storageAdviceFor('鸡蛋豆腐'), null, '复合食品必须等到独立来源映射后再给期限')
assert.strictEqual(storageAdviceFor('鸡肉').methods.freezer.maxDays, 270, '鸡肉档案不能混入整鸡12个月的冷冻期限')
assert.strictEqual(storageAdviceFor('鱼').methods.fridge.maxDays, 3, '鱼类冷藏范围应与FoodSafety.gov冷藏表一致')
assert.strictEqual(storageAdviceFor('虾').methods.fridge.minDays, 3, '虾类冷藏范围应与FoodSafety.gov冷藏表一致')
assert.strictEqual(storageAdviceFor('虾').source.id, 'foodsafety-cold-storage-chart', '肉蛋水产应记录直接复核来源')
assert.strictEqual(buildStorageFields('西红柿', { stockedAt: '2026-08-30' }).recommendedUseBy, '', '西红柿成熟前常温不能编造固定天数')
assert.strictEqual(buildStorageFields('洋葱', { stockedAt: '2026-08-30', storageMethod: 'fridge' }).recommendedUseBy, '', '未记录整颗或切开状态时不能为冷藏洋葱套用具体天数')
assert.strictEqual(buildStorageFields('未知食材', { stockedAt: '2026-08-30' }).recommendedUseBy, '', '未知食材不能编造期限')
assert.strictEqual(calculateShelfLifeExpiryDate('2026-08-30', 10, 'day'), '2026-09-09', '按天保质期应跨月计算')
assert.strictEqual(calculateShelfLifeExpiryDate('2026-01-31', 1, 'month'), '2026-02-28', '按月保质期应收敛到目标月最后一天')
assert.strictEqual(calculateShelfLifeExpiryDate('2024-02-29', 1, 'year'), '2025-02-28', '按年保质期应处理闰日')
assert.strictEqual(calculateShelfLifeExpiryDate('2026-08-30', 0, 'day'), '', '保质时长必须为正整数')
assert.strictEqual(effectiveUseByDate({ labelExpiryDate: '2026-09-01', recommendedUseBy: '2026-09-03', expireDate: '2026-09-05' }), '2026-09-01', '包装日期必须优先')
assert.strictEqual(effectiveUseByDate({ expireDate: '2026-09-05' }), '2026-09-05', '旧到期日仍应继续参与提醒')

const recipeCatalog = fs.readFileSync(path.resolve(__dirname, '../database/recipes.import.json'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse)
const catalogIngredientNames = new Set(recipeCatalog.flatMap((recipe) => recipe.ingredients || []).filter((ingredient) => ingredient[2] !== 'seasoning').map((ingredient) => ingredient[1]))
const unmappedCatalogNames = Array.from(catalogIngredientNames).filter((name) => !storageAdviceFor(name))
assert.strictEqual(catalogIngredientNames.size, 59, '菜谱食材集合变化时必须同步复核首期档案和后续路线图')
assert.strictEqual(unmappedCatalogNames.length, 29, '路线图应保持29个未命中档案名称，另有6个宽泛映射待拆分')

const migrated = __test__.normalizeState({
  pantry: [{ id: 'legacy-salt', ingredientId: 'salt', name: '盐', category: 'seasoning', quantity: 0, unit: '瓶', location: 'room', expireDate: '2026-09-05', threshold: 1 }],
  shopping: [],
  selectedIds: [],
  servings: 2,
  version: 4,
})
assert.strictEqual(migrated.schemaVersion, 3, '旧状态应升级到schemaVersion 3')
assert.strictEqual(migrated.pantry[0].quantity, 0, '旧数量字段必须原样兼容，不能把0改成1')
assert.strictEqual(migrated.pantry[0].expireDate, '2026-09-05', '旧expireDate不能被删除')
assert.strictEqual(migrated.pantry[0].labelExpiryDate, '2026-09-05', '旧expireDate应非破坏性映射到包装日期')
assert.strictEqual(migrated.pantry[0].stockedAt, '', '未知的历史入库日期不能伪造成今天')
assert.strictEqual(migrated.pantry[0].recommendedUseBy, '', '未知历史入库日期时不能生成建议期限')

const cloudMigrated = cloudKitchen.sanitizeState({ pantry: [{ id: 'legacy-zero', ingredientId: 'tofu', name: '豆腐', category: 'other', quantity: 0, unit: '盒', location: 'fridge', expireDate: '2026-09-06' }], shopping: [], selectedIds: [], servings: 2, version: 9 })
assert.strictEqual(cloudMigrated.schemaVersion, 3, '云函数也必须升级旧状态版本')
assert.strictEqual(cloudMigrated.pantry[0].quantity, 0, '云函数不能改写旧数量0')
assert.strictEqual(cloudMigrated.pantry[0].labelExpiryDate, '2026-09-06', '云函数必须兼容旧expireDate')
assert.strictEqual(cloudMigrated.pantry[0].stockedAt, '', '云函数不能伪造历史入库日期')
assert.strictEqual(cloudMigrated.pantry[0].recommendedUseBy, '', '云函数不能为未知历史日期生成建议期限')
const cloudLightRecord = cloudKitchen.sanitizeState({ pantry: [{ id: 'new-light', ingredientId: 'tofu', name: '豆腐', category: 'other', stockedAt: '2026-08-30', storageMethod: 'fridge' }], shopping: [], selectedIds: [], servings: 2, version: 1 }).pantry[0]
assert(!Object.prototype.hasOwnProperty.call(cloudLightRecord, 'quantity'), '云函数不能给轻库存记录补造数量')
assert(!Object.prototype.hasOwnProperty.call(cloudLightRecord, 'threshold'), '云函数不能给轻库存记录补造低库存阈值')
assert.strictEqual(cloudKitchen.storageDefaultFor('鱼豆腐'), null, '云函数存放建议也必须使用精确映射')
assert.strictEqual(cloudKitchen.isEssentialIngredient(['garlic', '大蒜', 'vegetable', 1, '个']), false, '云函数菜谱匹配不能让葱姜蒜阻断能做状态')
const receiptCandidates = cloudKitchen.buildReceiptCandidates(['食用油 1瓶', '盐 1袋', '大蒜 2个', '鸡蛋 6个'])
assert(receiptCandidates.some((item) => item.name === '大蒜') && receiptCandidates.some((item) => item.name === '鸡蛋'), '小票识别应保留新鲜食材')
assert(receiptCandidates.every((item) => item.category !== 'seasoning'), '小票识别不能返回调味品入库候选')
assert.strictEqual(cloudKitchen.buildReceiptCandidates(['菜籽油 1瓶', '辣椒油 1瓶']).length, 0, '含蔬菜关键词的食用油也不能误收入库')
assert.strictEqual(cloudKitchen.pantryContainsIngredient([{ ingredientId: 'custom:蒜', name: '蒜', category: 'vegetable' }], { ingredientId: 'garlic', name: '大蒜' }), true, '云端采购入库应按同义食材名去重')
assert.strictEqual(cloudKitchen.pantryContainsIngredient([{ ingredientId: 'custom:马铃薯', name: '马铃薯', category: 'vegetable' }], { ingredientId: 'potato', name: '土豆' }), true, '云端采购入库应兼容常见别名')
assert.strictEqual(cloudKitchen.pantryContainsIngredient([{ ingredientId: 'tofu', name: '豆腐', category: 'other', labelExpiryDate: '2020-01-01', expiryReminderIgnored: true }], { ingredientId: 'tofu', name: '豆腐' }), false, '云端生成采购清单不能把继续保留的明确过期食材当作已有')

const fixedNow = new Date('2026-08-30T12:00:00+08:00').getTime()
assert.strictEqual(effectiveReminderDate({ labelExpiryDate: 'bad-date', recommendedUseBy: '2026-08-31', expireDate: '2026-08-29' }), '2026-08-29', '保质期提醒不应回退到建议食用期')
const reminder = expiringSummary([
  { ingredientId: 'egg', name: '鸡蛋', category: 'dairy', labelExpiryDate: '2026-09-05', recommendedUseBy: '2026-08-30' },
  { ingredientId: 'tofu', name: '豆腐', category: 'other', expireDate: '2026-08-29' },
  { ingredientId: 'salt', name: '盐', category: 'seasoning', labelExpiryDate: '2026-08-30' },
  { ingredientId: 'lettuce', name: '生菜', category: 'vegetable', recommendedUseBy: '2026-08-29' },
  { ingredientId: 'biscuit', name: '饼干', category: 'snack', labelExpiryDate: '2026-08-29', expiryReminderIgnored: true },
], 1, fixedNow)
assert.deepStrictEqual(reminder.names, ['豆腐'], '提醒必须兼容旧日期，并排除调味品、建议日期和已保留物品')
assert.strictEqual(reminder.expired, 1, '过期旧记录应继续计入提醒摘要')

const publicRecipe = {
  id: 'public-1',
  name: '鸡蛋豆腐',
  base: 2,
  time: 20,
  published: true,
  ingredients: [
    ['egg', '鸡蛋', 'dairy', 2, '个'],
    ['tofu', '豆腐', 'other', 1, '盒'],
    ['garlic', '大蒜', 'vegetable', 2, '瓣'],
    ['salt', '盐', 'seasoning', 2, '克'],
  ],
  steps: ['烹饪'],
}
const privateRecipe = { ...publicRecipe, id: 'private-1', name: '我家的鸡蛋豆腐', custom: true }
store.recipes = [publicRecipe, privateRecipe]
assert.strictEqual(store.resolveIngredientId('未映射鲜菜', 'vegetable'), 'custom:未映射鲜菜:count:个', '轻库存不保存单位时自定义食材ID必须保持稳定')
const customIdStore = new __test__.KitchenStore()
customIdStore.recipes = [publicRecipe]
customIdStore.state.pantry = [{ id: 'unknown-row', ingredientId: 'custom:未映射鲜菜:count:盒', name: '未映射鲜菜', category: 'vegetable', stockedAt: '2026-08-30', storageMethod: 'fridge' }]
customIdStore.reconcilePantryIngredientIds()
assert.strictEqual(customIdStore.state.pantry[0].ingredientId, 'custom:未映射鲜菜:count:盒', '轻库存不保存旧单位后不能反复改写已有自定义食材ID')
const legacyEditStore = new __test__.KitchenStore()
legacyEditStore.recipes = [publicRecipe]
legacyEditStore.persist = () => {}
legacyEditStore.state.pantry = [{ id: 'legacy-expiry', ingredientId: 'tofu', name: '豆腐', category: 'other', quantity: 1, unit: '盒', location: 'fridge', expireDate: '2026-09-06', labelExpiryDate: '2026-09-06' }]
legacyEditStore.savePantry({ name: '豆腐', quantity: 1, unit: '盒', category: 'other', storageMethod: 'fridge', stockedAt: '2026-08-30', labelExpiryDate: '' }, 'legacy-expiry')
assert.strictEqual(legacyEditStore.state.pantry[0].expireDate, '', '清空旧记录包装日期时必须同步清空兼容expireDate，避免下次读取复活')
assert.strictEqual(legacyEditStore.state.pantry[0].labelExpiryDate, '', '用户清空包装日期后新字段必须保持为空')
assert.strictEqual(legacyEditStore.state.pantry[0].quantity, 1, '编辑轻库存字段不能破坏旧数量数据')
store.state = {
  schemaVersion: 3,
  pantry: [
    { id: 'egg-row', ingredientId: 'egg', name: '鸡蛋', category: 'dairy', quantity: 1, unit: '个', stockedAt: '2026-08-30', storageMethod: 'fridge' },
    { id: 'salt-row', ingredientId: 'salt', name: '盐', category: 'seasoning', quantity: 1, unit: '瓶', expireDate: '2026-09-01' },
  ],
  shopping: [{ id: 'manual-shopping-chilli', ingredientId: 'chilli', name: '辣椒', category: 'vegetable', unit: '个', requiredQuantity: 1, purchaseQuantity: 1, sources: ['手动添加'], checked: false }],
  selectedIds: ['public-1'],
  servings: 2,
  version: 1,
}
store.localBaseline = JSON.parse(JSON.stringify(store.state))

assert.deepStrictEqual(store.pantryView('all').pantry.map((item) => item.id), ['egg-row'], '历史调味品应隐藏但不删除')
assert.deepStrictEqual(store.recipesView('all', '', 'public').recipes.map((item) => item.id), ['public-1'], '精选菜谱不能混入私房菜')
assert.deepStrictEqual(store.recipesView('all', '', 'private').recipes.map((item) => item.id), ['private-1'], '私房菜类型应保持家庭菜谱隔离')
assert.strictEqual(store.recipesView('all', '', 'public').recipes[0].ready, false, '缺少主要食材时不能标记为能做')

store.state.pantry.push({ id: 'tofu-overdue', ingredientId: 'tofu', name: '豆腐', category: 'other', quantity: 0, unit: '盒', recommendedUseBy: '2020-01-01', storageMethod: 'fridge' })
assert.strictEqual(store.recipesView('all', '', 'public').recipes[0].ready, true, '能做状态只判断主要食材有无，建议日期不能把记录变成不存在')
store.state.pantry.pop()
store.state.pantry.push({ id: 'tofu-expired', ingredientId: 'tofu', name: '豆腐', category: 'other', quantity: 1, unit: '盒', labelExpiryDate: '2020-01-01', expiryReminderIgnored: true, storageMethod: 'fridge' })
assert.strictEqual(store.recipesView('all', '', 'public').recipes[0].ready, false, '继续保留的明确过期食材不能让菜谱保持可做状态')

const expiryStore = new __test__.KitchenStore()
let expiryPersistCount = 0
expiryStore.persist = () => { expiryPersistCount += 1 }
expiryStore.state.pantry = [
  { id: 'expired-clear', ingredientId: 'cake', name: '蛋糕', category: 'snack', labelExpiryDate: '2020-01-01' },
  { id: 'expired-retained', ingredientId: 'biscuit', name: '饼干', category: 'snack', labelExpiryDate: '2020-01-01', expiryReminderIgnored: true },
  { id: 'advice-only', ingredientId: 'lettuce', name: '生菜', category: 'vegetable', recommendedUseBy: '2020-01-01' },
]
assert.strictEqual(expiryStore.pantryView('all').expiredCount, 1, '只有未保留且明确过期的物品可一键清空')
assert.strictEqual(expiryStore.clearExpiredPantry(), 1, '一键清空应只删除可处理的明确过期物品')
assert.strictEqual(expiryPersistCount, 1, '一键清空应作为一次状态提交')
assert.deepStrictEqual(expiryStore.state.pantry.map((item) => item.id).sort(), ['advice-only', 'expired-retained'], '一键清空必须保留建议日期和已保留物品')
expiryStore.state.pantry.push({ id: 'expired-keep', ingredientId: 'chips', name: '薯片', category: 'snack', labelExpiryDate: '2020-01-01' })
assert.strictEqual(expiryStore.retainExpiredPantry('expired-keep'), true, '明确过期物品应支持继续保留')
assert.strictEqual(expiryStore.pantryView('all').expiredCount, 0, '继续保留后不应再出现在过期处理数量中')
expiryStore.savePantry({ name: '薯片', quantity: 2, unit: '盒', category: 'snack', storageMethod: 'room', stockedAt: '2026-08-30', productionDate: '2026-08-30', shelfLifeValue: '1', shelfLifeUnit: 'year' }, 'expired-keep')
assert.strictEqual(expiryStore.findPantry('expired-keep').expiryReminderIgnored, false, '修改保质期后必须恢复提醒')

const snackState = cloudKitchen.sanitizeState({ pantry: [{ id: 'snack-row', ingredientId: 'biscuit', name: '饼干', category: 'snack', productionDate: '2026-01-31', shelfLifeValue: 1, shelfLifeUnit: 'month' }] })
assert.strictEqual(snackState.pantry[0].category, 'snack', '云函数必须接受零食分类')
assert.strictEqual(snackState.pantry[0].labelExpiryDate, '2026-02-28', '云函数必须按自然日历复算保质期')
assert.strictEqual(cloudKitchen.buildReceiptCandidates(['巧克力饼干 1盒'])[0].category, 'snack', '小票识别应把常见零食归入零食类')

const pantryBatchStore = new __test__.KitchenStore()
pantryBatchStore.persist = () => {}
pantryBatchStore.savePantry({ name: '饼干', quantity: 2.5, unit: '盒', category: 'snack', storageMethod: 'room', stockedAt: '2026-08-29' })
pantryBatchStore.savePantry({ name: '饼干', quantity: 1, unit: '盒', category: 'snack', storageMethod: 'room', stockedAt: '2026-08-30' })
assert.strictEqual(pantryBatchStore.state.pantry.length, 2, '同一种食材不同入库日期必须保留为两个批次')
assert.strictEqual(pantryBatchStore.metrics().total, 2, '食材统计应按批次计数')
assert.deepStrictEqual(pantryBatchStore.pantryView('all').pantry.map((item) => item.stockedAt), ['2026-08-29', '2026-08-30'], '同状态食材应优先展示更早入库的批次')
assert.strictEqual(pantryBatchStore.pantryView('all').pantry[0].amountText, '2.5盒', '食材列表必须展示当前批次的数量和单位')
assert.throws(() => pantryBatchStore.savePantry({ name: '饼干', quantity: 3, unit: '盒', category: 'snack', storageMethod: 'room', stockedAt: '2026-08-30' }), /已有一条入库记录|已入库/, '同一种食材同一天仍应避免重复入库')
assert.strictEqual(cloudKitchen.pantryContainsBatch(pantryBatchStore.state.pantry, { ingredientId: 'custom:饼干:count:个', name: '饼干' }, '2026-08-29'), true, '云端应识别同日期同食材批次')
assert.strictEqual(cloudKitchen.pantryContainsBatch(pantryBatchStore.state.pantry, { ingredientId: 'custom:饼干:count:个', name: '饼干' }, '2026-08-31'), false, '云端不应把不同日期视为同一批次')

preferenceStore.data.hiddenIds = ['private-1']
assert.deepStrictEqual(store.recipesView('all', '', 'private').recipes.map((item) => item.id), ['private-1'], '私房菜即使曾被减少推荐也必须保持可管理')
preferenceStore.data.hiddenIds = []

store.generateShopping()
assert.deepStrictEqual(store.state.shopping.map((item) => item.name).sort(), ['豆腐', '辣椒'], '生成清单只复制缺少的主要食材，并保留手工项')

const pantryBeforeCooking = JSON.stringify(store.state.pantry)
store.applyCookSelected([publicRecipe])
assert.strictEqual(JSON.stringify(store.state.pantry), pantryBeforeCooking, '记为做过不能修改食材记录')
assert.deepStrictEqual(store.state.selectedIds, [], '记为做过应清空本次选菜')

store.state.shopping = [
  { id: 'buy-tofu', ingredientId: 'tofu', name: '豆腐', category: 'other', unit: '盒', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true },
  { id: 'buy-salt', ingredientId: 'salt', name: '盐', category: 'seasoning', unit: '袋', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true },
]
const noImportPantry = JSON.stringify(store.state.pantry)
store.completePurchase()
assert.strictEqual(JSON.stringify(store.state.pantry), noImportPantry, '缺省完成采购不能自动入库')

store.state.shopping = [
  { id: 'buy-tofu-2', ingredientId: 'tofu', name: '豆腐', category: 'other', unit: '盒', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true },
  { id: 'buy-salt-2', ingredientId: 'salt', name: '盐', category: 'seasoning', unit: '袋', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true },
]
const result = store.completePurchase({ addToPantry: true })
assert.strictEqual(result.added, 1, '显式入库应跳过调味品')
assert(store.state.pantry.some((item) => item.ingredientId === 'tofu' && item.storageAdviceId === 'tofu'), '新食材应自动套用存放档案')

store.state.shopping = [{ id: 'buy-tofu-again', ingredientId: 'custom:豆腐:count', name: '豆腐', category: 'other', unit: '个', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true }]
assert.strictEqual(store.completePurchase({ addToPantry: true }).added, 0, '同名食材再次采购时应跳过重复入库')

const atomicStore = new __test__.KitchenStore()
atomicStore.recipes = [publicRecipe]
atomicStore.state.shopping = [{ id: 'atomic-buy', ingredientId: 'tofu', name: '豆腐', category: 'other', unit: '盒', requiredQuantity: 1, purchaseQuantity: 1, sources: [], checked: true }]
let atomicPersistCount = 0
atomicStore.persist = () => { atomicPersistCount += 1 }
atomicStore.completePurchase({ addToPantry: true })
assert.strictEqual(atomicPersistCount, 1, '加入食材并清除必须作为一次本地状态提交，避免中间态同步')
assert.strictEqual(atomicStore.state.pantry.length, 1, '原子采购完成应同时加入食材')
assert.strictEqual(atomicStore.state.shopping.length, 0, '原子采购完成应同时清除已购项')
assert.strictEqual(atomicStore.state.pantry[0].quantity, 1, '采购入库必须保存购买数量')
assert.strictEqual(atomicStore.state.pantry[0].unit, '盒', '采购入库必须保存购买单位')
assert(!Object.prototype.hasOwnProperty.call(atomicStore.state.pantry[0], 'unitWeight'), '新食材记录不能再写单位估重')
assert(!Object.prototype.hasOwnProperty.call(atomicStore.state.pantry[0], 'threshold'), '新食材记录不能再写低库存阈值')

const concurrencyBase = __test__.normalizeState({ pantry: [{ id: 'base-food', ingredientId: 'egg', name: '鸡蛋', category: 'dairy', quantity: 1, unit: '个' }], shopping: [], selectedIds: [], servings: 2, version: 1 })
const localAfter = __test__.normalizeState({ ...concurrencyBase, shopping: [{ id: 'manual-shopping-rice', ingredientId: 'rice', name: '大米', category: 'staple', unit: '千克', requiredQuantity: 1, purchaseQuantity: 1, sources: ['手动添加'], checked: false }] })
const localPatch = __test__.buildStatePatch(concurrencyBase, localAfter)
const remoteAfter = __test__.normalizeState({ ...concurrencyBase, pantry: concurrencyBase.pantry.concat({ id: 'family-food', ingredientId: 'tomato', name: '西红柿', category: 'vegetable', quantity: 1, unit: '个' }), version: 2 })
const concurrentResult = __test__.applyStatePatch(remoteAfter, localPatch)
assert(concurrentResult.pantry.some((item) => item.id === 'family-food'), '家庭成员新增的食材不能被本地清单修改覆盖')
assert(concurrentResult.shopping.some((item) => item.id === 'manual-shopping-rice'), '本地清单修改应合并到最新家庭状态')

const localSelectionState = __test__.normalizeState({ ...concurrencyBase, selectedIds: ['public-1'] })
const localSelectionPatch = __test__.buildStatePatch(concurrencyBase, localSelectionState)
const remoteSelectionState = __test__.normalizeState({ ...concurrencyBase, selectedIds: ['private-1'], version: 2 })
const mergedSelection = __test__.applyStatePatch(remoteSelectionState, localSelectionPatch)
assert.deepStrictEqual(new Set(mergedSelection.selectedIds), new Set(['public-1', 'private-1']), '家庭成员同时选菜时应合并增量而不是整组覆盖')

const deselectPatch = __test__.buildStatePatch(localSelectionState, concurrencyBase)
const collapsedSelectionPatch = __test__.mergeStatePatches(localSelectionPatch, deselectPatch)
assert.deepStrictEqual(collapsedSelectionPatch.selectedAdds, [], '离线先选后取消不应残留新增操作')
assert.deepStrictEqual(collapsedSelectionPatch.selectedDeletes, ['public-1'], '离线最终取消应保留删除意图')

const cloudSelectionResult = cloudKitchen.applyPatchToState(remoteSelectionState, { pantryUpserts: [], pantryDeletes: [], shoppingUpserts: [], shoppingDeletes: [], selectedAdds: ['public-1'], selectedDeletes: [] })
assert.deepStrictEqual(new Set(Array.from(cloudSelectionResult.selectedIds)), new Set(['public-1', 'private-1']), '云函数事务也必须合并家庭成员的选菜增量')

const bindingPairs = [
  ['pages/home/index.wxml', 'pages/home/index.js'],
  ['pages/pantry/index.wxml', 'pages/pantry/index.js'],
  ['pages/recipes/index.wxml', 'pages/recipes/index.js'],
  ['pages/shopping/index.wxml', 'pages/shopping/index.js'],
  ['pages/family/index.wxml', 'pages/family/index.js'],
  ['components/recipe-card/index.wxml', 'components/recipe-card/index.js'],
  ['custom-tab-bar/index.wxml', 'custom-tab-bar/index.js'],
]
bindingPairs.forEach(([markupPath, scriptPath]) => {
  const markup = fs.readFileSync(path.resolve(__dirname, '..', markupPath), 'utf8')
  const script = fs.readFileSync(path.resolve(__dirname, '..', scriptPath), 'utf8')
  const handlers = Array.from(markup.matchAll(/(?:bind|catch)(?::|[a-z]+)="([A-Za-z0-9_]+)"/g), (match) => match[1])
  handlers.forEach((handler) => assert(new RegExp(`\\b${handler}\\s*\\(`).test(script), `${markupPath}绑定了不存在的处理函数${handler}`))
})
const appConfig = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'))
assert.strictEqual(appConfig.tabBar.list.find((item) => item.pagePath === 'pages/pantry/index').text, '食材', '底部导航不应继续显示“库存”')
appConfig.pages.forEach((pagePath) => {
  ;['js', 'json', 'wxml', 'wxss'].forEach((extension) => assert(fs.existsSync(path.resolve(__dirname, `../${pagePath}.${extension}`)), `${pagePath}缺少.${extension}文件`))
})
const flowCopy = ['pages/home/index.wxml', 'pages/pantry/index.wxml', 'pages/recipes/index.wxml', 'pages/shopping/index.wxml'].map((file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')).join('\n')
;['待补货', '确认扣减', '完成做菜', '库存预警值'].forEach((legacyCopy) => assert(!flowCopy.includes(legacyCopy), `主流程仍残留旧文案：${legacyCopy}`))
assert(!flowCopy.includes('餐谱'), '主流程应统一使用“菜谱/私房菜”术语')
const readme = fs.readFileSync(path.resolve(__dirname, '../README.md'), 'utf8')
;['做菜扣减', '撤销扣减', '库存快捷加减', '同步采购清单', '采购清单按数量扣减'].forEach((legacyCopy) => assert(!readme.includes(legacyCopy), `README仍残留旧流程：${legacyCopy}`))
const pantryPageScript = fs.readFileSync(path.resolve(__dirname, '../pages/pantry/index.js'), 'utf8')
assert(pantryPageScript.includes('option.id === form.storageMethod'), '编辑食材记录时必须按storageMethod显示存放方式')
const pantryPageMarkup = fs.readFileSync(path.resolve(__dirname, '../pages/pantry/index.wxml'), 'utf8')
assert(!pantryPageMarkup.includes('编辑 ›'), '食材列表不应显示编辑按钮文案')
assert(pantryPageMarkup.includes('item.stockedAtText'), '食材列表必须展示入库日期')
assert(pantryPageMarkup.includes('item.amountText'), '食材列表必须展示当前批次数量')
assert(pantryPageMarkup.includes('form.quantity'), '食材表单必须允许录入数量')
const recipesPageScript = fs.readFileSync(path.resolve(__dirname, '../pages/recipes/index.js'), 'utf8')
const cookHandler = recipesPageScript.slice(recipesPageScript.indexOf('async cookSelected()'), recipesPageScript.indexOf('// Enables WeChat forwarding'))
assert(cookHandler.indexOf('await preferenceStore.recordCooking') < cookHandler.indexOf('store.applyCookSelected'), '记为做过必须先确认历史写入，再清空本次选菜')
assert(cookHandler.includes('记录失败，本次选菜已保留'), '记录失败时必须明确保留本次选菜')
const reminderCopy = fs.readFileSync(path.resolve(__dirname, '../pages/reminders/index.wxml'), 'utf8')
assert(reminderCopy.includes('建议日期仅作存放参考，不构成安全保证'), '提醒页必须避免把建议食用期表述为安全保证')
assert(!reminderCopy.includes('临期和过期食材'), '提醒页不能把建议食用期统一表述为过期')

console.log('lightweight kitchen checks passed')
