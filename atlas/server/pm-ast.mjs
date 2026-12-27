// Play-X Studio Tiptap v3 pm1 JSON AST 서버 검증(Valibot) 및 평문 추출기
// 클라이언트 HTML 저장 금지 · pm1 AST만 저장/반환 (XSS 0건)
import * as v from 'valibot'

export const MAX_PM1_JSON_BYTES = 200 * 1024
export const MAX_PM1_NODES = 3000
export const MAX_PM1_DEPTH = 12
export const MAX_PM1_TEXT_LEN = 20_000
export const MAX_TABLE_ROWS = 20
export const MAX_TABLE_COLS = 10

const ATT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const ALLOWED_HIGHLIGHT_COLORS = new Set([
  '--px-accent-soft',
  '--px-warning-soft',
  '--px-success-soft',
  'var(--px-accent-soft)',
  'var(--px-warning-soft)',
  'var(--px-success-soft)'
])

const ALLOWED_CALLOUT_TONES = new Set(['info', 'tip', 'warn', 'notice'])

function safeHttpsUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048) return null
  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'https:') return null
    return u.href
  } catch {
    return null
  }
}

const LinkMarkSchema = v.object({
  type: v.literal('link'),
  attrs: v.object({
    href: v.pipe(
      v.string(),
      v.check(href => safeHttpsUrl(href) !== null, '링크는 https:// 주소만 허용합니다.')
    ),
    target: v.optional(v.nullable(v.string())),
    rel: v.optional(v.nullable(v.string()))
  })
})

const TONE_TO_COLOR = {
  accent: '--px-accent-soft',
  warning: '--px-warning-soft',
  warm: '--px-warning-soft',
  success: '--px-success-soft',
  mint: '--px-success-soft'
}

const HighlightMarkSchema = v.object({
  type: v.literal('highlight'),
  attrs: v.optional(v.object({
    color: v.optional(v.pipe(
      v.string(),
      v.check(c => ALLOWED_HIGHLIGHT_COLORS.has(c), '허용되지 않은 형광펜 색상입니다.')
    )),
    tone: v.optional(v.picklist(['accent', 'warning', 'warm', 'success', 'mint']))
  }))
})

const SimpleMarkSchema = v.object({
  type: v.picklist(['bold', 'italic', 'strike', 'code', 'underline'])
})

const MarkSchema = v.union([SimpleMarkSchema, LinkMarkSchema, HighlightMarkSchema])

const TextNodeSchema = v.object({
  type: v.literal('text'),
  text: v.string(),
  marks: v.optional(v.array(MarkSchema))
})

const HardBreakNodeSchema = v.object({ type: v.literal('hardBreak') })
const HorizontalRuleNodeSchema = v.object({ type: v.literal('horizontalRule') })

const PxImageNodeSchema = v.object({
  type: v.picklist(['pxImage', 'image']),
  attrs: v.object({
    attId: v.optional(v.pipe(v.string(), v.regex(ATT_ID_RE))),
    src: v.optional(v.string()),
    alt: v.optional(v.pipe(v.string(), v.maxLength(240))),
    title: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(240))))
  })
})

const SafeLinkCardNodeSchema = v.object({
  type: v.literal('safeLinkCard'),
  attrs: v.object({
    url: v.pipe(
      v.string(),
      v.check(u => safeHttpsUrl(u) !== null, '링크 카드는 https:// 주소만 허용합니다.')
    ),
    title: v.optional(v.pipe(v.string(), v.maxLength(160))),
    note: v.optional(v.pipe(v.string(), v.maxLength(240)))
  })
})

const NodeSchema = v.lazy(() => v.union([
  TextNodeSchema,
  HardBreakNodeSchema,
  HorizontalRuleNodeSchema,
  PxImageNodeSchema,
  SafeLinkCardNodeSchema,
  v.object({
    type: v.picklist([
      'doc', 'paragraph', 'heading', 'blockquote',
      'bulletList', 'orderedList', 'listItem',
      'codeBlock', 'table', 'tableRow', 'tableHeader', 'tableCell',
      'details', 'detailsSummary', 'detailsContent', 'callout'
    ]),
    attrs: v.optional(v.record(v.string(), v.unknown())),
    content: v.optional(v.array(NodeSchema))
  })
]))

const DocSchema = v.object({
  type: v.literal('doc'),
  content: v.optional(v.array(NodeSchema))
})

function extractAttIdFromImage(attrs) {
  if (typeof attrs?.attId === 'string' && ATT_ID_RE.test(attrs.attId)) return attrs.attId
  if (typeof attrs?.src === 'string') {
    const m = attrs.src.match(/^\/api\/media\/([A-Za-z0-9_-]{1,64})$/)
    if (m) return m[1]
  }
  return null
}

function sanitizeAttrs(type, attrs) {
  if (!attrs || typeof attrs !== 'object') return undefined
  switch (type) {
    case 'heading': {
      const level = Number(attrs.level)
      return { level: [2, 3, 4].includes(level) ? level : 2 }
    }
    case 'orderedList': {
      const start = Number(attrs.start)
      return Number.isInteger(start) && start >= 1 && start <= 999 ? { start } : undefined
    }
    case 'codeBlock': {
      const lang = typeof attrs.language === 'string' ? attrs.language.replace(/[^a-zA-Z0-9_+-]/g, '').slice(0, 24) : ''
      return lang ? { language: lang } : undefined
    }
    case 'tableCell':
    case 'tableHeader': {
      const out = {}
      const cs = Number(attrs.colspan)
      const rs = Number(attrs.rowspan)
      if (Number.isInteger(cs) && cs > 1 && cs <= MAX_TABLE_COLS) out.colspan = cs
      if (Number.isInteger(rs) && rs > 1 && rs <= MAX_TABLE_ROWS) out.rowspan = rs
      return Object.keys(out).length ? out : undefined
    }
    case 'callout': {
      const tone = ALLOWED_CALLOUT_TONES.has(attrs.tone) ? attrs.tone : 'info'
      return { tone }
    }
    case 'details':
      return { open: Boolean(attrs.open) }
    default:
      return undefined
  }
}

function normalizeColorToken(color) {
  if (!color) return '--px-accent-soft'
  if (color.startsWith('var(') && color.endsWith(')')) return color.slice(4, -1)
  return color
}

/**
 * pm1 AST를 Valibot 스키마 + 보안 불변 조건으로 검증·정규화하고 평문과 참조 첨부 ID를 추출합니다.
 * @returns {{ ok: true, doc: object, plainText: string, attachmentIds: string[], nodeCount: number }
 *          | { ok: false, code: string, message: string }}
 */
export function validatePm1(rawDoc) {
  if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
    return { ok: false, code: 'invalid_pm1', message: '본문 형식이 올바르지 않습니다.' }
  }
  const serialized = JSON.stringify(rawDoc)
  const byteLen = new TextEncoder().encode(serialized).byteLength
  if (byteLen > MAX_PM1_JSON_BYTES) {
    return { ok: false, code: 'pm1_too_large', message: '본문 데이터 용량이 200KB를 초과했습니다.' }
  }

  const parsed = v.safeParse(DocSchema, rawDoc)
  if (!parsed.success) {
    return { ok: false, code: 'invalid_pm1', message: '허용되지 않은 본문 요소나 링크가 포함되어 있습니다.' }
  }

  let nodeCount = 0
  const textParts = []
  const attIds = new Set()

  function walk(node, depth) {
    if (depth > MAX_PM1_DEPTH) {
      throw { code: 'pm1_too_deep', message: '본문 중첩 깊이가 제한(12단계)을 초과했습니다.' }
    }
    nodeCount++
    if (nodeCount > MAX_PM1_NODES) {
      throw { code: 'pm1_too_many_nodes', message: '본문 요소 수가 제한(3,000개)을 초과했습니다.' }
    }

    if (node.type === 'text') {
      const cleaned = node.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
      textParts.push(cleaned)
      const out = { type: 'text', text: cleaned }
      if (Array.isArray(node.marks) && node.marks.length) {
        out.marks = node.marks.map(m => {
          if (m.type === 'link') {
            return { type: 'link', attrs: { href: safeHttpsUrl(m.attrs.href) } }
          }
          if (m.type === 'highlight') {
            const rawC = m.attrs?.color || TONE_TO_COLOR[m.attrs?.tone] || '--px-accent-soft'
            return { type: 'highlight', attrs: { color: normalizeColorToken(rawC) } }
          }
          return { type: m.type }
        })
      }
      return out
    }

    if (node.type === 'hardBreak') {
      textParts.push('\n')
      return { type: 'hardBreak' }
    }

    if (node.type === 'horizontalRule') {
      textParts.push('\n')
      return { type: 'horizontalRule' }
    }

    if (node.type === 'pxImage' || node.type === 'image') {
      const attId = extractAttIdFromImage(node.attrs)
      if (!attId) {
        throw { code: 'invalid_pm1_image', message: '외부 이미지 URL은 삽입할 수 없습니다. 업로드된 이미지를 사용해 주십시오.' }
      }
      attIds.add(attId)
      const alt = typeof node.attrs?.alt === 'string'
        ? node.attrs.alt.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 240)
        : ''
      if (alt) textParts.push(alt + '\n')
      return { type: 'pxImage', attrs: { attId, alt } }
    }

    if (node.type === 'safeLinkCard') {
      const url = safeHttpsUrl(node.attrs.url)
      const title = typeof node.attrs.title === 'string'
        ? node.attrs.title.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 160)
        : ''
      const note = typeof node.attrs.note === 'string'
        ? node.attrs.note.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 240)
        : ''
      if (title) textParts.push(title + '\n')
      return { type: 'safeLinkCard', attrs: { url, title, note } }
    }

    if (node.type === 'table') {
      const rows = Array.isArray(node.content) ? node.content : []
      if (rows.length > MAX_TABLE_ROWS) {
        throw { code: 'pm1_table_limit', message: `표는 최대 ${MAX_TABLE_ROWS}행까지 넣을 수 있습니다.` }
      }
      for (const row of rows) {
        const cols = Array.isArray(row.content) ? row.content : []
        if (cols.length > MAX_TABLE_COLS) {
          throw { code: 'pm1_table_limit', message: `표는 최대 ${MAX_TABLE_COLS}열까지 넣을 수 있습니다.` }
        }
      }
    }

    const out = { type: node.type }
    const attrs = sanitizeAttrs(node.type, node.attrs)
    if (attrs) out.attrs = attrs
    if (Array.isArray(node.content)) {
      out.content = node.content.map(child => walk(child, depth + 1))
    }
    if (['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'tableRow', 'detailsSummary', 'callout'].includes(node.type)) {
      textParts.push('\n')
    }
    return out
  }

  try {
    const doc = walk(parsed.output, 0)
    const plainText = textParts.join('').replace(/\n{3,}/g, '\n\n').trim()
    if (plainText.length > MAX_PM1_TEXT_LEN) {
      return { ok: false, code: 'pm1_text_too_long', message: `본문은 ${MAX_PM1_TEXT_LEN.toLocaleString()}자 이하로 작성해 주십시오.` }
    }
    return {
      ok: true,
      doc,
      plainText,
      attachmentIds: [...attIds],
      nodeCount
    }
  } catch (err) {
    if (err && err.code) return { ok: false, code: err.code, message: err.message }
    return { ok: false, code: 'invalid_pm1', message: '본문을 해석하지 못했습니다.' }
  }
}

export function extractPlainText(doc) {
  const res = validatePm1(doc)
  return res.ok ? res.plainText : ''
}
