const { callCloud, readableMessage } = require('../../utils/cloud')
const { authStore } = require('../../services/auth-store')
const { store } = require('../../services/kitchen-store')
const { chinaDateKey } = require('../../utils/expense')
const { getHeaderPaddingTop } = require('../../utils/layout')

function loadErrorText(error, fallback) {
  const message = readableMessage(error, fallback)
  return /不支持/.test(message) ? '云端还没更新，暂时看不了花费报告' : message
}

// Builds a Monday-first month grid from daily totals, keeping blank amounts distinct from zero.
function buildCalendar(month, buckets, selectedDate) {
  const [year, monthNumber] = month.split('-').map(Number)
  const offset = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const today = chinaDateKey()
  const totals = new Map(buckets.map((item) => [item.key, item]))
  return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1
    if (day < 1 || day > days) return { key: `blank-${index}`, blank: true }
    const dateKey = `${month}-${String(day).padStart(2, '0')}`
    const total = totals.get(dateKey)
    return {
      key: dateKey, dateKey, day, today: dateKey === today, selected: dateKey === selectedDate,
      weekend: index % 7 > 4, count: total ? total.count : 0,
      amountText: total && total.count ? (total.recordedCount ? total.totalText : '未记') : '',
      missing: Boolean(total && total.missingCount),
    }
  })
}

Page({
  data: {
    headerPaddingTop: 96, mode: 'month', month: '', year: '',
    periodLabel: '', loading: false, loadingRecords: false, error: '', detailError: '',
    summary: null, buckets: [], rows: [], nextCursor: null,
    weekdays: ['一', '二', '三', '四', '五', '六', '日'], calendarDays: [],
    detailOpen: false, selectedDate: '', selectedDateLabel: '', selectedDaySummary: null,
  },

  onLoad() {
    const today = chinaDateKey()
    this.requestId = 0
    this.detailRequestId = 0
    this.setData({ headerPaddingTop: getHeaderPaddingTop(), month: today.slice(0, 7), year: today.slice(0, 4) })
    this.lastHouseholdId = store.householdId
    this.unsubscribe = store.subscribe(() => {
      if (this.lastHouseholdId === store.householdId) return
      this.lastHouseholdId = store.householdId
      this.loadReport()
    })
  },
  onShow() { this.loadReport() },
  onUnload() {
    this.requestId += 1
    this.detailRequestId += 1
    if (this.unsubscribe) this.unsubscribe()
  },
  goBack() { wx.navigateBack() },
  changeMode(event) {
    const mode = event.currentTarget.dataset.mode
    if (mode === this.data.mode) return
    this.setData({ mode })
    this.loadReport()
  },
  pickPeriod(event) {
    this.setData({ [this.data.mode === 'month' ? 'month' : 'year']: event.detail.value })
    this.loadReport()
  },
  // Returns report query fields; Page.options is reserved for route parameters.
  getReportOptions() { return { mode: this.data.mode, period: this.data.mode === 'month' ? this.data.month : this.data.year } },

  // Changes only calendar presentation; daily and annual monetary totals remain server-owned.
  refreshCalendar() {
    this.setData({ calendarDays: this.data.mode === 'month' ? buildCalendar(this.data.month, this.data.buckets, this.data.selectedDate) : [] })
  },
  openMonth(event) {
    this.setData({ mode: 'month', month: event.currentTarget.dataset.month })
    this.loadReport()
  },
  openDay(event) {
    const dateKey = event.currentTarget.dataset.date
    const bucket = this.data.buckets.find((item) => item.key === dateKey)
    if (!bucket || this.data.mode !== 'month') return
    this.setData({ detailOpen: true, selectedDate: dateKey, selectedDateLabel: `${Number(dateKey.slice(5, 7))}月${Number(dateKey.slice(8))}日`, selectedDaySummary: bucket })
    this.refreshCalendar()
    if (bucket.count) this.loadRecords(false)
  },
  closeDetails() {
    this.detailRequestId += 1
    this.setData({ detailOpen: false, selectedDate: '', selectedDaySummary: null, rows: [], nextCursor: null, loadingRecords: false, detailError: '' })
    this.refreshCalendar()
  },
  noop() {},

  // Loads the full household totals; request IDs prevent late responses from replacing a new period.
  async loadReport() {
    const requestId = ++this.requestId
    this.detailRequestId += 1
    const options = this.getReportOptions()
    const householdId = store.householdId
    this.setData({ loading: true, loadingRecords: false, error: '', detailError: '', summary: null, buckets: [], rows: [], nextCursor: null, calendarDays: [], detailOpen: false, selectedDate: '', selectedDaySummary: null,
      periodLabel: options.mode === 'month' ? `${options.period.slice(0, 4)}年${Number(options.period.slice(5))}月` : `${options.period}年` })
    try {
      await authStore.init()
      const report = await callCloud('kitchen', 'expenseReport', { householdId, options })
      if (requestId !== this.requestId || householdId !== store.householdId) return
      // The cloud also totals meals; this page only shows purchases.
      this.setData({ summary: report.summary.purchase, buckets: report.buckets.map(({ key, label, purchase }) => ({ key, label, ...purchase })) })
      this.refreshCalendar()
    } catch (error) {
      if (requestId === this.requestId) this.setData({ error: loadErrorText(error, '没连上云端，请稍后重试') })
    } finally {
      if (requestId === this.requestId) this.setData({ loading: false })
    }
  },

  // Filters records by the tapped date; scans older month-based pages until that day is reached.
  async loadRecords(append) {
    if (!this.data.detailOpen || !this.data.selectedDate) return
    if (append && (this.data.loadingRecords || !this.data.nextCursor)) return
    const requestId = ++this.detailRequestId
    const options = { ...this.getReportOptions(), dateKey: this.data.selectedDate, type: 'purchase', cursor: append ? this.data.nextCursor : null }
    const householdId = store.householdId
    this.setData({ loadingRecords: true, detailError: '', ...(append ? {} : { rows: [], nextCursor: null }) })
    try {
      let cursor = options.cursor
      while (true) {
        const result = await callCloud('kitchen', 'expenseRecords', { householdId, options: { ...options, cursor } })
        if (requestId !== this.detailRequestId || householdId !== store.householdId) return
        if (!result || !Array.isArray(result.rows)) throw new Error('明细返回格式无效，请重试')
        const rows = result.rows.filter((item) => item.dateKey === options.dateKey)
        // The endpoint sorts dates descending, so an older day ends the selected day's pages.
        const passedDay = result.rows.some((item) => item.dateKey < options.dateKey)
        const nextCursor = passedDay ? null : result.nextCursor || null
        if (nextCursor && JSON.stringify(nextCursor) === JSON.stringify(cursor)) throw new Error('明细分页未更新，请重试')
        if (rows.length || !nextCursor) {
          this.setData({ rows: append ? this.data.rows.concat(rows) : rows, nextCursor })
          break
        }
        cursor = nextCursor
      }
    } catch (error) {
      if (requestId === this.detailRequestId) this.setData({ detailError: loadErrorText(error, '没连上云端，请稍后重试') })
    } finally {
      if (requestId === this.detailRequestId) this.setData({ loadingRecords: false })
    }
  },
  moreRecords() { this.loadRecords(true) },
  retryRecords() { this.loadRecords(Boolean(this.data.rows.length)) },
  async onPullDownRefresh() { try { await this.loadReport() } finally { wx.stopPullDownRefresh() } },
})
