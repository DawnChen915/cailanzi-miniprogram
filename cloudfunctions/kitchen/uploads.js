const crypto = require('crypto')
const { createSecurity, isMissingDocument } = require('./security')

const UPLOAD_KINDS = {
  receipt: { root: 'receipts', maxBytes: 2 * 1024 * 1024 },
  'recipe-image': { root: 'recipe-images', maxBytes: 5 * 1024 * 1024 },
  avatar: { root: 'avatars', maxBytes: 2 * 1024 * 1024 },
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const TICKET_TTL_MS = 24 * 60 * 60 * 1000

// Inspects the complete image signature instead of trusting client extensions or MIME types.
function imageContentType(buffer) {
  if (!Buffer.isBuffer(buffer)) return ''
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png'
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  return ''
}

function parseFileId(fileId) {
  if (typeof fileId !== 'string' || fileId.length > 600 || fileId !== fileId.trim()) return null
  const matched = /^cloud:\/\/([^/]+)\/([^?#]+)$/.exec(fileId)
  return matched ? { authority: matched[1], cloudPath: matched[2] } : null
}

function ticketId(environmentId, cloudPath) {
  return crypto.createHash('sha256').update(`${environmentId}:${cloudPath}`).digest('hex')
}

function kindDefinition(kind) {
  return Object.prototype.hasOwnProperty.call(UPLOAD_KINDS, kind) ? UPLOAD_KINDS[kind] : null
}

// Issues quota-backed upload tickets and validates bytes before the file can enter application data.
function createUploads(db, cloud) {
  const security = createSecurity(db)
  const tickets = db.collection('security_uploads')

  function environmentId() {
    const env = cloud.getWXContext().ENV
    if (typeof env !== 'string' || !env) throw new Error('无法确认当前云环境，请稍后重试')
    return env
  }

  async function assertActiveUser(openId) {
    let user
    try { user = (await db.collection('users').doc(openId).get()).data } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    if (!user || user.status === 'disabled') throw new Error('当前账号已停用')
  }

  async function uploadsSettings(openId) {
    await assertActiveUser(openId)
    const settings = await security.getSettings()
    security.assertFeature(settings, 'uploads')
    return settings
  }

  // Accepts only a file in the caller's own folder for this kind of picture.
  function locate(fileId, openId, kind) {
    const definition = kindDefinition(kind)
    const parsed = parseFileId(fileId)
    if (!definition || !parsed) throw new Error('图片地址无效')
    const env = environmentId()
    if (parsed.authority !== env && !parsed.authority.startsWith(`${env}.`)) throw new Error('图片不属于当前云环境')
    const callerKey = crypto.createHash('sha256').update(openId).digest('hex').slice(0, 32)
    const prefix = `${definition.root}/${callerKey}/`
    if (!parsed.cloudPath.startsWith(prefix) || !/^\d+-[a-f0-9]{24}\.(jpg|jpeg|png)$/.test(parsed.cloudPath.slice(prefix.length))) {
      throw new Error('图片不属于当前用户或上传路径已失效')
    }
    return { definition, env, cloudPath: parsed.cloudPath }
  }

  async function readTicket(fileId, openId, householdId, kind) {
    const { definition, env, cloudPath } = locate(fileId, openId, kind)
    const id = ticketId(env, cloudPath)
    let ticket
    try { ticket = (await tickets.doc(id).get()).data } catch (error) {
      if (!isMissingDocument(error)) throw error
    }
    if (!ticket || ticket.environmentId !== env || ticket.openId !== openId || ticket.householdId !== (householdId || '') || ticket.kind !== kind || ticket.cloudPath !== cloudPath) {
      throw new Error('上传凭证无效，请重新上传图片')
    }
    if (ticket.fileId && ticket.fileId !== fileId) throw new Error('图片地址与上传凭证不一致')
    return { id, ticket, definition }
  }

  // Consumes daily upload quota before issuing an unpredictable path; quota includes abandoned uploads.
  async function issue(openId, householdId, kind, extension) {
    const definition = kindDefinition(kind)
    const ext = typeof extension === 'string' ? extension.toLowerCase() : ''
    if (!definition) throw new Error('不支持的上传类型')
    if (!['jpg', 'jpeg', 'png'].includes(ext)) throw new Error('图片仅支持 JPG 或 PNG')
    const env = environmentId()
    const settings = await uploadsSettings(openId)
    await security.reserveDaily({ feature: 'uploads', openId, householdId: householdId || openId, settings })
    const callerKey = crypto.createHash('sha256').update(openId).digest('hex').slice(0, 32)
    const cloudPath = `${definition.root}/${callerKey}/${Date.now()}-${crypto.randomBytes(12).toString('hex')}.${ext}`
    const expiresAt = Date.now() + TICKET_TTL_MS
    await tickets.doc(ticketId(env, cloudPath)).set({ data: {
      openId, householdId: householdId || '', kind, environmentId: env, cloudPath,
      extension: ext, maxBytes: definition.maxBytes, expiresAt, issuedAt: db.serverDate(),
      fileId: '', validatedAt: null,
    } })
    return { cloudPath, maxBytes: definition.maxBytes, expiresAt }
  }

  // Names the ticket behind a receipt, so the scan quota can spend it in the same transaction.
  function receiptTicket(fileId) {
    const parsed = parseFileId(fileId)
    if (!parsed) throw new Error('图片地址无效')
    const env = environmentId()
    return { id: ticketId(env, parsed.cloudPath), fileId, cloudPath: parsed.cloudPath, environmentId: env }
  }

  // Verifies the server ticket before downloading; successful retries reuse the same permanent file ID. A picture that
  // is refused gets deleted, because nothing else will ever use or clean it up.
  async function validate(fileId, openId, householdId, kind) {
    const found = await readTicket(fileId, openId, householdId, kind)
    try {
      return await inspect(fileId, openId, found)
    } catch (error) {
      await discard(found.id, fileId)
      throw error
    }
  }

  async function inspect(fileId, openId, { id, ticket, definition }) {
    await uploadsSettings(openId)
    if (!Number.isFinite(ticket.expiresAt) || ticket.expiresAt <= Date.now()) throw new Error('上传凭证已过期，请重新上传图片')
    const file = await cloud.downloadFile({ fileID: fileId })
    const buffer = file && file.fileContent
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('图片读取失败')
    if (buffer.length > definition.maxBytes || buffer.length > ticket.maxBytes) throw new Error(`图片不能超过 ${definition.maxBytes / 1024 / 1024}MB`)
    const contentType = imageContentType(buffer)
    // Phones sometimes keep the old extension after compressing, so only the bytes decide.
    if (!contentType) throw new Error('图片仅支持 JPG 或 PNG')
    // A ticket can bind only one complete file ID even when two validations arrive concurrently.
    await db.runTransaction(async (transaction) => {
      const reference = transaction.collection('security_uploads').doc(id)
      const current = (await reference.get()).data
      if (!current || (current.fileId && current.fileId !== fileId)) throw new Error('图片地址与上传凭证不一致')
      if (current.rejectedAt) throw new Error('图片没有通过检查，请重新上传')
      if (current.expiresAt <= Date.now()) throw new Error('上传凭证已过期，请重新上传图片')
      await reference.update({ data: { fileId, validatedAt: db.serverDate() } })
    })
    return { buffer, contentType, fileId }
  }

  // Marks the ticket before deleting, so a picture that another request accepted in the meantime is never removed.
  async function discard(id, fileId) {
    try {
      const unused = await db.runTransaction(async (transaction) => {
        const reference = transaction.collection('security_uploads').doc(id)
        const current = (await reference.get()).data
        if (!current || current.validatedAt) return false
        await reference.update({ data: { rejectedAt: db.serverDate() } })
        return true
      })
      if (unused) await cloud.deleteFile({ fileList: [fileId] })
    } catch (error) {
      console.warn('rejected picture cleanup skipped', error.message || error)
    }
  }

  // Receipts are only needed for one recognition, so the caller's own file goes whether or not that worked.
  async function removeReceipt(fileId, openId) {
    try {
      locate(fileId, openId, 'receipt')
      await cloud.deleteFile({ fileList: [fileId] })
    } catch (error) {
      console.warn('receipt cleanup skipped', error.message || error)
    }
  }

  return { issue, validate, receiptTicket, removeReceipt }
}

module.exports = { createUploads }
