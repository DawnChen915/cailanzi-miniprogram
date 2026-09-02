Component({
  data: {
    selected: 0,
    shoppingCount: 0,
    hidden: false,
    tabs: [
      { pagePath: '/pages/home/index', label: '今日', icon: 'home' },
      { pagePath: '/pages/pantry/index', label: '食材', icon: 'pantry' },
      { pagePath: '/pages/recipes/index', label: '菜谱', icon: 'recipes' },
      { pagePath: '/pages/shopping/index', label: '清单', icon: 'shopping' },
      { pagePath: '/pages/profile/index', label: '我的', icon: 'profile' },
    ],
  },
  methods: {
    switchTab(event) {
      const { index, path } = event.currentTarget.dataset
      if (Number(index) === this.data.selected) return
      wx.switchTab({ url: path })
    },
  },
})
