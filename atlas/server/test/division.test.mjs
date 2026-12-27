import test from 'node:test'
import assert from 'node:assert/strict'
import { FakeD1, fixture, NOW } from './helpers.mjs'
import {
  postsCollection,
  postItem,
  postReact,
  postComments,
  postCommentItem,
  postRead,
  postAcceptedAnswer,
  postCommentLike
} from '../posts.mjs'
import {
  divisionHome,
  divisionSearch,
  divisionBookmarks,
  divisionCollections,
  divisionDrafts,
  divisionNotifications,
  divisionNotificationPrefs
} from '../division.mjs'

test('0002 스냅샷에서 일반 회원만 전환하고 글, 댓글, 첨부, 진도, 참조를 유지한다', (t) => {
  const d = new FakeD1(2)
  t.after(() => d.db.close())
  d.db.exec(`
    INSERT INTO users(id,email,nickname,role_id) SELECT id,id||'@test.kr',id,id FROM roles;
    INSERT INTO posts(id,author_id,board_id,title,content,is_pinned)
      VALUES ('a','member','tips','팁','내용',1),('b','verified_teacher','showcase','작품','게임',0);
    INSERT INTO user_state(user_id,saved_json,updated_at) VALUES ('member','["a"]',1);
    INSERT INTO comments(id,post_id,author_id,content) VALUES ('c','a','member','댓글');
    INSERT INTO post_attachments(id,post_id,uploader_id,r2_key,original_name,mime_type,size_bytes,kind,status)
      VALUES ('i','a','member','k','test.png','image/png',20,'image','attached');
  `)
  d.migrate()
  assert.deepEqual(
    d
      .rows('users')
      .map((u) => u.role_id)
      .sort(),
    ['moderator', 'pending', 'super_admin', 'verified_teacher']
  )
  assert.deepEqual(
    d.rows('posts').map((p) => [p.board_id, p.category, p.pin_level, p.is_legacy]),
    [
      ['free', 'tips', 1, 0],
      ['showcase', '', 0, 1]
    ]
  )
  assert.equal(d.rows('comments')[0].content, '댓글')
  assert.equal(d.rows('post_attachments')[0].post_id, 'a')
  assert.equal(d.rows('user_state')[0].saved_json, '["a"]')
  assert.deepEqual(d.db.prepare('PRAGMA foreign_key_check').all(), [])
})

test('미승인 쓰기·좋아요 차단, 스크랩 허용, 운영자와 타인 초안 격리', async (t) => {
  const { call } = await fixture(t, 'pending', 'member', 'moderator')
  const body = { boardId: 'free', title: '테스트', content: '내용' }
  assert.equal((await call(postsCollection, 0, 'posts', 'POST', body)).status, 403)
  const draft = await call(postsCollection, 1, 'posts', 'POST', { ...body, status: 'draft' })
  const { id } = draft.post
  for (const viewer of [0, 2]) {
    assert.equal((await call(postItem, viewer, 'posts/' + id, 'GET', undefined, { id })).status, 404)
    assert.equal((await call(postsCollection, viewer, 'posts?status=draft')).total, 0)
  }
  assert.equal((await call(postsCollection, 1, 'posts?status=draft')).total, 1)
  const p = (await call(postsCollection, 1, 'posts', 'POST', body)).post
  const react = (kind, method = 'PUT') => call(postReact, 0, 'posts/' + p.id + '/react', method, { kind }, { id: p.id })
  assert.equal((await react('like')).status, 403)
  assert.equal((await react('bookmark')).active, true)
  assert.equal((await react('bookmark')).active, true)
  assert.equal((await react('bookmark', 'DELETE')).active, false)
})

test('댓글 1단, 다른 글 딥링크 404, 채택과 삭제 해제, 삭제 자리 유지', async (t) => {
  const { call, db } = await fixture(t, 'member', 'member', 'moderator')
  const create = async () =>
    (
      await call(postsCollection, 0, 'posts', 'POST', {
        boardId: 'free',
        category: 'question',
        title: '질문',
        content: '내용'
      })
    ).post.id
  const id = await create()
  const path = 'posts/' + id
  const comment = (parentId) => call(postComments, 1, path + '/comments', 'POST', { content: '답변', parentId }, { id })
  const root = (await comment()).comment.id
  const reply = (await comment(root)).comment.id
  assert.equal((await comment(reply)).status, 404)
  const around = path + '/comments?around=' + reply
  assert.equal((await call(postComments, 0, around, 'GET', undefined, { id: await create() })).status, 404)
  const like = () =>
    call(postCommentLike, 0, path + '/comments/' + reply + '/like', 'PUT', {}, { id, commentId: reply })
  assert.equal((await like()).likeCount, 1)
  assert.equal((await like()).likeCount, 1)
  const accept = (index) =>
    call(postAcceptedAnswer, index, path + '/accepted-answer', 'PUT', { commentId: root }, { id })
  assert.equal((await accept(1)).status, 403)
  assert.equal((await accept(0)).acceptedCommentId, root)
  assert.equal(
    (await call(postCommentItem, 1, path + '/comments/' + root, 'DELETE', undefined, { id, commentId: root })).status,
    200
  )
  assert.equal(db.rows('posts').find((p) => p.id === id).accepted_comment_id, null)
  const { items } = await call(postComments, 0, around, 'GET', undefined, { id })
  assert.deepEqual(
    items.map((c) => c.id),
    [root, reply]
  )
  assert.equal(items[0].author, null)
})

test('필독 원자 교체, 버전 경합과 방송 월 4회, 본문만 수정 시각 갱신', async (t) => {
  const { db, call } = await fixture(t, 'moderator')
  const create = () =>
    call(postsCollection, 0, 'posts', 'POST', { boardId: 'notice', title: '공지', content: '내용', pinLevel: 2 })
  await create()
  const { id } = (await create()).post
  assert.deepEqual(
    db.rows('posts').map((p) => p.pin_level),
    [0, 2]
  )
  const patch = (expectedVersion, fields) =>
    call(postItem, 0, 'posts/' + id, 'PATCH', { expectedVersion, ...fields }, { id })
  assert.deepEqual(
    (await Promise.all([patch(1, { title: '수정' }), patch(1, { title: '수정' })])).map((r) => r.status).sort(),
    [200, 409]
  )
  assert.equal(db.rows('posts')[1].content_edited_at, null)
  assert.equal((await patch(2, { content: '다른 본문' })).post.contentEditedAt, NOW)
  for (let i = 3; i <= 6; i++) assert.equal((await patch(i, { broadcast: true })).status, 200)
  assert.equal((await patch(7, { broadcast: true })).status, 429)
  assert.equal(db.rows('notice_broadcasts').length, 4)
  assert.equal(db.rows('posts')[1].version, 7)
})

test('홈과 검색은 권한을 필터링하고 공지에서 비공개 원문 주소를 숨긴다', async (t) => {
  const { call } = await fixture(t, 'member', 'moderator')
  const source = (
    await call(postsCollection, 0, 'posts', 'POST', { boardId: 'free', title: '비공개 제목', content: '회원 본문' })
  ).post
  const { post } = await call(postsCollection, 1, 'posts', 'POST', {
    boardId: 'notice',
    sourcePostId: source.id,
    title: '운영 공지',
    content: '공개 요약'
  })
  const guest = await call(divisionHome, null, 'division/home')
  assert.equal(guest.tabs.length, 5)
  assert.deepEqual(
    guest.tabs.filter((b) => b.locked),
    [
      { tab: 'free', boardId: 'free', locked: true },
      { tab: 'ideas', boardId: 'ideas', locked: true }
    ]
  )
  assert.deepEqual(
    guest.recentFeed.map((p) => p.id),
    [post.id]
  )
  assert.equal(
    (await call(postItem, null, 'posts/' + post.id, 'GET', undefined, { id: post.id })).post.sourcePostId,
    null
  )
  assert.equal(
    (await call(postItem, 0, 'posts/' + post.id, 'GET', undefined, { id: post.id })).post.sourcePostId,
    source.id
  )
  for (const [scope, q] of [
    ['title', '비공개'],
    ['text', '본문'],
    ['nickname', '교사0'],
    ['all', '비공개']
  ]) {
    const url = 'division/search?scope=' + scope + '&q=' + q
    assert.equal((await call(divisionSearch, null, url)).total, 0)
    assert.equal((await call(divisionSearch, 0, url)).total, 1)
  }
  assert.equal((await call(divisionSearch, 0, 'division/search?q=x')).status, 400)
})

test('서버 초안 동시 쓰기, 다른 계정 격리, 멱등 재시도와 본문 충돌 및 출처 차단', async (t) => {
  const { call, db } = await fixture(t, 'member', 'member')
  const put = (i, expectedVersion, title, extra) =>
    call(
      divisionDrafts,
      i,
      'division/drafts/free:new',
      'PUT',
      { expectedVersion, body: { title } },
      { key: 'free:new' },
      NOW,
      extra
    )
  const key = { 'Idempotency-Key': 'draft-1' }
  assert.equal((await put(0, 0, '첫 글', key)).draft.version, 1)
  assert.equal((await put(0, 0, '첫 글', key)).draft.version, 1)
  assert.equal((await put(0, 0, '다른 글', key)).error.code, 'idempotency_conflict')
  assert.equal((await put(0, 0, '다른 글')).error.code, 'version_conflict')
  assert.equal((await put(1, 0, '내 글')).status, 200)
  assert.equal((await put(1, 1, '다른 출처', { Origin: 'https://example.org' })).status, 403)
  const changes = await Promise.all([put(0, 1, '고침'), put(0, 1, '다른 고침')])
  assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409])
  assert.equal(db.rows('post_drafts').length, 2)
  assert.equal(
    (await call(divisionDrafts, 0, 'division/drafts/free:new', 'DELETE', { expectedVersion: 1 }, { key: 'free:new' }))
      .status,
    409
  )
})

test('스크랩 묶음은 계정별 20개, 묶음별 500개 상한과 비공개 자리 삭제를 지킨다', async (t) => {
  const { call, db, users } = await fixture(t, 'pending', 'member')
  const path = 'division/collections'
  const make = () => call(divisionCollections, 0, path, 'POST', { name: '수학' })
  const { id } = (await make()).collection
  for (let n = 1; n < 20; n++) assert.equal((await make()).status, 201)
  assert.equal((await make()).status, 409)
  const add = (postId, i = 0) => call(divisionCollections, i, path + '/' + id, 'PATCH', { addPostId: postId }, { id })
  db.db
    .prepare(
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<501)
    INSERT INTO posts(id,author_id,title,content,board_id) SELECT 'p'||x,?,'자료','내용','free' FROM n`
    )
    .run(users[1].user.id)
  db.db.prepare('INSERT INTO collection_items SELECT ?,id,created_at FROM posts WHERE rowid<=499').run(id)
  assert.equal((await add('p500', 1)).status, 404)
  assert.equal((await add('p500')).status, 200)
  assert.equal((await add('p501')).status, 409)
  db.db.exec("UPDATE posts SET status='hidden' WHERE id='p500'")
  const listed = await call(divisionBookmarks, 0, 'division/bookmarks?collectionId=' + id)
  assert.deepEqual(listed.items, [{ postId: 'p500', unavailable: true }])
  assert.equal(
    (await call(postReact, 0, 'posts/p500/react', 'DELETE', { kind: 'bookmark' }, { id: 'p500' })).status,
    200
  )
  assert.equal(db.rows('collection_items').length, 499)
})

test('개인 알림은 24시간 묶음과 읽음 기준 시각을 지키며 공지 방송을 합산한다', async (t) => {
  const { call } = await fixture(t, 'member', 'moderator')
  const create = (i, boardId, extra = {}) =>
    call(postsCollection, i, 'posts', 'POST', { boardId, title: '자료', content: '원문', ...extra })
  const { id } = (await create(0, 'free')).post
  const comment = (now) => call(postComments, 1, 'posts/' + id + '/comments', 'POST', { content: '댓글' }, { id }, now)
  const path = 'division/notifications'
  const list = (now) => call(divisionNotifications, 0, path, 'GET', undefined, {}, now)
  const later = NOW + 86400000
  await comment(NOW)
  await comment(NOW + 1000)
  assert.equal((await list(NOW + 2000)).items[0].groupCount, 2)
  await comment(later)
  const notice = (await create(1, 'notice', { broadcast: true })).post
  assert.equal((await list(later)).unreadCount, 3)
  assert.equal(
    (await call(postRead, 0, 'posts/' + notice.id + '/read', 'PUT', {}, { id: notice.id }, later)).status,
    200
  )
  const partial = await call(divisionNotifications, 0, path, 'PATCH', { cutoff: NOW + 2000 }, {}, later)
  assert.equal(partial.unreadCount, 1)
  assert.equal(
    (
      await call(
        divisionNotificationPrefs,
        0,
        'division/notification-prefs',
        'PUT',
        { kind: 'comment', enabled: false },
        {},
        later
      )
    ).status,
    200
  )
  assert.equal((await list(later)).unreadCount, 0)
})

test('상단 고정 5건 초과와 필독 동시 승격, 읽음 표시와 일반 수정의 방송 분리', async (t) => {
  const { call, db } = await fixture(t, 'moderator', 'pending')
  const create = (pinLevel) =>
    call(postsCollection, 0, 'posts', 'POST', { boardId: 'notice', title: '고정 공지', content: '알림', pinLevel })
  for (let i = 0; i < 5; i++) assert.equal((await create(1)).status, 201)
  assert.equal((await create(1)).error.code, 'pin_limit')
  const a = (await create(0)).post.id
  const b = (await create(0)).post.id
  const pin = (id) => call(postItem, 0, 'posts/' + id, 'PATCH', { expectedVersion: 1, pinLevel: 2 }, { id })
  const results = await Promise.all([pin(a), pin(b)])
  assert.equal(
    results.some((r) => r.status === 200),
    true
  )
  assert.equal(db.rows('posts').filter((p) => p.pin_level === 2).length, 1)
  assert.equal(db.rows('notice_broadcasts').length, 0)
  const list = async () => (await call(postsCollection, 1, 'posts?board=notice')).items
  const [first] = await list()
  assert.equal(first.pinLevel, 2)
  assert.equal(first.isUnread, true)
  await call(postRead, 1, 'posts/' + first.id + '/read', 'PUT', {}, { id: first.id })
  assert.equal((await list())[0].isUnread, false)
})

test('댓글 숨김과 좋아요 상태, 20건 주변에 멀리 있는 부모 포함', async (t) => {
  const { db, call, users } = await fixture(t, 'member', 'moderator')
  const { id } = (
    await call(postsCollection, 0, 'posts', 'POST', {
      boardId: 'free',
      category: 'question',
      title: '질문',
      content: '본문'
    })
  ).post
  const root = (await call(postComments, 0, 'posts/' + id + '/comments', 'POST', { content: '부모' }, { id })).comment
    .id
  db.db
    .prepare(
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<25)
    INSERT INTO comments(id,post_id,author_id,content,created_at) SELECT 'c'||x,?,?,'다른 답변',? FROM n`
    )
    .run(id, users[0].user.id, new Date(NOW + 1000).toISOString())
  const reply = (
    await call(
      postComments,
      0,
      'posts/' + id + '/comments',
      'POST',
      { content: '대댓글', parentId: root },
      { id },
      NOW + 2000
    )
  ).comment.id
  const path = 'posts/' + id + '/comments/' + reply
  await call(postCommentLike, 0, path + '/like', 'PUT', {}, { id, commentId: reply })
  const { items } = await call(postComments, 0, 'posts/' + id + '/comments?around=' + reply, 'GET', undefined, { id })
  assert.equal(items.length, 20)
  assert.equal(items[0].id, root)
  assert.equal(items.at(-1).id, reply)
  assert.equal(items.at(-1).viewer.liked, true)
  assert.equal(
    (await call(postAcceptedAnswer, 0, 'posts/' + id + '/accepted-answer', 'PUT', { commentId: reply }, { id }))
      .acceptedCommentId,
    reply
  )
  assert.equal(
    (await call(postCommentItem, 1, path, 'PATCH', { status: 'hidden' }, { id, commentId: reply })).status,
    200
  )
  assert.equal(db.rows('posts')[0].accepted_comment_id, null)
})

test('슬라이딩 윈도우는 분 경계를 넘어 적용되고 24시간 뒤 요청 키 재사용 가능', async (t) => {
  const { call } = await fixture(t, 'member')
  const save = (version, now) =>
    call(
      divisionDrafts,
      0,
      'division/drafts/key',
      'PUT',
      { expectedVersion: version, body: { title: '수업' }, requestId: 'draft' + (version % 30) },
      { key: 'key' },
      now
    )
  for (let n = 0; n < 30; n++) assert.equal((await save(n, NOW + 59000)).status, 200)
  const limited = await call(
    divisionDrafts,
    0,
    'division/drafts/key',
    'PUT',
    { expectedVersion: 30, body: { title: '다른 수업' } },
    { key: 'key' },
    NOW + 61000
  )
  assert.equal(limited.status, 429)
  assert.equal((await save(30, NOW + 86400000 + 59000)).draft.version, 31)
})
