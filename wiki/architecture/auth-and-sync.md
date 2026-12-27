---
id: arch-auth-and-sync
category: architecture
status: active
updated: 2026-12-27
code_refs:
  - atlas/server/access.mjs
  - atlas/server/membership.mjs
  - atlas/server/auth.mjs
  - atlas/server/posts.mjs
  - atlas/server/media.mjs
  - atlas/server/turnstile.mjs
  - atlas/server/test/auth.test.mjs
  - atlas/server/test/posts.test.mjs
  - atlas/site/ui/v2/account.js
  - atlas/site/ui/v2/mypage.js
  - atlas/site/ui/v2/community.js
  - atlas/site/ui/privacy.html
  - atlas/site/ui/terms.html
  - migrations/app/0001_community_core.sql
  - migrations/app/0002_auth_unified_and_attachments.sql
  - migrations/app/0003_membership.sql
---

# 통합 인증 · RBAC · 커뮤니티 · R2 첨부 계약

이 문서는 [ADR-0012](../decisions/ADR-0012-google-oauth.md)를 확장한 통합 인증·동기화·커뮤니티 백엔드 및 지연 로드 프런트엔드 규격을 정리합니다.

## 1. 단일 회원·커뮤니티 정본 D1 (`APP_DB`)
- 운영 `play-x-community`와 프리뷰 `play-x-community-preview`를 `APP_DB`로 바인딩하여 챗봇 전용 `CHAT_DB`(`play-x-chat`)와 분리합니다.
- 스키마는 `migrations/app/0001_community_core.sql`(역할 4단계·권한 20종·회원·세션·관리자·감사 로그·게시판·게시글·댓글·반응·신고)과 `migrations/app/0002_auth_unified_and_attachments.sql`(프로필/아바타·`user_state`·R2 `post_attachments`)로 관리합니다.
- `0003_membership.sql`은 신청·심사·동의·수준 선택 시각과 두 운영자 등록부를 추가합니다. [가입과 접근 조건](membership.md)은 신규 가입과 기존 회원 전환 모두에 적용합니다.
- `0004_studio_grades.sql`은 운영자 예약, 게스트·분과원·관리자 권한 정의와 관리자별 기능 및 등급 변경 트리거를 추가합니다.
- 본인 확인과 가입 신청을 분리합니다. 새 Google 계정으로 로그인한 것만으로는 회원을 만들지 않습니다. 과거 세션과 학습 수준만으로는 회원 자원을 열 수 없습니다.

## 2. 서버 엔드포인트 (`functions/api/*`)
| 경로 | 메서드 | 역할 | 보안 검증 |
|---|---|---|---|
| `/api/auth/google`, `/api/auth/callback` | GET | Google 계정 확인 | PKCE, 1회용 상태와 nonce, 서명 및 발급자·대상·만료, 확인된 이메일과 식별자 |
| `/api/auth/register`, `/api/auth/login` | POST | 이메일 가입과 로그인 종료 | 410, 세션 미발급 |
| `/api/auth/me` | GET | 본인 상태 | 공개 화면은 `?summary=1`을 사용합니다. 회원의 학습 기록과 프로필은 가이드에서만 요청합니다. |
| `/api/membership/apply`, `cancel`, `continue` | POST | 본인 신청·취소·승인 후 진입 | 현재 동의 문서 버전, 상태, 제한 세션 |
| `/api/onboarding/level` | POST | 전문가 선택과 세션 교체 | 승인 회원의 첫 선택 시각 보존 |
| `/api/admin/members`, `/:id`, `/:id/decision` | GET, POST | 목록·상세·심사·정지·해제 | 마스터 또는 위임 기능 확인, 상태 버전, 결정 ID, 감사 기록 |
| `/api/admin/members/:id/grade` | POST | 승인 회원 등급 및 관리자 기능 지정 | 두 마스터만 가능. 기존 사용자 세션은 종료하고 최초 설정은 보존 |
| `/api/auth/profile`, `/api/auth/sync` | PATCH, PUT | 프로필과 학습 동기화 | 수준 변경 불가, 직함과 역할 분리 |
| `/api/auth/logout`, `/api/auth/account` | POST, DELETE | 로그아웃 및 회원 탈퇴 | 세션 폐기, 회원·학습 정보 삭제, 활동이 있으면 탈퇴 처리, 분과 자료실의 게시 첨부 보존, 일반 파일 삭제 재시도 |
| `/api/posts/boards`, `/api/posts`, `/api/posts/:id` | `GET`/`POST`/`PATCH`/`DELETE` | 게시판 목록·글쓰기·수정·삭제 | 게시판 최소 등급(`write_min_rank`)·RBAC 검사, Turnstile(`post_create`), 운영자 조치 시 `admin_audit_logs` 기록 |
| `/api/posts/:id/comments`, `/api/posts/:id/comments/:commentId` | `GET`/`POST`/`PATCH`/`DELETE` | 댓글·대댓글 CRUD | 잠긴 글 차단, Turnstile(`comment_create`), 삭제 시 스레드 보존 마스킹 |
| `/api/posts/:id/react`, `/api/posts/:id/report` | `POST` | 좋아요·북마크 토글 및 신고 | 회원당 종류별 1회 토글, 중복 미처리 신고 409 차단 |
| `/api/media/upload`, `/api/media/:id` | `POST`/`GET`/`DELETE` | Cloudflare R2(`MEDIA_BUCKET`) 첨부 | 매직바이트 검증, SVG/HTML 차단, `Content-Security-Policy: default-src 'none'; sandbox`, 문서류 `attachment` 강제 |

## 3. 쿠키 · Turnstile · 지연 로드 규약
- **쿠키 이름**: HTTPS 운영 `__Host-px_session`/`__Host-px_oauth`, 로컬 HTTP `px_session`/`px_oauth`. DB에는 `HMAC-SHA256(AUTH_SECRET, "session:" + rawToken)` 해시만 저장합니다.
- **Turnstile**: `TURNSTILE_ENABLED = "1"`일 때만 클라이언트에서 `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`를 지연 로드하며, 서버 `siteverify`에서 `success`, `action`, `hostname`(운영에 `localhost` 제외)을 fail-closed로 검증합니다.
- **지연 로드**: `#mypage` 진입 시 `scripts/mypage.js`, `#community` 진입 시 `scripts/community.js`를 불러 초기 번들 예산을 유지합니다.
