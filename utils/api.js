const { apiBaseUrl } = require('./config')

function buildQuery(query = {}) {
  const parts = Object.keys(query)
    .filter((key) => query[key] !== undefined && query[key] !== null && query[key] !== '')
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(query[key])}`)

  return parts.length > 0 ? `?${parts.join('&')}` : ''
}

function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${apiBaseUrl}${path}`,
      method: options.method || 'GET',
      data: options.data,
      timeout: 12000,
      header: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.header || {}),
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data)
          return
        }

        const message = response.data && response.data.message
        reject(new Error(Array.isArray(message) ? message.join('，') : message || `请求失败：${response.statusCode}`))
      },
      fail(error) {
        reject(new Error(error.errMsg || '网络请求失败'))
      },
    })
  })
}

function fetchRecipes(query) {
  return request(`/recipes${buildQuery(query)}`)
}

function createShoppingList(data) {
  return request('/shopping-lists', {
    method: 'POST',
    data,
  })
}

function createOrder(data) {
  return request('/orders', {
    method: 'POST',
    data,
  })
}

module.exports = {
  createOrder,
  createShoppingList,
  fetchRecipes,
}
