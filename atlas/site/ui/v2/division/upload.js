// 3단계 R2 스트리밍 업로드 · 1280px/16:10 WebP 전처리(EXIF 제거 · Safari 폴백) · 자동 썸네일 카드
import { api, ApiError, escHtml } from './api.js'

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const PACK_EXTS = /\.(pptx|docx|xlsx|hwpx|zip)$/i
const DOC_EXTS = /\.(pdf|txt|json)$/i
const LEGACY_OFFICE = /\.(hwp|doc|ppt|xls)$/i

function canvasToBlob(canvas, mime, quality) {
  return new Promise(resolve => canvas.toBlob(b => resolve(b), mime, quality))
}

export async function preprocessImage(file, { maxSide = 1280, thumb1610 = false, focusX = 0.5, focusY = 0.5 } = {}) {
  if (!IMAGE_TYPES.has(file.type)) return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  try {
    let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height
    let dw = sw, dh = sh
    if (thumb1610) {
      const targetRatio = 16 / 10
      const curRatio = sw / sh
      if (curRatio > targetRatio) {
        sw = Math.round(sh * targetRatio)
        sx = Math.round((bitmap.width - sw) * Math.max(0, Math.min(1, focusX)))
      } else if (curRatio < targetRatio) {
        sh = Math.round(sw / targetRatio)
        sy = Math.round((bitmap.height - sh) * Math.max(0, Math.min(1, focusY)))
      }
      dw = Math.min(1200, sw)
      dh = Math.round(dw / targetRatio)
    } else if (Math.max(sw, sh) > maxSide) {
      const scale = maxSide / Math.max(sw, sh)
      dw = Math.max(1, Math.round(sw * scale))
      dh = Math.max(1, Math.round(sh * scale))
    }
    const canvas = document.createElement('canvas')
    canvas.width = dw
    canvas.height = dh
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh)
    // EXIF/GPS는 Canvas 재인코딩으로 자동 제거됩니다. Safari WebP 미지원 시 실제 blob.type을 확인해 폴백합니다.
    let blob = await canvasToBlob(canvas, 'image/webp', 0.84)
    let ext = '.webp'
    if (!blob || blob.type !== 'image/webp') {
      const isPng = file.type === 'image/png'
      blob = await canvasToBlob(canvas, isPng ? 'image/png' : 'image/jpeg', 0.86)
      ext = isPng ? '.png' : '.jpg'
    }
    if (!blob) return file
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image'
    return new File([blob], baseName + ext, { type: blob.type })
  } finally {
    bitmap.close?.()
  }
}

export function classifyFile(file, preferredPurpose = 'attachment') {
  if (LEGACY_OFFICE.test(file.name)) {
    throw new ApiError(415, 'legacy_office_blocked', '구형 오피스 파일(HWP·DOC·PPT)은 보안상 지원하지 않습니다. HWPX·PDF·PPTX로 변환해 올려 주십시오.')
  }
  if (IMAGE_TYPES.has(file.type)) {
    const kind = preferredPurpose === 'thumb' ? 'thumb' : 'image'
    if (file.size > 5 * 1024 * 1024) throw new ApiError(413, 'too_large', '이미지는 5MB 이하만 올릴 수 있습니다.')
    return { kind, maxBytes: 5 * 1024 * 1024 }
  }
  if (PACK_EXTS.test(file.name)) {
    if (file.size > 25 * 1024 * 1024) throw new ApiError(413, 'too_large', '자료팩(PPTX·DOCX·XLSX·HWPX·ZIP)은 25MB 이하만 올릴 수 있습니다.')
    return { kind: 'pack', maxBytes: 25 * 1024 * 1024 }
  }
  if (DOC_EXTS.test(file.name) || file.type === 'application/pdf' || file.type === 'text/plain' || file.type === 'application/json') {
    if (file.size > 10 * 1024 * 1024) throw new ApiError(413, 'too_large', '문서 파일은 10MB 이하만 올릴 수 있습니다.')
    return { kind: 'doc', maxBytes: 10 * 1024 * 1024 }
  }
  throw new ApiError(415, 'unsupported_type', '허용되지 않는 파일 형식입니다. 이미지, PDF, PPTX, DOCX, XLSX, HWPX, ZIP만 올릴 수 있습니다.')
}

export async function uploadAttachment(rawFile, { boardId = 'free', purpose = 'attachment', turnstileToken = '', focusX = 0.5, focusY = 0.5, onStage } = {}) {
  const isImage = IMAGE_TYPES.has(rawFile.type)
  onStage?.('prepare', '파일을 최적화하는 중입니다...')
  const file = isImage
    ? await preprocessImage(rawFile, { maxSide: 1280, thumb1610: purpose === 'thumb', focusX, focusY })
    : rawFile
  const { kind } = classifyFile(file, purpose)

  onStage?.('intent', '업로드를 예약하는 중입니다...')
  const intentRes = await api('/api/media/intents', {
    method: 'POST',
    body: {
      boardId,
      purpose,
      kind,
      originalName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      turnstileToken,
    },
  })
  const intent = intentRes.intent || intentRes
  const intentId = intent.id || intent.intentId
  const uploadUrl = intent.uploadUrl || `/api/media/intents/${encodeURIComponent(intentId)}`

  onStage?.('upload', '파일을 전송하는 중입니다...')
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
  if (!putRes.ok) {
    let errData = null
    try { errData = await putRes.json() } catch {}
    throw new ApiError(putRes.status, errData?.error?.code || 'upload_failed', errData?.error?.message || '파일 전송에 실패했습니다.')
  }

  onStage?.('scan', '보안·형식 검사를 진행 중입니다...')
  const doneRes = await api(`/api/media/intents/${encodeURIComponent(intentId)}/complete`, { method: 'POST', body: {} })
  return doneRes.attachment
}

export function autoGameThumbDataUri(title = '수업 게임', genreLabel = '수업 게임', levelLabel = '공통') {
  const t = escHtml(String(title || '수업 게임').slice(0, 22))
  const g = escHtml(String(genreLabel || '수업 게임').slice(0, 14))
  const l = escHtml(String(levelLabel || '공통').slice(0, 12))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 375" width="600" height="375">
    <rect width="600" height="375" fill="#f4f5f7"/>
    <circle cx="510" cy="80" r="110" fill="#e8f3ff"/>
    <rect x="42" y="42" width="516" height="291" rx="18" fill="#ffffff" stroke="#e5e8eb" stroke-width="2"/>
    <rect x="74" y="78" width="96" height="28" rx="14" fill="#e8f3ff"/>
    <text x="122" y="97" text-anchor="middle" fill="#1b64da" font-size="14" font-weight="600" font-family="system-ui, sans-serif">${l}</text>
    <text x="74" y="168" fill="#191f28" font-size="30" font-weight="700" font-family="system-ui, sans-serif">${t}</text>
    <text x="74" y="210" fill="#626d7a" font-size="17" font-weight="500" font-family="system-ui, sans-serif">${g} · Play-X Studio</text>
    <rect x="74" y="268" width="160" height="8" rx="4" fill="#d3e7ff"/>
    <rect x="74" y="286" width="98" height="8" rx="4" fill="#eef0f3"/>
  </svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
