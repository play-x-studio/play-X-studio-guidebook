'use strict'
// 대화는 회원별 격리 IndexedDB(px-guide-chat-<owner>)에, 설정과 사용량은 회원별 키(px-guide-u:<owner>:chat)에 둡니다.
// 다른 회원의 대화와 사용량을 읽거나 합치지 않습니다. 저장이 막히면 이 창에서만 유지합니다.
const chatStore=(()=>{
 const LIMIT=100
 const defaults={effort:'auto',petSize:'m',petSide:'right',petStill:false,petHidden:false,petHouse:true,petHome:false,petPos:null,petHomePos:null,walk:true,listOpen:true,saveHistory:true,greeted:false,windowPos:null,device:'',usage:{}}
 const PET_MIRROR_KEYS=['petSize','petSide','petStill','petHidden','petHouse','petHome','petPos','petHomePos','walk']
 const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('')
 const safeKey=id=>String(id||'').replace(/[^a-zA-Z0-9_-]/g,c=>'_'+c.charCodeAt(0).toString(16)+'_')
 const isOffline=()=>location.protocol==='file:'||window.PX_AUTH_ENDPOINT===false

 const settings={...defaults}
 if(isOffline()){
  const stored=readStore('chat',{})
  if(stored&&typeof stored==='object'&&!Array.isArray(stored))Object.assign(settings,stored)
 }
 if(!/^[a-f0-9]{24}$/.test(settings.device))settings.device=uid()

 const memory=new Map()
 let ownerId=''
 let ownerKey=''
 let base=null
 let durable=true

 function closeDb(){
  const prev=base
  base=null
  if(prev)prev.then(db=>{try{db?.close?.()}catch{}}).catch(()=>{})
 }
 function dbName(){
  if(ownerKey)return 'px-guide-chat-'+ownerKey
  if(isOffline())return 'px-guide-chat'
  return ''
 }
 function storeKey(){
  if(ownerKey)return 'u:'+ownerKey+':chat'
  if(isOffline())return 'chat'
  return ''
 }
 function mirrorPetPrefs(){
  if(!ownerKey)return
  const snap={}
  for(const k of PET_MIRROR_KEYS)snap[k]=settings[k]
  saveStore('chat',snap)
 }
 function save(patch){
  Object.assign(settings,patch)
  const key=storeKey()
  if(!key)return false
  const ok=saveStore(key,settings)
  if(ownerKey)mirrorPetPrefs()
  return ok
 }
 function setOwner(nextUserId,{inheritCalm=false}={}){
  const nextId=String(nextUserId||'').trim()
  const nextKey=nextId?safeKey(nextId):''
  if(nextKey&&nextKey===ownerKey&&ownerId===nextId)return
  closeDb()
  memory.clear()
  durable=true
  ownerId=nextId
  ownerKey=nextKey
  const savedUser=nextKey?readStore('u:'+nextKey+':chat',null):null
  const next={...defaults}
  if(savedUser&&typeof savedUser==='object'&&!Array.isArray(savedUser)){
   Object.assign(next,savedUser)
  }else if(inheritCalm){
   next.petStill=true
  }
  if(!/^[a-f0-9]{24}$/.test(next.device))next.device=uid()
  if(!next.usage||typeof next.usage!=='object'||Array.isArray(next.usage))next.usage={}
  for(const k of Object.keys(settings))delete settings[k]
  Object.assign(settings,next)
  if(nextKey){
   saveStore('u:'+nextKey+':chat',settings)
   mirrorPetPrefs()
  }
 }
 function resetRuntime(){
  closeDb()
  memory.clear()
  ownerId=''
  ownerKey=''
  durable=true
  for(const k of Object.keys(settings))delete settings[k]
  Object.assign(settings,{...defaults,device:uid(),usage:{}})
 }
 async function purgeOwner(targetUserId){
  const key=safeKey(targetUserId||ownerId)
  if(!key)return
  if(key===ownerKey)resetRuntime()
  try{localStorage.removeItem('px-guide-u:'+key+':chat')}catch{}
  const name='px-guide-chat-'+key
  if(typeof indexedDB==='undefined')return
  await new Promise(resolve=>{
   let settled=false
   const finish=()=>{if(!settled){settled=true;resolve()}}
   const timer=setTimeout(finish,1500)
   try{
    const req=indexedDB.deleteDatabase(name)
    req.onsuccess=req.onerror=req.onblocked=()=>{clearTimeout(timer);finish()}
   }catch{
    clearTimeout(timer);finish()
   }
  })
 }
 const open=()=>{
  const name=dbName()
  if(!name)return Promise.resolve(null)
  if(base)return base
  base=new Promise(resolve=>{
   let ask
   try{ask=indexedDB.open(name,1)}catch{durable=false;resolve(null);return}
   ask.onupgradeneeded=()=>ask.result.createObjectStore('conversations',{keyPath:'id'}).createIndex('status','status')
   ask.onsuccess=()=>{ask.result.onversionchange=()=>{ask.result.close();if(base)base=null};resolve(ask.result)}
   ask.onerror=ask.onblocked=()=>{durable=false;resolve(null)}
  })
  return base
 }
 const work=async(mode,fn)=>{
  const db=settings.saveHistory?await open():null
  if(!db)return null
  return new Promise((resolve,reject)=>{const tx=db.transaction('conversations',mode),req=fn(tx.objectStore('conversations'));tx.oncomplete=()=>resolve(req?.result);tx.onerror=tx.onabort=()=>reject(tx.error)})
 }
 async function list(status='active'){
  const rows=new Map((await work('readonly',s=>s.getAll()).catch(()=>[])||[]).map(c=>[c.id,c]))
  for(const c of memory.values())rows.set(c.id,c)
  return [...rows.values()].filter(c=>c.status===status).sort((a,b)=>b.updatedAt-a.updatedAt)
 }
 const get=async id=>memory.get(id)||await work('readonly',s=>s.get(id)).catch(()=>null)||null
 /** 저장 공간이 없으면 false를 돌려주고 대화는 메모리에 남깁니다. */
 async function put(c){
  const copy=JSON.parse(JSON.stringify(c))
  if(!settings.saveHistory){memory.set(c.id,copy);return true}
  try{const ok=await work('readwrite',s=>s.put(copy));if(ok===null){memory.set(c.id,copy);return false}memory.delete(c.id);return true}catch{memory.set(c.id,copy);return false}
 }
 async function remove(id){memory.delete(id);const db=await open();if(db)await new Promise(r=>{const tx=db.transaction('conversations','readwrite');tx.objectStore('conversations').delete(id);tx.oncomplete=tx.onerror=()=>r()})}
 async function clear(){memory.clear();const db=await open();if(db)await new Promise(r=>{const tx=db.transaction('conversations','readwrite');tx.objectStore('conversations').clear();tx.oncomplete=tx.onerror=()=>r()})}
 /** 오래된 대화는 지우지 않고 보관함으로 옮깁니다. */
 async function tidy(){for(const c of (await list()).slice(LIMIT)){c.status='archived';c.archivedAt=Date.now();await put(c)}}
 const create=title=>({id:uid(),title:title.replace(/\s+/g,' ').trim().slice(0,42),status:'active',createdAt:Date.now(),updatedAt:Date.now(),archivedAt:0,messages:[]})
 const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())
 function count(kind,used={}){
  const all=Object.fromEntries(Object.entries(settings.usage||{}).sort().slice(-62)),d=all[day()]||={ai:0,free:0,input:0,output:0}
  if(kind==='ai')d.ai++;else d.free++
  d.input+=used.input||0;d.output+=used.output||0;save({usage:all})
 }
 function usage(){
  const zero=()=>({ai:0,free:0,input:0,output:0}),today={...zero(),...(settings.usage?.[day()]||{})},month=zero()
  for(const [k,v] of Object.entries(settings.usage||{}))if(k.startsWith(day().slice(0,7)))for(const f in month)month[f]+=v[f]||0
  return {today,month}
 }
 const markdown=c=>'# '+c.title+'\n\n'+new Date(c.createdAt).toLocaleString('ko-KR')+'\n\n'+c.messages.map(m=>m.role==='user'?'## 질문\n\n'+m.text:'## 답변\n\n'+m.text+(m.sources?.length?'\n\n'+m.sources.map(s=>'- ['+s.n+'] '+s.title+(s.url?' · '+s.url:'')).join('\n'):'')).join('\n\n')+'\n'
 return {settings,save,setOwner,resetRuntime,purgeOwner,ownerId:()=>ownerId,list,get,put,remove,clear,tidy,create,count,usage,markdown,durable:()=>durable&&settings.saveHistory}
})()
