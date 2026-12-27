// Play-X 팝오버 확장(scripts/pop-extra.js, 지연 로드): 다중 조건 · 보기 설정 · 알림 · 바텀 시트 승격
// 배치·키보드·바깥 클릭·Esc·포커스 복귀는 코어(PXPop.open)가 맡고, 여기서는 내용과 시트만 그립니다.
;(()=>{'use strict'
const P=window.PXPop
if(!P||P._x)return
P._x=1
const D=document,{ES,IC,sp,find}=P._i
let N=0
const seg=(k,os,v,lab)=>{const n='pxr'+ ++N;return '<div class="px-pop-seg" role="radiogroup" aria-label="'+ES(lab)+'">'+os.map(([a,l])=>'<label><input type="radio" name="'+n+'" data-k="'+ES(k)+'" value="'+ES(a)+'"'+(String(a)==String(v)?' checked':'')+'><span>'+ES(l)+'</span></label>').join('')+'</div>'}
const tx=(l,d)=>sp('tx',sp('lb',l)+(d?sp('ds',ES(d)):''))
const sw=(t,on)=>'<label class="px-pop-sw">'+tx(ES(t.label),t.desc)+'<input type="checkbox" role="switch" data-k="'+ES(t.key)+'"'+(on?' checked':'')+'></label>'
const hl=(l,q)=>{l=String(l??'');const i=q?find(l,q):-1;return i<0?ES(l):ES(l.slice(0,i))+'<b>'+ES(l.slice(i,i+q.length))+'</b>'+ES(l.slice(i+q.length))}
const btn=(a,l,c='')=>'<button type="button" class="px-pop-btn'+c+'" data-act="'+a+'">'+l+'</button>'
const empty=t=>sp('empty',t,'p')

// 다중 조건: 바꾸는 즉시 적용하고 150ms 뒤 onChange(state, setFooterCount)로 건수를 받습니다.
function multi(o){
 const rawS=o.sections||[],S=[],T=[...(o.toggles||[])]
 for(const s of rawS){
  if(s.type=='switch'||s.kind=='switch')(s.items||[]).forEach(i=>T.push({key:i.key||i.value,label:i.label,desc:i.desc,on:!!(i.checked||i.selected||i.on),def:!!i.def}))
  else S.push({...s,key:s.key||s.id||'axis',kind:s.kind||s.type||'checks',items:(s.items||[]).map(i=>({...i,checked:!!(i.checked||i.selected)}))})
 }
 const V={},G={},n=S.reduce((a,s)=>a+s.items.length,0)
 S.forEach(s=>V[s.key]=new Set((o.value?.[s.key]||s.items.filter(i=>i.checked).map(i=>i.value)).map(String)))
 T.forEach(t=>G[t.key]=o.value?.[t.key]??!!t.on)
 let q='',tm=0,fire=()=>{}
 const out=()=>{const r={...G};S.forEach(s=>r[s.key]=[...V[s.key]]);return r}
 const applyLab=o.footer?.applyLabel||'결과 보기'
 const resetLab=o.footer?.resetLabel||'초기화'
 return P.open({...o,kind:'custom',cls:'px-pop--multi',width:o.width||320,label:o.title||'조건 선택',
  head:o.search??n>10?'<label class="px-pop-search">'+IC('search')+'<input type="search" placeholder="'+ES(o.placeholder||'검색')+'" aria-label="항목 검색" autocomplete="off" enterkeyhint="search"></label>':'',
  foot:btn('reset',ES(resetLab))+btn('done','<span class="px-pop-n">'+ES(applyLab)+'</span>',' is-primary'),
  onClose:x=>{tm&&(clearTimeout(tm),fire());o.onClose?.(x)},
  render:x=>{
   const p=x.p,setN=c=>{const e=p.querySelector('.px-pop-n');if(e&&c!=null)e.textContent=typeof c=='string'?c:Number(c).toLocaleString('ko-KR')+'개 보기'}
   x.setFooterCount=setN
   fire=()=>{tm=0;Promise.resolve(o.onChange?.(out(),setN)).then(c=>typeof c=='number'&&setN(c))}
   const lab=()=>p.querySelectorAll('[data-all]').forEach(e=>{const s=S.find(s=>s.key==e.dataset.all);e.textContent=s.items.every(i=>V[s.key].has(String(i.value)))?'모두 해제':'모두 선택'})
   const ch=()=>{clearTimeout(tm);tm=setTimeout(fire,150);lab()}
   // 0건 항목도 순서를 바꾸지 않고 흐린 글자로만 둡니다.
   const draw=()=>{x.b.innerHTML=(S.map(s=>{const L=s.items.filter(i=>!q||find(i.label,q)>=0),C=s.kind=='chips',k=ES(s.key);return L.length?'<section class="px-pop-sec"><div class="px-pop-sh"><span>'+ES(s.title||'')+'</span>'+(s.all===false?'':'<button type="button" class="px-pop-all" data-all="'+k+'"></button>')+'</div><div class="px-pop-'+(C?'chips':'checks')+'">'+L.map(i=>{const on=V[s.key].has(String(i.value)),z=i.count!=null&&+i.count==0?' is-zero':'';return C?'<button type="button" class="px-pop-chip'+z+'" data-k="'+k+'" data-v="'+ES(i.value)+'" aria-pressed="'+on+'">'+hl(i.label,q)+'</button>':'<label class="px-pop-chk'+z+'"><input type="checkbox" data-k="'+k+'" value="'+ES(i.value)+'"'+(on?' checked':'')+'>'+sp('lb',hl(i.label,q))+(i.count!=null?sp('ct',ES(i.count)):'')+'</label>'}).join('')+'</div></section>':''}).join('')||empty(q?'검색 결과가 없습니다.':'고를 항목이 없습니다.'))+(T.length?'<div class="px-pop-tg">'+T.map(t=>sw(t,G[t.key])).join('')+'</div>':'');lab()}
   x.update=(nextS,nextLabel)=>{if(Array.isArray(nextS)){S.length=0;T.length=0;for(const s of nextS){if(s.type=='switch'||s.kind=='switch')(s.items||[]).forEach(i=>T.push({key:i.key||i.value,label:i.label,desc:i.desc,on:!!(i.checked||i.selected||i.on),def:!!i.def}));else S.push({...s,key:s.key||s.id||'axis',kind:s.kind||s.type||'checks',items:(s.items||[]).map(i=>({...i,checked:!!(i.checked||i.selected)}))})}S.forEach(s=>V[s.key]=new Set(s.items.filter(i=>i.checked).map(i=>String(i.value))));T.forEach(t=>G[t.key]=!!t.on);draw()}if(nextLabel!=null)setN(nextLabel)}
   draw();if(o.total!=null)setN(o.total)
   p.addEventListener('input',e=>{if(e.target.type=='search'){q=e.target.value.trim();draw()}})
   p.addEventListener('change',e=>{const t=e.target,k=t.dataset.k;if(!k)return;t.getAttribute('role')=='switch'?G[k]=t.checked:V[k][t.checked?'add':'delete'](t.value);ch()})
   p.addEventListener('click',e=>{
    const c=e.target.closest('[data-v],[data-all],[data-act]');if(!c)return
    const d=c.dataset
    if(d.v!=null){const on=c.getAttribute('aria-pressed')!='true';c.setAttribute('aria-pressed',on);V[d.k][on?'add':'delete'](d.v);ch()}
    else if(d.all){const s=S.find(s=>s.key==d.all),on=c.textContent!='모두 해제';s.items.forEach(i=>V[s.key][on?'add':'delete'](String(i.value)));p.querySelectorAll('[data-k="'+CSS.escape(d.all)+'"]').forEach(i=>i.type=='checkbox'?i.checked=on:i.setAttribute('aria-pressed',on));ch()}
    else if(d.act=='reset'){S.forEach(s=>V[s.key].clear());T.forEach(t=>G[t.key]=!!t.def);draw();if(o.onReset)o.onReset();else ch()}
    else if(d.act=='done'){P.close(1);o.onApply?.(out())}
   })
  }})
}

// 보기 설정(폭 280px): 세그먼트는 기본 라디오라 화살표 키 이동을 그대로 받습니다.
function view(o){
 let Gs=o.groups,Ts=o.toggles||[]
 if(!Gs&&Array.isArray(o.rows)){
  Gs=o.rows.filter(r=>r.type!='switch').map(r=>({key:r.key,label:r.label,options:(r.options||[]).map(x=>Array.isArray(x)?x:[x.value,x.label])}))
  Ts=o.rows.filter(r=>r.type=='switch').map(r=>({key:r.key,label:r.label,desc:r.desc,def:!!r.def}))
  o={...o,value:{...Object.fromEntries(o.rows.map(r=>[r.key,r.value])),...(o.value||{})}}
 }
 Gs=Gs||[{key:'layout',label:'보기',options:[['list','목록'],['card','카드']]},{key:'density',label:'간격',options:[['default','기본'],['compact','촘촘']]},{key:'size',label:'한 번에 보기',options:[[20,'20'],[30,'30'],[50,'50']]}]
 const D0=o.defaults||Object.fromEntries([...Gs.map(g=>[g.key,g.options[0][0]]),...Ts.map(t=>[t.key,!!t.def])]),s={...D0,...o.value}
 return P.open({...o,kind:'custom',cls:'px-pop--view',width:280,label:o.title||'보기 설정',foot:btn('reset','기본값으로'),render:x=>{
  const draw=()=>{x.b.innerHTML=Gs.map(g=>'<div class="px-pop-row"><span class="px-pop-rl">'+ES(g.label)+'</span>'+seg(g.key,g.options,s[g.key],g.label)+'</div>').join('')+Ts.map(t=>sw(t,s[t.key])).join('')}
  draw()
  x.p.addEventListener('change',e=>{const t=e.target,k=t.dataset.k;if(!k)return;s[k]=t.type=='radio'?typeof D0[k]=='number'?+t.value:t.value:t.checked;o.onChange?.({...s},k,s[k])})
  x.p.addEventListener('click',e=>{if(e.target.closest('[data-act=reset]')){Object.assign(s,D0);draw();o.onReset?o.onReset():o.onChange?.({...s})}})
 }})
}

// 알림(폭 360px): 오늘 · 이번 주(월요일 시작) · 이전으로 묶고, 누르면 읽음 처리 뒤 연결 주소로 갑니다.
function notif(o){
 const I=o.items||[];let f='all'
 const fmt=(d,t0,w0)=>(d=new Date(d),d.toLocaleString('ko-KR',d>=t0?{hour:'numeric',minute:'2-digit'}:d>=w0?{weekday:'long'}:{month:'long',day:'numeric'}))
 return P.open({...o,kind:'custom',cls:'px-pop--notif',width:360,label:o.title||'알림',
  head:'<div class="px-pop-nh">'+seg('f',[['all','전체'],['unread','안 읽음']],f,'알림 범위')+'<button type="button" class="px-pop-link" data-act="read">모두 읽음</button></div>',
  render:x=>{
   const draw=()=>{const n=new Date,t0=new Date(n.getFullYear(),n.getMonth(),n.getDate()),w0=t0-(n.getDay()+6)%7*864e5,L=I.filter(i=>f=='all'||i.unread)
    x.b.innerHTML=[['오늘',d=>d>=t0],['이번 주',d=>d>=w0&&d<t0],['이전',d=>!(d>=w0)]].map(([h,fn])=>{const g=L.filter(i=>fn(new Date(i.at)));return g.length?'<section class="px-pop-sec"><h3 class="px-pop-sh">'+h+'</h3>'+g.map(i=>'<a class="px-pop-ntf" href="'+ES(i.href||'#')+'" data-id="'+ES(i.id)+'"'+(i.unread?' data-unread':'')+'><span class="px-pop-dot" aria-hidden="true"></span>'+sp('tx',sp('lb',ES(i.title))+(i.body?sp('ds',ES(i.body)):'')+'<time class="px-pop-tm" datetime="'+ES(i.at)+'">'+ES(i.time||fmt(i.at,t0,w0))+'</time>')+(i.unread?sp('sr','안 읽음'):'')+'</a>').join('')+'</section>':''}).join('')||empty(f=='all'?'새 알림이 없습니다.':'읽지 않은 알림이 없습니다.')}
   draw()
   x.p.addEventListener('change',e=>{if(e.target.dataset.k=='f'){f=e.target.value;draw()}})
   x.p.addEventListener('click',e=>{
    const a=e.target.closest('.px-pop-ntf')
    if(a){const i=I.find(i=>String(i.id)==a.dataset.id);i&&(i.unread=false,o.onOpen?.(i));i?.href||e.preventDefault();return P.close()}
    if(e.target.closest('[data-act=read]')){I.forEach(i=>i.unread=false);o.onReadAll?.();draw()}
   })
  }})
}

// 바텀 시트 승격: <dialog>.showModal() + 그립(누르면 닫기, 아래로 80px 또는 0.5px/ms 끌면 닫기) + 가상 키보드 보정.
function sheet(x){
 const d=D.createElement('dialog'),p=x.p,o=x.o,g={signal:x.ac.signal},V=window.visualViewport
 x.mode='sheet';x.box=d
 d.className='px-sheet';d.setAttribute('aria-label',o.label||'')
 d.innerHTML='<button type="button" class="px-sheet-grip" aria-label="닫기"></button>'+(o.label?'<h2 class="px-sheet-title" aria-hidden="true">'+ES(o.label)+'</h2>':'')
 p.classList.add('is-sheet');p.removeAttribute('role');d.append(p)
 ;(x.t.closest('dialog[open]')||D.body).append(d)
 const iz=[...D.querySelectorAll('#work,#siteFooter,#tabbar')].filter(n=>!n.inert&&!n.contains(d))
 iz.forEach(n=>n.inert=true)
 try{d.showModal()}catch{d.setAttribute('open','')}
 x.end=()=>{iz.forEach(n=>n.inert=false);try{d.close()}catch{}}
 const kb=()=>d.style.setProperty('--kb',Math.max(0,innerHeight-V.height-V.offsetTop)+'px')
 V&&(kb(),V.addEventListener('resize',kb,g),V.addEventListener('scroll',kb,g))
 d.addEventListener('cancel',e=>{e.preventDefault();P.close(1)},g)
 // 배경(::backdrop)만 닫습니다. 시트 아래 안전 영역 여백을 누른 것은 무시합니다.
 d.addEventListener('click',e=>{const r=d.getBoundingClientRect();e.target==d&&(e.clientY<r.top||e.clientX<r.left||e.clientX>r.right)&&P.close()},g)
 const G=d.firstChild;let y,t,dy=0,m=0
 G.addEventListener('pointerdown',e=>{y=e.clientY;t=e.timeStamp;dy=m=0;G.setPointerCapture(e.pointerId)},g)
 G.addEventListener('pointermove',e=>{if(y==null)return;dy=Math.max(0,e.clientY-y);if(dy>6)m=1;if(m){d.dataset.drag='';d.style.transform='translate3d(0,'+dy+'px,0)'}},g)
 const up=e=>{if(y==null)return;const v=dy/Math.max(1,e.timeStamp-t);y=null;delete d.dataset.drag;d.style.transform='';m&&(dy>80||v>.5&&dy>20)&&P.close(1)}
 G.addEventListener('pointerup',up,g);G.addEventListener('pointercancel',up,g)
 G.addEventListener('click',()=>m||P.close(1),g)
}

P._registerExtra({multi,view,notif,sheet})
})()
