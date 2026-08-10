const TEMP_URL_CACHE_MS = 60 * 60 * 1000
const MAX_FILES_PER_REQUEST = 50

const tempUrlCache = new Map()
let resolveQueue = Promise.resolve()

function isCloudFileId(value) {
  return typeof value === 'string' && value.startsWith('cloud://')
}

// Returns a render-safe local/HTTP source; unresolved cloud file IDs deliberately fall back to an empty value.
function cloudImageSource(value) {
  const source = typeof value === 'string' ? value.trim() : ''
  if (!isCloudFileId(source)) return source
  const cached = tempUrlCache.get(source)
  if (!cached || cached.expiresAt <= Date.now()) {
    tempUrlCache.delete(source)
    return ''
  }
  return cached.url
}

function requestTempFileUrls(fileList) {
  return new Promise((resolve, reject) => {
    wx.cloud.getTempFileURL({ fileList, success: resolve, fail: reject })
  })
}

async function resolveUncachedCloudImages(fileIds) {
  if (!wx.cloud || !wx.cloud.getTempFileURL) return
  const uniqueIds = Array.from(new Set(fileIds.filter(isCloudFileId)))
    .filter((fileId) => !cloudImageSource(fileId))
  for (let index = 0; index < uniqueIds.length; index += MAX_FILES_PER_REQUEST) {
    const fileList = uniqueIds.slice(index, index + MAX_FILES_PER_REQUEST)
    try {
      const result = await requestTempFileUrls(fileList)
      const resolvedFiles = result && Array.isArray(result.fileList) ? result.fileList : []
      resolvedFiles.forEach((item) => {
        const status = item.status === undefined ? 0 : Number(item.status)
        if (status !== 0 || !item.fileID || !item.tempFileURL) return
        tempUrlCache.set(item.fileID, { url: item.tempFileURL, expiresAt: Date.now() + TEMP_URL_CACHE_MS })
      })
    } catch (error) {
      console.warn('resolve cloud recipe images failed', error)
    }
  }
}

// Resolves cloud IDs in batches and serializes overlapping page refreshes so the same files are not requested repeatedly.
function resolveCloudImageUrls(fileIds = []) {
  resolveQueue = resolveQueue.catch(() => {}).then(() => resolveUncachedCloudImages(fileIds))
  return resolveQueue
}

module.exports = { cloudImageSource, resolveCloudImageUrls }
