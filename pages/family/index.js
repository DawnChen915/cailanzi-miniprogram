const { householdStore } = require('../../services/household-store')
const { store } = require('../../services/kitchen-store')
const { preferenceStore } = require('../../services/preference-store')
const { getHeaderPaddingTop } = require('../../utils/layout')
const { showShareMenu, createShareAppMessage } = require('../../utils/share')
const { decorateActivities } = require('../../utils/family-activity')

Page({
  data: {
    headerPaddingTop: 96,
    household: { members: [], recentActivities: [] },
    householdState: 'connecting',
    householdTitle: '正在连接家庭厨房',
    householdDetail: '',
    draftName: '',
    editingName: false,
    inviteToken: '',
    inviteReady: false,
    invitePreview: null,
    joining: false,
    mealWishes: [],
  },

  onLoad(options = {}) {
    showShareMenu()
    this.inviteTokenFromRoute = options.invite || ''
    this.setData({ headerPaddingTop: getHeaderPaddingTop() })
    this.unsubscribe = householdStore.subscribe(() => this.refresh())
    householdStore.init().then(() => {
      this.refresh()
      if (this.inviteTokenFromRoute) this.previewInvite(this.inviteTokenFromRoute)
    })
    this.refresh()
  },

  onShow() {
    householdStore.refresh().then(async () => {
      const household = householdStore.household
      if (householdStore.state === 'ready' && household && store.householdId && household.id !== store.householdId) await store.switchHousehold()
      this.refresh()
    }).catch(() => {})
  },

  onUnload() { if (this.unsubscribe) this.unsubscribe() },
  onPullDownRefresh() {
    householdStore.refresh({ force: true }).finally(() => {
      this.refresh()
      wx.stopPullDownRefresh()
    })
  },

  refresh() {
    const view = householdStore.view()
    const household = view.household || { members: [], recentActivities: [] }
    const activities = decorateActivities(household.recentActivities, household)
    const mealWishes = (household.mealWishes || []).map((wish) => ({ ...wish, mark: String(wish.recipeName || '菜').slice(0, 1), memberText: (wish.members || []).map((member) => member.isSelf ? '我' : member.nickname).join('、') }))
    this.setData({ ...view, household: { ...household, recentActivities: activities }, mealWishes, draftName: this.data.editingName ? this.data.draftName : household.name || '' })
  },

  goBack() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/profile/index' })
  },
  goRecipes() { wx.switchTab({ url: '/pages/recipes/index' }) },

  startEditName() { this.setData({ editingName: true, draftName: this.data.household.name || '' }) },
  inputName(event) { this.setData({ draftName: event.detail.value }) },
  cancelEditName() { this.setData({ editingName: false, draftName: this.data.household.name || '' }) },

  async saveName() {
    try {
      await householdStore.updateName(this.data.draftName)
      this.setData({ editingName: false })
      wx.showToast({ title: '家庭名称已更新', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '修改失败', icon: 'none' })
    }
  },

  async prepareInvite() {
    try {
      const invite = await householdStore.createInvite()
      this.setData({ inviteToken: invite.token, inviteReady: true })
      wx.showToast({ title: '邀请已准备好', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '暂时无法邀请', icon: 'none' })
    }
  },

  async previewInvite(token) {
    try {
      const invitePreview = await householdStore.previewInvite(token)
      if (invitePreview.alreadyJoined) {
        wx.showToast({ title: '你已经在这个家庭中', icon: 'none' })
        return
      }
      this.setData({ invitePreview })
    } catch (error) {
      wx.showToast({ title: error.message || '邀请已失效', icon: 'none' })
    }
  },

  closeInvitePreview() { if (!this.data.joining) this.setData({ invitePreview: null }) },
  noop() {},

  async acceptInvite() {
    if (this.data.joining || !this.data.invitePreview) return
    this.setData({ joining: true })
    try {
      await householdStore.acceptInvite(this.data.invitePreview.token)
      await store.switchHousehold()
      await preferenceStore.refresh({ force: true }).catch(() => {})
      this.setData({ invitePreview: null })
      wx.showToast({ title: '已加入家庭厨房', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '加入失败', icon: 'none' })
    } finally {
      this.setData({ joining: false })
    }
  },

  removeMember(event) {
    const member = (this.data.household.members || []).find((item) => item.id === event.currentTarget.dataset.id)
    if (!member) return
    wx.showModal({
      title: `移除${member.nickname}`,
      content: '移除后，对方会自动回到自己的个人厨房。',
      confirmText: '确认移除',
      confirmColor: '#b94337',
      success: async ({ confirm }) => {
        if (!confirm) return
        try {
          await householdStore.removeMember(member.id)
          wx.showToast({ title: '成员已移除', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '移除失败', icon: 'none' })
        }
      },
    })
  },

  transferOwner(event) {
    const member = (this.data.household.members || []).find((item) => item.id === event.currentTarget.dataset.id)
    if (!member) return
    wx.showModal({
      title: `转让给${member.nickname}`,
      content: '转让后，对方将可以管理成员和家庭名称，你会变为普通成员。',
      confirmText: '确认转让',
      success: async ({ confirm }) => {
        if (!confirm) return
        try {
          await householdStore.transferOwner(member.id)
          wx.showToast({ title: '户主已转让', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '转让失败', icon: 'none' })
        }
      },
    })
  },

  leaveHousehold() {
    wx.showModal({
      title: this.data.household.role === 'owner' ? '重建个人厨房' : '退出当前家庭',
      content: this.data.household.role === 'owner' ? '只有你一人时可以重建个人厨房；有其他成员时需先处理成员。' : '退出后会为你创建新的个人厨房。',
      confirmText: '继续',
      success: async ({ confirm }) => {
        if (!confirm) return
        try {
          await householdStore.leave()
          await store.switchHousehold()
          await preferenceStore.refresh({ force: true }).catch(() => {})
          wx.showToast({ title: '已切换到个人厨房', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '暂时无法退出', icon: 'none' })
        }
      },
    })
  },

  onShareAppMessage() {
    if (!this.data.inviteToken) return createShareAppMessage({ title: '买菜好难：一起管理家庭厨房', path: '/pages/home/index' })
    return createShareAppMessage({
      title: `${this.data.household.name || '我的家庭'}邀请你一起管理厨房`,
      path: `/pages/family/index?invite=${this.data.inviteToken}`,
    })
  },
})
