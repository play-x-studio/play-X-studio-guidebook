// Play-X Studio 게임 분과 콘텐츠 API (아이디어→게임 연결 · 연수 진도/시리즈 · 게임 6축 단일 CTE 교차 건수/실행/링크 제보 · 공개 작업실 · 내 자료함 일괄/되돌리기/대표작)
import { endpoint, fail, hasPermission, isoAt, jsonResp, parseIsoMs } from './auth.mjs'
import { FACETS, TABS, boardFor } from './division-boards.mjs'

const DAY = 86_400_000
const UNDO_WINDOW_MS = 10_000
const BROKEN_HIDE_DAYS = 14
const LAUNCH_WINDOW_DAYS = 30
const FACET_CACHE_TTL_MS = 60_000

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const ALLOWED_LINK_REASONS = new Set(['dead', 'login_required', 'ads_payment', 'mismatch', 'other'])
const LINK_REASON_ALIAS = { unreachable: 'dead', login_pay: 'login_required', crash: 'other' }
const ALLOWED_BATCH_ACTIONS = new Set(['hide', 'publish', 'delete'])
const STRIP_QUERY_PARAMS = new Set(['fbclid', 'gclid', 'ref', 'si', 'mc_cid', 'mc_eid'])

const facetCache = new Map()

export function clearFacetCache() {
  facetCache.clear()
}

const invalid = (msg = '입력 내용을 확인해 주십시오.') => fail(400, 'invalid', msg)
const missing = () => fail(404, 'not_found', '요청하신 항목을 찾을 수 없습니다.')

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function isPrivateHost(host) {
  const h = host.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (h.startsWith('[') || !h.includes('.')) return true
  if (/^(127\.|10\.|0\.|192\.168\.|169\.254\.)/.test(h)) return true
  const m = h.match(/^172\.(\d+)\./)
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true
  return false
}

/**
 * 게임 실행 외부 HTTPS URL을 정규화하고 중복 감지를 위한 SHA-256 해시를 반환합니다.
 */
export async function canonicalizeGameUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let u
  try { u = new URL(trimmed) } catch { return null }
  if (u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  if (isPrivateHost(u.hostname)) return null

  u.hostname = u.hostname.toLowerCase()
  if (u.port === '443') u.port = ''
  u.hash = ''

  const kept = []
  for (const [k, v] of u.searchParams.entries()) {
    const lk = k.toLowerCase()
    if (lk.startsWith('utm_') || STRIP_QUERY_PARAMS.has(lk)) continue
    kept.push([k, v])
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  u.search = ''
  for (const [k, v] of kept) u.searchParams.append(k, v)

  if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
    u.pathname = u.pathname.replace(/\/+$/, '')
  }

  const canonicalUrl = u.href
  const hash = await sha256Hex(canonicalUrl)
  return { canonicalUrl, host: u.hostname, hash }
}

export async function bumpCatalogRevision(db, now) {
  const stamp = isoAt(now)
  await db.prepare(`INSERT INTO system_flags(key, value, updated_at) VALUES ('catalog_revision', '1', ?1)
    ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ?1`).bind(stamp).run()
  facetCache.clear()
}

export async function sweepExpiredBrokenGames(db, now) {
  const cutoff = isoAt(now - BROKEN_HIDE_DAYS * DAY)
  const stamp = isoAt(now)
  const r = await db.prepare(`UPDATE game_contents SET link_hidden_at = ?1
    WHERE link_status = 'broken' AND broken_at IS NOT NULL AND broken_at <= ?2 AND link_hidden_at IS NULL`)
    .bind(stamp, cutoff).run()
  if (r.meta?.changes) facetCache.clear()
}

// 1. 아이디어 → 게임 초안 만들기 (다중 제작자 연결, 동일 작성자 초안 멱등 재사용)
export const postStartGame = endpoint('POST', async ({ db, uid, params, stamp, now }) => {
  const ideaId = String(params.id || '').trim()
  if (!ID_RE.test(ideaId)) return invalid()

  const idea = await db.prepare(`SELECT id, title, board_id, status FROM posts WHERE id = ?1`).bind(ideaId).first()
  if (!idea || idea.board_id !== 'ideas' || idea.status !== 'published') return missing()

  const existing = await db.prepare(`SELECT ig.game_post_id, p.status, p.title
    FROM idea_games ig JOIN posts p ON p.id = ig.game_post_id
    WHERE ig.idea_post_id = ?1 AND ig.creator_id = ?2 AND p.status = 'draft' LIMIT 1`)
    .bind(ideaId, uid).first()
  if (existing) {
    return jsonResp({
      post: { id: existing.game_post_id, boardId: 'showcase', status: existing.status, title: existing.title, sourcePostId: ideaId },
      gamePostId: existing.game_post_id,
      existing: true
    })
  }

  const gamePostId = crypto.randomUUID()
  const title = cleanText(idea.title || '아이디어 기반 게임', 120)
  await db.batch([
    db.prepare(`INSERT INTO posts(
        id, board_id, author_id, title, content, content_format, status, review_status,
        source_post_id, tags_json, version, created_at, updated_at, last_activity_at
      ) VALUES (?1, 'showcase', ?2, ?3, '', 'pm1', 'draft', 'none', ?4, '[]', 1, ?5, ?5, ?5)`)
      .bind(gamePostId, uid, title, ideaId, stamp),
    db.prepare(`INSERT INTO game_contents(post_id, summary, play_url, license, updated_at)
      VALUES (?1, '', '', 'cc-by-nc-4.0', ?2)`).bind(gamePostId, stamp),
    db.prepare(`INSERT INTO idea_games(idea_post_id, game_post_id, creator_id, created_at)
      VALUES (?1, ?2, ?3, ?4)`).bind(ideaId, gamePostId, uid, stamp)
  ])

  return jsonResp({
    post: { id: gamePostId, boardId: 'showcase', status: 'draft', title, sourcePostId: ideaId },
    gamePostId,
    createdAt: now
  }, 201)
}, { rank: 10, bucket: 'posts.create', limit: 20, windowMs: 3600_000 })

export async function listIdeaLinkedGames(db, ideaPostId, viewerId, viewerRank) {
  const rows = await db.prepare(`SELECT ig.game_post_id AS id, ig.creator_id AS creatorId,
      p.title, p.status, p.review_status AS reviewStatus, u.nickname AS creatorNickname,
      gc.thumb_asset_id AS thumbAssetId
    FROM idea_games ig
    JOIN posts p ON p.id = ig.game_post_id
    JOIN users u ON u.id = ig.creator_id
    LEFT JOIN game_contents gc ON gc.post_id = p.id
    WHERE ig.idea_post_id = ?1 AND p.status != 'deleted'
      AND (p.status = 'published' OR ig.creator_id = ?2 OR ?3 >= 50)
    ORDER BY (p.status = 'published') DESC, ig.created_at DESC LIMIT 20`)
    .bind(ideaPostId, viewerId ?? null, viewerRank ?? 0).all()
  return rows.results.map(r => ({
    id: r.id,
    title: r.title,
    status: r.status,
    reviewStatus: r.reviewStatus,
    creator: { id: r.creatorId, nickname: r.creatorNickname },
    thumbUrl: r.thumbAssetId ? `/api/media/${r.thumbAssetId}` : ''
  }))
}

// 2. 연수 자료 완료 진도 체크 + 시리즈 이전/다음 회차 계산 (비공개 회차 자동 건너뜀)
export async function getTrainingExtras(db, postId, viewerId) {
  const tm = await db.prepare(`SELECT * FROM training_materials WHERE post_id = ?1`).bind(postId).first()
  if (!tm) return null
  const doneRow = viewerId
    ? await db.prepare(`SELECT completed_at FROM training_progress WHERE user_id = ?1 AND post_id = ?2`).bind(viewerId, postId).first()
    : null
  let series = null
  if (tm.series_key) {
    const epRows = await db.prepare(`SELECT p.id, p.title, tm.sort_index AS sortIndex, tm.duration_min AS durationMin,
        CASE WHEN ?2 IS NOT NULL AND EXISTS(
          SELECT 1 FROM training_progress tp WHERE tp.user_id = ?2 AND tp.post_id = p.id
        ) THEN 1 ELSE 0 END AS completed
      FROM training_materials tm
      JOIN posts p ON p.id = tm.post_id
      WHERE tm.series_key = ?1 AND p.status = 'published'
      ORDER BY tm.sort_index ASC, p.created_at ASC, p.id ASC`).bind(tm.series_key, viewerId ?? null).all()
    const items = epRows.results.map((r, i) => ({
      id: r.id, title: r.title, order: i + 1, sortIndex: r.sortIndex,
      durationMin: r.durationMin, completed: Boolean(r.completed)
    }))
    const idx = items.findIndex(x => x.id === postId)
    series = {
      key: tm.series_key,
      title: tm.series_title || tm.series_key,
      total: items.length,
      completed: items.filter(x => x.completed).length,
      index: idx >= 0 ? idx + 1 : 0,
      prev: idx > 0 ? { id: items[idx - 1].id, title: items[idx - 1].title } : null,
      next: idx >= 0 && idx < items.length - 1 ? { id: items[idx + 1].id, title: items[idx + 1].title } : null,
      items
    }
  }
  return {
    training: {
      difficulty: tm.difficulty,
      durationMin: tm.duration_min,
      targetAudience: tm.target_audience,
      seriesKey: tm.series_key,
      seriesTitle: tm.series_title,
      sortIndex: tm.sort_index,
      externalUrl: tm.external_url
    },
    completed: Boolean(doneRow),
    completedAt: parseIsoMs(doneRow?.completed_at) || null,
    series
  }
}

export const postTrainingProgress = endpoint('PUT DELETE', async ({ db, uid, params, method, stamp }) => {
  const postId = String(params.id || '').trim()
  if (!ID_RE.test(postId)) return invalid()
  const post = await db.prepare(`SELECT id, board_id, status FROM posts WHERE id = ?1`).bind(postId).first()
  if (!post || post.board_id !== 'training' || post.status !== 'published') return missing()

  if (method === 'PUT') {
    await db.prepare(`INSERT INTO training_progress(user_id, post_id, completed_at) VALUES (?1, ?2, ?3)
      ON CONFLICT(user_id, post_id) DO UPDATE SET completed_at = excluded.completed_at`)
      .bind(uid, postId, stamp).run()
  } else {
    await db.prepare(`DELETE FROM training_progress WHERE user_id = ?1 AND post_id = ?2`).bind(uid, postId).run()
  }
  const extras = await getTrainingExtras(db, postId, uid)
  return jsonResp({ ok: true, completed: method === 'PUT', series: extras?.series || null })
}, { rank: 5, bucket: 'training.progress', limit: 60 })

// 3. 게임 배포 6축 단일 CTE 교차 파셋 건수 계산 + 60초 공개 캐시
function parseFacetAxis(url, axis) {
  const raw = url.searchParams.get(axis) || ''
  if (!raw) return []
  const allowed = FACETS[axis]
  if (!allowed) return []
  const out = []
  for (const part of raw.split(',')) {
    const v = part.trim()
    if (v && Object.hasOwn(allowed, v) && !out.includes(v)) out.push(v)
  }
  return out.sort()
}

export async function queryGamesCatalog(db, { url, uid, now }) {
  await sweepExpiredBrokenGames(db, now)

  const axes = {
    sl: parseFacetAxis(url, 'sl'),
    gr: parseFacetAxis(url, 'gr'),
    ge: parseFacetAxis(url, 'ge'),
    sb: parseFacetAxis(url, 'sb'),
    us: parseFacetAxis(url, 'us'),
    en: parseFacetAxis(url, 'en')
  }
  const q = cleanText(url.searchParams.get('q') || '', 100)
  const noLogin = url.searchParams.get('noLogin') === '1' ? 1 : 0
  const noPii = url.searchParams.get('noPii') === '1' ? 1 : 0
  const noAds = url.searchParams.get('noAds') === '1' ? 1 : 0
  const legacyOnly = url.searchParams.get('legacy') === '1' ? 1 : 0
  const wantFacets = url.searchParams.get('facets') === '1'
  const rawSort = url.searchParams.get('sort') || 'latest'
  const sortMap = { rec: 'launches', plays: 'launches', new: 'latest', updated: 'updated', latest: 'latest', launches: 'launches', likes: 'likes', bookmarks: 'bookmarks' }
  const sort = sortMap[rawSort] || 'latest'
  const limit = Math.min(48, Math.max(1, Number(url.searchParams.get('limit')) || 24))
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const launchSinceDay = isoAt(now - LAUNCH_WINDOW_DAYS * DAY).slice(0, 10)

  const activeAxes = Object.entries(axes).filter(([, vals]) => vals.length > 0)

  // 단일 CTE: 각 게임이 활성 축 중 몇 개를 못 맞췄는지(miss_count)와 1개만 못 맞춘 축(miss_axis)을 계산합니다.
  // D1 제한 준수: 복합 SELECT 0개, 바인딩 매개변수 최대 14개!
  const cteSql = `
    WITH base_games AS (
      SELECT p.id, p.title, p.content, p.created_at, p.updated_at, p.like_count, p.comment_count,
             p.bookmark_count, p.is_legacy, p.author_id, u.nickname AS author_nickname,
             gc.summary, gc.play_url, gc.license, gc.thumb_asset_id, gc.link_status, gc.broken_at,
             gc.student_login_required, gc.collects_personal_data, gc.has_ads, gc.launch_count,
             (SELECT count(*) FROM game_launch_events gle WHERE gle.post_id = p.id AND gle.day >= ?11) AS launches_30d
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN game_contents gc ON gc.post_id = p.id
      WHERE p.board_id = 'showcase' AND p.status = 'published'
        AND (gc.link_hidden_at IS NULL)
        AND (?7 = '' OR instr(lower(p.title), lower(?7)) > 0 OR instr(lower(coalesce(gc.summary, '')), lower(?7)) > 0 OR instr(lower(p.content), lower(?7)) > 0)
        AND (?8 = 0 OR coalesce(gc.student_login_required, 0) = 0)
        AND (?9 = 0 OR coalesce(gc.collects_personal_data, 0) = 0)
        AND (?10 = 0 OR coalesce(gc.has_ads, 0) = 0)
        AND (?12 = 0 OR p.is_legacy = 1)
    ),
    scored AS (
      SELECT bg.*,
        (CASE WHEN json_array_length(?1) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'sl' AND f.value IN (SELECT value FROM json_each(?1))) THEN 1 ELSE 0 END) AS m_sl,
        (CASE WHEN json_array_length(?2) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'gr' AND f.value IN (SELECT value FROM json_each(?2))) THEN 1 ELSE 0 END) AS m_gr,
        (CASE WHEN json_array_length(?3) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'ge' AND f.value IN (SELECT value FROM json_each(?3))) THEN 1 ELSE 0 END) AS m_ge,
        (CASE WHEN json_array_length(?4) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'sb' AND f.value IN (SELECT value FROM json_each(?4))) THEN 1 ELSE 0 END) AS m_sb,
        (CASE WHEN json_array_length(?5) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'us' AND f.value IN (SELECT value FROM json_each(?5))) THEN 1 ELSE 0 END) AS m_us,
        (CASE WHEN json_array_length(?6) > 0 AND NOT EXISTS(SELECT 1 FROM game_facets f WHERE f.post_id = bg.id AND f.axis = 'en' AND f.value IN (SELECT value FROM json_each(?6))) THEN 1 ELSE 0 END) AS m_en
      FROM base_games bg
    ),
    evaluated AS (
      SELECT s.*,
        (m_sl + m_gr + m_ge + m_sb + m_us + m_en) AS miss_count,
        CASE
          WHEN (m_sl + m_gr + m_ge + m_sb + m_us + m_en) = 1 THEN
            CASE
              WHEN m_sl = 1 THEN 'sl' WHEN m_gr = 1 THEN 'gr' WHEN m_ge = 1 THEN 'ge'
              WHEN m_sb = 1 THEN 'sb' WHEN m_us = 1 THEN 'us' ELSE 'en'
            END
          ELSE ''
        END AS miss_axis
      FROM scored s
    )
  `

  const commonBinds = [
    JSON.stringify(axes.sl), JSON.stringify(axes.gr), JSON.stringify(axes.ge),
    JSON.stringify(axes.sb), JSON.stringify(axes.us), JSON.stringify(axes.en),
    q, noLogin, noPii, noAds, launchSinceDay, legacyOnly
  ]

  const orderBy = sort === 'launches'
    ? 'launches_30d DESC, like_count DESC, created_at DESC, id DESC'
    : sort === 'likes'
      ? 'like_count DESC, created_at DESC, id DESC'
      : sort === 'bookmarks'
        ? 'bookmark_count DESC, created_at DESC, id DESC'
        : sort === 'updated'
          ? 'updated_at DESC, id DESC'
          : 'created_at DESC, id DESC'

  const listQuery = db.prepare(`${cteSql}
    SELECT e.*, count(*) OVER() AS total_matched,
      CASE WHEN ?13 IS NOT NULL AND EXISTS(
        SELECT 1 FROM post_reactions r WHERE r.post_id = e.id AND r.user_id = ?13 AND r.kind = 'bookmark'
      ) THEN 1 ELSE 0 END AS bookmarked,
      CASE WHEN ?13 IS NOT NULL AND EXISTS(
        SELECT 1 FROM post_reactions r WHERE r.post_id = e.id AND r.user_id = ?13 AND r.kind = 'like'
      ) THEN 1 ELSE 0 END AS liked
    FROM evaluated e
    WHERE e.miss_count = 0
    ORDER BY ${orderBy}
    LIMIT ?14 OFFSET ?15`).bind(...commonBinds, uid ?? null, limit, offset)

  let facets = null
  let cacheKey = ''
  if (wantFacets) {
    const revRow = await db.prepare("SELECT value FROM system_flags WHERE key = 'catalog_revision'").first()
    const rev = revRow?.value || '0'
    cacheKey = `facet:v1:${rev}:${JSON.stringify(axes)}:${q}:${noLogin}:${noPii}:${noAds}:${legacyOnly}`
    const hit = facetCache.get(cacheKey)
    if (hit && hit.expiresAt > now) {
      facets = hit.data
    }
  }

  let listRes
  if (wantFacets && !facets) {
    const facetQuery = db.prepare(`${cteSql}
      SELECT gf.axis, gf.value, count(DISTINCT gf.post_id) AS cnt
      FROM game_facets gf
      JOIN evaluated e ON e.id = gf.post_id
      WHERE e.miss_count = 0 OR (e.miss_count = 1 AND e.miss_axis = gf.axis)
      GROUP BY gf.axis, gf.value`).bind(...commonBinds)
    const [lr, fr] = await db.batch([listQuery, facetQuery])
    listRes = lr
    facets = { sl: {}, gr: {}, ge: {}, sb: {}, us: {}, en: {} }
    for (const row of fr.results) {
      if (facets[row.axis]) facets[row.axis][row.value] = row.cnt
    }
    if (facetCache.size > 200) facetCache.clear()
    facetCache.set(cacheKey, { data: facets, expiresAt: now + FACET_CACHE_TTL_MS })
  } else {
    listRes = await listQuery.all()
  }

  const postIds = listRes.results.map(r => r.id)
  const facetByPost = new Map()
  if (postIds.length) {
    const fRows = await db.prepare(`SELECT post_id, axis, value FROM game_facets
      WHERE post_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(postIds)).all()
    for (const r of fRows.results) {
      if (!facetByPost.has(r.post_id)) facetByPost.set(r.post_id, { sl: [], gr: [], ge: [], sb: [], us: [], en: [] })
      facetByPost.get(r.post_id)[r.axis]?.push(r.value)
    }
  }

  const total = listRes.results[0]?.total_matched ?? 0
  const items = listRes.results.map(r => {
    const f = facetByPost.get(r.id) || { sl: [], gr: [], ge: [], sb: [], us: [], en: [] }
    return {
      id: r.id,
      boardId: 'showcase',
      title: r.title,
      summary: r.summary || '',
      summary30: r.summary || '',
      playUrl: r.play_url || '',
      externalUrl: r.play_url || '',
      license: r.license || 'cc-by-nc-4.0',
      thumbUrl: r.thumb_asset_id ? `/api/media/${r.thumb_asset_id}` : '',
      linkStatus: r.link_status || 'ok',
      brokenAt: parseIsoMs(r.broken_at) || null,
      safety: {
        noLogin: !r.student_login_required,
        noPii: !r.collects_personal_data,
        noAds: !r.has_ads
      },
      levels: f.sl,
      grades: f.gr,
      genre: f.ge[0] || '',
      subjects: f.sb,
      useCases: f.us,
      envs: f.en,
      facets: f,
      isLegacy: Boolean(r.is_legacy),
      likeCount: r.like_count,
      commentCount: r.comment_count,
      bookmarkCount: r.bookmark_count,
      launchCount: r.launch_count || 0,
      launches30d: r.launches_30d || 0,
      createdAt: parseIsoMs(r.created_at),
      updatedAt: parseIsoMs(r.updated_at),
      author: { id: r.author_id, nickname: r.author_nickname },
      viewer: { liked: Boolean(r.liked), bookmarked: Boolean(r.bookmarked) }
    }
  })

  return {
    items,
    total,
    nextOffset: offset + items.length < total ? offset + items.length : null,
    activeAxes: activeAxes.length,
    ...(wantFacets ? { facets } : {})
  }
}

// 4. 게임 실행 카운트 (30일 중복 제거: 1인 1일 1회)
export const postGameLaunch = endpoint('POST', async ({ db, uid, request, params, now, stamp }) => {
  const postId = String(params.id || '').trim()
  if (!ID_RE.test(postId)) return invalid()
  const post = await db.prepare(`SELECT p.id, gc.post_id AS has_gc FROM posts p
    LEFT JOIN game_contents gc ON gc.post_id = p.id
    WHERE p.id = ?1 AND p.board_id = 'showcase' AND p.status = 'published'`).bind(postId).first()
  if (!post) return missing()

  const viewerKey = uid ? `u:${uid}` : `g:${request.headers.get('CF-Connecting-IP') || 'local'}`
  const viewerHash = await sha256Hex(viewerKey)
  const day = isoAt(now).slice(0, 10)

  const ins = await db.prepare(`INSERT OR IGNORE INTO game_launch_events(post_id, viewer_hash, day, created_at)
    VALUES (?1, ?2, ?3, ?4)`).bind(postId, viewerHash, day, stamp).run()
  if (ins.meta?.changes && post.has_gc) {
    await db.prepare(`UPDATE game_contents SET launch_count = launch_count + 1 WHERE post_id = ?1`).bind(postId).run()
  }
  return jsonResp({ ok: true, counted: Boolean(ins.meta?.changes) })
}, { public: true, bucket: 'games.launch', limit: 60 })

// 5. 1클릭 링크 깨짐 제보 (7일 재접수 제한 · 서로 다른 3명 동시 경합 방어 decision_id+EXISTS → broken + 제작자 알림)
export const postGameLinkReport = endpoint('POST', async ({ db, uid, params, body, now, stamp }) => {
  const postId = String(params.id || '').trim()
  if (!ID_RE.test(postId)) return invalid()
  const rawReason = typeof body.reason === 'string' ? body.reason.trim() : ''
  const reason = LINK_REASON_ALIAS[rawReason] || rawReason
  const note = cleanText(body.note || '', 300)
  if (!ALLOWED_LINK_REASONS.has(reason)) return invalid('제보 사유를 선택해 주십시오.')

  const row = await db.prepare(`SELECT p.id, p.title, p.author_id, gc.link_rev, gc.link_status
    FROM posts p JOIN game_contents gc ON gc.post_id = p.id
    WHERE p.id = ?1 AND p.board_id = 'showcase' AND p.status = 'published'`).bind(postId).first()
  if (!row) return missing()

  const recent = await db.prepare(`SELECT 1 FROM game_link_reports
    WHERE post_id = ?1 AND link_rev = ?2 AND reporter_id = ?3 AND reported_at > ?4 LIMIT 1`)
    .bind(postId, row.link_rev, uid, isoAt(now - 7 * DAY)).first()
  if (recent) return fail(409, 'link_already_reported', '최근 7일 이내에 이미 제보한 링크입니다.')

  const reportId = crypto.randomUUID()
  const decisionId = crypto.randomUUID()
  const notifId = crypto.randomUUID()

  const [, transition] = await db.batch([
    db.prepare(`INSERT INTO game_link_reports(id, post_id, link_rev, reporter_id, reason, note, reported_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`).bind(reportId, postId, row.link_rev, uid, reason, note, stamp),
    db.prepare(`UPDATE game_contents
      SET link_status = 'broken', broken_at = ?1, link_decision_id = ?2
      WHERE post_id = ?3 AND link_rev = ?4 AND link_status = 'ok'
        AND (SELECT count(DISTINCT reporter_id) FROM game_link_reports WHERE post_id = ?3 AND link_rev = ?4) >= 3`)
      .bind(stamp, decisionId, postId, row.link_rev),
    db.prepare(`INSERT INTO notifications(id, user_id, kind, ref_type, ref_id, actor_id, event_key, group_key, payload_json, created_at, last_event_at)
      SELECT ?1, ?2, 'link_broken', 'post', ?3, ?4, ?5, ?6, ?7, ?8, ?8
      WHERE EXISTS (SELECT 1 FROM game_contents WHERE post_id = ?3 AND link_decision_id = ?9)
        AND NOT EXISTS (SELECT 1 FROM notification_preferences WHERE user_id = ?2 AND kind = 'link_broken' AND enabled = 0)
      ON CONFLICT(user_id, event_key) DO NOTHING`)
      .bind(
        notifId, row.author_id, postId, uid,
        `link_broken:${postId}:${row.link_rev}`,
        `link_broken:${postId}`,
        JSON.stringify({ title: row.title, message: '3명 이상의 선생님이 실행 링크 문제를 제보했습니다. 14일 안에 링크를 확인해 주십시오.' }),
        stamp, decisionId
      )
  ])

  const becameBroken = Boolean(transition.meta?.changes)
  if (becameBroken) facetCache.clear()
  const countRow = await db.prepare(`SELECT count(DISTINCT reporter_id) AS cnt FROM game_link_reports WHERE post_id = ?1 AND link_rev = ?2`)
    .bind(postId, row.link_rev).first()

  return jsonResp({
    ok: true,
    reportId,
    reporterCount: countRow?.cnt || 1,
    linkStatus: becameBroken || row.link_status === 'broken' ? 'broken' : 'ok',
    transitionedToBroken: becameBroken
  }, 201)
}, { rank: 10, bucket: 'reports.daily', limit: 10, windowMs: DAY })

// 6. 공개 제작자 작업실 (#division/studio/:id)
export const divisionStudio = endpoint('GET', async ({ db, params, now }) => {
  const userId = String(params.id || '').trim()
  if (!ID_RE.test(userId)) return invalid()
  await sweepExpiredBrokenGames(db, now)

  const user = await db.prepare(`SELECT id, nickname, job_title, role_id, avatar_data, avatar_preset, studio_links_json, approved_at, created_at
    FROM users WHERE id = ?1 AND status = 'active'`).bind(userId).first()
  if (!user) return missing()

  const [featuredRes, gamesRes, trainingRes, statsRow] = await db.batch([
    db.prepare(`SELECT sf.slot, p.id, p.title, p.like_count, p.bookmark_count, p.created_at,
        gc.summary, gc.play_url, gc.thumb_asset_id, gc.launch_count, gc.link_status
      FROM studio_features sf
      JOIN posts p ON p.id = sf.post_id
      LEFT JOIN game_contents gc ON gc.post_id = p.id
      WHERE sf.user_id = ?1 AND p.board_id = 'showcase' AND p.status = 'published' AND gc.link_hidden_at IS NULL
      ORDER BY sf.slot ASC LIMIT 3`).bind(userId),
    db.prepare(`SELECT p.id, p.title, p.like_count, p.bookmark_count, p.comment_count, p.created_at,
        gc.summary, gc.play_url, gc.thumb_asset_id, gc.launch_count, gc.link_status
      FROM posts p LEFT JOIN game_contents gc ON gc.post_id = p.id
      WHERE p.author_id = ?1 AND p.board_id = 'showcase' AND p.status = 'published' AND gc.link_hidden_at IS NULL
      ORDER BY p.created_at DESC LIMIT 40`).bind(userId),
    db.prepare(`SELECT p.id, p.title, p.category, p.like_count, p.bookmark_count, p.created_at,
        tm.difficulty, tm.duration_min, tm.series_title
      FROM posts p LEFT JOIN training_materials tm ON tm.post_id = p.id
      WHERE p.author_id = ?1 AND p.board_id = 'training' AND p.status = 'published'
      ORDER BY p.created_at DESC LIMIT 20`).bind(userId),
    db.prepare(`SELECT
        (SELECT count(*) FROM posts p LEFT JOIN game_contents gc ON gc.post_id = p.id
          WHERE p.author_id = ?1 AND p.board_id = 'showcase' AND p.status = 'published' AND gc.link_hidden_at IS NULL) AS games,
        (SELECT count(*) FROM posts WHERE author_id = ?1 AND board_id = 'training' AND status = 'published') AS training,
        (SELECT coalesce(sum(gc.launch_count), 0) FROM posts p JOIN game_contents gc ON gc.post_id = p.id
          WHERE p.author_id = ?1 AND p.board_id = 'showcase' AND p.status = 'published') AS launches,
        (SELECT coalesce(sum(p.bookmark_count), 0) FROM posts p WHERE p.author_id = ?1 AND p.status = 'published') AS bookmarks`).bind(userId)
  ])

  let studioLinks = []
  try { studioLinks = JSON.parse(user.studio_links_json || '[]') } catch {}

  const mapGame = r => ({
    id: r.id, slot: r.slot, title: r.title, summary: r.summary || '', playUrl: r.play_url || '',
    thumbUrl: r.thumb_asset_id ? `/api/media/${r.thumb_asset_id}` : '',
    linkStatus: r.link_status || 'ok',
    likeCount: r.like_count, bookmarkCount: r.bookmark_count, commentCount: r.comment_count || 0,
    launchCount: r.launch_count || 0, createdAt: parseIsoMs(r.created_at)
  })

  return jsonResp({
    creator: {
      id: user.id, nickname: user.nickname, jobTitle: user.job_title, roleId: user.role_id,
      avatar: user.avatar_data, avatarPreset: user.avatar_preset, studioLinks,
      approvedAt: parseIsoMs(user.approved_at) || null, createdAt: parseIsoMs(user.created_at)
    },
    stats: statsRow.results[0] || { games: 0, training: 0, launches: 0, bookmarks: 0 },
    featured: featuredRes.results.map(mapGame),
    games: gamesRes.results.map(mapGame),
    training: trainingRes.results.map(r => ({
      id: r.id, title: r.title, category: r.category, difficulty: r.difficulty || '',
      durationMin: r.duration_min || 0, seriesTitle: r.series_title || '',
      likeCount: r.like_count, bookmarkCount: r.bookmark_count, createdAt: parseIsoMs(r.created_at)
    }))
  })
}, { public: true, bucket: 'studio' })

// 7. 내 자료함 (#division/me)
export const divisionMe = endpoint('GET', async ({ db, uid, url }) => {
  const tab = url.searchParams.get('tab') || 'all'
  const boardFilter = tab === 'all' ? '' : boardFor(tab)
  const statusFilter = url.searchParams.get('status') || 'all'
  const q = cleanText(url.searchParams.get('q') || '', 100)

  const [postsRes, draftsRes, featuresRes] = await db.batch([
    db.prepare(`SELECT p.id, p.board_id, p.title, p.category, p.status, p.review_status, p.version,
        p.like_count, p.comment_count, p.bookmark_count, p.created_at, p.updated_at,
        gc.summary, gc.thumb_asset_id, gc.link_status, gc.broken_at, gc.link_hidden_at, gc.launch_count,
        (SELECT review_note FROM post_revisions pr WHERE pr.post_id = p.id ORDER BY pr.version DESC LIMIT 1) AS review_note,
        (SELECT reason_code FROM post_revisions pr WHERE pr.post_id = p.id ORDER BY pr.version DESC LIMIT 1) AS reason_code
      FROM posts p
      LEFT JOIN game_contents gc ON gc.post_id = p.id
      WHERE p.author_id = ?1 AND p.status != 'deleted'
        AND (?2 = '' OR p.board_id = ?2)
        AND (?3 = 'all'
          OR (?3 = 'pending' AND p.review_status = 'pending')
          OR (?3 = 'rejected' AND p.review_status = 'rejected')
          OR p.status = ?3)
        AND (?4 = '' OR instr(lower(p.title), lower(?4)) > 0)
      ORDER BY p.updated_at DESC, p.id DESC LIMIT 100`).bind(uid, boardFilter, statusFilter, q),
    db.prepare(`SELECT draft_key AS key, post_id AS postId, base_version AS baseVersion, version, body_json, updated_at
      FROM post_drafts WHERE user_id = ?1 ORDER BY updated_at DESC LIMIT 20`).bind(uid),
    db.prepare(`SELECT slot, post_id FROM studio_features WHERE user_id = ?1 ORDER BY slot ASC`).bind(uid)
  ])

  const items = postsRes.results.map(r => ({
    id: r.id,
    boardId: r.board_id,
    tab: TABS[r.board_id] || r.board_id,
    title: r.title,
    category: r.category,
    status: r.status,
    reviewStatus: r.review_status,
    reviewNote: r.review_note || '',
    reasonCode: r.reason_code || '',
    version: r.version,
    summary: r.summary || '',
    thumbUrl: r.thumb_asset_id ? `/api/media/${r.thumb_asset_id}` : '',
    linkStatus: r.link_status || 'ok',
    brokenAt: parseIsoMs(r.broken_at) || null,
    linkHidden: Boolean(r.link_hidden_at),
    launchCount: r.launch_count || 0,
    likeCount: r.like_count,
    commentCount: r.comment_count,
    bookmarkCount: r.bookmark_count,
    createdAt: parseIsoMs(r.created_at),
    updatedAt: parseIsoMs(r.updated_at)
  }))

  return jsonResp({
    items,
    drafts: draftsRes.results.map(d => {
      let body = {}
      try { body = JSON.parse(d.body_json || '{}') } catch {}
      return {
        key: d.key, postId: d.postId, baseVersion: d.baseVersion, version: d.version,
        title: body.title || '제목 없는 초안', boardId: body.boardId || '', updatedAt: parseIsoMs(d.updated_at)
      }
    }),
    featuredIds: featuresRes.results.map(f => f.post_id),
    studioUrl: `#division/studio/${uid}`
  })
}, { rank: 5, bucket: 'division.me' })

// 8. 내 자료함 인라인 일괄 변경 (≤50건 · json_each() 바인딩 안전 · 삭제 시 10초 되돌리기 기록)
export const divisionMeBatch = endpoint('POST', async ({ db, uid, body, now, stamp }) => {
  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const rawItems = body.items
  if (!ALLOWED_BATCH_ACTIONS.has(action)) return invalid('지원하지 않는 일괄 작업입니다.')
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
    return invalid('한 번에 1건 이상 50건 이하만 일괄 처리할 수 있습니다.')
  }

  const parsed = []
  const seen = new Set()
  for (const it of rawItems) {
    const postId = typeof it?.postId === 'string' ? it.postId.trim() : ''
    const expectedVersion = it?.expectedVersion
    if (!ID_RE.test(postId) || !Number.isInteger(expectedVersion) || expectedVersion < 1) return invalid()
    if (seen.has(postId)) continue
    seen.add(postId)
    parsed.push({ postId, expectedVersion })
  }

  // json_each()로 50건을 바인딩 1개로 안전 조회 (D1 100바인딩 한도 준수)
  const existingRows = await db.prepare(`SELECT id, board_id, status, review_status, version
    FROM posts WHERE author_id = ?1 AND id IN (SELECT value FROM json_each(?2))`)
    .bind(uid, JSON.stringify(parsed.map(p => p.postId))).all()
  const byId = new Map(existingRows.results.map(r => [r.id, r]))

  const succeeded = []
  const skipped = []
  const conflicts = []
  const undoExpiresIso = isoAt(now + UNDO_WINDOW_MS)
  let touchedCatalog = false

  for (const req of parsed) {
    const row = byId.get(req.postId)
    if (!row || row.status === 'deleted') {
      skipped.push({ postId: req.postId, reason: 'not_found' })
      continue
    }
    if (row.version !== req.expectedVersion) {
      conflicts.push({ postId: req.postId, expectedVersion: req.expectedVersion, currentVersion: row.version })
      continue
    }

    if (action === 'hide') {
      if (row.status === 'hidden') {
        skipped.push({ postId: req.postId, reason: 'already_hidden' })
        continue
      }
      const r = await db.prepare(`UPDATE posts SET status = 'hidden', version = version + 1, updated_at = ?1
        WHERE id = ?2 AND author_id = ?3 AND version = ?4`).bind(stamp, row.id, uid, row.version).run()
      if (r.meta?.changes) {
        succeeded.push({ postId: row.id, status: 'hidden', version: row.version + 1 })
        if (row.board_id === 'showcase') touchedCatalog = true
      } else {
        conflicts.push({ postId: row.id, expectedVersion: req.expectedVersion })
      }
    } else if (action === 'publish') {
      if (row.status !== 'hidden') {
        skipped.push({ postId: req.postId, reason: 'not_hidden' })
        continue
      }
      if ((row.board_id === 'showcase' || row.board_id === 'training') && row.review_status !== 'approved' && row.review_status !== 'none') {
        skipped.push({ postId: req.postId, reason: 'review_required' })
        continue
      }
      const r = await db.prepare(`UPDATE posts SET status = 'published', version = version + 1, updated_at = ?1
        WHERE id = ?2 AND author_id = ?3 AND version = ?4`).bind(stamp, row.id, uid, row.version).run()
      if (r.meta?.changes) {
        succeeded.push({ postId: row.id, status: 'published', version: row.version + 1 })
        if (row.board_id === 'showcase') touchedCatalog = true
      } else {
        conflicts.push({ postId: row.id, expectedVersion: req.expectedVersion })
      }
    } else if (action === 'delete') {
      const [delRes] = await db.batch([
        db.prepare(`UPDATE posts SET status = 'deleted', version = version + 1, updated_at = ?1
          WHERE id = ?2 AND author_id = ?3 AND version = ?4 AND status != 'deleted'`)
          .bind(stamp, row.id, uid, row.version),
        db.prepare(`INSERT INTO soft_delete_undo(post_id, user_id, prev_status, prev_version, expires_at)
          SELECT ?1, ?2, ?3, ?4, ?5
          WHERE EXISTS (SELECT 1 FROM posts WHERE id = ?1 AND author_id = ?2 AND status = 'deleted' AND version = ?6)
          ON CONFLICT(post_id) DO UPDATE SET prev_status = excluded.prev_status, prev_version = excluded.prev_version, expires_at = excluded.expires_at`)
          .bind(row.id, uid, row.status, row.version, undoExpiresIso, row.version + 1)
      ])
      if (delRes.meta?.changes) {
        succeeded.push({ postId: row.id, status: 'deleted', version: row.version + 1 })
        if (row.board_id === 'showcase') touchedCatalog = true
      } else {
        conflicts.push({ postId: row.id, expectedVersion: req.expectedVersion })
      }
    }
  }

  if (touchedCatalog) await bumpCatalogRevision(db, now)

  return jsonResp({
    ok: true,
    action,
    succeeded,
    skipped,
    conflicts,
    undoExpiresAt: action === 'delete' && succeeded.length ? now + UNDO_WINDOW_MS : null
  })
}, { rank: 10, bucket: 'division.me.batch', limit: 5, windowMs: 60_000, bytes: 32 * 1024 })

// 9. 내 자료함 10초 삭제 되돌리기 (만료 시 409 undo_expired)
export const divisionMeUndo = endpoint('POST', async ({ db, uid, body, now, stamp }) => {
  const postIds = body.postIds
  if (!Array.isArray(postIds) || postIds.length === 0 || postIds.length > 50 || !postIds.every(id => typeof id === 'string' && ID_RE.test(id))) {
    return invalid('되돌릴 항목 목록을 확인해 주십시오.')
  }
  const uniqueIds = [...new Set(postIds)]
  const rows = await db.prepare(`SELECT post_id, prev_status, prev_version, expires_at
    FROM soft_delete_undo WHERE user_id = ?1 AND post_id IN (SELECT value FROM json_each(?2))`)
    .bind(uid, JSON.stringify(uniqueIds)).all()

  if (!rows.results.length) return fail(409, 'undo_expired', '삭제 되돌리기 가능 시간(10초)이 지났습니다.')

  const restored = []
  const expired = []
  for (const u of rows.results) {
    if (parseIsoMs(u.expires_at) < now) {
      expired.push(u.post_id)
      continue
    }
    const [upd] = await db.batch([
      db.prepare(`UPDATE posts SET status = ?1, version = version + 1, updated_at = ?2
        WHERE id = ?3 AND author_id = ?4 AND status = 'deleted'
          AND EXISTS (SELECT 1 FROM soft_delete_undo WHERE post_id = ?3 AND user_id = ?4 AND expires_at >= ?5)`)
        .bind(u.prev_status, stamp, u.post_id, uid, stamp),
      db.prepare(`DELETE FROM soft_delete_undo WHERE post_id = ?1 AND user_id = ?2`).bind(u.post_id, uid)
    ])
    if (upd.meta?.changes) restored.push(u.post_id)
    else expired.push(u.post_id)
  }

  if (!restored.length) return fail(409, 'undo_expired', '삭제 되돌리기 가능 시간(10초)이 지났습니다.')
  await bumpCatalogRevision(db, now)
  return jsonResp({ ok: true, restored, expired })
}, { rank: 10, bucket: 'division.me.undo', limit: 15 })

// 10. 공개 작업실 대표작 3슬롯 저장
export const divisionMeFeatures = endpoint('PUT', async ({ db, uid, body, stamp }) => {
  const postIds = body.postIds
  if (!Array.isArray(postIds) || postIds.length > 3 || !postIds.every(id => typeof id === 'string' && ID_RE.test(id))) {
    return invalid('대표작은 공개된 게임 최대 3개까지 선택할 수 있습니다.')
  }
  const unique = [...new Set(postIds)]
  if (unique.length !== postIds.length) return invalid('같은 게임을 중복으로 선택할 수 없습니다.')

  if (unique.length) {
    const validRows = await db.prepare(`SELECT p.id FROM posts p LEFT JOIN game_contents gc ON gc.post_id = p.id
      WHERE p.author_id = ?1 AND p.board_id = 'showcase' AND p.status = 'published' AND gc.link_hidden_at IS NULL
        AND p.id IN (SELECT value FROM json_each(?2))`)
      .bind(uid, JSON.stringify(unique)).all()
    if (validRows.results.length !== unique.length) {
      return fail(422, 'invalid_feature', '본인이 공개 배포한 정상 상태의 게임만 대표작으로 지정할 수 있습니다.')
    }
  }

  const stmts = [db.prepare(`DELETE FROM studio_features WHERE user_id = ?1`).bind(uid)]
  unique.forEach((pid, idx) => {
    stmts.push(db.prepare(`INSERT INTO studio_features(user_id, slot, post_id, updated_at) VALUES (?1, ?2, ?3, ?4)`)
      .bind(uid, idx + 1, pid, stamp))
  })
  await db.batch(stmts)
  return jsonResp({ ok: true, featuredIds: unique })
}, { rank: 10, bucket: 'division.me.features', limit: 20 })
