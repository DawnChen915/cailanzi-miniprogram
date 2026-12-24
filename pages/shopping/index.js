const { store, categories, categoryOrder, units } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { dinnerStore } = require('../../services/dinner-store')
const { parseAmountCents, purchaseFingerprint } = require('../../utils/expense')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

function emptyShoppingForm() {
  return { name: '', quantity: 1, unit: '个', category: 'vegetable' }
}

function localDateText() {
  const date = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// Flattens category groups and paginates them to keep generated canvases within safe mobile limits.
function shoppingPosterPages(groups, pageSize = 24) {
  const items = []
  ;(groups || []).forEach((group) => {
    ;(group.items || []).forEach((item) => items.push({ ...item, categoryLabel: group.label }))
  })
  const pages = []
  for (let index = 0; index < items.length; index += pageSize) pages.push(items.slice(index, index + pageSize))
  return pages
}

function saveImageToAlbum(filePath) {
  return new Promise((resolve, reject) => {
    wx.saveImageToPhotosAlbum({ filePath, success: resolve, fail: reject })
  })
}

Page({
  data: {
    headerPaddingTop: 96,
    groups: [],
    basics: [],
    basicsOpen: false,
    hasPantry: false,
    metrics: {},
    shoppingModalOpen: false,
    editingShoppingId: '',
    shoppingForm: emptyShoppingForm(),
    shoppingCategoryLabel: '蔬菜',
    categoryOptions: categoryOrder.map((id) => ({ id, label: categories[id].label })),
    unitOptions: units,
    purchaseModalOpen: false,
    purchaseToPantry: false,
    purchaseCount: 0,
    purchaseAmount: '',
    purchaseResumed: false,
    finishingPurchase: false,
    shoppingPosterHeight: 1800,
    savingShoppingPoster: false,
  },

  onLoad() {
    showShareMenu()
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = store.subscribe(() => this.refresh())
  },

  onShow() {
    dinnerStore.init()
    this.refresh()
  },

  onHide() {
    dinnerStore.flush()
    store.flushCloudSave()
  },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
  },

  refresh() {
    const view = store.shoppingView()
    this.setData(view)
    updateTabBar(this, 2, view.metrics.shopping)
  },

  async regenerate() {
    if (!await authStore.requirePermission('kitchen:write')) return
    try {
      dinnerStore.rebuildShopping()
      wx.showToast({ title: '已按今晚菜单更新', icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  toggleBasics() { this.setData({ basicsOpen: !this.data.basicsOpen }) },

  async needBasic(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.needBasic(event.currentTarget.dataset.id)
    wx.showToast({ title: '已加到清单', icon: 'none' })
  },

  async toggleShopping(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.toggleShopping(event.currentTarget.dataset.id)
  },

  async openAddShopping() {
    if (!await authStore.requirePermission('kitchen:write')) return
    this.setTabBarHidden(true)
    this.setData({ shoppingModalOpen: true, editingShoppingId: '', shoppingForm: emptyShoppingForm(), shoppingCategoryLabel: '蔬菜' })
  },

  async openEditShopping(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const item = store.findShopping(event.currentTarget.dataset.id)
    if (!item) return
    this.setTabBarHidden(true)
    this.setData({
      shoppingModalOpen: true,
      editingShoppingId: item.id,
      shoppingForm: { name: item.name, quantity: item.purchaseQuantity, unit: item.unit, category: item.category },
      shoppingCategoryLabel: (categories[item.category] || categories.other).label,
    })
  },

  closeShoppingModal() {
    this.setData({ shoppingModalOpen: false, editingShoppingId: '' })
    this.setTabBarHidden(false)
  },

  inputShoppingForm(event) {
    const field = event.currentTarget.dataset.field
    const value = event.detail.value
    const data = { [`shoppingForm.${field}`]: value }
    if (field === 'name' && !this.data.editingShoppingId) {
      const suggestion = store.suggestPantryDefaults(value)
      if (suggestion) {
        data['shoppingForm.unit'] = suggestion.unit
        data['shoppingForm.category'] = suggestion.category
        data.shoppingCategoryLabel = categories[suggestion.category].label
      }
    }
    this.setData(data)
  },

  pickShoppingUnit(event) { this.setData({ 'shoppingForm.unit': units[event.detail.value] }) },
  pickShoppingCategory(event) {
    const category = categoryOrder[event.detail.value]
    this.setData({ 'shoppingForm.category': category, shoppingCategoryLabel: categories[category].label })
  },

  saveShopping() {
    try {
      store.saveShoppingItem(this.data.shoppingForm, this.data.editingShoppingId)
      const editing = Boolean(this.data.editingShoppingId)
      this.closeShoppingModal()
      wx.showToast({ title: editing ? '清单已修改' : '已加入清单', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
    }
  },

  deleteShopping() {
    if (!this.data.editingShoppingId) return
    store.deleteShopping(this.data.editingShoppingId)
    this.closeShoppingModal()
    wx.showToast({ title: '已从清单移除', icon: 'success' })
  },

  finishShopping() { return this.openPurchase(false) },
  completePurchase() { return this.openPurchase(true) },

  // Opens the cost sheet. Each purchase gets one operation ID, so confirming again after a lost reply is recorded once,
  // even when the sheet was closed in between.
  async openPurchase(purchaseToPantry) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const { selected } = store.purchasePlan()
    if (!selected.length) return wx.showToast({ title: '请先勾选已经买到的食材', icon: 'none' })
    const fingerprint = purchaseFingerprint(store.state.shopping)
    const unsettled = store.unsettledPurchase()
    const resumed = unsettled && unsettled.fingerprint === fingerprint && unsettled.addToPantry === purchaseToPantry ? unsettled : null
    this.purchase = {
      operationId: resumed ? resumed.operationId : `purchase-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      householdId: store.householdId,
      fingerprint,
      ids: selected.map((item) => item.id),
    }
    this.purchaseAttempt = resumed ? resumed.attempt : 0
    this.setTabBarHidden(true)
    this.setData({ purchaseModalOpen: true, purchaseToPantry, purchaseCount: selected.length, purchaseAmount: resumed ? resumed.amount : '', purchaseResumed: Boolean(resumed) })
  },

  closePurchaseModal() {
    if (this.data.finishingPurchase) return
    this.hidePurchaseModal()
    // Shows whether the cloud finished it after all, instead of leaving the rows ticked until the next refresh.
    if (store.unsettledPurchase()) store.loadCloudData()
  },

  hidePurchaseModal() {
    this.setData({ purchaseModalOpen: false })
    this.setTabBarHidden(false)
  },

  inputPurchaseAmount(event) { this.setData({ purchaseAmount: event.detail.value }) },

  async finishPurchase() {
    if (this.data.finishingPurchase) return
    const { purchaseAmount: amount, purchaseToPantry: addToPantry } = this.data
    this.setData({ finishingPurchase: true })
    this.purchaseAttempt += 1
    try {
      const hasAmount = parseAmountCents(amount) !== null
      const { recorded, completed, added } = await dinnerStore.finishShopping(this.purchase.ids, () => store.submitPurchase({ ...this.purchase, attempt: this.purchaseAttempt, amount, addToPantry }))
      this.hidePurchaseModal()
      if (hasAmount && !recorded) wx.showModal({ title: '这次花费没有记上', content: '清单已经划掉，但云端还没更新，暂时记不了花费。', showCancel: false })
      else if (addToPantry && recorded) wx.showToast({ title: `买好 ${completed} 样，入库 ${added} 样`, icon: 'none' })
      else wx.showToast({ title: hasAmount ? '买到的已划掉，花费已记' : this.data.groups.length ? '买到的已划掉' : '都买齐啦', icon: 'none' })
    } catch (error) {
      if (error.offline) return this.offerOfflinePurchase(addToPantry, amount)
      if (/已变化|已切换/.test(error.message)) this.hidePurchaseModal()
      wx.showToast({ title: error.message, icon: 'none' })
    } finally {
      this.setData({ finishingPurchase: false })
    }
  },

  // Shops often have no signal. The list can still be finished on this phone, but a typed cost is never dropped silently.
  offerOfflinePurchase(addToPantry, amount) {
    // An earlier try may have stocked the pantry already; doing it here as well would store everything twice.
    const unsettled = store.unsettledPurchase()
    if (addToPantry && unsettled && unsettled.ids.some((id) => this.purchase.ids.includes(id))) return wx.showToast({ title: '没连上网，等有网了再点一次', icon: 'none' })
    const finish = async () => {
      try {
        await dinnerStore.finishShopping(this.purchase.ids, () => (addToPantry ? store.completePurchase({ addToPantry }) : store.clearPurchased()))
        this.hidePurchaseModal()
        wx.showToast({ title: addToPantry ? '没连上网，先在本机划掉并入库' : '没连上网，先在本机划掉了', icon: 'none' })
      } catch (error) {
        wx.showToast({ title: error.message, icon: 'none' })
      }
    }
    if (parseAmountCents(amount) === null) return finish()
    wx.showModal({
      title: '没连上网，花费还没记',
      content: '可以先划掉清单，但这次花费不会记录；也可以等有网了再点一次。',
      confirmText: '先划掉',
      cancelText: '等有网',
      success: ({ confirm }) => { if (confirm) finish() },
    })
  },

  setTabBarHidden(hidden) {
    if (typeof this.getTabBar !== 'function') return
    const tabBar = this.getTabBar()
    if (tabBar) tabBar.setData({ hidden })
  },
  noop() {},

  goTonight() { wx.switchTab({ url: '/pages/home/index' }) },

  // Draws one shopping-list page and returns a high-resolution temporary JPG path.
  renderShoppingPoster(items, pageIndex, pageCount, totalCount, purchasedCount) {
    const width = 750
    const rowHeight = 68
    const height = 310 + items.length * rowHeight
    return new Promise((resolve, reject) => {
      this.setData({ shoppingPosterHeight: height }, () => {
        const context = wx.createCanvasContext('shoppingPosterCanvas', this)
        context.setFillStyle('#f4f7f2')
        context.fillRect(0, 0, width, height)
        context.setFillStyle('#176b35')
        context.fillRect(0, 0, width, 150)
        context.setFillStyle('#ffffff')
        context.setFontSize(40)
        context.setTextAlign('left')
        context.fillText('买菜好难 · 采购清单', 48, 68)
        context.setFontSize(22)
        context.fillText(`${localDateText()}${pageCount > 1 ? `  第 ${pageIndex + 1}/${pageCount} 页` : ''}`, 48, 112)

        context.setFillStyle('#ffffff')
        context.fillRect(30, 174, 690, 62)
        context.setFillStyle('#34433a')
        context.setFontSize(23)
        context.fillText(`共 ${totalCount} 项 · 已勾选 ${purchasedCount} 项`, 52, 214)

        items.forEach((item, index) => {
          const top = 250 + index * rowHeight
          context.setFillStyle(index % 2 ? '#f8faf7' : '#ffffff')
          context.fillRect(30, top, 690, rowHeight - 4)
          context.setStrokeStyle(item.checked ? '#176b35' : '#aebbb1')
          context.setLineWidth(2)
          context.strokeRect(52, top + 19, 28, 28)
          if (item.checked) {
            context.setFillStyle('#176b35')
            context.fillRect(52, top + 19, 28, 28)
            context.setFillStyle('#ffffff')
            context.setFontSize(20)
            context.fillText('✓', 57, top + 42)
          }
          context.setFillStyle(item.checked ? '#879189' : '#273029')
          context.setFontSize(25)
          const name = String(item.name || '未命名食材')
          context.fillText(name.length > 15 ? `${name.slice(0, 15)}…` : name, 100, top + 42)
          context.setFillStyle('#728078')
          context.setFontSize(20)
          context.fillText(item.categoryLabel || '其他', 410, top + 41)
          context.setFillStyle(item.checked ? '#879189' : '#45534a')
          context.setFontSize(23)
          context.setTextAlign('right')
          context.fillText(String(item.amountText || ''), 690, top + 42)
          context.setTextAlign('left')
        })

        context.setFillStyle('#7c8980')
        context.setFontSize(19)
        context.setTextAlign('center')
        context.fillText('由「买菜好难」小程序生成', width / 2, height - 30)
        context.draw(false, () => {
          wx.canvasToTempFilePath({
            canvasId: 'shoppingPosterCanvas',
            x: 0,
            y: 0,
            width,
            height,
            destWidth: width * 2,
            destHeight: height * 2,
            fileType: 'jpg',
            quality: 0.88,
            success: (result) => resolve(result.tempFilePath),
            fail: reject,
          }, this)
        })
      })
    })
  },

  // Saves the current local shopping list as one or more images in the device photo album.
  async saveShoppingToLocal() {
    if (this.data.savingShoppingPoster) return
    const pages = shoppingPosterPages(this.data.groups)
    if (!pages.length) return wx.showToast({ title: '当前没有可保存的采购项', icon: 'none' })
    this.setData({ savingShoppingPoster: true })
    wx.showLoading({ title: '正在生成清单', mask: true })
    let loadingVisible = true
    let savedPages = 0
    try {
      const totalCount = pages.reduce((sum, page) => sum + page.length, 0)
      const purchasedCount = pages.reduce((sum, page) => sum + page.filter((item) => item.checked).length, 0)
      for (let index = 0; index < pages.length; index += 1) {
        const filePath = await this.renderShoppingPoster(pages[index], index, pages.length, totalCount, purchasedCount)
        await saveImageToAlbum(filePath)
        savedPages += 1
      }
      wx.hideLoading()
      loadingVisible = false
      wx.showToast({ title: pages.length > 1 ? `已保存 ${pages.length} 张清单` : '清单已保存到相册', icon: 'success' })
    } catch (error) {
      if (loadingVisible) {
        wx.hideLoading()
        loadingVisible = false
      }
      const message = error && (error.errMsg || error.message) || ''
      if (savedPages > 0) {
        wx.showToast({ title: `已保存 ${savedPages} 张，其余保存失败`, icon: 'none' })
      } else if (/auth deny|auth denied|authorize:fail/i.test(message)) {
        wx.showModal({
          title: '需要相册权限',
          content: '请在设置中允许“保存到相册”，返回后再次点击保存。',
          confirmText: '去设置',
          success: ({ confirm }) => { if (confirm) wx.openSetting({}) },
        })
      } else if (!/cancel/i.test(message)) {
        wx.showToast({ title: '清单保存失败，请重试', icon: 'none' })
      }
    } finally {
      if (loadingVisible) wx.hideLoading()
      this.setData({ savingShoppingPoster: false })
    }
  },

  // Enables WeChat forwarding from the shopping page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '买菜好难：定好今晚的菜，清单自动列好',
      path: '/pages/shopping/index',
    })
  },

  // Enables sharing the shopping page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '买菜好难：定好今晚的菜，清单自动列好' })
  },
})
