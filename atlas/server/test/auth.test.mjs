import { runInNewContext } from 'node:vm'
import { learningPaths } from '../../site/content/v2/paths.mjs'
import { guard } from '../access.mjs'
import { handleMembership } from '../membership.mjs'
import { hashPassword, verifyPassword, POLICY_VERSION, sweepExpired } from '../auth.mjs'
import { verifyTurnstile } from '../turnstile.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  authDeleteAccount,
  authGoogleCallback,
  authGoogleStart,
  authLogin,
  authLogout,
  authMe,
  authProfile,
  authRegister,
  authSync,
  clearJwksCache
} from '../auth.mjs'

const appMigration1 = readFileSync(new URL('../../../migrations/app/0001_community_core.sql', import.meta.url), 'utf8')
const appMigration2 = readFileSync(new URL('../../../migrations/app/0002_auth_unified_and_attachments.sql', import.meta.url), 'utf8')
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
      return {
        bind,
        first: () => stmt.get(...args) ?? null,
        all,
        run: all
      }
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
  rows(table) {
    return this.db.prepare('SELECT * FROM ' + table).all()
  }
}

function b64u(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input)
  return Buffer.from(bytes).toString('base64url')
}

async function createSigner(kid = 'key-1') {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  pubJwk.kid = kid
  pubJwk.alg = 'RS256'
  pubJwk.use = 'sig'
  async function signJwt(payload, headerOverrides = {}) {
    const header = { alg: 'RS256', typ: 'JWT', kid, ...headerOverrides }
    const signingInput = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(payload))
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(signingInput))
    return signingInput + '.' + b64u(sig)
  }
  return { jwk: pubJwk, signJwt }
}

function parseSetCookies(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  const map = new Map()
  for (const line of list) {
    const [pair] = line.split(';')
    const idx = pair.indexOf('=')
    if (idx > 0) map.set(pair.slice(0, idx).trim(), { value: pair.slice(idx + 1).trim(), raw: line })
  }
  return map
}

async function setup(t, envOverrides = {}) {
  clearJwksCache()
  const db = new FakeD1()
  t.after(() => db.db.close())
  const signer = await createSigner('test-kid-1')
  const env = {
    AUTH_ENABLED: '1',
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    AUTH_SECRET,
    MASTER_EMAILS: 'first@example.org,second@example.org',
    APP_DB: db,
    ...envOverrides
  }
  return { db, signer, env }
}

async function completeLogin({ env, signer, now = 1_766_000_000_000, returnTo = '', intent='login', claims = {}, origin = ORIGIN }) {
  const startUrl = `${origin}/api/auth/google?intent=${intent}&returnTo=${encodeURIComponent(returnTo)}`
  const startRes = await authGoogleStart({ request: new Request(startUrl), env }, { now })
  assert.equal(startRes.status, 302)
  const googleLoc = new URL(startRes.headers.get('Location'))
  assert.equal(googleLoc.origin, 'https://accounts.google.com')
  assert.equal(googleLoc.searchParams.get('scope'), 'openid email')
  assert.equal(googleLoc.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(googleLoc.searchParams.get('prompt'), 'select_account')
  const state = googleLoc.searchParams.get('state')
  const nonce = googleLoc.searchParams.get('nonce')
  const oauthCookieName = origin.startsWith('https:') ? '__Host-px_oauth' : 'px_oauth'
  const startCookies = parseSetCookies(startRes)
  assert.ok(startCookies.has(oauthCookieName))

  const idToken = await signer.signJwt({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-sub-12345',
    email: 'teacher@school.kr',
    email_verified: true,
    name: '김교사',
    picture: 'https://lh3.googleusercontent.com/a/photo=s96-c',
    nonce,
    iat: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 3600,
    ...claims
  })

  const seenUrls = []
  const fakeFetch = async (url, init) => {
    const u = String(url)
    seenUrls.push(u)
    if (u === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(init.body)
      assert.equal(form.get('code'), 'auth-code-xyz')
      assert.equal(form.get('client_id'), CLIENT_ID)
      assert.equal(form.get('client_secret'), CLIENT_SECRET)
      assert.ok(form.get('code_verifier').length >= 32)
      return Response.json({ id_token: idToken, access_token: 'unused' })
    }
    if (u === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [signer.jwk] })
    }
    throw Error('unexpected fetch: ' + u)
  }

  const cbReq = new Request(`${origin}/api/auth/callback?code=auth-code-xyz&state=${encodeURIComponent(state)}`, {
    headers: { Cookie: `${oauthCookieName}=${startCookies.get(oauthCookieName).value}` }
  })
  const cbRes = await authGoogleCallback({ request: cbReq, env }, { now, fetch: fakeFetch })
  const cbCookies = parseSetCookies(cbRes)
  const sessionCookieName = origin.startsWith('https:') ? '__Host-px_session' : 'px_session'
  return { cbReq, startRes, cbRes, cbCookies, sessionCookieName, seenUrls }
}

test('Google OAuth 전체 로그인·세션 조회·프로필 수정·동기화·로그아웃·탈퇴 흐름 (APP_DB 통합)', async t => {
  const { db, signer, env } = await setup(t)
  const now = 1_766_000_000_000

  // 1. 비로그인 조회
  const guestRes = await authMe({ request: new Request(`${ORIGIN}/api/auth/me`), env }, { now })
  assert.equal(guestRes.status, 200)
  const guestBody = await guestRes.json()
  assert.equal(guestBody.enabled, true)
  assert.equal(guestBody.user, null)
  assert.equal(guestBody.state, null)
  assert.deepEqual(guestBody.providers, { google: true, email: false })
  const { cbReq,cbRes,cbCookies,sessionCookieName,seenUrls } = await completeLogin({ env, signer, now })
  assert.equal(cbRes.status,302)
  assert.equal(cbRes.headers.get('Location'),ORIGIN+'/#login')
  assert.ok(!seenUrls.some(u=>u.includes('googleusercontent.com')))
  const replay=await authGoogleCallback({request:cbReq,env},{now,fetch:()=>assert.fail('재사용')})
  assert.match(replay.headers.get('Location'),/auth_error=expired/)
  const sessionCookie = cbCookies.get(sessionCookieName)
  assert.ok(sessionCookie?.value)
  assert.match(sessionCookie.raw, /HttpOnly/)
  assert.match(sessionCookie.raw, /Secure/)
  assert.match(sessionCookie.raw, /SameSite=Lax/)
  assert.match(cbCookies.get('__Host-px_oauth').raw, /Max-Age=0/)

  const identity=cookie(cbRes)
  assert.equal(db.rows('users').length,0)
  assert.equal(db.rows('memberships').length,0)
  assert.equal((await me(env,identity)).stage,'new')
  assert.notEqual(db.rows('pending_identities')[0].token_hash,sessionCookie.value)
  assert.equal((await member(env,identity,'membership/apply',{})).status,422)
  const ticket=cookie(await member(env,identity,'membership/apply',consent))
  assert.equal((await me(env,ticket)).stage,'pending')
  assert.equal((await me(env,identity)).stage,'guest')
  assert.equal((await member(env,ticket,'onboarding/level',{level:'expert'})).status,403)
  const reviewer=await master({env,signer},'first')
  const id=db.rows('memberships').find(row=>row.status==='pending').user_id
  assert.equal((await decide(env,reviewer,id,'approve',1)).status,200)
  assert.equal((await me(env,ticket)).stage,'level')
  assert.equal((await member(env,ticket,'onboarding/level',{level:'basic'})).status,422)
  const cookieHeader=cookie(await member(env,ticket,'onboarding/level',{level:'expert'}))
  assert.notEqual(ticket,cookieHeader)
  assert.equal((await me(env,ticket)).stage,'guest')
  const stored=db.rows('user_sessions').find(row=>row.user_id===id)
  assert.match(stored.token_hash,/^[a-f0-9]{64}$/)
  assert.notEqual(stored.token_hash,cookieHeader.split('=')[1])

  // 3. 로그인 후 /api/auth/me 조회 (프런트 호환 필드 + RBAC 권한 포함)
  const meRes = await authMe({ request: new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: cookieHeader } }), env }, { now })
  assert.equal(meRes.status, 200)
  const meBody = await meRes.json()
  assert.equal(meBody.enabled, true)
  assert.equal(meBody.user.email, 'teacher@school.kr')
  assert.match(meBody.user.name, /^교사_/)
  assert.equal(meBody.user.role, '수업 게임 제작자')
  assert.equal(meBody.user.roleId, 'member')
  assert.equal(meBody.user.roleRank, 10)
  assert.ok(meBody.user.permissions.includes('post:create'))
  assert.equal(meBody.user.hasGoogleAvatar, false)
  assert.equal(meBody.user.avatar,'')
  assert.equal(meBody.state.level,"expert")

  // 4. 프로필 수정 및 Google 아바타 복원
  const profRes = await authProfile({
    request: new Request(`${ORIGIN}/api/auth/profile`, {
      method: 'PATCH',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ name: '박선생', role: '초등 5학년 게임 수업', schoolLevel: 'elementary', avatar: '', avatarPreset: 'sparkles' })
    }),
    env
  }, { now: now + 1000 })
  assert.equal(profRes.status, 200)
  const profBody = await profRes.json()
  assert.equal(profBody.user.name, '박선생')
  assert.equal(profBody.user.role, '초등 5학년 게임 수업')
  assert.equal(profBody.user.schoolLevel, 'elementary')
  assert.equal(profBody.user.avatar, '')
  assert.equal(profBody.user.avatarPreset, 'sparkles')

  // 5. 학습 상태 동기화
  const tryPath = (id, owner) => authSync({
    request: new Request(`${ORIGIN}/api/auth/sync`, {
      method: 'PUT',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ owner, saved: [], large: false, progress: { v: 1, items: { [id]: {h:'slughash',c:[0]} } } })
    }), env
  }, { now: now + 2000 })
  assert.equal((await tryPath('lp-basics', 'different-user')).status, 403)
  assert.equal((await tryPath('lp/invalid', meBody.user.id)).status, 400)
  const syncRes = await authSync({
    request: new Request(`${ORIGIN}/api/auth/sync`, {
      method: 'PUT',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        saved: ['vibe', 'unity', 'vibe'],
        owner: meBody.user.id,
        progress: { v: 1, items: { vibe: { h: 'abc123', c: [2, 0, 2] }, 'lp-basics': { h: 'slughash', c: [3, 1, 3] } } },
        level: 'beginner',
        large: true
      })
    }),
    env
  }, { now: now + 3000 })
  assert.equal(syncRes.status, 200)
  const syncBody = await syncRes.json()
  assert.deepEqual(syncBody.state.saved, ['vibe', 'unity'])
  assert.deepEqual(syncBody.state.progress.items.vibe.c, [0, 2])
  assert.deepEqual(syncBody.state.progress.items['lp-basics'], {h:'slughash',c:[1,3]})
  assert.equal(syncBody.state.level, 'expert')
  assert.equal(syncBody.state.large, true)
  assert.equal(syncBody.state.version, 2)

  // 6. 로그아웃 후 세션 무효화
  const outRes = await authLogout({
    request: new Request(`${ORIGIN}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: cookieHeader }
    }),
    env
  })
  assert.equal(outRes.status, 200)
  assert.equal(db.rows('user_sessions').filter(r=>(r.user_id||r.id)===id).length, 0)
  const afterOut = await authMe({ request: new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: cookieHeader } }), env }, { now: now + 4000 })
  assert.equal((await afterOut.json()).user, null)

  // 7. 재로그인 시 커스텀 이름 유지 확인 후 회원 탈퇴
  const relogin = await completeLogin({ env, signer, now: now + 5000 })
  const cookie2 = `${sessionCookieName}=${relogin.cbCookies.get(sessionCookieName).value}`
  const me2 = await (await authMe({ request: new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: cookie2 } }), env }, { now: now + 5100 })).json()
  assert.equal(me2.user.name, '박선생')
  assert.equal(me2.state.version, 2)
  assert.deepEqual(me2.state.progress, syncBody.state.progress)

  const delRes = await authDeleteAccount({
    request: new Request(`${ORIGIN}/api/auth/account`, {
      method: 'DELETE',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie2 },
      body: JSON.stringify({ confirm: true })
    }),
    env
  }, { now: now + 6000 })
  assert.equal(delRes.status, 200)
  assert.equal(db.rows('users').filter(r=>(r.user_id||r.id)===id).length, 0)
  assert.equal(db.rows('user_sessions').filter(r=>(r.user_id||r.id)===id).length, 0)
  assert.equal(db.rows('user_state').filter(r=>(r.user_id||r.id)===id).length, 0)
})

test('보안 검증: Open Redirect · CSRF · state 불일치 · 동의 취소 · 위조 서명 · 미인증 이메일 차단', async t => {
  const { signer, env } = await setup(t)
  const now = 1_766_000_000_000

  const evilStart = await completeLogin({ env, signer, now, returnTo: 'https://evil.example/steal' })
  assert.equal(evilStart.cbRes.headers.get('Location'), `${ORIGIN}/#login`)
  const cookie = `${evilStart.sessionCookieName}=${evilStart.cbCookies.get(evilStart.sessionCookieName).value}`

  const csrfProf = await authProfile({
    request: new Request(`${ORIGIN}/api/auth/profile`, {
      method: 'PATCH',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: '해커' })
    }),
    env
  }, { now })
  assert.equal(csrfProf.status, 403)

  const cancelRes = await authGoogleCallback({
    request: new Request(`${ORIGIN}/api/auth/callback?error=access_denied`),
    env
  }, { now })
  assert.equal(cancelRes.status, 302)
  assert.equal(cancelRes.headers.get('Location'), `${ORIGIN}/?auth_error=cancelled#login`)

  const startRes = await authGoogleStart({ request: new Request(`${ORIGIN}/api/auth/google`), env }, { now })
  const oauthCookie = parseSetCookies(startRes).get('__Host-px_oauth').value
  const badStateRes = await authGoogleCallback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=abc&state=wrong-state`, {
      headers: { Cookie: `__Host-px_oauth=${oauthCookie}` }
    }),
    env
  }, { now })
  assert.equal(badStateRes.headers.get('Location'), `${ORIGIN}/?auth_error=expired#login`)

  const unverified = await completeLogin({ env, signer, now: now + 100, claims: { email_verified: false } })
  assert.equal(unverified.cbRes.headers.get('Location'), `${ORIGIN}/?auth_error=verify#login`)

  const fakeSigner = await createSigner('test-kid-1')
  const start2 = await authGoogleStart({ request: new Request(`${ORIGIN}/api/auth/google`), env }, { now })
  const loc2 = new URL(start2.headers.get('Location'))
  const oauth2 = parseSetCookies(start2).get('__Host-px_oauth').value
  const forgedJwt = await fakeSigner.signJwt({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'sub-999',
    email: 'a@b.kr',
    email_verified: true,
    nonce: loc2.searchParams.get('nonce'),
    exp: Math.floor(now / 1000) + 600
  })
  const forgedRes = await authGoogleCallback({
    request: new Request(`${ORIGIN}/api/auth/callback?code=c&state=${loc2.searchParams.get('state')}`, {
      headers: { Cookie: `__Host-px_oauth=${oauth2}` }
    }),
    env
  }, {
    now,
    fetch: async url => {
      if (String(url) === 'https://oauth2.googleapis.com/token') return Response.json({ id_token: forgedJwt })
      if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [signer.jwk] })
      throw Error('unexpected')
    }
  })
  assert.equal(forgedRes.headers.get('Location'), `${ORIGIN}/?auth_error=verify#login`)
})

test('로컬 HTTP(localhost) 개발 쿠키 분기 및 기능 비활성화 상태 안전 폴백', async t => {
  const { signer, env } = await setup(t)
  const local = await completeLogin({ env, signer, origin: 'http://localhost:8788' })
  assert.equal(local.cbRes.status, 302)
  assert.equal(local.sessionCookieName, 'px_session')
  assert.doesNotMatch(local.cbCookies.get('px_session').raw, /Secure/)

  const disabledEnv = { ...env, AUTH_ENABLED: '0' }
  const meOff = await authMe({ request: new Request(`${ORIGIN}/api/auth/me`), env: disabledEnv })
  const meOffBody = await meOff.json()
  assert.equal(meOffBody.enabled, false)
  assert.equal(meOffBody.user, null)
  assert.equal(meOffBody.state, null)
  const startOff = await authGoogleStart({ request: new Request(`${ORIGIN}/api/auth/google`), env: disabledEnv })
  assert.equal(startOff.headers.get('Location'), `${ORIGIN}/?auth_error=unavailable#login`)
})

const NOW=1_766_000_000_000
const consent={acceptTerms:true,acceptPrivacy:true,termsVersion:POLICY_VERSION,privacyVersion:POLICY_VERSION}
function cookie(response){
  const raw=parseSetCookies(response).get('__Host-px_session')?.value
  assert.ok(raw,'세션을 발급해야 합니다. HTTP '+response.status)
  return '__Host-px_session='+raw
}
function request(path,token,body,extra={}){
  return new Request(ORIGIN+path,{method:body?'POST':'GET',
    headers:{Origin:ORIGIN,Cookie:token,'Content-Type':'application/json',...extra},body:JSON.stringify(body)})
}
async function me(env,token,now=NOW){
  const result=await authMe({env,request:request('/api/auth/me',token)},{now})
  assert.equal(result.status,200)
  return result.json()
}
function member(env,token,path,body){
  return handleMembership({env,request:request('/api/'+path,token,body)},{now:NOW})
}
function decide(env,token,id,action,version,decisionId=crypto.randomUUID()){
  return member(env,token,'admin/members/'+id+'/decision',
    {action,version,decisionId,reason:({reject:'unverified',suspend:'review'})[action]||''})
}
async function apply(context,name='sample'){
  const result=await completeLogin({...context,claims:{sub:name,email:name+'@example.org'},intent:'apply'})
  assert.equal(result.cbRes.headers.get('Location'),ORIGIN+'/#apply')
  return cookie(await member(context.env,cookie(result.cbRes),'membership/apply',consent))
}
async function master(context,name){
  const token=await apply(context,name)
  assert.equal((await me(context.env,token)).stage,'level')
  const ready=cookie(await member(context.env,token,'onboarding/level',{level:'expert'}))
  assert.equal((await me(context.env,ready)).canAdmin,true)
  return ready
}

test('두 운영자, 마스킹·상세·중복 결정·경합·감사 기록과 정지 즉시 반영',async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  const first=await master(ctx,'first'),second=await master(ctx,'second')
  assert.equal((await me({...env,MASTER_EMAILS:''},first)).canAdmin,false)
  const applicant=await apply(ctx)
  assert.equal((await member(env,applicant,'admin/members')).status,403)
  const list=await (await member(env,second,'admin/members')).json()
  assert.equal(list.total,1)
  const [{id,email}]=list.members
  assert.equal(email,'s***@example.org')
  const detail=await (await member(env,first,'admin/members/'+id)).json()
  assert.equal(detail.member.email,'sample@example.org')
  const key=crypto.randomUUID()
  assert.equal((await decide(env,first,id,'approve',1,key)).status,200)
  assert.equal((await (await decide(env,first,id,'approve',1,key)).json()).duplicate,true)
  assert.equal((await decide(env,second,id,'reject',1)).status,409)
  assert.equal(db.rows('admin_audit_logs').filter(a=>a.target_id===id).length,1)
  assert.equal((await member(env,applicant,'membership/cancel',{version:1})).status,409)
  const ready=cookie(await member(env,applicant,'onboarding/level',{level:'expert'}))
  const selected=db.rows('user_state').find(r=>r.user_id===id)
  assert.equal((await member(env,ready,'onboarding/level',{level:'expert'})).status,200)
  assert.deepEqual(db.rows('user_state').find(r=>r.user_id===id),selected)
  assert.equal((await member(env,ready,'admin/members')).status,403)
  assert.equal((await decide(env,first,(await me(env,second)).user.id,'suspend',1)).status,409)
  assert.equal((await decide(env,second,id,'suspend',2)).status,200)
  assert.equal((await me(env,ready)).stage,'guest')
  assert.equal((await decide(env,first,id,'restore',3)).status,200)
  assert.equal((await me(env,ready)).stage,'guest')
  assert.equal((await me(env,cookie((await completeLogin({...ctx,claims:{sub:'sample',email:'sample@example.org'}})).cbRes))).stage,'ready')
  assert.equal((await (await member(env,first,'admin/members/'+id)).json()).history.length,3)
})

test('가입 취소, 임시 신원 만료, 재신청 횟수, 미승인 신청 파기',async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  const token=await apply(ctx,'cancel')
  assert.equal((await member(env,token,'membership/cancel',{version:1})).status,200)
  assert.equal(db.rows('users').length,0)
  const first=await master(ctx,'first')
  await apply(ctx,'again')
  const id=db.rows('users').find(r=>r.auth_subject==='again').id
  const again=async()=>cookie((await completeLogin({...ctx,claims:{sub:'again',email:'again@example.org'}})).cbRes)
  assert.equal((await decide(env,first,id,'reject',1)).status,200)
  const rejected=await again()
  assert.equal((await me(env,rejected)).canReapply,true)
  assert.equal((await member(env,rejected,'membership/apply',{...consent,version:2})).status,200)
  assert.equal((await decide(env,first,id,'reject',3)).status,200)
  const last=await again()
  assert.equal((await me(env,last)).canReapply,false)
  assert.equal((await member(env,last,'membership/apply',{...consent,version:4})).status,409)
  const temp=cookie((await completeLogin(ctx)).cbRes)
  assert.equal((await me(env,temp,NOW+600000)).stage,'guest')
  await apply(ctx,'pending')
  await sweepExpired(db,NOW+14*86400000)
  assert.equal(db.rows('pending_identities').length,0)
  assert.deepEqual(db.rows('memberships').map(r=>r.status).sort(),['approved','pending'])
  await sweepExpired(db,NOW+30*86400000)
  assert.deepEqual(db.rows('users').map(r=>r.auth_subject),['first'])
})

test('랜딩 공개 목록, 비회원·제한 세션 차단과 가이드북 전용 질문',async t=>{
  const ctx=await setup(t)
  const page=(path,token='',extra={},now=NOW)=>guard({env:ctx.env,request:request(path,token,undefined,extra),
    next:()=>new Response('__PX_GUIDE_TOKEN__',{headers:{'Content-Type':'text/html'}})},now)
  for(const path of ['/','/terms.html','/privacy','/landing/0.webp','/landing.js'])assert.equal((await page(path)).status,200)
  for(const path of ['/scripts/catalog.js','/api/ask','/api/find','/api/posts','/api/media/1','/guide/asset.js'])assert.equal((await page(path)).status,401)
  assert.equal((await page('/guide/')).status,302)
  const pending=await apply(ctx)
  assert.equal((await page('/scripts/catalog.js',pending)).status,403)
  const ready=await master(ctx,'first')
  const guide=await page('/guide/',ready)
  assert.equal(guide.headers.get('Cache-Control'),'private, no-store')
  const proof=await guide.text()
  assert.match(proof,/^\d{13}\.[a-f0-9]{64}$/)
  assert.equal((await page('/api/ask',ready)).status,403)
  assert.equal((await page('/api/ask',ready,{'X-PX-Guide':proof})).status,200)
  assert.equal((await page('/api/find',ready,{'X-PX-Guide':proof},NOW+31*60000)).status,403)
})

test('이메일 로그인과 가입 종료, 기존 계정 및 진도 보호',async t=>{
  const ctx=await setup(t)
  const {db,env}=ctx
  for(const handler of [authLogin,authRegister])assert.equal((await handler({env,request:request('/api/auth/login','',{})})).status,410)
  const hash=await hashPassword('fixture-password')
  assert.equal(await verifyPassword('fixture-password',hash),true)
  assert.equal(await verifyPassword('other',hash),false)
  db.db.exec(`INSERT INTO users(id,email,nickname) VALUES('legacy','teacher@school.kr','교사');
    INSERT INTO user_state(user_id,saved_json,level,updated_at) VALUES('legacy','["vibe"]','expert',1);`)
  const collision=await completeLogin(ctx)
  assert.match(collision.cbRes.headers.get('Location'),/auth_error=account/)
  assert.equal(db.rows('pending_identities').length,0)
  db.db.exec(`UPDATE users SET auth_provider='google',auth_subject='google-sub-12345',email_verified=1;`)
  const identity=cookie((await completeLogin(ctx)).cbRes)
  const ticket=cookie(await member(env,identity,'membership/apply',consent))
  const first=await master(ctx,'first')
  assert.equal((await decide(env,first,'legacy','approve',1)).status,200)
  assert.equal((await me(env,ticket)).stage,'level')
  const ready=cookie(await member(env,ticket,'onboarding/level',{level:'expert'}))
  assert.deepEqual((await me(env,ready)).state.saved,['vibe'])
})

test('게시판 Turnstile 토큰, 작업명과 호스트를 검증합니다',async()=>{
  const env={TURNSTILE_ENABLED:'1',TURNSTILE_SECRET:'fixture',TURNSTILE_HOSTNAMES:new URL(ORIGIN).hostname}
  const verify=(token,action,hostname)=>verifyTurnstile(env,new Request(ORIGIN),token,'post_create',
    {fetchImpl:async()=>Response.json({success:true,action,hostname})})
  assert.equal((await verify('')).ok,false)
  assert.equal((await verify('a','wrong',env.TURNSTILE_HOSTNAMES)).ok,false)
  assert.equal((await verify('a','post_create','wrong.invalid')).ok,false)
  assert.equal((await verify('a','post_create',env.TURNSTILE_HOSTNAMES)).ok,true)
})

test('두 신청·결정 경합, 승인 기록 실패 시 원복, 다른 기기 최초 설정',async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  const first=await master(ctx,'first')
  const second=await master(ctx,'second')
  const login=async()=>cookie((await completeLogin(ctx)).cbRes)
  const identity=await login()
  const submissions=await Promise.all([member(env,identity,'membership/apply',consent),member(env,identity,'membership/apply',consent)])
  assert.deepEqual(submissions.map(r=>r.status).sort(),[201,409])
  const pending=cookie(submissions.find(r=>r.status===201))
  const otherDevice=await login()
  const id=db.rows('users').find(row=>row.auth_subject==='google-sub-12345').id
  db.db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON admin_audit_logs
    WHEN NEW.action='approve' BEGIN SELECT RAISE(ABORT,'write failed'); END;`)
  assert.equal((await decide(env,first,id,'approve',1)).status,503)
  assert.equal((await me(env,pending)).stage,'pending')
  db.db.exec('DROP TRIGGER fail_audit')
  const decisions=await Promise.all([decide(env,first,id,'approve',1),decide(env,second,id,'approve',1)])
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409])
  assert.equal(db.rows('admin_audit_logs').filter(a=>a.target_id===id).length,1)
  const select=token=>member(env,token,'onboarding/level',{level:'expert'})
  const selections=await Promise.all([select(pending),select(otherDevice)])
  assert.deepEqual(selections.map(r=>r.status).sort(),[200,409])
  assert.equal(db.rows('user_state').find(row=>row.user_id===id).version,1)
  const ready=cookie(selections.find(r=>r.status===200))
  const summary=await (await authMe({env,request:request('/api/auth/me?summary=1',ready)},{now:NOW})).json()
  assert.equal(summary.stage,'ready')
  assert.equal(summary.state,null)
  assert.equal(summary.user,null)
  assert.equal((await me(env,ready)).state.level,'expert')
})

test('회원 목록 페이지 이동 및 미구성·장애 시 회원 파일을 반환하지 않습니다',async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  const reviewer=await master(ctx,'first')
  for(let n=0;n<21;n++)await apply(ctx,'person'+n)
  const list=await (await member(env,reviewer,'admin/members')).json()
  assert.equal(list.total,21)
  assert.equal(list.members.length,20)
  const next=await (await member(env,reviewer,'admin/members?cursor='+encodeURIComponent(list.nextCursor))).json()
  assert.equal(next.nextCursor,null)
  assert.equal(new Set([...list.members,...next.members].map(m=>m.id)).size,21)
  assert.equal((await member(env,reviewer,'admin/members?cursor=wrong')).status,400)
  for(const failed of [{...env,AUTH_ENABLED:'0'},{...env,APP_DB:{prepare(){throw Error('offline')},batch:db.batch}}]){
    let forwarded=false
    const res=await guard({env:failed,request:request('/entries/jump.js',reviewer),next:()=>{forwarded=true} },NOW)
    assert.equal(res.status,503)
    assert.equal(forwarded,false)
  }
})

test('등급 변경은 마스터만 수행하고 배정 기능·경합·회수·이력·세션을 함께 처리합니다', async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  const root=await master(ctx,'first'), other=await master(ctx,'second')
  const relog=async name=>cookie((await completeLogin({...ctx,claims:{sub:name,email:name+'@example.org'}})).cbRes)
  const pending=await apply(ctx,'assistant')
  const id=db.rows('users').find(u=>u.auth_subject==='assistant').id
  const grade=(actor,grade,grants,version,decisionId=crypto.randomUUID(),target=id)=>
    member(env,actor,'admin/members/'+target+'/grade',{grade,grants,version,decisionId})
  const url='admin/members/'+id
  assert.equal((await grade(root,'division',[],1)).status,409)
  assert.equal((await decide(env,root,id,'approve',1)).status,200)
  const ready=cookie(await member(env,pending,'onboarding/level',{level:'expert'}))
  assert.equal((await me(env,ready)).user.grade,'guest')
  assert.equal((await grade(ready,'admin',['member:approve'],2)).status,403)
  for(const [g,grants] of [['master',[]],['admin',['member:manage_role']],['division',['member:approve']],
    ['admin',[]],['admin',['member:approve','member:approve']]])assert.equal((await grade(root,g,grants,2)).status,422)
  const key=crypto.randomUUID()
  assert.equal((await grade(root,'division',[],2,key)).status,200)
  assert.equal((await (await grade(root,'division',[],2,key)).json()).duplicate,true)
  assert.equal((await grade(root,'guest',[],2,key)).status,409)
  assert.equal((await grade(other,'guest',[],2)).status,409)
  assert.equal((await me(env,ready)).stage,'guest')
  const division=await relog('assistant')
  const info=await me(env,division)
  assert.equal(info.user.grade,'division')
  assert.equal(info.canAdmin,false)
  assert.ok(info.user.permissions.includes('community:share_lesson'))
  assert.equal((await grade(root,'admin',['member:approve'],3)).status,200)
  const manager=await relog('assistant')
  const profile=await me(env,manager)
  assert.equal(profile.canAdmin,true)
  assert.equal(profile.user.grade,'admin')
  assert.equal(profile.user.permissions.includes('post:moderate'),false)
  assert.equal((await member(env,manager,url)).status,404)
  assert.equal((await grade(manager,'guest',[],4)).status,403)
  assert.equal((await grade(root,'guest',[],1,crypto.randomUUID(),(await me(env,other)).user.id)).status,409)
  const target=await apply(ctx,'student')
  const targetId=db.rows('users').find(u=>u.auth_subject==='student').id
  const detail=async token=>(await member(env,token,'admin/members/'+targetId)).json()
  assert.equal((await detail(manager)).member.email,'student@example.org')
  assert.equal((await decide(env,manager,targetId,'approve',1)).status,200)
  assert.equal((await me(env,target)).stage,'level')
  assert.equal((await detail(manager)).member.email,'s***@example.org')
  assert.deepEqual((await detail(manager)).history,[])
  assert.equal((await decide(env,manager,targetId,'suspend',2)).status,403)
  assert.equal((await grade(other,'admin',['member:manage_status','admin:view_audit'],4)).status,200)
  assert.equal((await member(env,manager,'admin/members')).status,401)
  const status=await relog('assistant')
  assert.equal((await detail(status)).history.length,1)
  assert.equal((await decide(env,status,targetId,'suspend',2)).status,200)
  assert.equal((await decide(env,status,targetId,'restore',3)).status,200)
  assert.equal((await decide(env,status,id,'suspend',5)).status,403)
  assert.equal((await decide(env,status,targetId,'approve',4)).status,403)
  assert.equal((await grade(root,'guest',[],5)).status,200)
  assert.equal(db.rows('studio_admin_grants').length,0)
  assert.equal((await member(env,status,'admin/members')).status,401)
  assert.equal((await me(env,await relog('assistant'))).canAdmin,false)
  const log=await (await member(env,root,url)).json()
  assert.equal(log.member.version,6)
  assert.equal(log.history.filter(h=>h.action==='grade').length,4)
  assert.equal(log.history[0].previousGrade,'admin')
  assert.equal(log.history[0].grade,'guest')
  assert.deepEqual(db.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('운영자 예약 두 건과 Google 신원을 대조하고 예약이 불완전하면 권한을 차단합니다',async t=>{
  const ctx=await setup(t)
  const {env,db}=ctx
  delete env.MASTER_EMAILS
  for(const [i,name] of ['first','second'].entries()){
    const raw=new TextEncoder().encode('play-x:master:'+name+'@example.org')
    const digest=Buffer.from(await crypto.subtle.digest('SHA-256',raw)).toString('base64url')
    db.db.prepare('INSERT INTO studio_master_reservations(slot,email_digest) VALUES(?,?)').run(i+1,digest)
  }
  const first=await master(ctx,'first'), second=await master(ctx,'second')
  assert.equal((await me(env,first)).user.grade,'master')
  assert.equal((await me(env,second)).canAdmin,true)
  assert.equal((await me(env,await apply(ctx,'ordinary'))).stage,'pending')
  db.db.exec('DELETE FROM studio_master_reservations WHERE slot=2')
  assert.equal((await me(env,first)).canAdmin,false)
  assert.equal((await me(env,second)).canAdmin,false)
})


test('정기 정리는 만료된 임시 자료와 지정한 감사 기록만 지우고 R2 실패분을 재시도합니다',async t=>{
  const {default:care}=await import('../membership-care.mjs')
  const {db,env}=await setup(t)
  const day=86400000
  const at=n=>new Date(NOW-day*n).toISOString()
  const add=db.db.prepare(`INSERT INTO admin_audit_logs(id,action,target_type,target_id,created_at)
    VALUES(?,?,'user','u',?)`)
  for(const [id,action,age] of [['old','approve',366],['recent','approve',364],['reject','reject',14],['other','notice',400]])add.run(id,action,at(age))
  db.db.prepare(`INSERT INTO oauth_attempts VALUES ('expired',?),('new',?)`).run(at(1),at(-1))
  db.db.exec("INSERT INTO media_removals(r2_key) VALUES('failed'),('done')")
  let ok=false
  env.MEDIA_BUCKET={delete:async k=>{if(k==='failed'&&!ok)throw new Error('retry')}}
  await care.scheduled({scheduledTime:NOW},env)
  assert.deepEqual(db.rows('admin_audit_logs').map(r=>r.id).sort(),['other','recent'])
  assert.deepEqual(db.rows('oauth_attempts').map(r=>r.state_hash),['new'])
  assert.deepEqual(db.rows('media_removals').map(r=>[r.r2_key,r.attempts]),[['failed',1]])
  ok=true
  await care.scheduled({scheduledTime:NOW},env)
  assert.equal(db.rows('media_removals').length,0)
})

const setStep=(n,done=true,cat='design',epoch=0)=>({type:'set',cat,h:learningPaths[cat].h,n,done,epoch})
async function questSession(t){
  const ctx=await setup(t)
  const {env,db}=ctx
  const admin=await master(ctx,'first')
  const pending=await apply(ctx)
  const owner=db.rows('users').find(u=>u.auth_subject==='sample').id
  assert.equal((await decide(env,admin,owner,'approve',1)).status,200)
  const token=cookie(await member(env,pending,'onboarding/level',{level:'expert'}))
  const other=cookie((await completeLogin({...ctx,claims:{sub:'sample',email:'sample@example.org'}})).cbRes)
  const put=async(body,now=NOW,device=token)=>{
    const response=await authSync({env,request:new Request(ORIGIN+'/api/auth/sync',{
      method:'PUT',headers:{Origin:ORIGIN,Cookie:device,'Content-Type':'application/json'},
      body:JSON.stringify({owner,...body})
    })},{now})
    return {status:response.status,...await response.json()}
  }
  const sync=(baseVersion,ops,extra={},now,device)=>put({protocol:2,baseVersion,requestId:crypto.randomUUID(),ops,...extra},now,device)
  return {env,db,owner,token,other,admin,put,sync}
}

test('quest 0010 기존 lp1 및 version 보존',()=>{
  const db=new DatabaseSync(':memory:')
  try{
    db.exec(`CREATE TABLE user_state(version INTEGER,progress_json TEXT);
      INSERT INTO user_state VALUES(12,'{"v":1,"items":{"lp-design":{"h":"lp1","c":[2]}}}');`)
    db.exec(readFileSync(new URL('../../../migrations/app/0010_quest_state.sql',import.meta.url),'utf8'))
    const row=db.prepare('SELECT * FROM user_state').get()
    assert.equal(row.version,12)
    assert.deepEqual(JSON.parse(row.progress_json).items['lp-design'],{h:'lp1',c:[2]})
    assert.equal(row.quest_json,'{"v":1}')
  }finally{db.close()}
})

test('quest 두 기기 경합·재시도·중복·v1 보호·회원 격리와 탈퇴',async t=>{
  const {env,db,owner,token,other,admin,put,sync}=await questSession(t)
  const legacy={saved:['vibe'],progress:{v:1,items:{'lp-design':{h:'lp1',c:[2]}}},large:true}
  assert.equal((await put(legacy)).status,200)
  const results=await Promise.all([sync(2,[setStep(0)]),sync(2,[setStep(1)],{},NOW,other)])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const i=results.findIndex(r=>r.status===409)
  assert.equal(results[i].error.code,'version_conflict')
  assert.deepEqual(results[i].state,results[1-i].state)
  const {state}=await sync(3,[setStep(i)],{requestId:'retry'})
  assert.deepEqual(state.progress.items['lp-design'].c,[0,1,2])
  assert.deepEqual(state.saved,['vibe'])
  assert.equal(state.large,true)
  assert.deepEqual((await sync(3,[setStep(i)],{requestId:'retry'})).state,state)
  assert.deepEqual((await me(env,other)).state,state)
  const summary=await authMe({env,request:request('/api/auth/me?summary=1',other)},{now:NOW})
  assert.equal((await summary.json()).state,null)
  for(const items of [{},{'lp-design':{h:'lp1',c:[]},'lp-basics':{h:'lp1',c:[5]}}]){
    assert.deepEqual((await put({...legacy,progress:{v:1,items}})).state.progress,state.progress)
  }
  assert.equal((await sync(6,[],{},NOW,admin)).status,403)
  assert.deepEqual((await me(env,admin)).state.quest,{v:1})
  const result=await authDeleteAccount({env,request:new Request(ORIGIN+'/api/auth/account',{
    method:'DELETE',headers:{Origin:ORIGIN,Cookie:token,'Content-Type':'application/json'},body:'{"confirm":true}'
  })},{now:NOW})
  assert.equal(result.status,200)
  assert.equal(db.rows('user_state').some(row=>row.user_id===owner),false)
})

test('quest 서버 KST 자정·재체크·복습·초기화와 이전 epoch 차단',async t=>{
  const {sync}=await questSession(t)
  const midnight=Date.parse('2025-12-18T15:00:00Z'),day=86400000
  const review={type:'review',cat:'design'}
  const initial=await sync(1,[0,1,2,3].map(n=>setStep(n)),{},midnight-1)
  assert.equal(initial.status,200)
  assert.deepEqual(initial.state.quest.activity,{lastDay:'2025-12-18',run:1,best:1})
  const again=await sync(2,[setStep(1,false),setStep(1)],{},midnight)
  assert.equal(again.state.quest.tracks.design.doneAt[1],midnight-1)
  assert.deepEqual(again.state.quest.activity,initial.state.quest.activity)
  const next=await sync(3,[review,review],{},midnight)
  assert.deepEqual(next.state.quest.activity,{lastDay:'2025-12-19',run:2,best:2})
  const gap=await sync(4,[review],{},midnight+2*day)
  assert.deepEqual(gap.state.quest.activity,{lastDay:'2025-12-21',run:1,best:2})
  const reset=await sync(5,[{type:'reset',cat:'design',h:'lp1'}],{},midnight+2*day)
  const track=reset.state.quest.tracks.design
  assert.equal(track.epoch,1)
  assert.deepEqual(track.doneAt,{})
  assert.equal(track.firstClearAt,midnight-1)
  assert.ok(reset.state.quest.badges.includes('clear-design'))
  assert.deepEqual((await sync(6,[setStep(1)])).state.progress.items['lp-design'].c,[])
  assert.deepEqual((await sync(7,[setStep(0,true,'design',1)])).state.progress.items['lp-design'].c,[0])
})

test('quest 위조·순서·크기 검증과 9분야 완주',async t=>{
  const {sync}=await questSession(t)
  for(const ops of [[setStep(1,true,'basics')],[setStep(99)],[{...setStep(0),h:'bad'}],
    [{type:'review',cat:'design'}],[{...setStep(0),cat:'constructor'}],Array(65).fill(setStep(0))]){
    assert.equal((await sync(1,ops)).status,400)
  }
  assert.equal((await sync(1,[],{extra:'x'.repeat(36*1024)})).status,413)
  const fake={badges:['all-clear'],activity:{run:999},doneAt:{0:1},firstClearAt:1}
  const first=await sync(1,[{...setStep(0),...fake}],{...fake,quest:fake})
  assert.deepEqual(first.state.quest.badges,['first-step'])
  assert.equal(first.state.quest.tracks.design.doneAt[0],NOW)
  assert.equal(first.state.quest.activity.run,1)
  const ops=Object.entries(learningPaths).flatMap(([cat,path])=>path.steps.filter(s=>!s.retired&&!s.opt).map(s=>setStep(s.n,true,cat)))
  const full=await sync(2,ops)
  assert.ok(full.state.quest.badges.includes('all-clear'))
  assert.ok(Buffer.byteLength(JSON.stringify(full.state.quest))<=12000)
  assert.equal((await sync(3,[setStep(0,false,'basics')])).status,200)
})

test('quest 프런트 큐는 공용 기기 기록을 분리하고 충돌 두 번 뒤 미전송 작업만 재적용',async t=>{
  const {env,token,admin,sync}=await questSession(t)
  let device=token
  const store=new Map(),responses=[],events=[]
  const window={addEventListener(){},dispatchEvent(e){events.push(e.type)}}
  const node={addEventListener(){},append(){},classList:{add(){},remove(){},toggle(){}}}
  const context={
    window,location:{protocol:'https:',hash:''},crypto,structuredClone,AbortSignal,CustomEvent,
    document:{...node,body:node,createElement:()=>({}),querySelectorAll:()=>[],getElementById:()=>null,querySelector:()=>null},
    main:node,DATA:{paths:learningPaths,retired:{}},saved:new Set(),item:()=>true,
    setTimeout(){},clearTimeout(){},
    localStorage:{removeItem:key=>store.delete(key.slice('px-guide-'.length)),setItem(){}},
    saveStore(key,value){store.set(key,structuredClone(value));return true},
    readStore:(key,fallback)=>structuredClone(store.get(key)??fallback),
    async fetch(url,options){
      if(url==='/api/auth/me')return authMe({env,request:request(url,device)},{now:NOW})
      if(url!=='/api/auth/sync')return Response.json({})
      if(responses.length===1)await sync(2,[setStep(2)])
      const response=await authSync({env,request:new Request(ORIGIN+url,{
        ...options,headers:{...options.headers,Origin:ORIGIN,Cookie:device}
      })},{now:NOW})
      responses.push(response.status)
      return response
    }
  }
  context.saveStore('progress',{v:1,items:{'lp-design':{h:'lp1',c:[3]}}})
  const source=['account','reading-state'].map(name=>readFileSync(new URL('../../site/ui/v2/'+name+'.js',import.meta.url),'utf8')).join('\n')
  runInNewContext(source,context)
  const account=window.PXAccount,lp=window.PX_LEARNING_PATH
  await account.start()
  assert.equal(account.ownsProgress(),true)
  assert.equal(lp.get('design').done,0)
  assert.deepEqual(store.get('legacyStash').progress.items['lp-design'].c,[3])
  await sync(1,[setStep(1)])
  assert.equal(lp.toggle('basics',1,true).locked,true)
  assert.equal(lp.toggle('design',0,true).steps[0].doneState,true)
  assert.equal(await account.syncNow(),true)
  assert.deepEqual(responses,[409,409,200])
  assert.equal(lp.get('design').done,3)
  assert.deepEqual(lp.getBadges(),['first-step'])
  assert.equal(lp.getStreak().run,1)
  assert.ok(events.includes('px:quest-change'))
  lp.reset('design')
  lp.toggle('design',lp.get('design').steps[3].id,true)
  assert.equal(await account.syncNow(),true)
  assert.equal(lp.getTrackMeta('design').epoch,1)
  assert.deepEqual((await me(env,token)).state.progress.items['lp-design'].c,[3])
  device=admin
  await account.verifySessionOrRedirect()
  assert.equal(lp.get('design').done,0)
  assert.equal(lp.getBadges().length,0)
})
