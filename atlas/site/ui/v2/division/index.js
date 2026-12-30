// window.PX_DIVISION 메인 진입점 · 라우트 디스패처 · 지연 로드 청크(editor/admin) 연결
import * as apiMod from './api.js'
import * as pmMod from './pm-render.js'
import * as uploadMod from './upload.js'
import { mountHome } from './view-home.js'
import { mountBoardList, mountPostDetail, mountSearch } from './view-boards.js'
import { mountIdeas } from './view-ideas.js'
import { mountTraining } from './view-training.js'
import * as gamesMod from './view-games.js'
import { mountMe, mountStudio, mountBookmarksView } from './view-studio.js'
const { escHtml } = apiMod
const { mountGames } = gamesMod
window.PX_DIV_MODS = {
  './api.js': apiMod,
  './pm-render.js': pmMod,
  './upload.js': uploadMod,
  './view-games.js': gamesMod,
}

function parseRoute(path) {
  const [rawPath, rawQuery = ''] = String(path || 'division').split('?')
  const segs = rawPath.split('/')
  const sp = new URLSearchParams(rawQuery)
  return {
    sub: segs[1] || '',
    a: segs[2] || '',
    b: segs[3] || '',
    commentId: sp.get('comment') || '',
  }
}

function html() {
  return '<div class="px-dv-root" id="pxDivisionRoot"></div>'
}

function mount(mainEl, path) {
  const host = mainEl.querySelector('#pxDivisionRoot') || mainEl
  const ctrl = new AbortController()
  const { signal } = ctrl
  const r = parseRoute(path)

  const run = async () => {
    try {
      if (!r.sub) {
        await mountHome(host, { signal })
      } else if (r.sub === 'notice' || r.sub === 'free') {
        await mountBoardList(host, { tabId: r.sub, filterSeg: r.a, signal })
      } else if (r.sub === 'members') {
        host.innerHTML = '<div class="px-dv-wrap"><p class="px-dv-empty-line">프로필 및 역할을 불러오는 중입니다...</p></div>'
        await Promise.all([
          window.PX_LOAD.style('styles/division-members.css'),
          window.PX_DIVISION_MEMBERS ? Promise.resolve() : window.PX_LOAD.script('scripts/division-members.js'),
        ])
        if (signal.aborted) return
        await window.PX_DIVISION_MEMBERS.mount(host, { subtab: r.a || 'profiles', signal })
      } else if (r.sub === 'ideas') {
        await mountIdeas(host, { filterSeg: r.a, signal })
      } else if (r.sub === 'training') {
        await mountTraining(host, { filterSeg: r.a, signal })
      } else if (r.sub === 'games') {
        await mountGames(host, { filterSeg: r.a, signal })
      } else if (r.sub === 'post' && r.a) {
        await mountPostDetail(host, { postId: r.a, commentId: r.commentId, signal })
      } else if (r.sub === 'search') {
        await mountSearch(host, { query: r.a, signal })
      } else if (r.sub === 'studio' && r.a) {
        await mountStudio(host, { userId: r.a, signal })
      } else if (r.sub === 'me') {
        await mountMe(host, { subtab: r.a || 'games', signal })
      } else if (r.sub === 'write' || r.sub === 'edit') {
        host.innerHTML = '<div class="px-dv-wrap"><p class="px-dv-empty-line">편집기를 불러오는 중입니다...</p></div>'
        if (!window.PX_DIVISION_EDITOR) await window.PX_LOAD.script('scripts/division-editor.js')
        if (signal.aborted) return
        await window.PX_DIVISION_EDITOR.mount(host, { mode: r.sub, target: r.a, extra: r.b, signal })
      } else if (r.sub === 'admin') {
        host.innerHTML = '<div class="px-dv-wrap"><p class="px-dv-empty-line">운영 콘솔을 불러오는 중입니다...</p></div>'
        if (!window.PX_DIVISION_ADMIN) await window.PX_LOAD.script('scripts/division-admin.js')
        if (signal.aborted) return
        await window.PX_DIVISION_ADMIN.mount(host, { subtab: r.a || 'reviews', signal })
      } else {
        await mountHome(host, { signal })
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !signal.aborted) {
        host.innerHTML = `<div class="px-dv-wrap"><p class="px-dv-empty-line">${escHtml(err?.message || '화면을 불러오지 못했습니다.')}</p></div>`
      }
    }
  }

  void run()
  return () => {
    ctrl.abort()
    window.PXPop?.destroy?.('division')
  }
}

window.PX_DIVISION = {
  html,
  mount,
  mountBookmarks(host) {
    const ctrl = new AbortController()
    void mountBookmarksView(host, { signal: ctrl.signal })
    return () => ctrl.abort()
  },
}
