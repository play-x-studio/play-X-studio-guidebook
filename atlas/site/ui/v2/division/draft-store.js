// F1 작성 보존: 1.5초 로컬 보호(7일·20개 LRU) + 3초 서버 초안 + beforeunload + 409 충돌 복구
import { api } from './api.js'

const PREFIX = 'px-draft:v1:'
const TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_LOCAL = 20

export function draftKeyOf(kind, targetId, userId) {
  return `${PREFIX}${kind}:${targetId || 'new'}:${userId || 'anon'}`
}

export function pruneLocalDrafts(userId) {
  if (!userId) return
  try {
    const suffix = ':' + userId
    const now = Date.now()
    const mine = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(PREFIX) || !k.endsWith(suffix)) continue
      try {
        const v = JSON.parse(localStorage.getItem(k) || '{}')
        if (!v.savedAt || now - v.savedAt > TTL_MS) localStorage.removeItem(k)
        else mine.push([k, v.savedAt])
      } catch { localStorage.removeItem(k) }
    }
    if (mine.length > MAX_LOCAL) {
      mine.sort((a, b) => a[1] - b[1])
      for (const [k] of mine.slice(0, mine.length - MAX_LOCAL)) localStorage.removeItem(k)
    }
  } catch {}
}

export function saveLocalDraft(kind, targetId, userId, payload) {
  if (!userId) return false
  try {
    const key = draftKeyOf(kind, targetId, userId)
    localStorage.setItem(key, JSON.stringify({ ...payload, savedAt: Date.now() }))
    pruneLocalDrafts(userId)
    return true
  } catch { return false }
}

export function readLocalDraft(kind, targetId, userId) {
  if (!userId) return null
  try {
    const raw = localStorage.getItem(draftKeyOf(kind, targetId, userId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed.savedAt || Date.now() - parsed.savedAt > TTL_MS) {
      localStorage.removeItem(draftKeyOf(kind, targetId, userId))
      return null
    }
    return parsed
  } catch { return null }
}

export function removeLocalDraft(kind, targetId, userId) {
  if (!userId) return
  try { localStorage.removeItem(draftKeyOf(kind, targetId, userId)) } catch {}
}

export async function saveServerDraft(serverKey, body, expectedVersion = 0, postId = null) {
  return api(`/api/division/drafts/${encodeURIComponent(serverKey)}`, {
    method: 'PUT',
    body: { postId, baseVersion: expectedVersion, expectedVersion, body },
  })
}

export async function deleteServerDraft(serverKey) {
  try {
    await api(`/api/division/drafts/${encodeURIComponent(serverKey)}`, { method: 'DELETE' })
  } catch {}
}

export function createAutoSaver({ kind, targetId, userId, serverKey, getPayload, onStatus, onConflict }) {
  let localTimer = 0
  let serverTimer = 0
  let dirty = false
  let serverVersion = 0
  let destroyed = false

  const setVersion = v => { serverVersion = Number(v) || 0 }
  const isDirty = () => dirty

  const flushLocal = () => {
    clearTimeout(localTimer)
    if (destroyed || !dirty) return
    saveLocalDraft(kind, targetId, userId, getPayload())
  }

  const flushServer = async () => {
    clearTimeout(serverTimer)
    if (destroyed || !dirty || !serverKey) return
    onStatus?.('saving', '초안을 저장하는 중입니다...')
    try {
      const payload = getPayload()
      saveLocalDraft(kind, targetId, userId, payload)
      const res = await saveServerDraft(serverKey, payload, serverVersion, targetId !== 'new' ? targetId : null)
      if (destroyed) return
      if (res?.draft?.version != null) serverVersion = res.draft.version
      onStatus?.('saved', '방금 자동 저장됨')
    } catch (err) {
      if (destroyed) return
      if (err?.status === 409) {
        onStatus?.('conflict', '다른 기기에서 수정된 초안이 있습니다.')
        onConflict?.(err.data)
      } else if (err?.status === 401) {
        onStatus?.('local', '로그인이 만료되어 이 기기에 임시 보관했습니다.')
      } else {
        onStatus?.('local', '이 기기에 임시 보관됨')
      }
    }
  }

  const touch = () => {
    dirty = true
    onStatus?.('dirty', '변경 사항 있음')
    clearTimeout(localTimer)
    localTimer = setTimeout(flushLocal, 1500)
    if (serverKey) {
      clearTimeout(serverTimer)
      serverTimer = setTimeout(flushServer, 3000)
    }
  }

  const onBeforeUnload = e => {
    if (!dirty) return
    flushLocal()
    e.preventDefault()
    e.returnValue = ''
  }
  window.addEventListener('beforeunload', onBeforeUnload)

  const clearAll = async () => {
    dirty = false
    clearTimeout(localTimer)
    clearTimeout(serverTimer)
    removeLocalDraft(kind, targetId, userId)
    if (serverKey) await deleteServerDraft(serverKey)
  }

  const destroy = () => {
    destroyed = true
    clearTimeout(localTimer)
    clearTimeout(serverTimer)
    window.removeEventListener('beforeunload', onBeforeUnload)
  }

  return { touch, flushLocal, flushServer, setVersion, isDirty, clearAll, destroy, markClean() { dirty = false } }
}
