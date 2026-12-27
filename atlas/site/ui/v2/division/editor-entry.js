// 분과 글쓰기·수정 (#division/write/:tab[/:extra] · #division/edit/:postId) · Tiptap v3 넓은 2열 작성 워크스페이스
// 좌: 넓은 편집 캔버스(≥780px) · 우: 280px 접기 가능한 발행·메타·첨부·실시간 미리보기 레일 · ≤767px 하단 발행 바
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import {
  api, currentUser, escHtml, ico, dictLabel, formatBytes, relTime, uid, toast,
  TAB_BY_ID, TAB_BY_BOARD, NOTICE_CATS, FREE_CATS, TRAINING_CATS, DIFFICULTIES,
  SCHOOL_LEVELS, GRADES_BY_LEVEL, GENRES, SUBJECTS, USE_CASES, ENVS, LICENSES, SELF_CHECK_ITEMS,
  safeExternalLinkMeta, parseFilterSeg,
} from './api.js'
import { createAutoSaver, readLocalDraft, removeLocalDraft } from './draft-store.js'
import { renderPostContent } from './pm-render.js'
import { uploadAttachment } from './upload.js'
import { gameCardHTML } from './view-games.js'

const TITLES = { notice: ['공지 작성', '공지 수정'], free: ['자유 게시판 글쓰기', '글 수정'], training: ['연수 자료 올리기', '연수 자료 수정'], games: ['게임 올리기', '게임 정보 수정'] }
const TONES = [
  { value: 'accent', label: '파랑 형광펜', desc: '핵심 개념' },
  { value: 'warm', label: '주황 형광펜', desc: '주의할 점' },
  { value: 'mint', label: '초록 형광펜', desc: '수업 팁' },
]
// 아이콘 이름은 `icon: '…'` 리터럴로 둡니다(빌드 아이콘 스캔이 이 형태만 수집합니다).
const TOOLS = [
  { cmd: 'paragraph', icon: 'pilcrow', label: '본문' }, { cmd: 'h2', icon: 'heading-2', label: '제목 2' }, { cmd: 'h3', icon: 'heading-3', label: '제목 3' }, 0,
  { cmd: 'bold', icon: 'letter-b', label: '굵게' }, { cmd: 'italic', icon: 'italic', label: '기울임' }, { cmd: 'underline', icon: 'underline', label: '밑줄' },
  { cmd: 'strike', icon: 'strikethrough', label: '취소선' }, { cmd: 'code', icon: 'code', label: '인라인 코드' }, { cmd: 'hl', icon: 'highlighter', label: '형광펜' }, 0,
  { cmd: 'ul', icon: 'list', label: '글머리 목록' }, { cmd: 'ol', icon: 'list-ordered', label: '번호 목록' }, { cmd: 'quote', icon: 'quote', label: '인용' },
  { cmd: 'codeblock', icon: 'square-code', label: '코드 블록' }, { cmd: 'details', icon: 'list-collapse', label: '접기 블록' }, { cmd: 'hr', icon: 'minus', label: '구분선' }, 0,
  { cmd: 'link', icon: 'link', label: '링크' }, { cmd: 'table', icon: 'table', label: '표' }, { cmd: 'image', icon: 'image', label: '이미지 올리기' }, 0,
  { cmd: 'undo', icon: 'undo-2', label: '실행 취소' }, { cmd: 'redo', icon: 'redo-2', label: '다시 실행' },
]
const KEEP_MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'highlight', 'link'])
const SAFE_HREF = /^(?:https:\/\/|mailto:)/i
const IMG_RE = /^image\/(?:png|jpeg|webp)$/
const enc = encodeURIComponent

const getAt = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj)
const setAt = (obj, path, val) => {
  const ks = path.split('.')
  let o = obj
  for (const k of ks.slice(0, -1)) o = o[k] ??= {}
  o[ks.at(-1)] = val
}

// ── pm1 AST 직렬화 (pm-render.js가 그리는 노드·마크만 남김) ──
function toPm1(node) {
  if (!node || typeof node !== 'object') return null
  const type = node.type === 'image' ? 'pxImage' : node.type
  const a = node.attrs || {}
  const out = { type }
  if (type === 'pxImage') {
    if (!a.attId) return null
    out.attrs = { attId: String(a.attId), alt: String(a.alt || '').slice(0, 200) }
  } else if (type === 'heading') out.attrs = { level: a.level === 3 ? 3 : 2 }
  else if (type === 'orderedList' && a.start > 1) out.attrs = { start: a.start }
  else if ((type === 'tableCell' || type === 'tableHeader') && (a.colspan > 1 || a.rowspan > 1)) out.attrs = { colspan: a.colspan || 1, rowspan: a.rowspan || 1 }
  else if (type === 'details' && a.open) out.attrs = { open: true }
  if (type === 'text') {
    out.text = String(node.text || '')
    const marks = (node.marks || []).filter(m => KEEP_MARKS.has(m.type)).map(m => {
      if (m.type === 'highlight') return { type: 'highlight', attrs: { tone: TONES.some(t => t.value === m.attrs?.tone) ? m.attrs.tone : 'accent' } }
      if (m.type === 'link') return SAFE_HREF.test(m.attrs?.href || '') ? { type: 'link', attrs: { href: String(m.attrs.href) } } : null
      return { type: m.type }
    }).filter(Boolean)
    if (marks.length) out.marks = marks
  }
  if (Array.isArray(node.content)) {
    const kids = node.content.map(toPm1).filter(Boolean)
    if (kids.length) out.content = kids
  }
  return out
}

function fromPm1(node, attMap) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'pxImage' || node.type === 'image') {
    const id = String(node.attrs?.attId || '')
    if (!id) return null
    return { type: 'pxImage', attrs: { src: attMap.get(id)?.url || `/api/media/${enc(id)}`, attId: id, alt: node.attrs?.alt || '' } }
  }
  const out = { ...node }
  if (Array.isArray(node.content)) out.content = node.content.map(c => fromPm1(c, attMap)).filter(Boolean)
  return out
}

function plainToDoc(text) {
  const paras = String(text || '').split(/\n{2,}/)
  return {
    type: 'doc',
    content: paras.map(p => {
      const content = []
      p.split('\n').forEach((line, i) => {
        if (i) content.push({ type: 'hardBreak' })
        if (line) content.push({ type: 'text', text: line })
      })
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
    }),
  }
}

function collectAttIds(node, out = new Set()) {
  if (node?.type === 'pxImage' && node.attrs?.attId) out.add(node.attrs.attId)
  if (Array.isArray(node?.content)) for (const c of node.content) collectAttIds(c, out)
  return out
}

// ── 확장 (pxImage = attId 보존 · 형광펜 = 시맨틱 3톤) ──
const PxImage = Image.extend({
  name: 'pxImage',
  addAttributes() {
    return {
      ...this.parent?.(),
      attId: { default: null, parseHTML: el => el.getAttribute('data-att-id'), renderHTML: a => (a.attId ? { 'data-att-id': a.attId } : {}) },
    }
  },
}).configure({ inline: false, allowBase64: false })

const PxHighlight = Highlight.extend({
  addAttributes() {
    return {
      tone: {
        default: 'accent',
        parseHTML: el => el.getAttribute('data-tone') || 'accent',
        renderHTML: a => ({ 'data-tone': a.tone, class: `px-dv-hl is-${a.tone}` }),
      },
    }
  },
})

function choiceDialog({ title, desc, choices, trigger = null }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog')
    dlg.className = 'px-dv-dialog'
    dlg.setAttribute('aria-labelledby', 'pxEdDlgTitle')
    dlg.innerHTML = `<div class="px-dv-dlg-form">
      <div class="px-dv-dlg-head"><h2 id="pxEdDlgTitle">${escHtml(title)}</h2><button type="button" class="px-dv-icon-btn" aria-label="닫기" data-v="">${ico('x', 18)}</button></div>
      <p class="px-dv-dlg-desc">${escHtml(desc)}</p>
      <div class="px-ed-choices">${choices.map(c => `<button type="button" class="${c.primary ? 'px-dv-btn-primary' : 'px-dv-btn-ghost'}" data-v="${c.value}"><span>${escHtml(c.label)}</span>${c.desc ? `<small>${escHtml(c.desc)}</small>` : ''}</button>`).join('')}</div>
    </div>`
    const done = v => { dlg.remove(); if (trigger?.isConnected) trigger.focus({ preventScroll: true }); resolve(v || null) }
    dlg.addEventListener('click', e => {
      const b = e.target.closest('[data-v]')
      if (b) done(b.dataset.v)
      else if (e.target === dlg) done(null)
    })
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(null) })
    document.body.append(dlg)
    if (typeof dlg.showModal === 'function') dlg.showModal()
    else dlg.setAttribute('open', '')
  })
}

function lockedHTML(icon, title, desc, href = '#division', cta = '게임 분과로 돌아가기') {
  return `<div class="px-dv-wrap"><div class="px-dv-locked">${ico(icon, 28)}<h2>${escHtml(title)}</h2><p>${escHtml(desc)}</p><a class="px-dv-btn-primary" href="${href}">${escHtml(cta)}</a></div></div>`
}

const chipsHTML = (path, opts, sel = []) => `<div class="px-ed-chips">${opts.map(o => `<label class="px-ed-chip"><input type="checkbox" data-multi="${path}" value="${escHtml(o.value)}"${sel.includes(o.value) ? ' checked' : ''}><span>${escHtml(o.label)}</span></label>`).join('')}</div>`
const groupHTML = (legend, inner, hint = '') => `<fieldset class="px-ed-field"><legend>${legend}</legend>${inner}${hint ? `<small>${hint}</small>` : ''}</fieldset>`
const fieldHTML = (label, inner, hint = '') => `<label class="px-ed-field"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`
const selectHTML = (path, opts, val, ph) => `<select data-bind="${path}">${ph ? `<option value="">${escHtml(ph)}</option>` : ''}${opts.map(o => `<option value="${escHtml(o.value)}"${o.value === val ? ' selected' : ''}>${escHtml(o.label)}</option>`).join('')}</select>`
const cardHTML = (title, inner, { open = true, cls = '' } = {}) => `<details class="px-ed-card${cls}"${open ? ' open' : ''}><summary><span>${title}</span>${ico('chevron-down', 16)}</summary><div class="px-ed-card-body">${inner}</div></details>`

function gradeOpts(levels) {
  return (levels.length ? levels : ['e', 'm', 'h']).filter(l => GRADES_BY_LEVEL[l]).flatMap(l => GRADES_BY_LEVEL[l].map(g => ({ value: g.value, label: l === 'k' ? g.label : `${dictLabel(SCHOOL_LEVELS, l)} ${g.label.replace(/^(초등|중등|고등) /, '')}` })))
}

function emptyState(tab) {
  return {
    title: '',
    cat: tab === 'free' ? 'talk' : '',
    pinLevel: 0, broadcast: false, sourcePostId: '', sourceTitle: '',
    files: [],
    training: { levels: [], difficulty: '', host: '', durationMin: '', seriesKey: '', sortIndex: '', links: ['', '', ''] },
    game: { summary30: '', externalUrl: '', durationMin: '', levels: [], grades: [], genre: '', subjects: [], useCases: [], envs: [], license: 'cc-by-nc-4.0', thumb: null, focusX: 50, focusY: 50, shots: [], checks: SELF_CHECK_ITEMS.map(() => false) },
  }
}

function stateFromPost(post, tab) {
  const s = emptyState(tab)
  s.title = post.title || ''
  s.cat = post.category || s.cat
  s.pinLevel = Number(post.pinLevel) || 0
  s.sourcePostId = post.sourcePostId || ''
  const atts = post.attachments || []
  const byId = new Map(atts.map(a => [a.id, a]))
  const tr = post.training || {}
  Object.assign(s.training, {
    levels: tr.targetLevels || tr.levels || [], difficulty: tr.difficulty || '', host: tr.host || '',
    durationMin: tr.durationMin ?? '', seriesKey: tr.seriesKey || '', sortIndex: tr.sortIndex ?? '',
    links: [...(tr.links || []), '', '', ''].slice(0, 3),
  })
  const g = post.game || {}
  const shotIds = (g.screenshotIds || (g.screenshots || []).map(x => x.attId || x.id)).filter(Boolean)
  const thumbId = g.thumbAttId || atts.find(a => a.kind === 'thumb')?.id || ''
  Object.assign(s.game, {
    summary30: g.summary30 || '', externalUrl: g.externalUrl || '', durationMin: g.durationMin ?? '',
    levels: g.levels || [], grades: g.grades || [], genre: g.genre || '', subjects: g.subjects || [],
    useCases: g.useCases || [], envs: g.envs || [], license: g.license || 'cc-by-nc-4.0',
    thumb: thumbId ? (byId.get(thumbId) || { id: thumbId, url: g.thumbUrl || `/api/media/${enc(thumbId)}` }) : null,
    focusX: Math.round((g.thumbFocus?.x ?? 0.5) * 100), focusY: Math.round((g.thumbFocus?.y ?? 0.5) * 100),
    shots: shotIds.map(id => byId.get(id) || { id, url: `/api/media/${enc(id)}`, originalName: '스크린샷' }),
    checks: SELF_CHECK_ITEMS.map((_, i) => (Array.isArray(g.selfCheck) ? Boolean(g.selfCheck[i]) : g.selfCheck === true)),
  })
  let doc = null
  if (post.contentFormat === 'pm1' && post.contentJson) {
    try { doc = typeof post.contentJson === 'string' ? JSON.parse(post.contentJson) : post.contentJson } catch {}
  }
  const inline = doc ? collectAttIds(doc) : new Set()
  const used = new Set([...inline, ...shotIds, thumbId])
  s.files = atts.filter(a => a.kind !== 'thumb' && !used.has(a.id))
  return { s, doc: doc?.type === 'doc' ? fromPm1(doc, byId) : plainToDoc(post.content) }
}

async function mount(host, { mode = 'write', target = '', extra = '', signal } = {}) {
  const user = currentUser()
  if (!user.signedIn) { host.innerHTML = lockedHTML('lock', '로그인이 필요합니다', '로그인하고 회원 승인을 받으시면 분과에 글과 자료를 올리실 수 있습니다.', '#mypage/profile', '로그인하기'); return }
  if (user.roleRank < 10) { host.innerHTML = lockedHTML('shield-check', '회원 승인 후 작성하실 수 있습니다', '게임 분과 홈에서 승인 신청을 제출해 주십시오. 승인되면 바로 글쓰기가 열립니다.'); return }

  const editing = mode === 'edit'
  let tab = editing ? '' : String(target || '')
  let post = null
  if (editing) {
    host.innerHTML = '<div class="px-dv-wrap"><div class="px-dv-skel-list" aria-busy="true"><div class="px-dv-skel"></div><div class="px-dv-skel"></div></div></div>'
    try { post = (await api(`/api/posts/${enc(target)}`, { signal })).post } catch (err) {
      if (err?.name !== 'AbortError') host.innerHTML = lockedHTML('info', '글을 불러오지 못했습니다', err.message)
      return
    }
    if (signal?.aborted) return
    tab = TAB_BY_BOARD[post.boardId]?.id || ''
    if (!post.viewer?.canEdit) { host.innerHTML = lockedHTML('lock', '수정 권한이 없습니다', '작성자 본인만 글을 수정할 수 있습니다.', `#division/post/${enc(post.id)}`, '글로 돌아가기'); return }
  }
  if (!TITLES[tab]) { host.innerHTML = lockedHTML('info', '지원하지 않는 작성 경로입니다', '아이디어는 아이디어 공유 화면의 인라인 작성기에서 남기실 수 있습니다.', '#division/ideas', '아이디어 공유로 이동'); return }
  if (tab === 'notice' && user.roleRank < 50) { host.innerHTML = lockedHTML('lock', '공지 작성 권한이 없습니다', '공지사항은 운영진만 작성할 수 있습니다.', '#division/notice', '공지사항으로 이동'); return }

  const boardId = TAB_BY_ID[tab].boardId
  const targetId = editing ? post.id : 'new'
  const sessionId = uid()
  let version = post?.version || 0
  const init = editing ? stateFromPost(post, tab) : { s: emptyState(tab), doc: null }
  const S = init.s
  const ex = parseFilterSeg(extra)
  if (!editing && tab === 'notice' && ex.source) S.sourcePostId = ex.source
  const blobs = new Set()
  let thumbRaw = null
  let pendingUploads = 0
  let previewOn = false
  let ts = null
  const railOff = (() => { try { return localStorage.getItem('px-ed-rail') === 'off' } catch { return false } })()
  const reviewBoard = tab === 'games'
  const [newTitle, editTitle] = TITLES[tab]

  host.innerHTML = `<div class="px-ed-root${railOff ? ' is-rail-off' : ''}" data-tab="${tab}">
    <header class="px-ed-top">
      <a class="px-dv-back" href="${editing ? `#division/post/${escHtml(post.id)}` : `#division/${tab}`}">${ico('chevron-left', 15)}<span>${escHtml(editing ? '글로 돌아가기' : TAB_BY_ID[tab].label)}</span></a>
      <div class="px-ed-top-mid"><h1>${escHtml(editing ? editTitle : newTitle)}</h1><span class="px-ed-status num" data-ed-status role="status" aria-live="polite">작성 중</span></div>
      <div class="px-ed-top-acts">
        <div class="px-ed-tabs" role="tablist" aria-label="작성 화면 전환">
          <button type="button" role="tab" id="pxEdTabEdit" aria-selected="true" aria-controls="pxEdEditPane" data-ed-view="edit">${ico('pen-line', 14)}<span>편집</span></button>
          <button type="button" role="tab" id="pxEdTabPv" aria-selected="false" aria-controls="pxEdPvPane" data-ed-view="preview">${ico('eye', 14)}<span>미리 보기</span></button>
        </div>
        <button type="button" class="px-ed-iconbtn is-focus-btn" aria-pressed="false" aria-label="집중 작성" title="집중 작성" data-ed-focus>${ico('maximize-2', 16)}</button>
        <button type="button" class="px-ed-iconbtn is-rail-btn" aria-expanded="${!railOff}" aria-controls="pxEdRail" aria-label="설정 레일 접기·펼치기" title="설정 레일" data-ed-rail>${railOff ? ico('panel-right-open', 16) : ico('panel-right-close', 16)}</button>
        <button type="button" class="px-dv-btn-primary px-ed-pub-top" data-ed-publish>${ico('send', 14)}<span>${reviewBoard ? '심사 요청' : '공개하기'}</span></button>
      </div>
    </header>
    <div class="px-ed-recover" data-ed-recover hidden></div>
    <div class="px-ed-ws">
      <section class="px-ed-main" aria-label="본문 작성">
        ${boardId === 'free' ? '' : '<p class="px-dv-info-line" data-retention>제출한 분과 자료와 첨부파일은 탈퇴 후에도 기한 없이 보관합니다. 개인정보는 제외해 주십시오.</p>'}
        <textarea class="px-ed-title px-dv-ugc" rows="1" maxlength="80" placeholder="제목을 입력하십시오" aria-label="제목" data-ed-title>${escHtml(S.title)}</textarea>
        <div class="px-ed-pane" id="pxEdEditPane" role="tabpanel" aria-labelledby="pxEdTabEdit">
          <div class="px-ed-toolbar" role="toolbar" aria-label="서식 도구" data-ed-toolbar>${TOOLS.map((t, i) => t ? `<button type="button" class="px-ed-tool" data-cmd="${t.cmd}" aria-label="${t.label}" title="${t.label}" tabindex="${i === 0 ? 0 : -1}"${['bold', 'italic', 'underline', 'strike', 'code', 'h2', 'h3', 'ul', 'ol', 'quote', 'codeblock', 'details', 'link'].includes(t.cmd) ? ' aria-pressed="false"' : ''}>${ico(t.icon, 16)}</button>` : '<span class="px-ed-sep" aria-hidden="true"></span>').join('')}</div>
          <form class="px-ed-linkbar" data-ed-linkbar hidden><input type="url" placeholder="https:// 또는 mailto: 주소" aria-label="링크 주소" data-ed-link-in><button type="submit" class="px-dv-btn-soft">적용</button><button type="button" class="px-dv-btn-ghost" data-ed-link-rm>링크 제거</button><button type="button" class="px-dv-icon-btn" aria-label="링크 입력 닫기" data-ed-link-x>${ico('x', 16)}</button></form>
          <div class="px-ed-canvas" data-ed-canvas></div>
          <div class="px-ed-drophint" aria-hidden="true">${ico('upload', 20)}<span>놓으면 바로 올립니다 · 이미지는 본문에, 문서는 첨부로</span></div>
        </div>
        <div class="px-ed-pane px-ed-preview" id="pxEdPvPane" role="tabpanel" aria-labelledby="pxEdTabPv" hidden><h1 class="px-ed-pv-title px-dv-ugc" data-ed-pv-title></h1><div data-ed-pv></div></div>
        <div class="px-ed-tray" data-ed-tray aria-live="polite"></div>
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-ed-img-file>
      </section>
      <aside class="px-ed-rail" id="pxEdRail" aria-label="발행 설정" data-ed-rail-box></aside>
    </div>
    <div class="px-ed-mbar" data-ed-mbar>
      <button type="button" class="px-dv-btn-ghost" data-ed-mview>${ico('eye', 15)}<span>미리 보기</span></button>
      <button type="button" class="px-dv-btn-ghost" data-ed-mrail>${ico('sliders-horizontal', 15)}<span>설정</span></button>
      <button type="button" class="px-dv-btn-primary" data-ed-publish>${ico('send', 15)}<span>${reviewBoard ? '심사 요청' : '공개하기'}</span></button>
    </div>
  </div>`

  const root = host.querySelector('.px-ed-root')
  const rail = root.querySelector('[data-ed-rail-box]')
  const statusEl = root.querySelector('[data-ed-status]')
  const titleEl = root.querySelector('[data-ed-title]')
  const trayEl = root.querySelector('[data-ed-tray]')
  const mainEl = root.querySelector('.px-ed-main')
  const fitTitle = () => { titleEl.style.height = 'auto'; titleEl.style.height = titleEl.scrollHeight + 'px' }

  // ── 레일 (탭별 특화) ──
  const filesHTML = () => S.files.length
    ? `<ul class="px-ed-files">${S.files.map((a, i) => `<li><span class="px-ed-file-ic">${a.kind === 'image' ? ico('image', 15) : ico('file-text', 15)}</span><span class="px-ed-file-name px-dv-ugc">${escHtml(a.originalName || '첨부 파일')}</span><span class="px-ed-file-sz num">${escHtml(formatBytes(a.sizeBytes))}</span><button type="button" class="px-dv-icon-btn" aria-label="${escHtml(a.originalName || '파일')} 첨부 제거" data-ed-rm-file="${i}">${ico('x', 14)}</button></li>`).join('')}</ul>`
    : ''
  const dropHTML = (hint) => `<button type="button" class="px-ed-drop" data-ed-drop>${ico('paperclip', 18)}<span><b>파일을 끌어 놓거나 눌러서 선택</b><small>${hint}</small></span></button><input type="file" multiple hidden data-ed-file><div data-ed-files>${filesHTML()}</div>`
  const shotsHTML = () => `<ol class="px-ed-shots">${S.game.shots.map((a, i) => `<li class="px-ed-shot" draggable="true" data-shot="${i}"><span class="px-ed-grip" aria-hidden="true">${ico('grip-vertical', 14)}</span><img src="${escHtml(a.url)}" alt="" width="80" height="50"><span class="px-ed-shot-n num">${i + 1}번</span><span class="px-ed-shot-acts"><button type="button" class="px-dv-icon-btn" aria-label="스크린샷 ${i + 1} 위로" data-shot-up="${i}"${i === 0 ? ' disabled' : ''}>${ico('arrow-up', 14)}</button><button type="button" class="px-dv-icon-btn" aria-label="스크린샷 ${i + 1} 아래로" data-shot-down="${i}"${i === S.game.shots.length - 1 ? ' disabled' : ''}>${ico('arrow-down', 14)}</button><button type="button" class="px-dv-icon-btn" aria-label="스크린샷 ${i + 1} 삭제" data-shot-rm="${i}">${ico('trash', 14)}</button></span></li>`).join('')}</ol>${S.game.shots.length < 6 ? `<button type="button" class="px-dv-btn-subtle" data-ed-shot-add>${ico('plus', 14)}<span>스크린샷 추가 (${S.game.shots.length}/6)</span></button>` : ''}`
  const thumbHTML = () => {
    const src = S.game.thumbPreview || S.game.thumb?.url || ''
    return `<div class="px-ed-thumb">${src ? `<img src="${escHtml(src)}" alt="썸네일 미리보기" data-ed-thumb-img>` : `<span>${ico('image', 20)}<small>1200×750 권장 · 5MB 이하</small></span>`}</div>
      <div class="px-ed-row"><button type="button" class="px-dv-btn-subtle" data-ed-thumb-pick>${ico('upload', 14)}<span>${src ? '썸네일 바꾸기' : '썸네일 올리기'}</span></button>${src ? `<button type="button" class="px-dv-btn-ghost" data-ed-thumb-rm>제거</button>` : ''}</div>
      ${src ? `<label class="px-ed-range"><span>가로 초점 <em class="num" data-ed-fx>${S.game.focusX}%</em></span><input type="range" min="0" max="100" step="1" value="${S.game.focusX}" data-ed-focus-x></label><label class="px-ed-range"><span>세로 초점 <em class="num" data-ed-fy>${S.game.focusY}%</em></span><input type="range" min="0" max="100" step="1" value="${S.game.focusY}" data-ed-focus-y></label>` : ''}
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-ed-thumb-file>`
  }
  const checksN = () => S.game.checks.filter(Boolean).length

  const pubCard = `<section class="px-ed-card is-pub" aria-label="발행">
    <div class="px-ed-pub-head"><b>${reviewBoard ? '심사 요청 후 공개' : '바로 공개'}</b><span class="px-ed-status num" data-ed-status2>작성 중</span></div>
    ${reviewBoard ? '<p class="px-ed-note">운영진이 교실 안심 조건을 확인한 뒤 공개합니다. 심사 중에도 이 화면에서 수정할 수 있습니다.</p>' : ''}
    ${editing ? '' : '<div class="px-turnstile-slot" data-ed-ts></div>'}
    <div class="px-ed-pub-acts"><button type="button" class="px-dv-btn-ghost" data-ed-save>${ico('archive', 14)}<span>초안 저장</span></button><button type="button" class="px-dv-btn-primary px-ed-pub-rail" data-ed-publish>${ico('send', 14)}<span>${reviewBoard ? '심사 요청' : '공개하기'}</span></button></div>
    <ul class="px-ed-block" data-ed-block hidden></ul>
  </section>`

  const railByTab = {
    notice: () => cardHTML('공지 설정', `${fieldHTML('말머리', selectHTML('cat', NOTICE_CATS, S.cat, '말머리를 고르십시오'))}
      ${groupHTML('상단 고정', `<div class="px-ed-seg" role="radiogroup">${[[0, '고정 안 함'], [1, '상단 고정'], [2, '필독 1건']].map(([v, l]) => `<label><input type="radio" name="pxEdPin" data-radio="pinLevel" value="${v}"${S.pinLevel === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`, '필독은 1건만 유지되며, 상단 고정은 5건까지 가능합니다.')}
      <label class="px-ed-check"><input type="checkbox" data-check="broadcast"${S.broadcast ? ' checked' : ''}><span><b>알림 방송 보내기</b><small>분과 전체 회원에게 알림을 보냅니다 (월 4회)</small></span></label>
      ${S.sourcePostId ? `<div class="px-ed-source" data-ed-source>${ico('link', 14)}<span>원문 참조 · <b class="px-dv-ugc">${escHtml(S.sourceTitle || '원문을 불러오는 중입니다')}</b></span><button type="button" class="px-dv-icon-btn" aria-label="원문 참조 해제" data-ed-source-rm>${ico('x', 14)}</button></div>` : ''}`),
    free: () => cardHTML('글 설정', `${fieldHTML('말머리', selectHTML('cat', FREE_CATS, S.cat))}`) + cardHTML('첨부 파일', dropHTML('이미지 5MB · 문서 10MB · 자료팩 25MB')),
    training: () => cardHTML('연수 정보', `${fieldHTML('자료 유형', selectHTML('cat', TRAINING_CATS, S.cat, '유형을 고르십시오'))}
        ${groupHTML('대상 학교급', chipsHTML('training.levels', SCHOOL_LEVELS, S.training.levels))}
        <div class="px-ed-2col">${fieldHTML('난이도', selectHTML('training.difficulty', DIFFICULTIES, S.training.difficulty, '선택'))}${fieldHTML('소요 시간(분)', `<input type="number" inputmode="numeric" min="1" max="600" value="${escHtml(S.training.durationMin)}" data-bind="training.durationMin" data-num>`)}</div>
        ${fieldHTML('강사', `<input type="text" maxlength="40" value="${escHtml(S.training.host)}" placeholder="예: 찰떡쌤" data-bind="training.host">`)}`)
      + cardHTML('시리즈 연결', `<div class="px-ed-2col is-wide">${fieldHTML('시리즈 키', `<input type="text" maxlength="40" value="${escHtml(S.training.seriesKey)}" placeholder="예: vibe-2027-winter" data-bind="training.seriesKey">`)}${fieldHTML('회차', `<input type="number" inputmode="numeric" min="1" max="99" value="${escHtml(S.training.sortIndex)}" data-bind="training.sortIndex" data-num>`)}</div>`, { open: Boolean(S.training.seriesKey) })
      + cardHTML('안전 외부 링크 (최대 3개)', S.training.links.map((l, i) => `<input type="url" value="${escHtml(l)}" placeholder="https:// 영상·자료 주소" aria-label="외부 링크 ${i + 1}" data-bind="training.links.${i}">`).join('') + '<small class="px-ed-hint">HTTPS 주소만 등록되며 새 탭에서 열립니다.</small>', { open: S.training.links.some(Boolean) })
      + cardHTML('자료팩 첨부', dropHTML('PPTX·DOCX·XLSX·HWPX·ZIP 25MB · PDF 10MB')),
    games: () => cardHTML('목록 카드 미리보기', '<div class="px-ed-cardpv" inert data-ed-cardpv></div>', { cls: ' is-cardpv' })
      + cardHTML('실행 정보', `${fieldHTML(`한 줄 요약 <em class="px-ed-count num" data-count="game.summary30">${S.game.summary30.length}/30</em>`, `<input type="text" maxlength="30" value="${escHtml(S.game.summary30)}" placeholder="예: 분수 크기를 겨루는 2인 카드 대결" data-bind="game.summary30">`)}
        ${fieldHTML('게임 실행 링크', `<input type="url" value="${escHtml(S.game.externalUrl)}" placeholder="https://" data-bind="game.externalUrl">`, '학생 로그인 없이 열리는 HTTPS 주소만 등록합니다.')}
        ${fieldHTML('수업 소요 시간(분)', `<input type="number" inputmode="numeric" min="1" max="180" value="${escHtml(S.game.durationMin)}" data-bind="game.durationMin" data-num>`)}`)
      + cardHTML('썸네일 (16:10)', `<div data-ed-thumb>${thumbHTML()}</div>`)
      + cardHTML('스크린샷 (최대 6장)', `<div data-ed-shots>${shotsHTML()}</div><p class="px-dv-sr" aria-live="polite" data-ed-shot-live></p><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-ed-shot-file>`, { open: S.game.shots.length > 0 })
      + cardHTML('수업 분류', `${groupHTML('학교급', chipsHTML('game.levels', SCHOOL_LEVELS, S.game.levels))}
        ${groupHTML('학년 (떨어진 학년도 고를 수 있습니다)', `<div data-ed-grades>${chipsHTML('game.grades', gradeOpts(S.game.levels), S.game.grades)}</div>`)}
        ${fieldHTML('장르', selectHTML('game.genre', GENRES, S.game.genre, '장르를 고르십시오'))}
        ${groupHTML('교과', chipsHTML('game.subjects', SUBJECTS, S.game.subjects))}
        ${groupHTML('수업 활용', chipsHTML('game.useCases', USE_CASES, S.game.useCases))}
        ${groupHTML('이용 환경', chipsHTML('game.envs', ENVS, S.game.envs))}`)
      + cardHTML('이용 허락', `<div class="px-ed-radios">${LICENSES.map(l => `<label class="px-ed-check"><input type="radio" name="pxEdLic" data-radio="game.license" value="${l.value}"${S.game.license === l.value ? ' checked' : ''}><span>${escHtml(l.label)}</span></label>`).join('')}</div>`, { open: false })
      + `<section class="px-ed-card is-selfcheck" aria-labelledby="pxEdSelf"><div class="px-ed-pub-head"><b id="pxEdSelf">공개 전 자가 점검</b><span class="px-ed-count num" data-ed-checks>${checksN()}/5</span></div>${SELF_CHECK_ITEMS.map((t, i) => `<label class="px-ed-check"><input type="checkbox" data-check="game.checks.${i}"${S.game.checks[i] ? ' checked' : ''}><span>${escHtml(t)}</span></label>`).join('')}</section>`,
  }
  rail.innerHTML = pubCard + railByTab[tab]()
  window.PXPop?.enhanceAll?.(rail)

  // ── 편집기 ──
  const imgInput = root.querySelector('[data-ed-img-file]')
  const editor = new Editor({
    element: root.querySelector('[data-ed-canvas]'),
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: {
          openOnClick: false, autolink: true, defaultProtocol: 'https',
          isAllowedUri: url => SAFE_HREF.test(url),
          HTMLAttributes: { rel: 'noopener noreferrer nofollow ugc', target: '_blank' },
        },
        undoRedo: { depth: 100 },
      }),
      Table.configure({ resizable: false, HTMLAttributes: { class: 'px-ed-table' } }), TableRow, TableHeader, TableCell,
      PxImage, PxHighlight,
      Details.configure({
        persist: true,
        HTMLAttributes: { class: 'px-ed-details' },
        renderToggleButton: ({ element, isOpen }) => {
          element.setAttribute('aria-label', isOpen ? '접기 블록 닫기' : '접기 블록 펼치기')
          element.setAttribute('aria-expanded', String(isOpen))
          element.innerHTML = ico('chevron-right', 16)
        },
      }), DetailsSummary, DetailsContent,
      Placeholder.configure({
        includeChildren: true,
        placeholder: ({ node }) => node.type.name === 'detailsSummary' ? '접기 제목' : node.type.name === 'heading' ? '소제목' : tab === 'games' ? '게임 방법, 수업 흐름, 준비물을 적어 주십시오. 이미지를 끌어 놓으면 바로 올라갑니다.' : '내용을 입력하십시오. 이미지는 끌어 놓거나 붙여 넣으면 바로 올라갑니다.',
      }),
    ],
    content: init.doc || '',
    editorProps: {
      attributes: { class: 'px-ed-pm px-dv-prose', 'aria-label': '본문', 'aria-multiline': 'true', role: 'textbox', spellcheck: 'true' },
      transformPastedHTML: html => html.replace(/<img\b[^>]*>/gi, ''),
      handleDrop(view, event, _slice, moved) {
        const files = [...(event.dataTransfer?.files || [])]
        if (moved || !files.length) return false
        event.preventDefault()
        mainEl.classList.remove('is-drag')
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null
        void uploadFiles(files, pos)
        return true
      },
      handlePaste(_view, event) {
        const files = [...(event.clipboardData?.files || [])]
        if (!files.length) return false
        event.preventDefault()
        void uploadFiles(files, null)
        return true
      },
    },
  })

  // ── 자동 저장 · 복구 ──
  const getPayload = () => ({
    v: 1, sessionId, tab, title: titleEl.value, doc: editor.getJSON(),
    s: { ...S, game: { ...S.game, thumbPreview: undefined } },
    savedAt: Date.now(),
  })
  let conflictAsked = false
  const setStatus = (_kind, text) => {
    statusEl.textContent = text
    const s2 = root.querySelector('[data-ed-status2]')
    if (s2) s2.textContent = text
  }
  const saver = createAutoSaver({
    kind: tab, targetId, userId: user.id, serverKey: `${tab}:${targetId}`,
    getPayload, onStatus: setStatus,
    async onConflict(data) {
      const remote = data?.draft
      if (!remote) return
      if (remote.body?.sessionId === sessionId || conflictAsked) {
        saver.setVersion(remote.version)
        saver.touch()
        return
      }
      conflictAsked = true
      const pick = await choiceDialog({
        title: '서버에 다른 초안이 있습니다',
        desc: `다른 기기나 이전 작업에서 저장한 초안이 있습니다${remote.body?.savedAt ? ` (${relTime(remote.body.savedAt)})` : ''}. 어느 내용을 이어 쓸지 골라 주십시오.`,
        choices: [
          { value: 'mine', label: '지금 화면 내용으로 저장', desc: '서버 초안을 이 내용으로 바꿉니다', primary: true },
          { value: 'remote', label: '서버 초안 불러오기', desc: '지금 내용은 이 기기에만 보관합니다' },
        ],
      })
      saver.setVersion(remote.version)
      if (pick === 'remote' && remote.body) { saver.flushLocal(); applyPayload(remote.body) }
      saver.touch()
    },
  })
  const touch = () => { saver.touch(); schedulePreview() }

  const applyPayload = p => {
    if (!p) return
    const base = emptyState(tab)
    Object.assign(S, base, p.s || {}, { training: { ...base.training, ...(p.s?.training || {}) }, game: { ...base.game, ...(p.s?.game || {}) } })
    titleEl.value = p.title || ''
    fitTitle()
    if (p.doc) editor.commands.setContent(p.doc, { emitUpdate: false })
    rail.innerHTML = pubCard + railByTab[tab]()
    window.PXPop?.enhanceAll?.(rail)
    mountTurnstile()
    schedulePreview()
  }

  const local = readLocalDraft(tab, targetId, user.id)
  if (local && (local.title || local.doc) && (!editing || local.savedAt > (post.updatedAt || 0))) {
    const box = root.querySelector('[data-ed-recover]')
    box.hidden = false
    box.innerHTML = `${ico('rotate-ccw', 16)}<span><b>저장하지 못한 작성 내용이 있습니다</b><small class="num">${escHtml(relTime(local.savedAt))} 이 기기에 보관됨${local.title ? ` · ${escHtml(local.title.slice(0, 30))}` : ''}</small></span><div class="px-ed-recover-acts"><button type="button" class="px-dv-btn-soft" data-ed-restore>복구하기</button><button type="button" class="px-dv-btn-ghost" data-ed-discard>버리기</button></div>`
    box.addEventListener('click', e => {
      if (e.target.closest('[data-ed-restore]')) { applyPayload(local); box.hidden = true; toast('작성 내용을 복구했습니다.'); saver.touch() }
      else if (e.target.closest('[data-ed-discard]')) { removeLocalDraft(tab, targetId, user.id); box.hidden = true }
    }, { signal })
  }

  // ── 미리 보기 · 카드 미리보기 ──
  let pvFrame = 0
  const drawCardPreview = () => {
    const box = rail.querySelector('[data-ed-cardpv]')
    if (!box) return
    const g = S.game
    box.innerHTML = gameCardHTML({
      id: 'preview', title: titleEl.value.trim() || '게임 제목',
      summary30: g.summary30, thumbUrl: g.thumbPreview || g.thumb?.url || '', genre: g.genre,
      grades: g.grades, levels: g.levels, durationMin: g.durationMin, likeCount: 0, launchCount: 0,
      author: { nickname: user.nickname || user.name || '나' },
    })
    const img = box.querySelector('.px-dv-gthumb img')
    if (img) {
      img.loading = 'eager'
      if (g.thumbPreview || g.thumb) img.style.objectPosition = `${g.focusX}% ${g.focusY}%`
    }
  }
  const drawPreview = () => {
    if (!previewOn) return
    root.querySelector('[data-ed-pv-title]').textContent = titleEl.value.trim() || '제목 없음'
    const doc = toPm1(editor.getJSON())
    renderPostContent(root.querySelector('[data-ed-pv]'), { contentFormat: 'pm1', contentJson: doc, attachments: [] })
  }
  function schedulePreview() {
    cancelAnimationFrame(pvFrame)
    pvFrame = requestAnimationFrame(() => { drawCardPreview(); drawPreview() })
  }

  const setView = on => {
    previewOn = on
    root.querySelector('#pxEdEditPane').hidden = on
    root.querySelector('#pxEdPvPane').hidden = !on
    root.querySelector('#pxEdTabEdit').setAttribute('aria-selected', String(!on))
    root.querySelector('#pxEdTabPv').setAttribute('aria-selected', String(on))
    const mv = root.querySelector('[data-ed-mview]')
    if (mv) mv.innerHTML = `${on ? ico('pen-line', 15) : ico('eye', 15)}<span>${on ? '편집' : '미리 보기'}</span>`
    if (on) drawPreview()
    else editor.commands.focus()
  }

  // ── 도구 막대 ──
  const toolbar = root.querySelector('[data-ed-toolbar]')
  const linkbar = root.querySelector('[data-ed-linkbar]')
  const syncTools = () => {
    const act = {
      bold: editor.isActive('bold'), italic: editor.isActive('italic'), underline: editor.isActive('underline'),
      strike: editor.isActive('strike'), code: editor.isActive('code'), h2: editor.isActive('heading', { level: 2 }),
      h3: editor.isActive('heading', { level: 3 }), ul: editor.isActive('bulletList'), ol: editor.isActive('orderedList'),
      quote: editor.isActive('blockquote'), codeblock: editor.isActive('codeBlock'), details: editor.isActive('details'),
      link: editor.isActive('link'), hl: editor.isActive('highlight'), table: editor.isActive('table'),
    }
    for (const b of toolbar.querySelectorAll('[data-cmd]')) {
      const c = b.dataset.cmd
      if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(Boolean(act[c])))
      b.classList.toggle('is-on', Boolean(act[c]))
      if (c === 'undo') b.disabled = !editor.can().undo()
      if (c === 'redo') b.disabled = !editor.can().redo()
    }
  }
  const openLinkbar = () => {
    linkbar.hidden = false
    const inp = linkbar.querySelector('[data-ed-link-in]')
    inp.value = editor.getAttributes('link').href || ''
    inp.focus()
  }
  const runCmd = (cmd, btn) => {
    const ch = () => editor.chain().focus()
    switch (cmd) {
      case 'paragraph': ch().setParagraph().run(); break
      case 'h2': ch().toggleHeading({ level: 2 }).run(); break
      case 'h3': ch().toggleHeading({ level: 3 }).run(); break
      case 'bold': ch().toggleBold().run(); break
      case 'italic': ch().toggleItalic().run(); break
      case 'underline': ch().toggleUnderline().run(); break
      case 'strike': ch().toggleStrike().run(); break
      case 'code': ch().toggleCode().run(); break
      case 'ul': ch().toggleBulletList().run(); break
      case 'ol': ch().toggleOrderedList().run(); break
      case 'quote': ch().toggleBlockquote().run(); break
      case 'codeblock': ch().toggleCodeBlock().run(); break
      case 'details': (editor.isActive('details') ? ch().unsetDetails() : ch().setDetails()).run(); break
      case 'hr': ch().setHorizontalRule().run(); break
      case 'undo': ch().undo().run(); break
      case 'redo': ch().redo().run(); break
      case 'link': openLinkbar(); break
      case 'image': imgInput.click(); break
      case 'hl':
        if (!window.PXPop?.open) { ch().toggleHighlight({ tone: 'accent' }).run(); break }
        window.PXPop.open({
          trigger: btn, kind: 'select', owner: 'ed-hl', title: '형광펜 색',
          items: [...TONES.map(t => ({ ...t, selected: editor.isActive('highlight', { tone: t.value }) })), { sep: true }, { value: '', label: '형광펜 지우기', icon: 'eraser' }],
          onSelect(it) { (it.value ? ch().setHighlight({ tone: it.value }) : ch().unsetHighlight()).run() },
        })
        break
      case 'table':
        if (!editor.isActive('table')) { ch().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break }
        window.PXPop?.open?.({
          trigger: btn, kind: 'action', owner: 'ed-table', title: '표 편집',
          items: [
            { icon: 'arrow-down', label: '아래에 행 추가', value: 'addRowAfter' },
            { icon: 'arrow-right', label: '오른쪽에 열 추가', value: 'addColumnAfter' },
            { icon: 'letter-h', label: '머리 행 켜기·끄기', value: 'toggleHeaderRow' },
            { sep: true },
            { icon: 'minus', label: '현재 행 삭제', value: 'deleteRow' },
            { icon: 'minus', label: '현재 열 삭제', value: 'deleteColumn' },
            { icon: 'trash', label: '표 전체 삭제', danger: true, value: 'deleteTable' },
          ],
          onSelect(it) { ch()[it.value]().run() },
        })
        break
    }
  }

  // ── 업로드 (드래그앤드롭·붙여넣기·선택 → R2 3단계) ──
  const trayRow = name => {
    const row = document.createElement('div')
    row.className = 'px-ed-tray-row'
    row.innerHTML = `${ico('upload', 14)}<span class="px-dv-ugc">${escHtml(name)}</span><small>준비 중입니다...</small>`
    trayEl.append(row)
    return {
      stage: msg => { row.querySelector('small').textContent = msg },
      done: () => row.remove(),
      fail: msg => { row.classList.add('is-error'); row.querySelector('small').textContent = msg; setTimeout(() => row.remove(), 6000) },
    }
  }
  const upload = async (file, purpose, opts = {}) => {
    const t = trayRow(file.name)
    pendingUploads++
    try {
      const att = await uploadAttachment(file, { boardId, purpose, onStage: (_s, msg) => t.stage(msg), ...opts })
      t.done()
      return att
    } catch (err) {
      t.fail(err.message || '업로드하지 못했습니다.')
      return null
    } finally { pendingUploads-- }
  }
  async function uploadFiles(files, pos) {
    for (const file of files) {
      if (IMG_RE.test(file.type)) {
        const att = await upload(file, 'attachment')
        if (!att || signal?.aborted) continue
        const node = { type: 'pxImage', attrs: { src: att.url, attId: att.id, alt: (file.name || '').replace(/\.[^.]+$/, '').slice(0, 80) } }
        if (pos != null) editor.chain().focus().insertContentAt(Math.min(pos, editor.state.doc.content.size), node).run()
        else editor.chain().focus().insertContent(node).run()
      } else {
        if (tab === 'notice' || tab === 'games') { toast('이 게시판은 본문 이미지만 올릴 수 있습니다.'); continue }
        const att = await upload(file, 'attachment')
        if (!att) continue
        S.files.push(att)
        const box = rail.querySelector('[data-ed-files]')
        if (box) box.innerHTML = filesHTML()
      }
      touch()
    }
  }
  const uploadThumb = async () => {
    if (!thumbRaw) return
    const att = await upload(thumbRaw, 'thumb', { focusX: S.game.focusX / 100, focusY: S.game.focusY / 100 })
    if (att) { S.game.thumb = att; touch() }
  }
  const redrawThumb = () => { const b = rail.querySelector('[data-ed-thumb]'); if (b) b.innerHTML = thumbHTML(); schedulePreview() }
  const redrawShots = msg => {
    const b = rail.querySelector('[data-ed-shots]')
    if (b) b.innerHTML = shotsHTML()
    if (msg) rail.querySelector('[data-ed-shot-live]').textContent = msg
    touch()
  }
  const moveShot = (from, to, focusSel) => {
    const list = S.game.shots
    if (to < 0 || to >= list.length || from === to) return
    const [it] = list.splice(from, 1)
    list.splice(to, 0, it)
    redrawShots(`스크린샷 ${from + 1}을 ${to + 1}번째로 옮겼습니다.`)
    if (focusSel) rail.querySelector(focusSel.replace('%', to))?.focus()
  }

  // ── 검증 · 제출 ──
  const validate = () => {
    const errs = []
    const title = titleEl.value.trim()
    if (title.length < 2) errs.push(['제목을 2자 이상 입력해 주십시오.', '[data-ed-title]'])
    const text = editor.getText().trim()
    if (tab !== 'games' && !text) errs.push(['본문을 입력해 주십시오.', '.px-ed-pm'])
    if ((tab === 'notice' || tab === 'training') && !S.cat) errs.push([tab === 'notice' ? '말머리를 골라 주십시오.' : '자료 유형을 골라 주십시오.', '[data-bind="cat"]'])
    if (tab === 'training') {
      S.training.links.forEach((l, i) => { if (l && !safeExternalLinkMeta(l)) errs.push([`외부 링크 ${i + 1}은 https:// 주소여야 합니다.`, `[data-bind="training.links.${i}"]`]) })
    }
    if (tab === 'games') {
      const g = S.game
      if (!g.summary30.trim()) errs.push(['한 줄 요약을 입력해 주십시오.', '[data-bind="game.summary30"]'])
      if (!safeExternalLinkMeta(g.externalUrl)) errs.push(['게임 실행 링크는 https:// 주소여야 합니다.', '[data-bind="game.externalUrl"]'])
      if (!g.levels.length) errs.push(['학교급을 하나 이상 골라 주십시오.', '[data-multi="game.levels"]'])
      if (!g.genre) errs.push(['장르를 골라 주십시오.', '[data-bind="game.genre"]'])
      if (!g.license) errs.push(['이용 허락 방식을 골라 주십시오.', '[data-radio="game.license"]'])
      if (checksN() < SELF_CHECK_ITEMS.length) errs.push([`공개 전 자가 점검 5항목을 모두 확인해 주십시오 (${checksN()}/5).`, '[data-check^="game.checks"]:not(:checked)'])
    }
    if (pendingUploads > 0) errs.push(['파일 업로드가 끝난 뒤 다시 눌러 주십시오.', ''])
    return errs
  }

  const buildBody = status => {
    const doc = toPm1(editor.getJSON()) || { type: 'doc', content: [] }
    const text = editor.getText({ blockSeparator: '\n\n' }).trim()
    const title = titleEl.value.trim()
    const g = S.game
    const ids = new Set([...collectAttIds(doc), ...S.files.map(a => a.id)])
    if (tab === 'games') { if (g.thumb?.id) ids.add(g.thumb.id); for (const a of g.shots) ids.add(a.id) }
    const body = { boardId, title, content: text || g.summary30 || title, contentFormat: 'pm1', contentJson: doc, status, attachmentIds: [...ids].filter(Boolean), requestId: uid() }
    const num = v => (v === '' || v == null ? null : Number(v))
    if (tab === 'notice') {
      body.category = S.cat
      body.pinLevel = S.pinLevel
      if (S.broadcast && status === 'published') body.broadcast = true
      if (S.sourcePostId) { body.sourcePostId = S.sourcePostId; body.attachmentIds = [] }
    } else if (tab === 'free') body.category = S.cat || 'talk'
    else if (tab === 'training') {
      const t = S.training
      body.category = S.cat
      body.training = { targetLevels: t.levels, difficulty: t.difficulty, host: t.host.trim(), durationMin: num(t.durationMin), seriesKey: t.seriesKey.trim(), sortIndex: num(t.sortIndex), links: t.links.map(l => l.trim()).filter(l => safeExternalLinkMeta(l)).slice(0, 3) }
    } else if (tab === 'games') {
      body.category = ''
      body.game = {
        summary30: g.summary30.trim(), externalUrl: g.externalUrl.trim(), durationMin: num(g.durationMin),
        levels: g.levels, grades: g.grades, genre: g.genre, subjects: g.subjects, useCases: g.useCases, envs: g.envs,
        license: g.license, thumbAttId: g.thumb?.id || null, thumbFocus: { x: g.focusX / 100, y: g.focusY / 100 },
        screenshotIds: g.shots.map(a => a.id), selfCheck: g.checks.slice(),
      }
    }
    return body
  }

  let submitting = false
  const submit = async (status, trigger) => {
    if (submitting) return
    let retry = false
    const blockEl = rail.querySelector('[data-ed-block]')
    if (status === 'published') {
      const errs = validate()
      blockEl.hidden = !errs.length
      blockEl.innerHTML = errs.map(([m]) => `<li>${escHtml(m)}</li>`).join('')
      if (errs.length) {
        toast(errs[0][0])
        const sel = errs[0][1]
        if (sel === '.px-ed-pm') editor.commands.focus()
        else if (sel) {
          const el = root.querySelector(sel)
          el?.closest('details')?.setAttribute('open', '')
          el?.focus()
        }
        return
      }
    } else if (titleEl.value.trim().length < 2) { toast('초안도 제목을 2자 이상 입력해 주십시오.'); titleEl.focus(); return }
    submitting = true
    for (const b of root.querySelectorAll('[data-ed-publish], [data-ed-save]')) b.disabled = true
    setStatus('saving', status === 'published' ? '제출하는 중입니다...' : '초안을 저장하는 중입니다...')
    try {
      const body = buildBody(status)
      let res
      if (editing || post?.id) res = await api(`/api/posts/${enc(post.id)}`, { method: 'PATCH', body: { ...body, expectedVersion: version } })
      else res = await api('/api/posts', { method: 'POST', body: { ...body, turnstileToken: ts?.getToken?.() || '' } })
      const saved = res?.post
      if (saved) { post = saved; version = saved.version || version + 1 }
      if (status === 'published') {
        saver.markClean()
        await saver.clearAll()
        toast(saved?.reviewStatus === 'pending' ? '심사를 요청했습니다. 공개되면 알림으로 안내해 드립니다.' : '글을 공개했습니다.')
        location.hash = `division/post/${enc(saved?.id || post.id)}`
      } else {
        await saver.flushServer()
        setStatus('saved', '초안으로 저장됨')
        toast('초안으로 저장했습니다. 내 자료함에서 이어 쓸 수 있습니다.')
      }
    } catch (err) {
      ts?.reset?.()
      if (err?.status === 409) {
        saver.flushLocal()
        const pick = await choiceDialog({
          title: '다른 곳에서 먼저 수정되었습니다',
          desc: '이 글이 다른 기기나 탭에서 먼저 저장되었습니다. 지금 작성한 내용은 이 기기에 안전하게 보관했습니다.',
          trigger,
          choices: [
            { value: 'retry', label: '내 내용으로 다시 제출', desc: '최신 버전 위에 지금 내용을 덮어씁니다', primary: true },
            { value: 'reload', label: '최신 글 다시 불러오기', desc: '보관한 내용은 복구 배너로 되살릴 수 있습니다' },
          ],
        })
        if (pick === 'retry' && post?.id) {
          try { version = (await api(`/api/posts/${enc(post.id)}`, { signal })).post.version; retry = true } catch {}
        } else if (pick === 'reload') {
          saver.markClean()
          location.reload()
          return
        }
      } else {
        toast(err.message)
      }
      if (!retry) setStatus('local', '제출하지 못했습니다 · 이 기기에 보관됨')
    } finally {
      submitting = false
      for (const b of root.querySelectorAll('[data-ed-publish], [data-ed-save]')) b.disabled = false
    }
    if (retry && !signal?.aborted) await submit(status, trigger)
  }

  // ── 이벤트 ──
  editor.on('update', () => { touch(); syncTools() })
  editor.on('selectionUpdate', syncTools)
  titleEl.addEventListener('input', () => { fitTitle(); touch() }, { signal })
  titleEl.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); editor.commands.focus('start') } }, { signal })

  toolbar.addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]')
    if (b) runCmd(b.dataset.cmd, b)
  }, { signal })
  toolbar.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    const btns = [...toolbar.querySelectorAll('[data-cmd]:not(:disabled)')]
    const i = btns.indexOf(document.activeElement)
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length
    for (const b of btns) b.tabIndex = -1
    btns[n].tabIndex = 0
    btns[n].focus()
    e.preventDefault()
  }, { signal })

  linkbar.addEventListener('submit', e => {
    e.preventDefault()
    const href = linkbar.querySelector('[data-ed-link-in]').value.trim()
    if (!SAFE_HREF.test(href)) { toast('https:// 또는 mailto: 로 시작하는 주소만 연결할 수 있습니다.'); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    linkbar.hidden = true
  }, { signal })
  linkbar.addEventListener('click', e => {
    if (e.target.closest('[data-ed-link-rm]')) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); linkbar.hidden = true }
    else if (e.target.closest('[data-ed-link-x]')) { linkbar.hidden = true; editor.commands.focus() }
  }, { signal })
  linkbar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); linkbar.hidden = true; editor.commands.focus() } }, { signal })

  imgInput.addEventListener('change', () => { const files = [...imgInput.files]; imgInput.value = ''; void uploadFiles(files, null) }, { signal })

  let dragDepth = 0
  mainEl.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; mainEl.classList.add('is-drag') } }, { signal })
  mainEl.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) mainEl.classList.remove('is-drag') }, { signal })
  mainEl.addEventListener('drop', () => { dragDepth = 0; mainEl.classList.remove('is-drag') }, { signal })

  const onBind = el => {
    let v = el.value
    if (el.hasAttribute('data-num')) v = v === '' ? '' : Number(v)
    setAt(S, el.dataset.bind, v)
    const cnt = rail.querySelector(`[data-count="${el.dataset.bind}"]`)
    if (cnt) cnt.textContent = `${String(v).length}/${el.maxLength}`
  }
  rail.addEventListener('input', e => {
    const el = e.target
    if (el.dataset.bind) { onBind(el); touch() }
    else if (el.matches('[data-ed-focus-x], [data-ed-focus-y]')) {
      const isX = el.matches('[data-ed-focus-x]')
      S.game[isX ? 'focusX' : 'focusY'] = Number(el.value)
      rail.querySelector(isX ? '[data-ed-fx]' : '[data-ed-fy]').textContent = `${el.value}%`
      const img = rail.querySelector('[data-ed-thumb-img]')
      if (img) img.style.objectPosition = `${S.game.focusX}% ${S.game.focusY}%`
      schedulePreview()
    }
  }, { signal })
  rail.addEventListener('change', async e => {
    const el = e.target
    if (el.dataset.bind && el.tagName === 'SELECT') { onBind(el); touch() }
    else if (el.dataset.multi) {
      const path = el.dataset.multi
      const cur = new Set(getAt(S, path) || [])
      if (el.checked) cur.add(el.value)
      else cur.delete(el.value)
      setAt(S, path, [...cur])
      if (path === 'game.levels') {
        const allowed = gradeOpts(S.game.levels).map(g => g.value)
        S.game.grades = S.game.grades.filter(g => allowed.includes(g))
        rail.querySelector('[data-ed-grades]').innerHTML = chipsHTML('game.grades', gradeOpts(S.game.levels), S.game.grades)
      }
      touch()
    } else if (el.dataset.check) {
      setAt(S, el.dataset.check, el.checked)
      const n = rail.querySelector('[data-ed-checks]')
      if (n) n.textContent = `${checksN()}/5`
      touch()
    } else if (el.dataset.radio) {
      setAt(S, el.dataset.radio, el.dataset.radio === 'pinLevel' ? Number(el.value) : el.value)
      touch()
    } else if (el.matches('[data-ed-file]')) {
      const files = [...el.files]; el.value = ''
      await uploadFiles(files, null)
    } else if (el.matches('[data-ed-thumb-file]')) {
      const f = el.files[0]; el.value = ''
      if (!f) return
      if (!IMG_RE.test(f.type)) { toast('PNG·JPG·WebP 이미지만 썸네일로 쓸 수 있습니다.'); return }
      thumbRaw = f
      if (S.game.thumbPreview) URL.revokeObjectURL(S.game.thumbPreview)
      S.game.thumbPreview = URL.createObjectURL(f)
      blobs.add(S.game.thumbPreview)
      redrawThumb()
      await uploadThumb()
    } else if (el.matches('[data-ed-focus-x], [data-ed-focus-y]')) {
      if (thumbRaw) await uploadThumb()
      else touch()
    } else if (el.matches('[data-ed-shot-file]')) {
      const files = [...el.files].slice(0, 6 - S.game.shots.length); el.value = ''
      for (const f of files) {
        if (!IMG_RE.test(f.type)) continue
        const att = await upload(f, 'attachment')
        if (att && S.game.shots.length < 6) { S.game.shots.push(att); redrawShots(`스크린샷 ${S.game.shots.length}장을 추가했습니다.`) }
      }
    }
  }, { signal })
  rail.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.matches('[data-ed-publish]')) submit('published', b)
    else if (b.matches('[data-ed-save]')) submit('draft', b)
    else if (b.matches('[data-ed-drop]')) rail.querySelector('[data-ed-file]')?.click()
    else if (b.dataset.edRmFile != null) { S.files.splice(Number(b.dataset.edRmFile), 1); rail.querySelector('[data-ed-files]').innerHTML = filesHTML(); touch() }
    else if (b.matches('[data-ed-thumb-pick]')) rail.querySelector('[data-ed-thumb-file]').click()
    else if (b.matches('[data-ed-thumb-rm]')) { S.game.thumb = null; S.game.thumbPreview = ''; thumbRaw = null; redrawThumb(); touch() }
    else if (b.matches('[data-ed-shot-add]')) rail.querySelector('[data-ed-shot-file]').click()
    else if (b.dataset.shotUp != null) moveShot(Number(b.dataset.shotUp), Number(b.dataset.shotUp) - 1, '[data-shot-up="%"]')
    else if (b.dataset.shotDown != null) moveShot(Number(b.dataset.shotDown), Number(b.dataset.shotDown) + 1, '[data-shot-down="%"]')
    else if (b.dataset.shotRm != null) { S.game.shots.splice(Number(b.dataset.shotRm), 1); redrawShots('스크린샷을 삭제했습니다.') }
    else if (b.matches('[data-ed-source-rm]')) { S.sourcePostId = ''; b.closest('[data-ed-source]')?.remove(); touch() }
  }, { signal })

  let dragShot = -1
  rail.addEventListener('dragstart', e => {
    const li = e.target.closest('[data-shot]')
    if (!li) return
    dragShot = Number(li.dataset.shot)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(dragShot))
    li.classList.add('is-dragging')
  }, { signal })
  rail.addEventListener('dragover', e => {
    if (e.target.closest('[data-shot]') && dragShot >= 0) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }
    else if (e.target.closest('[data-ed-drop]') && e.dataTransfer?.types?.includes('Files')) e.preventDefault()
  }, { signal })
  rail.addEventListener('drop', e => {
    const li = e.target.closest('[data-shot]')
    if (li && dragShot >= 0) { e.preventDefault(); moveShot(dragShot, Number(li.dataset.shot)); dragShot = -1; return }
    if (e.target.closest('[data-ed-drop]') && e.dataTransfer?.files?.length) { e.preventDefault(); void uploadFiles([...e.dataTransfer.files], null) }
  }, { signal })
  rail.addEventListener('dragend', () => { dragShot = -1; rail.querySelector('.is-dragging')?.classList.remove('is-dragging') }, { signal })

  root.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b || rail.contains(b)) return
    if (b.dataset.edView) setView(b.dataset.edView === 'preview')
    else if (b.matches('[data-ed-mview]')) setView(!previewOn)
    else if (b.matches('[data-ed-publish]')) submit('published', b)
    else if (b.matches('[data-ed-focus]')) {
      const on = !root.classList.contains('is-focus')
      root.classList.toggle('is-focus', on)
      b.setAttribute('aria-pressed', String(on))
      b.innerHTML = on ? ico('minimize-2', 16) : ico('maximize-2', 16)
      if (!on) editor.commands.focus()
    } else if (b.matches('[data-ed-rail]')) {
      const off = !root.classList.contains('is-rail-off')
      root.classList.toggle('is-rail-off', off)
      b.setAttribute('aria-expanded', String(!off))
      b.innerHTML = off ? ico('panel-right-open', 16) : ico('panel-right-close', 16)
      try { localStorage.setItem('px-ed-rail', off ? 'off' : 'on') } catch {}
    } else if (b.matches('[data-ed-mrail]')) {
      root.classList.remove('is-focus')
      rail.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      rail.querySelector('summary, input, select, button')?.focus({ preventScroll: true })
    }
  }, { signal })

  const onKey = e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saver.flushServer() }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && root.contains(document.activeElement) && document.activeElement.closest('.px-ed-pm')) { e.preventDefault(); e.stopPropagation(); openLinkbar() }
  }
  document.addEventListener('keydown', onKey, { signal, capture: true })

  // ── 모바일 키보드 리프트 (visualViewport) ──
  const vv = window.visualViewport
  const onVV = () => {
    const lift = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    root.style.setProperty('--px-ed-lift', lift + 'px')
    root.classList.toggle('is-kb', lift > 80)
  }
  if (vv) {
    vv.addEventListener('resize', onVV, { signal })
    vv.addEventListener('scroll', onVV, { signal })
    onVV()
  }

  // ── 공지 원문 참조 · Turnstile ──
  if (S.sourcePostId && !editing) {
    api(`/api/posts/${enc(S.sourcePostId)}`, { signal }).then(res => {
      const src = res.post
      S.sourceTitle = src.title
      const lab = rail.querySelector('[data-ed-source] b')
      if (lab) lab.textContent = src.title
      if (!titleEl.value.trim()) { titleEl.value = `[운영진 선정] ${src.title}`.slice(0, 80); fitTitle() }
      if (editor.isEmpty) {
        const excerpt = String(src.content || '').replace(/\s+/g, ' ').trim().slice(0, 240)
        editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '선생님들께 소개하고 싶은 분과 글입니다.' }] }, ...(excerpt ? [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: excerpt }] }] }] : [])] })
      }
      touch()
    }).catch(err => { if (err?.name !== 'AbortError') toast('원문을 불러오지 못했습니다. 참조 없이 작성하실 수 있습니다.') })
  }
  function mountTurnstile() {
    ts?.destroy?.()
    ts = null
    const slot = rail.querySelector('[data-ed-ts]')
    if (slot && window.PXAccount?.mountTurnstile) {
      try {
        const maybe = window.PXAccount.mountTurnstile(slot, 'post_create')
        if (maybe && typeof maybe.then === 'function') maybe.then(h => { if (signal?.aborted) h?.destroy?.(); else ts = h }).catch(() => {})
        else ts = maybe
      } catch {}
    }
  }
  mountTurnstile()

  signal?.addEventListener('abort', () => {
    saver.flushLocal()
    saver.destroy()
    cancelAnimationFrame(pvFrame)
    ts?.destroy?.()
    editor.destroy()
    for (const u of blobs) URL.revokeObjectURL(u)
    window.PXPop?.close?.('ed-hl')
    window.PXPop?.close?.('ed-table')
  }, { once: true })

  fitTitle()
  syncTools()
  schedulePreview()
  if (!S.title) titleEl.focus({ preventScroll: true })
  else editor.commands.focus('end')
}

window.PX_DIVISION_EDITOR = { mount }
