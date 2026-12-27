// 게임 콘텐츠 배포 (#division/games · 학교급 세그먼트 + 1행 Strip + 파셋 교차 건수 + 16:10 카드 + 빠른 미리보기)
import {
  api, currentUser, escHtml, ico, relTime, dictLabel, formatGradeSummary,
  GENRES, SUBJECTS, USE_CASES, ENVS, LICENSES, SCHOOL_LEVELS, GRADES_BY_LEVEL, SELF_CHECK_ITEMS,
  parseFilterSeg, serializeFilterSeg, readViewPref, saveViewPref, toast, uid, emptyBoxHTML,
} from './api.js'
import { autoGameThumbDataUri } from './upload.js'
import { openLightbox } from './pm-render.js'

const PAGE = 24
const PRIMARY_LV = SCHOOL_LEVELS.filter(l => l.primary)
const EXTRA_LV = SCHOOL_LEVELS.filter(l => !l.primary)
const SORTS = [
  { value: 'rec', label: '추천순', desc: '최근 실행·스크랩·후기를 함께 반영' },
  { value: 'new', label: '최신순', desc: '방금 공개된 게임부터' },
  { value: 'plays', label: '많이 실행한 순', desc: '선생님들이 많이 실행한 게임' },
  { value: 'updated', label: '업데이트순', desc: '최근 고친 게임부터' },
]
const AXES = { gr: '학년', ge: '장르', sb: '교과', us: '활용', sl: '그 밖의 학교급', en: '이용 환경' }
const AXIS_DICT = { ge: GENRES, sb: SUBJECTS, us: USE_CASES, sl: EXTRA_LV, en: ENVS }
const STRIP_AXES = ['gr', 'ge', 'sb', 'us']
const MORE_AXES = ['sl', 'en']
const ALL_AXES = [...STRIP_AXES, ...MORE_AXES]
const VIEW_DEFAULT = { size: 'normal', metrics: true, hideBroken: false }
const BROKEN_REASONS = [
  { icon: 'link-horizontal-off', label: '링크가 열리지 않음', desc: '404·접속 불가·빈 화면', value: 'unreachable' },
  { icon: 'lock', label: '로그인·결제를 요구함', desc: '교실 안심 조건과 다름', value: 'login_pay' },
  { icon: 'circle-x', label: '실행 중 멈추거나 깨짐', desc: '특정 기기·브라우저에서 오류', value: 'crash' },
  { sep: true },
  { icon: 'flag', label: '유해·저작권 신고', desc: '상세 화면의 신고 절차로 이동', danger: true, value: 'report' },
]

const gf = (g, k) => g?.[k] ?? g?.game?.[k]
const enc = encodeURIComponent

function gradeOptions(levels) {
  const use = levels.filter(v => GRADES_BY_LEVEL[v])
  return (use.length ? use : ['e', 'm', 'h']).flatMap(lv => GRADES_BY_LEVEL[lv].map(g => ({ ...g, group: dictLabel(SCHOOL_LEVELS, lv) })))
}

function thumbOf(g) {
  const grade = formatGradeSummary(gf(g, 'grades'), gf(g, 'levels')) || '공통'
  return gf(g, 'thumbUrl') || autoGameThumbDataUri(g.title, dictLabel(GENRES, gf(g, 'genre'), '수업 게임'), grade)
}

export function gameCardHTML(g, pref = VIEW_DEFAULT) {
  const id = escHtml(g.id)
  const grade = formatGradeSummary(gf(g, 'grades'), gf(g, 'levels')) || '공통'
  const dur = gf(g, 'durationMin')
  const meta = [grade, dictLabel(GENRES, gf(g, 'genre')), dur ? `${dur}분` : ''].filter(Boolean).slice(0, 3)
  const saved = Boolean(g.viewer?.bookmarked)
  const broken = gf(g, 'linkStatus') === 'broken'
  const summary = gf(g, 'summary30')
  return `<article class="px-dv-gcard" data-px-item data-post-id="${id}">
    <a class="px-dv-gthumb" href="#division/post/${id}" data-qp="${id}" tabindex="-1" aria-hidden="true"><img src="${escHtml(thumbOf(g))}" alt="" loading="lazy" decoding="async" width="600" height="375"></a>
    <div class="px-dv-ghead">
      <a class="px-dv-gtitle px-dv-ugc" href="#division/post/${id}" data-qp="${id}">${escHtml(g.title)}</a>
      <button type="button" class="px-dv-gbm${saved ? ' is-saved' : ''}" aria-pressed="${saved}" aria-label="${saved ? '스크랩 해제' : '스크랩'}" data-bm="${id}">${saved ? ico('bookmark-check', 16) : ico('bookmark', 16)}</button>
    </div>
    ${summary ? `<p class="px-dv-gsum px-dv-ugc">${escHtml(summary)}</p>` : ''}
    <div class="px-dv-gmeta" data-px-meta>${meta.map(p => `<span>${escHtml(p)}</span>`).join('')}</div>
    <div class="px-dv-gfoot">
      <span class="px-dv-gauthor">${escHtml(g.author?.nickname || g.author?.name || '선생님')}${broken ? ' <span class="px-dv-badge is-danger" data-px-badge>링크 확인 필요</span>' : ''}</span>
      ${pref.metrics === false ? '' : `<span class="px-dv-gmetrics num"><span class="px-dv-metric" data-px-metric>${ico('heart', 13)} ${g.likeCount || 0}</span><span class="px-dv-metric" data-px-metric>${ico('play', 13)} ${gf(g, 'launchCount') || 0}</span></span>`}
    </div>
  </article>`
}

async function toggleBookmark(id, btn, onDone) {
  if (!currentUser().signedIn) { toast('로그인 후 스크랩하실 수 있습니다.'); return }
  const next = btn.getAttribute('aria-pressed') !== 'true'
  try {
    await api(`/api/posts/${enc(id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'bookmark' } })
    for (const b of document.querySelectorAll(`[data-bm="${CSS.escape(id)}"], [data-qp-bm="${CSS.escape(id)}"]`)) {
      b.setAttribute('aria-pressed', String(next))
      b.setAttribute('aria-label', next ? '스크랩 해제' : '스크랩')
      b.classList.toggle('is-saved', next)
      b.innerHTML = next ? ico('bookmark-check', 16) : ico('bookmark', 16)
    }
    onDone?.(next)
    toast(next ? '분과 스크랩에 저장했습니다.' : '스크랩을 해제했습니다.')
  } catch (err) { toast(err.message) }
}

function openBrokenMenu(postId, trigger) {
  window.PXPop?.open?.({
    trigger, kind: 'action', owner: 'games-broken', title: '실행 문제 빠른 제보', placement: 'bottom-end', items: BROKEN_REASONS,
    async onSelect(it) {
      if (it.value === 'report') { location.hash = `division/post/${enc(postId)}`; return }
      try {
        await api(`/api/posts/${enc(postId)}/link-reports`, { method: 'POST', body: { reason: it.value, requestId: uid() } })
        toast('실행 문제 제보를 접수했습니다. 운영진이 확인하겠습니다.')
      } catch (err) { toast(err.message) }
    },
  })
}

// ── 빠른 미리보기 (history.pushState + popstate/ESC 닫기 + 포커스 복귀 · 수동 6장 갤러리) ──
let qpActive = null

function screenshotsOf(post) {
  const g = post.game || {}
  const list = Array.isArray(g.screenshots) ? g.screenshots : []
  const shots = list.map(s => ({ src: s.url || (s.attId || s.id ? `/api/media/${enc(s.attId || s.id)}` : ''), alt: s.alt || s.originalName || '' })).filter(s => s.src)
  if (!shots.length) {
    for (const a of post.attachments || []) if (a.kind === 'image') shots.push({ src: a.url, alt: a.originalName || '' })
  }
  if (!shots.length) shots.push({ src: thumbOf({ ...post, ...g }), alt: '' })
  return shots.slice(0, 6).map((s, i) => ({ ...s, alt: s.alt || `${post.title} 스크린샷 ${i + 1}` }))
}

function miniRowHTML(g) {
  return `<button type="button" class="px-dv-qp-mini" data-qp-swap="${escHtml(g.id)}"><img src="${escHtml(thumbOf(g))}" alt="" loading="lazy" width="96" height="60"><span><b class="px-dv-ugc">${escHtml(g.title)}</b><small>${escHtml(formatGradeSummary(gf(g, 'grades'), gf(g, 'levels')) || '공통')} · ${escHtml(dictLabel(GENRES, gf(g, 'genre'), '수업 게임'))}</small></span></button>`
}

export function openQuickPreview(postId, trigger = null, { signal, onBookmark } = {}) {
  if (qpActive) { qpActive.swap(postId); return }
  const user = currentUser()
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-qp'
  dlg.setAttribute('aria-labelledby', 'pxQpTitle')
  dlg.innerHTML = `<div class="px-dv-qp-bar"><span>빠른 미리보기</span><button type="button" class="px-dv-icon-btn" aria-label="미리보기 닫기" data-qp-close>${ico('x', 20)}</button></div><div class="px-dv-qp-shell" data-qp-shell></div>`
  document.body.append(dlg)
  const shell = dlg.querySelector('[data-qp-shell]')
  let ctrl = new AbortController()
  let post = null
  let shots = []
  let idx = 0
  let done = false

  try { history.pushState({ ...(history.state || {}), pxPreview: postId }, '') } catch {}

  const finish = () => {
    if (done) return
    done = true
    ctrl.abort()
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('hashchange', finish)
    signal?.removeEventListener?.('abort', finish)
    window.PXPop?.close?.('games-broken')
    if (dlg.open) dlg.close()
    dlg.remove()
    qpActive = null
    if (trigger?.isConnected) trigger.focus({ preventScroll: true })
  }
  const requestClose = () => {
    if (history.state?.pxPreview) history.back()
    else finish()
  }
  const onPop = () => { if (!history.state?.pxPreview) finish() }
  window.addEventListener('popstate', onPop)
  window.addEventListener('hashchange', finish)
  signal?.addEventListener?.('abort', finish, { once: true })

  const drawStage = () => {
    const stage = shell.querySelector('[data-qp-stage]')
    if (!stage || !shots.length) return
    const cur = shots[idx]
    const img = stage.querySelector('img')
    img.src = cur.src
    img.alt = cur.alt
    stage.querySelector('[data-qp-count]').textContent = `${idx + 1} / ${shots.length}`
    const prev = stage.querySelector('[data-qp-prev]')
    const next = stage.querySelector('[data-qp-next]')
    if (prev) prev.disabled = idx === 0
    if (next) next.disabled = idx === shots.length - 1
    for (const t of shell.querySelectorAll('[data-qp-shot]')) t.setAttribute('aria-current', String(Number(t.dataset.qpShot) === idx))
  }

  const loadReviews = async () => {
    const box = shell.querySelector('[data-qp-reviews]')
    if (!box) return
    try {
      const res = await api(`/api/posts/${enc(post.id)}/comments?limit=5`, { signal: ctrl.signal })
      const rows = (res.items || []).filter(c => c.status !== 'deleted' && !c.parentId).slice(0, 3)
      box.innerHTML = rows.length
        ? rows.map(c => `<div class="px-dv-qp-review"><b>${escHtml(c.author?.nickname || c.author?.name || '선생님')}</b><p class="px-dv-ugc">${escHtml(c.content)}</p><small class="num">${escHtml(relTime(c.createdAt))}</small></div>`).join('')
        : '<p class="px-dv-empty-line">아직 후기가 없습니다. 수업에 써 보신 소감을 남겨 주십시오.</p>'
    } catch (err) {
      if (err?.name !== 'AbortError') box.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  const loadRelated = async () => {
    const box = shell.querySelector('[data-qp-related]')
    if (!box) return
    const exclude = it => it.id !== post.id
    let byAuthor = post.related?.byAuthor
    let similar = post.related?.similar
    try {
      const genre = gf(post, 'genre')
      const [a, s] = await Promise.all([
        byAuthor ? null : (post.author?.id ? api(`/api/posts?board=showcase&author=${enc(post.author.id)}&limit=5`, { signal: ctrl.signal }) : null),
        similar ? null : api(`/api/posts?board=showcase&facets=0&limit=5${genre ? `&ge=${enc(genre)}` : ''}`, { signal: ctrl.signal }),
      ])
      byAuthor = (byAuthor || a?.items || []).filter(exclude).slice(0, 4)
      similar = (similar || s?.items || []).filter(it => exclude(it) && !byAuthor.some(b => b.id === it.id)).slice(0, 4)
    } catch (err) {
      if (err?.name === 'AbortError') return
      byAuthor = byAuthor || []
      similar = similar || []
    }
    if (ctrl.signal.aborted) return
    box.innerHTML = (byAuthor.length ? `<h3>${escHtml(post.author?.nickname || '제작자')} 선생님의 다른 게임</h3><div class="px-dv-qp-minis">${byAuthor.map(miniRowHTML).join('')}</div>` : '')
      + (similar.length ? `<h3>비슷한 수업 게임</h3><div class="px-dv-qp-minis">${similar.map(miniRowHTML).join('')}</div>` : '')
  }

  const render = () => {
    const g = post.game || {}
    const ext = g.externalUrl || post.meta?.externalUrl || ''
    const safeExt = /^https:\/\//i.test(ext) ? ext : ''
    const grade = formatGradeSummary(gf(post, 'grades'), gf(post, 'levels')) || '공통'
    const meta = [grade, dictLabel(GENRES, gf(post, 'genre')), g.durationMin ? `${g.durationMin}분` : ''].filter(Boolean).slice(0, 3)
    const listOf = (dict, vals) => (Array.isArray(vals) ? vals : []).map(v => dictLabel(dict, v, '')).filter(Boolean).join(' · ')
    const facts = [
      ['교과', listOf(SUBJECTS, g.subjects)],
      ['활용', listOf(USE_CASES, g.useCases)],
      ['이용 환경', listOf(ENVS, g.envs)],
      ['이용 허락', dictLabel(LICENSES, g.license, g.license || '')],
    ].filter(([, v]) => v)
    const saved = Boolean(post.viewer?.bookmarked)
    const broken = g.linkStatus === 'broken'
    const n = shots.length
    shell.innerHTML = `<div class="px-dv-qp-media">
        <div class="px-dv-qp-stage" data-qp-stage>
          <button type="button" class="px-dv-qp-img" aria-label="스크린샷 크게 보기" data-qp-zoom><img src="" alt="" decoding="async" width="1200" height="750"></button>
          ${n > 1 ? `<button type="button" class="px-dv-qp-nav is-prev" aria-label="이전 스크린샷" data-qp-prev>${ico('chevron-left', 20)}</button><button type="button" class="px-dv-qp-nav is-next" aria-label="다음 스크린샷" data-qp-next>${ico('chevron-right', 20)}</button>` : ''}
          <span class="px-dv-qp-count num" data-qp-count aria-live="polite"></span>
        </div>
        ${n > 1 ? `<div class="px-dv-qp-thumbs" role="group" aria-label="스크린샷 선택">${shots.map((s, i) => `<button type="button" class="px-dv-qp-thumb" data-qp-shot="${i}" aria-label="스크린샷 ${i + 1}" aria-current="${i === 0}"><img src="${escHtml(s.src)}" alt="" loading="lazy" width="96" height="60"></button>`).join('')}</div>` : ''}
      </div>
      <div class="px-dv-qp-body">
        <h2 id="pxQpTitle" class="px-dv-ugc" tabindex="-1">${escHtml(post.title)}</h2>
        ${g.summary30 ? `<p class="px-dv-qp-sum px-dv-ugc">${escHtml(g.summary30)}</p>` : ''}
        <div class="px-dv-gmeta" data-px-meta>${meta.map(p => `<span>${escHtml(p)}</span>`).join('')}<span>${escHtml(post.author?.nickname || post.author?.name || '선생님')}</span></div>
        <div class="px-dv-qp-acts">
          ${safeExt ? `<a class="px-dv-btn-primary" href="${escHtml(safeExt)}" target="_blank" rel="noopener noreferrer nofollow ugc" data-qp-launch>${ico('external-link', 15)}<span>새 탭에서 게임 실행</span></a>` : '<span class="px-dv-info-line">실행 링크가 등록되지 않았습니다.</span>'}
          <button type="button" class="px-dv-btn-ghost" aria-haspopup="menu" data-qp-broken>${ico('link-horizontal-off', 14)}<span>실행이 안 되나요?</span>${ico('chevron-down', 14)}</button>
          <button type="button" class="px-dv-gbm${saved ? ' is-saved' : ''}" aria-pressed="${saved}" aria-label="${saved ? '스크랩 해제' : '스크랩'}" data-qp-bm="${escHtml(post.id)}">${saved ? ico('bookmark-check', 16) : ico('bookmark', 16)}</button>
        </div>
        ${broken ? `<p class="px-dv-qp-warn">${ico('info', 15)}<span>최근 실행 문제 제보가 있어 운영진이 링크를 확인하고 있습니다.</span></p>` : ''}
        ${facts.length ? `<dl class="px-dv-qp-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${escHtml(v)}</dd></div>`).join('')}</dl>` : ''}
        <section class="px-dv-qp-safe" aria-label="교실 안심 조건">
          <h3>${ico('shield-check', 16)}<span>교실 안심 조건 5항목 확인</span></h3>
          <ul>${SELF_CHECK_ITEMS.map(t => `<li>${ico('check', 14)}<span>${escHtml(t)}</span></li>`).join('')}</ul>
        </section>
        <section class="px-dv-qp-rev" aria-label="수업 후기">
          <h3 class="num">수업 후기 ${post.commentCount || 0}</h3>
          <div data-qp-reviews><div class="px-dv-skel"></div></div>
          ${user.roleRank >= 10 && !post.isLocked ? `<form class="px-dv-rep-form" data-qp-review-form><input type="text" name="content" maxlength="300" required placeholder="수업에 써 본 소감을 한 줄로 남겨 주십시오" aria-label="후기 입력"><button type="submit">등록</button></form>` : ''}
        </section>
        <section class="px-dv-qp-more" data-qp-related aria-label="연관 게임"></section>
        <a class="px-dv-text-link" href="#division/post/${escHtml(post.id)}">상세 페이지에서 전체 보기 ${ico('arrow-right', 14)}</a>
      </div>`
    drawStage()
    void loadReviews()
    void loadRelated()
  }

  const load = async id => {
    ctrl.abort()
    ctrl = new AbortController()
    shell.innerHTML = '<div class="px-dv-qp-media"><div class="px-dv-skel is-media"></div></div><div class="px-dv-qp-body"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>'
    try {
      const data = await api(`/api/posts/${enc(id)}`, { signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      post = { ...data.post, related: data.related || data.post?.related }
      shots = screenshotsOf(post)
      idx = 0
      render()
      shell.scrollTop = 0
    } catch (err) {
      if (err?.name !== 'AbortError') shell.innerHTML = `<div class="px-dv-qp-body"><p class="px-dv-empty-line">${escHtml(err.message)}</p></div>`
    }
  }

  const swap = id => {
    try { history.replaceState({ ...(history.state || {}), pxPreview: id }, '') } catch {}
    void load(id)
    dlg.querySelector('[data-qp-close]')?.focus({ preventScroll: true })
  }

  dlg.addEventListener('cancel', e => { e.preventDefault(); requestClose() })
  dlg.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    if (e.target.closest('input, textarea, select, [contenteditable="true"]') || e.isComposing) return
    if (e.key === 'ArrowLeft' && idx > 0) { idx--; drawStage(); e.preventDefault() }
    else if (e.key === 'ArrowRight' && idx < shots.length - 1) { idx++; drawStage(); e.preventDefault() }
  })
  dlg.addEventListener('click', async e => {
    if (e.target === dlg) { requestClose(); return }
    const b = e.target.closest('button, a')
    if (!b) return
    if (b.matches('[data-qp-close]')) requestClose()
    else if (b.matches('[data-qp-prev]') && idx > 0) { idx--; drawStage() }
    else if (b.matches('[data-qp-next]') && idx < shots.length - 1) { idx++; drawStage() }
    else if (b.dataset.qpShot != null) { idx = Number(b.dataset.qpShot) || 0; drawStage() }
    else if (b.matches('[data-qp-zoom]')) openLightbox(shots, idx, b)
    else if (b.matches('[data-qp-launch]')) api(`/api/posts/${enc(post.id)}/launch`, { method: 'POST', body: {} }).catch(() => {})
    else if (b.matches('[data-qp-broken]')) openBrokenMenu(post.id, b)
    else if (b.dataset.qpBm) toggleBookmark(post.id, b, next => { post.viewer = { ...(post.viewer || {}), bookmarked: next }; onBookmark?.(post.id, next) })
    else if (b.dataset.qpSwap) swap(b.dataset.qpSwap)
  })
  dlg.addEventListener('submit', async e => {
    const form = e.target.closest('[data-qp-review-form]')
    if (!form) return
    e.preventDefault()
    const inp = form.querySelector('input')
    const content = inp.value.trim()
    if (!content) return
    const btn = form.querySelector('button')
    btn.disabled = true
    try {
      await api(`/api/posts/${enc(post.id)}/comments`, { method: 'POST', body: { content, requestId: uid() } })
      inp.value = ''
      post.commentCount = (post.commentCount || 0) + 1
      const h = shell.querySelector('.px-dv-qp-rev h3')
      if (h) h.textContent = `수업 후기 ${post.commentCount}`
      toast('후기를 남겼습니다.')
      await loadReviews()
    } catch (err) { toast(err.message) }
    finally { btn.disabled = false }
  })

  qpActive = { swap, close: requestClose }
  if (typeof dlg.showModal === 'function') dlg.showModal()
  else dlg.setAttribute('open', '')
  void load(postId)
}

// ── 다중 선택 폴백 시트 (PXPop.openMulti 미탑재 환경) ──
function openLocalMulti({ trigger, title, build, onChange, onReset, resultLabel }) {
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-dialog px-dv-msheet'
  dlg.setAttribute('aria-label', title)
  let sig = ''
  const draw = () => {
    const secs = build()
    sig = secs.map(s => s.key + ':' + s.items.map(i => i.value).join(',')).join('|')
    dlg.innerHTML = `<div class="px-dv-dlg-form">
      <div class="px-dv-dlg-head"><h2>${escHtml(title)}</h2><button type="button" class="px-dv-icon-btn" aria-label="닫기" data-close>${ico('x', 18)}</button></div>
      <div class="px-dv-ms-body">${secs.map(sec => `<fieldset class="px-dv-ms-sec"><legend>${escHtml(sec.label)}</legend><div class="px-dv-ms-opts">${sec.items.map(it => `<label class="px-dv-ms-opt"><input type="checkbox" data-ms-key="${sec.key}" value="${escHtml(it.value)}"${it.selected ? ' checked' : ''}${it.disabled ? ' disabled' : ''}><span>${escHtml(it.label)}</span><em class="num" data-ms-cnt>${it.count ?? ''}</em></label>`).join('')}</div></fieldset>`).join('')}</div>
      <div class="px-dv-dlg-foot"><button type="button" class="px-dv-btn-ghost" data-ms-reset>초기화</button><button type="button" class="px-dv-btn-primary" data-close data-ms-result>${escHtml(resultLabel())}</button></div>
    </div>`
  }
  const refresh = () => {
    if (!dlg.isConnected) return
    const secs = build()
    const nextSig = secs.map(s => s.key + ':' + s.items.map(i => i.value).join(',')).join('|')
    if (nextSig !== sig) {
      const focusVal = document.activeElement?.matches?.('[data-ms-key]') ? [document.activeElement.dataset.msKey, document.activeElement.value] : null
      const top = dlg.querySelector('.px-dv-ms-body')?.scrollTop || 0
      draw()
      dlg.querySelector('.px-dv-ms-body').scrollTop = top
      if (focusVal) dlg.querySelector(`[data-ms-key="${focusVal[0]}"][value="${CSS.escape(focusVal[1])}"]`)?.focus({ preventScroll: true })
    } else {
      for (const sec of secs) for (const it of sec.items) {
        const inp = dlg.querySelector(`[data-ms-key="${sec.key}"][value="${CSS.escape(it.value)}"]`)
        if (!inp) continue
        inp.checked = it.selected
        inp.disabled = Boolean(it.disabled)
        inp.parentElement.querySelector('[data-ms-cnt]').textContent = it.count ?? ''
      }
    }
    const r = dlg.querySelector('[data-ms-result]')
    if (r) r.textContent = resultLabel()
  }
  const close = () => { dlg.remove(); if (trigger?.isConnected) trigger.focus({ preventScroll: true }) }
  draw()
  document.body.append(dlg)
  dlg.addEventListener('change', e => {
    const key = e.target.dataset.msKey
    if (!key) return
    onChange(key, [...dlg.querySelectorAll(`[data-ms-key="${key}"]:checked`)].map(i => i.value))
  })
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-close]')) close()
    else if (e.target.closest('[data-ms-reset]')) onReset()
  })
  dlg.addEventListener('cancel', e => { e.preventDefault(); close() })
  if (typeof dlg.showModal === 'function') dlg.showModal()
  else dlg.setAttribute('open', '')
  return { update: refresh, close }
}

export async function mountGames(host, { filterSeg = '', signal }) {
  const user = currentUser()
  const f = parseFilterSeg(filterSeg)
  const arr = k => (f[k] ? String(f[k]).split(',').map(s => s.trim()).filter(Boolean) : [])
  const slAll = arr('sl')
  const state = {
    q: f.q || '',
    lv: slAll.find(v => PRIMARY_LV.some(p => p.value === v)) || '',
    sl: slAll.filter(v => EXTRA_LV.some(p => p.value === v)),
    gr: arr('gr'), ge: arr('ge'), sb: arr('sb'), us: arr('us'), en: arr('en'),
    sort: SORTS.some(s => s.value === f.sort) ? f.sort : 'rec',
    items: [], cursor: null, hasMore: false, total: 0, facets: {},
    pref: readViewPref('games', VIEW_DEFAULT),
  }
  const levels = () => [state.lv, ...state.sl].filter(Boolean)
  const nFiltered = () => ALL_AXES.reduce((s, k) => s + state[k].length, 0)

  host.innerHTML = `<div class="px-dv-wrap is-wide">
    <header class="px-dv-qhead">
      <div><h1>게임 콘텐츠 배포</h1><p>학교급과 학년, 교과에 맞는 수업 게임을 바로 실행하고 아카이빙합니다.</p></div>
      <div class="px-dv-qacts">${user.roleRank >= 10 ? `<a class="px-dv-btn-primary" href="#division/write/games">${ico('plus', 15)}<span>게임 올리기</span></a>` : ''}</div>
    </header>
    <div class="px-dv-lvseg" role="group" aria-label="학교급">
      <button type="button" data-g-lv="">전체</button>${PRIMARY_LV.map(l => `<button type="button" data-g-lv="${l.value}">${escHtml(l.label)}</button>`).join('')}
    </div>
    <div class="px-dv-strip px-dv-gstrip" data-px-strip>
      <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" value="${escHtml(state.q)}" placeholder="게임 제목·제작자 검색" aria-label="수업 게임 검색" data-g-q></label>
      <button type="button" class="px-dv-sicon" aria-label="검색 열기" data-g-qopen>${ico('search', 16)}</button>
      ${STRIP_AXES.map(k => `<button type="button" class="px-pop-trig is-axis" aria-haspopup="dialog" data-g-axis="${k}"><span></span>${ico('chevron-down', 14)}</button>`).join('')}
      <button type="button" class="px-pop-trig is-axis" aria-haspopup="dialog" data-g-more><span>세부 조건</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-pop-trig is-allf" aria-haspopup="dialog" data-g-allf>${ico('sliders-horizontal', 14)}<span></span></button>
      <button type="button" class="px-dv-sreset" data-g-reset hidden>${ico('rotate-ccw', 13)}<span>초기화</span></button>
      <div class="px-dv-sright">
        <button type="button" class="px-pop-trig" data-g-sort><span></span>${ico('chevron-down', 14)}</button>
        <button type="button" class="px-pop-trig is-view" data-g-view>${ico('settings-2', 14)}<span>보기</span>${ico('chevron-down', 14)}</button>
      </div>
    </div>
    <div class="px-dv-resmeta" data-g-meta aria-live="polite"></div>
    <div data-g-grid></div>
    <div class="px-dv-more-wrap" data-g-more-wrap></div>
  </div>`

  const strip = host.querySelector('[data-px-strip]')
  const metaEl = host.querySelector('[data-g-meta]')
  const gridEl = host.querySelector('[data-g-grid]')
  const moreEl = host.querySelector('[data-g-more-wrap]')

  const trigLabel = key => {
    const vals = state[key]
    if (!vals.length) return AXES[key]
    const first = key === 'gr' ? formatGradeSummary([vals[0]]) : dictLabel(AXIS_DICT[key], vals[0], vals[0])
    return vals.length > 1 ? `${first} 외 ${vals.length - 1}` : first
  }

  const syncStrip = () => {
    for (const b of host.querySelectorAll('[data-g-lv]')) b.setAttribute('aria-pressed', String(b.dataset.gLv === state.lv))
    for (const b of strip.querySelectorAll('[data-g-axis]')) {
      const k = b.dataset.gAxis
      b.querySelector('span').textContent = trigLabel(k)
      b.classList.toggle('has-val', state[k].length > 0)
    }
    const moreN = MORE_AXES.reduce((s, k) => s + state[k].length, 0)
    const moreBtn = strip.querySelector('[data-g-more]')
    moreBtn.querySelector('span').textContent = moreN ? `세부 조건 ${moreN}` : '세부 조건'
    moreBtn.classList.toggle('has-val', moreN > 0)
    const n = nFiltered()
    const allf = strip.querySelector('[data-g-allf]')
    allf.querySelector('span').textContent = n ? `필터 ${n}` : '필터'
    allf.classList.toggle('has-val', n > 0)
    strip.querySelector('[data-g-reset]').hidden = !(n || state.q || state.lv)
    strip.querySelector('[data-g-sort] span').textContent = dictLabel(SORTS, state.sort, '추천순')
    strip.classList.toggle('is-q-open', Boolean(state.q) || strip.classList.contains('is-q-open'))
  }

  const syncUrl = () => {
    const seg = serializeFilterSeg({ q: state.q, sl: levels(), gr: state.gr, ge: state.ge, sb: state.sb, us: state.us, en: state.en, sort: state.sort === 'rec' ? '' : state.sort })
    try { history.replaceState(history.state, '', '#division/games' + (seg ? '/' + seg : '')) } catch {}
  }

  const sectionFor = key => {
    const fc = state.facets?.[key] || {}
    const opts = key === 'gr' ? gradeOptions(levels()) : AXIS_DICT[key]
    return {
      key,
      title: AXES[key],
      label: AXES[key],
      kind: key === 'gr' ? 'chips' : 'checks',
      items: opts.map(o => {
        const selected = state[key].includes(o.value)
        const count = typeof fc[o.value] === 'number' ? fc[o.value] : null
        return { value: o.value, label: o.label, desc: o.desc || '', group: o.group || '', count, selected }
      }),
    }
  }

  let pop = null
  const resultLabel = () => `결과 ${state.total}개 보기`
  const openFacets = (trigger, title, keys) => {
    const build = () => keys.map(sectionFor)
    const onChange = (keyOrObj, values) => {
      if (typeof keyOrObj === 'string' && Array.isArray(values)) {
        state[keyOrObj] = [...new Set(values)]
      } else if (keyOrObj && typeof keyOrObj === 'object') {
        for (const k of keys) if (Array.isArray(keyOrObj[k])) state[k] = [...new Set(keyOrObj[k])]
      }
      syncStrip()
      syncUrl()
      scheduleLoad()
    }
    const onReset = () => {
      for (const k of keys) state[k] = []
      syncStrip()
      syncUrl()
      scheduleLoad()
      pop?.update?.(build())
    }
    if (typeof window.PXPop?.openMulti === 'function') {
      let inst = null
      const pending = window.PXPop.openMulti({
        trigger, owner: 'games-facet', title, placement: 'bottom-start', sections: build(), live: true,
        footer: { resetLabel: '초기화', applyLabel: resultLabel() },
        onChange, onReset,
        onClose() { pop = null; inst = null },
      })
      Promise.resolve(pending).then(h => { inst = h })
      pop = { update: secs => inst?.update?.(secs, resultLabel()) }
    } else {
      pop = openLocalMulti({ trigger, title, build, onChange, onReset, resultLabel })
    }
    pop.build = build
  }

  const draw = appended => {
    const n = nFiltered() + (state.lv ? 1 : 0)
    metaEl.innerHTML = `<span class="num">수업 게임 ${state.total}개</span><span>${n || state.q ? '선택한 조건에 맞는 게임입니다' : '카드를 누르면 빠른 미리보기가 열립니다'}</span>`
    if (!state.items.length) {
      const hasCond = Boolean(n || state.q || state.lv)
      gridEl.innerHTML = emptyBoxHTML(
        hasCond ? 't2-empty-search' : 't2-creator-studio',
        hasCond ? '조건에 맞는 수업 게임이 없습니다' : '아직 등록된 수업 게임이 없습니다',
        hasCond ? '학년이나 교과 조건을 줄이면 더 많은 게임을 찾을 수 있습니다.' : '첫 번째 수업 게임을 올려 선생님들과 나누어 보십시오.',
        hasCond ? '<button type="button" class="px-dv-btn-soft" data-g-reset>조건 초기화</button>' : '',
      )
      moreEl.innerHTML = ''
      return
    }
    const grid = gridEl.querySelector('.px-dv-ggrid')
    if (appended && grid) grid.insertAdjacentHTML('beforeend', appended.map(g => gameCardHTML(g, state.pref)).join(''))
    else gridEl.innerHTML = `<div class="px-dv-ggrid${state.pref.size === 'large' ? ' is-large' : ''}">${state.items.map(g => gameCardHTML(g, state.pref)).join('')}</div>`
    moreEl.innerHTML = state.hasMore ? '<button type="button" class="px-dv-btn-ghost" data-g-loadmore>게임 더 보기</button>' : ''
  }

  let loadCtrl = null
  let loadTimer = 0
  signal.addEventListener('abort', () => { loadCtrl?.abort(); clearTimeout(loadTimer) }, { once: true })
  const load = async (append = false) => {
    loadCtrl?.abort()
    const ctl = new AbortController()
    loadCtrl = ctl
    if (!append && !state.items.length) gridEl.innerHTML = '<div class="px-dv-ggrid is-skel" aria-hidden="true">' + '<div class="px-dv-skel is-card"></div>'.repeat(4) + '</div>'
    gridEl.setAttribute('aria-busy', 'true')
    const sp = new URLSearchParams({ board: 'showcase', facets: '1', limit: String(PAGE), sort: state.sort })
    if (state.q) sp.set('q', state.q)
    if (levels().length) sp.set('sl', levels().join(','))
    for (const k of ['gr', 'ge', 'sb', 'us', 'en']) if (state[k].length) sp.set(k, state[k].join(','))
    if (state.pref.hideBroken) sp.set('hideBroken', '1')
    if (append && state.cursor) sp.set('cursor', state.cursor)
    try {
      const res = await api('/api/posts?' + sp.toString(), { signal: ctl.signal })
      if (ctl.signal.aborted || signal.aborted) return
      const rows = res.items || []
      state.items = append ? [...state.items, ...rows] : rows
      state.cursor = res.nextCursor || null
      state.hasMore = Boolean(res.hasMore && res.nextCursor)
      state.total = res.total ?? state.items.length
      if (res.facets && typeof res.facets === 'object') state.facets = res.facets
      draw(append ? rows : null)
      if (append && rows.length) gridEl.querySelector(`[data-post-id="${CSS.escape(rows[0].id)}"] .px-dv-gtitle`)?.focus({ preventScroll: false })
      if (pop?.build) pop.update?.(pop.build())
    } catch (err) {
      if (err?.name !== 'AbortError' && !ctl.signal.aborted) gridEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    } finally {
      if (ctl === loadCtrl) gridEl.removeAttribute('aria-busy')
    }
  }
  const scheduleLoad = () => { clearTimeout(loadTimer); loadTimer = setTimeout(() => load(false), 150) }

  const reset = () => {
    state.q = ''; state.lv = ''
    for (const k of ALL_AXES) state[k] = []
    const inp = strip.querySelector('[data-g-q]')
    inp.value = ''
    strip.classList.remove('is-q-open')
    syncStrip(); syncUrl(); scheduleLoad()
  }

  host.addEventListener('input', e => {
    if (!e.target.matches('[data-g-q]')) return
    state.q = e.target.value.trim()
    syncStrip(); syncUrl(); scheduleLoad()
  }, { signal })

  host.addEventListener('focusout', e => {
    if (e.target.matches('[data-g-q]') && !e.target.value.trim()) strip.classList.remove('is-q-open')
  }, { signal })

  host.addEventListener('click', e => {
    const qp = e.target.closest('[data-qp]')
    if (qp) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      const card = qp.closest('[data-px-item]')
      openQuickPreview(qp.dataset.qp, card?.querySelector('.px-dv-gtitle') || qp, {
        signal,
        onBookmark(id, next) {
          const it = state.items.find(x => x.id === id)
          if (it) it.viewer = { ...(it.viewer || {}), bookmarked: next }
        },
      })
      return
    }
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.gLv != null) {
      state.lv = b.dataset.gLv
      if (state.lv) {
        const allowed = levels()
        state.gr = state.gr.filter(g => allowed.includes(g[0]))
      }
      syncStrip(); syncUrl(); scheduleLoad()
    } else if (b.dataset.gAxis) {
      openFacets(b, AXES[b.dataset.gAxis], [b.dataset.gAxis])
    } else if (b.matches('[data-g-more]')) {
      openFacets(b, '세부 조건', MORE_AXES)
    } else if (b.matches('[data-g-allf]')) {
      openFacets(b, '게임 필터', ALL_AXES)
    } else if (b.matches('[data-g-qopen]')) {
      strip.classList.add('is-q-open')
      strip.querySelector('[data-g-q]').focus()
    } else if (b.matches('[data-g-reset]')) {
      reset()
    } else if (b.matches('[data-g-sort]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', owner: 'games-sort', title: '정렬 기준', placement: 'bottom-end',
        items: SORTS.map(s => ({ ...s, selected: state.sort === s.value })),
        onSelect(it) { state.sort = it.value; syncStrip(); syncUrl(); load(false) },
      })
    } else if (b.matches('[data-g-view]')) {
      window.PXPop?.openViewSettings?.({
        trigger: b, owner: 'games-view', title: '게임 목록 보기 설정',
        rows: [
          { key: 'size', label: '카드 크기', type: 'segment', value: state.pref.size, options: [{ value: 'normal', label: '기본' }, { value: 'large', label: '크게' }] },
          { key: 'metrics', label: '좋아요·실행 수 표시', type: 'switch', value: state.pref.metrics !== false },
          { key: 'hideBroken', label: '링크 확인 필요 게임 숨기기', type: 'switch', value: Boolean(state.pref.hideBroken) },
        ],
        onChange(key, val) {
          state.pref[key] = val
          saveViewPref('games', state.pref)
          if (key === 'hideBroken') load(false)
          else draw(null)
        },
        onReset() {
          state.pref = { ...VIEW_DEFAULT }
          saveViewPref('games', state.pref)
          load(false)
        },
      })
    } else if (b.matches('[data-g-loadmore]')) {
      b.disabled = true
      load(true)
    } else if (b.dataset.bm) {
      const id = b.dataset.bm
      toggleBookmark(id, b, next => {
        const it = state.items.find(x => x.id === id)
        if (it) it.viewer = { ...(it.viewer || {}), bookmarked: next }
      })
    }
  }, { signal })

  signal.addEventListener('abort', () => { pop?.close?.(); window.PXPop?.close?.('games-facet') }, { once: true })
  syncStrip()
  await load(false)
}
