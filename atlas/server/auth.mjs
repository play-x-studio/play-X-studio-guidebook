// Google 인증과 세션. 미가입자와 승인 전 계정에는 회원 자료를 반환하지 않습니다.
// 단일 회원 정본 D1: env.APP_DB (play-x-community / play-x-community-preview)
import { learningPaths } from '../site/content/v2/paths.mjs'
import { isValidOfficeCode, officeNameOf, schoolLevelFromKind } from './neis.mjs'
import { turnstilePublicConfig } from './turnstile.mjs'

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

const OAUTH_TTL_MS = 10 * 60 * 1000
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000
const JWKS_TTL_MS = 60 * 60 * 1000
const PBKDF2_ITERATIONS = 100_000
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ALLOWED_PRESETS = new Set(['user', 'sparkles', 'compass', 'book-open', 'box', 'layers'])
const ALLOWED_AVATAR_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png'])
const ALLOWED_SCHOOL_LEVELS = new Set(['elementary', 'middle', 'high', 'other'])
const ALLOWED_SCHOOL_SOURCES = new Set(['', 'neis', 'manual', 'none'])
const AUTO_NICKNAME_RE = /^교사_[0-9a-f]{8}$/
const SCHOOL_CODE_RE = /^[A-Za-z0-9]{4,16}$/
const DATA_AVATAR_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/
const ITEM_ID_RE = /^[a-z0-9-]{1,64}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const DEFAULT_JOB_TITLE = '수업 게임 제작자'
const MAX_AVATAR_DATA_LEN = 180 * 1024
const MAX_PROFILE_BODY = 200 * 1024
const MAX_SYNC_BODY = 36 * 1024
const MAX_SMALL_BODY = 8 * 1024

export const BASE_HEADERS = {
  'Cache-Control': 'no-store, no-transform',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-origin'
}

let jwksCache = { keys: null, fetchedAt: 0 }

export function clearJwksCache() {
  jwksCache = { keys: null, fetchedAt: 0 }
}

export function isoAt(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function parseIsoMs(value) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string' || !value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function makeHeaders(extra = [], base = BASE_HEADERS) {
  const h = new Headers(base)
  for (const [k, v] of extra) h.append(k, v)
  return h
}

export function jsonResp(body, status = 200, extraHeaders = []) {
  const h = makeHeaders(extraHeaders)
  h.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers: h })
}

export function fail(status, code, message, extraHeaders = []) {
  return jsonResp({ error: { code, message } }, status, extraHeaders)
}

function redirectResp(location, extraHeaders = []) {
  const h = makeHeaders(extraHeaders)
  h.set('Location', location)
  return new Response(null, { status: 302, headers: h })
}

function bytesToB64(bytes) {
  let out = ''
  const chunk = 0x2000
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(out)
}

function bytesToB64u(bytes) {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64uToBytes(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) throw Error('invalid_b64u')
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4))
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToHex(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0')
  return s
}

function randomToken(numBytes = 32) {
  const bytes = new Uint8Array(numBytes)
  crypto.getRandomValues(bytes)
  return bytesToB64u(bytes)
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ab = encoder.encode(a)
  const bb = encoder.encode(b)
  const len = Math.max(ab.length, bb.length)
  let diff = ab.length ^ bb.length
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0)
  return diff === 0
}

async function hmacBytes(secret, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

async function hmacHex(secret, text) {
  return bytesToHex(await hmacBytes(secret, text))
}

export async function sha256B64u(text) {
  const buf = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return bytesToB64u(new Uint8Array(buf))
}

async function derivePbkdf2(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
    key,
    256
  )
  return bytesToB64u(new Uint8Array(bits))
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const dk = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS)
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToB64u(salt)}$${dk}`
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') {
    await derivePbkdf2(typeof password === 'string' ? password : 'dummy', b64uToBytes(DUMMY_SALT_B64U), PBKDF2_ITERATIONS)
    return false
  }
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    await derivePbkdf2(password, b64uToBytes(DUMMY_SALT_B64U), PBKDF2_ITERATIONS)
    return false
  }
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > PBKDF2_ITERATIONS) {
    await derivePbkdf2(password, b64uToBytes(DUMMY_SALT_B64U), PBKDF2_ITERATIONS)
    return false
  }
  try {
    const salt = b64uToBytes(parts[2])
    const derived = await derivePbkdf2(password, salt, iterations)
    return timingSafeEqualStr(derived, parts[3])
  } catch {
    return false
  }
}

async function signPayload(secret, obj) {
  const body = bytesToB64u(encoder.encode(JSON.stringify(obj)))
  const sig = bytesToB64u(await hmacBytes(secret, 'px-oauth-v1:' + body))
  return body + '.' + sig
}

async function verifyPayload(secret, token) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, sig] = parts
  const expected = bytesToB64u(await hmacBytes(secret, 'px-oauth-v1:' + body))
  if (!timingSafeEqualStr(sig, expected)) return null
  try {
    return JSON.parse(decoder.decode(b64uToBytes(body)))
  } catch {
    return null
  }
}

function isLocalHostname(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function cookieContext(url) {
  const secure = url.protocol === 'https:'
  const allowed = secure || isLocalHostname(url.hostname)
  return {
    allowed,
    secure,
    sessionName: secure ? '__Host-px_session' : 'px_session',
    oauthName: secure ? '__Host-px_oauth' : 'px_oauth'
  }
}

function formatCookie(name, value, { secure, maxAge }) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

function parseCookies(header) {
  const map = new Map()
  if (!header) return map
  for (const raw of header.split(';')) {
    const idx = raw.indexOf('=')
    if (idx <= 0) continue
    const k = raw.slice(0, idx).trim()
    const v = raw.slice(idx + 1).trim()
    if (k && !map.has(k)) map.set(k, v)
  }
  return map
}

function sanitizeReturnTo(raw) {
  return raw === '#apply' ? '#apply' : '#login'
}

function buildAppRedirect(origin, hash, query = {}) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v != null && v !== '') params.set(k, String(v))
  }
  const qs = params.toString()
  return `${origin}/${qs ? '?' + qs : ''}${sanitizeReturnTo(hash)}`
}

function getAppDb(env) {
  const db = env?.APP_DB
  return db?.prepare && db?.batch ? db : null
}

export function isAuthEnabled(env) {
  return Boolean(
    env?.AUTH_ENABLED === '1' &&
    env?.AUTH_SECRET?.trim()?.length >= 16 &&
    getAppDb(env)
  )
}

export function isGoogleConfigured(env) {
  return Boolean(
    isAuthEnabled(env) &&
    env?.GOOGLE_CLIENT_ID?.trim() &&
    env?.GOOGLE_CLIENT_SECRET?.trim()
  )
}

export function requireSameOrigin(request, url, allowMissing = false) {
  const origin = request.headers.get('Origin')
  if (origin === null) return allowMissing
  return origin === url.origin
}

export async function readJsonBody(request, maxBytes) {
  const ct = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (ct !== 'application/json') return fail(415, 'json', 'JSON 형식으로 보내 주십시오.')
  const cl = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(cl) && cl > maxBytes) return fail(413, 'too_large', '요청 크기를 줄여 주십시오.')
  if (!request.body) return fail(400, 'invalid', '요청 본문이 비어 있습니다.')
  const reader = request.body.getReader()
  const buf = new Uint8Array(maxBytes)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.length > maxBytes) {
        void reader.cancel().catch(() => {})
        return fail(413, 'too_large', '요청 크기를 줄여 주십시오.')
      }
      buf.set(value, size)
      size += value.length
    }
    const text = decoder.decode(buf.subarray(0, size))
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fail(400, 'invalid', '요청 형식을 확인해 주십시오.')
    }
    return parsed
  } catch {
    return fail(400, 'invalid', '요청 형식을 확인해 주십시오.')
  } finally {
    reader.releaseLock()
  }
}

function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null
  const v = raw.trim().toLowerCase()
  if (!v || v.length > 254 || !EMAIL_RE.test(v)) return null
  return v
}

export function isAutoNickname(raw) {
  return typeof raw === 'string' && AUTO_NICKNAME_RE.test(raw.trim())
}

export function sanitizeDisplayName(raw, maxLen = 24) {
  if (typeof raw !== 'string') return ''
  return raw.normalize('NFC').replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

export function sanitizeNickname(raw) {
  const cleaned = sanitizeDisplayName(raw, 24)
  if (cleaned.length < 2 || cleaned.length > 24) return null
  return cleaned
}

export function validateSchoolFields(body, currentRow = {}, { requireSchool = false } = {}) {
  const hasAny = ['schoolSource', 'schoolName', 'schoolCode', 'schoolOfficeCode', 'schoolKind', 'schoolLevel']
    .some(k => k in body)
  let nextSource = currentRow.school_source || ''
  let nextName = currentRow.school_name || ''
  let nextCode = currentRow.school_code || ''
  let nextOfficeCode = currentRow.school_office_code || ''
  let nextOfficeName = currentRow.school_office_name || ''
  let nextKind = currentRow.school_kind || ''
  let nextLevel = currentRow.school_level ?? null

  if (!hasAny && !requireSchool) {
    return {
      ok: true,
      school_source: nextSource,
      school_name: nextName,
      school_code: nextCode,
      school_office_code: nextOfficeCode,
      school_office_name: nextOfficeName,
      school_kind: nextKind,
      school_level: nextLevel
    }
  }

  if ('schoolSource' in body) {
    if (typeof body.schoolSource !== 'string' || !ALLOWED_SCHOOL_SOURCES.has(body.schoolSource)) {
      return { ok: false, status: 400, code: 'invalid_school_source', message: '학교 입력 방식을 확인해 주세요.' }
    }
    nextSource = body.schoolSource
  }

  const explicitLevel = 'schoolLevel' in body
    ? (body.schoolLevel === null || body.schoolLevel === '' ? null : (typeof body.schoolLevel === 'string' && ALLOWED_SCHOOL_LEVELS.has(body.schoolLevel) ? body.schoolLevel : undefined))
    : undefined
  if ('schoolLevel' in body && explicitLevel === undefined) {
    return { ok: false, status: 400, code: 'invalid_school_level', message: '허용되지 않은 학교급 값입니다.' }
  }

  if (nextSource === 'neis') {
    const sName = sanitizeDisplayName('schoolName' in body ? body.schoolName : nextName, 60)
    const sCode = sanitizeDisplayName('schoolCode' in body ? body.schoolCode : nextCode, 16)
    const sOffice = sanitizeDisplayName('schoolOfficeCode' in body ? body.schoolOfficeCode : nextOfficeCode, 8)
    const sKind = sanitizeDisplayName('schoolKind' in body ? body.schoolKind : nextKind, 24)
    if (!sName || !SCHOOL_CODE_RE.test(sCode) || !isValidOfficeCode(sOffice)) {
      return { ok: false, status: 422, code: 'invalid_school', message: '검색 결과에서 소속 학교를 다시 선택해 주세요.' }
    }
    nextName = sName
    nextCode = sCode
    nextOfficeCode = sOffice
    nextOfficeName = officeNameOf(sOffice)
    nextKind = sKind || '기타'
    nextLevel = explicitLevel ?? schoolLevelFromKind(nextKind)
  } else if (nextSource === 'manual') {
    const sName = sanitizeDisplayName('schoolName' in body ? body.schoolName : nextName, 60)
    if (sName.length < 2) {
      return { ok: false, status: 422, code: 'invalid_school', message: '소속 학교 또는 기관명을 2자 이상 입력해 주세요.' }
    }
    const resolvedLevel = explicitLevel !== undefined ? explicitLevel : nextLevel
    if (requireSchool && !resolvedLevel) {
      return { ok: false, status: 422, code: 'invalid_school_level', message: '학교급을 선택해 주세요.' }
    }
    nextName = sName
    nextCode = ''
    nextOfficeCode = ''
    nextOfficeName = ''
    nextKind = ''
    nextLevel = resolvedLevel
  } else if (nextSource === 'none') {
    nextName = ''
    nextCode = ''
    nextOfficeCode = ''
    nextOfficeName = ''
    nextKind = ''
    nextLevel = explicitLevel ?? 'other'
  } else {
    if (requireSchool) {
      return { ok: false, status: 422, code: 'school_required', message: '소속 학교를 선택하거나 직접 입력해 주세요.' }
    }
    if ('schoolLevel' in body) nextLevel = explicitLevel
  }

  return {
    ok: true,
    school_source: nextSource,
    school_name: nextName,
    school_code: nextCode,
    school_office_code: nextOfficeCode,
    school_office_name: nextOfficeName,
    school_kind: nextKind,
    school_level: nextLevel
  }
}

async function getGoogleJwk(kid, now, fetchImpl) {
  const findKey = list => Array.isArray(list) ? list.find(k => k.kid === kid && k.kty === 'RSA') : null
  if (jwksCache.keys && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    const hit = findKey(jwksCache.keys)
    if (hit) return hit
  }
  const res = await fetchImpl(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000)
  })
  if (!res.ok) throw Error('jwks_fetch_failed')
  const data = await res.json()
  if (!Array.isArray(data?.keys)) throw Error('jwks_invalid')
  jwksCache = { keys: data.keys, fetchedAt: now }
  return findKey(data.keys)
}

export async function verifyGoogleIdToken(idToken, { clientId, nonce, now = Date.now(), fetchImpl = fetch }) {
  if (typeof idToken !== 'string') throw Error('id_token_missing')
  const parts = idToken.split('.')
  if (parts.length !== 3) throw Error('id_token_format')
  const [hPart, pPart, sPart] = parts
  const header = JSON.parse(decoder.decode(b64uToBytes(hPart)))
  const payload = JSON.parse(decoder.decode(b64uToBytes(pPart)))
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
    throw Error('id_token_alg')
  }
  const jwk = await getGoogleJwk(header.kid, now, fetchImpl)
  if (!jwk) throw Error('id_token_kid')
  const pubKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  )
  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    pubKey,
    b64uToBytes(sPart),
    encoder.encode(hPart + '.' + pPart)
  )
  if (!validSig) throw Error('id_token_signature')
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw Error('id_token_iss')
  }
  if (payload.aud !== clientId) throw Error('id_token_aud')
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now - 30_000) throw Error('id_token_exp')
  if (typeof payload.iat === 'number' && payload.iat * 1000 > now + 300_000) throw Error('id_token_iat')
  if (!timingSafeEqualStr(payload.nonce ?? '', nonce)) throw Error('id_token_nonce')
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) throw Error('id_token_sub')
  if (typeof payload.email !== 'string' || !payload.email || payload.email.length > 254) throw Error('id_token_email')
  if (payload.email_verified !== true) throw Error('id_token_email_unverified')
  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name : '',
    picture: typeof payload.picture === 'string' ? payload.picture : ''
  }
}

async function loadRolePermissions(db, roleId, userId) {
  const rows = await db.prepare(`SELECT permission_id FROM role_permissions WHERE role_id=?1
    UNION SELECT permission_id FROM studio_admin_grants WHERE user_id=?2 AND ?1='admin'
    ORDER BY permission_id`).bind(roleId,userId).all()
  return (rows.results || []).map(r => r.permission_id)
}

function isAccountSuspended(row, now) {
  if (!row) return true
  if (row.status === 'withdrawn') return true
  if (row.status === 'suspended') {
    if (!row.suspended_until) return true
    return parseIsoMs(row.suspended_until) > now
  }
  return row.status !== 'active'
}

export function formatUser(row, permissions = []) {
  return {
    id: row.id,
    email: row.email,
    name: row.display_name || row.nickname,
    nickname: row.nickname,
    role: row.job_title ?? DEFAULT_JOB_TITLE,
    roleId: row.role_id || 'member',
    roleName: row.role_name || '게스트',
    grade: row.grade || 'guest',
    roleRank: typeof row.role_rank === 'number' ? row.role_rank : 10,
    permissions: Array.isArray(permissions) ? permissions : [...permissions],
    status: row.status || 'active',
    schoolLevel: row.school_level ?? null,
    schoolName: row.school_name || '',
    schoolCode: row.school_code || '',
    schoolOfficeCode: row.school_office_code || '',
    schoolOfficeName: row.school_office_name || '',
    schoolKind: row.school_kind || '',
    schoolSource: row.school_source || '',
    profileCompleted: Boolean(row.profile_completed_at),
    profileCompletedAt: parseIsoMs(row.profile_completed_at) || null,
    isAutoNickname: isAutoNickname(row.nickname),
    bio: row.bio ?? '',
    authProvider: row.auth_provider || 'email',
    avatar: row.avatar_data || '',
    avatarPreset: ALLOWED_PRESETS.has(row.avatar_preset) ? row.avatar_preset : 'user',
    hasGoogleAvatar: Boolean(row.google_avatar_data),
    createdAt: parseIsoMs(row.created_at),
    updatedAt: parseIsoMs(row.updated_at),
    lastLoginAt: parseIsoMs(row.last_login_at)
  }
}

export function formatProfileDraft(row) {
  const autoNick = isAutoNickname(row.nickname)
  const rawName = row.display_name || ''
  return {
    name: isAutoNickname(rawName) ? '' : rawName,
    nickname: autoNick ? '' : (row.nickname || ''),
    currentNickname: row.nickname || '',
    isAutoNickname: autoNick,
    role: row.job_title ?? DEFAULT_JOB_TITLE,
    schoolLevel: row.school_level ?? '',
    schoolName: row.school_name || '',
    schoolCode: row.school_code || '',
    schoolOfficeCode: row.school_office_code || '',
    schoolOfficeName: row.school_office_name || '',
    schoolKind: row.school_kind || '',
    schoolSource: row.school_source || ''
  }
}

function formatState(row) {
  if (!row) return null
  let saved = []
  let progress = { v: 1, items: {} }
  try {
    const parsedSaved = JSON.parse(row.saved_json)
    if (Array.isArray(parsedSaved)) saved = parsedSaved
  } catch {}
  try {
    const parsedProgress = JSON.parse(row.progress_json)
    if (parsedProgress && parsedProgress.v === 1 && parsedProgress.items && typeof parsedProgress.items === 'object') {
      progress = parsedProgress
    }
  } catch {}
  return {
    saved,
    quest: JSON.parse(row.quest_json ?? '{"v":1}'),
    progress,
    level: row.level === 'expert' ? 'expert' : '',
    large: Boolean(row.large),
    version: row.version,
    updatedAt: row.updated_at
  }
}

function validateSaved(raw) {
  if (!Array.isArray(raw)) return null
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string' || !ITEM_ID_RE.test(item)) return null
    if (!seen.has(item)) {
      seen.add(item)
      out.push(item)
      if (out.length > 500) return null
    }
  }
  return out
}

function validateProgress(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return null
  if (!raw.items || typeof raw.items !== 'object' || Array.isArray(raw.items)) return null
  const entries = Object.entries(raw.items)
  if (entries.length > 300) return null
  const clean = {}
  for (const [id, entry] of entries) {
    if (!ITEM_ID_RE.test(id)) return null
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
    if (typeof entry.h !== 'string' || entry.h.length < 1 || entry.h.length > 24) return null
    if (!Array.isArray(entry.c) || entry.c.length > 100) return null
    const nums = []
    const seen = new Set()
    for (const n of entry.c) {
      if (!Number.isInteger(n) || n < 0 || n > 500) return null
      if (!seen.has(n)) { seen.add(n); nums.push(n) }
    }
    nums.sort((a, b) => a - b)
    clean[id] = { h: entry.h, c: nums }
  }
  const out = { v: 1, items: clean }
  if (JSON.stringify(out).length > 28_000) return null
  return out
}

export const POLICY_VERSION = '2026-12-27.2'
export async function masterSlot(env, email) {
  if (env.MASTER_EMAILS === undefined) {
    const digest = await sha256B64u('play-x:master:' + normalizeEmail(email))
    const reservation = await env.APP_DB.prepare(`SELECT slot FROM studio_master_reservations
      WHERE email_digest=?1 AND (SELECT count(*) FROM studio_master_reservations)=2`).bind(digest).first()
    return reservation?.slot || 0
  }
  const addresses = String(env.MASTER_EMAILS || '').split(',').map(normalizeEmail)
  if (addresses.length !== 2 || addresses.some(v => !v) || new Set(addresses).size !== 2) return 0
  return addresses.indexOf(email) + 1
}

export async function sweepExpired(db, now) {
  const stamp = isoAt(now)
  await db.batch(['oauth_attempts','pending_identities','memberships','user_sessions'].map(table =>
    db.prepare(`DELETE FROM ${table} WHERE rowid IN
      (SELECT rowid FROM ${table} WHERE expires_at<=?1 ORDER BY expires_at LIMIT 64)`).bind(stamp)))
}

async function revokeToken(db, hash) {
  await db.batch(['user_sessions','pending_identities'].map(t =>
    db.prepare(`DELETE FROM ${t} WHERE token_hash=?1`).bind(hash)))
}

export async function sessionValues(env, request, now, ttl = SESSION_TTL_MS) {
  const raw = randomToken()
  const hash = await hmacHex(env.AUTH_SECRET.trim(), 'session:' + raw)
  const ctx = cookieContext(new URL(request.url))
  return { hash, expires: isoAt(now + ttl), cookie: ['Set-Cookie', formatCookie(ctx.sessionName, raw,
    { secure: ctx.secure, maxAge: Math.floor(ttl / 1000) })] }
}

async function requestHash(request, env) {
  const ctx = cookieContext(new URL(request.url))
  const raw = parseCookies(request.headers.get('Cookie')).get(ctx.sessionName)
  if (!ctx.allowed || !raw || raw.length < 20 || raw.length > 256) return null
  return hmacHex(env.AUTH_SECRET.trim(), 'session:' + raw)
}

export async function readIdentity(request, env, now) {
  const hash = await requestHash(request, env)
  if (!hash) return null
  return env.APP_DB.prepare('SELECT * FROM pending_identities WHERE token_hash=?1 AND expires_at>?2')
    .bind(hash, isoAt(now)).first()
}

export async function membershipSession(request, env, now = Date.now(), accessOnly = false) {
  if (!isAuthEnabled(env)) return null
  const tokenHash = await requestHash(request, env)
  if (!tokenHash) return null
  // 보호된 정적 파일마다 프로필 이미지와 소개를 읽지 않습니다.
  const profile = accessOnly ? '' : `u.nickname,u.display_name,u.school_level,u.school_name,u.school_code,
    u.school_office_code,u.school_office_name,u.school_kind,u.school_source,u.profile_completed_at,
    u.bio,u.job_title,u.avatar_data,u.avatar_preset,u.google_avatar_data,u.created_at,u.updated_at,u.last_login_at,`
  const row = await env.APP_DB.prepare(`
    SELECT s.id AS session_id,s.user_id,s.access_scope,s.last_seen_at,s.created_at AS session_created_at,
      u.id,u.email,u.email_verified,u.auth_subject,u.auth_provider,${profile}
      u.role_id,u.status,u.suspended_until,r.name AS role_name,r.rank AS role_rank,
      m.status AS membership,m.applied_at,m.decided_at,m.reason,m.version AS review_version,m.round,
      a.level_selected_at,a.level,b.slot AS master_slot,p.is_active AS admin_active
    FROM user_sessions s JOIN users u ON u.id=s.user_id
    JOIN memberships m ON m.user_id=u.id
    LEFT JOIN roles r ON r.id=u.role_id LEFT JOIN user_state a ON a.user_id=u.id
    LEFT JOIN studio_masters b ON b.user_id=u.id AND b.subject=u.auth_subject
    LEFT JOIN admin_profiles p ON p.user_id=u.id
    WHERE s.token_hash=?1 AND s.revoked_at IS NULL AND s.expires_at>?2 AND s.access_scope!='legacy'
      AND (m.expires_at IS NULL OR m.expires_at>?2) AND u.auth_provider='google'
      AND u.email_verified=1 AND u.auth_subject IS NOT NULL`).bind(tokenHash,isoAt(now)).first()
  if (!row || isAccountSuspended(row, now)) return null
  const bound = Boolean(row.master_slot && row.admin_active === 1 && row.role_id === 'super_admin' &&
    await masterSlot(env, row.email) === row.master_slot)
  // 기존 게시판 전용 역할은 유지하되 회원 심사 권한으로 승계하지 않습니다.
  if (row.role_id==='super_admin' && !bound) {
    row.role_id = 'member'
    row.role_name = '게스트'
    row.role_rank = 10
  }
  row.grade = bound ? 'master' : ({admin:'admin',division:'division',verified_teacher:'division',moderator:'admin'})[row.role_id] || 'guest'
  const ready = row.membership === 'approved' && row.level === 'expert' &&
    Boolean(row.level_selected_at) && row.access_scope === 'guide'
  const permissions = ready && !accessOnly ? await loadRolePermissions(env.APP_DB, row.role_id, row.id) : []
  const delegated = row.role_id === 'admin' && permissions.some(p => DELEGATABLE.includes(p))
  return { row, tokenHash, ready, isMaster: bound, canAdmin: ready && (bound || delegated) && permissions.includes('member:read_list'),
    permissionList: permissions, permissions: new Set(permissions), ctx: cookieContext(new URL(request.url)) }
}

export async function authenticateRequest(request, env, url = new URL(request.url), now = Date.now()) {
  const auth = await membershipSession(request, env, now)
  return auth?.ready ? auth : null
}

// 가이드 응답에만 발급합니다. 내비게이션이나 쿠키에 증표를 저장하지 않습니다.
export async function issueGuideToken(env, auth, now = Date.now()) {
  const exp = now + 30 * 60_000
  return exp + '.' + await hmacHex(env.AUTH_SECRET.trim(), 'guide:' + auth.tokenHash + ':' + exp)
}
export async function checkGuideToken(env, auth, value, now = Date.now()) {
  if (!auth?.ready || !/^\d{13}\.[a-f0-9]{64}$/.test(value || '')) return false
  const [exp, sig] = value.split('.')
  return Number(exp) > now && timingSafeEqualStr(sig,
    await hmacHex(env.AUTH_SECRET.trim(),'guide:' + auth.tokenHash + ':' + exp))
}

export function hasPermission(auth, permissionId) {
  return Boolean(auth?.permissions?.has(permissionId))
}

export const DELEGATABLE = ['member:approve','member:manage_status','admin:view_audit']

export async function recordAuditLog(db, { actorUserId, action, targetType, targetId, reason = '', before = null, after = null, now = Date.now() }) {
  await db.prepare(`
    INSERT INTO admin_audit_logs (id, actor_user_id, action, target_type, target_id, reason, before_json, after_json, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
  `).bind(
    crypto.randomUUID(),
    actorUserId ?? null,
    action,
    targetType,
    targetId,
    String(reason || '').slice(0, 300),
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
    isoAt(now)
  ).run()
}

export function authRegister() {
  return fail(410, 'google_only', 'Google 계정으로만 가입하고 로그인할 수 있습니다.')
}
export const authLogin = authRegister

export async function authGoogleStart(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'GET') return fail(405, 'method', 'GET 요청만 허용합니다.')
  const url = new URL(request.url)
  const returnTo = url.searchParams.get('intent') === 'apply' ? '#apply' : '#login'
  const ctx = cookieContext(url)
  if (!ctx.allowed || !isGoogleConfigured(env)) {
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'unavailable' }))
  }
  const state = randomToken(24)
  const nonce = randomToken(24)
  const codeVerifier = randomToken(32)
  const codeChallenge = await sha256B64u(codeVerifier)
  const oauthCookieVal = await signPayload(env.AUTH_SECRET.trim(), {
    state,
    nonce,
    codeVerifier,
    returnTo,
    exp: now + OAUTH_TTL_MS
  })
  try {
    await sweepExpired(env.APP_DB, now)
    if (env.MEDIA_BUCKET) context.waitUntil?.(purgeRemovedMedia(env))
    await env.APP_DB.prepare('INSERT INTO oauth_attempts(state_hash,expires_at) VALUES(?1,?2)')
      .bind(await sha256B64u(state), isoAt(now + OAUTH_TTL_MS)).run()
  } catch {
    return redirectResp(buildAppRedirect(url.origin, returnTo, { auth_error: 'unavailable' }))
  }
  const authUrl = new URL(GOOGLE_AUTH_URL)
  authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID.trim())
  authUrl.searchParams.set('redirect_uri', `${url.origin}/api/auth/callback`)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', 'openid email')
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('nonce', nonce)
  authUrl.searchParams.set('code_challenge', codeChallenge)
  authUrl.searchParams.set('code_challenge_method', 'S256')
  authUrl.searchParams.set('prompt', 'select_account')
  return redirectResp(authUrl.toString(), [
    ['Set-Cookie', formatCookie(ctx.oauthName, oauthCookieVal, { secure: ctx.secure, maxAge: Math.floor(OAUTH_TTL_MS / 1000) })]
  ])
}

export async function authGoogleCallback(context, opts = {}) {
  const { request, env } = context
  const fetchImpl = opts.fetch ?? fetch
  const now = opts.now ?? Date.now()
  if (request.method !== 'GET') return fail(405, 'method', 'GET 요청만 허용합니다.')
  const url = new URL(request.url)
  const ctx = cookieContext(url)
  const clearOauth = ['Set-Cookie', formatCookie(ctx.oauthName, '', { secure: ctx.secure, maxAge: 0 })]

  if (!ctx.allowed || !isGoogleConfigured(env)) {
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'unavailable' }), [clearOauth])
  }
  const oauthErr = url.searchParams.get('error')
  if (oauthErr) {
    const code = oauthErr === 'access_denied' ? 'cancelled' : 'oauth_error'
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: code }), [clearOauth])
  }
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const cookies = parseCookies(request.headers.get('Cookie'))
  const oauthPayload = await verifyPayload(env.AUTH_SECRET.trim(), cookies.get(ctx.oauthName))
  if (!code || !state || !oauthPayload || typeof oauthPayload.exp !== 'number' || oauthPayload.exp <= now || !timingSafeEqualStr(oauthPayload.state, state)) {
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'expired' }), [clearOauth])
  }

  const used = await env.APP_DB.prepare('DELETE FROM oauth_attempts WHERE state_hash=?1 AND expires_at>?2 RETURNING state_hash')
    .bind(await sha256B64u(state), isoAt(now)).first()
  if (!used) return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'expired' }), [clearOauth])

  let tokenData
  try {
    const tokenRes = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID.trim(),
        client_secret: env.GOOGLE_CLIENT_SECRET.trim(),
        redirect_uri: `${url.origin}/api/auth/callback`,
        grant_type: 'authorization_code',
        code_verifier: oauthPayload.codeVerifier
      }).toString(),
      signal: AbortSignal.timeout(8000)
    })
    if (!tokenRes.ok) {
      return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'exchange' }), [clearOauth])
    }
    tokenData = await tokenRes.json()
  } catch {
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'exchange' }), [clearOauth])
  }

  let claims
  try {
    claims = await verifyGoogleIdToken(tokenData?.id_token, {
      clientId: env.GOOGLE_CLIENT_ID.trim(),
      nonce: oauthPayload.nonce,
      now,
      fetchImpl
    })
  } catch {
    return redirectResp(buildAppRedirect(url.origin, '#login', { auth_error: 'verify' }), [clearOauth])
  }

  const db = env.APP_DB
  const dest = sanitizeReturnTo(oauthPayload.returnTo)
  const error = code => redirectResp(buildAppRedirect(url.origin, dest, { auth_error: code }), [clearOauth])
  if (!normalizeEmail(claims.email)) return error('verify')
  try {
    const previous = await requestHash(request, env)
    if (previous) await revokeToken(db, previous)
    const matches = (await db.prepare(`
      SELECT u.id,u.auth_subject,u.auth_provider,u.email,u.status,u.suspended_until,
        m.status AS membership,m.expires_at,a.level,a.level_selected_at
      FROM users u LEFT JOIN memberships m ON m.user_id=u.id LEFT JOIN user_state a ON a.user_id=u.id
      WHERE (u.auth_provider='google' AND u.auth_subject=?1) OR lower(u.email)=?2`)
      .bind(claims.sub, claims.email).all()).results
    const user = matches[0]
    if (matches.length > 1 || (user && (user.auth_subject !== claims.sub || user.auth_provider !== 'google'
        || user.email !== claims.email || isAccountSuspended(user, now)))) return error('account')
    const pending = !user?.membership
    const token = await sessionValues(env,request,now,pending ? OAUTH_TTL_MS : SESSION_TTL_MS)
    if (pending) {
      await db.prepare(`INSERT INTO pending_identities(token_hash,subject,email,intent,expires_at)
          VALUES(?1,?2,?3,?4,?5)`).bind(token.hash,claims.sub,claims.email,dest.slice(1),token.expires).run()
    } else {
      const guide = user.membership === 'approved' && user.level_selected_at && user.level === 'expert'
      await db.batch([
        db.prepare(`INSERT INTO user_sessions(id,user_id,token_hash,access_scope,expires_at,created_at,last_seen_at)
          VALUES(?1,?2,?3,?4,?5,?6,?6)`)
          .bind(crypto.randomUUID(),user.id,token.hash,guide?'guide':'limited',token.expires,isoAt(now)),
        db.prepare('UPDATE users SET last_login_at=?2 WHERE id=?1').bind(user.id,isoAt(now))
      ])
    }
    return redirectResp(buildAppRedirect(url.origin, dest), [clearOauth,token.cookie])
  } catch {
    return error('unavailable')
  }
}

export async function authMe({request,env}, opts = {}) {
  const now = opts.now ?? Date.now()
  if (request.method !== 'GET') return fail(405,'method','GET 요청만 허용합니다.')
  if (!requireSameOrigin(request, new URL(request.url), true)) return fail(403,'origin','허용되지 않은 요청입니다.')
  const enabled = isAuthEnabled(env)
  const base = { enabled, providers: { google: isGoogleConfigured(env), email: false },
    policyVersion: POLICY_VERSION, user: null, state: null, canAdmin: false, stage: 'guest' }
  if (!enabled) return jsonResp(base)
  try {
    const session = await membershipSession(request,env,now)
    if (!session) {
      const identity = await readIdentity(request,env,now)
      return jsonResp(identity ? {...base,stage:'new',email:identity.email,intent:identity.intent} : base)
    }
    const { row, ready, canAdmin } = session
    if (!ready) {
      const stage = row.membership === 'approved' ? (row.level_selected_at ? 'continue' : 'level') : row.membership
      const includeDraft = stage === 'pending' || stage === 'level' || stage === 'continue'
      return jsonResp({...base, stage, email:row.email, appliedAt:row.applied_at, decidedAt:row.decided_at,
        version:row.review_version, reason:row.reason, canReapply:stage==='rejected' && row.round===1,
        profileCompleted:Boolean(row.profile_completed_at),
        ...(includeDraft ? { profileDraft: formatProfileDraft(row) } : {}) })
    }
    const db = env.APP_DB
    if (new URL(request.url).searchParams.get('summary')==='1') {
      return jsonResp({...base,stage:'ready',profileCompleted:Boolean(row.profile_completed_at)})
    }
    const stateRow = await readState(db, row.id)
    const pending = canAdmin ? await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE status='pending' AND expires_at>?1")
      .bind(isoAt(now)).first() : null
    const extra = []
    if (now - parseIsoMs(row.last_seen_at || row.session_created_at) >= SESSION_REFRESH_MS) {
      await db.prepare('UPDATE user_sessions SET last_seen_at=?1,expires_at=?2 WHERE token_hash=?3')
        .bind(isoAt(now),isoAt(now+SESSION_TTL_MS),session.tokenHash).run()
      const raw = parseCookies(request.headers.get('Cookie')).get(session.ctx.sessionName)
      extra.push(['Set-Cookie',formatCookie(session.ctx.sessionName,raw,{secure:session.ctx.secure,maxAge:SESSION_TTL_MS/1000})])
    }
    return jsonResp({...base,stage:'ready',canAdmin,pendingCount:pending?.n || 0,
      turnstile:turnstilePublicConfig(env),user:formatUser(row,session.permissionList),state:formatState(stateRow)},200,extra)
  } catch {
    return fail(503,'unavailable','계정 정보를 불러오지 못했습니다.')
  }
}

export async function authProfile(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'PATCH') return fail(405, 'method', 'PATCH 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  if (!isAuthEnabled(env)) return fail(503, 'off', '로그인 기능이 꺼져 있습니다.')

  const session = await authenticateRequest(request, env, url, now)
  if (!session) return fail(401, 'unauthorized', '로그인이 필요합니다.')

  const body = await readJsonBody(request, MAX_PROFILE_BODY)
  if (body instanceof Response) return body

  let nextName = session.row.display_name || session.row.nickname
  let nextNickname = session.row.nickname
  let nextJobTitle = session.row.job_title ?? DEFAULT_JOB_TITLE
  let nextSchoolLevel = session.row.school_level ?? null
  let nextBio = session.row.bio ?? ''
  let nextAvatar = session.row.avatar_data
  let nextPreset = session.row.avatar_preset

  if ('name' in body) {
    if (typeof body.name !== 'string') return fail(400, 'invalid', '이름 형식을 확인해 주십시오.')
    const v = sanitizeDisplayName(body.name, 24)
    if (!v || v.length > 24) return fail(400, 'invalid', '이름은 1자 이상 24자 이하로 입력해 주십시오.')
    nextName = v
  }
  if ('nickname' in body) {
    const v = sanitizeNickname(body.nickname)
    if (!v) return fail(400, 'invalid_nickname', '닉네임은 2자 이상 24자 이하로 입력해 주십시오.')
    nextNickname = v
  }
  if ('role' in body) {
    if (typeof body.role !== 'string') return fail(400, 'invalid', '소개 형식을 확인해 주십시오.')
    const v = sanitizeDisplayName(body.role, 48)
    if (v.length > 48) return fail(400, 'invalid', '소개는 48자 이하로 입력해 주십시오.')
    nextJobTitle = v
  }
  const schoolCheck = validateSchoolFields(body, session.row, { requireSchool: false })
  if (!schoolCheck.ok) return fail(schoolCheck.status, schoolCheck.code, schoolCheck.message)
  nextSchoolLevel = schoolCheck.school_level
  if ('bio' in body) {
    if (typeof body.bio !== 'string') return fail(400, 'invalid', '자기소개 형식을 확인해 주십시오.')
    const v = body.bio.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim()
    if (v.length > 300) return fail(400, 'invalid', '자기소개는 300자 이하로 입력해 주십시오.')
    nextBio = v
  }
  if ('avatarPreset' in body) {
    if (typeof body.avatarPreset !== 'string' || !ALLOWED_PRESETS.has(body.avatarPreset)) {
      return fail(400, 'invalid', '허용되지 않은 기본 아이콘입니다.')
    }
    nextPreset = body.avatarPreset
  }
  if (body.restoreGoogleAvatar === true) {
    nextAvatar = session.row.google_avatar_data || ''
  } else if ('avatar' in body) {
    if (typeof body.avatar !== 'string') return fail(400, 'invalid', '프로필 이미지 형식을 확인해 주십시오.')
    if (body.avatar !== '' && (body.avatar.length > MAX_AVATAR_DATA_LEN || !DATA_AVATAR_RE.test(body.avatar))) {
      return fail(400, 'invalid', '지원하지 않거나 용량이 큰 이미지입니다.')
    }
    nextAvatar = body.avatar
  }

  const db = getAppDb(env)
  const nowIso = isoAt(now)
  try {
    if (nextNickname !== session.row.nickname) {
      const nickDup = await db.prepare('SELECT id FROM users WHERE nickname = ?1 AND id != ?2')
        .bind(nextNickname, session.row.user_id).first()
      if (nickDup) return fail(409, 'nickname_taken', '이미 사용 중인 닉네임입니다.')
    }
    await db.prepare(`
      UPDATE users
      SET display_name = ?1, nickname = ?2, job_title = ?3, school_level = ?4,
          school_name = ?5, school_code = ?6, school_office_code = ?7,
          school_office_name = ?8, school_kind = ?9, school_source = ?10,
          bio = ?11, avatar_data = ?12, avatar_preset = ?13, updated_at = ?14
      WHERE id = ?15
    `).bind(
      nextName, nextNickname, nextJobTitle, nextSchoolLevel,
      schoolCheck.school_name, schoolCheck.school_code, schoolCheck.school_office_code,
      schoolCheck.school_office_name, schoolCheck.school_kind, schoolCheck.school_source,
      nextBio, nextAvatar, nextPreset, nowIso, session.row.user_id
    ).run()
    return jsonResp({
      user: formatUser({
        ...session.row,
        display_name: nextName,
        nickname: nextNickname,
        job_title: nextJobTitle,
        school_level: nextSchoolLevel,
        school_name: schoolCheck.school_name,
        school_code: schoolCheck.school_code,
        school_office_code: schoolCheck.school_office_code,
        school_office_name: schoolCheck.school_office_name,
        school_kind: schoolCheck.school_kind,
        school_source: schoolCheck.school_source,
        bio: nextBio,
        avatar_data: nextAvatar,
        avatar_preset: nextPreset,
        updated_at: nowIso
      }, session.permissionList)
    })
  } catch (err) {
    if (/UNIQUE constraint/i.test(String(err?.message || ''))) {
      return fail(409, 'nickname_taken', '이미 사용 중인 닉네임입니다.')
    }
    return fail(500, 'server', '프로필을 저장하지 못했습니다.')
  }
}

const stateColumns = 'saved_json,progress_json,quest_json,level,large,version,updated_at'
function readState(db, owner) {
  return db.prepare(`SELECT ${stateColumns} FROM user_state WHERE user_id=?1`).bind(owner).first()
}

const seoulDay = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Seoul', dateStyle:'short' })
function recordActivity(quest, now) {
  const lastDay = seoulDay.format(now)
  const previous = quest.activity
  if (previous?.lastDay >= lastDay) return
  const run = previous?.lastDay === seoulDay.format(now - 86400000) ? previous.run + 1 : 1
  quest.activity = { lastDay, run, best:Math.max(previous?.best || 0, run) }
}

// 요청 객체를 그대로 저장하지 않고 정본 단계와 서버 시각으로만 성취 기록을 만듭니다.
function applyQuestOps({quest, progress}, ops, now) {
  const tracks = quest.tracks ??= {}
  const badges = new Set(quest.badges)
  for (const op of ops) {
    const cat = op?.cat
    if (typeof cat !== 'string' || !Object.hasOwn(learningPaths, cat)) return false
    const {h, steps, lockOrder} = learningPaths[cat]
    const active = steps.filter(step => !step.retired)
    const required = active.filter(step => !step.opt)
    const key = 'lp-' + cat
    const entry = progress.items[key]
    const checked = new Set(entry?.h === h ? entry.c : [])
    const cleared = () => required.length > 0 && required.every(step => checked.has(step.n))
    const track = tracks[cat] ??= {epoch:0, doneAt:{}}
    if (op.epoch !== undefined && (!Number.isSafeInteger(op.epoch) || op.epoch < 0)) return false
    if (op.type === 'review') {
      if (op.epoch !== undefined && op.epoch !== track.epoch) continue
      if (!cleared()) return false
      recordActivity(quest, now)
    } else {
      if (op.h !== h || !['set','reset'].includes(op.type)) return false
      const index = active.findIndex(step => step.n === op.n)
      if (op.type === 'set' && (index < 0 || typeof op.done !== 'boolean')) return false
      if ((op.epoch ?? track.epoch) !== track.epoch) continue
      if (op.type === 'reset') {
        checked.clear()
        track.epoch++
        track.doneAt = {}
      } else if (!op.done) {
        checked.delete(op.n)
      } else if (!checked.has(op.n)) {
        if (lockOrder && active.slice(0,index).some(step => !step.opt && !checked.has(step.n))) return false
        checked.add(op.n)
        if (!Object.hasOwn(track.doneAt, op.n)) {
          track.doneAt[op.n] = now
          recordActivity(quest, now)
        }
        badges.add('first-step')
      }
      progress.items[key] = {h, c:[...checked].sort((a,b)=>a-b)}
    }
    if (cleared()) {
      track.firstClearAt ??= now
      badges.add('clear-' + cat)
    }
  }
  if (Object.keys(learningPaths).every(cat => badges.has('clear-' + cat))) badges.add('all-clear')
  quest.badges = [...badges]
  return true
}

function syncConflict(state) {
  return jsonResp({error:{code:'version_conflict',message:'다른 기기에서 진도가 바뀌었어요.'},state},409)
}

export async function authSync(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'PUT') return fail(405, 'method', 'PUT 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  if (!isAuthEnabled(env)) return fail(503, 'off', '로그인 기능이 꺼져 있습니다.')

  const session = await authenticateRequest(request, env, url, now)
  if (!session) return fail(401, 'unauthorized', '로그인이 필요합니다.')

  const body = await readJsonBody(request, MAX_SYNC_BODY)
  if (body instanceof Response) return body

  // 다른 탭에서 쿠키가 교체된 뒤 이전 계정의 지연 요청이 도착할 수 있습니다.
  if (body.owner !== undefined && body.owner !== session.row.user_id) {
    return fail(403, 'owner_changed', '로그인 계정이 변경되었습니다.')
  }
  const owner = session.row.user_id
  const v2 = body.protocol === 2
  const invalid = () => fail(400, 'invalid', '동기화 데이터 형식을 확인해 주세요.')
  if (v2) {
    if (body.owner !== owner || !Number.isSafeInteger(body.baseVersion) || body.baseVersion < 0 ||
        typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(body.requestId) ||
        !Array.isArray(body.ops) || body.ops.length > 64) return invalid()
  } else if (body.protocol !== undefined && body.protocol !== 1) return invalid()
  const saved = validateSaved(body.saved)
  const progress = validateProgress(body.progress)
  if ((!saved && (!v2 || body.saved !== undefined)) ||
      (!progress && (!v2 || body.progress !== undefined)) ||
      (typeof body.large !== 'boolean' && (!v2 || body.large !== undefined))) return invalid()

  const db = getAppDb(env)
  try {
    const state = formatState(await readState(db, owner))
    if (!state) return fail(403, 'forbidden', '승인 상태를 다시 확인해 주세요.')
    const {quest, version} = state
    if (v2) {
      if (quest.lastReqId === body.requestId) return jsonResp({state})
      if (version !== body.baseVersion) return syncConflict(state)
      // 본문 체크리스트는 변경된 항목만 받고 러닝패스는 ops로만 갱신합니다.
      for (const [id,entry] of Object.entries(progress?.items || {})) {
        if (!id.startsWith('lp-')) state.progress.items[id] = entry
      }
      if (!applyQuestOps(state, body.ops, now)) return invalid()
      quest.lastReqId = body.requestId
    } else {
      if (quest.v >= 1 && (quest.lastReqId || quest.tracks || quest.activity)) {
        for (const id of Object.keys(progress.items)) if (id.startsWith('lp-')) delete progress.items[id]
        for (const [id,entry] of Object.entries(state.progress.items)) {
          if (id.startsWith('lp-')) progress.items[id] = entry
        }
      }
      state.progress = progress
    }
    const questJson = JSON.stringify(quest)
    if (encoder.encode(questJson).length > 12000 || !validateProgress(state.progress)) return invalid()
    const updated = await db.prepare(`
      UPDATE user_state SET saved_json=?3,progress_json=?4,quest_json=?5,large=?6,version=version+1,updated_at=?7
      WHERE user_id=?1 AND version=?2 AND level_selected_at IS NOT NULL
        AND EXISTS(SELECT 1 FROM memberships WHERE user_id=?1 AND status='approved')
      RETURNING ${stateColumns}
    `).bind(owner, version, JSON.stringify(saved ?? state.saved), JSON.stringify(state.progress),
      questJson, Number(body.large ?? state.large), now).first()
    if (updated) return jsonResp({state:formatState(updated)})
    const latest = formatState(await readState(db, owner))
    if (!latest || latest.version === version) return fail(403, 'forbidden', '승인 상태를 다시 확인해 주세요.')
    if (v2 && latest.quest.lastReqId === body.requestId) return jsonResp({state:latest})
    return syncConflict(latest)
  } catch {
    return fail(500, 'server', '학습 설정을 동기화하지 못했습니다.')
  }
}

export async function authLogout(context) {
  const { request, env } = context
  if (request.method !== 'POST') return fail(405, 'method', 'POST 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  const ctx = cookieContext(url)
  const clearSession = ['Set-Cookie', formatCookie(ctx.sessionName, '', { secure: ctx.secure, maxAge: 0 })]

  if (isAuthEnabled(env) && ctx.allowed) {
    const cookies = parseCookies(request.headers.get('Cookie'))
    const rawToken = cookies.get(ctx.sessionName)
    if (rawToken) {
      try {
        const tokenHash = await hmacHex(env.AUTH_SECRET.trim(), 'session:' + rawToken)
        await revokeToken(env.APP_DB, tokenHash)
      } catch { return fail(503,'logout','로그아웃을 다시 시도해 주십시오.') }
    }
  }
  return jsonResp({ ok: true }, 200, [clearSession, ['Set-Cookie', formatCookie(ctx.oauthName, '', {secure:ctx.secure,maxAge:0})]])
}

export async function authDeleteAccount(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'DELETE') return fail(405, 'method', 'DELETE 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, false)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  if (!isAuthEnabled(env)) return fail(503, 'off', '로그인 기능이 꺼져 있습니다.')

  const session = await authenticateRequest(request, env, url, now)
  if (!session) return fail(401, 'unauthorized', '로그인이 필요합니다.')

  const body = await readJsonBody(request, MAX_SMALL_BODY)
  if (body instanceof Response) return body
  if (body.confirm !== true) return fail(400, 'invalid', '계정 삭제 확인 값이 필요합니다.')

  const db = getAppDb(env)
  const clearSession = ['Set-Cookie', formatCookie(session.ctx.sessionName, '', { secure: session.ctx.secure, maxAge: 0 })]
  try {
    if (session.row.master_slot) return fail(409, 'master', '운영권 인계 후 탈퇴할 수 있습니다.')
    const activity = await db.prepare(`
      SELECT
        (SELECT count(*) FROM posts WHERE author_id = ?1) +
        (SELECT count(*) FROM comments WHERE author_id = ?1) +
        (SELECT count(*) FROM reports WHERE reporter_id = ?1) AS cnt
    `).bind(session.row.user_id).first()

    // 같은 일괄 처리에서 정리 대상만 대기열에 넣고 연결을 해제합니다.
    const removable = `uploader_id=?1 AND NOT EXISTS
      (SELECT 1 FROM studio_material_files f WHERE f.id=post_attachments.id)`
    const cleanup = [
      db.prepare(`INSERT OR IGNORE INTO media_removals(r2_key) SELECT r2_key FROM post_attachments WHERE ${removable}`)
        .bind(session.row.user_id),
      db.prepare(`DELETE FROM post_attachments WHERE ${removable}`).bind(session.row.user_id),
      db.prepare('DELETE FROM memberships WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM user_sessions WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM user_state WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM post_reactions WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM comment_reactions WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM post_drafts WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM collections WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM notifications WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM notification_preferences WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM notice_reads WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM approval_requests WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM idempotency_keys WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM training_progress WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM studio_features WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM division_profile_links WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM division_profiles WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM division_roles WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM guidebook_part_assignees WHERE user_id=?1').bind(session.row.user_id),
      db.prepare('DELETE FROM admin_profiles WHERE user_id=?1').bind(session.row.user_id)
    ]
    if ((activity?.cnt ?? 0) === 0) {
      await db.batch([...cleanup,
        db.prepare('DELETE FROM users WHERE id = ?1').bind(session.row.user_id)
      ])
    } else {
      const nowIso = isoAt(now)
      const anonEmail = `withdrawn+${session.row.user_id}@invalid.local`
      const anonNick = `탈퇴회원_${session.row.user_id.slice(0, 8)}`
      await db.batch([...cleanup,
        db.prepare(`
          UPDATE users
          SET email = ?1, email_verified = 0, password_hash = NULL, auth_subject = NULL,
              nickname = ?2, display_name = '탈퇴한 회원', school_level = NULL,
              school_name = '', school_code = '', school_office_code = '',
              school_office_name = '', school_kind = '', school_source = '',
              profile_completed_at = NULL, bio = '',
              job_title = '', avatar_data = '', avatar_preset = 'user', google_avatar_data = '',
              role_id = 'member', status = 'withdrawn', studio_links_json = '[]', updated_at = ?3
          WHERE id = ?4
        `).bind(anonEmail, anonNick, nowIso, session.row.user_id),
        db.prepare(`UPDATE posts SET status='hidden', version=version+1 WHERE author_id=?1 AND board_id='showcase'
          AND status='published' AND ?2=0`).bind(session.row.user_id, Number(body.keepGamesPublic === true))
      ])
    }
    await purgeRemovedMedia(env).catch(() => {})
    return jsonResp({ ok: true }, 200, [clearSession])
  } catch {
    return fail(500, 'server', '계정을 삭제하지 못했습니다.')
  }
}

// D1 트랜잭션에서 첨부 연결을 먼저 끊습니다. R2 삭제가 실패한 키는 다음 정리까지 남습니다.
export async function purgeRemovedMedia(env) {
  if (!env.MEDIA_BUCKET) return
  const db = env.APP_DB
  const rows = await db.prepare(`SELECT q.r2_key, EXISTS(
    SELECT 1 FROM post_attachments a WHERE a.r2_key=q.r2_key
  ) AS linked FROM media_removals q ORDER BY q.rowid LIMIT ?1`).bind(16).all()
  const done = []
  for (const {r2_key,linked} of rows.results) {
    try {
      // 오래된 재시도 항목이 남아도 현재 참조가 있는 파일은 건드리지 않습니다.
      if (!linked) await env.MEDIA_BUCKET.delete(r2_key)
      done.push(db.prepare('DELETE FROM media_removals WHERE r2_key=?1').bind(r2_key))
    } catch {
      await db.prepare('UPDATE media_removals SET attempts=attempts+1 WHERE r2_key=?1').bind(r2_key).run()
    }
  }
  if (done.length) await db.batch(done)
}

export const ROLE_RANKS = { pending: 5, member: 10, division: 20, admin: 20, verified_teacher: 20, moderator: 50, super_admin: 100 }
const activeAdminsSql = `SELECT u.id FROM users u JOIN admin_profiles a ON a.user_id=u.id
  WHERE u.role_id='super_admin' AND u.status='active' AND a.is_active=1`
export const canRemoveAdmin = `(id NOT IN (${activeAdminsSql}) OR (SELECT count(*) FROM (${activeAdminsSql})) > 1)`

export async function rateLimit(db, bucket, hash, now, limit, windowMs) {
  const result = await db.prepare(`INSERT INTO rate_limits(bucket,key_hash,window_start,count)
    SELECT ?1,?2,?3,1 WHERE (SELECT coalesce(sum(count),0) FROM rate_limits
      WHERE bucket=?1 AND key_hash=?2 AND window_start>?4) < ?5
    ON CONFLICT(bucket,key_hash,window_start) DO UPDATE SET count=count+1`)
    .bind(bucket, hash, now, now - windowMs, limit).run()
  if (result.meta.changes) return null
  const first = await db.prepare(`SELECT min(window_start) AS start FROM rate_limits
    WHERE bucket=? AND key_hash=? AND window_start>?`).bind(bucket, hash, now - windowMs).first()
  const retry = Math.max(1, Math.ceil(((first?.start ?? now) + windowMs - now) / 1000))
  return fail(429, 'rate_limited', '잠시 후 다시 시도해 주십시오.', [['Retry-After', String(retry)]])
}

async function withRequestKey(ctx, execute) {
  const { request, env, body, url, db, now, uid } = ctx
  const rid = request.headers.get('Idempotency-Key') ?? request.headers.get('X-Request-Id') ?? body.requestId
  if (rid == null) return execute()
  if (typeof rid !== 'string' || !/^[a-zA-Z0-9.:_-]{1,128}$/.test(rid)) return fail(400, 'invalid_request_id', '요청 식별자를 확인해 주십시오.')
  const owner = uid ?? 'anonymous:' + await hmacHex(env.AUTH_SECRET.trim(), 'anon:' + (request.headers.get('CF-Connecting-IP') || 'local'))
  const key = [owner, request.method + ' ' + url.pathname + url.search, rid]
  const hash = await hmacHex(env.AUTH_SECRET.trim(), JSON.stringify(body))
  const where = 'user_id=?1 AND operation=?2 AND request_id=?3'
  const [claim, cached] = await db.batch([
    db.prepare(`INSERT INTO idempotency_keys VALUES (?1,?2,?3,?4,0,'{}',?5)
      ON CONFLICT(user_id,operation,request_id) DO UPDATE SET body_hash=?4,status_code=0,response_json='{}',expires_at=?5
      WHERE expires_at<=?6`).bind(...key, hash, isoAt(now + 86400000), isoAt(now)),
    db.prepare(`SELECT body_hash,status_code,response_json FROM idempotency_keys WHERE ${where}`).bind(...key)
  ])
  if (!claim.meta.changes) {
    const row = cached.results[0]
    if (row.body_hash !== hash) return fail(409, 'idempotency_conflict', '같은 요청 번호로 다른 내용을 보낼 수 없습니다.')
    if (!row.status_code) return fail(409, 'in_progress', '처리 중인 요청입니다.')
    return jsonResp(JSON.parse(row.response_json), row.status_code)
  }
  const response = await execute()
  if (response.ok) {
    await db.prepare(`UPDATE idempotency_keys SET status_code=?4,response_json=?5 WHERE ${where}`)
      .bind(...key, response.status, await response.clone().text()).run()
  } else if (response.status < 500) {
    await db.prepare(`DELETE FROM idempotency_keys WHERE ${where}`).bind(...key).run()
  }
  return response
}

// 보호 가이드(/guide) 내부 API 공용 래퍼: 항상 승인된 회원 세션(authenticateRequest)을 우선 검증합니다.
export function endpoint(methods, handler, config = {}) {
  return async (context, opts = {}) => {
    const { request, env, params = {} } = context
    const { method } = request
    const url = new URL(request.url)
    const now = opts.now ?? Date.now()
    const read = method === 'GET'
    if (!methods.split(' ').includes(method)) return fail(405, 'method', '허용되지 않은 요청입니다.')
    if (!requireSameOrigin(request, url, read)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
    const db = getAppDb(env)
    if (config.authRequired && !isAuthEnabled(env)) return fail(503, 'off', '로그인 기능이 꺼져 있습니다.')
    if (!db) return fail(503, 'off', '데이터베이스가 연결되어 있지 않습니다.')
    try {
      const auth = await authenticateRequest(request, env, url, now)
      if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
      const rank = auth.row.role_rank ?? 0
      const hasPerm = config.permission ? hasPermission(auth, config.permission) : true
      if (!hasPerm || (config.rank && rank < config.rank && !auth.canAdmin)) {
        return fail(403, 'forbidden', '권한이 없습니다.')
      }
      const body = read || !request.body ? {} : await readJsonBody(request, config.bytes ?? 8192)
      if (body instanceof Response) return body
      const uid = auth.row.user_id
      const bucket = config.bucket ?? method + ':' + url.pathname.split('/').slice(2, 4).join('/')
      const hash = await sha256B64u(uid)
      const ctx = { context, request, env, auth, db, uid, rank, now, stamp: isoAt(now), params, url, body, opts, method }
      const execute = async () => {
        const limited = await rateLimit(db, bucket, hash, now, config.limit ?? 60, config.windowMs ?? 60000)
        if (limited) return limited
        if (!read && Math.random() < 0.05) {
          await db.batch([
            db.prepare('DELETE FROM rate_limits WHERE rowid IN (SELECT rowid FROM rate_limits WHERE window_start<=? LIMIT 128)').bind(now - 86400000),
            db.prepare('DELETE FROM idempotency_keys WHERE rowid IN (SELECT rowid FROM idempotency_keys WHERE expires_at<=? LIMIT 128)').bind(isoAt(now))
          ])
        }
        return handler(ctx)
      }
      return await (read ? execute() : withRequestKey(ctx, execute))
    } catch (err) {
      if (opts.onError) opts.onError(err)
      return fail(500, 'server', '요청 처리 중 오류가 발생했습니다.')
    }
  }
}
