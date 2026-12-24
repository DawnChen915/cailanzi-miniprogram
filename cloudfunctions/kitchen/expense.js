// Parses optional yuan input into integer cents; blank amounts remain unrecorded.
function parseAmountCents(value) {
  if (value == null || value === '') return null
  if (!['string', 'number'].includes(typeof value)) throw new Error('金额格式无效')
  const text = String(value).trim()
  if (!text) return null
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) throw new Error('金额需为 0～999999.99 元，最多两位小数')
  const [yuan, fraction = ''] = text.split('.')
  return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'))
}

// Formats integer cents without floating point accumulation; null is not zero.
function formatAmount(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) return '未记金额'
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

// Uses the household's China calendar date independent of device/server timezone.
function chinaDateKey() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) }

// Validates a month/year and returns an exclusive calendar range for database queries.
function reportRange(mode, period) {
  if (!['month', 'year'].includes(mode) || typeof period !== 'string') throw new Error('请选择报告月份或年份')
  const pattern = mode === 'month' ? /^(20\d{2})-(0[1-9]|1[0-2])$/ : /^(20\d{2})$/
  const match = period.match(pattern)
  if (!match) throw new Error('报告日期无效')
  const year = Number(match[1])
  const month = mode === 'month' ? Number(match[2]) : 1
  const nextYear = mode === 'year' || month === 12 ? year + 1 : year
  const nextMonth = mode === 'year' || month === 12 ? 1 : month + 1
  return { start: `${year}-${String(month).padStart(2, '0')}-01`, end: `${nextYear}-${String(nextMonth).padStart(2, '0')}-01` }
}

// Aggregates purchases and meals separately; averages include only recorded amounts.
function buildExpenseReport(records, mode, period) {
  const range = reportRange(mode, period)
  const empty = () => ({ totalCents: 0, count: 0, recordedCount: 0, missingCount: 0 })
  const summary = { purchase: empty(), cooking: empty() }
  const bucketCount = mode === 'year' ? 12 : new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate()
  const buckets = Array.from({ length: bucketCount }, (_, index) => ({
    key: `${period}-${String(index + 1).padStart(2, '0')}`,
    label: `${index + 1}${mode === 'year' ? '月' : '日'}`, purchase: empty(), cooking: empty(),
  }))
  const validRecords = records.filter((record) => summary[record.type] && record.dateKey >= range.start && record.dateKey < range.end)
  validRecords.forEach((record) => {
    const bucket = buckets.find((item) => record.dateKey.startsWith(item.key))
    ;[summary[record.type], bucket && bucket[record.type]].filter(Boolean).forEach((target) => {
      target.count += 1
      if (Number.isSafeInteger(record.amountCents) && record.amountCents >= 0) {
        target.recordedCount += 1
        target.totalCents += record.amountCents
      } else target.missingCount += 1
    })
  })
  const view = (item) => ({ ...item, totalText: formatAmount(item.totalCents), averageText: item.recordedCount ? formatAmount(Math.round(item.totalCents / item.recordedCount)) : '—' })
  return {
    summary: { purchase: view(summary.purchase), cooking: view(summary.cooking) },
    buckets: buckets.map((item) => ({ ...item, purchase: view(item.purchase), cooking: view(item.cooking) })),
    recordCount: validRecords.length,
  }
}

// Identifies the confirmed purchase lines so a later sync cannot charge a changed selection.
function purchaseFingerprint(shopping) {
  return JSON.stringify(shopping.filter((item) => item.checked).map((item) =>
    [item.id, item.ingredientId, item.name, item.category, Number(item.purchaseQuantity), item.unit]
  ).sort((left, right) => String(left[0]).localeCompare(String(right[0]))))
}

// Phones and the server may order Chinese text differently, so the confirmed lines are compared regardless of order.
function sameFingerprint(left, right) {
  const lines = (text) => JSON.stringify(JSON.parse(text).map((line) => JSON.stringify(line)).sort())
  try { return lines(left) === lines(right) } catch (error) { return false }
}

module.exports = { parseAmountCents, formatAmount, chinaDateKey, reportRange, buildExpenseReport, purchaseFingerprint, sameFingerprint }
