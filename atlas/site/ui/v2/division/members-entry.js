// 게임 분과 「프로필 및 역할」(#division/members) 지연 로드 번들
// 3단 세그먼트: 프로필(1인 1카드) · 역할(분과원 이상) · 가이드북 담당 파트(M:N, 마스터 전용 편집)
import { api, currentUser, escHtml, ico, brandSvg, toast, emptyBoxHTML } from './api.js'

const SCHOOL_OPTS = [
  { value: '', label: '학교급: 전체' },
  { value: 'elementary', label: '초등' },
  { value: 'middle', label: '중등' },
  { value: 'high', label: '고등' },
  { value: 'other', label: '기타' },
]

const SCHOOL_TEXT = { elementary: '초등', middle: '중등', high: '고등', other: '기타' }
const SCHOOL_FULL = { elementary: '초등학교', middle: '중학교', high: '고등학교', other: '기타' }

const GUIDE_TOPICS = [
  { value: '', label: '연결 안 함' },
  { value: 'basics', label: '바이브 코딩 6단계' },
  { value: 'design', label: '게임 설계' },
  { value: 'mechanics', label: '게임 기능 구현' },
  { value: 'art', label: '그림·모델·소리' },
  { value: 'engine', label: '엔진과 라이브러리' },
  { value: 'frontend', label: '프런트엔드' },
  { value: 'platform', label: '웹·앱 플랫폼' },
  { value: 'backend', label: '백엔드·데이터' },
  { value: 'deploy', label: '배포와 호스팅' },
]

const PLATFORMS = [
  { key: 'youtube', label: 'YouTube', ph: 'https://youtube.com/@channel' },
  { key: 'instagram', label: 'Instagram', ph: 'https://instagram.com/handle' },
  { key: 'naver_blog', label: '네이버 블로그', ph: 'https://blog.naver.com/id' },
  { key: 'indischool', label: '인디스쿨', ph: 'https://indischool.com/u/id' },
]
const PLATFORM_MAP = Object.fromEntries(PLATFORMS.map(p => [p.key, p]))

function isDiv(u) {
  return u?.signedIn && ['division', 'admin', 'master'].includes(u.grade)
}
function isMaster(u) {
  return u?.signedIn && u.grade === 'master'
}

function safeAvatarHTML(person, cls = 'px-mb-av') {
  const src = typeof person?.avatar === 'string' && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(person.avatar) ? person.avatar : ''
  if (src) return `<img class="${cls}" src="${escHtml(src)}" alt="">`
  const ch = escHtml((person?.name || person?.nickname || '선').slice(0, 1))
  return `<span class="${cls}" aria-hidden="true">${ch}</span>`
}

function nameChipHTML(p) {
  return `<span class="px-mb-chip">${safeAvatarHTML(p, 'px-mb-av is-sm')}<span>${escHtml(p.name || p.nickname)}</span></span>`
}

function safeUrl(raw) {
  try {
    const u = new URL(String(raw || ''))
    return u.protocol === 'https:' ? u.href : ''
  } catch {
    return ''
  }
}

function normalizeInputUrl(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  return /^https?:\/\//i.test(s) ? s : 'https://' + s
}

function resize320(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const size = 320
        const c = document.createElement('canvas')
        c.width = c.height = size
        const ctx = c.getContext('2d')
        const side = Math.min(img.naturalWidth, img.naturalHeight)
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
        let out = c.toDataURL('image/webp', 0.84)
        if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.84)
        URL.revokeObjectURL(url)
        resolve(out)
      } catch (e) { URL.revokeObjectURL(url); reject(e) }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(Error('이미지를 읽지 못했습니다.')) }
    img.src = url
  })
}

function openDialog(innerHTML, { cls = 'px-dv-dialog px-mb-dialog', trigger = null } = {}) {
  const dlg = document.createElement('dialog')
  dlg.className = cls
  dlg.innerHTML = innerHTML
  document.body.append(dlg)
  const close = () => { dlg.remove(); trigger?.focus?.({ preventScroll: true }) }
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close() })
  dlg.addEventListener('cancel', e => { e.preventDefault(); close() })
  if (typeof dlg.showModal === 'function') dlg.showModal()
  else dlg.setAttribute('open', '')
  return { dlg, close }
}

function confirmDialog(title, desc, confirmLabel = '삭제') {
  return new Promise(resolve => {
    let settled = false
    const done = val => { if (!settled) { settled = true; resolve(val) } }
    const { dlg, close } = openDialog(`<div class="px-dv-dlg-form">
      <div class="px-dv-dlg-head"><h2>${escHtml(title)}</h2><button type="button" class="px-dv-icon-btn" data-close aria-label="닫기">${ico('x', 18)}</button></div>
      <p class="px-dv-dlg-desc">${escHtml(desc)}</p>
      <div class="px-dv-dlg-foot">
        <button type="button" class="px-dv-btn-ghost" data-close>취소</button>
        <button type="button" class="px-dv-btn-subtle is-danger" data-yes>${escHtml(confirmLabel)}</button>
      </div>
    </div>`, { cls: 'px-dv-dialog' })
    dlg.addEventListener('close', () => done(false))
    dlg.querySelector('[data-close]')?.addEventListener('click', () => done(false))
    dlg.querySelector('[data-yes]')?.addEventListener('click', () => { done(true); close() })
  })
}

function segHTML(tab, counts, showRoles) {
  const em = v => v == null ? '' : `<em>${v}</em>`
  return `<div class="px-dv-seg px-mb-seg" role="tablist" aria-label="프로필 및 역할 구분">
    <a role="tab" aria-selected="${tab === 'profiles'}" href="#division/members">프로필${em(counts.profiles)}</a>
    ${showRoles ? `<a role="tab" aria-selected="${tab === 'roles'}" href="#division/members/roles">역할${em(counts.roles)}</a>` : ''}
    <a role="tab" aria-selected="${tab === 'guidebook'}" href="#division/members/guidebook">가이드북 담당 파트${em(counts.guidebook)}</a>
  </div>`
}

function mount(host, { subtab = 'profiles', signal }) {
  const user = currentUser()
  const divOk = isDiv(user)
  const masterOk = isMaster(user)
  const tab = ['profiles', 'roles', 'guidebook'].includes(subtab) ? subtab : 'profiles'

  const state = {
    counts: { profiles: null, roles: null, guidebook: null },
    profiles: [], myProfile: null,
    roles: [], myRoleId: '', canAddRole: false,
    parts: [],
    directory: null,
    q: '', school: '', partId: '', group: '', assigned: '',
  }

  const ensureDirectory = async () => {
    if (state.directory) return state.directory
    const res = await api('/api/division/members/directory', { signal })
    state.directory = res.members || []
    return state.directory
  }

  const ensureParts = async () => {
    if (state.parts.length) return state.parts
    const res = await api('/api/division/members/guidebook', { signal })
    state.parts = res.parts || []
    if (res.counts) state.counts = { ...state.counts, ...res.counts }
    return state.parts
  }

  const headDesc = {
    profiles: '게임 분과원의 프로필과 업무 분장, 가이드북 담당 파트를 한눈에 확인합니다.',
    roles: '분과원별 가능 연수와 가이드북 제작 파트를 한 표에서 정리합니다.',
    guidebook: '가이드북 목차 파트와 탭별 집필·검수 담당자를 관리합니다.',
  }[tab]

  const paintShell = (ctaHTML = '') => {
    host.innerHTML = `<div class="px-dv-wrap">
      <header class="px-dv-qhead">
        <div><h1>프로필 및 역할</h1><p>${escHtml(headDesc)}</p></div>
        <div class="px-dv-qacts" data-mb-acts>${ctaHTML}</div>
      </header>
      <div data-mb-seg>${segHTML(tab, state.counts, divOk)}</div>
      <div data-mb-body class="px-dv-stack">
        <div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>
      </div>
    </div>`
  }

  const syncChrome = (ctaHTML = null) => {
    const segEl = host.querySelector('[data-mb-seg]')
    if (segEl) segEl.innerHTML = segHTML(tab, state.counts, divOk)
    if (ctaHTML !== null) {
      const actEl = host.querySelector('[data-mb-acts]')
      if (actEl) actEl.innerHTML = ctaHTML
    }
  }

  const openProfileDetail = (p, trigger) => {
    const links = (p.links || []).map(l => {
      const href = safeUrl(l.url)
      const meta = PLATFORM_MAP[l.platform]
      if (!href || !meta) return ''
      return `<a class="px-mb-detail-link" href="${escHtml(href)}" target="_blank" rel="noopener noreferrer nofollow ugc">
        <span>${brandSvg(l.platform, 16)}<span>${escHtml(meta.label)}</span></span>
        <b>${escHtml(href.replace(/^https:\/\//, '').slice(0, 38))}</b>
      </a>`
    }).filter(Boolean).join('')
    const partLinks = (p.guidebookParts || []).map(g =>
      g.tabSlug ? `<a class="px-mb-pill" href="#topic/${escHtml(g.tabSlug)}" data-close>${escHtml(g.tabName)}</a>` : `<span class="px-mb-pill">${escHtml(g.tabName)}</span>`
    ).join('')
    const meta = [SCHOOL_TEXT[p.schoolLevel] || '', p.schoolName || '', p.gradeLabel || ''].filter(Boolean).join(' · ')
    const { dlg, close } = openDialog(`<div class="px-dv-dlg-form">
      <div class="px-dv-dlg-head">
        <div class="px-mb-ctop">
          ${safeAvatarHTML(p, 'px-mb-av is-lg')}
          <div class="px-mb-cid">
            <div class="px-mb-nameline"><h2>${escHtml(p.name)}</h2>${p.positionTitle ? `<span class="px-mb-pos${p.positionTitle === '분과장' ? ' is-lead' : ''}">${escHtml(p.positionTitle)}</span>` : ''}</div>
            ${meta ? `<div class="px-mb-meta" data-px-meta><span>${escHtml(meta)}</span></div>` : ''}
          </div>
        </div>
        <button type="button" class="px-dv-icon-btn" data-close aria-label="닫기">${ico('x', 18)}</button>
      </div>
      ${p.careerText ? `<section class="px-mb-detail-sec"><h3>경력</h3><p class="px-dv-ugc">${escHtml(p.careerText)}</p></section>` : ''}
      ${divOk && p.trainableTopics ? `<section class="px-mb-detail-sec"><h3>가능 연수</h3><p class="px-dv-ugc">${escHtml(p.trainableTopics)}</p></section>` : ''}
      ${partLinks ? `<section class="px-mb-detail-sec"><h3>담당 가이드북 파트</h3><div class="px-mb-chips">${partLinks}</div></section>` : ''}
      ${links ? `<section class="px-mb-detail-sec"><h3>채널 · SNS</h3><div class="px-mb-detail-links">${links}</div></section>` : ''}
      <div class="px-dv-dlg-foot">
        <div class="px-mb-dlg-split">
          <a class="px-dv-btn-ghost" href="#division/studio/${escHtml(p.userId)}" data-close>${ico('external-link', 14)}<span>작업실 보기</span></a>
          <div class="px-mb-dlg-right">
            ${(p.isMine && divOk) || masterOk ? `<button type="button" class="px-dv-btn-primary" data-edit-now>${ico('pencil', 14)}<span>수정</span></button>` : ''}
            <button type="button" class="px-dv-btn-ghost" data-close>닫기</button>
          </div>
        </div>
      </div>
    </div>`, { trigger })
    dlg.querySelector('[data-edit-now]')?.addEventListener('click', () => { close(); openProfileForm(p, trigger) })
  }

  const openProfileForm = (existing, trigger) => {
    const isEdit = Boolean(existing)
    const linkMap = Object.fromEntries((existing?.links || []).map(l => [l.platform, l.url]))
    let draftAvatar = existing?.avatar ?? user.avatar ?? ''
    let avatarChanged = false

    const { dlg, close } = openDialog(`<form class="px-dv-dlg-form" method="dialog">
      <div class="px-dv-dlg-head">
        <h2>${isEdit ? '내 프로필 수정' : '내 프로필 등록'}</h2>
        <button type="button" class="px-dv-icon-btn" data-close aria-label="닫기">${ico('x', 18)}</button>
      </div>
      <section class="px-mb-linked">
        <div class="px-mb-linked-top">
          <span class="px-mb-linked-tag">${ico('link', 13)}<span>마이페이지 회원 정보 자동 연계</span></span>
          <a class="px-dv-text-link" style="min-height:auto;font-size:var(--px-fs-caption)" href="#mypage/profile" data-close>마이페이지에서 변경${ico('chevron-right', 13)}</a>
        </div>
        <div class="px-mb-linked-grid">
          <div><small>이름</small><b>${escHtml(existing?.name || user.name || '-')}</b></div>
          <div><small>학교급</small><b>${escHtml(SCHOOL_FULL[existing?.schoolLevel || user.schoolLevel] || '미입력')}</b></div>
          <div><small>학교명</small><b>${escHtml(existing?.schoolName || user.schoolName || '미입력')}</b></div>
        </div>
      </section>
      <div class="px-mb-photo-row">
        <div data-av-preview>${safeAvatarHTML({ avatar: draftAvatar, name: existing?.name || user.name }, 'px-mb-av is-lg')}</div>
        <div class="px-dv-stack" style="gap:var(--px-raw-space-1)">
          <div class="px-mb-photo-acts">
            <label class="px-dv-btn-ghost" style="cursor:pointer;min-height:36px">${ico('upload', 14)}<span>사진 변경</span><input type="file" accept="image/png,image/jpeg,image/webp" data-av-file hidden></label>
            <button type="button" class="px-dv-btn-subtle" style="min-height:36px" data-av-clear>기본 아이콘</button>
          </div>
          <small class="px-ed-hint">PNG·JPG·WebP · 마이페이지 프로필 사진과 함께 동기화됩니다.</small>
        </div>
      </div>
      <div class="px-dv-field-grid">
        <label class="px-dv-field"><span>직책</span><input type="text" name="positionTitle" maxlength="24" value="${escHtml(existing?.positionTitle || '')}" placeholder="예: 분과장, 연구위원"></label>
        <label class="px-dv-field"><span>담당 학년·교과</span><input type="text" name="gradeLabel" maxlength="24" value="${escHtml(existing?.gradeLabel || '')}" placeholder="예: 5학년, 정보"></label>
      </div>
      <label class="px-dv-field"><span>경력</span><textarea name="careerText" rows="3" maxlength="300" placeholder="교직 경력이나 주요 연구 활동을 간단히 적어 주세요.">${escHtml(existing?.careerText || '')}</textarea></label>
      <div class="px-dv-field">
        <span><span>SNS · 활동 채널 링크</span><small>등록한 아이콘만 카드에 표시됩니다</small></span>
        <div class="px-dv-field-grid">
          ${PLATFORMS.map(p => `<label class="px-mb-sns-in" aria-label="${escHtml(p.label)}">${brandSvg(p.key, 15)}<input type="text" name="sns_${p.key}" value="${escHtml(linkMap[p.key] || '')}" placeholder="${escHtml(p.ph)}" inputmode="url"></label>`).join('')}
        </div>
      </div>
      <p class="px-mb-err" data-err role="alert"></p>
      <div class="px-dv-dlg-foot">
        <div class="px-mb-dlg-split">
          ${isEdit ? `<button type="button" class="px-dv-btn-subtle is-danger" data-del-profile>${ico('trash', 14)}<span>프로필 삭제</span></button>` : '<span></span>'}
          <div class="px-mb-dlg-right">
            <button type="button" class="px-dv-btn-ghost" data-close>취소</button>
            <button type="submit" class="px-dv-btn-primary">${ico('check', 15)}<span>프로필 저장</span></button>
          </div>
        </div>
      </div>
    </form>`, { trigger })

    const errEl = dlg.querySelector('[data-err]')
    const preview = dlg.querySelector('[data-av-preview]')
    dlg.querySelector('[data-av-file]')?.addEventListener('change', async e => {
      const f = e.target.files?.[0]
      if (!f) return
      try {
        draftAvatar = await resize320(f)
        avatarChanged = true
        preview.innerHTML = safeAvatarHTML({ avatar: draftAvatar, name: user.name }, 'px-mb-av is-lg')
      } catch (err) { errEl.textContent = err.message }
    })
    dlg.querySelector('[data-av-clear]')?.addEventListener('click', () => {
      draftAvatar = ''
      avatarChanged = true
      preview.innerHTML = safeAvatarHTML({ avatar: '', name: user.name }, 'px-mb-av is-lg')
    })
    dlg.querySelector('[data-del-profile]')?.addEventListener('click', async () => {
      const ok = await confirmDialog('프로필을 삭제할까요?', '등록한 프로필 카드와 SNS 링크가 삭제됩니다. 마이페이지 계정 정보는 유지됩니다.', '삭제')
      if (!ok) return
      try {
        await api(`/api/division/members/profiles/${encodeURIComponent(existing.userId)}`, { method: 'DELETE' })
        toast('프로필을 삭제했습니다.')
        close()
        await loadProfiles()
      } catch (err) { errEl.textContent = err.message }
    })
    dlg.querySelector('form')?.addEventListener('submit', async e => {
      e.preventDefault()
      errEl.textContent = ''
      const fd = new FormData(e.target)
      const links = PLATFORMS.map(p => ({ platform: p.key, url: normalizeInputUrl(fd.get('sns_' + p.key)) })).filter(l => l.url)
      const body = {
        positionTitle: String(fd.get('positionTitle') || '').trim(),
        gradeLabel: String(fd.get('gradeLabel') || '').trim(),
        careerText: String(fd.get('careerText') || '').trim(),
        links,
        ...(isEdit ? { expectedVersion: existing.version } : {}),
        ...(avatarChanged ? { avatar: draftAvatar } : {}),
      }
      const btn = dlg.querySelector('button[type="submit"]')
      btn.disabled = true
      try {
        await api('/api/division/members/profiles', { method: 'PUT', body })
        toast(isEdit ? '프로필을 수정했습니다.' : '프로필을 등록했습니다.')
        if (avatarChanged) window.PXAccount?.verifySessionOrRedirect?.()
        close()
        await loadProfiles()
      } catch (err) {
        if (err.status === 409) {
          toast('다른 기기에서 먼저 수정되었습니다. 최신 내용을 불러옵니다.')
          close()
          await loadProfiles()
          return
        }
        errEl.textContent = err.message
        btn.disabled = false
      }
    })
  }

  const loadProfiles = async () => {
    paintShell(divOk ? `<button type="button" class="px-dv-btn-primary" data-open-my-profile>${ico(state.myProfile ? 'pencil' : 'plus', 15)}<span>${state.myProfile ? '내 프로필 수정' : '내 프로필 등록'}</span></button>` : '')
    const bodyEl = host.querySelector('[data-mb-body]')
    try {
      const res = await api('/api/division/members/profiles', { signal })
      if (signal.aborted) return
      state.profiles = res.profiles || []
      state.myProfile = res.myProfile || null
      state.counts = { ...state.counts, ...(res.counts || {}) }
      syncChrome(res.canCreate ? `<button type="button" class="px-dv-btn-primary" data-open-my-profile>${ico(state.myProfile ? 'pencil' : 'plus', 15)}<span>${state.myProfile ? '내 프로필 수정' : '내 프로필 등록'}</span></button>` : '')

      const draw = () => {
        const q = state.q.toLowerCase()
        const list = state.profiles.filter(p => {
          if (state.school && p.schoolLevel !== state.school) return false
          if (q) {
            const hay = [p.name, p.nickname, p.schoolName, p.positionTitle, p.gradeLabel, p.careerText, ...(p.guidebookParts || []).map(g => g.tabName)].join(' ').toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
        const metaEl = bodyEl.querySelector('[data-mb-count]')
        if (metaEl) metaEl.innerHTML = `등록된 분과원 <b class="num">${list.length}</b>명`
        const gridEl = bodyEl.querySelector('[data-mb-grid]')
        if (!gridEl) return
        if (!list.length) {
          gridEl.className = ''
          gridEl.innerHTML = emptyBoxHTML(state.q || state.school ? 't2-empty-search' : 't2-creator-studio',
            state.q || state.school ? '조건에 맞는 프로필이 없습니다' : '아직 등록된 프로필이 없습니다',
            state.q || state.school ? '검색어나 학교급 필터를 초기화해 보세요.' : '분과원 선생님들이 첫 프로필 카드를 등록해 보세요.')
          return
        }
        gridEl.className = 'px-mb-grid'
        gridEl.innerHTML = list.map(p => {
          const metaParts = [SCHOOL_TEXT[p.schoolLevel] || '', p.schoolName || '', p.gradeLabel || ''].filter(Boolean)
          const partTxt = (p.guidebookParts || []).map(g => g.tabName).join(', ')
          const snsHTML = (p.links || []).map(l => {
            const href = safeUrl(l.url)
            const m = PLATFORM_MAP[l.platform]
            if (!href || !m) return ''
            return `<a href="${escHtml(href)}" target="_blank" rel="noopener noreferrer nofollow ugc" aria-label="${escHtml(m.label)}" title="${escHtml(m.label)}" data-stop>${brandSvg(l.platform, 14)}</a>`
          }).filter(Boolean).join('')
          return `<article class="px-mb-card" tabindex="0" role="button" data-open-detail="${escHtml(p.userId)}">
            <div class="px-mb-ctop">
              ${safeAvatarHTML(p)}
              <div class="px-mb-cid">
                <div class="px-mb-nameline"><h2>${escHtml(p.name)}</h2>${p.positionTitle ? `<span class="px-mb-pos${p.positionTitle === '분과장' ? ' is-lead' : ''}">${escHtml(p.positionTitle)}</span>` : ''}</div>
                ${metaParts.length ? `<div class="px-mb-meta" data-px-meta>${metaParts.map(t => `<span>${escHtml(t)}</span>`).join('')}</div>` : ''}
              </div>
            </div>
            <p class="px-mb-career px-dv-ugc">${escHtml(p.careerText || '소개가 아직 작성되지 않았습니다.')}</p>
            ${partTxt ? `<div class="px-mb-partbar">${ico('book-open', 13)}<span><b>담당</b>${escHtml(partTxt)}</span></div>` : ''}
            <div class="px-mb-cfoot">
              <div class="px-mb-sns">${snsHTML || `<span class="px-dv-sec-hint">등록된 채널 없음</span>`}</div>
              ${(p.isMine && res.canCreate) || res.canManage ? `<button type="button" class="px-mb-editbtn" data-edit-profile="${escHtml(p.userId)}" data-stop>${ico('pencil', 13)}<span>수정</span></button>` : ''}
            </div>
          </article>`
        }).join('')
      }

      bodyEl.innerHTML = `<div class="px-dv-strip" data-px-strip>
        <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" placeholder="이름, 학교, 직책, 경력 검색" aria-label="프로필 검색" data-mb-q></label>
        <button type="button" class="px-pop-trig" data-mb-school><span>학교급: 전체</span>${ico('chevron-down', 14)}</button>
        <div class="px-dv-resmeta" style="margin-left:auto" data-mb-count></div>
      </div><div data-mb-grid></div>`
      draw()

      bodyEl.querySelector('[data-mb-q]')?.addEventListener('input', e => { state.q = e.target.value.trim(); draw() }, { signal })
      bodyEl.querySelector('[data-mb-school]')?.addEventListener('click', e => {
        const b = e.currentTarget
        window.PXPop?.open?.({
          trigger: b, kind: 'select', label: '학교급 필터', value: state.school, items: SCHOOL_OPTS,
          onSelect(it) { state.school = it.value; b.querySelector('span').textContent = it.value ? it.label : '학교급: 전체'; b.classList.toggle('has-val', Boolean(it.value)); draw() },
        })
      }, { signal })
      host.querySelector('[data-open-my-profile]')?.addEventListener('click', e => openProfileForm(state.myProfile, e.currentTarget), { signal })
      bodyEl.addEventListener('click', e => {
        if (e.target.closest('[data-stop] a, a[data-stop]')) return
        const editBtn = e.target.closest('[data-edit-profile]')
        if (editBtn) {
          const p = state.profiles.find(x => x.userId === editBtn.dataset.editProfile)
          if (p) openProfileForm(p, editBtn)
          return
        }
        const card = e.target.closest('[data-open-detail]')
        if (card) {
          const p = state.profiles.find(x => x.userId === card.dataset.openDetail)
          if (p) openProfileDetail(p, card)
        }
      }, { signal })
      bodyEl.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        const card = e.target.closest('[data-open-detail]')
        if (card && e.target === card) { e.preventDefault(); card.click() }
      }, { signal })
    } catch (err) {
      if (err?.name !== 'AbortError') bodyEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  const openRolePartsPopover = async (role, trigger) => {
    try {
      const parts = await ensureParts()
      const selected = new Set((role.guidebookParts || []).map(p => p.id))
      await window.PXPop?.openMulti?.({
        trigger,
        title: '가이드북 제작 파트 선택',
        placeholder: '파트 검색',
        sections: [{
          key: 'parts',
          title: `${role.name} · 마스터 전용`,
          kind: 'checks',
          items: parts.map(p => ({ value: p.id, label: p.tabName, count: (p.assignees || []).length, checked: selected.has(p.id) })),
        }],
        footer: { resetLabel: '초기화', applyLabel: '적용' },
        onApply: async out => {
          const partIds = out.parts || []
          try {
            await api(`/api/division/members/roles/${encodeURIComponent(role.id)}`, {
              method: 'PATCH',
              body: { expectedVersion: role.version, guidebookPartIds: partIds },
            })
            toast('가이드북 제작 파트를 반영했습니다.')
            await loadRoles()
          } catch (err) {
            toast(err.message)
            if (err.status === 409) await loadRoles()
          }
        },
      })
    } catch (err) { toast(err.message) }
  }

  const openRoleModal = async (existing, trigger) => {
    const isEdit = Boolean(existing)
    let pickedUserId = existing?.userId || user.id
    let pickedUser = existing || { id: user.id, name: user.name, schoolLevel: user.schoolLevel }
    let pickedPartIds = new Set((existing?.guidebookParts || []).map(p => p.id))
    let dir = []
    let parts = []
    if (masterOk) {
      try { [dir, parts] = await Promise.all([ensureDirectory(), ensureParts()]) } catch (err) { toast(err.message); return }
    }
    const candidates = dir.filter(m => !m.hasRoleRow || m.id === existing?.userId)

    const { dlg, close } = openDialog(`<form class="px-dv-dlg-form" method="dialog">
      <div class="px-dv-dlg-head">
        <h2>${isEdit ? '역할 정보 수정' : (masterOk ? '역할 행 추가' : '내 역할 등록')}</h2>
        <button type="button" class="px-dv-icon-btn" data-close aria-label="닫기">${ico('x', 18)}</button>
      </div>
      <div class="px-dv-field-grid">
        <div class="px-dv-field">
          <span>이름 ${ico('link', 12)}</span>
          ${masterOk
            ? `<button type="button" class="px-pop-trig" style="width:100%;justify-content:space-between" data-pick-member><span>${escHtml(pickedUser.name || '분과원 선택')}</span>${ico('chevron-down', 14)}</button>`
            : `<input type="text" value="${escHtml(pickedUser.name || user.name)}" readonly disabled>`}
        </div>
        <div class="px-dv-field">
          <span>학교급 (자동 연동)</span>
          <input type="text" data-auto-school value="${escHtml(SCHOOL_TEXT[pickedUser.schoolLevel] || '미입력')}" readonly disabled>
        </div>
      </div>
      <label class="px-dv-field"><span>가능 연수</span><textarea name="trainableTopics" rows="2" maxlength="200" placeholder="예: 바이브코딩 입문, Phaser 2D 실습">${escHtml(existing?.trainableTopics || '')}</textarea></label>
      ${masterOk ? `<div class="px-dv-field">
        <span>가이드북 제작 파트 (마스터 전용)</span>
        <button type="button" class="px-mb-part-trig" style="max-width:none" data-pick-parts><span>${escHtml(parts.filter(p => pickedPartIds.has(p.id)).map(p => p.tabName).join(', ') || '파트 선택 (복수 가능)')}</span>${ico('chevron-down', 14)}</button>
      </div>` : ''}
      <p class="px-mb-err" data-err role="alert"></p>
      <div class="px-dv-dlg-foot">
        <button type="button" class="px-dv-btn-ghost" data-close>취소</button>
        <button type="submit" class="px-dv-btn-primary">${ico('check', 15)}<span>저장</span></button>
      </div>
    </form>`, { trigger })

    const errEl = dlg.querySelector('[data-err]')
    dlg.querySelector('[data-pick-member]')?.addEventListener('click', e => {
      const b = e.currentTarget
      window.PXPop?.open?.({
        trigger: b, kind: 'select', label: '분과원 선택', value: pickedUserId,
        items: candidates.map(m => ({ value: m.id, label: m.name, desc: [SCHOOL_TEXT[m.schoolLevel], m.schoolName, m.positionTitle].filter(Boolean).join(' · ') })),
        onSelect(it) {
          pickedUserId = it.value
          pickedUser = candidates.find(m => m.id === it.value) || pickedUser
          b.querySelector('span').textContent = pickedUser.name
          const sc = dlg.querySelector('[data-auto-school]')
          if (sc) sc.value = SCHOOL_TEXT[pickedUser.schoolLevel] || '미입력'
        },
      })
    })
    dlg.querySelector('[data-pick-parts]')?.addEventListener('click', async e => {
      const b = e.currentTarget
      await window.PXPop?.openMulti?.({
        trigger: b, title: '가이드북 제작 파트 선택', placeholder: '파트 검색',
        sections: [{ key: 'parts', title: '가이드북 목차', kind: 'checks', items: parts.map(p => ({ value: p.id, label: p.tabName, checked: pickedPartIds.has(p.id) })) }],
        footer: { resetLabel: '초기화', applyLabel: '적용' },
        onApply(out) {
          pickedPartIds = new Set(out.parts || [])
          b.querySelector('span').textContent = parts.filter(p => pickedPartIds.has(p.id)).map(p => p.tabName).join(', ') || '파트 선택 (복수 가능)'
        },
      })
    })
    dlg.querySelector('form')?.addEventListener('submit', async e => {
      e.preventDefault()
      errEl.textContent = ''
      const trainableTopics = String(new FormData(e.target).get('trainableTopics') || '').trim()
      const btn = dlg.querySelector('button[type="submit"]')
      btn.disabled = true
      try {
        if (isEdit) {
          const body = { expectedVersion: existing.version, trainableTopics }
          if (masterOk) { body.userId = pickedUserId; body.guidebookPartIds = [...pickedPartIds] }
          await api(`/api/division/members/roles/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body })
          toast('역할 정보를 수정했습니다.')
        } else {
          const body = { trainableTopics }
          if (masterOk) { body.userId = pickedUserId; body.guidebookPartIds = [...pickedPartIds] }
          await api('/api/division/members/roles', { method: 'POST', body })
          toast('역할 행을 추가했습니다.')
        }
        close()
        await loadRoles()
      } catch (err) {
        if (err.status === 409) { toast(err.message); close(); await loadRoles(); return }
        errEl.textContent = err.message
        btn.disabled = false
      }
    })
  }

  const loadRoles = async () => {
    paintShell('')
    const bodyEl = host.querySelector('[data-mb-body]')
    if (!divOk) {
      bodyEl.innerHTML = `<div class="px-dv-locked">${ico('lock', 28)}<h2>분과원 이상만 열람할 수 있는 업무 분장표입니다</h2><p>프로필과 가이드북 담당 파트는 다른 탭에서 확인하실 수 있습니다.</p><a class="px-dv-btn-soft" href="#division/members">프로필 보기</a></div>`
      return
    }
    try {
      const [res] = await Promise.all([api('/api/division/members/roles', { signal }), ensureParts().catch(() => [])])
      if (signal.aborted) return
      state.roles = res.roles || []
      state.myRoleId = res.myRoleId || ''
      state.canAddRole = Boolean(res.canAdd)
      state.counts = { ...state.counts, ...(res.counts || {}) }
      syncChrome(res.canAdd ? `<button type="button" class="px-dv-btn-primary" data-add-role>${ico('plus', 15)}<span>${res.canManage ? '행 추가' : '내 역할 등록'}</span></button>` : '')

      const draw = () => {
        const q = state.q.toLowerCase()
        const list = state.roles.filter(r => {
          if (state.school && r.schoolLevel !== state.school) return false
          if (state.partId && !(r.guidebookParts || []).some(p => p.id === state.partId)) return false
          if (q) {
            const hay = [r.name, r.nickname, r.schoolName, r.trainableTopics, ...(r.guidebookParts || []).map(p => p.tabName)].join(' ').toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
        const tblEl = bodyEl.querySelector('[data-mb-roles-wrap]')
        if (!tblEl) return
        if (!list.length) {
          tblEl.innerHTML = emptyBoxHTML(state.q || state.school || state.partId ? 't2-empty-search' : 't2-creator-studio',
            state.q || state.school || state.partId ? '조건에 맞는 항목이 없습니다' : '아직 등록된 역할이 없습니다',
            state.q || state.school || state.partId ? '검색어나 필터를 초기화해 보세요.' : '행 추가 버튼으로 가능 연수와 역할을 등록해 보세요.')
          return
        }
        const rowsHTML = list.map((r, i) => {
          const no = String(i + 1).padStart(2, '0')
          const partTxt = (r.guidebookParts || []).map(p => p.tabName).join(', ')
          const partCell = res.canManage
            ? `<button type="button" class="px-mb-part-trig${partTxt ? '' : ' is-empty'}" data-role-parts="${escHtml(r.id)}"><span>${escHtml(partTxt || '파트 지정')}</span>${ico('chevron-down', 14)}</button>`
            : `<span class="${partTxt ? '' : 'px-dv-sec-hint'}">${escHtml(partTxt || '미지정')}</span>`
          const acts = r.canEdit
            ? `<div class="px-mb-acts">
                ${res.canManage ? `<button type="button" class="px-mb-act" aria-label="위로" data-role-move="up:${escHtml(r.id)}"${i === 0 ? ' disabled' : ''}>${ico('arrow-up', 14)}</button><button type="button" class="px-mb-act" aria-label="아래로" data-role-move="down:${escHtml(r.id)}"${i === list.length - 1 ? ' disabled' : ''}>${ico('arrow-down', 14)}</button>` : ''}
                <button type="button" class="px-mb-act" aria-label="수정" data-role-edit="${escHtml(r.id)}">${ico('pencil', 14)}</button>
                <button type="button" class="px-mb-act is-danger" aria-label="삭제" data-role-del="${escHtml(r.id)}">${ico('trash', 14)}</button>
              </div>`
            : ''
          return `<tr>
            <td class="px-mb-no num">${no}</td>
            <td>${nameChipHTML(r)}</td>
            <td><span class="px-mb-pill">${escHtml(SCHOOL_TEXT[r.schoolLevel] || '미입력')}</span></td>
            <td class="px-dv-ugc">${escHtml(r.trainableTopics || '-')}</td>
            <td>${partCell}</td>
            <td>${acts}</td>
          </tr>`
        }).join('')
        const mobileHTML = list.map((r, i) => {
          const partTxt = (r.guidebookParts || []).map(p => p.tabName).join(', ')
          return `<article class="px-mb-mc">
            <div class="px-mb-mc-top">
              <span class="px-mb-no num">${String(i + 1).padStart(2, '0')}</span>
              ${nameChipHTML(r)}
              <span class="px-mb-pill" style="margin-left:auto">${escHtml(SCHOOL_TEXT[r.schoolLevel] || '미입력')}</span>
            </div>
            <div class="px-mb-mc-row"><small>가능 연수</small><span class="px-mb-mc-val px-dv-ugc">${escHtml(r.trainableTopics || '-')}</span></div>
            <div class="px-mb-mc-row"><small>제작 파트</small><span class="px-mb-mc-val">${res.canManage ? `<button type="button" class="px-mb-part-trig${partTxt ? '' : ' is-empty'}" data-role-parts="${escHtml(r.id)}"><span>${escHtml(partTxt || '파트 지정')}</span>${ico('chevron-down', 14)}</button>` : escHtml(partTxt || '미지정')}</span></div>
            ${r.canEdit ? `<div class="px-mb-mc-acts"><button type="button" class="px-dv-btn-ghost" style="min-height:36px" data-role-edit="${escHtml(r.id)}">수정</button><button type="button" class="px-dv-btn-subtle is-danger" style="min-height:36px" data-role-del="${escHtml(r.id)}">삭제</button></div>` : ''}
          </article>`
        }).join('')
        tblEl.innerHTML = `<div class="px-mb-tcard"><table class="px-mb-table">
          <colgroup><col style="width:60px"><col style="width:148px"><col style="width:92px"><col><col style="width:260px"><col style="width:${res.canManage ? '136px' : '84px'}"></colgroup>
          <thead><tr><th>연번</th><th><span class="px-mb-th-auto">이름 ${ico('link', 12)}</span></th><th><span class="px-mb-th-auto">학교급 ${ico('link', 12)}</span></th><th>가능 연수</th><th><span class="px-mb-th-auto">가이드북 제작 파트 ${ico('lock', 12)}</span></th><th>작업</th></tr></thead>
          <tbody>${rowsHTML}</tbody>
        </table></div><div class="px-mb-mc-list">${mobileHTML}</div>`
      }

      bodyEl.innerHTML = `<div class="px-dv-strip" data-px-strip>
        <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" placeholder="이름, 가능 연수 검색" aria-label="역할 검색" data-mb-q></label>
        <button type="button" class="px-pop-trig" data-mb-school><span>학교급: 전체</span>${ico('chevron-down', 14)}</button>
        <button type="button" class="px-pop-trig" data-mb-part><span>가이드북 파트: 전체</span>${ico('chevron-down', 14)}</button>
        <div class="px-dv-resmeta" style="margin-left:auto">분과원 이상 열람 · 본인 행 수정 · 제작 파트는 마스터 전용</div>
      </div>
      <div data-mb-roles-wrap></div>
      <div class="px-mb-sync">${ico('link', 14)}<span>이름 선택 시 회원 DB의 학교급이 자동 연동되며, 가이드북 제작 파트는 <b>‘가이드북 담당 파트’</b> 탭과 실시간 동기화됩니다.</span></div>`
      draw()

      host.querySelector('[data-add-role]')?.addEventListener('click', e => openRoleModal(null, e.currentTarget), { signal })
      bodyEl.querySelector('[data-mb-q]')?.addEventListener('input', e => { state.q = e.target.value.trim(); draw() }, { signal })
      bodyEl.querySelector('[data-mb-school]')?.addEventListener('click', e => {
        const b = e.currentTarget
        window.PXPop?.open?.({
          trigger: b, kind: 'select', label: '학교급 필터', value: state.school, items: SCHOOL_OPTS,
          onSelect(it) { state.school = it.value; b.querySelector('span').textContent = it.value ? it.label : '학교급: 전체'; b.classList.toggle('has-val', Boolean(it.value)); draw() },
        })
      }, { signal })
      bodyEl.querySelector('[data-mb-part]')?.addEventListener('click', e => {
        const b = e.currentTarget
        window.PXPop?.open?.({
          trigger: b, kind: 'select', label: '가이드북 파트 필터', value: state.partId,
          items: [{ value: '', label: '전체 파트' }, ...state.parts.map(p => ({ value: p.id, label: p.tabName }))],
          onSelect(it) { state.partId = it.value; b.querySelector('span').textContent = it.value ? it.label : '가이드북 파트: 전체'; b.classList.toggle('has-val', Boolean(it.value)); draw() },
        })
      }, { signal })
      bodyEl.addEventListener('click', async e => {
        const pb = e.target.closest('[data-role-parts]')
        if (pb) {
          const r = state.roles.find(x => x.id === pb.dataset.roleParts)
          if (r) openRolePartsPopover(r, pb)
          return
        }
        const eb = e.target.closest('[data-role-edit]')
        if (eb) {
          const r = state.roles.find(x => x.id === eb.dataset.roleEdit)
          if (r) openRoleModal(r, eb)
          return
        }
        const mv = e.target.closest('[data-role-move]')
        if (mv) {
          const [direction, id] = mv.dataset.roleMove.split(':')
          try { await api(`/api/division/members/roles/${encodeURIComponent(id)}`, { method: 'PATCH', body: { direction } }); await loadRoles() }
          catch (err) { toast(err.message) }
          return
        }
        const db = e.target.closest('[data-role-del]')
        if (db) {
          const r = state.roles.find(x => x.id === db.dataset.roleDel)
          if (!r) return
          const ok = await confirmDialog('역할 행을 삭제할까요?', `${r.name}님의 역할 행을 삭제합니다. 이미 배정된 가이드북 담당 파트는 유지됩니다.`, '삭제')
          if (!ok) return
          try { await api(`/api/division/members/roles/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); toast('역할 행을 삭제했습니다.'); await loadRoles() }
          catch (err) { toast(err.message) }
        }
      }, { signal })
    } catch (err) {
      if (err?.name !== 'AbortError') bodyEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  const openAssigneesPopover = async (part, trigger) => {
    try {
      const dir = await ensureDirectory()
      const selected = new Set((part.assignees || []).map(a => a.userId))
      await window.PXPop?.openMulti?.({
        trigger,
        title: `${part.tabName} 담당자 지정`,
        placeholder: '이름 또는 초성 검색 (예: ㅈㅎ)',
        sections: [{
          key: 'users',
          title: '분과원 이상 회원 (복수 선택 가능)',
          kind: 'checks',
          items: dir.map(m => ({ value: m.id, label: m.name, count: m.schoolLevelLabel, checked: selected.has(m.id) })),
        }],
        footer: { resetLabel: '전체 해제', applyLabel: '선택 완료' },
        onApply: async out => {
          try {
            await api(`/api/division/members/guidebook/${encodeURIComponent(part.id)}`, {
              method: 'PATCH',
              body: { expectedVersion: part.version, assigneeIds: out.users || [] },
            })
            toast('담당자 배정을 저장했습니다.')
            await loadGuidebook()
          } catch (err) {
            toast(err.message)
            if (err.status === 409) await loadGuidebook()
          }
        },
      })
    } catch (err) { toast(err.message) }
  }

  const openPartModal = async (existing, trigger) => {
    const isEdit = Boolean(existing)
    let dir = []
    try { dir = await ensureDirectory() } catch (err) { toast(err.message); return }
    let tabSlug = existing?.tabSlug || ''
    let assigneeIds = new Set((existing?.assignees || []).map(a => a.userId))

    const { dlg, close } = openDialog(`<form class="px-dv-dlg-form" method="dialog">
      <div class="px-dv-dlg-head">
        <h2>${isEdit ? '가이드북 파트 수정' : '가이드북 파트 추가'}</h2>
        <button type="button" class="px-dv-icon-btn" data-close aria-label="닫기">${ico('x', 18)}</button>
      </div>
      <div class="px-dv-field-grid">
        <label class="px-dv-field"><span>담당 파트</span><input type="text" name="partGroup" required maxlength="30" value="${escHtml(existing?.partGroup || '')}" placeholder="예: 게임 만들기"></label>
        <label class="px-dv-field"><span>탭 명</span><input type="text" name="tabName" required maxlength="40" value="${escHtml(existing?.tabName || '')}" placeholder="예: 게임 설계"></label>
      </div>
      <label class="px-dv-field"><span>가이드북 분야 연결 (선택)</span><select name="tabSlug">${GUIDE_TOPICS.map(t => `<option value="${t.value}"${tabSlug === t.value ? ' selected' : ''}>${escHtml(t.label)}</option>`).join('')}</select></label>
      <div class="px-dv-field">
        <span>담당자 (복수 선택 가능)</span>
        <button type="button" class="px-mb-part-trig" style="max-width:none" data-pick-users><span>${escHtml(dir.filter(m => assigneeIds.has(m.id)).map(m => m.name).join(', ') || '담당자 지정 (미배정)')}</span>${ico('chevron-down', 14)}</button>
      </div>
      <p class="px-mb-err" data-err role="alert"></p>
      <div class="px-dv-dlg-foot">
        <button type="button" class="px-dv-btn-ghost" data-close>취소</button>
        <button type="submit" class="px-dv-btn-primary">${ico('check', 15)}<span>저장</span></button>
      </div>
    </form>`, { trigger })
    window.PXPop?.enhanceAll?.(dlg)

    const errEl = dlg.querySelector('[data-err]')
    dlg.querySelector('[data-pick-users]')?.addEventListener('click', async e => {
      const b = e.currentTarget
      await window.PXPop?.openMulti?.({
        trigger: b, title: '담당자 선택', placeholder: '이름 또는 초성 검색',
        sections: [{ key: 'users', title: '분과원 이상', kind: 'checks', items: dir.map(m => ({ value: m.id, label: m.name, count: m.schoolLevelLabel, checked: assigneeIds.has(m.id) })) }],
        footer: { resetLabel: '전체 해제', applyLabel: '적용' },
        onApply(out) {
          assigneeIds = new Set(out.users || [])
          b.querySelector('span').textContent = dir.filter(m => assigneeIds.has(m.id)).map(m => m.name).join(', ') || '담당자 지정 (미배정)'
        },
      })
    })
    dlg.querySelector('form')?.addEventListener('submit', async e => {
      e.preventDefault()
      errEl.textContent = ''
      const fd = new FormData(e.target)
      const payload = {
        partGroup: String(fd.get('partGroup') || '').trim(),
        tabName: String(fd.get('tabName') || '').trim(),
        tabSlug: String(fd.get('tabSlug') || '').trim(),
        assigneeIds: [...assigneeIds],
      }
      if (!payload.partGroup || !payload.tabName) { errEl.textContent = '담당 파트와 탭 명을 입력해 주세요.'; return }
      const btn = dlg.querySelector('button[type="submit"]')
      btn.disabled = true
      try {
        if (isEdit) {
          await api(`/api/division/members/guidebook/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: { ...payload, expectedVersion: existing.version } })
          toast('가이드북 파트를 수정했습니다.')
        } else {
          await api('/api/division/members/guidebook', { method: 'POST', body: payload })
          toast('가이드북 파트를 추가했습니다.')
        }
        close()
        await loadGuidebook()
      } catch (err) {
        if (err.status === 409) { toast(err.message); close(); await loadGuidebook(); return }
        errEl.textContent = err.message
        btn.disabled = false
      }
    })
  }

  const loadGuidebook = async () => {
    paintShell(masterOk ? `<span class="px-mb-chip-note">${ico('shield', 13)}<span>마스터 전용 편집</span></span><button type="button" class="px-dv-btn-primary" data-add-part>${ico('plus', 15)}<span>파트 추가</span></button>` : '')
    const bodyEl = host.querySelector('[data-mb-body]')
    try {
      const res = await api('/api/division/members/guidebook', { signal })
      if (signal.aborted) return
      state.parts = res.parts || []
      state.counts = { ...state.counts, ...(res.counts || {}) }
      const canEdit = Boolean(res.canEdit)
      syncChrome(canEdit ? `<span class="px-mb-chip-note">${ico('shield', 13)}<span>마스터 전용 편집</span></span><button type="button" class="px-dv-btn-primary" data-add-part>${ico('plus', 15)}<span>파트 추가</span></button>` : `<span class="px-mb-chip-note">${ico('lock', 13)}<span>담당 배정은 마스터 관리</span></span>`)
      const groups = [...new Set(state.parts.map(p => p.partGroup))]

      const draw = () => {
        const q = state.q.toLowerCase()
        const list = state.parts.filter(p => {
          if (state.group && p.partGroup !== state.group) return false
          if (state.assigned === 'yes' && !(p.assignees || []).length) return false
          if (state.assigned === 'no' && (p.assignees || []).length) return false
          if (q) {
            const hay = [p.partGroup, p.tabName, ...(p.assignees || []).map(a => a.name)].join(' ').toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
        const assignedTotal = state.parts.filter(p => (p.assignees || []).length > 0).length
        const statEl = bodyEl.querySelector('[data-mb-gbstat]')
        if (statEl) statEl.innerHTML = `전체 <b class="num">${state.parts.length}</b>개 탭 · <b class="num">${assignedTotal}</b>개 배정 완료`
        const wrapEl = bodyEl.querySelector('[data-mb-gbwrap]')
        if (!wrapEl) return
        if (!list.length) {
          wrapEl.innerHTML = emptyBoxHTML('t2-empty-search', '조건에 맞는 파트가 없습니다', '검색어나 필터를 초기화해 보세요.')
          return
        }
        const rowsHTML = list.map((p, i) => {
          const chips = (p.assignees || []).map(nameChipHTML).join('')
          const assCell = canEdit
            ? `<div class="px-mb-chips">${chips}<button type="button" class="px-mb-chip-add" data-gb-assign="${escHtml(p.id)}">${ico('plus', 12)}<span>${chips ? '변경' : '담당자 지정'}</span></button></div>`
            : `<div class="px-mb-chips">${chips || '<span class="px-dv-sec-hint">미배정</span>'}</div>`
          const tabCell = p.tabSlug
            ? `<a class="px-mb-tablink" href="#topic/${escHtml(p.tabSlug)}"><span>${escHtml(p.tabName)}</span>${ico('arrow-up-right', 13)}</a>`
            : `<span>${escHtml(p.tabName)}</span>`
          const mgmtCell = canEdit ? `<td><div class="px-mb-acts">
            <button type="button" class="px-mb-act" aria-label="위로" data-gb-move="up:${escHtml(p.id)}"${i === 0 ? ' disabled' : ''}>${ico('arrow-up', 14)}</button>
            <button type="button" class="px-mb-act" aria-label="아래로" data-gb-move="down:${escHtml(p.id)}"${i === list.length - 1 ? ' disabled' : ''}>${ico('arrow-down', 14)}</button>
            <button type="button" class="px-mb-act" aria-label="수정" data-gb-edit="${escHtml(p.id)}">${ico('pencil', 14)}</button>
            <button type="button" class="px-mb-act is-danger" aria-label="삭제" data-gb-del="${escHtml(p.id)}">${ico('trash', 14)}</button>
          </div></td>` : ''
          return `<tr>
            <td class="px-mb-no num">${String(i + 1).padStart(2, '0')}</td>
            <td><span class="px-mb-pill">${escHtml(p.partGroup)}</span></td>
            <td>${tabCell}</td>
            <td>${assCell}</td>
            ${mgmtCell}
          </tr>`
        }).join('')
        const mobileHTML = list.map((p, i) => {
          const chips = (p.assignees || []).map(nameChipHTML).join('')
          return `<article class="px-mb-mc">
            <div class="px-mb-mc-top">
              <span class="px-mb-no num">${String(i + 1).padStart(2, '0')}</span>
              <span class="px-mb-pill">${escHtml(p.partGroup)}</span>
              <b style="margin-left:auto">${escHtml(p.tabName)}</b>
            </div>
            <div class="px-mb-chips">${chips || '<span class="px-dv-sec-hint">미배정</span>'}${canEdit ? `<button type="button" class="px-mb-chip-add" data-gb-assign="${escHtml(p.id)}">${ico('plus', 12)}<span>${chips ? '변경' : '담당자 지정'}</span></button>` : ''}</div>
            ${canEdit ? `<div class="px-mb-mc-acts"><button type="button" class="px-dv-btn-ghost" style="min-height:36px" data-gb-edit="${escHtml(p.id)}">수정</button><button type="button" class="px-dv-btn-subtle is-danger" style="min-height:36px" data-gb-del="${escHtml(p.id)}">삭제</button></div>` : ''}
          </article>`
        }).join('')
        wrapEl.innerHTML = `<div class="px-mb-tcard"><table class="px-mb-table">
          <colgroup><col style="width:60px"><col style="width:154px"><col style="width:240px"><col>${canEdit ? '<col style="width:136px">' : ''}</colgroup>
          <thead><tr><th>연번</th><th>담당 파트</th><th>탭 명</th><th><span class="px-mb-th-auto">담당자 ${ico('link', 12)}</span></th>${canEdit ? '<th>관리</th>' : ''}</tr></thead>
          <tbody>${rowsHTML}</tbody>
        </table></div><div class="px-mb-mc-list">${mobileHTML}</div>`
      }

      bodyEl.innerHTML = `<div class="px-dv-strip" data-px-strip>
        <label class="px-dv-ssearch">${ico('search', 14)}<input type="search" placeholder="파트, 탭 명, 담당자 검색" aria-label="가이드북 파트 검색" data-mb-q></label>
        <button type="button" class="px-pop-trig" data-mb-group><span>담당 파트: 전체</span>${ico('chevron-down', 14)}</button>
        <button type="button" class="px-pop-trig" data-mb-ass><span>배정 상태: 전체</span>${ico('chevron-down', 14)}</button>
        <div class="px-dv-resmeta" style="margin-left:auto" data-mb-gbstat></div>
      </div>
      <div data-mb-gbwrap></div>
      <div class="px-mb-sync">${ico('link', 14)}<span>여기서 배정한 담당자는 <b>‘역할’</b> 표의 가이드북 제작 파트와 각 분과원의 <b>프로필 카드</b>에 자동 표시됩니다.</span></div>`
      draw()

      host.querySelector('[data-add-part]')?.addEventListener('click', e => openPartModal(null, e.currentTarget), { signal })
      bodyEl.querySelector('[data-mb-q]')?.addEventListener('input', e => { state.q = e.target.value.trim(); draw() }, { signal })
      bodyEl.querySelector('[data-mb-group]')?.addEventListener('click', e => {
        const b = e.currentTarget
        window.PXPop?.open?.({
          trigger: b, kind: 'select', label: '담당 파트 필터', value: state.group,
          items: [{ value: '', label: '전체 파트' }, ...groups.map(g => ({ value: g, label: g }))],
          onSelect(it) { state.group = it.value; b.querySelector('span').textContent = it.value ? it.label : '담당 파트: 전체'; b.classList.toggle('has-val', Boolean(it.value)); draw() },
        })
      }, { signal })
      bodyEl.querySelector('[data-mb-ass]')?.addEventListener('click', e => {
        const b = e.currentTarget
        window.PXPop?.open?.({
          trigger: b, kind: 'select', label: '배정 상태 필터', value: state.assigned,
          items: [{ value: '', label: '전체 상태' }, { value: 'yes', label: '배정 완료' }, { value: 'no', label: '미배정' }],
          onSelect(it) { state.assigned = it.value; b.querySelector('span').textContent = it.value ? it.label : '배정 상태: 전체'; b.classList.toggle('has-val', Boolean(it.value)); draw() },
        })
      }, { signal })
      bodyEl.addEventListener('click', async e => {
        const ab = e.target.closest('[data-gb-assign]')
        if (ab) {
          const p = state.parts.find(x => x.id === ab.dataset.gbAssign)
          if (p) openAssigneesPopover(p, ab)
          return
        }
        const eb = e.target.closest('[data-gb-edit]')
        if (eb) {
          const p = state.parts.find(x => x.id === eb.dataset.gbEdit)
          if (p) openPartModal(p, eb)
          return
        }
        const mv = e.target.closest('[data-gb-move]')
        if (mv) {
          const [direction, id] = mv.dataset.gbMove.split(':')
          try { await api(`/api/division/members/guidebook/${encodeURIComponent(id)}`, { method: 'PATCH', body: { direction } }); await loadGuidebook() }
          catch (err) { toast(err.message) }
          return
        }
        const db = e.target.closest('[data-gb-del]')
        if (db) {
          const p = state.parts.find(x => x.id === db.dataset.gbDel)
          if (!p) return
          const ok = await confirmDialog('가이드북 파트를 삭제할까요?', `‘${p.tabName}’ 항목과 연결된 담당자 배정이 함께 삭제됩니다.`, '삭제')
          if (!ok) return
          try { await api(`/api/division/members/guidebook/${encodeURIComponent(p.id)}`, { method: 'DELETE' }); toast('가이드북 파트를 삭제했습니다.'); await loadGuidebook() }
          catch (err) { toast(err.message) }
        }
      }, { signal })
    } catch (err) {
      if (err?.name !== 'AbortError') bodyEl.innerHTML = `<p class="px-dv-empty-line">${escHtml(err.message)}</p>`
    }
  }

  if (tab === 'roles') return loadRoles()
  if (tab === 'guidebook') return loadGuidebook()
  return loadProfiles()
}

window.PX_DIVISION_MEMBERS = { mount }
