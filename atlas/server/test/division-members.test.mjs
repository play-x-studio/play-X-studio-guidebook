import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { authDeleteAccount } from '../auth.mjs'
import {
  divisionMembersDirectory,
  divisionMemberProfiles,
  divisionMemberProfileItem,
  divisionMemberRoles,
  divisionMemberRoleItem,
  divisionGuidebookParts,
  divisionGuidebookPartItem,
} from '../division-members.mjs'

const BASE = 'division/members'
const TINY_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='

test('0012 마이그레이션 FK 무결성 및 가이드북 9개 분야 초기 시드 확인', async (t) => {
  const { db, call } = await fixture(t, 'member')
  assert.deepEqual(db.db.prepare('PRAGMA foreign_key_check').all(), [])
  const res = await call(divisionGuidebookParts, 0, `${BASE}/guidebook`)
  assert.equal(res.status, 200)
  assert.equal(res.parts.length, 9)
  assert.equal(res.canEdit, false)
  assert.equal(res.parts[0].tabSlug, 'basics')
  assert.equal(res.parts[8].tabSlug, 'deploy')
  assert.equal(res.counts.roles, null)
})

test('1-A 권한 경계: 게스트는 프로필·가이드북 조회만 허용, 역할·디렉터리·모든 쓰기 403', async (t) => {
  const { call } = await fixture(t, 'member', 'division')
  assert.equal((await call(divisionMemberProfiles, 0, `${BASE}/profiles`)).status, 200)
  assert.equal((await call(divisionGuidebookParts, 0, `${BASE}/guidebook`)).status, 200)
  assert.equal((await call(divisionMemberRoles, 0, `${BASE}/roles`)).status, 403)
  assert.equal((await call(divisionMembersDirectory, 0, `${BASE}/directory`)).status, 403)
  assert.equal((await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', { positionTitle: 'x' })).status, 403)
  assert.equal((await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: 'x' })).status, 403)
  assert.equal((await call(divisionGuidebookParts, 0, `${BASE}/guidebook`, 'POST', { partGroup: 'a', tabName: 'b' })).status, 403)
})

test('2-A & 3-A 프로필 1:1 CRUD · 학교명 자동 연계 · 아바타 양방향 동기화 · SNS 검증 · 409 잠금', async (t) => {
  const { db, users, call } = await fixture(t, 'division', 'member')
  const divId = users[0].user.id
  db.db.prepare("UPDATE users SET school_level='elementary', school_name='한빛초등학교' WHERE id=?").run(divId)

  // 비허용 도메인 및 http 차단
  const badHttp = await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    links: [{ platform: 'youtube', url: 'http://youtube.com/@test' }],
  })
  assert.equal(badHttp.status, 422)
  const badHost = await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    links: [{ platform: 'naver_blog', url: 'https://evil.example.com/abc' }],
  })
  assert.equal(badHost.status, 422)

  // 정상 등록
  const created = await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    positionTitle: '분과장',
    gradeLabel: '5학년',
    careerText: '초등 교직 9년차\n에듀테크 선도교사',
    avatar: TINY_WEBP,
    links: [
      { platform: 'youtube', url: 'https://youtube.com/@doyoon' },
      { platform: 'instagram', url: 'https://instagram.com/doyoon' },
      { platform: 'naver_blog', url: 'https://blog.naver.com/doyoon' },
      { platform: 'indischool', url: 'https://indischool.com/u/doyoon' },
    ],
  })
  assert.equal(created.status, 201)
  assert.equal(created.profile.schoolLevel, 'elementary')
  assert.equal(created.profile.schoolName, '한빛초등학교')
  assert.equal(created.profile.links.length, 4)
  assert.equal(created.profile.version, 1)
  assert.equal(db.db.prepare('SELECT avatar_data FROM users WHERE id=?').get(divId).avatar_data, TINY_WEBP)

  // 낙관적 잠금 충돌(409)
  const conflict = await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    expectedVersion: 99,
    positionTitle: '오래된 버전',
  })
  assert.equal(conflict.status, 409)
  assert.equal(conflict.error.code, 'version_conflict')

  // 정상 수정(version 1 -> 2)
  const updated = await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    expectedVersion: 1,
    positionTitle: '총괄 분과장',
    gradeLabel: '6학년',
    careerText: '수정된 경력',
    links: [{ platform: 'youtube', url: 'https://youtu.be/abc123' }],
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.profile.version, 2)
  assert.equal(updated.profile.links.length, 1)

  // 게스트 열람 가능, 삭제 불가
  const listGuest = await call(divisionMemberProfiles, 1, `${BASE}/profiles`)
  assert.equal(listGuest.status, 200)
  assert.equal(listGuest.profiles.length, 1)
  assert.equal(listGuest.profiles[0].trainableTopics, '')
  assert.equal((await call(divisionMemberProfileItem, 1, `${BASE}/profiles/${divId}`, 'DELETE', undefined, { id: divId })).status, 403)

  // 본인 삭제 성공 + 링크 연쇄 삭제
  assert.equal((await call(divisionMemberProfileItem, 0, `${BASE}/profiles/${divId}`, 'DELETE', undefined, { id: divId })).status, 200)
  assert.equal(db.rows('division_profile_links').length, 0)
})

test('4-A 역할 표 CRUD · 본인/마스터 경계 · 중복 차단 · 순서 이동 · 삭제 시 배정 보존', async (t) => {
  const { users, call } = await fixture(t, 'division', 'division', 'super_admin')
  const d0 = users[0].user.id
  const d1 = users[1].user.id

  // 분과원: 타인 행 생성 403, guidebookPartIds 시도 403
  assert.equal((await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { userId: d1, trainableTopics: 'x' })).status, 403)
  assert.equal((await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: 'x', guidebookPartIds: ['part-design'] })).status, 403)

  // 분과원 본인 행 생성 성공 + 중복 409
  const r0 = await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: 'Phaser 2D 입문' })
  assert.equal(r0.status, 201)
  assert.equal(r0.role.userId, d0)
  assert.equal((await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: '중복' })).status, 409)

  // 타인 분과원 수정/삭제 403
  assert.equal((await call(divisionMemberRoleItem, 1, `${BASE}/roles/${r0.role.id}`, 'PATCH', { expectedVersion: 1, trainableTopics: '침범' }, { id: r0.role.id })).status, 403)
  assert.equal((await call(divisionMemberRoleItem, 1, `${BASE}/roles/${r0.role.id}`, 'DELETE', undefined, { id: r0.role.id })).status, 403)

  // 분과원 본인 수정 시 guidebookPartIds 포함하면 403
  assert.equal((await call(divisionMemberRoleItem, 0, `${BASE}/roles/${r0.role.id}`, 'PATCH', { expectedVersion: 1, guidebookPartIds: ['part-design'] }, { id: r0.role.id })).status, 403)

  // 분과원 본인 가능 연수 수정 성공 + 낙관적 잠금 409
  assert.equal((await call(divisionMemberRoleItem, 0, `${BASE}/roles/${r0.role.id}`, 'PATCH', { expectedVersion: 99, trainableTopics: 'x' }, { id: r0.role.id })).status, 409)
  const r0u = await call(divisionMemberRoleItem, 0, `${BASE}/roles/${r0.role.id}`, 'PATCH', { expectedVersion: 1, trainableTopics: 'Phaser 심화' }, { id: r0.role.id })
  assert.equal(r0u.status, 200)
  assert.equal(r0u.role.version, 2)

  // 마스터: 두 번째 분과원 행 추가 + 가이드북 파트 동시 배정 + 순서 이동
  const r1 = await call(divisionMemberRoles, 2, `${BASE}/roles`, 'POST', { userId: d1, trainableTopics: 'AI 에셋', guidebookPartIds: ['part-art'] })
  assert.equal(r1.status, 201)
  assert.equal(r1.role.guidebookParts[0].id, 'part-art')

  await call(divisionMemberRoleItem, 2, `${BASE}/roles/${r1.role.id}`, 'PATCH', { direction: 'up' }, { id: r1.role.id })
  const listAfterMove = await call(divisionMemberRoles, 2, `${BASE}/roles`)
  assert.deepEqual(listAfterMove.roles.map(r => r.userId), [d1, d0])

  // 역할 행 삭제 시 가이드북 배정은 보존
  assert.equal((await call(divisionMemberRoleItem, 2, `${BASE}/roles/${r1.role.id}`, 'DELETE', undefined, { id: r1.role.id })).status, 200)
  const gbAfter = await call(divisionGuidebookParts, 2, `${BASE}/guidebook`)
  const artPart = gbAfter.parts.find(p => p.id === 'part-art')
  assert.deepEqual(artPart.assignees.map(a => a.userId), [d1])
})

test('5 & 6-A 가이드북 담당 파트 M:N 양방향 동기화 · 위임 admin 수정 차단 · 파트 삭제 CASCADE', async (t) => {
  const { db, users, call } = await fixture(t, 'division', 'division', 'admin', 'super_admin')
  const d0 = users[0].user.id
  const d1 = users[1].user.id
  const master = users[3].user.id
  // admin 위임 권한 부여(그래도 가이드북 담당 파트 편집 불가해야 함!)
  db.db.prepare("INSERT INTO studio_admin_grants(user_id, permission_id, granted_by, granted_at) VALUES(?, 'member:approve', ?, '2026-12-30T00:00:00Z')")
    .run(users[2].user.id, master)

  assert.equal((await call(divisionGuidebookParts, 2, `${BASE}/guidebook`, 'POST', { partGroup: 'X', tabName: 'Y' })).status, 403)
  assert.equal((await call(divisionGuidebookPartItem, 2, `${BASE}/guidebook/part-design`, 'PATCH', { expectedVersion: 1, tabName: '해킹' }, { id: 'part-design' })).status, 403)
  assert.equal((await call(divisionGuidebookPartItem, 0, `${BASE}/guidebook/part-design`, 'DELETE', undefined, { id: 'part-design' })).status, 403)

  // 마스터: 프로필·역할 선등록 후 가이드북 파트에서 복수 담당자 배정 -> 프로필·역할 표에 즉시 반영
  await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', { positionTitle: '연구위원' })
  const role0 = await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: '연수' })

  const patched = await call(divisionGuidebookPartItem, 3, `${BASE}/guidebook/part-design`, 'PATCH', {
    expectedVersion: 1,
    assigneeIds: [d0, d1],
  }, { id: 'part-design' })
  assert.equal(patched.status, 200)
  assert.equal(patched.part.assignees.length, 2)

  const rolesNow = await call(divisionMemberRoles, 0, `${BASE}/roles`)
  assert.deepEqual(rolesNow.roles.find(r => r.userId === d0).guidebookParts.map(p => p.id), ['part-design'])
  const profNow = await call(divisionMemberProfiles, 0, `${BASE}/profiles`)
  assert.deepEqual(profNow.profiles.find(p => p.userId === d0).guidebookParts.map(p => p.id), ['part-design'])

  // 반대 방향: 역할 표에서 guidebookPartIds 변경 -> 가이드북 표에 즉시 반영
  const swapped = await call(divisionMemberRoleItem, 3, `${BASE}/roles/${role0.role.id}`, 'PATCH', {
    expectedVersion: role0.role.version,
    guidebookPartIds: ['part-engine'],
  }, { id: role0.role.id })
  assert.equal(swapped.status, 200)
  const gbCheck = await call(divisionGuidebookParts, 3, `${BASE}/guidebook`)
  assert.deepEqual(gbCheck.parts.find(p => p.id === 'part-design').assignees.map(a => a.userId), [d1])
  assert.deepEqual(gbCheck.parts.find(p => p.id === 'part-engine').assignees.map(a => a.userId), [d0])

  // 커스텀 파트 생성 + 삭제 시 배정 CASCADE 정리
  const custom = await call(divisionGuidebookParts, 3, `${BASE}/guidebook`, 'POST', {
    partGroup: '특별 부록',
    tabName: '수업 사례집',
    assigneeIds: [d0],
  })
  assert.equal(custom.status, 201)
  assert.equal((await call(divisionGuidebookPartItem, 3, `${BASE}/guidebook/${custom.part.id}`, 'DELETE', undefined, { id: custom.part.id })).status, 200)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM guidebook_part_assignees WHERE part_id=?').get(custom.part.id).n, 0)
})

test('7-A 디렉터리 분과원 이상 필터 & 이메일 미노출 · 게스트 배정 차단', async (t) => {
  const { users, call } = await fixture(t, 'member', 'division', 'super_admin')
  const guestId = users[0].user.id
  const dirRes = await call(divisionMembersDirectory, 1, `${BASE}/directory`)
  assert.equal(dirRes.status, 200)
  assert.equal(dirRes.members.some(m => m.id === guestId), false)
  assert.equal(dirRes.members.every(m => !('email' in m)), true)

  // 게스트는 역할·가이드북 배정 대상 불가(422)
  assert.equal((await call(divisionMemberRoles, 2, `${BASE}/roles`, 'POST', { userId: guestId })).status, 422)
  assert.equal((await call(divisionGuidebookPartItem, 2, `${BASE}/guidebook/part-basics`, 'PATCH', {
    expectedVersion: 1,
    assigneeIds: [guestId],
  }, { id: 'part-basics' })).status, 422)
})

test('회원 탈퇴 시 분과 프로필·링크·역할·가이드북 배정 연쇄 정리', async (t) => {
  const { db, users, call } = await fixture(t, 'division', 'super_admin')
  const divId = users[0].user.id
  await call(divisionMemberProfiles, 0, `${BASE}/profiles`, 'PUT', {
    positionTitle: '위원',
    links: [{ platform: 'youtube', url: 'https://youtube.com/@bye' }],
  })
  await call(divisionMemberRoles, 0, `${BASE}/roles`, 'POST', { trainableTopics: '탈퇴 테스트' })
  await call(divisionGuidebookPartItem, 1, `${BASE}/guidebook/part-basics`, 'PATCH', {
    expectedVersion: 1,
    assigneeIds: [divId],
  }, { id: 'part-basics' })

  const del = await call(authDeleteAccount, 0, 'auth/account', 'DELETE', { confirm: true })
  assert.equal(del.status, 200)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM division_profiles WHERE user_id=?').get(divId).n, 0)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM division_profile_links WHERE user_id=?').get(divId).n, 0)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM division_roles WHERE user_id=?').get(divId).n, 0)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM guidebook_part_assignees WHERE user_id=?').get(divId).n, 0)
})
