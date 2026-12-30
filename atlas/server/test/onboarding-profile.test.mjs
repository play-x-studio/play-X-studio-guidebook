import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  authDeleteAccount,
  authGoogleCallback,
  authGoogleStart,
  authMe,
  authProfile,
  clearJwksCache,
  POLICY_VERSION
} from '../auth.mjs'
import { handleMembership } from '../membership.mjs'
import { guard } from '../access.mjs'
import { parseSchoolQuery, schoolLevelFromKind, searchNeisSchools } from '../neis.mjs'
import { createHash } from 'node:crypto'

const ORIGIN = 'https://play-x-studio.pages.dev'
const CLIENT_ID = 'test-client-id.apps.googleusercontent.com'
const CLIENT_SECRET = 'test-client-secret'
const AUTH_SECRET = '0123456789abcdef0123456789abcdef'

class FakeD1 {
  db = new DatabaseSync(':memory:')
  constructor() {
    this.db.exec('PRAGMA foreign_keys = ON;')
    const dir = new URL('../../../migrations/app/', import.meta.url)
    for (const name of readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort()) {
      this.db.exec(readFileSync(new URL(name, dir), 'utf8'))
    }
  }
  prepare(sql) {
    const bind = (...values) => {
      const args = []
      const stmt = this.db.prepare(sql.replace(/\?(\d*)/g, (_, i) => {
        args.push(values[i ? Number(i) - 1 : args.length])
        return '?'
      }))
      const all = () => {
        const results = stmt.all(...args)
        const meta = this.db.prepare('SELECT changes() AS changes').get()
        return { success: true, results, meta }
      }
      return { bind, first: () => stmt.get(...args) ?? null, all, run: all }
    }
    return { bind, first: () => bind().first(), all: () => bind().all(), run: () => bind().run() }
  }
  async batch(commands) {
    this.db.exec('BEGIN')
    try {
      const out = commands.map(q => q.all())
      this.db.exec('COMMIT')
      return out
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
}

function b64u(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input)
  return Buffer.from(bytes).toString('base64url')
}

async function createSigner(kid = 'k1') {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' }
  const signJwt = async payload => {
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }))
    const body = b64u(JSON.stringify(payload))
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`)))
    return `${head}.${body}.${b64u(sig)}`
  }
  return { jwk, signJwt }
}

function extractCookie(res, name = '__Host-px_session') {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('Set-Cookie')].filter(Boolean)
  for (const h of list) {
    if (h.startsWith(name + '=')) return h.split(';')[0]
  }
  return ''
}

function makeEnv(db, extra = {}) {
  return {
    AUTH_ENABLED: '1',
    AUTH_SECRET,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    MASTER_EMAILS: 'master1@example.org,master2@example.org',
    NEIS_API_KEY: 'test-neis-secret-key',
    APP_DB: db,
    ...extra
  }
}

async function googleSignIn(env, signer, { sub, email, intent = 'apply', now }) {
  const startRes = await authGoogleStart({ request: new Request(`${ORIGIN}/api/auth/google?intent=${intent}`), env }, { now })
  const oauthCookie = extractCookie(startRes, '__Host-px_oauth')
  const loc = new URL(startRes.headers.get('Location'))
  const state = loc.searchParams.get('state')
  const nonce = loc.searchParams.get('nonce')
  const idToken = await signer.signJwt({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub,
    email,
    email_verified: true,
    nonce,
    iat: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300
  })
  const fetchImpl = async url => {
    if (String(url).includes('certs')) return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 })
    if (String(url).includes('token')) return new Response(JSON.stringify({ id_token: idToken }), { status: 200 })
    throw Error('unexpected_fetch_' + url)
  }
  const cbRes = await authGoogleCallback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=ok&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: oauthCookie }
    }),
    env
  }, { now, fetch: fetchImpl })
  return extractCookie(cbRes)
}

function apiReq(path, { method = 'GET', cookie = '', body } = {}) {
  const headers = { Origin: ORIGIN }
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  })
}

test('NEIS 검색어 파싱 및 학교종류 → school_level 자동 매핑 검증', () => {
  assert.deepEqual(parseSchoolQuery('서울 중앙초'), { schoolQuery: '중앙초', officeCode: 'B10', areaTokens: [] })
  assert.deepEqual(parseSchoolQuery('수원 중앙초'), { schoolQuery: '중앙초', officeCode: '', areaTokens: ['수원'] })
  assert.deepEqual(parseSchoolQuery('경기 용인 초당초'), { schoolQuery: '초당초', officeCode: 'J10', areaTokens: ['용인'] })
  assert.deepEqual(parseSchoolQuery('용인초당초'), { schoolQuery: '용인초당초', officeCode: '', areaTokens: [] })

  assert.equal(schoolLevelFromKind('초등학교'), 'elementary')
  assert.equal(schoolLevelFromKind('중학교'), 'middle')
  assert.equal(schoolLevelFromKind('고등학교'), 'high')
  assert.equal(schoolLevelFromKind('특수학교'), 'other')
  assert.equal(schoolLevelFromKind('각종학교'), 'other')
  assert.equal(schoolLevelFromKind(''), 'other')
})

test('NEIS 요청 시 Accept: application/json 헤더를 보내지 않아 HTTP 500 회귀를 방지한다', async () => {
  const fetchImpl = async (url, init = {}) => {
    const headers = new Headers(init?.headers || {})
    if ((headers.get('accept') || '').toLowerCase().includes('application/json')) {
      return new Response('Internal Server Error', { status: 500 })
    }
    assert.match(String(url), /Type=json/)
    return new Response(JSON.stringify({
      schoolInfo: [
        { head: [{ list_total_count: 1 }, { RESULT: { CODE: 'INFO-000', MESSAGE: '정상 처리되었습니다.' } }] },
        {
          row: [{
            ATPT_OFCDC_SC_CODE: 'Q10',
            ATPT_OFCDC_SC_NM: '전남광주통합특별시교육청(전남)',
            SD_SCHUL_CODE: '8512038',
            SCHUL_NM: '여수한려초등학교',
            SCHUL_KND_SC_NM: '초등학교',
            ORG_RDNMA: '전라남도 여수시 둔덕동'
          }]
        }
      ]
    }), { status: 200, headers: { 'Content-Type': 'application/json;charset=UTF-8' } })
  }
  const out = await searchNeisSchools({ env: { NEIS_API_KEY: 'valid-key' }, q: '여수한려초', fetchImpl })
  assert.equal(out.ok, true)
  assert.equal(out.items.length, 1)
  assert.equal(out.items[0].name, '여수한려초등학교')
  assert.equal(out.items[0].code, '8512038')
  assert.equal(out.items[0].level, 'elementary')
  assert.equal(out.items[0].officeShort, '전남')
})

test('신규 가입 → limited 세션 NEIS 검색·닉네임 검증·기본 정보 저장 → 관리자 조회 → 승인 후 재노출 0회', async () => {
  clearJwksCache()
  const db = new FakeD1()
  const env = makeEnv(db)
  const signer = await createSigner()
  const now = Date.UTC(2026, 11, 30, 1, 0, 0)

  // 비인증 요청은 NEIS·닉네임·프로필 모두 401 차단
  for (const [p, m] of [['/api/onboarding/schools?q=서울', 'GET'], ['/api/onboarding/nickname?value=민지쌤', 'GET'], ['/api/onboarding/profile', 'POST']]) {
    const r = await handleMembership({ request: apiReq(p, { method: m, body: m === 'POST' ? {} : undefined }), env }, { now })
    assert.equal(r.status, 401, p)
  }

  // access.mjs 경계 통과 검증 (enrollment 허용 목록 포함)
  const passCheck = await guard({
    request: apiReq('/api/onboarding/schools?q=서울'),
    env,
    next: () => new Response('ok', { status: 200 })
  }, now)
  assert.equal(passCheck.status, 200)

  // 신규 교사 가입 신청
  const pendingIdCookie = await googleSignIn(env, signer, { sub: 'sub-t1', email: 'teacher1@example.org', now })
  const applyRes = await handleMembership({
    request: apiReq('/api/membership/apply', {
      method: 'POST',
      cookie: pendingIdCookie,
      body: { acceptTerms: true, acceptPrivacy: true, termsVersion: POLICY_VERSION, privacyVersion: POLICY_VERSION }
    }),
    env
  }, { now })
  assert.equal(applyRes.status, 201)
  const limitedCookie = extractCookie(applyRes)

  // 가입 직후 /api/auth/me?summary=1: profileCompleted=false 및 임시 닉네임 비움 초안 반환
  const me1 = await (await authMe({ request: apiReq('/api/auth/me?summary=1', { cookie: limitedCookie }), env }, { now })).json()
  assert.equal(me1.stage, 'pending')
  assert.equal(me1.profileCompleted, false)
  assert.equal(me1.profileDraft.isAutoNickname, true)
  assert.equal(me1.profileDraft.name, '')
  assert.equal(me1.profileDraft.nickname, '')

  // NEIS 프록시 정상 응답(INFO-000) + 지역 필터 파싱 검증
  const neisMock = async url => {
    const u = new URL(url)
    assert.equal(u.searchParams.get('KEY'), 'test-neis-secret-key')
    assert.equal(u.searchParams.get('ATPT_OFCDC_SC_CODE'), 'J10')
    assert.equal(u.searchParams.get('SCHUL_NM'), '초당초')
    return new Response(JSON.stringify({
      schoolInfo: [
        { head: [{ list_total_count: 1 }, { RESULT: { CODE: 'INFO-000', MESSAGE: '정상 처리되었습니다.' } }] },
        { row: [{ SD_SCHUL_CODE: '7530841', ATPT_OFCDC_SC_CODE: 'J10', ATPT_OFCDC_SC_NM: '경기도교육청', SCHUL_NM: '용인초당초등학교', SCHUL_KND_SC_NM: '초등학교', ORG_RDNMA: '경기도 용인시 기흥구 동백죽전대로' }] }
      ]
    }), { status: 200 })
  }
  const schoolRes = await handleMembership({
    request: apiReq('/api/onboarding/schools?q=' + encodeURIComponent('경기 용인 초당초'), { cookie: limitedCookie }),
    env
  }, { now, fetch: neisMock })
  assert.equal(schoolRes.status, 200)
  const schoolData = await schoolRes.json()
  assert.equal(schoolData.ok, true)
  assert.equal(schoolData.items.length, 1)
  assert.equal(schoolData.items[0].code, '7530841')
  assert.equal(schoolData.items[0].level, 'elementary')

  // 닉네임 확인 (자동 생성 패턴 거절, 정상 닉네임 허용)
  const autoNickCheck = await (await handleMembership({
    request: apiReq('/api/onboarding/nickname?value=' + encodeURIComponent('교사_1234abcd'), { cookie: limitedCookie }),
    env
  }, { now })).json()
  assert.equal(autoNickCheck.available, false)

  const okNickCheck = await (await handleMembership({
    request: apiReq('/api/onboarding/nickname?value=' + encodeURIComponent('민지쌤'), { cookie: limitedCookie }),
    env
  }, { now })).json()
  assert.equal(okNickCheck.available, true)

  // 기본 정보 저장 (macOS NFD 입력도 NFC 정규화 저장 + 학교급 자동 연계)
  const nfdName = '김민지'.normalize('NFD')
  const nfdNick = '민지쌤'.normalize('NFD')
  const saveRes = await handleMembership({
    request: apiReq('/api/onboarding/profile', {
      method: 'POST',
      cookie: limitedCookie,
      body: {
        name: nfdName,
        nickname: nfdNick,
        schoolSource: 'neis',
        schoolName: '용인초당초등학교',
        schoolCode: '7530841',
        schoolOfficeCode: 'J10',
        schoolKind: '초등학교'
      }
    }),
    env
  }, { now })
  assert.equal(saveRes.status, 200)
  const saved = await saveRes.json()
  assert.equal(saved.ok, true)
  assert.equal(saved.profileCompleted, true)
  assert.equal(saved.profileDraft.name, '김민지')
  assert.equal(saved.profileDraft.nickname, '민지쌤')
  assert.equal(saved.profileDraft.schoolLevel, 'elementary')
  assert.equal(saved.profileDraft.schoolOfficeName, '경기도교육청')

  // 같은 요청 재전송(멱등 재시도)도 오류 없이 성공해야 함
  const retryRes = await handleMembership({
    request: apiReq('/api/onboarding/profile', {
      method: 'POST',
      cookie: limitedCookie,
      body: {
        name: '김민지',
        nickname: '민지쌤',
        schoolSource: 'neis',
        schoolName: '용인초당초등학교',
        schoolCode: '7530841',
        schoolOfficeCode: 'J10',
        schoolKind: '초등학교'
      }
    }),
    env
  }, { now: now + 5000 })
  assert.equal(retryRes.status, 200)

  // 마스터 등록 → 승인 심사 상세에서 실명·NEIS 소속 학교 즉시 조회 확인
  const mIdCookie = await googleSignIn(env, signer, { sub: 'sub-m1', email: 'master1@example.org', now })
  const mApply = await handleMembership({
    request: apiReq('/api/membership/apply', {
      method: 'POST',
      cookie: mIdCookie,
      body: { acceptTerms: true, acceptPrivacy: true, termsVersion: POLICY_VERSION, privacyVersion: POLICY_VERSION }
    }),
    env
  }, { now })
  const mLimited = extractCookie(mApply)
  const mReady = extractCookie(await handleMembership({
    request: apiReq('/api/onboarding/level', { method: 'POST', cookie: mLimited, body: { level: 'expert' } }),
    env
  }, { now }))

  const listRes = await (await handleMembership({
    request: apiReq('/api/admin/members?status=pending', { cookie: mReady }),
    env
  }, { now })).json()
  assert.equal(listRes.members.length, 1)
  assert.equal(listRes.members[0].displayName, '김민지')
  assert.equal(listRes.members[0].schoolName, '용인초당초등학교')

  const applicantId = listRes.members[0].id
  const detailRes = await (await handleMembership({
    request: apiReq(`/api/admin/members/${applicantId}`, { cookie: mReady }),
    env
  }, { now })).json()
  assert.equal(detailRes.member.displayName, '김민지')
  assert.equal(detailRes.member.schoolName, '용인초당초등학교')
  assert.equal(detailRes.member.schoolOfficeName, '경기도교육청')
  assert.equal(detailRes.member.schoolLevel, 'elementary')

  // 승인 → 수준 선택 → /guide/ 진입 시 profileCompleted=true (두 번 묻지 않음!)
  const approveRes = await handleMembership({
    request: apiReq(`/api/admin/members/${applicantId}/decision`, {
      method: 'POST',
      cookie: mReady,
      body: { action: 'approve', version: 1, decisionId: 'dec-approve-0001' }
    }),
    env
  }, { now })
  assert.equal(approveRes.status, 200)

  const t1Ready = extractCookie(await handleMembership({
    request: apiReq('/api/onboarding/level', { method: 'POST', cookie: limitedCookie, body: { level: 'expert' } }),
    env
  }, { now }))
  const finalMe = await (await authMe({ request: apiReq('/api/auth/me', { cookie: t1Ready }), env }, { now })).json()
  assert.equal(finalMe.stage, 'ready')
  assert.equal(finalMe.user.profileCompleted, true)
  assert.equal(finalMe.user.schoolName, '용인초당초등학교')
  assert.equal(finalMe.user.schoolLevel, 'elementary')
})

test('기존 승인 회원 1회 모달 · 닉네임 중복 409 · NEIS 장애/키 미설정 폴백 · 탈퇴 시 학교 정보 파기', async () => {
  clearJwksCache()
  const db = new FakeD1()
  const env = makeEnv(db)
  const signer = await createSigner()
  const now = Date.UTC(2026, 11, 30, 2, 0, 0)

  // 기존 마스터 2명 중 1명이 이미 승인+수준선택 완료(profile_completed_at IS NULL 시뮬레이션)
  const m1Pending = await googleSignIn(env, signer, { sub: 'sub-ex1', email: 'master1@example.org', now })
  const m1Apply = await handleMembership({
    request: apiReq('/api/membership/apply', {
      method: 'POST',
      cookie: m1Pending,
      body: { acceptTerms: true, acceptPrivacy: true, termsVersion: POLICY_VERSION, privacyVersion: POLICY_VERSION }
    }),
    env
  }, { now })
  const m1Ready = extractCookie(await handleMembership({
    request: apiReq('/api/onboarding/level', { method: 'POST', cookie: extractCookie(m1Apply), body: { level: 'expert' } }),
    env
  }, { now }))

  // 기존 회원이 예전에 마이페이지에서 '조경훈'을 저장해 둔 상태 시뮬레이션
  const prePatch = await authProfile({
    request: apiReq('/api/auth/profile', { method: 'PATCH', cookie: m1Ready, body: { name: '조경훈', nickname: '조경훈' } }),
    env
  }, { now })
  assert.equal(prePatch.status, 200)

  // 마이그레이션 직후 /api/auth/me → profileCompleted: false
  const existingMe = await (await authMe({ request: apiReq('/api/auth/me', { cookie: m1Ready }), env }, { now })).json()
  assert.equal(existingMe.stage, 'ready')
  assert.equal(existingMe.user.profileCompleted, false)
  assert.equal(existingMe.user.name, '조경훈')
  assert.equal(existingMe.user.isAutoNickname, false)

  // NEIS INFO-200 (검색 결과 없음) → 에러가 아닌 빈 배열 반환
  const noDataRes = await (await handleMembership({
    request: apiReq('/api/onboarding/schools?q=' + encodeURIComponent('없는유치원'), { cookie: m1Ready }),
    env
  }, {
    now,
    fetch: async () => new Response(JSON.stringify({ RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } }), { status: 200 })
  })).json()
  assert.equal(noDataRes.ok, true)
  assert.deepEqual(noDataRes.items, [])
  assert.equal(noDataRes.fallbackAvailable, true)

  // NEIS 500 장애 → fallbackRequired: true (가입 막힘 0%, 키 비노출)
  const errRes = await (await handleMembership({
    request: apiReq('/api/onboarding/schools?q=' + encodeURIComponent('장애테스트학교'), { cookie: m1Ready }),
    env
  }, {
    now,
    fetch: async () => new Response('upstream error', { status: 500 })
  })).json()
  assert.equal(errRes.ok, false)
  assert.equal(errRes.fallbackRequired, true)
  assert.ok(!JSON.stringify(errRes).includes('test-neis-secret-key'))

  // NEIS_API_KEY 미설정 환경 → fallbackRequired: true
  const noKeyEnv = makeEnv(db, { NEIS_API_KEY: '' })
  const noKeyRes = await (await handleMembership({
    request: apiReq('/api/onboarding/schools?q=' + encodeURIComponent('키미설정학교'), { cookie: m1Ready }),
    env: noKeyEnv
  }, { now })).json()
  assert.equal(noKeyRes.ok, false)
  assert.equal(noKeyRes.code, 'neis_unconfigured')
  assert.equal(noKeyRes.fallbackRequired, true)

  // 직접 입력(manual)으로 1회 모달 완료
  const manualSave = await handleMembership({
    request: apiReq('/api/onboarding/profile', {
      method: 'POST',
      cookie: m1Ready,
      body: {
        name: '조경훈',
        nickname: '조경훈',
        schoolSource: 'manual',
        schoolName: '서울새빛유치원',
        schoolLevel: 'other'
      }
    }),
    env
  }, { now })
  assert.equal(manualSave.status, 200)
  const m1After = await manualSave.json()
  assert.equal(m1After.user.profileCompleted, true)
  assert.equal(m1After.user.schoolSource, 'manual')
  assert.equal(m1After.user.schoolName, '서울새빛유치원')
  assert.equal(m1After.user.schoolLevel, 'other')

  // 다른 회원이 같은 닉네임('조경훈')으로 저장 시도 → 409 nickname_taken
  const u2Pending = await googleSignIn(env, signer, { sub: 'sub-u2', email: 'other@example.org', now })
  const u2Apply = await handleMembership({
    request: apiReq('/api/membership/apply', {
      method: 'POST',
      cookie: u2Pending,
      body: { acceptTerms: true, acceptPrivacy: true, termsVersion: POLICY_VERSION, privacyVersion: POLICY_VERSION }
    }),
    env
  }, { now })
  const u2Limited = extractCookie(u2Apply)
  const dupRes = await handleMembership({
    request: apiReq('/api/onboarding/profile', {
      method: 'POST',
      cookie: u2Limited,
      body: {
        name: '이선생',
        nickname: '조경훈',
        schoolSource: 'manual',
        schoolName: '테스트초',
        schoolLevel: 'elementary'
      }
    }),
    env
  }, { now })
  assert.equal(dupRes.status, 409)
  assert.equal((await dupRes.json()).error.code, 'nickname_taken')

  // 정상 닉네임으로 저장 → 승인 → 게시글 작성 후 탈퇴 시 학교 정보 완전 파기 검증
  assert.equal((await handleMembership({
    request: apiReq('/api/onboarding/profile', {
      method: 'POST',
      cookie: u2Limited,
      body: { name: '이선생', nickname: '이선생님', schoolSource: 'manual', schoolName: '비밀초등학교', schoolLevel: 'elementary' }
    }),
    env
  }, { now })).status, 200)

  const u2Row = db.db.prepare("SELECT id FROM users WHERE email = 'other@example.org'").get()
  assert.equal((await handleMembership({
    request: apiReq(`/api/admin/members/${u2Row.id}/decision`, {
      method: 'POST',
      cookie: m1Ready,
      body: { action: 'approve', version: 1, decisionId: 'dec-approve-0002' }
    }),
    env
  }, { now })).status, 200)
  const u2Ready = extractCookie(await handleMembership({
    request: apiReq('/api/onboarding/level', { method: 'POST', cookie: u2Limited, body: { level: 'expert' } }),
    env
  }, { now }))

  // 게시글 1건 존재 상태에서 탈퇴(익명화 분기)
  db.db.prepare("INSERT INTO posts(id,board_id,author_id,title,content) VALUES('p-test','free',?,'제목','내용')").run(u2Row.id)
  const delRes = await authDeleteAccount({
    request: apiReq('/api/auth/account', { method: 'DELETE', cookie: u2Ready, body: { confirm: true } }),
    env
  }, { now })
  assert.equal(delRes.status, 200)

  const wiped = db.db.prepare('SELECT school_name, school_code, school_office_code, school_office_name, school_kind, school_source, school_level, profile_completed_at, status FROM users WHERE id = ?').get(u2Row.id)
  assert.equal(wiped.status, 'withdrawn')
  assert.equal(wiped.school_name, '')
  assert.equal(wiped.school_code, '')
  assert.equal(wiped.school_office_code, '')
  assert.equal(wiped.school_office_name, '')
  assert.equal(wiped.school_kind, '')
  assert.equal(wiped.school_source, '')
  assert.equal(wiped.school_level, null)
  assert.equal(wiped.profile_completed_at, null)
})
