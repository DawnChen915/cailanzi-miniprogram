function safeDate(value) {
  const text = typeof value === 'string' ? value.trim().slice(0, 10) : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? text : ''
}

// Only explicit packaging dates participate; storage advice stays informational.
function effectiveReminderDate(item) {
  return safeDate(item && item.labelExpiryDate)
    || safeDate(item && item.expireDate)
}

function expiringSummary(pantry, leadDays, now = Date.now()) {
  const relevant = (Array.isArray(pantry) ? pantry : []).map((item) => ({ item, effectiveDate: effectiveReminderDate(item) })).filter(({ item, effectiveDate }) => {
    if (!effectiveDate || item.category === 'seasoning' || item.expiryReminderIgnored === true) return false
    const expiry = new Date(`${effectiveDate}T23:59:59+08:00`).getTime()
    return Math.ceil((expiry - now) / 86400000) <= Number(leadDays || 0)
  })
  const names = Array.from(new Set(relevant.map(({ item }) => String(item.name || '食材').trim().slice(0, 12) || '食材')))
  const expired = relevant.filter(({ effectiveDate }) => new Date(`${effectiveDate}T23:59:59+08:00`).getTime() < now)
  return {
    total: names.length,
    expired: new Set(expired.map(({ item }) => item.ingredientId || item.name)).size,
    names,
    nearestDate: relevant.map(({ effectiveDate }) => effectiveDate).sort()[0] || '',
  }
}

module.exports = { effectiveReminderDate, expiringSummary, safeDate }
