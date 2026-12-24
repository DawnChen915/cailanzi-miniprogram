function chinaDateKey(value = Date.now()) {
  const date = new Date(Number(value) + 8 * 3600000)
  const pad = (part) => String(part).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function activityTimestamp(value) {
  if (value instanceof Date) return value.getTime()
  if (value && typeof value === 'object' && value.$date) return new Date(value.$date).getTime()
  const timestamp = new Date(value || 0).getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}

function activityTimeLabel(activity) {
  const timestamp = activityTimestamp(activity && activity.createdAt)
  if (!timestamp) return ''
  const now = Date.now()
  if (now - timestamp >= 0 && now - timestamp < 60000) return '刚刚'
  const shifted = new Date(timestamp + 8 * 3600000)
  const pad = (part) => String(part).padStart(2, '0')
  if ((activity.targetDate || chinaDateKey(timestamp)) === chinaDateKey(now)) return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
  return `${shifted.getUTCMonth() + 1}月${shifted.getUTCDate()}日`
}

function activityText(activity, household) {
  const member = (household.members || []).find((item) => item.id === activity.actorOpenId)
  const actor = activity.actorName || (member && member.nickname) || '家庭成员'
  const recipeNames = Array.isArray(activity.recipeNames) ? activity.recipeNames.filter(Boolean) : []
  const recipes = recipeNames.slice(0, 3).join('、') || '一道菜'
  const labels = {
    recipe_wanted: `想吃${recipes}`,
    cooking_completed: `做了${recipes}`,
    dinner_decided: `定了今晚吃${recipes}`,
    purchase_completed: `买了${activity.detail || '食材'}`,
    household_created: '创建了家庭厨房',
    household_renamed: '修改了家庭名称',
    member_joined: '加入了家庭',
    member_removed: '移除了一位成员',
    owner_transferred: `将户主转让给了${activity.detail || '一位成员'}`,
  }
  return `${actor}${labels[activity.type] || '更新了家庭厨房'}`
}

function decorateActivities(items, household) {
  const iconMap = { recipe_wanted: '想', cooking_completed: '✓', dinner_decided: '✓', purchase_completed: '买', member_joined: '+', member_removed: '−', owner_transferred: '主', household_created: '家', household_renamed: '家' }
  return (Array.isArray(items) ? items : []).map((activity) => ({
    ...activity,
    text: activityText(activity, household),
    timeLabel: activityTimeLabel(activity),
    icon: iconMap[activity.type] || '·',
    tone: ['cooking_completed', 'dinner_decided'].includes(activity.type) ? 'completed' : activity.type === 'recipe_wanted' ? 'wanted' : 'household',
    isToday: (activity.targetDate || chinaDateKey(activityTimestamp(activity.createdAt))) === chinaDateKey(),
  }))
}

module.exports = { chinaDateKey, decorateActivities }
