// Play-X Studio ZIP / OOXML(PPTX·DOCX·XLSX) / HWPX 중앙 디렉터리 정적 보안 검사기
// 외부 라이브러리 없이 Cloudflare Workers 및 Node ESM에서 동작합니다.

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LFH_SIG = 0x04034b50

const MAX_ENTRIES = 500
const MAX_SINGLE_UNCOMPRESSED = 100 * 1024 * 1024 // 100 MiB
const MAX_TOTAL_UNCOMPRESSED = 150 * 1024 * 1024 // 150 MiB
const MAX_COMPRESSION_RATIO = 100
const RATIO_CHECK_MIN_BYTES = 2 * 1024 * 1024 // 2 MiB 이상 항목에만 압축비 상한 적용

const NESTED_ARCHIVE_RE = /\.(zip|rar|7z|tar|gz|tgz|bz2|xz|cab|iso)$/i
const BLOCKED_EXEC_RE = /\.(exe|msi|msp|bat|cmd|ps1|psm1|vbs|vbe|js|jse|mjs|cjs|sh|bash|zsh|com|scr|pif|dll|sys|drv|cpl|apk|dmg|pkg|app|jar|war|hta|lnk|reg|inf|scf|svg|html|htm|xhtml|mht|mhtml|swf)$/i
const MACRO_RE = /(?:^|\/)vbaProject\.bin$/i

const utf8 = new TextDecoder('utf-8', { fatal: false })

function readU16(view, off) {
  return view.getUint16(off, true)
}

function readU32(view, off) {
  return view.getUint32(off, true)
}

function findEocd(bytes, view) {
  const minPos = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (readU32(view, i) === EOCD_SIG) {
      const commentLen = readU16(view, i + 20)
      if (i + 22 + commentLen === bytes.length) return i
    }
  }
  return -1
}

function isUnsafePath(name) {
  if (!name || name.includes('\x00') || name.includes('\\')) return true
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true
  const segs = name.split('/')
  return segs.some(s => s === '..')
}

/**
 * ZIP 계열 바이너리(ZIP·PPTX·DOCX·XLSX·HWPX)의 중앙 디렉터리를 검사합니다.
 * @param {Uint8Array} bytes
 * @param {'zip'|'pptx'|'docx'|'xlsx'|'hwpx'} expectedKind
 * @returns {{ ok: true, entries: string[], totalUncompressed: number, flags: string[] }
 *          | { ok: false, code: string, message: string, flags: string[] }}
 */
export function inspectZipArchive(bytes, expectedKind = 'zip') {
  const flags = []
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    return { ok: false, code: 'invalid_zip', message: '압축 파일 형식이 올바르지 않습니다.', flags: ['too_short'] }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const firstSig = readU32(view, 0)
  if (firstSig !== LFH_SIG && firstSig !== EOCD_SIG) {
    return { ok: false, code: 'invalid_zip_signature', message: 'ZIP 서명이 일치하지 않습니다.', flags: ['bad_magic'] }
  }

  const eocdOff = findEocd(bytes, view)
  if (eocdOff < 0) {
    return { ok: false, code: 'invalid_zip', message: 'ZIP 중앙 디렉터리 끝(EOCD)을 찾을 수 없습니다.', flags: ['missing_eocd'] }
  }

  const diskNum = readU16(view, eocdOff + 4)
  const cdDisk = readU16(view, eocdOff + 6)
  const entryCount = readU16(view, eocdOff + 10)
  const cdSize = readU32(view, eocdOff + 12)
  const cdOffset = readU32(view, eocdOff + 16)

  if (diskNum !== 0 || cdDisk !== 0) {
    return { ok: false, code: 'multipart_zip_blocked', message: '분할 압축 파일은 지원하지 않습니다.', flags: ['multipart'] }
  }
  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    return { ok: false, code: 'zip_bomb_blocked', message: 'ZIP64 초대용량 아카이브는 허용하지 않습니다.', flags: ['zip64'] }
  }
  if (entryCount > MAX_ENTRIES) {
    return { ok: false, code: 'zip_too_many_entries', message: `압축 파일 내부 항목이 너무 많습니다(최대 ${MAX_ENTRIES}개).`, flags: ['entry_limit'] }
  }
  if (cdOffset + cdSize > eocdOff) {
    return { ok: false, code: 'invalid_zip', message: 'ZIP 중앙 디렉터리 범위가 손상되었습니다.', flags: ['bad_cd_bounds'] }
  }

  const entries = []
  let pos = cdOffset
  let totalUncompressed = 0

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > cdOffset + cdSize || readU32(view, pos) !== CD_SIG) {
      return { ok: false, code: 'invalid_zip', message: 'ZIP 내부 항목 헤더가 손상되었습니다.', flags: ['bad_cd_entry'] }
    }
    const gpFlag = readU16(view, pos + 8)
    const compSize = readU32(view, pos + 20)
    const uncompSize = readU32(view, pos + 24)
    const nameLen = readU16(view, pos + 28)
    const extraLen = readU16(view, pos + 30)
    const commentLen = readU16(view, pos + 32)
    const nextPos = pos + 46 + nameLen + extraLen + commentLen
    if (nextPos > cdOffset + cdSize) {
      return { ok: false, code: 'invalid_zip', message: 'ZIP 항목 길이가 범위를 벗어났습니다.', flags: ['bad_entry_len'] }
    }

    if ((gpFlag & 0x0001) !== 0) {
      return { ok: false, code: 'encrypted_zip_blocked', message: '암호로 잠긴 압축 파일이나 문서는 업로드할 수 없습니다.', flags: ['encrypted'] }
    }

    const nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen)
    const name = utf8.decode(nameBytes)
    if (isUnsafePath(name)) {
      return { ok: false, code: 'unsafe_zip_path', message: '허용되지 않은 파일 경로가 포함되어 있습니다.', flags: ['path_traversal'] }
    }

    const isDir = name.endsWith('/')
    if (!isDir) {
      if (NESTED_ARCHIVE_RE.test(name)) {
        return { ok: false, code: 'nested_archive_blocked', message: '압축 파일 안에 중첩된 압축 파일은 업로드할 수 없습니다.', flags: ['nested_archive'] }
      }
      if (BLOCKED_EXEC_RE.test(name)) {
        return { ok: false, code: 'executable_blocked', message: '실행 파일·스크립트·HTML·SVG가 포함된 파일은 업로드할 수 없습니다.', flags: ['executable'] }
      }
      if (MACRO_RE.test(name)) {
        return { ok: false, code: 'macro_blocked', message: '매크로(VBA)가 포함된 오피스 문서는 업로드할 수 없습니다.', flags: ['macro'] }
      }
    }

    if (uncompSize === 0xffffffff || compSize === 0xffffffff || uncompSize > MAX_SINGLE_UNCOMPRESSED) {
      return { ok: false, code: 'zip_bomb_blocked', message: '비정상적으로 큰 압축 해제 용량이 감지되었습니다.', flags: ['zip_bomb_single'] }
    }
    if (uncompSize >= RATIO_CHECK_MIN_BYTES && (compSize === 0 || uncompSize / compSize > MAX_COMPRESSION_RATIO)) {
      return { ok: false, code: 'zip_bomb_blocked', message: '압축 비율이 비정상적으로 높아 업로드가 차단되었습니다.', flags: ['zip_bomb_ratio'] }
    }
    totalUncompressed += uncompSize
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) {
      return { ok: false, code: 'zip_bomb_blocked', message: '압축 해제 전체 용량이 허용 상한(150MB)을 초과했습니다.', flags: ['zip_bomb_total'] }
    }

    entries.push(name)
    pos = nextPos
  }

  // OOXML / HWPX 구조 검증
  if (expectedKind === 'pptx' || expectedKind === 'docx' || expectedKind === 'xlsx') {
    const hasContentTypes = entries.includes('[Content_Types].xml')
    const rootDir = expectedKind === 'pptx' ? 'ppt/' : expectedKind === 'docx' ? 'word/' : 'xl/'
    const hasRoot = entries.some(e => e.startsWith(rootDir))
    if (!hasContentTypes || !hasRoot) {
      return {
        ok: false,
        code: 'invalid_office_structure',
        message: `${expectedKind.toUpperCase()} 문서 구조와 일치하지 않습니다.`,
        flags: ['bad_ooxml']
      }
    }
  } else if (expectedKind === 'hwpx') {
    const hasContents = entries.some(e => e.startsWith('Contents/'))
    const hasMeta = entries.includes('mimetype') || entries.includes('version.xml') || entries.includes('META-INF/container.xml')
    if (!hasContents || !hasMeta) {
      return {
        ok: false,
        code: 'invalid_hwpx_structure',
        message: 'HWPX(OWPML) 문서 구조와 일치하지 않습니다.',
        flags: ['bad_hwpx']
      }
    }
  }

  return { ok: true, entries, totalUncompressed, flags }
}
