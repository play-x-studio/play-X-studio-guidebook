// 공지사항 (#division/notice) · 자유 게시판 (#division/free) · 통합 상세 (#division/post/:id?comment=:cid) · 통합 검색 (#division/search/:q)
import {
  api, currentUser, escHtml, ico, relTime, formatBytes, dictLabel,
  NOTICE_CATS, FREE_CATS, REPORT_REASONS, TAB_BY_BOARD, LICENSES,
  parseFilterSeg, serializeFilterSeg, readViewPref, saveViewPref, saveTabFilter,
  safeExternalLinkMeta, brandSvg, toast, uid, emptyBoxHTML,
} from './api.js'
import { renderPostContent } from './pm-render.js'
import { openApprovalDialog } from './view-home.js'

const SEARCH_SCOPES = [
  { value: 'all', label: '전체' },
  { value: 'title', label: '제목' },
  { value: 'text', label: '제목+내용' },
  { value: 'file', label: '파일명' },
  { value: 'nickname', label: '닉네임' },
]

function openReportDialog(postId, commentId = null, trigger = null) {
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-dialog'
  dlg.innerHTML = `<form class="px-dv-dlg-form" method="dialog">
    <div class="px-dv-dlg-head"><h2>부적절 콘텐츠 신고</h2><button type="button" class="px-dv-icon-btn" data-close>${ico('x', 18)}</button></div>
    <label class="px-dv-field"><span>신고 사유</span><select name="reasonCode">${REPORT_REASONS.map(r => `<option value="${r.value}">${escHtml(r.label)}</option>`).join('')}</select></label>
    <label class="px-dv-field"><span>상세 내용 (선택, 300자 이내)</span><textarea name="detail" rows="3" maxlength="300" placeholder="운영진이 확인할 구체적 사유를 적어 주십시오."></textarea></label>
    <div class="px-dv-dlg-foot"><button type="button" class="px-dv-btn-ghost" data-close>취소</button><button type="submit" class="px-dv-btn-primary">신고 접수</button></div>
  </form>`
  document.body.append(dlg)
  window.PXPop?.enhanceAll?.(dlg)
  const close = () => { dlg.remove(); trigger?.focus?.({ preventScroll: true }) }
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close() })
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault()
    const fd = new FormData(e.target)
    try {
      await api(`/api/posts/${encodeURIComponent(postId)}/report`, {
        method: 'POST',
        body: { commentId, reasonCode: String(fd.get('reasonCode') || 'other'), detail: String(fd.get('detail') || '').trim() },
      })
      toast('신고를 접수했습니다.')
      close()
    } catch (err) { toast(err.message) }
  })
  if (typeof dlg.showModal === 'function') dlg.showModal()
}

async function openCollectionDialog(postId, trigger = null) {
  let cols = []
  try { cols = (await api('/api/division/collections')).collections || [] } catch (err) { toast(err.message); return }
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-dialog'
  dlg.innerHTML = `<form class="px-dv-dlg-form" method="dialog">
    <div class="px-dv-dlg-head"><h2>스크랩 묶음에 담기</h2><button type="button" class="px-dv-icon-btn" data-close>${ico('x', 18)}</button></div>
    <div class="px-dv-col-checks">${cols.length ? cols.map(c => `<label class="px-dv-check-row"><input type="checkbox" name="col" value="${escHtml(c.id)}"><span>${escHtml(c.name)} (${c.itemCount || 0})</span></label>`).join('') : '<p class="px-dv-empty-line">만든 묶음이 없습니다. 아래에서 새 묶음을 바로 만드십시오.</p>'}</div>
    <label class="px-dv-field"><span>새 묶음 바로 만들기 (선택)</span><input type="text" name="newName" maxlength="24" placeholder="예: 5학년 수학 게임"></label>
    <div class="px-dv-dlg-foot"><button type="button" class="px-dv-btn-ghost" data-close>취소</button><button type="submit" class="px-dv-btn-primary">담기</button></div>
  </form>`
  document.body.append(dlg)
  const close = () => { dlg.remove(); trigger?.focus?.({ preventScroll: true }) }
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close() })
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault()
    const fd = new FormData(e.target)
    const ids = [...dlg.querySelectorAll('input[name="col"]:checked')].map(i => i.value)
    const newName = String(fd.get('newName') || '').trim()
    try {
      await api(`/api/posts/${encodeURIComponent(postId)}/react`, { method: 'PUT', body: { kind: 'bookmark' } })
      if (newName.length >= 2) {
        const created = await api('/api/division/collections', { method: 'POST', body: { name: newName } })
        if (created?.collection?.id) ids.push(created.collection.id)
      }
      for (const cid of ids) {
        await api(`/api/division/collections/${encodeURIComponent(cid)}`, { method: 'PATCH', body: { addPostId: postId } })
      }
      toast('스크랩 묶음에 담았습니다.')
      close()
    } catch (err) { toast(err.message) }
  })
  if (typeof dlg.showModal === 'function') dlg.showModal()
}

export async function mountBoardList(host, { tabId, filterSeg = '', signal }) {
  const isNotice = tabId === 'notice'
  const cats = isNotice ? NOTICE_CATS : FREE_CATS
  const user = currentUser()
  const f = parseFilterSeg(filterSeg)
  const viewPref = readViewPref(tabId, { layout: 'list', density: 'normal', pageSize: 20, preview: false, unsolvedOnly: false })
  const state = {
    q: f.q || '',
    cat: f.cat || '',
    scope: f.scope || 'text',
    sort: f.sort || 'new',
    page: Number(f.page) || 1,
    pref: viewPref,
  }

  host.innerHTML = `<div class="px-dv-wrap">
    <header class="px-dv-qhead">
      <div><h1>${isNotice ? '공지사항' : '자유 게시판'}</h1><p>${isNotice ? '운영진이 안내하는 공식 소식과 업데이트, 연수 일정입니다.' : '승인된 선생님들이 제작 질문과 수업 나눔을 편하게 주고받습니다.'}</p></div>
      <div class="px-dv-qacts">
        ${isNotice && user.roleRank >= 50 ? `<a class="px-dv-btn-ghost" href="#division/admin">${ico('shield', 15)}<span>운영 콘솔</span></a><a class="px-dv-btn-primary" href="#division/write/notice">${ico('pen-line', 15)}<span>공지 작성</span></a>` : ''}
        ${!isNotice && user.roleRank >= 10 ? `<a class="px-dv-btn-primary" href="#division/write/free">${ico('pen-line', 15)}<span>글쓰기</span></a>` : ''}
        ${!isNotice && user.signedIn && user.roleRank < 10 ? `<button type="button" class="px-dv-btn-soft" data-open-approval>승인 신청하기</button>` : ''}
      </div>
    </header>
    <div id="pxBoardBody" class="px-dv-stack"></div>
  </div>`

  const body = host.querySelector('#pxBoardBody')
  if (!isNotice && !user.signedIn) {
    saveTabFilter('free', { cat: state.cat, sort: state.sort })
    body.innerHTML = `<div class="px-dv-locked">${ico('lock', 28)}<h2>승인된 회원 선생님들의 자유 소통 공간입니다</h2><p>로그인 후 열람하실 수 있으며, 회원 승인을 받으시면 자유롭게 글을 작성하실 수 있습니다.</p><a class="px-dv-btn-primary" href="#mypage/profile">로그인하기</a></div>`
    return
  }

  body.innerHTML = `
    <div class="px-dv-strip" data-px-strip>
      <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" value="${escHtml(state.q)}" placeholder="${isNotice ? '공지 검색' : '자유 게시판 검색'}" aria-label="게시판 검색" data-bd-q></label>
      <button type="button" class="px-pop-trig${state.cat ? ' has-val' : ''}" data-bd-cat><span>${escHtml(state.cat ? dictLabel(cats, state.cat) : '말머리: 전체')}</span>${ico('chevron-down', 14)}</button>
      ${!isNotice ? `<button type="button" class="px-pop-trig" data-bd-scope><span>범위: ${escHtml(dictLabel(SEARCH_SCOPES, state.scope, '제목+내용'))}</span>${ico('chevron-down', 14)}</button>` : ''}
      <button type="button" class="px-dv-sreset" data-bd-reset${state.cat || state.q || (!isNotice && state.pref.unsolvedOnly) ? '' : ' hidden'}>${ico('rotate-ccw', 13)}<span>초기화</span></button>
      <div class="px-dv-sright">
        <button type="button" class="px-pop-trig" data-bd-sort><span>${state.sort === 'likes' ? '좋아요순' : state.sort === 'comments' ? '댓글 많은 순' : '최신순'}</span>${ico('chevron-down', 14)}</button>
        ${!isNotice ? `<button type="button" class="px-pop-trig" data-bd-view>${ico('settings-2', 14)}<span>보기</span>${ico('chevron-down', 14)}</button>` : ''}
      </div>
    </div>
    <div class="px-dv-resmeta" id="pxBdMeta"></div>
    <div id="pxBdList"></div>
    <div class="px-dv-pager" id="pxBdPager"></div>
  `

  const listEl = body.querySelector('#pxBdList')
  const metaEl = body.querySelector('#pxBdMeta')
  const pagerEl = body.querySelector('#pxBdPager')
  const resetBtn = body.querySelector('[data-bd-reset]')
  const hasFilter = () => Boolean(state.q || state.cat || (!isNotice && state.pref.unsolvedOnly))
  const syncReset = () => { if (resetBtn) resetBtn.hidden = !hasFilter() }

  const syncUrl = () => {
    syncReset()
    const seg = serializeFilterSeg({ q: state.q, cat: state.cat, scope: state.scope === 'text' ? '' : state.scope, sort: state.sort === 'new' ? '' : state.sort, page: state.page > 1 ? state.page : '' })
    try { history.replaceState(history.state, '', `#division/${tabId}` + (seg ? '/' + seg : '')) } catch {}
  }

  const load = async () => {
    syncReset()
    listEl.className = ''
    listEl.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>`
    try {
      const sp = new URLSearchParams({ board: tabId, page: String(state.page), limit: String(state.pref.pageSize || 20), sort: state.sort })
      if (state.q) { sp.set('q', state.q); sp.set('scope', state.scope) }
      if (state.cat) sp.set('category', state.cat)
      if (!isNotice && state.pref.unsolvedOnly) sp.set('unsolvedOnly', '1')
      const res = await api('/api/posts?' + sp.toString(), { signal })
      if (signal.aborted) return
      const items = res.items || []
      const total = res.total ?? items.length
      metaEl.innerHTML = `<span class="num">전체 ${total}건</span><span>${isNotice ? '운영자 이상이 작성한 공식 안내입니다' : '해결된 질문은 초록 배지로 표시됩니다'}</span>`
      if (!items.length) {
        const filtered = hasFilter()
        const spotKey = filtered ? 't2-empty-search' : 't2-creator-studio'
        const heading = filtered
          ? '조건에 맞는 글이 없습니다'
          : isNotice ? '아직 등록된 공지사항이 없습니다' : '아직 올라온 글이 없습니다'
        const desc = filtered
          ? '검색어나 말머리 필터를 초기화해 보십시오.'
          : isNotice ? '새로운 분과 소식과 업데이트, 연수 일정이 이곳에 게시됩니다.' : '게임 제작 중 궁금한 점이나 수업 나눔을 첫 글로 남겨 보십시오.'
        const cta = filtered
          ? '<button type="button" class="px-dv-btn-soft" data-bd-reset>조건 초기화</button>'
          : isNotice && user.roleRank >= 50
            ? '<a class="px-dv-btn-soft" href="#division/write/notice">첫 공지 작성하기</a>'
            : !isNotice && user.roleRank >= 10
              ? '<a class="px-dv-btn-soft" href="#division/write/free">첫 글 작성하기</a>'
              : ''
        listEl.className = ''
        listEl.innerHTML = emptyBoxHTML(spotKey, heading, desc, cta)
        pagerEl.innerHTML = ''
        return
      }
      listEl.className = `px-dv-list${state.pref.density === 'compact' ? ' is-compact' : ''}${state.pref.layout === 'card' ? ' is-cards' : ''}`
      listEl.innerHTML = items.map(it => {
        const pinned = (it.pinLevel || 0) >= 1 || it.isPinned
        const badge = it.acceptedCommentId
          ? `<span class="px-dv-badge is-ok" data-px-badge>${ico('check', 12)}해결됨</span>`
          : it.sourcePostId
            ? `<span class="px-dv-badge is-neutral" data-px-badge>운영진 선정</span>`
            : ''
        const metaParts = [dictLabel(cats, it.category), it.author?.nickname || it.author?.name || '', relTime(it.createdAt)].filter(Boolean).slice(0, 3)
        return `<a class="px-dv-lrow${pinned ? ' is-pinned' : ''}" href="#division/post/${escHtml(it.id)}" data-px-item>
          <div class="px-dv-lleft">
            ${pinned ? ico('pin', 14) : (it.isUnread ? '<span class="px-dv-unread-dot" aria-label="새 글"></span>' : '')}
            <div class="px-dv-lmain">
              <div class="px-dv-ltitle-line"><span class="px-dv-ltitle px-dv-ugc">${escHtml(it.title)}</span>${badge}</div>
              ${state.pref.preview && it.summary ? `<p class="px-dv-lprev px-dv-ugc">${escHtml(it.summary)}</p>` : ''}
              <div class="px-dv-lsub num" data-px-meta>${metaParts.map(p => `<span>${escHtml(p)}</span>`).join('')}</div>
            </div>
          </div>
          <div class="px-dv-lmetrics num">
            <span class="px-dv-metric" data-px-metric>${ico(isNotice ? 'eye' : 'heart', 14)} ${isNotice ? (it.viewCount || 0) : (it.likeCount || 0)}</span>
            <span class="px-dv-metric" data-px-metric>${ico('message-square', 14)} ${it.commentCount || 0}</span>
          </div>
        </a>`
      }).join('')
      const pages = Math.min(50, Math.max(1, Math.ceil(total / (state.pref.pageSize || 20))))
      pagerEl.innerHTML = pages > 1 ? Array.from({ length: Math.min(pages, 7) }, (_, i) => i + 1).map(n => `<button type="button" class="px-dv-pg num${n === state.page ? ' is-on' : ''}" data-pg="${n}">${n}</button>`).join('') : ''
    } catch (err) {
      if (err?.name !== 'AbortError') listEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  let qTimer = 0
  host.addEventListener('input', e => {
    if (!e.target.matches('[data-bd-q]')) return
    state.q = e.target.value.trim(); state.page = 1
    clearTimeout(qTimer); qTimer = setTimeout(() => { syncUrl(); load() }, 180)
  }, { signal })

  host.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.matches('[data-open-approval]')) { openApprovalDialog(b, () => { window.pathNow = ''; window.render?.() }); return }
    if (b.matches('[data-bd-cat]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '말머리', value: state.cat,
        items: [{ value: '', label: '전체' }, ...cats],
        onSelect(it) { state.cat = it.value; state.page = 1; b.querySelector('span').textContent = it.value ? it.label : '말머리: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load() },
      })
    } else if (b.matches('[data-bd-scope]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '검색 범위', value: state.scope,
        items: SEARCH_SCOPES,
        onSelect(it) { state.scope = it.value; b.querySelector('span').textContent = '범위: ' + it.label; syncUrl(); if (state.q) load() },
      })
    } else if (b.matches('[data-bd-sort]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '정렬 기준', align: 'end', value: state.sort,
        items: isNotice
          ? [{ value: 'new', label: '최신순' }, { value: 'old', label: '오래된 순' }]
          : [{ value: 'new', label: '최신순' }, { value: 'comments', label: '댓글 많은 순' }, { value: 'likes', label: '좋아요순' }],
        onSelect(it) { state.sort = it.value; state.page = 1; b.querySelector('span').textContent = it.label; syncUrl(); load() },
      })
    } else if (b.matches('[data-bd-view]')) {
      const defaults = { layout: 'list', density: 'normal', pageSize: 20, preview: false, unsolvedOnly: false }
      window.PXPop?.openViewSettings?.({
        trigger: b, title: '목록 보기 설정', align: 'end',
        groups: [
          { key: 'layout', label: '형태', options: [['list', '목록'], ['card', '카드']] },
          { key: 'density', label: '간격', options: [['normal', '기본'], ['compact', '촘촘']] },
          { key: 'pageSize', label: '한 쪽 글 수', options: [[20, '20'], [30, '30'], [50, '50']] },
        ],
        toggles: [
          { key: 'preview', label: '본문 1줄 미리보기', def: false },
          { key: 'unsolvedOnly', label: '해결 안 된 질문만', def: false },
        ],
        value: state.pref,
        defaults,
        onChange(nextPref) {
          state.pref = { ...defaults, ...nextPref, pageSize: Number(nextPref.pageSize) || 20 }
          saveViewPref(tabId, state.pref)
          state.page = 1
          load()
        },
      })
    } else if (b.matches('[data-bd-reset]')) {
      location.hash = 'division/' + tabId
    } else if (b.dataset.pg) {
      state.page = Number(b.dataset.pg) || 1; syncUrl(); load(); window.scrollTo(0, 0)
    }
  }, { signal })

  await load()
}

export async function mountPostDetail(host, { postId, commentId = '', signal }) {
  const user = currentUser()
  host.innerHTML = `<div class="px-dv-wrap"><div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div></div>`
  let data = null
  try {
    data = await api(`/api/posts/${encodeURIComponent(postId)}`, { signal })
  } catch (err) {
    if (err?.name !== 'AbortError') host.innerHTML = `<div class="px-dv-wrap"><p class="px-dv-empty-line">${escHtml(err.message)}</p><a class="px-dv-btn-ghost" href="#division">게임 분과로 돌아가기</a></div>`
    return
  }
  if (signal.aborted) return
  const post = data.post
  const tab = TAB_BY_BOARD[post.boardId] || { id: 'free', label: '자유 게시판' }

  // Update breadcrumb dynamically without extra API calls
  const crumbOl = document.querySelector('main > .px-crumb ol')
  if (crumbOl) {
    crumbOl.innerHTML = `<li data-from-end="3"><a href="#home">홈</a></li><li data-from-end="2">${ico('chevron-right', 16)}<a href="#division">게임 분과</a></li><li data-from-end="1">${ico('chevron-right', 16)}<a href="#division/${escHtml(tab.id)}">${escHtml(tab.label)}</a></li><li data-from-end="0">${ico('chevron-right', 16)}<span aria-current="page">${escHtml(post.title)}</span></li>`
  }

  // Mark notice read silently
  if (post.boardId === 'notice') {
    if (user.signedIn) api(`/api/posts/${encodeURIComponent(post.id)}/read`, { method: 'PUT', body: {} }).catch(() => {})
    else {
      try {
        const seen = JSON.parse(localStorage.getItem('px-division-notice-seen') || '[]')
        const next = [post.id, ...seen.filter(x => x !== post.id)].slice(0, 50)
        localStorage.setItem('px-division-notice-seen', JSON.stringify(next))
      } catch {}
    }
  }

  const game = post.game || null
  const tr = post.training || null
  const atts = (post.attachments || []).filter(a => a.kind !== 'thumb')
  const links = (tr?.links || (post.meta?.externalUrl ? [post.meta.externalUrl] : [])).map(safeExternalLinkMeta).filter(Boolean)
  const canEdit = Boolean(post.viewer?.canEdit)
  const canDelete = Boolean(post.viewer?.canDelete)
  const canAccept = Boolean(post.boardId === 'free' && post.category === 'question' && (post.author?.id === user.id || user.roleRank >= 50))

  host.innerHTML = `<article class="px-dv-wrap px-dv-detail">
    <header class="px-dv-dhead">
      <div class="px-dv-dtop">
        <a class="px-dv-back" href="#division/${escHtml(tab.id)}">${ico('chevron-left', 15)}<span>${escHtml(tab.label)}</span></a>
        <div class="px-dv-dtop-acts">
          ${canEdit ? `<a class="px-dv-btn-subtle" href="#division/edit/${escHtml(post.id)}">${ico('pen-line', 14)}<span>수정</span></a>` : ''}
          <button type="button" class="px-dv-icon-btn" aria-label="더보기 메뉴" data-detail-more>${ico('ellipsis', 18)}</button>
        </div>
      </div>
      <h1 class="px-dv-ugc">${escHtml(post.title)}</h1>
      <div class="px-dv-dmeta num">
        <a href="#division/studio/${escHtml(post.author?.id || '')}"><b>${escHtml(post.author?.nickname || post.author?.name || '선생님')}</b></a>
        ${post.author?.roleId === 'verified_teacher' ? '<span class="px-dv-badge is-ok">운영진 확인 교사</span>' : ''}
        <span>·</span><span>${escHtml(relTime(post.createdAt))}</span>
        ${post.contentEditedAt ? '<span>· 수정됨</span>' : ''}
        <span>· 조회 ${post.viewCount || 0}</span>
      </div>
    </header>

    ${post.sourcePost && post.sourcePost.canRead ? `<aside class="px-dv-quiet-notice"><span>운영진 선정 원문 참조 ·</span><a class="px-dv-text-link" href="#division/post/${escHtml(post.sourcePost.id)}">${escHtml(post.sourcePost.title)} ${ico('arrow-right', 13)}</a></aside>` : ''}

    ${game ? `<section class="px-dv-game-bar">
      <div class="px-dv-gb-info">
        <b>${escHtml(game.summary30 || post.title)}</b>
        <small>교실 안심 조건 5항목 확인 완료 · 이용 허락 ${escHtml(dictLabel(LICENSES, game.license, game.license || 'CC BY-NC 4.0'))}</small>
      </div>
      <div class="px-dv-gb-acts">
        ${game.externalUrl ? `<a class="px-dv-btn-primary" href="${escHtml(game.externalUrl)}" target="_blank" rel="noopener noreferrer nofollow ugc" data-launch-game="${escHtml(post.id)}">${ico('external-link', 15)}<span>새 탭에서 게임 실행</span></a>` : ''}
        <button type="button" class="px-dv-btn-ghost" data-broken-menu="${escHtml(post.id)}">${ico('link-horizontal-off', 14)}<span>실행이 안 되나요?</span></button>
      </div>
    </section>` : ''}

    <div class="px-dv-body" id="pxPostBody"></div>

    ${links.length ? `<section class="px-dv-links-sec">${links.map(m => `<a class="px-dv-link-card" href="${escHtml(m.url)}" target="_blank" rel="noopener noreferrer nofollow ugc"><span class="px-dv-lc-ic">${m.brand ? brandSvg(m.brand, 18) : ico('globe', 18)}</span><span class="px-dv-lc-txt"><b>${escHtml(m.name)} · ${escHtml(m.host)}</b><small>안전 외부 링크 · 새 탭에서 열립니다</small></span>${ico('external-link', 14)}</a>`).join('')}</section>` : ''}

    ${atts.length ? `<section class="px-dv-att-sec">
      <h2 class="num">첨부 파일 (${atts.length})</h2>
      <div class="px-dv-att-list">${atts.map(a => `<a class="px-dv-att-row" href="${escHtml(a.url)}" download="${escHtml(a.originalName)}">${ico(a.kind === 'image' ? 'image' : 'file-text', 16)}<span class="px-dv-att-name">${escHtml(a.originalName)}</span><span class="px-dv-att-sz num">${escHtml(formatBytes(a.sizeBytes))} · 받기 ${a.downloadCount || 0}</span>${ico('download', 15)}</a>`).join('')}</div>
    </section>` : ''}

    ${tr ? `<section class="px-dv-series-bar">
      ${tr.prev ? `<a class="px-dv-ser-nav" href="#division/post/${escHtml(tr.prev.id)}">${ico('chevron-left', 15)}<span><small>이전 회차</small><b>${escHtml(tr.prev.title)}</b></span></a>` : '<span></span>'}
      ${user.signedIn ? `<button type="button" class="px-dv-btn-soft${tr.completed ? ' is-done' : ''}" data-tr-done="${escHtml(post.id)}" aria-pressed="${Boolean(tr.completed)}">${ico('check', 15)}<span>${tr.completed ? '학습 완료됨' : '다 봤어요'}</span></button>` : ''}
      ${tr.next ? `<a class="px-dv-ser-nav is-next" href="#division/post/${escHtml(tr.next.id)}"><span><small>다음 회차</small><b>${escHtml(tr.next.title)}</b></span>${ico('chevron-right', 15)}</a>` : '<span></span>'}
    </section>` : ''}

    <div class="px-dv-react-bar">
      <button type="button" class="px-dv-react-btn num${post.viewer?.liked ? ' is-on' : ''}" aria-pressed="${Boolean(post.viewer?.liked)}" data-d-like>${ico('heart', 15)}<span>좋아요 ${post.likeCount || 0}</span></button>
      <button type="button" class="px-dv-react-btn${post.viewer?.bookmarked ? ' is-on' : ''}" aria-pressed="${Boolean(post.viewer?.bookmarked)}" data-d-bm>${ico(post.viewer?.bookmarked ? 'bookmark-check' : 'bookmark', 15)}<span>${post.viewer?.bookmarked ? '저장됨' : '스크랩'}</span></button>
      ${user.signedIn ? `<button type="button" class="px-dv-react-btn" data-d-col>${ico('folder-plus', 15)}<span>묶음 담기</span></button>` : ''}
      <button type="button" class="px-dv-react-btn" data-d-copy>${ico('copy', 15)}<span>링크 복사</span></button>
    </div>

    <section class="px-dv-comments" id="pxComments">
      <h2 class="num">댓글 <span data-c-cnt>${post.commentCount || 0}</span></h2>
      <div id="pxCommentList"></div>
      ${user.roleRank >= 10 && !post.isLocked ? `<form class="px-dv-cform" id="pxCommentForm"><textarea name="content" rows="3" maxlength="1000" required placeholder="수업 후기나 의견을 남겨 주십시오."></textarea><div class="px-dv-cform-foot"><button type="submit" class="px-dv-btn-primary">댓글 등록</button></div></form>` : `<p class="px-dv-info-line">${post.isLocked ? '댓글이 잠긴 게시글입니다.' : '승인 회원 이상만 댓글을 작성하실 수 있습니다.'}</p>`}
    </section>
  </article>`

  renderPostContent(host.querySelector('#pxPostBody'), post)

  const cListEl = host.querySelector('#pxCommentList')
  const loadComments = async () => {
    try {
      const qs = commentId ? '?around=' + encodeURIComponent(commentId) : '?limit=100'
      const res = await api(`/api/posts/${encodeURIComponent(post.id)}/comments${qs}`, { signal })
      if (signal.aborted) return
      const rows = res.items || []
      const parents = rows.filter(r => !r.parentId)
      const byParent = new Map()
      for (const r of rows.filter(r => r.parentId)) {
        const arr = byParent.get(r.parentId) || []
        arr.push(r)
        byParent.set(r.parentId, arr)
      }
      const renderComment = (c, isReply = false) => {
        const isDeleted = c.status === 'deleted'
        const isAccepted = post.acceptedCommentId === c.id
        const liked = Boolean(c.viewer?.liked)
        return `<div class="px-dv-comment${isReply ? ' is-reply' : ''}${isAccepted ? ' is-accepted' : ''}${commentId === c.id ? ' is-target' : ''}" id="comment-${escHtml(c.id)}" data-cid="${escHtml(c.id)}">
          <div class="px-dv-cm-head">
            <b>${isDeleted ? '삭제된 댓글' : escHtml(c.author?.nickname || c.author?.name || '선생님')}</b>
            ${isAccepted ? `<span class="px-dv-badge is-ok">${ico('check', 12)}채택된 답변</span>` : ''}
            <span class="num">${escHtml(relTime(c.createdAt))}${c.contentEditedAt ? ' · 수정됨' : ''}</span>
          </div>
          <p class="px-dv-cm-body px-dv-ugc">${isDeleted ? '삭제된 댓글입니다.' : escHtml(c.content)}</p>
          ${!isDeleted ? `<div class="px-dv-cm-acts num">
            ${user.roleRank >= 10 ? `<button type="button" class="${liked ? 'is-on' : ''}" data-c-like="${escHtml(c.id)}" aria-pressed="${liked}">${ico('heart', 13)} ${c.likeCount || 0}</button>` : ''}
            ${!isReply && user.roleRank >= 10 && !post.isLocked ? `<button type="button" data-c-reply="${escHtml(c.id)}">답글</button>` : ''}
            ${canAccept && !isReply ? `<button type="button" data-c-accept="${escHtml(c.id)}">${isAccepted ? '채택 해제' : '답변 채택'}</button>` : ''}
            ${c.viewer?.canDelete ? `<button type="button" data-c-del="${escHtml(c.id)}">삭제</button>` : ''}
          </div>` : ''}
        </div>`
      }
      cListEl.innerHTML = parents.length
        ? parents.map(p => renderComment(p, false) + (byParent.get(p.id) || []).map(r => renderComment(r, true)).join('')).join('')
        : '<p class="px-dv-empty-line">아직 댓글이 없습니다. 첫 의견을 남겨 보십시오.</p>'

      if (commentId) {
        const target = cListEl.querySelector(`#comment-${CSS.escape(commentId)}`)
        if (target) {
          target.scrollIntoView({ block: 'center' })
          setTimeout(() => target.classList.remove('is-target'), 2400)
        } else {
          toast('요청하신 댓글을 찾지 못했습니다.')
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') cListEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  host.querySelector('#pxCommentForm')?.addEventListener('submit', async e => {
    e.preventDefault()
    const ta = e.target.querySelector('textarea')
    const content = ta.value.trim()
    if (!content) return
    try {
      await api(`/api/posts/${encodeURIComponent(post.id)}/comments`, { method: 'POST', body: { content, requestId: uid() } })
      ta.value = ''
      post.commentCount = (post.commentCount || 0) + 1
      host.querySelector('[data-c-cnt]').textContent = String(post.commentCount)
      await loadComments()
    } catch (err) { toast(err.message) }
  }, { signal })

  host.addEventListener('click', async e => {
    const b = e.target.closest('button, a')
    if (!b) return
    if (b.dataset.launchGame) {
      api(`/api/posts/${encodeURIComponent(b.dataset.launchGame)}/launch`, { method: 'POST', body: {} }).catch(() => {})
      return
    }
    if (b.matches('[data-d-like]')) {
      const next = b.getAttribute('aria-pressed') !== 'true'
      try {
        const res = await api(`/api/posts/${encodeURIComponent(post.id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'like' } })
        post.likeCount = res.likeCount ?? (post.likeCount + (next ? 1 : -1))
        b.setAttribute('aria-pressed', String(next)); b.classList.toggle('is-on', next)
        b.querySelector('span').textContent = `좋아요 ${post.likeCount}`
      } catch (err) { toast(err.message) }
    } else if (b.matches('[data-d-bm]')) {
      const next = b.getAttribute('aria-pressed') !== 'true'
      try {
        await api(`/api/posts/${encodeURIComponent(post.id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'bookmark' } })
        b.setAttribute('aria-pressed', String(next)); b.classList.toggle('is-on', next)
        b.innerHTML = `${ico(next ? 'bookmark-check' : 'bookmark', 15)}<span>${next ? '저장됨' : '스크랩'}</span>`
        toast(next ? '분과 스크랩에 저장했습니다.' : '스크랩을 해제했습니다.')
      } catch (err) { toast(err.message) }
    } else if (b.matches('[data-d-col]')) {
      openCollectionDialog(post.id, b)
    } else if (b.matches('[data-d-copy]')) {
      try { await navigator.clipboard.writeText(location.href); toast('글 주소를 복사했습니다.') } catch { toast('주소창에서 복사해 주십시오.') }
    } else if (b.dataset.trDone) {
      const next = b.getAttribute('aria-pressed') !== 'true'
      try {
        await api(`/api/posts/${encodeURIComponent(post.id)}/progress`, { method: next ? 'PUT' : 'DELETE', body: {} })
        b.setAttribute('aria-pressed', String(next)); b.classList.toggle('is-done', next)
        b.querySelector('span').textContent = next ? '학습 완료됨' : '다 봤어요'
        toast(next ? '이 회차를 완료로 기록했습니다.' : '완료 표시를 해제했습니다.')
      } catch (err) { toast(err.message) }
    } else if (b.dataset.brokenMenu) {
      window.PXPop?.open?.({
        trigger: b, kind: 'menu', label: '실행 문제 빠른 제보', align: 'end', width: 268,
        items: [
          { icon: 'link-horizontal-off', label: '링크가 열리지 않음', desc: '404·접속 불가·빈 화면', value: 'dead' },
          { icon: 'lock', label: '학생 로그인을 요구함', desc: '교실 안심 조건과 다름', value: 'login_required' },
          { icon: 'info', label: '광고·결제 요소가 있음', desc: '외부 광고·유료 결제 유도', value: 'ads_payment' },
          { sep: true },
          { icon: 'flag', label: '유해·저작권 신고', desc: '운영진 신고 절차로 이동', danger: true, value: 'report' },
        ],
        async onSelect(it) {
          if (it.value === 'report') { openReportDialog(post.id, null, b); return }
          try {
            await api(`/api/posts/${encodeURIComponent(post.id)}/link-reports`, { method: 'POST', body: { reason: it.value } })
            toast('실행 문제 제보를 접수했습니다.')
          } catch (err) { toast(err.message) }
        },
      })
    } else if (b.matches('[data-detail-more]')) {
      const items = [{ icon: 'copy', label: '링크 복사', value: 'copy' }]
      if (user.roleRank >= 50 && post.boardId !== 'notice') items.push({ icon: 'pin', label: '공지로 올리기 (원문 참조)', value: 'promote' })
      if (user.signedIn) items.push({ icon: 'flag', label: '신고하기', value: 'report' })
      if (canDelete) items.push({ sep: true }, { icon: 'trash', label: '삭제하기', danger: true, value: 'delete' })
      window.PXPop?.open?.({
        trigger: b, kind: 'menu', label: '게시글 작업', align: 'end', items,
        async onSelect(it) {
          if (it.value === 'copy') { try { await navigator.clipboard.writeText(location.href); toast('링크를 복사했습니다.') } catch {} }
          else if (it.value === 'promote') location.hash = `division/write/notice/source=${encodeURIComponent(post.id)}`
          else if (it.value === 'report') openReportDialog(post.id, null, b)
          else if (it.value === 'delete') {
            try { await api(`/api/posts/${encodeURIComponent(post.id)}`, { method: 'DELETE' }); toast('게시글을 삭제했습니다.'); location.hash = 'division/' + tab.id }
            catch (err) { toast(err.message) }
          }
        },
      })
    } else if (b.dataset.cLike) {
      const cid = b.dataset.cLike
      const next = b.getAttribute('aria-pressed') !== 'true'
      try { await api(`/api/posts/${encodeURIComponent(post.id)}/comments/${encodeURIComponent(cid)}/like`, { method: next ? 'PUT' : 'DELETE', body: {} }); loadComments() }
      catch (err) { toast(err.message) }
    } else if (b.dataset.cAccept) {
      const cid = b.dataset.cAccept
      const remove = post.acceptedCommentId === cid
      try {
        await api(`/api/posts/${encodeURIComponent(post.id)}/accepted-answer`, { method: remove ? 'DELETE' : 'PUT', body: remove ? undefined : { commentId: cid } })
        post.acceptedCommentId = remove ? null : cid
        toast(remove ? '답변 채택을 해제했습니다.' : '질문 해결 답변으로 채택했습니다.')
        loadComments()
      } catch (err) { toast(err.message) }
    } else if (b.dataset.cDel) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '다시 누르면 삭제'; return }
      try { await api(`/api/posts/${encodeURIComponent(post.id)}/comments/${encodeURIComponent(b.dataset.cDel)}`, { method: 'DELETE' }); loadComments() }
      catch (err) { toast(err.message) }
    } else if (b.dataset.cReply) {
      const pid = b.dataset.cReply
      const box = cListEl.querySelector(`#comment-${CSS.escape(pid)}`)
      if (!box || box.querySelector('.px-dv-rep-form')) return
      const rf = document.createElement('form')
      rf.className = 'px-dv-rep-form'
      rf.innerHTML = '<input type="text" name="content" maxlength="500" required placeholder="답글을 입력하십시오"><button type="submit">답글 등록</button>'
      box.append(rf)
      rf.querySelector('input').focus()
      rf.addEventListener('submit', async ev => {
        ev.preventDefault()
        const text = rf.querySelector('input').value.trim()
        if (!text) return
        try { await api(`/api/posts/${encodeURIComponent(post.id)}/comments`, { method: 'POST', body: { parentId: pid, content: text, requestId: uid() } }); loadComments() }
        catch (err) { toast(err.message) }
      })
    }
  }, { signal })

  await loadComments()
}

export async function mountSearch(host, { query = '', signal }) {
  const q = decodeURIComponent(query || '').trim()
  host.innerHTML = `<div class="px-dv-wrap">
    <header class="px-dv-qhead"><div><h1>분과 통합 검색</h1><p>열람 권한이 있는 공지·자유·아이디어·연수·게임을 한 번에 찾습니다.</p></div></header>
    <div class="px-dv-strip" data-px-strip>
      <label class="px-dv-ssearch is-wide">${ico('search', 14)}<input type="search" value="${escHtml(q)}" placeholder="2자 이상 검색어 입력" aria-label="분과 통합 검색" data-ds-q></label>
      <button type="button" class="px-dv-btn-primary" data-ds-go>검색</button>
    </div>
    <div id="pxSearchRes"></div>
  </div>`
  const resEl = host.querySelector('#pxSearchRes')
  const runSearch = async term => {
    if (term.length < 2) { resEl.innerHTML = '<p class="px-dv-empty-line">검색어를 2자 이상 입력해 주십시오.</p>'; return }
    resEl.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>`
    try {
      const data = await api('/api/division/search?q=' + encodeURIComponent(term), { signal })
      if (signal.aborted) return
      const items = data.items || []
      if (!items.length) {
        resEl.innerHTML = emptyBoxHTML('t2-empty-search', `“${term}”에 해당하는 분과 글이 없습니다`, '다른 키워드나 짧은 단어로 다시 찾아 보십시오.')
        return
      }
      resEl.innerHTML = items.map(it => `<a class="px-dv-lrow" href="#division/post/${escHtml(it.id)}" data-px-item><div class="px-dv-lmain"><span class="px-dv-ltitle px-dv-ugc">${escHtml(it.title)}</span><div class="px-dv-lsub num" data-px-meta><span>${escHtml(it.boardName || '')}</span><span>${escHtml(it.author?.nickname || '')}</span><span>${escHtml(relTime(it.createdAt))}</span></div></div></a>`).join('')
    } catch (err) {
      if (err?.name !== 'AbortError') resEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }
  const go = () => {
    const val = host.querySelector('[data-ds-q]').value.trim()
    try { history.replaceState(history.state, '', '#division/search/' + encodeURIComponent(val)) } catch {}
    runSearch(val)
  }
  host.querySelector('[data-ds-go]').addEventListener('click', go, { signal })
  host.querySelector('[data-ds-q]').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go() } }, { signal })
  if (q) await runSearch(q)
}
