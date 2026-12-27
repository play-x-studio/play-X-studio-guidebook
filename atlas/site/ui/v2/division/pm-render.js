// pm1 JSON AST 안전 DOM 렌더러 (innerHTML 미사용 · 구조적 XSS 0%) + 키보드 라이트박스
import { escHtml, ico } from './api.js'

const SAFE_HREF = /^(?:https:\/\/|mailto:)/i
const HIGHLIGHT_TONES = new Set(['accent', 'warm', 'mint'])

function applyMarks(nodeEl, marks = []) {
  let cur = nodeEl
  for (const m of marks) {
    if (!m || typeof m.type !== 'string') continue
    if (m.type === 'bold') { const w = document.createElement('strong'); w.append(cur); cur = w }
    else if (m.type === 'italic') { const w = document.createElement('em'); w.append(cur); cur = w }
    else if (m.type === 'underline') { const w = document.createElement('u'); w.append(cur); cur = w }
    else if (m.type === 'strike') { const w = document.createElement('s'); w.append(cur); cur = w }
    else if (m.type === 'code') { const w = document.createElement('code'); w.append(cur); cur = w }
    else if (m.type === 'highlight') {
      const w = document.createElement('mark')
      const tone = HIGHLIGHT_TONES.has(m.attrs?.tone) ? m.attrs.tone : 'accent'
      w.className = 'px-dv-hl is-' + tone
      w.append(cur); cur = w
    } else if (m.type === 'link') {
      const href = String(m.attrs?.href || '').trim()
      if (!SAFE_HREF.test(href)) continue
      const a = document.createElement('a')
      a.href = href
      a.target = '_blank'
      a.rel = 'noopener noreferrer nofollow ugc'
      a.append(cur); cur = a
    }
  }
  return cur
}

function renderNode(node, attMap, images) {
  if (!node || typeof node !== 'object') return null
  const kids = () => (Array.isArray(node.content) ? node.content.map(c => renderNode(c, attMap, images)).filter(Boolean) : [])

  switch (node.type) {
    case 'doc': {
      const f = document.createDocumentFragment()
      for (const k of kids()) f.append(k)
      return f
    }
    case 'text': {
      const txt = document.createTextNode(String(node.text ?? ''))
      return applyMarks(txt, node.marks)
    }
    case 'paragraph': {
      const p = document.createElement('p')
      const c = kids()
      if (!c.length) p.append(document.createElement('br'))
      else p.append(...c)
      return p
    }
    case 'heading': {
      const lv = node.attrs?.level === 3 ? 'h3' : 'h2'
      const h = document.createElement(lv)
      h.append(...kids())
      return h
    }
    case 'bulletList': { const u = document.createElement('ul'); u.append(...kids()); return u }
    case 'orderedList': { const o = document.createElement('ol'); o.append(...kids()); return o }
    case 'listItem': { const l = document.createElement('li'); l.append(...kids()); return l }
    case 'blockquote': { const b = document.createElement('blockquote'); b.append(...kids()); return b }
    case 'codeBlock': {
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      const txt = (node.content || []).map(c => c.text || '').join('')
      code.textContent = txt
      pre.append(code)
      return pre
    }
    case 'horizontalRule': return document.createElement('hr')
    case 'hardBreak': return document.createElement('br')
    case 'table': {
      const wrap = document.createElement('div')
      wrap.className = 'px-dv-table-wrap'
      const tbl = document.createElement('table')
      const tb = document.createElement('tbody')
      tb.append(...kids())
      tbl.append(tb)
      wrap.append(tbl)
      return wrap
    }
    case 'tableRow': { const tr = document.createElement('tr'); tr.append(...kids()); return tr }
    case 'tableHeader': { const th = document.createElement('th'); th.append(...kids()); return th }
    case 'tableCell': { const td = document.createElement('td'); td.append(...kids()); return td }
    case 'details': {
      const d = document.createElement('details')
      d.className = 'px-dv-details'
      d.append(...kids())
      return d
    }
    case 'detailsSummary': {
      const s = document.createElement('summary')
      s.append(...kids())
      return s
    }
    case 'detailsContent': {
      const div = document.createElement('div')
      div.className = 'px-dv-details-body'
      div.append(...kids())
      return div
    }
    case 'pxImage':
    case 'image': {
      const attId = String(node.attrs?.attId || node.attrs?.att || '')
      const att = attMap.get(attId)
      const src = att?.url || (attId ? `/api/media/${encodeURIComponent(attId)}` : '')
      if (!src || !src.startsWith('/api/media/')) return null
      const alt = String(node.attrs?.alt || att?.originalName || '첨부 이미지')
      const fig = document.createElement('figure')
      fig.className = 'px-dv-fig'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'px-dv-img-btn'
      btn.setAttribute('aria-label', `${alt} 크게 보기`)
      const img = document.createElement('img')
      img.src = src
      img.alt = alt
      img.loading = 'lazy'
      img.decoding = 'async'
      btn.append(img)
      const idx = images.length
      images.push({ src, alt })
      btn.dataset.lightboxIdx = String(idx)
      fig.append(btn)
      return fig
    }
    default: return null
  }
}

export function renderPostContent(host, { contentFormat, contentJson, content, attachments = [] }) {
  host.textContent = ''
  host.classList.add('px-dv-ugc', 'px-dv-prose')
  const attMap = new Map(attachments.map(a => [a.id, a]))
  const images = []
  let parsed = null
  if (contentFormat === 'pm1' && contentJson) {
    try { parsed = typeof contentJson === 'string' ? JSON.parse(contentJson) : contentJson } catch {}
  }
  if (parsed && parsed.type === 'doc') {
    const frag = renderNode(parsed, attMap, images)
    if (frag) host.append(frag)
  } else {
    const lines = String(content || '').split(/\n{2,}/)
    for (const para of lines) {
      const p = document.createElement('p')
      const parts = para.split('\n')
      parts.forEach((line, i) => {
        if (i > 0) p.append(document.createElement('br'))
        p.append(document.createTextNode(line))
      })
      host.append(p)
    }
  }
  if (images.length) {
    host.addEventListener('click', e => {
      const btn = e.target.closest('[data-lightbox-idx]')
      if (!btn) return
      openLightbox(images, Number(btn.dataset.lightboxIdx) || 0, btn)
    })
  }
  return images
}

export function openLightbox(images, startIndex = 0, trigger = null) {
  if (!images?.length) return
  let idx = Math.max(0, Math.min(images.length - 1, startIndex))
  const dlg = document.createElement('dialog')
  dlg.className = 'px-dv-lightbox'
  dlg.setAttribute('aria-label', '이미지 크게 보기')
  const draw = () => {
    const cur = images[idx]
    dlg.innerHTML = `<div class="px-lb-head"><span class="px-lb-count num">사진 ${idx + 1} / ${images.length}</span><button type="button" class="px-lb-close" aria-label="닫기" data-lb-close>${ico('x', 20)}</button></div>
      <div class="px-lb-stage">${images.length > 1 ? `<button type="button" class="px-lb-nav is-prev" aria-label="이전 사진" data-lb-prev${idx === 0 ? ' disabled' : ''}>${ico('chevron-left', 22)}</button>` : ''}<img src="${escHtml(cur.src)}" alt="${escHtml(cur.alt || '')}">${images.length > 1 ? `<button type="button" class="px-lb-nav is-next" aria-label="다음 사진" data-lb-next${idx === images.length - 1 ? ' disabled' : ''}>${ico('chevron-right', 22)}</button>` : ''}</div>`
  }
  const cleanup = () => {
    dlg.removeEventListener('keydown', onKey)
    dlg.remove()
    trigger?.focus?.({ preventScroll: true })
  }
  const onKey = e => {
    if (e.key === 'ArrowLeft' && idx > 0) { idx--; draw() }
    else if (e.key === 'ArrowRight' && idx < images.length - 1) { idx++; draw() }
    else if (e.key === 'Escape') { e.preventDefault(); dlg.close() }
  }
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-lb-close]')) dlg.close()
    else if (e.target.closest('[data-lb-prev]') && idx > 0) { idx--; draw() }
    else if (e.target.closest('[data-lb-next]') && idx < images.length - 1) { idx++; draw() }
  })
  dlg.addEventListener('keydown', onKey)
  dlg.addEventListener('close', cleanup, { once: true })
  document.body.append(dlg)
  draw()
  if (typeof dlg.showModal === 'function') dlg.showModal()
  else dlg.setAttribute('open', '')
}
