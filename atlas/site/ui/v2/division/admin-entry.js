// 운영 콘솔 (#division/admin/:queue · Linear 3열 받은편지함: 큐 레일 · 목록 · 상세 · 단축키 J/K/A/R/H)
import { api, currentUser, escHtml, ico, relTime, dictLabel, SCHOOL_LEVELS, REJECT_REASONS, REPORT_REASONS, TAB_BY_BOARD, GENRES, LICENSES, toast, uid } from './api.js'
import { renderPostContent } from './pm-render.js'

const QUEUES = [
  { id: 'reviews', label: '콘텐츠 심사', icon: 'file-check', url: () => '/api/admin/reviews' },
  { id: 'links', label: '링크 제보', icon: 'link-horizontal-off', url: () => '/api/admin/link-reports' },
  { id: 'reports', label: '신고 처리', icon: 'flag', url: () => '/api/admin/reports' },
  { id: 'approvals', label: '분과 승인', icon: 'user-check', url: q => `/api/admin/approvals?filter=${q.filter}` },
  { id: 'audit', label: '감사 로그', icon: 'scroll-text', url: () => '/api/admin/audit', rank: 100 },
]
const APPROVAL_FILTERS = [{ value: 'pending', label: '대기' }, { value: 'legacy', label: '전환 전 기존 회원' }, { value: 'google', label: 'Google 연결' }]
const APPROVAL_REJECTS = [
  { value: 'purpose', label: '활동 목적 보완 필요', note: '수업에서 활용하실 계획을 조금 더 구체적으로 적어 다시 신청해 주십시오.' },
  { value: 'teacher', label: '교원 여부 확인 불가', note: '교원 여부를 확인할 수 있는 정보(학교급·담당 교과)를 보완해 주십시오.' },
  { value: 'duplicate', label: '중복 계정', note: '이미 승인된 계정이 있어 반려합니다.' },
  { value: 'other', label: '기타 (메모 필수)', note: '' },
]
const ROLES = [{ value: 'pending', label: '승인 대기' }, { value: 'member', label: '일반 회원' }, { value: 'verified_teacher', label: '운영진 확인 교사' }, { value: 'moderator', label: '운영자' }]
const LINK_REASONS = { unreachable: '열리지 않음', login_pay: '로그인·결제 요구', crash: '실행 중 오류' }
// 큐별 단축키 동작: [라벨, 동작 코드, 강조 여부]
const ACTS = {
  approvals: { a: ['승인', 'approve', 1], r: ['반려', 'reject'] },
  reviews: { a: ['승인 후 공개', 'approve', 1], r: ['반려', 'reject'], h: ['게시글 숨김', 'hide'] },
  links: { a: ['정상 확인', 'resolve', 1], r: ['링크 확인 필요 표시', 'mark_broken'], h: ['게시글 숨김', 'hide'] },
  reports: { a: ['처리 완료', 'resolve', 1], r: ['신고 기각', 'dismiss'], h: ['숨김 후 완료', 'hide'] },
}
const enc = encodeURIComponent
// 처리 요청은 큐별 단일 엔드포인트 + { decision } 규약으로 보냅니다.
const DECIDE_URL = {
  approvals: it => `/api/admin/approvals/${enc(it.id)}/decision`,
  reviews: it => `/api/admin/reviews/${enc(it.postId || it.id)}/decision`,
  links: it => `/api/admin/link-reports/${enc(it.postId || it.id)}/decision`,
  reports: it => `/api/admin/reports/${enc(it.id)}/decision`,
}
const DECIDE_MSG = {
  approve: '승인했습니다.', reject: '반려 사유와 함께 돌려보냈습니다.', hide: '게시글을 숨겼습니다.',
  resolve: '처리 완료로 닫았습니다.', mark_broken: '카드에 링크 확인 필요 표시를 붙였습니다.', dismiss: '신고를 기각했습니다.',
}
const nick = u => escHtml(u?.nickname || u?.name || '알 수 없음')
const isTyping = t => Boolean(t?.closest?.('input, textarea, select, [contenteditable="true"]'))
const overlayOpen = () => {
  if (document.querySelector('dialog[open]')) return true
  try { return Boolean(document.querySelector(':popover-open')) } catch { return false }
}

function tokens(s) { return String(s || '').match(/\s+|[^\s]+/g) || [] }

// 단어 단위 LCS Diff (공통 앞뒤 제거 후 계산, 셀 200만 초과 시 블록 대체)
function diffWords(a, b) {
  const A = tokens(a)
  const B = tokens(b)
  const out = []
  const push = (op, t) => { const last = out.at(-1); if (last && last[0] === op) last[1] += t; else out.push([op, t]) }
  let s = 0
  while (s < A.length && s < B.length && A[s] === B[s]) s++
  let ea = A.length
  let eb = B.length
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb-- }
  if (s) push('=', A.slice(0, s).join(''))
  const a2 = A.slice(s, ea)
  const b2 = B.slice(s, eb)
  const n = a2.length
  const m = b2.length
  if (n * m > 2000000) {
    if (n) push('-', a2.join(''))
    if (m) push('+', b2.join(''))
  } else if (n || m) {
    const w = m + 1
    const dp = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = a2[i] === b2[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (a2[i] === b2[j]) { push('=', a2[i]); i++; j++ }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) push('-', a2[i++])
      else push('+', b2[j++])
    }
    while (i < n) push('-', a2[i++])
    while (j < m) push('+', b2[j++])
  }
  if (ea < A.length) push('=', A.slice(ea).join(''))
  return out
}

function diffHTML(parts, collapse) {
  return parts.map(([op, t]) => {
    if (op === '-') return `<del class="px-adm-del">${escHtml(t)}</del>`
    if (op === '+') return `<ins class="px-adm-ins">${escHtml(t)}</ins>`
    if (collapse && t.length > 180) return `${escHtml(t.slice(0, 70))}<span class="px-adm-gap">⋯ 변경 없는 ${t.length - 140}자 ⋯</span>${escHtml(t.slice(-70))}`
    return escHtml(t)
  }).join('')
}

function metaText(r) {
  const g = r?.game || r?.meta?.game || null
  if (!g) return ''
  const list = v => (Array.isArray(v) ? v.join(', ') : v || '')
  return [
    `요약: ${g.summary30 || ''}`, `실행 링크: ${g.externalUrl || ''}`, `학교급: ${list(g.levels)}`, `학년: ${list(g.grades)}`,
    `장르: ${dictLabel(GENRES, g.genre, g.genre || '')}`, `교과: ${list(g.subjects)}`, `활용: ${list(g.useCases)}`,
    `이용 환경: ${list(g.envs)}`, `이용 허락: ${dictLabel(LICENSES, g.license, g.license || '')}`,
  ].join('\n')
}

const imagesOf = r => (r?.attachments || []).filter(a => a.kind === 'image' || a.kind === 'thumb')

function rowHTML(q, it, sel, checked) {
  const time = `<time class="num">${escHtml(relTime(it.createdAt || it.submittedAt || it.lastAt))}</time>`
  let main = ''
  let sub = ''
  let badge = ''
  if (q === 'approvals') {
    main = nick(it)
    sub = [dictLabel(SCHOOL_LEVELS, it.schoolLevel), it.subjectGrade].filter(Boolean).join(' · ')
    badge = it.authProvider === 'google' ? 'Google' : it.isLegacyMember ? '기존 회원' : ''
  } else if (q === 'reviews') {
    main = escHtml(it.title)
    sub = `${escHtml(TAB_BY_BOARD[it.boardId]?.short || it.boardName || '')} · ${nick(it.author)}`
    badge = it.isResubmit || it.baseVersion ? '재심사' : ''
  } else if (q === 'links') {
    main = escHtml(it.title)
    sub = `제보 ${it.count || 1}건 · ${escHtml(LINK_REASONS[it.topReason] || LINK_REASONS[Object.keys(it.reasons || {})[0]] || '실행 문제')}`
  } else if (q === 'reports') {
    main = escHtml(it.target?.title || it.target?.excerpt || '신고된 콘텐츠')
    sub = `${escHtml(dictLabel(REPORT_REASONS, it.reasonCode, '기타'))} · 신고 ${it.count || 1}건`
  } else if (q === 'members') {
    main = nick(it)
    sub = `${escHtml(dictLabel(ROLES, it.roleId, it.roleId || ''))}${it.email ? ` · ${escHtml(it.email)}` : ''}`
  } else {
    main = escHtml(it.action || '기록')
    sub = `${nick(it.actor)} → ${escHtml(it.targetType || '')}`
  }
  return `<div class="px-adm-row${sel ? ' is-sel' : ''}" role="option" aria-selected="${sel}" data-adm-id="${escHtml(it.id)}">
    ${q === 'approvals' ? `<label class="px-adm-chk"><input type="checkbox" data-adm-chk="${escHtml(it.id)}"${checked ? ' checked' : ''} aria-label="${nick(it)} 선택"></label>` : ''}
    <button type="button" class="px-adm-row-btn" data-adm-pick="${escHtml(it.id)}" tabindex="${sel ? 0 : -1}">
      <span class="px-adm-row-top"><b class="px-dv-ugc">${main}</b>${time}</span>
      <span class="px-adm-row-sub">${sub}${badge ? ` <span class="px-dv-badge is-neutral" data-px-badge>${badge}</span>` : ''}</span>
    </button>
  </div>`
}

function actsHTML(q, extra = '') {
  const map = ACTS[q]
  if (!map) return extra
  return `<div class="px-adm-acts">${Object.entries(map).map(([k, [label, , primary]]) => `<button type="button" class="${primary ? 'px-dv-btn-primary' : k === 'h' ? 'px-dv-btn-ghost is-danger' : 'px-dv-btn-ghost'}" data-adm-key="${k}"${k === 'r' && (q === 'reviews' || q === 'approvals') ? ' aria-haspopup="menu"' : ''}><span>${label}</span><kbd class="px-adm-kbd" aria-hidden="true">${k.toUpperCase()}</kbd></button>`).join('')}${extra}</div>`
}

async function mount(host, { subtab = 'reviews', signal } = {}) {
  const user = currentUser()
  if (!user.signedIn || (user.roleRank < 50 && !user.canAdmin)) {
    host.innerHTML = `<div class="px-dv-wrap"><div class="px-dv-locked">${ico('shield', 28)}<h2>운영진 전용 화면입니다</h2><p>운영자 이상 권한이 있는 계정으로 로그인해 주십시오.</p><a class="px-dv-btn-primary" href="#division">게임 분과로 돌아가기</a></div></div>`
    return
  }
  const queues = QUEUES.filter(q => !q.rank || user.roleRank >= q.rank)
  const queue = queues.find(q => q.id === subtab) || queues[0]
  const st = { filter: 'pending', q: '', items: [], selId: '', checked: new Set(), counts: {}, detail: null, diffTab: 'diff' }

  host.innerHTML = `<div class="px-dv-wrap is-wide px-adm-root" data-queue="${queue.id}">
    <header class="px-dv-qhead"><div><h1>운영 콘솔</h1><p>콘텐츠 심사, 실행 제보와 신고를 한 흐름으로 처리합니다. 가입 신청과 등급 관리는 <a class="px-dv-inline-link" href="#mypage/admin">회원 관리 페이지</a>에서 바로 처리합니다.</p></div>
      <p class="px-adm-keys" aria-hidden="true"><kbd>J</kbd><kbd>K</kbd> 이동 · <kbd>A</kbd> 승인 · <kbd>R</kbd> 반려 · <kbd>H</kbd> 숨김</p></header>
    <div class="px-adm-shell">
      <nav class="px-adm-rail" aria-label="운영 큐">${queues.map(q => `<a href="#division/admin/${q.id}"${q.id === queue.id ? ' aria-current="page"' : ''}>${ico(q.icon, 16)}<span>${q.label}</span><em class="num" data-adm-count="${q.id}"></em></a>`).join('')}<a href="#mypage/admin">${ico('users', 16)}<span>회원·등급 관리</span></a></nav>
      <section class="px-adm-list" aria-label="${queue.label} 목록">
        <div class="px-adm-lhead">
          <div class="px-adm-ltitle"><b>${queue.label}</b><span class="num" data-adm-lcnt></span></div>
          <label class="px-adm-qsel"><span class="px-dv-sr">운영 큐</span><select data-adm-qsel>${queues.map(q => `<option value="${q.id}"${q.id === queue.id ? ' selected' : ''}>${q.label}</option>`).join('')}</select></label>
          ${queue.id === 'approvals' ? `<div class="px-dv-lvseg is-sm" role="group" aria-label="승인 대상">${APPROVAL_FILTERS.map(f => `<button type="button" data-adm-filter="${f.value}" aria-pressed="${f.value === st.filter}">${f.label}</button>`).join('')}</div>` : ''}
          ${queue.id === 'members' ? `<label class="px-dv-ssearch is-wide">${ico('search', 14)}<input type="search" placeholder="닉네임·이메일 검색" aria-label="회원 검색" data-adm-q></label>` : ''}
        </div>
        <div class="px-adm-bulk" data-adm-bulk hidden></div>
        <div class="px-adm-rows" role="listbox" aria-label="${queue.label}" data-adm-rows></div>
      </section>
      <section class="px-adm-detail" aria-label="상세" data-adm-detail tabindex="-1"></section>
    </div>
  </div>`

  const rowsEl = host.querySelector('[data-adm-rows]')
  const detailEl = host.querySelector('[data-adm-detail]')
  const bulkEl = host.querySelector('[data-adm-bulk]')
  window.PXPop?.enhanceAll?.(host.querySelector('.px-adm-lhead'))

  const selItem = () => st.items.find(x => x.id === st.selId) || null
  const drawCounts = () => {
    for (const el of host.querySelectorAll('[data-adm-count]')) {
      const n = st.counts[el.dataset.admCount]
      el.textContent = n ? String(n > 99 ? '99+' : n) : ''
    }
  }
  const drawBulk = () => {
    const n = st.checked.size
    bulkEl.hidden = queue.id !== 'approvals' || !st.items.length
    if (bulkEl.hidden) return
    bulkEl.innerHTML = `<label class="px-adm-chk"><input type="checkbox" data-adm-all${n && n === Math.min(50, st.items.length) ? ' checked' : ''} aria-label="최대 50명 전체 선택"></label><span class="num">${n ? `${n}명 선택` : '전체 선택 (최대 50명)'}</span>${n ? `<div class="px-adm-bulk-acts"><button type="button" class="px-dv-btn-soft" data-adm-bulk="approve">일괄 승인</button><button type="button" class="px-dv-btn-ghost" data-adm-bulk="reject" aria-haspopup="menu">일괄 반려</button></div>` : ''}`
  }
  const drawRows = () => {
    drawBulk()
    const lcnt = host.querySelector('[data-adm-lcnt]')
    if (lcnt) lcnt.textContent = `${st.items.length}건`
    if (!st.items.length) {
      rowsEl.innerHTML = `<p class="px-dv-empty-line">${queue.id === 'audit' || queue.id === 'members' ? '표시할 기록이 없습니다.' : '처리할 항목이 없습니다. 잘 정리되어 있습니다.'}</p>`
      detailEl.innerHTML = `<div class="px-adm-empty">${ico('inbox', 24)}<p>목록에서 항목을 고르면 이곳에 상세 내용이 열립니다.</p></div>`
      return
    }
    rowsEl.innerHTML = st.items.map(it => rowHTML(queue.id, it, it.id === st.selId, st.checked.has(it.id))).join('')
  }

  const dlHTML = pairs => `<dl class="px-adm-dl">${pairs.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`

  const renderReview = () => {
    const d = st.detail
    const r = d?.review || d || {}
    const cur = d?.current || null
    const sections = [
      ['제목', cur?.title || '', r.title || ''],
      ['본문', cur?.content || '', r.content || ''],
      ['게임 정보', metaText(cur), metaText(r)],
    ]
    const changed = sections.filter(([, a, b]) => a !== b)
    const prevImgs = imagesOf(cur)
    const nextImgs = imagesOf(r)
    const imgPair = (cur && (prevImgs.length || nextImgs.length) && JSON.stringify(prevImgs.map(a => a.id)) !== JSON.stringify(nextImgs.map(a => a.id)))
      ? `<div class="px-adm-imgcmp"><figure><figcaption class="num">이전 v${escHtml(cur.version || '')}</figcaption>${prevImgs.map(a => `<img src="${escHtml(a.url)}" alt="${escHtml(a.originalName || '이전 이미지')}" loading="lazy">`).join('') || '<p class="px-dv-empty-line">이미지 없음</p>'}</figure><figure><figcaption class="num">제출본 v${escHtml(r.version || '')}</figcaption>${nextImgs.map(a => `<img src="${escHtml(a.url)}" alt="${escHtml(a.originalName || '제출 이미지')}" loading="lazy">`).join('') || '<p class="px-dv-empty-line">이미지 없음</p>'}</figure></div>`
      : ''
    const hist = (d?.history || []).filter(h => h.reviewStatus === 'rejected').slice(0, 1)[0]
    return `<div class="px-adm-dhead"><h2 class="px-dv-ugc" tabindex="-1">${escHtml(r.title || '제목 없음')}</h2><p class="num">${nick(r.author)} · ${escHtml(TAB_BY_BOARD[r.boardId]?.label || '')} · v${escHtml(r.version || '')} · ${escHtml(relTime(r.submittedAt))}</p></div>
      ${hist ? `<p class="px-adm-prev">${ico('info', 14)}<span>이전 반려 사유: ${escHtml(dictLabel(REJECT_REASONS, hist.reasonCode, '기타'))}${hist.note ? ` · ${escHtml(hist.note)}` : ''}</span></p>` : ''}
      ${r.game?.externalUrl && /^https:\/\//i.test(r.game.externalUrl) ? `<a class="px-dv-text-link" href="${escHtml(r.game.externalUrl)}" target="_blank" rel="noopener noreferrer nofollow ugc">${ico('external-link', 14)}<span>제출된 게임 링크 직접 열어 보기</span></a>` : ''}
      <div class="px-adm-tabs" role="tablist" aria-label="심사 보기">
        <button type="button" role="tab" aria-selected="${st.diffTab === 'diff'}" data-adm-tab="diff">변경점${cur ? ` <em class="num">${changed.length}</em>` : ''}</button>
        <button type="button" role="tab" aria-selected="${st.diffTab === 'full'}" data-adm-tab="full">전체</button>
      </div>
      <div class="px-adm-diffbox" role="tabpanel">
        ${st.diffTab === 'full'
          ? '<div class="px-adm-full" data-adm-full></div>'
          : !cur
            ? `<p class="px-adm-note">처음 제출된 글입니다. 전체 탭에서 내용을 확인해 주십시오.</p>${sections.filter(([, , b]) => b).map(([k, , b]) => `<section class="px-adm-dsec"><h3>${k}</h3><p class="px-adm-diff"><ins class="px-adm-ins">${escHtml(b.slice(0, 1200))}</ins>${b.length > 1200 ? '<span class="px-adm-gap">⋯</span>' : ''}</p></section>`).join('')}`
            : changed.length
              ? changed.map(([k, a, b]) => `<section class="px-adm-dsec"><h3>${k}</h3><p class="px-adm-diff">${diffHTML(diffWords(a, b), true)}</p></section>`).join('')
              : '<p class="px-adm-note">글자 변경은 없습니다. 첨부 이미지만 바뀌었는지 확인해 주십시오.</p>'}
        ${imgPair}
      </div>`
  }

  const renderDetail = async () => {
    const it = selItem()
    if (!it) return
    const q = queue.id
    let body = ''
    if (q === 'reviews') {
      if (!st.detail || st.detail._id !== it.id) {
        detailEl.innerHTML = '<div class="px-dv-skel"></div><div class="px-dv-skel"></div>'
        try {
          st.detail = { ...(await api(`/api/admin/reviews/${enc(it.postId || it.id)}`, { signal })), _id: it.id }
        } catch (err) {
          if (err?.name !== 'AbortError') detailEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
          return
        }
        if (signal.aborted || st.selId !== it.id) return
      }
      body = renderReview()
    } else if (q === 'approvals') {
      body = `<div class="px-adm-dhead"><h2 tabindex="-1">${nick(it)}</h2><p class="num">${escHtml(relTime(it.createdAt))} 신청</p></div>
        ${dlHTML([['이메일', escHtml(it.email || '')], ['가입 방식', it.authProvider === 'google' ? 'Google 연결' : '이메일'], ['학교급', escHtml(dictLabel(SCHOOL_LEVELS, it.schoolLevel, ''))], ['담당 학년·교과', escHtml(it.subjectGrade || '')], ['구분', it.isLegacyMember ? '전환 전 기존 회원' : '신규 가입'], ['이전 반려', escHtml(it.lastRejectNote || '')]])}
        <section class="px-adm-dsec"><h3>활동 목적</h3><p class="px-dv-ugc">${escHtml(it.purpose || '(작성하지 않음)')}</p></section>`
    } else if (q === 'links') {
      const reasons = Object.entries(it.reasons || {}).map(([k, n]) => `${escHtml(LINK_REASONS[k] || k)} ${n}건`).join(' · ')
      body = `<div class="px-adm-dhead"><h2 class="px-dv-ugc" tabindex="-1">${escHtml(it.title)}</h2><p class="num">${nick(it.author)} · 마지막 제보 ${escHtml(relTime(it.lastAt))}</p></div>
        ${dlHTML([['제보 사유', reasons || '실행 문제'], ['현재 상태', it.linkStatus === 'broken' ? '링크 확인 필요 표시 중' : '정상'], ['실행 링크', it.externalUrl && /^https:\/\//i.test(it.externalUrl) ? `<a class="px-dv-text-link" href="${escHtml(it.externalUrl)}" target="_blank" rel="noopener noreferrer nofollow ugc">${escHtml(it.externalUrl.slice(0, 60))}</a>` : '']])}
        <a class="px-dv-text-link" href="#division/post/${escHtml(it.postId || it.id)}">게시글 상세 열기 ${ico('arrow-right', 14)}</a>`
    } else if (q === 'reports') {
      body = `<div class="px-adm-dhead"><h2 class="px-dv-ugc" tabindex="-1">${escHtml(it.target?.title || '신고된 콘텐츠')}</h2><p class="num">${nick(it.target?.author)} · ${escHtml(relTime(it.createdAt))}</p></div>
        ${dlHTML([['신고 사유', escHtml(dictLabel(REPORT_REASONS, it.reasonCode, '기타'))], ['신고 수', `${it.count || 1}건`], ['대상', it.commentId ? '댓글' : '게시글'], ['상세', escHtml(it.detail || '')]])}
        ${it.target?.excerpt ? `<section class="px-adm-dsec"><h3>신고된 내용</h3><p class="px-dv-ugc">${escHtml(it.target.excerpt)}</p></section>` : ''}
        ${it.postId ? `<a class="px-dv-text-link" href="#division/post/${escHtml(it.postId)}${it.commentId ? `?comment=${escHtml(it.commentId)}` : ''}">원문에서 확인 ${ico('arrow-right', 14)}</a>` : ''}`
    } else if (q === 'members') {
      body = `<div class="px-adm-dhead"><h2 tabindex="-1">${nick(it)}</h2><p class="num">가입 ${escHtml(relTime(it.createdAt))}${it.lastSeenAt ? ` · 최근 접속 ${escHtml(relTime(it.lastSeenAt))}` : ''}</p></div>
        ${dlHTML([['이메일', escHtml(it.email || '')], ['가입 방식', it.authProvider === 'google' ? 'Google' : '이메일'], ['현재 역할', escHtml(dictLabel(ROLES, it.roleId, it.roleId || ''))]])}
        <form class="px-adm-form" data-adm-role-form>
          <label class="px-dv-field"><span>역할 변경</span><select name="roleId">${ROLES.map(r => `<option value="${r.value}"${r.value === it.roleId ? ' selected' : ''}>${r.label}</option>`).join('')}</select></label>
          <label class="px-dv-field"><span>변경 사유 (감사 로그에 남습니다)</span><input type="text" name="reason" maxlength="120" required placeholder="예: 연수 강사 확인 완료"></label>
          <button type="submit" class="px-dv-btn-primary">역할 저장</button>
        </form>`
    } else {
      const pretty = v => (v == null || v === '' ? '' : escHtml(typeof v === 'string' ? v : JSON.stringify(v, null, 1)))
      body = `<div class="px-adm-dhead"><h2 tabindex="-1">${escHtml(it.action || '기록')}</h2><p class="num">${nick(it.actor)} · ${escHtml(relTime(it.createdAt))}</p></div>
        ${dlHTML([['대상', `${escHtml(it.targetType || '')} ${escHtml(it.targetId || '')}`], ['사유', escHtml(it.reason || '')]])}
        ${it.before || it.after ? `<div class="px-adm-imgcmp is-code"><figure><figcaption>변경 전</figcaption><pre>${pretty(it.before)}</pre></figure><figure><figcaption>변경 후</figcaption><pre>${pretty(it.after)}</pre></figure></div>` : ''}`
    }
    const memo = q === 'reviews' || q === 'approvals' ? `<label class="px-dv-field px-adm-memo"><span>처리 메모 (작성자에게 전달)</span><textarea rows="2" maxlength="300" data-adm-memo placeholder="반려 시 보완할 점을 구체적으로 적어 주십시오."></textarea></label>` : ''
    detailEl.innerHTML = `<div class="px-adm-dbody">${body}</div>${ACTS[q] ? `<div class="px-adm-dfoot">${memo}${actsHTML(q)}</div>` : ''}`
    if (q === 'reviews' && st.diffTab === 'full') {
      const r = st.detail?.review || st.detail || {}
      const box = detailEl.querySelector('[data-adm-full]')
      if (box) renderPostContent(box, { contentFormat: r.contentFormat, contentJson: r.contentJson, content: r.content, attachments: r.attachments || [] })
    }
    window.PXPop?.enhanceAll?.(detailEl)
  }

  const select = (id, focusDetail = false) => {
    if (!id) return
    st.selId = id
    for (const r of rowsEl.querySelectorAll('.px-adm-row')) {
      const on = r.dataset.admId === id
      r.classList.toggle('is-sel', on)
      r.setAttribute('aria-selected', String(on))
      r.querySelector('.px-adm-row-btn').tabIndex = on ? 0 : -1
    }
    const row = rowsEl.querySelector(`[data-adm-id="${CSS.escape(id)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
    st.diffTab = 'diff'
    void renderDetail().then(() => {
      if (focusDetail && matchMedia('(max-width: 1023px)').matches) {
        detailEl.scrollIntoView({ block: 'start' })
        detailEl.querySelector('h2')?.focus({ preventScroll: true })
      }
    })
  }

  const move = step => {
    if (!st.items.length) return
    const i = st.items.findIndex(x => x.id === st.selId)
    const n = Math.max(0, Math.min(st.items.length - 1, (i < 0 ? 0 : i + step)))
    select(st.items[n].id)
    rowsEl.querySelector(`[data-adm-id="${CSS.escape(st.items[n].id)}"] .px-adm-row-btn`)?.focus({ preventScroll: true })
  }

  const dropItems = ids => {
    const i = st.items.findIndex(x => x.id === st.selId)
    st.items = st.items.filter(x => !ids.includes(x.id))
    for (const id of ids) st.checked.delete(id)
    st.counts[queue.id] = Math.max(0, (st.counts[queue.id] || ids.length) - ids.length)
    drawCounts()
    st.selId = st.items[Math.min(Math.max(0, i), st.items.length - 1)]?.id || ''
    st.detail = null
    drawRows()
    if (st.selId) select(st.selId)
  }

  const load = async () => {
    rowsEl.innerHTML = '<div class="px-dv-skel"></div><div class="px-dv-skel"></div><div class="px-dv-skel"></div>'
    try {
      const res = await api(queue.url(st), { signal })
      if (signal.aborted) return
      st.items = (res.items || []).map(x => ({ ...x, id: String(x.id || x.postId) }))
      if (typeof res.total === 'number') { st.counts[queue.id] = res.total; drawCounts() }
      st.checked.clear()
      st.selId = st.items[0]?.id || ''
      st.detail = null
      drawRows()
      if (st.selId) select(st.selId)
    } catch (err) {
      if (err?.name !== 'AbortError') rowsEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  const memoVal = () => detailEl.querySelector('[data-adm-memo]')?.value.trim() || ''
  const decide = async (it, code, extra = {}) => {
    const q = queue.id
    const body = { decision: code, requestId: uid() }
    if (q === 'approvals' || q === 'reviews') {
      body.note = extra.note ?? memoVal()
      if (extra.reasonCode) body.reasonCode = extra.reasonCode
    }
    if (q === 'reviews') body.version = (st.detail?.review || st.detail || {}).version ?? it.version
    try {
      await api(DECIDE_URL[q](it), { method: 'POST', body })
      toast(DECIDE_MSG[code] || '처리했습니다.')
      dropItems([it.id])
    } catch (err) { toast(err.message) }
  }

  const rejectMenu = (trigger, list, onPick) => {
    const apply = it => {
      const note = memoVal() || it.note || ''
      if (it.value === 'other' && !memoVal()) {
        toast('기타 사유는 처리 메모를 먼저 적어 주십시오.')
        detailEl.querySelector('[data-adm-memo]')?.focus()
        return
      }
      onPick(it.value, note)
    }
    if (!window.PXPop?.open) { apply(list[0]); return }
    window.PXPop.open({ trigger, kind: 'action', owner: 'adm-reject', title: '반려 사유', placement: 'top-end', items: list.map(x => ({ ...x, icon: 'circle-x' })), onSelect: apply })
  }

  const runKey = (k, trigger) => {
    const it = selItem()
    const act = ACTS[queue.id]?.[k]
    if (!it || !act) return
    const code = act[1]
    if (code !== 'reject') { void decide(it, code); return }
    const btn = trigger || detailEl.querySelector('[data-adm-key="r"]')
    if (queue.id === 'reviews') rejectMenu(btn, REJECT_REASONS.map(r => ({ ...r, note: '' })), (reasonCode, note) => decide(it, 'reject', { reasonCode, note }))
    else if (queue.id === 'approvals') rejectMenu(btn, APPROVAL_REJECTS, (reasonCode, note) => decide(it, 'reject', { note }))
    else void decide(it, code)
  }

  const bulk = async (decision, note = '') => {
    const ids = [...st.checked].slice(0, 50)
    if (!ids.length) return
    try {
      const res = await api('/api/admin/approvals/batch', { method: 'POST', body: { ids, decision, note, requestId: uid() } })
      const ok = res.succeeded || ids
      toast(`${ok.length}명 ${decision === 'approve' ? '승인' : '반려'}했습니다.${res.skipped?.length ? ` (${res.skipped.length}명 제외)` : ''}`)
      dropItems(ok)
    } catch (err) { toast(err.message) }
  }

  host.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.admPick) select(b.dataset.admPick, true)
    else if (b.dataset.admKey) runKey(b.dataset.admKey, b)
    else if (b.dataset.admFilter) {
      st.filter = b.dataset.admFilter
      for (const x of host.querySelectorAll('[data-adm-filter]')) x.setAttribute('aria-pressed', String(x === b))
      void load()
    } else if (b.dataset.admTab) {
      st.diffTab = b.dataset.admTab
      void renderDetail()
    } else if (b.dataset.admBulk === 'approve') void bulk('approve')
    else if (b.dataset.admBulk === 'reject') rejectMenu(b, APPROVAL_REJECTS, (_c, note) => bulk('reject', note))
  }, { signal })

  host.addEventListener('change', e => {
    const t = e.target
    if (t.matches('[data-adm-qsel]')) location.hash = 'division/admin/' + t.value
    else if (t.dataset.admChk) {
      if (t.checked && st.checked.size >= 50) { t.checked = false; toast('한 번에 최대 50명까지 처리할 수 있습니다.'); return }
      if (t.checked) st.checked.add(t.dataset.admChk)
      else st.checked.delete(t.dataset.admChk)
      drawBulk()
    } else if (t.matches('[data-adm-all]')) {
      st.checked = t.checked ? new Set(st.items.slice(0, 50).map(x => x.id)) : new Set()
      drawRows()
    }
  }, { signal })

  let qTimer = 0
  host.addEventListener('input', e => {
    if (!e.target.matches('[data-adm-q]')) return
    st.q = e.target.value.trim()
    clearTimeout(qTimer)
    qTimer = setTimeout(load, 250)
  }, { signal })

  host.addEventListener('submit', async e => {
    const form = e.target.closest('[data-adm-role-form]')
    if (!form) return
    e.preventDefault()
    const it = selItem()
    const fd = new FormData(form)
    try {
      await api(`/api/admin/members/${enc(it.id)}`, { method: 'PATCH', body: { roleId: String(fd.get('roleId')), reason: String(fd.get('reason') || '').trim(), requestId: uid() } })
      it.roleId = String(fd.get('roleId'))
      toast('회원 역할을 변경했습니다.')
      drawRows()
      void renderDetail()
    } catch (err) { toast(err.message) }
  }, { signal })

  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229 || isTyping(e.target)) return
    if (overlayOpen()) return
    const k = e.key.toLowerCase()
    if (k === 'j' || k === 'k') { e.preventDefault(); move(k === 'j' ? 1 : -1) }
    else if (k === 'a' || k === 'r' || k === 'h') { if (ACTS[queue.id]?.[k]) { e.preventDefault(); runKey(k) } }
  }, { signal })

  api('/api/admin/summary', { signal }).then(res => { st.counts = { ...(res.counts || {}), ...st.counts }; drawCounts() }).catch(() => {})
  await load()
}

window.PX_DIVISION_ADMIN = { mount }
