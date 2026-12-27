import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, NOW } from './helpers.mjs'
import { authDeleteAccount, authMe } from '../auth.mjs'
import { postsCollection, postItem, postReport } from '../posts.mjs'
import { divisionApprovals, divisionWithdraw } from '../division.mjs'
import { adminApprovals, adminReviews, adminMembers, adminReports, adminAudit } from '../admin.mjs'

const application = {
  schoolLevel: 'e',
  rulesVersion: '2026-12',
  purpose: '초등학교 수업에서 함께 사용할 교육용 게임을 제작하고 공유합니다.'
}

test('승인 동시 결정은 한 번만 승격, 알림, 감사 기록을 남긴다', async (t) => {
  const { call, db, users } = await fixture(t, 'pending', 'moderator', 'moderator')
  const submit = () => call(divisionApprovals, 0, 'division/approvals', 'POST', application)
  const { id } = await submit()
  assert.equal((await submit()).status, 409)
  assert.equal((await call(adminApprovals, 0, 'admin/approvals')).status, 403)
  assert.equal((await call(adminApprovals, 1, 'admin/approvals')).items[0].id, id)
  const decide = (i) => call(adminApprovals, i, 'admin/approvals', 'POST', { ids: [id], action: 'approve' })
  assert.deepEqual((await Promise.all([decide(1), decide(2)])).map((r) => r.status).sort(), [200, 409])
  assert.equal(db.rows('users').find((u) => u.id === users[0].user.id).role_id, 'member')
  assert.equal(db.rows('notifications').length, 1)
  assert.equal(db.rows('admin_audit_logs').length, 1)
  assert.equal(
    (await call(divisionWithdraw, 0, 'division/approvals/' + id + '/withdraw', 'POST', {}, { id })).status,
    409
  )
})

test('마지막 최고 관리자 탈퇴·강등·정지 차단, 비활성 관리자와 미등록 역할 회수', async (t) => {
  const { call, db, users } = await fixture(t, 'super_admin', 'moderator', 'pending')
  const id = users[0].user.id
  for (const change of [{ roleId: 'member' }, { status: 'suspended' }]) {
    const r = await call(adminMembers, 0, 'admin/members/' + id, 'PATCH', change, { id })
    assert.equal(r.error.code, 'last_super_admin')
  }
  assert.equal(
    (await call(authDeleteAccount, 0, 'auth/account', 'DELETE', { confirm: true })).error.code,
    'last_super_admin'
  )
  const other = users[2].user.id
  assert.equal(
    (await call(adminMembers, 0, 'admin/members/' + other, 'PATCH', { roleId: 'verified_teacher' }, { id: other }))
      .status,
    409
  )
  assert.equal(
    (await call(adminMembers, 0, 'admin/members/' + other, 'PATCH', { roleId: 'member' }, { id: other })).status,
    200
  )
  assert.equal(db.rows('approval_requests')[0].source, 'admin_direct')
  db.db.exec(
    "UPDATE admin_profiles SET is_active=0 WHERE title='운영자'; INSERT INTO roles(id,name,description,rank) VALUES('unknown','알 수 없음','',150); UPDATE users SET role_id='unknown' WHERE role_id='member'"
  )
  for (const i of [1, 2]) {
    const me = await call(authMe, i, 'auth/me')
    assert.equal(me.user.roleRank, 0)
    assert.deepEqual(me.user.permissions, [])
    assert.equal((await call(adminMembers, i, 'admin/members')).status, 403)
  }
})

test('콘텐츠 최초 심사와 재심사 중 공개본 유지, 재심사 경합은 한 번만 반영', async (t) => {
  const { call, db } = await fixture(t, 'member', 'moderator')
  const { post } = await call(postsCollection, 0, 'posts', 'POST', {
    boardId: 'training',
    title: '자료',
    content: '첫 본문'
  })
  assert.equal(post.status, 'draft')
  const { id } = post
  const decide = (version) => call(adminReviews, 1, 'admin/reviews', 'POST', { postId: id, version, action: 'approve' })
  assert.equal((await decide(1)).status, 200)
  const patch = await call(postItem, 0, 'posts/' + id, 'PATCH', { expectedVersion: 1, content: '새 본문' }, { id })
  assert.equal(patch.post.content, '첫 본문')
  const detail = await call(adminReviews, 1, 'admin/reviews/' + id, 'GET', undefined, { id })
  assert.equal(detail.approved.content, '첫 본문')
  assert.equal(detail.submitted.content, '새 본문')
  assert.deepEqual((await Promise.all([decide(2), decide(2)])).map((r) => r.status).sort(), [200, 409])
  assert.equal(db.rows('posts')[0].content, '새 본문')
  assert.equal(db.rows('posts')[0].version, 2)
  assert.equal(db.rows('notifications').length, 2)
})

test('반려 7일 및 신청 1일 3회, 신고 처리와 감사 조회', async (t) => {
  const { call } = await fixture(t, 'pending', 'moderator')
  const submit = (now = NOW) => call(divisionApprovals, 0, 'division/approvals', 'POST', application, {}, now)
  const { id } = await submit()
  assert.equal(
    (await call(adminApprovals, 1, 'admin/approvals', 'POST', { id, action: 'reject', reviewNote: '보완' })).status,
    200
  )
  assert.equal((await submit()).status, 409)
  assert.equal((await submit()).status, 409)
  assert.equal((await submit()).status, 429)
  assert.equal((await submit(NOW + 7 * 86400000)).status, 201)
  const { post } = await call(postsCollection, 1, 'posts', 'POST', { boardId: 'free', title: '안내', content: '내용' })
  const { report } = await call(
    postReport,
    0,
    'posts/' + post.id + '/report',
    'POST',
    { reasonCode: 'privacy' },
    { id: post.id }
  )
  assert.equal(
    (await call(adminReports, 1, 'admin/reports/' + report.id, 'PATCH', { status: 'resolved' }, { id: report.id }))
      .status,
    200
  )
  assert.equal((await call(adminAudit, 1, 'admin/audit')).items.length, 2)
})

test('50건 일괄 승인, 혼합 목록 원자 취소, 자기 승인 금지, 재전송 중복 방지', async (t) => {
  const { call, db, users } = await fixture(t, 'moderator')
  const ids = Array.from({ length: 50 }, (_, n) => 'id' + n)
  db.db
    .prepare(
      `INSERT INTO users(id,email,nickname,role_id)
    SELECT value,value||'@example.org',value,'pending' FROM json_each(?)`
    )
    .run(JSON.stringify(ids))
  db.db.exec(`INSERT INTO approval_requests(id,user_id,status,created_at)
    SELECT id,id,'submitted',created_at FROM users`)
  const apply = (selected, extra = {}) =>
    call(adminApprovals, 0, 'admin/approvals', 'POST', { action: 'approve', ids: selected }, {}, NOW, extra)
  assert.equal((await apply([...ids, 'too-many'])).status, 400)
  assert.equal((await apply([users[0].user.id])).status, 403)
  assert.equal((await apply([ids[0], 'missing'])).status, 409)
  assert.equal(db.rows('notifications').length, 0)
  const key = { 'Idempotency-Key': 'approve-group' }
  assert.equal((await apply(ids, key)).processed, 50)
  assert.equal((await apply(ids, key)).processed, 50)
  assert.equal(db.rows('admin_audit_logs').length, 50)
  assert.equal(db.rows('notifications').length, 50)
  assert.equal(db.rows('users').filter((u) => u.role_id === 'member').length, 50)
})
