'use strict'
// Play-X Studio v6.0 퀘스트 맵 · 단일 마운트 뷰 스위처 · 9분야 현대 인터랙티브 탐색 패턴
// #topic 진입 시 지연 로드됩니다. window.PX_QUEST = { html, mount }
;(()=>{
const DEFAULT_COORDS_6=[[34,76],[70,65],[30,52],[68,40],[32,27],[66,16]]
const DEFAULT_COORDS_5=[[36,75],[69,62],[30,48],[68,33],[54,17]]
const DEFAULT_OPT_OFFSETS=[[78,56],[22,36],[78,24]]

const viewMemo=new Map()
const stepMemo=new Map()

function getScene(c,lp){
 const raw=window.PX_QUEST_SCENES?.[c.id]||null
 const steps=lp?.steps||[]
 const req=steps.filter(s=>!s.opt)
 const opt=steps.filter(s=>s.opt)
 const baseCoords=raw?.coordsDesktop?.length>=steps.length
  ?raw.coordsDesktop
  :steps.map((s,i)=>{
   if(!s.opt){
    const rIdx=req.indexOf(s)
    const table=req.length>=6?DEFAULT_COORDS_6:DEFAULT_COORDS_5
    return table[Math.min(rIdx,table.length-1)]||[50,76-rIdx*13]
   }
   const oIdx=opt.indexOf(s)
   return DEFAULT_OPT_OFFSETS[oIdx%DEFAULT_OPT_OFFSETS.length]||[76,42]
  })
 const mobCoords=raw?.coordsMobile?.length>=steps.length?raw.coordsMobile:baseCoords
 const metaByN=new Map((raw?.steps||[]).map(s=>[s.n,s]))
 return {
  theme:raw?.theme||{
   name:c.name+' 코스',
   subtitle:c.lead||'',
   nodeLabel:'단계',
   finishBadgeId:'clear-'+c.id,
   finishBadge:c.name+' 완주',
   finishTitle:c.name+' 완주',
   art:'images/quest-'+c.id+'.webp',
   layoutPattern:c.id==='platform'?'expandable-bento':c.id==='engine'?'coverflow':c.id==='frontend'?'dock-atlas':c.id==='design'||c.id==='mechanics'?'filmstrip':c.id==='art'?'masonry':c.id==='backend'||c.id==='deploy'?'hscroll':'split-quest'
  },
  coordsDesktop:baseCoords,
  coordsMobile:mobCoords,
  stepMeta:s=>{
   const m=metaByN.get(s.n)
   return {
    short:m?.short||s.title,
    quest:m?.quest||s.done,
    ask:m?.ask||s.done,
    badgeId:m?.badgeId||`${c.id}-${s.id}`,
    badge:m?.badge||s.title,
    cheer:m?.cheer||'단계를 완료해 회원 기록에 저장했어요.',
    icon:m?.icon||(s.opt?'sparkles':'flag')
   }
  }
 }
}

function defaultSelectedN(lp){
 if(!lp?.steps?.length)return 0
 const saved=stepMemo.get(lp.catId)
 if(saved!=null&&lp.steps.some(s=>s.n===saved))return saved
 const firstOpen=lp.required.find(s=>!s.doneState)
 return (firstOpen||lp.required[lp.required.length-1]||lp.steps[0]).n
}

function buildCurvePath(pts){
 if(pts.length<2)return ''
 let d=`M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
 for(let i=0;i<pts.length-1;i++){
  const [x1,y1]=pts[i],[x2,y2]=pts[i+1]
  const cy=(y1+y2)/2
  d+=` C ${x1.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
 }
 return d
}

function renderMissionCard(c,lp,scene,selectedN,env,isMobileSheet=false){
 const {esc,icon,link,item}=env
 const steps=lp.steps
 const idx=Math.max(0,steps.findIndex(s=>s.n===selectedN))
 const st=steps[idx]||steps[0]
 if(!st)return ''
 const meta=scene.stepMeta(st)
 const prev=steps[idx-1],next=steps[idx+1]
 const reqIdx=lp.required.findIndex(s=>s.n===st.n)
 const isDone=Boolean(st.doneState)
 const stepLabel=st.opt
  ?`보너스 단계 · ${meta.badge}`
  :`${reqIdx+1} / ${lp.required.length}단계 · ${isDone?'완료됨':st.locked?'앞 단계 필요':'도전 중'}`
 const kickerCls=isDone?' is-done':st.opt?' is-opt':''
 const reads=(st.go||[]).map(id=>item(id)).filter(Boolean)
const firstSentence=s=>{const t=String(s||'').trim();if(!t)return '';const m=t.match(/^.+?[.!?](?=\s|$)/);return m?m[0]:t}
 const readsHTML=reads.length?`<div class="${isMobileSheet?'':'px-q-card-reads-desktop'}">
  <p class="px-q-reads-title">이 단계에서 바로 여는 가이드 (${reads.length}편)</p>
  <div class="px-q-reads">${reads.map(o=>link('read/'+o.id,`<strong><span>${esc(o.name)}</span>${icon('arrow-right',15)}</strong><span>${esc(firstSentence(o.lead))}</span>`,'px-q-read-card')).join('')}</div>
 </div>`:''
 const lockNote=st.locked?'<p class="px-q-lock-note">앞 단계를 완료하면 이 단계를 체크할 수 있어요. 참고 글은 지금도 자유롭게 읽을 수 있습니다.</p>':''
 const cheerHTML=isDone?`<div class="px-q-cheer">${icon('trophy',18)}<span><b>${esc(meta.badge)}</b> · ${esc(meta.cheer)}</span></div>`:''
 const ctaLabel=isDone?`${meta.badge} 완료됨 (취소)`:`${meta.badge} 완료하기`
 const reviewBtn=lp.allDone&&!isMobileSheet
  ?`<button type="button" class="px-q-icon-btn" data-q-review="${esc(c.id)}">${icon('refresh-cw',15)}<span>오늘 복습 기록</span></button>`:''
 const resetBtn=(lp.done||lp.optDone)&&!isMobileSheet
  ?`<button type="button" class="px-q-icon-btn" data-q-reset="${esc(c.id)}">${icon('rotate-ccw',15)}<span>초기화</span></button>`:''

 return `<article class="px-q-card${isMobileSheet?'':' is-enter'}" data-q-mission-n="${st.n}">
  <div class="px-q-card-head">
   <div>
    <span class="px-q-kicker${kickerCls}">${icon(isDone?'circle-check':meta.icon,14)}<span>${esc(stepLabel)}</span></span>
    <h2>${esc(st.title)}</h2>
   </div>
   ${isMobileSheet?'':`<div class="px-q-step-nav">
    <button type="button" class="px-q-icon-btn" data-q-select="${prev?prev.n:''}" aria-label="이전 단계" ${prev?'':'disabled'}>${icon('chevron-left',16)}<span>이전</span></button>
    <button type="button" class="px-q-icon-btn" data-q-select="${next?next.n:''}" aria-label="다음 단계" ${next?'':'disabled'}><span>다음</span>${icon('chevron-right',16)}</button>
   </div>`}
  </div>
  <p class="px-q-quest-text">${esc(meta.quest)}</p>
  <div class="px-q-check-box">
   <span class="px-q-check-head">${icon('circle-check',15)}<span>완료 확인 기준 (예 / 아니요)</span></span>
   <p class="px-q-check-ask">${esc(meta.ask)}</p>
   ${meta.ask!==st.done?`<p class="px-q-check-done">${esc(st.done)}</p>`:''}
  </div>
  ${cheerHTML}
  ${lockNote}
  ${readsHTML}
  <div class="px-q-actions">
   <button type="button" class="px-q-cta${isDone?' is-done':''}" data-q-toggle="${st.n}" ${st.locked?'disabled':''} aria-pressed="${isDone}">
    ${icon(isDone?'check':'flag',16)}<span>${esc(ctaLabel)}</span>
   </button>
   <div class="px-q-sub-actions">
    ${!isMobileSheet&&reads.length?`<button type="button" class="px-q-icon-btn px-q-mobile-only" data-q-open-sheet>${icon('book-open-text',15)}<span>관련 글 ${reads.length}편 보기</span></button>`:''}
    ${reviewBtn}${resetBtn}
   </div>
  </div>
 </article>`
}

function renderPatternPanel(c,env){
 const {esc,icon,link,allSubs,members,image,ART}=env
 const subs=allSubs(c.id),all=members(c.id)
 if(!subs.length||c.id==='basics')return ''

 // platform: 가로 확장형 아코디언 카드 (6대 전달 형식)
 if(c.id==='platform'){
  return `<section class="px-pat-section" aria-label="전달 형식 비교">
   <div class="px-pat-head"><h2>6가지 전달 형식 · 눌러서 펼치기</h2><span>한 번에 한 형식씩 펼쳐 대표 도구와 적용 상황을 비교해요.</span></div>
   <div class="px-hacc" data-hacc>${subs.map((name,i)=>{
    const [slug,,about,guide]=c.subs[i]
    const items=all.filter(o=>o.sub===name)
    const open=i===0
    return `<div class="px-hacc-card${open?' is-open':''}" role="button" tabindex="0" aria-expanded="${open}" data-hacc-item="${i}">
     <div>
      <div class="px-hacc-num">0${i+1}</div>
      <div class="px-hacc-title">${esc(name)}</div>
      <div class="px-hacc-body">
       <p>${esc(about)}</p>
       <div class="px-hacc-when">${esc(guide)}</div>
       <div class="px-hacc-links">${items.map(o=>link('read/'+o.id,`${esc(o.name)}${icon('arrow-right',13)}`,'px-hacc-link')).join('')}</div>
      </div>
     </div>
     <div class="px-hacc-hint">${items.length}편 · 눌러서 보기</div>
    </div>`
   }).join('')}</div>
  </section>`
 }

 // engine: 3D Cover Flow 캐러셀
 if(c.id==='engine'){
  return `<section class="px-pat-section" aria-label="엔진 갈래 커버플로우">
   <div class="px-pat-head"><h2>6가지 도구 갈래 · 커버플로우 탐색</h2><span>가운데 카드를 중심으로 양옆 갈래를 넘겨 보며 선택해요.</span></div>
   <div class="px-cf-wrap" data-cf-wrap>
    <div class="px-cf-stage" data-cf-stage>${subs.map((name,i)=>{
     const [,,about,guide]=c.subs[i]
     const items=all.filter(o=>o.sub===name)
     return `<div class="px-cf-card" data-cf-card="${i}" tabindex="0" aria-current="${i===0}">
      <div>
       <div class="px-hacc-num">0${i+1} · ${items.length}편</div>
       <h3>${esc(name)}</h3>
       <p>${esc(about)}</p>
      </div>
      <div class="px-hacc-links">${items.slice(0,4).map(o=>link('read/'+o.id,esc(o.name),'px-hacc-link')).join('')}</div>
     </div>`
    }).join('')}</div>
    <div class="px-cf-controls">
     <button type="button" class="px-q-icon-btn" data-cf-step="-1" aria-label="이전 갈래">${icon('chevron-left',16)}<span>이전</span></button>
     <span class="px-q-stat-pill" data-cf-counter>1 / ${subs.length}</span>
     <button type="button" class="px-q-icon-btn" data-cf-step="1" aria-label="다음 갈래"><span>다음</span>${icon('chevron-right',16)}</button>
    </div>
   </div>
  </section>`
 }

 // frontend: macOS Dock 바 + UI 화면 도감(176종) 직결
 if(c.id==='frontend'){
  return `<section class="px-pat-section" aria-label="프런트엔드 빠른 도구 독">
   <div class="px-pat-head"><h2>프런트엔드 도구 독 & 화면 도감</h2><span>필요한 화면 영역이나 176종 실물 화면 도감으로 바로 이동해요.</span></div>
   <div class="px-dock-bar" data-px-dock>
    ${link('ui',`${icon('sparkles',17)}<span>화면 도감 176종 열기</span>`,'px-dock-item is-atlas')}
    ${subs.map((name,i)=>{
     const [slug,,, ,mark]=c.subs[i]
     return link('topic/frontend/'+slug,`${icon(mark||'panels-top-left',17)}<span>${esc(name)}</span>`,'px-dock-item')
    }).join('')}
   </div>
  </section>`
 }

 // design / mechanics: 필름스트립 장면 선택
 if(c.id==='design'||c.id==='mechanics'){
  const featured=all.filter(o=>o.en||ART[o.id]).slice(0,8)
  const list=featured.length>=3?featured:all.slice(0,6)
  const first=list[0]
  return `<section class="px-pat-section" aria-label="장면 필름스트립">
   <div class="px-pat-head"><h2>${c.id==='design'?'장르·시점 필름스트립':'핵심 기능 필름스트립'}</h2><span>아래 띠에서 원하는 주제를 눌러 핵심 설명과 본문을 바로 확인해요.</span></div>
   <div class="px-fs-wrap" data-fs-wrap>
    <div class="px-fs-stage" data-fs-stage>
     ${ART[first.id]?`<div class="px-fs-media">${image(first.id,first.name+' 장면')}</div>`:''}
     <div>
      <div class="px-hacc-num">${esc(first.sub)}</div>
      <h3 class="px-fs-title">${esc(first.name)}</h3>
      <p class="px-fs-lead">${esc(first.lead||'')}</p>
      ${link('read/'+first.id,`<span>자세히 읽기</span>${icon('arrow-right',15)}`,'px-hacc-link')}
     </div>
    </div>
    <div class="px-fs-strip" role="tablist" aria-label="장면 선택">${list.map((o,i)=>`<button type="button" role="tab" class="px-fs-thumb" aria-selected="${i===0}" data-fs-pick="${esc(o.id)}">${esc(o.name)}</button>`).join('')}</div>
   </div>
  </section>`
 }

 // art: 메이슨리 다열 카드
 if(c.id==='art'){
  return `<section class="px-pat-section" aria-label="자료와 표현 메이슨리">
   <div class="px-pat-head"><h2>그림·모델·소리 한눈에 보기</h2><span>비율이 다른 제작 영역을 빈틈없이 모아 바로 들어가요.</span></div>
   <div class="px-masonry-grid">${subs.map((name,i)=>{
    const [,,about]=c.subs[i]
    const items=all.filter(o=>o.sub===name)
    return `<article class="px-masonry-item">
     <div class="px-hacc-num">${items.length}편</div>
     <h3>${esc(name)}</h3>
     <p>${esc(about)}</p>
     <div class="px-hacc-links">${items.map(o=>link('read/'+o.id,esc(o.name),'px-hacc-link')).join('')}</div>
    </article>`
   }).join('')}</div>
  </section>`
 }

 // backend / deploy: 호라이즌탈 스크롤 스냅
 return `<section class="px-pat-section" aria-label="단계별 범위 가로 탐색">
  <div class="px-pat-head"><h2>${c.id==='backend'?'저장 범위 단계별 탐색':'배포 방식 단계별 탐색'}</h2><span>카드를 옆으로 넘기며 필요한 운영 범위를 비교해요.</span></div>
  <div class="px-hsnap-track">${subs.map((name,i)=>{
   const [,,about,guide]=c.subs[i]
   const items=all.filter(o=>o.sub===name)
   return `<article class="px-hsnap-card">
    <div>
     <div class="px-hacc-num">0${i+1} · ${items.length}편</div>
     <h3>${esc(name)}</h3>
     <p>${esc(about)}</p>
    </div>
    <div class="px-hacc-links">${items.slice(0,4).map(o=>link('read/'+o.id,esc(o.name),'px-hacc-link')).join('')}</div>
   </article>`
  }).join('')}</div>
 </section>`
}

function renderJourneyView(c,lp,scene,selectedN,env){
 const {esc,icon}=env
 const pct=lp.total?Math.round((lp.done/lp.total)*100):0
 const streak=window.PX_LEARNING_PATH?.getStreak?.()||{run:0,best:0}
 const firstOpen=lp.required.find(s=>!s.doneState)
 const lastReq=lp.required[lp.required.length-1]

 const mapHTML=`<div class="px-q-map-card" data-q-map-card>
  <div class="px-q-map-top">
   <span class="px-q-map-pill">${icon(streak.run>0?'zap':'compass',14)}<span>${streak.run>0?`연속 학습 ${streak.run}일차`:esc(scene.theme.name)}</span></span>
   <span class="px-q-map-pct" data-q-pct>${pct}% 완주</span>
  </div>
  <div class="px-q-map-stage" data-q-stage>
   <img class="px-q-map-img" src="${esc(scene.theme.art)}" alt="" width="720" height="960" loading="eager" decoding="async">
   <svg class="px-q-map-svg" data-q-svg aria-hidden="true" focusable="false">
    <path class="px-q-trail-base" data-q-trail-base></path>
    <g data-q-trail-opts></g>
    <path class="px-q-trail-fill" data-q-trail-fill pathLength="1"></path>
   </svg>
   <div class="px-q-nodes" data-q-nodes role="group" aria-label="${esc(c.name)} 퀘스트 단계 지도">${lp.steps.map((st,i)=>{
    const meta=scene.stepMeta(st)
    const isDone=Boolean(st.doneState)
    const isCur=firstOpen&&st.n===firstOpen.n
    const isSummit=lastReq&&st.n===lastReq.n
    const isSel=st.n===selectedN
    const cls=['px-q-node',isDone?'is-done':'',isCur?'is-current':'',isSummit?'is-summit':'',st.opt?'is-opt':'',isSel?'is-selected':''].filter(Boolean).join(' ')
    const numTxt=isDone?icon('check',20):isSummit?icon('trophy',19):st.opt?icon('sparkles',17):String(lp.required.findIndex(r=>r.n===st.n)+1)
    const stateTxt=isDone?'완료':isCur?'현재 도전':st.locked?'잠김':st.opt?'보너스':'진행 가능'
    return `<button type="button" class="${cls}" data-q-node="${st.n}" aria-pressed="${isSel}"${isCur?' aria-current="step"':''} aria-label="${esc(meta.short)} (${stateTxt})">
     ${isCur?'<span class="px-q-here">지금 도전</span>':''}
     <span class="px-q-orb">${numTxt}</span>
     <span class="px-q-label">${esc(meta.short)}</span>
    </button>`
   }).join('')}</div>
   <div class="px-q-map-foot">
    <div>
     <div class="px-q-map-theme">${esc(scene.theme.name)}</div>
     <div class="px-q-map-count" data-q-count>${lp.done} / ${lp.total}<small>필수 단계 돌파</small></div>
    </div>
    <div class="px-q-mini-badges" aria-label="획득한 단계 배지">${lp.required.map(st=>{
     const meta=scene.stepMeta(st)
     const isDone=Boolean(st.doneState)
     return `<span class="px-q-mini-badge${isDone?' is-earned':''}" title="${esc(meta.badge)}">${icon(isDone?'check':meta.icon,14)}</span>`
    }).join('')}</div>
   </div>
  </div>
 </div>`

 return `<div class="px-q-split">
  ${mapHTML}
  <div class="px-q-stage" data-q-stage-host>${renderMissionCard(c,lp,scene,selectedN,env,false)}</div>
 </div>${renderPatternPanel(c,env)}`
}

function renderLibraryView(c,activeGroup,env){
 const {esc,icon,link,allSubs,members,topicRow,image,rowFact,conceptIds}=env
 const subs=allSubs(c.id),all=members(c.id),steps=c.steps,numbered=steps||c.id==='deploy'
 const tabs=`<nav class="px-step-rail px-fold-tabs" aria-label="묶음별 이동">${['전체',...subs].map((t,i)=>{
  const slug=i?c.subs[i-1][0]:''
  const count=i?all.filter(o=>o.sub===t).length:all.length
  return link('topic/'+c.id+(slug?'/'+slug:''),`${i&&numbered?`<span class="px-sr-num">${i}</span>`:''}<span>${esc(t)}</span><small>${count}</small>`,activeGroup===i?'chosen':'')
 }).join('')}<button type="button" class="px-tabs-toggle" aria-expanded="false" data-tabs-toggle>전체 주제 펼치기</button></nav>`

 const bands=subs.map((s,i)=>{
  if(activeGroup&&i!==activeGroup-1)return ''
  const subset=all.filter(o=>o.sub===s)
  const [,,about,guide,mark]=c.subs[i]
  const live=steps?0:subset.filter(o=>o.demo||conceptIds.includes(o.id)).length
  const scenes=subset[0].en?`<div class="genregrid">${subset.map(o=>link('read/'+o.id,`<div>${image(o.id,o.name+' 원리 시연 정지 화면')}<span>${icon('play',14)} 0:08</span></div><h3>${o.name} <small>${o.en}</small></h3>${rowFact(o)}`)).join('')}</div><p class="fine">원리 시연 정지 화면 · Canvas 2D · Play-X Studio · 2026.12.21</p>`:''
  return `<section class="px-step-band${activeGroup?' is-single':''}">
   <div class="px-step-spine" aria-hidden="true">
    <span class="px-spine-num">${numbered?i+1:icon(mark,15)}</span>
    <span class="px-spine-line"></span>
   </div>
   <div class="px-step-grid${scenes?' is-scenes':''}">
    <div class="px-step-info">
     <div class="px-step-kicker">${numbered?icon(mark,15):''}<span>${steps?`${i+1}단계 · `:''}${subset.length}편${live?` · 시연 ${live}편`:''}</span></div>
     <h2>${esc(s)}</h2>
     <p class="px-step-about">${esc(about)}</p>
     <p class="px-step-gate${steps?'':' is-when'}">${icon(steps?'circle-check':'compass',16)}<span><b>${steps?'다음 단계 기준':'이럴 때 봅니다'}</b>${esc(guide)}</span></p>
    </div>
    ${scenes?`<div class="px-step-scenes">${scenes}</div>`:`<div class="px-step-rows">${subset.map((o,j)=>topicRow(o,`${i+1}.${j+1}`,steps)).join('')}</div>`}
   </div>
  </section>`
 }).join('')
 return `${tabs}<div class="px-step-flow">${bands}</div>`
}

function resolveInitialView(c,activeGroup,env){
 if(activeGroup)return 'library'
 const prev=viewMemo.get(c.id)
 if(prev&&['journey','library','help','glossary'].includes(prev))return prev
 return 'journey'
}

function html(c,group,env){
 const {esc,icon,link,members,PAIRS,item,renderEntryBox,renderTopicGlossary,pageIntro}=env
 const activeGroup=+group||0
 const all=members(c.id)
 const lp=window.PX_LEARNING_PATH?.get?.(c.id)
 if(!lp||!lp.steps?.length)return ''
 const scene=getScene(c,lp)
 const activeView=resolveInitialView(c,activeGroup,env)
 const selectedN=defaultSelectedN(lp)
 const pair=c.steps?-1:PAIRS.findIndex(([,ids])=>ids.some(i=>item(i).cat===c.id))
 const hasHelp=Boolean(renderEntryBox(c))
 const hasGloss=Boolean(c.easyTerms?.length)
 const streak=window.PX_LEARNING_PATH?.getStreak?.()||{run:0}
 const signedIn=Boolean(window.PXAccount?.get?.().signedIn)
 const checked=c.checked?`<p class="px-topic-checked">${icon('clock-3',15)}<span><b>무료 한도와 요금 확인일</b> ${c.checked[0]===c.checked[1]?c.checked[0]:c.checked.join(' ~ ')} · 학기를 시작하기 전에 각 글의 공식 문서에서 다시 확인합니다.</span></p>`:''

 let body=''
 if(activeView==='journey')body=renderJourneyView(c,lp,scene,selectedN,env)
 else if(activeView==='library')body=renderLibraryView(c,activeGroup,env)
 else if(activeView==='help')body=renderEntryBox(c)
 else if(activeView==='glossary')body=renderTopicGlossary(c)

 return `<div class="category px-step-cat px-quest-page" data-quest-cat="${esc(c.id)}" data-quest-view="${activeView}" data-quest-group="${activeGroup}">
  ${pageIntro(c.name,c.lead,pair===-1?'':link('compare/'+pair,icon('columns-2',17)+'비교하기','soft'))}
  <div class="px-q-headbar">
   <div class="px-q-views" role="tablist" aria-label="${esc(c.name)} 보기 전환">
    <button type="button" role="tab" class="px-q-tab" data-q-view="journey" aria-selected="${activeView==='journey'}">${icon('route',15)}<span>내 여정</span><small>${lp.done}/${lp.total}</small></button>
    <button type="button" role="tab" class="px-q-tab" data-q-view="library" aria-selected="${activeView==='library'}">${icon('list',15)}<span>전체 글</span><small>${all.length}</small></button>
    ${hasHelp?`<button type="button" role="tab" class="px-q-tab" data-q-view="help" aria-selected="${activeView==='help'}">${icon(c.steps?'stethoscope':'compass',15)}<span>${c.steps?'막힌 증상':'상황별 찾기'}</span></button>`:''}
    ${hasGloss?`<button type="button" role="tab" class="px-q-tab" data-q-view="glossary" aria-selected="${activeView==='glossary'}">${icon('library-big',15)}<span>핵심 용어</span><small>${c.easyTerms.length}</small></button>`:''}
   </div>
   <div class="px-q-stats">
    <span class="px-q-stat-pill${lp.allDone?' is-done':''}" data-q-head-progress>${icon(lp.allDone?'circle-check':'target',13)}<span>필수 ${lp.done}/${lp.total}</span></span>
    ${streak.run>0?`<span class="px-q-stat-pill is-streak">${icon('zap',13)}<span>연속 ${streak.run}일</span></span>`:''}
    <span class="px-q-stat-pill${signedIn?' is-sync':''}">${icon(signedIn?'shield-check':'hard-drive',13)}<span>${signedIn?'계정 DB 저장':'이 기기 저장'}</span></span>
   </div>
  </div>
  ${checked}
  <div class="px-q-active-view" data-q-active-view>${body}</div>
  <div class="px-q-sheet-scrim" data-q-sheet-scrim hidden>
   <div class="px-q-sheet" role="dialog" aria-modal="true" aria-labelledby="pxQuestSheetTitle" data-q-sheet>
    <div class="px-q-sheet-head">
     <h2 id="pxQuestSheetTitle">단계 상세와 관련 글</h2>
     <button type="button" class="px-q-icon-btn" data-q-close-sheet aria-label="상세 창 닫기">${icon('x',16)}<span>닫기</span></button>
    </div>
    <div data-q-sheet-body></div>
   </div>
  </div>
 </div>`
}

function mount(root,c,group,env){
 const host=root.querySelector('[data-quest-cat]')
 if(!host)return ()=>{}
 const ac=new AbortController()
 const {signal}=ac
 const activeGroup=+group||0
 let activeView=host.dataset.questView||'journey'
 let lp=window.PX_LEARNING_PATH?.get?.(c.id)
 if(!lp)return ()=>{}
 let scene=getScene(c,lp)
 let selectedN=defaultSelectedN(lp)
 let ro=null,sheetTrigger=null
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const narrowStage=matchMedia('(max-width: 767px)')

 const layoutMap=()=>{
  const stage=host.querySelector('[data-q-stage]')
  const svg=host.querySelector('[data-q-svg]')
  const basePath=host.querySelector('[data-q-trail-base]')
  const fillPath=host.querySelector('[data-q-trail-fill]')
  const optGroup=host.querySelector('[data-q-trail-opts]')
  if(!stage||!svg||!basePath||!fillPath)return
  const rect=stage.getBoundingClientRect()
  const w=Math.max(240,Math.round(rect.width)),h=Math.max(280,Math.round(rect.height))
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`)
  const coords=narrowStage.matches?scene.coordsMobile:scene.coordsDesktop
  const reqPts=[],nodePos=new Map()
  const topSafe=Math.max(76,Math.round(h*0.18)),botSafe=Math.min(h-122,Math.round(h*0.76))
  lp.steps.forEach((st,i)=>{
   const [nx,ny]=coords[i]||[50,50]
   const px=Math.max(44,Math.min(w-44,(nx/100)*w))
   const py=Math.max(topSafe,Math.min(botSafe,(ny/100)*h))
   nodePos.set(st.n,[px,py])
   if(!st.opt)reqPts.push([px,py])
   const btn=host.querySelector(`[data-q-node="${st.n}"]`)
   if(btn){btn.style.left=px+'px';btn.style.top=py+'px'}
  })
  const d=buildCurvePath(reqPts)
  basePath.setAttribute('d',d)
  fillPath.setAttribute('d',d)
  const ratio=lp.total<=1?(lp.done?1:0):Math.min(1,lp.done/lp.total)
  fillPath.style.strokeDasharray='1'
  fillPath.style.strokeDashoffset=String(1-(lp.done?Math.max(0.08,ratio):0))
  if(optGroup){
   const optPaths=[]
   lp.steps.filter(s=>s.opt).forEach(st=>{
    const p=nodePos.get(st.n)
    if(!p||!reqPts.length)return
    let nearest=reqPts[0],bestD=Infinity
    for(const rp of reqPts){
     const dist=Math.hypot(rp[0]-p[0],rp[1]-p[1])
     if(dist<bestD){bestD=dist;nearest=rp}
    }
    optPaths.push(`<path class="px-q-trail-opt" d="M ${nearest[0].toFixed(1)} ${nearest[1].toFixed(1)} Q ${((nearest[0]+p[0])/2).toFixed(1)} ${nearest[1].toFixed(1)}, ${p[0].toFixed(1)} ${p[1].toFixed(1)}"/>`)
   })
   optGroup.innerHTML=optPaths.join('')
  }
 }

 const bindPatternWidgets=()=>{
  // Cover Flow 초기 위치 계산
  const cfWrap=host.querySelector('[data-cf-wrap]')
  if(cfWrap){
   const cards=[...cfWrap.querySelectorAll('[data-cf-card]')]
   const counter=cfWrap.querySelector('[data-cf-counter]')
   let idx=0
   const applyCF=()=>{
    const isNarrow=narrowStage.matches
    cards.forEach((el,i)=>{
     const off=i-idx,abs=Math.abs(off)
     const tx=off*(isNarrow?140:170)
     const sc=off===0?1:Math.max(0.76,1-abs*0.14)
     const ry=reduced.matches||off===0?0:(off<0?28:-28)
     const op=abs>2?0:Math.max(0.32,1-abs*0.32)
     el.style.zIndex=String(10-abs)
     el.style.opacity=String(op)
     el.style.transform=`translate3d(${tx}px, 0, 0) rotateY(${ry}deg) scale(${sc})`
     el.style.pointerEvents=abs>1?'none':'auto'
     el.setAttribute('aria-current',String(off===0))
    })
    if(counter)counter.textContent=`${idx+1} / ${cards.length}`
   }
   applyCF()
   cfWrap.addEventListener('click',e=>{
    const step=e.target.closest('[data-cf-step]')
    if(step){idx=(idx+Number(step.dataset.cfStep)+cards.length)%cards.length;applyCF();return}
    const card=e.target.closest('[data-cf-card]')
    if(card&&!e.target.closest('a')){idx=Number(card.dataset.cfCard);applyCF()}
   },{signal})
   cfWrap.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'){e.preventDefault();idx=(idx+1)%cards.length;applyCF()}
    else if(e.key==='ArrowLeft'){e.preventDefault();idx=(idx-1+cards.length)%cards.length;applyCF()}
   },{signal})
  }

  // Dock Magnification (정밀 포인터 + 모션 비축소 시에만)
  const dock=host.querySelector('[data-px-dock]')
  if(dock&&matchMedia('(pointer: fine)').matches&&!reduced.matches){
   const items=[...dock.querySelectorAll('.px-dock-item')]
   dock.addEventListener('pointermove',e=>{
    items.forEach(it=>{
     const r=it.getBoundingClientRect()
     const dist=Math.abs(e.clientX-(r.left+r.width/2))
     const sc=1+Math.max(0,1-dist/130)*0.16
     const lift=(sc-1)*18
     it.style.transform=`translate3d(0, -${lift.toFixed(1)}px, 0) scale(${sc.toFixed(3)})`
    })
   },{signal})
   dock.addEventListener('pointerleave',()=>{
    items.forEach(it=>{it.style.transform='translate3d(0, 0, 0) scale(1)'})
   },{signal})
  }
 }

 const mountActiveView=()=>{
  ro?.disconnect();ro=null
  const box=host.querySelector('[data-q-active-view]')
  if(!box)return
  lp=window.PX_LEARNING_PATH?.get?.(c.id)||lp
  scene=getScene(c,lp)
  if(activeView==='journey'){
   box.innerHTML=renderJourneyView(c,lp,scene,selectedN,env)
   env.fixGuideLinks?.(box)
   layoutMap()
   const stage=host.querySelector('[data-q-stage]')
   if(stage&&typeof ResizeObserver==='function'){
    ro=new ResizeObserver(()=>layoutMap())
    ro.observe(stage)
   }
   bindPatternWidgets()
  }else if(activeView==='library'){
   box.innerHTML=renderLibraryView(c,activeGroup,env)
   env.fixGuideLinks?.(box)
   env.mountFoldTabs?.(box)
  }else if(activeView==='help'){
   box.innerHTML=env.renderEntryBox(c)
   env.fixGuideLinks?.(box)
   env.mountEntryBox?.(box,c)
  }else if(activeView==='glossary'){
   box.innerHTML=env.renderTopicGlossary(c)
   env.fixGuideLinks?.(box)
  }
  host.dataset.questView=activeView
  host.querySelectorAll('[data-q-view]').forEach(btn=>{
   btn.setAttribute('aria-selected',String(btn.dataset.qView===activeView))
   if(btn.dataset.qView==='journey'){
    const sm=btn.querySelector('small')
    if(sm)sm.textContent=`${lp.done}/${lp.total}`
   }
  })
  const hp=host.querySelector('[data-q-head-progress]')
  if(hp){
   hp.classList.toggle('is-done',lp.allDone)
   const sp=hp.querySelector('span')
   if(sp)sp.textContent=`필수 ${lp.done}/${lp.total}`
  }
 }

 const openSheet=(trigger)=>{
  const scrim=host.querySelector('[data-q-sheet-scrim]')
  const body=host.querySelector('[data-q-sheet-body]')
  if(!scrim||!body)return
  sheetTrigger=trigger||document.activeElement
  body.innerHTML=renderMissionCard(c,lp,scene,selectedN,env,true)
  env.fixGuideLinks?.(body)
  scrim.hidden=false
  scrim.querySelector('[data-q-close-sheet]')?.focus({preventScroll:true})
 }
 const closeSheet=()=>{
  const scrim=host.querySelector('[data-q-sheet-scrim]')
  if(!scrim||scrim.hidden)return
  scrim.hidden=true
  sheetTrigger?.focus?.({preventScroll:true})
  sheetTrigger=null
 }

 host.addEventListener('click',e=>{
  const vBtn=e.target.closest('[data-q-view]')
  if(vBtn){
   const nextV=vBtn.dataset.qView
   if(nextV!==activeView){
    activeView=nextV
    viewMemo.set(c.id,activeView)
    mountActiveView()
   }
   return
  }
  const nBtn=e.target.closest('[data-q-node],[data-q-select]')
  if(nBtn&&!nBtn.disabled){
   const rawN=nBtn.dataset.qNode??nBtn.dataset.qSelect
   if(rawN==='')return
   selectedN=Number(rawN)
   stepMemo.set(c.id,selectedN)
   const stageHost=host.querySelector('[data-q-stage-host]')
   if(stageHost){
    stageHost.innerHTML=renderMissionCard(c,lp,scene,selectedN,env,false)
    env.fixGuideLinks?.(stageHost)
   }
   host.querySelectorAll('[data-q-node]').forEach(el=>{
    const on=Number(el.dataset.qNode)===selectedN
    el.classList.toggle('is-selected',on)
    el.setAttribute('aria-pressed',String(on))
   })
   return
  }
  const tBtn=e.target.closest('[data-q-toggle]')
  if(tBtn&&!tBtn.disabled){
   const n=Number(tBtn.dataset.qToggle)
   const targetStep=lp.steps.find(s=>s.n===n)
   if(targetStep?.locked){env.say?.('앞 단계를 먼저 완료해 주세요.');return}
   const prevDone=Boolean(targetStep?.doneState)
   window.PX_LEARNING_PATH?.toggle?.(c.id,n)
   lp=window.PX_LEARNING_PATH.get(c.id)
   const nowStep=lp.steps.find(s=>s.n===n)
   if(!prevDone&&nowStep?.doneState){
    const meta=scene.stepMeta(nowStep||{n,title:''})
    env.say?.(`${meta.badge} 완료! 회원 기록에 저장했어요.`)
    const nextOpen=lp.required.find(s=>!s.doneState)
    if(nextOpen)selectedN=nextOpen.n
   }else if(prevDone&&!nowStep?.doneState){
    env.say?.('단계 완료를 취소했어요.')
   }
   stepMemo.set(c.id,selectedN)
   closeSheet()
   mountActiveView()
   return
  }
  const rBtn=e.target.closest('[data-q-review]')
  if(rBtn){
   window.PX_LEARNING_PATH?.recordReview?.(c.id)
   env.say?.('오늘 복습을 기록했어요!')
   mountActiveView()
   return
  }
  const rstBtn=e.target.closest('[data-q-reset]')
  if(rstBtn){
   window.PX_LEARNING_PATH?.reset?.(c.id)
   lp=window.PX_LEARNING_PATH.get(c.id)
   selectedN=defaultSelectedN(lp)
   stepMemo.set(c.id,selectedN)
   env.say?.('이 분야의 퀘스트 진행을 초기화했어요.')
   mountActiveView()
   return
  }
  const openBtn=e.target.closest('[data-q-open-sheet]')
  if(openBtn){openSheet(openBtn);return}
  if(e.target.closest('[data-q-close-sheet]')||e.target.matches('[data-q-sheet-scrim]')){closeSheet();return}

  // Horizontal Accordion
  const hItem=e.target.closest('[data-hacc-item]')
  if(hItem&&!e.target.closest('a')){
   const parent=hItem.parentElement
   parent?.querySelectorAll('[data-hacc-item]').forEach(el=>{
    const on=el===hItem
    el.classList.toggle('is-open',on)
    el.setAttribute('aria-expanded',String(on))
   })
   return
  }
  // Filmstrip pick
  const fsBtn=e.target.closest('[data-fs-pick]')
  if(fsBtn){
   const o=env.item(fsBtn.dataset.fsPick)
   const stage=host.querySelector('[data-fs-stage]')
   if(o&&stage){
    stage.innerHTML=`${env.ART[o.id]?`<div class="px-fs-media">${env.image(o.id,o.name+' 장면')}</div>`:''}<div><div class="px-hacc-num">${env.esc(o.sub)}</div><h3 class="px-fs-title">${env.esc(o.name)}</h3><p class="px-fs-lead">${env.esc(o.lead||'')}</p>${env.link('read/'+o.id,`<span>자세히 읽기</span>${env.icon('arrow-right',15)}`,'px-hacc-link')}</div>`
    env.fixGuideLinks?.(stage)
    fsBtn.parentElement?.querySelectorAll('[data-fs-pick]').forEach(b=>b.setAttribute('aria-selected',String(b===fsBtn)))
   }
  }
 },{signal})

 // Keyboard navigation for quest map nodes, accordion, and sheet focus trap
 host.addEventListener('keydown',e=>{
  const scrim=host.querySelector('[data-q-sheet-scrim]')
  if(scrim&&!scrim.hidden){
   if(e.key==='Escape'){e.preventDefault();closeSheet();return}
   if(e.key==='Tab'){
    const focusables=[...scrim.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    if(focusables.length){
     const first=focusables[0],last=focusables[focusables.length-1]
     if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
     else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
   }
   return
  }
  const node=e.target.closest('[data-q-node]')
  if(node){
   const nodes=[...host.querySelectorAll('[data-q-node]')]
   const idx=nodes.indexOf(node)
   let nextIdx=-1
   if(e.key==='ArrowUp'||e.key==='ArrowRight')nextIdx=Math.min(nodes.length-1,idx+1)
   else if(e.key==='ArrowDown'||e.key==='ArrowLeft')nextIdx=Math.max(0,idx-1)
   else if(e.key==='Home')nextIdx=0
   else if(e.key==='End')nextIdx=nodes.length-1
   if(nextIdx>=0&&nextIdx!==idx){
    e.preventDefault()
    nodes[nextIdx].focus()
    nodes[nextIdx].click()
   }
   return
  }
  const hItem=e.target.closest('[data-hacc-item]')
  if(hItem&&(e.key==='Enter'||e.key===' ')){e.preventDefault();hItem.click()}
 },{signal})

 const onSync=()=>{
  lp=window.PX_LEARNING_PATH?.get?.(c.id)||lp
  mountActiveView()
 }
 window.addEventListener('px:lp-change',onSync,{signal})
 window.addEventListener('px:quest-change',onSync,{signal})

 if(activeView==='journey'){
  layoutMap()
  const stage=host.querySelector('[data-q-stage]')
  if(stage&&typeof ResizeObserver==='function'){
   ro=new ResizeObserver(()=>layoutMap())
   ro.observe(stage)
  }
  bindPatternWidgets()
 }else if(activeView==='library'){
  env.mountFoldTabs?.(host)
 }else if(activeView==='help'){
  env.mountEntryBox?.(host,c)
 }

 return ()=>{
  ac.abort()
  ro?.disconnect()
 }
}

window.PX_QUEST={html,mount}
})()
