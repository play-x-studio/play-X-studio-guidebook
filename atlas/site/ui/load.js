'use strict'
// 보호된 /guide/ 경로(<base href="/"> 주입)와 가이드 요청 증표(px-guide-token) 공통 유틸리티
function isGuidePath(){return location.protocol!=='file:'&&(/^\/guide(?:\/|$)/.test(location.pathname)||Boolean(document.querySelector('base[href]')))}
function guideHref(to){
 const raw=String(to??'').trim()
 if(/^\/guide\/#/.test(raw))return raw
 const clean=raw.replace(/^\/?guide\/?#/,'').replace(/^#/,'')
 const slug=!clean||clean==='/'?'home':clean
 return (isGuidePath()?'/guide/#':'#')+slug
}
function publicHref(path){
 const raw=String(path??'/').trim()||'/'
 if(location.protocol==='file:'){
  if(raw==='/')return 'index.html'
  return raw.replace(/^\//,'')
 }
 return raw.startsWith('/')?raw:'/'+raw
}
function fixGuideLinks(root=document){
 if(!isGuidePath()||!root)return
 const nodes=root.nodeType===1&&root.matches?.('a[href^="#"]')?[root]:[]
 if(root.querySelectorAll)nodes.push(...root.querySelectorAll('a[href^="#"]'))
 for(const a of nodes){
  if(a.hasAttribute('data-on'))continue
  const raw=a.getAttribute('href')
  if(!raw||raw==='#')continue
  a.setAttribute('href',guideHref(raw))
 }
}
function getGuideToken(){
 return document.querySelector('meta[name="px-guide-token"]')?.getAttribute('content')?.trim()||''
}
async function guideHeaders(extra={}){
 const out={...extra}
 let token=getGuideToken()
 if(token&&Number(token.split('.')[0])<Date.now()+60000){
  const renewal=await fetch('/guide/',{method:'HEAD',credentials:'same-origin',cache:'no-store',
    headers:{'X-PX-Guide':token},signal:AbortSignal.timeout(5000)})
  const fresh=renewal.headers.get('X-PX-Guide')
  if(!renewal.ok||!fresh)throw Error('가이드북을 다시 열어 주십시오.')
  document.querySelector('meta[name="px-guide-token"]').content=token=fresh
 }
 if(token)out['X-PX-Guide']=token
 return out
}
window.PX_GUIDE={isGuidePath,guideHref,publicHref,fixGuideLinks,getGuideToken,guideHeaders}

// 동일 경로는 한 번만 요청하고 실패(네트워크·등록 누락)한 항목은 캐시에서 지워 다음 진입·재시도 때 다시 요청합니다.
window.PX_MEDIA={}
window.PX_PAGES=Object.create(null)
window.PX_MODELS=Object.create(null)
window.PX_LOAD=(()=>{
 const scripts=new Map()
 const tags=new Map()
 const drop=file=>{scripts.delete(file);tags.get(file)?.remove();tags.delete(file)}
 const script=file=>{
  if(!/^[a-z0-9-]+\/[a-z0-9-]+\.js$/.test(file))return Promise.reject(Error('잘못된 파일 경로'))
  if(!scripts.has(file))scripts.set(file,new Promise((resolve,reject)=>{
   const el=document.createElement('script')
   tags.set(file,el)
   const fail=()=>{drop(file);clearTimeout(timer);reject(Error('자료를 불러올 수 없습니다.'))}
   const timer=setTimeout(fail,10000)
   el.onerror=fail;el.onload=()=>{clearTimeout(timer);resolve()}
   el.src=file+'?v='+PX_VERSION
   document.head.append(el)
  }))
  return scripts.get(file)
 }
 // 처음부터 필요하지 않은 화면의 스타일입니다. 받은 뒤에 화면을 그려야 꾸밈 없는 모습이 스치지 않습니다.
 const style=file=>{
  if(!/^styles\/[a-z0-9-]+\.css$/.test(file))return Promise.reject(Error('잘못된 파일 경로'))
  if(!scripts.has(file))scripts.set(file,new Promise((resolve,reject)=>{
   const el=document.createElement('link')
   tags.set(file,el)
   const fail=()=>{drop(file);clearTimeout(timer);reject(Error('자료를 불러올 수 없습니다.'))}
   const timer=setTimeout(fail,10000)
   el.onerror=fail;el.onload=()=>{clearTimeout(timer);resolve()}
   el.rel='stylesheet';el.href=file+'?v='+PX_VERSION
   document.head.append(el)
  }))
  return scripts.get(file)
 }
 async function model(name,signal){
  if(location.protocol==='file:'){
   await script('offline/'+name+'.js')
   return Uint8Array.from(atob(PX_MODELS[name]),c=>c.charCodeAt(0)).buffer
  }
  const r=await fetch('models/'+name+'.glb',{signal,credentials:'same-origin'})
  if(!r.ok)throw Error('모형 파일 오류')
  return r.arrayBuffer()
 }
 function file(name){
  const a=document.createElement('a')
  a.href='models/'+name+'.glb';a.download='Play-X-'+name+'.glb';a.click()
 }
 async function article(id){
  if(!item(id))throw Error('없는 항목')
  const path='entries/'+id+'.js'
  await script(path)
  const loaded=PX_PAGES[id]
  if(!loaded||loaded.id!==id){
   drop(path)
   throw Error('본문 오류')
  }
  const target=item(id)
  Object.assign(target,loaded)
  return target
 }
 async function stage(id){
  const key=['island','station'].includes(id)?'space':['arcade','matter','planck'].includes(id)?id:'drawing'
  if(key==='arcade')await script('engines/phaser.js')
  await script('engines/'+key+'.js')
  const api=key==='space'?PX_MEDIA.island:PX_MEDIA[key]
  if(!api){drop('engines/'+key+'.js');throw Error('시연 모듈 오류')}
  return api
 }
 return {script,style,article,model,file,stage,drop}
})()
// 전역 팝오버 코어(scripts/pop.js)는 처음 팝오버를 열거나 <select>를 향상시킬 때 지연 로드합니다.
window.PXPop=(()=>{
 const load=()=>window.PXPop&&!window.PXPop._lazy?Promise.resolve(window.PXPop):PX_LOAD.script('scripts/pop.js').then(()=>window.PXPop)
 const call=m=>(...a)=>load().then(p=>p&&!p._lazy?p[m]?.(...a):null)
 return {_lazy:true,open:call('open'),select:call('select'),menu:call('menu'),SelectMenu:call('SelectMenu'),ActionMenu:call('ActionMenu'),enhanceSelect:call('enhanceSelect'),enhanceAll:call('enhanceAll'),sync:call('sync'),openMulti:call('openMulti'),openViewSettings:call('openViewSettings'),openNotifications:call('openNotifications'),close(){},destroy(){}}
})()
