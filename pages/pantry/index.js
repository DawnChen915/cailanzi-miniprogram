const { store, categories, managedCategoryOrder, units, locationOptions, dateAfter, quickPantryItems } = require('../../services/kitchen-store')
const { calculateShelfLifeExpiryDate, todayText } = require('../../utils/storage-advice')
const { authStore } = require('../../services/auth-store')
const { callCloud, getErrorMessage } = require('../../utils/cloud')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

function emptyForm() {
  return { name: '', quantity: '1', unit: '个', category: 'vegetable', storageMethod: 'fridge', stockedAt: todayText(), productionDate: '', shelfLifeValue: '', shelfLifeUnit: 'day', labelExpiryDate: '', legacyExpiryDate: '' }
}

const shelfLifeUnitOptions = [
  { id: 'day', label: '天' },
  { id: 'month', label: '个月' },
  { id: 'year', label: '年' },
]

const pantrySortOptions = [
  { id: 'status', label: '按状态排序' },
  { id: 'newest', label: '最新入库' },
  { id: 'oldest', label: '最早入库' },
  { id: 'name', label: '按名称排序' },
]

function chooseReceiptImage() {
  return new Promise((resolve, reject) => {
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: (res) => resolve(res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath),
        fail: reject,
      })
      return
    }
    wx.chooseImage({
      count: 1,
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => resolve(res.tempFilePaths && res.tempFilePaths[0]),
      fail: reject,
    })
  })
}

// Returns a smaller local image path for OCR upload; falls back to the original path.
function compressReceiptImage(filePath) {
  if (!wx.compressImage || !filePath) return Promise.resolve(filePath)
  return new Promise((resolve) => {
    wx.compressImage({
      src: filePath,
      quality: 62,
      success: (res) => resolve(res.tempFilePath || filePath),
      fail: () => resolve(filePath),
    })
  })
}

// Reads local image size so oversized receipt photos can be rejected before upload.
function getReceiptFileSize(filePath) {
  if (!wx.getFileInfo || !filePath) return Promise.resolve(0)
  return new Promise((resolve) => {
    wx.getFileInfo({
      filePath,
      success: (res) => resolve(res.size || 0),
      fail: () => resolve(0),
    })
  })
}

// Rejects clearly unsupported album images before uploading; server still verifies file bytes.
function assertReceiptImagePath(filePath) {
  const extension = (String(filePath || '').match(/\.([a-z0-9]+)(?:\?|$)/i) || [])[1]
  if (extension && ['webp', 'gif', 'bmp', 'heic', 'heif'].includes(extension.toLowerCase())) throw new Error('暂只支持 JPG 或 PNG 小票图片')
}

// Requests a caller-scoped path from the server, then uploads one temporary receipt image for OCR.
async function uploadReceiptImage(filePath) {
  if (!wx.cloud || !filePath) return Promise.reject(new Error('当前微信基础库不支持云开发'))
  const extension = (filePath.match(/\.(png|jpg|jpeg)$/i) || [])[1] || 'jpg'
  const issued = await callCloud('kitchen', 'createUploadPath', { kind: 'receipt', extension })
  if (!issued || !issued.cloudPath) throw new Error('无法创建安全的小票上传路径')
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath: issued.cloudPath,
      filePath,
      success: ({ fileID }) => resolve(fileID),
      fail: reject,
    })
  })
}

// Best-effort cleanup for temporary receipt uploads; OCR should not retain receipt images.
function deleteReceiptImage(fileID) {
  if (!fileID || !wx.cloud || !wx.cloud.deleteFile) return
  wx.cloud.deleteFile({
    fileList: [fileID],
    fail: () => {},
  })
}

// Adds UI labels to OCR candidates without changing the cloud function contract.
function labelCandidate(candidate) {
  const category = categories[candidate.category] || categories.other
  const location = locationOptions.find((option) => option.id === candidate.location) || locationOptions[0]
  const quantity = Number(candidate.quantity)
  return {
    ...candidate,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    unit: units.includes(candidate.unit) ? candidate.unit : '个',
    checked: candidate.category === 'seasoning' ? false : Boolean(candidate.checked),
    excludedFromPantry: candidate.category === 'seasoning',
    categoryLabel: category.label,
    locationLabel: location.label,
    confidenceText: candidate.reviewTip || (candidate.confidence === 'high' ? '识别较明确' : '需要确认'),
    reviewClass: candidate.confidence === 'high' ? '' : 'reviewing',
  }
}

function quotaText(debug) {
  const quota = debug && debug.quota
  if (!quota || !quota.limit) return ''
  return `今日小票识别 ${quota.used}/${quota.limit} 次`
}

// Converts OCR marketplace errors into actionable copy while preserving unknown cloud errors for diagnosis.
function receiptScanErrorMessage(error) {
  const message = getErrorMessage(error)
  if (/101003|not enough market quota/i.test(message)) return '小票识别额度已用完，请联系管理员补充 OCR 调用额度后再试'
  if (/openapi\.ocr\.printedText/i.test(message)) return '小票文字识别服务暂不可用，请稍后再试'
  return message
}

function invalidReceiptCandidate(item) {
  const name = String(item && item.name || '').trim()
  if (!name) return '请补全食材名称'
  const quantity = Number(item && item.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) return `请检查${name}的入库数量`
  return ''
}

function storageFormState(form) {
  const calculatedExpiryDate = calculateShelfLifeExpiryDate(form.productionDate, Number(form.shelfLifeValue), form.shelfLifeUnit)
  const labelExpiryDate = calculatedExpiryDate || form.legacyExpiryDate || ''
  const nextForm = { ...form, labelExpiryDate }
  const suggestion = store.storageSuggestion(nextForm.name, nextForm)
  return {
    form: { ...nextForm, storageMethod: suggestion.storageMethod, stockedAt: suggestion.stockedAt },
    formLocationLabel: (locationOptions.find((option) => option.id === suggestion.storageMethod) || locationOptions[0]).label,
    formStorageAdvice: suggestion.view,
    formRecommendedUseBy: suggestion.recommendedUseBy,
    formExpiryDate: calculatedExpiryDate,
    formUnitLabel: units.includes(nextForm.unit) ? nextForm.unit : '个',
    formShelfLifeUnitLabel: (shelfLifeUnitOptions.find((option) => option.id === nextForm.shelfLifeUnit) || shelfLifeUnitOptions[0]).label,
  }
}

function editedReceiptFields(index, fields = {}) {
  return {
    ...fields,
    [`receiptCandidates[${index}].confidenceText`]: '已手动调整',
    [`receiptCandidates[${index}].reviewClass`]: '',
  }
}

Page({
  data: {
    headerPaddingTop: 96,
    pantryFilter: 'all',
    pantrySort: 'status',
    pantrySortIndex: 0,
    pantrySortLabel: pantrySortOptions[0].label,
    pantrySortOptions,
    categoryFilters: [],
    pantry: [],
    modalOpen: false,
    modalTitle: '添加食材',
    editingPantryId: '',
    form: emptyForm(),
    formStorageAdvice: {},
    formRecommendedUseBy: '',
    formExpiryDate: '',
    quickSetupOpen: false,
    quickItems: quickPantryItems.map((item) => ({ ...item, checked: false })),
    quickSelectedCount: 0,
    receiptModalOpen: false,
    receiptCandidates: [],
    receiptSelectedCount: 0,
    receiptAllSelected: false,
    receiptRawLines: [],
    receiptRawTitle: '识别到的文字',
    receiptRawOpen: false,
    receiptQuotaText: '',
    scanningReceipt: false,
    savingReceipt: false,
    formCategoryLabel: '蔬菜',
    formLocationLabel: '冷藏',
    formUnitLabel: '个',
    categoryOptions: managedCategoryOrder.map((id) => ({ id, label: categories[id].label })),
    unitOptions: units,
    shelfLifeUnitOptions,
    formShelfLifeUnitLabel: '天',
    locationLabels: locationOptions.map((option) => option.label),
    dateMinimum: '2020-01-01',
    dateMaximum: dateAfter(3650),
  },

  onLoad() {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
    store.init()
    this.refresh()
  },

  onShow() {
    store.init()
    this.refresh()
    if (store.consumeAddRequest()) this.openAdd()
    if (store.consumeReceiptScanRequest()) this.scanReceipt()
    if (store.consumeQuickSetupRequest()) this.openQuickSetup()
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
  },

  refresh() {
    const view = store.pantryView(this.data.pantryFilter, this.data.pantrySort)
    this.setData(view)
    updateTabBar(this, 1, view.metrics.shopping)
  },

  setReceiptCandidates(receiptCandidates) {
    const receiptSelectedCount = receiptCandidates.filter((item) => item.checked).length
    this.setData({
      receiptCandidates,
      receiptSelectedCount,
      receiptAllSelected: Boolean(receiptCandidates.length && receiptSelectedCount === receiptCandidates.length),
    })
  },

  filterPantry(event) {
    const pantryFilter = event.currentTarget.dataset.id
    this.setData({ pantryFilter }, () => this.refresh())
  },

  pickPantrySort(event) {
    const pantrySortIndex = Number(event.detail.value)
    const option = pantrySortOptions[pantrySortIndex] || pantrySortOptions[0]
    this.setData({ pantrySort: option.id, pantrySortIndex, pantrySortLabel: option.label }, () => this.refresh())
  },

  async openAdd() {
    if (!await authStore.requirePermission('kitchen:write')) return
    this.setTabBarHidden(true)
    this.setData({ modalOpen: true, modalTitle: '添加食材', editingPantryId: '', formCategoryLabel: '蔬菜', ...storageFormState(emptyForm()) })
  },

  async openQuickSetup() {
    if (!await authStore.requirePermission('kitchen:write')) return
    this.setTabBarHidden(true)
    this.setData({
      quickSetupOpen: true,
      quickItems: quickPantryItems.map((item) => ({ ...item, checked: false })),
      quickSelectedCount: 0,
    })
  },

  closeQuickSetup() {
    this.setData({ quickSetupOpen: false })
    this.setTabBarHidden(false)
  },

  toggleQuickItem(event) {
    const id = event.currentTarget.dataset.id
    const quickItems = this.data.quickItems.map((item) => item.id === id ? { ...item, checked: !item.checked } : item)
    this.setData({ quickItems, quickSelectedCount: quickItems.filter((item) => item.checked).length })
  },

  confirmQuickSetup() {
    try {
      const ids = this.data.quickItems.filter((item) => item.checked).map((item) => item.id)
      const count = store.quickSetupPantry(ids)
      this.closeQuickSetup()
      wx.showToast({ title: `已加入 ${count} 种食材`, icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  async scanReceipt() {
    if (this.data.scanningReceipt || this.data.savingReceipt) return
    if (!await authStore.requirePermission('kitchen:write')) return
    let fileID = ''
    try {
      const filePath = await chooseReceiptImage()
      if (!filePath) return
      assertReceiptImagePath(filePath)
      this.setData({ scanningReceipt: true })
      wx.showLoading({ title: '正在识别', mask: true })
      const compressedPath = await compressReceiptImage(filePath)
      const imageSize = await getReceiptFileSize(compressedPath)
      if (imageSize > 2 * 1024 * 1024) throw new Error('图片仍然过大，请靠近小票重新拍照')
      fileID = await uploadReceiptImage(compressedPath)
      const result = await callCloud('kitchen', 'scanReceipt', { fileID })
      const receiptCandidates = (result.candidates || []).map(labelCandidate)
      this.setTabBarHidden(true)
      this.setData({
        receiptModalOpen: true,
        receiptRawLines: result.lines || [],
        receiptRawTitle: result.lines && result.lines.length ? `识别到的文字 ${result.lines.length} 行` : '识别到的文字',
        receiptRawOpen: false,
        receiptQuotaText: quotaText(result.debug),
      })
      this.setReceiptCandidates(receiptCandidates)
      if (!receiptCandidates.length) wx.showToast({ title: '未识别到食材', icon: 'none' })
    } catch (error) {
      const message = receiptScanErrorMessage(error)
      if (!/cancel/i.test(message)) {
        wx.showModal({ title: '小票识别失败', content: message, showCancel: false, confirmText: '知道了' })
      }
    } finally {
      deleteReceiptImage(fileID)
      this.setData({ scanningReceipt: false })
      wx.hideLoading()
    }
  },

  closeReceiptModal(options = {}) {
    if (this.data.savingReceipt && !options.force) return
    this.setData({ receiptModalOpen: false, receiptRawLines: [], receiptRawTitle: '识别到的文字', receiptRawOpen: false, receiptQuotaText: '' })
    this.setReceiptCandidates([])
    this.setTabBarHidden(false)
  },

  // Keeps verbose OCR output out of the main editing flow until the user needs to inspect it.
  toggleReceiptRaw() {
    this.setData({ receiptRawOpen: !this.data.receiptRawOpen })
  },

  toggleReceiptCandidate(event) {
    const index = Number(event.currentTarget.dataset.index)
    const item = this.data.receiptCandidates[index]
    if (!item) return
    if (item.excludedFromPantry) return wx.showToast({ title: '调味品不纳入食材管理', icon: 'none' })
    const receiptCandidates = this.data.receiptCandidates.slice()
    receiptCandidates[index] = { ...item, checked: !item.checked }
    this.setReceiptCandidates(receiptCandidates)
  },

  toggleAllReceiptCandidates() {
    if (!this.data.receiptCandidates.length) return
    const managedItems = this.data.receiptCandidates.filter((item) => !item.excludedFromPantry)
    const checked = !managedItems.length || !managedItems.every((item) => item.checked)
    this.setReceiptCandidates(this.data.receiptCandidates.map((item) => ({ ...item, checked: item.excludedFromPantry ? false : checked })))
  },

  addReceiptCandidate() {
    const category = categories.other
    const location = locationOptions[0]
    const receiptCandidates = this.data.receiptCandidates.concat({
      id: `manual-${Date.now()}`,
      rawText: '手动补录',
      name: '',
      quantity: 1,
      unit: '个',
      category: 'other',
      categoryLabel: category.label,
      location: location.id,
      locationLabel: location.label,
      checked: true,
      confidence: 'manual',
      confidenceText: '手动补录',
      reviewClass: '',
      excludedFromPantry: false,
    })
    this.setReceiptCandidates(receiptCandidates)
  },

  removeReceiptCandidate(event) {
    const index = Number(event.currentTarget.dataset.index)
    if (!this.data.receiptCandidates[index]) return
    this.setReceiptCandidates(this.data.receiptCandidates.filter((_, itemIndex) => itemIndex !== index))
  },

  inputReceiptCandidate(event) {
    const index = Number(event.currentTarget.dataset.index)
    const field = event.currentTarget.dataset.field
    if (!this.data.receiptCandidates[index] || !field) return
    const updates = { [`receiptCandidates[${index}].${field}`]: event.detail.value }
    if (field === 'name') {
      const suggestion = store.suggestPantryDefaults(event.detail.value)
      if (suggestion) {
        const location = locationOptions.find((option) => option.id === suggestion.location) || locationOptions[0]
        updates[`receiptCandidates[${index}].category`] = suggestion.category
        updates[`receiptCandidates[${index}].categoryLabel`] = categories[suggestion.category].label
        updates[`receiptCandidates[${index}].location`] = location.id
        updates[`receiptCandidates[${index}].locationLabel`] = location.label
        updates[`receiptCandidates[${index}].unit`] = units.includes(suggestion.unit) ? suggestion.unit : '个'
        updates[`receiptCandidates[${index}].excludedFromPantry`] = suggestion.category === 'seasoning'
        if (suggestion.category === 'seasoning') updates[`receiptCandidates[${index}].checked`] = false
      }
    }
    this.setData(editedReceiptFields(index, updates))
  },

  pickReceiptCategory(event) {
    const index = Number(event.currentTarget.dataset.index)
    const option = this.data.categoryOptions[event.detail.value]
    if (!this.data.receiptCandidates[index] || !option) return
    const location = ['meat', 'aquatic'].includes(option.id) ? 'freezer' : ['seasoning', 'staple', 'herb'].includes(option.id) ? 'room' : 'fridge'
    const locationOption = locationOptions.find((item) => item.id === location) || locationOptions[0]
    this.setData(editedReceiptFields(index, {
      [`receiptCandidates[${index}].category`]: option.id,
      [`receiptCandidates[${index}].categoryLabel`]: option.label,
      [`receiptCandidates[${index}].location`]: locationOption.id,
      [`receiptCandidates[${index}].locationLabel`]: locationOption.label,
      [`receiptCandidates[${index}].excludedFromPantry`]: false,
    }))
  },

  pickReceiptLocation(event) {
    const index = Number(event.currentTarget.dataset.index)
    const option = locationOptions[event.detail.value]
    if (!this.data.receiptCandidates[index] || !option) return
    this.setData(editedReceiptFields(index, {
      [`receiptCandidates[${index}].location`]: option.id,
      [`receiptCandidates[${index}].locationLabel`]: option.label,
    }))
  },

  pickReceiptUnit(event) {
    const index = Number(event.currentTarget.dataset.index)
    const unit = units[event.detail.value]
    if (!this.data.receiptCandidates[index] || !unit) return
    this.setData(editedReceiptFields(index, { [`receiptCandidates[${index}].unit`]: unit }))
  },

  async confirmReceiptPantry() {
    if (this.data.savingReceipt) return
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      const items = this.data.receiptCandidates.filter((item) => item.checked)
      if (!items.length) {
        wx.showToast({ title: '请先选择食材', icon: 'none' })
        return
      }
      const invalidMessage = items.map(invalidReceiptCandidate).find(Boolean)
      if (invalidMessage) {
        wx.showToast({ title: invalidMessage, icon: 'none' })
        return
      }
      this.setData({ savingReceipt: true })
      const count = store.batchSavePantry(items)
      this.closeReceiptModal({ force: true })
      wx.showToast({ title: count ? `已加入 ${count} 种食材` : '没有新增食材', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '入库失败', icon: 'none' })
    } finally {
      this.setData({ savingReceipt: false })
    }
  },

  async openEdit(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const item = store.findPantry(event.currentTarget.dataset.id)
    if (!item) return wx.showToast({ title: '食材不存在', icon: 'none' })
    this.setTabBarHidden(true)
    const hasStructuredShelfLife = Boolean(item.productionDate && item.shelfLifeValue && item.shelfLifeUnit)
    const form = {
      name: item.name,
      quantity: Object.prototype.hasOwnProperty.call(item, 'quantity') && Number(item.quantity) > 0 ? String(item.quantity) : '1',
      unit: units.includes(item.unit) ? item.unit : '个',
      category: item.category,
      storageMethod: item.storageMethod || item.location,
      stockedAt: item.stockedAt || todayText(),
      productionDate: hasStructuredShelfLife ? item.productionDate : '',
      shelfLifeValue: hasStructuredShelfLife ? String(item.shelfLifeValue) : '',
      shelfLifeUnit: hasStructuredShelfLife ? item.shelfLifeUnit : 'day',
      labelExpiryDate: item.labelExpiryDate || item.expireDate || '',
      legacyExpiryDate: hasStructuredShelfLife ? '' : item.labelExpiryDate || item.expireDate || '',
    }
    this.setData({
      modalOpen: true,
      modalTitle: '编辑食材',
      editingPantryId: item.id,
      ...storageFormState(form),
      formCategoryLabel: (categories[item.category] || categories.other).label,
      formLocationLabel: (locationOptions.find((option) => option.id === form.storageMethod) || locationOptions[0]).label,
    })
  },

  closeModal() {
    this.setData({ modalOpen: false, editingPantryId: '' })
    this.setTabBarHidden(false)
  },
  setTabBarHidden(hidden) {
    if (typeof this.getTabBar !== 'function') return
    const tabBar = this.getTabBar()
    if (tabBar) tabBar.setData({ hidden })
  },
  noop() {},
  inputForm(event) {
    const field = event.currentTarget.dataset.field
    const value = event.detail.value
    const nextForm = { ...this.data.form, [field]: value }
    const data = {}
    if (field === 'name' && !this.data.editingPantryId) {
      const suggestion = store.suggestPantryDefaults(value)
      if (suggestion) {
        nextForm.unit = suggestion.unit
        nextForm.category = suggestion.category
        nextForm.storageMethod = suggestion.storageMethod || suggestion.location
        data.formCategoryLabel = categories[suggestion.category].label
        data.formLocationLabel = (locationOptions.find((option) => option.id === suggestion.location) || locationOptions[0]).label
      }
    }
    this.setData({ ...data, ...storageFormState(nextForm) })
  },
  pickCategory(event) {
    const category = managedCategoryOrder[event.detail.value]
    this.setData({ ...storageFormState({ ...this.data.form, category }), formCategoryLabel: categories[category].label })
  },
  pickUnit(event) {
    const unit = units[event.detail.value]
    if (!unit) return
    this.setData(storageFormState({ ...this.data.form, unit }))
  },
  pickLocation(event) {
    const option = locationOptions[event.detail.value]
    this.setData(storageFormState({ ...this.data.form, storageMethod: option.id }))
  },
  pickStockedAt(event) { this.setData(storageFormState({ ...this.data.form, stockedAt: event.detail.value })) },
  pickProductionDate(event) { this.setData(storageFormState({ ...this.data.form, productionDate: event.detail.value, legacyExpiryDate: '' })) },
  inputShelfLifeValue(event) { this.setData(storageFormState({ ...this.data.form, shelfLifeValue: event.detail.value, legacyExpiryDate: '' })) },
  pickShelfLifeUnit(event) {
    const option = shelfLifeUnitOptions[event.detail.value]
    this.setData(storageFormState({ ...this.data.form, shelfLifeUnit: option.id, legacyExpiryDate: '' }))
  },
  clearShelfLife() { this.setData(storageFormState({ ...this.data.form, productionDate: '', shelfLifeValue: '', shelfLifeUnit: 'day', labelExpiryDate: '', legacyExpiryDate: '' })) },
  copyStorageSource(event) {
    const data = event.currentTarget.dataset.url
    if (!data || !wx.setClipboardData) return
    wx.setClipboardData({ data })
  },

  async savePantry() {
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      store.savePantry(this.data.form, this.data.editingPantryId)
      const editing = Boolean(this.data.editingPantryId)
      this.closeModal()
      wx.showToast({ title: editing ? '修改已保存' : '食材已入库', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  async deletePantry() {
    if (!await authStore.requirePermission('kitchen:write')) return
    const item = store.findPantry(this.data.editingPantryId)
    if (!item) return
    wx.showModal({
      title: `删除${item.name}`,
      content: '删除后会影响菜谱匹配结果，确定继续吗？',
      confirmText: '删除',
      confirmColor: '#c94d3f',
      success: ({ confirm }) => {
        if (!confirm) return
        store.deletePantry(item.id)
        this.closeModal()
        wx.showToast({ title: '食材已删除', icon: 'success' })
      },
    })
  },

  async retainExpiredPantry(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const item = store.findPantry(event.currentTarget.dataset.id)
    if (!item) return
    wx.showModal({
      title: `继续保留${item.name}`,
      content: '保留后不再提示临期或过期，也不会被一键清空；修改保质期后会恢复提醒。',
      confirmText: '继续保留',
      success: ({ confirm }) => {
        if (!confirm || !store.retainExpiredPantry(item.id)) return
        wx.showToast({ title: '已保留并停止提醒', icon: 'none' })
      },
    })
  },

  async clearExpiredPantry() {
    if (!await authStore.requirePermission('kitchen:write')) return
    const count = Number(this.data.expiredCount || 0)
    if (!count) return wx.showToast({ title: '暂无可清空的过期物品', icon: 'none' })
    wx.showModal({
      title: `清空 ${count} 件过期物品`,
      content: '只会删除明确超过保质期且未选择继续保留的物品，删除后会影响菜谱匹配结果。',
      confirmText: '一键清空',
      confirmColor: '#c94d3f',
      success: ({ confirm }) => {
        if (!confirm) return
        const cleared = store.clearExpiredPantry()
        wx.showToast({ title: cleared ? `已清空 ${cleared} 件` : '暂无可清空物品', icon: 'none' })
      },
    })
  },

  // Enables WeChat forwarding from the pantry page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '菜篮子：家里有什么一眼看清',
      path: '/pages/pantry/index',
    })
  },

  // Enables sharing the pantry page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '菜篮子：家里有什么一眼看清' })
  },
})
