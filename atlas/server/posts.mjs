// Play-X Studio 게시판·글쓰기·댓글·반응·신고 API 서버
// 단일 정본 D1: env.APP_DB (play-x-community / play-x-community-preview)
import {
  authenticateRequest,
  fail,
  hasPermission,
  isoAt,
  jsonResp,
  parseIsoMs,
  readJsonBody,
  endpoint,
  requireSameOrigin
} from './auth.mjs'
import { CATEGORIES, FACETS, boardFor } from './division-boards.mjs'
import { notify } from './division.mjs'
import {
  bumpCatalogRevision,
  canonicalizeGameUrl,
  getTrainingExtras,
  listIdeaLinkedGames,
  queryGamesCatalog
} from './division-content.mjs'
import { validatePm1 } from './pm-ast.mjs'
import { verifyTurnstile } from './turnstile.mjs'

const MAX_POST_BODY = 256 * 1024
const MAX_COMMENT_BODY = 12 * 1024
const MAX_SMALL_BODY = 8 * 1024
const MAX_TITLE_LEN = 120
const MAX_CONTENT_LEN = 20_000
const MAX_COMMENT_LEN = 2_000
const MAX_TAGS = 5
const MAX_TAG_LEN = 24
const MAX_ATTACHMENTS_PER_POST = 12
const ALLOWED_LICENSES = new Set(['cc-by-nc-4.0', 'cc-by-4.0', 'cc-by-nc-sa-4.0', 'view-only'])
const ALLOWED_DIFFICULTIES = new Set(['basic', 'mid', 'advanced'])
const ALLOWED_REPORT_REASONS = new Set(['spam', 'abuse', 'privacy', 'copyright', 'other'])
const ALLOWED_PRESETS = new Set(['user', 'sparkles', 'compass', 'book-open', 'box', 'layers'])
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function getAppDb(env) {
  const db = env?.APP_DB
  return db?.prepare && db?.batch ? db : null
}

function escapeLike(raw) {
  return raw.replace(/[\\%_]/g, ch => '\\' + ch)
}

function cleanSingleLine(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function cleanMultiline(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\r\n/g, '\n').trim().slice(0, maxLen)
}

function parseTags(raw) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > MAX_TAGS) return null
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string') return null
    const tag = cleanSingleLine(item, MAX_TAG_LEN)
    if (!tag) continue
    const key = tag.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(tag)
    }
  }
  return out
}

function parseAttachmentIds(raw) {
  if (raw === undefined || raw === null) return null
  if (!Array.isArray(raw) || raw.length > MAX_ATTACHMENTS_PER_POST) return false
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string' || !ID_RE.test(item)) return false
    if (!seen.has(item)) {
      seen.add(item)
      out.push(item)
    }
  }
  return out
}

function parseJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function formatAuthor(row) {
  return {
    id: row.author_id,
    nickname: row.author_nickname || '알 수 없음',
    name: row.author_display_name || row.author_nickname || '알 수 없음',
    roleId: row.author_role_id || 'member',
    avatar: row.author_avatar_data || '',
    avatarPreset: ALLOWED_PRESETS.has(row.author_avatar_preset) ? row.author_avatar_preset : 'user'
  }
}

function formatAttachment(row) {
  return {
    id: row.id,
    url: `/api/media/${row.id}`,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    kind: row.kind,
    createdAt: parseIsoMs(row.created_at)
  }
}

function formatPostSummary(row) {
  return {
    id: row.id,
    boardId: row.board_id,
    boardName: row.board_name || row.board_id,
    version: row.version,
    category: row.category,
    isLegacy: Boolean(row.is_legacy),
    pinLevel: row.pin_level,
    announceRev: row.announce_rev,
    reviewStatus: row.review_status,
    acceptedCommentId: row.accepted_comment_id,
    bookmarkCount: row.bookmark_count,
    contentEditedAt: parseIsoMs(row.content_edited_at) || null,
    title: row.title,
    tags: parseJsonArray(row.tags_json),
    status: row.status,
    isPinned: Boolean(row.is_pinned),
    isUnread: Boolean(row.unread),
    isLocked: Boolean(row.is_locked),
    viewCount: row.view_count ?? 0,
    likeCount: row.like_count ?? 0,
    commentCount: row.comment_count ?? 0,
    attachmentCount: row.attachment_count ?? 0,
    author: formatAuthor(row),
    createdAt: parseIsoMs(row.created_at),
    updatedAt: parseIsoMs(row.updated_at)
  }
}

function formatPostDetail(row, attachments = [], viewer = null, extras = {}) {
  let contentJson = null
  if (row.content_json) {
    try { contentJson = JSON.parse(row.content_json) } catch {}
  }
  return {
    ...formatPostSummary(row),
    content: row.content,
    contentFormat: row.content_format,
    contentJson,
    sourcePostId: row.source_post_id ?? null,
    attachments: attachments.map(formatAttachment),
    viewer,
    ...extras
  }
}

function formatComment(row, viewerIsMod = false) {
  let content = row.content
  if (row.status === 'deleted') content = '삭제된 댓글입니다.'
  else if (row.status === 'hidden' && !viewerIsMod) content = '숨김 처리된 댓글입니다.'
  return {
    id: row.id,
    postId: row.post_id,
    parentId: row.parent_id ?? null,
    viewer: { liked: Boolean(row.liked) },
    contentEditedAt: parseIsoMs(row.content_edited_at) || null,
    content,
    status: row.status,
    likeCount: row.like_count ?? 0,
    author: row.status === 'deleted' ? null : formatAuthor(row),
    createdAt: parseIsoMs(row.created_at),
    updatedAt: parseIsoMs(row.updated_at)
  }
}

function canReadPost(postRow, auth) {
  if (!postRow || postRow.status === 'deleted') return false
  const viewerRank = auth?.row?.role_rank ?? 0
  const isAuthor = Boolean(auth && auth.row.user_id === postRow.author_id)
  const isMod = hasPermission(auth, 'post:moderate')
  if (postRow.status === 'draft') return isAuthor
  if (postRow.status === 'hidden') {
    return isAuthor || isMod
  }
  return viewerRank >= (postRow.board_read_min_rank ?? 0) || isAuthor || isMod
}

async function loadPostRow(db, postId) {
  return db.prepare(`
    SELECT p.*,
           b.name AS board_name, b.comment_min_rank, b.requires_review, b.read_min_rank AS board_read_min_rank, b.write_min_rank AS board_write_min_rank,
           u.nickname AS author_nickname, u.display_name AS author_display_name,
           u.role_id AS author_role_id, u.avatar_data AS author_avatar_data, u.avatar_preset AS author_avatar_preset,
           (SELECT count(*) FROM post_attachments a WHERE a.post_id = p.id AND a.status = 'attached') AS attachment_count
    FROM posts p
    JOIN boards b ON b.id = p.board_id
    JOIN users u ON u.id = p.author_id
    WHERE p.id = ?1 AND b.is_active=1
  `).bind(postId).first()
}

export async function postsBoards(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  if (request.method !== 'GET') return fail(405, 'method', 'GET 요청만 허용합니다.')
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, true)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  const db = getAppDb(env)
  if (!db) return fail(503, 'off', '게시판 데이터베이스가 연결되어 있지 않습니다.')

  try {
    const auth = await authenticateRequest(request, env, url, now)
    if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
    const viewerRank = auth?.row?.role_rank ?? 0
    const canCreatePost = hasPermission(auth, 'post:create')
    const rows = await db.prepare(`
      SELECT b.id, b.name, b.description, b.read_min_rank, b.write_min_rank, b.sort_order,
             (SELECT count(*) FROM posts p WHERE p.board_id = b.id AND p.status = 'published') AS post_count
      FROM boards b
      WHERE b.is_active = 1 AND b.read_min_rank <= ?1
      ORDER BY b.sort_order ASC, b.id ASC
    `).bind(viewerRank).all()

    return jsonResp({
      boards: (rows.results || []).map(b => ({
        id: b.id,
        name: b.name,
        description: b.description,
        readMinRank: b.read_min_rank,
        writeMinRank: b.write_min_rank,
        postCount: b.post_count ?? 0,
        canWrite: Boolean(canCreatePost && viewerRank >= b.write_min_rank)
      }))
    })
  } catch {
    return fail(500, 'server', '게시판 목록을 불러오지 못했습니다.')
  }
}

export async function postsCollection(context, opts = {}) {
  const { request } = context
  if (request.method === 'GET') return listPosts(context, opts)
  if (request.method === 'POST') return createPost(context, opts)
  return fail(405, 'method', 'GET 또는 POST 요청만 허용합니다.')
}

async function listPosts(context, opts = {}) {
  const { request, env } = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, true)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  const db = getAppDb(env)
  if (!db) return fail(503, 'off', '게시판 데이터베이스가 연결되어 있지 않습니다.')

  const boardId = boardFor((url.searchParams.get('board') || '').trim())
  const authorParam = (url.searchParams.get('author') || '').trim()
  const mine = url.searchParams.get('mine') === '1'
  const rawStatus = (url.searchParams.get('status') || 'published').trim()
  const query = cleanSingleLine(url.searchParams.get('q') || '', 60)
  const page = Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1))
  const limit = Math.max(1, Math.min(50, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20))
  const offset = (page - 1) * limit

  if (boardId && !ID_RE.test(boardId)) return fail(400, 'invalid_board', '게시판 식별자를 확인해 주십시오.')
  if (authorParam && !ID_RE.test(authorParam)) return fail(400, 'invalid_author', '작성자 식별자를 확인해 주십시오.')
  if (!['published', 'draft', 'hidden'].includes(rawStatus)) {
    return fail(400, 'invalid_status', '허용되지 않은 게시글 상태입니다.')
  }

  try {
    const auth = await authenticateRequest(request, env, url, now)
    if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
    const viewerRank = auth?.row?.role_rank ?? 0
    const isMod = hasPermission(auth, 'post:moderate')

    if (rawStatus === 'hidden' && !isMod) return fail(403, 'forbidden', '숨김 게시글 조회 권한이 없습니다.')
    if (rawStatus === 'draft' && !auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
    if (mine && !auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')

    // 게임 배포(showcase) 카탈로그 파셋·안심·30일 실행순 질의는 단일 CTE 교차 건수 엔진으로 처리합니다.
    const useGamesEngine = boardId === 'showcase' && rawStatus === 'published' && !mine && !authorParam && (
      url.searchParams.get('facets') === '1' ||
      ['launches', 'plays', 'rec', 'updated'].includes(url.searchParams.get('sort')) ||
      ['sl', 'gr', 'ge', 'sb', 'us', 'en', 'noLogin', 'noPii', 'noAds', 'legacy'].some(k => url.searchParams.has(k))
    )
    if (useGamesEngine) {
      const cat = await queryGamesCatalog(db, { url, uid: auth?.row?.user_id ?? null, now })
      return jsonResp({
        ...cat,
        page,
        limit,
        hasMore: cat.nextOffset !== null
      })
    }

    const where = ['b.is_active = 1', 'b.read_min_rank <= ?1', 'p.status = ?2']
    const params = [viewerRank, rawStatus]

    if (boardId) {
      params.push(boardId)
      where.push(`p.board_id = ?${params.length}`)
    }
    if (mine || rawStatus === 'draft') {
      params.push(auth.row.user_id)
      where.push(`p.author_id = ?${params.length}`)
    }
    if (authorParam) {
      params.push(authorParam)
      where.push(`p.author_id = ?${params.length}`)
    }
    if (query) {
      params.push(`%${escapeLike(query)}%`)
      const idx = params.length
      const pattern = `LIKE ?${idx} ESCAPE '\\'`
      const scopes = {
        title: `p.title ${pattern}`,
        text: `(p.title ${pattern} OR p.content ${pattern})`,
        nickname: `EXISTS(SELECT 1 FROM users WHERE id=p.author_id AND nickname ${pattern})`,
        file: `EXISTS(SELECT 1 FROM post_attachments WHERE post_id=p.id AND status='attached' AND original_name ${pattern})`
      }
      const scope = url.searchParams.get('scope') || 'text'
      if (scope !== 'all' && !Object.hasOwn(scopes, scope)) return invalid()
      where.push(scope === 'all' ? `(${Object.values(scopes).join(' OR ')})` : scopes[scope])
    }

    const categories = url.searchParams.get('category')?.split(',').filter(Boolean)
    if (categories?.length) {
      params.push(JSON.stringify(categories))
      where.push(`p.category IN (SELECT value FROM json_each(?${params.length}))`)
    }
    if (boardId === 'training') {
      const diff = (url.searchParams.get('difficulty') || '').trim()
      if (diff && ALLOWED_DIFFICULTIES.has(diff)) {
        params.push(diff)
        where.push(`EXISTS(SELECT 1 FROM training_materials tm WHERE tm.post_id=p.id AND tm.difficulty=?${params.length})`)
      }
      if (url.searchParams.get('seriesOnly') === '1') {
        where.push(`EXISTS(SELECT 1 FROM training_materials tm WHERE tm.post_id=p.id AND tm.series_key!='')`)
      }
    }
    if (url.searchParams.get('unresolved') === '1' || url.searchParams.get('unsolvedOnly') === '1') where.push("p.category='question' AND p.accepted_comment_id IS NULL")
    const order = url.searchParams.get('sort')
    const sort = order === 'comments' ? 'p.comment_count DESC,' : order === 'likes' ? 'p.like_count DESC,' : ''
    const whereSql = where.join(' AND ')
    const countRow = await db.prepare(`
      SELECT count(*) AS total
      FROM posts p
      JOIN boards b ON b.id = p.board_id
      WHERE ${whereSql}
    `).bind(...params).first()
    const total = countRow?.total ?? 0

    const listParams = [...params, auth?.row.user_id ?? null, limit, offset]
    const viewer = `?${params.length + 1}`
    const rows = await db.prepare(`
      SELECT p.id, p.board_id, p.author_id, p.title, p.tags_json, p.status,
             p.is_pinned, p.is_locked, p.view_count, p.like_count, p.comment_count,
             p.created_at, p.updated_at, p.category,p.version,p.pin_level,p.announce_rev,p.review_status,
             p.bookmark_count,p.accepted_comment_id,p.is_legacy,p.content_edited_at,
             (${viewer} IS NOT NULL AND p.board_id='notice' AND NOT EXISTS(SELECT 1 FROM notice_reads nr
                 WHERE nr.user_id=${viewer} AND nr.post_id=p.id AND nr.announce_rev>=p.announce_rev)) AS unread,
             b.name AS board_name,
             u.nickname AS author_nickname, u.display_name AS author_display_name,
             u.role_id AS author_role_id, u.avatar_data AS author_avatar_data, u.avatar_preset AS author_avatar_preset,
             (SELECT count(*) FROM post_attachments a WHERE a.post_id = p.id AND a.status = 'attached') AS attachment_count
      FROM posts p
      JOIN boards b ON b.id = p.board_id
      JOIN users u ON u.id = p.author_id
      WHERE ${whereSql}
      ORDER BY p.pin_level DESC, ${sort} p.created_at DESC, p.id DESC
      LIMIT ?${listParams.length - 1} OFFSET ?${listParams.length}
    `).bind(...listParams).all()

    const mappedItems = (rows.results || []).map(formatPostSummary)
    if (boardId === 'ideas' && mappedItems.length) {
      await Promise.all(mappedItems.map(async item => {
        item.linkedGames = await listIdeaLinkedGames(db, item.id, auth?.row?.user_id ?? null, viewerRank)
      }))
    } else if (boardId === 'training' && mappedItems.length) {
      const pids = JSON.stringify(mappedItems.map(i => i.id))
      const [tmRes, progRes] = await db.batch([
        db.prepare(`SELECT post_id, difficulty, duration_min, target_audience, series_key, series_title, sort_index, external_url
          FROM training_materials WHERE post_id IN (SELECT value FROM json_each(?1))`).bind(pids),
        db.prepare(`SELECT post_id FROM training_progress WHERE user_id=?1 AND post_id IN (SELECT value FROM json_each(?2))`)
          .bind(auth?.row?.user_id ?? null, pids)
      ])
      const tmMap = new Map(tmRes.results.map(r => [r.post_id, r]))
      const doneSet = new Set(progRes.results.map(r => r.post_id))
      for (const item of mappedItems) {
        const tm = tmMap.get(item.id)
        if (tm) {
          item.training = {
            difficulty: tm.difficulty, durationMin: tm.duration_min, targetAudience: tm.target_audience,
            seriesKey: tm.series_key, seriesTitle: tm.series_title, sortIndex: tm.sort_index, externalUrl: tm.external_url
          }
        }
        item.viewer = { ...(item.viewer || {}), completed: doneSet.has(item.id) }
      }
    }

    return jsonResp({
      items: mappedItems,
      page,
      limit,
      total,
      hasMore: offset + (rows.results?.length ?? 0) < total
    })
  } catch {
    return fail(500, 'server', '게시글 목록을 불러오지 못했습니다.')
  }
}

export async function postItem(context, opts = {}) {
  const { request } = context
  if (request.method === 'GET') return getPost(context, opts)
  if (request.method === 'PATCH') return updatePost(context, opts)
  if (request.method === 'DELETE') return deletePost(context, opts)
  return fail(405, 'method', 'GET, PATCH, DELETE 요청만 허용합니다.')
}

async function getPost(context, opts = {}) {
  const { request, env, params } = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, true)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  const db = getAppDb(env)
  if (!db) return fail(503, 'off', '게시판 데이터베이스가 연결되어 있지 않습니다.')

  const postId = String(params?.id || '').trim()
  if (!ID_RE.test(postId)) return fail(400, 'invalid_id', '게시글 식별자를 확인해 주십시오.')

  try {
    const [auth, post] = await Promise.all([
      authenticateRequest(request, env, url, now),
      loadPostRow(db, postId)
    ])
    if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
    if (!canReadPost(post, auth)) return fail(404, 'not_found', '게시글을 찾을 수 없습니다.')

    if (post.source_post_id && !canReadPost(await loadPostRow(db, post.source_post_id), auth)) post.source_post_id = null
    let viewCount = post.view_count ?? 0
    if (post.status === 'published' && url.searchParams.get('countView') !== '0') {
      await db.prepare('UPDATE posts SET view_count = view_count + 1 WHERE id = ?1').bind(postId).run()
      viewCount += 1
    }

    const atts = await db.prepare(
      `SELECT id, original_name, mime_type, size_bytes, kind, created_at FROM post_attachments WHERE post_id = ?1 AND status = 'attached' ORDER BY created_at ASC`
    ).bind(postId).all()

    let liked = false
    let bookmarked = false
    if (auth) {
      const reacts = await db.prepare(
        'SELECT kind FROM post_reactions WHERE post_id = ?1 AND user_id = ?2'
      ).bind(postId, auth.row.user_id).all()
      for (const r of reacts.results || []) {
        if (r.kind === 'like') liked = true
        if (r.kind === 'bookmark') bookmarked = true
      }
    }

    const isAuthor = Boolean(auth && auth.row.user_id === post.author_id)
    const isMod = hasPermission(auth, 'post:moderate')
    const extras = {}
    let completed = false

    if (post.board_id === 'ideas') {
      extras.linkedGames = await listIdeaLinkedGames(db, postId, auth?.row?.user_id ?? null, auth?.row?.role_rank ?? 0)
    } else if (post.board_id === 'training') {
      const tmExtras = await getTrainingExtras(db, postId, auth?.row?.user_id ?? null)
      if (tmExtras) {
        extras.training = tmExtras.training
        extras.series = tmExtras.series
        completed = tmExtras.completed
      }
    } else if (post.board_id === 'showcase') {
      const [gc, fRows, sRows] = await db.batch([
        db.prepare(`SELECT * FROM game_contents WHERE post_id = ?1`).bind(postId),
        db.prepare(`SELECT axis, value FROM game_facets WHERE post_id = ?1`).bind(postId),
        db.prepare(`SELECT slot, asset_id, caption FROM game_screenshots WHERE post_id = ?1
          AND revision_version = (SELECT coalesce(max(revision_version), 1) FROM game_screenshots WHERE post_id = ?1)
          ORDER BY slot ASC`).bind(postId)
      ])
      const g = gc.results[0]
      const facets = { sl: [], gr: [], ge: [], sb: [], us: [], en: [] }
      for (const r of fRows.results) facets[r.axis]?.push(r.value)
      if (g) {
        let selfCheck = []
        try { selfCheck = JSON.parse(g.self_check_json || '[]') } catch {}
        extras.game = {
          summary: g.summary,
          summary30: g.summary,
          playUrl: g.play_url,
          externalUrl: g.play_url,
          license: g.license,
          thumbAssetId: g.thumb_asset_id,
          thumbAttId: g.thumb_asset_id,
          thumbUrl: g.thumb_asset_id ? `/api/media/${g.thumb_asset_id}` : '',
          safety: { noLogin: !g.student_login_required, noPii: !g.collects_personal_data, noAds: !g.has_ads },
          selfCheck,
          linkRev: g.link_rev,
          linkStatus: g.link_status,
          brokenAt: parseIsoMs(g.broken_at) || null,
          linkHidden: Boolean(g.link_hidden_at),
          launchCount: g.launch_count || 0,
          levels: facets.sl,
          grades: facets.gr,
          genre: facets.ge[0] || '',
          subjects: facets.sb,
          useCases: facets.us,
          envs: facets.en,
          facets,
          screenshots: sRows.results.map(s => ({ slot: s.slot, assetId: s.asset_id, id: s.asset_id, url: `/api/media/${s.asset_id}`, caption: s.caption }))
        }
      }
    }

    return jsonResp({
      post: formatPostDetail({ ...post, view_count: viewCount }, atts.results || [], {
        liked,
        bookmarked,
        completed,
        canEdit: Boolean((isAuthor && hasPermission(auth, 'post:edit_own')) || isMod),
        canDelete: Boolean((isAuthor && hasPermission(auth, 'post:delete_own')) || isMod),
        canModerate: isMod,
        canPin: hasPermission(auth, 'post:pin')
      }, extras)
    })
  } catch {
    return fail(500, 'server', '게시글을 불러오지 못했습니다.')
  }
}

export async function postComments(context, opts = {}) {
  const { request } = context
  if (request.method === 'GET') return listComments(context, opts)
  if (request.method === 'POST') return createComment(context, opts)
  return fail(405, 'method', 'GET 또는 POST 요청만 허용합니다.')
}

async function listComments(context, opts = {}) {
  const { request, env, params } = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  if (!requireSameOrigin(request, url, true)) return fail(403, 'origin', '허용되지 않은 요청 출처입니다.')
  const db = getAppDb(env)
  if (!db) return fail(503, 'off', '게시판 데이터베이스가 연결되어 있지 않습니다.')

  const postId = String(params?.id || '').trim()
  if (!ID_RE.test(postId)) return fail(400, 'invalid_id', '게시글 식별자를 확인해 주십시오.')

  const page = Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1))
  const around = url.searchParams.get('around')
  const limit = around !== null ? 20 : Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit') || '50', 10) || 50))
  const offset = (page - 1) * limit

  try {
    const [auth, post] = await Promise.all([
      authenticateRequest(request, env, url, now),
      loadPostRow(db, postId)
    ])
    if (!auth) return fail(401, 'unauthorized', '로그인이 필요합니다.')
    if (!canReadPost(post, auth)) return fail(404, 'not_found', '게시글을 찾을 수 없습니다.')

    const isMod = hasPermission(auth, 'comment:moderate')
    const viewerId = auth?.row.user_id ?? null
    const countRow = await db.prepare('SELECT count(*) AS total FROM comments WHERE post_id = ?1').bind(postId).first()
    const total = countRow?.total ?? 0
    if (around !== null) {
      const anchor = await db.prepare('SELECT id,parent_id FROM comments WHERE id=? AND post_id=?').bind(around, postId).first()
      if (!anchor) return notFound()
      // 대상과 부모를 항상 포함하고 스레드의 답글과 시간상 가까운 댓글로 나머지를 채웁니다.
      const near = await db.prepare(`WITH ordered AS (
        SELECT c.*,row_number() OVER (ORDER BY c.created_at,c.rowid) AS idx FROM comments c WHERE post_id=?1
      ), nearest AS (
        SELECT * FROM ordered ORDER BY (id IN (?2,?3)) DESC, (parent_id IS ?3) DESC,
          abs(idx-(SELECT idx FROM ordered WHERE id=?2)), idx LIMIT 20
      )
      SELECT c.*,EXISTS(SELECT 1 FROM comment_reactions WHERE user_id=?4 AND comment_id=c.id) AS liked,
        u.nickname AS author_nickname,u.display_name AS author_display_name,
        u.role_id AS author_role_id,u.avatar_data AS author_avatar_data,u.avatar_preset AS author_avatar_preset
      FROM nearest c JOIN users u ON c.author_id=u.id ORDER BY c.idx`)
        .bind(postId, around, anchor.parent_id ?? around, viewerId).all()
      return jsonResp({ items: near.results.map(r => formatComment(r, isMod)), around, limit, total, hasMore: total > limit })
    }
    const rows = await db.prepare(`
      SELECT c.*,EXISTS(SELECT 1 FROM comment_reactions WHERE user_id=?4 AND comment_id=c.id) AS liked,
             u.nickname AS author_nickname, u.display_name AS author_display_name,
             u.role_id AS author_role_id, u.avatar_data AS author_avatar_data, u.avatar_preset AS author_avatar_preset
      FROM comments c
      JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ?1
      ORDER BY c.created_at ASC,c.rowid
      LIMIT ?2 OFFSET ?3
    `).bind(postId, limit, offset, viewerId).all()

    return jsonResp({
      items: (rows.results || []).map(r => formatComment(r, isMod)),
      page,
      limit,
      total,
      hasMore: offset + (rows.results?.length ?? 0) < total
    })
  } catch {
    return fail(500, 'server', '댓글을 불러오지 못했습니다.')
  }
}

const notFound = () => fail(404, 'not_found', '요청하신 항목을 찾을 수 없습니다.')
const forbidden = () => fail(403, 'forbidden', '권한이 없습니다.')
const conflict = () => fail(409, 'version_conflict', '다른 변경이 있습니다. 새로 불러와 주십시오.')
const invalid = () => fail(400, 'invalid', '입력 내용을 확인해 주십시오.')

// D1 batch 안에서만 존재하는 고유 표식입니다. 첫 조건이 실패하면 고정 해제와 첨부 변경도 모두 건너뜁니다.
async function conditionalBatch(db, condition, args, statements) {
  const id = 'decision:' + crypto.randomUUID()
  const guard = `EXISTS(SELECT 1 FROM system_flags WHERE key='${id}')`
  const [claim] = await db.batch([
    db
      .prepare(`INSERT INTO system_flags(key,value,updated_at) SELECT '${id}','1',datetime('now') WHERE ${condition}`)
      .bind(...args),
    ...statements(guard),
    db.prepare('DELETE FROM system_flags WHERE key=?').bind(id)
  ])
  return claim.meta.changes === 1
}

function audit(ctx, action, targetType, id, before, after, guard) {
  return ctx.db
    .prepare(
      `INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,before_json,after_json,created_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`
    )
    .bind(
      crypto.randomUUID(),
      ctx.uid,
      action,
      targetType,
      id,
      cleanSingleLine(ctx.body.reason, 300),
      JSON.stringify(before),
      JSON.stringify(after),
      ctx.stamp
    )
}

const createPost = endpoint('POST', (ctx) => writePost(ctx, null), {
  bytes: MAX_POST_BODY,
  permission: 'post:create',
  bucket: 'post.create',
  limit: 10,
  windowMs: 3600000
})
const updatePost = endpoint('PATCH', (ctx) => writePost(ctx, ctx.params.id), {
  bytes: MAX_POST_BODY,
  permission: 'post:edit_own',
  bucket: 'post.edit'
})
export const postSubmit = endpoint(
  'POST',
  (ctx) => writePost({ ...ctx, body: { ...ctx.body, status: 'published' } }, ctx.params.id),
  { bytes: MAX_POST_BODY, permission: 'post:edit_own', bucket: 'post.submit', limit: 10, windowMs: 3600000 }
)

async function writePost(ctx, postId) {
  const { db, auth, uid, body, request, env, opts, stamp, now, rank } = ctx
  const creating = postId === null
  const id = creating ? crypto.randomUUID() : postId
  if (!ID_RE.test(id ?? '')) return invalid()
  const old = creating ? null : await loadPostRow(db, id)
  if (!creating && !canReadPost(old, auth)) return notFound()
  const author = creating || old.author_id === uid
  const mod = hasPermission(auth, 'post:moderate')
  const changeBody = ['content', 'contentJson', 'contentFormat', 'title', 'tags', 'category', 'attachmentIds', 'sourcePostId', 'training', 'game'].some((k) => k in body)
  if (!author && (!mod || changeBody)) return forbidden()
  if (!creating && body.expectedVersion !== old.version) return conflict()
  if (creating) {
    const ts = await verifyTurnstile(
      env,
      request,
      body.turnstileToken ?? body['cf-turnstile-response'],
      'post_create',
      { fetchImpl: opts.fetch }
    )
    if (!ts.ok) return fail(ts.status, ts.code, ts.message)
  }
  const boardId = old?.board_id ?? boardFor(body.boardId)
  if (typeof boardId !== 'string' || !ID_RE.test(boardId)) return invalid()
  const board = await db.prepare('SELECT * FROM boards WHERE id=? AND is_active=1').bind(boardId).first()
  if (!board) return notFound()
  if (rank < board.write_min_rank) return forbidden()
  const notice = boardId === 'notice'
  const broadcast = body.broadcast === true || body.announce === true
  const pin = body.pinLevel ?? ('isPinned' in body ? Number(body.isPinned) : (old?.pin_level ?? 0))
  const locked = 'isLocked' in body ? Number(body.isLocked) : (old?.is_locked ?? 0)
  let status = body.status ?? old?.status ?? 'published'
  const moderation =
    'isLocked' in body ||
    'pinLevel' in body ||
    'isPinned' in body ||
    broadcast ||
    status === 'hidden' ||
    old?.status === 'hidden' ||
    !author
  if (moderation && !mod) return forbidden()
  if ((pin || broadcast) && !hasPermission(auth, 'post:pin')) return forbidden()
  if (
    ![0, 1, 2].includes(pin) ||
    (!notice && (pin === 2 || broadcast)) ||
    ('isPinned' in body && typeof body.isPinned !== 'boolean') ||
    ('isLocked' in body && typeof body.isLocked !== 'boolean') ||
    !['draft', 'published', 'hidden'].includes(status) ||
    (broadcast && status !== 'published') ||
    (!author && status === 'draft')
  )
    return invalid()
  if (old?.review_status === 'pending') return conflict()
  let contentFormat = body.contentFormat ?? old?.content_format ?? 'plain'
  let contentJsonStr = old?.content_json ?? null
  let pm1AttIds = []
  if (!['plain', 'pm1'].includes(contentFormat)) return invalid()
  if (contentFormat === 'pm1' || body.contentJson != null) {
    if (body.contentJson == null && old?.content_json) {
      contentJsonStr = old.content_json
    } else {
      const checked = validatePm1(body.contentJson)
      if (!checked.ok) return fail(422, checked.code, checked.message)
      contentFormat = 'pm1'
      contentJsonStr = JSON.stringify(checked.doc)
      pm1AttIds = checked.attachmentIds
      if (!('content' in body) || !String(body.content || '').trim()) {
        body.content = checked.plainText || (pm1AttIds.length ? '[이미지 첨부]' : '')
      }
    }
  }

  // 연수 자료 메타데이터 검증
  let trainingMeta = null
  if (boardId === 'training' && body.training && typeof body.training === 'object') {
    const t = body.training
    const difficulty = ALLOWED_DIFFICULTIES.has(t.difficulty) ? t.difficulty : 'basic'
    const durationMin = Math.max(0, Math.min(600, Math.trunc(Number(t.durationMin) || 0)))
    const targetAudience = cleanSingleLine(t.targetAudience || t.host || (Array.isArray(t.targetLevels) ? t.targetLevels.join(',') : ''), 80)
    const seriesKey = cleanSingleLine(t.seriesKey || '', 64).replace(/[^a-zA-Z0-9_-]/g, '')
    const seriesTitle = cleanSingleLine(t.seriesTitle || t.seriesKey || '', 80)
    const sortIndex = Number.isInteger(t.sortIndex) ? t.sortIndex : Math.trunc(Number(t.sortIndex) || 0)
    let externalUrl = ''
    const rawExtUrl = t.externalUrl || (Array.isArray(t.links) ? t.links[0] : '')
    if (rawExtUrl) {
      const cu = await canonicalizeGameUrl(rawExtUrl)
      if (!cu) return fail(422, 'invalid_external_url', '외부 링크는 올바른 https:// 주소여야 합니다.')
      externalUrl = cu.canonicalUrl
    }
    trainingMeta = { difficulty, durationMin, targetAudience, seriesKey, seriesTitle, sortIndex, externalUrl }
  }

  // 게임 콘텐츠 배포 메타데이터 검증 (중복 URL · 6축 파셋 · 5항목 자가 점검 · 썸네일/스크린샷 소유권)
  let gameMeta = null
  const gameExtraAttIds = []
  if (boardId === 'showcase' && body.game && typeof body.game === 'object') {
    const g = body.game
    const summary = cleanSingleLine(g.summary || g.summary30 || '', 200)
    const license = ALLOWED_LICENSES.has(g.license) ? g.license : 'cc-by-nc-4.0'
    let playUrl = ''
    let canonicalUrlHash = ''
    const rawPlayUrl = g.playUrl || g.externalUrl || ''
    if (rawPlayUrl) {
      const cu = await canonicalizeGameUrl(rawPlayUrl)
      if (!cu) return fail(422, 'invalid_play_url', '게임 실행 주소는 올바른 외부 https:// 주소여야 합니다.')
      playUrl = cu.canonicalUrl
      canonicalUrlHash = cu.hash
      const dup = await db.prepare(`SELECT post_id FROM game_url_registry WHERE canonical_url_hash = ?1 AND post_id != ?2`).bind(canonicalUrlHash, id).first()
      if (dup) return fail(409, 'duplicate_game_url', '이미 동일한 게임 실행 주소가 등록되어 있습니다.')
    } else if (status === 'published') {
      return fail(422, 'play_url_required', '게임을 공개하려면 실행할 외부 https:// 주소가 필요합니다.')
    }
    const rawThumb = g.thumbAssetId || g.thumbAttId || null
    const thumbAssetId = typeof rawThumb === 'string' && ID_RE.test(rawThumb) ? rawThumb : null
    if (thumbAssetId) gameExtraAttIds.push(thumbAssetId)
    const screenshotIds = Array.isArray(g.screenshotIds)
      ? [...new Set(g.screenshotIds.filter(s => typeof s === 'string' && ID_RE.test(s)))].slice(0, 6)
      : []
    gameExtraAttIds.push(...screenshotIds)

    const facets = { sl: [], gr: [], ge: [], sb: [], us: [], en: [] }
    const rawFacets = g.facets && typeof g.facets === 'object'
      ? g.facets
      : {
          ...(Array.isArray(g.levels) ? { sl: g.levels } : {}),
          ...(Array.isArray(g.grades) ? { gr: g.grades } : {}),
          ...(g.genre ? { ge: Array.isArray(g.genre) ? g.genre : [g.genre] } : {}),
          ...(Array.isArray(g.subjects) ? { sb: g.subjects } : {}),
          ...(Array.isArray(g.useCases) ? { us: g.useCases } : {}),
          ...(Array.isArray(g.envs) ? { en: g.envs } : {})
        }
    for (const [axis, vals] of Object.entries(rawFacets)) {
      if (!Object.hasOwn(FACETS, axis) || !Array.isArray(vals)) return fail(422, 'invalid_facet', '허용되지 않은 분류 항목입니다.')
      for (const val of vals) {
        if (typeof val !== 'string' || !Object.hasOwn(FACETS[axis], val)) {
          return fail(422, 'invalid_facet', `분류 값(${axis}:${val})이 올바르지 않습니다.`)
        }
        if (!facets[axis].includes(val)) facets[axis].push(val)
      }
    }
    const selfCheck = Array.isArray(g.selfCheck) ? g.selfCheck.map(Boolean) : []
    if (status === 'published' && (selfCheck.length < 5 || !selfCheck.slice(0, 5).every(Boolean))) {
      return fail(422, 'self_check_failed', '공개 제출 전 5개 안심·저작권 자가 점검 항목을 모두 확인해 주십시오.')
    }
    gameMeta = {
      summary,
      playUrl,
      canonicalUrlHash,
      license,
      thumbAssetId,
      screenshotIds,
      facets,
      selfCheck,
      safety: {
        noLogin: g.safety?.noLogin !== false,
        noPii: g.safety?.noPii !== false,
        noAds: g.safety?.noAds !== false
      }
    }
  }
  const category = body.category ?? old?.category ?? (boardId === 'free' ? 'talk' : '')
  if (typeof category !== 'string' || (category && !Object.hasOwn(CATEGORIES[boardId] ?? {}, category)))
    return invalid()
  const source = body.sourcePostId ?? old?.source_post_id ?? null
  let title = cleanSingleLine(body.title ?? old?.title, MAX_TITLE_LEN)
  let content = cleanMultiline(body.content ?? old?.content, MAX_CONTENT_LEN)
  if (source !== null) {
    if (!notice || typeof source !== 'string' || source === id || !ID_RE.test(source)) return invalid()
    const ref = await loadPostRow(db, source)
    if (!canReadPost(ref, auth) || ref.status !== 'published') return notFound()
    // 비공개 게시판의 제목과 본문은 공개 공지에 자동 복사하지 않습니다.
    if (ref.board_read_min_rank === 0) {
      title ||= ref.title
      content ||= ref.content.slice(0, 300)
    }
    content = content.slice(0, 300)
  }
  const tags = 'tags' in body ? parseTags(body.tags) : parseJsonArray(old?.tags_json)
  if (title.length < 2 || (!content && status !== 'draft') || !tags) return invalid()
  const attachments = parseAttachmentIds(body.attachmentIds)
  if (attachments === false || (source && (attachments?.length || (attachments === null && old?.attachment_count))))
    return invalid()
  const baseIds =
    attachments ??
    (creating
      ? []
      : (
          await db.prepare("SELECT id FROM post_attachments WHERE post_id=? AND status='attached'").bind(id).all()
        ).results.map((r) => r.id))
  const ids = [...new Set([...baseIds, ...pm1AttIds, ...gameExtraAttIds])]
  const idsJson = JSON.stringify(ids)
  const version = (old?.version ?? 0) + 1
  const review =
    board.requires_review &&
    !hasPermission(auth, 'content:publish_direct') &&
    status === 'published' &&
    (creating || changeBody || old.status === 'draft')
  const keepLive = review && old?.status === 'published'
  if (review && !author) return forbidden()
  if (review && !keepLive) status = 'draft'
  const reviewStatus = review ? 'pending' : board.requires_review && status === 'published' ? 'approved' : 'none'
  const month = new Date(now + 32400000).toISOString().slice(0, 7)
  const quota = `(SELECT count(*) FROM notice_broadcasts WHERE month_kst=?1)<4`
  const conditions = ['1']
  const args = []
  if (!creating) {
    conditions.push("EXISTS(SELECT 1 FROM posts WHERE id=? AND version=? AND review_status!='pending')")
    args.push(id, old.version)
  }
  if (ids.length) {
    conditions.push(`(SELECT count(*) FROM post_attachments WHERE id IN (SELECT value FROM json_each(?))
      AND uploader_id=? AND ((status='pending' AND post_id IS NULL) OR (status='attached' AND post_id=?)))=?`)
    args.push(idsJson, uid, id, ids.length)
  }
  if (broadcast) {
    conditions.push(quota.replace('?1', '?'))
    args.push(month)
  }
  if (notice && pin === 2 && status === 'published') {
    const current = "SELECT id FROM posts WHERE board_id='notice' AND status='published' AND pin_level=2"
    const previous = await db.prepare(current).first()
    conditions.push(`(${current}) IS ?`)
    args.push(previous?.id ?? null)
  }
  if (notice && pin === 1 && status === 'published') {
    conditions.push(
      "(SELECT count(*) FROM posts WHERE board_id='notice' AND status='published' AND id<>? AND pin_level=1)<5"
    )
    args.push(id)
  }
  const saved = await conditionalBatch(db, conditions.join(' AND '), args, (guard) => {
    const stmts = []
    if (pin === 2 && status === 'published') {
      stmts.push(
        db
          .prepare(
            `UPDATE posts SET pin_level=0,is_pinned=0,version=version+1
        WHERE board_id='notice' AND status='published' AND pin_level=2 AND id<>? AND ${guard}`
          )
          .bind(id)
      )
    }
    if (creating) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO posts(id,board_id,author_id,title,content,content_format,content_json,tags_json,status,is_pinned,is_locked,
        created_at,updated_at,category,pin_level,announce_rev,source_post_id,review_status,last_activity_at)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`
          )
          .bind(
            id,
            boardId,
            uid,
            title,
            content,
            contentFormat,
            contentJsonStr,
            JSON.stringify(tags),
            status,
            Number(pin > 0),
            locked,
            stamp,
            stamp,
            category,
            pin,
            1 + Number(broadcast),
            source,
            reviewStatus,
            stamp
          )
      )
    } else if (keepLive) {
      stmts.push(db.prepare(`UPDATE posts SET review_status='pending' WHERE id=? AND ${guard}`).bind(id))
    } else {
      stmts.push(
        db
          .prepare(
            `UPDATE posts SET title=?,content=?,content_format=?,content_json=?,tags_json=?,status=?,is_pinned=?,is_locked=?,
        updated_at=?,category=?,pin_level=?,announce_rev=announce_rev+?,source_post_id=?,review_status=?,
        version=version+1,content_edited_at=CASE WHEN content<>? THEN ? ELSE content_edited_at END,
        accepted_comment_id=CASE WHEN ?='question' THEN accepted_comment_id END WHERE id=? AND ${guard}`
          )
          .bind(
            title,
            content,
            contentFormat,
            contentJsonStr,
            JSON.stringify(tags),
            status,
            Number(pin > 0),
            locked,
            stamp,
            category,
            pin,
            Number(broadcast),
            source,
            reviewStatus,
            content,
            stamp,
            category,
            id
          )
      )
    }
    if (review) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO post_revisions(post_id,version,base_version,title,category,content_format,content,content_json,meta_json,attachment_ids_json,submitted_at)
        SELECT ?1,max(?2,coalesce(max(version),0)+1),?3,?4,?5,?6,?7,?8,?9,?10,?11 FROM post_revisions WHERE post_id=?1 HAVING ${guard}`
          )
          .bind(
            id,
            version,
            keepLive ? old.version : version,
            title,
            category,
            contentFormat,
            content,
            contentJsonStr,
            JSON.stringify({ tags, ...(trainingMeta ? { training: trainingMeta } : {}), ...(gameMeta ? { game: gameMeta } : {}) }),
            idsJson,
            stamp
          )
      )
    }
    if (attachments !== null && !keepLive) {
      stmts.push(
        db
          .prepare(
            `UPDATE post_attachments SET status='deleted' WHERE post_id=? AND status='attached'
        AND id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`
          )
          .bind(id, idsJson)
      )
    }
    if (ids.length) {
      stmts.push(
        db
          .prepare(
            `UPDATE post_attachments SET post_id=?,status=? WHERE id IN (SELECT value FROM json_each(?))
        AND status='pending' AND ${guard}`
          )
          .bind(id, keepLive ? 'pending' : 'attached', idsJson)
      )
    }
    if (broadcast) {
      stmts.push(
        db
          .prepare(`INSERT INTO notice_broadcasts SELECT id,announce_rev,?,?,? FROM posts WHERE id=? AND ${guard}`)
          .bind(month, uid, stamp, id)
      )
    }
    if (moderation || notice)
      stmts.push(
        audit(
          ctx,
          broadcast ? 'notice.broadcast' : 'post.moderate',
          'post',
          id,
          { status: old?.status, pin: old?.pin_level },
          { status, pin, locked },
          guard
        )
      )
    return stmts
  })
  if (!saved) {
    if (broadcast && !(await db.prepare(`SELECT 1 WHERE ${quota}`).bind(month).first())) {
      const reset = Date.parse(month + '-01T00:00:00+09:00') + 32 * 86400000
      const next = new Date(reset).toISOString().slice(0, 7)
      const retry = Math.ceil((Date.parse(next + '-01T00:00:00+09:00') - now) / 1000)
      return fail(429, 'broadcast_limit', '공지 방송은 월 4회까지 가능합니다.', [['Retry-After', String(retry)]])
    }
    if (old && (await loadPostRow(db, id))?.version !== old.version) return conflict()
    if (notice && pin === 1) return fail(409, 'pin_limit', '고정 공지는 5개까지 가능합니다.')
    if (ids.length) return fail(400, 'invalid_attachments', '첨부파일을 확인해 주십시오.')
    return conflict()
  }
  const row = await loadPostRow(db, id)
  // 즉시 반영(!keepLive) 시 연수/게임 확장 테이블을 동기화합니다.
  if (!keepLive && trainingMeta) {
    await db.prepare(`INSERT INTO training_materials(post_id, difficulty, duration_min, target_audience, series_key, series_title, sort_index, external_url, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
      ON CONFLICT(post_id) DO UPDATE SET difficulty=excluded.difficulty, duration_min=excluded.duration_min,
        target_audience=excluded.target_audience, series_key=excluded.series_key, series_title=excluded.series_title,
        sort_index=excluded.sort_index, external_url=excluded.external_url, updated_at=excluded.updated_at`)
      .bind(id, trainingMeta.difficulty, trainingMeta.durationMin, trainingMeta.targetAudience, trainingMeta.seriesKey, trainingMeta.seriesTitle, trainingMeta.sortIndex, trainingMeta.externalUrl, stamp).run()
  }
  if (!keepLive && gameMeta) {
    const prevGc = await db.prepare(`SELECT canonical_url_hash FROM game_contents WHERE post_id = ?1`).bind(id).first()
    const urlChanged = Boolean(gameMeta.canonicalUrlHash && prevGc?.canonical_url_hash && prevGc.canonical_url_hash !== gameMeta.canonicalUrlHash)
    const gStmts = [
      db.prepare(`INSERT INTO game_contents(
          post_id, summary, play_url, canonical_url_hash, license, thumb_asset_id,
          student_login_required, collects_personal_data, has_ads, self_check_json, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT(post_id) DO UPDATE SET
          summary=excluded.summary, play_url=excluded.play_url, canonical_url_hash=excluded.canonical_url_hash,
          license=excluded.license, thumb_asset_id=excluded.thumb_asset_id,
          student_login_required=excluded.student_login_required, collects_personal_data=excluded.collects_personal_data,
          has_ads=excluded.has_ads, self_check_json=excluded.self_check_json, updated_at=excluded.updated_at,
          link_rev=CASE WHEN ?12=1 THEN link_rev+1 ELSE link_rev END,
          link_status=CASE WHEN ?12=1 THEN 'ok' ELSE link_status END,
          broken_at=CASE WHEN ?12=1 THEN NULL ELSE broken_at END,
          link_hidden_at=CASE WHEN ?12=1 THEN NULL ELSE link_hidden_at END`)
        .bind(
          id, gameMeta.summary, gameMeta.playUrl, gameMeta.canonicalUrlHash, gameMeta.license,
          gameMeta.thumbAssetId, gameMeta.safety.noLogin ? 0 : 1, gameMeta.safety.noPii ? 0 : 1,
          gameMeta.safety.noAds ? 0 : 1, JSON.stringify(gameMeta.selfCheck), stamp, Number(urlChanged)
        ),
      db.prepare(`DELETE FROM game_facets WHERE post_id = ?1`).bind(id),
      db.prepare(`DELETE FROM game_screenshots WHERE post_id = ?1 AND revision_version = ?2`).bind(id, row.version)
    ]
    if (gameMeta.canonicalUrlHash) {
      gStmts.push(
        db.prepare(`DELETE FROM game_url_registry WHERE post_id = ?1`).bind(id),
        db.prepare(`INSERT OR REPLACE INTO game_url_registry(canonical_url_hash, post_id, user_id, created_at) VALUES (?1, ?2, ?3, ?4)`)
          .bind(gameMeta.canonicalUrlHash, id, uid, stamp)
      )
    }
    for (const [axis, vals] of Object.entries(gameMeta.facets)) {
      for (const val of vals) {
        gStmts.push(db.prepare(`INSERT OR IGNORE INTO game_facets(post_id, axis, value) VALUES (?1, ?2, ?3)`).bind(id, axis, val))
      }
    }
    gameMeta.screenshotIds.forEach((aid, idx) => {
      gStmts.push(db.prepare(`INSERT OR REPLACE INTO game_screenshots(post_id, revision_version, slot, asset_id) VALUES (?1, ?2, ?3, ?4)`)
        .bind(id, row.version, idx + 1, aid))
    })
    await db.batch(gStmts)
    await bumpCatalogRevision(db, now)
  }
  const atts = await db.prepare("SELECT * FROM post_attachments WHERE post_id=? AND status='attached'").bind(id).all()
  return jsonResp(
    {
      post: formatPostDetail(row, atts.results, {
        liked: false,
        bookmarked: false,
        canEdit: author,
        canDelete: author || mod,
        canModerate: mod,
        canPin: hasPermission(auth, 'post:pin')
      })
    },
    creating ? 201 : 200
  )
}

const deletePost = endpoint(
  'DELETE',
  async (ctx) => {
    const {
      db,
      auth,
      uid,
      params: { id },
      stamp,
      body
    } = ctx
    const post = await loadPostRow(db, id)
    if (!canReadPost(post, auth)) return notFound()
    const mod = hasPermission(auth, 'post:moderate')
    if (!mod && post.author_id !== uid) return forbidden()
    if (body.expectedVersion !== undefined && body.expectedVersion !== post.version) return conflict()
    const ok = await conditionalBatch(
      db,
      'EXISTS(SELECT 1 FROM posts WHERE id=? AND version=?)',
      [id, post.version],
      (guard) => [
        db
          .prepare(
            `UPDATE posts SET status='deleted',deleted_at=?1,updated_at=?1,version=version+1 WHERE id=?2 AND ${guard}`
          )
          .bind(stamp, id),
        db.prepare(`UPDATE post_attachments SET status='deleted' WHERE post_id=? AND ${guard}`).bind(id),
        db.prepare(`DELETE FROM post_revisions WHERE post_id=? AND review_status='pending' AND ${guard}`).bind(id),
        ...(mod ? [audit(ctx, 'post.delete', 'post', id, { status: post.status }, { status: 'deleted' }, guard)] : [])
      ]
    )
    return ok ? jsonResp({ ok }) : conflict()
  },
  { permission: 'post:delete_own', bucket: 'post.delete' }
)

export const postRead = endpoint(
  'PUT',
  async ({ db, uid, params: { id }, stamp }) => {
    const r = await db
      .prepare(
        `INSERT INTO notice_reads(user_id,post_id,announce_rev,read_at)
    SELECT ?,id,announce_rev,? FROM posts WHERE id=? AND board_id='notice' AND status='published'
    ON CONFLICT(user_id,post_id) DO UPDATE SET announce_rev=excluded.announce_rev,read_at=excluded.read_at`
      )
      .bind(uid, stamp, id)
      .run()
    return r.meta.changes ? jsonResp({ ok: true }) : notFound()
  },
  { rank: 5, bucket: 'notice.read' }
)

const createComment = endpoint(
  'POST',
  async (ctx) => {
    const {
      db,
      auth,
      uid,
      rank,
      params: { id },
      body,
      stamp,
      request,
      env,
      opts
    } = ctx
    const ts = await verifyTurnstile(
      env,
      request,
      body.turnstileToken ?? body['cf-turnstile-response'],
      'comment_create',
      { fetchImpl: opts.fetch }
    )
    if (!ts.ok) return fail(ts.status, ts.code, ts.message)
    const content = cleanMultiline(body.content, MAX_COMMENT_LEN)
    const parent = body.parentId || null
    if (!content || (parent && (typeof parent !== 'string' || !ID_RE.test(parent)))) return invalid()
    const post = await loadPostRow(db, id)
    if (!canReadPost(post, auth) || post.status !== 'published') return notFound()
    if (rank < post.comment_min_rank) return forbidden()
    const mod = hasPermission(auth, 'comment:moderate')
    if (post.is_locked && !mod) return fail(403, 'post_locked', '댓글이 잠긴 글입니다.')
    const cid = crypto.randomUUID()
    const inserted = await conditionalBatch(
      db,
      `EXISTS(SELECT 1 FROM posts WHERE id=?1 AND status='published'
    AND (is_locked=0 OR ?2=1)) AND (?3 IS NULL OR EXISTS(SELECT 1 FROM comments
    WHERE id=?3 AND post_id=?1 AND parent_id IS NULL AND status='published'))`,
      [id, Number(mod), parent],
      (guard) => [
        db
          .prepare(
            `INSERT INTO comments(id,post_id,author_id,parent_id,content,created_at,updated_at)
      SELECT ?1,?2,?3,?4,?5,?6,?6 WHERE ${guard}`
          )
          .bind(cid, id, uid, parent, content, stamp),
        db
          .prepare(`UPDATE posts SET comment_count=comment_count+1,last_activity_at=? WHERE id=? AND ${guard}`)
          .bind(stamp, id),
        notify(ctx, { kind: parent ? 'reply' : 'comment', postId: id, commentId: cid, parentId: parent, guard })
      ]
    )
    if (!inserted) return notFound()
    return jsonResp(
      {
        comment: formatComment({
          id: cid,
          post_id: id,
          parent_id: parent,
          content,
          status: 'published',
          author_id: uid,
          author_nickname: auth.row.nickname,
          author_display_name: auth.row.display_name,
          author_role_id: auth.row.role_id,
          author_avatar_data: auth.row.avatar_data,
          author_avatar_preset: auth.row.avatar_preset,
          created_at: stamp,
          updated_at: stamp
        })
      },
      201
    )
  },
  { permission: 'comment:create', bytes: MAX_COMMENT_BODY, bucket: 'comment.create', limit: 30, windowMs: 600000 }
)

export const postCommentItem = endpoint(
  'PATCH DELETE',
  async (ctx) => {
    const {
      db,
      auth,
      uid,
      method,
      params: { id, commentId },
      body,
      stamp
    } = ctx
    if (!canReadPost(await loadPostRow(db, id), auth)) return notFound()
    const row = await db
      .prepare(
        `SELECT c.*,u.nickname AS author_nickname,u.display_name AS author_display_name,
    u.role_id AS author_role_id,u.avatar_data AS author_avatar_data,u.avatar_preset AS author_avatar_preset
    FROM comments c JOIN users u ON c.author_id=u.id WHERE c.id=? AND c.post_id=? AND c.status!='deleted'`
      )
      .bind(commentId, id)
      .first()
    if (!row) return notFound()
    const del = method === 'DELETE'
    const own = row.author_id === uid && hasPermission(auth, del ? 'comment:delete_own' : 'comment:edit_own')
    const mod = hasPermission(auth, 'comment:moderate')
    if (
      (!own && !mod) ||
      (!del && 'status' in body && !mod) ||
      ('content' in body && (!own || row.status === 'hidden'))
    )
      return forbidden()
    const content = 'content' in body ? cleanMultiline(body.content, MAX_COMMENT_LEN) : row.content
    const status = del ? 'deleted' : (body.status ?? row.status)
    if (!content || (!del && !['published', 'hidden'].includes(status))) return invalid()
    const edited = content === row.content ? row.content_edited_at : stamp
    const ok = await conditionalBatch(
      db,
      'EXISTS(SELECT 1 FROM comments WHERE id=? AND status=? AND updated_at=?)',
      [commentId, row.status, row.updated_at],
      (guard) => [
        db
          .prepare(`UPDATE comments SET content=?,status=?,updated_at=?,content_edited_at=? WHERE id=? AND ${guard}`)
          .bind(content, status, stamp, edited, commentId),
        db
          .prepare(
            `UPDATE posts SET comment_count=(SELECT count(*) FROM comments WHERE post_id=?1 AND status='published'),
        accepted_comment_id=CASE WHEN accepted_comment_id=?2 AND ?3!='published' THEN NULL ELSE accepted_comment_id END
        WHERE id=?1 AND ${guard}`
          )
          .bind(id, commentId, status),
        ...(mod && status !== row.status
          ? [
              audit(
                ctx,
                del ? 'comment.delete' : 'comment.moderate',
                'comment',
                commentId,
                { status: row.status },
                { status },
                guard
              )
            ]
          : [])
      ]
    )
    if (!ok) return conflict()
    return jsonResp(
      del
        ? { ok }
        : { comment: formatComment({ ...row, content, status, updated_at: stamp, content_edited_at: edited }, mod) }
    )
  },
  { bytes: MAX_COMMENT_BODY, bucket: 'comment.edit' }
)

export const postAcceptedAnswer = endpoint(
  'PUT DELETE',
  async (ctx) => {
    const {
      db,
      uid,
      auth,
      method,
      params: { id },
      body
    } = ctx
    const post = await loadPostRow(db, id)
    if (!canReadPost(post, auth) || post.status !== 'published') return notFound()
    if (post.board_id !== 'free' || post.category !== 'question') return invalid()
    if (post.author_id !== uid && !hasPermission(auth, 'post:moderate')) return forbidden()
    const cid = method === 'DELETE' ? null : body.commentId
    if (method === 'PUT' && (typeof cid !== 'string' || !ID_RE.test(cid))) return invalid()
    const ok = await conditionalBatch(
      db,
      `EXISTS(SELECT 1 FROM posts WHERE id=?1 AND status='published' AND category='question')
    AND (?2 IS NULL OR EXISTS(SELECT 1 FROM comments WHERE id=?2 AND post_id=?1 AND status='published'))`,
      [id, cid],
      (guard) => [
        db.prepare(`UPDATE posts SET accepted_comment_id=? WHERE id=? AND ${guard}`).bind(cid, id),
        ...(post.author_id !== uid
          ? [audit(ctx, 'answer.accept', 'post', id, post.accepted_comment_id, cid, guard)]
          : [])
      ]
    )
    return ok ? jsonResp({ acceptedCommentId: cid }) : notFound()
  },
  { rank: 10, bucket: 'answer' }
)

async function react(ctx, comment) {
  const { db, auth, uid, params, body, method, stamp, url } = ctx
  const id = params.id
  const target = comment ? (params.commentId ?? params.cid) : id
  const kind = comment ? 'like' : (body.kind ?? url.searchParams.get('kind'))
  if (kind !== 'like' && kind !== 'bookmark') return invalid()
  if (!hasPermission(auth, kind === 'like' ? 'community:react' : 'community:bookmark')) return forbidden()
  const post = await loadPostRow(db, id)
  const removePrivate = kind === 'bookmark' && method === 'DELETE'
  if (!removePrivate && (!canReadPost(post, auth) || post.status !== 'published')) return notFound()
  if (
    comment &&
    !(await db
      .prepare("SELECT 1 FROM comments WHERE id=? AND post_id=? AND status='published'")
      .bind(target, id)
      .first())
  )
    return notFound()
  const [table, key, parent] = comment
    ? ['comment_reactions', 'comment_id', 'comments']
    : ['post_reactions', 'post_id', 'posts']
  const count = kind === 'like' ? 'like_count' : 'bookmark_count'
  const where = `${key}=?1 AND user_id=?2 AND kind=?3`
  const args = [target, uid, kind]
  const stmts = []
  if (method === 'POST') {
    // 선행 DELETE의 changes()를 같은 배치 안에서 사용해 구 토글 요청을 직렬화합니다.
    stmts.push(db.prepare(`DELETE FROM ${table} WHERE ${where}`).bind(...args))
    stmts.push(db.prepare(`INSERT INTO ${table} SELECT ?,?,?,? WHERE changes()=0`).bind(...args, stamp))
  } else if (method === 'PUT') {
    stmts.push(db.prepare(`INSERT OR IGNORE INTO ${table} VALUES (?,?,?,?)`).bind(...args, stamp))
  } else {
    stmts.push(db.prepare(`DELETE FROM ${table} WHERE ${where}`).bind(...args))
  }
  if (kind === 'bookmark' && method !== 'PUT') {
    stmts.push(
      db
        .prepare(
          `DELETE FROM collection_items WHERE post_id=?1 AND collection_id IN
      (SELECT id FROM collections WHERE user_id=?2) AND NOT EXISTS(SELECT 1 FROM post_reactions WHERE ${where})`
        )
        .bind(...args)
    )
  }
  stmts.push(
    db
      .prepare(`UPDATE ${parent} SET ${count}=(SELECT count(*) FROM ${table} WHERE ${key}=?1 AND kind=?2) WHERE id=?1`)
      .bind(target, kind)
  )
  stmts.push(
    db
      .prepare(`SELECT like_count,EXISTS(SELECT 1 FROM ${table} WHERE ${where}) AS active FROM ${parent} WHERE id=?1`)
      .bind(...args)
  )
  const row = (await db.batch(stmts)).at(-1).results[0]
  return jsonResp({ kind, active: Boolean(row?.active), likeCount: removePrivate ? 0 : (row?.like_count ?? 0) })
}
export const postReact = endpoint('POST PUT DELETE', (ctx) => react(ctx, false), { bucket: 'reaction' })
export const postCommentLike = endpoint('PUT DELETE', (ctx) => react(ctx, true), { bucket: 'reaction' })

export const postReport = endpoint(
  'POST',
  async ({ db, auth, uid, params, body, now, stamp }) => {
    const targetType = body.targetType === 'comment' ? 'comment' : 'post'
    const targetId = targetType === 'comment' ? body.targetId : params.id
    if (typeof targetId !== 'string' || !ID_RE.test(targetId) || !ALLOWED_REPORT_REASONS.has(body.reasonCode))
      return invalid()
    const post = await loadPostRow(db, params.id)
    if (!canReadPost(post, auth) || post.status !== 'published') return notFound()
    if (
      targetType === 'comment' &&
      !(await db
        .prepare("SELECT 1 FROM comments WHERE id=? AND post_id=? AND status='published'")
        .bind(targetId, params.id)
        .first())
    )
      return notFound()
    const id = crypto.randomUUID()
    const result = await db
      .prepare(
        `INSERT INTO reports(id,reporter_id,target_type,target_id,reason_code,detail,created_at)
    SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE NOT EXISTS(SELECT 1 FROM reports
    WHERE reporter_id=?2 AND target_type=?3 AND target_id=?4 AND status IN ('open','reviewing'))`
      )
      .bind(id, uid, targetType, targetId, body.reasonCode, cleanSingleLine(body.detail, 500), stamp)
      .run()
    if (!result.meta.changes) return fail(409, 'already_reported', '이미 신고 접수된 대상입니다.')
    return jsonResp(
      { report: { id, targetType, targetId, reasonCode: body.reasonCode, status: 'open', createdAt: now } },
      201
    )
  },
  { bytes: MAX_SMALL_BODY, permission: 'community:report', bucket: 'report', limit: 10, windowMs: 86400000 }
)
