// 공개 제작자 작업실 (#division/studio/:id) · 내 자료함 (#division/me · 일괄 50건 + 10초 되돌리기) · 스크랩 묶음 (#saved/division 공유)
import {
  api, currentUser, escHtml, ico, relTime, formatGradeSummary, dictLabel,
  GENRES, safeExternalLinkMeta, brandSvg, toast, uid, emptyBoxHTML,
} from './api.js'
import { autoGameThumbDataUri } from './upload.js'

const STATUS_OPTS = [
  { value: '', label: '전체 상태' },
  { value: 'published', label: '공개' },
  { value: 'draft', label: '초안' },
  { value: 'review_pending', label: '심사 중' },
  { value: 'review_rejected', label: '반려됨' },
  { value: 'hidden', label: '숨김' },
]

function statusBadgeHTML(it) {
  if (it.reviewStatus === 'rejected') return '<span class="px-dv-badge is-danger" data-px-badge>반려됨</span>'
  if (it.reviewStatus === 'pending') return '<span class="px-dv-badge is-warn" data-px-badge>심사 중</span>'
  if (it.status === 'draft') return '<span class="px-dv-badge is-neutral" data-px-badge>초안</span>'
  if (it.status === 'hidden') return '<span class="px-dv-badge is-neutral" data-px-badge>숨김</span>'
  if (it.isLegacy) return '<span class="px-dv-badge is-neutral" data-px-badge>분류 보완</span>'
  return ''
}

export async function mountStudio(host, { userId, signal }) {
  host.innerHTML = `<div class="px-dv-wrap"><div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div></div>`
  let data = null
  try {
    data = await api(`/api/division/studios/${encodeURIComponent(userId)}`, { signal })
  } catch (err) {
    if (err?.name !== 'AbortError') host.innerHTML = `<div class="px-dv-wrap"><p class="px-dv-empty-line">${escHtml(err.message)}</p></div>`
    return
  }
  if (signal.aborted) return
  const st = data.studio || {}
  const featured = data.featured || []
  const games = data.games || []
  const links = (st.links || []).map(safeExternalLinkMeta).filter(Boolean).slice(0, 4)

  host.innerHTML = `<div class="px-dv-wrap">
    <section class="px-dv-studio-head">
      <div class="px-dv-st-av">${escHtml((st.nickname || st.name || '선').slice(0, 1))}</div>
      <div class="px-dv-st-info">
        <h1>${escHtml(st.nickname || st.name || '제작자')}의 작업실</h1>
        <p class="px-dv-ugc">${escHtml(st.bio || '교실에서 바로 쓰는 수업 게임을 만들고 아카이빙합니다.')}</p>
        <div class="px-dv-st-meta num">
          <span>공개 게임 ${games.length}</span>
          <span>누적 북마크 ${st.totalBookmarks || 0}</span>
          ${links.map(l => `<a href="${escHtml(l.url)}" target="_blank" rel="noopener noreferrer nofollow ugc">${l.brand ? brandSvg(l.brand, 14) : ico('globe', 14)}<span>${escHtml(l.name)}</span></a>`).join('')}
        </div>
      </div>
      <button type="button" class="px-dv-btn-ghost" data-copy-studio>${ico('copy', 14)}<span>작업실 주소 복사</span></button>
    </section>

    ${featured.length ? `<section class="px-dv-sec">
      <div class="px-dv-sechead"><h2>대표 작품 아카이브</h2><span class="px-dv-sec-hint num">${featured.length} / 3 고정</span></div>
      <div class="px-dv-ggrid is-three">${featured.map(g => {
        const thumb = g.thumbUrl || autoGameThumbDataUri(g.title, dictLabel(GENRES, g.genre), formatGradeSummary(g.grades, g.levels))
        return `<article class="px-dv-gcard" data-px-item>
          <a class="px-dv-gthumb" href="#division/post/${escHtml(g.id)}"><img src="${escHtml(thumb)}" alt="" loading="lazy" width="600" height="375"></a>
          <div class="px-dv-ghead"><a class="px-dv-gtitle px-dv-ugc" href="#division/post/${escHtml(g.id)}">${escHtml(g.title)}</a></div>
          <div class="px-dv-gmeta" data-px-meta><span>${escHtml(formatGradeSummary(g.grades, g.levels) || '공통')}</span><span>${escHtml(dictLabel(GENRES, g.genre, '게임'))}</span></div>
        </article>`
      }).join('')}</div>
    </section>` : ''}

    <section class="px-dv-sec">
      <div class="px-dv-sechead"><h2>전체 공개 작품</h2><span class="px-dv-sec-hint num">${games.length}개</span></div>
      ${games.length ? `<div class="px-dv-ggrid is-three">${games.map(g => {
        const thumb = g.thumbUrl || autoGameThumbDataUri(g.title, dictLabel(GENRES, g.genre), formatGradeSummary(g.grades, g.levels))
        return `<article class="px-dv-gcard" data-px-item>
          <a class="px-dv-gthumb" href="#division/post/${escHtml(g.id)}"><img src="${escHtml(thumb)}" alt="" loading="lazy" width="600" height="375"></a>
          <div class="px-dv-ghead"><a class="px-dv-gtitle px-dv-ugc" href="#division/post/${escHtml(g.id)}">${escHtml(g.title)}</a></div>
          <div class="px-dv-gmeta" data-px-meta><span>${escHtml(formatGradeSummary(g.grades, g.levels) || '공통')}</span><span>${escHtml(dictLabel(GENRES, g.genre, '게임'))}</span></div>
        </article>`
      }).join('')}</div>` : '<p class="px-dv-empty-line">아직 공개된 작품이 없습니다.</p>'}
    </section>
  </div>`

  host.querySelector('[data-copy-studio]')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); toast('작업실 주소를 복사했습니다.') }
    catch { toast('브라우저 주소창에서 주소를 복사해 주십시오.') }
  }, { signal })
}

export async function mountBookmarksView(host, { signal } = {}) {
  const user = currentUser()
  if (!user.signedIn) {
    host.innerHTML = `<div class="px-dv-empty"><h3>로그인이 필요합니다</h3><p>로그인하면 분과 스크랩과 커스텀 묶음을 기기 간 이어서 관리하실 수 있습니다.</p><a class="px-dv-btn-primary" href="#mypage/profile">로그인하기</a></div>`
    return
  }
  host.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div></div>`
  let activeCol = ''
  const load = async () => {
    try {
      const [colRes, bmRes] = await Promise.all([
        api('/api/division/collections', { signal }),
        api('/api/division/bookmarks' + (activeCol ? '?collectionId=' + encodeURIComponent(activeCol) : ''), { signal }),
      ])
      if (signal?.aborted) return
      const cols = colRes.collections || []
      const items = bmRes.items || []
      host.innerHTML = `<div class="px-dv-bm-layout">
        <aside class="px-dv-bm-rail">
          <div class="px-dv-bm-rhead"><b>스크랩 묶음 (${cols.length}/20)</b><button type="button" class="px-dv-text-link" data-new-col>+ 새 묶음</button></div>
          <button type="button" class="px-dv-bm-folder${!activeCol ? ' is-on' : ''}" data-pick-col=""><span>전체 스크랩</span><em class="num">${bmRes.total ?? items.length}</em></button>
          ${cols.map(c => `<div class="px-dv-bm-frow"><button type="button" class="px-dv-bm-folder${activeCol === c.id ? ' is-on' : ''}" data-pick-col="${escHtml(c.id)}"><span>${escHtml(c.name)}</span><em class="num">${c.itemCount || 0}</em></button><button type="button" class="px-dv-icon-btn" aria-label="묶음 삭제" data-del-col="${escHtml(c.id)}">${ico('x', 13)}</button></div>`).join('')}
        </aside>
        <div class="px-dv-bm-list">
          ${items.length ? items.map(it => it.unavailable
            ? `<div class="px-dv-lrow is-muted" data-px-item><div class="px-dv-lmain"><span class="px-dv-ltitle">볼 수 없는 항목 (삭제되거나 비공개 전환됨)</span></div><button type="button" class="px-dv-btn-subtle" data-unbm="${escHtml(it.postId)}">목록에서 빼기</button></div>`
            : `<div class="px-dv-lrow" data-px-item><div class="px-dv-lmain"><a class="px-dv-ltitle px-dv-ugc" href="#division/post/${escHtml(it.id)}">${escHtml(it.title)}</a><div class="px-dv-lsub" data-px-meta><span>${escHtml(it.boardName || '')}</span><span>${escHtml(it.author?.nickname || '')}</span><span class="num">${escHtml(relTime(it.bookmarkedAt || it.createdAt))}</span></div></div><button type="button" class="px-dv-btn-subtle" data-unbm="${escHtml(it.id)}">해제</button></div>`
          ).join('') : emptyBoxHTML('t2-empty-saved', '아직 스크랩한 분과 자료가 없습니다', '마음에 드는 게임이나 연수 자료의 책갈피를 눌러 모아 두십시오.')}
        </div>
      </div>`
    } catch (err) {
      if (err?.name !== 'AbortError') host.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  host.addEventListener('click', async e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.pickCol != null) { activeCol = b.dataset.pickCol; load(); return }
    if (b.matches('[data-new-col]')) {
      const dlg = document.createElement('dialog')
      dlg.className = 'px-dv-dialog'
      dlg.innerHTML = `<form class="px-dv-dlg-form" method="dialog"><div class="px-dv-dlg-head"><h2>새 스크랩 묶음</h2><button type="button" class="px-dv-icon-btn" data-close>${ico('x', 18)}</button></div><label class="px-dv-field"><span>묶음 이름 (2~24자)</span><input type="text" name="name" required minlength="2" maxlength="24" placeholder="예: 초등 수학 수업"></label><div class="px-dv-dlg-foot"><button type="button" class="px-dv-btn-ghost" data-close>취소</button><button type="submit" class="px-dv-btn-primary">만들기</button></div></form>`
      document.body.append(dlg)
      dlg.addEventListener('click', ev => { if (ev.target === dlg || ev.target.closest('[data-close]')) dlg.remove() })
      dlg.querySelector('form').addEventListener('submit', async ev => {
        ev.preventDefault()
        const name = String(new FormData(ev.target).get('name') || '').trim()
        try { await api('/api/division/collections', { method: 'POST', body: { name } }); dlg.remove(); toast('새 묶음을 만들었습니다.'); load() }
        catch (err) { toast(err.message) }
      })
      if (typeof dlg.showModal === 'function') dlg.showModal()
      return
    }
    if (b.dataset.delCol) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; toast('묶음을 삭제하려면 한 번 더 누르십시오.'); return }
      try { await api(`/api/division/collections/${encodeURIComponent(b.dataset.delCol)}`, { method: 'DELETE' }); if (activeCol === b.dataset.delCol) activeCol = ''; load() }
      catch (err) { toast(err.message) }
      return
    }
    if (b.dataset.unbm) {
      try { await api(`/api/posts/${encodeURIComponent(b.dataset.unbm)}/react`, { method: 'DELETE', body: { kind: 'bookmark' } }); load() }
      catch (err) { toast(err.message) }
    }
  }, { signal })

  await load()
}

export async function mountMe(host, { subtab = 'games', signal }) {
  const user = currentUser()
  if (!user.signedIn) {
    host.innerHTML = `<div class="px-dv-wrap"><div class="px-dv-locked">${ico('lock', 28)}<h2>로그인이 필요합니다</h2><p>내 게임과 초안, 스크랩 묶음을 관리하려면 로그인해 주십시오.</p><a class="px-dv-btn-primary" href="#mypage/profile">로그인하기</a></div></div>`
    return
  }
  const tab = ['games', 'ideas', 'posts', 'bookmarks'].includes(subtab) ? subtab : 'games'
  const state = { q: '', status: '', items: [], selected: new Set(), undoToken: null, undoTimer: 0 }

  host.innerHTML = `<div class="px-dv-wrap">
    <header class="px-dv-qhead">
      <div><h1>내 자료함</h1><p>내 게임과 초안, 심사 현황, 스크랩 묶음을 한 번에 관리합니다.</p></div>
      <div class="px-dv-qacts">
        <a class="px-dv-btn-ghost" href="#division/studio/${escHtml(user.id)}">${ico('external-link', 14)}<span>내 공개 작업실</span></a>
        ${user.roleRank >= 10 ? `<a class="px-dv-btn-primary" href="#division/write/games">${ico('plus', 15)}<span>새 게임 등록</span></a>` : ''}
      </div>
    </header>
    <div class="px-dv-seg" role="tablist" aria-label="내 자료함 분류">
      <a role="tab" aria-selected="${tab === 'games'}" href="#division/me/games">내 게임</a>
      <a role="tab" aria-selected="${tab === 'ideas'}" href="#division/me/ideas">아이디어</a>
      <a role="tab" aria-selected="${tab === 'posts'}" href="#division/me/posts">내 글·연수</a>
      <a role="tab" aria-selected="${tab === 'bookmarks'}" href="#division/me/bookmarks">스크랩 묶음</a>
    </div>
    <div id="pxMeBody" class="px-dv-stack"></div>
  </div>`

  const body = host.querySelector('#pxMeBody')
  if (tab === 'bookmarks') { await mountBookmarksView(body, { signal }); return }

  body.innerHTML = `
    <div class="px-dv-strip" id="pxMeStrip" data-px-strip>
      <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" placeholder="제목 검색" aria-label="내 자료 검색" data-me-q></label>
      <button type="button" class="px-pop-trig" data-me-status><span>상태: 전체</span>${ico('chevron-down', 14)}</button>
      <div class="px-dv-sright">
        ${tab === 'games' ? `<button type="button" class="px-dv-btn-ghost" data-edit-featured>대표작 3개 지정</button>` : ''}
      </div>
    </div>
    <div class="px-dv-batch-bar" id="pxMeBatch" hidden></div>
    <div id="pxMeList"></div>
    <div id="pxMeUndo" class="px-dv-undo-slot" role="status" aria-live="polite"></div>
  `
  const listEl = body.querySelector('#pxMeList')
  const batchEl = body.querySelector('#pxMeBatch')
  const stripEl = body.querySelector('#pxMeStrip')
  const undoEl = body.querySelector('#pxMeUndo')

  const drawBatchBar = () => {
    const n = state.selected.size
    batchEl.hidden = n === 0
    stripEl.hidden = n > 0
    if (!n) return
    batchEl.innerHTML = `<span class="num">${n}개 선택됨</span><div class="px-dv-batch-acts"><button type="button" class="px-dv-btn-subtle" data-batch="hide">숨기기</button><button type="button" class="px-dv-btn-subtle" data-batch="publish">공개</button><button type="button" class="px-dv-btn-subtle is-danger" data-batch="delete">삭제</button><button type="button" class="px-dv-text-link" data-batch-clear>선택 해제</button></div>`
  }

  const drawList = () => {
    drawBatchBar()
    if (!state.items.length) {
      const filtered = Boolean(state.q || state.status)
      const emptyCopy = {
        games: ['아직 등록한 수업 게임이 없습니다', '첫 수업 게임을 올려 교실 자료를 아카이빙해 보십시오.', user.roleRank >= 10 ? '<a class="px-dv-btn-soft" href="#division/write/games">새 게임 등록</a>' : ''],
        ideas: ['아직 남긴 아이디어가 없습니다', '아이디어 공유 탭에서 수업 게임 아이디어를 남겨 보십시오.', '<a class="px-dv-btn-soft" href="#division/ideas">아이디어 공유 열기</a>'],
        posts: ['아직 작성한 글이나 연수 자료가 없습니다', '자유 게시판이나 연수 자료에 첫 글을 올려 보십시오.', user.roleRank >= 10 ? '<a class="px-dv-btn-soft" href="#division/write/free">자유 게시판 글쓰기</a>' : ''],
      }[tab] || ['표시할 자료가 없습니다', '새 콘텐츠를 등록해 보십시오.', '']
      listEl.innerHTML = emptyBoxHTML(
        filtered ? 't2-empty-search' : 't2-creator-studio',
        filtered ? '조건에 맞는 자료가 없습니다' : emptyCopy[0],
        filtered ? '검색어나 상태 필터를 초기화해 보십시오.' : emptyCopy[1],
        filtered ? '<button type="button" class="px-dv-btn-soft" data-me-reset>조건 초기화</button>' : emptyCopy[2],
      )
      return
    }
    listEl.innerHTML = state.items.map(it => {
      const checked = state.selected.has(it.id)
      const action = it.reviewStatus === 'rejected'
        ? `<a class="px-dv-btn-soft" href="#division/edit/${escHtml(it.id)}">고쳐서 다시 내기</a>`
        : it.isLegacy
          ? `<a class="px-dv-text-link" href="#division/edit/${escHtml(it.id)}">분류 보완</a>`
          : `<a class="px-dv-text-link" href="#division/edit/${escHtml(it.id)}">${it.status === 'draft' ? '이어 쓰기' : '수정'}</a>`
      const sub = it.reviewStatus === 'rejected' && it.reviewNote
        ? `반려 사유: ${it.reviewNote}`
        : `${it.boardName || ''} · ${relTime(it.updatedAt || it.createdAt)}`
      return `<div class="px-dv-lrow${checked ? ' is-sel' : ''}" data-px-item>
        <label class="px-dv-sel-chk"><input type="checkbox" data-sel-id="${escHtml(it.id)}"${checked ? ' checked' : ''} aria-label="${escHtml(it.title)} 선택"></label>
        <div class="px-dv-lmain">
          <div class="px-dv-ltitle-line"><a class="px-dv-ltitle px-dv-ugc" href="#division/post/${escHtml(it.id)}">${escHtml(it.title)}</a>${statusBadgeHTML(it)}</div>
          <div class="px-dv-lsub num">${escHtml(sub)}</div>
        </div>
        <div class="px-dv-lacts">${action}</div>
      </div>`
    }).join('')
  }

  const load = async () => {
    listEl.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>`
    try {
      const sp = new URLSearchParams({ tab })
      if (state.q) sp.set('q', state.q)
      if (state.status) sp.set('status', state.status)
      const res = await api('/api/division/me?' + sp.toString(), { signal })
      if (signal.aborted) return
      state.items = res.items || []
      state.selected.clear()
      drawList()
    } catch (err) {
      if (err?.name !== 'AbortError') listEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  let qTimer = 0
  body.addEventListener('input', e => {
    if (!e.target.matches('[data-me-q]')) return
    state.q = e.target.value.trim()
    clearTimeout(qTimer); qTimer = setTimeout(load, 180)
  }, { signal })

  body.addEventListener('change', e => {
    const id = e.target.dataset?.selId
    if (!id) return
    if (e.target.checked) { if (state.selected.size < 50) state.selected.add(id); else { e.target.checked = false; toast('한 번에 최대 50개까지 선택하실 수 있습니다.') } }
    else state.selected.delete(id)
    drawBatchBar()
  }, { signal })

  body.addEventListener('click', async e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.matches('[data-me-reset]')) {
      state.q = ''; state.status = ''
      const inp = body.querySelector('[data-me-q]'); if (inp) inp.value = ''
      const stBtn = body.querySelector('[data-me-status]')
      if (stBtn) { stBtn.querySelector('span').textContent = '상태: 전체'; stBtn.classList.remove('has-val') }
      load()
      return
    }
    if (b.matches('[data-me-status]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '상태 필터', value: state.status,
        items: STATUS_OPTS,
        onSelect(it) { state.status = it.value; b.querySelector('span').textContent = it.value ? it.label : '상태: 전체'; b.classList.toggle('has-val', Boolean(it.value)); load() },
      })
      return
    }
    if (b.matches('[data-batch-clear]')) { state.selected.clear(); drawList(); return }
    if (b.dataset.batch) {
      const action = b.dataset.batch
      const items = [...state.selected].map(id => {
        const found = state.items.find(x => x.id === id)
        return { id, expectedVersion: found?.version || 1 }
      })
      try {
        const res = await api('/api/division/me/batch', { method: 'POST', body: { action, items, requestId: uid() } })
        const okCount = (res.succeeded || []).length
        const skipCount = (res.skipped || []).length
        toast(`${okCount}건 처리했습니다.${skipCount ? ` (${skipCount}건 제외)` : ''}`)
        if (action === 'delete' && okCount > 0) {
          const ids = res.succeeded
          clearTimeout(state.undoTimer)
          undoEl.innerHTML = `<div class="px-dv-undo-toast"><span>${okCount}건을 삭제했습니다.</span><button type="button" data-undo-del="${escHtml(ids.join(','))}">되돌리기 (10초)</button></div>`
          state.undoTimer = setTimeout(() => { undoEl.innerHTML = '' }, 10000)
        }
        await load()
      } catch (err) { toast(err.message) }
      return
    }
    if (b.dataset.undoDel) {
      clearTimeout(state.undoTimer)
      const postIds = b.dataset.undoDel.split(',').filter(Boolean)
      try {
        await api('/api/division/me/undo', { method: 'POST', body: { postIds } })
        undoEl.innerHTML = ''
        toast('삭제를 되돌렸습니다.')
        await load()
      } catch (err) { undoEl.innerHTML = ''; toast(err.message) }
      return
    }
    if (b.matches('[data-edit-featured]')) {
      const published = state.items.filter(x => x.status === 'published')
      const dlg = document.createElement('dialog')
      dlg.className = 'px-dv-dialog'
      dlg.innerHTML = `<form class="px-dv-dlg-form" method="dialog"><div class="px-dv-dlg-head"><h2>대표 작품 3개 지정</h2><button type="button" class="px-dv-icon-btn" data-close>${ico('x', 18)}</button></div><p class="px-dv-dlg-desc">공개 제작자 작업실 상단에 고정할 대표 게임을 최대 3개까지 고릅니다.</p><div class="px-dv-feat-list">${published.length ? published.map(g => `<label class="px-dv-check-row"><input type="checkbox" name="feat" value="${escHtml(g.id)}"><span>${escHtml(g.title)}</span></label>`).join('') : '<p class="px-dv-empty-line">공개된 게임이 없습니다.</p>'}</div><div class="px-dv-dlg-foot"><button type="button" class="px-dv-btn-ghost" data-close>취소</button><button type="submit" class="px-dv-btn-primary">저장</button></div></form>`
      document.body.append(dlg)
      dlg.addEventListener('click', ev => { if (ev.target === dlg || ev.target.closest('[data-close]')) dlg.remove() })
      dlg.querySelector('form').addEventListener('submit', async ev => {
        ev.preventDefault()
        const picks = [...dlg.querySelectorAll('input[name="feat"]:checked')].map(i => i.value).slice(0, 3)
        try {
          await api('/api/division/me/features', { method: 'PUT', body: { postIds: picks } })
          dlg.remove()
          toast('대표 작품 순서를 저장했습니다.')
        } catch (err) { toast(err.message) }
      })
      if (typeof dlg.showModal === 'function') dlg.showModal()
    }
  }, { signal })

  await load()
}
