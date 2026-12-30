// 게임 분과 「프로필 및 역할」(#division/members) 관계형 CRUD API
// - 프로필(1인 1카드) & 가이드북 담당 파트(M:N): 승인 회원 전체 열람 (1-A)
// - 업무 분장(역할) 표 & 회원 디렉터리: 분과원 이상 열람 (1-A, 7-A)
// - 가이드북 담당 파트 편집 & 타인 역할/파트 배정: 마스터 전용 (6-A, 위임 admin 제외)
import { endpoint, fail, isoAt, jsonResp, recordAuditLog, sanitizeDisplayName } from './auth.mjs'

const ALLOWED_PLATFORMS = Object.freeze(['youtube', 'instagram', 'naver_blog', 'indischool'])
const PLATFORM_HOSTS = Object.freeze({
  youtube: /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)$/i,
  instagram: /^(?:www\.|m\.)?instagram\.com$/i,
  naver_blog: /^(?:m\.)?blog\.naver\.com$/i,
  indischool: /^(?:www\.|m\.)?indischool\.com$/i,
})
const VALID_TAB_SLUGS = new Set([
  'basics', 'design', 'mechanics', 'art', 'engine', 'frontend', 'platform', 'backend', 'deploy',
])
const ALLOWED_PRESETS = new Set(['user', 'sparkles', 'compass', 'book-open', 'box', 'layers'])
const DATA_AVATAR_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/
const MAX_AVATAR_DATA_LEN = 180 * 1024
const MAX_PROFILE_BYTES = 200 * 1024
const MAX_ASSIGNEES = 10
const MAX_PARTS_PER_ROLE = 20

const ELIGIBLE_USER_SQL = `
  u.status = 'active'
  AND m.status = 'approved'
  AND u.role_id IN ('division', 'admin', 'super_admin', 'verified_teacher', 'moderator')
`

const SCHOOL_LABEL = Object.freeze({
  elementary: '초등',
  middle: '중등',
  high: '고등',
  other: '기타',
})

function isMaster(auth) {
  return Boolean(auth?.isMaster)
}

function isDivisionOrAbove(auth) {
  return Boolean(auth?.isMaster || ['division', 'admin'].includes(auth?.row?.grade))
}

function cleanMultiText(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  return raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
    .slice(0, maxLen)
}

function roleGradeFromRow(roleId) {
  if (roleId === 'super_admin') return 'master'
  if (roleId === 'admin' || roleId === 'moderator') return 'admin'
  if (roleId === 'division' || roleId === 'verified_teacher') return 'division'
  return 'guest'
}

function normalizeSnsUrl(platform, rawUrl) {
  const s = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!s) return ''
  if (s.length > 300) return null
  let u
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  const re = PLATFORM_HOSTS[platform]
  if (!re || !re.test(u.hostname)) return null
  return u.href
}

function validateLinks(rawLinks) {
  if (rawLinks === undefined) return { ok: true, links: [] }
  if (!Array.isArray(rawLinks)) {
    // 객체 형태({ youtube: '...', instagram: '...' })도 허용
    if (rawLinks && typeof rawLinks === 'object') {
      const entries = Object.entries(rawLinks)
      return validateLinks(entries.map(([platform, url]) => ({ platform, url })))
    }
    return { ok: false, message: 'SNS 링크 형식을 확인해 주세요.' }
  }
  const seen = new Set()
  const out = []
  let order = 0
  for (const item of rawLinks) {
    if (!item || typeof item !== 'object') continue
    const platform = typeof item.platform === 'string' ? item.platform.trim() : ''
    if (!ALLOWED_PLATFORMS.includes(platform)) {
      return { ok: false, message: '지원하지 않는 채널 유형입니다.' }
    }
    if (seen.has(platform)) continue
    seen.add(platform)
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : ''
    if (!rawUrl) continue
    const normalized = normalizeSnsUrl(platform, rawUrl)
    if (!normalized) {
      const label = { youtube: 'YouTube', instagram: 'Instagram', naver_blog: '네이버 블로그', indischool: '인디스쿨' }[platform]
      return { ok: false, message: `${label} 링크는 https:// 공식 주소로 입력해 주세요.` }
    }
    out.push({ platform, url: normalized, sortOrder: order++ })
  }
  return { ok: true, links: out }
}

function validateIdList(raw, maxLen) {
  if (!Array.isArray(raw)) return null
  const out = []
  const seen = new Set()
  for (const v of raw) {
    if (typeof v !== 'string') return null
    const id = v.trim()
    if (!id || id.length > 80) return null
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
      if (out.length > maxLen) return null
    }
  }
  return out
}

async function areEligibleUsers(db, userIds) {
  if (!userIds.length) return true
  const placeholders = userIds.map((_, i) => `?${i + 1}`).join(',')
  const res = await db.prepare(`
    SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id
    WHERE u.id IN (${placeholders}) AND ${ELIGIBLE_USER_SQL}
  `).bind(...userIds).all()
  return (res.results?.length || 0) === userIds.length
}

async function allPartsExist(db, partIds) {
  if (!partIds.length) return true
  const placeholders = partIds.map((_, i) => `?${i + 1}`).join(',')
  const res = await db.prepare(`SELECT id FROM guidebook_parts WHERE id IN (${placeholders})`).bind(...partIds).all()
  return (res.results?.length || 0) === partIds.length
}

async function loadPartsByUsers(db) {
  const res = await db.prepare(`
    SELECT a.user_id AS userId, p.id, p.part_group AS partGroup, p.tab_slug AS tabSlug, p.tab_name AS tabName, p.sort_order AS sortOrder
    FROM guidebook_part_assignees a
    JOIN guidebook_parts p ON p.id = a.part_id
    ORDER BY p.sort_order ASC, p.created_at ASC, p.id ASC
  `).all()
  const map = new Map()
  for (const r of res.results || []) {
    if (!map.has(r.userId)) map.set(r.userId, [])
    map.get(r.userId).push({ id: r.id, partGroup: r.partGroup, tabSlug: r.tabSlug, tabName: r.tabName })
  }
  return map
}

async function loadLinksByUsers(db) {
  const res = await db.prepare(`
    SELECT user_id AS userId, platform, url, sort_order AS sortOrder
    FROM division_profile_links
    ORDER BY sort_order ASC, platform ASC
  `).all()
  const map = new Map()
  for (const r of res.results || []) {
    if (!map.has(r.userId)) map.set(r.userId, [])
    map.get(r.userId).push({ platform: r.platform, url: r.url })
  }
  return map
}

async function readSingleProfile(db, userId, includeTrainable = false) {
  const row = await db.prepare(`
    SELECT p.user_id AS userId, p.position_title AS positionTitle, p.grade_label AS gradeLabel,
           p.career_text AS careerText, p.version, p.created_at AS createdAt, p.updated_at AS updatedAt,
           u.display_name AS displayName, u.nickname, u.school_level AS schoolLevel,
           u.school_name AS schoolName, u.school_office_name AS schoolOfficeName,
           u.school_kind AS schoolKind, u.avatar_data AS avatar, u.avatar_preset AS avatarPreset,
           u.role_id AS roleId,
           ${includeTrainable ? 'r.trainable_topics AS trainableTopics' : "'' AS trainableTopics"}
    FROM division_profiles p
    JOIN users u ON u.id = p.user_id
    JOIN memberships m ON m.user_id = u.id
    ${includeTrainable ? 'LEFT JOIN division_roles r ON r.user_id = p.user_id' : ''}
    WHERE p.user_id = ?1 AND u.status = 'active' AND m.status = 'approved'
  `).bind(userId).first()
  if (!row) return null
  const [linksRes, partsRes] = await db.batch([
    db.prepare('SELECT platform, url FROM division_profile_links WHERE user_id=?1 ORDER BY sort_order ASC, platform ASC').bind(userId),
    db.prepare(`SELECT g.id, g.part_group AS partGroup, g.tab_slug AS tabSlug, g.tab_name AS tabName
      FROM guidebook_part_assignees a JOIN guidebook_parts g ON g.id=a.part_id
      WHERE a.user_id=?1 ORDER BY g.sort_order ASC, g.created_at ASC, g.id ASC`).bind(userId),
  ])
  return {
    userId: row.userId,
    name: row.displayName || row.nickname,
    nickname: row.nickname,
    schoolLevel: row.schoolLevel || '',
    schoolLevelLabel: SCHOOL_LABEL[row.schoolLevel] || '미입력',
    schoolName: row.schoolName || '',
    schoolOfficeName: row.schoolOfficeName || '',
    schoolKind: row.schoolKind || '',
    avatar: row.avatar || '',
    avatarPreset: row.avatarPreset || 'user',
    grade: roleGradeFromRow(row.roleId),
    positionTitle: row.positionTitle || '',
    gradeLabel: row.gradeLabel || '',
    careerText: row.careerText || '',
    trainableTopics: includeTrainable ? (row.trainableTopics || '') : '',
    links: linksRes.results || [],
    guidebookParts: partsRes.results || [],
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

async function readSingleRole(db, roleId) {
  const row = await db.prepare(`
    SELECT r.id, r.user_id AS userId, r.trainable_topics AS trainableTopics,
           r.sort_order AS sortOrder, r.version, r.created_at AS createdAt, r.updated_at AS updatedAt,
           u.display_name AS displayName, u.nickname, u.school_level AS schoolLevel,
           u.school_name AS schoolName, u.avatar_data AS avatar, u.avatar_preset AS avatarPreset,
           u.role_id AS roleId, dp.position_title AS positionTitle
    FROM division_roles r
    JOIN users u ON u.id = r.user_id
    LEFT JOIN division_profiles dp ON dp.user_id = r.user_id
    WHERE r.id = ?1
  `).bind(roleId).first()
  if (!row) return null
  const partsRes = await db.prepare(`
    SELECT g.id, g.part_group AS partGroup, g.tab_slug AS tabSlug, g.tab_name AS tabName
    FROM guidebook_part_assignees a JOIN guidebook_parts g ON g.id = a.part_id
    WHERE a.user_id = ?1 ORDER BY g.sort_order ASC, g.created_at ASC, g.id ASC
  `).bind(row.userId).all()
  return {
    id: row.id,
    userId: row.userId,
    name: row.displayName || row.nickname,
    nickname: row.nickname,
    schoolLevel: row.schoolLevel || '',
    schoolLevelLabel: SCHOOL_LABEL[row.schoolLevel] || '미입력',
    schoolName: row.schoolName || '',
    avatar: row.avatar || '',
    avatarPreset: row.avatarPreset || 'user',
    grade: roleGradeFromRow(row.roleId),
    positionTitle: row.positionTitle || '',
    trainableTopics: row.trainableTopics || '',
    guidebookParts: partsRes.results || [],
    sortOrder: row.sortOrder,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

async function readSinglePart(db, partId) {
  const row = await db.prepare(`
    SELECT id, part_group AS partGroup, tab_slug AS tabSlug, tab_name AS tabName,
           sort_order AS sortOrder, version, created_at AS createdAt, updated_at AS updatedAt
    FROM guidebook_parts WHERE id = ?1
  `).bind(partId).first()
  if (!row) return null
  const assRes = await db.prepare(`
    SELECT u.id AS userId, u.display_name AS displayName, u.nickname,
           u.school_level AS schoolLevel, u.school_name AS schoolName,
           u.avatar_data AS avatar, u.avatar_preset AS avatarPreset, u.role_id AS roleId
    FROM guidebook_part_assignees a
    JOIN users u ON u.id = a.user_id
    WHERE a.part_id = ?1 AND u.status = 'active'
    ORDER BY u.display_name ASC, u.nickname ASC
  `).bind(partId).all()
  return {
    ...row,
    assignees: (assRes.results || []).map(u => ({
      userId: u.userId,
      name: u.displayName || u.nickname,
      nickname: u.nickname,
      schoolLevel: u.schoolLevel || '',
      schoolLevelLabel: SCHOOL_LABEL[u.schoolLevel] || '미입력',
      schoolName: u.schoolName || '',
      avatar: u.avatar || '',
      avatarPreset: u.avatarPreset || 'user',
      grade: roleGradeFromRow(u.roleId),
    })),
  }
}

// 결정적 순서 스왑 (중복 sort_order가 있어도 항상 1칸씩 정확히 이동)
async function swapOrderStatements(db, table, id, direction, stamp, actorId, bumpVersionId = true) {
  const res = await db.prepare(`
    SELECT id, sort_order AS sortOrder FROM ${table}
    ORDER BY sort_order ASC, created_at ASC, id ASC
  `).all()
  const rows = res.results || []
  const idx = rows.findIndex(r => r.id === id)
  if (idx < 0) return { ok: false, status: 404 }
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1
  if (targetIdx < 0 || targetIdx >= rows.length) return { ok: true, noop: true, stmts: [] }
  const ids = rows.map(r => r.id)
  ;[ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]]
  const stmts = ids.map((rowId, i) => {
    const newOrder = i + 1
    if (bumpVersionId && rowId === id) {
      return db.prepare(`UPDATE ${table} SET sort_order=?1, version=version+1, updated_by=?2, updated_at=?3 WHERE id=?4`)
        .bind(newOrder, actorId, stamp, rowId)
    }
    return db.prepare(`UPDATE ${table} SET sort_order=?1 WHERE id=?2`).bind(newOrder, rowId)
  })
  return { ok: true, noop: false, stmts }
}

// 1. GET /api/division/members/directory (분과원 이상 · 이메일 미노출)
export const divisionMembersDirectory = endpoint('GET', async ({ db, auth }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '분과원 이상만 회원 목록을 조회할 수 있습니다.')
  }
  const res = await db.prepare(`
    SELECT u.id, u.display_name AS displayName, u.nickname, u.school_level AS schoolLevel,
           u.school_name AS schoolName, u.avatar_data AS avatar, u.avatar_preset AS avatarPreset,
           u.role_id AS roleId, dp.position_title AS positionTitle,
           EXISTS(SELECT 1 FROM division_roles r WHERE r.user_id = u.id) AS hasRoleRow
    FROM users u
    JOIN memberships m ON m.user_id = u.id
    LEFT JOIN division_profiles dp ON dp.user_id = u.id
    WHERE ${ELIGIBLE_USER_SQL}
    ORDER BY u.display_name ASC, u.nickname ASC
  `).all()
  const members = (res.results || []).map(r => ({
    id: r.id,
    name: r.displayName || r.nickname,
    nickname: r.nickname,
    schoolLevel: r.schoolLevel || '',
    schoolLevelLabel: SCHOOL_LABEL[r.schoolLevel] || '미입력',
    schoolName: r.schoolName || '',
    avatar: r.avatar || '',
    avatarPreset: r.avatarPreset || 'user',
    grade: roleGradeFromRow(r.roleId),
    positionTitle: r.positionTitle || '',
    hasRoleRow: Boolean(r.hasRoleRow),
  }))
  return jsonResp({ members })
}, { rank: 10, bucket: 'division.members.read', limit: 60 })

// 2. GET / PUT /api/division/members/profiles
const getProfiles = endpoint('GET', async ({ db, auth, uid }) => {
  const canDiv = isDivisionOrAbove(auth)
  const canManage = isMaster(auth)
  const [rowsRes, linksMap, partsMap, roleCountRow, partCountRow] = await Promise.all([
    db.prepare(`
      SELECT p.user_id AS userId, p.position_title AS positionTitle, p.grade_label AS gradeLabel,
             p.career_text AS careerText, p.version, p.created_at AS createdAt, p.updated_at AS updatedAt,
             u.display_name AS displayName, u.nickname, u.school_level AS schoolLevel,
             u.school_name AS schoolName, u.school_office_name AS schoolOfficeName,
             u.school_kind AS schoolKind, u.avatar_data AS avatar, u.avatar_preset AS avatarPreset,
             u.role_id AS roleId,
             ${canDiv ? 'r.trainable_topics AS trainableTopics' : "'' AS trainableTopics"}
      FROM division_profiles p
      JOIN users u ON u.id = p.user_id
      JOIN memberships m ON m.user_id = u.id
      ${canDiv ? 'LEFT JOIN division_roles r ON r.user_id = p.user_id' : ''}
      WHERE u.status = 'active' AND m.status = 'approved'
      ORDER BY p.created_at ASC, p.user_id ASC
    `).all(),
    loadLinksByUsers(db),
    loadPartsByUsers(db),
    canDiv ? db.prepare('SELECT COUNT(*) AS n FROM division_roles').first() : Promise.resolve(null),
    db.prepare('SELECT COUNT(*) AS n FROM guidebook_parts').first(),
  ])

  const profiles = (rowsRes.results || []).map(row => ({
    userId: row.userId,
    name: row.displayName || row.nickname,
    nickname: row.nickname,
    schoolLevel: row.schoolLevel || '',
    schoolLevelLabel: SCHOOL_LABEL[row.schoolLevel] || '미입력',
    schoolName: row.schoolName || '',
    schoolOfficeName: row.schoolOfficeName || '',
    schoolKind: row.schoolKind || '',
    avatar: row.avatar || '',
    avatarPreset: row.avatarPreset || 'user',
    grade: roleGradeFromRow(row.roleId),
    positionTitle: row.positionTitle || '',
    gradeLabel: row.gradeLabel || '',
    careerText: row.careerText || '',
    trainableTopics: canDiv ? (row.trainableTopics || '') : '',
    links: linksMap.get(row.userId) || [],
    guidebookParts: partsMap.get(row.userId) || [],
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isMine: row.userId === uid,
  }))

  return jsonResp({
    profiles,
    myProfile: profiles.find(p => p.userId === uid) || null,
    canCreate: canDiv,
    canViewRoles: canDiv,
    canManage,
    counts: {
      profiles: profiles.length,
      roles: canDiv ? (roleCountRow?.n ?? 0) : null,
      guidebook: partCountRow?.n ?? 0,
    },
  })
}, { rank: 10, bucket: 'division.members.read', limit: 60 })

const upsertProfile = endpoint('PUT', async ({ db, auth, uid, body, stamp }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '분과원 이상만 프로필을 등록하거나 수정할 수 있습니다.')
  }
  const positionTitle = sanitizeDisplayName(body.positionTitle ?? '', 24)
  const gradeLabel = sanitizeDisplayName(body.gradeLabel ?? '', 24)
  const careerText = cleanMultiText(body.careerText ?? '', 300)

  const linkCheck = validateLinks(body.links)
  if (!linkCheck.ok) return fail(422, 'invalid_link', linkCheck.message)

  let updateAvatar = false
  let nextAvatar = ''
  if ('avatar' in body) {
    if (typeof body.avatar !== 'string') return fail(400, 'invalid_avatar', '프로필 이미지 형식을 확인해 주세요.')
    if (body.avatar !== '' && (body.avatar.length > MAX_AVATAR_DATA_LEN || !DATA_AVATAR_RE.test(body.avatar))) {
      return fail(422, 'invalid_avatar', '지원하지 않거나 용량이 큰 이미지입니다.')
    }
    updateAvatar = true
    nextAvatar = body.avatar
  }
  let updatePreset = false
  let nextPreset = 'user'
  if ('avatarPreset' in body) {
    if (typeof body.avatarPreset !== 'string' || !ALLOWED_PRESETS.has(body.avatarPreset)) {
      return fail(400, 'invalid_preset', '허용되지 않은 기본 아이콘입니다.')
    }
    updatePreset = true
    nextPreset = body.avatarPreset
  }

  const existing = await db.prepare('SELECT version FROM division_profiles WHERE user_id=?1').bind(uid).first()
  if (existing) {
    if (typeof body.expectedVersion !== 'number' || body.expectedVersion !== existing.version) {
      const latest = await readSingleProfile(db, uid, true)
      return jsonResp({
        error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다. 최신 내용을 다시 확인해 주세요.' },
        profile: latest,
      }, 409)
    }
    const stmts = [
      db.prepare(`UPDATE division_profiles SET position_title=?2, grade_label=?3, career_text=?4,
        version=version+1, updated_at=?5 WHERE user_id=?1 AND version=?6`)
        .bind(uid, positionTitle, gradeLabel, careerText, stamp, existing.version),
      db.prepare('DELETE FROM division_profile_links WHERE user_id=?1').bind(uid),
      ...linkCheck.links.map(l =>
        db.prepare('INSERT INTO division_profile_links(user_id, platform, url, sort_order) VALUES(?1,?2,?3,?4)')
          .bind(uid, l.platform, l.url, l.sortOrder)
      ),
    ]
    if (updateAvatar && updatePreset) {
      stmts.push(db.prepare('UPDATE users SET avatar_data=?2, avatar_preset=?3, updated_at=?4 WHERE id=?1').bind(uid, nextAvatar, nextPreset, stamp))
    } else if (updateAvatar) {
      stmts.push(db.prepare('UPDATE users SET avatar_data=?2, updated_at=?3 WHERE id=?1').bind(uid, nextAvatar, stamp))
    } else if (updatePreset) {
      stmts.push(db.prepare('UPDATE users SET avatar_preset=?2, updated_at=?3 WHERE id=?1').bind(uid, nextPreset, stamp))
    }
    const batchRes = await db.batch(stmts)
    if (!batchRes[0]?.meta?.changes) {
      const latest = await readSingleProfile(db, uid, true)
      return jsonResp({
        error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다.' },
        profile: latest,
      }, 409)
    }
  } else {
    const stmts = [
      db.prepare(`INSERT INTO division_profiles(user_id, position_title, grade_label, career_text, version, created_at, updated_at)
        VALUES(?1,?2,?3,?4,1,?5,?5)`).bind(uid, positionTitle, gradeLabel, careerText, stamp),
      ...linkCheck.links.map(l =>
        db.prepare('INSERT INTO division_profile_links(user_id, platform, url, sort_order) VALUES(?1,?2,?3,?4)')
          .bind(uid, l.platform, l.url, l.sortOrder)
      ),
    ]
    if (updateAvatar && updatePreset) {
      stmts.push(db.prepare('UPDATE users SET avatar_data=?2, avatar_preset=?3, updated_at=?4 WHERE id=?1').bind(uid, nextAvatar, nextPreset, stamp))
    } else if (updateAvatar) {
      stmts.push(db.prepare('UPDATE users SET avatar_data=?2, updated_at=?3 WHERE id=?1').bind(uid, nextAvatar, stamp))
    } else if (updatePreset) {
      stmts.push(db.prepare('UPDATE users SET avatar_preset=?2, updated_at=?3 WHERE id=?1').bind(uid, nextPreset, stamp))
    }
    try {
      await db.batch(stmts)
    } catch (err) {
      if (/UNIQUE constraint|PRIMARY KEY/.test(err?.message || '')) {
        const latest = await readSingleProfile(db, uid, true)
        return jsonResp({
          error: { code: 'version_conflict', message: '이미 프로필이 등록되어 있습니다. 최신 내용을 불러옵니다.' },
          profile: latest,
        }, 409)
      }
      throw err
    }
  }

  const saved = await readSingleProfile(db, uid, true)
  return jsonResp({ profile: saved, isMine: true }, existing ? 200 : 201)
}, { rank: 10, bytes: MAX_PROFILE_BYTES, bucket: 'division.profile.write', limit: 20 })

export function divisionMemberProfiles(ctx, opts) {
  return (ctx.request.method === 'GET' ? getProfiles : upsertProfile)(ctx, opts)
}

// 3. DELETE /api/division/members/profiles/:id
export const divisionMemberProfileItem = endpoint('DELETE', async ({ db, auth, uid, params, now }) => {
  const targetUserId = params.id === 'me' ? uid : params.id
  if (!targetUserId) return fail(404, 'not_found', '프로필을 찾을 수 없습니다.')
  const ownerSelf = targetUserId === uid && isDivisionOrAbove(auth)
  if (!ownerSelf && !isMaster(auth)) {
    return fail(403, 'forbidden', '본인 또는 마스터만 프로필을 삭제할 수 있습니다.')
  }
  const existing = await db.prepare('SELECT user_id, position_title FROM division_profiles WHERE user_id=?1').bind(targetUserId).first()
  if (!existing) return fail(404, 'not_found', '삭제할 프로필을 찾을 수 없습니다.')
  await db.prepare('DELETE FROM division_profiles WHERE user_id=?1').bind(targetUserId).run()
  if (targetUserId !== uid) {
    await recordAuditLog(db, {
      actorUserId: uid,
      action: 'division_profile_delete',
      targetType: 'user',
      targetId: targetUserId,
      before: { positionTitle: existing.position_title },
      now,
    })
  }
  return jsonResp({ ok: true, deletedUserId: targetUserId })
}, { rank: 10, bucket: 'division.profile.write', limit: 20 })

// 4. GET / POST /api/division/members/roles (분과원 이상 전용)
const getRoles = endpoint('GET', async ({ db, auth, uid }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '역할 표는 분과원 이상만 열람할 수 있습니다.')
  }
  const [rowsRes, partsMap, profileCountRow, partCountRow] = await Promise.all([
    db.prepare(`
      SELECT r.id, r.user_id AS userId, r.trainable_topics AS trainableTopics,
             r.sort_order AS sortOrder, r.version, r.created_at AS createdAt, r.updated_at AS updatedAt,
             u.display_name AS displayName, u.nickname, u.school_level AS schoolLevel,
             u.school_name AS schoolName, u.avatar_data AS avatar, u.avatar_preset AS avatarPreset,
             u.role_id AS roleId, dp.position_title AS positionTitle
      FROM division_roles r
      JOIN users u ON u.id = r.user_id
      LEFT JOIN division_profiles dp ON dp.user_id = r.user_id
      ORDER BY r.sort_order ASC, r.created_at ASC, r.id ASC
    `).all(),
    loadPartsByUsers(db),
    db.prepare('SELECT COUNT(*) AS n FROM division_profiles').first(),
    db.prepare('SELECT COUNT(*) AS n FROM guidebook_parts').first(),
  ])
  const canManage = isMaster(auth)
  const roles = (rowsRes.results || []).map((row, idx) => ({
    id: row.id,
    no: idx + 1,
    userId: row.userId,
    name: row.displayName || row.nickname,
    nickname: row.nickname,
    schoolLevel: row.schoolLevel || '',
    schoolLevelLabel: SCHOOL_LABEL[row.schoolLevel] || '미입력',
    schoolName: row.schoolName || '',
    avatar: row.avatar || '',
    avatarPreset: row.avatarPreset || 'user',
    grade: roleGradeFromRow(row.roleId),
    positionTitle: row.positionTitle || '',
    trainableTopics: row.trainableTopics || '',
    guidebookParts: partsMap.get(row.userId) || [],
    sortOrder: row.sortOrder,
    version: row.version,
    isMine: row.userId === uid,
    canEdit: canManage || row.userId === uid,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }))
  return jsonResp({
    roles,
    canAdd: canManage || !roles.some(r => r.userId === uid),
    canManage,
    myRoleId: roles.find(r => r.userId === uid)?.id || '',
    counts: {
      profiles: profileCountRow?.n ?? 0,
      roles: roles.length,
      guidebook: partCountRow?.n ?? 0,
    },
  })
}, { rank: 10, bucket: 'division.members.read', limit: 60 })

const createRole = endpoint('POST', async ({ db, auth, uid, body, stamp, now }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '분과원 이상만 역할 행을 추가할 수 있습니다.')
  }
  const master = isMaster(auth)
  const requestedUserId = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : uid
  if (!master && requestedUserId !== uid) {
    return fail(403, 'forbidden', '본인 역할 행만 추가할 수 있습니다.')
  }
  if (!master && 'guidebookPartIds' in body) {
    return fail(403, 'forbidden', '가이드북 제작 파트는 마스터만 지정할 수 있습니다.')
  }
  if (!(await areEligibleUsers(db, [requestedUserId]))) {
    return fail(422, 'invalid_member', '분과원 이상의 활성 승인 회원만 선택할 수 있습니다.')
  }
  const dup = await db.prepare('SELECT id FROM division_roles WHERE user_id=?1').bind(requestedUserId).first()
  if (dup) {
    return fail(409, 'role_already_exists', '이미 등록된 분과원입니다.')
  }
  const trainableTopics = cleanMultiText(body.trainableTopics ?? '', 200)
  let partIds = null
  if (master && 'guidebookPartIds' in body) {
    partIds = validateIdList(body.guidebookPartIds, MAX_PARTS_PER_ROLE)
    if (!partIds) return fail(400, 'invalid_parts', '가이드북 파트 선택 형식을 확인해 주세요.')
    if (!(await allPartsExist(db, partIds))) {
      return fail(422, 'invalid_parts', '존재하지 않는 가이드북 파트가 포함되어 있습니다.')
    }
  }
  const maxRow = await db.prepare('SELECT coalesce(MAX(sort_order), 0) AS mx FROM division_roles').first()
  const id = crypto.randomUUID()
  const nextOrder = (maxRow?.mx ?? 0) + 1
  const stmts = [
    db.prepare(`INSERT INTO division_roles(id, user_id, trainable_topics, sort_order, version, created_by, updated_by, created_at, updated_at)
      VALUES(?1,?2,?3,?4,1,?5,?5,?6,?6)`).bind(id, requestedUserId, trainableTopics, nextOrder, uid, stamp),
  ]
  if (partIds !== null) {
    stmts.push(db.prepare('DELETE FROM guidebook_part_assignees WHERE user_id=?1').bind(requestedUserId))
    for (const partId of partIds) {
      stmts.push(db.prepare('INSERT INTO guidebook_part_assignees(part_id, user_id, assigned_by, assigned_at) VALUES(?1,?2,?3,?4)')
        .bind(partId, requestedUserId, uid, stamp))
    }
  }
  try {
    await db.batch(stmts)
  } catch (err) {
    if (/UNIQUE constraint/.test(err?.message || '')) {
      return fail(409, 'role_already_exists', '이미 등록된 분과원입니다.')
    }
    throw err
  }
  if (master && partIds !== null) {
    await recordAuditLog(db, {
      actorUserId: uid,
      action: 'guidebook_assign_from_role',
      targetType: 'setting',
      targetId: requestedUserId,
      after: { roleId: id, guidebookPartIds: partIds },
      now,
    })
  }
  const created = await readSingleRole(db, id)
  return jsonResp({ role: created }, 201)
}, { rank: 10, bucket: 'division.role.write', limit: 30 })

export function divisionMemberRoles(ctx, opts) {
  return (ctx.request.method === 'GET' ? getRoles : createRole)(ctx, opts)
}

// 5. PATCH / DELETE /api/division/members/roles/:id
const updateRole = endpoint('PATCH', async ({ db, auth, uid, params, body, stamp, now }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '분과원 이상만 수정할 수 있습니다.')
  }
  const master = isMaster(auth)
  const existing = await db.prepare('SELECT id, user_id, trainable_topics, version FROM division_roles WHERE id=?1')
    .bind(params.id).first()
  if (!existing) return fail(404, 'not_found', '역할 행을 찾을 수 없습니다.')

  if (!master) {
    if (existing.user_id !== uid) return fail(403, 'forbidden', '본인 행만 수정할 수 있습니다.')
    if ('userId' in body || 'guidebookPartIds' in body || 'direction' in body) {
      return fail(403, 'forbidden', '가이드북 제작 파트와 행 순서는 마스터만 변경할 수 있습니다.')
    }
  }

  // 순서 이동만 단독 요청하는 경우 (마스터 전용)
  if (master && (body.direction === 'up' || body.direction === 'down') && !('trainableTopics' in body) && !('userId' in body) && !('guidebookPartIds' in body)) {
    const sw = await swapOrderStatements(db, 'division_roles', existing.id, body.direction, stamp, uid, true)
    if (!sw.ok) return fail(sw.status, 'not_found', '역할 행을 찾을 수 없습니다.')
    if (!sw.noop) await db.batch(sw.stmts)
    const updated = await readSingleRole(db, existing.id)
    return jsonResp({ role: updated })
  }

  if (typeof body.expectedVersion !== 'number' || body.expectedVersion !== existing.version) {
    const latest = await readSingleRole(db, existing.id)
    return jsonResp({
      error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다. 최신 내용을 확인해 주세요.' },
      role: latest,
    }, 409)
  }

  let nextUserId = existing.user_id
  if (master && 'userId' in body && body.userId !== existing.user_id) {
    const candidate = typeof body.userId === 'string' ? body.userId.trim() : ''
    if (!candidate || !(await areEligibleUsers(db, [candidate]))) {
      return fail(422, 'invalid_member', '분과원 이상의 활성 승인 회원만 선택할 수 있습니다.')
    }
    const dup = await db.prepare('SELECT id FROM division_roles WHERE user_id=?1 AND id!=?2').bind(candidate, existing.id).first()
    if (dup) return fail(409, 'role_already_exists', '이미 역할 표에 등록된 회원입니다.')
    nextUserId = candidate
  }

  const nextTopics = 'trainableTopics' in body
    ? cleanMultiText(body.trainableTopics ?? '', 200)
    : existing.trainable_topics

  let partIds = null
  if (master && 'guidebookPartIds' in body) {
    partIds = validateIdList(body.guidebookPartIds, MAX_PARTS_PER_ROLE)
    if (!partIds) return fail(400, 'invalid_parts', '가이드북 파트 선택 형식을 확인해 주세요.')
    if (!(await allPartsExist(db, partIds))) {
      return fail(422, 'invalid_parts', '존재하지 않는 가이드북 파트가 포함되어 있습니다.')
    }
  }

  const stmts = [
    db.prepare(`UPDATE division_roles SET user_id=?2, trainable_topics=?3, version=version+1, updated_by=?4, updated_at=?5
      WHERE id=?1 AND version=?6`).bind(existing.id, nextUserId, nextTopics, uid, stamp, existing.version),
  ]
  if (partIds !== null) {
    stmts.push(db.prepare('DELETE FROM guidebook_part_assignees WHERE user_id=?1').bind(nextUserId))
    for (const partId of partIds) {
      stmts.push(db.prepare('INSERT INTO guidebook_part_assignees(part_id, user_id, assigned_by, assigned_at) VALUES(?1,?2,?3,?4)')
        .bind(partId, nextUserId, uid, stamp))
    }
  }
  const batchRes = await db.batch(stmts)
  if (!batchRes[0]?.meta?.changes) {
    const latest = await readSingleRole(db, existing.id)
    return jsonResp({
      error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다.' },
      role: latest,
    }, 409)
  }

  if (master && partIds !== null) {
    await recordAuditLog(db, {
      actorUserId: uid,
      action: 'guidebook_assign_from_role',
      targetType: 'setting',
      targetId: nextUserId,
      after: { roleId: existing.id, guidebookPartIds: partIds },
      now,
    })
  }
  const updated = await readSingleRole(db, existing.id)
  return jsonResp({ role: updated })
}, { rank: 10, bucket: 'division.role.write', limit: 30 })

const deleteRole = endpoint('DELETE', async ({ db, auth, uid, params, now }) => {
  if (!isDivisionOrAbove(auth)) {
    return fail(403, 'forbidden', '분과원 이상만 삭제할 수 있습니다.')
  }
  const master = isMaster(auth)
  const existing = await db.prepare('SELECT id, user_id FROM division_roles WHERE id=?1').bind(params.id).first()
  if (!existing) return fail(404, 'not_found', '역할 행을 찾을 수 없습니다.')
  if (!master && existing.user_id !== uid) {
    return fail(403, 'forbidden', '본인 행만 삭제할 수 있습니다.')
  }
  // 삭제 정책: 역할 행만 삭제하고 guidebook_part_assignees 배정은 보존합니다.
  await db.prepare('DELETE FROM division_roles WHERE id=?1').bind(existing.id).run()
  if (master && existing.user_id !== uid) {
    await recordAuditLog(db, {
      actorUserId: uid,
      action: 'division_role_delete',
      targetType: 'user',
      targetId: existing.user_id,
      before: { roleId: existing.id },
      now,
    })
  }
  return jsonResp({ ok: true, deletedId: existing.id })
}, { rank: 10, bucket: 'division.role.write', limit: 30 })

export function divisionMemberRoleItem(ctx, opts) {
  return (ctx.request.method === 'PATCH' ? updateRole : deleteRole)(ctx, opts)
}

// 6. GET / POST /api/division/members/guidebook
const getGuidebookParts = endpoint('GET', async ({ db, auth }) => {
  const canDiv = isDivisionOrAbove(auth)
  const [partsRes, assigneesRes, profileCountRow, roleCountRow] = await Promise.all([
    db.prepare(`
      SELECT id, part_group AS partGroup, tab_slug AS tabSlug, tab_name AS tabName,
             sort_order AS sortOrder, version, created_at AS createdAt, updated_at AS updatedAt
      FROM guidebook_parts
      ORDER BY sort_order ASC, created_at ASC, id ASC
    `).all(),
    db.prepare(`
      SELECT a.part_id AS partId, u.id AS userId, u.display_name AS displayName, u.nickname,
             u.school_level AS schoolLevel, u.school_name AS schoolName,
             u.avatar_data AS avatar, u.avatar_preset AS avatarPreset, u.role_id AS roleId
      FROM guidebook_part_assignees a
      JOIN users u ON u.id = a.user_id
      JOIN memberships m ON m.user_id = u.id
      WHERE u.status = 'active' AND m.status = 'approved'
      ORDER BY u.display_name ASC, u.nickname ASC
    `).all(),
    db.prepare('SELECT COUNT(*) AS n FROM division_profiles').first(),
    canDiv ? db.prepare('SELECT COUNT(*) AS n FROM division_roles').first() : Promise.resolve(null),
  ])

  const assMap = new Map()
  for (const r of assigneesRes.results || []) {
    if (!assMap.has(r.partId)) assMap.set(r.partId, [])
    assMap.get(r.partId).push({
      userId: r.userId,
      name: r.displayName || r.nickname,
      nickname: r.nickname,
      schoolLevel: r.schoolLevel || '',
      schoolLevelLabel: SCHOOL_LABEL[r.schoolLevel] || '미입력',
      schoolName: r.schoolName || '',
      avatar: r.avatar || '',
      avatarPreset: r.avatarPreset || 'user',
      grade: roleGradeFromRow(r.roleId),
    })
  }

  const parts = (partsRes.results || []).map((row, idx) => ({
    ...row,
    no: idx + 1,
    assignees: assMap.get(row.id) || [],
  }))

  return jsonResp({
    parts,
    canEdit: isMaster(auth),
    canViewRoles: canDiv,
    counts: {
      profiles: profileCountRow?.n ?? 0,
      roles: canDiv ? (roleCountRow?.n ?? 0) : null,
      guidebook: parts.length,
    },
  })
}, { rank: 10, bucket: 'division.members.read', limit: 60 })

const createGuidebookPart = endpoint('POST', async ({ db, auth, uid, body, stamp, now }) => {
  if (!isMaster(auth)) {
    return fail(403, 'forbidden', '가이드북 담당 파트는 마스터만 추가할 수 있습니다.')
  }
  const partGroup = sanitizeDisplayName(body.partGroup ?? '', 30)
  const tabName = sanitizeDisplayName(body.tabName ?? '', 40)
  const rawSlug = typeof body.tabSlug === 'string' ? body.tabSlug.trim() : ''
  if (!partGroup || !tabName) {
    return fail(422, 'invalid', '담당 파트와 탭 명을 입력해 주세요.')
  }
  if (rawSlug && !VALID_TAB_SLUGS.has(rawSlug)) {
    return fail(422, 'invalid_slug', '유효한 가이드북 분야를 선택해 주세요.')
  }
  let assigneeIds = []
  if ('assigneeIds' in body) {
    const parsed = validateIdList(body.assigneeIds, MAX_ASSIGNEES)
    if (!parsed) return fail(400, 'invalid_assignees', '담당자 선택 형식을 확인해 주세요.')
    if (!(await areEligibleUsers(db, parsed))) {
      return fail(422, 'invalid_member', '분과원 이상의 활성 승인 회원만 담당자로 지정할 수 있습니다.')
    }
    assigneeIds = parsed
  }
  const maxRow = await db.prepare('SELECT coalesce(MAX(sort_order), 0) AS mx FROM guidebook_parts').first()
  const id = 'part-' + crypto.randomUUID().slice(0, 12)
  const nextOrder = (maxRow?.mx ?? 0) + 1
  const stmts = [
    db.prepare(`INSERT INTO guidebook_parts(id, part_group, tab_slug, tab_name, sort_order, version, updated_by, created_at, updated_at)
      VALUES(?1,?2,?3,?4,?5,1,?6,?7,?7)`).bind(id, partGroup, rawSlug, tabName, nextOrder, uid, stamp),
    ...assigneeIds.map(assigneeId =>
      db.prepare('INSERT INTO guidebook_part_assignees(part_id, user_id, assigned_by, assigned_at) VALUES(?1,?2,?3,?4)')
        .bind(id, assigneeId, uid, stamp)
    ),
  ]
  await db.batch(stmts)
  await recordAuditLog(db, {
    actorUserId: uid,
    action: 'guidebook_part_create',
    targetType: 'setting',
    targetId: id,
    after: { partGroup, tabSlug: rawSlug, tabName, assigneeIds },
    now,
  })
  const created = await readSinglePart(db, id)
  return jsonResp({ part: created }, 201)
}, { rank: 10, bucket: 'division.guidebook.write', limit: 30 })

export function divisionGuidebookParts(ctx, opts) {
  return (ctx.request.method === 'GET' ? getGuidebookParts : createGuidebookPart)(ctx, opts)
}

// 7. PATCH / DELETE /api/division/members/guidebook/:id (마스터 전용)
const updateGuidebookPart = endpoint('PATCH', async ({ db, auth, uid, params, body, stamp, now }) => {
  if (!isMaster(auth)) {
    return fail(403, 'forbidden', '가이드북 담당 파트는 마스터만 수정할 수 있습니다.')
  }
  const existing = await db.prepare('SELECT id, part_group, tab_slug, tab_name, version FROM guidebook_parts WHERE id=?1')
    .bind(params.id).first()
  if (!existing) return fail(404, 'not_found', '가이드북 파트를 찾을 수 없습니다.')

  if ((body.direction === 'up' || body.direction === 'down') && !('partGroup' in body) && !('tabName' in body) && !('tabSlug' in body) && !('assigneeIds' in body)) {
    const sw = await swapOrderStatements(db, 'guidebook_parts', existing.id, body.direction, stamp, uid, true)
    if (!sw.ok) return fail(sw.status, 'not_found', '가이드북 파트를 찾을 수 없습니다.')
    if (!sw.noop) await db.batch(sw.stmts)
    const updated = await readSinglePart(db, existing.id)
    return jsonResp({ part: updated })
  }

  if (typeof body.expectedVersion !== 'number' || body.expectedVersion !== existing.version) {
    const latest = await readSinglePart(db, existing.id)
    return jsonResp({
      error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다. 최신 내용을 확인해 주세요.' },
      part: latest,
    }, 409)
  }

  const partGroup = 'partGroup' in body ? sanitizeDisplayName(body.partGroup ?? '', 30) : existing.part_group
  const tabName = 'tabName' in body ? sanitizeDisplayName(body.tabName ?? '', 40) : existing.tab_name
  const tabSlug = 'tabSlug' in body ? (typeof body.tabSlug === 'string' ? body.tabSlug.trim() : '') : existing.tab_slug
  if (!partGroup || !tabName) {
    return fail(422, 'invalid', '담당 파트와 탭 명을 입력해 주세요.')
  }
  if (tabSlug && !VALID_TAB_SLUGS.has(tabSlug)) {
    return fail(422, 'invalid_slug', '유효한 가이드북 분야를 선택해 주세요.')
  }

  let assigneeIds = null
  if ('assigneeIds' in body) {
    const parsed = validateIdList(body.assigneeIds, MAX_ASSIGNEES)
    if (!parsed) return fail(400, 'invalid_assignees', '담당자 선택 형식을 확인해 주세요.')
    if (!(await areEligibleUsers(db, parsed))) {
      return fail(422, 'invalid_member', '분과원 이상의 활성 승인 회원만 담당자로 지정할 수 있습니다.')
    }
    assigneeIds = parsed
  }

  const stmts = [
    db.prepare(`UPDATE guidebook_parts SET part_group=?2, tab_slug=?3, tab_name=?4,
      version=version+1, updated_by=?5, updated_at=?6 WHERE id=?1 AND version=?7`)
      .bind(existing.id, partGroup, tabSlug, tabName, uid, stamp, existing.version),
  ]
  if (assigneeIds !== null) {
    stmts.push(db.prepare('DELETE FROM guidebook_part_assignees WHERE part_id=?1').bind(existing.id))
    for (const assigneeId of assigneeIds) {
      stmts.push(db.prepare('INSERT INTO guidebook_part_assignees(part_id, user_id, assigned_by, assigned_at) VALUES(?1,?2,?3,?4)')
        .bind(existing.id, assigneeId, uid, stamp))
    }
  }
  const batchRes = await db.batch(stmts)
  if (!batchRes[0]?.meta?.changes) {
    const latest = await readSinglePart(db, existing.id)
    return jsonResp({
      error: { code: 'version_conflict', message: '다른 기기에서 먼저 수정되었습니다.' },
      part: latest,
    }, 409)
  }

  await recordAuditLog(db, {
    actorUserId: uid,
    action: 'guidebook_part_update',
    targetType: 'setting',
    targetId: existing.id,
    before: { partGroup: existing.part_group, tabSlug: existing.tab_slug, tabName: existing.tab_name },
    after: { partGroup, tabSlug, tabName, ...(assigneeIds !== null ? { assigneeIds } : {}) },
    now,
  })
  const updated = await readSinglePart(db, existing.id)
  return jsonResp({ part: updated })
}, { rank: 10, bucket: 'division.guidebook.write', limit: 30 })

const deleteGuidebookPart = endpoint('DELETE', async ({ db, auth, uid, params, now }) => {
  if (!isMaster(auth)) {
    return fail(403, 'forbidden', '가이드북 담당 파트는 마스터만 삭제할 수 있습니다.')
  }
  const existing = await db.prepare('SELECT id, part_group, tab_name FROM guidebook_parts WHERE id=?1').bind(params.id).first()
  if (!existing) return fail(404, 'not_found', '가이드북 파트를 찾을 수 없습니다.')
  await db.prepare('DELETE FROM guidebook_parts WHERE id=?1').bind(existing.id).run()
  await recordAuditLog(db, {
    actorUserId: uid,
    action: 'guidebook_part_delete',
    targetType: 'setting',
    targetId: existing.id,
    before: { partGroup: existing.part_group, tabName: existing.tab_name },
    now,
  })
  return jsonResp({ ok: true, deletedId: existing.id })
}, { rank: 10, bucket: 'division.guidebook.write', limit: 30 })

export function divisionGuidebookPartItem(ctx, opts) {
  return (ctx.request.method === 'PATCH' ? updateGuidebookPart : deleteGuidebookPart)(ctx, opts)
}
