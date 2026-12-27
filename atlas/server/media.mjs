// Play-X Studio Cloudflare R2 사진·문서·자료팩 3단계 스트리밍 업로드 및 안전 전송 서버
// R2 바인딩: env.MEDIA_BUCKET · 메타데이터 D1: env.APP_DB (post_attachments, upload_intents, download_events, r2_delete_queue)
import {
  authenticateRequest,
  endpoint,
  fail,
  hasPermission,
  isoAt,
  jsonResp,
  parseIsoMs,
  requireSameOrigin
} from './auth.mjs'
import { inspectZipArchive } from './zip-scan.mjs'
import { verifyTurnstile } from './turnstile.mjs'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MiB
const MAX_DOC_BYTES = 10 * 1024 * 1024 // 10 MiB
const MAX_PACK_BYTES = 25 * 1024 * 1024 // 25 MiB
const DAILY_QUOTA_BYTES = 200 * 1024 * 1024 // 200 MiB/일
const INTENT_TTL_MS = 15 * 60 * 1000
const DAY = 86_400_000
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const LEGACY_OFFICE_RE = /\.(hwp|doc|ppt|xls)$/i
const ALLOWED_PURPOSES = new Set(['attachment', 'inline', 'thumb', 'screenshot', 'pack'])
const utf8Fatal = new TextDecoder('utf-8', { fatal: true })

const ALLOWED_TYPES = {
  'image/png': { kind: 'image', ext: 'png', maxBytes: MAX_IMAGE_BYTES, inline: true },
  'image/jpeg': { kind: 'image', ext: 'jpg', maxBytes: MAX_IMAGE_BYTES, inline: true },
  'image/webp': { kind: 'image', ext: 'webp', maxBytes: MAX_IMAGE_BYTES, inline: true },
  'image/gif': { kind: 'image', ext: 'gif', maxBytes: MAX_IMAGE_BYTES, inline: true },
  'application/pdf': { kind: 'doc', ext: 'pdf', maxBytes: MAX_DOC_BYTES, inline: false },
  'text/plain': { kind: 'doc', ext: 'txt', maxBytes: MAX_DOC_BYTES, inline: false },
  'application/json': { kind: 'doc', ext: 'json', maxBytes: MAX_DOC_BYTES, inline: false },
  'application/zip': { kind: 'pack', ext: 'zip', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'zip' },
  'application/x-zip-compressed': { kind: 'pack', ext: 'zip', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'zip' },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { kind: 'pack', ext: 'pptx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'pptx' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { kind: 'pack', ext: 'docx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'docx' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { kind: 'pack', ext: 'xlsx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'xlsx' },
  'application/haansofthwpx': { kind: 'pack', ext: 'hwpx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'hwpx' },
  'application/hwp+zip': { kind: 'pack', ext: 'hwpx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'hwpx' },
  'application/vnd.hancom.hwpx': { kind: 'pack', ext: 'hwpx', maxBytes: MAX_PACK_BYTES, inline: false, zipKind: 'hwpx' }
}

const EXT_TO_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  json: 'application/json',
  zip: 'application/zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  hwpx: 'application/vnd.hancom.hwpx'
}

function getAppDb(env) {
  const db = env?.APP_DB
  return db?.prepare && db?.batch ? db : null
}

function getBucket(env) {
  const b = env?.MEDIA_BUCKET
  return b?.put && b?.get && b?.delete ? b : null
}

function sanitizeFilename(raw, fallbackExt) {
  const base = String(raw || '')
    .replace(/[/\\]/g, '_')
    .replace(/[\x00-\x1f\x7f"<>:|?*]/g, '')
    .trim()
    .slice(0, 120)
  return base || `upload.${fallbackExt}`
}

function resolveMimeAndRule(rawMime, rawName) {
  const name = String(rawName || '').trim()
  if (LEGACY_OFFICE_RE.test(name)) {
    return { error: fail(415, 'legacy_office_blocked', '구형 오피스 파일(HWP·DOC·PPT·XLS)은 보안상 지원하지 않습니다. HWPX·PDF·PPTX로 변환해 올려 주십시오.') }
  }
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase()
  const extMatch = name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)
  const ext = extMatch ? extMatch[1] : ''
  // 브라우저는 .hwpx나 .pptx를 application/octet-stream이나 application/zip으로 보낼 수 있습니다.
  if (ext && ['hwpx', 'pptx', 'docx', 'xlsx'].includes(ext)) {
    const mapped = EXT_TO_MIME[ext]
    return { mime: mapped, rule: ALLOWED_TYPES[mapped] }
  }
  if (ALLOWED_TYPES[cleanMime]) {
    const rule = ALLOWED_TYPES[cleanMime]
    const normMime = cleanMime === 'application/x-zip-compressed' ? 'application/zip' : cleanMime
    return { mime: normMime, rule }
  }
  if (ext && EXT_TO_MIME[ext]) {
    const mapped = EXT_TO_MIME[ext]
    return { mime: mapped, rule: ALLOWED_TYPES[mapped] }
  }
  return { error: fail(415, 'unsupported_type', 'PNG·JPG·WebP·GIF 이미지, PDF·TXT·JSON 문서, PPTX·DOCX·XLSX·HWPX·ZIP 자료팩만 업로드할 수 있습니다.') }
}

function startsWithBytes(bytes, sig) {
  if (bytes.length < sig.length) return false
  for (let i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false
  return true
}

async function sha256HexBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function queueR2Delete(db, r2Key, errMsg = '', now = Date.now()) {
  const stamp = isoAt(now)
  try {
    await db.prepare(`INSERT INTO r2_delete_queue(r2_key, attempts, last_error, created_at, updated_at)
      VALUES (?1, 1, ?2, ?3, ?3)
      ON CONFLICT(r2_key) DO UPDATE SET attempts = attempts + 1, last_error = excluded.last_error, updated_at = excluded.updated_at`)
      .bind(r2Key, String(errMsg || '').slice(0, 300), stamp).run()
  } catch {}
}

export async function safeDeleteR2(bucket, db, r2Key, now = Date.now()) {
  try {
    await bucket.delete(r2Key)
    return true
  } catch (err) {
    await queueR2Delete(db, r2Key, err?.message || 'r2_delete_failed', now)
    return false
  }
}

export function verifyFileMagic(mime, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return false
  const rule = ALLOWED_TYPES[mime]
  if (rule?.zipKind) {
    return inspectZipArchive(bytes, rule.zipKind).ok
  }
  switch (mime) {
    case 'image/png':
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case 'image/jpeg':
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff])
    case 'image/webp':
      return bytes.length >= 12 &&
        startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    case 'image/gif':
      return startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
        startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
    case 'application/pdf':
      return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])
    case 'text/plain': {
      for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x00) return false
      try { utf8Fatal.decode(bytes); return true } catch { return false }
    }
    case 'application/json': {
      try { JSON.parse(utf8Fatal.decode(bytes)); return true } catch { return false }
    }
    default:
      return false
  }
}

function inspectFileDetailed(mime, bytes) {
  const rule = ALLOWED_TYPES[mime]
  if (!rule) return { ok: false, code: 'unsupported_type', message: '허용되지 않은 형식입니다.', flags: ['unsupported'] }
  if (rule.zipKind) return inspectZipArchive(bytes, rule.zipKind)
  if (!verifyFileMagic(mime, bytes)) {
    return { ok: false, code: 'invalid_file_signature', message: '파일 내용이 선언된 형식과 일치하지 않습니다.', flags: ['bad_magic'] }
  }
  return { ok: true, flags: [] }
}

async function readStreamWithCap(stream, maxBytes) {
  if (!stream) return new Uint8Array(0)
  if (stream instanceof Uint8Array) {
    if (stream.byteLength > maxBytes) throw { status: 413, code: 'too_large', message: '예약된 파일 크기를 초과했습니다.' }
    return stream
  }
  const reader = stream.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw { status: 413, code: 'too_large', message: '예약된 파일 크기를 초과했습니다.' }
      }
      chunks.push(chunk)
    }
  } finally {
    reader.releaseLock?.()
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.byteLength
  }
  return out
}

// 1단계: 업로드 예약 (POST /api/media/intents)
export const mediaIntentCreate = endpoint('POST', async ({ db, uid, env, request, body, now, stamp, opts }) => {
  if (!getBucket(env)) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')
  const originalRaw = String(body.originalName || '').trim()
  const sizeBytes = Number(body.sizeBytes)
  const boardId = typeof body.boardId === 'string' && ID_RE.test(body.boardId) ? body.boardId : 'free'
  const purpose = ALLOWED_PURPOSES.has(body.purpose) ? body.purpose : 'attachment'

  const resolved = resolveMimeAndRule(body.mimeType, originalRaw)
  if (resolved.error) return resolved.error
  const { mime, rule } = resolved

  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > rule.maxBytes) {
    const limitMb = Math.round(rule.maxBytes / (1024 * 1024))
    return fail(413, 'too_large', `허용 크기를 초과했습니다(최대 ${limitMb}MB).`)
  }

  const ts = await verifyTurnstile(env, request, body.turnstileToken ?? body['cf-turnstile-response'], 'upload', { fetchImpl: opts.fetch })
  if (!ts.ok) return fail(ts.status, ts.code, ts.message)

  // 일일 200MiB 업로더 할당량 검사
  const dailyRow = await db.prepare(`SELECT coalesce(sum(expected_size), 0) AS used
    FROM upload_intents WHERE uploader_id = ?1 AND created_at > ?2 AND status IN ('created', 'uploaded', 'completed')`)
    .bind(uid, isoAt(now - DAY)).first()
  if ((dailyRow?.used || 0) + sizeBytes > DAILY_QUOTA_BYTES) {
    return fail(429, 'daily_quota_exceeded', '일일 업로드 허용량(200MB)을 초과했습니다. 내일 다시 시도해 주십시오.')
  }

  const id = crypto.randomUUID()
  const ym = stamp.slice(0, 7).replace('-', '/')
  const r2Key = `uploads/${ym}/${id}.${rule.ext}`
  const originalName = sanitizeFilename(originalRaw, rule.ext)
  const kind = purpose === 'thumb' && rule.kind === 'image' ? 'thumb' : rule.kind
  const expiresIso = isoAt(now + INTENT_TTL_MS)

  await db.prepare(`INSERT INTO upload_intents(
      id, uploader_id, board_id, purpose, kind, r2_key, original_name, mime_type,
      expected_size, status, expires_at, created_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'created', ?10, ?11)`)
    .bind(id, uid, boardId, purpose, kind, r2Key, originalName, mime, sizeBytes, expiresIso, stamp).run()

  return jsonResp({
    intent: {
      id,
      uploadUrl: `/api/media/intents/${id}`,
      completeUrl: `/api/media/intents/${id}/complete`,
      kind,
      purpose,
      mimeType: mime,
      expectedSize: sizeBytes,
      expiresAt: now + INTENT_TTL_MS
    }
  }, 201)
}, { permission: 'post:create', bucket: 'media.intent', limit: 20, windowMs: 3600_000 })

// 2단계: R2 바이너리 직송 (PUT /api/media/intents/:id)
export async function mediaIntentUpload(context, opts = {}) {
  const { request, env, params } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'PUT') return fail(405, 'method', 'PUT 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')

  const db = getAppDb(env)
  const bucket = getBucket(env)
  if (!db || !bucket) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')

  const auth = await authenticateRequest(request, env, url, now)
  if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
  if (!hasPermission(auth, 'post:create')) return fail(403, 'forbidden', '파일 업로드 권한이 없습니다.')

  const id = String(params?.id || '').trim()
  if (!ID_RE.test(id)) return fail(400, 'invalid_id', '업로드 예약 식별자를 확인해 주십시오.')

  const intent = await db.prepare(`SELECT * FROM upload_intents WHERE id = ?1 AND uploader_id = ?2`)
    .bind(id, auth.row.user_id).first()
  if (!intent) return fail(404, 'not_found', '업로드 예약을 찾을 수 없습니다.')
  if (intent.status !== 'created') return fail(409, 'intent_used', '이미 사용되었거나 완료된 업로드 예약입니다.')
  if (parseIsoMs(intent.expires_at) < now) {
    await db.prepare(`UPDATE upload_intents SET status = 'expired' WHERE id = ?1`).bind(id).run()
    return fail(410, 'intent_expired', '업로드 예약 시간이 만료되었습니다. 다시 시도해 주십시오.')
  }

  const cl = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(cl) && cl > intent.expected_size) {
    return fail(413, 'too_large', '예약된 파일 크기를 초과했습니다.')
  }

  let uploadedBytes = 0
  try {
    // Cloudflare Workers 환경에서 FixedLengthStream을 지원하고 정확한 Content-Length가 있으면 스트림 직송합니다.
    if (typeof globalThis.FixedLengthStream === 'function' && request.body && Number.isInteger(cl) && cl === intent.expected_size) {
      const fixed = new globalThis.FixedLengthStream(intent.expected_size)
      const pipePromise = request.body.pipeTo(fixed.writable)
      await Promise.all([
        bucket.put(intent.r2_key, fixed.readable, {
          httpMetadata: { contentType: intent.mime_type },
          customMetadata: { intentId: id, uploaderId: auth.row.user_id }
        }),
        pipePromise
      ])
      uploadedBytes = intent.expected_size
    } else {
      const buf = request.body
        ? await readStreamWithCap(request.body, intent.expected_size)
        : new Uint8Array(await request.arrayBuffer())
      if (buf.byteLength <= 0) return fail(400, 'empty_body', '빈 파일은 업로드할 수 없습니다.')
      if (buf.byteLength > intent.expected_size) return fail(413, 'too_large', '예약된 파일 크기를 초과했습니다.')
      await bucket.put(intent.r2_key, buf, {
        httpMetadata: { contentType: intent.mime_type },
        customMetadata: { intentId: id, uploaderId: auth.row.user_id }
      })
      uploadedBytes = buf.byteLength
    }
  } catch (err) {
    if (err?.status === 413) return fail(413, err.code, err.message)
    await safeDeleteR2(bucket, db, intent.r2_key, now)
    return fail(502, 'storage_error', '파일을 저장소에 전송하지 못했습니다.')
  }

  await db.prepare(`UPDATE upload_intents SET status = 'uploaded', uploaded_size = ?1 WHERE id = ?2 AND status = 'created'`)
    .bind(uploadedBytes, id).run()

  return jsonResp({ ok: true, id, uploadedSize: uploadedBytes })
}

// 3단계: 매직바이트 · OOXML/HWPX · ZIP 중앙 디렉터리 보안 검사 및 첨부 확정 (POST /api/media/intents/:id/complete)
export const mediaIntentComplete = endpoint('POST', async ({ db, uid, env, params, now, stamp }) => {
  const bucket = getBucket(env)
  if (!bucket) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')

  const id = String(params.id || '').trim()
  if (!ID_RE.test(id)) return fail(400, 'invalid_id', '업로드 예약 식별자를 확인해 주십시오.')

  const intent = await db.prepare(`SELECT * FROM upload_intents WHERE id = ?1 AND uploader_id = ?2`).bind(id, uid).first()
  if (!intent) return fail(404, 'not_found', '업로드 예약을 찾을 수 없습니다.')
  if (intent.status === 'completed' && intent.attachment_id) {
    const existing = await db.prepare(`SELECT * FROM post_attachments WHERE id = ?1`).bind(intent.attachment_id).first()
    if (existing) {
      return jsonResp({
        attachment: {
          id: existing.id,
          url: `/api/media/${existing.id}`,
          originalName: existing.original_name,
          mimeType: existing.mime_type,
          sizeBytes: existing.size_bytes,
          kind: existing.kind,
          purpose: existing.purpose,
          scanStatus: existing.scan_status,
          status: existing.status,
          createdAt: parseIsoMs(existing.created_at)
        }
      })
    }
  }
  if (intent.status !== 'uploaded') return fail(409, 'intent_not_uploaded', '파일 전송이 먼저 완료되어야 합니다.')

  const obj = await bucket.get(intent.r2_key)
  if (!obj) return fail(404, 'not_found', '저장소에서 업로드된 파일을 찾을 수 없습니다.')

  const bytes = obj.body instanceof Uint8Array
    ? obj.body
    : obj.arrayBuffer
      ? new Uint8Array(await obj.arrayBuffer())
      : await readStreamWithCap(obj.body, MAX_PACK_BYTES)

  const scan = inspectFileDetailed(intent.mime_type, bytes)
  if (!scan.ok) {
    await safeDeleteR2(bucket, db, intent.r2_key, now)
    await db.prepare(`UPDATE upload_intents SET status = 'failed', completed_at = ?1 WHERE id = ?2`).bind(stamp, id).run()
    return fail(415, scan.code, scan.message)
  }

  const attId = crypto.randomUUID()
  const sha = await sha256HexBytes(bytes)

  const [ins] = await db.batch([
    db.prepare(`INSERT INTO post_attachments(
        id, post_id, uploader_id, r2_key, original_name, mime_type, size_bytes, kind, purpose,
        sha256, scan_status, scan_flags_json, status, created_at
      ) VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'clean', ?10, 'pending', ?11)`)
      .bind(attId, uid, intent.r2_key, intent.original_name, intent.mime_type, bytes.byteLength,
        intent.kind, intent.purpose, sha, JSON.stringify(scan.flags || []), stamp),
    db.prepare(`UPDATE upload_intents SET status = 'completed', attachment_id = ?1, completed_at = ?2
      WHERE id = ?3 AND status = 'uploaded'`).bind(attId, stamp, id)
  ])
  if (!ins.meta?.changes) return fail(500, 'server', '첨부파일 확정에 실패했습니다.')

  return jsonResp({
    attachment: {
      id: attId,
      url: `/api/media/${attId}`,
      originalName: intent.original_name,
      mimeType: intent.mime_type,
      sizeBytes: bytes.byteLength,
      kind: intent.kind,
      purpose: intent.purpose,
      sha256: sha,
      scanStatus: 'clean',
      status: 'pending',
      createdAt: now
    }
  }, 201)
}, { permission: 'post:create', bucket: 'media.complete', limit: 30, windowMs: 3600_000 })

// 기존 단일 multipart 업로드 하위 호환 유지 (POST /api/media/upload)
export async function mediaUpload(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'POST') return fail(405, 'method', 'POST 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')

  const db = getAppDb(env)
  const bucket = getBucket(env)
  if (!db || !bucket) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')

  const auth = await authenticateRequest(request, env, url, now)
  if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
  if (!hasPermission(auth, 'post:create')) return fail(403, 'forbidden', '파일 업로드 권한이 없습니다.')

  const ct = request.headers.get('Content-Type') || ''
  if (!ct.toLowerCase().includes('multipart/form-data')) {
    return fail(415, 'multipart_required', 'multipart/form-data 형식으로 파일을 보내 주십시오.')
  }
  const cl = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(cl) && cl > MAX_PACK_BYTES + 256 * 1024) {
    return fail(413, 'too_large', '파일 크기는 최대 25MB까지 허용합니다.')
  }

  let form
  try { form = await request.formData() } catch { return fail(400, 'invalid_form', '업로드 요청을 해석하지 못했습니다.') }
  const file = form.get('file')
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    return fail(400, 'file_required', '업로드할 file 필드가 필요합니다.')
  }

  const resolved = resolveMimeAndRule(file.type, file.name)
  if (resolved.error) return resolved.error
  const { mime, rule } = resolved

  if (file.size <= 0 || file.size > rule.maxBytes) {
    const limitMb = Math.round(rule.maxBytes / (1024 * 1024))
    return fail(413, 'too_large', `${rule.kind === 'image' ? '이미지' : '파일'} 크기는 최대 ${limitMb}MB까지 허용합니다.`)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length <= 0 || bytes.length > rule.maxBytes) {
    return fail(413, 'too_large', '허용된 파일 크기를 초과했습니다.')
  }
  const scan = inspectFileDetailed(mime, bytes)
  if (!scan.ok) return fail(415, scan.code, scan.message)

  const id = crypto.randomUUID()
  const nowIso = isoAt(now)
  const ym = nowIso.slice(0, 7).replace('-', '/')
  const r2Key = `uploads/${ym}/${id}.${rule.ext}`
  const originalName = sanitizeFilename(file.name, rule.ext)
  const sha = await sha256HexBytes(bytes)
  const legacyKind = rule.kind === 'image' ? 'image' : 'file'

  try {
    await bucket.put(r2Key, bytes, {
      httpMetadata: { contentType: mime },
      customMetadata: { attachmentId: id, uploaderId: auth.row.user_id }
    })
  } catch {
    return fail(502, 'storage_error', '파일 저장소에 업로드하지 못했습니다.')
  }

  try {
    await db.prepare(`
      INSERT INTO post_attachments (id, post_id, uploader_id, r2_key, original_name, mime_type, size_bytes, kind, sha256, scan_status, status, created_at)
      VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'clean', 'pending', ?9)
    `).bind(id, auth.row.user_id, r2Key, originalName, mime, bytes.length, legacyKind, sha, nowIso).run()
  } catch {
    await safeDeleteR2(bucket, db, r2Key, now)
    return fail(500, 'server', '첨부파일 정보를 저장하지 못했습니다.')
  }

  return jsonResp({
    attachment: {
      id,
      url: `/api/media/${id}`,
      originalName,
      mimeType: mime,
      sizeBytes: bytes.length,
      kind: legacyKind,
      status: 'pending',
      createdAt: parseIsoMs(nowIso)
    }
  }, 201)
}

export async function mediaItem(context, opts = {}) {
  const { request } = context
  if (request.method === 'GET') return getMedia(context, opts)
  if (request.method === 'DELETE') return deleteMedia(context, opts)
  return fail(405, 'method', 'GET 또는 DELETE 요청만 허용합니다.')
}

async function getMedia(context, opts = {}) {
  const { request, env, params } = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, true)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')

  const db = getAppDb(env)
  const bucket = getBucket(env)
  if (!db || !bucket) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')

  const id = String(params?.id || '').trim()
  if (!ID_RE.test(id)) return fail(400, 'invalid_id', '첨부파일 식별자를 확인해 주십시오.')

  try {
    const [auth, row] = await Promise.all([
      authenticateRequest(request, env, url, now),
      db.prepare(`
        SELECT a.*, p.status AS post_status, p.author_id AS post_author_id, p.review_status AS post_review_status,
               b.read_min_rank AS board_read_min_rank
        FROM post_attachments a
        LEFT JOIN posts p ON p.id = a.post_id
        LEFT JOIN boards b ON b.id = p.board_id
        WHERE a.id = ?1
      `).bind(id).first()
    ])
    if (!row || row.status === 'deleted' || row.scan_status === 'blocked') {
      return fail(404, 'not_found', '첨부파일을 찾을 수 없습니다.')
    }

    const isUploader = Boolean(auth && auth.row.user_id === row.uploader_id)
    const isAuthor = Boolean(auth && auth.row.user_id === row.post_author_id)
    const isMod = hasPermission(auth, 'post:moderate') || hasPermission(auth, 'content:review')
    const viewerRank = auth?.row?.role_rank ?? 0
    let isPubliclyCacheable = false

    // F5: 미승인(pending) 첨부와 비공개·심사 대기 글 첨부는 작성자·업로더·운영자 외 전면 404 차단
    if (row.status === 'pending') {
      if (!isUploader && !isMod) return fail(404, 'not_found', '첨부파일을 찾을 수 없습니다.')
    } else if (row.status === 'attached') {
      if (row.post_status === 'published' && viewerRank >= (row.board_read_min_rank ?? 0)) {
        isPubliclyCacheable = (row.board_read_min_rank ?? 0) === 0
      } else if (!isUploader && !isAuthor && !isMod) {
        return fail(404, 'not_found', '첨부파일을 찾을 수 없습니다.')
      }
    }

    const obj = await bucket.get(row.r2_key)
    if (!obj) return fail(404, 'not_found', '저장소에서 파일을 찾을 수 없습니다.')

    // 문서·자료팩 다운로드 1일 1회 중복 제거 집계
    const rule = ALLOWED_TYPES[row.mime_type]
    if (!rule?.inline && row.status === 'attached') {
      const viewerKey = auth ? `u:${auth.row.user_id}` : `g:${request.headers.get('CF-Connecting-IP') || 'local'}`
      const viewerHash = await sha256HexBytes(new TextEncoder().encode(viewerKey))
      const day = isoAt(now).slice(0, 10)
      try {
        const dl = await db.prepare(`INSERT OR IGNORE INTO download_events(attachment_id, viewer_hash, day, created_at)
          VALUES (?1, ?2, ?3, ?4)`).bind(id, viewerHash, day, isoAt(now)).run()
        if (dl.meta?.changes) {
          await db.prepare(`UPDATE post_attachments SET download_count = download_count + 1 WHERE id = ?1`).bind(id).run()
        }
      } catch {}
    }

    const dispositionType = rule?.inline ? 'inline' : 'attachment'
    const encodedName = encodeURIComponent(row.original_name)
    const headers = new Headers({
      'Content-Type': row.mime_type,
      'Content-Length': String(row.size_bytes),
      'Content-Disposition': `${dispositionType}; filename*=UTF-8''${encodedName}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': isPubliclyCacheable ? 'public, max-age=3600' : 'private, no-store'
    })
    return new Response(obj.body, { status: 200, headers })
  } catch {
    return fail(500, 'server', '첨부파일을 불러오지 못했습니다.')
  }
}

async function deleteMedia(context, opts = {}) {
  const { request, env, params } = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')

  const db = getAppDb(env)
  const bucket = getBucket(env)
  if (!db || !bucket) return fail(503, 'off', '파일 저장소가 연결되어 있지 않습니다.')

  const id = String(params?.id || '').trim()
  if (!ID_RE.test(id)) return fail(400, 'invalid_id', '첨부파일 식별자를 확인해 주십시오.')

  const auth = await authenticateRequest(request, env, url, now)
  if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')

  try {
    const row = await db.prepare('SELECT id, uploader_id, r2_key, status FROM post_attachments WHERE id = ?1').bind(id).first()
    if (!row || row.status === 'deleted') return fail(404, 'not_found', '첨부파일을 찾을 수 없습니다.')

    const isUploader = row.uploader_id === auth.row.user_id
    const isMod = hasPermission(auth, 'post:moderate')
    if (!isUploader && !isMod) return fail(403, 'forbidden', '첨부파일 삭제 권한이 없습니다.')

    await safeDeleteR2(bucket, db, row.r2_key, now)
    await db.prepare(`UPDATE post_attachments SET status = 'deleted' WHERE id = ?1`).bind(id).run()
    return jsonResp({ ok: true })
  } catch {
    return fail(500, 'server', '첨부파일을 삭제하지 못했습니다.')
  }
}
