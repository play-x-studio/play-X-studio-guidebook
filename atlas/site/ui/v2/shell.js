'use strict'
// 브레드크럼 · 현재 수준 표시 · 모바일 4탭 · WAAPI 스택 전환 · 가로 스냅 레일
const LEVEL_LABELS={beginner:'초보자',intermediate:'중급자',expert:'전문가'}
let currentPanelAnim=null,lastNavIndex=null

function getLevel(){
 const lv=window.PXAccount?.get?.().level
 return lv&&Object.hasOwn(LEVEL_LABELS,lv)?lv:'expert'
}
const shouldShowGate=()=>false

function mergeHistoryState(patch){
 const prev=history.state&&typeof history.state==='object'?history.state:{}
 try{history.replaceState({...prev,...patch},'')}catch{}
}

function levelSwitcherHTML(){
 const lv=getLevel()
 return `<div class="px-level-wrap"><span class="px-level-chip is-static" data-current-level><span>수준: ${esc(LEVEL_LABELS[lv]||'전문가')}</span></span></div>`
}

function closeLevelPopover(){}

function breadcrumbHTML(key,c,o,sub){
 const parts=[['home','홈']]
 if(o){
  if(o.archived){
   parts.push(['contents','전체 목차'],['',o.name])
  }else{
   const g=cat(o.cat)
   if(g)parts.push(['topic/'+g.id,g.name])
   if(g&&o.slug&&o.sub)parts.push(['topic/'+g.id+'/'+o.slug,o.sub])
   parts.push(['',o.name])
  }
 }else if(c){
  parts.push(['topic/'+c.id,c.name])
  const section=c.subs[sub-1]
  if(section)parts.push(['',section[1]])
 }else if(key==='compare'){
  const n=Number((location.hash.split('/')[1])||0)
  const fam=PAIRS[n]||PAIRS[0]
  parts.push(['compare','도구 비교'],['',fam[0]])
 }else if(key==='recommend'){
  const ch=CHOICES[rankIndex(location.hash.split('/')[1])]
  parts.push(['recommend/0',shell.recommend],['',ch[0]])
 }else if(key==='errors'){
  const slug=location.hash.split('/')[1]||''
  const errItem=slug&&(DATA.errorIndex||[]).find(e=>e.id===slug)
  parts.push(['lexicon','용어 백과'])
  if(errItem)parts.push(['errors','오류 메시지'],['',errItem.message])
  else parts.push(['','오류 메시지'])
 }else if(key==='ui'){
  // 도감 파일을 받지 못했으면 이름 없이 도감까지만 적습니다.
  const name=window.PX_UI?.byId?PX_UI.title(location.hash.split('/').slice(1)):''
  parts.push(['lexicon','용어 백과'],name?['ui',shell.ui]:['',shell.ui])
  if(name)parts.push(['',name])
 }else if(key==='mypage'){
  const slug=location.hash.split('/')[1]||''
  const sec=typeof pxAccount==='object'?pxAccount.sectionOf(slug):null
  if(slug&&sec&&sec[0]!=='profile')parts.push(['mypage','마이페이지'],['',sec[1]])
  else parts.push(['','마이페이지'])
 }else if(key==='division'){
  const segs=location.hash.slice(1).split('/')
  const seg=segs[1]||''
  const labels={notice:'공지사항',members:'프로필 및 역할',free:'자유 게시판',ideas:'아이디어 공유',training:'연수 자료',games:'게임 콘텐츠 배포',write:'새 글 작성',edit:'글 수정',post:'게시글',search:'분과 검색',studio:'제작자 작업실',me:'내 자료함',admin:'운영 콘솔'}
  if(seg&&labels[seg]){
   parts.push(['division','게임 분과'])
   if(seg==='write'&&segs[2]&&labels[segs[2]])parts.push(['division/'+segs[2],labels[segs[2]]],['','글쓰기'])
   else if(seg==='members'&&segs[2]){
    const mLabels={roles:'역할',guidebook:'가이드북 담당 파트'}
    if(mLabels[segs[2]])parts.push(['division/members',labels.members],['',mLabels[segs[2]]])
    else parts.push(['',labels.members])
   }else parts.push(['',labels[seg]])
  }else parts.push(['','게임 분과'])
 }else if(key!=='home'){
  parts.push(['',shell[key]||'찾을 수 없는 페이지'])
 }
 const total=parts.length
 const itemsHTML=parts.map(([to,label],i)=>{
  const fromEnd=total-1-i
  const isLast=i===total-1
  const sep=i>0?icon('chevron-right',16):''
  const inner=isLast?`<span aria-current="page">${esc(label)}</span>`:`<a href="${guideHref(to)}">${esc(label)}</a>`
  return `<li data-from-end="${fromEnd}">${sep}${inner}</li>`
 }).join('')
 return `<nav class="px-crumb" aria-label="현재 위치"><ol>${itemsHTML}</ol></nav>`
}

function renderTabBar(key,hidden=false){
 let barEl=document.getElementById('tabbar')
 if(!barEl){
  barEl=document.createElement('nav')
  barEl.id='tabbar'
  barEl.className='px-tabbar'
  barEl.setAttribute('aria-label','하단 빠른 탐색')
  document.body.append(barEl)
 }
 const hide=hidden||document.body.classList.contains('px-auth-checking')||document.body.classList.contains('px-auth-locked')
 barEl.hidden=hide
 if(hide)return
 const tabs=[
  ['home','house','홈',key==='home'],
  ['contents','list-tree','목차',key==='contents'||key==='topic'||key==='read'],
  ['division','users','분과',key==='division'],
  ['lexicon','library-big','용어',key==='lexicon'||key==='errors'||key==='ui'],
  ['saved','bookmark','보관함',key==='saved']
 ]
 barEl.innerHTML=tabs.map(([to,i,label,active])=>`<a href="${guideHref(to)}"${active?' aria-current="page"':''}>${icon(i,20)}<span>${label}</span></a>`).join('')
}

function resolveNavDirection(){
 const idx=window.navigation?.currentEntry?.index
 const cur=typeof idx==='number'?idx:(typeof history.state?.playx?.idx==='number'?history.state.playx.idx:null)
 if(cur==null||lastNavIndex==null||cur===lastNavIndex){
  lastNavIndex=cur
  return 0
 }
 const dir=cur>lastNavIndex?1:-1
 lastNavIndex=cur
 return dir
}

function cancelPanelAnim(){
 if(currentPanelAnim){currentPanelAnim.cancel();currentPanelAnim=null}
}

function animatePanelEnter(el,skip){
 cancelPanelAnim()
 const dir=resolveNavDirection()
 if(skip||!dir||!el||typeof el.animate!=='function')return
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const dur=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px-dur-panel'))||190
 const ease=getComputedStyle(document.documentElement).getPropertyValue('--px-ease').trim()||'cubic-bezier(0.2, 0.8, 0.2, 1)'
 currentPanelAnim=el.animate(
  [{opacity:0,transform:`translate3d(${dir*12}px, 0, 0)`},{opacity:1,transform:'translate3d(0, 0, 0)'}],
  {duration:dur,easing:ease}
 )
 currentPanelAnim.onfinish=()=>{currentPanelAnim=null}
 currentPanelAnim.oncancel=()=>{currentPanelAnim=null}
}

function mountRails(){
 const cleanups=[]
 const strip=main.querySelector('.genrestrip')
 if(strip&&!strip.closest('.px-rail-wrap')){
  const wrap=document.createElement('div')
  wrap.className='px-rail-wrap'
  const prev=document.createElement('button')
  prev.type='button';prev.className='px-rail-btn is-prev';prev.setAttribute('aria-label','이전 장르')
  prev.innerHTML=icon('chevron-left',18)
  const next=document.createElement('button')
  next.type='button';next.className='px-rail-btn is-next';next.setAttribute('aria-label','다음 장르')
  next.innerHTML=icon('chevron-right',18)
  strip.parentNode.insertBefore(wrap,strip)
  wrap.append(prev,strip,next)
  const step=()=>Math.max(180,strip.clientWidth*0.75)
  prev.onclick=()=>strip.scrollBy({left:-step(),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
  next.onclick=()=>strip.scrollBy({left:step(),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
  const slides=[...strip.children]
  if(slides.length>=2&&typeof IntersectionObserver==='function'){
   const io=new IntersectionObserver(entries=>{
    for(const en of entries){
     if(en.target===slides[0])prev.disabled=en.isIntersecting
     if(en.target===slides[slides.length-1])next.disabled=en.isIntersecting
    }
   },{root:strip,threshold:0.9})
   io.observe(slides[0]);io.observe(slides[slides.length-1])
   cleanups.push(()=>io.disconnect())
  }
 }
 const picksEl=main.querySelector('.picks')
 if(picksEl&&!picksEl.nextElementSibling?.classList.contains('px-rail-dots')){
  const items=[...picksEl.querySelectorAll('.pick')]
  if(items.length>0&&items.length<=5){
   const dots=document.createElement('div')
   dots.className='px-rail-dots';dots.setAttribute('aria-hidden','true')
   dots.innerHTML=items.map((_,i)=>`<span${i===0?' class="is-on"':''}></span>`).join('')
   picksEl.after(dots)
   if(typeof IntersectionObserver==='function'){
    const spans=[...dots.children]
    const io=new IntersectionObserver(entries=>{
     for(const en of entries){
      if(!en.isIntersecting)continue
      const idx=items.indexOf(en.target)
      if(idx>=0)spans.forEach((s,j)=>s.classList.toggle('is-on',j===idx))
     }
    },{root:picksEl,threshold:0.6})
    items.forEach(it=>io.observe(it))
    cleanups.push(()=>io.disconnect())
   }
  }
 }
 return ()=>cleanups.forEach(fn=>fn())
}
