import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { authDeleteAccount, membershipSession, sessionValues, purgeRemovedMedia } from '../auth.mjs'
import {
  postCommentItem,
  postComments,
  postItem,
  postReact,
  postReport,
  postsBoards,
  postsCollection
} from '../posts.mjs'
import { mediaItem, mediaUpload } from '../media.mjs'

const appMigration1 = readFileSync(new URL('../../../migrations/app/0001_community_core.sql', import.meta.url), 'utf8')
const appMigration2 = readFileSync(new URL('../../../migrations/app/0002_auth_unified_and_attachments.sql', import.meta.url), 'utf8')
const ORIGIN = 'https://play-x-studio.pages.dev'
const AUTH_SECRET = '0123456789abcdef0123456789abcdef'
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')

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

class FakeR2 {
  store = new Map()
  async put(key, value, opts = {}) {
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(await value.arrayBuffer())
    this.store.set(key, { bytes, opts })
  }
  async get(key) {
    const entry = this.store.get(key)
    if (!entry) return null
    return { body: entry.bytes, size: entry.bytes.length, httpMetadata: entry.opts.httpMetadata }
  }
  async delete(key) {
    this.store.delete(key)
  }
}

async function createUser(env, { email, name, nickname, roleId = 'member', now }) {
  const db = env.APP_DB.db
  const id = crypto.randomUUID()
  const stamp = new Date(now).toISOString()
  const session = await sessionValues(env,new Request(ORIGIN),now)
  db.prepare(`INSERT INTO users (id,email,email_verified,auth_provider,auth_subject,nickname,display_name,role_id)
    VALUES(?,?,1,'google',?,?,?,?)`).run(id,email,id,nickname,name,roleId)
  db.prepare(`INSERT INTO memberships (user_id,status,terms_version,privacy_version,applied_at)
    VALUES(?,'approved','test','test',?)`).run(id,stamp)
  db.prepare(`INSERT INTO user_state (user_id,level,level_selected_at,updated_at)
    VALUES(?,'expert',?,?)`).run(id,stamp,now)
  db.prepare(`INSERT INTO user_sessions (id,user_id,token_hash,access_scope,expires_at,created_at,last_seen_at)
    VALUES(?,?,?,'guide',?,?,?)`).run(crypto.randomUUID(),id,session.hash,session.expires,stamp,stamp)
  return {user:{id},cookie:session.cookie[1].split(';')[0]}
}

function setup(t, envOverrides = {}) {
  const db = new FakeD1()
  const bucket = new FakeR2()
  t.after(() => db.db.close())
  const env = {
    AUTH_ENABLED: '1',
    AUTH_SECRET,
    APP_DB: db,
    MEDIA_BUCKET: bucket,
    ...envOverrides
  }
  return { db, bucket, env }
}

test('게시판 목록·글쓰기·수정·삭제·권한 격리·감사 로그 흐름', async t => {
  const { db, env } = setup(t)
  const now = 1_766_300_000_000

  const guestBoards = await postsBoards({ request: new Request(`${ORIGIN}/api/posts/boards`), env }, { now })
  assert.equal(guestBoards.status,401)

  const member = await createUser(env, { email: 'm1@school.kr', name: '김회원', nickname: '김회원', now })
  const other = await createUser(env, { email: 'm2@school.kr', name: '이회원', nickname: '이회원', now: now + 10 })
  const mod = await createUser(env, { email: 'mod@school.kr', name: '박운영', nickname: '박운영', roleId: 'moderator', now: now + 20 })
  const legacy = await membershipSession(new Request(ORIGIN,{headers:{Cookie:mod.cookie}}),env,now+30)
  assert.equal(legacy.canAdmin,false,'기존 게시판 운영자에게 회원 관리 권한이 자동 부여되었습니다.')

  // 일반 회원 게시판 권한: notice는 작성 불가, free/ideas/training/showcase는 작성 가능
  const mBoards = await (await postsBoards({
    request: new Request(`${ORIGIN}/api/posts/boards`, { headers: { Cookie: member.cookie } }),
    env
  }, { now })).json()
  assert.equal(mBoards.boards.length,5)
  assert.equal(mBoards.boards.find(b => b.id === 'notice').canWrite, false)
  assert.equal(mBoards.boards.find(b => b.id === 'free').canWrite, true)

  // 일반 회원이 공지사항(notice)에 글쓰기 시도 -> 403 차단
  const noticeFail = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ boardId: 'notice', title: '무단 공지', content: '차단되어야 함' })
    }),
    env
  }, { now })
  assert.equal(noticeFail.status, 403)

  // 일반 회원이 상단 고정(isPinned) 시도 -> 403 차단
  const pinFail = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ boardId: 'free', title: '고정 시도', content: '차단되어야 함', isPinned: true })
    }),
    env
  }, { now })
  assert.equal(pinFail.status, 403)

  // 일반 회원 자유게시판 글쓰기 성공
  const createRes = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({
        boardId: 'free',
        title: 'Phaser 수업 아이디어 공유',
        content: '5학년 수학 퀴즈 게임 만들어 봤습니다.',
        tags: ['Phaser', '수학', 'phaser']
      })
    }),
    env
  }, { now: now + 100 })
  assert.equal(createRes.status, 201)
  const { post } = await createRes.json()
  assert.deepEqual(post.tags, ['Phaser', '수학'])
  assert.equal(post.author.nickname, '김회원')

  // 목록 조회 & 검색
  const listRes = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts?board=free&q=Phaser`, {headers:{Cookie:other.cookie}}),
    env
  }, { now: now + 200 })
  const listBody = await listRes.json()
  assert.equal(listBody.total, 1)
  assert.equal(listBody.items[0].id, post.id)

  // 상세 조회 시 조회수 증가
  const detailRes = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, {headers:{Cookie:other.cookie}}),
    env,
    params: { id: post.id }
  }, { now: now + 300 })
  const detailBody = await detailRes.json()
  assert.equal(detailBody.post.viewCount, 1)

  // 타인이 수정 시도 -> 403 차단
  const otherEdit = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, {
      method: 'PATCH',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: other.cookie },
      body: JSON.stringify({ title: '가로채기' })
    }),
    env,
    params: { id: post.id }
  }, { now: now + 400 })
  assert.equal(otherEdit.status, 403)

  // 작성자 본인 수정 -> 200
  const ownEdit = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, {
      method: 'PATCH',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ expectedVersion: 1, title: 'Phaser 수업 아이디어 (수정)' })
    }),
    env,
    params: { id: post.id }
  }, { now: now + 500 })
  assert.equal(ownEdit.status, 200)
  assert.equal((await ownEdit.json()).post.title, 'Phaser 수업 아이디어 (수정)')

  // 운영자가 숨김 + 댓글 잠금 처리 -> 감사 로그 자동 기록
  const modRes = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, {
      method: 'PATCH',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: mod.cookie },
      body: JSON.stringify({ expectedVersion: 2, status: 'hidden', isLocked: true, reason: '검토 필요' })
    }),
    env,
    params: { id: post.id }
  }, { now: now + 600 })
  assert.equal(modRes.status, 200)
  const audits = db.rows('admin_audit_logs')
  assert.equal(audits.length, 1)
  assert.equal(audits[0].action, 'post.moderate')
  assert.equal(audits[0].reason, '검토 필요')

  // 숨김 글은 일반 회원에게 404, 운영자에게는 200
  const hiddenForMember = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, {headers:{Cookie:other.cookie}}),
    env,
    params: { id: post.id }
  }, { now: now + 700 })
  assert.equal(hiddenForMember.status, 404)

  const hiddenMod = await postItem({
    request: new Request(`${ORIGIN}/api/posts/${post.id}`, { headers: { Cookie: mod.cookie } }),
    env,
    params: { id: post.id }
  }, { now: now + 700 })
  assert.equal(hiddenMod.status, 200)

  // 작성 글이 있는 회원이 탈퇴하면 FK 보존을 위해 안전 익명화(withdrawn) 처리
  const withdrawRes = await authDeleteAccount({
    request: new Request(`${ORIGIN}/api/auth/account`, {
      method: 'DELETE',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({ confirm: true })
    }),
    env
  }, { now: now + 800 })
  assert.equal(withdrawRes.status, 200)
  const withdrawnUser = db.db.prepare('SELECT status, display_name, password_hash FROM users WHERE id = ?').get(member.user.id)
  assert.equal(withdrawnUser.status, 'withdrawn')
  assert.equal(withdrawnUser.display_name, '탈퇴한 회원')
  assert.equal(withdrawnUser.password_hash, null)
})

test('댓글·대댓글·잠금·좋아요/북마크 토글·중복 신고 방지 및 Turnstile 검증', async t => {
  const { db, env } = setup(t, {
    TURNSTILE_ENABLED: '1',
    TURNSTILE_SITE_KEY: '0x4AAAAAA_site',
    TURNSTILE_SECRET: '0x4AAAAAA_secret',
    TURNSTILE_HOSTNAMES: 'play-x-studio.pages.dev'
  })
  const now = 1_766_400_000_000
  const okTs = async (_url, init) => {
    const form = new URLSearchParams(init.body)
    const token = form.get('response')
    return Response.json({ success: true, action: token, hostname: 'play-x-studio.pages.dev' })
  }

  const {cookie} = await createUser(env,{email:'u1@school.kr',name:'최교사',nickname:'최교사',now})

  // 게시글 작성(Turnstile action='post_create')
  const pRes = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ boardId: 'free', category: 'tips', title: '수업 팁', content: '본문입니다.', turnstileToken: 'post_create' })
    }),
    env
  }, { now: now + 10, fetch: okTs })
  assert.equal(pRes.status, 201)
  const postId = (await pRes.json()).post.id

  // 댓글 작성 시 Turnstile 누락 -> 400
  const cNoTs = await postComments({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ content: '토큰 없음' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 20 })
  assert.equal(cNoTs.status, 400)

  // 댓글 + 대댓글 작성 성공
  const c1Res = await postComments({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ content: '좋은 팁 감사합니다!', turnstileToken: 'comment_create' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 30, fetch: okTs })
  assert.equal(c1Res.status, 201)
  const c1Id = (await c1Res.json()).comment.id

  const c2Res = await postComments({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ content: '저도 써봤어요', parentId: c1Id, turnstileToken: 'comment_create' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 40, fetch: okTs })
  assert.equal(c2Res.status, 201)
  assert.equal(db.db.prepare('SELECT comment_count FROM posts WHERE id = ?').get(postId).comment_count, 2)

  // 댓글 수정 및 삭제(소프트 삭제 + count 감소 + 마스킹 확인)
  const cEdit = await postCommentItem({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments/${c1Id}`, {
      method: 'PATCH',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ content: '수정된 댓글입니다.' })
    }),
    env,
    params: { id: postId, commentId: c1Id }
  }, { now: now + 50 })
  assert.equal(cEdit.status, 200)

  const cDel = await postCommentItem({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments/${c1Id}`, {
      method: 'DELETE',
      headers: { Origin: ORIGIN, Cookie: cookie }
    }),
    env,
    params: { id: postId, commentId: c1Id }
  }, { now: now + 60 })
  assert.equal(cDel.status, 200)
  assert.equal(db.db.prepare('SELECT comment_count FROM posts WHERE id = ?').get(postId).comment_count, 1)

  const listC = await (await postComments({
    request: new Request(`${ORIGIN}/api/posts/${postId}/comments`, {headers:{Cookie:cookie}}),
    env,
    params: { id: postId }
  }, { now: now + 70 })).json()
  assert.equal(listC.items[0].content, '삭제된 댓글입니다.')
  assert.equal(listC.items[0].author, null)

  // 좋아요 토글 (켜기 -> 끄기)
  const likeOn = await (await postReact({
    request: new Request(`${ORIGIN}/api/posts/${postId}/react`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ kind: 'like' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 80 })).json()
  assert.deepEqual(likeOn, { kind: 'like', active: true, likeCount: 1 })

  const likeOff = await (await postReact({
    request: new Request(`${ORIGIN}/api/posts/${postId}/react`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ kind: 'like' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 90 })).json()
  assert.deepEqual(likeOff, { kind: 'like', active: false, likeCount: 0 })

  // 신고 접수 및 중복 신고 409 차단
  const rep1 = await postReport({
    request: new Request(`${ORIGIN}/api/posts/${postId}/report`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ reasonCode: 'spam', detail: '광고성 내용' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 100 })
  assert.equal(rep1.status, 201)

  const rep2 = await postReport({
    request: new Request(`${ORIGIN}/api/posts/${postId}/report`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ reasonCode: 'spam' })
    }),
    env,
    params: { id: postId }
  }, { now: now + 110 })
  assert.equal(rep2.status, 409)
})

test('Cloudflare R2 사진·파일 첨부 업로드, 매직바이트 검증, 게시글 연결, 안전 헤더 스트리밍, 삭제', async t => {
  const { db, bucket, env } = setup(t)
  const now = 1_766_500_000_000
  const author = await createUser(env, { email: 'up@school.kr', name: '업로더', nickname: '업로더', now })
  const viewer = await createUser(env, { email: 'vw@school.kr', name: '방문자', nickname: '방문자', now: now + 10 })

  // 1. 위조된 PNG (HTML 내용에 image/png 선언) -> 415 차단
  const spoofForm = new FormData()
  spoofForm.append('file', new File(['<script>alert(1)</script>'], 'evil.png', { type: 'image/png' }))
  const spoofRes = await mediaUpload({
    request: new Request(`${ORIGIN}/api/media/upload`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: author.cookie },
      body: spoofForm
    }),
    env
  }, { now })
  assert.equal(spoofRes.status, 415)

  // 2. SVG 업로드 차단 -> 415
  const svgForm = new FormData()
  svgForm.append('file', new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'x.svg', { type: 'image/svg+xml' }))
  const svgRes = await mediaUpload({
    request: new Request(`${ORIGIN}/api/media/upload`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: author.cookie },
      body: svgForm
    }),
    env
  }, { now })
  assert.equal(svgRes.status, 415)

  // 3. 정상 PNG 및 PDF 업로드
  const pngForm = new FormData()
  pngForm.append('file', new File([PNG_BYTES], '게임화면.png', { type: 'image/png' }))
  const pngRes = await mediaUpload({
    request: new Request(`${ORIGIN}/api/media/upload`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: author.cookie },
      body: pngForm
    }),
    env
  }, { now })
  assert.equal(pngRes.status, 201)
  const pngAtt = (await pngRes.json()).attachment
  assert.equal(pngAtt.kind, 'image')
  assert.equal(bucket.store.size, 1)

  const pdfForm = new FormData()
  pdfForm.append('file', new File([PDF_BYTES], '수업안.pdf', { type: 'application/pdf' }))
  const pdfRes = await mediaUpload({
    request: new Request(`${ORIGIN}/api/media/upload`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: author.cookie },
      body: pdfForm
    }),
    env
  }, { now })
  assert.equal(pdfRes.status, 201)
  const pdfAtt = (await pdfRes.json()).attachment
  assert.equal(pdfAtt.kind, 'file')

  // pending 상태는 타인 접근 차단(404), 업로더는 접근 가능(200)
  const pendingOther = await mediaItem({
    request: new Request(`${ORIGIN}/api/media/${pngAtt.id}`, { headers: { Cookie: viewer.cookie } }),
    env,
    params: { id: pngAtt.id }
  }, { now })
  assert.equal(pendingOther.status, 404)

  // 4. 게시글에 첨부 연결(즉시 공개되는 자유 게시판) -> 보호 스트리밍 및 안전 헤더 확인
  const pRes = await postsCollection({
    request: new Request(`${ORIGIN}/api/posts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: author.cookie },
      body: JSON.stringify({
        boardId: 'free',
        title: '사진 첨부 테스트',
        content: '첨부 확인용',
        attachmentIds: [pngAtt.id, pdfAtt.id]
      })
    }),
    env
  }, { now: now + 50 })
  assert.equal(pRes.status, 201)
  assert.equal((await pRes.json()).post.attachments.length, 2)

  const guest = await mediaItem({request:new Request(`${ORIGIN}/api/media/${pngAtt.id}`),env,params:{id:pngAtt.id}},{now:now+59})
  assert.equal(guest.status,401)
  // PNG는 inline + sandbox CSP + nosniff
  const getPng = await mediaItem({
    request: new Request(`${ORIGIN}/api/media/${pngAtt.id}`, {headers:{Cookie:viewer.cookie}}),
    env,
    params: { id: pngAtt.id }
  }, { now: now + 60 })
  assert.equal(getPng.status, 200)
  assert.equal(getPng.headers.get('Cache-Control'),'private, no-store')
  assert.equal(getPng.headers.get('Content-Type'), 'image/png')
  assert.match(getPng.headers.get('Content-Disposition'), /^inline;/)
  assert.equal(getPng.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox")
  assert.equal(getPng.headers.get('X-Content-Type-Options'), 'nosniff')

  // PDF는 attachment 강제 다운로드
  const getPdf = await mediaItem({
    request: new Request(`${ORIGIN}/api/media/${pdfAtt.id}`, {headers:{Cookie:viewer.cookie}}),
    env,
    params: { id: pdfAtt.id }
  }, { now: now + 60 })
  assert.equal(getPdf.status, 200)
  assert.match(getPdf.headers.get('Content-Disposition'), /^attachment;/)

  // 타인 삭제 차단(403), 업로더 삭제 성공(200 + R2 제거)
  const delOther = await mediaItem({
    request: new Request(`${ORIGIN}/api/media/${pngAtt.id}`, {
      method: 'DELETE',
      headers: { Origin: ORIGIN, Cookie: viewer.cookie }
    }),
    env,
    params: { id: pngAtt.id }
  }, { now: now + 70 })
  assert.equal(delOther.status, 403)

  const delOwn = await mediaItem({
    request: new Request(`${ORIGIN}/api/media/${pngAtt.id}`, {
      method: 'DELETE',
      headers: { Origin: ORIGIN, Cookie: author.cookie }
    }),
    env,
    params: { id: pngAtt.id }
  }, { now: now + 80 })
  assert.equal(delOwn.status, 200)
  assert.equal(bucket.store.size, 1)

  // R2 장애가 나도 회원 자료와 첨부 접근은 즉시 제거하고 저장소 정리를 재시도합니다.
  const originalDelete=bucket.delete.bind(bucket)
  bucket.delete=async()=>{throw Error('offline')}
  const withdraw=await authDeleteAccount({
    request:new Request(`${ORIGIN}/api/auth/account`,{method:'DELETE',
      headers:{Origin:ORIGIN,'Content-Type':'application/json',Cookie:author.cookie},body:JSON.stringify({confirm:true})}),env
  },{now:now+90})
  assert.equal(withdraw.status,200)
  assert.equal(db.rows('post_attachments').length,0)
  assert.equal(db.rows('media_removals')[0].attempts,1)
  assert.equal(bucket.store.size,1)
  bucket.delete=originalDelete
  await purgeRemovedMedia(env)
  assert.equal(db.rows('media_removals').length,0)
  assert.equal(bucket.store.size,0)
})

test('분과 자료는 탈퇴·등급 회수와 10년 뒤 만료 정리에도 보존하고 일반 파일은 정리한다',async t=>{
  const {default:care}=await import('../membership-care.mjs')
  const {db,env,bucket}=setup(t)
  const now=Date.UTC(2026,11,27)
  const author=await createUser(env,{email:'author@example.org',name:'작성자',nickname:'작성자',roleId:'division',now})
  const guest=await createUser(env,{email:'member@example.org',name:'회원',nickname:'회원',now})
  const context=(actor,path,method='GET',data,params={})=>{
    const form=data instanceof FormData
    const headers={Cookie:actor.cookie,Origin:ORIGIN}
    if(!form&&data)headers['Content-Type']='application/json'
    return {env,params,request:new Request(ORIGIN+path,{method,headers,body:form?data:JSON.stringify(data)})}
  }
  const upload=async name=>{
    const form=new FormData()
    form.append('file',new File([PDF_BYTES],name,{type:'application/pdf'}))
    const result=await mediaUpload(context(author,'/api/media/upload','POST',form),{now})
    assert.equal(result.status,201)
    return (await result.json()).attachment.id
  }
  const doc=await upload('공동자료.pdf')
  const gameFile=await upload('제작과정.pdf')
  const slides=await upload('연수자료.pdf')
  const personal=await upload('일반자료.pdf')
  await upload('올리지않은파일.pdf')
  const publish=async (boardId,attachment,extra={})=>{
    const response=await postsCollection(context(author,'/api/posts','POST',{
      boardId,title:'연구회 기록',content:'교실 게임 아이디어',attachmentIds:[attachment],...extra
    }),{now})
    const result=await response.json()
    assert.equal(response.status,201,boardId+': '+result.message)
    return result.post
  }
  await publish('free',personal)
  const {id}=await publish('ideas',doc,{category:'quiz'})
  // 분과원은 바로 공개하고, 게스트로 변경한 뒤의 제출은 심사를 거칩니다.
  const lecture=await upload('공동연수.pdf')
  const shared=await publish('training',lecture,{category:'slides'})
  assert.equal(shared.reviewStatus,'approved')
  db.db.prepare("UPDATE users SET role_id='member' WHERE id=?").run(author.user.id)
  const game=await publish('showcase',gameFile,{game:{summary:'공동 연구 게임',
    playUrl:'https://games.example.com/board',selfCheck:[true,true,true,true,true]}})
  assert.equal(game.reviewStatus,'pending')
  const training=await publish('training',slides,{category:'slides'})
  assert.equal(training.reviewStatus,'pending')
  const comments='/api/posts/'+id+'/comments'
  const reply=await postComments(context(author,comments,'POST',{content:'응용 아이디어'},{id}),{now})
  assert.equal(reply.status,201)
  const file=(who)=>context(who,'/api/media/'+doc,'GET',undefined,{id:doc})
  const read=(who)=>context(who,'/api/posts/'+id,'GET',undefined,{id})
  const keys=db.rows('studio_material_files').map(r=>r.r2_key).sort()
  const key=db.rows('studio_material_files').find(r=>r.id===doc).r2_key
  assert.equal(keys.length,4)
  assert.throws(()=>db.db.prepare('DELETE FROM post_attachments WHERE id=?').run(doc),/studio material/)
  assert.throws(()=>db.db.prepare('DELETE FROM posts WHERE id=?').run(id),/division post/)
  assert.equal((await mediaItem(context(guest,'/api/media/'+lecture,'GET',undefined,{id:lecture}),{now})).status,200)
  assert.equal((await postItem(read(guest),{now})).status,200)
  assert.equal((await mediaItem(context(guest,'/api/media/'+gameFile,'GET',undefined,{id:gameFile}),{now})).status,404)
  const withdrawn=await authDeleteAccount(context(author,'/api/auth/account','DELETE',{confirm:true}),{now})
  assert.equal(withdrawn.status,200)
  assert.equal(db.rows('users').find(r=>r.id===author.user.id).status,'withdrawn')
  assert.deepEqual(db.rows('post_attachments').map(r=>r.id).sort(),[doc,gameFile,slides,lecture].sort())
  assert.deepEqual([...bucket.store.keys()].sort(),keys)
  // 오래된 대기열이 남아 있어도 실제 파일을 제거해서는 안 됩니다.
  db.db.prepare('INSERT INTO media_removals(r2_key) VALUES(?)').run(key)
  const later=Date.UTC(2036,11,27)
  await care.scheduled({scheduledTime:later},env)
  assert.equal(db.rows('media_removals').length,0)
  assert.equal(db.rows('user_sessions').length,0)
  assert.deepEqual(db.rows('studio_material_files').map(r=>r.r2_key).sort(),keys)
  assert.deepEqual([...bucket.store.keys()].sort(),keys)
  assert.equal(db.rows('post_revisions').filter(r=>r.review_status==='pending').length,2)
  const reader=await createUser(env,{email:'reader@example.org',name:'동료',nickname:'동료',roleId:'division',now:later})
  const post=(await (await postItem(read(reader),{now:later})).json()).post
  assert.equal(post.content,'교실 게임 아이디어')
  assert.equal(post.attachments[0].id,doc)
  const discussion=await postComments(context(reader,comments,'GET',undefined,{id}),{now:later})
  assert.equal((await discussion.json()).items[0].content,'응용 아이디어')
  const download=await mediaItem(file(reader),{now:later})
  assert.equal(download.status,200)
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()),PDF_BYTES)
  assert.deepEqual(db.db.prepare('PRAGMA foreign_key_check').all(),[])
})
