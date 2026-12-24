const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { createSecurity, isMissingCollection, isMissingDocument } = require('./security')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const security = createSecurity(db)
const households = db.collection('households')
const members = db.collection('household_members')
const invites = db.collection('household_invites')
const states = db.collection('kitchen_states')
const users = db.collection('users')
const logs = db.collection('operation_logs')
const activities = db.collection('family_activities')
const wishes = db.collection('meal_wishes')
const recipeCollection = db.collection('recipes')
const customRecipeCollection = db.collection('custom_recipes')
const expenses = db.collection('kitchen_expenses')

const PAGE_SIZE = 100

function safeText(value, fallback = '', maxLength = 40) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

function defaultState() {
  return { pantry: [], shopping: [], selectedIds: [], servings: 2, schemaVersion: 3, version: 1 }
}

async function readDocument(collection, id) {
  try {
    return (await collection.doc(id).get()).data || null
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

async function readUser(openId) {
  return readDocument(users, openId)
}

async function requireActiveUser(openId) {
  const user = await readUser(openId)
  if (!user) throw new Error('请先完成微信身份登录')
  if (user.status === 'disabled') throw new Error('当前账号已停用')
  return user
}

async function activeMember(openId) {
  const member = await readDocument(members, openId)
  return member && member.status === 'active' ? member : null
}

async function memberCount(householdId) {
  const result = await members.where({ householdId, status: 'active' }).count()
  return result.total
}

function chinaDateKey() {
  const date = new Date(Date.now() + 8 * 3600000)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

async function writeFamilyActivity(householdId, openId, type, payload = {}) {
  const user = await readUser(openId)
  const data = {
    householdId,
    actorOpenId: openId,
    actorName: safeText(user && user.nickname, '', 20) || '家庭成员',
    type,
    detail: safeText(payload.detail, '', 80),
    recipeIds: Array.isArray(payload.recipeIds) ? payload.recipeIds.slice(0, 20).map((id) => safeText(id, '', 120)).filter(Boolean) : [],
    recipeNames: Array.isArray(payload.recipeNames) ? payload.recipeNames.slice(0, 20).map((name) => safeText(name, '', 30)).filter(Boolean) : [],
    targetDate: safeText(payload.targetDate, chinaDateKey(), 10),
    createdAt: db.serverDate(),
  }
  const documentId = safeText(payload.documentId, '', 100)
  if (documentId) await activities.doc(documentId).set({ data })
  else await activities.add({ data })
}

async function writeLog(householdId, openId, action, detail = '') {
  await logs.add({
    data: {
      householdId,
      actorOpenId: openId,
      action,
      detail: safeText(detail, '', 80),
      createdAt: db.serverDate(),
    },
  })
  if (['household_created', 'household_renamed', 'member_joined', 'member_removed', 'owner_transferred'].includes(action)) {
    try { await writeFamilyActivity(householdId, openId, action, { detail }) } catch (error) { console.warn('family activity write failed', error) }
  }
}

// Creates the default one-person household and copies the legacy OpenID kitchen once.
async function createPersonalHousehold(openId, options = {}) {
  const user = await readUser(openId)
  const householdName = safeText(options.name, user && user.nickname ? `${user.nickname}的家` : '我的家庭', 20)
  const created = await households.add({
    data: {
      name: householdName,
      ownerOpenId: openId,
      status: 'active',
      maxMembers: 6,
      createdAt: db.serverDate(),
      updatedAt: db.serverDate(),
    },
  })
  const householdId = created._id
  await members.doc(openId).set({
    data: {
      householdId,
      openId,
      role: 'owner',
      status: 'active',
      joinedAt: db.serverDate(),
      updatedAt: db.serverDate(),
    },
  })

  const legacyState = options.migrateLegacy === false ? null : await readDocument(states, openId)
  if (legacyState && !(await readDocument(states, householdId))) {
    const migrated = { ...legacyState }
    delete migrated._id
    migrated.ownerOpenId = openId
    migrated.householdId = householdId
    migrated.legacyMigratedFrom = openId
    migrated.updatedAt = db.serverDate()
    await states.doc(householdId).set({ data: migrated })
  }

  await users.doc(openId).update({ data: { householdId, updatedAt: db.serverDate() } })
  await writeLog(householdId, openId, 'household_created', householdName)
  return { householdId, role: 'owner' }
}

// Returns the active membership and optionally the household already read during validation.
async function ensureHousehold(openId, options = {}) {
  const current = await activeMember(openId)
  if (current) {
    const household = await readDocument(households, current.householdId)
    if (household && household.status === 'active') {
      return options.includeHousehold ? { membership: current, household } : current
    }
  }
  const membership = await createPersonalHousehold(openId)
  if (!options.includeHousehold) return membership
  return { membership, household: await readDocument(households, membership.householdId) }
}

// Builds the public household snapshot while reusing known user/household reads when supplied.
async function publicHousehold(openId, options = {}) {
  const context = await ensureHousehold(openId, { includeHousehold: true })
  const { membership, household } = context
  const memberResult = await members.where({ householdId: membership.householdId, status: 'active' }).limit(10).get()
  const publicMembers = await Promise.all(memberResult.data.map(async (member) => {
    const user = member.openId === openId && options.currentUser ? options.currentUser : await readUser(member.openId)
    const nickname = safeText(user && user.nickname, '', 20) || (member.openId === openId ? '我' : '家庭成员')
    return {
      id: member.openId,
      nickname,
      avatarText: nickname.slice(0, 1),
      avatarUrl: safeText(user && user.avatarFileId, '', 600),
      role: member.role === 'owner' ? 'owner' : 'member',
      roleLabel: member.role === 'owner' ? '户主' : '成员',
      isSelf: member.openId === openId,
    }
  }))
  let recentActivities = []
  let mealWishes = []
  try {
    const activityResult = await activities.where({ householdId: membership.householdId }).orderBy('createdAt', 'desc').limit(20).get()
    recentActivities = activityResult.data.map((item) => ({
      id: item._id,
      type: item.type,
      detail: item.detail || '',
      actorOpenId: item.actorOpenId,
      actorName: safeText(item.actorName, '家庭成员', 20),
      recipeIds: Array.isArray(item.recipeIds) ? item.recipeIds : [],
      recipeNames: Array.isArray(item.recipeNames) ? item.recipeNames : [],
      targetDate: item.targetDate || '',
      createdAt: item.createdAt || null,
    }))
  } catch (error) {
    console.warn('household activity lookup failed', error)
  }
  try {
    const wishResult = await wishes.where({ householdId: membership.householdId, targetDate: chinaDateKey() }).limit(100).get()
    const activeMembers = new Map(publicMembers.map((member) => [member.id, member]))
    const grouped = new Map()
    wishResult.data.forEach((wish) => {
      const member = activeMembers.get(wish.openId)
      if (!member) return
      if (!grouped.has(wish.recipeId)) grouped.set(wish.recipeId, { recipeId: wish.recipeId, recipeName: safeText(wish.recipeName, '一道菜', 30), members: [] })
      grouped.get(wish.recipeId).members.push({ id: member.id, nickname: member.nickname, avatarText: member.avatarText, avatarUrl: member.avatarUrl, isSelf: member.isSelf })
    })
    mealWishes = Array.from(grouped.values()).map((item) => ({ ...item, count: item.members.length, wantedByMe: item.members.some((member) => member.isSelf) }))
      .sort((left, right) => right.count - left.count || left.recipeName.localeCompare(right.recipeName, 'zh-CN'))
  } catch (error) {
    console.warn('household wish lookup failed', error)
  }
  return {
    id: membership.householdId,
    name: safeText(household && household.name, '我的家庭', 20),
    role: membership.role === 'owner' ? 'owner' : 'member',
    roleLabel: membership.role === 'owner' ? '户主' : '成员',
    memberCount: publicMembers.length,
    maxMembers: Number(household && household.maxMembers || 6),
    members: publicMembers,
    mealWishes,
    recentActivities,
  }
}

// Stores one current-day wish per member and recipe; removing a wish does not create feed noise.
async function toggleWish(openId, recipeId, enabled) {
  const membership = await ensureHousehold(openId)
  const id = safeText(recipeId, '', 120)
  if (!id) throw new Error('请选择想吃的菜')
  let recipe = await readDocument(recipeCollection, id)
  if (!recipe || recipe.published !== true) {
    recipe = await readDocument(customRecipeCollection, id)
    if (!recipe || recipe.householdId !== membership.householdId) throw new Error('菜谱不存在')
  }
  const targetDate = chinaDateKey()
  const wishId = crypto.createHash('sha256').update(`${membership.householdId}:${targetDate}:${id}:${openId}`).digest('hex')
  const current = await readDocument(wishes, wishId)
  if (enabled && !current) {
    const user = await readUser(openId)
    await db.runTransaction(async (transaction) => {
      await transaction.collection('meal_wishes').doc(wishId).set({ data: { householdId: membership.householdId, openId, recipeId: id, recipeName: safeText(recipe.name, '一道菜', 30), targetDate, createdAt: db.serverDate(), updatedAt: db.serverDate() } })
      await transaction.collection('family_activities').doc(`wish_${wishId}`).set({ data: { householdId: membership.householdId, actorOpenId: openId, actorName: safeText(user && user.nickname, '', 20) || '家庭成员', type: 'recipe_wanted', detail: '', recipeIds: [id], recipeNames: [safeText(recipe.name, '一道菜', 30)], targetDate, createdAt: db.serverDate() } })
    })
  } else if (!enabled && current) {
    await wishes.doc(wishId).remove()
  }
  return publicHousehold(openId)
}

async function createInvite(openId) {
  const membership = await ensureHousehold(openId)
  const count = await memberCount(membership.householdId)
  const household = await readDocument(households, membership.householdId)
  const remainingSlots = Math.max(0, Number(household && household.maxMembers || 6) - count)
  if (!remainingSlots) throw new Error('家庭成员已达到上限')
  const token = crypto.randomBytes(18).toString('hex')
  const expiresAt = new Date(Date.now() + 7 * 86400000)
  // The household document is the shared capacity lock; issuing a new token invalidates older links.
  await db.runTransaction(async (transaction) => {
    const householdRef = transaction.collection('households').doc(membership.householdId)
    const currentHousehold = (await householdRef.get()).data
    if (!currentHousehold || currentHousehold.status !== 'active') throw new Error('家庭已不存在')
    const currentInviteStillActive = Boolean(currentHousehold.activeInviteToken)
      && new Date(currentHousehold.inviteExpiresAt || 0).getTime() > Date.now()
    const issuedRemaining = currentInviteStillActive
      ? Math.min(remainingSlots, Math.max(0, Number(currentHousehold.inviteRemaining || 0)))
      : remainingSlots
    if (!issuedRemaining) throw new Error('家庭成员已达到上限')
    await transaction.collection('household_invites').doc(token).set({
      data: {
        householdId: membership.householdId,
        inviterOpenId: openId,
        status: 'active',
        uses: 0,
        maxUses: issuedRemaining,
        expiresAt,
        createdAt: db.serverDate(),
      },
    })
    await householdRef.update({
      data: {
        activeInviteToken: token,
        inviteRemaining: issuedRemaining,
        inviteExpiresAt: expiresAt,
        updatedAt: db.serverDate(),
      },
    })
  })
  return { token, expiresInDays: 7 }
}

async function validInvite(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{36}$/.test(token)) throw new Error('邀请已失效')
  const invite = await readDocument(invites, safeText(token, '', 80))
  if (!invite || invite.status !== 'active') throw new Error('邀请已失效')
  if (new Date(invite.expiresAt).getTime() < Date.now()) throw new Error('邀请已过期')
  if (Number(invite.uses || 0) >= Number(invite.maxUses || 1)) throw new Error('邀请使用次数已达上限')
  const household = await readDocument(households, invite.householdId)
  if (!household || household.status !== 'active') throw new Error('家庭已不存在')
  if (!household.activeInviteToken || household.activeInviteToken !== safeText(token, '', 80)) throw new Error('邀请已更新，请让家人重新生成')
  if (Number(household.inviteRemaining || 0) <= 0) throw new Error('家庭成员已达到上限')
  return { invite, household }
}

async function previewInvite(openId, token) {
  const { invite, household } = await validInvite(token)
  const inviter = await readUser(invite.inviterOpenId)
  const current = await ensureHousehold(openId)
  return {
    token: safeText(token, '', 80),
    householdId: invite.householdId,
    householdName: safeText(household.name, '家庭厨房', 20),
    inviterName: safeText(inviter && inviter.nickname, '一位家人', 20),
    alreadyJoined: current.householdId === invite.householdId,
  }
}

async function archiveCurrentHousehold(openId, membership) {
  if (!membership) return
  const count = await memberCount(membership.householdId)
  if (membership.role === 'owner' && count > 1) throw new Error('请先转让户主或移除其他成员')
  if (membership.role === 'owner') {
    await households.doc(membership.householdId).update({ data: { status: 'archived', updatedAt: db.serverDate() } })
  }
}

// Invalidates outstanding capacity snapshots after a member leaves or is removed.
async function invalidateHouseholdInvite(householdId) {
  if (!householdId) return
  await households.doc(householdId).update({
    data: { activeInviteToken: '', inviteRemaining: 0, inviteExpiresAt: null, updatedAt: db.serverDate() },
  })
}

async function acceptInvite(openId, token) {
  const current = await activeMember(openId)
  // A phone that lost the reply asks again after the invite may already be used up.
  const issued = /^[a-f0-9]{36}$/.test(token) ? await readDocument(invites, token) : null
  if (current && issued && current.householdId === issued.householdId) return publicHousehold(openId)
  const { invite } = await validInvite(token)
  if (current && current.role === 'owner' && await memberCount(current.householdId) > 1) throw new Error('请先转让户主或移除其他成员')
  const safeToken = safeText(token, '', 80)
  // Revalidates and consumes invite capacity atomically with the membership switch.
  const outcome = await db.runTransaction(async (transaction) => {
    const inviteRef = transaction.collection('household_invites').doc(safeToken)
    const householdRef = transaction.collection('households').doc(invite.householdId)
    const memberRef = transaction.collection('household_members').doc(openId)
    const userRef = transaction.collection('users').doc(openId)
    const latestInvite = (await inviteRef.get()).data
    const latestHousehold = (await householdRef.get()).data
    let latestMember = null
    try {
      latestMember = (await memberRef.get()).data || null
    } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    const latestActiveMember = latestMember && latestMember.status === 'active' ? latestMember : null
    if (latestActiveMember && latestActiveMember.householdId === invite.householdId) return { joined: false }
    if (!latestInvite || latestInvite.status !== 'active') throw new Error('邀请已失效')
    if (new Date(latestInvite.expiresAt).getTime() < Date.now()) throw new Error('邀请已过期')
    if (!latestHousehold || latestHousehold.status !== 'active') throw new Error('家庭已不存在')
    if (latestHousehold.activeInviteToken !== safeToken) throw new Error('邀请已更新，请让家人重新生成')
    const remaining = Number(latestHousehold.inviteRemaining || 0)
    const uses = Number(latestInvite.uses || 0)
    const maxUses = Number(latestInvite.maxUses || 1)
    if (remaining <= 0 || uses >= maxUses) throw new Error('家庭成员已达到上限')
    const membershipChanged = Boolean(latestActiveMember) !== Boolean(current)
      || Boolean(latestActiveMember && current && (latestActiveMember.householdId !== current.householdId || latestActiveMember.role !== current.role))
    if (membershipChanged) throw new Error('家庭状态已变化，请刷新后重试')
    if (latestActiveMember && latestActiveMember.role === 'owner') {
      await transaction.collection('households').doc(latestActiveMember.householdId).update({
        data: { status: 'archived', activeInviteToken: '', inviteRemaining: 0, inviteExpiresAt: null, updatedAt: db.serverDate() },
      })
    } else if (latestActiveMember) {
      await transaction.collection('households').doc(latestActiveMember.householdId).update({
        data: { activeInviteToken: '', inviteRemaining: 0, inviteExpiresAt: null, updatedAt: db.serverDate() },
      })
    }
    await memberRef.set({
      data: {
        householdId: invite.householdId,
        openId,
        role: 'member',
        status: 'active',
        joinedAt: db.serverDate(),
        updatedAt: db.serverDate(),
      },
    })
    await userRef.update({ data: { householdId: invite.householdId, updatedAt: db.serverDate() } })
    const nextUses = uses + 1
    const nextRemaining = remaining - 1
    await inviteRef.update({ data: { uses: nextUses, status: nextUses >= maxUses ? 'exhausted' : 'active', updatedAt: db.serverDate() } })
    await householdRef.update({ data: { inviteRemaining: nextRemaining, updatedAt: db.serverDate() } })
    return { joined: true }
  })
  if (!outcome.joined) return publicHousehold(openId)
  const user = await readUser(openId)
  await writeLog(invite.householdId, openId, 'member_joined', safeText(user && user.nickname, '新成员', 20))
  return publicHousehold(openId)
}

// Copies the shared cost records page by page. Every copy has a fixed ID, so a try that broke off can simply run again.
async function copyExpenses(fromId, toId) {
  let cursor = ''
  while (true) {
    let page = []
    try {
      page = (await expenses.where({ householdId: fromId, ...(cursor ? { _id: db.command.gt(cursor) } : {}) }).orderBy('_id', 'asc').limit(PAGE_SIZE).get()).data
    } catch (error) {
      // Nobody has recorded a cost yet, so the collection does not exist.
      if (!isMissingCollection(error)) throw error
    }
    for (let index = 0; index < page.length; index += 20) {
      await Promise.all(page.slice(index, index + 20).map(({ _id, ...record }) => expenses
        .doc(crypto.createHash('sha256').update(`split:${toId}:${_id}`).digest('hex'))
        .set({ data: { ...record, householdId: toId } })))
    }
    if (page.length < PAGE_SIZE) return
    cursor = page[page.length - 1]._id
  }
}

function timeOf(value) { return new Date(value || 0).getTime() || 0 }

// Moves one member out of a shared household together with a full copy of the list, the pantry and the costs. The others
// keep the original, so phones still on 2.1.0 notice nothing except one member less.
async function leaveWithCopy(openId, membership, others) {
  const sharedId = membership.householdId
  const ownId = crypto.createHash('sha256').update(`split:${sharedId}:${openId}:${timeOf(membership.joinedAt)}`).digest('hex').slice(0, 32)
  const heir = membership.role === 'owner' ? others.slice().sort((left, right) => timeOf(left.joinedAt) - timeOf(right.joinedAt))[0]._id : ''
  await copyExpenses(sharedId, ownId)
  await db.runTransaction(async (transaction) => {
    const memberRef = transaction.collection('household_members').doc(openId)
    const current = (await memberRef.get()).data
    if (!current || current.status !== 'active' || current.householdId !== sharedId || current.role !== membership.role) throw new Error('家庭状态已变化，请刷新后重试')
    if (heir) {
      const heirRef = transaction.collection('household_members').doc(heir)
      const next = (await heirRef.get()).data
      if (!next || next.status !== 'active' || next.householdId !== sharedId) throw new Error('家庭状态已变化，请刷新后重试')
      await heirRef.update({ data: { role: 'owner', updatedAt: db.serverDate() } })
    }
    let state = null
    try {
      state = (await transaction.collection('kitchen_states').doc(sharedId).get()).data || null
    } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    if (state) {
      const { _id, ...copy } = state
      await transaction.collection('kitchen_states').doc(ownId).set({ data: { ...copy, householdId: ownId, ownerOpenId: openId, updatedAt: db.serverDate() } })
    }
    await transaction.collection('households').doc(ownId).set({
      data: { name: '我的家庭', ownerOpenId: openId, status: 'active', maxMembers: 6, splitFrom: sharedId, createdAt: db.serverDate(), updatedAt: db.serverDate() },
    })
    await transaction.collection('households').doc(sharedId).update({
      data: { ...(heir ? { ownerOpenId: heir } : {}), activeInviteToken: '', inviteRemaining: 0, inviteExpiresAt: null, updatedAt: db.serverDate() },
    })
    await memberRef.set({ data: { householdId: ownId, openId, role: 'owner', status: 'active', joinedAt: db.serverDate(), updatedAt: db.serverDate() } })
    await transaction.collection('users').doc(openId).update({ data: { householdId: ownId, updatedAt: db.serverDate() } })
  })
  await writeLog(sharedId, openId, 'member_split')
  return { id: ownId, splitFrom: sharedId }
}

// Since 2.2.0 a kitchen belongs to one person: what someone types must not reach other people. Only the kitchen's ID is
// returned, and an invite that is still going around stops working.
async function ownKitchen(openId) {
  const { membership, household } = await ensureHousehold(openId, { includeHousehold: true })
  const active = (await members.where({ householdId: membership.householdId, status: 'active' }).limit(PAGE_SIZE).get()).data
  const others = active.filter((member) => member._id !== openId)
  if (others.length) return leaveWithCopy(openId, membership, others)
  if (household && household.activeInviteToken) await invalidateHouseholdInvite(membership.householdId)
  return { id: membership.householdId, splitFrom: household && household.splitFrom || '' }
}

async function requireOwner(openId) {
  const membership = await ensureHousehold(openId)
  if (membership.role !== 'owner') throw new Error('只有户主可以进行此操作')
  return membership
}

async function updateHousehold(openId, payload = {}) {
  const membership = await requireOwner(openId)
  const name = safeText(payload.name, '', 20)
  if (!name) throw new Error('请填写家庭名称')
  await households.doc(membership.householdId).update({ data: { name, updatedAt: db.serverDate() } })
  await writeLog(membership.householdId, openId, 'household_renamed', name)
  return publicHousehold(openId)
}

async function removeMember(openId, memberOpenId) {
  const membership = await requireOwner(openId)
  const targetOpenId = safeText(memberOpenId, '', 80)
  if (!targetOpenId || targetOpenId === openId) throw new Error('不能移除当前户主')
  const target = await activeMember(targetOpenId)
  if (!target || target.householdId !== membership.householdId) throw new Error('成员不存在')
  const user = await readUser(targetOpenId)
  await members.doc(targetOpenId).remove()
  await invalidateHouseholdInvite(membership.householdId)
  await createPersonalHousehold(targetOpenId, { migrateLegacy: false })
  await writeLog(membership.householdId, openId, 'member_removed', safeText(user && user.nickname, '家庭成员', 20))
  return publicHousehold(openId)
}

// Hands household ownership to an existing member before the current owner leaves.
async function transferOwner(openId, memberOpenId) {
  const membership = await requireOwner(openId)
  const targetOpenId = safeText(memberOpenId, '', 80)
  if (!targetOpenId || targetOpenId === openId) throw new Error('请选择其他家庭成员')
  const target = await activeMember(targetOpenId)
  if (!target || target.householdId !== membership.householdId) throw new Error('成员不存在')
  await db.runTransaction(async (transaction) => {
    const owner = (await transaction.collection('household_members').doc(openId).get()).data
    const nextOwner = (await transaction.collection('household_members').doc(targetOpenId).get()).data
    if (!owner || owner.status !== 'active' || owner.role !== 'owner' || owner.householdId !== membership.householdId) throw new Error('当前账号已不是户主，请刷新后重试')
    if (!nextOwner || nextOwner.status !== 'active' || nextOwner.householdId !== membership.householdId) throw new Error('成员已变化，请刷新后重试')
    await transaction.collection('household_members').doc(targetOpenId).update({ data: { role: 'owner', updatedAt: db.serverDate() } })
    await transaction.collection('household_members').doc(openId).update({ data: { role: 'member', updatedAt: db.serverDate() } })
    await transaction.collection('households').doc(membership.householdId).update({ data: { ownerOpenId: targetOpenId, updatedAt: db.serverDate() } })
  })
  const user = await readUser(targetOpenId)
  await writeLog(membership.householdId, openId, 'owner_transferred', safeText(user && user.nickname, '家庭成员', 20))
  return publicHousehold(openId)
}

async function leaveHousehold(openId) {
  const membership = await ensureHousehold(openId)
  await archiveCurrentHousehold(openId, membership)
  await members.doc(openId).remove()
  await invalidateHouseholdInvite(membership.householdId)
  await createPersonalHousehold(openId, { migrateLegacy: false })
  return publicHousehold(openId)
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { success: false, message: '无法识别当前微信用户' }
  try {
    await security.guard(OPENID, 'household', event.action, event)
    const currentUser = await requireActiveUser(OPENID)
    // Phones on 2.1.0 do not send `solo` and keep their shared household.
    if (event.action === 'bootstrap' && event.solo === true) return { success: true, data: await ownKitchen(OPENID) }
    if (event.action === 'bootstrap') return { success: true, data: await publicHousehold(OPENID, { currentUser }) }
    if (event.action === 'createInvite') return { success: true, data: await createInvite(OPENID) }
    if (event.action === 'previewInvite') return { success: true, data: await previewInvite(OPENID, event.token) }
    if (event.action === 'acceptInvite') return { success: true, data: await acceptInvite(OPENID, event.token) }
    if (event.action === 'updateHousehold') return { success: true, data: await updateHousehold(OPENID, event.payload) }
    if (event.action === 'removeMember') return { success: true, data: await removeMember(OPENID, event.memberOpenId) }
    if (event.action === 'transferOwner') return { success: true, data: await transferOwner(OPENID, event.memberOpenId) }
    if (event.action === 'leaveHousehold') return { success: true, data: await leaveHousehold(OPENID) }
    if (event.action === 'toggleWish') return { success: true, data: await toggleWish(OPENID, event.recipeId, event.enabled === true) }
    throw new Error('不支持的家庭操作')
  } catch (error) {
    console.error('household function failed', error)
    return { success: false, message: error.message || '家庭服务暂时不可用', code: error.code, retryAfterSeconds: error.retryAfterSeconds }
  }
}
