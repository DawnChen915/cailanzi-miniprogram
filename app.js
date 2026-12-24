const { cloudEnvId: CLOUD_ENV_ID } = require('./utils/local-config')
const APP_VERSION = '2.2.0'
const ICP_RECORD_NO = '蜀ICP备2025156600号-2X'
const { authStore } = require('./services/auth-store')
const { householdStore } = require('./services/household-store')
const { preferenceStore } = require('./services/preference-store')

App({
  onLaunch() {
    if (!wx.cloud) {
      console.warn('当前微信基础库不支持云开发，将继续使用本地数据')
      return
    }

    wx.cloud.init({
      env: CLOUD_ENV_ID,
      traceUser: true,
    })

    this.globalData.authReady = authStore.init()
      .then(() => householdStore.init())
      .then(() => preferenceStore.init())
  },

  // Cards sent by 2.1.0 may still point to the family page, which no longer exists.
  onPageNotFound() { wx.switchTab({ url: '/pages/home/index' }) },

  globalData: {
    appName: '菜篮子',
    appVersion: APP_VERSION,
    icpRecordNo: ICP_RECORD_NO,
    cloudEnvId: CLOUD_ENV_ID,
    cloudAvailable: Boolean(wx.cloud),
    authReady: null,
  },
})
