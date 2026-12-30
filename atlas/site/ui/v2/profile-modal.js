'use strict'
// Play-X Studio 공용 기본 정보 1회 입력 모달 & NEIS 학교 검색기 (PRD v2)
// 랜딩(/)과 가이드(/guide/)·마이페이지가 동일한 모듈을 공유합니다. 인라인 style 속성을 쓰지 않습니다(CSP style-src 'self').
;(function () {
  if (window.PXProfileModal) return

  const LEVELS = [
    ['elementary', '초등', '초등학교'],
    ['middle', '중등', '중학교'],
    ['high', '고등', '고등학교'],
    ['other', '기타', '기타']
  ]
  const LEVEL_LABEL = Object.fromEntries(LEVELS.map(([k, , full]) => [k, full]))
  const AUTO_NICK_RE = /^교사_[0-9a-f]{8}$/
  const GOOGLE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.2a7.2 7.2 0 0 1 0-4.4V6.7H1.3a12 12 0 0 0 0 10.6l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.9 11.9 0 0 0 12 0 12 12 0 0 0 1.3 6.7l4 3.1c.9-2.9 3.6-5 6.7-5Z"/></svg>'
  const SEARCH_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>'
  const CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const norm = s => String(s ?? '').normalize('NFC').replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim()
  const isAuto = s => AUTO_NICK_RE.test(String(s || '').trim())
  const draftKey = email => 'px-onb-draft:' + String(email || '').trim().toLowerCase()

  function readDraft(email) {
    if (!email) return null
    try {
      const raw = sessionStorage.getItem(draftKey(email))
      return raw ? JSON.parse(raw) : null
    } catch { return null }
  }
  function saveDraft(email, data) {
    if (!email) return
    try { sessionStorage.setItem(draftKey(email), JSON.stringify(data)) } catch {}
  }
  function clearDraft(email) {
    if (!email) return
    try { sessionStorage.removeItem(draftKey(email)) } catch {}
  }

  /* ── 재사용 가능한 NEIS 학교 검색 위젯 (모달 · 마이페이지 공용) ── */
  function createSchoolPicker(container, opts = {}) {
    const schoolCache = new Map()
    let abortCtrl = null
    let timer = 0
    let seq = 0
    let composing = false
    let disposed = false

    const state = {
      source: opts.initial?.schoolSource || (opts.initial?.schoolName ? (opts.initial?.schoolCode ? 'neis' : 'manual') : ''),
      name: opts.initial?.schoolName || '',
      code: opts.initial?.schoolCode || '',
      officeCode: opts.initial?.schoolOfficeCode || '',
      officeName: opts.initial?.schoolOfficeName || '',
      kind: opts.initial?.schoolKind || '',
      level: opts.initial?.schoolLevel || '',
      address: opts.initial?.address || '',
      query: '',
      items: [],
      regionFilter: '',
      activeIdx: 0,
      loading: false,
      searched: false,
      dropdownOpen: false,
      manual: opts.initial?.schoolSource === 'manual' && !opts.initial?.schoolCode && Boolean(opts.initial?.schoolName),
      neisDelayed: false,
      delayMsg: ''
    }

    if (state.manual && state.name) {
      // 마이페이지에서 이미 직접 입력 저장된 학교는 선택 카드 형태로 깔끔히 표시합니다.
      state.manual = false
    }

    const notify = () => {
      if (typeof opts.onChange === 'function') opts.onChange(getValue())
    }

    function getValue() {
      if (state.manual) {
        const cleanName = norm(state.name)
        return {
          schoolSource: cleanName ? 'manual' : '',
          schoolName: cleanName,
          schoolCode: '',
          schoolOfficeCode: '',
          schoolOfficeName: '',
          schoolKind: '',
          schoolLevel: state.level || '',
          valid: cleanName.length >= 2 && Boolean(state.level)
        }
      }
      if (state.source === 'neis' && state.code && state.name) {
        return {
          schoolSource: 'neis',
          schoolName: state.name,
          schoolCode: state.code,
          schoolOfficeCode: state.officeCode,
          schoolOfficeName: state.officeName,
          schoolKind: state.kind,
          schoolLevel: state.level || 'other',
          valid: true
        }
      }
      if (state.source === 'manual' && state.name) {
        return {
          schoolSource: 'manual',
          schoolName: state.name,
          schoolCode: '',
          schoolOfficeCode: '',
          schoolOfficeName: '',
          schoolKind: '',
          schoolLevel: state.level || 'other',
          valid: state.name.length >= 2 && Boolean(state.level)
        }
      }
      return {
        schoolSource: '',
        schoolName: '',
        schoolCode: '',
        schoolOfficeCode: '',
        schoolOfficeName: '',
        schoolKind: '',
        schoolLevel: state.level || '',
        valid: false
      }
    }

    function filteredItems() {
      if (!state.regionFilter) return state.items
      return state.items.filter(it => (it.officeShort || '') === state.regionFilter)
    }

    function cancelSearch() {
      clearTimeout(timer)
      timer = 0
      if (abortCtrl) { abortCtrl.abort(); abortCtrl = null }
    }

    async function runSearch(raw) {
      const q = norm(raw)
      if (q.replace(/\s+/g, '').length < 2) {
        cancelSearch()
        state.items = []
        state.loading = false
        state.searched = false
        state.dropdownOpen = false
        paintDropdown()
        return
      }
      const key = q.toLowerCase()
      if (schoolCache.has(key)) {
        const cached = schoolCache.get(key)
        applySearchResult(cached)
        return
      }
      cancelSearch()
      const mySeq = ++seq
      abortCtrl = new AbortController()
      state.loading = true
      state.dropdownOpen = true
      paintDropdown()
      try {
        const res = await fetch('/api/onboarding/schools?q=' + encodeURIComponent(q), {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: abortCtrl.signal
        })
        if (disposed || mySeq !== seq) return
        if (res.status === 401) {
          state.loading = false
          opts.onSessionExpired?.()
          return
        }
        if (res.status === 429) {
          state.loading = false
          state.searched = true
          state.items = []
          state.delayMsg = '잠시 후 다시 검색하거나 직접 입력해 주세요.'
          paintDropdown()
          return
        }
        const data = await res.json().catch(() => null)
        if (disposed || mySeq !== seq) return
        if (!res.ok || !data) throw Error('search_failed')
        if (data.ok === true) {
          if (schoolCache.size > 40) schoolCache.delete(schoolCache.keys().next().value)
          schoolCache.set(key, data)
        }
        applySearchResult(data)
      } catch (err) {
        if (disposed || mySeq !== seq || err?.name === 'AbortError') return
        switchToManual(true, '학교 검색 응답이 지연되어 직접 입력으로 전환했습니다.')
      }
    }

    function applySearchResult(data) {
      state.loading = false
      state.searched = true
      if (data.fallbackRequired) {
        switchToManual(true, data.message || '학교 검색 응답이 지연되어 직접 입력으로 전환했습니다.')
        return
      }
      state.items = Array.isArray(data.items) ? data.items : []
      state.regionFilter = ''
      state.activeIdx = 0
      state.dropdownOpen = true
      paintDropdown()
    }

    function switchToManual(delayed, message) {
      cancelSearch()
      state.manual = true
      state.neisDelayed = Boolean(delayed)
      state.delayMsg = message || ''
      state.source = 'manual'
      if (!state.name && state.query) state.name = norm(state.query)
      state.code = ''
      state.officeCode = ''
      state.officeName = ''
      state.kind = ''
      state.dropdownOpen = false
      renderFull()
      notify()
      container.querySelector('[data-pm-manual-input]')?.focus({ preventScroll: true })
    }

    function pickItem(item) {
      if (!item) return
      cancelSearch()
      state.source = 'neis'
      state.name = item.name
      state.code = item.code
      state.officeCode = item.officeCode
      state.officeName = item.officeName || ''
      state.kind = item.kind || ''
      state.level = item.level || 'other'
      state.address = item.address || ''
      state.manual = false
      state.neisDelayed = false
      state.dropdownOpen = false
      renderFull()
      notify()
    }

    function paintDropdown() {
      const box = container.querySelector('[data-pm-dropdown]')
      if (!box) return
      const shouldShow = state.dropdownOpen && !state.manual && !(state.source && state.name)
      box.hidden = !shouldShow
      if (!shouldShow) return
      const offices = [...new Set(state.items.map(it => it.officeShort).filter(Boolean))]
      const showRegions = offices.length >= 2 && state.items.length >= 4
      const shown = filteredItems()
      if (state.activeIdx >= shown.length) state.activeIdx = 0

      const regionHTML = showRegions
        ? `<div class="px-pm-regions">${['', ...offices].map(o => `<button type="button" class="px-pm-reg${state.regionFilter === o ? ' is-on' : ''}" data-pm-reg="${esc(o)}">${esc(o || '전체')}</button>`).join('')}</div>`
        : ''

      let listHTML = ''
      if (state.loading) {
        listHTML = '<li class="px-pm-empty">학교를 찾고 있습니다...</li>'
      } else if (shown.length) {
        listHTML = shown.map((it, i) => {
          const shortKind = (it.kind || '').replace(/학교$/, '') || '기타'
          const sub = it.address || it.officeName || ''
          return `<li><button type="button" class="px-pm-opt-btn${i === state.activeIdx ? ' is-active' : ''}" role="option" aria-selected="${i === state.activeIdx}" data-pm-pick="${esc(it.code)}"><span class="px-pm-opt-main"><b>${esc(it.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="px-pm-opt-meta">${esc(it.officeShort ? `${it.officeShort} · ${shortKind}` : shortKind)}</span></button></li>`
        }).join('')
      } else if (state.searched) {
        listHTML = `<li class="px-pm-empty">‘${esc(norm(state.query))}’ 검색 결과가 없습니다.</li>`
      }

      box.innerHTML = `${regionHTML}<ul class="px-pm-list" role="listbox" aria-label="학교 검색 결과">${listHTML}</ul><div class="px-pm-list-foot"><span>유치원·교육청·신설교가 없나요?</span><button type="button" class="px-pm-link" data-pm-to-manual>직접 입력하기</button></div>`
    }

    function renderFull() {
      const hasPicked = !state.manual && Boolean(state.name) && (state.source === 'neis' || state.source === 'manual')
      const labelTitle = opts.label || '소속 학교'

      if (hasPicked) {
        const subParts = state.source === 'neis'
          ? [state.address || state.officeName, state.kind || LEVEL_LABEL[state.level]].filter(Boolean)
          : ['직접 입력', LEVEL_LABEL[state.level]].filter(Boolean)
        container.innerHTML = `<div class="px-pm-fld">
          ${opts.hideLabel ? '' : `<span class="px-pm-label">${esc(labelTitle)}</span>`}
          <div class="px-pm-picked" data-pm-picked>
            <div class="px-pm-picked-main">
              <b>${esc(state.name)}</b>
              ${subParts.length ? `<small>${esc(subParts.join(' · '))}</small>` : ''}
            </div>
            <button type="button" class="px-pm-link" data-pm-clear>변경</button>
          </div>
        </div>`
        return
      }

      if (state.manual) {
        const segBtns = LEVELS.map(([k, shortLabel]) =>
          `<button type="button" role="radio" aria-checked="${state.level === k}" class="${state.level === k ? 'is-on' : ''}" data-pm-level="${k}">${shortLabel}</button>`
        ).join('')
        container.innerHTML = `<div class="px-pm-inline">
          ${state.neisDelayed ? `<div class="px-pm-fallback" role="status"><span>${esc(state.delayMsg || '학교 검색 응답이 지연되어 직접 입력으로 전환했습니다.')}</span><button type="button" class="px-pm-link" data-pm-to-search>다시 검색</button></div>` : ''}
          <div class="px-pm-fld">
            <div class="px-pm-label"><label for="pxPmManual">소속 학교 · 기관</label><button type="button" class="px-pm-link" data-pm-to-search>학교 검색으로</button></div>
            <input id="pxPmManual" class="px-pm-inp" type="text" maxlength="60" value="${esc(state.name)}" placeholder="예: 서울새빛유치원, 경기도교육청" autocomplete="organization" data-pm-manual-input>
          </div>
          ${opts.hideManualLevel ? '' : `<div class="px-pm-fld">
            <span class="px-pm-label">학교급</span>
            <div class="px-pm-seg" role="radiogroup" aria-label="학교급 선택">${segBtns}</div>
          </div>`}
        </div>`
        return
      }

      container.innerHTML = `<div class="px-pm-fld">
        ${opts.hideLabel ? '' : `<div class="px-pm-label"><label for="pxPmSchool">${esc(labelTitle)}</label><span class="px-pm-opt">지역 + 학교명 검색</span></div>`}
        <div class="px-pm-inp-wrap">
          <span class="px-pm-ico-left">${SEARCH_SVG}</span>
          <input id="pxPmSchool" class="px-pm-inp has-left" type="search" maxlength="40" value="${esc(state.query)}" placeholder="예: 용인초당초, 수원 중앙초" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="${state.dropdownOpen}" data-pm-school-input>
        </div>
        <div class="px-pm-results" data-pm-dropdown hidden></div>
      </div>`
      paintDropdown()
    }

    const onInput = e => {
      if (e.target.matches('[data-pm-school-input]')) {
        state.query = e.target.value
        if (composing) return
        clearTimeout(timer)
        timer = setTimeout(() => { void runSearch(state.query) }, 300)
        return
      }
      if (e.target.matches('[data-pm-manual-input]')) {
        state.name = e.target.value
        state.source = norm(state.name) ? 'manual' : ''
        notify()
      }
    }

    const onCompStart = e => {
      if (e.target.matches('[data-pm-school-input]')) composing = true
    }
    const onCompEnd = e => {
      if (!e.target.matches('[data-pm-school-input]')) return
      composing = false
      state.query = e.target.value
      clearTimeout(timer)
      timer = setTimeout(() => { void runSearch(state.query) }, 220)
    }

    const onFocusIn = e => {
      if (e.target.matches('[data-pm-school-input]')) {
        e.target.scrollIntoView({ block: 'nearest' })
        if (state.items.length || state.searched) {
          state.dropdownOpen = true
          paintDropdown()
        }
      }
    }

    const onKeyDown = e => {
      if (!e.target.matches('[data-pm-school-input]') || composing || e.isComposing || e.keyCode === 229) return
      const shown = filteredItems()
      if (e.key === 'Escape' && state.dropdownOpen) {
        e.preventDefault()
        e.stopPropagation()
        state.dropdownOpen = false
        paintDropdown()
        return
      }
      if (!state.dropdownOpen || !shown.length) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        state.activeIdx = (state.activeIdx + 1) % shown.length
        paintDropdown()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        state.activeIdx = (state.activeIdx - 1 + shown.length) % shown.length
        paintDropdown()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        pickItem(shown[state.activeIdx])
      }
    }

    const onClick = e => {
      const pickBtn = e.target.closest('[data-pm-pick]')
      if (pickBtn) {
        const found = state.items.find(it => it.code === pickBtn.dataset.pmPick)
        if (found) pickItem(found)
        return
      }
      const regBtn = e.target.closest('[data-pm-reg]')
      if (regBtn) {
        state.regionFilter = regBtn.dataset.pmReg || ''
        state.activeIdx = 0
        paintDropdown()
        return
      }
      if (e.target.closest('[data-pm-clear]')) {
        state.source = ''
        state.name = ''
        state.code = ''
        state.officeCode = ''
        state.officeName = ''
        state.kind = ''
        state.address = ''
        state.manual = false
        state.neisDelayed = false
        state.query = ''
        state.items = []
        state.searched = false
        state.dropdownOpen = false
        renderFull()
        notify()
        container.querySelector('[data-pm-school-input]')?.focus({ preventScroll: true })
        return
      }
      if (e.target.closest('[data-pm-to-manual]')) {
        switchToManual(false, '')
        return
      }
      if (e.target.closest('[data-pm-to-search]')) {
        state.manual = false
        state.neisDelayed = false
        state.source = ''
        state.name = ''
        state.query = ''
        state.items = []
        state.searched = false
        state.dropdownOpen = false
        renderFull()
        notify()
        container.querySelector('[data-pm-school-input]')?.focus({ preventScroll: true })
        return
      }
      const lvBtn = e.target.closest('[data-pm-level]')
      if (lvBtn) {
        state.level = lvBtn.dataset.pmLevel || ''
        renderFull()
        notify()
      }
    }

    container.addEventListener('input', onInput)
    container.addEventListener('compositionstart', onCompStart)
    container.addEventListener('compositionend', onCompEnd)
    container.addEventListener('focusin', onFocusIn)
    container.addEventListener('keydown', onKeyDown)
    container.addEventListener('click', onClick)
    renderFull()

    return {
      getValue,
      focus() {
        (container.querySelector('[data-pm-school-input]') || container.querySelector('[data-pm-manual-input]') || container.querySelector('[data-pm-clear]'))?.focus({ preventScroll: true })
      },
      destroy() {
        disposed = true
        cancelSearch()
        container.removeEventListener('input', onInput)
        container.removeEventListener('compositionstart', onCompStart)
        container.removeEventListener('compositionend', onCompEnd)
        container.removeEventListener('focusin', onFocusIn)
        container.removeEventListener('keydown', onKeyDown)
        container.removeEventListener('click', onClick)
      }
    }
  }

  /* ── 1회 기본 정보 입력 모달 싱글톤 ── */
  let active = null

  function close() {
    if (!active) return
    const cur = active
    active = null
    cur.cleanup()
  }

  function open(options = {}) {
    const email = String(options.email || '').trim()
    if (active) {
      if (active.email === email && active.dlg.isConnected) return active.handle
      close()
    }

    const baseDraft = options.draft || {}
    const savedLocal = readDraft(email)
    const ownNick = !baseDraft.isAutoNickname && baseDraft.currentNickname && !isAuto(baseDraft.currentNickname)
      ? baseDraft.currentNickname : ''
    const hasExistingIdentity = options.mode === 'existing'
      && Boolean(norm(baseDraft.name)) && !isAuto(baseDraft.name)
      && Boolean(ownNick)

    const st = {
      name: norm(savedLocal?.name || (isAuto(baseDraft.name) ? '' : baseDraft.name) || ''),
      nickname: norm(savedLocal?.nickname || (baseDraft.isAutoNickname ? '' : baseDraft.nickname) || ''),
      role: norm(baseDraft.role || '수업 게임 제작자'),
      expanded: !hasExistingIdentity,
      nickState: 'idle', // idle | checking | ok | err
      nickErr: '',
      formErr: '',
      saving: false
    }
    if (st.nickname) {
      if (st.nickname === ownNick) st.nickState = 'ok'
      else if (st.nickname.length < 2 || isAuto(st.nickname)) { st.nickState = 'err'; st.nickErr = '2자 이상 입력해 주세요.' }
    }

    const initialSchool = savedLocal?.schoolName ? savedLocal : baseDraft
    const nickCache = new Map()
    let nickAbort = null
    let nickTimer = 0
    let nickSeq = 0
    let picker = null
    let closed = false

    const dlg = document.createElement('dialog')
    dlg.className = 'px-pm-dlg' + (hasExistingIdentity ? ' is-compact' : '')
    dlg.setAttribute('aria-modal', 'true')
    dlg.setAttribute('aria-labelledby', 'pxPmTitle')
    dlg.setAttribute('data-profile-onboarding-modal', '')

    function persistDraft() {
      const sv = picker ? picker.getValue() : {}
      saveDraft(email, {
        name: st.name,
        nickname: st.nickname,
        schoolSource: sv.schoolSource || '',
        schoolName: sv.schoolName || '',
        schoolCode: sv.schoolCode || '',
        schoolOfficeCode: sv.schoolOfficeCode || '',
        schoolOfficeName: sv.schoolOfficeName || '',
        schoolKind: sv.schoolKind || '',
        schoolLevel: sv.schoolLevel || ''
      })
    }

    function canSave() {
      if (st.saving) return false
      if (st.name.length < 2 || isAuto(st.name)) return false
      if (st.nickname.length < 2 || isAuto(st.nickname)) return false
      if (st.nickState === 'err') return false
      const sv = picker ? picker.getValue() : { valid: false }
      return Boolean(sv.valid)
    }

    function syncSubmitBtn() {
      const btn = dlg.querySelector('[data-pm-submit]')
      if (!btn) return
      btn.disabled = !canSave()
      btn.textContent = st.saving ? '저장하고 있습니다...' : (hasExistingIdentity ? '저장하고 가이드북 보기' : '저장하고 시작하기')
    }

    function syncNickUI() {
      const inp = dlg.querySelector('[data-pm-nick]')
      const ico = dlg.querySelector('[data-pm-nick-ico]')
      const errEl = dlg.querySelector('[data-pm-nick-err]')
      if (inp) inp.classList.toggle('is-err', st.nickState === 'err')
      if (ico) {
        ico.innerHTML = st.nickState === 'ok' ? CHECK_SVG : ''
        ico.hidden = st.nickState !== 'ok'
      }
      if (errEl) {
        errEl.textContent = st.nickState === 'err' ? st.nickErr : ''
        errEl.hidden = st.nickState !== 'err'
      }
      syncSubmitBtn()
    }

    function syncFormErr() {
      const el = dlg.querySelector('[data-pm-form-err]')
      if (!el) return
      el.textContent = st.formErr
      el.hidden = !st.formErr
    }

    async function checkNicknameRemote(raw) {
      const cleaned = norm(raw)
      if (!cleaned) { st.nickState = 'idle'; st.nickErr = ''; syncNickUI(); return }
      if (cleaned.length < 2 || cleaned.length > 24) {
        st.nickState = 'err'; st.nickErr = '2자 이상 24자 이하로 입력해 주세요.'; syncNickUI(); return
      }
      if (isAuto(cleaned)) {
        st.nickState = 'err'; st.nickErr = '직접 사용할 닉네임을 입력해 주세요.'; syncNickUI(); return
      }
      if (ownNick && cleaned === ownNick) {
        st.nickState = 'ok'; st.nickErr = ''; syncNickUI(); return
      }
      if (nickCache.has(cleaned)) {
        const hit = nickCache.get(cleaned)
        st.nickState = hit.available ? 'ok' : 'err'
        st.nickErr = hit.available ? '' : (hit.message || '이미 사용 중인 닉네임입니다.')
        syncNickUI()
        return
      }
      if (nickAbort) { nickAbort.abort(); nickAbort = null }
      const mySeq = ++nickSeq
      nickAbort = new AbortController()
      st.nickState = 'checking'
      syncNickUI()
      try {
        const res = await fetch('/api/onboarding/nickname?value=' + encodeURIComponent(cleaned), {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: nickAbort.signal
        })
        if (closed || mySeq !== nickSeq) return
        if (res.status === 401) { options.onSessionExpired?.(); return }
        const data = await res.json().catch(() => null)
        if (closed || mySeq !== nickSeq) return
        if (!res.ok || !data) {
          // 네트워크 지연 시 저장 단계에서 서버가 최종 검증하도록 차단하지 않습니다.
          st.nickState = 'idle'; st.nickErr = ''; syncNickUI(); return
        }
        nickCache.set(cleaned, data)
        st.nickState = data.available ? 'ok' : 'err'
        st.nickErr = data.available ? '' : (data.message || '이미 사용 중인 닉네임입니다.')
        syncNickUI()
      } catch (err) {
        if (closed || mySeq !== nickSeq || err?.name === 'AbortError') return
        st.nickState = 'idle'; st.nickErr = ''; syncNickUI()
      }
    }

    function renderIdentitySlot() {
      const slot = dlg.querySelector('[data-pm-identity]')
      if (!slot) return
      dlg.classList.toggle('is-compact', !st.expanded)
      if (!st.expanded) {
        const label = st.name && st.nickname && st.name !== st.nickname ? `${st.name} · ${st.nickname}` : (st.name || st.nickname)
        slot.innerHTML = `<div class="px-pm-summary">
          <div class="px-pm-summary-main"><b>${esc(label)}</b><small>${esc(st.role)}</small></div>
          <button type="button" class="px-pm-link" data-pm-expand>수정</button>
        </div>`
        return
      }
      slot.innerHTML = `<div class="px-pm-row2">
        <div class="px-pm-fld">
          <label class="px-pm-label" for="pxPmName">이름</label>
          <input id="pxPmName" class="px-pm-inp" type="text" maxlength="24" required autocomplete="name" value="${esc(st.name)}" placeholder="실명 입력" data-pm-name>
        </div>
        <div class="px-pm-fld">
          <label class="px-pm-label" for="pxPmNick">닉네임</label>
          <div class="px-pm-inp-wrap">
            <input id="pxPmNick" class="px-pm-inp has-right" type="text" minlength="2" maxlength="24" required autocomplete="nickname" value="${esc(st.nickname)}" placeholder="게시판 표시 이름" data-pm-nick>
            <span class="px-pm-ico-right" data-pm-nick-ico hidden></span>
          </div>
          <p class="px-pm-err" role="alert" data-pm-nick-err hidden></p>
        </div>
      </div>`
      syncNickUI()
    }

    const titleText = hasExistingIdentity ? '소속 학교를 알려주세요' : '기본 정보를 입력해 주세요'
    const subText = hasExistingIdentity
      ? '한 번만 선택하면 마이페이지와 분과 프로필에 바로 연동됩니다.'
      : '가입 승인과 마이페이지 프로필에 바로 연결됩니다.'

    dlg.innerHTML = `<div class="px-pm-grab" aria-hidden="true"></div>
      <form class="px-pm-form" novalidate data-pm-form>
        <div class="px-pm-scroll">
          <div class="px-pm-head">
            ${email ? `<div class="px-pm-acct">${GOOGLE_SVG}<span>${esc(email)}</span></div>` : ''}
            <h2 id="pxPmTitle" tabindex="-1">${titleText}</h2>
            <p>${subText}</p>
          </div>
          <div class="px-pm-fields">
            <div data-pm-identity></div>
            <div data-pm-school-slot></div>
          </div>
          <p class="px-pm-err" role="alert" data-pm-form-err hidden></p>
        </div>
        <div class="px-pm-foot">
          <p class="px-pm-privacy">이름과 소속 학교는 운영자 확인용으로만 쓰며 게시판에는 닉네임만 보입니다.</p>
          <button type="submit" class="px-pm-cta" data-pm-submit disabled></button>
          ${typeof options.onLogout === 'function' ? '<div class="px-pm-sub-act"><button type="button" class="px-pm-subtle" data-pm-logout>다른 계정으로 로그인</button></div>' : ''}
        </div>
      </form>`

    document.body.append(dlg)
    renderIdentitySlot()
    picker = createSchoolPicker(dlg.querySelector('[data-pm-school-slot]'), {
      initial: initialSchool,
      onChange() {
        st.formErr = ''
        syncFormErr()
        persistDraft()
        syncSubmitBtn()
      },
      onSessionExpired: options.onSessionExpired
    })
    syncSubmitBtn()

    // 로컬에 복원된 새 닉네임이 있으면 1회 중복 확인
    if (st.nickname && st.nickname !== ownNick && st.nickState === 'idle') {
      void checkNicknameRemote(st.nickname)
    }

    const onCancel = e => { e.preventDefault() }
    const onInput = e => {
      if (e.target.matches('[data-pm-name]')) {
        st.name = norm(e.target.value)
        st.formErr = ''
        syncFormErr()
        persistDraft()
        syncSubmitBtn()
        return
      }
      if (e.target.matches('[data-pm-nick]')) {
        st.nickname = norm(e.target.value)
        st.formErr = ''
        syncFormErr()
        persistDraft()
        clearTimeout(nickTimer)
        if (!st.nickname) { st.nickState = 'idle'; st.nickErr = ''; syncNickUI(); return }
        if (st.nickname.length < 2) { st.nickState = 'err'; st.nickErr = '2자 이상 입력해 주세요.'; syncNickUI(); return }
        if (isAuto(st.nickname)) { st.nickState = 'err'; st.nickErr = '직접 사용할 닉네임을 입력해 주세요.'; syncNickUI(); return }
        if (ownNick && st.nickname === ownNick) { st.nickState = 'ok'; st.nickErr = ''; syncNickUI(); return }
        nickTimer = setTimeout(() => { void checkNicknameRemote(st.nickname) }, 350)
      }
    }

    const onClick = e => {
      if (e.target.closest('[data-pm-expand]')) {
        st.expanded = true
        renderIdentitySlot()
        dlg.querySelector('[data-pm-name]')?.focus({ preventScroll: true })
        return
      }
      if (e.target.closest('[data-pm-logout]')) {
        const btn = e.target.closest('[data-pm-logout]')
        btn.disabled = true
        clearDraft(email)
        close()
        void options.onLogout?.()
      }
    }

    const onSubmit = async e => {
      e.preventDefault()
      if (!canSave()) return
      const sv = picker.getValue()
      st.saving = true
      st.formErr = ''
      syncFormErr()
      syncSubmitBtn()
      try {
        const payload = {
          name: st.name,
          nickname: st.nickname,
          schoolSource: sv.schoolSource,
          schoolName: sv.schoolName,
          schoolCode: sv.schoolCode,
          schoolOfficeCode: sv.schoolOfficeCode,
          schoolKind: sv.schoolKind,
          schoolLevel: sv.schoolLevel
        }
        const res = await fetch('/api/onboarding/profile', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000)
        })
        if (closed) return
        const data = await res.json().catch(() => ({}))
        if (res.status === 401) {
          st.saving = false
          st.formErr = '인증이 만료되었습니다. 다시 로그인해 주세요.'
          syncFormErr()
          syncSubmitBtn()
          options.onSessionExpired?.()
          return
        }
        if (res.status === 409 && data?.error?.code === 'nickname_taken') {
          st.saving = false
          st.expanded = true
          st.nickState = 'err'
          st.nickErr = data.error.message || '이미 사용 중인 닉네임입니다.'
          nickCache.set(st.nickname, { available: false, message: st.nickErr })
          renderIdentitySlot()
          dlg.querySelector('[data-pm-nick]')?.focus({ preventScroll: true })
          return
        }
        if (!res.ok) {
          st.saving = false
          st.formErr = data?.error?.message || '저장에 실패했습니다. 잠시 후 다시 시도해 주세요.'
          syncFormErr()
          syncSubmitBtn()
          return
        }
        clearDraft(email)
        close()
        options.onSaved?.(data)
      } catch {
        if (closed) return
        st.saving = false
        st.formErr = '네트워크 연결을 확인한 뒤 다시 저장해 주세요.'
        syncFormErr()
        syncSubmitBtn()
      }
    }

    dlg.addEventListener('cancel', onCancel)
    dlg.addEventListener('input', onInput)
    dlg.addEventListener('click', onClick)
    dlg.querySelector('[data-pm-form]').addEventListener('submit', onSubmit)

    if (typeof dlg.showModal === 'function') dlg.showModal()
    else dlg.setAttribute('open', '')

    // 초기 포커스: 기존 회원 집중 모드는 학교 검색창, 신규 가입은 이름 입력칸
    requestAnimationFrame(() => {
      if (closed) return
      if (!st.expanded) picker.focus()
      else (dlg.querySelector('[data-pm-name]') || dlg.querySelector('#pxPmTitle'))?.focus({ preventScroll: true })
    })

    const cleanup = () => {
      closed = true
      clearTimeout(nickTimer)
      if (nickAbort) { nickAbort.abort(); nickAbort = null }
      picker?.destroy()
      dlg.removeEventListener('cancel', onCancel)
      dlg.removeEventListener('input', onInput)
      dlg.removeEventListener('click', onClick)
      try { if (dlg.open) dlg.close() } catch {}
      dlg.remove()
    }
    const handle = { close, isOpen: () => !closed && dlg.isConnected }
    active = { email, dlg, cleanup, handle }
    return handle
  }

  window.PXProfileModal = {
    open,
    close,
    isOpen: () => Boolean(active && active.dlg.isConnected),
    clearDraft,
    mountSchoolPicker: createSchoolPicker
  }
})()
