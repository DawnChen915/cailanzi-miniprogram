function getErrorMessage(error) {
  if (!error) return '云端请求失败'
  if (typeof error === 'string') return error

  return error.errMsg || error.message || '云端请求失败'
}

function callCloud(name, action, payload = {}) {
  if (!wx.cloud) {
    return Promise.reject(new Error('当前微信基础库不支持云开发'))
  }

  return wx.cloud.callFunction({
    name,
    data: {
      action,
      ...payload,
    },
  }).then(({ result }) => {
    if (!result || result.success !== true) {
      throw new Error(result && result.message ? result.message : '云端没有返回有效结果')
    }

    return result.data
  }).catch((error) => {
    throw new Error(getErrorMessage(error))
  })
}

module.exports = {
  callCloud,
  getErrorMessage,
}
