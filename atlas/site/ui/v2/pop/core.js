// Play-X 전역 팝오버 코어(px-pop): 활성 팝오버 1개 상태 머신 · visualViewport 잘림 0px 배치 · 선택/동작 메뉴 · <select> 무손실 래핑
// reader.js에 결합되어 식별자 축약 없이 압축되므로 내부 이름을 짧게 씁니다. 공개 API는 window.PXPop 하나입니다.
;(()=>{'use strict'
const W=window,D=document
if(W.PXPop&&!W.PXPop._lazy)return
// 전역 esc·icon은 호출 시점에 찾습니다(결합 순서와 무관, 없으면 자체 처리).
const ES=s=>typeof esc=='function'?esc(s??''):String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const IC=(n,z=16)=>typeof W.icon=='function'?W.icon(n,z):''
const CH='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const cho=s=>String(s).toLowerCase().replace(/[가-힣]/g,c=>CH[(c.charCodeAt(0)-44032)/588|0])
// 일치 위치를 돌려줍니다. 초성만 입력하면 초성끼리 비교하고, 글자 수가 같아 위치를 강조에 그대로 씁니다.
const find=(l,q)=>{l=String(l??'').toLowerCase();q=String(q).toLowerCase();let i=l.indexOf(q);if(i<0&&/^[ㄱ-ㅎ]+$/.test(q))i=cho(l).indexOf(q);return i}
const NP=typeof HTMLElement=='function'&&typeof HTMLElement.prototype.showPopover=='function'
const MQ=W.matchMedia?.('(max-width: 767px), (max-height: 480px) and (orientation: landscape)')
let cur=null,fx=null,rev=0,uid=0,kb=0,X=null,R=null
// 마지막 입력이 키보드였는지 기억합니다('keydown' < 'l' < 'pointerdown'). 키보드로 연 메뉴는 첫 항목을 활성화합니다.
for(const n of['keydown','pointerdown'])D.addEventListener(n,e=>kb=e.type<'l',true)
const css=()=>W.PX_LOAD?.style?W.PX_LOAD.style('styles/pop.css'):Promise.resolve()
const ext=()=>X?Promise.resolve(X):W.PX_LOAD?.script?W.PX_LOAD.script('scripts/pop-extra.js').then(()=>X||Promise.reject(Error('pop-extra'))):Promise.reject(Error('pop-extra'))
const vp=()=>{const v=W.visualViewport;return v?[v.offsetLeft,v.offsetTop,v.width,v.height]:[0,0,innerWidth,innerHeight]}
const foc=t=>t?.isConnected&&t.focus({preventScroll:true})
const att=(e,a)=>{for(const k in a)e.setAttribute(k,a[k])}
const ok=(x,i)=>{const it=x.it[i];return it&&!it.sep&&it.head==null&&!it.disabled}
const mv=(x,f,d)=>{const n=x.it.length;for(let k=1;k<=n;k++){const i=((f+d*k)%n+n)%n;if(ok(x,i))return i}return -1}
const isSel=(x,it)=>x.o.value!=null?String(it.value)==String(x.o.value):!!it.selected
const sp=(c,h,t='span')=>'<'+t+' class="px-pop-'+c+'">'+h+'</'+t+'>'

function fade(x){const b=x.b,s=b.scrollTop;x.p.toggleAttribute('data-fade-top',s>1);x.p.toggleAttribute('data-fade-bot',s+b.clientHeight<b.scrollHeight-1)}

// 가시 영역(visualViewport) + 외곽 8px + 앵커 간격 6px 안에서 폭 → 뒤집기 → 좌우 밀기 → 최대 높이 순으로 정합니다.
function place(x){
 const{p,t,o,b}=x,[vx,vy,vw,vh]=vp(),r=t.getBoundingClientRect(),M=8,G=6
 if(!t.isConnected||!(r.width||r.height)||r.bottom<vy||r.top>vy+vh||r.right<vx||r.left>vx+vw)return close()
 const w=Math.min(o.kind=='select'?Math.max(r.width,o.width||200):Math.min(o.width||240,360),vw-2*M)
 p.style.width=w+'px'
 const h=p.offsetHeight-b.clientHeight+b.scrollHeight,dn=vy+vh-r.bottom-G-M,up=r.top-vy-G-M,top=h>dn&&up>dn,mh=Math.min(420,top?up:dn),l=o.align=='end'?r.right-w:r.left
 p.style.maxHeight=mh+'px'
 p.style.left=Math.max(vx+M,Math.min(l,vx+vw-M-w))+'px'
 p.style.top=(top?r.top-G-Math.min(h,mh):r.bottom+G)+'px'
 p.dataset.side=top?'top':'bottom'
 fade(x)
}
const lay=x=>x.mode=='pop'?place(x):fade(x)
const sch=x=>x.raf||(x.raf=requestAnimationFrame(()=>{x.raf=0;cur==x&&lay(x)}))

function draw(x){
 const S=x.o.kind=='select',id=x.p.id
 x.it=x.o.items||[]
 x.L.innerHTML=x.it.map((it,i)=>{
  if(it.sep)return '<div class="px-pop-sep" role="separator"></div>'
  if(it.head!=null)return '<div class="px-pop-gh" role="presentation">'+ES(it.head)+'</div>'
  const tg=it.href?'a':'div',hf=it.href?' href="'+ES(it.href)+'"':''
  const ex=it.attrs?Object.entries(it.attrs).map(([k,v])=>v===''?' '+k:' '+k+'="'+ES(v)+'"').join(''):''
  return '<'+tg+hf+ex+' class="px-pop-item'+(it.danger?' is-danger':'')+'" id="'+id+'-'+i+'" data-i="'+i+'" role="'+(S?'option" aria-selected="'+isSel(x,it):'menuitem')+'"'+(it.disabled?' aria-disabled="true"':'')+'>'+(it.icon?sp('ic',IC(it.icon)):'')+sp('tx',sp('lb',ES(it.label))+(it.desc?sp('ds',ES(it.desc)):''))+(it.count!=null&&it.count!==''?'<span class="px-pop-ct"'+(it.countAttr?' '+it.countAttr:'')+'>'+ES(it.count)+'</span>':'')+(it.kbd?sp('kb',ES(it.kbd),'kbd'):'')+(S&&isSel(x,it)?sp('ck',IC('check')):'')+'</'+tg+'>'
 }).join('')
}
function act(x,i,s){
 x.L.querySelector('[data-active]')?.removeAttribute('data-active')
 const e=i>=0&&x.L.querySelector('[data-i="'+i+'"]')
 x.a=e?i:-1
 if(e){e.setAttribute('data-active','');x.L.setAttribute('aria-activedescendant',e.id);s&&e.scrollIntoView({block:'nearest'})}else x.L.removeAttribute('aria-activedescendant')
}
const ini=x=>{const S=x.o.kind=='select';let a=S?x.it.findIndex((it,i)=>ok(x,i)&&isSel(x,it)):-1;a<0&&(S||kb)&&(a=mv(x,-1,1));act(x,a,1)}
// 같은 글자를 거듭 누르면 다음 일치 항목으로 돕니다(ㅅ → 사회 → 수학 → 실과).
function ta(x,k){
 clearTimeout(x.tt);x.tt=setTimeout(()=>x.q='',700)
 const q=x.q=(x.q||'')+k,one=[...q].every(c=>c==q[0]),s=one?q[0]:q,n=x.it.length,st=one?x.a+1:Math.max(x.a,0)
 for(let j=0;j<n;j++){const i=(st+j)%n;if(ok(x,i)&&!find(x.it[i].label,s))return act(x,i,1)}
}
function pick(x,i){
 if(!ok(x,i))return
 const it=x.it[i],o=x.o
 close(1)
 if(o.kind=='select')o.value=it.value
 o.onSelect?.(it,i);it.onSelect?.(it)
 if(it.href&&!o.onSelect&&!it.onSelect)location.href=it.href
}
const NAV={ArrowDown:x=>mv(x,x.a,1),ArrowUp:x=>mv(x,x.a<0?0:x.a,-1),Home:x=>mv(x,-1,1),End:x=>mv(x,0,-1)}
// IME 조합 중에는 Enter·Esc를 건드리지 않습니다. Esc는 열린 팝오버 하나만 닫고 트리거로 초점을 돌립니다.
function key(x,e){
 if(e.isComposing||e.keyCode==229)return
 const k=e.key||'',n=NAV[k],s=k=='Enter'||k==' '&&!x.q
 if(k=='Escape'){e.preventDefault();e.stopPropagation();return close(1)}
 if(!x.L||!x.L.contains(D.activeElement))return
 if(k=='Tab')return x.mode=='pop'&&close(1)
 if(n||s||k.length==1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();n?act(x,n(x),1):s?pick(x,x.a):ta(x,k)}
}

// 인스턴스 리스너는 AbortController 하나로 묶어 닫을 때 한꺼번에 풉니다.
function wire(x){
 const{t}=x,g={capture:true,signal:x.ac.signal},v=W.visualViewport,f=()=>sch(x),out=e=>{const P=e.composedPath();P.includes(x.box)||P.includes(t)||close()}
 att(t,{'aria-expanded':'true','aria-controls':(x.L||x.p).id})
 D.addEventListener('pointerdown',out,g)
 D.addEventListener('focusin',out,g)
 D.addEventListener('keydown',e=>key(x,e),g)
 D.addEventListener('scroll',e=>x.p.contains(e.target)?fade(x):x.mode=='pop'&&f(),{...g,passive:true})
 W.addEventListener('hashchange',()=>close(),g)
 if(x.mode=='pop'){W.addEventListener('resize',f,g);v?.addEventListener('resize',f,g);v?.addEventListener('scroll',f,g)}
 if(W.ResizeObserver){const o=new ResizeObserver(f);o.observe(x.p);x.mode=='pop'&&o.observe(t);x.un.push(()=>o.disconnect())}
 const m=new MutationObserver(()=>t.isConnected||close());m.observe(D.body,{childList:true,subtree:true});x.un.push(()=>m.disconnect())
}

// opening → open → closing → closed. 새로 열면 이전 인스턴스를 먼저 정리하고, rev로 늦게 끝난 비동기 열기를 버립니다.
async function open(o){
 o={kind:'select',...o}
 if(o.kind=='action')o.kind='menu'
 if(!o.align&&typeof o.placement=='string'&&o.placement.endsWith('end'))o.align='end'
 if(!o.label&&o.title)o.label=o.title
 if(!o.head&&o.headerHTML)o.head=o.headerHTML
 const t=o.trigger
 if(cur&&cur.t==t&&o.toggle!==false)return close(1),null
 close();const r=rev
 try{await css()}catch{return null}
 if(r!=rev||!t?.isConnected)return null
 const p=D.createElement('div'),x={o,t,p,box:p,ac:new AbortController,a:-1,un:[]}
 p.className='px-pop'+(o.cls?' '+o.cls:'');p.id=o.id||'pxp-'+ ++uid;p.tabIndex=-1;p.dataset.kind=o.kind
 p.innerHTML=(o.head?sp('head',o.head,'div'):'')+sp('body','','div')+(o.foot?sp('foot',o.foot,'div'):'')
 x.b=p.querySelector('.px-pop-body')
 if(o.kind=='custom'){att(p,{role:'dialog','aria-label':o.label||''});o.render?.(x)}
 else{
  const L=x.L=D.createElement('div')
  L.className='px-pop-list';L.id=p.id+'l';L.tabIndex=-1;att(L,{role:o.kind=='select'?'listbox':'menu','aria-label':o.label||''})
  x.b.append(L);draw(x)
  L.addEventListener('click',e=>{const c=e.target.closest('[data-i]');if(c){e.preventDefault();pick(x,+c.dataset.i)}})
  L.addEventListener('pointermove',e=>{const i=+e.target.closest('[data-i]')?.dataset.i;i!=x.a&&ok(x,i)&&act(x,i)})
 }
 // 767px 이하·가로 스마트폰·위아래 모두 헤더+푸터+2행이 안 들어가면 바텀 시트로 승격합니다.
 let s=0
 if(o.sheet!==false){const q=t.getBoundingClientRect(),[,vy,,vh]=vp();if(o.sheet||MQ?.matches||Math.max(q.top-vy,vy+vh-q.bottom)-20<(o.head?52:0)+(o.foot?60:0)+104)s=await ext().catch(()=>0)}
 if(r!=rev||!t.isConnected)return null
 fx&&fin(fx);cur=x
 if(s)s.sheet(x)
 else{
  x.mode='pop';const dl=t.closest('dialog[open]')
  // popover 최상위 계층은 #bar의 backdrop-filter와 모달 대화상자를 모두 넘습니다. 모달 안 트리거는 그 대화상자 자손으로 둬야 눌립니다.
  if(NP){p.setAttribute('popover','manual');(dl||D.body).append(p);try{p.showPopover()}catch{}}
  else{const h=dl||(R||=Object.assign(D.createElement('div'),{id:'px-pop-root'}));h.isConnected||D.body.append(h);h.append(p)}
 }
 wire(x)
 x.box.dataset.state='opening'
 lay(x)
 if(cur!=x)return null
 x.L&&ini(x)
 x.h=x.box.offsetWidth
 x.box.dataset.state='open'
 foc(x.L||x.mode=='pop'&&p.querySelector('[autofocus],input,button:not([disabled]),[href]')||p)
 return x
}
function close(a,b){
 if(typeof a=='string'){if(!cur||cur.o.owner&&cur.o.owner!=a)return;a=b}
 const f=!!a
 rev++
 const x=cur;if(!x)return
 cur=null;x.ac.abort();x.un.forEach(u=>u());cancelAnimationFrame(x.raf);clearTimeout(x.tt)
 x.t.setAttribute('aria-expanded','false')
 fx&&fin(fx);fx=x
 x.box.dataset.state='closing'
 x.ft=setTimeout(()=>fin(x),x.mode=='sheet'?240:120)
 f&&(x.mode=='pop'?foc(x.t):x.rf=1)
 x.o.onClose?.(x)
}
function fin(x){clearTimeout(x.ft);fx==x&&(fx=null);x.end?.();x.box.remove();x.rf&&foc(x.t)}

// <select>는 값의 정본으로 남깁니다(id·name·required·FormData 보존). 화면용 단추는 CSS를 받은 뒤에만 붙입니다.
const rd=s=>{const a=[];let g;for(const op of s.options){if(op.hidden)continue;const P=op.parentNode,d=op.dataset;P!=g&&P.tagName=='OPTGROUP'&&a.push({head:P.label});g=P;a.push({value:op.value,label:op.label,desc:d.desc,icon:d.icon,count:d.count,disabled:op.disabled||P.disabled})}return a}
function enhanceSelect(s,eo={}){
 if(!s||s.tagName!='SELECT'||s.multiple||s.size>1||'pxNative' in s.dataset)return Promise.resolve(null)
 return s._pxp||=css().then(()=>{
  if(!s.isConnected)return s._pxp=null
  const b=D.createElement('button'),L=s.labels?.[0]
  let n=s.getAttribute('aria-label')||eo.label
  if(!n&&L){const c=L.cloneNode(1);c.querySelectorAll('select,button').forEach(e=>e.remove());n=c.textContent.trim()}
  b.type='button';b.className='px-pop-trig'+(eo.className?' '+eo.className:'');b.id=(s.id||'pxs'+ ++uid)+'-pop'
  att(b,{role:'combobox','aria-haspopup':'listbox','aria-expanded':'false'})
  n&&b.setAttribute('aria-label',n)
  if(L&&s.id&&L.htmlFor==s.id)L.htmlFor=b.id
  b.innerHTML='<span class="px-pop-val"></span>'+IC('chevron-down')
  s._pxb=b;s.before(b)
  s.classList.add('px-pop-native-hidden');att(s,{'aria-hidden':'true',tabindex:'-1'})
  const go=()=>open({...eo,trigger:b,kind:'select',items:rd(s),value:s.value,label:n,onSelect:it=>{if(s.value!=it.value){s.value=it.value;for(const e of['input','change'])s.dispatchEvent(new Event(e,{bubbles:true}))}}})
  b.addEventListener('click',go)
  b.addEventListener('keydown',e=>{const k=e.key||'';if(cur?.t==b||e.isComposing)return;if(k=='ArrowDown'||k=='ArrowUp'){e.preventDefault();go()}else if(k.length==1&&k!=' '&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();go().then(x=>x?.L&&ta(x,k))}})
  s.addEventListener('change',()=>sync(s))
  s.addEventListener('invalid',()=>b.setAttribute('aria-invalid','true'))
  s.form?.addEventListener('reset',()=>setTimeout(sync,0,s))
  new MutationObserver(()=>sync(s)).observe(s,{childList:true,subtree:true,attributes:true,characterData:true})
  sync(s);return b
 },()=>s._pxp=null)
}
// form.reset()·disabled·옵션 교체·코드에서 바꾼 value를 화면 단추에 즉시 반영합니다.
function sync(s){
 const b=s?._pxb;if(!b)return
 const op=s.options[s.selectedIndex]
 b.firstChild.textContent=op?op.label:''
 b.disabled=s.disabled
 s.validity?.valid&&b.removeAttribute('aria-invalid')
 if(cur?.t==b){if(s.disabled)return close();cur.o.items=rd(s);cur.o.value=s.value;draw(cur);ini(cur)}
}
const enhanceAll=(r=D,o)=>Promise.all([...r.querySelectorAll('select')].map(s=>enhanceSelect(s,o)))
const lz=n=>async o=>(await css(),(await ext())[n](o))
const select=o=>open({...o,kind:'select'}),menu=o=>open({...o,kind:'menu'})
const destroy=ow=>{if(!ow||cur?.o?.owner==ow)close(false)}
W.PXPop={open,close,destroy,select,menu,SelectMenu:select,ActionMenu:menu,enhanceSelect,enhanceAll,sync,openMulti:lz('multi'),openViewSettings:lz('view'),openNotifications:lz('notif'),get current(){return cur},_registerExtra:e=>{X=e},_i:{ES,IC,sp,cho,find,vp,MQ}}
})()
