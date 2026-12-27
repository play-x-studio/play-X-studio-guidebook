import { canRemoveAdmin, endpoint, fail, hasPermission, jsonResp, ROLE_RANKS } from './auth.mjs'
import { REJECTION_REASONS } from './division-boards.mjs'
import { bumpCatalogRevision } from './division-content.mjs'

const invalid = () => fail(400, 'invalid', '처리할 항목과 값을 확인해 주십시오.')
const missing = () => fail(404, 'not_found', '대상을 찾을 수 없습니다.')
const forbidden = () => fail(403, 'forbidden', '권한이 없습니다.')
const conflict = (code = 'version_conflict') => fail(409, code, '이미 처리되었거나 상태가 바뀌었습니다.')
const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const note = (body) =>
  String(body.reviewNote ?? body.handledNote ?? body.note ?? body.reason ?? '')
    .trim()
    .slice(0, 500)
const admin = (methods, permission, handler) =>
  endpoint(methods, handler, { rank: 50, permission, bucket: 'admin.' + permission, bytes: 16384 })

function decision(body) {
  const choice = body.action ?? body.decision ?? body.status
  if (['approved', 'approve'].includes(choice)) return 'approved'
  if (['rejected', 'reject'].includes(choice)) return 'rejected'
  return null
}

export const adminApprovals = admin('GET POST', 'member:approve', async ({ db, method, uid, url, params, body, stamp }) => {
  if (method === 'GET') {
    const filter = url.searchParams.get('filter') ?? url.searchParams.get('status') ?? 'submitted'
    const filters = {
      pending: "a.status='submitted'",
      submitted: "a.status='submitted'",
      approved: "a.status='approved'",
      rejected: "a.status='rejected'",
      all: '1',
      legacy: "a.status='submitted' AND u.created_at < f.value",
      google: "a.status='submitted' AND u.auth_provider='google' AND u.auth_subject IS NOT NULL"
    }
    if (!Object.hasOwn(filters, filter)) return invalid()
    const rows = await db
      .prepare(
        `SELECT a.id,a.user_id AS userId,a.status,a.school_level AS schoolLevel,
      a.subject_grade AS subjectGrade,a.purpose,a.rules_version AS rulesVersion,a.review_note AS reviewNote,
      a.created_at AS createdAt,a.reviewed_at AS reviewedAt,a.source,u.nickname,u.auth_provider AS authProvider,
      u.created_at<f.value AS isLegacyMember,u.auth_provider='google' AND u.auth_subject IS NOT NULL AS googleLinked
      FROM approval_requests a JOIN users u ON a.user_id=u.id
      LEFT JOIN system_flags f ON f.key='division_cutover_at'
      WHERE ${filters[filter]} ORDER BY a.created_at,a.rowid LIMIT 100`
      )
      .all()
    return jsonResp({ items: rows.results })
  }
  const ids = body.ids ?? body.requestIds ?? [params.id ?? body.id ?? body.approvalId ?? body.requestId]
  const status = decision(body)
  if (
    !status ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 50 ||
    !ids.every(validId) ||
    new Set(ids).size !== ids.length
  )
    return invalid()
  const keys = JSON.stringify(ids)
  if (
    await db
      .prepare('SELECT 1 FROM approval_requests WHERE user_id=? AND id IN (SELECT value FROM json_each(?))')
      .bind(uid, keys)
      .first()
  )
    return forbidden()
  const token = crypto.randomUUID()
  // 전체 선택이 여전히 유효할 때만 한 번에 결정합니다. 후속 쓰기도 같은 결정에만 연결합니다.
  const eligible = `SELECT a.id FROM approval_requests a JOIN users u ON u.id=a.user_id
    WHERE a.id IN (SELECT value FROM json_each(?1)) AND a.status='submitted' AND a.user_id!=?2
    AND u.role_id='pending' AND u.status='active'`
  const [changed] = await db.batch([
    db
      .prepare(
        `WITH eligible AS MATERIALIZED (${eligible})
      UPDATE approval_requests SET status=?3,reviewed_by=?2,review_note=?4,decision_id=?5,reviewed_at=?6
      WHERE id IN (SELECT id FROM eligible) AND (SELECT count(*) FROM eligible)=json_array_length(?1)`
      )
      .bind(keys, uid, status, note(body), token, stamp),
    db
      .prepare(
        `UPDATE users SET role_id='member',approved_at=?1,approval_source='self',updated_at=?1
      WHERE role_id='pending' AND EXISTS(SELECT 1 FROM approval_requests a WHERE a.user_id=users.id
        AND a.decision_id=?2 AND a.status='approved')`
      )
      .bind(stamp, token),
    db
      .prepare(
        `INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at)
      SELECT decision_id||':'||id,reviewed_by,'approval.'||status,'user',user_id,review_note,reviewed_at
      FROM approval_requests WHERE decision_id=?`
      )
      .bind(token),
    db
      .prepare(
        `INSERT INTO notifications(id,user_id,kind,ref_type,ref_id,actor_id,event_key,payload_json,created_at,last_event_at)
      SELECT decision_id||':'||id,user_id,'approval','approval',id,reviewed_by,'approval:'||id,
      json_object('status',status,'title',CASE status WHEN 'approved' THEN '회원 승인 완료' ELSE '회원 승인 반려' END,
        'message',review_note),reviewed_at,reviewed_at FROM approval_requests WHERE decision_id=?`
      )
      .bind(token)
  ])
  return changed.meta.changes
    ? jsonResp({ ok: true, processed: changed.meta.changes, ids })
    : conflict('approval_already_decided')
})

function revision(r) {
  return (
    r && {
      postId: r.post_id,
      version: r.version,
      baseVersion: r.base_version,
      title: r.title,
      category: r.category,
      content: r.content,
      contentFormat: r.content_format,
      contentJson: r.content_json ? JSON.parse(r.content_json) : null,
      meta: JSON.parse(r.meta_json),
      attachmentIds: JSON.parse(r.attachment_ids_json),
      reviewStatus: r.review_status,
      reasonCode: r.reason_code,
      reviewNote: r.review_note,
      submittedAt: r.submitted_at,
      reviewedAt: r.reviewed_at
    }
  )
}

export const adminReviews = admin(
  'GET POST',
  'content:review',
  async ({ db, method, uid, url, params, body, stamp, now }) => {
    if (method === 'GET' && !params.id) {
      const status = url.searchParams.get('status') ?? 'pending'
      if (!['pending', 'approved', 'rejected'].includes(status)) return invalid()
      const rows = await db
        .prepare(
          `SELECT p.id,p.id AS postId,p.board_id AS boardId,r.title,r.version,r.category,
      r.review_status AS reviewStatus,r.submitted_at AS submittedAt,u.nickname,p.author_id AS authorId
      FROM post_revisions r JOIN posts p ON p.id=r.post_id JOIN users u ON u.id=p.author_id
      WHERE r.review_status=? AND p.status!='deleted' ORDER BY r.submitted_at,p.id LIMIT 100`
        )
        .bind(status)
        .all()
      return jsonResp({ items: rows.results })
    }
    const id = params.id ?? body.postId ?? body.id
    if (!validId(id)) return invalid()
    if (method === 'GET') {
      const [approved, submitted] = await db.batch(
        ['approved', 'pending'].map((status) =>
          db
            .prepare(
              `SELECT r.* FROM post_revisions r
      JOIN posts p ON p.id=r.post_id WHERE r.post_id=? AND p.status!='deleted' AND r.review_status=?
      ORDER BY r.version DESC LIMIT 1`
            )
            .bind(id, status)
        )
      )
      if (!submitted.results.length) return missing()
      const approvedRev = revision(approved.results[0] ?? null)
      const submittedRev = revision(submitted.results[0])
      const allAttIds = [...new Set([...(approvedRev?.attachmentIds || []), ...(submittedRev?.attachmentIds || [])])]
      let attMap = {}
      if (allAttIds.length) {
        const aRows = await db.prepare(`SELECT id, original_name AS originalName, mime_type AS mimeType, size_bytes AS sizeBytes, kind, purpose
          FROM post_attachments WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(allAttIds)).all()
        attMap = Object.fromEntries(aRows.results.map(a => [a.id, { ...a, url: `/api/media/${a.id}` }]))
      }
      return jsonResp({ approved: approvedRev, submitted: submittedRev, attachments: attMap })
    }
    const status = decision(body)
    const version = body.version ?? body.expectedVersion
    const reason = status === 'rejected' ? body.reasonCode : ''
    if (
      !status ||
      !Number.isInteger(version) ||
      (status === 'rejected' && (!Object.hasOwn(REJECTION_REASONS, reason) || (reason === 'other' && !note(body))))
    )
      return invalid()
    const token = crypto.randomUUID()
    const won = 'EXISTS(SELECT 1 FROM post_revisions WHERE decision_id=?1 AND post_id=?2)'
    const [changed] = await db.batch([
      db
        .prepare(
          `UPDATE post_revisions SET review_status=?1,reason_code=?2,review_note=?3,reviewed_by=?4,reviewed_at=?5,decision_id=?6
      WHERE post_id=?7 AND version=?8 AND review_status='pending' AND EXISTS(
        SELECT 1 FROM posts p WHERE p.id=post_id AND p.status IN ('draft','published') AND p.author_id!=?4
          AND (base_version IS NULL OR p.version=base_version))`
        )
        .bind(status, reason, note(body), uid, stamp, token, id, version),
      ...(status === 'approved'
        ? [
            db
              .prepare(
                `UPDATE posts AS p SET title=r.title,category=r.category,content=r.content,content_format=r.content_format,
        content_json=r.content_json,tags_json=coalesce(json_extract(r.meta_json,'$.tags'),p.tags_json),
        content_edited_at=CASE WHEN p.content<>r.content THEN ?3 ELSE p.content_edited_at END,
        status='published',review_status='approved',active_revision=r.version,version=r.version,updated_at=?3,last_activity_at=?3
        FROM post_revisions AS r WHERE r.decision_id=?1 AND r.post_id=?2 AND p.id=r.post_id`
              )
              .bind(token, id, stamp),
            db
              .prepare(
                `UPDATE post_attachments SET status=CASE WHEN id IN
        (SELECT value FROM json_each((SELECT attachment_ids_json FROM post_revisions WHERE decision_id=?1)))
        THEN 'attached' ELSE 'deleted' END WHERE post_id=?2 AND status!='deleted' AND ${won}`
              )
              .bind(token, id)
          ]
        : [
            db.prepare(`UPDATE posts SET review_status='rejected' WHERE id=?2 AND ${won}`).bind(token, id),
            db
              .prepare(`UPDATE post_attachments SET post_id=NULL WHERE post_id=?2 AND status='pending' AND ${won}`)
              .bind(token, id)
          ]),
      db
        .prepare(
          `INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at)
      SELECT decision_id,reviewed_by,'review.'||review_status,'post',post_id,review_note,reviewed_at
      FROM post_revisions WHERE decision_id=?`
        )
        .bind(token),
      db
        .prepare(
          `INSERT INTO notifications(id,user_id,kind,ref_type,ref_id,actor_id,event_key,payload_json,created_at,last_event_at)
      SELECT r.decision_id,p.author_id,'review','post',p.id,r.reviewed_by,'review:'||r.decision_id,
        json_object('status',r.review_status,'title',CASE r.review_status WHEN 'approved' THEN '게시물 승인' ELSE '게시물 반려' END,
          'reasonCode',r.reason_code,'message',r.review_note),r.reviewed_at,r.reviewed_at
      FROM post_revisions r JOIN posts p ON p.id=r.post_id WHERE r.decision_id=?`
        )
        .bind(token)
    ])
    if (!changed.meta.changes) return conflict('review_already_decided')
    if (status === 'approved') {
      const approvedRow = await db.prepare(`SELECT r.meta_json, r.version, p.board_id, p.author_id FROM post_revisions r
        JOIN posts p ON p.id = r.post_id WHERE r.decision_id = ?1`).bind(token).first()
      let meta = {}
      try { meta = JSON.parse(approvedRow?.meta_json || '{}') } catch {}
      if (approvedRow?.board_id === 'training' && meta.training) {
        const tm = meta.training
        await db.prepare(`INSERT INTO training_materials(post_id, difficulty, duration_min, target_audience, series_key, series_title, sort_index, external_url, updated_at)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
          ON CONFLICT(post_id) DO UPDATE SET difficulty=excluded.difficulty, duration_min=excluded.duration_min,
            target_audience=excluded.target_audience, series_key=excluded.series_key, series_title=excluded.series_title,
            sort_index=excluded.sort_index, external_url=excluded.external_url, updated_at=excluded.updated_at`)
          .bind(id, tm.difficulty || 'basic', tm.durationMin || 0, tm.targetAudience || '', tm.seriesKey || '', tm.seriesTitle || '', tm.sortIndex || 0, tm.externalUrl || '', stamp).run()
      }
      if (approvedRow?.board_id === 'showcase' && meta.game) {
        const g = meta.game
        const prevGc = await db.prepare(`SELECT canonical_url_hash FROM game_contents WHERE post_id = ?1`).bind(id).first()
        const urlChanged = Boolean(g.canonicalUrlHash && prevGc?.canonical_url_hash && prevGc.canonical_url_hash !== g.canonicalUrlHash)
        const stmts = [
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
              id, g.summary || '', g.playUrl || '', g.canonicalUrlHash || '', g.license || 'cc-by-nc-4.0',
              g.thumbAssetId || null, g.safety?.noLogin === false ? 1 : 0, g.safety?.noPii === false ? 1 : 0,
              g.safety?.noAds === false ? 1 : 0, JSON.stringify(g.selfCheck || []), stamp, Number(urlChanged)
            ),
          db.prepare(`DELETE FROM game_facets WHERE post_id = ?1`).bind(id),
          db.prepare(`DELETE FROM game_screenshots WHERE post_id = ?1 AND revision_version = ?2`).bind(id, approvedRow.version)
        ]
        if (g.canonicalUrlHash) {
          stmts.push(
            db.prepare(`DELETE FROM game_url_registry WHERE post_id = ?1`).bind(id),
            db.prepare(`INSERT OR REPLACE INTO game_url_registry(canonical_url_hash, post_id, user_id, created_at) VALUES (?1, ?2, ?3, ?4)`)
              .bind(g.canonicalUrlHash, id, approvedRow.author_id, stamp)
          )
        }
        if (g.facets && typeof g.facets === 'object') {
          for (const [axis, vals] of Object.entries(g.facets)) {
            if (!Array.isArray(vals)) continue
            for (const val of vals) {
              stmts.push(db.prepare(`INSERT OR IGNORE INTO game_facets(post_id, axis, value) VALUES (?1, ?2, ?3)`).bind(id, axis, val))
            }
          }
        }
        if (Array.isArray(g.screenshotIds)) {
          g.screenshotIds.slice(0, 6).forEach((aid, idx) => {
            stmts.push(db.prepare(`INSERT OR REPLACE INTO game_screenshots(post_id, revision_version, slot, asset_id) VALUES (?1, ?2, ?3, ?4)`)
              .bind(id, approvedRow.version, idx + 1, aid))
          })
        }
        await db.batch(stmts)
        await bumpCatalogRevision(db, now)
      }
    }
    return jsonResp({ ok: true, postId: id, version })
  }
)

export const adminReports = admin(
  'GET PATCH',
  'report:resolve',
  async ({ db, method, uid, url, params, body, stamp }) => {
    const id = params.id ?? body.id
    if (method === 'GET') {
      const status = url.searchParams.get('status')
      const rows = await db
        .prepare(
          `SELECT id,target_type AS targetType,target_id AS targetId,reporter_id AS reporterId,
      reason_code AS reasonCode,detail,status,handled_note AS handledNote,created_at AS createdAt,handled_at AS handledAt
      FROM reports WHERE (?1 IS NULL OR id=?1) AND (?2 IS NULL OR status=?2) ORDER BY created_at LIMIT 100`
        )
        .bind(id ?? null, status)
        .all()
      return id
        ? rows.results.length
          ? jsonResp({ report: rows.results[0] })
          : missing()
        : jsonResp({ items: rows.results })
    }
    if (!validId(id) || !['reviewing', 'resolved', 'dismissed'].includes(body.status)) return invalid()
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE reports SET status=?,handled_note=?,handled_by=?,handled_at=? WHERE id=? AND status IN ('open','reviewing')`
        )
        .bind(body.status, note(body), uid, stamp, id),
      db
        .prepare(
          `INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at)
      SELECT ?,?,'report.'||?,'report',?,?,? WHERE changes()=1`
        )
        .bind(crypto.randomUUID(), uid, body.status, id, note(body), stamp)
    ])
    return updated.meta.changes ? jsonResp({ ok: true }) : conflict()
  }
)

export const adminMembers = admin(
  'GET PATCH',
  'member:read_list',
  async ({ db, auth, method, uid, url, params, body, stamp }) => {
    const id = params.id ?? body.id ?? body.userId
    const q = url.searchParams.get('q') ?? ''
    const rows = await db
      .prepare(
        `SELECT u.id,u.nickname,u.role_id AS roleId,u.status,u.created_at AS createdAt,u.approved_at AS approvedAt,
    u.auth_provider AS authProvider,u.auth_provider='google' AND u.auth_subject IS NOT NULL AS googleLinked,
    coalesce(a.is_active,0) AS adminActive FROM users u LEFT JOIN admin_profiles a ON a.user_id=u.id
    WHERE (?1 IS NULL OR u.id=?1) AND instr(lower(u.nickname),lower(?2))>0 ORDER BY u.created_at DESC LIMIT 100`
      )
      .bind(id ?? null, q)
      .all()
    const member = rows.results[0]
    if (id && !member) return missing()
    if (method === 'GET') return id ? jsonResp({ member }) : jsonResp({ items: rows.results })
    if (
      !hasPermission(auth, 'member:manage_role') ||
      !hasPermission(auth, 'member:manage_status') ||
      auth.row.role_id !== 'super_admin'
    )
      return forbidden()
    if (!validId(id) || member.status === 'withdrawn') return invalid()
    const role = body.roleId ?? (body.action === 'approve' ? 'member' : member.roleId)
    const status = body.status ?? member.status
    if (!Object.hasOwn(ROLE_RANKS, role) || !['active', 'suspended'].includes(status)) return invalid()
    if (role === 'verified_teacher' && !member.googleLinked)
      return fail(409, 'google_required', '교사 배지는 Google 연결이 필요합니다.')
    const active = ROLE_RANKS[role] >= 50 && status === 'active' && (body.isActive ?? body.adminActive ?? true)
    const direct = member.roleId === 'pending' && role !== 'pending'
    if (direct && id === uid) return forbidden()
    const token = crypto.randomUUID()
    const guard = 'EXISTS(SELECT 1 FROM admin_audit_logs WHERE id=?1)'
    const protectedChange = role !== 'super_admin' || !active
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE users SET role_id=?1,status=?2,updated_at=?3,suspended_until=NULL,suspend_reason=?4,
      approved_at=CASE WHEN ?5 THEN ?3 WHEN ?1='pending' THEN NULL ELSE approved_at END,
      approval_source=CASE WHEN ?5 THEN 'admin_direct' WHEN ?1='pending' THEN NULL ELSE approval_source END
      WHERE id=?6 AND role_id=?7 AND status=?8 AND (?9=0 OR ${canRemoveAdmin})`
        )
        .bind(
          role,
          status,
          stamp,
          status === 'suspended' ? note(body) : null,
          Number(direct),
          id,
          member.roleId,
          member.status,
          Number(protectedChange)
        ),
      db
        .prepare(
          `INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,before_json,after_json,created_at)
      SELECT ?,?,'member.update','user',?,?,?,?,? WHERE changes()=1`
        )
        .bind(
          token,
          uid,
          id,
          note(body),
          JSON.stringify({ role: member.roleId, status: member.status }),
          JSON.stringify({ role, status, active }),
          stamp
        ),
      db
        .prepare(`UPDATE admin_profiles SET is_active=0,updated_at=?2 WHERE user_id=?3 AND ${guard}`)
        .bind(token, stamp, id),
      ...(active
        ? [
            db
              .prepare(
                `INSERT INTO admin_profiles(user_id,granted_by,granted_at,updated_at)
      SELECT ?2,?3,?4,?4 WHERE ${guard} ON CONFLICT(user_id) DO UPDATE SET
      is_active=1,granted_by=excluded.granted_by,updated_at=excluded.updated_at`
              )
              .bind(token, id, uid, stamp)
          ]
        : []),
      ...(status === 'suspended'
        ? [db.prepare(`DELETE FROM user_sessions WHERE user_id=?2 AND ${guard}`).bind(token, id)]
        : []),
      ...(direct
        ? [
            db
              .prepare(
                `UPDATE approval_requests SET status='approved',source='admin_direct',decision_id=?1,reviewed_by=?2,reviewed_at=?3,
        review_note=?4 WHERE user_id=?5 AND status='submitted' AND ${guard}`
              )
              .bind(token, uid, stamp, note(body), id),
            db
              .prepare(
                `INSERT INTO approval_requests(id,user_id,status,source,decision_id,reviewed_by,created_at,reviewed_at,review_note)
        SELECT ?1,?2,'approved','admin_direct',?1,?3,?4,?4,?5 WHERE ${guard}
        AND NOT EXISTS(SELECT 1 FROM approval_requests WHERE decision_id=?1)`
              )
              .bind(token, id, uid, stamp, note(body)),
            db
              .prepare(
                `INSERT INTO notifications(id,user_id,kind,ref_type,ref_id,actor_id,event_key,payload_json,created_at,last_event_at)
        SELECT ?1,?2,'approval','approval',id,?3,?1,json_object('title','회원 승인 완료','status','approved'),?4,?4
        FROM approval_requests WHERE decision_id=?1`
              )
              .bind(token, id, uid, stamp)
          ]
        : [])
    ])
    if (!updated.meta.changes)
      return conflict(member.roleId === 'super_admin' && protectedChange ? 'last_super_admin' : 'version_conflict')
    return jsonResp({ ok: true, member: { id, roleId: role, status, adminActive: Boolean(active) } })
  }
)

export const adminAudit = admin('GET', 'admin:view_audit', async ({ db, url }) => {
  const rows = await db
    .prepare(
      `SELECT id,actor_user_id AS actorUserId,action,target_type AS targetType,
    target_id AS targetId,reason,created_at AS createdAt,before_json AS beforeJson,after_json AS afterJson
    FROM admin_audit_logs WHERE (?1 IS NULL OR target_id=?1) ORDER BY created_at DESC,rowid DESC LIMIT 100`
    )
    .bind(url.searchParams.get('targetId'))
    .all()
  return jsonResp({ items: rows.results })
})

export const adminSummary = admin('GET', 'member:approve', async ({ db, stamp }) => {
  const [a, m, r, l, rp] = await db.batch([
    db.prepare(`SELECT count(*) AS cnt FROM approval_requests WHERE status='submitted'`),
    db.prepare(`SELECT count(*) AS cnt FROM memberships WHERE status='pending' AND (expires_at IS NULL OR expires_at>?1)`).bind(stamp),
    db.prepare(`SELECT count(*) AS cnt FROM post_revisions pr JOIN posts p ON p.id=pr.post_id WHERE pr.review_status='pending' AND p.status!='deleted'`),
    db.prepare(`SELECT count(DISTINCT glr.post_id) AS cnt FROM game_link_reports glr JOIN game_contents gc ON gc.post_id=glr.post_id AND gc.link_rev=glr.link_rev JOIN posts p ON p.id=glr.post_id WHERE p.status='published' AND gc.link_hidden_at IS NULL`),
    db.prepare(`SELECT count(*) AS cnt FROM reports WHERE status IN ('open','reviewing')`)
  ])
  const legacyApprovals = a.results[0]?.cnt ?? 0
  const membershipPending = m.results[0]?.cnt ?? 0
  return jsonResp({
    counts: {
      approvals: legacyApprovals + membershipPending,
      membershipPending,
      reviews: r.results[0]?.cnt ?? 0,
      links: l.results[0]?.cnt ?? 0,
      reports: rp.results[0]?.cnt ?? 0
    }
  })
})

export const adminLinkReports = admin('GET POST', 'content:review', async ({ db, method, uid, params, body, stamp, now }) => {
  if (method === 'GET') {
    const rows = await db.prepare(`SELECT p.id, p.id AS postId, p.title, p.author_id AS authorId, u.nickname,
        gc.play_url AS playUrl, gc.link_rev AS linkRev, gc.link_status AS linkStatus, gc.broken_at AS brokenAt,
        count(DISTINCT glr.reporter_id) AS reporterCount, max(glr.reported_at) AS lastReportedAt,
        group_concat(DISTINCT glr.reason) AS reasons
      FROM game_link_reports glr
      JOIN game_contents gc ON gc.post_id = glr.post_id AND gc.link_rev = glr.link_rev
      JOIN posts p ON p.id = glr.post_id
      JOIN users u ON u.id = p.author_id
      WHERE p.status = 'published' AND gc.link_hidden_at IS NULL
      GROUP BY p.id
      ORDER BY reporterCount DESC, lastReportedAt DESC LIMIT 100`).all()
    return jsonResp({ items: rows.results })
  }
  const postId = params.id ?? body.postId ?? body.id
  const act = body.decision ?? body.action
  if (!validId(postId) || !['mark_broken', 'hide', 'resolve', 'dismiss'].includes(act)) return invalid()
  const row = await db.prepare(`SELECT p.id, gc.link_rev FROM posts p JOIN game_contents gc ON gc.post_id=p.id WHERE p.id=?1`).bind(postId).first()
  if (!row) return missing()
  const token = crypto.randomUUID()
  if (act === 'mark_broken') {
    await db.batch([
      db.prepare(`UPDATE game_contents SET link_status='broken', broken_at=coalesce(broken_at,?1), updated_at=?1 WHERE post_id=?2`).bind(stamp, postId),
      db.prepare(`INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at) VALUES (?1,?2,'link.mark_broken','post',?3,?4,?5)`).bind(token, uid, postId, note(body), stamp)
    ])
  } else if (act === 'hide') {
    await db.batch([
      db.prepare(`UPDATE game_contents SET link_status='broken', link_hidden_at=?1, updated_at=?1 WHERE post_id=?2`).bind(stamp, postId),
      db.prepare(`UPDATE posts SET status='hidden', version=version+1, updated_at=?1 WHERE id=?2`).bind(stamp, postId),
      db.prepare(`INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at) VALUES (?1,?2,'link.hide','post',?3,?4,?5)`).bind(token, uid, postId, note(body), stamp)
    ])
  } else {
    await db.batch([
      db.prepare(`UPDATE game_contents SET link_status='ok', broken_at=NULL, link_hidden_at=NULL, link_rev=link_rev+1, updated_at=?1 WHERE post_id=?2`).bind(stamp, postId),
      db.prepare(`INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at) VALUES (?1,?2,?3,'post',?4,?5,?6)`).bind(token, uid, 'link.' + act, postId, note(body), stamp)
    ])
  }
  await bumpCatalogRevision(db, now)
  return jsonResp({ ok: true, postId, decision: act })
})

export const adminReportDecision = admin('POST', 'report:resolve', async ({ db, uid, params, body, stamp }) => {
  const id = params.id ?? body.id
  const act = body.decision ?? body.action ?? body.status
  const mapped = act === 'resolve' || act === 'resolved' ? 'resolved' : act === 'dismiss' || act === 'dismissed' ? 'dismissed' : act === 'hide' ? 'resolved' : null
  if (!validId(id) || !mapped) return invalid()
  const rRow = await db.prepare(`SELECT * FROM reports WHERE id=?1 AND status IN ('open','reviewing')`).bind(id).first()
  if (!rRow) return conflict()
  const stmts = [
    db.prepare(`UPDATE reports SET status=?1, handled_note=?2, handled_by=?3, handled_at=?4 WHERE id=?5 AND status IN ('open','reviewing')`)
      .bind(mapped, note(body), uid, stamp, id),
    db.prepare(`INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,created_at) VALUES (?1,?2,?3,'report',?4,?5,?6)`)
      .bind(crypto.randomUUID(), uid, 'report.' + act, id, note(body), stamp)
  ]
  if (act === 'hide') {
    if (rRow.target_type === 'post') stmts.push(db.prepare(`UPDATE posts SET status='hidden', version=version+1, updated_at=?1 WHERE id=?2`).bind(stamp, rRow.target_id))
    else if (rRow.target_type === 'comment') stmts.push(db.prepare(`UPDATE comments SET status='hidden', updated_at=?1 WHERE id=?2`).bind(stamp, rRow.target_id))
  }
  await db.batch(stmts)
  return jsonResp({ ok: true, id, status: mapped })
})
