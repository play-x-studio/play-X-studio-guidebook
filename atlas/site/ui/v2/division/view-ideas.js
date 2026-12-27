// 아이디어 공유 (#division/ideas · 접힘 인라인 작성기 · 커서 20건 쓰레드 · 인라인 댓글 · 게임 만들기 연결)
import {
  api, currentUser, escHtml, ico, relTime, dictLabel, GENRES,
  safeExternalLinkMeta, brandSvg, parseFilterSeg, serializeFilterSeg, saveTabFilter, toast, uid, emptyBoxHTML,
} from './api.js'
import { uploadAttachment } from './upload.js'
import { openLightbox } from './pm-render.js'

const IDEA_STATES = [
  { value: '', label: '전체 상태' },
  { value: 'open', label: '모집 중' },
  { value: 'building', label: '만드는 중' },
  { value: 'done', label: '완성됨' },
]

function lockedCardHTML() {
  return `<div class="px-dv-locked">
    ${ico('lock', 28)}
    <h2>승인된 회원 선생님들의 아이디어 공간입니다</h2>
    <p>로그인 후 승인을 받으시면 수업 게임 아이디어를 자유롭게 나누고 함께 게임으로 발전시키실 수 있습니다.</p>
    <a class="px-dv-btn-primary" href="#mypage/profile">로그인하기</a>
  </div>`
}

function linkCardHTML(rawUrl) {
  const m = safeExternalLinkMeta(rawUrl)
  if (!m) return ''
  return `<a class="px-dv-link-card" href="${escHtml(m.url)}" target="_blank" rel="noopener noreferrer nofollow ugc"${m.trusted ? '' : ' data-untrusted-link'}>
    <span class="px-dv-lc-ic">${m.brand ? brandSvg(m.brand, 18) : ico('globe', 18)}</span>
    <span class="px-dv-lc-txt"><b>${escHtml(m.name)} · ${escHtml(m.host)}</b><small>${escHtml(m.trusted ? '안전 외부 링크 · 새 탭에서 열립니다' : '외부 링크 · 이동 전 주소를 확인하십시오')}</small></span>
    ${ico('external-link', 14)}
  </a>`
}

function ideaCardHTML(it, user) {
  const liked = Boolean(it.viewer?.liked)
  const saved = Boolean(it.viewer?.bookmarked)
  const status = it.ideaStatus || 'open'
  const statusBadge = status === 'done'
    ? `<a class="px-dv-badge is-ok" data-px-badge href="#division/post/${escHtml(it.linkedGames?.[0]?.id || '')}">완성됨 · 게임 보기 ↗</a>`
    : status === 'building'
      ? `<span class="px-dv-badge is-neutral" data-px-badge>만드는 중${it.buildingBy ? ` · ${escHtml(it.buildingBy)}` : ''}</span>`
      : ''
  const imgs = (it.attachments || []).filter(a => a.kind === 'image')
  const genreLabel = dictLabel(GENRES, it.category, '아이디어')
  const replies = Array.isArray(it.recentComments) ? it.recentComments : []
  const extUrl = it.meta?.externalUrl || ''
  return `<article class="px-dv-thread" data-px-item data-post-id="${escHtml(it.id)}">
    <button type="button" class="px-dv-upvote num${liked ? ' is-on' : ''}" aria-pressed="${liked}" aria-label="공감 ${it.likeCount || 0}" data-idea-like="${escHtml(it.id)}">${ico('chevron-up', 16)}<span>${it.likeCount || 0}</span></button>
    <div class="px-dv-th-main">
      <div class="px-dv-th-head">
        <div class="px-dv-th-meta" data-px-meta>
          <span><b>${escHtml(it.author?.nickname || it.author?.name || '선생님')}</b></span>
          <span>${escHtml(genreLabel)}</span>
          <span class="num">${escHtml(relTime(it.createdAt))}${it.contentEditedAt ? ' · 수정됨' : ''}</span>
        </div>
        ${statusBadge}
      </div>
      <p class="px-dv-th-body px-dv-ugc">${escHtml(it.content || it.title)}</p>
      ${imgs.length ? `<div class="px-dv-th-imgs is-n${Math.min(imgs.length, 4)}">${imgs.slice(0, 4).map((im, idx) => `<button type="button" class="px-dv-th-img" data-idea-lb="${escHtml(it.id)}" data-idx="${idx}"><img src="${escHtml(im.url)}" alt="${escHtml(im.originalName || '')}" loading="lazy" decoding="async"></button>`).join('')}</div>` : ''}
      ${extUrl ? linkCardHTML(extUrl) : ''}
      <div class="px-dv-th-foot num">
        <button type="button" class="px-dv-th-act" data-toggle-replies="${escHtml(it.id)}" data-px-metric>${ico('message-square', 14)}<span>댓글 ${it.commentCount || 0}</span></button>
        <button type="button" class="px-dv-th-act${saved ? ' is-on' : ''}" data-idea-bm="${escHtml(it.id)}" data-px-metric>${ico(saved ? 'bookmark-check' : 'bookmark', 14)}<span>스크랩</span></button>
        <a class="px-dv-th-act" href="#division/post/${escHtml(it.id)}">상세</a>
        ${user.roleRank >= 10 ? `<button type="button" class="px-dv-build-link" data-start-game="${escHtml(it.id)}">${ico('wand-sparkles', 14)}<span>이 아이디어로 게임 만들기</span></button>` : ''}
      </div>
      <div class="px-dv-replies" data-replies-box="${escHtml(it.id)}">
        ${replies.map(r => `<div class="px-dv-rep px-dv-ugc"><b>${escHtml(r.author?.nickname || r.author?.name || '선생님')}</b><span>${escHtml(r.content)}</span><small class="num">${escHtml(relTime(r.createdAt))}</small></div>`).join('')}
        ${(it.commentCount || 0) > replies.length ? `<a class="px-dv-more-rep" href="#division/post/${escHtml(it.id)}">댓글 ${it.commentCount}개 모두 보기</a>` : ''}
        ${user.roleRank >= 10 ? `<form class="px-dv-rep-form" data-reply-form="${escHtml(it.id)}"><input type="text" name="content" maxlength="300" placeholder="짧은 의견을 남겨 보십시오 (300자 이내)" aria-label="댓글 입력"><button type="submit">등록</button></form>` : ''}
      </div>
    </div>
  </article>`
}

export async function mountIdeas(host, { filterSeg = '', signal }) {
  const user = currentUser()
  const f = parseFilterSeg(filterSeg)
  const state = {
    q: f.q || '',
    ge: f.ge || '',
    st: f.st || '',
    sort: f.sort || 'popular',
    cursor: null,
    items: [],
    hasMore: false,
    loading: false,
    composerOpen: false,
    composerGenre: '',
    composerAtts: [],
    composerLink: '',
  }

  host.innerHTML = `<div class="px-dv-wrap is-stream">
    <header class="px-dv-qhead"><div><h1>아이디어 공유</h1><p>게임 아이디어와 댓글은 탈퇴 후에도 기한 없이 보관합니다. 개인정보는 제외해 주십시오.</p></div></header>
    <div id="pxIdeasBody" class="px-dv-stack"></div>
  </div>`
  const body = host.querySelector('#pxIdeasBody')

  if (!user.signedIn) {
    saveTabFilter('ideas', { ge: state.ge, st: state.st, sort: state.sort })
    body.innerHTML = lockedCardHTML()
    return
  }

  body.innerHTML = `
    <div class="px-dv-strip" data-px-strip>
      <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" value="${escHtml(state.q)}" placeholder="아이디어 검색" aria-label="아이디어 검색" data-idea-q></label>
      <button type="button" class="px-pop-trig${state.ge ? ' has-val' : ''}" data-idea-ge><span>${escHtml(state.ge ? dictLabel(GENRES, state.ge) : '장르: 전체')}</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-pop-trig${state.st ? ' has-val' : ''}" data-idea-st><span>${escHtml(state.st ? dictLabel(IDEA_STATES, state.st) : '상태: 전체')}</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-dv-sreset" data-idea-reset${state.ge || state.st || state.q ? '' : ' hidden'}>${ico('rotate-ccw', 13)}<span>초기화</span></button>
      <div class="px-dv-sright">
        <button type="button" class="px-pop-trig" data-idea-sort><span>${state.sort === 'new' ? '최신순' : '공감순'}</span>${ico('chevron-down', 14)}</button>
      </div>
    </div>
    ${user.roleRank >= 10 ? `<section class="px-dv-composer" data-composer>
      <button type="button" class="px-dv-comp-collapsed" data-comp-open><span>오늘 떠오른 수업 게임 아이디어를 한 줄로 남겨 보십시오...</span><span class="px-dv-btn-soft">남기기</span></button>
      <form class="px-dv-comp-form" hidden>
        <textarea name="content" rows="3" maxlength="1000" required placeholder="수업 중 떠오른 게임 규칙이나 바이브코딩 아이디어를 가볍게 남겨 보십시오. (최대 1,000자)"></textarea>
        <div class="px-dv-comp-extra" data-comp-extra></div>
        <div class="px-dv-comp-bar">
          <div class="px-dv-comp-tools">
            <button type="button" class="px-pop-trig" data-comp-genre><span>장르 미정</span>${ico('chevron-down', 14)}</button>
            <label class="px-dv-btn-subtle">${ico('image', 14)}<span data-img-cnt>사진 0/4</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-comp-file></label>
            <button type="button" class="px-dv-btn-subtle" data-comp-link-btn>${ico('link', 14)}<span>링크</span></button>
          </div>
          <div class="px-dv-comp-acts">
            <button type="button" class="px-dv-btn-ghost" data-comp-cancel>취소</button>
            <button type="submit" class="px-dv-btn-primary">${ico('send', 14)}<span>남기기</span></button>
          </div>
        </div>
      </form>
    </section>` : `<p class="px-dv-info-line">승인 완료 후 아이디어를 작성하고 공감하실 수 있습니다.</p>`}
    <div id="pxIdeasFeed"></div>
    <div class="px-dv-more-wrap" id="pxIdeasMore"></div>
  `

  const feedEl = body.querySelector('#pxIdeasFeed')
  const moreEl = body.querySelector('#pxIdeasMore')
  const resetBtn = body.querySelector('[data-idea-reset]')
  const hasFilter = () => Boolean(state.q || state.ge || state.st)

  const syncUrl = () => {
    if (resetBtn) resetBtn.hidden = !hasFilter()
    const seg = serializeFilterSeg({ q: state.q, ge: state.ge, st: state.st, sort: state.sort === 'popular' ? '' : state.sort })
    const next = '#division/ideas' + (seg ? '/' + seg : '')
    try { history.replaceState(history.state, '', next) } catch {}
  }

  const drawFeed = () => {
    if (resetBtn) resetBtn.hidden = !hasFilter()
    if (!state.items.length) {
      const filtered = hasFilter()
      feedEl.innerHTML = emptyBoxHTML(
        filtered ? 't2-empty-search' : 't2-creator-studio',
        filtered ? '조건에 맞는 아이디어가 없습니다' : '아직 올라온 아이디어가 없습니다',
        filtered ? '검색어나 장르·상태 필터를 줄여 다시 찾아 보십시오.' : '수업 중 떠오른 첫 게임 아이디어를 위 입력창에 가볍게 남겨 보십시오.',
        filtered ? '<button type="button" class="px-dv-btn-soft" data-idea-reset>조건 초기화</button>' : '',
      )
      moreEl.innerHTML = ''
      return
    }
    feedEl.innerHTML = state.items.map(it => ideaCardHTML(it, user)).join('')
    moreEl.innerHTML = state.hasMore ? `<button type="button" class="px-dv-btn-ghost" data-idea-more>아이디어 더 보기</button>` : ''
  }

  const load = async (append = false) => {
    if (state.loading) return
    state.loading = true
    if (!append) feedEl.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>`
    try {
      const sp = new URLSearchParams({ board: 'ideas', limit: '20', sort: state.sort })
      if (state.q) sp.set('q', state.q)
      if (state.ge) sp.set('category', state.ge)
      if (state.st) sp.set('ideaStatus', state.st)
      if (append && state.cursor) sp.set('cursor', state.cursor)
      const res = await api('/api/posts?' + sp.toString(), { signal })
      if (signal.aborted) return
      const rows = res.items || []
      state.items = append ? [...state.items, ...rows] : rows
      state.cursor = res.nextCursor || null
      state.hasMore = Boolean(res.hasMore && res.nextCursor)
      drawFeed()
    } catch (err) {
      if (err?.name !== 'AbortError') feedEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    } finally {
      state.loading = false
    }
  }

  const renderCompExtra = () => {
    const box = body.querySelector('[data-comp-extra]')
    if (!box) return
    const chips = state.composerAtts.map((a, i) => `<span class="px-dv-att-chip">${ico('image', 13)}<span>${escHtml(a.originalName)}</span><button type="button" aria-label="제거" data-rm-att="${i}">${ico('x', 12)}</button></span>`).join('')
    const linkIn = state.composerLink !== null && box.dataset.linkOpen === '1'
      ? `<input type="url" class="px-dv-comp-link-in" placeholder="https:// 참고 영상이나 예시 링크 (선택)" value="${escHtml(state.composerLink)}" data-comp-link-in>`
      : ''
    box.innerHTML = (chips ? `<div class="px-dv-att-row">${chips}</div>` : '') + linkIn
    const cnt = body.querySelector('[data-img-cnt]')
    if (cnt) cnt.textContent = `사진 ${state.composerAtts.length}/4`
  }

  let qTimer = 0
  body.addEventListener('input', e => {
    if (e.target.matches('[data-idea-q]')) {
      state.q = e.target.value.trim()
      clearTimeout(qTimer)
      qTimer = setTimeout(() => { syncUrl(); load(false) }, 180)
    } else if (e.target.matches('[data-comp-link-in]')) {
      state.composerLink = e.target.value.trim()
    }
  }, { signal })

  body.addEventListener('change', async e => {
    if (!e.target.matches('[data-comp-file]')) return
    const files = [...(e.target.files || [])].slice(0, 4 - state.composerAtts.length)
    e.target.value = ''
    for (const file of files) {
      try {
        const att = await uploadAttachment(file, { boardId: 'ideas', purpose: 'attachment' })
        state.composerAtts.push(att)
        renderCompExtra()
      } catch (err) { toast(err.message) }
    }
  }, { signal })

  body.addEventListener('submit', async e => {
    const compForm = e.target.closest('.px-dv-comp-form')
    if (compForm) {
      e.preventDefault()
      const content = String(new FormData(compForm).get('content') || '').trim()
      if (!content) return
      const btn = compForm.querySelector('button[type="submit"]')
      btn.disabled = true
      try {
        await api('/api/posts', {
          method: 'POST',
          body: {
            boardId: 'ideas',
            category: state.composerGenre || 'quiz',
            title: content.split('\n')[0].slice(0, 40),
            content,
            contentFormat: 'plain',
            attachmentIds: state.composerAtts.map(a => a.id),
            meta: state.composerLink ? { externalUrl: state.composerLink } : {},
            requestId: uid(),
          },
        })
        compForm.reset()
        state.composerAtts = []
        state.composerLink = ''
        compForm.hidden = true
        body.querySelector('[data-comp-open]').hidden = false
        toast('아이디어를 남겼습니다.')
        await load(false)
      } catch (err) { toast(err.message) }
      finally { btn.disabled = false }
      return
    }
    const repForm = e.target.closest('[data-reply-form]')
    if (repForm) {
      e.preventDefault()
      const postId = repForm.dataset.replyForm
      const inp = repForm.querySelector('input[name="content"]')
      const text = inp.value.trim()
      if (!text) return
      try {
        const res = await api(`/api/posts/${encodeURIComponent(postId)}/comments`, {
          method: 'POST',
          body: { content: text, requestId: uid() },
        })
        inp.value = ''
        const target = state.items.find(x => x.id === postId)
        if (target && res?.comment) {
          target.recentComments = [...(target.recentComments || []), res.comment].slice(-3)
          target.commentCount = (target.commentCount || 0) + 1
          drawFeed()
        }
      } catch (err) { toast(err.message) }
    }
  }, { signal })

  body.addEventListener('click', async e => {
    const b = e.target.closest('button, a')
    if (!b) return
    if (b.matches('[data-comp-open]')) {
      b.hidden = true
      const fEl = body.querySelector('.px-dv-comp-form')
      fEl.hidden = false
      fEl.querySelector('textarea')?.focus()
      return
    }
    if (b.matches('[data-comp-cancel]')) {
      body.querySelector('.px-dv-comp-form').hidden = true
      body.querySelector('[data-comp-open]').hidden = false
      return
    }
    if (b.matches('[data-comp-link-btn]')) {
      const box = body.querySelector('[data-comp-extra]')
      box.dataset.linkOpen = box.dataset.linkOpen === '1' ? '0' : '1'
      renderCompExtra()
      return
    }
    if (b.dataset.rmAtt != null) {
      state.composerAtts.splice(Number(b.dataset.rmAtt), 1)
      renderCompExtra()
      return
    }
    if (b.matches('[data-comp-genre]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '장르 선택', value: state.composerGenre,
        items: [{ value: '', label: '장르 미정' }, ...GENRES],
        onSelect(it) {
          state.composerGenre = it.value
          b.querySelector('span').textContent = it.label
          b.classList.toggle('has-val', Boolean(it.value))
        },
      })
      return
    }
    if (b.matches('[data-idea-ge]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '장르 필터', value: state.ge,
        items: [{ value: '', label: '전체 장르' }, ...GENRES],
        onSelect(it) { state.ge = it.value; b.querySelector('span').textContent = it.value ? it.label : '장르: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load(false) },
      })
      return
    }
    if (b.matches('[data-idea-st]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '진행 상태', value: state.st,
        items: IDEA_STATES,
        onSelect(it) { state.st = it.value; b.querySelector('span').textContent = it.value ? it.label : '상태: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load(false) },
      })
      return
    }
    if (b.matches('[data-idea-sort]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '정렬 기준', align: 'end', value: state.sort,
        items: [
          { value: 'popular', label: '공감순', desc: '최근 7일 공감이 많은 아이디어' },
          { value: 'new', label: '최신순', desc: '방금 올라온 순서대로' },
        ],
        onSelect(it) { state.sort = it.value; b.querySelector('span').textContent = it.label; syncUrl(); load(false) },
      })
      return
    }
    if (b.matches('[data-idea-reset]')) { location.hash = 'division/ideas'; return }
    if (b.matches('[data-idea-more]')) { load(true); return }
    if (b.dataset.ideaLike) {
      const id = b.dataset.ideaLike
      const next = b.getAttribute('aria-pressed') !== 'true'
      try {
        const res = await api(`/api/posts/${encodeURIComponent(id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'like' } })
        const item = state.items.find(x => x.id === id)
        if (item) { item.viewer = { ...(item.viewer || {}), liked: next }; item.likeCount = res.likeCount ?? (item.likeCount + (next ? 1 : -1)); drawFeed() }
      } catch (err) { toast(err.message) }
      return
    }
    if (b.dataset.ideaBm) {
      const id = b.dataset.ideaBm
      const item = state.items.find(x => x.id === id)
      const next = !item?.viewer?.bookmarked
      try {
        await api(`/api/posts/${encodeURIComponent(id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'bookmark' } })
        if (item) { item.viewer = { ...(item.viewer || {}), bookmarked: next }; drawFeed() }
        toast(next ? '스크랩에 저장했습니다.' : '스크랩을 해제했습니다.')
      } catch (err) { toast(err.message) }
      return
    }
    if (b.dataset.startGame) {
      try {
        const res = await api(`/api/posts/${encodeURIComponent(b.dataset.startGame)}/start-game`, { method: 'POST', body: { requestId: uid() } })
        toast('아이디어를 바탕으로 게임 초안을 만들었습니다.')
        location.hash = 'division/edit/' + res.gamePostId
      } catch (err) { toast(err.message) }
      return
    }
    if (b.dataset.ideaLb) {
      const item = state.items.find(x => x.id === b.dataset.ideaLb)
      const imgs = (item?.attachments || []).filter(a => a.kind === 'image').map(a => ({ src: a.url, alt: a.originalName }))
      openLightbox(imgs, Number(b.dataset.idx) || 0, b)
    }
  }, { signal })

  await load(false)
}
