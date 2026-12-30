// 공개 빌드를 배포하기 전에 공개 루트·보호 가이드·정책·라우팅과 실제 산출물을 대조합니다.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, lstatSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext, runInNewContext } from 'node:vm'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../../../pages-v2/', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
const files = new Set()
const FORBIDDEN_PATH_RE = /(?:^|\/)(?:design-lab\.html|preview\.html|landing-v[0-9]+|wiki)(?:\/|$)|\.md$/i

function walk(dir = '') {
  for (const name of readdirSync(join(root, dir))) {
    const path = dir ? dir + '/' + name : name
    const item = lstatSync(join(root, path))
    assert(!item.isSymbolicLink(), '심볼릭 링크가 있습니다. ' + path)
    assert(!FORBIDDEN_PATH_RE.test(path), '공개 산출물에 시안·위키·내부 파일이 혼입되었습니다: ' + path)
    if (item.isDirectory()) { walk(path); continue }
    assert(item.isFile() && item.size > 0 && item.size <= 25 * 1024 ** 2, '파일 크기 오류 ' + path)
    files.add(path)
  }
}
walk()

const raw = read('scripts/catalog.js')
const start = 'Object.assign(window,'
assert(raw.startsWith(start) && raw.endsWith(')'), '목차 파일의 형식을 확인합니다.')
const { DATA, ART, SOURCES, BRAND_ICONS, PX_VERSION, PX_RELEASE } = JSON.parse(raw.slice(start.length, -1))
assert.equal(PX_RELEASE, true, '내부 검토본입니다.')
assert.match(PX_VERSION, /^[a-f0-9]{12}$/)

// 1. 보호 가이드 문서 (guide/index.html) 검사
const guideHtml = read('guide/index.html')
const baseIdx = guideHtml.indexOf('<base href="/">')
const headStart = guideHtml.indexOf('<head>')
const firstRelLink = guideHtml.search(/<(?:link|script)\b[^>]*(?:href|src)="(?!https?:|\/)/i)
assert(baseIdx > headStart && headStart >= 0, 'guide/index.html <head>에 <base href="/">가 필요합니다.')
assert(firstRelLink > baseIdx, 'guide/index.html의 <base href="/">는 모든 상대 경로 자산보다 앞에 있어야 합니다.')
assert(guideHtml.includes('<meta name="px-guide-token" content="__PX_GUIDE_TOKEN__">'), 'guide/index.html에 가이드 증표 메타가 누락되었습니다.')
for (const path of ['scripts/catalog.js', 'scripts/reader.js', 'styles/guide.css']) {
  assert(guideHtml.includes(path + '?v=' + PX_VERSION), '가이드 시작 화면의 빌드가 다릅니다. ' + path)
}
assert(guideHtml.includes('href="/privacy.html"'), 'guide/index.html에 정적 개인정보처리방침 링크가 필요합니다.')
assert(guideHtml.includes('href="/terms.html"'), 'guide/index.html에 정적 이용약관 링크가 필요합니다.')

// 2. 공개 루트 랜딩 (index.html · landing.js · landing.css · landing/*.webp) 검사
const landingHtml = read('index.html')
const landingJs = read('landing.js')
const landingCss = read('landing.css')
for (const [label, text] of [['index.html', landingHtml], ['landing.js', landingJs], ['landing.css', landingCss]]) {
  assert(!text.includes('{{VERSION}}'), label + '에 미치환 {{VERSION}}이 남아 있습니다.')
  assert(!text.includes('{{FONTVERSION}}'), label + '에 미치환 {{FONTVERSION}}이 남아 있습니다.')
}
assert(landingHtml.includes('href="/landing.css?v=' + PX_VERSION + '"'), 'index.html에 landing.css 해시 링크가 누락되었습니다.')
assert(landingHtml.includes('src="/landing.js?v=' + PX_VERSION + '"'), 'index.html에 landing.js 해시 스크립트가 누락되었습니다.')
assert(landingHtml.includes('href="/privacy.html"'), 'index.html에 정적 개인정보처리방침 링크가 필요합니다.')
assert(landingHtml.includes('href="/terms.html"'), 'index.html에 정적 이용약관 링크가 필요합니다.')
assert(!/<style\b/i.test(landingHtml), '공개 index.html에는 인라인 <style>을 둘 수 없습니다 (CSP style-src \'self\').')
for (const tag of ['href="/favicon.svg"', 'href="/apple-touch-icon.png"', 'og-image.png']) {
  assert(landingHtml.includes(tag), 'index.html 공개 아이콘/공유 메타 누락: ' + tag)
}
for (let i = 0; i <= 5; i++) {
  assert(landingHtml.includes(`/landing/${i}.webp?v=${PX_VERSION}`), `index.html에 카드 그림 /landing/${i}.webp?v=${PX_VERSION} 누락`)
}
for (const bg of ['silk', 'night', 'tall', 'tall-night']) {
  assert(landingCss.includes(`/landing/${bg}.webp?v=${PX_VERSION}`), `landing.css에 배경 그림 /landing/${bg}.webp?v=${PX_VERSION} 누락`)
}
const FORBIDDEN_PUBLIC_REFS = [
  'scripts/catalog.js', 'scripts/reader.js', 'scripts/chat-index.js', 'scripts/mypage.js', 'scripts/profile-modal.js',
  'scripts/pop.js', 'scripts/pop-extra.js', 'scripts/division.js', 'scripts/division-members.js', 'scripts/division-admin.js', 'scripts/division-editor.js',
  'scripts/ui-', 'styles/guide.css', 'styles/admin.css', 'styles/pop.css', 'styles/division.css', 'styles/division-members.css', 'styles/profile-modal.css',
  'entries/', 'models/cat.glb', 'chat/',
  '/api/ask', '/api/find', '/api/posts', '/api/division', '/api/media', '/api/admin',
  '/api/auth/register', '/api/auth/login', '__PX_GUIDE_TOKEN__',
  'landing-v2', 'landing-v3', 'preview.html', 'design-lab.html'
]
for (const forbidden of FORBIDDEN_PUBLIC_REFS) {
  assert(!landingHtml.includes(forbidden), '공개 index.html에 보호 자원 또는 시안 참조가 포함되었습니다: ' + forbidden)
  assert(!landingJs.includes(forbidden), '공개 landing.js에 보호 자원 또는 폐지 경로 참조가 포함되었습니다: ' + forbidden)
}
assert(gzipSync(Buffer.from(landingCss), { level: 9 }).length <= 20 * 1024, 'landing.css gzip 상한(20KB) 초과')
assert(gzipSync(Buffer.from(landingJs), { level: 9 }).length <= 20 * 1024, 'landing.js gzip 상한(20KB) 초과')

// 3. 헤더 · 라우팅 · robots · access.mjs 정책 경계 교차 대조
const headersRaw = read('_headers').replace(/\r\n/g, '\n').trim()
const headersExpected = readFileSync(fileURLToPath(new URL('./headers.txt', import.meta.url)), 'utf8').replace(/\r\n/g, '\n').trim()
assert.equal(headersRaw, headersExpected, '_headers가 기준 headers.txt와 다릅니다.')
assert.match(headersRaw, /^\/\*\n(?:  .+\n)*  Content-Security-Policy: .*frame-ancestors 'none'/m)
assert.match(headersRaw, /^\/\*\n(?:  .+\n)*  Cache-Control: private, no-store$/m, '_headers 기본 Cache-Control은 private, no-store여야 합니다.')
assert.match(headersRaw, /^\/\*\n(?:  .+\n)*  Referrer-Policy: no-referrer$/m, '_headers 기본 Referrer-Policy는 no-referrer여야 합니다.')
assert.match(headersRaw, /^\/guide\/\*\n(?:  .+\n)*  Cache-Control: private, no-store$/m, '_headers /guide/* Cache-Control은 private, no-store여야 합니다.')
assert(!/^\/images\/\*/m.test(headersRaw), '_headers에 보호 이미지(/images/*) 공개 캐시 규칙을 둘 수 없습니다.')

const routes = JSON.parse(read('_routes.json'))
assert.deepEqual(routes, { version: 1, include: ['/*'], exclude: [] }, '_routes.json은 include ["/*"], exclude []로 미들웨어를 전역 등록해야 합니다.')
assert(existsSync(fileURLToPath(new URL('../../../functions/_middleware.js', import.meta.url))), 'functions/_middleware.js가 누락되었습니다.')

const accessSrc = readFileSync(fileURLToPath(new URL('../../server/access.mjs', import.meta.url)), 'utf8')
const publicFilesBlock = accessSrc.match(/const\s+publicFiles\s*=\s*new\s+Set\(\[([\s\S]*?)\]\)/)
assert(publicFilesBlock, 'access.mjs에서 publicFiles 정의를 찾을 수 없습니다.')
const accessPublicPaths = [...publicFilesBlock[1].matchAll(/'([^']+)'/g)].map(m => m[1])
// 설치 정보는 WebKit이 로그인 쿠키 없이 요청합니다. 공개 목록의 추가·누락을 모두 검사합니다.
assert.deepEqual(accessPublicPaths.sort(), [
  '/', '/index.html', '/privacy', '/privacy.html', '/terms', '/terms.html', '/robots.txt',
  '/landing.css', '/landing.js', '/fonts/ui.woff2', '/favicon.ico', '/favicon.svg',
  '/site.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
  '/favicon-16x16.png', '/favicon-32x32.png', '/og-image.png'
].sort(), '승인된 정적 공개 경로와 접근 제어 목록이 일치해야 합니다.')
const PROTECTED_PREFIX_RE = /^\/(?:guide(?:\/|$)|scripts\/|entries\/|chat\/|engines\/|models\/|images\/|styles\/|licenses\/)/
for (const pub of accessPublicPaths) {
  assert(!PROTECTED_PREFIX_RE.test(pub), 'access.mjs publicFiles에 보호 경로가 포함되었습니다: ' + pub)
  const diskRel = pub === '/' ? 'index.html' : (pub === '/privacy' || pub === '/terms' ? pub.slice(1) + '.html' : pub.slice(1))
  assert(files.has(diskRel), `access.mjs publicFiles 경로(${pub} -> ${diskRel})가 실제 산출물에 없습니다.`)
}
const landingImageMatch = accessSrc.match(/const\s+landingImage\s*=\s*\/((?:\\.|[^/\n])+)\//)
assert(landingImageMatch, 'access.mjs에서 landingImage 패턴을 찾을 수 없습니다.')
const landingImageRe = new RegExp(landingImageMatch[1])
const LANDING_MEDIA = ['0', '1', '2', '3', '4', '5', 'silk', 'night', 'tall', 'tall-night']
for (const name of LANDING_MEDIA) {
  assert(landingImageRe.test(`/landing/${name}.webp`), `access.mjs landingImage가 /landing/${name}.webp를 허용하지 않습니다.`)
}
assert(!landingImageRe.test('/landing/other.webp') && !landingImageRe.test('/images/station.webp'), 'access.mjs landingImage 패턴이 너무 넓습니다.')
const accessLandingCsp = accessSrc.match(/const\s+landingPolicy\s*=\s*"([^"]+)"/)?.[1]
const accessGuideCsp = accessSrc.match(/const\s+guidePolicy\s*=\s*"([^"]+)"/)?.[1]
assert(accessLandingCsp && headersRaw.includes('Content-Security-Policy: ' + accessLandingCsp), '_headers 기본 CSP와 access.mjs landingPolicy가 다릅니다.')
assert(accessGuideCsp && headersRaw.includes('Content-Security-Policy: ' + accessGuideCsp), '_headers /guide/* CSP와 access.mjs guidePolicy가 다릅니다.')

const robots = read('robots.txt')
assert.match(robots, /^Allow: \/$/m)
assert.match(robots, /^Disallow: \/api\/$/m)
assert.match(robots, /^Disallow: \/guide\/$/m)

// 4. 서체(@font-face · preload · 용량 예산) 4개 지점 완전 일치 검사
const guideCss = read('styles/guide.css')
assert(guideCss.includes('--px-accent:'), 'guide.css에 --px-accent 토큰이 포함되어야 합니다.')
assert(landingCss.includes('--px-accent:'), 'landing.css에 --px-accent 토큰이 포함되어야 합니다.')
const guideFontFaces = [...guideCss.matchAll(/@font-face\{[^}]*\}/g)].map(m => m[0])
assert.equal(guideFontFaces.length, 1, 'guide.css의 @font-face는 정확히 1개여야 합니다. 실제 ' + guideFontFaces.length)
assert(/font-family:\s*["']?PX Guide["']?/.test(guideFontFaces[0]), 'guide.css @font-face 패밀리는 PX Guide여야 합니다.')
const guideCssFontMatch = guideFontFaces[0].match(/url\(\.\.\/(fonts\/ui\.woff2\?v=([a-f0-9]{12}))\)/)
assert(guideCssFontMatch, 'guide.css @font-face URL 형식이 올바르지 않습니다: ' + guideFontFaces[0])

const guidePreloadMatch = guideHtml.match(/<link[^>]*rel="preload"[^>]*href="(fonts\/ui\.woff2\?v=([a-f0-9]{12}))"[^>]*>/)
assert(guidePreloadMatch, 'guide/index.html에 fonts/ui.woff2 preload가 누락되었습니다.')
assert.equal(guidePreloadMatch[1], guideCssFontMatch[1], 'guide/index.html preload와 guide.css @font-face의 글꼴 URL/해시가 다릅니다.')

const landingFontFaces = [...landingCss.matchAll(/@font-face\{[^}]*\}/g)].map(m => m[0])
assert.equal(landingFontFaces.length, 1, 'landing.css의 @font-face는 정확히 1개여야 합니다. 실제 ' + landingFontFaces.length)
assert(/font-family:\s*["']?PX Guide["']?/.test(landingFontFaces[0]), 'landing.css @font-face 패밀리는 PX Guide여야 합니다.')
const landingCssFontMatch = landingFontFaces[0].match(/url\(\/(fonts\/ui\.woff2\?v=([a-f0-9]{12}))\)/)
assert(landingCssFontMatch, 'landing.css @font-face URL 형식이 올바르지 않습니다(루트 /fonts/ui.woff2?v=...): ' + landingFontFaces[0])
assert.equal(landingCssFontMatch[1], guideCssFontMatch[1], 'landing.css와 guide.css의 서체 해시가 다릅니다.')

const landingPreloadMatch = landingHtml.match(/<link[^>]*rel="preload"[^>]*href="\/(fonts\/ui\.woff2\?v=([a-f0-9]{12}))"[^>]*>/)
assert(landingPreloadMatch, 'index.html에 /fonts/ui.woff2 preload가 누락되었습니다.')
assert.equal(landingPreloadMatch[1], guideCssFontMatch[1], 'index.html preload와 @font-face의 서체 URL/해시가 다릅니다.')

const uiFontSize = lstatSync(join(root, 'fonts/ui.woff2')).size
if (uiFontSize > 300000) console.warn('[check-public] fonts/ui.woff2 경고(300KB 초과):', uiFontSize)
assert(uiFontSize <= 360000, 'fonts/ui.woff2 크기 상한 초과: ' + uiFontSize)

// 5. ADR-0007 성능 예산 및 초기 카탈로그 허용 키 검사
const catalogBuf = readFileSync(join(root, 'scripts/catalog.js'))
const readerBuf = readFileSync(join(root, 'scripts/reader.js'))
const adminCss = read('styles/admin.css')
assert(adminCss.includes('.px-adm-panel') && !guideCss.includes('.px-adm-panel'), '관리자 화면 전용 스타일 분리 누락')
assert(gzipSync(Buffer.from(adminCss), {level: 9}).length <= 5 * 1024, 'styles/admin.css gzip 상한(5KB) 초과')
const cssBuf = readFileSync(join(root, 'styles/guide.css'))
const catalogGz = gzipSync(catalogBuf, { level: 9 }).length
const initJsGz = catalogGz + gzipSync(readerBuf, { level: 9 }).length
const cssGz = gzipSync(cssBuf, { level: 9 }).length
console.log('gzip(bytes)', {catalogGz,initJsGz,cssGz})
for (const [file, cap] of [['scripts/versus.js',20],['styles/optics.css',2],['styles/concepts.css',3]]) {
  const size = gzipSync(readFileSync(join(root,file)), {level:9}).length
  console.log(file, size)
  assert(size <= cap * 1024, file + ' gzip 상한 초과 ' + size)
}
assert(catalogBuf.length <= 550 * 1024, '초기 catalog.js 원본 상한(550KB) 초과: ' + catalogBuf.length)
assert(catalogGz <= 150 * 1024, '초기 catalog.js gzip 상한(150KB) 초과: ' + catalogGz)
assert(initJsGz <= 230 * 1024, '초기 JS 합계 gzip 상한(230KB) 초과: ' + initJsGz)
assert(cssGz <= 40 * 1024, 'styles/guide.css gzip 상한(40KB) 초과: ' + cssGz)
const ALLOWED_CHAPTER_KEYS = new Set(['id', 'name', 'cat', 'sub', 'slug', 'lead', 'signals', 'alias', 'en', 'demo', 'archived', 'topics', 'deep', 'badge', 'depth', 'scope', 'obs', 'flags', 'fact'])
for (const ch of DATA.items) {
  // 분야 첫 화면의 한 줄 판단입니다. 본문이 첫 화면 자료로 새지 않게 꼴과 길이를 묶어 둡니다.
  if (ch.fact) assert(ch.fact.length === 2 && ['free', 'pick', 'decide'].includes(ch.fact[0]) && ch.fact[1].length > 0 && ch.fact[1].length <= 60, '한 줄 판단의 꼴이나 길이 오류: ' + ch.id)
  for (const k of Object.keys(ch)) {
    assert(ALLOWED_CHAPTER_KEYS.has(k), '초기 카탈로그에 비허용 키 유입: ' + ch.id + '.' + k)
  }
}

const expected = new Set([
  'index.html', 'landing.js', 'landing.css', 'guide/index.html', '404.html', 'privacy.html', 'terms.html',
  'robots.txt', '_headers', '_routes.json', 'styles/guide.css', 'styles/admin.css', 'styles/pop.css', 'styles/division.css', 'styles/division-members.css',
  'favicon.ico', 'favicon.svg', 'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png',
  'icon-192.png', 'icon-512.png', 'og-image.png', 'site.webmanifest',
  'scripts/catalog.js', 'scripts/reader.js', 'scripts/refs.js', 'scripts/optics.js', 'scripts/concepts.js', 'scripts/versus.js', 'styles/optics.css', 'styles/concepts.css',
  'scripts/errors.js', 'scripts/mypage.js', 'scripts/profile-modal.js', 'styles/profile-modal.css', 'scripts/pop.js', 'scripts/pop-extra.js', 'scripts/quest.js', 'scripts/quest-scenes.js', 'styles/quest.css', 'scripts/division.js', 'scripts/division-members.js', 'scripts/division-admin.js', 'scripts/division-editor.js', 'scripts/chat-index.js',
  'models/station.glb', 'models/coast.glb', 'models/cat.glb'
])
for (const name of LANDING_MEDIA) expected.add('landing/' + name + '.webp')
for (const qCat of ['basics', 'design', 'mechanics', 'art', 'engine', 'frontend', 'platform', 'backend', 'deploy']) {
  const qp = 'images/quest-' + qCat + '.webp'
  expected.add(qp)
  assert(lstatSync(join(root, qp)).size <= 45 * 1024, '퀘스트 배경 용량 상한(45KB) 초과: ' + qp)
}
assert(gzipSync(readFileSync(join(root, 'scripts/quest.js')), { level: 9 }).length <= 18 * 1024, 'scripts/quest.js gzip 상한(18KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/quest-scenes.js')), { level: 9 }).length <= 12 * 1024, 'scripts/quest-scenes.js gzip 상한(12KB) 초과')
assert(gzipSync(readFileSync(join(root, 'styles/quest.css')), { level: 9 }).length <= 10 * 1024, 'styles/quest.css gzip 상한(10KB) 초과')
assert(!guideHtml.includes('scripts/quest') && !guideHtml.includes('styles/quest'), '퀘스트 청크가 초기 HTML에 혼입되었습니다.')
assert(gzipSync(readFileSync(join(root, 'scripts/mypage.js')), { level: 9 }).length <= 15 * 1024, 'scripts/mypage.js gzip 상한(15KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/profile-modal.js')), { level: 9 }).length <= 10 * 1024, 'scripts/profile-modal.js gzip 상한(10KB) 초과')
assert(gzipSync(readFileSync(join(root, 'styles/profile-modal.css')), { level: 9 }).length <= 5 * 1024, 'styles/profile-modal.css gzip 상한(5KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/pop.js')), { level: 9 }).length <= 6 * 1024, 'scripts/pop.js gzip 상한(6KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/pop-extra.js')), { level: 9 }).length <= 6 * 1024, 'scripts/pop-extra.js gzip 상한(6KB) 초과')
assert(gzipSync(readFileSync(join(root, 'styles/pop.css')), { level: 9 }).length <= 5 * 1024, 'styles/pop.css gzip 상한(5KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/division.js')), { level: 9 }).length <= 38 * 1024, 'scripts/division.js gzip 상한(38KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/division-members.js')), { level: 9 }).length <= 18 * 1024, 'scripts/division-members.js gzip 상한(18KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/division-admin.js')), { level: 9 }).length <= 14 * 1024, 'scripts/division-admin.js gzip 상한(14KB) 초과')
assert(gzipSync(readFileSync(join(root, 'scripts/division-editor.js')), { level: 9 }).length <= 165 * 1024, 'scripts/division-editor.js gzip 상한(165KB) 초과')
assert(gzipSync(readFileSync(join(root, 'styles/division.css')), { level: 9 }).length <= 14 * 1024, 'styles/division.css gzip 상한(14KB) 초과')
assert(gzipSync(readFileSync(join(root, 'styles/division-members.css')), { level: 9 }).length <= 6 * 1024, 'styles/division-members.css gzip 상한(6KB) 초과')

const privacyHtml = read('privacy.html')
const termsHtml = read('terms.html')
assert(privacyHtml.includes('Google API Services User Data Policy'), 'privacy.html 필수 조항 누락')
assert(privacyHtml.includes('<!--public-contact-->') && privacyHtml.includes('/guide/#mypage'), 'privacy.html 문의 마커 또는 가이드 경로 누락')
assert(termsHtml.includes('서비스 이용약관'), 'terms.html 내용 누락')
assert(termsHtml.includes('<!--public-contact-->') && termsHtml.includes('/guide/#mypage'), 'terms.html 문의 마커 또는 가이드 경로 누락')

for (const engine of ['arcade', 'babylon', 'billboard', 'drawing', 'excalibur', 'konva', 'matter', 'pet', 'phaser', 'pixi', 'planck', 'rapier', 'space'])
  expected.add('engines/' + engine + '.js')
expected.add('fonts/ui.woff2')
for (const name of ['Pretendard-OFL', 'Godot-docs-CC-BY-3.0', 'simple-icons-CC0', 'babylon', 'excalibur', 'konva', 'lucide', 'matter-js', 'phaser', 'pixi', 'planck', 'prosemirror', 'rapier', 'three', 'tiptap', 'valibot'])
  expected.add('licenses/' + name + '.txt')

// Tier-1 (7종) · Tier-2 (4종) 에셋 및 용량 예산 검사
const t1Keys = ['t1-beginner', 't1-intermediate', 't1-expert', 't1-theory', 't1-deploy', 't1-2d', 't1-3d']
let t1Total = 0
for (const k of t1Keys) {
  assert.match(ART[k] || '', /^images\/t1-[a-z0-9-]+-[a-f0-9]{8}\.webp$/, 'Tier-1 키/파일명 오류: ' + k)
  const sz = lstatSync(join(root, ART[k])).size
  assert(sz <= 10240, 'Tier-1 개당 용량 초과: ' + k + ' ' + sz)
  t1Total += sz
}
assert(t1Total <= 61440, 'Tier-1 합계 용량 초과: ' + t1Total)
const t2Keys = ['t2-empty-saved', 't2-empty-search', 't2-quiz-complete', 't2-creator-studio']
let t2Total = 0
for (const k of t2Keys) {
  assert.match(ART[k] || '', /^images\/t2-[a-z0-9-]+-[a-f0-9]{8}\.webp$/, 'Tier-2 키/파일명 오류: ' + k)
  const sz = lstatSync(join(root, ART[k])).size
  assert(sz <= 40960, 'Tier-2 개당 용량 초과: ' + k + ' ' + sz)
  t2Total += sz
}
assert(t2Total <= 163840, 'Tier-2 합계 용량 초과: ' + t2Total)

// 브랜드 마스터 아이콘 (Prism Play-X) 다규격 및 guide/index.html 연결 검증
assert.match(ART['brand-mark'] || '', /^images\/brand-mark-[a-f0-9]{8}\.webp$/, '브랜드 마크(라이트) 누락/형식 오류')
assert.match(ART['brand-mark-dark'] || '', /^images\/brand-mark-dark-[a-f0-9]{8}\.webp$/, '브랜드 마크(다크) 누락/형식 오류')
for (const tag of ['href="favicon.ico"', 'href="favicon.svg"', 'href="favicon-16x16.png"', 'href="apple-touch-icon.png"', 'href="site.webmanifest"', 'og-image.png']) {
  assert(guideHtml.includes(tag), 'guide/index.html 브랜드 아이콘 링크 누락: ' + tag)
}
const manifest = JSON.parse(read('site.webmanifest'))
assert.deepEqual(manifest, {
  name: 'Play-X Studio · 게임 제작 가이드북', short_name: 'Play-X Studio',
  description: 'School-X 교사를 위한 게임 제작 가이드북', start_url: './', display: 'standalone',
  background_color: '#ffffff', theme_color: '#f6f8fb',
  icons: [192, 512].map(n => ({src: 'icon-' + n + '.png', sizes: n + 'x' + n, type: 'image/png', purpose: 'any maskable'}))
}, '공개 설치 정보에는 지정된 이름, 시작 주소와 아이콘만 포함합니다.')

// SNS 및 안전 링크 카드 브랜드 아이콘 및 creators.json 검증
for (const b of ['instagram', 'threads', 'youtube', 'github', 'notion', 'google', 'canva']) assert(BRAND_ICONS?.[b], 'BRAND_ICONS 누락: ' + b)
assert(Array.isArray(DATA.creators) && DATA.creators.length === 2, 'creators 2명 필수')
assert.deepEqual(DATA.creators.map(c => c.name), ['박준효', '찰떡쌤'], '공식 크레딧 이름 불일치')
const allowedHosts = new Set(['www.instagram.com', 'www.threads.com', 'www.youtube.com'])
let channelCount = 0
for (const person of DATA.creators) {
  for (const ch of person.channels || []) {
    const u = new URL(ch.url)
    assert.equal(u.protocol, 'https:', '채널 URL은 https여야 합니다: ' + ch.url)
    assert(allowedHosts.has(u.hostname), '허용되지 않은 채널 도메인: ' + u.hostname)
    channelCount++
  }
}
assert.equal(channelCount, 5, '검증된 채널 수는 5개여야 합니다.')
for (const path of [...Object.values(ART), ...Object.values(SOURCES).flatMap(s => s.split(',').map(v => v.trim().split(' ')[0]))]) {
  assert.match(path, /^images\/[a-z0-9-]+\.webp$/)
  expected.add(path)
}

// 전체 용어 요약은 첫 화면 목록에 싣지 않고 terms.js로 따로 보냅니다.
const termsHead = 'DATA.terms=', termsRaw = read('scripts/terms.js')
expected.add('scripts/terms.js')
assert(DATA.terms.length === 0 && termsRaw.startsWith(termsHead) && termsRaw.endsWith(';'), '용어 요약 파일의 형식을 확인합니다.')
const TERMS = JSON.parse(termsRaw.slice(termsHead.length, -1))
assert(DATA.items.length && TERMS.length && DATA.choices.length, '목차가 비었습니다.')
// 용어 설명은 분야마다 한 파일입니다. 용어는 자기 분야의 파일에 있어야 펼칠 때 찾을 수 있습니다.
const lexiconHead = 'Object.assign(window.PX_LEXICON=window.PX_LEXICON||{},'
const LEXICON = Object.fromEntries(DATA.termGroups.map((g, i) => {
  const path = 'scripts/lexicon-' + i + '.js', raw = read(path)
  expected.add(path)
  assert(raw.startsWith(lexiconHead) && raw.endsWith(');'), '용어 설명 파일의 형식을 확인합니다. ' + path)
  return [g.name, JSON.parse(raw.slice(lexiconHead.length, -2))]
}))
for (const t of TERMS) assert(LEXICON[t.group]?.[t.term]?.[0] && LEXICON[t.group][t.term][5]?.startsWith('https://') && t.short && t.star >= 1 && t.star <= 5, '용어 설명 누락 ' + t.term)
const errorsRaw = read('scripts/errors.js')
assert(errorsRaw.startsWith('window.PX_ERRORS=') && errorsRaw.endsWith(';'), '오류 사전 파일의 형식을 확인합니다.')
const ERRORS = JSON.parse(errorsRaw.slice('window.PX_ERRORS='.length, -1))
assert(!Object.hasOwn(DATA,'versus'), '비교 원고 초기 번들 혼입')
const itemIdSet = new Set(DATA.items.map(o => o.id))
assert(Array.isArray(DATA.errorIndex) && DATA.errorIndex.length >= 60, '오류 사전 색인이 부족합니다: ' + (DATA.errorIndex?.length || 0))
for (const e of DATA.errorIndex) {
  assert.match(e.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, '오류 사전 id 형식 오류 ' + e.id)
  const full = ERRORS[e.id]
  assert(full && full.causes?.length >= 2 && full.refs?.length >= 1, '오류 사전 상세 누락 ' + e.id)
  assert(full.refs.every(([, u]) => typeof u === 'string' && u.startsWith('https://')), '오류 사전 출처 오류 ' + e.id)
  assert(!full.link || itemIdSet.has(full.link), '오류 사전 연결 글 누락 ' + e.id + ' -> ' + full.link)
}
for (const { id } of DATA.items) {
  assert.match(id, /^[a-z][a-z0-9]+$/)
  const path = 'entries/' + id + '.js'
  expected.add(path)
  const entry = read(path)
  const entryBytes = lstatSync(join(root, path)).size
  if (entryBytes > 24 * 1024) console.warn('[check-public] 개별 본문 경고(24KB 초과):', id, entryBytes)
  assert(entryBytes <= 48 * 1024, '개별 본문 상한(48KB) 초과: ' + id + ' ' + entryBytes)
  const prefix = 'PX_PAGES.' + id + '='
  assert(entry.startsWith(prefix) && entry.endsWith(';'), '본문 형식 오류 ' + id)
  const body = JSON.parse(entry.slice(prefix.length, -1))
  assert(body.id === id && body.lead && body.refs?.length, '본문 또는 근거 누락 ' + id)
  assert(Array.isArray(body.keyTerms) && Array.isArray(body.leadTerms), '사전 계산 핵심 용어 누락 ' + id)
  for (const t of body.keyTerms) assert(Object.hasOwn(t,'easy') && t.meaning && t.example && t.contrast && t.say && t.ref?.[1]?.startsWith('https://'), '핵심 용어 상세 누락 ' + id + ' ' + t.term)
}

// 챗봇 지식: 색인의 모든 조각이 정해진 파일에 있고 링크가 실제 글이나 용어로 이어져야 합니다.
const PX_CHAT_INDEX = runInNewContext(read('scripts/chat-index.js') + ';PX_CHAT_INDEX', { TextEncoder })
const chunks = new Map()
for (let i = 0; i < 64; i++) {
  const name = String(i).padStart(2, '0'), path = 'chat/' + name + '.json'
  expected.add(path)
  for (const [id, chunk] of Object.entries(JSON.parse(read(path)))) {
    assert.equal(PX_CHAT_INDEX.shardOf(id), name, '챗봇 자료 위치 오류 ' + id)
    assert(chunk.id === id && chunk.title && chunk.body && /^#[a-z]/.test(chunk.link) && (!chunk.url || chunk.url.startsWith('https://')), '챗봇 자료 형식 오류 ' + id)
    chunks.set(id, chunk)
  }
}
for (const name of ['cards.txt', 'vectors.bin', 'basis.bin']) expected.add('chat/' + name)
const cards = read('chat/cards.txt').split('\n')
assert.equal(cards[0], PX_CHAT_INDEX.rev, '뜻 검색 표와 색인의 판이 다릅니다.')
assert.deepEqual(cards.slice(1).map(c => c.split('\t')[0]), Array.from(PX_CHAT_INDEX.meta, m => m[0]), '뜻 검색 표의 순서가 색인과 다릅니다.')
assert.equal(lstatSync(join(root, 'chat/vectors.bin')).size, PX_CHAT_INDEX.meta.length * 256, '뜻 검색 벡터 크기가 다릅니다.')
assert.equal(lstatSync(join(root, 'chat/basis.bin')).size, 262144, '뜻 검색 축 크기가 다릅니다.')
assert.deepEqual([...chunks.keys()].sort(), Array.from(PX_CHAT_INDEX.meta, m => m[0]).sort(), '챗봇 색인과 자료가 다릅니다.')
for (const { id } of DATA.items) assert(chunks.has('a:' + id), '챗봇 자료에 빠진 글 ' + id)
assert.equal([...chunks.keys()].filter(id => id.startsWith('t:')).length, TERMS.length, '챗봇 자료의 용어 수가 다릅니다.')

// 화면 도감: #ui를 열 때만 받는 파일입니다. 용어 176개가 모두 원고와 실물을 갖고, 첫 화면에는 실리지 않아야 합니다.
const uiGz = path => { expected.add(path); return gzipSync(readFileSync(join(root, path)), { level: 9 }).length }
const UI_CATS = ['regions', 'moving', 'input', 'windows', 'status', 'layout', 'look', 'motion']
const uiBox = { matchMedia: () => ({ matches: false }), document: {}, ResizeObserver: class {}, AbortController }
uiBox.window = uiBox
const uiContext = createContext(uiBox)
for (const [name, limit] of [['index', 40], ['atlas', 40], ...UI_CATS.map(c => [c, 34]), ['compare', 10]]) {
  const path = 'scripts/ui-' + name + '.js', size = uiGz(path)
  assert(size <= limit * 1024, '도감 파일 상한(' + limit + 'KB) 초과: ' + path + ' ' + size)
  runInContext(read(path), uiContext, { filename: path })
}
const uiCssSize = uiGz('styles/ui-atlas.css')
assert(uiCssSize <= 30 * 1024, '도감 스타일 상한(30KB) 초과: ' + uiCssSize)
const PX_UI = uiBox.PX_UI, uiIds = new Set(PX_UI.index.terms.map(t => t.id)), termSet = new Set(TERMS.map(t => t.term))
PX_UI.flush()
assert.equal(uiIds.size, 176, '도감 용어 수가 다릅니다.')
for (const t of PX_UI.index.terms) {
  const text = PX_UI.text[t.id]
  assert(text && text.refs.length >= 2 && PX_UI.minis[t.id] && (text.fork || PX_UI.defs[t.id]), '도감 원고나 실물 누락 ' + t.id)
  assert(termSet.has(t.term), '도감에서 백과로 가는 연결 누락 ' + t.id)
  if (text.origin?.img) {
    assert.match(text.origin.img, /^images\/ui-[a-z0-9-]+-[a-f0-9]{8}\.webp$/)
    assert(lstatSync(join(root, text.origin.img)).size <= 40960, '유래 그림 용량 초과 ' + t.id)
    expected.add(text.origin.img)
  }
}
for (const t of TERMS) for (const [id] of t.ui || []) assert(uiIds.has(id), '백과에서 도감으로 가는 연결 오류 ' + t.term)
for (const c of PX_UI.index.chapters) for (const t of c.terms) assert(termSet.has(t), '설명집에 없는 용어 ' + t)
for (const s of PX_UI.index.sets) assert(s.how !== 'one' || PX_UI.defs[s.demo], '비교 실물 누락 ' + s.id)
assert(!guideHtml.includes('ui-atlas') && !/scripts\/ui-|styles\/ui-/.test(raw), '도감 파일이 첫 화면에 실렸습니다.')
assert(lstatSync(join(root, 'models/cat.glb')).size <= 1.5e6, '고양이 모형 용량 초과')
for (const k of ['petIdle', 'petFace', 'petHome', 'petHomeLit', 'petHomeFront']) assert(lstatSync(join(root, ART[k])).size <= 30720, '고양이 준비 그림 용량 초과 ' + k)
assert.deepEqual([...files].sort(), [...expected].sort(), '누락된 파일이나 공개 목록 밖의 파일이 있습니다.')
console.log('공개 빌드 검사 통과', PX_VERSION, '· 원고', DATA.items.length, '· 파일', files.size)
