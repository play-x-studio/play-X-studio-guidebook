// Play-X Studio 게임 분과 공통 API 래퍼 · 사전(SSOT) · 필터/오류 유틸
export const TABS = [
  { id: 'notice', boardId: 'notice', icon: 'megaphone', label: '공지사항', short: '공지', desc: '운영진이 안내하는 공식 소식과 업데이트, 연수 일정입니다.' },
  { id: 'free', boardId: 'free', icon: 'messages-square', label: '자유 게시판', short: '자유', desc: '승인된 선생님들이 제작 질문과 수업 나눔을 편하게 주고받습니다.' },
  { id: 'ideas', boardId: 'ideas', icon: 'lightbulb', label: '아이디어 공유', short: '아이디어', desc: '수업 중 떠오른 게임 아이디어를 쓰레드처럼 남기고 함께 발전시킵니다.' },
  { id: 'training', boardId: 'training', icon: 'presentation', label: '연수 자료', short: '연수', desc: '강의안, 실습 자료팩, 시리즈 연수 커리큘럼을 공유하고 내려받습니다.' },
  { id: 'games', boardId: 'showcase', icon: 'joystick', label: '게임 콘텐츠 배포', short: '게임', desc: '학교급과 학년, 교과에 맞는 수업 게임을 바로 실행하고 아카이빙합니다.' },
]

export const TAB_BY_ID = Object.fromEntries(TABS.map(t => [t.id, t]))
export const TAB_BY_BOARD = Object.fromEntries(TABS.map(t => [t.boardId, t]))

export const NOTICE_CATS = [
  { value: 'update', label: '업데이트', icon: 'sparkles' },
  { value: 'ops', label: '운영 안내', icon: 'info' },
  { value: 'event', label: '행사·연수', icon: 'calendar' },
  { value: 'check', label: '점검', icon: 'clock-3' },
]

export const FREE_CATS = [
  { value: 'question', label: '질문', icon: 'circle-question-mark' },
  { value: 'tips', label: '수업 팁', icon: 'sparkles' },
  { value: 'share', label: '나눔', icon: 'share-2' },
  { value: 'talk', label: '이야기', icon: 'message-square' },
]

export const TRAINING_CATS = [
  { value: 'slides', label: '강의안·슬라이드', icon: 'file-text' },
  { value: 'pack', label: '실습 자료팩', icon: 'layers' },
  { value: 'curriculum', label: '연수 안내·커리큘럼', icon: 'calendar' },
  { value: 'review', label: '연수 후기', icon: 'message-square' },
  { value: 'links', label: '영상·링크 모음', icon: 'video' },
]

export const DIFFICULTIES = [
  { value: 'basic', label: '입문' },
  { value: 'mid', label: '중급' },
  { value: 'advanced', label: '심화' },
]

export const SCHOOL_LEVELS = [
  { value: 'e', label: '초등', primary: true },
  { value: 'm', label: '중등', primary: true },
  { value: 'h', label: '고등', primary: true },
  { value: 'k', label: '유아', primary: false },
  { value: 's', label: '특수', primary: false },
  { value: 'c', label: '공통', primary: false },
]

export const GRADES_BY_LEVEL = {
  e: [
    { value: 'e1', label: '1학년' }, { value: 'e2', label: '2학년' }, { value: 'e3', label: '3학년' },
    { value: 'e4', label: '4학년' }, { value: 'e5', label: '5학년' }, { value: 'e6', label: '6학년' },
    { value: 'e*', label: '초등 전학년', span: true },
  ],
  m: [
    { value: 'm1', label: '중1' }, { value: 'm2', label: '중2' }, { value: 'm3', label: '중3' },
    { value: 'm*', label: '중등 전학년', span: true },
  ],
  h: [
    { value: 'h1', label: '고1' }, { value: 'h2', label: '고2' }, { value: 'h3', label: '고3' },
    { value: 'h*', label: '고등 전학년', span: true },
  ],
  k: [
    { value: 'k3', label: '만 3세' }, { value: 'k4', label: '만 4세' }, { value: 'k5', label: '만 5세' },
  ],
}

export const GENRES = [
  { value: 'quiz', label: '퀴즈', icon: 'circle-question-mark' },
  { value: 'puzzle', label: '퍼즐·논리', icon: 'shapes' },
  { value: 'board', label: '보드·카드', icon: 'layers' },
  { value: 'action', label: '액션·반응', icon: 'zap' },
  { value: 'sim', label: '시뮬레이션', icon: 'sliders-horizontal' },
  { value: 'story', label: '스토리·역할', icon: 'book-open' },
  { value: 'escape', label: '방탈출·탐험', icon: 'compass' },
  { value: 'create', label: '창작·학급운영', icon: 'sparkles' },
]

export const SUBJECTS = [
  { value: 'kor', label: '국어' }, { value: 'math', label: '수학' }, { value: 'soc', label: '사회' },
  { value: 'sci', label: '과학' }, { value: 'eng', label: '영어' }, { value: 'mor', label: '도덕' },
  { value: 'prac', label: '실과' }, { value: 'info', label: '정보' }, { value: 'mus', label: '음악' },
  { value: 'art', label: '미술' }, { value: 'pe', label: '체육' }, { value: 'cross', label: '통합교과' },
  { value: 'cre', label: '창체' },
]

export const USE_CASES = [
  { value: 'hook', label: '도입·동기 유발', desc: '수업 시작 3분 집중' },
  { value: 'drill', label: '개념 연습', desc: '핵심 원리 반복 훈련' },
  { value: 'eval', label: '복습·평가', desc: '형성평가·단원 정리' },
  { value: 'group', label: '모둠 활동', desc: '협동·토의·릴레이' },
  { value: 'board', label: '학급 전체(전자칠판)', desc: '교실 화면 함께 진행' },
  { value: 'reward', label: '자투리·보상', desc: '아침·쉬는 시간 활동' },
]

export const ENVS = [
  { value: 'scr', label: '교실 화면용' },
  { value: 'stu', label: '학생 기기용' },
  { value: 'tch', label: '선생님 업무용' },
]

export const LICENSES = [
  { value: 'cc-by-nc-4.0', label: 'CC BY-NC 4.0 (출처 표기·비영리 자유 이용)' },
  { value: 'cc-by-4.0', label: 'CC BY 4.0 (출처 표기 자유 이용)' },
  { value: 'cc-by-nc-sa-4.0', label: 'CC BY-NC-SA 4.0 (비영리·동일조건 변경 허락)' },
  { value: 'view-only', label: '실행·열람 전용 (무단 복제·재배포 금지)' },
]

export const SELF_CHECK_ITEMS = [
  '직접 제작했거나 게시 권리가 있는 이미지·음원·자료만 사용했습니다.',
  '학생의 실명·얼굴·목소리·학교명 등 개인정보가 포함되어 있지 않습니다.',
  '외부 링크는 학생 로그인 없이 열리며 불필요한 개인정보를 수집하지 않습니다.',
  '광고·유료 결제·외부 계정 가입 유도 요소가 없습니다.',
  '배포 전 직접 끝까지 실행해 정상 동작을 확인했습니다.',
]

export const REJECT_REASONS = [
  { value: 'broken_link', label: '링크 실행 불가' },
  { value: 'privacy', label: '학생 개인정보 수집 우려' },
  { value: 'ads_payment', label: '광고·외부 결제 유도 포함' },
  { value: 'copyright', label: '저작권·출처 표기 누락' },
  { value: 'insufficient_info', label: '수업 활용 정보 부족' },
  { value: 'other', label: '기타 (메모 필수)' },
]

export const REPORT_REASONS = [
  { value: 'spam', label: '광고·홍보·도배' },
  { value: 'abuse', label: '비방·부적절한 표현' },
  { value: 'privacy', label: '개인정보 노출 우려' },
  { value: 'copyright', label: '저작권 침해·무단 도용' },
  { value: 'other', label: '기타 운영 기준 위반' },
]

export function dictLabel(list, val, fallback = '') {
  return list.find(x => x.value === val)?.label || fallback
}

export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

export function ico(name, size = 16) {
  return typeof window.icon === 'function' ? window.icon(name, size) : ''
}

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

export function relTime(ts) {
  if (!ts) return ''
  const d = typeof ts === 'number' ? ts : Date.parse(ts)
  if (!Number.isFinite(d)) return ''
  const diff = Math.max(0, Date.now() - d)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  const day = Math.floor(hr / 24)
  if (day < 7) return `${day}일 전`
  const dt = new Date(d)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return y === new Date().getFullYear() ? `${m}.${dd}` : `${y}.${m}.${dd}`
}

export function formatBytes(n) {
  const v = Number(n) || 0
  if (v < 1024) return `${v}B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)}KB`
  return `${(v / (1024 * 1024)).toFixed(1)}MB`
}

export function formatGradeSummary(grades = [], levels = []) {
  const gList = Array.isArray(grades) ? grades : []
  if (gList.length) {
    const nums = gList.filter(g => /^[emh][1-6]$/.test(g)).sort()
    if (nums.length && nums.every(g => g[0] === nums[0][0])) {
      const pfx = { e: '초', m: '중', h: '고' }[nums[0][0]]
      const ns = nums.map(g => Number(g.slice(1)))
      const cont = ns.every((v, i) => i === 0 || v === ns[i - 1] + 1)
      if (cont && ns.length > 1) return `${pfx}${ns[0]}–${ns.at(-1)}`
      if (ns.length === 1) return `${pfx}${ns[0]}`
      return `${pfx}${ns.slice(0, 2).join('·')}${ns.length > 2 ? `+${ns.length - 2}` : ''}`
    }
    const labels = gList.map(g => {
      for (const arr of Object.values(GRADES_BY_LEVEL)) {
        const hit = arr.find(x => x.value === g)
        if (hit) return hit.label
      }
      return g
    })
    return labels.slice(0, 2).join('·') + (labels.length > 2 ? `+${labels.length - 2}` : '')
  }
  const lList = Array.isArray(levels) ? levels : []
  if (!lList.length) return ''
  return lList.map(v => dictLabel(SCHOOL_LEVELS, v, v)).slice(0, 2).join('·')
}

export function safeExternalLinkMeta(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:') return null
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    const known = [
      [/youtube\.com|youtu\.be/, 'youtube', 'YouTube'],
      [/github\.com|github\.io/, 'github', 'GitHub'],
      [/notion\.so|notion\.site/, 'notion', 'Notion'],
      [/canva\.com/, 'canva', 'Canva'],
      [/docs\.google\.com|drive\.google\.com|sites\.google\.com/, 'google', 'Google'],
      [/instagram\.com/, 'instagram', 'Instagram'],
      [/threads\.net|threads\.com/, 'threads', 'Threads'],
      [/blog\.naver\.com/, 'naver_blog', '네이버 블로그'],
      [/indischool\.com/, 'indischool', '인디스쿨'],
    ]
    for (const [re, brand, name] of known) {
      if (re.test(host)) return { url: u.href, host, brand, name, trusted: true, path: (u.pathname + u.search).slice(0, 48) }
    }
    return { url: u.href, host, brand: '', name: host, trusted: false, path: (u.pathname + u.search).slice(0, 48) }
  } catch {
    return null
  }
}

export function brandSvg(name, size = 16) {
  const path = window.BRAND_ICONS?.[name]
  if (!path) return ico('globe', size)
  return `<svg class="icon" aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor">${path}</svg>`
}

export function parseFilterSeg(seg = '') {
  const out = {}
  if (!seg || !seg.includes('=')) return out
  for (const part of seg.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    const v = decodeURIComponent(part.slice(idx + 1).trim())
    if (k && v) out[k] = v
  }
  return out
}

export function serializeFilterSeg(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== '' && v != null && (!Array.isArray(v) || v.length > 0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${encodeURIComponent(Array.isArray(v) ? [...new Set(v)].sort().join(',') : String(v))}`)
    .join(';')
}

export function saveTabFilter(tab, obj) {
  try { sessionStorage.setItem('px-division-filter:' + tab, JSON.stringify(obj)) } catch {}
}

export function readTabFilter(tab) {
  try {
    const raw = sessionStorage.getItem('px-division-filter:' + tab)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export function readViewPref(tab, defaults = {}) {
  try {
    const raw = localStorage.getItem('px-div-view:' + tab)
    return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
  } catch { return { ...defaults } }
}

export function saveViewPref(tab, pref) {
  try { localStorage.setItem('px-div-view:' + tab, JSON.stringify(pref)) } catch {}
}

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || '요청을 처리하지 못했습니다.')
    this.status = status
    this.code = code || 'error'
    this.retryAfter = extra.retryAfter || 0
    this.data = extra.data || null
  }
}

export async function api(url, { method = 'GET', body, signal, headers = {} } = {}) {
  const init = { method, credentials: 'same-origin', signal, headers: { ...headers } }
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const res = await fetch(url, init)
  const retryAfter = Number(res.headers.get('Retry-After')) || 0
  let data = null
  try { data = await res.json() } catch {}
  if (!res.ok) {
    const code = data?.error?.code || 'http_' + res.status
    const msg = data?.error?.message || (
      res.status === 401 ? '로그인이 필요합니다.' :
      res.status === 403 ? '이 작업을 수행할 권한이 없습니다.' :
      res.status === 404 ? '요청하신 항목을 찾을 수 없습니다.' :
      res.status === 409 ? '다른 기기에서 먼저 변경된 내용이 있습니다.' :
      res.status === 429 ? `요청이 너무 많습니다. ${retryAfter || 10}초 뒤에 다시 시도해 주십시오.` :
      '요청을 처리하지 못했습니다.'
    )
    throw new ApiError(res.status, code, msg, { retryAfter, data })
  }
  return data
}

export function currentUser() {
  return window.PXAccount?.get?.() || { signedIn: false, id: '', roleId: '', roleRank: 0, permissions: [] }
}

export function hasPerm(code) {
  const u = currentUser()
  if (!u.signedIn) return false
  if (u.roleRank >= 100) return true
  return Array.isArray(u.permissions) && u.permissions.includes(code)
}

export function toast(msg) {
  if (typeof window.say === 'function') window.say(msg)
}

export function emptyBoxHTML(spotKey, title, desc, cta = '') {
  const img = window.ART?.[spotKey] ? `<img class="px-empty-spot" src="${window.ART[spotKey]}" width="180" height="101" loading="lazy" alt="">` : ''
  return `<div class="px-dv-empty">${img}<h3>${escHtml(title)}</h3><p>${escHtml(desc)}</p>${cta}</div>`
}
