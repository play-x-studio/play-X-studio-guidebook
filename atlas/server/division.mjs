import { endpoint, fail, isoAt, jsonResp, parseIsoMs } from './auth.mjs'
import { TABS, SCHOOL_LEVELS, boardFor } from './division-boards.mjs'
import { verifyTurnstile } from './turnstile.mjs'

const DAY = 86400000
const invalid = () => fail(400, 'invalid', '입력 내용을 확인해 주십시오.')
const missing = () => fail(404, 'not_found', '요청하신 항목을 찾을 수 없습니다.')
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const bookmarkPolicy = { permission: 'community:bookmark', bucket: 'bookmarks' }

// 부모가 있으면 부모 작성자, 없으면 글 작성자에게만 알립니다. 24시간은 첫 이벤트부터 셉니다.
export function notify({ db, uid, now }, { kind, postId, commentId, parentId, guard }) {
  const group = kind + ':' + (parentId || postId)
  return db
    .prepare(
      `WITH recipient AS (
      SELECT CASE WHEN ?1 IS NULL THEN p.author_id ELSE (SELECT author_id FROM comments WHERE id=?1) END AS user_id
      FROM posts p WHERE p.id=?2
    )
    INSERT INTO notifications(id,user_id,kind,ref_type,ref_id,actor_id,event_key,group_key,payload_json,created_at,last_event_at)
    SELECT coalesce((SELECT id FROM notifications n WHERE n.user_id=r.user_id AND group_key=?3
      AND created_at>?4 ORDER BY created_at DESC LIMIT 1),?5),r.user_id,?6,'post',?2,?7,?8,?3,?9,?10,?10
    FROM recipient r WHERE r.user_id!=?7 AND ${guard}
      AND NOT EXISTS(SELECT 1 FROM notification_preferences WHERE user_id=r.user_id AND kind=?6 AND enabled=0)
    ON CONFLICT(id) DO UPDATE SET group_count=group_count+1,actor_id=excluded.actor_id,
      last_event_at=excluded.last_event_at,payload_json=excluded.payload_json,read_at=NULL`
    )
    .bind(
      parentId,
      postId,
      group,
      new Date(now - DAY).toISOString(),
      crypto.randomUUID(),
      kind,
      uid,
      kind + ':' + commentId,
      JSON.stringify({ commentId }),
      new Date(now).toISOString()
    )
}

async function inbox({ db, uid, rank, now, auth }) {
  if (!uid || rank < 5) return []
  const [personal, broadcasts] = await db.batch([
    db
      .prepare(
        `SELECT n.*,p.title,u.nickname FROM notifications n LEFT JOIN posts p ON n.ref_type='post' AND p.id=n.ref_id
      LEFT JOIN boards b ON b.id=p.board_id LEFT JOIN users u ON u.id=n.actor_id
      WHERE n.user_id=?1 AND julianday(n.last_event_at)>=julianday(?2)
        AND (n.ref_type!='post' OR (b.is_active=1 AND b.read_min_rank<=?3 AND (p.status='published' OR p.author_id=?1 AND p.status='draft')))
        AND NOT EXISTS(SELECT 1 FROM notification_preferences WHERE user_id=?1 AND kind=n.kind AND enabled=0)
      ORDER BY julianday(n.last_event_at) DESC,n.rowid DESC LIMIT 50`
      )
      .bind(uid, isoAt(now - 30 * DAY), rank),
    db
      .prepare(
        `SELECT p.id,p.title,a.sent_at,a.announce_rev FROM notice_broadcasts a
      JOIN posts p ON p.id=a.post_id AND p.announce_rev=a.announce_rev
      LEFT JOIN notice_reads r ON r.post_id=p.id AND r.user_id=?1
      WHERE p.board_id='notice' AND p.status='published' AND julianday(a.sent_at)>=julianday(?2)
        AND coalesce(r.announce_rev,0)<a.announce_rev
        AND NOT EXISTS(SELECT 1 FROM notification_preferences WHERE user_id=?1 AND kind='notice' AND enabled=0)
      ORDER BY a.sent_at DESC`
      )
      .bind(uid, auth.row.created_at)
  ])
  const items = personal.results.map((n) => {
    const payload = JSON.parse(n.payload_json)
    const link = n.ref_type === 'post' ? '#division/post/' + n.ref_id : '#division'
    const title = payload.title || n.title || '분과 소식'
    return {
      id: n.id,
      kind: n.kind,
      refType: n.ref_type,
      refId: n.ref_id,
      groupCount: n.group_count,
      actorName: n.nickname,
      title,
      message: payload.message || title,
      payload,
      href: link + (payload.commentId ? '?comment=' + payload.commentId : ''),
      createdAt: parseIsoMs(n.created_at),
      lastEventAt: parseIsoMs(n.last_event_at),
      readAt: parseIsoMs(n.read_at) || null
    }
  })
  for (const a of broadcasts.results)
    items.push({
      id: 'notice:' + a.id + ':' + a.announce_rev,
      refId: a.id,
      refType: 'post',
      kind: 'notice',
      groupCount: 1,
      title: a.title,
      message: a.title,
      href: '#division/post/' + a.id,
      createdAt: parseIsoMs(a.sent_at),
      lastEventAt: parseIsoMs(a.sent_at),
      readAt: null
    })
  return items.sort((a, b) => b.lastEventAt - a.lastEventAt)
}

export const divisionNotifications = endpoint(
  'GET PATCH',
  async (ctx) => {
    const { db, uid, url, now, method, body, auth } = ctx
    if (method === 'PATCH') {
      const ids = body.ids ?? []
      const cutoff = body.cutoff == null ? now : parseIsoMs(body.cutoff)
      if (
        !Array.isArray(ids) ||
        ids.length > 100 ||
        !ids.every((i) => typeof i === 'string') ||
        (!ids.length && !body.readAll && body.cutoff == null) ||
        !Number.isFinite(cutoff) ||
        cutoff <= 0
      )
        return invalid()
      const args = [
        uid,
        new Date(now).toISOString(),
        new Date(Math.min(now, cutoff)).toISOString(),
        JSON.stringify(ids)
      ]
      await db.batch([
        db
          .prepare(
            `UPDATE notifications SET read_at=?2 WHERE user_id=?1 AND read_at IS NULL
        AND julianday(last_event_at)<=julianday(?3) AND (json_array_length(?4)=0 OR id IN (SELECT value FROM json_each(?4)))`
          )
          .bind(...args),
        db
          .prepare(
            `INSERT INTO notice_reads(user_id,post_id,announce_rev,read_at)
        SELECT ?1,a.post_id,max(a.announce_rev),?2 FROM notice_broadcasts a JOIN posts p ON p.id=a.post_id
        WHERE julianday(a.sent_at)<=julianday(?3) AND julianday(a.sent_at)>=julianday(?5) AND p.status='published'
          AND (json_array_length(?4)=0 OR 'notice:'||a.post_id||':'||a.announce_rev IN (SELECT value FROM json_each(?4)))
        GROUP BY a.post_id ON CONFLICT(user_id,post_id) DO UPDATE SET
          announce_rev=max(notice_reads.announce_rev,excluded.announce_rev),read_at=excluded.read_at`
          )
          .bind(...args, auth.row.created_at)
      ])
    }
    const items = await inbox(ctx)
    const unreadCount = items.filter((n) => !n.readAt).length
    return jsonResp(url.searchParams.get('countOnly') === '1' ? { unreadCount } : { items, unreadCount, cutoff: now })
  },
  { rank: 5, bucket: 'notifications', limit: 12 }
)

export const divisionNotificationPrefs = endpoint(
  'PUT',
  async ({ db, uid, body }) => {
    const entries = body.kind ? [[body.kind, body.enabled]] : Object.entries(body.preferences ?? body.prefs ?? {})
    if (!entries.length || entries.length > 30 || entries.some(([k, v]) => !validId(k) || typeof v !== 'boolean'))
      return invalid()
    await db.batch(
      entries.map(([kind, enabled]) =>
        db
          .prepare(
            `INSERT INTO notification_preferences VALUES(?,?,?)
    ON CONFLICT(user_id,kind) DO UPDATE SET enabled=excluded.enabled`
          )
          .bind(uid, kind, Number(enabled))
      )
    )
    return jsonResp({ ok: true })
  },
  { rank: 5, bucket: 'notifications', limit: 12 }
)

async function approvalState({ db, uid, auth }) {
  if (!uid) return null
  const latest = await db
    .prepare(
      `SELECT id,status,school_level AS schoolLevel,subject_grade AS subjectGrade,purpose,
    rules_version AS rulesVersion,review_note AS reviewNote,created_at AS createdAt,reviewed_at AS reviewedAt
    FROM approval_requests WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`
    )
    .bind(uid)
    .first()
  const flag = await db.prepare("SELECT value FROM system_flags WHERE key='division_cutover_at'").first()
  return { latest, isLegacyMember: auth.row.created_at < flag?.value, roleId: auth.row.role_id }
}

const submitApproval = endpoint(
  'POST',
  async (ctx) => {
    const { db, body, uid, auth, stamp, env, request, opts, now } = ctx
    if (auth.row.role_id !== 'pending') return fail(403, 'forbidden', '승인 대기 회원만 신청할 수 있습니다.')
    const level = text(body.schoolLevel)
    const subject = text(body.subjectGrade)
    const purpose = text(body.purpose)
    const rules = text(body.rulesVersion ?? body.rules_version)
    if (
      !Object.hasOwn(SCHOOL_LEVELS, level) ||
      subject.length > 60 ||
      purpose.length < 20 ||
      purpose.length > 300 ||
      !rules ||
      rules.length > 50
    )
      return invalid()
    const ts = await verifyTurnstile(env, request, body.turnstileToken ?? body['cf-turnstile-response'], 'approval', {
      fetchImpl: opts.fetch
    })
    if (!ts.ok) return fail(ts.status, ts.code, ts.message)
    const id = crypto.randomUUID()
    const result = await db
      .prepare(
        `INSERT INTO approval_requests(id,user_id,status,school_level,subject_grade,purpose,rules_version,created_at)
    SELECT ?1,?2,'submitted',?3,?4,?5,?6,?7 WHERE EXISTS(SELECT 1 FROM users WHERE id=?2 AND role_id='pending' AND status='active')
      AND NOT EXISTS(SELECT 1 FROM approval_requests WHERE user_id=?2 AND (status='submitted' OR status='rejected' AND reviewed_at>?8))`
      )
      .bind(id, uid, level, subject, purpose, rules, stamp, isoAt(now - 7 * DAY))
      .run()
    if (!result.meta.changes) return fail(409, 'approval_unavailable', '신청 중이거나 반려 후 7일이 지나지 않았습니다.')
    return jsonResp({ id, request: { id, status: 'submitted', createdAt: now } }, 201)
  },
  { rank: 5, bucket: 'approval.submit', limit: 3, windowMs: DAY }
)

const getApproval = endpoint('GET', async (ctx) => jsonResp(await approvalState(ctx)), { rank: 5 })
export function divisionApprovals(ctx, opts) {
  return (ctx.request.method === 'GET' ? getApproval : submitApproval)(ctx, opts)
}

export const divisionWithdraw = endpoint(
  'POST',
  async ({ db, uid, params, stamp }) => {
    const r = await db
      .prepare(
        `UPDATE approval_requests SET status='withdrawn',reviewed_at=?
    WHERE id=? AND user_id=? AND status='submitted'`
      )
      .bind(stamp, params.id, uid)
      .run()
    return r.meta.changes ? jsonResp({ ok: true }) : fail(409, 'approval_already_decided', '철회할 수 없는 신청입니다.')
  },
  { rank: 5, bucket: 'approval.withdraw' }
)

const summary = `SELECT p.id,p.title,p.board_id AS boardId,p.category,p.pin_level AS pinLevel,p.created_at AS createdAt,
  p.like_count AS likeCount,p.comment_count AS commentCount,u.nickname,u.id AS authorId,
  EXISTS(SELECT 1 FROM post_reactions WHERE post_id=p.id AND user_id=?1 AND kind='bookmark') AS saved,
  (?1 IS NOT NULL AND p.board_id='notice' AND NOT EXISTS(SELECT 1 FROM notice_reads
    WHERE user_id=?1 AND post_id=p.id AND announce_rev>=p.announce_rev)) AS unread
  FROM posts p JOIN boards b ON p.board_id=b.id JOIN users u ON u.id=p.author_id
  WHERE b.is_active=1 AND b.read_min_rank<=?2 AND p.status='published'`
function card({ nickname, authorId, saved, unread, ...post }) {
  return {
    ...post,
    author: { id: authorId, nickname },
    viewer: { bookmarked: Boolean(saved) },
    isUnread: Boolean(unread)
  }
}

export const divisionHome = endpoint(
  'GET',
  async (ctx) => {
    const { db, uid, rank, stamp } = ctx
    const args = [uid ?? null, rank]
    const [boards, sticky, games, feed, resume] = await db.batch([
      db
        .prepare(
          `SELECT id,name,read_min_rank,write_min_rank,CASE WHEN read_min_rank<=?1 THEN
      (SELECT count(*) FROM posts WHERE board_id=b.id AND status='published') END AS total
      FROM boards b WHERE is_active=1 ORDER BY sort_order`
        )
        .bind(rank),
      db
        .prepare(
          summary + " AND p.board_id='notice' AND p.pin_level=2 AND (p.pin_until IS NULL OR p.pin_until>?3) LIMIT 1"
        )
        .bind(...args, stamp),
      db.prepare(summary + " AND p.board_id='showcase' ORDER BY p.created_at DESC,p.id DESC LIMIT 4").bind(...args),
      db
        .prepare(
          summary +
            " AND p.board_id!='showcase' ORDER BY (p.board_id='notice' AND p.pin_level=2) DESC,p.created_at DESC,p.id DESC LIMIT 6"
        )
        .bind(...args),
      db
        .prepare(
          `SELECT * FROM (
      SELECT id,title,updated_at,0 AS priority FROM posts WHERE author_id=?1 AND board_id='showcase' AND review_status='rejected' AND status!='deleted'
      UNION ALL SELECT draft_key,coalesce(json_extract(body_json,'$.title'),'작성 중인 글'),updated_at,1 FROM post_drafts WHERE user_id=?1
      UNION ALL SELECT id,title,updated_at,2 FROM posts WHERE author_id=?1 AND status='draft' AND review_status='none'
      UNION ALL SELECT p.id,p.title,p.updated_at,3 FROM post_reactions r JOIN posts p ON r.post_id=p.id
        WHERE r.user_id=?1 AND r.kind='bookmark' AND p.board_id='showcase' AND p.status='published' AND p.updated_at>r.created_at
    ) ORDER BY priority,updated_at DESC LIMIT 1`
        )
        .bind(uid ?? null)
    ])
    const tabs = boards.results
      .filter((b) => Object.hasOwn(TABS, b.id))
      .map((b) => {
        const base = { tab: TABS[b.id], boardId: b.id, locked: b.read_min_rank > rank }
        return base.locked ? base : { ...base, name: b.name, postCount: b.total, canWrite: rank >= b.write_min_rank }
      })
    const pending = resume.results[0]
    const continueItem = pending
      ? {
          ...pending,
          href: '#division/me',
          subtitle: ['반려된 게임', '작성 중인 글', '임시 저장', '저장한 게임 업데이트'][pending.priority]
        }
      : null
    const [approval, items] = await Promise.all([approvalState(ctx), inbox(ctx)])
    return jsonResp({
      tabs,
      mustReadNotice: sticky.results[0] ? card(sticky.results[0]) : null,
      recentGames: games.results.map(card),
      recentFeed: feed.results.map(card),
      continueItem,
      approval,
      unreadCount: items.filter((n) => !n.readAt).length
    })
  },
  { public: true, bucket: 'home' }
)

export const divisionSearch = endpoint(
  'GET',
  async ({ db, uid, rank, url }) => {
    const q = text(url.searchParams.get('q'))
    const scope = url.searchParams.get('scope') || 'all'
    const board = boardFor(url.searchParams.get('board') || url.searchParams.get('tab') || '')
    if ([...q].length < 2 || q.length > 100) return invalid()
    const fields = {
      title: 'instr(lower(p.title),lower(?3))>0',
      text: '(instr(lower(p.title),lower(?3))>0 OR instr(lower(p.content),lower(?3))>0)',
      file: "EXISTS(SELECT 1 FROM post_attachments a WHERE a.post_id=p.id AND a.status='attached' AND instr(lower(a.original_name),lower(?3))>0)",
      nickname: 'instr(lower(u.nickname),lower(?3))>0'
    }
    if (scope !== 'all' && !Object.hasOwn(fields, scope)) return invalid()
    const clause = scope === 'all' ? Object.values(fields).join(' OR ') : fields[scope]
    const rows = await db
      .prepare(
        `SELECT hits.*,count(*) OVER() AS total FROM (${summary}
    AND (?4='' OR p.board_id=?4) AND (${clause})) hits ORDER BY createdAt DESC,id DESC LIMIT 50`
      )
      .bind(uid ?? null, rank, q, board)
      .all()
    return jsonResp({ items: rows.results.map(card), total: rows.results[0]?.total ?? 0 })
  },
  { public: true, bucket: 'search' }
)

async function bookmarks({ db, uid, rank }, collectionId) {
  const rows = await db
    .prepare(
      `SELECT r.post_id AS postId,r.created_at AS bookmarkedAt,p.id,p.board_id AS boardId,
      p.title,p.created_at AS createdAt,b.name AS boardName,u.nickname
    FROM post_reactions r LEFT JOIN posts p ON p.id=r.post_id AND p.status='published'
    LEFT JOIN boards b ON b.id=p.board_id AND b.is_active=1 AND b.read_min_rank<=?1
    LEFT JOIN users u ON u.id=p.author_id
    WHERE r.user_id=?2 AND r.kind='bookmark' AND (?3 IS NULL OR EXISTS(
      SELECT 1 FROM collection_items ci JOIN collections c ON c.id=ci.collection_id
      WHERE c.user_id=?2 AND c.id=?3 AND ci.post_id=r.post_id))
    ORDER BY r.created_at DESC,r.rowid DESC`
    )
    .bind(rank, uid, collectionId)
    .all()
  return rows.results.map(({ nickname, ...item }) =>
    item.boardName ? { ...item, author: { nickname } } : { postId: item.postId, unavailable: true }
  )
}

export const divisionBookmarks = endpoint(
  'GET',
  async (ctx) => {
    const items = await bookmarks(ctx, ctx.url.searchParams.get('collectionId'))
    return jsonResp({ items, total: items.length })
  },
  bookmarkPolicy
)

export const divisionCollections = endpoint(
  'GET POST PATCH DELETE',
  async (ctx) => {
    const { db, uid, rank, method, params, body, stamp } = ctx
    const id = params.id
    const name = text(body.name)
    const order = body.sortOrder ?? 0
    if ((method === 'POST' || 'name' in body) && (name.length < 2 || name.length > 24)) return invalid()
    if (!Number.isSafeInteger(order)) return invalid()
    if (method === 'POST' && !id) {
      const key = crypto.randomUUID()
      const r = await db
        .prepare(
          `INSERT INTO collections SELECT ?1,?2,?3,?4,?5,?5
      WHERE (SELECT count(*) FROM collections WHERE user_id=?2)<20`
        )
        .bind(key, uid, name, order, stamp)
        .run()
      return r.meta.changes
        ? jsonResp({ collection: { id: key, name, sortOrder: order, itemCount: 0 } }, 201)
        : fail(409, 'collection_limit', '묶음은 20개까지 만들 수 있습니다.')
    }
    const rows = await db
      .prepare(
        `SELECT id,name,sort_order AS sortOrder,(SELECT count(*) FROM collection_items WHERE collection_id=c.id) AS itemCount
    FROM collections c WHERE user_id=?1 AND (?2 IS NULL OR id=?2) ORDER BY sort_order,created_at`
      )
      .bind(uid, id ?? null)
      .all()
    if (!id) return method === 'GET' ? jsonResp({ collections: rows.results }) : invalid()
    const collection = rows.results[0]
    if (!collection) return missing()
    if (method === 'GET') return jsonResp({ collection, items: await bookmarks(ctx, id) })
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM collections WHERE id=? AND user_id=?').bind(id, uid).run()
      return jsonResp({ ok: true })
    }
    const add = body.addPostId ?? body.postId
    const remove = body.removePostId
    if (add != null) {
      if (!validId(add) || remove) return invalid()
      const [insert, exists] = await db.batch([
        db
          .prepare(
            `INSERT OR IGNORE INTO collection_items SELECT ?1,p.id,?2 FROM posts p JOIN boards b ON p.board_id=b.id
        WHERE p.id=?3 AND p.status='published' AND b.is_active=1 AND b.read_min_rank<=?4
        AND EXISTS(SELECT 1 FROM collections WHERE id=?1 AND user_id=?5)
        AND (SELECT count(*) FROM collection_items WHERE collection_id=?1)<500`
          )
          .bind(id, stamp, add, rank, uid),
        db.prepare('SELECT 1 FROM collection_items WHERE collection_id=? AND post_id=?').bind(id, add),
        db
          .prepare(
            `INSERT OR IGNORE INTO post_reactions SELECT ?1,?2,'bookmark',?3
        WHERE EXISTS(SELECT 1 FROM collection_items WHERE collection_id=?4 AND post_id=?1)`
          )
          .bind(add, uid, stamp, id),
        db
          .prepare(
            `UPDATE posts SET bookmark_count=(SELECT count(*) FROM post_reactions WHERE post_id=?1 AND kind='bookmark')
        WHERE id=?1 AND EXISTS(SELECT 1 FROM collection_items WHERE collection_id=?2 AND post_id=?1)`
          )
          .bind(add, id)
      ])
      if (!insert.meta.changes && !exists.results.length) {
        return collection.itemCount >= 500
          ? fail(409, 'collection_full', '한 묶음에 500개까지 담을 수 있습니다.')
          : missing()
      }
    } else if (remove != null) {
      if (!validId(remove)) return invalid()
      await db.prepare('DELETE FROM collection_items WHERE collection_id=? AND post_id=?').bind(id, remove).run()
    }
    const updated = await db
      .prepare(
        `UPDATE collections SET name=coalesce(?,name),sort_order=coalesce(?,sort_order),updated_at=?
    WHERE id=? AND user_id=? RETURNING id,name,sort_order AS sortOrder`
      )
      .bind(name || null, body.sortOrder ?? null, stamp, id, uid)
      .first()
    return jsonResp({ collection: updated })
  },
  bookmarkPolicy
)

export const divisionDrafts = endpoint(
  'PUT DELETE',
  async ({ db, uid, params, body, stamp, method }) => {
    const key = params.key
    const version = body.expectedVersion
    const post = body.postId ?? null
    if (typeof key !== 'string' || !/^[a-zA-Z0-9:._-]{1,180}$/.test(key)) return invalid()
    if (method === 'DELETE') {
      const r = await db
        .prepare(`DELETE FROM post_drafts WHERE user_id=?1 AND draft_key=?2 AND (?3 IS NULL OR version=?3)`)
        .bind(uid, key, version ?? null)
        .run()
      return r.meta.changes || version == null
        ? jsonResp({ ok: true })
        : fail(409, 'version_conflict', '다른 버전의 초안입니다.')
    }
    if (
      !Number.isInteger(version) ||
      version < 0 ||
      !Number.isInteger(body.baseVersion ?? 0) ||
      !body.body ||
      typeof body.body !== 'object' ||
      Array.isArray(body.body)
    )
      return invalid()
    if (
      post &&
      (!validId(post) ||
        !(await db
          .prepare("SELECT 1 FROM posts WHERE id=? AND author_id=? AND status!='deleted'")
          .bind(post, uid)
          .first()))
    )
      return missing()
    const args = [uid, key, post, body.baseVersion ?? 0, JSON.stringify(body.body), stamp]
    const result =
      version === 0
        ? await db
            .prepare(
              `INSERT OR IGNORE INTO post_drafts(user_id,draft_key,post_id,base_version,body_json,updated_at)
        VALUES (?,?,?,?,?,?)`
            )
            .bind(...args)
            .run()
        : await db
            .prepare(
              `UPDATE post_drafts SET post_id=?3,base_version=?4,body_json=?5,updated_at=?6,version=version+1
        WHERE user_id=?1 AND draft_key=?2 AND version=?7`
            )
            .bind(...args, version)
            .run()
    if (result.meta.changes) return jsonResp({ draft: { key, version: version + 1, updatedAt: stamp } })
    const row = await db
      .prepare('SELECT version,body_json FROM post_drafts WHERE user_id=? AND draft_key=?')
      .bind(uid, key)
      .first()
    return jsonResp(
      {
        error: { code: 'version_conflict', message: '다른 기기에서 수정한 초안입니다.' },
        draft: row ? { key, version: row.version, body: JSON.parse(row.body_json) } : null
      },
      409
    )
  },
  { rank: 10, bucket: 'drafts', limit: 30, bytes: 256 * 1024 }
)
