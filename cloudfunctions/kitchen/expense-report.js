const { buildExpenseReport, formatAmount, reportRange } = require('./expense')

// Reads every record in the authorized household period; detail pages use a stable ID cursor.
async function expenseReport(db, householdId, options = {}) {
  const { mode, period } = options
  const { start, end } = reportRange(mode, period)
  const condition = { householdId, dateKey: db.command.gte(start).and(db.command.lt(end)) }
  const collection = db.collection('kitchen_expenses')
  const records = []
  let cursor = ''
  while (true) {
    const page = await collection.where({ ...condition, ...(cursor ? { _id: db.command.gt(cursor) } : {}) }).orderBy('_id', 'asc').limit(100).get()
    records.push(...page.data)
    if (page.data.length < 100) break
    cursor = page.data[page.data.length - 1]._id
  }
  return { householdId, mode, period, ...buildExpenseReport(records, mode, period) }
}

// Returns a bounded detail page without truncating report totals or exposing other households.
async function expenseRecords(db, householdId, options = {}) {
  const { start, end } = reportRange(options.mode, options.period)
  if (!['purchase', 'cooking'].includes(options.type)) throw new Error('花费类型无效')
  const dateKey = options.dateKey
  if (dateKey != null) {
    if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || dateKey < start || dateKey >= end) throw new Error('明细日期不在报告范围内')
    const parsed = new Date(`${dateKey}T00:00:00Z`)
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateKey) throw new Error('明细日期无效')
  }
  const cursor = options.cursor && typeof options.cursor === 'object' && /^[a-f0-9]{64}$/.test(options.cursor.id)
    && /^\d{4}-\d{2}-\d{2}$/.test(options.cursor.dateKey) ? options.cursor : null
  const condition = {
    householdId, type: options.type, dateKey: dateKey == null ? db.command.gte(start).and(db.command.lt(end)) : dateKey,
  }
  const afterCursor = cursor ? db.command.and([condition, db.command.or([
    { dateKey: db.command.lt(cursor.dateKey) }, { dateKey: cursor.dateKey, _id: db.command.lt(cursor.id) },
  ])]) : condition
  const page = await db.collection('kitchen_expenses').where(afterCursor).orderBy('dateKey', 'desc').orderBy('_id', 'desc').limit(31).get()
  const rows = page.data.slice(0, 30).map((item) => ({
    id: item._id, dateKey: item.dateKey, namesText: (item.names || []).join('、'),
    actorName: item.actorName || '家庭成员', amountText: formatAmount(item.amountCents),
    hasAmount: Number.isSafeInteger(item.amountCents) && item.amountCents >= 0,
  }))
  const last = rows[rows.length - 1]
  return { householdId, dateKey: dateKey || null, rows, nextCursor: page.data.length > 30 ? { id: last.id, dateKey: last.dateKey } : null }
}

module.exports = { expenseReport, expenseRecords }
