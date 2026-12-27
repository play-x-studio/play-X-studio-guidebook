// 연수 자료 (#division/training · 단독 자료팩 + 시리즈 진도 바 + 1행 px-pop 필터)
import {
  api, currentUser, escHtml, ico, dictLabel, formatBytes,
  TRAINING_CATS, SCHOOL_LEVELS, DIFFICULTIES, parseFilterSeg, serializeFilterSeg, toast, emptyBoxHTML,
} from './api.js'

const KIND_ICONS = { slides: 'file-text', pack: 'layers', curriculum: 'calendar', review: 'message-square', links: 'video' }

function trainingRowHTML(it) {
  const tr = it.training || {}
  const catLabel = dictLabel(TRAINING_CATS, it.category, '연수 자료')
  const diffLabel = dictLabel(DIFFICULTIES, tr.difficulty)
  const lvLabels = (tr.targetLevels || []).map(v => dictLabel(SCHOOL_LEVELS, v)).filter(Boolean).slice(0, 2).join('·')
  const metaParts = [catLabel, lvLabels || diffLabel, tr.host || it.author?.nickname || ''].filter(Boolean).slice(0, 3)
  const packs = (it.attachments || []).filter(a => a.kind === 'pack' || a.kind === 'doc')
  const totalSize = packs.reduce((s, a) => s + (a.sizeBytes || 0), 0)
  const seriesProg = tr.seriesTotal > 1 ? { done: tr.seriesCompleted || 0, total: tr.seriesTotal } : null
  const pct = seriesProg ? Math.round((seriesProg.done / seriesProg.total) * 100) : 0
  return `<article class="px-dv-trow" data-px-item>
    <div class="px-dv-tleft">
      <span class="px-dv-tic">${ico(KIND_ICONS[it.category] || 'file-text', 18)}</span>
      <div class="px-dv-tmain">
        <a class="px-dv-ttitle px-dv-ugc" href="#division/post/${escHtml(it.id)}">${escHtml(it.title)}</a>
        ${it.summary ? `<p class="px-dv-tdesc px-dv-ugc">${escHtml(it.summary)}</p>` : ''}
        <div class="px-dv-tmeta num" data-px-meta>
          ${metaParts.map(p => `<span>${escHtml(p)}</span>`).join('')}
          ${seriesProg ? `<span class="px-dv-prog"><i class="px-dv-prog-bar"><b style="width:${pct}%"></b></i>시리즈 ${seriesProg.done}/${seriesProg.total}</span>` : ''}
        </div>
      </div>
    </div>
    <div class="px-dv-tright num">
      ${packs.length ? `<a class="px-dv-pack-btn" href="#division/post/${escHtml(it.id)}">${ico('download', 14)}<span>자료 ${packs.length}개 · ${escHtml(formatBytes(totalSize))}</span></a>` : `<a class="px-dv-btn-subtle" href="#division/post/${escHtml(it.id)}">자세히 보기</a>`}
      <span class="px-dv-metric" data-px-metric>다운로드 ${it.downloadCount || 0}</span>
    </div>
  </article>`
}

export async function mountTraining(host, { filterSeg = '', signal }) {
  const user = currentUser()
  const f = parseFilterSeg(filterSeg)
  const state = { q: f.q || '', cat: f.cat || '', lv: f.lv || '', df: f.df || '', sort: f.sort || 'new', page: Number(f.page) || 1 }

  host.innerHTML = `<div class="px-dv-wrap">
    <header class="px-dv-qhead">
      <div><h1>연수 자료</h1><p>강의안, 실습 자료팩, 시리즈 연수 커리큘럼을 공유하고 내려받습니다.</p></div>
      <div class="px-dv-qacts">${user.roleRank >= 10 ? `<a class="px-dv-btn-primary" href="#division/write/training">${ico('upload', 15)}<span>자료 올리기</span></a>` : ''}</div>
    </header>
    <div class="px-dv-strip" data-px-strip>
      <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" value="${escHtml(state.q)}" placeholder="연수 자료·강사 검색" aria-label="연수 자료 검색" data-tr-q></label>
      <button type="button" class="px-pop-trig${state.cat ? ' has-val' : ''}" data-tr-cat><span>${escHtml(state.cat ? dictLabel(TRAINING_CATS, state.cat) : '유형: 전체')}</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-pop-trig${state.lv ? ' has-val' : ''}" data-tr-lv><span>${escHtml(state.lv ? dictLabel(SCHOOL_LEVELS, state.lv) : '학교급: 전체')}</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-pop-trig${state.df ? ' has-val' : ''}" data-tr-df><span>${escHtml(state.df ? dictLabel(DIFFICULTIES, state.df) : '난이도: 전체')}</span>${ico('chevron-down', 14)}</button>
      <button type="button" class="px-dv-sreset" data-tr-reset${state.cat || state.lv || state.df || state.q ? '' : ' hidden'}>${ico('rotate-ccw', 13)}<span>초기화</span></button>
      <div class="px-dv-sright">
        <button type="button" class="px-pop-trig" data-tr-sort><span>${state.sort === 'downloads' ? '다운로드순' : state.sort === 'event' ? '연수 일시순' : '최신순'}</span>${ico('chevron-down', 14)}</button>
      </div>
    </div>
    <div class="px-dv-resmeta" id="pxTrMeta"></div>
    <div id="pxTrList"></div>
    <div class="px-dv-pager" id="pxTrPager"></div>
  </div>`

  const listEl = host.querySelector('#pxTrList')
  const metaEl = host.querySelector('#pxTrMeta')
  const pagerEl = host.querySelector('#pxTrPager')
  const resetBtn = host.querySelector('[data-tr-reset]')
  const hasFilter = () => Boolean(state.q || state.cat || state.lv || state.df)

  const syncUrl = () => {
    if (resetBtn) resetBtn.hidden = !hasFilter()
    const seg = serializeFilterSeg({ q: state.q, cat: state.cat, lv: state.lv, df: state.df, sort: state.sort === 'new' ? '' : state.sort, page: state.page > 1 ? state.page : '' })
    try { history.replaceState(history.state, '', '#division/training' + (seg ? '/' + seg : '')) } catch {}
  }

  const load = async () => {
    if (resetBtn) resetBtn.hidden = !hasFilter()
    listEl.innerHTML = `<div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>`
    try {
      const sp = new URLSearchParams({ board: 'training', page: String(state.page), limit: '20', sort: state.sort })
      if (state.q) sp.set('q', state.q)
      if (state.cat) sp.set('category', state.cat)
      if (state.lv) sp.set('level', state.lv)
      if (state.df) sp.set('difficulty', state.df)
      const res = await api('/api/posts?' + sp.toString(), { signal })
      if (signal.aborted) return
      const items = res.items || []
      const total = res.total ?? items.length
      metaEl.innerHTML = `<span class="num">전체 ${total}건</span><span>자료팩은 보안 검사 통과 파일만 제공됩니다</span>`
      if (!items.length) {
        const filtered = hasFilter()
        const cta = filtered
          ? '<button type="button" class="px-dv-btn-soft" data-tr-reset>조건 초기화</button>'
          : user.roleRank >= 10 ? '<a class="px-dv-btn-soft" href="#division/write/training">첫 자료 올리기</a>' : ''
        listEl.innerHTML = emptyBoxHTML(
          filtered ? 't2-empty-search' : 't2-creator-studio',
          filtered ? '조건에 맞는 연수 자료가 없습니다' : '아직 등록된 연수 자료가 없습니다',
          filtered ? '검색어나 필터를 줄여 다시 찾아 보십시오.' : '강의안이나 실습 자료팩을 첫 자료로 올려 선생님들과 나누어 보십시오.',
          cta,
        )
        pagerEl.innerHTML = ''
        return
      }
      listEl.innerHTML = items.map(trainingRowHTML).join('')
      const pages = Math.min(50, Math.max(1, Math.ceil(total / 20)))
      pagerEl.innerHTML = pages > 1 ? Array.from({ length: Math.min(pages, 7) }, (_, i) => i + 1).map(n => `<button type="button" class="px-dv-pg num${n === state.page ? ' is-on' : ''}" data-pg="${n}">${n}</button>`).join('') : ''
    } catch (err) {
      if (err?.name !== 'AbortError') listEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  let qTimer = 0
  host.addEventListener('input', e => {
    if (!e.target.matches('[data-tr-q]')) return
    state.q = e.target.value.trim(); state.page = 1
    clearTimeout(qTimer); qTimer = setTimeout(() => { syncUrl(); load() }, 180)
  }, { signal })

  host.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.matches('[data-tr-cat]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '자료 유형', value: state.cat,
        items: [{ value: '', label: '전체 유형' }, ...TRAINING_CATS],
        onSelect(it) { state.cat = it.value; state.page = 1; b.querySelector('span').textContent = it.value ? it.label : '유형: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load() },
      })
    } else if (b.matches('[data-tr-lv]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '대상 학교급', value: state.lv,
        items: [{ value: '', label: '전체 학교급' }, ...SCHOOL_LEVELS],
        onSelect(it) { state.lv = it.value; state.page = 1; b.querySelector('span').textContent = it.value ? it.label : '학교급: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load() },
      })
    } else if (b.matches('[data-tr-df]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '난이도', value: state.df,
        items: [{ value: '', label: '전체 난이도' }, ...DIFFICULTIES],
        onSelect(it) { state.df = it.value; state.page = 1; b.querySelector('span').textContent = it.value ? it.label : '난이도: 전체'; b.classList.toggle('has-val', Boolean(it.value)); syncUrl(); load() },
      })
    } else if (b.matches('[data-tr-sort]')) {
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '정렬 기준', align: 'end', value: state.sort,
        items: [
          { value: 'new', label: '최신순' },
          { value: 'downloads', label: '다운로드순' },
          { value: 'event', label: '연수 일시순' },
        ],
        onSelect(it) { state.sort = it.value; state.page = 1; b.querySelector('span').textContent = it.label; syncUrl(); load() },
      })
    } else if (b.matches('[data-tr-reset]')) {
      location.hash = 'division/training'
    } else if (b.dataset.pg) {
      state.page = Number(b.dataset.pg) || 1; syncUrl(); load(); window.scrollTo(0, 0)
    }
  }, { signal })

  await load()
}
