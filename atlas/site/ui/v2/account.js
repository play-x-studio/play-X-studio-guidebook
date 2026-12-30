'use strict'
// 승인 회원 전용 가이드 인증 · 서버 정본 동기화 · 회원별 저장소 격리 · 뒤로가기/다중 탭 보호
// 마이페이지·관리자 화면 렌더링은 scripts/mypage.js로 지연 로드합니다.
const pxAccount=(()=>{
 const PRESETS=[
  ['user','기본 사람'],
  ['sparkles','아이디어'],
  ['compass','탐색가'],
  ['book-open','가이드'],
  ['box','3D 제작'],
  ['layers','장면 설계']
 ]
 const BASE_SECTIONS=[
  ['profile','프로필 설정','user','Google 계정 연결과 프로필 정보를 관리합니다.'],
  ['preferences','학습 환경','sliders-horizontal','현재 보기 수준과 본문 글자 크기를 확인하고 조절합니다.'],
  ['data','데이터 및 계정','shield-check','동기화, 공용 기기 로그아웃, 계정 데이터를 관리합니다.']
 ]
 const ADMIN_SECTION=['admin','관리자 페이지','shield','가입 신청을 검토하고 회원 이용 상태와 등급을 관리합니다.']
 const GRADE_LABELS={guest:'게스트',division:'분과원',admin:'관리자',master:'마스터'}
 const ACTIVE_STORE_KEYS=['save','progress','large','recentV2','uiSaved','uiRecent','navClosed','follow','account','level','accountOwner','chat']
 const USER_LOCAL_KEYS=['recentV2','uiSaved','uiRecent','navClosed','follow']
 const AUTH_CHANNEL_NAME='px-guide-auth'
 const AUTH_EVENT_KEY='px-guide-auth-event'
 const isOffline=()=>location.protocol==='file:'||window.PX_AUTH_ENDPOINT===false

 let menuOpen=false
 let syncTimer=0
 let syncing=false
 let syncedState=null
 let syncedOwner=''
 let lastSyncedAt=0
 let turnstilePromise=null
 let sessionEpoch=0
 let verifiedAt=0
 let needsReverify=false
 let verifyingPromise=null
 let authChannel=null
 let pendingRetryLogout=null
 let profileModalLoadPromise=null
 let profileModalOpening=false

 let auth={
  enabled:!isOffline(),
  ready:isOffline(),
  signedIn:false,
  stage:isOffline()?'ready':'',
  canAdmin:false,
  pendingCount:0,
  level:'expert',
  user:null,
  turnstile:{enabled:false,siteKey:''},
  error:'',
  locked:false,
  logoutFailed:false,
  pendingToast:''
 }
 const listeners=new Set()

 if(!isOffline()){
  document.body?.classList?.add('px-auth-checking')
 }

 function safeUserKey(id){
  return String(id||'').replace(/[^a-zA-Z0-9_-]/g,c=>'_'+c.charCodeAt(0).toString(16)+'_')
 }
 function userStoreKey(userId,name){
  return 'u:'+safeUserKey(userId)+':'+name
 }
 function removeStore(k){
  try{localStorage.removeItem('px-guide-'+k)}catch{}
 }
 function saveUserLocal(name,value){
  if(!auth.signedIn||!auth.user?.id)return false
  return saveStore(userStoreKey(auth.user.id,name),value)
 }
 function readUserLocal(userId,name,fallback){
  if(!userId)return fallback
  return readStore(userStoreKey(userId,name),fallback)
 }
 function parseTimestamp(val){
  if(typeof val==='number'&&Number.isFinite(val))return val
  if(typeof val==='string'&&val){
   const ms=Date.parse(val)
   if(Number.isFinite(ms))return ms
  }
  return 0
 }
 function apiErrorMessage(data,fallback){
  if(typeof data?.message==='string'&&data.message)return data.message
  if(typeof data?.error?.message==='string'&&data.error.message)return data.error.message
  if(typeof data?.error==='string'&&data.error)return data.error
  return fallback
 }
 function sections(){
  return auth.canAdmin?[...BASE_SECTIONS,ADMIN_SECTION]:BASE_SECTIONS
 }
 function sectionOf(slug){
  const list=sections()
  return list.find(([id])=>id===slug)||list[0]
 }
 function normalizeGrade(raw,roleId=''){
  if(raw==='guest'||raw==='division'||raw==='admin'||raw==='master')return raw
  if(roleId==='super_admin')return 'master'
  if(roleId==='admin')return 'admin'
  if(roleId==='division')return 'division'
  return 'guest'
 }
 function activeProfile(){
  if(auth.signedIn&&auth.user){
   const grade=normalizeGrade(auth.user.grade,auth.user.roleId)
   return {
    id:auth.user.id||'',
    name:auth.user.name||'선생님',
    nickname:auth.user.nickname||auth.user.name||'선생님',
    role:auth.user.role??'수업 게임 제작자',
    roleId:auth.user.roleId||'member',
    grade,
    roleName:auth.user.roleName||GRADE_LABELS[grade]||'게스트',
    roleRank:typeof auth.user.roleRank==='number'?auth.user.roleRank:10,
    permissions:Array.isArray(auth.user.permissions)?auth.user.permissions:[],
    schoolLevel:auth.user.schoolLevel||'',
    schoolName:auth.user.schoolName||'',
    schoolCode:auth.user.schoolCode||'',
    schoolOfficeCode:auth.user.schoolOfficeCode||'',
    schoolOfficeName:auth.user.schoolOfficeName||'',
    schoolKind:auth.user.schoolKind||'',
    schoolSource:auth.user.schoolSource||'',
    profileCompleted:auth.user.profileCompleted!==false,
    isAutoNickname:Boolean(auth.user.isAutoNickname),
    bio:auth.user.bio||'',
    authProvider:'google',
    avatar:auth.user.avatar||'',
    avatarPreset:auth.user.avatarPreset||'user',
    email:auth.user.email||'',
    hasGoogleAvatar:Boolean(auth.user.hasGoogleAvatar)
   }
  }
  return {
   id:'',
   name:'선생님',
   nickname:'선생님',
   role:'수업 게임 제작자',
   roleId:'',
   grade:'',
   roleName:'',
   roleRank:0,
   permissions:[],
   schoolLevel:'',
   schoolName:'',
   schoolCode:'',
   schoolOfficeCode:'',
   schoolOfficeName:'',
   schoolKind:'',
   schoolSource:'',
   profileCompleted:true,
   isAutoNickname:false,
   bio:'',
   authProvider:'google',
   avatar:'',
   avatarPreset:'user',
   email:'',
   hasGoogleAvatar:false
  }
 }
 function hasPermission(perm){
  if(!perm||!auth.signedIn||!auth.user)return false
  return Array.isArray(auth.user.permissions)&&auth.user.permissions.includes(perm)
 }
 function getSnapshot(){
  return {
   ...activeProfile(),
   signedIn:auth.signedIn,
   enabled:auth.enabled,
   ready:auth.ready,
   stage:auth.stage,
   canAdmin:auth.canAdmin,
   pendingCount:auth.pendingCount,
   level:auth.level||'expert',
   turnstile:auth.turnstile,
   syncing,
   lastSyncedAt,
   error:auth.error,
   locked:auth.locked,
   logoutFailed:auth.logoutFailed
  }
 }
 function emit(){
  const snapshot=getSnapshot()
  for(const fn of listeners){try{fn(snapshot)}catch{}}
 }
 function avatarHTML(size=20,cls='px-avatar-el'){
  const p=activeProfile()
  if(p.avatar){
   return `<img class="${cls} is-photo" src="${esc(p.avatar)}" width="${size}" height="${size}" alt="">`
  }
  const preset=PRESETS.some(([k])=>k===p.avatarPreset)?p.avatarPreset:'user'
  return `<span class="${cls} is-icon" aria-hidden="true">${icon(preset,Math.max(15,Math.round(size*0.62)))}</span>`
 }
 let unreadCount=0
 function setUnreadCount(n){
  unreadCount=Math.max(0,Number(n)||0)
  const badge=document.querySelector('[data-notif-badge]')
  if(badge){badge.hidden=!unreadCount;badge.textContent=unreadCount>9?'9+':String(unreadCount)}
  const navBadge=document.querySelector('[data-div-nav-badge]')
  if(navBadge){navBadge.hidden=!unreadCount;navBadge.textContent=unreadCount>9?'9+':String(unreadCount)}
 }
 function bellHTML(){
  if(!auth.signedIn)return ''
  return `<button type="button" class="bare px-bell-btn" aria-label="알림 열기" aria-haspopup="dialog" aria-expanded="false" data-notif-toggle>${icon('bell',19)}<span class="px-bell-badge" data-notif-badge${unreadCount?'':' hidden'}>${unreadCount>9?'9+':unreadCount}</span></button>`
 }
 async function openNotifications(btn){
  if(!auth.signedIn||!window.PXPop?.openNotifications)return
  const trigger=btn||document.querySelector('[data-notif-toggle]')
  if(!trigger)return
  let rawItems=[],unread=unreadCount,serverCutoff=Date.now()
  try{
   const r=await fetch('/api/division/notifications',{credentials:'same-origin',cache:'no-store'})
   if(r.ok){
    const d=await r.json()
    rawItems=d.items||[]
    unread=d.unreadCount??rawItems.filter(i=>!i.readAt).length
    if(d.cutoff)serverCutoff=d.cutoff
    setUnreadCount(unread)
   }
  }catch{}
  const items=rawItems.map(i=>({
   id:i.id,
   title:i.title||'분과 알림',
   body:i.groupCount>1?`${i.actorName||'선생님'} 외 ${i.groupCount-1}명 · ${i.message||''}`:(i.message&&i.message!==i.title?i.message:''),
   at:i.lastEventAt||i.createdAt||Date.now(),
   href:i.href||'#division',
   unread:!i.readAt
  }))
  window.PXPop.openNotifications({
   trigger,
   title:'알림',
   align:'end',
   items,
   onReadAll:async()=>{
    try{
     await fetch('/api/division/notifications',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({readAll:true,cutoff:serverCutoff})})
     setUnreadCount(0)
    }catch{}
   },
   onOpen(it){
    if(it.id){
     fetch('/api/division/notifications',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:[it.id]})}).catch(()=>{})
     setUnreadCount(Math.max(0,unreadCount-1))
    }
    if(it.href)location.hash=it.href.replace(/^#/,'')
   }
  })
 }
 function userMenuHTML(){
  const p=activeProfile()
  const label=`${p.name} 계정 메뉴`
  return `<div class="px-user-wrap">
   <button type="button" class="px-user-btn${auth.signedIn?' is-signed-in':''}" aria-label="${esc(label)}" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-controls="userMenuPopover" data-user-toggle>${avatarHTML(32,'px-user-btn-avatar')}</button>
  </div>`
 }
 function syncHeaderButton(){
  const wrap=document.querySelector('#bar .px-user-wrap')
  if(!wrap)return
  const prevBell=document.querySelector('#bar [data-notif-toggle]')
  if(prevBell)prevBell.remove()
  wrap.insertAdjacentHTML('beforebegin',bellHTML())
  wrap.outerHTML=userMenuHTML()
 }
 function syncAdminBadges(){
  for(const el of document.querySelectorAll('[data-mp-nav="admin"]')){
   const existing=el.querySelector('[data-admin-pending-badge]')
   if(auth.pendingCount>0){
    if(existing){existing.textContent=String(auth.pendingCount)}
    else{
     const chev=el.querySelector('svg:last-child')
     const badge=document.createElement('em')
     badge.className='px-mp-nav-badge'
     badge.setAttribute('data-admin-pending-badge','')
     badge.textContent=String(auth.pendingCount)
     if(chev)el.insertBefore(badge,chev)
     else el.append(badge)
    }
   }else{
    existing?.remove()
   }
  }
 }
 function setPendingCount(count){
  const next=Number.isFinite(Number(count))?Math.max(0,Math.floor(Number(count))):0
  if(auth.pendingCount===next)return
  auth={...auth,pendingCount:next}
  syncHeaderButton()
  syncAdminBadges()
  emit()
 }
 function closeMenu(returnFocus=false){
  if(!menuOpen)return
  menuOpen=false
  window.PXPop?.close?.(returnFocus)
  const btn=document.querySelector('[data-user-toggle]')
  if(btn){btn.setAttribute('aria-expanded','false');if(returnFocus)btn.focus({preventScroll:true})}
 }
 function toggleMenu(btn){
  if(menuOpen){closeMenu(true);return}
  const trigger=btn||document.querySelector('[data-user-toggle]')
  if(!trigger||!window.PXPop?.open)return
  const p=activeProfile()
  menuOpen=true
  trigger.setAttribute('aria-expanded','true')
  const headerHTML=`<div class="px-pop-user-head">${avatarHTML(36,'px-pop-user-av')}<div><b>${esc(p.name)}</b><small>${esc(p.email||p.roleName||p.role)}</small></div></div>`
  const items=[
   {href:guideHref('division/me'),icon:'archive',label:'내 자료함 · 분과 활동',count:unreadCount||''},
   {href:guideHref('mypage'),icon:'user',label:'마이페이지'},
   ...(auth.canAdmin?[{href:guideHref('mypage/admin'),icon:'shield',label:'관리자 페이지',count:auth.pendingCount||'',countAttr:auth.pendingCount?'data-admin-pending-badge':'',attrs:{'data-user-admin-link':''}}]:[]),
   ...(auth.canAdmin||p.roleRank>=50?[{href:guideHref('division/admin'),icon:'inbox',label:'분과 운영 콘솔'}]:[]),
   {href:guideHref('mypage/preferences'),icon:'sliders-horizontal',label:'학습 환경'},
   {href:guideHref('saved'),icon:'bookmark',label:'보관함',count:savedTotal()},
   {href:publicHref('/'),icon:'house',label:'분과 소개',attrs:{'data-public-home':''}},
   {sep:true},
   {icon:'log-out',label:'로그아웃 (로컬 초안 정리)',danger:true,action:'logout',attrs:{'data-account-logout':''}}
  ]
  window.PXPop.open({
   trigger,
   kind:'menu',
   id:'userMenuPopover',
   label:'계정 메뉴',
   align:'end',
   width:264,
   head:headerHTML,
   items,
   onSelect(it){
    menuOpen=false
    if(it.action==='logout'){void logout(false);return}
    if(it.href){
     const hi=it.href.indexOf('#')
     if(hi>=0&&it.href.startsWith(guideHref(''))){location.hash=it.href.slice(hi+1)}
     else if(it.href.startsWith('#')){location.hash=it.href.slice(1)}
     else{location.href=it.href}
    }
   },
   onClose(){
    menuOpen=false
    trigger.setAttribute('aria-expanded','false')
   }
  })
 }
 function purgeLocalDrafts(uid){
  try{
   const keys=[]
   for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i)
    if(k&&k.startsWith('px-draft:v1:')&&(!uid||k.endsWith(':'+uid)))keys.push(k)
   }
   for(const k of keys)localStorage.removeItem(k)
  }catch{}
 }

 /* ── 회원별 로컬 저장소 격리 및 서버 정본 반영 ── */
 function snapshotActiveLocalToUser(userId){
  if(!userId)return
  for(const k of USER_LOCAL_KEYS){
   const v=readStore(k,null)
   if(v!==null)saveStore(userStoreKey(userId,k),v)
  }
 }
 function clearActiveWorkingSlots(){
  syncedOwner='';syncedState=null
  for(const k of ACTIVE_STORE_KEYS)removeStore(k)
  document.body.classList.remove('large')
 }
 function stashUnownedLegacyOnce(){
  if(readStore('accountOwner',''))return
  if(readStore('legacyStash',null))return
  const oldSaved=readStore('save',null)
  const oldProg=readStore('progress',null)
  const hasSaved=Array.isArray(oldSaved)&&oldSaved.length>0
  const hasProg=Boolean(oldProg&&oldProg.v===1&&oldProg.items&&Object.keys(oldProg.items).length>0)
  if(hasSaved||hasProg){
   saveStore('legacyStash',{savedAt:Date.now(),save:hasSaved?oldSaved:[],progress:hasProg?oldProg:{v:1,items:{}}})
  }
 }
 async function purgeUserBucket(userId){
  if(!userId)return
  for(const k of USER_LOCAL_KEYS)removeStore(userStoreKey(userId,k))
  removeStore(userStoreKey(userId,'chat'))
  removeStore(userStoreKey(userId,'pendingProgress'))
  if(typeof chatStore==='object'&&chatStore.purgeOwner){
   await chatStore.purgeOwner(userId).catch(()=>{})
  }
 }
 function syncNavClosedSet(list){
  if(typeof navClosed==='undefined'||!(navClosed instanceof Set))return
  navClosed.clear()
  if(Array.isArray(list)){
   for(const gid of list)if(typeof gid==='string')navClosed.add(gid)
  }
 }
 function applyServerStateAndIsolate(user,serverState){
  const prevOwner=readStore('accountOwner','')
  let inheritCalm=false
  if(prevOwner&&prevOwner!==user.id){
   snapshotActiveLocalToUser(prevOwner)
   window.PXGuideChat?.resetSession?.()
   typeof readingMemory==='object'&&readingMemory.wipeMemory?.()
   clearActiveWorkingSlots()
  }else if(!prevOwner){
   const rawChat=readStore('chat',null)
   if(rawChat&&typeof rawChat==='object'&&rawChat.petStill===true&&(!rawChat.usage||Object.keys(rawChat.usage).length===0)){
    inheritCalm=true
   }
   stashUnownedLegacyOnce()
   clearActiveWorkingSlots()
  }

  syncedOwner=user.id
  applySyncState(user.id,serverState)
  if(readUserLocal(user.id,'pendingProgress',null))scheduleSync()

  // 로컬 전용 기록(최근 읽은 글·도감 보관/최근·사이드바 접힘·팔로우)은 해당 회원 격리 슬롯에서 복원합니다.
  const uRecent=readUserLocal(user.id,'recentV2',prevOwner===user.id?readStore('recentV2',[]):[])
  const cleanRecent=Array.isArray(uRecent)?uRecent:[]
  saveStore('recentV2',cleanRecent)
  saveStore(userStoreKey(user.id,'recentV2'),cleanRecent)
  if(typeof readingMemory==='object'&&readingMemory.reload)readingMemory.reload(cleanRecent)

  const uUiSaved=readUserLocal(user.id,'uiSaved',prevOwner===user.id?readStore('uiSaved',[]):[])
  const cleanUiSaved=Array.isArray(uUiSaved)?uUiSaved:[]
  saveStore('uiSaved',cleanUiSaved)
  saveStore(userStoreKey(user.id,'uiSaved'),cleanUiSaved)

  const uUiRecent=readUserLocal(user.id,'uiRecent',prevOwner===user.id?readStore('uiRecent',[]):[])
  const cleanUiRecent=Array.isArray(uUiRecent)?uUiRecent:[]
  saveStore('uiRecent',cleanUiRecent)
  saveStore(userStoreKey(user.id,'uiRecent'),cleanUiRecent)

  const uNavClosed=readUserLocal(user.id,'navClosed',prevOwner===user.id?readStore('navClosed',[]):[])
  const cleanNavClosed=Array.isArray(uNavClosed)?uNavClosed:[]
  saveStore('navClosed',cleanNavClosed)
  saveStore(userStoreKey(user.id,'navClosed'),cleanNavClosed)
  syncNavClosedSet(cleanNavClosed)

  const uFollow=readUserLocal(user.id,'follow',prevOwner===user.id?readStore('follow',null):null)
  if(uFollow&&typeof uFollow==='object')saveStore('follow',uFollow)
  else removeStore('follow')

  if(typeof atlasCount==='function')atlasCount()
  if(typeof chatStore==='object'&&chatStore.setOwner)chatStore.setOwner(user.id,{inheritCalm})
  window.PXPet?.sync?.()
  saveStore('accountOwner',user.id)
 }

 /* ── 동기화 (/api/auth/sync는 level 제외) ── */
 function ownsProgress(){
  return isOffline()||Boolean(auth.signedIn&&!auth.locked&&!needsReverify&&auth.user?.id===readStore('accountOwner',''))
 }
 // 변경한 항목만 계정별로 보관합니다. 직접 해제한 체크와 초기화는 합집합에서 제외합니다.
 function queueProgress(id,entry,before){
  if(isOffline()||!ownsProgress())return
  const pending=readUserLocal(auth.user.id,'pendingProgress',{items:{}})
  const prev=pending.items[id]
  const same=prev?.h===entry.h
  const removed=[...new Set([...(same?prev.removed:[]),...before])].filter(i=>!entry.c.includes(i))
  pending.items[id]={...entry,removed,reset:!entry.c.length||Boolean(same&&prev.reset)}
  pending.revision=crypto.getRandomValues(new Uint32Array(4)).join('-')
  saveUserLocal('pendingProgress',pending)
  scheduleSync()
 }
 function mergeProgress(prog,pending){
  for(const [id,local] of Object.entries(pending.items)){
   const remote=prog.items[id]
   const base=!local.reset&&remote?.h===local.h?remote.c.filter(i=>!local.removed.includes(i)):[]
   prog.items[id]={h:local.h,c:[...new Set([...base,...local.c])].sort((a,b)=>a-b)}
  }
 }
 function getQuest(){
  return ownsProgress()&&syncedOwner===auth.user?.id?structuredClone(syncedState?.quest||{v:1}):{v:1}
 }
 function emitQuest(){
  window.dispatchEvent(new CustomEvent('px:quest-change',{detail:{quest:getQuest()}}))
 }
 function operationId(){
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
 }
 function queueQuest(op){
  if(isOffline()||!ownsProgress()||syncedOwner!==auth.user.id)return false
  const pending=readUserLocal(auth.user.id,'pendingProgress',{items:{}})
  const ops=pending.ops??=[]
  const epoch=(syncedState?.quest?.tracks?.[op.cat]?.epoch||0)+ops.filter(x=>x.cat===op.cat&&x.type==='reset').length
  ops.push({...op,epoch,id:operationId()})
  if(!saveUserLocal('pendingProgress',pending))return false
  scheduleSync()
  return true
 }
 // 이전 버전에서 이 회원이 직접 수정한 진도만 옮깁니다. 공용 기기의 legacyStash는 읽지 않습니다.
 function replayProgress(state,pending){
  const progress=structuredClone(state.progress||{v:1,items:{}})
  if(!pending)return progress
  const ops=pending.ops??=[]
  const acknowledged=ops.findIndex(op=>op.id===state.quest?.lastReqId)
  if(acknowledged>=0)ops.splice(0,acknowledged+1)
  for(const [key,entry] of Object.entries(pending.items)){
   if(!key.startsWith('lp-'))continue
   delete pending.items[key]
   const cat=key.slice(3),h=entry.h
   if(state.quest?.lastReqId||state.quest?.tracks?.[cat])continue
   if(entry.reset)ops.push({type:'reset',cat,h,epoch:0,id:operationId()})
   for(const n of [...entry.removed,...entry.c]){
    ops.push({type:'set',cat,h,n,done:entry.c.includes(n),epoch:Number(!!entry.reset),id:operationId()})
   }
  }
  mergeProgress(progress,pending)
  const epochs={}
  pending.ops=ops.filter(op=>{
   const {cat,n}=op,path=DATA.paths?.[cat]
   if(!path||op.epoch!==(epochs[cat]??state.quest?.tracks?.[cat]?.epoch??0))return false
   const steps=path.steps.filter(s=>!s.retired)
   const key='lp-'+cat,entry=progress.items[key]
   const nums=new Set(entry?.h===path.h?entry.c:[])
   if(op.type==='review')return steps.every(s=>s.opt||nums.has(s.n))
   if(path.h!==op.h)return false
   if(op.type==='reset'){
    epochs[cat]=op.epoch+1
    nums.clear()
   }else{
    const index=steps.findIndex(s=>s.n===n)
    if(index<0)return false
    if(op.done){
     if(path.lockOrder&&!nums.has(n)&&steps.slice(0,index).some(s=>!s.opt&&!nums.has(s.n)))return false
     nums.add(n)
    }else nums.delete(n)
   }
   progress.items[key]={h:path.h,c:[...nums].sort((a,b)=>a-b)}
   return true
  })
  return progress
 }
 function applySyncState(owner,state,ackRevision,preferences={}){
  syncedState=state||{version:0,quest:{v:1}}
  const pending=readUserLocal(owner,'pendingProgress',null)
  if(ackRevision&&pending?.revision===ackRevision){
   pending.items={}
   delete pending.revision
  }
  const progress=replayProgress(syncedState,pending)
  if(pending){
   if(pending.ops.length||Object.keys(pending.items).length)saveUserLocal('pendingProgress',pending)
   else removeStore(userStoreKey(owner,'pendingProgress'))
  }
  saveStore('progress',progress)
  saved=new Set((preferences.saved??syncedState.saved??[])
   .map(i=>Object.hasOwn(DATA.retired,i)?DATA.retired[i].slice(5):i)
   .filter(i=>typeof i==='string'&&item(i)))
  saveStore('save',[...saved])
  const large=Boolean(preferences.large??syncedState.large)
  saveStore('large',large)
  document.body.classList.toggle('large',large)
 }
 function changedPreferences(base){
  const result={}
  const ids=[...saved].filter(id=>typeof id==='string'&&item(id))
  const large=Boolean(readStore('large',false))
  if(JSON.stringify(ids)!==JSON.stringify(base.saved||[]))result.saved=ids
  if(large!==Boolean(base.large))result.large=large
  return result
 }
 async function pushSync(){
  if(!auth.enabled||auth.stage!=='ready'||!ownsProgress()||syncedOwner!==auth.user?.id)return false
  if(syncing){scheduleSync();return false}
  const owner=auth.user.id,reqEpoch=sessionEpoch
  const current=()=>reqEpoch===sessionEpoch&&ownsProgress()&&auth.user?.id===owner
  clearTimeout(syncTimer);syncTimer=0
  syncing=true;emit()
  try{
   for(let attempt=0;attempt<=2;attempt++){
    if(!current())return false
    const pending=readUserLocal(owner,'pendingProgress',null)
    const batch=pending?.ops?.slice(0,64)||[]
    const payload={protocol:2,owner,baseVersion:syncedState.version,
     requestId:batch.at(-1)?.id||operationId(),ops:batch.map(({id,...op})=>op),
     ...changedPreferences(syncedState)}
    if(pending&&Object.keys(pending.items).length){
     const items=readStore('progress',null)?.items||{}
     payload.progress={v:1,items:Object.fromEntries(Object.keys(pending.items).map(id=>[id,items[id]]))}
    }
    const r=await fetch('/api/auth/sync',{
     method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(payload),signal:AbortSignal.timeout(6000)
    })
    if(!current())return false
    if(r.status===401||r.status===403){
     void verifySession('sync-denied')
     return false
    }
    if(!r.ok&&r.status!==409)return false
    const data=await r.json()
    if(!current()||!data?.state||(!r.ok&&data.error?.code!=='version_conflict'))return false
    const local=changedPreferences(r.ok?{...syncedState,...payload}:syncedState)
    applySyncState(owner,data.state,r.ok?pending?.revision:null,local)
    emitQuest()
    if(!r.ok)continue
    lastSyncedAt=parseTimestamp(data.state.updatedAt)||Date.now()
    if(readUserLocal(owner,'pendingProgress',null))scheduleSync()
    return true
   }
   return false
  }catch{
   return false
  }finally{
   syncing=false
   if(reqEpoch===sessionEpoch)emit()
  }
 }
 function scheduleSync(){
  if(!auth.signedIn||!auth.enabled||auth.stage!=='ready'||auth.locked)return
  clearTimeout(syncTimer)
  syncTimer=setTimeout(()=>{void pushSync()},800)
 }
 async function updateProfile(patch){
  if(!auth.signedIn||!auth.enabled||auth.locked)throw Error('세션을 다시 확인해 주십시오.')
  const reqEpoch=sessionEpoch
  const r=await fetch('/api/auth/profile',{
   method:'PATCH',
   credentials:'same-origin',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify(patch),
   signal:AbortSignal.timeout(8000)
  })
  if(reqEpoch!==sessionEpoch)throw Error('세션이 변경되었습니다.')
  const data=await r.json().catch(()=>({}))
  if(r.status===401){
   void verifySession('profile-401')
   throw Error(apiErrorMessage(data,'로그인이 필요합니다.'))
  }
  if(!r.ok)throw Error(apiErrorMessage(data,'프로필을 저장하지 못했습니다.'))
  auth={...auth,user:data.user}
  syncHeaderButton()
  emit()
  return data.user
 }

 /* ── 다중 탭 알림 · 화면 잠금 · 리다이렉트(항상 내부 /) ── */
 function broadcastAuth(type,userId=''){
  const payload={type,userId,at:Date.now()}
  try{authChannel?.postMessage(payload)}catch{}
  try{localStorage.setItem(AUTH_EVENT_KEY,JSON.stringify(payload))}catch{}
 }
 function wipeRuntimeDOM(){
  closeMenu(false)
  window.PXProfileModal?.close?.()
  clearTimeout(syncTimer);syncTimer=0
  if(typeof closeUtility==='function')closeUtility(false)
  if(typeof closeFollowDialog==='function')closeFollowDialog()
  if(typeof modal!=='undefined'&&modal?.open)modal.close()
  window.PXGuideChat?.resetSession?.()
  if(typeof readingMemory==='object'&&readingMemory.wipeMemory)readingMemory.wipeMemory()
  saved=new Set()
  const m=document.getElementById('main'),n=document.getElementById('nav'),b=document.getElementById('bar')
  if(m)m.innerHTML=''
  if(n)n.innerHTML=''
  if(b)b.innerHTML=''
 }
 function removeLockOverlay(){
  document.getElementById('authLock')?.remove()
 }
 function lockAndReturnHome(){
  const prevUid=auth.user?.id||''
  sessionEpoch++
  unreadCount=0
  auth={
   ...auth,
   ready:false,
   signedIn:false,
   stage:'',
   canAdmin:false,
   pendingCount:0,
   user:null,
   locked:true,
   logoutFailed:false
  }
  lastSyncedAt=0
  wipeRuntimeDOM()
  purgeLocalDrafts(prevUid)
  clearActiveWorkingSlots()
  if(typeof chatStore==='object'&&chatStore.resetRuntime)chatStore.resetRuntime()
  document.body.classList.remove('px-auth-checking')
  document.body.classList.add('px-auth-locked')
  emit()
  location.replace(publicHref('/'))
 }
 function showLogoutFailureLock(clearLocal,prevUserId){
  sessionEpoch++
  pendingRetryLogout={clearLocal,prevUserId}
  auth={
   ...auth,
   ready:false,
   signedIn:false,
   stage:'',
   canAdmin:false,
   pendingCount:0,
   user:null,
   locked:true,
   logoutFailed:true
  }
  wipeRuntimeDOM()
  document.body.classList.remove('px-auth-checking')
  document.body.classList.add('px-auth-locked')
  emit()
  removeLockOverlay()
  const overlay=document.createElement('div')
  overlay.id='authLock'
  overlay.className='px-auth-lock'
  overlay.setAttribute('role','alertdialog')
  overlay.setAttribute('aria-modal','true')
  overlay.setAttribute('aria-labelledby','authLockTitle')
  overlay.setAttribute('data-auth-lock','')
  overlay.innerHTML=`<div class="px-auth-lock-card">
   <span class="px-auth-lock-icon" aria-hidden="true">${icon('lock',24)}</span>
   <h1 id="authLockTitle">세션 종료를 완료하지 못했습니다</h1>
   <p role="alert">서버 로그아웃 응답을 확인하지 못해 화면을 잠갔습니다. 공용 기기라면 아래 버튼으로 세션 종료를 다시 시도해 주십시오.</p>
   <div class="px-auth-lock-actions">
    <button type="button" class="px-btn-primary" data-auth-logout-retry>${icon('refresh-cw',16)}<span>세션 종료 다시 시도</span></button>
    <a href="${publicHref('/')}" class="px-btn-secondary">분과 소개로 이동</a>
   </div>
  </div>`
  document.body.append(overlay)
  overlay.querySelector('[data-auth-logout-retry]')?.focus({preventScroll:true})
 }
 document.addEventListener('click',e=>{
  const retry=e.target.closest('[data-auth-logout-retry]')
  if(!retry||!pendingRetryLogout)return
  retry.disabled=true
  const opts=pendingRetryLogout
  void logout(opts.clearLocal,opts.prevUserId)
 })

 /* ── Turnstile (커뮤니티 게시글·댓글 작성용) ── */
 function ensureTurnstileScript(){
  if(window.turnstile?.render)return Promise.resolve(window.turnstile)
  if(turnstilePromise)return turnstilePromise
  turnstilePromise=new Promise((resolve,reject)=>{
   const el=document.createElement('script')
   el.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
   el.async=true
   el.defer=true
   el.onload=()=>{
    if(window.turnstile?.render)resolve(window.turnstile)
    else reject(Error('Turnstile을 초기화하지 못했습니다.'))
   }
   el.onerror=()=>{turnstilePromise=null;reject(Error('보안 확인 스크립트를 불러오지 못했습니다.'))}
   document.head.append(el)
  })
  return turnstilePromise
 }
 function mountTurnstile(container,action,onChange){
  let token='',widgetId=null,disposed=false
  const notify=v=>{token=v||'';try{onChange?.(token)}catch{}}
  if(!container||!auth.turnstile?.enabled||!auth.turnstile?.siteKey){
   return {required:false,getToken:()=>'',reset(){},destroy(){}}
  }
  container.innerHTML='<p class="px-mp-help">보안 확인을 불러오는 중입니다.</p>'
  ensureTurnstileScript().then(ts=>{
   if(disposed||!container.isConnected)return
   container.innerHTML=''
   widgetId=ts.render(container,{
    sitekey:auth.turnstile.siteKey,
    action,
    theme:'light',
    callback:t=>notify(t),
    'expired-callback':()=>notify(''),
    'error-callback':()=>notify('')
   })
  }).catch(()=>{
   if(!disposed&&container.isConnected){
    container.innerHTML='<p class="px-mp-help">보안 확인을 불러오지 못했습니다. 새로고침 후 다시 시도해 주십시오.</p>'
   }
  })
  return {
   required:true,
   getToken:()=>token,
   reset(){
    notify('')
    if(widgetId!=null&&window.turnstile?.reset){try{window.turnstile.reset(widgetId)}catch{}}
   },
   destroy(){
    disposed=true
    if(widgetId!=null&&window.turnstile?.remove){try{window.turnstile.remove(widgetId)}catch{}}
    widgetId=null
   }
  }
 }

 /* ── 로그아웃 및 탈퇴 ── */
 async function logout(clearLocal=false,overrideUserId=''){
  closeMenu(false)
  window.PXProfileModal?.clearDraft?.(auth.user?.email)
  window.PXProfileModal?.close?.()
  clearTimeout(syncTimer);syncTimer=0
  const prevUserId=overrideUserId||auth.user?.id||''
  sessionEpoch++
  window.PXGuideChat?.resetSession?.()
  if(prevUserId&&!clearLocal&&!auth.logoutFailed){
   snapshotActiveLocalToUser(prevUserId)
  }
  try{
   const r=await fetch('/api/auth/logout',{
    method:'POST',
    credentials:'same-origin',
    signal:AbortSignal.timeout(8000)
   })
   if(!r.ok)throw Error('logout_failed')
  }catch{
   showLogoutFailureLock(clearLocal,prevUserId)
   return false
  }
  pendingRetryLogout=null
  removeLockOverlay()
  purgeLocalDrafts(prevUserId)
  unreadCount=0
  if(clearLocal&&prevUserId){
   await purgeUserBucket(prevUserId)
  }else if(typeof chatStore==='object'&&chatStore.resetRuntime){
   chatStore.resetRuntime()
  }
  clearActiveWorkingSlots()
  wipeRuntimeDOM()
  auth={
   ...auth,
   ready:false,
   signedIn:false,
   stage:'',
   canAdmin:false,
   pendingCount:0,
   user:null,
   locked:true,
   logoutFailed:false,
   error:''
  }
  lastSyncedAt=0
  broadcastAuth('logout',prevUserId)
  document.body.classList.remove('px-auth-checking')
  document.body.classList.add('px-auth-locked')
  emit()
  location.replace(publicHref('/'))
  return true
 }
 async function deleteAccount(){
  const prevUserId=auth.user?.id||''
  window.PXProfileModal?.clearDraft?.(auth.user?.email)
  window.PXProfileModal?.close?.()
  const reqEpoch=sessionEpoch
  const r=await fetch('/api/auth/account',{
   method:'DELETE',
   credentials:'same-origin',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({confirm:true}),
   signal:AbortSignal.timeout(8000)
  })
  if(reqEpoch!==sessionEpoch)return
  const data=await r.json().catch(()=>({}))
  if(r.status===401){
   void verifySession('delete-401')
   throw Error(apiErrorMessage(data,'로그인이 필요합니다.'))
  }
  if(!r.ok)throw Error(apiErrorMessage(data,'계정을 삭제하지 못했습니다.'))
  sessionEpoch++
  clearTimeout(syncTimer);syncTimer=0
  window.PXGuideChat?.resetSession?.()
  purgeLocalDrafts(prevUserId)
  unreadCount=0
  if(prevUserId)await purgeUserBucket(prevUserId)
  clearActiveWorkingSlots()
  wipeRuntimeDOM()
  auth={
   ...auth,
   ready:false,
   signedIn:false,
   stage:'',
   canAdmin:false,
   pendingCount:0,
   user:null,
   locked:true,
   logoutFailed:false,
   error:''
  }
  lastSyncedAt=0
  broadcastAuth('logout',prevUserId)
  document.body.classList.remove('px-auth-checking')
  document.body.classList.add('px-auth-locked')
  emit()
  location.replace(publicHref('/'))
 }

 /* ── 기본 정보 1회 입력 모달 지연 로드 · 중복 호출 방지 ── */
 function loadProfileModal(){
  if(window.PXProfileModal)return Promise.resolve(window.PXProfileModal)
  if(!window.PX_LOAD?.script||!window.PX_LOAD?.style)return Promise.reject(Error('loader_unavailable'))
  if(!profileModalLoadPromise){
   profileModalLoadPromise=Promise.all([
    window.PX_LOAD.style('styles/profile-modal.css'),
    window.PX_LOAD.script('scripts/profile-modal.js')
   ]).then(()=>{
    if(!window.PXProfileModal)throw Error('profile_modal_missing')
    return window.PXProfileModal
   }).catch(err=>{
    profileModalLoadPromise=null
    throw err
   })
  }
  return profileModalLoadPromise
 }
 async function maybeOpenProfileModal(reqEpoch){
  if(isOffline()||!auth.ready||!auth.signedIn||auth.locked)return
  if(!auth.user||auth.user.profileCompleted!==false)return
  if(profileModalOpening||window.PXProfileModal?.isOpen?.())return
  profileModalOpening=true
  try{
   const pm=await loadProfileModal()
   if(reqEpoch!==sessionEpoch||!auth.signedIn||auth.locked||auth.user?.profileCompleted!==false)return
   if(pm.isOpen())return
   const u=auth.user
   pm.open({
    mode:'existing',
    email:u.email||'',
    draft:{
     name:u.name||'',
     nickname:u.nickname||'',
     currentNickname:u.nickname||'',
     isAutoNickname:Boolean(u.isAutoNickname),
     role:u.role||'수업 게임 제작자',
     schoolLevel:u.schoolLevel||'',
     schoolName:u.schoolName||'',
     schoolCode:u.schoolCode||'',
     schoolOfficeCode:u.schoolOfficeCode||'',
     schoolOfficeName:u.schoolOfficeName||'',
     schoolKind:u.schoolKind||'',
     schoolSource:u.schoolSource||''
    },
    onSaved(data){
     if(reqEpoch!==sessionEpoch)return
     const nextUser=data?.user||{...auth.user,profileCompleted:true}
     auth={...auth,user:nextUser}
     syncHeaderButton()
     emit()
     broadcastAuth('profile',nextUser.id||auth.user?.id||'')
     if(typeof say==='function')say('기본 정보를 저장했습니다.')
     if(typeof render==='function'&&/^#mypage(?:\/|$)/.test(location.hash)){
      if(typeof pathNow!=='undefined')pathNow=''
      void render()
     }
    },
    onLogout(){
     void logout(false)
    },
    onSessionExpired(){
     void verifySession('profile-401')
    }
   })
  }catch{
   // 지연 번들 네트워크 실패 시 기존 가이드 화면을 막지 않습니다.
  }finally{
   profileModalOpening=false
  }
 }

 /* ── /api/auth/me 검증 및 뒤로가기/다중 탭 보호 ── */
 function consumeUrlAuthStatus(){
  if(!location.search)return
  const sp=new URLSearchParams(location.search)
  const ok=sp.get('auth')
  if(!ok&&!sp.has('auth_error'))return
  sp.delete('auth');sp.delete('auth_error')
  const qs=sp.toString()
  try{history.replaceState(history.state,'',location.pathname+(qs?'?'+qs:'')+location.hash)}catch{}
  if(ok==='ok')auth.pendingToast='Google 계정으로 로그인했습니다.'
 }
 async function verifySession(reason='boot'){
  if(isOffline())return null
  if(auth.logoutFailed)return null
  if(verifyingPromise&&reason!=='bfcache'&&reason!=='tab-sync')return verifyingPromise
  const reqEpoch=sessionEpoch
  const task=(async()=>{
   try{
    const r=await fetch('/api/auth/me',{
     credentials:'same-origin',
     cache:'no-store',
     signal:AbortSignal.timeout(8000)
    })
    if(reqEpoch!==sessionEpoch)return null
    if(!r.ok||!r.headers.get('content-type')?.includes('json')){
     lockAndReturnHome()
     return null
    }
    const data=await r.json().catch(()=>null)
    if(reqEpoch!==sessionEpoch)return null
    if(!data||data.stage!=='ready'||!data.user||!data.user.id){
     lockAndReturnHome()
     return null
    }
    const prevUserId=auth.user?.id||''
    const switched=Boolean(prevUserId&&prevUserId!==data.user.id)
    if(switched){
     sessionEpoch++
     clearTimeout(syncTimer);syncTimer=0
     window.PXGuideChat?.resetSession?.()
    }
    const nextAdmin=Boolean(data.canAdmin)
    const nextPending=Number.isFinite(Number(data.pendingCount))?Math.max(0,Math.floor(Number(data.pendingCount))):0
    auth={
     ...auth,
     enabled:data.enabled!==false,
     ready:true,
     signedIn:true,
     stage:'ready',
     canAdmin:nextAdmin,
     pendingCount:nextPending,
     level:data.state?.level==='expert'?'expert':(data.state?.level||'expert'),
     user:data.user,
     turnstile:data.turnstile||{enabled:false,siteKey:''},
     error:'',
     locked:false,
     logoutFailed:false
    }
    if(reason!=='revalidate'||switched){
     applyServerStateAndIsolate(data.user,data.state||null)
    }
    lastSyncedAt=parseTimestamp(data.state?.updatedAt)||lastSyncedAt
    verifiedAt=Date.now()
    needsReverify=false
    emitQuest()
    removeLockOverlay()
    document.body.classList.remove('px-auth-checking','px-auth-locked')
    if(reason==='boot'||switched)broadcastAuth('user',data.user.id)

    const onAdminHash=/^#mypage\/admin(?:\/|$)/.test(location.hash)
    if(onAdminHash&&!auth.canAdmin&&typeof saveVisit==='function'){
     saveVisit(history.state,guideHref('mypage'))
    }
    syncHeaderButton()
    syncAdminBadges()
    emit()
    if(reason==='boot'||switched){
     fetch('/api/division/notifications?countOnly=1',{credentials:'same-origin',cache:'no-store'})
      .then(res=>res.ok?res.json():null)
      .then(nd=>{if(nd&&typeof nd.unreadCount==='number'&&reqEpoch===sessionEpoch)setUnreadCount(nd.unreadCount)})
      .catch(()=>{})
    }
    if(typeof render==='function'&&(reason==='boot'||switched||reason==='bfcache'||reason==='visible'||(onAdminHash&&!auth.canAdmin))){
     if(typeof pathNow!=='undefined')pathNow=''
     void render()
    }
    if(data.user.profileCompleted===false){
     void maybeOpenProfileModal(reqEpoch)
    }else if(window.PXProfileModal?.isOpen?.()){
     window.PXProfileModal.close()
    }
    if(auth.pendingToast){
     if(typeof say==='function')say(auth.pendingToast)
     auth.pendingToast=''
    }
    return data
   }catch{
    if(reqEpoch===sessionEpoch)lockAndReturnHome()
    return null
   }finally{
    if(verifyingPromise===task)verifyingPromise=null
   }
  })()
  verifyingPromise=task
  return task
 }
 function handleExternalAuthEvent(payload){
  if(!payload||typeof payload!=='object'||isOffline())return
  if(payload.type==='logout'){
   sessionEpoch++
   clearTimeout(syncTimer);syncTimer=0
   needsReverify=true
   if(document.visibilityState==='visible'){
    document.body.classList.add('px-auth-checking')
    void verifySession('tab-sync')
   }else{
    wipeRuntimeDOM()
    document.body.classList.add('px-auth-checking')
   }
   return
  }
  if(payload.type==='profile'&&payload.userId&&auth.user?.id===payload.userId){
   window.PXProfileModal?.close?.()
   if(document.visibilityState==='visible')void verifySession('revalidate')
   else needsReverify=true
   return
  }
  if(payload.type==='user'&&payload.userId&&auth.user?.id&&payload.userId!==auth.user.id){
   sessionEpoch++
   clearTimeout(syncTimer);syncTimer=0
   needsReverify=true
   if(document.visibilityState==='visible'){
    document.body.classList.add('px-auth-checking')
    void verifySession('tab-sync')
   }else{
    wipeRuntimeDOM()
    document.body.classList.add('px-auth-checking')
   }
  }
 }
 if(!isOffline()){
  try{
   if(typeof BroadcastChannel==='function'){
    authChannel=new BroadcastChannel(AUTH_CHANNEL_NAME)
    authChannel.onmessage=e=>handleExternalAuthEvent(e.data)
   }
  }catch{}
  window.addEventListener('storage',e=>{
   if(e.key!==AUTH_EVENT_KEY||!e.newValue)return
   try{handleExternalAuthEvent(JSON.parse(e.newValue))}catch{}
  })
  const retryProgress=()=>{
   if(ownsProgress()&&readUserLocal(auth.user.id,'pendingProgress',null))scheduleSync()
  }
  window.addEventListener('online',retryProgress)
  window.addEventListener('focus',retryProgress)
  window.addEventListener('pageshow',e=>{
   if(!e.persisted)return
   document.body.classList.add('px-auth-checking')
   void verifySession('bfcache')
  })
  window.addEventListener('pagehide',()=>{
   if(auth.signedIn&&auth.user?.id&&!auth.locked)snapshotActiveLocalToUser(auth.user.id)
  })
  document.addEventListener('visibilitychange',()=>{
   if(document.visibilityState!=='visible')return
   if(auth.logoutFailed)return
   const owner=readStore('accountOwner','')
   const ownerChanged=Boolean(auth.user?.id&&owner&&owner!==auth.user.id)
   if(needsReverify||ownerChanged||auth.locked){
    document.body.classList.add('px-auth-checking')
    void verifySession('visible')
   }else if(auth.ready&&Date.now()-verifiedAt>1000){
    void verifySession('revalidate')
   }
  })
 }

 function start(){
  consumeUrlAuthStatus()
  if(isOffline()){
   auth={...auth,enabled:false,ready:true,stage:'ready'}
   emit()
   return Promise.resolve(null)
  }
  return verifySession('boot')
 }
 function needsAuthGate(){
  if(isOffline())return false
  return !(auth.ready&&auth.signedIn&&auth.stage==='ready'&&!auth.locked)
 }
 function mypageHTML(slug='profile',sub=''){
  if(window.PX_MYPAGE?.html)return window.PX_MYPAGE.html(slug,sub)
  const sec=sectionOf(slug)
  return `${pageIntro('마이페이지',sec[3])}<p class="px-mp-help">마이페이지를 불러오는 중입니다.</p>`
 }
 function mountMypage(slug='profile',sub=''){
  return window.PX_MYPAGE?.mount?window.PX_MYPAGE.mount(slug,sub):()=>{}
 }
 return {
  PRESETS,
  GRADE_LABELS,
  get SECTIONS(){return sections()},
  sections,
  sectionOf,
  get:getSnapshot,
  hasPermission,
  epoch:()=>sessionEpoch,
  isOpen:()=>menuOpen,
  needsAuthGate,
  start,
  verifySessionOrRedirect:()=>verifySession('auth-check'),
  setPendingCount,
  saveUserLocal,
  apiErrorMessage,
  avatarHTML,
  bellHTML,
  setUnreadCount,
  openNotifications,
  userMenuHTML,
  syncHeaderButton,
  closeMenu,
  toggleMenu,
  mountTurnstile,
  logout,
  loadProfileModal,
  updateProfile,
  deleteAccount,
  syncNow:pushSync,
  queueProgress,queueQuest,getQuest,ownsProgress,
  scheduleSync,
  clearError(){auth.error='';emit()},
  mypageHTML,
  mountMypage,
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
 }
})()
window.PX_ACCOUNT=window.PXAccount=pxAccount
