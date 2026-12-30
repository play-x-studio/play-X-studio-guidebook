'use strict'
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)]
const cards=all('.sheet'), dots=all('[data-index]'), deck=$('.carousel'), paper=$('#paper'), flip=$('#flip'), select=$('.pick select')
let index=0,back=false,revision=0,transition,start,openCard=-1
const theme=$('#theme')
theme.onclick=()=>{
 const dark=document.body.classList.toggle('night')
 theme.setAttribute('aria-pressed',String(dark))
 theme.title=dark?'밝은 화면으로 전환':'어두운 화면으로 전환'
}
function listCards(){
 const title=document.createElement('h1')
 title.textContent='바이브 코딩 6단계'
 const grid=document.createElement('div');grid.className='catalog'
 cards.forEach((card,i)=>{
  const b=document.createElement('button')
  b.type='button';b.dataset.card=i
  const img=card.querySelector('.picture img').cloneNode()
  img.alt=''
  const heading=document.createElement('strong')
  heading.textContent=card.querySelector('.lesson h2').textContent
  b.append(img,card.querySelector('.lesson .eyebrow').cloneNode(true),heading)
  if(i===index)b.setAttribute('aria-current','step')
  grid.append(b)
 })
 view.append(title,grid)
}
function paint(n,isBack=false,motion=0){
 const current=++revision
 transition?.cancel()
 index=(n+cards.length)%cards.length
 back=isBack
 const card=cards[index]
 cards.forEach((item,i)=>{
   item.inert=i!==index
   if(i===index){item.removeAttribute('aria-hidden');dots[i].setAttribute('aria-current','step')}
   else{item.setAttribute('aria-hidden','true');dots[i].removeAttribute('aria-current')}
   item.classList.toggle('reading',i===index&&back)
 })
 flip.setAttribute('aria-pressed',String(back))
 flip.setAttribute('aria-controls',card.id)
 flip.querySelector('span').textContent=back?'앞면으로 돌아가기':'카드 뒤집기'
 select.value=String(index)
 $('#count').textContent=String(index+1).padStart(2,'0')+' / 06'
 const active=card.querySelector(back?'.detail':'.face')
 $('#announce').textContent=card.getAttribute('aria-label')+' '+(back?'뒷면':'앞면')+' · '+active.querySelector('h2').textContent
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches && active.animate){
   transition=active.animate([{opacity:.28,transform:'translate3d('+motion*20+'px,'+(motion?0:9)+'px,0)'},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:190,easing:'cubic-bezier(.2,.8,.2,1)'})
   transition.onfinish=()=>{if(revision===current)transition=null}
 }
}
const move=step=>paint(index+step,false,step)
$('#next').onclick=e=>{e.currentTarget.focus({preventScroll:true});move(1)}
$('#prev').onclick=e=>{e.currentTarget.focus({preventScroll:true});move(-1)}
dots.forEach((dot,i)=>dot.onclick=()=>{dot.focus({preventScroll:true});paint(i,false,Math.sign(i-index))})
select.onchange=()=>paint(+select.value,false,Math.sign(+select.value-index))
flip.onclick=()=>{flip.focus({preventScroll:true});paint(index,!back)}
deck.onkeydown=e=>{
 if(e.target===select||e.altKey||e.ctrlKey||e.metaKey)return
 const action=({Home:()=>paint(0),End:()=>paint(cards.length-1),ArrowRight:()=>move(1),ArrowLeft:()=>move(-1)})[e.key]
 if(typeof action==='function'){e.preventDefault();action();if(e.target.closest('.dots'))dots[index].focus({preventScroll:true});else if(e.target.closest('.detail'))flip.focus({preventScroll:true})}
}
paper.onchange=e=>{
 const detail=e.target.closest('.detail')
 if(!detail)return
 detail.querySelector('output').textContent=detail.querySelectorAll('input:checked').length+' / 3 확인'
}
paper.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0||e.target.closest('button,label,input'))return
 start={id:e.pointerId,x:e.clientX,y:e.clientY}
 if(e.pointerType==='mouse')paper.setPointerCapture(e.pointerId)
}
paper.onpointercancel=paper.onlostpointercapture=()=>{start=null}
paper.onpointerup=e=>{
 if(start?.id!==e.pointerId)return
 const dx=e.clientX-start.x,dy=e.clientY-start.y
 start=null
 if(Math.abs(dx)>=36&&Math.abs(dx)>Math.abs(dy)*1.3){getSelection()?.removeAllRanges();move(dx<0?1:-1)}
 else if(Math.hypot(dx,dy)<8&&!getSelection()?.toString())paint(index,!back)
}
const view=$('#view'),home=$('#home'),flow=$('#subpage')
const link=(url,txt,style='')=>'<a class="'+style+'" href="#'+url+'">'+txt+'</a>'
const act=(fn,txt,style='primary')=>'<button data-do="'+fn+'" class="'+style+'">'+txt+'</button>'
const actions=(...s)=>'<div class="actions">'+s.join('')+'</div>'
const info=(title,txt)=>'<div class="info"><strong>'+title+'</strong><p>'+txt+'</p></div>'
const message=(heading,body,rest='')=>'<h1>'+heading+'</h1><p>'+body+'</p>'+rest

const policyVersion='2026-12-27.2'
const notice=$('#notice')
const policies='<p><a href="/terms.html" target="_blank" rel="noopener noreferrer">이용약관</a>　<a href="/privacy.html" target="_blank" rel="noopener noreferrer">개인정보처리방침</a></p>'
const contact='<a href="/privacy.html#contact">문의하기</a>'
const logout=()=>act('logout','로그아웃','')
const account='<span data-email></span>'
const reasons={
  cancelled:'Google 계정 선택을 취소했습니다.',
  expired:'인증 시간이 지났습니다. 다시 로그인해 주십시오.',
  account:'기존 계정과 연결할 수 없습니다. 운영자에게 문의해 주십시오.',
  verify:'Google 계정을 확인할 수 없습니다. 이메일 인증을 확인해 주십시오.',
  unavailable:'현재 로그인할 수 없습니다. 잠시 후 다시 시도해 주십시오.'
}
const url=new URL(location.href)
const problem=url.searchParams.get('auth_error')
let feedback=problem?(Object.hasOwn(reasons,problem)?reasons[problem]:'로그인을 마치지 못했습니다. 다시 시도해 주십시오.'):''
if(problem)history.replaceState(null,'',url.pathname+url.hash)
let me,loading=0,busy=false,last='home',autoModalKey=''
const go=dest=>location.hash.slice(1)===dest?render():location.hash=dest
const jumpKey='px-guide-destination'
function safeRoute(hash){
 if(!hash||hash.length>640)return false
 try{
   const decoded=decodeURIComponent(hash)
   if(/^#division(?:\/(?:notice|free|ideas|training|games|me|admin|write|edit|studio)(?:\/(?:[a-z]+(?:=[a-zA-Z0-9_-]{1,80})?|[a-zA-Z0-9_-]{1,80})){0,2}|\/post\/[a-zA-Z0-9_-]{1,80}(?:\?comment=[a-zA-Z0-9_-]{1,80})?|\/search(?:\/[가-힣a-zA-Z0-9 _-]{1,100})?)?$/.test(decoded))return true
   if(/^#lexicon\/[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 ._()+-]{1,100}$/.test(decoded))return true
   return /^#(?:mypage|read|topic|scenes|contents|paths|saved|compare|sources|lexicon|errors|ui|recommend|community)(?:\/[a-zA-Z0-9_-]{1,80}){0,4}$/.test(decoded)
 }catch{return false}
}
function enterGuide(){
 let hash=''
 try{hash=sessionStorage.getItem(jumpKey)||'';sessionStorage.removeItem(jumpKey)}catch{}
 location.replace('/guide/'+(safeRoute(hash)?hash:''))
}
function destination(asked){
 if(asked==='cards')return 'cards'
 if(!me)return asked==='home'?'home':'loading'
 if(asked==='home'&&(location.hash==='#home'||me.stage!=='level'))return 'home'
 if(me.stage==='guest'){
   if(!me.providers?.google)return 'unavailable'
   return asked==='apply'?'apply':'login'
 }
 if(['new','rejected'].includes(me.stage)&&me.policyVersion!==policyVersion)return 'changed'
 if(me.stage==='new')return ['confirm','apply'].includes(asked)?'confirm':'none'
 if(me.stage==='pending'&&asked==='cancel')return 'cancel'
 if(me.stage==='rejected'&&me.canReapply&&asked==='confirm')return 'confirm'
 return me.stage
}
const google=(intent,label)=>'<a class="primary" href="/api/auth/google?intent='+intent+'">'+label+'</a>'
const screens={
 changed:()=>message('안내 내용이 변경되었습니다','새 약관과 개인정보처리방침을 확인한 뒤 다시 신청해 주십시오.',actions(act('reload','새로고침'))),
 loading:()=>message('이용 상태를 확인하고 있습니다','잠시만 기다려 주십시오.'),
 unavailable:()=>message('로그인을 잠시 이용할 수 없습니다','잠시 후 다시 시도해 주십시오.',actions(act('refresh','다시 확인하기'),contact)),
 apply:()=>message('분과 가입을 신청합니다','본인의 Google 계정으로 신청합니다. 분과 운영자가 승인한 뒤 가이드북을 이용할 수 있습니다.',
   info('계정을 확인하기 전에','신청자 구분에 Google 계정 식별자와 확인된 이메일을 사용합니다. 임시 정보는 10분 후 만료됩니다. 기존 회원도 같은 Google 계정으로 한 번 신청하면 보관함과 진도가 유지됩니다.')+policies+actions(google('apply','Google 계정으로 계속하기'),link('login','이미 신청했다면 로그인'))),
 login:()=>message('로그인','가입을 신청할 때 사용한 Google 계정을 선택해 주십시오. 로그인만으로 신청이 접수되지는 않습니다.',
   info('본인 확인','Google 계정 식별자와 확인된 이메일을 사용합니다. 미가입자의 임시 정보는 10분간 유효합니다.')+policies+actions(google('login','Google 계정으로 로그인'),link('apply','처음이라면 가입 신청하기'),contact)),
 none:()=>message('가입 신청이 필요합니다',account+' 계정으로 신청해 주십시오. 기존 회원의 보관함과 진도는 유지됩니다.',actions(link('confirm','가입 신청하기','primary'),act('switch','다른 계정 선택',''))),
 confirm:()=>message('신청 내용을 확인해 주십시오','아직 신청 전입니다. 분과 운영자가 아래 정보를 확인합니다.',
   info(account,'Google 계정 식별자와 확인된 이메일, 신청 시각, 동의 기록을 가입 심사와 계정 관리에 사용합니다. 대기 중에는 30일, 반려 시 14일, 승인 시 탈퇴까지 보관합니다. 동의를 거부할 수 있으며 이 경우 가입 신청은 어렵습니다.')+policies+
   '<label><input type="checkbox" id="agree">[필수] 이용약관에 동의합니다.</label><label><input type="checkbox" id="privacy">[필수] 개인정보 수집·이용에 동의합니다.</label>'+
   actions(act('submit',me.stage==='rejected'?'다시 신청하기':'가입 신청하기'),act('switch','다른 계정 선택',''))),
 pending:()=>{
   const needProfile=me.profileCompleted===false
   return message('가입 신청을 받았습니다','운영자가 확인 중입니다. 나중에 같은 Google 계정으로 로그인해 결과를 확인해 주십시오.',
     info(account,'접수일　'+new Date(me.appliedAt).toLocaleDateString('ko-KR')+'<span data-profile-line></span>')+
     actions(...(needProfile?[act('profile','기본 정보 입력하기','primary')]:[]),act('refresh','승인 상태 확인',needProfile?'secondary':'primary'),link('cancel','신청 취소'),logout()))
 },
 cancel:()=>message('신청을 취소하시겠습니까?',account+'의 대기 중인 신청을 취소합니다.',actions(link('pending','신청 유지하기','primary'),act('cancel','신청 취소하기','secondary'))),
 rejected:()=>message('이번 신청은 승인되지 않았습니다','분과 참여 여부를 확인하기 어렵습니다. 운영자에게 문의해 주십시오.',actions(...(me.canReapply?[link('confirm','다시 신청하기','primary')]:[]),contact,logout())),
 suspended:()=>message('계정 이용이 제한되었습니다','분과 참여 여부를 다시 확인하고 있습니다. 운영자에게 문의해 주십시오.',actions(contact,logout())),
 level:()=>message('시작할 수준을 선택해 주십시오','최초 한 번만 선택합니다. 현재 전문가 과정을 이용할 수 있습니다.',info('전문가','게임의 구조를 설계하고 직접 실행하면서 오류를 해결하고 배포하는 방법을 익힙니다.')+'<p class="note">초보자 · 중급자는 준비 중입니다.</p>'+actions(act('start','전문가 가이드로 시작하기'),logout())),
 continue:()=>message('가입이 승인되었습니다','등록된 전문가 과정으로 이어서 학습합니다.',actions(act('continue','가이드북 열기'),logout()))
}
function openLandingProfileModal(){
 if(!me||!window.PXProfileModal||window.PXProfileModal.isOpen())return
 const email=me.email||''
 window.PXProfileModal.open({
   mode:'signup',
   email,
   draft:me.profileDraft||{},
   onSaved(data){
     me={...me,profileCompleted:true,profileDraft:data.profileDraft||me.profileDraft}
     feedback='기본 정보를 저장했습니다.'
     render()
   },
   async onLogout(){
     try{await api('auth/logout',{})}catch{}
     try{sessionStorage.removeItem(jumpKey)}catch{}
     all('.detail input').forEach(c=>c.checked=false)
     all('.detail output').forEach(c=>c.textContent='0 / 3 확인')
     paint(0)
     autoModalKey=''
     history.replaceState(null,'','#login')
     await refresh()
   },
   onSessionExpired(){
     window.PXProfileModal.close()
     feedback='인증이 만료되었습니다. 같은 Google 계정으로 다시 로그인해 주십시오.'
     void refresh()
   }
 })
}
function render(first=false){
 if(safeRoute(location.hash)){
   try{sessionStorage.setItem(jumpKey,location.hash)}catch{}
   history.replaceState(null,'','#login')
 }
 const route=destination(location.hash.slice(1)||'home')
 if(route==='ready'){window.PXProfileModal?.close?.();enterGuide();return}
 last=route
 const ready=me?.stage==='ready',guest=!me||me.stage==='guest'
 if(!['pending','level'].includes(route)&&window.PXProfileModal?.isOpen?.())window.PXProfileModal.close()
 const access=$('#access'),enroll=$('#enroll')
 const titleText=({ready:'가이드북 열기',level:'시작 수준 선택하기',pending:'승인 상태 확인',rejected:'심사 결과 확인',suspended:'이용 상태 확인',continue:'이어서 시작하기'})[me?.stage]||'가입 신청하기'
 enroll.href=ready?'/guide/':'#apply'
 enroll.querySelector('span').textContent=titleText
 access.href=ready?'/guide/#mypage':'#login'
 const name=guest?'로그인':ready?'마이페이지':'내 계정'
 access.querySelector('span').textContent=name
 access.setAttribute('aria-label',name)
 access.hidden=!['home','cards'].includes(route)
 $('#sign-in').hidden=!guest
 $('#condition').hidden=!guest
 $('.divider').hidden=access.hidden
 $('#library').hidden=route!=='home'
 $('#return').hidden=route==='home'
 document.body.classList.toggle('sub',route!=='home')
 document.body.classList.toggle('overview',route==='cards')
 home.hidden=route!=='home'
 flow.hidden=!home.hidden
 view.replaceChildren()
 notice.setAttribute('role',feedback&&route!=='pending'?'alert':'status')
 notice.textContent=feedback
 if(route!=='loading')feedback=''
 if(route==='cards')listCards()
 else if(home.hidden){
   view.innerHTML=(screens[route]||screens.unavailable)()
   for(const el of all('[data-email]'))el.textContent=me.email
   for(const el of all('[data-profile-line]')){
     const d=me.profileDraft||{}
     const txt=me.profileCompleted&&d.schoolName?[d.name,d.schoolName].filter(Boolean).join(' · '):''
     el.textContent=txt?' · '+txt:''
   }
   if(route==='confirm'){
     const update=()=>{$('[data-do=submit]').disabled=busy||!$('#agree').checked||!$('#privacy').checked}
     $('#agree').onchange=$('#privacy').onchange=update
     update()
   }
   if((route==='pending'||route==='level')&&me?.profileCompleted===false){
     const key=me.email+':'+route
     if(autoModalKey!==key){
       autoModalKey=key
       openLandingProfileModal()
     }
   }
 }
 const title=$(home.hidden?'#view h1':'.intro h1')
 document.title=(home.hidden?title.textContent+' | ':'')+'Play-X Studio 분과 | School-X 연구회'
 if(route==='home'&&openCard!==-1){
   paint(openCard);openCard=-1
   const heading=cards[index].querySelector('h2')
   heading.tabIndex=-1;heading.focus({preventScroll:true})
   if(matchMedia('(max-width:1023px)').matches)deck.scrollIntoView({block:'center'})
   else window.scrollTo(0,0)
   return
 }
 if(!first){window.scrollTo(0,0);title.tabIndex=-1;title.focus({preventScroll:true})}
}
async function api(path,data){
 const response=await fetch('/api/'+path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),
   ...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})})
 const result=await response.json()
 if(!response.ok)throw Object.assign(new Error(result.error?.message),{status:response.status})
 return result
}
async function refresh(silent=false){
 const request=++loading
 let next
 try{next=await api('auth/me?summary=1')}
 catch{next={stage:'guest'};feedback='이용 상태를 확인하지 못했습니다.'}
 if(request!==loading)return
 if(window.PXProfileModal?.isOpen?.()){
   if(next.stage==='guest'||next.profileCompleted===true||next.email!==me?.email){
     window.PXProfileModal.close()
   }else{
     me=next
     return
   }
 }
 if(silent&&me&&me.providers?.google===next.providers?.google&&['stage','email','version','policyVersion','enabled','profileCompleted'].every(key=>me[key]===next[key]))return
 if(me&&me.email&&next.stage==='guest'&&!busy&&next.enabled)feedback='인증이 만료되었습니다. 같은 Google 계정으로 다시 로그인해 주십시오.'
 me=next
 render(silent)
}
view.onclick=async e=>{
 const tile=e.target.closest('[data-card]')
 if(tile){openCard=Number(tile.dataset.card);go('home');return}
 const btn=e.target.closest('[data-do]')
 if(!btn||btn.disabled||busy)return
 const action=btn.dataset.do
 busy=true;btn.disabled=true
 try{
   if(action==='reload'){location.reload();return}
   if(action==='profile'){openLandingProfileModal();return}
   if(action==='refresh'){
     if(me.stage==='pending')feedback='승인 상태를 다시 확인했습니다.'
   }else if(['logout','switch','cancel'].includes(action)){
     window.PXProfileModal?.clearDraft?.(me?.email)
     window.PXProfileModal?.close?.()
     autoModalKey=''
     await api(action==='cancel'?'membership/cancel':'auth/logout',action==='cancel'?{version:me.version}:{})
     try{sessionStorage.removeItem(jumpKey)}catch{}
     all('.detail input').forEach(c=>c.checked=false)
     all('.detail output').forEach(c=>c.textContent='0 / 3 확인')
     paint(0)
     history.replaceState(null,'',action==='switch'?'#login':'#home')
   }else if(action==='submit'){
     if(!$('#agree').checked||!$('#privacy').checked)return
     autoModalKey=''
     await api('membership/apply',{acceptTerms:true,acceptPrivacy:true,termsVersion:policyVersion,privacyVersion:policyVersion,version:me.version})
     history.replaceState(null,'','#status')
   }else if(action==='start'||action==='continue'){
     const result=await api(action==='start'?'onboarding/level':'membership/continue',action==='start'?{level:'expert'}:{})
     if(result.stage==='ready'){enterGuide();return}
   }
   await refresh()
 }catch(err){
   feedback=err.status?err.message:'처리 결과를 확인하지 못했습니다. 상태를 다시 확인해 주십시오.'
   await refresh()
 }finally{busy=false;if(btn.isConnected)btn.disabled=false;$('#agree')?.onchange()}
}
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&last==='cards')go('home')})
window.addEventListener('hashchange',()=>{
 render()
 if(!busy&&me&&['#login','#apply'].includes(location.hash))refresh(true)
})
window.addEventListener('pageshow',e=>{if(e.persisted)refresh(true)})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)refresh(true)})
render(true)
refresh(true)
