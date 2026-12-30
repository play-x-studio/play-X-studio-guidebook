// 로컬 전용 테스트 서버로 승인 회원 세션을 주입해 보호된 가이드(/guide/)의 글 열기·검색·모형·권한·커뮤니티를 검증합니다.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const rawArgs = process.argv.slice(2)
let baseArg = process.env.PX_CHECK_BASE || ''
let dir = process.env.PX_CHECK_DIR || path.join(root, 'pages-v2')
const posArgs = []
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === '--base' && rawArgs[i + 1]) { baseArg = rawArgs[++i]; continue }
  if (rawArgs[i] === '--dir' && rawArgs[i + 1]) { dir = path.resolve(rawArgs[++i]); continue }
  posArgs.push(rawArgs[i])
}
const output = posArgs[0]

const guideHtmlRaw = fs.readFileSync(path.join(dir, 'guide', 'index.html'), 'utf8')
const buildMatch = guideHtmlRaw.match(/catalog\.js\?v=([a-f0-9]+)/)
assert(buildMatch, 'guide/index.html에서 catalog.js 빌드 버전을 찾을 수 없습니다.')
const build = buildMatch[1]
const landingHtmlRaw = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
const landingMatch = landingHtmlRaw.match(/landing\.js\?v=([a-f0-9]+)/)
assert(landingMatch && landingMatch[1] === build, '루트 index.html과 guide/index.html의 빌드 버전이 일치하지 않습니다.')

const LOCAL_GUIDE_TOKEN = 'local-test-guide-token'
const TEST_MEMBER_AUTH = {
  enabled: true,
  providers: { google: true, email: false },
  stage: 'ready',
  canAdmin: false,
  pendingCount: 0,
  user: {
    id: 'tester',
    email: 'test@example.invalid',
    name: '교사',
    nickname: '교사',
    roleId: 'member',
    grade: 'guest',
    roleName: '게스트',
    permissions: []
  },
  state: {
    level: 'expert',
    large: false,
    saved: [],
    progress: { v: 1, items: {} },
    version: 1
  }
}

const MIMES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream'
}
const LANDING_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'"
const LEGAL_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'"
const GUIDE_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'"

// 로컬 전용(127.0.0.1) 테스트 서버: 보호 가이드 HTML 토큰 주입과 승인 회원 기본 응답을 제공합니다.
function startLocalServer(siteDir) {
  const absRoot = path.resolve(siteDir)
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const p = decodeURIComponent(url.pathname)
    if (p === '/api/auth/me' && req.method === 'GET') {
      const body = JSON.stringify(TEST_MEMBER_AUTH)
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      })
      return res.end(body)
    }
    if (p === '/guide' || p === '/guide/' || p === '/guide/index' || p === '/guide/index.html') {
      const file = path.join(absRoot, 'guide', 'index.html')
      return fs.readFile(file, 'utf8', (err, text) => {
        if (err) { res.writeHead(404); return res.end() }
        const injected = text.replace('__PX_GUIDE_TOKEN__', LOCAL_GUIDE_TOKEN)
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': GUIDE_CSP,
          'Cache-Control': 'private, no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff'
        })
        res.end(req.method === 'HEAD' ? undefined : injected)
      })
    }
    let rel = p
    if (rel === '/') rel = '/index.html'
    else if (rel === '/privacy' || rel === '/terms') rel += '.html'
    const full = path.resolve(absRoot, '.' + rel)
    if (!full.startsWith(absRoot + path.sep) && full !== absRoot) {
      res.writeHead(403); return res.end()
    }
    fs.readFile(full, (err, data) => {
      if (err) { res.writeHead(404); return res.end() }
      const ext = path.extname(full)
      const headers = {
        'Content-Type': MIMES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      }
      if (ext === '.html') {
        headers['Content-Security-Policy'] = rel === '/index.html' ? LANDING_CSP : LEGAL_CSP
      }
      res.writeHead(200, headers)
      res.end(req.method === 'HEAD' ? undefined : data)
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({ server, rootBase: `http://127.0.0.1:${port}/`, guideBase: `http://127.0.0.1:${port}/guide/` })
    })
  })
}

let rootBase = ''
let guideBase = ''

// 마스코트는 OS의 동작 줄이기와 관계없이 움직이고, '가만히 있기'로만 멈춥니다.
const mascot = async p => {
  await p.waitForFunction(() => PXPet.debug().live || PXPet.debug().failed, null, { timeout: 30000 })
  const state = () => p.evaluate(() => { const { live, frame, y, name } = PXPet.debug(); return { live, frame, y, name } })
  const a = await state()
  assert(a.live, '고양이 3D 모형을 표시하지 못했습니다.')
  // frame은 동작별 시각입니다. 측정 중 자율 산책이 시작되어 0으로 돌아가지 않게 합니다.
  await p.evaluate(() => PXPet.hold(6e4))
  await p.waitForFunction(t => PXPet.debug().frame > t + .2, a.frame)
  await p.focus('#pet .petHit'); await p.keyboard.press('Shift+F10')
  await p.click('#petMenu [data-act=still]')
  await p.waitForTimeout(150)
  const b = await state(); await p.waitForTimeout(400)
  assert.equal((await state()).frame, b.frame, '가만히 있기에도 고양이가 움직입니다.')
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('px-guide-chat')).petStill), true)
  await p.evaluate(() => PXPet.hold(6e4))
  await p.focus('#pet .petHit'); await p.keyboard.press('Shift+F10')
  await p.click('#petMenu [data-act=still]')
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('px-guide-chat')).petStill), false)
  await p.waitForFunction(t => PXPet.debug().frame > t + .2, b.frame)
}

// 고양이 3D 물리 상호작용: 끌기·착지·집 넣기/꺼내기·집 끌기·클릭 채팅 열기를 확인합니다.
const petInteraction = async p => {
  const settled = () => p.waitForFunction(() => { const d = PXPet.debug(); return !d.busy && d.z === 0 })
  await p.waitForFunction(() => PXPet.debug().live || PXPet.debug().failed, null, { timeout: 30000 })
  // 스스로 걷던 중이면 누를 자리가 어긋나므로, 다음 산책을 미루고 멈출 때까지 기다립니다.
  assert(await p.evaluate(() => { PXPet.hold(6e4); return PXPet.debug().live }), '고양이 3D 모형을 표시하지 못했습니다.')
  await settled()
  const at = await p.locator('#pet .petHit').boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x - 60, y - 80, { steps: 4 })
  // 움직이던 중에 바로 놓으면 던지기로 받아들여 멀리 날아갑니다. 잠깐 멈췄다가 놓습니다.
  await p.waitForTimeout(250); await p.mouse.up()
  assert(await p.evaluate(() => document.querySelector('#chat').hidden), '끌었는데 채팅창이 열렸습니다.')
  const mark = await p.evaluate(() => { PXPet.hold(6e4); const { x, y } = PXPet.debug(); return { x, y } })
  await settled()
  const rest = await p.evaluate(() => { const { x, y } = PXPet.debug(); return { x, y } })
  assert(Math.hypot(rest.x - mark.x, rest.y - mark.y) < 2, '놓은 자리에 착지하지 않았습니다.')
  await p.evaluate(() => PXPet.home())
  // 집의 크기·기울기 스프링이 가라앉은 뒤 눌러야 클릭 안정화 재시도 지연을 막습니다.
  await p.waitForFunction(() => {
    const d = PXPet.debug()
    return d.mode === 'home' && !d.busy && Math.abs(d.hut.r) < .01 && Math.abs(d.hut.k - 1) < .04
  })
  assert(await p.evaluate(() => !document.querySelector('#petHomeFront').hidden && JSON.parse(localStorage.getItem('px-guide-chat')).petHome), '집에 들어간 상태를 저장하지 않았습니다.')
  await p.click('#pet .petHit')
  await p.waitForFunction(() => { const d = PXPet.debug(); return d.mode === 'free' && !d.busy })
  assert(await p.evaluate(() => { PXPet.hold(6e4); return document.querySelector('#chat').hidden }), '집에서 나오는 누르기에 채팅창이 열렸습니다.')
  // 집도 끌어서 옮깁니다. 끈 뒤에 집에 들어가거나 나오지 않습니다.
  await p.waitForFunction(() => PXPet.debug().hut.k < .62)
  const door = await p.locator('#petHome button').boundingBox(), hx = door.x + door.width / 2, hy = door.y + door.height * .3
  await p.mouse.move(hx, hy); await p.mouse.down(); await p.mouse.move(hx - 50, hy - 90, { steps: 5 }); await p.waitForTimeout(250); await p.mouse.up()
  await p.waitForFunction(() => { const d = PXPet.debug(); return !d.hut.busy && !d.busy })
  assert(await p.evaluate(() => {
    PXPet.hold(6e4)
    const d = PXPet.debug()
    return d.hut.z === 0 && Math.abs(JSON.parse(localStorage.getItem('px-guide-chat')).petHomePos[0] - d.hut.x / innerWidth) < .01
  }), '집을 놓은 자리가 저장되지 않았습니다.')
  if (await p.evaluate(() => PXPet.debug().mode === 'home')) {
    await p.evaluate(() => PXPet.out())
    await p.waitForFunction(() => { const d = PXPet.debug(); return d.mode === 'free' && !d.busy })
    await p.evaluate(() => PXPet.hold(6e4))
  }
  await p.waitForTimeout(380)
  await settled()
  await p.evaluate(() => PXPet.hold(6e4))
  await p.click('#pet .petHit')
  await p.waitForFunction(() => !document.querySelector('#chat').hidden)
  await p.keyboard.press('Escape')
  assert(await p.evaluate(() => document.querySelector('#chat').hidden && document.activeElement.classList.contains('petHit')), '움직이는 고양이에서 채팅창을 닫은 뒤 초점이 돌아오지 않았습니다.')
}

// 채팅창 대화·추론·한글 조합·SSE·XSS 방어·삭제 실행취소·보관·내보내기·복원을 확인합니다.
const chatDialog = async (p, asked) => {
  await p.waitForSelector('#pet:not([hidden]) .petHit')
  await p.click('#pet .petHit')
  await p.waitForFunction(() => document.querySelector('[data-usage]')?.innerText.includes('10/50'))
  await p.click('[data-effort]'); await p.click('[data-level=high]')
  const box = p.locator('#chat textarea')
  await box.fill('유니티에서 점프가 두 번 되는 문제를 고치고 싶어요')
  await box.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.equal(asked.length, 0, '한글 조합 중에 질문을 보냈습니다.')
  await box.press('Enter')
  await p.waitForSelector('.turnActions [data-deeper]')
  assert.equal(asked[0].effort, 'high'); assert(asked[0].ids.length > 0 && asked[0].ids.length <= 12)
  assert.equal(await p.locator('.replyBody img').count(), 0, '답변의 HTML이 실행됐습니다.')
  assert.equal(await p.locator('.replyBody li').count(), 2)
  assert.match(await p.innerText('[data-usage]'), /11\/50/)
  // 삭제 되돌리기, 보관, 꺼내기
  const menu = async act => { await p.click('.talkRow .more'); await p.click('.chatPopup [' + act + ']') }
  await menu('data-delete'); await p.waitForSelector('.welcome'); await p.click('[data-undo]')
  await p.waitForSelector('.talkRow'); await menu('data-keep')
  await p.waitForFunction(() => !document.querySelector('.talkRow'))
  await p.click('.chatTools [data-settings]'); await p.click('.setLink[data-archive]')
  const saved = p.waitForEvent('download'); await p.click('.archiveRows [data-export]'); assert.match((await saved).suggestedFilename(), /\.md$/)
  await p.click('.archiveRows [data-restore]'); await p.waitForSelector('.talkRow[data-current]')
  assert.equal(await p.locator('.mine').count(), 1)
  await p.keyboard.press('Escape')
  assert(await p.evaluate(() => document.querySelector('#chat').hidden && document.activeElement.classList.contains('petHit')), '닫은 뒤 초점이 고양이로 돌아오지 않았습니다.')
}

// 고양이를 확인하지 않는 검사는 앱의 '가만히 있기' 설정으로 엽니다. 그래픽 카드가 없는 기계가 고양이를 CPU로 계속 그리느라 다른 화면 검사까지 느려지지 않게 합니다.
// 움직이는 고양이와 함께 화면을 옮겨 다니는 확인은 house·pet·webkit 검사가 맡습니다.
const calm = p => p.addInitScript(() => {
  try {
    const k = 'px-guide-chat', v = JSON.parse(localStorage.getItem(k) || '{}')
    if (v.petStill === undefined) localStorage.setItem(k, JSON.stringify({ ...v, petStill: true }))
  } catch {}
})

const cloneAuth = (overrides = {}) => {
  const base = JSON.parse(JSON.stringify(TEST_MEMBER_AUTH))
  const out = { ...base, ...overrides }
  if (overrides.user !== undefined) out.user = overrides.user ? { ...base.user, ...overrides.user } : null
  if (overrides.state !== undefined) out.state = overrides.state ? { ...base.state, ...overrides.state } : null
  return out
}

const mockAuth = async (p, overrides = {}, opts = {}) => {
  let authData = cloneAuth(overrides)
  const syncPayloads = []
  const legacyCalls = []
  const boards = [
    { id: 'notice', name: '공지사항', description: '운영 안내', readMinRank: 0, writeMinRank: 50, postCount: 0, canWrite: false },
    { id: 'free', name: '자유 게시판', description: '질문과 나눔', readMinRank: 5, writeMinRank: 10, postCount: 0, canWrite: true },
    { id: 'ideas', name: '아이디어 공유', description: '게임 아이디어', readMinRank: 5, writeMinRank: 10, postCount: 0, canWrite: true },
    { id: 'training', name: '연수 자료', description: '강의안·자료팩', readMinRank: 0, writeMinRank: 10, postCount: 0, canWrite: true },
    { id: 'showcase', name: '게임 콘텐츠 배포', description: '수업 게임 배포', readMinRank: 0, writeMinRank: 10, postCount: 0, canWrite: true }
  ]
  const postsStore = [
    {
      id: 'post-seed-notice', boardId: 'notice', boardName: '공지사항', category: 'ops',
      title: '2027학년도 게임 분과 회원 승인제 및 게임 콘텐츠 배포 오픈 안내',
      content: '게임 분과 운영 안내입니다.', contentFormat: 'plain', pinLevel: 2, isPinned: true,
      status: 'published', isLocked: false, viewCount: 120, likeCount: 8, commentCount: 2, version: 1,
      attachments: [], author: { id: 'u-admin', nickname: '찰떡쌤', name: '찰떡쌤', roleId: 'super_admin' },
      viewer: { liked: false, bookmarked: false, canEdit: false, canDelete: false },
      createdAt: Date.now() - 3600000, updatedAt: Date.now() - 3600000
    },
    {
      id: 'post-seed-game', boardId: 'showcase', boardName: '게임 콘텐츠 배포', category: 'puzzle',
      title: '어휘력 타워 디펜스', content: '국어 낱말 뜻을 맞혀 성문을 지키는 수업 디펜스입니다.', contentFormat: 'plain',
      status: 'published', isLocked: false, viewCount: 85, likeCount: 24, commentCount: 3, version: 1,
      genre: 'puzzle', levels: ['e'], grades: ['e3', 'e4'], subjects: ['kor'], useCases: ['group'], envs: ['scr'], durationMin: 10,
      game: { summary30: '국어 낱말을 맞혀 성문을 지키는 수업 디펜스', externalUrl: 'https://example.org/demo-game', license: 'cc-by-nc-4.0', linkStatus: 'ok' },
      attachments: [], author: { id: 'u-admin', nickname: '찰떡쌤', name: '찰떡쌤', roleId: 'verified_teacher' },
      viewer: { liked: false, bookmarked: false, canEdit: false, canDelete: false },
      createdAt: Date.now() - 7200000, updatedAt: Date.now() - 7200000
    }
  ]
  const commentsStore = []
  const attachmentsStore = new Map()
  const collectionsStore = []
  const intentsStore = new Map()
  const PNG_TINY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01, 0xe2, 0x21, 0xbc, 0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])

  await p.route('**/api/division/**', async route => {
    const req = route.request(), u = new URL(req.url())
    const sub = u.pathname.replace(/^\/api\/division\/?/, '')
    const user = authData.stage === 'ready' ? authData.user : null
    if (sub === 'members/profiles' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          profiles: [{
            userId: 'div-1', name: '김도윤', nickname: '도윤쌤', schoolLevel: 'elementary', schoolLevelLabel: '초등',
            schoolName: '한빛초등학교', positionTitle: '분과장', gradeLabel: '5학년',
            careerText: '초등 교직 9년차 · 에듀테크 선도교사', avatar: '', avatarPreset: 'user',
            links: [{ platform: 'youtube', url: 'https://youtube.com/@example' }],
            guidebookParts: [{ id: 'part-design', partGroup: '게임 만들기', tabSlug: 'design', tabName: '게임 설계' }],
            version: 1, isMine: false,
          }],
          myProfile: null, canCreate: false, canViewRoles: false, canManage: false,
          counts: { profiles: 1, roles: null, guidebook: 1 },
        }
      })
    }
    if (sub === 'members/guidebook' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          parts: [{
            id: 'part-design', no: 1, partGroup: '게임 만들기', tabSlug: 'design', tabName: '게임 설계',
            version: 1, assignees: [{ userId: 'div-1', name: '김도윤', nickname: '도윤쌤', schoolLevel: 'elementary', avatar: '' }],
          }],
          canEdit: false, canViewRoles: false, counts: { profiles: 1, roles: null, guidebook: 1 },
        }
      })
    }
    if (sub.startsWith('members/')) {
      return route.fulfill({ status: 403, json: { error: { code: 'forbidden', message: '분과원 이상만 이용할 수 있습니다.' } } })
    }
    if (sub === 'home' && req.method() === 'GET') {
      const pubGames = postsStore.filter(x => x.boardId === 'showcase')
      const pubFeed = postsStore.filter(x => user || x.boardId === 'notice' || x.boardId === 'training')
      return route.fulfill({ json: { mustReadNotice: postsStore.find(x => x.boardId === 'notice' && x.pinLevel === 2) || null, recentGames: pubGames.slice(0, 4), recentFeed: pubFeed.slice(0, 6), unreadCount: user ? 1 : 0, approval: { latest: null, isLegacyMember: false }, continueItem: null } })
    }
    if (sub === 'notifications' && req.method() === 'GET') {
      return route.fulfill({ json: { items: [], unreadCount: 0 } })
    }
    if (sub === 'notifications' && req.method() === 'PATCH') {
      return route.fulfill({ json: { ok: true, unreadCount: 0 } })
    }
    if (sub === 'collections' && req.method() === 'GET') {
      return route.fulfill({ json: { items: collectionsStore } })
    }
    if (sub === 'bookmarks' && req.method() === 'GET') {
      return route.fulfill({ json: { items: postsStore.filter(x => x.viewer?.bookmarked), collections: collectionsStore } })
    }
    if (sub === 'me' && req.method() === 'GET') {
      return route.fulfill({ json: { items: postsStore.filter(x => x.author?.id === user?.id), drafts: [], counts: { games: 0, posts: 0, drafts: 0 } } })
    }
    if (sub === 'search' && req.method() === 'GET') {
      return route.fulfill({ json: { items: postsStore, total: postsStore.length } })
    }
    if (sub.startsWith('drafts')) {
      if (req.method() === 'GET') return route.fulfill({ json: { draft: null } })
      return route.fulfill({ json: { ok: true, version: 1, updatedAt: Date.now() } })
    }
    return route.fulfill({ json: { ok: true, items: [] } })
  })

  await p.route('**/api/auth/**', async route => {
    const req = route.request(), u = new URL(req.url())
    if (u.pathname === '/api/auth/me' && req.method() === 'GET') {
      if (opts.meStatus && opts.meStatus !== 200) {
        return route.fulfill({ status: opts.meStatus, json: { error: { code: 'unavailable', message: '이용 상태를 확인할 수 없습니다.' } } })
      }
      return route.fulfill({ json: authData })
    }
    if ((u.pathname === '/api/auth/register' || u.pathname === '/api/auth/login') && req.method() === 'POST') {
      legacyCalls.push(u.pathname)
      return route.fulfill({ status: 410, json: { error: { code: 'google_only', message: 'Google 계정으로만 가입하고 로그인할 수 있습니다.' } } })
    }
    if (u.pathname === '/api/auth/profile' && req.method() === 'PATCH') {
      if (!authData.user || authData.stage !== 'ready') return route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '로그인이 필요합니다.' } } })
      const body = req.postDataJSON() || {}
      authData.user = { ...authData.user, ...body, updatedAt: Date.now() }
      return route.fulfill({ json: { user: authData.user } })
    }
    if (u.pathname === '/api/auth/sync' && req.method() === 'PUT') {
      if (!authData.user || authData.stage !== 'ready') return route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '로그인이 필요합니다.' } } })
      const body = req.postDataJSON() || {}
      assert(!Object.hasOwn(body, 'level'), '/api/auth/sync 요청에 level 필드가 포함되었습니다.')
      syncPayloads.push(body)
      authData.state = {
        ...authData.state,
        saved: Array.isArray(body.saved) ? body.saved : authData.state.saved,
        progress: body.progress || authData.state.progress,
        large: Boolean(body.large),
        version: (authData.state?.version || 0) + 1,
        updatedAt: Date.now()
      }
      return route.fulfill({ json: { state: authData.state } })
    }
    if (u.pathname === '/api/auth/logout' && req.method() === 'POST') {
      if (opts.failLogoutOnce) {
        opts.failLogoutOnce = false
        return route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: '세션 종료 실패' } } })
      }
      authData = { ...authData, stage: 'guest', canAdmin: false, pendingCount: 0, user: null, state: null }
      return route.fulfill({ json: { ok: true } })
    }
    if (u.pathname === '/api/auth/account' && req.method() === 'DELETE') {
      authData = { ...authData, stage: 'guest', canAdmin: false, pendingCount: 0, user: null, state: null }
      return route.fulfill({ json: { ok: true } })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'not found' } } })
  })

  await p.route('**/api/media/**', async route => {
    const req = route.request(), u = new URL(req.url())
    if (u.pathname === '/api/media/intents' && req.method() === 'POST') {
      const body = req.postDataJSON() || {}
      const iid = 'int-' + (intentsStore.size + 1)
      intentsStore.set(iid, body)
      return route.fulfill({ status: 201, json: { intentId: iid, uploadUrl: '/api/media/intents/' + iid, completeUrl: '/api/media/intents/' + iid + '/complete' } })
    }
    if (u.pathname.startsWith('/api/media/intents/') && req.method() === 'PUT') {
      return route.fulfill({ status: 200, json: { ok: true } })
    }
    if (u.pathname.startsWith('/api/media/intents/') && u.pathname.endsWith('/complete') && req.method() === 'POST') {
      const iid = u.pathname.split('/')[4]
      const meta = intentsStore.get(iid) || {}
      const id = 'att-' + (attachmentsStore.size + 1)
      const att = { id, url: '/api/media/' + id, originalName: meta.originalName || 'demo.png', mimeType: meta.mimeType || 'image/png', sizeBytes: meta.sizeBytes || PNG_TINY.length, kind: meta.kind || 'image', scanStatus: 'ready', status: 'pending', createdAt: Date.now() }
      attachmentsStore.set(id, att)
      return route.fulfill({ status: 201, json: { attachment: att } })
    }
    if (u.pathname === '/api/media/upload' && req.method() === 'POST') {
      if (!authData.user || authData.stage !== 'ready') return route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '로그인이 필요합니다.' } } })
      const id = 'att-' + (attachmentsStore.size + 1)
      const att = { id, url: '/api/media/' + id, originalName: 'demo.png', mimeType: 'image/png', sizeBytes: PNG_TINY.length, kind: 'image', status: 'pending', createdAt: Date.now() }
      attachmentsStore.set(id, att)
      return route.fulfill({ status: 201, json: { attachment: att } })
    }
    const id = u.pathname.split('/').pop()
    if (req.method() === 'GET' && attachmentsStore.has(id)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_TINY })
    }
    if (req.method() === 'DELETE' && attachmentsStore.has(id)) {
      attachmentsStore.delete(id)
      return route.fulfill({ json: { ok: true } })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'not found' } } })
  })

  await p.route('**/api/posts**', async route => {
    const req = route.request(), u = new URL(req.url())
    const segs = u.pathname.replace(/^\/api\/posts\/?/, '').split('/').filter(Boolean)
    const user = authData.stage === 'ready' ? authData.user : null
    if (segs.length === 1 && segs[0] === 'boards' && req.method() === 'GET') {
      const rank = user ? (typeof user.roleRank === 'number' ? user.roleRank : 10) : 0
      return route.fulfill({ json: { boards: boards.map(b => ({ ...b, postCount: postsStore.filter(x => x.boardId === b.id).length, canWrite: Boolean(user && rank >= b.writeMinRank) })) } })
    }
    if (segs.length === 0 && req.method() === 'GET') {
      const board = u.searchParams.get('board') || ''
      const items = board ? postsStore.filter(x => x.boardId === board) : postsStore
      const facets = u.searchParams.get('facets') === '1' ? { lv: { e: 1 }, gr: { e3: 1, e4: 1 }, ge: { puzzle: 1 }, sb: { kor: 1 }, us: { group: 1 }, en: { scr: 1 } } : undefined
      return route.fulfill({ json: { items, page: 1, limit: 20, total: items.length, hasMore: false, facets } })
    }
    if (segs.length === 0 && req.method() === 'POST') {
      if (!user) return route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '로그인이 필요합니다.' } } })
      const body = req.postDataJSON() || {}
      const b = boards.find(x => x.id === body.boardId) || boards[1]
      const atts = (body.attachmentIds || []).map(id => attachmentsStore.get(id)).filter(Boolean)
      const post = {
        id: 'post-' + (postsStore.length + 1), boardId: b.id, boardName: b.name, category: body.category || 'talk',
        title: body.title, content: body.content || '', contentFormat: body.contentFormat || 'plain', contentJson: body.contentJson || null,
        tags: body.tags || [], status: 'published', pinLevel: 0, isPinned: false, isLocked: false, viewCount: 0, likeCount: 0, commentCount: 0, version: 1,
        attachmentCount: atts.length, attachments: atts,
        author: { id: user.id, nickname: user.nickname, name: user.name, roleId: user.roleId, avatar: '', avatarPreset: 'user' },
        viewer: { liked: false, bookmarked: false, canEdit: true, canDelete: true, canModerate: false, canPin: false },
        createdAt: Date.now(), updatedAt: Date.now()
      }
      postsStore.unshift(post)
      return route.fulfill({ status: 201, json: { post } })
    }
    if (segs.length === 1 && req.method() === 'GET') {
      const post = postsStore.find(x => x.id === segs[0])
      if (!post) return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'not found' } } })
      post.viewCount += 1
      return route.fulfill({ json: { post } })
    }
    if (segs.length === 2 && segs[1] === 'react' && ['POST', 'PUT', 'DELETE'].includes(req.method())) {
      const post = postsStore.find(x => x.id === segs[0])
      const body = req.postDataJSON() || {}
      const active = req.method() === 'PUT' ? true : req.method() === 'DELETE' ? false : (body.kind === 'like' ? !post.viewer.liked : !post.viewer.bookmarked)
      if (body.kind === 'like') { const prev = !!post.viewer.liked; post.viewer.liked = active; if (prev !== active) post.likeCount += active ? 1 : -1 }
      else post.viewer.bookmarked = active
      return route.fulfill({ json: { kind: body.kind, active, likeCount: post.likeCount } })
    }
    if (segs.length === 2 && ['read', 'launch', 'link-reports', 'progress', 'accepted-answer'].includes(segs[1])) {
      return route.fulfill({ json: { ok: true } })
    }
    if (segs.length === 2 && segs[1] === 'comments' && req.method() === 'GET') {
      const items = commentsStore.filter(c => c.postId === segs[0])
      return route.fulfill({ json: { items, page: 1, limit: 100, total: items.length, hasMore: false } })
    }
    if (segs.length === 2 && segs[1] === 'comments' && req.method() === 'POST') {
      const post = postsStore.find(x => x.id === segs[0])
      const body = req.postDataJSON() || {}
      const comment = {
        id: 'c-' + (commentsStore.length + 1), postId: segs[0], parentId: body.parentId || null,
        content: body.content, status: 'published', likeCount: 0,
        author: { id: user.id, nickname: user.nickname, name: user.name, roleId: user.roleId, avatar: '', avatarPreset: 'user' },
        createdAt: Date.now(), updatedAt: Date.now()
      }
      commentsStore.push(comment)
      if (post) post.commentCount += 1
      return route.fulfill({ status: 201, json: { comment } })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'not found' } } })
  })

  return { syncPayloads, legacyCalls, getAuth: () => authData }
}

// 그래픽 카드가 없는 기계에서는 고양이와 모형을 CPU로 그려 오래 걸립니다.
// 서로 독립인 마스코트(pet)·고양이 집 상호작용(house)·채팅 대화(talk)·글과 목록(read)을 새 브라우저에서 따로 확인합니다.
const run = async (type, width, height, part) => {
  const name = (type === chromium && width < 600 ? 'chromium-mobile' : type.name()) + (part ? '-' + part : '')
  const browser = await type.launch({ args: type === chromium ? ['--enable-unsafe-swiftshader'] : [] })
  const limit = setTimeout(() => { console.error(name, '브라우저 응답 시간 초과'); process.exitCode = 1; browser.close().catch(() => {}) }, 90000)
  const errors = [], posts = [], routes = []
  try {
    const p = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', reducedMotion: 'reduce' })
    if (part === 'read' || part === 'talk') await calm(p)
    p.setDefaultTimeout(20000)
    p.on('pageerror', e => errors.push(e.message.slice(0, 160)))
    p.on('console', e => { if (e.type() === 'error') errors.push(e.text().slice(0, 160)) })
    p.on('response', r => { if (r.status() >= 400) errors.push([r.status(), r.url()]) })
    // 질문 API는 가짜 응답으로 대신해 실제 서버와 요금을 쓰지 않습니다.
    let remaining = 0
    const asked = []
    await p.route('**/api/ask', async route => {
      const r = route.request()
      const guideTok = r.headers()['x-px-guide']
      assert(guideTok && guideTok !== '__PX_GUIDE_TOKEN__', '질문 API에 가이드 요청 증표(X-PX-Guide)가 없습니다.')
      if (r.method() === 'GET') return route.fulfill({ json: { provider: remaining ? 'haiku' : 'off', limit: remaining ? 50 : 0, remaining, resetAt: Date.now() + 36e5 } })
      const body = r.postDataJSON(); asked.push(body)
      const sse = (type, data) => 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n'
      return route.fulfill({
        contentType: 'text/event-stream',
        body:
          sse('meta', { effort: 'low', sources: [{ n: 1, id: body.ids[0], title: '확인용 출처', link: '#read/unity', url: '' }] }) +
          sse('delta', { text: '시험 답변입니다. <img src=x onerror=alert(1)> [1]\n\n- **첫째**\n- 둘째' }) +
          sse('done', { stop: 'end_turn', grounded: true, cached: false, usage: { input: 900, output: 80, cacheRead: 0, cacheWrite: 0, usd: 0.0001 } })
      })
    })
    // 뜻 검색도 가짜로 답합니다. 브라우저가 보낸 후보 순서를 그대로 돌려줍니다.
    await p.route('**/api/find', route => {
      const guideTok = route.request().headers()['x-px-guide']
      assert(guideTok && guideTok !== '__PX_GUIDE_TOKEN__', '뜻 검색 API에 가이드 요청 증표(X-PX-Guide)가 없습니다.')
      const body = route.request().postDataJSON(), order = body.lexical.map(r => r[0]).slice(0, 12)
      assert(body.rev && body.question && order.length <= 12)
      return route.fulfill({ json: { outside: false, picked: 0, order, evidence: order } })
    })
    const authCtx = await mockAuth(p)
    p.on('request', r => {
      if (r.method() !== 'GET' && !/\/api\/(ask|find|posts(?:\/.*)?|division(?:\/.*)?|media(?:\/.*)?|auth\/(profile|sync|logout|account))$/.test(r.url())) posts.push(r.method() + ' ' + r.url())
    })
    const ready = async key => {
      await p.waitForFunction(k => window.PX_RELEASE === true && pathNow === k && !document.querySelector('main.lost'), key)
      await p.evaluate(() => document.fonts.ready)
      assert(await p.isVisible('main h1'))
      const current = p.locator('main > nav[aria-label="현재 위치"] [aria-current="page"]')
      assert.equal(await current.count(), 1, key + ' 현재 위치 중복 또는 누락')
      assert(await current.isVisible(), key + ' 현재 위치 숨김')
      if (key.startsWith('read/')) {
        const gap = await p.evaluate(() => document.querySelector('main h1').getBoundingClientRect().top -
          document.querySelector('main > .px-crumb').getBoundingClientRect().bottom)
        assert(gap >= 0 && gap <= 24, key + ' 경로와 제목 사이 간격 ' + gap + 'px')
      }
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      routes.push(key)
    }
    const snap = async key => {
      if (!output) return
      await p.screenshot({ path: path.join(output, name + '-' + key + '.png') })
      const tree = await p.locator('body').ariaSnapshot()
      fs.writeFileSync(path.join(output, name + '-' + key + '.txt'), tree)
    }
    const page = await p.goto(guideBase)
    assert.equal(page.status(), 200)
    await ready('home')
    assert.equal(await p.evaluate(() => PX_VERSION), build)
    assert.equal(await p.locator('footer a[href*="review"]').count(), 0)
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const footGeom = await p.evaluate(() => {
      const nav = document.getElementById('nav'), foot = document.getElementById('siteFooter')
      const nr = nav?.getBoundingClientRect(), fr = foot?.getBoundingClientRect()
      return { navBottom: nr?.bottom ?? 0, footTop: fr?.top ?? 0, footHeight: fr?.height ?? 0, footWidth: fr?.width ?? 0 }
    })
    assert(footGeom.footWidth >= width - 1, '푸터 풀블리드 폭 확인')
    if (width >= 1024) {
      assert(footGeom.navBottom <= footGeom.footTop + 2, '데스크톱 사이드바는 푸터 상단에서 정지해야 합니다.')
      assert(footGeom.footHeight <= 240, '데스크톱 푸터 높이 상한 초과: ' + footGeom.footHeight)
    } else if (width < 600) {
      assert(footGeom.footHeight <= 360, '모바일 푸터 높이 상한 초과: ' + footGeom.footHeight)
    }
    await p.evaluate(() => window.scrollTo(0, 0))
    await p.evaluate(() => Promise.all([...document.images].map(i => i.decode())))
    await snap('home')
    if (!part || part === 'pet') await mascot(p)
    if (width >= 600) {
      remaining = 40
      if (!part || part === 'house') await petInteraction(p)
      if (!part || part === 'talk') await chatDialog(p, asked)
    }
    if (!part || part === 'read') {
      if (width >= 600) {
        await p.click('.px-hero-deck a[href="/guide/#read/station"]')
        await ready('read/station')
        await p.click('[data-do=live]')
        await p.waitForSelector('.trainview canvas:visible')
        await p.click('[data-do=stop]')
        await p.waitForFunction(() => document.querySelector('.trainview output')?.textContent === '정차')
        assert.match(await p.innerText('.tally'), /1회.*열림/)
        await snap('station')
        await p.goBack()
        await ready('home')
        await p.click('main a[href="/guide/#read/unity"]')
        await ready('read/unity')
        assert(await p.locator('.fromsource a[href^="https://"]').count() > 0)
        assert.equal(await p.locator('.sheet img').count(), 0)
      } else {
        await p.click('main a[href="/guide/#recommend/0"]')
        await ready('recommend/0')
        assert.equal(await p.locator('main .rankline a').first().getAttribute('href'), '/guide/#read/githubpages')
        await p.locator('main .rankline a').first().click()
        await ready('read/githubpages')
        await p.click('.actions [data-ask]')
        const box = p.locator('#chat textarea')
        await box.fill('GitHub Pages에서 점수판 서버를 실행할 수 있습니까?')
        await box.press('Enter')
        await p.waitForSelector('.reply .sourceCard[href="/guide/#read/githubpages"]')
        assert.equal(await p.innerText('.replyNote'), '가이드북에서 찾은 자료')
        assert.equal(asked.length, 0, '서버가 꺼져 있을 때 질문을 보내지 않습니다.')
        assert(await p.evaluate(() => document.querySelector('#chat').getBoundingClientRect().width === innerWidth))
        await p.click('.chatHead [data-close]')
        await p.waitForFunction(() => document.querySelector('#chat').hidden && !history.state?.chat)
        await p.click('#bar .searchbtn')
        await p.fill('#find input', '타우리')
        await p.click('#results a[href="/guide/#read/tauri"]')
        await ready('read/tauri')
        await p.goBack()
        await ready('read/githubpages')
      }
      await p.evaluate(() => { location.hash = 'read/vibe' })
      await ready('read/vibe')
      const crumb = p.locator('main > .px-crumb')
      assert.deepEqual(await crumb.locator('li').allTextContents(), ['홈', '바이브 코딩 6단계', '만들 것 정하기', '바이브 코딩'])
      await p.click('main .actions [data-save="vibe"]')
      await crumb.locator('a[href="/guide/#topic/basics/plan"]').click()
      await ready('topic/basics/plan')
      for (const route of ['paths', 'compare', 'scenes', 'lexicon', 'contents', 'sources', 'saved']) {
        await p.evaluate(route => { location.hash = route }, route)
        await ready(route)
      }
      await p.click('main [data-save="vibe"]')
      assert.equal(await crumb.locator('[aria-current="page"]').innerText(), '보관함')
      assert(await p.isVisible('main .empty'))
    }
    assert.deepEqual(authCtx.legacyCalls, [], '폐지된 이메일 인증 엔드포인트 호출이 감지되었습니다.')
    assert.deepEqual(posts, [])
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ name, build, width, height, routes, errors, posts }))
  } catch (e) {
    console.error(name, routes, errors.slice(0, 4), String(e.stack).slice(0, 350))
    process.exitCode = 1
  } finally { clearTimeout(limit); await browser.close() }
}

// 승인 회원 진입·비승인 차단·딥링크·사이드바·하이브리드·오류 사전·마이페이지·관리자·커뮤니티 E2E
const runGuideAccessAndCore = async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    // 1. 비승인·미설정·장애 상태에서는 /guide/ 본문을 열지 않고 공개 루트(/)로 즉시 복귀합니다.
    for (const [label, overrides, opts] of [
      ['guest', { stage: 'guest', user: null, state: null }, {}],
      ['pending', { stage: 'pending', user: null, state: null }, {}],
      ['level', { stage: 'level', user: null, state: null }, {}],
      ['unavailable-503', {}, { meStatus: 503 }]
    ]) {
      const pDeny = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
      await mockAuth(pDeny, overrides, opts)
      await calm(pDeny)
      await pDeny.goto(guideBase + '#read/station')
      await pDeny.waitForURL(u => u.pathname === '/' || u.pathname === '/index.html')
      assert.equal(await pDeny.locator('#main').count(), 0, label + ' 차단 후 가이드 본문 컨테이너가 남아 있습니다.')
      if (label === 'level') {
        await pDeny.waitForSelector('#view h1')
        assert.match(await pDeny.locator('#view h1').innerText(), /시작할 수준/)
      } else {
        assert.equal(await pDeny.locator('#enroll').isVisible(), true, label + ' 차단 후 공개 랜딩 미표시')
      }
      await pDeny.close()
    }

    // 2. 승인 회원 첫 진입(수준 게이트 생략·정적 수준 표시)과 딥링크 복원
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(p)
    await calm(p)
    await p.goto(guideBase)
    await p.waitForFunction(() => !document.body.classList.contains('gate-open') && !document.body.classList.contains('px-auth-checking') && pathNow === 'home')
    assert.equal(await p.locator('[data-current-level]').innerText(), '수준: 전문가', '승인 회원 정적 수준 표시 누락')
    assert.equal(await p.locator('.px-gate-cta').count(), 0, '폐지된 수준 선택 게이트가 남아 있습니다.')
    await p.close()

    const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(p2)
    await calm(p2)
    await p2.goto(guideBase + '#read/station')
    await p2.waitForFunction(() => !document.body.classList.contains('gate-open') && pathNow === 'read/station')
    await p2.close()
    console.log(JSON.stringify({ name: 'guide-access-and-deeplink', build, ok: true }))

    // 3. 사이드바 구조, 옛 분류 주소, 하이브리드 모듈, 오류 사전, 승인 회원 마이페이지 및 커뮤니티
    const p3 = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    const p3Auth = await mockAuth(p3)
    await calm(p3)
    await p3.goto(guideBase + '#topic/basics')
    await p3.waitForFunction(() => pathNow === 'topic/basics')
    const side = await p3.evaluate(() => ({
      links: document.querySelectorAll('#nav .px-nav-items>a,#nav .primary>a').length,
      groups: document.querySelectorAll('#nav .px-nav-group').length,
      steps: document.querySelectorAll('#nav .subnav.is-steps a').length,
      divLinks: document.querySelectorAll('#nav-grp-division>a').length,
      divIcons: document.querySelectorAll('#nav-grp-division>a svg.icon').length
    }))
    assert(side.links <= 22 && side.groups <= 6, '사이드바 항목이 늘었습니다. ' + JSON.stringify(side))
    assert.equal(side.divLinks, 6, '게임 분과 하위 탭 수')
    assert.equal(side.divIcons, 6, '게임 분과 하위 탭 아이콘 수')
    assert.equal(side.steps, 6, '바이브 코딩 단계 수')
    // 사이드바 위계: 게임 분과 헤더와 일반 묶음 헤더의 크기·굵기가 일치하고, 분야·분과 항목보다 굵어야 합니다.
    const type = await p3.evaluate(() => ['.px-nav-group-btn', '.px-nav-group-link', '#nav .px-nav-items>a:not([aria-current])', '#nav-grp-division>a:not([aria-current])'].map(q => { const s = getComputedStyle(document.querySelector(q)); return [parseFloat(s.fontSize), Number(s.fontWeight)] }))
    assert.deepEqual(type[1], type[0], '게임 분과 섹션 헤더와 다른 묶음 헤더의 위계가 다릅니다. ' + JSON.stringify(type))
    assert.deepEqual(type[3], type[2], '게임 분과 하위 탭과 다른 분야 항목의 위계가 다릅니다. ' + JSON.stringify(type))
    assert(type[0][0] >= type[2][0] && type[0][1] > type[2][1], '사이드바 묶음 제목이 분야보다 약합니다. ' + JSON.stringify(type))
    // 접기는 사이드바 머리글, 펼치기는 상단 바에 하나씩만 보이고, 초점은 반대편 버튼으로 이어집니다.
    const toggles = () => p3.evaluate(() => [...document.querySelectorAll('[data-action="menu"]')].filter(n => n.getClientRects().length).map(n => ({ at: n.closest('#nav') ? 'nav' : 'bar', y: Math.round(n.getBoundingClientRect().y), focus: n === document.activeElement })))
    const opened = await toggles()
    assert.deepEqual(opened.map(t => t.at), ['nav'], '열린 사이드바의 접기 버튼 위치')
    await p3.click('#nav [data-action="menu"]')
    assert.deepEqual(await toggles(), [{ at: 'bar', y: opened[0].y, focus: true }], '접은 뒤 펼치기 버튼의 위치와 초점')
    await p3.keyboard.press('Enter')
    assert.deepEqual(await toggles(), [{ ...opened[0], focus: true }], '펼친 뒤 접기 버튼의 위치와 초점')
    // 다른 글의 시연을 빌려 쓰는 글에서도 시연 설명이 비지 않아야 합니다.
    assert.deepEqual(await p3.evaluate(() => items.filter(o => o.demo && /undefined/.test(stageHTML(o))).map(o => o.id)), [])
    const old = await p3.evaluate(() => Object.entries(DATA.moved).flatMap(([id, [, ...subs]]) => [id, ...subs.map(([slug]) => id + '/' + slug), ...subs.map((_, i) => id + '/' + (i + 1))]))
    const lost = await p3.evaluate(list => list.filter(k => { const t = movedTopic('topic/' + k) || 'topic/' + k, [, c, y] = t.split('/'); return !cat(c) || (y && !subgroup(cat(c), y)) }), old)
    assert.deepEqual(lost, [], '열리지 않는 옛 분류 주소')
    for (const [from, to] of [['topic/genre/battle', 'topic/design/genres'], ['topic/physics/principle', 'topic/mechanics/contact'], ['topic/cloud/vm', 'topic/deploy/vm']]) {
      await p3.goto(guideBase + '#' + from)
      await p3.waitForFunction(k => pathNow === k && location.hash === '#' + k && !document.querySelector('main.lost'), to)
    }
    await p3.goto(guideBase + '#topic/basics')
    await p3.waitForFunction(() => pathNow === 'topic/basics' && document.querySelectorAll('[data-q-node]').length === 6)
    await p3.click('[data-q-view="library"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-step-band').length === 6)
    await p3.click('[data-q-view="help"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-triage-btn').length === 6)
    await p3.locator('.px-triage-btn').nth(2).click()
    await p3.waitForFunction(() => document.querySelector('.px-triage-rx a')?.getAttribute('href') === '/guide/#read/request')
    await p3.goto(guideBase + '#read/request')
    await p3.waitForFunction(() => pathNow === 'read/request' && document.querySelectorAll('.howto li').length >= 3 && document.querySelectorAll('.stepnav a').length === 2 && document.querySelectorAll('.px-bchip').length === 5)
    assert(await p3.locator('.onpage button[data-section]').count() <= 6, '우측 목차 6개 초과 (request)')
    await p3.locator('.px-bchip').nth(3).click()
    await p3.waitForSelector('.px-bdiag.is-warn')
    await p3.locator('.px-bchip').nth(3).click()
    await p3.waitForSelector('.px-bdiag.is-ok')
    await p3.goto(guideBase + '#read/playcheck')
    await p3.waitForFunction(() => pathNow === 'read/playcheck' && document.querySelectorAll('.px-check-row').length === 5)
    await p3.locator('.px-check-row').first().click()
    assert.equal(await p3.locator('.px-check-row').first().getAttribute('aria-checked'), 'true')
    await p3.click('[data-check-reset]')
    assert.equal(await p3.locator('.px-check-row').first().getAttribute('aria-checked'), 'false')
    await p3.goto(guideBase + '#read/vibe')
    await p3.waitForFunction(() => pathNow === 'read/vibe' && document.querySelectorAll('.px-q3-item').length === 3 && document.querySelectorAll('.px-clinic-col').length === 2)
    assert(await p3.locator('.onpage button[data-section]').count() <= 6, '우측 목차 6개 초과 (vibe)')
    assert(!(await p3.locator('main').innerText()).includes('**'), '본문에 ** 마크업이 그대로 노출되었습니다.')
    await p3.goto(guideBase + '#read/debug')
    await p3.waitForFunction(() => pathNow === 'read/debug' && document.querySelectorAll('.px-bchip').length === 4)
    await p3.goto(guideBase + '#read/aitool')
    await p3.waitForFunction(() => pathNow === 'read/aitool' && document.querySelectorAll('.px-spec-tr').length >= 3)
    const stageColor = await p3.evaluate(() => getComputedStyle(document.querySelector('.px-prompt-sec .px-stage-text')).color)
    assert.equal(stageColor, 'rgb(230, 240, 251)', '요청 스테이지 텍스트 대비 손상: ' + stageColor)
    // P0-7: 긴 일반 글(firebase, godot)에서도 우측 목차 6개 상한 유지 + data-rail 보존
    for (const longId of ['firebase', 'godot']) {
      await p3.goto(guideBase + '#read/' + longId)
      await p3.waitForFunction(k => pathNow === k && !document.querySelector('main.lost'), 'read/' + longId)
      const rc = await p3.locator('.onpage button[data-section]').count()
      assert(rc >= 2 && rc <= 6, '우측 목차 6개 초과 (' + longId + '): ' + rc)
    }
    // P0-2: 본문 등록 실패(HTTP 200 빈 응답) 후 '다시 시도' 복구 검증
    let scopeHits = 0
    await p3.route('**/entries/scope.js*', async route => {
      scopeHits++
      if (scopeHits === 1) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* malformed empty */' })
      return route.continue()
    })
    await p3.goto(guideBase + '#read/scope')
    await p3.waitForSelector('main.lost [data-retry]')
    await p3.click('main.lost [data-retry]')
    await p3.waitForFunction(() => pathNow === 'read/scope' && !document.querySelector('main.lost'))
    assert.equal(scopeHits, 2, '로더 재시도 네트워크 재요청 실패: ' + scopeHits)
    await p3.unroute('**/entries/scope.js*')

    // 분야 첫 화면 9개: v6 퀘스트 맵 + [전체 글] 185편 전량 노출 + [상황별 찾기/증상] + [핵심 용어] 전환 검증
    const topicIds = await p3.evaluate(() => DATA.cats.filter(c => c.subs.length).map(c => c.id))
    assert.equal(topicIds.length, 9, '분야 수')
    const seenArticles = new Set()
    for (const width of [1440, 390]) {
      await p3.setViewportSize({ width, height: 900 })
      for (const id of topicIds) {
        await p3.goto(guideBase + '#topic/' + id)
        await p3.waitForFunction(k => pathNow === 'topic/' + k && document.querySelector('[data-quest-cat]') && document.querySelector('[data-q-view]'), id)
        // 1) 기본 '내 여정' 퀘스트 맵 확인 (초기 가로 넘침 0 · 노드 존재)
        await p3.click('[data-q-view="journey"]')
        await p3.waitForFunction(() => document.querySelectorAll('[data-q-node]').length >= 5)
        const jInfo = await p3.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, nodes: document.querySelectorAll('[data-q-node]').length, empty: /undefined|\[object/.test(document.querySelector('.category')?.innerText || '') }))
        assert(jInfo.nodes >= 5 && !jInfo.empty && jInfo.over <= 1, '퀘스트 여정 ' + id + ' ' + width + ' ' + JSON.stringify(jInfo))

        // 2) '전체 글' 보기: 185편 무손실 + 소분류 판단 문장 + 한 줄 요약
        await p3.click('[data-q-view="library"]')
        await p3.waitForFunction(() => document.querySelectorAll('.px-step-band').length >= 4)
        const shown = await p3.evaluate(k => {
          const c = cat(k), q = s => [...document.querySelectorAll('#main ' + s)]
          const hashes = [...new Set(q('.px-step-band a[href*="#read/"]').map(a => a.hash.replace(/^#read\//, '')))]
          return {
            bands: q('.px-step-band').length, subs: c.subs.length, links: hashes.length, hashes, articles: members(k).length,
            guides: q('.px-step-gate').filter(e => e.textContent.trim().length > 20).length, facts: q('.px-row-fact').length, withFact: c.steps ? 0 : members(k).filter(o => o.fact).length,
            services: !!q('.px-topic-checked').length === !!c.checked, over: document.documentElement.scrollWidth - innerWidth, empty: /undefined|\[object/.test(q('.category')[0].innerText)
          }
        }, id)
        if (width === 1440) for (const h of shown.hashes) seenArticles.add(h)
        const label = id + ' ' + width + ' ' + JSON.stringify({ ...shown, hashes: undefined })
        assert.equal(shown.bands, shown.subs, '묶음 띠 수 ' + label)
        assert.equal(shown.links, shown.articles, '글 목록 누락 ' + label)
        assert.equal(shown.guides, shown.subs, '판단 문장 누락 ' + label)
        assert.equal(shown.facts, shown.withFact, '글 한 줄 요약 누락 ' + label)
        assert(shown.services && !shown.empty && shown.over <= 1, '확인일·빈 값·가로 넘침 ' + label)

        // 3) '상황별 찾기 / 막힌 증상' 보기: 기존 증상 6개 + 찾는 방법 전환
        await p3.click('[data-q-view="help"]')
        await p3.waitForFunction(() => document.querySelectorAll('.px-triage-btn').length === 6)
        const lostSym = await p3.evaluate(k => DATA.triage[k].filter(s => item(s.target)?.cat !== k || !s.cause || !s.action).length, id)
        assert.equal(lostSym, 0, '증상 고르기 무결성 ' + label)
        const picks = p3.locator('.px-entry-tabs button')
        for (let i = 0; i < await picks.count(); i++) {
          await picks.nth(i).click()
          const views = await p3.evaluate(() => [...document.querySelectorAll('[data-entry-view]')].filter(v => v.offsetHeight > 0).map(v => [v.dataset.entryView, v.querySelectorAll('a,button').length]))
          assert(views.length === 1 && views[0][0] === await picks.nth(i).getAttribute('data-entry') && views[0][1] >= 4, '찾는 방법 전환 ' + label + JSON.stringify(views))
          assert(await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '찾는 방법 가로 넘침 ' + label)
        }
        if (await picks.count()) await p3.click('.px-entry-tabs [data-entry="triage"]')
        await p3.locator('.px-triage-btn').nth(5).click()
        const target = await p3.evaluate(k => DATA.triage[k][5].target, id)
        assert.equal(await p3.locator('.px-triage-rx a').getAttribute('href'), '/guide/#read/' + target, '증상에서 여는 글 ' + label)
      }
    }
    assert.equal(seenArticles.size, 185, '9개 분야 전체 글 합계가 185편이 아닙니다: ' + seenArticles.size)
    await p3.setViewportSize({ width: 1440, height: 900 })
    // 상황별 추천은 상자 안에서 다른 상황으로 바꿔도 그 자리에서 바뀝니다.
    await p3.goto(guideBase + '#topic/engine')
    await p3.waitForFunction(() => pathNow === 'topic/engine' && document.querySelector('[data-q-view="help"]'))
    await p3.click('[data-q-view="help"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-entry .chooseTabs button').length >= 4)
    await p3.locator('.px-entry .chooseTabs button').nth(1).click()
    await p3.waitForFunction(() => document.querySelectorAll('.px-entry .chooseTabs button')[1]?.getAttribute('aria-pressed') === 'true' && document.querySelectorAll('.px-entry .rankline').length >= 2)
    await p3.goto(guideBase + '#topic/deploy')
    await p3.waitForFunction(() => pathNow === 'topic/deploy' && document.querySelector('[data-q-view="help"]'))
    await p3.click('[data-q-view="help"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-spectrum-grid li').length === 5)
    await p3.goto(guideBase + '#topic/mechanics')
    await p3.waitForFunction(() => pathNow === 'topic/mechanics' && document.querySelector('[data-q-view="help"]'))
    await p3.click('[data-q-view="help"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-scene-strip a').length >= 5)
    await p3.goto(guideBase + '#topic/backend')
    await p3.waitForFunction(() => pathNow === 'topic/backend' && document.querySelector('[data-q-view="help"]'))
    await p3.click('[data-q-view="help"]')
    await p3.waitForFunction(() => document.querySelectorAll('.px-entry .flow button').length >= 4)

    // Phase 5: 오류 메시지 사전 (#errors · #errors/<slug>) + ⌘K 오류 문구 붙여넣기 정규화 매칭
    await p3.goto(guideBase + '#lexicon')
    await p3.waitForFunction(() => pathNow === 'lexicon')
    for (const term of ['Git', 'Commit', 'HEAD']) {
      await p3.goto(guideBase + '#lexicon/' + term)
      await p3.waitForFunction(n => document.querySelector('.termExact details.term')?.dataset.term === n && document.querySelector('.termExact details.term').open, term)
    }
    await p3.goto(guideBase + '#lexicon')
    await p3.waitForFunction(() => pathNow === 'lexicon')
    await p3.click('.px-lex-switch a[href="/guide/#errors"]')
    await p3.waitForFunction(() => pathNow === 'errors' && window.PX_ERRORS && document.querySelectorAll('.px-err-row').length >= 60)
    const errTotal = await p3.locator('.px-err-row').count()
    assert.equal(errTotal, 70, '오류 사전 전체 건수 불일치: ' + errTotal)
    await p3.click('[data-err-kind="symptom"]')
    assert.equal(await p3.locator('.px-err-row').count(), 14, '화면 증상 필터 건수 불일치')
    await p3.click('[data-err-kind=""]')
    await p3.fill('#errSearch', "Module not found: Can't resolve './src/missing.js'")
    await p3.waitForSelector('.px-err-row[href="/guide/#errors/module-not-found"]')
    await p3.click('.px-err-row[href="/guide/#errors/module-not-found"]')
    await p3.waitForFunction(() => pathNow === 'errors/module-not-found' && document.querySelectorAll('.px-cause-item').length >= 2)
    const errCrumbs = await p3.locator('main > .px-crumb li').allTextContents()
    assert.deepEqual(errCrumbs.slice(0, 3), ['홈', '용어 백과', '오류 메시지'], '오류 상세 브레드크럼 오류')
    const errAskColor = await p3.evaluate(() => getComputedStyle(document.querySelector('.px-err-ask .px-stage-text')).color)
    assert.equal(errAskColor, 'rgb(230, 240, 251)', '오류 AI 질문 스테이지 대비 손상: ' + errAskColor)
    await p3.click('#bar .searchbtn')
    await p3.fill('#find input', "Module not found: Can't resolve './src/missing.js'")
    await p3.waitForSelector('#results a[href="/guide/#errors/module-not-found"]')
    await p3.click('#results a[href="/guide/#errors/module-not-found"]')
    await p3.waitForFunction(() => pathNow === 'errors/module-not-found')

    // 신규 승인 회원 권한·마이페이지(Google 전용·프로필 수정·고정 수준·동기화·관리자 차단) + px-pop 잘림 0px 검증
    await p3.click('[data-user-toggle]')
    await p3.waitForSelector('#userMenuPopover[data-state="open"] a[href="/guide/#mypage"]')
    const userPopOv = await p3.evaluate(() => {
      const el = document.getElementById('userMenuPopover'), r = el.getBoundingClientRect()
      return Math.max(0, -r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight)
    })
    assert.equal(userPopOv, 0, '사용자 메뉴 팝오버 뷰포트 잘림: ' + userPopOv)
    assert.equal(await p3.locator('#userMenuPopover [data-user-admin-link]').count(), 0, '일반 회원에게 관리자 메뉴가 노출되었습니다.')
    assert.equal(await p3.locator('#userMenuPopover [data-public-home]').getAttribute('href'), '/', '사용자 메뉴 분과 소개 링크 오류')
    await p3.click('#userMenuPopover a[href="/guide/#mypage"]')
    await p3.waitForFunction(() => pathNow === 'mypage' && Boolean(window.PX_MYPAGE))
    assert.equal(await p3.locator('[data-mp-auth-form],[data-mp-auth-tab]').count(), 0, '폐지된 이메일 로그인/가입 폼이 남아 있습니다.')
    assert.match(await p3.locator('.px-mp-role-pill').innerText(), /게스트/)
    assert.equal(await p3.locator('.px-mp-role-pill').getAttribute('data-user-grade'), 'guest', '게스트 등급 속성 누락')
    assert((await p3.locator('main').innerText()).includes('test@example.invalid'), '마이페이지 이메일 표시 누락')
    await p3.fill('[data-mp-profile-form] input[name="name"]', '이교사')
    await p3.fill('[data-mp-profile-form] input[name="nickname"]', '이교사')
    await p3.click('[data-mp-profile-form] button[type="submit"]')
    await p3.waitForFunction(() => document.querySelector('.px-mp-side-profile b')?.textContent === '이교사')
    await p3.click('[data-mp-nav="preferences"]')
    await p3.waitForFunction(() => pathNow === 'mypage/preferences')
    assert.equal(await p3.locator('[data-mp-current-level]').innerText(), '전문가', '학습 환경 현재 수준 표시 누락')
    await p3.click('[data-mp-toggle-large]')
    await p3.waitForFunction(() => document.body.classList.contains('large'))
    await p3.click('[data-mp-toggle-large]')
    await p3.waitForFunction(() => !document.body.classList.contains('large'))
    await p3.click('[data-mp-nav="data"]')
    await p3.waitForFunction(() => pathNow === 'mypage/data')
    assert.equal(await p3.locator('[data-mp-clear-local]').isChecked(), true, '공용 기기 로컬 삭제 기본 선택 누락')
    const syncDone = p3.waitForResponse(r => r.url().includes('/api/auth/sync') && r.request().method() === 'PUT')
    await p3.click('[data-mp-sync]')
    assert.equal((await syncDone).status(), 200, '학습 데이터 동기화 응답 오류')
    assert(p3Auth.syncPayloads.length >= 1, '학습 데이터 동기화 요청이 발생하지 않았습니다.')
    assert.equal(p3Auth.legacyCalls.length, 0, '폐지된 이메일 인증 API가 호출되었습니다.')
    // 일반 회원이 #mypage/admin 직접 접근 시 마이페이지 기본 화면으로 교정
    await p3.goto(guideBase + '#mypage/admin')
    await p3.waitForFunction(() => pathNow === 'mypage' && location.hash === '#mypage')
    assert.equal(await p3.locator('[data-admin-panel]').count(), 0, '일반 회원에게 관리자 패널이 열렸습니다.')

    // 구 주소 11종 대표 리다이렉트 검증
    for (const [oldH, newH] of [['community', 'division'], ['community/showcase', 'division/games'], ['community/tips', 'division/free/cat=tips'], ['topic/lab', 'division/games']]) {
      await p3.goto(guideBase + '#' + oldH)
      await p3.waitForFunction(k => pathNow === k && location.hash === '#' + k, newH)
    }
    // 게임 분과 5탭 + 배지 예산제 + 1행 Strip + px-pop 잘림 0px + Tiptap v3 글쓰기·좋아요·댓글 E2E 검증
    await p3.goto(guideBase + '#division')
    await p3.waitForFunction(() => pathNow === 'division' && Boolean(window.PX_DIVISION))
    await p3.waitForSelector('[data-px-item]')
    const divAudit = await p3.evaluate(() => {
      const items = [...document.querySelectorAll('#main [data-px-item]')]
      const bad = items.filter(it => it.querySelectorAll('[data-px-badge]').length > 1 || it.querySelectorAll('[data-px-chip]').length > 0 || it.querySelectorAll('[data-px-meta]>span').length > 3 || it.querySelectorAll('[data-px-metric]').length > 2)
      return { count: items.length, bad: bad.length, over: document.documentElement.scrollWidth - innerWidth }
    })
    assert(divAudit.count >= 1 && divAudit.bad === 0 && divAudit.over <= 1, '게임 분과 홈 배지 예산/오버플로 위반: ' + JSON.stringify(divAudit))
    await p3.goto(guideBase + '#division/members')
    await p3.waitForFunction(() => pathNow === 'division/members' && Boolean(window.PX_DIVISION_MEMBERS) && document.querySelector('.px-mb-card'))
    const membersAudit = await p3.evaluate(() => ({
      cards: document.querySelectorAll('.px-mb-card').length,
      tabs: document.querySelectorAll('.px-mb-seg a').length,
      over: document.documentElement.scrollWidth - innerWidth,
    }))
    assert(membersAudit.cards >= 1 && membersAudit.tabs >= 2 && membersAudit.over <= 1, '프로필 및 역할 화면 검증 실패: ' + JSON.stringify(membersAudit))
    await p3.goto(guideBase + '#division/members/guidebook')
    await p3.waitForFunction(() => pathNow === 'division/members/guidebook' && document.querySelector('.px-mb-table'))
    await p3.goto(guideBase + '#division/games')
    await p3.waitForFunction(() => pathNow === 'division/games' && document.querySelector('[data-px-strip]'))
    const gamesStrip = await p3.evaluate(() => {
      const s = document.querySelector('[data-px-strip]')
      const trigs = [...s.querySelectorAll('.px-pop-trig')].filter(el => el.offsetHeight > 0)
      const ys = trigs.map(el => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2))
      const spread = ys.length ? Math.max(...ys) - Math.min(...ys) : 0
      return { spread, over: document.documentElement.scrollWidth - innerWidth }
    })
    assert(gamesStrip.spread <= 2 && gamesStrip.over <= 1, '게임 배포 Strip 1행 위반: ' + JSON.stringify(gamesStrip))
    await p3.click('[data-g-axis="ge"]')
    await p3.waitForSelector('.px-pop[data-state="open"]')
    const facetPop = await p3.evaluate(() => {
      const el = document.querySelector('.px-pop[data-state="open"]'), r = el.getBoundingClientRect()
      const over = Math.max(0, -r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight)
      const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 12, r.top + 12], [r.right - 12, r.bottom - 12]]
      const occluded = pts.filter(([x, y]) => !document.elementsFromPoint(x, y).some(n => el.contains(n) || n === el)).length
      return { over, occluded }
    })
    assert(facetPop.over <= 1 && facetPop.occluded === 0, '게임 파셋 px-pop 잘림/가림: ' + JSON.stringify(facetPop))
    await p3.keyboard.press('Escape')
    await p3.goto(guideBase + '#division/free')
    await p3.waitForFunction(() => pathNow === 'division/free' && document.querySelector('a[href$="#division/write/free"]') && document.querySelector('#pxBdMeta'))
    const boardGap = await p3.evaluate(() => {
      const strip = document.querySelector('#pxBoardBody .px-dv-strip')?.getBoundingClientRect()
      const meta = document.querySelector('#pxBdMeta')?.getBoundingClientRect()
      const list = document.querySelector('#pxBdList')?.getBoundingClientRect()
      return {
        stripToMeta: strip && meta ? Math.round(meta.top - strip.bottom) : -99,
        metaToList: meta && list ? Math.round(list.top - meta.bottom) : -99,
      }
    })
    assert(boardGap.stripToMeta >= 8 && boardGap.metaToList >= 8, '게임 분과 게시판 영역 겹침/밀착: ' + JSON.stringify(boardGap))
    await p3.click('a[href$="#division/write/free"]')
    await p3.waitForFunction(() => Boolean(window.PX_DIVISION_EDITOR) && Boolean(document.querySelector('[data-ed-title]')))
    assert(await p3.evaluate(() => document.body.classList.contains('px-admin')), '글쓰기 화면에서 플로팅 펫 숨김(px-admin) 누락')
    await p3.setViewportSize({ width: 390, height: 844 })
    assert(await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '모바일 글쓰기 화면 가로 넘침')
    await p3.setViewportSize({ width: 1280, height: 860 })
    await p3.fill('[data-ed-title]', '게임 분과 첫 글 테스트')
    await p3.click('.px-ed-pm')
    await p3.keyboard.type('게임 분과 자유 게시판 에디터 통합 검증 본문입니다.')
    await p3.locator('[data-ed-publish]:visible').first().click()
    await p3.waitForSelector('.px-dv-detail h1')
    await p3.click('[data-d-like]')
    await p3.waitForFunction(() => document.querySelector('[data-d-like]')?.innerText.includes('1'))
    await p3.fill('#pxCommentForm textarea', '첫 댓글 테스트입니다.')
    await p3.click('#pxCommentForm button[type="submit"]')
    await p3.waitForSelector('.px-dv-cm-body')
    assert(await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '게임 분과 상세 가로 넘침')
    assert.equal(await p3.locator('footer a[href="/privacy.html"]').count(), 1, '푸터 개인정보처리방침 링크 누락')
    assert.equal(await p3.locator('footer a[href="/terms.html"]').count(), 1, '푸터 이용약관 링크 누락')
    const privRes = await p3.request.get(rootBase + 'privacy.html')
    const termsRes = await p3.request.get(rootBase + 'terms.html')
    assert.equal(privRes.status(), 200, 'privacy.html HTTP 200 실패')
    assert.equal(termsRes.status(), 200, 'terms.html HTTP 200 실패')
    await p3.close()

    // 4. 마스터(canAdmin: true) 마이페이지 관리자 화면(목록 마스킹·상세 전체 이메일·승인·409 충돌·등급/기능 배정·이력·320px·로그아웃 실패 잠금) 검증
    const pAdmin = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    const adminOpts = { failLogoutOnce: true }
    await mockAuth(pAdmin, {
      canAdmin: true,
      pendingCount: 2,
      user: {
        id: 'master-1',
        email: 'master@example.invalid',
        name: '운영자',
        nickname: '운영자',
        roleId: 'super_admin',
        grade: 'master',
        roleName: '마스터',
        roleRank: 100,
        permissions: ['member:read_list', 'member:approve', 'member:manage_status', 'member:manage_role', 'admin:view_audit']
      }
    }, adminOpts)
    const applicantRows = new Map([
      ['app-1', { id: 'app-1', email: 'applicant1@example.org', nickname: '교사_app1', status: 'pending', grade: 'guest', grants: [], version: 1, appliedAt: '2026-12-27T01:00:00Z', decidedAt: null, reason: '' }],
      ['app-2', { id: 'app-2', email: 'applicant2@example.org', nickname: '교사_app2', status: 'pending', grade: 'guest', grants: [], version: 1, appliedAt: '2026-12-27T02:00:00Z', decidedAt: null, reason: '' }],
      ['app-3', { id: 'app-3', email: 'member3@example.org', nickname: '교사_app3', status: 'approved', grade: 'guest', grants: [], version: 2, appliedAt: '2026-12-27T00:30:00Z', decidedAt: '2026-12-27T00:45:00Z', reason: '' }]
    ])
    const historyMap = new Map([
      ['app-1', []],
      ['app-2', []],
      ['app-3', [{ action: 'approve', at: '2026-12-27T00:45:00Z', reason: '', previousGrade: null, grade: null, grants: [] }]]
    ])
    const decisionLog = []
    const gradeLog = []
    let releaseFirstGrade = null
    let firstGradeStarted = null
    const firstGradeGate = new Promise(resolve => { firstGradeStarted = resolve })
    await pAdmin.route('**/api/admin/members**', async route => {
      const req = route.request(), u = new URL(req.url())
      const m = u.pathname.match(/^\/api\/admin\/members(?:\/([^/]+)(\/decision|\/grade)?)?$/)
      if (!m) return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'not found' } } })
      const [, id, subSeg] = m
      if (!id && req.method() === 'GET') {
        const status = u.searchParams.get('status') || 'pending'
        const list = [...applicantRows.values()].filter(r => r.status === status)
        return route.fulfill({
          json: {
            members: list.map(r => ({ ...r, email: r.email.slice(0, 1) + '***@' + r.email.split('@').pop() })),
            total: list.length,
            nextCursor: null
          }
        })
      }
      if (id && !subSeg && req.method() === 'GET') {
        const row = applicantRows.get(id)
        if (!row) return route.fulfill({ status: 404, json: { error: { code: 'missing', message: '신청을 찾을 수 없습니다.' } } })
        return route.fulfill({ json: { member: { ...row }, history: [...(historyMap.get(id) || [])] } })
      }
      if (id && subSeg === '/decision' && req.method() === 'POST') {
        const body = req.postDataJSON() || {}
        decisionLog.push({ id, ...body })
        const row = applicantRows.get(id)
        if (id === 'app-2') {
          row.status = 'rejected'; row.version = 2; row.decidedAt = '2026-12-27T03:00:00Z'; row.reason = 'unverified'
          historyMap.get(id).unshift({ action: 'reject', at: row.decidedAt, reason: 'unverified', previousGrade: null, grade: null, grants: [] })
          return route.fulfill({ status: 409, json: { error: { code: 'changed', message: '다른 운영자가 이미 처리했습니다.' } } })
        }
        row.status = 'approved'; row.version = 2; row.decidedAt = '2026-12-27T03:00:00Z'
        historyMap.get(id).unshift({ action: 'approve', at: row.decidedAt, reason: '', previousGrade: null, grade: null, grants: [] })
        return route.fulfill({ json: { member: { ...row }, duplicate: false } })
      }
      if (id && subSeg === '/grade' && req.method() === 'POST') {
        const body = req.postDataJSON() || {}
        gradeLog.push({ id, ...body })
        if (id === 'app-1' && body.grade === 'division' && gradeLog.length === 1) {
          firstGradeStarted()
          await new Promise(resolve => { releaseFirstGrade = resolve })
        }
        const row = applicantRows.get(id)
        if (!row) return route.fulfill({ status: 404, json: { error: { code: 'missing', message: '회원을 찾을 수 없습니다.' } } })
        if (id === 'app-3' && body.version === 2) {
          const prev = row.grade
          row.grade = 'division'; row.grants = []; row.version = 3
          historyMap.get(id).unshift({ action: 'grade', at: '2026-12-27T03:30:00Z', reason: '', previousGrade: prev, grade: 'division', grants: [] })
          return route.fulfill({ status: 409, json: { error: { code: 'changed', message: '이미 처리되었거나 상태가 변경되었습니다.' } } })
        }
        if (body.version !== row.version) {
          return route.fulfill({ status: 409, json: { error: { code: 'changed', message: '버전이 일치하지 않습니다.' } } })
        }
        const prev = row.grade
        const nextGrants = body.grade === 'admin' ? [...(body.grants || [])].sort() : []
        row.grade = body.grade
        row.grants = nextGrants
        row.version += 1
        historyMap.get(id).unshift({
          action: 'grade',
          at: '2026-12-27T04:00:00Z',
          reason: '',
          previousGrade: prev,
          grade: row.grade,
          grants: nextGrants
        })
        return route.fulfill({ json: { member: { ...row }, duplicate: false } })
      }
      return route.fulfill({ status: 405, json: { error: { code: 'method', message: 'method not allowed' } } })
    })
    await calm(pAdmin)
    await pAdmin.goto(guideBase)
    await pAdmin.waitForFunction(() => pathNow === 'home')
    await pAdmin.click('[data-user-toggle]')
    await pAdmin.waitForSelector('#userMenuPopover [data-user-admin-link]')
    assert.equal(await pAdmin.locator('#userMenuPopover [data-admin-pending-badge]').innerText(), '2')
    await pAdmin.click('#userMenuPopover [data-user-admin-link]')
    await pAdmin.waitForFunction(() => pathNow === 'mypage/admin' && Boolean(window.PX_MYPAGE))
    await pAdmin.waitForSelector('[data-admin-row="app-1"]')
    assert.equal(await pAdmin.locator('[data-admin-row="app-1"] .px-adm-email').innerText(), 'a***@example.org', '관리자 목록 이메일 마스킹 누락')
    assert.equal(await pAdmin.locator('[data-admin-row="app-1"] [data-admin-row-nickname]').innerText(), '교사_app1', '관리자 목록 닉네임 누락')
    assert.equal(await pAdmin.locator('[data-admin-row="app-1"] [data-admin-row-grade]').getAttribute('data-admin-row-grade'), 'guest', '관리자 목록 등급 누락')
    await pAdmin.click('[data-admin-open="app-1"]')
    await pAdmin.waitForSelector('[data-admin-detail="app-1"]')
    assert.equal(await pAdmin.locator('[data-admin-detail-email]').innerText(), 'applicant1@example.org', '상세 전체 이메일 누락')
    assert.equal(await pAdmin.locator('[data-admin-detail-nickname]').innerText(), '교사_app1', '상세 닉네임 누락')
    assert.equal(await pAdmin.locator('[data-admin-grade-section]').count(), 0, '대기 회원 상세에 등급 변경 UI가 노출되었습니다.')
    await pAdmin.click('[data-admin-action="approve"]')
    await pAdmin.waitForSelector('[data-admin-feedback-kind="success"]')
    assert.equal(decisionLog[0].action, 'approve')
    // 다음 대기자 이동 후 동시 처리 충돌(409) 표시 확인
    await pAdmin.click('[data-admin-next-pending]')
    await pAdmin.waitForSelector('[data-admin-detail="app-2"]')
    await pAdmin.click('[data-admin-action="approve"]')
    await pAdmin.waitForSelector('[data-admin-feedback-kind="conflict"]')
    assert.match(await pAdmin.locator('[data-admin-feedback]').innerText(), /다른 운영자가 이미 처리했습니다/)

    // 승인됨 목록 → 마스터 등급·관리자 기능 설정(최소 1개 검증·확인·재로그인 안내·버전 갱신·이력·409 충돌·320px) 검증
    await pAdmin.click('[data-admin-back]')
    await pAdmin.waitForSelector('[data-admin-filter="approved"]')
    await pAdmin.click('[data-admin-filter="approved"]')
    await pAdmin.waitForSelector('[data-admin-row="app-1"]')
    await pAdmin.click('[data-admin-open="app-1"]')
    await pAdmin.waitForSelector('[data-admin-grade-section][data-current-grade="guest"][data-member-version="2"]')
    // 관리자 선택 시 기능 체크 0개면 검증 경고 + 검토 버튼 비활성
    await pAdmin.check('[data-admin-grade-radio="admin"]')
    await pAdmin.waitForSelector('[data-admin-grants-group]')
    assert(await pAdmin.locator('[data-admin-grade-validation]').isVisible(), '관리자 기능 0개 검증 안내 누락')
    assert.equal(await pAdmin.locator('[data-admin-grade-prepare]').isDisabled(), true, '관리자 기능 0개 상태에서 검토 버튼이 활성화되었습니다.')
    // 분과원으로 등급 변경 (grants: [])
    await pAdmin.check('[data-admin-grade-radio="division"]')
    assert.equal(await pAdmin.locator('[data-admin-grants-group]').count(), 0, '분과원 선택 시 관리자 기능 체크박스가 남아 있습니다.')
    await pAdmin.click('[data-admin-grade-prepare]')
    await pAdmin.waitForSelector('[data-admin-grade-confirm][data-target-grade="division"]')
    assert.match(await pAdmin.locator('[data-admin-grade-relogin-notice]').innerText(), /다시 로그인/)
    await pAdmin.click('[data-admin-grade-submit]')
    await firstGradeGate
    await pAdmin.waitForFunction(() => document.querySelector('[data-admin-grade-submit]')?.disabled === true && document.querySelector('[data-admin-grade-submit]')?.textContent?.includes('변경 처리 중'))
    assert.equal(await pAdmin.locator('[data-admin-grade-confirm]').getAttribute('aria-busy'), 'true', '등급 변경 처리 중 aria-busy 누락')
    releaseFirstGrade()
    await pAdmin.waitForSelector('[data-admin-feedback-kind="success"]')
    assert.equal(gradeLog.length, 1)
    assert.equal(gradeLog[0].grade, 'division')
    assert.deepEqual(gradeLog[0].grants, [])
    assert.equal(gradeLog[0].version, 2)
    assert.match(gradeLog[0].decisionId, /^[a-zA-Z0-9_-]{12,80}$/)
    assert.match(await pAdmin.locator('[data-admin-feedback]').innerText(), /다시 로그인/)
    assert.equal(await pAdmin.locator('[data-admin-detail-grade]').getAttribute('data-admin-detail-grade'), 'division')
    assert.equal(await pAdmin.locator('[data-admin-grade-section]').getAttribute('data-member-version'), '3', '등급 변경 후 새 버전 미갱신')
    assert.match(await pAdmin.locator('[data-admin-history-item][data-admin-history-action="grade"] [data-admin-history-grade]').first().innerText(), /게스트.*분과원/)
    // 관리자로 승격 + 2개 기능 배정
    await pAdmin.check('[data-admin-grade-radio="admin"]')
    await pAdmin.check('[data-admin-grant-check="member:approve"]')
    await pAdmin.check('[data-admin-grant-check="admin:view_audit"]')
    await pAdmin.click('[data-admin-grade-prepare]')
    await pAdmin.waitForSelector('[data-admin-grade-confirm][data-target-grade="admin"]')
    await pAdmin.click('[data-admin-grade-submit]')
    await pAdmin.waitForSelector('[data-admin-grade-section][data-current-grade="admin"][data-member-version="4"]')
    assert.equal(gradeLog.length, 2)
    assert.equal(gradeLog[1].grade, 'admin')
    assert.deepEqual(gradeLog[1].grants, ['admin:view_audit', 'member:approve'])
    assert.equal(gradeLog[1].version, 3)
    const grantsText = await pAdmin.locator('[data-admin-detail-grants]').innerText()
    assert(grantsText.includes('가입 승인·반려') && grantsText.includes('회원 변경 이력 조회'), '상세 배정 기능 표시 누락: ' + grantsText)
    assert.match(await pAdmin.locator('[data-admin-history-item][data-admin-history-action="grade"] [data-admin-history-grants]').first().innerText(), /가입 승인·반려/)
    // 320px 모바일 폭에서 등급/기능 상세 가로 넘침 0 확인
    await pAdmin.setViewportSize({ width: 320, height: 640 })
    assert(await pAdmin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '320px 관리자 등급 상세 가로 넘침')
    await pAdmin.setViewportSize({ width: 1440, height: 900 })
    // 목록 복귀 시 갱신된 등급·배정 기능 표시 및 app-3 409 충돌 복구 검증
    await pAdmin.click('[data-admin-back]')
    await pAdmin.waitForSelector('[data-admin-row="app-1"][data-admin-grade="admin"]')
    assert(await pAdmin.locator('[data-admin-row="app-1"] [data-admin-row-grants]').isVisible(), '목록 관리자 배정 기능 요약 누락')
    await pAdmin.click('[data-admin-open="app-3"]')
    await pAdmin.waitForSelector('[data-admin-grade-section][data-member-version="2"]')
    await pAdmin.check('[data-admin-grade-radio="division"]')
    await pAdmin.click('[data-admin-grade-prepare]')
    await pAdmin.click('[data-admin-grade-submit]')
    await pAdmin.waitForSelector('[data-admin-feedback-kind="conflict"]')
    assert.equal(await pAdmin.locator('[data-admin-grade-section]').getAttribute('data-current-grade'), 'division', '409 충돌 후 최신 등급 재동기화 실패')
    assert.equal(await pAdmin.locator('[data-admin-grade-section]').getAttribute('data-member-version'), '3', '409 충돌 후 최신 버전 재동기화 실패')

    // 공용 기기 로그아웃 실패 시 화면 잠금 + 재시도 성공 시 루트(/) 복귀
    await pAdmin.click('[data-mp-nav="data"]')
    await pAdmin.waitForFunction(() => pathNow === 'mypage/data')
    await pAdmin.click('[data-mp-logout-opt]')
    await pAdmin.waitForSelector('[data-auth-lock]')
    await pAdmin.click('[data-auth-logout-retry]')
    await pAdmin.waitForURL(u => u.pathname === '/' || u.pathname === '/index.html')
    await pAdmin.close()

    // 5. 위임 관리자(권한별 버튼/이력 숨김·이메일 마스킹) 및 분과원 등급 표시 검증
    const pDelegatedApprove = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(pDelegatedApprove, {
      canAdmin: true,
      pendingCount: 1,
      user: {
        id: 'admin-approve-only',
        email: 'delegated1@example.invalid',
        name: '승인담당',
        nickname: '승인담당',
        roleId: 'admin',
        grade: 'admin',
        roleName: '관리자',
        roleRank: 20,
        permissions: ['member:read_list', 'member:approve']
      }
    })
    const delegatedRows = new Map([
      ['pen-1', { id: 'pen-1', email: 'pending1@example.org', nickname: '교사_pen1', status: 'pending', grade: 'guest', grants: [], version: 1, appliedAt: '2026-12-27T01:00:00Z', decidedAt: null, reason: '' }],
      ['mem-1', { id: 'mem-1', email: 'member1@example.org', nickname: '교사_mem1', status: 'approved', grade: 'division', grants: [], version: 2, appliedAt: '2026-12-26T01:00:00Z', decidedAt: '2026-12-26T02:00:00Z', reason: '' }]
    ])
    const maskEmail = e => e.slice(0, 1) + '***@' + e.split('@').pop()
    await pDelegatedApprove.route('**/api/admin/members**', async route => {
      const req = route.request(), u = new URL(req.url())
      const m = u.pathname.match(/^\/api\/admin\/members(?:\/([^/]+))?$/)
      if (!m || req.method() !== 'GET') return route.fulfill({ status: 403, json: { error: { code: 'forbidden', message: '권한 없음' } } })
      const [, id] = m
      if (!id) {
        const status = u.searchParams.get('status') || 'pending'
        const list = [...delegatedRows.values()].filter(r => r.status === status).map(r => ({ ...r, email: maskEmail(r.email), grants: [] }))
        return route.fulfill({ json: { members: list, total: list.length, nextCursor: null } })
      }
      const row = delegatedRows.get(id)
      const reveal = row.status === 'pending'
      return route.fulfill({ json: { member: { ...row, email: reveal ? row.email : maskEmail(row.email), grants: [] }, history: [] } })
    })
    await calm(pDelegatedApprove)
    await pDelegatedApprove.goto(guideBase + '#mypage')
    await pDelegatedApprove.waitForFunction(() => pathNow === 'mypage' && Boolean(window.PX_MYPAGE))
    assert.equal(await pDelegatedApprove.locator('.px-mp-role-pill').getAttribute('data-user-grade'), 'admin')
    assert.match(await pDelegatedApprove.locator('.px-mp-role-pill').innerText(), /관리자/)
    await pDelegatedApprove.click('[data-mp-nav="admin"]')
    await pDelegatedApprove.waitForSelector('[data-admin-viewer-grant="member:approve"]')
    await pDelegatedApprove.waitForSelector('[data-admin-row="pen-1"]')
    await pDelegatedApprove.click('[data-admin-open="pen-1"]')
    await pDelegatedApprove.waitForSelector('[data-admin-detail="pen-1"]')
    assert.equal(await pDelegatedApprove.locator('[data-admin-detail-email]').innerText(), 'pending1@example.org', '승인 담당 위임관리자 대기자 전체 이메일 누락')
    assert.equal(await pDelegatedApprove.locator('[data-admin-action="approve"]').count(), 1)
    assert.equal(await pDelegatedApprove.locator('[data-admin-prepare="reject"]').count(), 1)
    assert.equal(await pDelegatedApprove.locator('[data-admin-grade-section]').count(), 0, '위임 관리자에게 등급 변경 UI가 노출되었습니다.')
    assert.equal(await pDelegatedApprove.locator('[data-admin-history]').count(), 0, 'admin:view_audit 없는 위임 관리자에게 이력이 노출되었습니다.')
    await pDelegatedApprove.click('[data-admin-back]')
    await pDelegatedApprove.click('[data-admin-filter="approved"]')
    await pDelegatedApprove.waitForSelector('[data-admin-row="mem-1"]')
    await pDelegatedApprove.click('[data-admin-open="mem-1"]')
    await pDelegatedApprove.waitForSelector('[data-admin-detail="mem-1"]')
    assert.equal(await pDelegatedApprove.locator('[data-admin-detail-email]').innerText(), 'm***@example.org', '승인 담당 위임관리자 비대기자 마스킹 누락')
    assert.equal(await pDelegatedApprove.locator('[data-admin-detail-email]').getAttribute('data-admin-email-masked'), 'true')
    assert.equal(await pDelegatedApprove.locator('[data-admin-prepare="suspend"]').count(), 0, 'member:manage_status 없는 위임 관리자에게 정지 버튼이 노출되었습니다.')
    assert.equal(await pDelegatedApprove.locator('[data-admin-grade-section]').count(), 0)
    assert.equal(await pDelegatedApprove.locator('[data-admin-history]').count(), 0)
    await pDelegatedApprove.close()

    const pDelegatedStatus = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(pDelegatedStatus, {
      canAdmin: true,
      pendingCount: 1,
      user: {
        id: 'admin-status-audit',
        email: 'delegated2@example.invalid',
        name: '상태이력담당',
        nickname: '상태이력담당',
        roleId: 'admin',
        grade: 'admin',
        roleName: '관리자',
        roleRank: 20,
        permissions: ['member:read_list', 'member:manage_status', 'admin:view_audit']
      }
    })
    const statusHistory = [
      { action: 'grade', at: '2026-12-26T05:00:00Z', reason: '', previousGrade: 'guest', grade: 'division', grants: [] },
      { action: 'approve', at: '2026-12-26T02:00:00Z', reason: '', previousGrade: null, grade: null, grants: [] }
    ]
    await pDelegatedStatus.route('**/api/admin/members**', async route => {
      const req = route.request(), u = new URL(req.url())
      const m = u.pathname.match(/^\/api\/admin\/members(?:\/([^/]+)(\/decision)?)?$/)
      if (!m) return route.fulfill({ status: 403, json: { error: { code: 'forbidden', message: '권한 없음' } } })
      const [, id, subSeg] = m
      if (!id && req.method() === 'GET') {
        const status = u.searchParams.get('status') || 'pending'
        const list = [...delegatedRows.values()].filter(r => r.status === status).map(r => ({ ...r, email: maskEmail(r.email), grants: [] }))
        return route.fulfill({ json: { members: list, total: list.length, nextCursor: null } })
      }
      if (id && !subSeg && req.method() === 'GET') {
        const row = delegatedRows.get(id)
        return route.fulfill({ json: { member: { ...row, email: maskEmail(row.email), grants: [] }, history: id === 'mem-1' ? statusHistory : [] } })
      }
      if (id && subSeg === '/decision' && req.method() === 'POST') {
        const body = req.postDataJSON() || {}
        const row = delegatedRows.get(id)
        if (body.action === 'suspend') {
          row.status = 'suspended'; row.version += 1; row.reason = 'review'; row.decidedAt = '2026-12-27T05:00:00Z'
          statusHistory.unshift({ action: 'suspend', at: row.decidedAt, reason: 'review', previousGrade: null, grade: null, grants: [] })
          return route.fulfill({ json: { member: { ...row, email: maskEmail(row.email), grants: [] }, duplicate: false } })
        }
        return route.fulfill({ status: 403, json: { error: { code: 'forbidden', message: '권한 없음' } } })
      }
      return route.fulfill({ status: 403, json: { error: { code: 'forbidden', message: '권한 없음' } } })
    })
    await calm(pDelegatedStatus)
    await pDelegatedStatus.goto(guideBase + '#mypage/admin')
    await pDelegatedStatus.waitForSelector('[data-admin-row="pen-1"]')
    await pDelegatedStatus.click('[data-admin-open="pen-1"]')
    await pDelegatedStatus.waitForSelector('[data-admin-detail="pen-1"]')
    assert.equal(await pDelegatedStatus.locator('[data-admin-detail-email]').innerText(), 'p***@example.org', '승인 권한 없는 위임관리자 대기자 이메일 마스킹 누락')
    assert.equal(await pDelegatedStatus.locator('[data-admin-action="approve"], [data-admin-prepare="reject"]').count(), 0, 'member:approve 없는 위임 관리자에게 승인/반려 버튼이 노출되었습니다.')
    assert.equal(await pDelegatedStatus.locator('[data-admin-history]').count(), 1, 'admin:view_audit 권한자의 이력 섹션 누락')
    await pDelegatedStatus.click('[data-admin-back]')
    await pDelegatedStatus.click('[data-admin-filter="approved"]')
    await pDelegatedStatus.waitForSelector('[data-admin-row="mem-1"]')
    await pDelegatedStatus.click('[data-admin-open="mem-1"]')
    await pDelegatedStatus.waitForSelector('[data-admin-detail="mem-1"]')
    assert.equal(await pDelegatedStatus.locator('[data-admin-grade-section]').count(), 0)
    assert.match(await pDelegatedStatus.locator('[data-admin-history-item][data-admin-history-action="grade"] [data-admin-history-grade]').innerText(), /게스트.*분과원/)
    await pDelegatedStatus.click('[data-admin-prepare="suspend"]')
    await pDelegatedStatus.click('[data-admin-action="suspend"]')
    await pDelegatedStatus.waitForSelector('[data-admin-feedback-kind="success"]')
    assert.equal(await pDelegatedStatus.locator('[data-admin-prepare="restore"]').count(), 1, '정지 후 정지 해제 검토 버튼 누락')
    await pDelegatedStatus.close()

    const pDivision = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(pDivision, {
      canAdmin: false,
      user: {
        id: 'division-1',
        email: 'division@example.invalid',
        name: '분과교사',
        nickname: '분과교사',
        roleId: 'division',
        grade: 'division',
        roleName: '분과원',
        roleRank: 20,
        permissions: ['post:create', 'community:share_lesson']
      }
    })
    await calm(pDivision)
    await pDivision.goto(guideBase + '#mypage')
    await pDivision.waitForFunction(() => pathNow === 'mypage' && Boolean(window.PX_MYPAGE))
    assert.equal(await pDivision.locator('.px-mp-role-pill').getAttribute('data-user-grade'), 'division')
    assert.match(await pDivision.locator('.px-mp-role-pill').innerText(), /분과원/)
    assert.equal(await pDivision.locator('[data-mp-nav="admin"]').count(), 0, '분과원에게 관리자 메뉴가 노출되었습니다.')
    await pDivision.close()

    console.log(JSON.stringify({ name: 'sidebar-and-moved-topics', build, ...side, oldAddresses: old.length, hybridVerified: true, loaderRetry: scopeHits, errorsVerified: errTotal, authUiVerified: true, adminVerified: true, gradeUiVerified: true, communityVerified: true }))
  } finally { await browser.close() }
}

// ADR-0007 브레이크포인트 ±1px 경계 검증 & WCAG 1.4.4 200% 텍스트 확대 검증
const runBoundaryAndZoom = async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await mockAuth(p)
    await calm(p)
    p.setDefaultTimeout(20000)
    await p.goto(guideBase + '#topic/basics')
    await p.waitForFunction(() => window.PX_RELEASE === true && pathNow === 'topic/basics')
    await p.evaluate(() => document.fonts.ready)
    const checkNoOverflow = async label => {
      const ov = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }))
      assert(ov.sw <= ov.iw + 1, `${label} 가로 넘침: scrollWidth=${ov.sw} > innerWidth=${ov.iw}`)
    }
    // 폭 경계 479/480 (v6 퀘스트 맵 + 전체 글 탭 펼치기)
    await p.setViewportSize({ width: 479, height: 800 })
    await checkNoOverflow('w479')
    assert(await p.locator('#bar .px-brand-short').isVisible(), '479px 축약 브랜드 미표시')
    assert(await p.locator('[data-q-map-card]').isVisible(), '479px 퀘스트 맵 미표시')
    await p.evaluate(() => { location.hash = 'topic/engine' })
    await p.waitForFunction(() => pathNow === 'topic/engine' && document.querySelector('[data-q-view="library"]'))
    await p.click('[data-q-view="library"]')
    await p.waitForSelector('.px-tabs-toggle')
    await checkNoOverflow('w479-engine')
    assert(await p.locator('.px-tabs-toggle').isVisible(), '479px 탭 펼치기 미표시')
    await p.setViewportSize({ width: 480, height: 800 })
    await checkNoOverflow('w480')
    assert(await p.locator('#bar .px-brand-full').isVisible(), '480px 전체 브랜드 미표시')
    assert(!(await p.locator('.px-tabs-toggle').isVisible()), '480px 탭 펼치기 잔존')
    // 폭 경계 767/768
    await p.setViewportSize({ width: 767, height: 900 })
    await checkNoOverflow('w767')
    assert(await p.locator('#tabbar').isVisible(), '767px 하단 탭 미표시')
    await p.setViewportSize({ width: 768, height: 900 })
    await checkNoOverflow('w768')
    assert(!(await p.locator('#tabbar').isVisible()), '768px 하단 탭 잔존')
    // 폭 경계 1023/1024
    await p.setViewportSize({ width: 1023, height: 800 })
    await checkNoOverflow('w1023')
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('nav')).position), 'fixed', '1023px 사이드바 fixed 아님')
    await p.setViewportSize({ width: 1024, height: 800 })
    await checkNoOverflow('w1024')
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('nav')).position), 'sticky', '1024px 사이드바 sticky 아님')
    // 폭 경계 1279/1280 (#read/vibe 우측 목차 ↔ 인라인 목차 칩 전환)
    await p.evaluate(() => { location.hash = 'read/vibe' })
    await p.waitForFunction(() => pathNow === 'read/vibe')
    await p.setViewportSize({ width: 1279, height: 800 })
    await checkNoOverflow('w1279')
    assert(await p.locator('.px-inline-toc').isVisible(), '1279px 인라인 목차 미표시')
    assert(!(await p.locator('.onpage').isVisible()), '1279px 우측 목차 잔존')
    await p.setViewportSize({ width: 1280, height: 800 })
    await checkNoOverflow('w1280')
    assert(await p.locator('.onpage').isVisible(), '1280px 우측 목차 미표시')
    assert(!(await p.locator('.px-inline-toc').isVisible()), '1280px 인라인 목차 잔존')
    // 높이 경계 479/480/481 (width 844 가로 화면)
    await p.evaluate(() => { location.hash = 'topic/basics' })
    await p.waitForFunction(() => pathNow === 'topic/basics')
    for (const h of [479, 480, 481]) {
      await p.setViewportSize({ width: 844, height: h })
      await checkNoOverflow('h' + h)
      const barH = await p.evaluate(() => Math.round(document.getElementById('bar').getBoundingClientRect().height))
      if (h <= 480) {
        assert(barH <= 50, `844x${h} 가로 바 높이 초과: ${barH}`)
        assert(!(await p.locator('#tabbar').isVisible()), `844x${h} 하단 탭 숨김 실패`)
      } else {
        assert(barH >= 54, `844x${h} 기본 바 높이 복귀 실패: ${barH}`)
      }
    }
    // 200% 텍스트 확대 (--px-font-scale: 2) 오버플로 0 검증
    await p.setViewportSize({ width: 1280, height: 800 })
    await p.evaluate(() => { document.documentElement.style.setProperty('--px-font-scale', '2') })
    for (const route of ['read/vibe', 'errors/module-not-found']) {
      await p.evaluate(r => { location.hash = r }, route)
      await p.waitForFunction(r => pathNow === r, route)
      await checkNoOverflow('zoom200-' + route)
    }
    console.log(JSON.stringify({ name: 'boundary-and-zoom200', build, ok: true }))
  } finally { await browser.close() }
}

// ADR-0007 필수 추가 뷰포트(320×568 · 844×390 · 1024×768 · 1280×720 · WebKit 844×390) 및 P0 회귀 검증
const runResponsiveMatrix = async (engine, list) => {
  const browser = await engine.launch({ args: engine === chromium ? ['--enable-unsafe-swiftshader'] : [] })
  try {
    for (const { width, height, mode } of list) {
      const p = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', reducedMotion: 'reduce' })
      await mockAuth(p)
      await calm(p)
      p.setDefaultTimeout(20000)
      const errs = []
      p.on('pageerror', e => errs.push(e.message.slice(0, 160)))
      p.on('console', e => { if (e.type() === 'error') errs.push(e.text().slice(0, 160)) })
      await p.goto(guideBase + '#topic/basics')
      await p.waitForFunction(() => window.PX_RELEASE === true && pathNow === 'topic/basics')
      await p.evaluate(() => document.fonts.ready)
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${engine.name()} ${width}x${height} 가로 넘침`)
      if (mode === 'xs320') {
        assert.equal(await p.locator('#bar .searchbtn').getAttribute('aria-label'), '가이드북 검색', '320px 검색 버튼 aria-label 누락')
        assert(await p.locator('#bar .px-brand-short').isVisible(), '320px 축약 브랜드 숨김')
        // v6: 바이브 코딩 6단계 퀘스트 맵 노드 6개 + 44px 터치 영역 + 전체 글 탭 펼치기
        assert.equal(await p.locator('[data-q-node]').count(), 6, '320px 6단계 퀘스트 노드 누락')
        const lastStep = p.locator('[data-q-node]').last()
        await lastStep.scrollIntoViewIfNeeded()
        const stepBox = await lastStep.boundingBox()
        assert(stepBox.x >= 0 && stepBox.x + stepBox.width <= width + 1 && stepBox.height >= 44, '320px 마지막 퀘스트 노드 접근 실패: ' + JSON.stringify(stepBox))
        await p.evaluate(() => { location.hash = 'topic/engine' })
        await p.waitForFunction(() => pathNow === 'topic/engine' && document.querySelector('[data-q-view="library"]'))
        await p.click('[data-q-view="library"]')
        await p.waitForSelector('.px-tabs-toggle')
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '320px 엔진 분야 가로 넘침')
        assert(await p.locator('.px-tabs-toggle').isVisible(), '320px 탭 펼치기 버튼 누락')
        await p.click('.px-tabs-toggle')
        assert.equal(await p.locator('.px-tabs-toggle').getAttribute('aria-expanded'), 'true')
        // P0-1: 모바일 목차 드로어 높이 및 끝 항목(보관함) 접근
        await p.click('#bar [data-action="menu"]')
        await p.waitForSelector('body.hasNav')
        const navInfo = await p.evaluate(() => ({ h: Math.round(document.getElementById('nav').getBoundingClientRect().height), tabInert: !!document.getElementById('tabbar')?.inert }))
        assert(navInfo.h <= height + 2, '320px 드로어 화면 밖 잘림: ' + navInfo.h)
        assert.equal(navInfo.tabInert, true, '드로어 개방 시 #tabbar inert 누락')
        await p.locator('#nav a[href="/guide/#saved"]').scrollIntoViewIfNeeded()
        await p.click('#nav a[href="/guide/#saved"]')
        await p.waitForFunction(() => pathNow === 'saved')
        // 모바일 320px 게임 분과 및 바텀 시트 승격·잘림 0px 검증
        await p.evaluate(() => { location.hash = 'division/games' })
        await p.waitForFunction(() => pathNow === 'division/games' && document.querySelector('[data-px-strip]'))
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '320px 게임 배포 가로 넘침')
        await p.click('[data-g-allf]')
        await p.waitForSelector('dialog.px-sheet[open]')
        const shOv = await p.evaluate(() => { const r = document.querySelector('dialog.px-sheet[open]').getBoundingClientRect(); return Math.max(0, -r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight) })
        assert(shOv <= 1, '320px 바텀 시트 잘림: ' + shOv)
        await p.keyboard.press('Escape')
      }
      if (mode === 'land844') {
        const barH = await p.evaluate(() => Math.round(document.getElementById('bar').getBoundingClientRect().height))
        assert(barH <= 50, '844x390 상단 바 높이 초과: ' + barH)
        assert(!(await p.locator('#tabbar').isVisible()), '844x390 하단 탭 숨김 실패')
        const menuH = await p.evaluate(() => Math.round(document.querySelector('#bar [data-action="menu"]').getBoundingClientRect().height))
        assert(menuH >= 44, '844x390 상단 버튼 44px 미달: ' + menuH)
        await p.click('#bar [data-action="menu"]')
        await p.waitForSelector('body.hasNav')
        const navH = await p.evaluate(() => Math.round(document.getElementById('nav').getBoundingClientRect().height))
        assert(navH <= height + 2, '844x390 드로어 잘림: ' + navH)
        assert(await p.locator('#nav a.px-side-contents').isVisible(), '가로 모드 드로어 전체 목차 링크 누락')
        await p.locator('#nav a[href="/guide/#saved"]').scrollIntoViewIfNeeded()
        await p.click('#nav a[href="/guide/#saved"]')
        await p.waitForFunction(() => pathNow === 'saved')
        await p.evaluate(() => { location.hash = 'read/konva' })
        await p.waitForFunction(() => pathNow === 'read/konva')
        const devH = await p.evaluate(() => Math.round(document.querySelector('.nativeStage .device').getBoundingClientRect().height))
        assert(devH <= Math.round(height * 0.68), '844x390 시연 높이 상한 초과(스크롤 갇힘 위험): ' + devH)
        // 가로 스마트폰(844×390) 게임 분과 가로 넘침 0 및 컴팩트 시트 잘림 0px 검증
        await p.evaluate(() => { location.hash = 'division/games' })
        await p.waitForFunction(() => pathNow === 'division/games' && document.querySelector('[data-px-strip]'))
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '844x390 게임 배포 가로 넘침')
        await p.click('[data-g-sort]')
        await p.waitForSelector('.px-pop[data-state="open"], dialog.px-sheet[open]')
        const landOv = await p.evaluate(() => { const el = document.querySelector('dialog.px-sheet[open]') || document.querySelector('.px-pop[data-state="open"]'); const r = el.getBoundingClientRect(); return Math.max(0, -r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight) })
        assert(landOv <= 1, '844x390 팝오버/시트 잘림: ' + landOv)
        await p.keyboard.press('Escape')
      }
      if (mode === 'tab1024') {
        await p.evaluate(() => { location.hash = 'read/vibe' })
        await p.waitForFunction(() => pathNow === 'read/vibe')
        assert(await p.locator('.px-inline-toc').isVisible(), '1024x768 태블릿 목차 칩 미표시')
        assert(await p.locator('.px-inline-toc button').count() <= 5, '태블릿 목차 칩 5개 초과')
      }
      if (mode === 'board1280') {
        await p.evaluate(() => { location.hash = 'read/vibe' })
        await p.waitForFunction(() => pathNow === 'read/vibe')
        assert(await p.locator('.onpage button[data-section]').count() <= 6, '1280x720 우측 목차 6개 초과')
      }
      assert.deepEqual(errs, [], `${engine.name()} ${width}x${height} 콘솔 오류: ` + JSON.stringify(errs))
      console.log(JSON.stringify({ name: `responsive-${engine.name()}-${width}x${height}`, build, mode, ok: true }))
      await p.close()
    }
  } finally { await browser.close() }
}

// 화면 도감: 용어를 모두 열어 실물·문장·폭을 확인하고, 찾기부터 보관까지 한 번씩 써 봅니다. step으로 용어를 건너뛰며 볼 수 있습니다.
const runUiAtlas = async (type, width, height, step = 1) => {
  const name = `ui-atlas-${type.name()}-${width}`, browser = await type.launch({ args: type === chromium ? ['--enable-unsafe-swiftshader'] : [] })
  const limit = setTimeout(() => { console.error(name, '브라우저 응답 시간 초과'); process.exitCode = 1; browser.close().catch(() => {}) }, 90000)
  const errors = []
  let at = '처음'
  try {
    const p = await browser.newPage({ viewport: { width, height }, locale: 'ko-KR', reducedMotion: 'reduce' })
    await calm(p); await mockAuth(p)
    p.setDefaultTimeout(15000)
    p.on('pageerror', e => errors.push(at + ' ' + e.message.slice(0, 160)))
    p.on('console', e => { if (e.type() === 'error') errors.push(at + ' ' + e.text().slice(0, 160)) })
    const go = async key => { at = key; await p.evaluate(h => { location.hash = h }, key); await p.waitForFunction(k => pathNow === k && document.querySelector('main .ua'), key) }
    const fits = async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' ' + at + ' 가로 넘침')
    // 가이드 홈에서는 도감 파일을 받지 않습니다.
    const early = []; p.on('request', r => { if (at === '처음' && /ui-(index|atlas|compare)/.test(r.url())) early.push(r.url()) })
    await p.goto(guideBase + '#home')
    await p.waitForFunction(() => window.PX_RELEASE === true && pathNow === 'home')
    assert.deepEqual(early, [], '도감 파일을 미리 받았습니다.')
    await go('ui'); await fits()
    // 찾기: 생김새로 적어도 앞자리에 나오고, 두 이름을 적으면 비교가 먼저 나옵니다.
    const input = p.locator('[data-ui-find] input'), found = () => p.$$eval('[data-ui-results] .ua-tile', a => a.map(x => x.hash.slice(4)))
    await input.fill('아래에서 올라오는 창'); assert((await found()).slice(0, 3).includes('bottom-sheet'), '생김새 찾기: 바텀 시트')
    await input.fill('모달과 시트'); assert(await p.locator('[data-ui-results] .ua-set').count() > 0, '두 이름 찾기: 비교')
    await input.fill('쀍뛟'); assert(await p.locator('[data-ui-results] .ua-empty').isVisible() && await p.locator('[data-ui-rest]').isVisible(), '결과 없음 안내')
    await input.fill('')
    // 모습으로 고르기, 짚어 보기, 이름 떠올리기
    await p.locator('[data-ui-look="0"]').click(); assert(await p.locator('.ua-cand .ua-tile').count() > 1, '모습 후보')
    const pill = p.locator('.ua-names .ua-pill:visible').last(), said = await pill.innerText()
    await pill.click(); assert.equal(await p.locator('.ua-said h3').innerText(), said, '짚어 보기 이름')
    await p.locator('.ua-switch button').nth(1).click(); assert(await p.locator('.ua-s-game').isVisible(), '예시 화면 바꾸기')
    await p.locator('[data-ui-quiz] [data-q=name]').click(); await p.locator('[data-ui-quiz] [data-q=pick]').first().click()
    assert(await p.locator('[data-ui-quiz] [data-q=next]').isVisible(), '떠올리기 다음 단추')
    await fits()
    const { ids, sets, chapters } = await p.evaluate(() => ({ ids: PX_UI.index.terms.map(t => [t.id, !!PX_UI.defs?.[t.id] || t.cat]), sets: PX_UI.index.sets.map(s => s.id), chapters: PX_UI.index.chapters.map(c => c.slug) }))
    assert.equal(ids.length, 176)
    let pressed = 0, stages = 0
    for (const [id] of ids.filter((x, i) => i % step === 0)) {
      await go('ui/' + id); await fits()
      const now = await p.evaluate(() => {
        const s = document.querySelector('.ua-stage'), knob = document.querySelector('.ua-opts [data-knob][aria-pressed=false]')
        return {
          h1: document.querySelector('main h1').textContent,
          box: s ? s.querySelector('.ua-box').children.length : -1,
          fork: !!document.querySelector('.ua-blk .ua-tile'),
          line: document.querySelector('[data-ui-line]').textContent,
          knob: !!knob,
          low: [...document.querySelectorAll('.ua-opts button,.ua-ask .ua-btn')].filter(b => b.getClientRects().length && b.getBoundingClientRect().height < 40).length,
          names: [...document.querySelectorAll('.ua-stage button,.ua-stage input:not([type=hidden]),.ua-stage select,.ua-stage textarea')].filter(b => b.getClientRects().length && !(b.textContent.trim() || b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || b.labels?.length)).length
        }
      })
      assert(now.h1 && (now.box > 0 || now.box < 0 && now.fork), id + ' 실물 없음')
      assert(/주세요\.$/.test(now.line), id + ' 요청 문장: ' + now.line)
      assert.equal(now.low, 0, id + ' 누르는 곳이 작습니다.'); assert.equal(now.names, 0, id + ' 이름 없는 단추가 있습니다.')
      if (now.box > 0) stages++
      if (now.knob) {
        await p.evaluate(() => document.querySelector('.ua-opts [data-knob][aria-pressed=false]').click())
        assert.notEqual(await p.locator('[data-ui-line]').first().textContent(), now.line, id + ' 고른 값이 문장에 없습니다.')
        await fits(); pressed++
      }
    }
    for (const id of sets.filter((x, i) => i % step === 0)) { await go('ui/compare/' + id); await fits(); assert(await p.locator('.ua-stage .ua-box > *').count() > 0, id + ' 비교 실물') }
    for (const slug of chapters.filter((x, i) => i % step === 0)) { await go('ui/all/' + slug); await fits(); assert(await p.locator('.ua-rows > *').count() > 3, slug + ' 설명집') }
    // 없는 주소, 보관, 백과 연결
    at = 'ui/nope'; await p.evaluate(() => { location.hash = 'ui/nope' }); await p.waitForSelector('main.lost')
    await go('ui/modal'); await p.click('[data-ui-save]'); assert.equal(await p.locator('[data-ui-save]').getAttribute('aria-pressed'), 'true')
    at = 'saved'; await p.evaluate(() => { location.hash = 'saved' }); await p.waitForFunction(() => pathNow === 'saved')
    assert(await p.locator('.px-ui-keeps a[href="/guide/#ui/modal"]').isVisible(), '보관함에 용어 없음')
    await p.click('[data-ui-drop="modal"]'); assert.equal(await p.locator('.px-ui-keeps').count(), 0, '보관 해제')
    at = 'lexicon/Modal'; await p.evaluate(() => { location.hash = 'lexicon/Modal' }); await p.waitForSelector('main a[href="/guide/#ui/modal"]')
    await p.evaluate(() => { location.hash = 'home' }); await p.waitForFunction(() => pathNow === 'home')
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ name, build, stages, pressed, sets: sets.length, chapters: chapters.length, ok: true }))
  } catch (e) { console.error(name, at, errors.slice(0, 4), String(e.stack).slice(0, 420)); process.exitCode = 1 }
  finally { clearTimeout(limit); await browser.close() }
}

;(async () => {
  if (output) fs.mkdirSync(output, { recursive: true })
  const browsers = posArgs.slice(1)
  assert(browsers.every(n => ['chromium', 'chromium-mobile', 'webkit'].includes(n)), '검사 대상 브라우저가 올바르지 않습니다.')
  let localServer = null
  if (baseArg) {
    const normalized = baseArg.endsWith('/') ? baseArg : baseArg + '/'
    guideBase = /\/guide\/$/.test(normalized) ? normalized : normalized + 'guide/'
    rootBase = guideBase.replace(/guide\/$/, '')
  } else {
    const started = await startLocalServer(dir)
    localServer = started.server
    rootBase = started.rootBase
    guideBase = started.guideBase
  }
  try {
    if (!browsers.length || browsers.includes('chromium')) {
      await run(chromium, 1440, 900, 'pet')
      await run(chromium, 1440, 900, 'house')
      await run(chromium, 1440, 900, 'talk')
      await run(chromium, 1440, 900, 'read')
      await runGuideAccessAndCore()
      await runBoundaryAndZoom()
      await runUiAtlas(chromium, 1280, 800)
      await runResponsiveMatrix(chromium, [
        { width: 320, height: 568, mode: 'xs320' },
        { width: 844, height: 390, mode: 'land844' },
        { width: 1024, height: 768, mode: 'tab1024' },
        { width: 1280, height: 720, mode: 'board1280' }
      ])
    }
    if (!browsers.length || browsers.includes('chromium-mobile')) {
      await run(chromium, 360, 740, 'pet')
      await run(chromium, 360, 740, 'read')
      await runUiAtlas(chromium, 320, 640)
    }
    if (!browsers.length || browsers.includes('webkit')) {
      await run(webkit, 390, 844)
      await runUiAtlas(webkit, 390, 844, 6)
      await runResponsiveMatrix(webkit, [{ width: 844, height: 390, mode: 'land844' }])
    }
  } finally {
    if (localServer) await new Promise(resolve => localServer.close(resolve))
  }
})().catch(e => { console.error(e.message); process.exitCode = 1 })
