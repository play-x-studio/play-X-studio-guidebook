// Play-X Studio 전 페이지 시각·기하학 자동 검수 워커 스크립트 (글자 잘림 · 과도한 줄바꿈 · 넘침 · 겹침 · 분과 회귀 검사)
// 사용법: node atlas/site/visual-audit.cjs [--dir pages-v2] [--shots /path/to/dir] [--strict]
'use strict'
let chromium
try { ({ chromium } = require('playwright')) }
catch { ({ chromium } = require('playwright-core')) }
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const args = process.argv.slice(2)
let siteDir = path.join(ROOT, 'pages-v2')
let shotsDir = ''
let strict = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--dir' && args[i + 1]) siteDir = path.resolve(args[++i])
  else if (args[i] === '--shots' && args[i + 1]) shotsDir = path.resolve(args[++i])
  else if (args[i] === '--strict') strict = true
}

const MIMES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary'
}

const TEST_AUTH = {
  enabled: true, providers: { google: true, email: false }, stage: 'ready', canAdmin: false, pendingCount: 0,
  user: { id: 'visual-qa', email: 'qa@example.invalid', name: '검수교사', nickname: '검수교사', roleId: 'division', grade: 'division', roleName: '분과원', roleRank: 20, permissions: [] },
  state: { level: 'expert', large: false, saved: ['vibe'], progress: { v: 1, items: {} }, quest: { v: 1, tracks: {}, badges: {}, activity: { lastDay: null, run: 0, best: 0 } }, version: 1 }
}

function applyMockSync(parsed) {
  if (parsed.protocol === 2 && Array.isArray(parsed.ops)) {
    const items = TEST_AUTH.state.progress.items || (TEST_AUTH.state.progress.items = {})
    const q = TEST_AUTH.state.quest || (TEST_AUTH.state.quest = { v: 1, tracks: {}, badges: {}, activity: { lastDay: null, run: 0, best: 0 } })
    for (const op of parsed.ops) {
      if (op.type === 'set' && op.cat) {
        const key = 'lp-' + op.cat
        const cur = items[key] || { h: op.h || 'lp1', c: [] }
        const s = new Set(cur.c || [])
        if (op.done) s.add(op.n); else s.delete(op.n)
        items[key] = { h: op.h || cur.h || 'lp1', c: [...s].sort((a, b) => a - b) }
        if (op.done) {
          q.activity = { lastDay: '2026-12-27', run: Math.max(1, q.activity?.run || 0), best: Math.max(1, q.activity?.best || 0) }
          q.badges['first-step'] = q.badges['first-step'] || Date.now()
        }
      } else if (op.type === 'reset' && op.cat) {
        delete items['lp-' + op.cat]
      }
    }
  } else if (parsed.progress) {
    TEST_AUTH.state.progress = parsed.progress
  }
  if (Array.isArray(parsed.saved)) TEST_AUTH.state.saved = parsed.saved
  TEST_AUTH.state.version += 1
}

function startServer(dir) {
  const abs = path.resolve(dir)
  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    const p = decodeURIComponent(u.pathname)
    if (p === '/api/auth/me') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify(TEST_AUTH))
    }
    if ((p === '/api/auth/state' || p === '/api/auth/sync') && (req.method === 'PUT' || req.method === 'POST')) {
      let body = ''
      req.on('data', c => { body += c })
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}')
          applyMockSync(parsed)
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: true, state: TEST_AUTH.state }))
      })
      return
    }
    if (p.startsWith('/api/division/')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      const sub = p.slice('/api/division/'.length)
      if (sub === 'home') return res.end(JSON.stringify({ mustReadNotice: { id: 'n1', boardId: 'notice', title: '게임 분과 운영 안내', content: '원형 보존 확인용 공지입니다.', pinLevel: 2, author: { nickname: '찰떡쌤' }, createdAt: Date.now() }, recentGames: [], recentFeed: [], unreadCount: 0, approval: { latest: null, isLegacyMember: true }, continueItem: null }))
      return res.end(JSON.stringify({ items: [], unreadCount: 0, total: 0, collections: [], drafts: [], counts: { games: 0, posts: 0, drafts: 0 } }))
    }
    if (p.startsWith('/api/posts')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify({ items: [], total: 0, board: { id: 'notice', name: '공지사항', canWrite: false } }))
    }
    if (p === '/guide' || p === '/guide/' || p === '/guide/index.html') {
      const html = fs.readFileSync(path.join(abs, 'guide', 'index.html'), 'utf8').replace('__PX_GUIDE_TOKEN__', 'visual-qa-token')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(html)
    }
    const rel = p === '/' ? '/index.html' : p
    const full = path.resolve(abs, '.' + rel)
    if (!full.startsWith(abs) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404); return res.end('Not Found')
    }
    res.writeHead(200, { 'Content-Type': MIMES[path.extname(full)] || 'application/octet-stream' })
    fs.createReadStream(full).pipe(res)
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/guide/` })))
}

const ROUTES = [
  'home',
  'division',
  'division/notice',
  'division/games',
  'topic/basics',
  'topic/design',
  'topic/mechanics',
  'topic/art',
  'topic/engine',
  'topic/frontend',
  'topic/platform',
  'topic/backend',
  'topic/deploy',
  'read/vibe',
  'read/tauri',
  'read/react',
  'read/supabase',
  'compare/0',
  'recommend/0',
  'lexicon',
  'ui',
  'errors',
  'scenes',
  'contents',
  'saved'
]

const SHOT_ROUTES = new Set(['home', 'division', 'topic/basics', 'topic/platform', 'topic/engine', 'topic/frontend', 'read/tauri', 'read/vibe', 'lexicon', 'ui'])

async function auditPage(page, route, vpName) {
  await page.evaluate(r => { location.hash = r }, route)
  await page.waitForFunction(r => {
    const m = document.querySelector('#main')
    return m && !m.hasAttribute('aria-busy') && m.innerHTML.trim().length > 40 && (typeof pathNow === 'undefined' || pathNow === r || pathNow.startsWith(r))
  }, route, { timeout: 12000 })
  await page.evaluate(() => document.fonts?.ready).catch(() => {})
  await page.waitForTimeout(320)

  const metrics = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const sw = document.documentElement.scrollWidth
    const overflowX = Math.max(0, sw - vw)
    const lost = document.querySelector('#main')?.classList.contains('lost') || false

    const isVisible = el => {
      if (!el || !el.isConnected) return false
      if (el.closest('[hidden], [aria-hidden="true"], .sr-only')) return false
      const st = getComputedStyle(el)
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false
      const r = el.getBoundingClientRect()
      return r.width > 1 && r.height > 1
    }

    const clipped = []
    const wrapped = []

    for (const el of document.querySelectorAll('#bar button, #bar a, #nav a, #nav button, #main button, #main a, #main h1, #main h2, #main h3, #tabbar a')) {
      if (!isVisible(el)) continue
      const st = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim()
      if (!text) continue

      // 가로 잘림 검사 (의도된 text-overflow: ellipsis 단일 줄 제외, 버튼/탭/헤더는 ellipsis여도 핵심 라벨 잘림으로 기록)
      const clipX = (st.overflowX === 'hidden' || st.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 3
      const clipY = (st.overflowY === 'hidden' || st.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 3
      const isAllowedEllipsis = st.textOverflow === 'ellipsis' && el.closest('.px-crumb, .row, .px-step-row, .px-dv-card, .px-brand-full')
      if ((clipX && !isAllowedEllipsis) || clipY) {
        clipped.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className || '').slice(0, 48),
          text: text.slice(0, 32),
          w: Math.round(r.width), sw: el.scrollWidth, cw: el.clientWidth,
          h: Math.round(r.height), sh: el.scrollHeight, ch: el.clientHeight
        })
      }

      // 짧은 버튼·탭·배지 과도한 줄바꿈 검사 (12자 이하의 단일 조작 버튼인데 2줄 이상으로 꺾인 경우)
      const isCompactCtrl = el.matches('#bar button, .px-utabs button, .px-err-pill, .px-seg button, .px-lp-btn, .actions button, .actions a, #tabbar a')
      if (isCompactCtrl && text.length <= 12 && r.height > 54 && !el.closest('#tabbar')) {
        wrapped.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className || '').slice(0, 48),
          text: text.slice(0, 32),
          w: Math.round(r.width), h: Math.round(r.height)
        })
      }
    }

    // 깨진 이미지 검사
    const brokenImgs = [...document.querySelectorAll('#main img, #bar img')].filter(img => {
      if (!isVisible(img)) return false
      return img.complete && img.naturalWidth === 0
    }).map(img => img.getAttribute('src'))

    // 상단바 내부 요소 겹침 검사
    const barOverlaps = []
    const barItems = [...document.querySelectorAll('#bar > *')].filter(isVisible)
    for (let i = 0; i < barItems.length - 1; i++) {
      const a = barItems[i].getBoundingClientRect(), b = barItems[i + 1].getBoundingClientRect()
      if (a.right > b.left + 3 && Math.abs(a.top - b.top) < 20) {
        barOverlaps.push({ a: barItems[i].className, b: barItems[i + 1].className, dx: Math.round(a.right - b.left) })
      }
    }

    // v6: 홈 히어로 이중 테두리 검사 & 퀘스트 맵 노드 겹침·44px 터치 검사
    const doubleBorders = []
    const deck = document.querySelector('.px-hero-deck')
    if (deck && isVisible(deck)) {
      const ds = getComputedStyle(deck)
      if (parseFloat(ds.borderTopWidth) > 0 || parseFloat(ds.borderLeftWidth) > 0) {
        doubleBorders.push({ el: '.px-hero-deck', bw: ds.borderTopWidth })
      }
    }
    const questOverlaps = []
    const qNodes = [...document.querySelectorAll('[data-q-node]')].filter(isVisible).map(el => ({
      n: el.dataset.qNode,
      r: el.getBoundingClientRect(),
      orb: (el.querySelector('.px-q-orb') || el).getBoundingClientRect()
    }))
    const qHud = [...document.querySelectorAll('.px-q-map-pill, .px-q-map-pct, .px-q-map-foot > div, .px-q-mini-badges')]
      .filter(isVisible).map(el => ({ cls: el.className || 'hud', r: el.getBoundingClientRect() }))
    for (let i = 0; i < qNodes.length; i++) {
      if (qNodes[i].orb.width < 43.5 || qNodes[i].orb.height < 43.5) {
        questOverlaps.push({ type: 'small-touch', n: qNodes[i].n, w: Math.round(qNodes[i].orb.width), h: Math.round(qNodes[i].orb.height) })
      }
      for (const h of qHud) {
        const a = qNodes[i].r, b = h.r
        const hit = !(a.right < b.left - 1 || a.left > b.right + 1 || a.bottom < b.top - 1 || a.top > b.bottom + 1)
        if (hit) questOverlaps.push({ type: 'hud-overlap', n: qNodes[i].n, hud: h.cls })
      }
      for (let j = i + 1; j < qNodes.length; j++) {
        const a = qNodes[i].r, b = qNodes[j].r
        const hit = !(a.right < b.left - 2 || a.left > b.right + 2 || a.bottom < b.top - 2 || a.top > b.bottom + 2)
        if (hit) questOverlaps.push({ type: 'node-overlap', a: qNodes[i].n, b: qNodes[j].n })
      }
    }

    return {
      overflowX,
      lost,
      scrollH: Math.round(document.documentElement.scrollHeight),
      clippedCount: clipped.length,
      clipped: clipped.slice(0, 8),
      wrappedCount: wrapped.length,
      wrapped: wrapped.slice(0, 8),
      brokenImgs,
      barOverlaps,
      doubleBorders,
      questOverlaps
    }
  })

  if (shotsDir && SHOT_ROUTES.has(route)) {
    fs.mkdirSync(shotsDir, { recursive: true })
    const safe = route.replace(/[^a-z0-9]+/gi, '-')
    await page.screenshot({ path: path.join(shotsDir, `${vpName}-${safe}.png`), fullPage: false })
    if (route === 'read/tauri' || route === 'topic/platform') {
      const hasGloss = await page.evaluate(() => {
        const g = document.querySelector('.px-gloss-section')
        if (!g) return false
        g.scrollIntoView({ behavior: 'instant', block: 'start' })
        return true
      })
      if (hasGloss) {
        await page.waitForTimeout(220)
        await page.screenshot({ path: path.join(shotsDir, `${vpName}-${safe}-glossary.png`), fullPage: false })
      }
    }
  }
  return metrics
}

(async () => {
  const { server, base } = await startServer(siteDir)
  const browser = await chromium.launch({ headless: true })
  const summary = { siteDir, viewports: {}, totals: { errors: 0, lost: 0, overflowX: 0, clipped: 0, wrapped: 0, brokenImgs: 0, barOverlaps: 0, doubleBorders: 0, questOverlaps: 0 } }

  try {
    const viewports = [
      { name: 'd1440', width: 1440, height: 900 },
      { name: 't1024', width: 1024, height: 768 },
      { name: 'm390', width: 390, height: 844 }
    ]
    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 2 })
      const page = await ctx.newPage()
      await page.addInitScript(() => {
        try { localStorage.setItem('px-guide-chat', JSON.stringify({ petStill: true, greeted: true })) } catch {}
      })
      const errs = []
      page.on('pageerror', e => errs.push('pageerror: ' + e.message))
      page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()) })

      await page.goto(base, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => !document.body.classList.contains('px-auth-checking'), null, { timeout: 10000 })

      const routesOut = {}
      for (const route of ROUTES) {
        const res = await auditPage(page, route, vp.name)
        routesOut[route] = res
        if (res.lost) summary.totals.lost++
        if (res.overflowX > 0) summary.totals.overflowX++
        summary.totals.clipped += res.clippedCount
        summary.totals.wrapped += res.wrappedCount
        summary.totals.brokenImgs += res.brokenImgs.length
        summary.totals.barOverlaps += res.barOverlaps.length
        summary.totals.doubleBorders += (res.doubleBorders || []).length
        summary.totals.questOverlaps += (res.questOverlaps || []).length
      }
      summary.totals.errors += errs.length
      summary.viewports[vp.name] = { errors: errs, routes: routesOut }
      if (vp.name === 'd1440') {
        // 계정별 v6 퀘스트 완료 → /api/auth/sync v2 저장 → 새로고침 후 복원 검증
        await page.evaluate(() => { location.hash = 'topic/platform' })
        await page.waitForSelector('[data-q-toggle]')
        await page.click('[data-q-toggle]')
        await page.waitForTimeout(1050)
        const syncedLp = JSON.parse(JSON.stringify(TEST_AUTH.state.progress?.items?.['lp-platform'] || null))
        await page.reload({ waitUntil: 'networkidle' })
        await page.waitForFunction(() => !document.body.classList.contains('px-auth-checking'), null, { timeout: 10000 })
        await page.waitForSelector('[data-q-node].is-done')
        const restoredCount = await page.locator('[data-q-node].is-done').count()
        const navBadge = await page.locator('[data-lp-badge="platform"]').textContent()
        summary.learningPathSync = { syncedLp, restoredCount, navBadge: (navBadge || '').trim() }
        // 원상 복구
        if (await page.locator('[data-q-reset="platform"]').count()) {
          await page.click('[data-q-reset="platform"]')
          await page.waitForTimeout(950)
        }
      }
      await ctx.close()
    }
  } finally {
    await browser.close()
    server.close()
  }

  console.log(JSON.stringify(summary, null, 2))
  if (strict) {
    const t = summary.totals
    if (t.errors || t.lost || t.overflowX || t.clipped || t.wrapped || t.brokenImgs || t.barOverlaps || t.doubleBorders || t.questOverlaps) {
      process.exitCode = 1
    }
  }
})()
