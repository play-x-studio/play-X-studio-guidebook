// NEIS 교육정보 개방 포털 학교기본정보(schoolInfo) 서버 전용 프록시
// API 키는 env.NEIS_API_KEY Secret에서만 읽으며 클라이언트·로그·오류 응답에 절대 노출하지 않습니다.

const NEIS_SCHOOL_INFO_URL = 'https://open.neis.go.kr/hub/schoolInfo'
const NEIS_TIMEOUT_MS = 7000
const CACHE_TTL_SEC = 12 * 60 * 60

export const NEIS_OFFICES = Object.freeze({
  B10: { name: '서울특별시교육청', short: '서울' },
  C10: { name: '부산광역시교육청', short: '부산' },
  D10: { name: '대구광역시교육청', short: '대구' },
  E10: { name: '인천광역시교육청', short: '인천' },
  F10: { name: '광주광역시교육청', short: '광주' },
  G10: { name: '대전광역시교육청', short: '대전' },
  H10: { name: '울산광역시교육청', short: '울산' },
  I10: { name: '세종특별자치시교육청', short: '세종' },
  J10: { name: '경기도교육청', short: '경기' },
  K10: { name: '강원특별자치도교육청', short: '강원' },
  M10: { name: '충청북도교육청', short: '충북' },
  N10: { name: '충청남도교육청', short: '충남' },
  P10: { name: '전북특별자치도교육청', short: '전북' },
  Q10: { name: '전라남도교육청', short: '전남' },
  R10: { name: '경상북도교육청', short: '경북' },
  S10: { name: '경상남도교육청', short: '경남' },
  T10: { name: '제주특별자치도교육청', short: '제주' }
})

const OFFICE_ALIASES = new Map([
  ['서울', 'B10'], ['서울시', 'B10'], ['서울특별시', 'B10'],
  ['부산', 'C10'], ['부산시', 'C10'], ['부산광역시', 'C10'],
  ['대구', 'D10'], ['대구시', 'D10'], ['대구광역시', 'D10'],
  ['인천', 'E10'], ['인천시', 'E10'], ['인천광역시', 'E10'],
  ['광주', 'F10'], ['광주시', 'F10'], ['광주광역시', 'F10'],
  ['대전', 'G10'], ['대전시', 'G10'], ['대전광역시', 'G10'],
  ['울산', 'H10'], ['울산시', 'H10'], ['울산광역시', 'H10'],
  ['세종', 'I10'], ['세종시', 'I10'], ['세종특별자치시', 'I10'],
  ['경기', 'J10'], ['경기도', 'J10'],
  ['강원', 'K10'], ['강원도', 'K10'], ['강원특별자치도', 'K10'],
  ['충북', 'M10'], ['충청북도', 'M10'],
  ['충남', 'N10'], ['충청남도', 'N10'],
  ['전북', 'P10'], ['전라북도', 'P10'], ['전북특별자치도', 'P10'],
  ['전남', 'Q10'], ['전라남도', 'Q10'],
  ['경북', 'R10'], ['경상북도', 'R10'],
  ['경남', 'S10'], ['경상남도', 'S10'],
  ['제주', 'T10'], ['제주도', 'T10'], ['제주특별자치도', 'T10']
])

export function isValidOfficeCode(code) {
  return typeof code === 'string' && Object.hasOwn(NEIS_OFFICES, code)
}

export function officeNameOf(code) {
  return isValidOfficeCode(code) ? NEIS_OFFICES[code].name : ''
}

export function officeShortOf(code, fallbackName = '') {
  if (isValidOfficeCode(code)) return NEIS_OFFICES[code].short
  return String(fallbackName || '')
    .replace(/(?:특별자치시|특별자치도|특별시|광역시|도)?교육청$/, '')
    .trim()
}

export function schoolLevelFromKind(kind) {
  const k = typeof kind === 'string' ? kind.normalize('NFC').trim() : ''
  if (k === '초등학교') return 'elementary'
  if (k === '중학교') return 'middle'
  if (k === '고등학교') return 'high'
  return 'other'
}

export function cleanQueryText(raw, maxLen = 40) {
  if (typeof raw !== 'string') return ''
  return raw
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

// "수원 중앙초" / "서울 중앙초"처럼 지역과 학교명을 띄어 쓴 검색어를 안전하게 분해합니다.
export function parseSchoolQuery(rawQuery, explicitOffice = '') {
  const cleaned = cleanQueryText(rawQuery, 40)
  let officeCode = isValidOfficeCode(explicitOffice) ? explicitOffice : ''
  if (!cleaned) return { schoolQuery: '', officeCode, areaTokens: [] }
  const parts = cleaned.split(' ').filter(Boolean)
  if (parts.length === 1) {
    return { schoolQuery: parts[0], officeCode, areaTokens: [] }
  }
  const remaining = [...parts]
  if (!officeCode && OFFICE_ALIASES.has(remaining[0])) {
    officeCode = OFFICE_ALIASES.get(remaining.shift())
  }
  if (remaining.length === 1) {
    return { schoolQuery: remaining[0], officeCode, areaTokens: [] }
  }
  const schoolQuery = remaining.pop()
  return { schoolQuery, officeCode, areaTokens: remaining }
}

function compactAddress(raw) {
  const text = cleanQueryText(raw || '', 120)
  if (!text) return ''
  return text.replace(/^\(\d{5}\)\s*/, '').trim()
}

function normalizeRow(row) {
  const code = cleanQueryText(String(row?.SD_SCHUL_CODE ?? ''), 16)
  const officeCode = cleanQueryText(String(row?.ATPT_OFCDC_SC_CODE ?? ''), 8)
  const name = cleanQueryText(String(row?.SCHUL_NM ?? ''), 60)
  const kind = cleanQueryText(String(row?.SCHUL_KND_SC_NM ?? ''), 24)
  if (!code || !name || !/^[A-Z]\d{2}$/.test(officeCode)) return null
  const officeName = cleanQueryText(String(row?.ATPT_OFCDC_SC_NM ?? ''), 32) || officeNameOf(officeCode)
  return {
    code,
    officeCode,
    officeName,
    officeShort: officeShortOf(officeCode, officeName),
    name,
    kind: kind || '기타',
    level: schoolLevelFromKind(kind),
    address: compactAddress(row?.ORG_RDNMA || row?.LCTN_SC_NM || '')
  }
}

async function queryNeisOnce({ apiKey, schoolQuery, officeCode, fetchImpl }) {
  const url = new URL(NEIS_SCHOOL_INFO_URL)
  url.searchParams.set('KEY', apiKey)
  url.searchParams.set('Type', 'json')
  url.searchParams.set('pIndex', '1')
  url.searchParams.set('pSize', '60')
  url.searchParams.set('SCHUL_NM', schoolQuery)
  if (officeCode) url.searchParams.set('ATPT_OFCDC_SC_CODE', officeCode)

  // open.neis.go.kr는 Accept: application/json 헤더를 보내면 서버 내부 오류(HTTP 500)를 반환하므로
  // Type=json 쿼리 파라미터만 전달하고 Accept 헤더를 강제하지 않습니다.
  const res = await fetchImpl(url.toString(), {
    signal: AbortSignal.timeout(NEIS_TIMEOUT_MS)
  })
  if (!res.ok) throw Error('neis_http_' + res.status)
  const data = await res.json()

  if (data?.RESULT?.CODE === 'INFO-200') {
    return { ok: true, items: [] }
  }
  if (data?.RESULT?.CODE && data.RESULT.CODE !== 'INFO-000') {
    throw Error('neis_code_' + data.RESULT.CODE)
  }
  const blocks = Array.isArray(data?.schoolInfo) ? data.schoolInfo : null
  if (!blocks) throw Error('neis_malformed')
  const headList = blocks.find(b => Array.isArray(b?.head))?.head || []
  const resultCode = headList.find(h => h?.RESULT)?.RESULT?.CODE
  if (resultCode === 'INFO-200') return { ok: true, items: [] }
  if (resultCode && resultCode !== 'INFO-000') throw Error('neis_head_' + resultCode)
  const rows = blocks.find(b => Array.isArray(b?.row))?.row || []
  const seen = new Set()
  const items = []
  for (const r of rows) {
    const item = normalizeRow(r)
    if (!item || seen.has(item.code)) continue
    seen.add(item.code)
    items.push(item)
  }
  return { ok: true, items }
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null
  } catch {
    return null
  }
}

export async function searchNeisSchools({ env, q, office = '', fetchImpl = fetch, waitUntil = null }) {
  const cleaned = cleanQueryText(q, 40)
  const explicitOffice = isValidOfficeCode(office) ? office : ''
  if (cleaned.replace(/\s+/g, '').length < 2) {
    return { ok: true, items: [], fallbackAvailable: true }
  }

  const apiKey = typeof env?.NEIS_API_KEY === 'string' ? env.NEIS_API_KEY.trim() : ''
  if (!apiKey) {
    return {
      ok: false,
      code: 'neis_unconfigured',
      items: [],
      fallbackRequired: true,
      message: '현재 학교 검색 설정을 준비 중입니다. 소속 학교를 직접 입력해 계속 진행하실 수 있습니다.'
    }
  }

  const parsed = parseSchoolQuery(cleaned, explicitOffice)
  if (!parsed.schoolQuery || parsed.schoolQuery.length < 1) {
    return { ok: true, items: [], fallbackAvailable: true }
  }

  // 공개 학교 기본정보만 정규화 키로 12시간 캐싱합니다(개인정보 미포함).
  const cache = getEdgeCache()
  const cacheKeyUrl = `https://neis-cache.play-x.internal/v1/schools?o=${encodeURIComponent(parsed.officeCode)}&q=${encodeURIComponent(cleaned.toLowerCase())}`
  const cacheReq = cache ? new Request(cacheKeyUrl, { method: 'GET' }) : null
  if (cache && cacheReq) {
    try {
      const hit = await cache.match(cacheReq)
      if (hit) {
        const cachedPayload = await hit.json()
        if (cachedPayload && Array.isArray(cachedPayload.items)) return cachedPayload
      }
    } catch {}
  }

  try {
    let result = await queryNeisOnce({
      apiKey,
      schoolQuery: parsed.schoolQuery,
      officeCode: parsed.officeCode,
      fetchImpl
    })
    let items = result.items

    // "수원 중앙초"처럼 시·군·구 토큰이 앞에 붙은 경우 주소/학교명 교차 필터를 적용합니다.
    if (parsed.areaTokens.length && items.length) {
      const filtered = items.filter(it => {
        const hay = `${it.name} ${it.officeName} ${it.address}`.toLowerCase()
        return parsed.areaTokens.every(tok => hay.includes(tok.toLowerCase()))
      })
      if (filtered.length) items = filtered
      else {
        // 지역어 필터가 비면 전체 문구로 1회 보조 검색합니다(예: 학교명 자체에 공백이 있는 특수 사례).
        const full = await queryNeisOnce({
          apiKey,
          schoolQuery: cleaned.replace(/\s+/g, ''),
          officeCode: parsed.officeCode,
          fetchImpl
        })
        items = full.items
      }
    }

    // 검색어 접두 일치·정확 일치 우선 정렬
    const targetLower = parsed.schoolQuery.toLowerCase()
    items.sort((a, b) => {
      const aName = a.name.toLowerCase(), bName = b.name.toLowerCase()
      const aRank = aName === targetLower ? 0 : aName.startsWith(targetLower) ? 1 : 2
      const bRank = bName === targetLower ? 0 : bName.startsWith(targetLower) ? 1 : 2
      if (aRank !== bRank) return aRank - bRank
      return a.name.localeCompare(b.name, 'ko')
    })

    const payload = { ok: true, items: items.slice(0, 30), fallbackAvailable: true }
    if (cache && cacheReq) {
      const putTask = cache.put(cacheReq, new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${CACHE_TTL_SEC}` }
      })).catch(() => {})
      if (typeof waitUntil === 'function') waitUntil(putTask)
    }
    return payload
  } catch {
    return {
      ok: false,
      code: 'neis_unavailable',
      items: [],
      fallbackRequired: true,
      message: '학교 검색 응답이 지연되고 있습니다. 소속 학교를 직접 입력해 계속 진행하실 수 있습니다.'
    }
  }
}
