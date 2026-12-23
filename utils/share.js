const DEFAULT_SHARE_PATH = '/pages/home/index'

/**
 * Shows WeChat share menu entries when the current base library supports them.
 */
function showShareMenu() {
  if (typeof wx === 'undefined' || typeof wx.showShareMenu !== 'function') return
  wx.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] })
}

/**
 * Builds the object returned by a page's onShareAppMessage handler.
 *
 * @param {{ title: string, path?: string, imageUrl?: string }} options
 * @returns {{ title: string, path: string, imageUrl?: string }}
 */
function createShareAppMessage(options) {
  const message = { title: options.title, path: options.path || DEFAULT_SHARE_PATH }
  // Without an image WeChat uses a screenshot of the current page.
  if (options.imageUrl) message.imageUrl = options.imageUrl
  return message
}

/**
 * Builds the object returned by a page's onShareTimeline handler.
 *
 * @param {{ title: string, query?: string }} options
 * @returns {{ title: string, query: string }}
 */
function createShareTimeline(options) {
  return {
    title: options.title,
    query: options.query || '',
  }
}

module.exports = {
  showShareMenu,
  createShareAppMessage,
  createShareTimeline,
}
