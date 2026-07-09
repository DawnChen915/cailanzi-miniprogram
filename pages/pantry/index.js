const { store, categories, categoryOrder, units, locationOptions, dateAfter } = require('../../services/kitchen-store')
const { authStore } = require('../../services/auth-store')
const { getHeaderPaddingTop, updateTabBar } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage, createShareTimeline } = require('../../utils/share')

function emptyForm() {
  return { name: '', quantity: 1, unit: '个', category: 'vegetable', location: 'fridge', expireDate: '', threshold: 1 }
}

Page({
  data: {
    headerPaddingTop: 96,
    pantryFilter: 'all',
    categoryFilters: [],
    pantry: [],
    modalOpen: false,
    modalTitle: '添加食材',
    editingPantryId: '',
    form: emptyForm(),
    formCategoryLabel: '蔬菜',
    formLocationLabel: '冷藏',
    categoryOptions: categoryOrder.map((id) => ({ id, label: categories[id].label })),
    unitOptions: units,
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
  },

  onHide() { store.flushCloudSave() },
  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
  },

  refresh() {
    const view = store.pantryView(this.data.pantryFilter)
    this.setData(view)
    updateTabBar(this, 1, view.metrics.shopping)
  },

  filterPantry(event) {
    const pantryFilter = event.currentTarget.dataset.id
    this.setData({ pantryFilter }, () => this.refresh())
  },

  async adjustPantry(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    store.adjustPantry(event.currentTarget.dataset.id, event.currentTarget.dataset.delta)
  },

  async openAdd() {
    if (!await authStore.requirePermission('kitchen:write')) return
    this.setTabBarHidden(true)
    this.setData({ modalOpen: true, modalTitle: '添加食材', editingPantryId: '', form: emptyForm(), formCategoryLabel: '蔬菜', formLocationLabel: '冷藏' })
  },

  async openEdit(event) {
    if (!await authStore.requirePermission('kitchen:write')) return
    const item = store.findPantry(event.currentTarget.dataset.id)
    if (!item) return wx.showToast({ title: '食材不存在', icon: 'none' })
    this.setTabBarHidden(true)
    this.setData({
      modalOpen: true,
      modalTitle: '编辑食材',
      editingPantryId: item.id,
      form: { name: item.name, quantity: item.quantity, unit: item.unit, category: item.category, location: item.location, expireDate: item.expireDate || '', threshold: item.threshold || 0 },
      formCategoryLabel: (categories[item.category] || categories.other).label,
      formLocationLabel: (locationOptions.find((option) => option.id === item.location) || locationOptions[0]).label,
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
  inputForm(event) { this.setData({ [`form.${event.currentTarget.dataset.field}`]: event.detail.value }) },
  pickUnit(event) { this.setData({ 'form.unit': units[event.detail.value] }) },
  pickCategory(event) {
    const category = categoryOrder[event.detail.value]
    this.setData({ 'form.category': category, formCategoryLabel: categories[category].label })
  },
  pickLocation(event) {
    const option = locationOptions[event.detail.value]
    this.setData({ 'form.location': option.id, formLocationLabel: option.label })
  },
  pickExpireDate(event) { this.setData({ 'form.expireDate': event.detail.value }) },
  clearExpireDate() { this.setData({ 'form.expireDate': '' }) },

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

  // Enables WeChat forwarding from the pantry page.
  onShareAppMessage() {
    return createShareAppMessage({
      title: '菜篮子：家里还剩什么一眼看清',
      path: '/pages/pantry/index',
    })
  },

  // Enables sharing the pantry page to Moments.
  onShareTimeline() {
    return createShareTimeline({ title: '菜篮子：家里还剩什么一眼看清' })
  },
})
