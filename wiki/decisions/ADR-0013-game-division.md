---
id: adr-0013-game-division
category: decision
status: accepted
updated: 2026-12-30
code_refs:
  - atlas/site/ui/v2/pop/core.js
  - atlas/site/ui/v2/division/index.js
  - atlas/site/ui/v2/division/members-entry.js
  - atlas/server/division.mjs
  - atlas/server/division-members.mjs
  - atlas/server/admin.mjs
  - migrations/app/0003_division_access.sql
  - migrations/app/0012_division_roster.sql
---

# ADR-0013: 「게임 분과」 상위 인덱스 · 승인제 · 전역 통일 `px-pop` 아키텍처

## 결정
1. **사이드바 상위 위계 신설**: `가이드 홈` 바로 아래 `.primary`에 상위 인덱스 **「게임 분과(`#division`)」**를 신설하고, 하위 `.subnav`에 6탭(`공지사항` · `프로필 및 역할` · `자유 게시판` · `아이디어 공유` · `연수 자료` · `게임 콘텐츠 배포`)을 배치합니다. 하단 `.px-side-foot`의 중복 `#community`와 숨은 `lab`은 제거하고 구 주소 11종을 `replaceState`로 100% 리다이렉트합니다.
2. **ADR-0005 사이드바 상한 보완**: 단일 16개 셀렉터 상한을 역할별로 분리해 `.primary > a` 정확히 2개, `.px-nav-items > a` ≤ 16개, `.px-nav-group` ≤ 6개, 분과 활성 시 `.subnav > a` 정확히 6개, 하단 중복 0개로 검증합니다. 모바일 하단 내비는 5탭(`홈·목차·분과·용어·보관함`)으로 확장합니다.
3. **전역 통일 `px-pop` & 지연 번들 분리**: `guide.css`(상한 40KiB)와 초기 JS(상한 230KiB) 예산을 지키기 위해 `v2/pop/core.js`(≤4KiB gz)만 `reader.js`에 결합하고, `styles/pop.css`(≤4KiB)·`scripts/pop-extra.js`(≤5KiB)·`scripts/division.js`(≤38KiB)·`scripts/division-members.js`(≤18KiB)·`styles/division-members.css`(≤6KiB)·`scripts/division-admin.js`(≤14KiB)·`scripts/division-editor.js`(≤165KiB, Tiptap v3)·`styles/division.css`(≤14KiB)로 지연 분리합니다. 기존 9개 파일의 모든 팝오버·`<select>`를 `px-pop`(`popover="manual"` 최상위 계층 + `#px-pop-root` `z-index: 160` 폴백, `≤767px` 바텀 시트 승격)으로 통일합니다.
4. **승인제·보안·D1 원자성**: 신규 가입(이메일·Google 양쪽)을 `pending(5)`으로 통일하고, Google OAuth는 `(auth_provider, auth_subject)` 정본 식별 + 명시적 연결(`POST /api/auth/link-google`)만 허용합니다. 타인 초안·미승인 첨부는 차단하며, D1 `batch()` 경합은 `decision_id + EXISTS` 조건으로 원자성을 보장합니다.
5. **Anti-AI-Slop & 반응형 계약**: 전 탭 단일 문법(`Quiet Header → 1행 Strip → Breathing Canvas`), 정량 배지 예산(`[data-px-item]` 배지 ≤1·칩 0·메타 ≤3·지표 ≤2), 16:10 게임 미디어(`1200×750`), 넓은 2열 작성 워크스페이스(`≥1280px` 1160px), 4대 기기·가로 모드 반응형과 드롭다운 잘림 `0px`을 `pages-check.cjs`에서 자동 검증합니다.

## 결과
- D1 마이그레이션 `0003`~`0007` 및 `0012_division_roster.sql`과 `/api/division/*`(프로필·역할·가이드북 담당 파트 관계형 CRUD 포함), `/api/admin/*`, 3단계 R2 업로드(`/api/media/intents*`)를 추가합니다.
- CSP(`default-src 'self'`, `frame-ancestors 'none'`)는 완화하지 않으며, 회원 본문은 `pm1` JSON AST(Valibot 검증 + DOM 안전 렌더링)로만 처리합니다.
