import {
  authLogout, DELEGATABLE, fail, formatProfileDraft, formatUser, isAuthEnabled, isAutoNickname,
  isoAt, jsonResp, masterSlot, membershipSession, POLICY_VERSION, rateLimit, readIdentity,
  readJsonBody, requireSameOrigin, sanitizeDisplayName, sanitizeNickname, sessionValues,
  sha256B64u, sweepExpired, validateSchoolFields
} from './auth.mjs'
import { searchNeisSchools } from './neis.mjs'

const DAY = 86_400_000
const conflict = () => fail(409,'changed','이미 처리되었거나 상태가 변경되었습니다. 현재 상태를 다시 확인해 주십시오.')
const forbidden = () => fail(403,'forbidden','이 작업을 수행할 권한이 없습니다.')
const expired = () => fail(401,'expired','같은 Google 계정으로 다시 로그인해 주십시오.')
const rowOf = result => result?.results?.[0]

async function apply(context, session, body, now) {
  const {env,request} = context
  const db = env.APP_DB
  if (body.acceptTerms !== true || body.acceptPrivacy !== true ||
      body.termsVersion !== POLICY_VERSION || body.privacyVersion !== POLICY_VERSION) {
    return fail(422,'consent','현재 이용약관과 개인정보 수집·이용 내용을 확인해 주십시오.')
  }
  if (session && session.row.membership !== 'rejected') return jsonResp({ ok:true, duplicate:true })
  if (session) {
    const row = await db.prepare(`UPDATE memberships SET status='pending',round=round+1,version=version+1,
        applied_at=?2,expires_at=?3,terms_version=?4,privacy_version=?4,decided_at=NULL,reason='',actor_id=NULL,decision_id=NULL
      WHERE user_id=?1 AND status='rejected' AND round=1 AND version=?5 AND expires_at>?2 RETURNING version`)
      .bind(session.row.id,isoAt(now),isoAt(now+30*DAY),POLICY_VERSION,body.version ?? -1).first()
    return row ? jsonResp({ok:true}) : conflict()
  }
  const identity = await readIdentity(request,env,now)
  if (!identity) return expired()
  const { subject, email, token_hash } = identity
  const slot = await masterSlot(env,email)
  const old = await db.prepare(`SELECT id,status,role_id FROM users WHERE auth_provider='google'
    AND auth_subject=?1 AND email=?2`).bind(subject,email).first()
  if (old && old.status !== 'active') return forbidden()
  const id = old?.id || crypto.randomUUID()
  const token = await sessionValues(env,request,now)
  const stamp = isoAt(now)
  const nickname = '교사_' + id.slice(0,8)
  const statements = []
  // 임시 신원은 최초 제출 때만 소비합니다. 회원·운영자 연결·세션 교환은 한 트랜잭션입니다.
  if (!old) statements.push(db.prepare(`INSERT INTO users
    (id,email,email_verified,auth_provider,auth_subject,nickname,display_name,created_at,updated_at,last_login_at)
    SELECT ?1,email,1,'google',subject,?2,?2,?3,?3,?3 FROM pending_identities
    WHERE token_hash=?4 AND expires_at>?3`).bind(id,nickname,stamp,token_hash))
  const review = statements.length
  statements.push(db.prepare(`INSERT INTO memberships
      (user_id,status,imported,terms_version,privacy_version,applied_at,decided_at,expires_at)
    SELECT u.id,?2,?3,?4,?4,?5,?6,?7 FROM users u JOIN pending_identities t
      ON t.subject=u.auth_subject AND t.email=u.email
    WHERE u.id=?1 AND u.status='active' AND u.auth_provider='google' AND t.token_hash=?8 AND t.expires_at>?5
    RETURNING user_id`).bind(id,slot?'approved':'pending',old?1:0,POLICY_VERSION,stamp,slot?stamp:null,
      slot?null:isoAt(now+30*DAY),token_hash))
  if (slot) statements.push(db.prepare(`INSERT INTO studio_masters(slot,user_id,subject,bound_at)
    SELECT ?1,?2,subject,?3 FROM pending_identities WHERE token_hash=?4 AND expires_at>?3`)
    .bind(slot,id,stamp,token_hash))
  statements.push(
    db.prepare(`INSERT INTO user_sessions(id,user_id,token_hash,access_scope,expires_at,created_at,last_seen_at)
      SELECT ?1,?2,?3,'limited',?4,?5,?5 FROM pending_identities WHERE token_hash=?6 AND expires_at>?5`)
      .bind(crypto.randomUUID(),id,token.hash,token.expires,stamp,token_hash),
    db.prepare('DELETE FROM pending_identities WHERE subject=?1').bind(subject)
  )
  try {
    const result = await db.batch(statements)
    return rowOf(result[review]) ? jsonResp({ok:true},201,[token.cookie]) : conflict()
  } catch (err) {
    if (/UNIQUE constraint/.test(err.message)) return conflict()
    throw err
  }
}

async function enter(context,session,body,now,selectLevel) {
  if (!session) return expired()
  const {row,tokenHash} = session
  if (row.membership !== 'approved') return forbidden()
  if (selectLevel && body.level !== 'expert') return fail(422,'level','현재는 전문가 과정만 선택할 수 있습니다.')
  if (session.ready) return jsonResp({ok:true,stage:'ready'})
  if (!selectLevel && !row.level_selected_at) return jsonResp({ok:true,stage:'level'})
  const {env,request} = context
  const db = env.APP_DB
  const token = await sessionValues(env,request,now)
  const statements = []
  if (selectLevel) statements.push(db.prepare(`INSERT INTO user_state(user_id,level,level_selected_at,updated_at)
    SELECT user_id,'expert',?2,?3 FROM memberships WHERE user_id=?1 AND status='approved'
      AND EXISTS (SELECT 1 FROM user_sessions WHERE token_hash=?4 AND user_id=?1 AND revoked_at IS NULL AND expires_at>?2)
    ON CONFLICT(user_id) DO UPDATE SET level='expert',level_selected_at=excluded.level_selected_at,
      updated_at=excluded.updated_at,version=user_state.version+1 WHERE user_state.level_selected_at IS NULL`)
      .bind(row.id,isoAt(now),now,tokenHash))
  statements.push(db.prepare(`UPDATE user_sessions SET access_scope='guide',token_hash=?3,last_seen_at=?4,expires_at=?5
    WHERE user_id=?1 AND token_hash=?2 AND access_scope='limited' AND revoked_at IS NULL AND expires_at>?4
      AND EXISTS(SELECT 1 FROM memberships m JOIN user_state a ON a.user_id=m.user_id
        WHERE m.user_id=?1 AND m.status='approved' AND a.level='expert' AND a.level_selected_at IS NOT NULL)
    RETURNING id`).bind(row.id,tokenHash,token.hash,isoAt(now),token.expires),
    db.prepare(`DELETE FROM user_sessions WHERE user_id=?1 AND access_scope!='guide'
      AND EXISTS(SELECT 1 FROM user_sessions WHERE token_hash=?2)`).bind(row.id,token.hash))
  const result = await db.batch(statements)
  return rowOf(result.at(-2)) ? jsonResp({ok:true,stage:'ready'},200,[token.cookie]) : conflict()
}

const transitions = {
  approve:['pending','approved','member:approve',''],
  reject:['pending','rejected','member:approve','unverified'],
  suspend:['approved','suspended','member:manage_status','review'],
  restore:['suspended','approved','member:manage_status','']
}
const roleGrade = "CASE WHEN u.role_id IN ('admin','moderator') THEN 'admin' WHEN u.role_id IN ('division','verified_teacher') THEN 'division' ELSE 'guest' END"
const grantList = `(SELECT json_group_array(permission_id) FROM
  (SELECT permission_id FROM studio_admin_grants g WHERE g.user_id=u.id ORDER BY permission_id))`
const fields = `u.id,u.email,u.nickname,u.display_name AS displayName,
  u.school_name AS schoolName,u.school_office_name AS schoolOfficeName,
  u.school_kind AS schoolKind,u.school_level AS schoolLevel,u.school_source AS schoolSource,
  m.status,m.version,m.applied_at AS appliedAt,m.decided_at AS decidedAt,m.reason,
  ${roleGrade} AS grade,${grantList} AS grants`
const reviewable = session => `FROM memberships m JOIN users u ON u.id=m.user_id
  WHERE u.status='active' AND NOT EXISTS(SELECT 1 FROM studio_masters b WHERE b.user_id=m.user_id)
  ${session.isMaster?'':"AND u.role_id IN ('member','division')"}`

function present(row,session,detail=false) {
  if (!row) return null
  const reveal = detail && (session.isMaster || (row.status==='pending' && session.permissions.has('member:approve')))
  return {...row,
    displayName: isAutoNickname(row.displayName) ? '' : (row.displayName || ''),
    grants:session.isMaster?JSON.parse(row.grants):[],
    email:reveal ? row.email : row.email.slice(0,1)+'***@'+row.email.split('@').pop()}
}
async function getMember(db,id,stamp,session) {
  const row = await db.prepare(`SELECT ${fields} ${reviewable(session)} AND u.id=?1 AND (m.expires_at IS NULL OR m.expires_at>?2)`)
    .bind(id,stamp).first()
  return present(row,session,true)
}
async function members(db,url,stamp,id,session) {
  if (id) {
    const member = await getMember(db,id,stamp,session)
    if (!member) return fail(404,'missing','신청을 찾을 수 없습니다.')
    const history = session.permissions.has('admin:view_audit') ?
      (await db.prepare(`SELECT action,created_at AS at,reason,json_extract(before_json,'$.grade') AS previousGrade,
       json_extract(after_json,'$.grade') AS grade,json_extract(after_json,'$.grants') AS grants FROM admin_audit_logs
       WHERE target_type='user' AND target_id=?1 AND action IN ('approve','reject','suspend','restore','grade')
       ORDER BY created_at DESC,rowid DESC LIMIT 20`).bind(id).all()).results.map(h=>({...h,grants:JSON.parse(h.grants||'[]')})) : []
    return jsonResp({ member, history })
  }
  const status = url.searchParams.get('status') || 'pending'
  const cursor = url.searchParams.get('cursor') || '|'
  const [at, after] = cursor.split('|')
  if (!['pending','approved','rejected','suspended'].includes(status) ||
      !/^(?:\||[\d:T.Z-]{20,24}\|[a-zA-Z0-9_-]{1,64})$/.test(cursor)) return fail(400,'query','필터를 확인해 주십시오.')
  const where = reviewable(session) + ' AND m.status=?1 AND (m.expires_at IS NULL OR m.expires_at>?2)'
  const [count,rows] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n '+where).bind(status,stamp),
    db.prepare(`SELECT ${fields} ${where} AND (m.applied_at,u.id)>(?3,?4)
      ORDER BY m.applied_at,u.id LIMIT 21`).bind(status,stamp,at,after)
  ])
  const list = rows.results.slice(0,20)
  const last = list.at(-1)
  return jsonResp({members:list.map(m=>present(m,session)),
    total:rowOf(count).n,nextCursor:rows.results.length>20?last.appliedAt+'|'+last.id:null})
}

function validChange(version,key) {
  return Number.isSafeInteger(version) && version>0 && typeof key==='string' && /^[a-zA-Z0-9_-]{12,80}$/.test(key)
}

// SQL 안에서 세션과 버전을 다시 검사하고, 같은 키를 다른 요청에 재사용할 수 없게 합니다.
async function changeGrade(env,session,id,body,now) {
  if (!session.isMaster || !session.permissions.has('member:manage_role') || id===session.row.id) return forbidden()
  const {grade,grants,version,decisionId} = body
  if (!validChange(version,decisionId) || !['guest','division','admin'].includes(grade) ||
      !Array.isArray(grants) || grants.length>DELEGATABLE.length || grants.some(p=>!DELEGATABLE.includes(p)) ||
      (grade==='admin') !== Boolean(grants.length) || new Set(grants).size!==grants.length) {
    return fail(422,'grade','등급과 관리자에게 맡길 기능을 확인해 주십시오.')
  }
  const db = env.APP_DB, stamp = isoAt(now), assigned = JSON.stringify([...grants].sort())
  const change = await db.prepare(`INSERT INTO admin_audit_logs
    (id,actor_user_id,action,target_type,target_id,created_at,before_json,after_json)
    SELECT ?1,?2,'grade','user',u.id,?3,
      json_object('grade',${roleGrade},'grants',json(${grantList}),'version',m.version),
      json_object('grade',?4,'grants',json(?5),'version',m.version+1)
    ${reviewable(session)} AND u.id=?6 AND m.status='approved' AND m.version=?7
      AND NOT EXISTS(SELECT 1 FROM admin_audit_logs WHERE id=?1)
      AND EXISTS(SELECT 1 FROM studio_masters b JOIN users a ON a.id=b.user_id AND b.subject=a.auth_subject
        JOIN admin_profiles p ON p.user_id=a.id JOIN memberships am ON am.user_id=a.id
        JOIN user_sessions s ON s.user_id=a.id JOIN role_permissions r ON r.role_id=a.role_id
        WHERE b.slot=?8 AND a.id=?2 AND a.email=?9 AND a.role_id='super_admin' AND a.status='active'
          AND am.status='approved' AND p.is_active=1 AND s.token_hash=?10 AND s.access_scope='guide'
          AND s.revoked_at IS NULL AND s.expires_at>?3 AND r.permission_id='member:manage_role')
    RETURNING id`).bind(decisionId,session.row.id,stamp,grade,assigned,id,version,session.row.master_slot,
      session.row.email,session.tokenHash).first()
  if (!change) {
    const prior = await db.prepare(`SELECT id FROM admin_audit_logs WHERE id=?1 AND actor_user_id=?2
      AND action='grade' AND target_type='user' AND target_id=?3 AND json_extract(before_json,'$.version')=?4
      AND json_extract(after_json,'$.grade')=?5 AND json_extract(after_json,'$.grants')=?6`)
      .bind(decisionId,session.row.id,id,version,grade,assigned).first()
    if (!prior) return conflict()
  }
  return jsonResp({member:await getMember(db,id,stamp,session),duplicate:!change})
}

async function decide(env,session,id,body,now) {
  const {action,version,decisionId} = body
  if (!Object.hasOwn(transitions,action) || typeof action !== 'string' || !validChange(version,decisionId)) {
    return fail(400,'decision','결정과 신청 버전을 확인해 주십시오.')
  }
  const [before,after,permission,reason] = transitions[action]
  if (!session.permissions.has(permission) || id === session.row.id) return forbidden()
  if ((body.reason || '') !== reason) return fail(422,'reason','처리 사유가 올바르지 않습니다.')
  const db = env.APP_DB
  const stamp = isoAt(now)
  // 운영자 세션, 등록, 역할, 권한과 대상 상태를 쓰기 시점에 다시 확인합니다.
  const result = await db.prepare(`UPDATE memberships SET status=?2,actor_id=?3,decision_id=?4,reason=?5,
      version=version+1,decided_at=?6,expires_at=?7
    WHERE user_id=?1 AND status=?8 AND version=?9 AND (expires_at IS NULL OR expires_at>?6)
      AND NOT EXISTS(SELECT 1 FROM studio_masters WHERE user_id=?1)
      AND NOT EXISTS(SELECT 1 FROM admin_audit_logs WHERE id=?4)
      AND EXISTS(SELECT 1 FROM users u JOIN memberships m ON m.user_id=u.id
        JOIN user_sessions s ON s.user_id=u.id
        WHERE u.id=?3 AND u.status='active' AND u.email=?10 AND m.status='approved'
          AND s.token_hash=?12 AND s.access_scope='guide' AND s.expires_at>?6 AND s.revoked_at IS NULL
          AND ((u.role_id='super_admin' AND EXISTS(
            SELECT 1 FROM studio_masters b JOIN admin_profiles p ON p.user_id=b.user_id
            JOIN role_permissions r ON r.role_id=u.role_id
            WHERE b.user_id=u.id AND b.subject=u.auth_subject AND b.slot=?11 AND p.is_active=1 AND r.permission_id=?13))
          OR (u.role_id='admin' AND EXISTS(
            SELECT 1 FROM studio_admin_grants g WHERE g.user_id=u.id AND g.permission_id=?13)
            AND EXISTS(SELECT 1 FROM users target WHERE target.id=?1 AND target.role_id IN ('member','division')))))
    RETURNING user_id`).bind(id,after,session.row.id,decisionId,reason,stamp,action==='reject'?isoAt(now+14*DAY):null,
      before,version,session.row.email,session.row.master_slot,session.tokenHash,permission).first()
  if (!result) {
    const prior = await db.prepare(`SELECT action FROM admin_audit_logs WHERE id=?1 AND actor_user_id=?2 AND
      target_type='user' AND target_id=?3 AND action=?4 AND reason=?5 AND json_extract(before_json,'$.version')=?6`)
      .bind(decisionId,session.row.id,id,action,reason,version).first()
    if (!prior) return conflict()
  }
  return jsonResp({member:await getMember(db,id,stamp,session),duplicate:!result})
}

async function onboardingSchools(context, session, url, now, opts) {
  if (!session) return expired()
  if (session.row.membership === 'suspended') return forbidden()
  const db = context.env.APP_DB
  const limited = await rateLimit(db, 'onboarding:schools', await sha256B64u(session.row.id), now, 30, 60000)
  if (limited) return limited
  const q = url.searchParams.get('q') || ''
  const office = url.searchParams.get('office') || ''
  const result = await searchNeisSchools({
    env: context.env,
    q,
    office,
    fetchImpl: opts.fetch ?? fetch,
    waitUntil: typeof context.waitUntil === 'function' ? p => context.waitUntil(p) : null
  })
  return jsonResp(result)
}

async function onboardingNickname(context, session, url, now) {
  if (!session) return expired()
  if (session.row.membership === 'suspended') return forbidden()
  const db = context.env.APP_DB
  const limited = await rateLimit(db, 'onboarding:nickname', await sha256B64u(session.row.id), now, 60, 60000)
  if (limited) return limited
  const raw = url.searchParams.get('value') || ''
  const cleaned = sanitizeNickname(raw)
  if (!cleaned) {
    return jsonResp({ available: false, code: 'invalid', message: '닉네임은 2자 이상 24자 이하로 입력해 주세요.' })
  }
  if (isAutoNickname(cleaned)) {
    return jsonResp({ available: false, code: 'auto_reserved', message: '직접 사용할 닉네임을 입력해 주세요.' })
  }
  if (cleaned === session.row.nickname) {
    return jsonResp({ available: true, code: 'own' })
  }
  const dup = await db.prepare('SELECT id FROM users WHERE nickname = ?1 AND id != ?2')
    .bind(cleaned, session.row.id).first()
  if (dup) {
    return jsonResp({ available: false, code: 'taken', message: '이미 사용 중인 닉네임입니다.' })
  }
  return jsonResp({ available: true, code: 'ok' })
}

async function onboardingProfile(context, session, body, now) {
  if (!session) return expired()
  if (!['pending', 'approved'].includes(session.row.membership)) return forbidden()
  const db = context.env.APP_DB
  const limited = await rateLimit(db, 'onboarding:profile', await sha256B64u(session.row.id), now, 20, 60000)
  if (limited) return limited

  const rawName = 'name' in body ? body.name : (isAutoNickname(session.row.display_name) ? '' : session.row.display_name)
  if (typeof rawName !== 'string') return fail(400, 'invalid_name', '이름을 확인해 주세요.')
  const nextName = sanitizeDisplayName(rawName, 24)
  if (nextName.length < 2 || isAutoNickname(nextName)) {
    return fail(422, 'invalid_name', '이름은 2자 이상 24자 이하로 입력해 주세요.')
  }

  const rawNick = 'nickname' in body ? body.nickname : session.row.nickname
  const nextNickname = sanitizeNickname(rawNick)
  if (!nextNickname || isAutoNickname(nextNickname)) {
    return fail(422, 'invalid_nickname', '닉네임은 2자 이상 24자 이하로 입력해 주세요.')
  }

  let nextJobTitle = session.row.job_title ?? '수업 게임 제작자'
  if ('role' in body) {
    if (typeof body.role !== 'string') return fail(400, 'invalid_role', '한 줄 소개 형식을 확인해 주세요.')
    const cleanedRole = sanitizeDisplayName(body.role, 48)
    nextJobTitle = cleanedRole || '수업 게임 제작자'
  }

  const schoolCheck = validateSchoolFields(body, session.row, { requireSchool: true })
  if (!schoolCheck.ok) return fail(schoolCheck.status, schoolCheck.code, schoolCheck.message)

  const stamp = isoAt(now)
  const completedAt = session.row.profile_completed_at || stamp
  try {
    if (nextNickname !== session.row.nickname) {
      const dup = await db.prepare('SELECT id FROM users WHERE nickname = ?1 AND id != ?2')
        .bind(nextNickname, session.row.id).first()
      if (dup) return fail(409, 'nickname_taken', '이미 사용 중인 닉네임입니다. 다른 닉네임을 입력해 주세요.')
    }
    await db.prepare(`
      UPDATE users
      SET display_name = ?1, nickname = ?2, job_title = ?3,
          school_level = ?4, school_name = ?5, school_code = ?6,
          school_office_code = ?7, school_office_name = ?8,
          school_kind = ?9, school_source = ?10,
          profile_completed_at = COALESCE(profile_completed_at, ?11),
          updated_at = ?12
      WHERE id = ?13 AND status = 'active'
    `).bind(
      nextName, nextNickname, nextJobTitle,
      schoolCheck.school_level, schoolCheck.school_name, schoolCheck.school_code,
      schoolCheck.school_office_code, schoolCheck.school_office_name,
      schoolCheck.school_kind, schoolCheck.school_source,
      completedAt, stamp, session.row.id
    ).run()

    const updatedRow = {
      ...session.row,
      display_name: nextName,
      nickname: nextNickname,
      job_title: nextJobTitle,
      school_level: schoolCheck.school_level,
      school_name: schoolCheck.school_name,
      school_code: schoolCheck.school_code,
      school_office_code: schoolCheck.school_office_code,
      school_office_name: schoolCheck.school_office_name,
      school_kind: schoolCheck.school_kind,
      school_source: schoolCheck.school_source,
      profile_completed_at: completedAt,
      updated_at: stamp
    }
    return jsonResp({
      ok: true,
      profileCompleted: true,
      profileDraft: formatProfileDraft(updatedRow),
      ...(session.ready ? { user: formatUser(updatedRow, session.permissionList) } : {})
    })
  } catch (err) {
    if (/UNIQUE constraint/i.test(String(err?.message || ''))) {
      return fail(409, 'nickname_taken', '이미 사용 중인 닉네임입니다. 다른 닉네임을 입력해 주세요.')
    }
    throw err
  }
}

export async function handleMembership(context, opts={}) {
  const {request,env} = context
  const now = opts.now ?? Date.now()
  const url = new URL(request.url)
  const admin = url.pathname.match(/^\/api\/admin\/members(?:\/([a-zA-Z0-9_-]{1,64})(\/decision|\/grade)?)?$/)
  const onboardingGet = url.pathname === '/api/onboarding/schools' || url.pathname === '/api/onboarding/nickname'
  const get = Boolean((admin && !admin[2]) || onboardingGet)
  if (request.method !== (get?'GET':'POST')) return fail(405,'method','지원하지 않는 요청입니다.')
  if (!requireSameOrigin(request,url,Boolean(get))) return forbidden()
  if (!isAuthEnabled(env)) return fail(503,'unavailable','가입 서비스를 준비하고 있습니다.')
  try {
    const session = await membershipSession(request,env,now)
    if (admin && !session?.canAdmin) return session ? forbidden() : expired()
    if (url.pathname === '/api/onboarding/schools') return await onboardingSchools(context, session, url, now, opts)
    if (url.pathname === '/api/onboarding/nickname') return await onboardingNickname(context, session, url, now)
    if (get) {
      await sweepExpired(env.APP_DB,now)
      return await members(env.APP_DB,url,isoAt(now),admin[1],session)
    }
    const body = await readJsonBody(request,8192)
    if (body instanceof Response) return body
    if (admin?.[2]==='/grade') return await changeGrade(env,session,admin[1],body,now)
    if (admin) return await decide(env,session,admin[1],body,now)
    switch(url.pathname) {
      case '/api/membership/apply': return await apply(context,session,body,now)
      case '/api/membership/cancel': {
        if (!session) return expired()
        const deleted = await env.APP_DB.prepare(`DELETE FROM memberships WHERE user_id=?1 AND status='pending'
          AND version=?2 RETURNING user_id`).bind(session.row.id,body.version ?? -1).first()
        if (!deleted) return conflict()
        return await authLogout(context)
      }
      case '/api/membership/continue': return await enter(context,session,body,now,false)
      case '/api/onboarding/level': return await enter(context,session,body,now,true)
      case '/api/onboarding/profile': return await onboardingProfile(context,session,body,now)
      default: return fail(404,'path','올바른 경로가 아닙니다.')
    }
  } catch {
    return fail(503,'unavailable','처리 결과를 확인할 수 없습니다. 상태를 새로 확인해 주십시오.')
  }
}
