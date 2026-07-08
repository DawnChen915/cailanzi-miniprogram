function getHeaderPaddingTop() {
  try {
    const menu = wx.getMenuButtonBoundingClientRect()
    if (menu && menu.bottom) return Math.ceil(menu.bottom + 12)
  } catch (error) {
    console.warn('menu button rect unavailable', error)
  }
  return 96
}

function updateTabBar(page, selected, shoppingCount = 0) {
  if (!page || typeof page.getTabBar !== 'function') return
  const tabBar = page.getTabBar()
  if (tabBar) tabBar.setData({ selected, shoppingCount })
}

module.exports = { getHeaderPaddingTop, updateTabBar }
