const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { ROOT } = require('./helpers')

const PARAMETERS = ['module', 'exports', 'require', 'wx', 'Page', 'Component', 'App', 'getApp', 'getCurrentPages', 'console', 'setTimeout', 'clearTimeout']
// Runs debounce timers faster than on a real phone while keeping their relative order.
const TIMER_SPEED = 20

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) }

function setPath(target, key, value) {
  const parts = key.replace(/\[(\d+)\]/g, '.$1').split('.')
  const last = parts.pop()
  parts.reduce((node, part) => node[part], target)[last] = value
}

// One simulated phone: real client modules and pages, its own storage, and one WeChat user on the shared cloud.
class Phone {
  constructor(cloud, openId, options = {}) {
    this.cloud = cloud
    this.openId = openId
    this.storage = options.storage || new Map()
    this.online = options.online !== false
    this.missingFunctions = options.missingFunctions || []
    // Actions the cloud still carries out while the answer never arrives.
    this.lostReplies = []
    // Pictures on this phone, by local path.
    this.files = new Map()
    this.modules = new Map()
    this.toasts = []
    this.modals = []
    this.route = ''
    this.stack = []
    this.pending = 0
    this.timers = new Set()
    // Answer to WeChat's consent sheet; WeChat refuses to open it outside of a tap.
    this.consent = 'accept'
    this.consentAsked = 0
    this.tapping = false
    this.wx = this.createWx(options.wx)
    this.console = { ...console, warn() {}, error() {} }
  }

  createWx(overrides = {}) {
    const phone = this
    return {
      getStorageSync: (key) => (phone.storage.has(key) ? clone(phone.storage.get(key)) : ''),
      setStorageSync: (key, value) => { phone.storage.set(key, clone(value)) },
      removeStorageSync: (key) => { phone.storage.delete(key) },
      showToast: ({ title }) => { phone.toasts.push(title) },
      showModal: (modal) => { phone.modals.push(modal) },
      showLoading() {},
      hideLoading() {},
      showShareMenu() {},
      stopPullDownRefresh() {},
      getMenuButtonBoundingClientRect: () => ({ bottom: 80 }),
      login: ({ success }) => success({ code: 'test' }),
      requestSubscribeMessage: ({ tmplIds, success, fail }) => {
        if (!phone.tapping) return fail({ errCode: 20003, errMsg: 'requestSubscribeMessage:fail can only be invoked by user TAP gesture.' })
        phone.consentAsked += 1
        return success({ [tmplIds[0]]: phone.consent })
      },
      switchTab: ({ url }) => { phone.route = url },
      navigateTo: ({ url }) => { phone.route = url },
      navigateBack: () => { phone.route = 'back' },
      getFileInfo: ({ filePath, success, fail }) => (phone.files.has(filePath) ? success({ size: phone.files.get(filePath).length }) : fail(new Error('getFileInfo:fail'))),
      cloud: {
        init() {},
        uploadFile: ({ cloudPath, filePath, success }) => {
          const fileID = `cloud://test/${cloudPath}`
          phone.cloud.files.set(fileID, phone.files.get(filePath))
          success({ fileID })
        },
        deleteFile: ({ fileList }) => { fileList.forEach((fileID) => phone.cloud.files.delete(fileID)) },
        callFunction: async ({ name, data }) => {
          phone.pending += 1
          try {
            await Promise.resolve()
            if (!phone.online) throw new Error('request:fail')
            if (phone.missingFunctions.includes(name)) throw new Error('FunctionName parameter could not be found')
            const result = await phone.cloud.call(phone.openId, name, data)
            if (phone.lostReplies.includes(data.action)) throw new Error('cloud.callFunction:fail timeout')
            return { result }
          } finally {
            phone.pending -= 1
          }
        },
        getTempFileURL: ({ fileList, success }) => success({ fileList: fileList.map((fileID) => ({ fileID, status: 0, tempFileURL: phone.imageUrl ? phone.imageUrl(fileID) : '' })) }),
      },
      ...overrides,
    }
  }

  load(relativePath) {
    const filename = path.join(ROOT, relativePath)
    if (this.modules.has(filename)) return this.modules.get(filename).exports
    if (relativePath === 'utils/local-config.js') return { cloudEnvId: 'test' }
    const module = { exports: {} }
    this.modules.set(filename, module)
    const requireLocal = (request) => this.load(path.relative(ROOT, path.resolve(path.dirname(filename), request)).replace(/(\.js)?$/, '.js'))
    const run = vm.compileFunction(fs.readFileSync(filename, 'utf8'), PARAMETERS, { filename })
    const define = (definition) => { module.definition = definition }
    run(module, module.exports, requireLocal, this.wx, define, define, define, () => ({ globalData: {} }), () => this.stack, this.console, (callback, delay) => this.startTimer(callback, delay), (timer) => this.stopTimer(timer))
    return module.exports
  }

  startTimer(callback, delay) {
    const timer = setTimeout(() => { this.timers.delete(timer); callback() }, delay / TIMER_SPEED)
    this.timers.add(timer)
    return timer
  }

  stopTimer(timer) {
    clearTimeout(timer)
    this.timers.delete(timer)
  }

  // Opens a page with working setData and tab bar, then runs onLoad and onShow like WeChat does.
  open(name, query = {}) {
    const file = `pages/${name}/index.js`
    this.load(file)
    const page = this.createInstance(this.modules.get(path.join(ROOT, file)).definition)
    this.tabBar = this.tabBar || { data: {}, setData(changes) { Object.assign(this.data, changes) } }
    page.getTabBar = () => this.tabBar
    this.stack = [page]
    if (page.onLoad) page.onLoad(query)
    if (page.onShow) page.onShow()
    return page
  }

  createInstance(definition) {
    const page = Object.create(definition)
    page.data = clone(definition.data || {})
    page.setData = (changes, callback) => {
      Object.entries(changes).forEach(([key, value]) => setPath(page.data, key, clone(value)))
      if (callback) callback()
    }
    return page
  }

  // Simulates tapping an element whose dataset is the given object.
  tap(page, method, dataset = {}, detail = {}) {
    this.tapping = true
    try {
      return page[method]({ currentTarget: { dataset }, detail })
    } finally {
      this.tapping = false
    }
  }

  // Waits until queued saves, requests and image lookups have all finished.
  async settle() {
    for (let quiet = 0; quiet < 5;) {
      await new Promise((resolve) => setTimeout(resolve, 2))
      quiet = this.pending || this.timers.size ? 0 : quiet + 1
    }
  }
}

module.exports = { Phone }
