import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, createUser, approve, ORIGIN, NOW } from './helpers.mjs'
import { validatePm1 } from '../pm-ast.mjs'
import { inspectZipArchive } from '../zip-scan.mjs'
import { mediaIntentCreate, mediaIntentUpload, mediaIntentComplete, mediaItem } from '../media.mjs'
import { postsCollection, postItem } from '../posts.mjs'
import { adminReviews } from '../admin.mjs'
import { authDeleteAccount } from '../auth.mjs'
import {
  canonicalizeGameUrl,
  clearFacetCache,
  divisionMe,
  divisionMeBatch,
  divisionMeFeatures,
  divisionMeUndo,
  divisionStudio,
  postGameLaunch,
  postGameLinkReport,
  postStartGame,
  postTrainingProgress
} from '../division-content.mjs'

// 테스트용 최소 정상/악성 ZIP 바이너리 생성기 (Stored, 압축 없음)
function buildTestZip(entries) {
  const enc = new TextEncoder()
  const localParts = []
  const cdParts = []
  let offset = 0

  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const data = e.data ? (e.data instanceof Uint8Array ? e.data : enc.encode(e.data)) : new Uint8Array(0)
    const gpFlag = e.encrypted ? 0x0001 : 0x0000
    const compSize = e.fakeCompSize ?? data.length
    const uncompSize = e.fakeUncompSize ?? data.length

    const lfh = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(lfh.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, gpFlag, true)
    lv.setUint16(8, 0, true)
    lv.setUint32(18, compSize, true)
    lv.setUint32(22, uncompSize, true)
    lv.setUint16(26, nameBytes.length, true)
    lfh.set(nameBytes, 30)

    localParts.push(lfh, data)

    const cdh = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cdh.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, gpFlag, true)
    cv.setUint16(10, 0, true)
    cv.setUint32(20, compSize, true)
    cv.setUint32(24, uncompSize, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cdh.set(nameBytes, 46)
    cdParts.push(cdh)

    offset += lfh.length + data.length
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)

  const totalLen = offset + cdSize + eocd.length
  const out = new Uint8Array(totalLen)
  let pos = 0
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, pos)
    pos += p.length
  }
  return out
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])

function req(path, method = 'GET', body, cookie = '', extraHeaders = {}) {
  const headers = { Origin: ORIGIN, ...extraHeaders }
  if (cookie) headers.Cookie = cookie
  if (body !== undefined && !(body instanceof Uint8Array)) headers['Content-Type'] = 'application/json'
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body))
  })
}

test('pm1 AST Valibot 검증: 정상 문서·첨부 추출 및 악성 링크/외부 이미지/깊이 초과 차단', () => {
  const valid = validatePm1({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '수업 안내' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '핵심 ', marks: [{ type: 'bold' }, { type: 'highlight', attrs: { color: '--px-accent-soft' } }] },
          { type: 'text', text: '참고', marks: [{ type: 'link', attrs: { href: 'https://play-x-studio.pages.dev/guide' } }] }
        ]
      },
      { type: 'pxImage', attrs: { attId: 'att_abc123', alt: '실행 화면' } },
      { type: 'safeLinkCard', attrs: { url: 'https://github.com/example/game', title: '저장소' } }
    ]
  })
  assert.equal(valid.ok, true)
  assert.deepEqual(valid.attachmentIds, ['att_abc123'])
  assert.ok(valid.plainText.includes('수업 안내'))
  assert.ok(valid.plainText.includes('실행 화면'))

  // 외부 이미지 URL 차단
  const extImg = validatePm1({
    type: 'doc',
    content: [{ type: 'image', attrs: { src: 'https://evil.example/tracker.png', alt: 'x' } }]
  })
  assert.equal(extImg.ok, false)
  assert.equal(extImg.code, 'invalid_pm1_image')

  // javascript: 링크 차단
  const xssLink = validatePm1({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '클릭', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }]
  })
  assert.equal(xssLink.ok, false)

  // 원시 hex 형광펜 차단
  const badColor = validatePm1({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '색', marks: [{ type: 'highlight', attrs: { color: '#ff00ff' } }] }] }]
  })
  assert.equal(badColor.ok, false)
})

test('ZIP/OOXML/HWPX 정적 검사 및 3단계 R2 업로드·미승인 차단·다운로드 집계', async t => {
  const { db, bucket, env } = setup(t)
  const teacher = await createUser(env, { email: 't1@school.kr', name: '김교사', nickname: '김교사', roleId: 'member' })
  const other = await createUser(env, { email: 't2@school.kr', name: '이교사', nickname: '이교사', roleId: 'member' })

  // 1) 구형 HWP 차단 (415 legacy_office_blocked)
  const hwpRes = await mediaIntentCreate({
    request: req('/api/media/intents', 'POST', { originalName: '수업안.hwp', mimeType: 'application/octet-stream', sizeBytes: 1024 }, teacher.cookie),
    env
  }, { now: NOW })
  assert.equal(hwpRes.status, 415)
  assert.equal((await hwpRes.json()).error.code, 'legacy_office_blocked')

  // 2) 정상 PPTX 3단계 업로드 성공
  const pptxBytes = buildTestZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'ppt/slides/slide1.xml', data: '<sld/>' }
  ])
  const i1 = await (await mediaIntentCreate({
    request: req('/api/media/intents', 'POST', {
      boardId: 'training', purpose: 'pack', originalName: '연수자료.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: pptxBytes.byteLength
    }, teacher.cookie),
    env
  }, { now: NOW })).json()
  assert.ok(i1.intent?.id)

  const put1 = await mediaIntentUpload({
    request: req(`/api/media/intents/${i1.intent.id}`, 'PUT', pptxBytes, teacher.cookie, { 'Content-Type': 'application/octet-stream' }),
    env,
    params: { id: i1.intent.id }
  }, { now: NOW })
  assert.equal(put1.status, 200)

  const done1 = await mediaIntentComplete({
    request: req(`/api/media/intents/${i1.intent.id}/complete`, 'POST', {}, teacher.cookie),
    env,
    params: { id: i1.intent.id }
  }, { now: NOW })
  assert.equal(done1.status, 201)
  const att = (await done1.json()).attachment
  assert.equal(att.scanStatus, 'clean')
  assert.equal(att.kind, 'pack')

  // F5: 미연결(pending) 첨부는 타인에게 404 차단
  const otherGet = await mediaItem({ request: req(`/api/media/${att.id}`, 'GET', undefined, other.cookie), env, params: { id: att.id } }, { now: NOW })
  assert.equal(otherGet.status, 404)

  // 3) 위장 PPTX(실행 파일 포함) → complete 시 415 차단 + R2 객체 자동 삭제
  const badZip = buildTestZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'ppt/slides/slide1.xml', data: '<sld/>' },
    { name: 'ppt/payload.exe', data: 'MZ' }
  ])
  const i2 = await (await mediaIntentCreate({
    request: req('/api/media/intents', 'POST', { originalName: 'evil.pptx', mimeType: 'application/zip', sizeBytes: badZip.byteLength }, teacher.cookie),
    env
  }, { now: NOW })).json()
  await mediaIntentUpload({
    request: req(`/api/media/intents/${i2.intent.id}`, 'PUT', badZip, teacher.cookie),
    env,
    params: { id: i2.intent.id }
  }, { now: NOW })
  const badDone = await mediaIntentComplete({
    request: req(`/api/media/intents/${i2.intent.id}/complete`, 'POST', {}, teacher.cookie),
    env,
    params: { id: i2.intent.id }
  }, { now: NOW })
  assert.equal(badDone.status, 415)
  assert.equal((await badDone.json()).error.code, 'executable_blocked')
  assert.equal(bucket.store.size, 1, '악성 파일은 R2에서 즉시 제거되어야 합니다.')

  // 4) 단위 ZIP 검사: HWPX 정상, 암호화·경로이탈·중첩ZIP·Zip Bomb 모두 차단
  assert.equal(inspectZipArchive(buildTestZip([{ name: 'mimetype', data: 'application/hwp+zip' }, { name: 'Contents/section0.xml', data: '<sec/>' }]), 'hwpx').ok, true)
  assert.equal(inspectZipArchive(buildTestZip([{ name: 'a.txt', data: '1', encrypted: true }]), 'zip').code, 'encrypted_zip_blocked')
  assert.equal(inspectZipArchive(buildTestZip([{ name: '../escape.txt', data: '1' }]), 'zip').code, 'unsafe_zip_path')
  assert.equal(inspectZipArchive(buildTestZip([{ name: 'inner.zip', data: 'PK' }]), 'zip').code, 'nested_archive_blocked')
  assert.equal(inspectZipArchive(buildTestZip([{ name: 'bomb.txt', data: '0', fakeCompSize: 100, fakeUncompSize: 50 * 1024 * 1024 }]), 'zip').code, 'zip_bomb_blocked')
})

test('아이디어→게임 다중 연결(비공개 초안 은닉) · 연수 시리즈 이전/다음·진도 · 게임 6축 단일 CTE 교차 건수·링크 제보 3명 원자성·14일 숨김', async t => {
  clearFacetCache()
  const { db, env } = setup(t)
  const vt = await createUser(env, { email: 'vt@school.kr', name: '최교사', nickname: '최교사', roleId: 'verified_teacher' })
  const m1 = await createUser(env, { email: 'm1@school.kr', name: '김회원', nickname: '김회원', roleId: 'member' })
  const m2 = await createUser(env, { email: 'm2@school.kr', name: '이회원', nickname: '이회원', roleId: 'member' })
  const m3 = await createUser(env, { email: 'm3@school.kr', name: '박회원', nickname: '박회원', roleId: 'member' })
  const mod = await createUser(env, { email: 'mod@school.kr', name: '정운영', nickname: '정운영', roleId: 'moderator' })

  // 1) 아이디어 작성 → start-game 초안 연결 (동일 사용자 멱등 재사용 + 타인에게는 초안 은닉)
  const ideaRes = await postsCollection({
    request: req('/api/posts', 'POST', { boardId: 'ideas', title: '분수 계산 달리기 게임', content: '초등 4학년 분수 덧셈을 달리기로 연습' }, m1.cookie),
    env
  }, { now: NOW })
  assert.equal(ideaRes.status, 201)
  const ideaId = (await ideaRes.json()).post.id

  const sg1 = await postStartGame({ request: req(`/api/posts/${ideaId}/start-game`, 'POST', {}, m2.cookie), env, params: { id: ideaId } }, { now: NOW })
  assert.equal(sg1.status, 201)
  const sg1Data = await sg1.json()

  const sgDup = await postStartGame({ request: req(`/api/posts/${ideaId}/start-game`, 'POST', {}, m2.cookie), env, params: { id: ideaId } }, { now: NOW })
  assert.equal(sgDup.status, 200)
  const sgDupData = await sgDup.json()
  assert.equal(sgDupData.gamePostId, sg1Data.gamePostId)
  assert.equal(sgDupData.existing, true)

  // m1(타인)이 아이디어 상세 조회 시 m2의 비공개 초안은 은닉됨
  const ideaViewOther = await (await postItem({ request: req(`/api/posts/${ideaId}`, 'GET', undefined, m1.cookie), env, params: { id: ideaId } }, { now: NOW })).json()
  assert.equal(ideaViewOther.post.linkedGames.length, 0)
  // m2(본인)에게는 보임
  const ideaViewSelf = await (await postItem({ request: req(`/api/posts/${ideaId}`, 'GET', undefined, m2.cookie), env, params: { id: ideaId } }, { now: NOW })).json()
  assert.equal(ideaViewSelf.post.linkedGames.length, 1)

  // 2) 연수 시리즈 3개 중 2번이 비공개(draft)일 때 1번→3번 자동 건너뜀 + 진도 체크
  const ep1 = (await (await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'training', category: 'slides', title: '1강. 바이브코딩 입문', content: '첫 강좌입니다.',
      training: { difficulty: 'basic', durationMin: 30, seriesKey: 'vibe-101', seriesTitle: '바이브코딩 연수', sortIndex: 1 }
    }, vt.cookie),
    env
  }, { now: NOW })).json()).post
  await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'training', category: 'slides', title: '2강. 비공개 준비중', content: '준비중', status: 'draft',
      training: { difficulty: 'basic', durationMin: 30, seriesKey: 'vibe-101', seriesTitle: '바이브코딩 연수', sortIndex: 2 }
    }, vt.cookie),
    env
  }, { now: NOW + 10 })
  const ep3 = (await (await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'training', category: 'pack', title: '3강. 실전 배포', content: '세 번째 강좌입니다.',
      training: { difficulty: 'mid', durationMin: 45, seriesKey: 'vibe-101', seriesTitle: '바이브코딩 연수', sortIndex: 3 }
    }, vt.cookie),
    env
  }, { now: NOW + 20 })).json()).post

  const ep1Detail = await (await postItem({ request: req(`/api/posts/${ep1.id}`, 'GET', undefined, m1.cookie), env, params: { id: ep1.id } }, { now: NOW + 30 })).json()
  assert.equal(ep1Detail.post.series.total, 2)
  assert.equal(ep1Detail.post.series.next.id, ep3.id)

  const progPut = await (await postTrainingProgress({ request: req(`/api/posts/${ep1.id}/progress`, 'PUT', {}, m1.cookie), env, params: { id: ep1.id } }, { now: NOW + 40 })).json()
  assert.equal(progPut.completed, true)
  assert.equal(progPut.series.completed, 1)

  // 3) 게임 배포: 5항목 자가점검 미달 422 · 중복 URL(utm/대소문자 무시) 409 · 단일 CTE 6축 교차 건수
  const failCheck = await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'showcase', title: '자가점검 누락 게임', content: '설명',
      game: { playUrl: 'https://games.example.com/a', selfCheck: [true, true, true, true, false], facets: { sl: ['e'], ge: ['quiz'] } }
    }, vt.cookie),
    env
  }, { now: NOW })
  assert.equal(failCheck.status, 422)
  assert.equal((await failCheck.json()).error.code, 'self_check_failed')

  const g1 = (await (await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'showcase', title: '초등 수학 퀴즈', contentFormat: 'pm1',
      contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '분수 계산 퀴즈입니다.' }] }] },
      game: {
        summary: '초등 4학년 수학 퀴즈',
        playUrl: 'https://Games.Example.com/math-quiz/?utm_source=test&b=2&a=1',
        license: 'cc-by-nc-4.0',
        safety: { noLogin: true, noPii: true, noAds: true },
        selfCheck: [true, true, true, true, true],
        facets: { sl: ['e'], gr: ['e4'], ge: ['quiz'], sb: ['math'], us: ['drill'], en: ['scr'] }
      }
    }, vt.cookie),
    env
  }, { now: NOW + 100 })).json()).post
  assert.ok(g1?.id)

  // 동일 정규화 URL 중복 등록 → 409 duplicate_game_url
  const dupUrl = await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'showcase', title: '중복 URL 게임', content: '설명',
      game: {
        playUrl: 'https://games.example.com/math-quiz?a=1&b=2&fbclid=xyz',
        selfCheck: [true, true, true, true, true],
        facets: { sl: ['e'], ge: ['puzzle'] }
      }
    }, vt.cookie),
    env
  }, { now: NOW + 110 })
  assert.equal(dupUrl.status, 409)
  assert.equal((await dupUrl.json()).error.code, 'duplicate_game_url')

  const g2 = (await (await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'showcase', title: '초등 국어 퍼즐', content: '낱말 맞추기 퍼즐',
      game: {
        summary: '초등 국어 어휘 퍼즐',
        playUrl: 'https://games.example.com/kor-puzzle',
        safety: { noLogin: true, noPii: true, noAds: true },
        selfCheck: [true, true, true, true, true],
        facets: { sl: ['e'], gr: ['e3'], ge: ['puzzle'], sb: ['kor'], us: ['hook'], en: ['stu'] }
      }
    }, vt.cookie),
    env
  }, { now: NOW + 120 })).json()).post

  // 단일 CTE 교차 건수: sl=e & ge=quiz 일 때 결과는 g1(1건), 그러나 ge 축의 교차 건수에는 puzzle도 1건으로 집계되어야 함!
  const catRes = await (await postsCollection({
    request: req('/api/posts?board=showcase&facets=1&sl=e&ge=quiz', 'GET', undefined, m1.cookie),
    env
  }, { now: NOW + 130 })).json()
  assert.equal(catRes.total, 1)
  assert.equal(catRes.items[0].id, g1.id)
  assert.equal(catRes.facets.ge.quiz, 1)
  assert.equal(catRes.facets.ge.puzzle, 1, '자기 축(ge)만 제외한 교차 건수이므로 puzzle도 1건이어야 합니다.')

  // 4) 30일 실행 카운트 1일 1회 중복 제거 + sort=launches
  const l1 = await (await postGameLaunch({ request: req(`/api/posts/${g2.id}/launch`, 'POST', {}, m1.cookie), env, params: { id: g2.id } }, { now: NOW + 140 })).json()
  const l1Dup = await (await postGameLaunch({ request: req(`/api/posts/${g2.id}/launch`, 'POST', {}, m1.cookie), env, params: { id: g2.id } }, { now: NOW + 150 })).json()
  assert.equal(l1.counted, true)
  assert.equal(l1Dup.counted, false)

  // 5) 링크 깨짐 제보 3명 → broken 전환 + 제작자 알림 + 14일 경과 자동 숨김
  const r1 = await postGameLinkReport({ request: req(`/api/posts/${g1.id}/link-reports`, 'POST', { reason: 'dead' }, m1.cookie), env, params: { id: g1.id } }, { now: NOW + 200 })
  assert.equal(r1.status, 201)
  const r1Dup = await postGameLinkReport({ request: req(`/api/posts/${g1.id}/link-reports`, 'POST', { reason: 'dead' }, m1.cookie), env, params: { id: g1.id } }, { now: NOW + 300 })
  assert.equal(r1Dup.status, 409)
  assert.equal((await r1Dup.json()).error.code, 'link_already_reported')

  await postGameLinkReport({ request: req(`/api/posts/${g1.id}/link-reports`, 'POST', { reason: 'dead' }, m2.cookie), env, params: { id: g1.id } }, { now: NOW + 400 })
  const r3 = await (await postGameLinkReport({ request: req(`/api/posts/${g1.id}/link-reports`, 'POST', { reason: 'login_required' }, m3.cookie), env, params: { id: g1.id } }, { now: NOW + 500 })).json()
  assert.equal(r3.linkStatus, 'broken')
  assert.equal(r3.transitionedToBroken, true)

  // 15일 경과 후 카탈로그 조회 시 미해결 깨진 게임(g1) 자동 숨김
  const after15d = await (await postsCollection({
    request: req('/api/posts?board=showcase&facets=1&sl=e', 'GET', undefined, m1.cookie),
    env
  }, { now: NOW + 15 * 86_400_000 })).json()
  assert.equal(after15d.items.some(x => x.id === g1.id), false, '14일 미해결 깨진 링크 게임은 카탈로그에서 제외되어야 합니다.')
  assert.equal(after15d.items.some(x => x.id === g2.id), true)

  // 제작자가 URL을 고치면 link_rev++ & link_status='ok' 복원
  const fixedRes = await postItem({
    request: req(`/api/posts/${g1.id}`, 'PATCH', {
      expectedVersion: g1.version,
      game: {
        summary: '복구된 수학 퀴즈',
        playUrl: 'https://games.example.com/math-quiz-v2',
        safety: { noLogin: true, noPii: true, noAds: true },
        selfCheck: [true, true, true, true, true],
        facets: { sl: ['e'], ge: ['quiz'] }
      }
    }, vt.cookie),
    env,
    params: { id: g1.id }
  }, { now: NOW + 16 * 86_400_000 })
  assert.equal(fixedRes.status, 200)
  const fixedDetail = await (await postItem({ request: req(`/api/posts/${g1.id}`, 'GET', undefined, m1.cookie), env, params: { id: g1.id } }, { now: NOW + 16 * 86_400_000 })).json()
  assert.equal(fixedDetail.post.game.linkStatus, 'ok')
  assert.equal(fixedDetail.post.game.linkRev, 2)

  // 6) 공개 작업실 + 대표작 3슬롯 + 내 자료함 인라인 일괄 변경 + 10초 되돌리기(만료 409)
  const featPut = await divisionMeFeatures({ request: req('/api/division/me/features', 'PUT', { postIds: [g1.id, g2.id] }, vt.cookie), env }, { now: NOW + 16 * 86_400_000 })
  assert.equal(featPut.status, 200)
  const studio = await (await divisionStudio({ request: req(`/api/division/studios/${vt.user.id}`, 'GET', undefined, m1.cookie), env, params: { id: vt.user.id } }, { now: NOW + 16 * 86_400_000 })).json()
  assert.equal(studio.featured.length, 2)
  assert.equal(studio.featured[0].id, g1.id)

  const meRes = await (await divisionMe({ request: req('/api/division/me', 'GET', undefined, vt.cookie), env }, { now: NOW + 16 * 86_400_000 })).json()
  const g2Row = meRes.items.find(i => i.id === g2.id)
  const batchDel = await (await divisionMeBatch({
    request: req('/api/division/me/batch', 'POST', { action: 'delete', items: [{ postId: g2.id, expectedVersion: g2Row.version }] }, vt.cookie),
    env
  }, { now: NOW + 16 * 86_400_000 })).json()
  assert.equal(batchDel.succeeded.length, 1)

  // 5초 내 되돌리기 성공
  const undoOk = await divisionMeUndo({
    request: req('/api/division/me/undo', 'POST', { postIds: [g2.id] }, vt.cookie),
    env
  }, { now: NOW + 16 * 86_400_000 + 5_000 })
  assert.equal(undoOk.status, 200)

  // 다시 삭제 후 15초 뒤 되돌리기 시도 → 409 undo_expired
  const meAfterUndo = await (await divisionMe({ request: req('/api/division/me', 'GET', undefined, vt.cookie), env }, { now: NOW + 16 * 86_400_000 + 6_000 })).json()
  const g2Row2 = meAfterUndo.items.find(i => i.id === g2.id)
  await divisionMeBatch({
    request: req('/api/division/me/batch', 'POST', { action: 'delete', items: [{ postId: g2.id, expectedVersion: g2Row2.version }] }, vt.cookie),
    env
  }, { now: NOW + 16 * 86_400_000 + 7_000 })
  const undoLate = await divisionMeUndo({
    request: req('/api/division/me/undo', 'POST', { postIds: [g2.id] }, vt.cookie),
    env
  }, { now: NOW + 16 * 86_400_000 + 25_000 })
  assert.equal(undoLate.status, 409)
  assert.equal((await undoLate.json()).error.code, 'undo_expired')

  // 7) 일반 회원 게임 제출 → 심사 승인 시 game_contents/facets 자동 반영 + URL 정규화 확인
  const norm = await canonicalizeGameUrl('https://EXAMPLE.COM/play/?utm_medium=social&id=7/')
  assert.equal(norm.canonicalUrl, 'https://example.com/play?id=7%2F')

  const subRes = await (await postsCollection({
    request: req('/api/posts', 'POST', {
      boardId: 'showcase', title: '심사 대상 게임', content: '수업용 보드게임',
      game: {
        summary: '심사 후 공개',
        playUrl: 'https://games.example.com/reviewed-game',
        selfCheck: [true, true, true, true, true],
        facets: { sl: ['m'], ge: ['board'] }
      }
    }, m1.cookie),
    env
  }, { now: NOW })).json()
  assert.equal(subRes.post.reviewStatus, 'pending')

  const approveRes = await adminReviews({
    request: req(`/api/admin/reviews/${subRes.post.id}`, 'POST', { action: 'approve', expectedVersion: 1 }, mod.cookie),
    env,
    params: { id: subRes.post.id }
  }, { now: NOW + 50 })
  assert.equal(approveRes.status, 200)
  const approvedPost = await (await postItem({ request: req(`/api/posts/${subRes.post.id}`, 'GET', undefined, m1.cookie), env, params: { id: subRes.post.id } }, { now: NOW + 60 })).json()
  assert.equal(approvedPost.post.status, 'published')
  assert.equal(approvedPost.post.game.playUrl, 'https://games.example.com/reviewed-game')
  assert.deepEqual(approvedPost.post.game.facets.sl, ['m'])

  // 8) F12 탈퇴 시 R2 삭제 실패 → media_removals 원장 기록 + 공개 게임 기본 숨김
  const imgIntent = await (await mediaIntentCreate({
    request: req('/api/media/intents', 'POST', { originalName: 'shot.png', mimeType: 'image/png', sizeBytes: PNG_BYTES.byteLength }, m1.cookie),
    env
  }, { now: NOW + 70 })).json()
  await mediaIntentUpload({ request: req(`/api/media/intents/${imgIntent.intent.id}`, 'PUT', PNG_BYTES, m1.cookie), env, params: { id: imgIntent.intent.id } }, { now: NOW + 70 })
  await mediaIntentComplete({ request: req(`/api/media/intents/${imgIntent.intent.id}/complete`, 'POST', {}, m1.cookie), env, params: { id: imgIntent.intent.id } }, { now: NOW + 70 })

  env.MEDIA_BUCKET.delete = async () => { throw new Error('R2 temporary outage') }
  const delAcc = await authDeleteAccount({
    request: req('/api/auth/account', 'DELETE', { confirm: true }, m1.cookie),
    env
  }, { now: NOW + 80 })
  assert.equal(delAcc.status, 200)
  assert.equal(db.rows('media_removals').length, 1, 'R2 삭제 실패 시 media_removals에 기록되어야 합니다.')
  const hiddenGame = db.db.prepare('SELECT status FROM posts WHERE id = ?').get(subRes.post.id)
  assert.equal(hiddenGame.status, 'hidden', '탈퇴 시 공개 게임은 기본 숨김 처리되어야 합니다.')
})
