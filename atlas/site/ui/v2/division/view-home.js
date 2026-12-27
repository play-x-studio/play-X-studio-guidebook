// 게임 분과 홈 (#division · 8박스 해체 → 3섹션 매거진 허브) + 승인 신청 <dialog>
import {
  api, currentUser, escHtml, ico, relTime, formatGradeSummary,
  dictLabel, GENRES, SCHOOL_LEVELS, TAB_BY_BOARD, toast,
} from './api.js'
import { autoGameThumbDataUri } from './upload.js'

function readDismissedNotice() {
  try { return localStorage.getItem('px-div-dismissed-notice') || '' } catch { return '' }
}
function saveDismissedNotice(id) {
  try { localStorage.setItem('px-div-dismissed-notice', String(id || '')) } catch {}
}

export function openApprovalDialog(trigger = null, onSubmitted = null) {
  const u = currentUser()
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-dialog'
  dlg.setAttribute('aria-labelledby', 'pxAppTitle')
  const levelOpts = SCHOOL_LEVELS.map(l => `<option value="${l.value}"${u.schoolLevel === l.value ? ' selected' : ''}>${escHtml(l.label)}</option>`).join('')
  dlg.innerHTML = `<form class="px-dv-dlg-form" method="dialog">
    <div class="px-dv-dlg-head">
      <h2 id="pxAppTitle">게임 분과 회원 승인 신청</h2>
      <button type="button" class="px-dv-icon-btn" aria-label="닫기" data-close>${ico('x', 18)}</button>
    </div>
    <p class="px-dv-dlg-desc">승인을 받으시면 자유 게시판·아이디어 공유 작성과 연수·게임 자료 배포를 이용하실 수 있습니다.</p>
    <div class="px-dv-field-grid">
      <label class="px-dv-field"><span>학교급 (필수)</span><select name="schoolLevel" required><option value="">학교급을 선택하십시오</option>${levelOpts}</select></label>
      <label class="px-dv-field"><span>담당 학년·교과 (선택)</span><input type="text" name="subjectGrade" maxlength="60" placeholder="예: 초등 4학년 · 수학"></label>
    </div>
    <label class="px-dv-field"><span>가입 및 활동 목적 (20~300자)</span><textarea name="purpose" rows="3" required minlength="20" maxlength="300" placeholder="수업에서 만들고 싶거나 나누고 싶은 게임 주제를 간단히 적어 주십시오."></textarea></label>
    <label class="px-dv-check-row"><input type="checkbox" name="agree" required><span>커뮤니티 운영정책 및 개인정보·저작권 준수 기준에 동의합니다.</span></label>
    <div class="px-turnstile-slot" data-ts-approval></div>
    <p class="px-dv-status" data-status role="status" aria-live="polite"></p>
    <div class="px-dv-dlg-foot">
      <button type="button" class="px-dv-btn-ghost" data-close>취소</button>
      <button type="submit" class="px-dv-btn-primary">승인 신청 제출</button>
    </div>
  </form>`
  document.body.append(dlg)
  window.PXPop?.enhanceAll?.(dlg)
  let tsHandle = null
  const slot = dlg.querySelector('[data-ts-approval]')
  if (slot && window.PXAccount?.mountTurnstile) {
    try {
      const maybe = window.PXAccount.mountTurnstile(slot, 'approval')
      if (maybe && typeof maybe.then === 'function') maybe.then(h => { tsHandle = h }).catch(() => {})
      else tsHandle = maybe
    } catch {}
  }
  const close = () => {
    tsHandle?.destroy?.()
    dlg.remove()
    trigger?.focus?.({ preventScroll: true })
  }
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close() })
  dlg.addEventListener('cancel', e => { e.preventDefault(); close() })
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault()
    const fd = new FormData(e.target)
    const statusEl = dlg.querySelector('[data-status]')
    const btn = dlg.querySelector('button[type="submit"]')
    const schoolLevel = String(fd.get('schoolLevel') || '').trim()
    const subjectGrade = String(fd.get('subjectGrade') || '').trim()
    const purpose = String(fd.get('purpose') || '').trim()
    if (!schoolLevel || purpose.length < 20) {
      statusEl.textContent = '학교급과 20자 이상의 활동 목적을 입력해 주십시오.'
      return
    }
    btn.disabled = true
    statusEl.textContent = '신청을 접수하는 중입니다...'
    try {
      const turnstileToken = tsHandle?.getToken?.() || ''
      await api('/api/division/approvals', {
        method: 'POST',
        body: { schoolLevel, subjectGrade, purpose, rulesVersion: '2026-12', turnstileToken },
      })
      toast('회원 승인 신청을 접수했습니다.')
      close()
      onSubmitted?.()
    } catch (err) {
      tsHandle?.reset?.()
      statusEl.textContent = err.message
      btn.disabled = false
    }
  })
  if (typeof dlg.showModal === 'function') dlg.showModal()
  else dlg.setAttribute('open', '')
}

function gameCardHTML(g) {
  const thumb = g.thumbUrl || autoGameThumbDataUri(g.title, dictLabel(GENRES, g.genre, '수업 게임'), formatGradeSummary(g.grades, g.levels) || '공통')
  const gradeTxt = formatGradeSummary(g.grades, g.levels) || '공통'
  const metaParts = [gradeTxt, dictLabel(GENRES, g.genre), g.durationMin ? `${g.durationMin}분` : ''].filter(Boolean).slice(0, 3)
  const saved = Boolean(g.viewer?.bookmarked)
  const broken = g.linkStatus === 'broken'
  return `<article class="px-dv-gcard" data-px-item data-post-id="${escHtml(g.id)}">
    <a class="px-dv-gthumb" href="#division/post/${escHtml(g.id)}"><img src="${escHtml(thumb)}" alt="" loading="lazy" decoding="async" width="600" height="375"></a>
    <div class="px-dv-ghead">
      <a class="px-dv-gtitle px-dv-ugc" href="#division/post/${escHtml(g.id)}">${escHtml(g.title)}</a>
      <button type="button" class="px-dv-gbm${saved ? ' is-saved' : ''}" aria-pressed="${saved}" aria-label="${saved ? '스크랩 해제' : '스크랩'}" data-bm="${escHtml(g.id)}">${ico(saved ? 'bookmark-check' : 'bookmark', 16)}</button>
    </div>
    <div class="px-dv-gmeta" data-px-meta>${metaParts.map(p => `<span>${escHtml(p)}</span>`).join('')}</div>
    <div class="px-dv-gfoot">
      <span class="px-dv-gauthor">${escHtml(g.author?.nickname || g.author?.name || '선생님')}${broken ? ` <span class="px-dv-badge is-danger" data-px-badge>링크 확인 필요</span>` : ''}</span>
      <span class="px-dv-metric num" data-px-metric>${ico('heart', 13)} ${g.likeCount || 0}</span>
    </div>
  </article>`
}

function approvalBannerHTML(user, approval) {
  if (!user.signedIn) {
    return `<aside class="px-dv-continue" aria-label="분과 참여 안내">
      <div class="px-dv-cont-left"><span class="px-dv-cont-ic">${ico('users', 16)}</span><div><b>게임 분과 회원이 되어 수업 게임을 나누어 보십시오</b><small>로그인 후 승인을 받으시면 자유 게시판·아이디어·연수·게임 배포를 모두 이용하실 수 있습니다.</small></div></div>
      <div class="px-dv-cont-right"><a class="px-dv-btn-soft" href="#mypage/profile">로그인 · 회원가입</a></div>
    </aside>`
  }
  if (user.roleRank >= 10) return ''
  const req = approval?.latest || null
  if (req?.status === 'submitted') {
    return `<aside class="px-dv-continue" aria-label="승인 심사 중">
      <div class="px-dv-cont-left"><span class="px-dv-cont-ic">${ico('clock-3', 16)}</span><div><b>회원 승인 심사가 진행 중입니다</b><small>${escHtml(relTime(req.createdAt))} 신청 · 운영진 확인 후 알림으로 안내해 드립니다.</small></div></div>
      <div class="px-dv-cont-right"><button type="button" class="px-dv-btn-ghost" data-withdraw-app="${escHtml(req.id)}">신청 철회</button></div>
    </aside>`
  }
  if (req?.status === 'rejected') {
    return `<aside class="px-dv-continue" aria-label="승인 반려 안내">
      <div class="px-dv-cont-left"><span class="px-dv-cont-ic is-danger">${ico('info', 16)}</span><div><b>이전 승인 신청이 반려되었습니다</b><small>사유: ${escHtml(req.reviewNote || '운영 기준 확인 필요')} · 보완 후 다시 신청하실 수 있습니다.</small></div></div>
      <div class="px-dv-cont-right"><button type="button" class="px-dv-btn-soft" data-open-approval>다시 신청하기</button></div>
    </aside>`
  }
  return `<aside class="px-dv-continue" aria-label="회원 승인 신청">
    <div class="px-dv-cont-left"><span class="px-dv-cont-ic">${ico('shield-check', 16)}</span><div><b>${approval?.isLegacyMember ? '기존 회원 전환 안내 · 1클릭으로 승인 신청을 마치십시오' : '승인 대기 상태입니다 · 활동 승인 신청을 제출해 주십시오'}</b><small>공지·연수·게임 열람과 스크랩은 지금도 가능하며, 승인 후 글쓰기와 배포가 열립니다.</small></div></div>
    <div class="px-dv-cont-right"><button type="button" class="px-dv-btn-primary" data-open-approval>승인 신청하기</button></div>
  </aside>`
}

function continueRowHTML(cont) {
  if (!cont) return ''
  return `<section class="px-dv-continue" aria-label="이어서 하기">
    <div class="px-dv-cont-left">
      <span class="px-dv-cont-ic">${ico(cont.icon || 'pen-line', 16)}</span>
      <div><b>이어서 하기 · ${escHtml(cont.title)}</b><small>${escHtml(cont.subtitle || '')}</small></div>
    </div>
    <div class="px-dv-cont-right">
      <a class="px-dv-btn-subtle" href="${escHtml(cont.href || '#division/me')}">${escHtml(cont.cta || '이어 보기')}</a>
      <a class="px-dv-text-link" href="#division/me">내 자료함 ${ico('arrow-right', 14)}</a>
    </div>
  </section>`
}

export async function mountHome(host, { signal }) {
  const user = currentUser()
  host.innerHTML = `<div class="px-dv-wrap">
    <header class="px-dv-qhead">
      <div><h1>게임 분과</h1><p>수업 게임 배포와 아이디어, 연수 자료를 한곳에서 나눕니다.</p></div>
      <div class="px-dv-qacts">
        ${user.signedIn ? `<a class="px-dv-btn-ghost" href="#division/me">${ico('archive', 15)}<span>내 자료함</span></a>` : ''}
        ${user.roleRank >= 50 ? `<a class="px-dv-btn-ghost" href="#division/admin">${ico('shield', 15)}<span>운영 콘솔</span></a>` : ''}
        <a class="px-dv-btn-primary" href="${user.roleRank >= 10 ? '#division/write/games' : '#division/games'}">${ico('plus', 15)}<span>${user.roleRank >= 10 ? '게임 올리기' : '게임 둘러보기'}</span></a>
      </div>
    </header>
    <div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div>
  </div>`

  let data = null
  try {
    data = await api('/api/division/home', { signal })
  } catch (err) {
    if (err?.name === 'AbortError') return
    host.querySelector('.px-dv-skel-list')?.replaceWith(Object.assign(document.createElement('p'), { className: 'px-dv-empty-line', textContent: err.message || '분과 홈을 불러오지 못했습니다.' }))
    return
  }
  if (signal.aborted) return
  if (typeof data.unreadCount === 'number') window.PXAccount?.setUnreadCount?.(data.unreadCount)

  const mustRead = data.mustReadNotice
  const showNotice = mustRead && readDismissedNotice() !== mustRead.id
  const noticeBar = showNotice ? `<aside class="px-dv-quiet-notice" aria-label="필독 공지">
    ${ico('pin', 15)}
    <a class="px-dv-qn-text" href="#division/post/${escHtml(mustRead.id)}"><b>필독</b> · <span class="px-dv-ugc">${escHtml(mustRead.title)}</span></a>
    <span class="px-dv-qn-end"><span>${escHtml(relTime(mustRead.createdAt))}</span><button type="button" class="px-dv-icon-btn" aria-label="배너 닫기" data-dismiss-notice="${escHtml(mustRead.id)}">${ico('x', 14)}</button></span>
  </aside>` : ''

  const games = Array.isArray(data.recentGames) ? data.recentGames.slice(0, 4) : []
  const feed = Array.isArray(data.recentFeed) ? data.recentFeed.slice(0, 6) : []

  const wrap = host.querySelector('.px-dv-wrap')
  wrap.querySelector('.px-dv-skel-list')?.remove()
  wrap.insertAdjacentHTML('beforeend', `
    ${noticeBar}
    ${approvalBannerHTML(user, data.approval) || continueRowHTML(data.continueItem)}
    <section class="px-dv-sec">
      <div class="px-dv-sechead"><h2>새로 올라온 수업 게임</h2><a class="px-dv-text-link" href="#division/games">게임 배포에서 더 보기 ${ico('arrow-right', 14)}</a></div>
      ${games.length ? `<div class="px-dv-ggrid is-home">${games.map(gameCardHTML).join('')}</div>`
        : `<div class="px-dv-empty">${window.ART?.['t2-empty-saved'] ? `<img class="px-empty-spot" src="${window.ART['t2-empty-saved']}" width="180" height="101" loading="lazy" alt="">` : ''}<h3>아직 등록된 수업 게임이 없습니다</h3><p>첫 번째 수업 게임을 올려 선생님들과 나누어 보십시오.</p><a class="px-dv-btn-soft" href="#division/games">게임 콘텐츠 배포 열기</a></div>`}
    </section>
    <section class="px-dv-sec">
      <div class="px-dv-sechead"><h2>분과 소식</h2><span class="px-dv-sec-hint">${user.signedIn ? '공지 · 연수 · 자유 · 아이디어 최신순' : '공지 · 연수 최신순 (로그인 시 전체 소식 표시)'}</span></div>
      ${feed.length ? `<div class="px-dv-feed">${feed.map(item => {
        const t = TAB_BY_BOARD[item.boardId] || { short: '소식', id: 'notice' }
        const unread = Boolean(item.isUnread)
        return `<a class="px-dv-frow" href="#division/post/${escHtml(item.id)}" data-px-item>
          <span class="px-dv-ftab${item.boardId === 'notice' ? ' is-accent' : ''}">${escHtml(t.short)}</span>
          <span class="px-dv-ftitle px-dv-ugc">${unread ? '<span class="px-dv-unread-dot" aria-label="새 글"></span>' : ''}${item.pinLevel >= 1 ? ico('pin', 13) : ''}${escHtml(item.title)}</span>
          <span class="px-dv-fmeta num" data-px-meta><span>${escHtml(item.author?.nickname || item.author?.name || '')}</span><span>${escHtml(relTime(item.createdAt))}</span></span>
        </a>`
      }).join('')}</div>` : `<p class="px-dv-empty-line">아직 새 소식이 없습니다.</p>`}
    </section>
  `)

  const onClick = async e => {
    const dis = e.target.closest('[data-dismiss-notice]')
    if (dis) { saveDismissedNotice(dis.dataset.dismissNotice); dis.closest('.px-dv-quiet-notice')?.remove(); return }
    const appBtn = e.target.closest('[data-open-approval]')
    if (appBtn) { openApprovalDialog(appBtn, () => mountHome(host, { signal })); return }
    const wBtn = e.target.closest('[data-withdraw-app]')
    if (wBtn) {
      if (!wBtn.dataset.sure) { wBtn.dataset.sure = '1'; wBtn.textContent = '한 번 더 누르면 철회'; return }
      try {
        await api(`/api/division/approvals/${encodeURIComponent(wBtn.dataset.withdrawApp)}/withdraw`, { method: 'POST', body: {} })
        toast('승인 신청을 철회했습니다.')
        mountHome(host, { signal })
      } catch (err) { toast(err.message) }
      return
    }
    const bm = e.target.closest('[data-bm]')
    if (bm) {
      e.preventDefault()
      if (!user.signedIn) { toast('로그인 후 스크랩하실 수 있습니다.'); return }
      const id = bm.dataset.bm
      const next = bm.getAttribute('aria-pressed') !== 'true'
      try {
        await api(`/api/posts/${encodeURIComponent(id)}/react`, { method: next ? 'PUT' : 'DELETE', body: { kind: 'bookmark' } })
        bm.setAttribute('aria-pressed', String(next))
        bm.classList.toggle('is-saved', next)
        bm.innerHTML = ico(next ? 'bookmark-check' : 'bookmark', 16)
        toast(next ? '분과 스크랩에 저장했습니다.' : '스크랩을 해제했습니다.')
      } catch (err) { toast(err.message) }
    }
  }
  wrap.addEventListener('click', onClick, { signal })
}
