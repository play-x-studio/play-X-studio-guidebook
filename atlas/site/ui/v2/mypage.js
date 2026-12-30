'use strict'
// 마이페이지 · 관리자 페이지 지연 로드 모듈 (scripts/mypage.js)
window.PX_MYPAGE=(()=>{
 const SCHOOLS=[['','선택 안 함'],['elementary','초등학교'],['middle','중학교'],['high','고등학교'],['other','기타']]
 const SCHOOL_LABEL=Object.fromEntries(SCHOOLS)
 const ADMIN_FILTERS=[
  ['pending','승인 대기'],
  ['approved','승인됨'],
  ['rejected','반려됨'],
  ['suspended','이용 정지']
 ]
 const STATUS_META={
  pending:{label:'승인 대기',cls:'is-pending'},
  approved:{label:'승인됨',cls:'is-approved'},
  rejected:{label:'반려됨',cls:'is-rejected'},
  suspended:{label:'이용 정지',cls:'is-suspended'}
 }
 const GRADE_META={
  guest:{label:'게스트',cls:'is-grade-guest',desc:'승인된 기본 회원입니다. 가이드북과 일반 커뮤니티 기능을 이용합니다.'},
  division:{label:'분과원',cls:'is-grade-division',desc:'마스터가 개별 지정한 분과원입니다. 분과원 전용 활동 권한이 부여됩니다.'},
  admin:{label:'관리자',cls:'is-grade-admin',desc:'마스터가 지정한 회원 관리 기능만 위임받아 관리자 페이지를 이용합니다.'},
  master:{label:'마스터',cls:'is-grade-master',desc:'운영 권한을 보유한 보호 마스터입니다.'}
 }
 const ASSIGNABLE_GRADES=['guest','division','admin']
 const DELEGATABLE_GRANTS=[
  ['member:approve','가입 승인·반려','가입 신청을 검토하고 승인하거나 반려합니다.'],
  ['member:manage_status','이용 정지·해제','승인된 회원의 이용을 정지하거나 정지를 해제합니다.'],
  ['admin:view_audit','회원 변경 이력 조회','회원 상세 화면에서 승인·정지·등급 변경 이력을 확인합니다.']
 ]
 const GRANT_LABELS=Object.fromEntries(DELEGATABLE_GRANTS.map(([k,l])=>[k,l]))
 const REASON_TEXT={
  unverified:'분과 참여 여부를 확인하기 어렵습니다.',
  review:'분과 참여 여부를 다시 확인하는 동안 이용을 제한합니다.'
 }
 const ACTION_LABEL={
  apply:'가입 신청',
  approve:'가입 승인',
  reject:'신청 반려',
  suspend:'이용 정지',
  restore:'정지 해제',
  cancel:'신청 취소',
  grade:'등급 변경'
 }
 const DECISION_REASON={
  approve:'',
  reject:'unverified',
  suspend:'review',
  restore:''
 }
 const SUCCESS_TITLE={
  approve:'승인했습니다.',
  reject:'반려했습니다.',
  suspend:'이용을 정지했습니다.',
  restore:'이용 정지를 해제했습니다.'
 }
 const CONFIRM_COPY={
  reject:{
   title:'신청을 반려하시겠습니까?',
   desc:'아래 공개 사유가 신청자에게 표시됩니다.',
   reasonKey:'unverified',
   submit:'반려 확정',
   btnCls:'px-btn-danger'
  },
  suspend:{
   title:'이용을 정지하시겠습니까?',
   desc:'정지하는 즉시 활성 세션이 종료되며 회원 자료 이용이 제한됩니다.',
   reasonKey:'review',
   submit:'정지 확정',
   btnCls:'px-btn-danger'
  },
  restore:{
   title:'이용 정지를 해제하시겠습니까?',
   desc:'이 계정의 분과 참여를 다시 확인했으며 기존 설정으로 복귀합니다.',
   reasonKey:'',
   submit:'정지 해제 확정',
   btnCls:'px-btn-primary'
  }
 }

 function freshAdminState(ownerId=''){
  return {
   ownerId,
   view:'list',
   status:'pending',
   members:[],
   total:0,
   nextCursor:'',
   loaded:false,
   loadingList:false,
   loadingMore:false,
   listError:'',
   scrollY:0,
   lastOpenedId:'',
   detailId:'',
   detailLoading:false,
   detailError:'',
   detailMember:null,
   detailHistory:[],
   confirmAction:'',
   gradeDraft:'',
   grantsDraft:[],
   gradeConfirm:false,
   gradeError:'',
   submitting:false,
   feedback:null
  }
 }
 let admin=freshAdminState()
 pxAccount.subscribe(snap=>{
  if(!snap.signedIn||snap.locked||snap.id!==admin.ownerId){
   admin=freshAdminState(snap.signedIn&&!snap.locked?snap.id:'')
  }
 })

 function ensureAdminOwner(userId){
  if(admin.ownerId!==userId)admin=freshAdminState(userId)
 }
 function normalizeGrade(raw){
  if(raw==='guest'||raw==='division'||raw==='admin'||raw==='master')return raw
  return 'guest'
 }
 function gradeInfo(grade){
  return GRADE_META[normalizeGrade(grade)]||GRADE_META.guest
 }
 function normalizeGrants(list){
  if(!Array.isArray(list))return []
  const allowed=new Set(DELEGATABLE_GRANTS.map(([k])=>k))
  const seen=new Set()
  const out=[]
  for(const item of list){
   if(typeof item==='string'&&allowed.has(item)&&!seen.has(item)){
    seen.add(item)
    out.push(item)
   }
  }
  return out
 }
 function sameGrantSet(a,b){
  const sa=normalizeGrants(a).sort()
  const sb=normalizeGrants(b).sort()
  if(sa.length!==sb.length)return false
  for(let i=0;i<sa.length;i++)if(sa[i]!==sb[i])return false
  return true
 }
 function grantLabelsText(grants){
  const list=normalizeGrants(grants)
  return list.map(k=>GRANT_LABELS[k]||k).join(', ')
 }
 function adminCaps(st){
  const perms=Array.isArray(st?.permissions)?st.permissions:[]
  const has=p=>perms.includes(p)
  const isMaster=st?.grade==='master'
  const canApprove=has('member:approve')
  const canManageStatus=has('member:manage_status')
  const canViewAudit=has('admin:view_audit')
  const canManageRole=isMaster&&has('member:manage_role')
  const viewerGrants=DELEGATABLE_GRANTS.map(([k])=>k).filter(k=>has(k))
  return {isMaster,canApprove,canManageStatus,canViewAudit,canManageRole,viewerGrants}
 }
 function syncGradeDraftFromMember(member){
  if(!member){
   admin.gradeDraft=''
   admin.grantsDraft=[]
   admin.gradeConfirm=false
   admin.gradeError=''
   return
  }
  const g=normalizeGrade(member.grade)
  admin.gradeDraft=g==='master'?'guest':g
  admin.grantsDraft=g==='admin'?normalizeGrants(member.grants):[]
  admin.gradeConfirm=false
  admin.gradeError=''
 }
 function hasGradeChanges(member){
  if(!member)return false
  const curGrade=normalizeGrade(member.grade)
  const nextGrade=normalizeGrade(admin.gradeDraft||curGrade)
  if(curGrade!==nextGrade)return true
  if(nextGrade==='admin')return !sameGrantSet(member.grants,admin.grantsDraft)
  return false
 }
 function makeDecisionId(){
  if(typeof crypto?.randomUUID==='function')return crypto.randomUUID()
  const b=new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6]=(b[6]&0x0f)|0x40
  b[8]=(b[8]&0x3f)|0x80
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('')
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`
 }
 function formatTime(val){
  if(!val)return '동기화 대기 중'
  try{
   const d=typeof val==='number'?new Date(val):new Date(String(val))
   if(Number.isNaN(d.getTime()))return '동기화 대기 중'
   return d.toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
  }catch{return '방금 전'}
 }
 function formatIso(iso){
  if(!iso)return '-'
  try{
   const d=new Date(iso)
   if(Number.isNaN(d.getTime()))return String(iso)
   return d.toLocaleString('ko-KR',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
  }catch{return String(iso)}
 }
 function statusInfo(status){
  return STATUS_META[status]||{label:status||'확인 필요',cls:'is-pending'}
 }
 function reasonLabel(code){
  if(!code)return ''
  return REASON_TEXT[code]||code
 }
 function resizeAvatar(file){
  return new Promise((resolve,reject)=>{
   const url=URL.createObjectURL(file)
   const img=new Image()
   img.onload=()=>{
    try{
     const size=160,c=document.createElement('canvas')
     c.width=c.height=size
     const ctx=c.getContext('2d')
     const side=Math.min(img.naturalWidth,img.naturalHeight)
     const sx=(img.naturalWidth-side)/2,sy=(img.naturalHeight-side)/2
     ctx.drawImage(img,sx,sy,side,side,0,0,size,size)
     let out=c.toDataURL('image/webp',0.84)
     if(!out.startsWith('data:image/webp'))out=c.toDataURL('image/jpeg',0.84)
     URL.revokeObjectURL(url)
     resolve(out)
    }catch(err){URL.revokeObjectURL(url);reject(err)}
   }
   img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('이미지를 읽지 못했습니다.'))}
   img.src=url
  })
 }
 function schoolOptionsHTML(selected){
  return SCHOOLS.map(([v,l])=>`<option value="${v}"${selected===v?' selected':''}>${l}</option>`).join('')
 }

 /* ── 회원 기본 섹션 렌더링 ── */
 function accountCardHTML(st){
  const gMeta=gradeInfo(st.grade)
  const roleLabel=st.roleName||gMeta.label
  const banner=st.error?`<div class="px-mp-banner" role="alert"><span>${esc(st.error)}</span><button type="button" class="bare" data-mp-clear-error aria-label="안내 닫기">${icon('x',16)}</button></div>`:''
  return `${banner}<section class="px-mp-card">
   <div class="px-mp-card-head">
    <div class="px-mp-head-row">
     <h2>계정 연결됨</h2>
     <div class="px-mp-pills">
      <span class="px-mp-role-pill ${gMeta.cls}" data-user-grade="${esc(normalizeGrade(st.grade))}">${icon('shield',14)}<span>${esc(roleLabel)}</span></span>
      <span class="px-mp-sync-pill">${icon('check',14)}<span>${st.syncing?'동기화 중':esc(formatTime(st.lastSyncedAt))}</span></span>
     </div>
    </div>
    <p>프로필, 보관함, 완료 확인표, 글자 크기와 커뮤니티 활동이 계정에 안전하게 저장됩니다.</p>
   </div>
   <div class="px-mp-rows">
    <div class="px-mp-row">
     <div><b>${esc(st.email)}</b><small>Google 계정 인증</small></div>
     <div class="px-mp-actions">
      <a href="${guideHref('division/me')}" class="px-btn-secondary">${icon('archive',15)}내 자료함 · 분과 활동</a>
      <button type="button" class="px-btn-secondary" data-mp-sync>${icon('refresh-cw',15)}지금 동기화</button>
      <button type="button" class="px-btn-secondary" data-account-logout>${icon('log-out',15)}로그아웃</button>
     </div>
    </div>
   </div>
  </section>`
 }

 /* ── 관리자 페이지 렌더링 ── */
 function adminListBodyHTML(st){
  const caps=adminCaps(st)
  const activeMeta=statusInfo(admin.status)
  const isPendingTab=admin.status==='pending'
  const dateHeader=isPendingTab?'신청 시각':'최근 처리 시각'
  const pendingCount=admin.status==='pending'&&admin.loaded?admin.total:st.pendingCount

  const tabs=ADMIN_FILTERS.map(([key,label])=>{
   const selected=admin.status===key
   const countBadge=key==='pending'&&pendingCount>0?`<em class="px-adm-tab-count" data-admin-filter-count="pending">${pendingCount}</em>`:''
   return `<button type="button" role="tab" class="px-adm-filter" aria-selected="${selected}" data-admin-filter="${key}"><span>${esc(label)}</span>${countBadge}</button>`
  }).join('')

  let content=''
  if(admin.loadingList&&!admin.loaded){
   content=`<div class="px-adm-loading" role="status" data-admin-loading>회원 목록을 불러오는 중입니다.</div>`
  }else if(admin.listError){
   content=`<div class="px-adm-error" role="alert" data-admin-error>
    <p>${esc(admin.listError)}</p>
    <button type="button" class="px-btn-secondary" data-admin-retry>${icon('refresh-cw',15)}다시 시도</button>
   </div>`
  }else if(!admin.members.length){
   const emptyTitle=isPendingTab?'검토할 신청이 없습니다.':'해당 상태의 회원이 없습니다.'
   const emptyDesc=isPendingTab?'새로운 교사 가입 신청이 접수되면 오래 기다린 순서대로 이곳에 표시됩니다.':'다른 상태 필터를 선택해 회원 목록을 확인할 수 있습니다.'
   content=`<div class="px-adm-empty" data-admin-empty>
    <h2>${esc(emptyTitle)}</h2>
    <p>${esc(emptyDesc)}</p>
   </div>`
  }else{
   const rows=admin.members.map(m=>{
    const meta=statusInfo(m.status)
    const gKey=normalizeGrade(m.grade)
    const gMeta=gradeInfo(gKey)
    const grants=normalizeGrants(m.grants)
    const grantSummary=caps.isMaster&&gKey==='admin'&&grants.length
     ?`<span class="px-adm-row-grants" data-admin-row-grants>${esc(grantLabelsText(grants))}</span>`
     :''
    const dateVal=isPendingTab?m.appliedAt:(m.decidedAt||m.appliedAt)
    const btnLabel=m.status==='pending'&&caps.canApprove?'검토하기':'상세 보기'
    const subBits=[m.displayName&&m.displayName!==m.nickname?m.displayName:'',m.nickname||'',m.schoolName||''].filter(Boolean)
    return `<tr data-admin-row="${esc(m.id)}" data-admin-status="${esc(m.status)}" data-admin-grade="${esc(gKey)}">
     <td data-label="회원"><div class="px-adm-member-cell"><span class="px-adm-email">${esc(m.email)}</span>${subBits.length?`<span class="px-adm-nick" data-admin-row-nickname>${esc(subBits.join(' · '))}</span>`:''}</div></td>
     <td data-label="등급"><div class="px-adm-grade-cell"><span class="px-adm-grade-badge ${gMeta.cls}" data-admin-row-grade="${esc(gKey)}">${esc(gMeta.label)}</span>${grantSummary}</div></td>
     <td data-label="${dateHeader}"><time class="px-adm-time" datetime="${esc(dateVal||'')}">${esc(formatIso(dateVal))}</time></td>
     <td data-label="상태"><span class="px-adm-badge ${meta.cls}">${esc(meta.label)}</span></td>
     <td data-label="작업" class="px-adm-cell-act"><button type="button" class="px-btn-secondary px-adm-open-btn" data-admin-open="${esc(m.id)}">${btnLabel}</button></td>
    </tr>`
   }).join('')
   const moreBtn=admin.nextCursor
    ?`<div class="px-adm-more-wrap"><button type="button" class="px-btn-secondary" data-admin-more${admin.loadingMore?' disabled':''}>${admin.loadingMore?'불러오는 중...':'다음 목록 더 보기'}</button></div>`
    :''
   content=`<div class="px-adm-table-wrap">
    <table class="px-adm-table" data-admin-table>
     <thead>
      <tr>
       <th scope="col">회원</th>
       <th scope="col">등급</th>
       <th scope="col">${dateHeader}</th>
       <th scope="col">상태</th>
       <th scope="col"><span class="sr-only">작업</span></th>
      </tr>
     </thead>
     <tbody>${rows}</tbody>
    </table>
   </div>${moreBtn}`
  }

  const headDesc=caps.isMaster
   ?'전체 이메일 주소와 등급 설정은 상세 화면에서 확인합니다. 목록은 오래 기다린 순으로 20명씩 표시합니다.'
   :(caps.canApprove
    ?'전체 이메일 주소는 승인 대기 회원의 상세 화면에서만 확인합니다. 목록은 오래 기다린 순으로 20명씩 표시합니다.'
    :'이메일 주소는 가려져 표시되며 배정된 관리 기능만 사용할 수 있습니다. 목록은 오래 기다린 순으로 20명씩 표시합니다.')
  const viewerScopeHTML=!caps.isMaster&&caps.viewerGrants.length
   ?`<div class="px-adm-viewer-scope" data-admin-viewer-grants><span class="px-adm-viewer-label">배정된 기능</span><div class="px-adm-grant-chips">${caps.viewerGrants.map(k=>`<span class="px-adm-grant-chip" data-admin-viewer-grant="${esc(k)}">${esc(GRANT_LABELS[k]||k)}</span>`).join('')}</div></div>`
   :''

  return `<div class="px-adm-head">
   <div class="px-mp-head-row">
    <div>
     <h2>회원 승인 및 상태 관리</h2>
     <p>${esc(headDesc)}</p>
    </div>
    <button type="button" class="px-btn-secondary" data-admin-refresh${admin.loadingList?' disabled':''}>${icon('refresh-cw',15)}새로고침</button>
   </div>
   ${viewerScopeHTML}
   <div class="px-adm-filters" role="tablist" aria-label="회원 상태 필터">${tabs}</div>
   <div class="px-adm-meta-bar">
    <p class="px-adm-summary" role="status" data-admin-summary>${esc(activeMeta.label)} <b>${admin.loaded?admin.total.toLocaleString('ko-KR'):'-'}</b>명</p>
   </div>
  </div>${content}`
 }

 function adminGradeSectionHTML(m){
  const curGrade=normalizeGrade(m.grade)
  const curGrants=normalizeGrants(m.grants)
  const draftGrade=ASSIGNABLE_GRADES.includes(admin.gradeDraft)?admin.gradeDraft:(curGrade==='master'?'guest':curGrade)
  const draftGrants=normalizeGrants(admin.grantsDraft)
  const missingGrants=draftGrade==='admin'&&draftGrants.length===0
  const changed=hasGradeChanges(m)

  if(admin.gradeConfirm){
   const curMeta=gradeInfo(curGrade)
   const nextMeta=gradeInfo(draftGrade)
   const grantNote=draftGrade==='admin'
    ?`<div class="px-adm-reason-box"><span>배정할 관리자 기능</span><b>${esc(grantLabelsText(draftGrants))}</b></div>`
    :(curGrade==='admin'
     ?`<div class="px-adm-reason-box"><span>관리자 기능 변경</span><b>배정된 관리자 기능이 모두 회수됩니다.</b></div>`
     :'')
   return `<section class="px-adm-confirm" aria-label="회원 등급 및 기능 설정" data-admin-grade-section data-admin-grade-confirm data-current-grade="${esc(curGrade)}" data-target-grade="${esc(draftGrade)}" data-member-version="${esc(String(m.version??''))}"${admin.submitting?' aria-busy="true"':''}>
    <h3>회원 등급을 변경하시겠습니까?</h3>
    <p class="px-adm-grade-diff"><b>${esc(curMeta.label)}</b> → <b>${esc(nextMeta.label)}</b> 등급으로 변경합니다.</p>
    ${grantNote}
    <div class="px-adm-relogin-notice" role="note" data-admin-grade-relogin-notice>
     ${icon('info',16)}
     <span>등급을 변경하면 보안상 대상 회원의 기존 로그인 세션이 즉시 종료됩니다. 대상 회원은 다시 로그인해야 새 등급과 기능으로 이용할 수 있습니다.</span>
    </div>
    <div class="px-mp-actions">
     <button type="button" class="px-btn-primary" data-admin-grade-submit${admin.submitting?' disabled':''}>${admin.submitting?'변경 처리 중...':'등급 변경 확정'}</button>
     <button type="button" class="px-btn-secondary" data-admin-grade-cancel${admin.submitting?' disabled':''}>취소</button>
    </div>
   </section>`
  }

  const gradeOptions=ASSIGNABLE_GRADES.map(key=>{
   const info=GRADE_META[key]
   const checked=draftGrade===key
   return `<label class="px-adm-grade-option${checked?' is-selected':''}">
    <input type="radio" name="adminGrade" value="${key}" data-admin-grade-radio="${key}"${checked?' checked':''}${admin.submitting?' disabled':''}>
    <span class="px-adm-grade-option-body">
     <span class="px-adm-grade-option-top"><b>${esc(info.label)}</b>${curGrade===key?'<em class="px-adm-current-tag">현재 등급</em>':''}</span>
     <small>${esc(info.desc)}</small>
    </span>
   </label>`
  }).join('')

  const grantsBox=draftGrade==='admin'
   ?`<fieldset class="px-adm-grants-box" data-admin-grants-group>
     <legend>관리자에게 맡길 기능 (최소 1개 선택)</legend>
     <div class="px-adm-grants-list">
      ${DELEGATABLE_GRANTS.map(([key,label,desc])=>{
       const checked=draftGrants.includes(key)
       return `<label class="px-adm-grant-item${checked?' is-checked':''}">
        <input type="checkbox" value="${esc(key)}" data-admin-grant-check="${esc(key)}"${checked?' checked':''}${admin.submitting?' disabled':''}>
        <span class="px-adm-grant-item-body"><b>${esc(label)}</b><small>${esc(desc)}</small></span>
       </label>`
      }).join('')}
     </div>
     ${missingGrants?`<p class="px-adm-validation" role="alert" data-admin-grade-validation>관리자 등급을 지정하려면 맡길 기능을 1개 이상 선택해 주십시오.</p>`:''}
    </fieldset>`
   :''

  const errMsg=admin.gradeError?`<p class="px-adm-validation" role="alert" data-admin-grade-validation>${esc(admin.gradeError)}</p>`:''
  const canPrepare=!admin.submitting&&!missingGrants&&changed
  const helperText=curGrade==='admin'&&curGrants.length
   ?`현재 배정된 기능: ${grantLabelsText(curGrants)}`
   :'등급을 변경하면 대상 회원의 기존 세션이 종료되어 다시 로그인해야 합니다.'

  return `<section class="px-adm-grade-section" aria-label="회원 등급 및 기능 설정" data-admin-grade-section data-current-grade="${esc(curGrade)}" data-member-version="${esc(String(m.version??''))}"${admin.submitting?' aria-busy="true"':''}>
   <div class="px-adm-grade-head">
    <h3>회원 등급 및 관리자 기능 설정</h3>
    <p>${esc(helperText)}</p>
   </div>
   <fieldset class="px-adm-grade-fieldset">
    <legend class="sr-only">회원 등급 선택</legend>
    <div class="px-adm-grade-options">${gradeOptions}</div>
   </fieldset>
   ${grantsBox}
   ${errMsg}
   <div class="px-adm-grade-foot">
    <p class="px-adm-guide-note" data-admin-grade-relogin-notice>등급 변경 시 대상 회원의 로그인 세션이 즉시 종료되며 재로그인이 필요합니다.</p>
    <div class="px-mp-actions">
     <button type="button" class="px-btn-primary" data-admin-grade-prepare${canPrepare?'':' disabled'}>${icon('shield',16)}<span>${admin.submitting?'처리 중...':'등급 변경 검토'}</span></button>
    </div>
   </div>
  </section>`
 }

 function adminDetailBodyHTML(st){
  const caps=adminCaps(st)
  const m=admin.detailMember
  const backRow=`<div class="px-adm-detail-top">
   <button type="button" class="px-btn-secondary" data-admin-back>${icon('arrow-left',15)}목록으로 돌아가기</button>
  </div>`

  if(admin.detailLoading&&!m){
   return `${backRow}<div class="px-adm-loading" role="status" data-admin-loading>회원 상세 정보를 불러오는 중입니다.</div>`
  }
  if(admin.detailError&&!m){
   return `${backRow}<div class="px-adm-error" role="alert" data-admin-error>
    <p>${esc(admin.detailError)}</p>
    <button type="button" class="px-btn-secondary" data-admin-detail-retry>${icon('refresh-cw',15)}다시 시도</button>
   </div>`
  }
  if(!m)return backRow

  const meta=statusInfo(m.status)
  const gKey=normalizeGrade(m.grade)
  const gMeta=gradeInfo(gKey)
  const memberGrants=normalizeGrants(m.grants)
  const emailRevealed=caps.isMaster||(m.status==='pending'&&caps.canApprove)
  const hasNextPending=caps.canApprove&&(st.pendingCount>0||admin.members.some(x=>x.status==='pending'&&x.id!==m.id))
  let feedbackHTML=''
  if(admin.feedback){
   const fb=admin.feedback
   const role=fb.kind==='success'?'status':'alert'
   const timePart=fb.decidedAt?`<span class="px-adm-feedback-meta">처리 시각 ${esc(formatIso(fb.decidedAt))} · 현재 등급 ${esc(gMeta.label)} · 현재 상태 ${esc(meta.label)}</span>`:`<span class="px-adm-feedback-meta">현재 등급 ${esc(gMeta.label)} · 현재 상태 ${esc(meta.label)}</span>`
   const nextBtn=fb.kind==='success'&&fb.showNextPending!==false&&hasNextPending
    ?`<div class="px-adm-feedback-actions"><button type="button" class="px-btn-secondary" data-admin-next-pending>다음 대기자로 이동${icon('arrow-right',15)}</button></div>`
    :''
   feedbackHTML=`<div class="px-adm-feedback is-${esc(fb.kind)}" role="${role}" tabindex="-1" data-admin-feedback data-admin-feedback-kind="${esc(fb.kind)}">
    <div class="px-adm-feedback-body">
     <strong>${esc(fb.title)}</strong>
     ${fb.message?`<p>${esc(fb.message)}</p>`:''}
     ${timePart}
    </div>
    ${nextBtn}
   </div>`
  }

  const canEditGrade=caps.canManageRole&&m.status==='approved'&&m.id!==st.id&&gKey!=='master'
  const gradeSectionHTML=canEditGrade?adminGradeSectionHTML(m):''

  let actionsHTML=''
  const confirmSpec=admin.confirmAction?CONFIRM_COPY[admin.confirmAction]:null
  const canRunConfirm=confirmSpec&&(
   (admin.confirmAction==='reject'&&caps.canApprove)||
   ((admin.confirmAction==='suspend'||admin.confirmAction==='restore')&&caps.canManageStatus)
  )
  if(canRunConfirm){
   const reasonText=confirmSpec.reasonKey?reasonLabel(confirmSpec.reasonKey):''
   actionsHTML=`<div class="px-adm-confirm" data-admin-confirm-box="${esc(admin.confirmAction)}"${admin.submitting?' aria-busy="true"':''}>
    <h3>${esc(confirmSpec.title)}</h3>
    <p>${esc(confirmSpec.desc)}</p>
    ${reasonText?`<div class="px-adm-reason-box"><span>공개 사유</span><b>${esc(reasonText)}</b></div>`:''}
    <div class="px-mp-actions">
     <button type="button" class="${confirmSpec.btnCls}" data-admin-action="${esc(admin.confirmAction)}"${admin.submitting?' disabled':''}>${admin.submitting?'처리 중...':esc(confirmSpec.submit)}</button>
     <button type="button" class="px-btn-secondary" data-admin-cancel-confirm${admin.submitting?' disabled':''}>취소</button>
    </div>
   </div>`
  }else if(m.status==='pending'){
   actionsHTML=caps.canApprove
    ?`<div class="px-adm-actions-box" data-admin-actions>
     <p class="px-adm-guide-note">계정과 신청 시각을 확인하고 분과 참여 대상과 대조해 주십시오. 확인이 어려우면 대기에 두십시오.</p>
     <div class="px-mp-actions">
      <button type="button" class="px-btn-primary" data-admin-action="approve"${admin.submitting?' disabled':''}>${icon('user-check',16)}<span>${admin.submitting?'처리 중...':'가입 승인'}</span></button>
      <button type="button" class="px-btn-secondary" data-admin-prepare="reject"${admin.submitting?' disabled':''}>${icon('user-x',16)}<span>반려 검토</span></button>
     </div>
    </div>`
    :`<div class="px-adm-actions-box"><p class="px-adm-guide-note" data-admin-no-action>가입 승인·반려 기능이 배정되지 않아 신청 정보만 조회할 수 있습니다.</p></div>`
  }else if(m.status==='approved'){
   actionsHTML=caps.canManageStatus
    ?`<div class="px-adm-actions-box" data-admin-actions>
     <p class="px-adm-guide-note">잘못된 승인이거나 분과 참여 재확인이 필요하면 사유를 확인한 뒤 이용을 정지할 수 있습니다.</p>
     <div class="px-mp-actions">
      <button type="button" class="px-btn-danger" data-admin-prepare="suspend"${admin.submitting?' disabled':''}>${icon('ban',16)}<span>이용 정지 검토</span></button>
     </div>
    </div>`
    :(!canEditGrade?`<div class="px-adm-actions-box"><p class="px-adm-guide-note" data-admin-no-action>이용 정지 기능이 배정되지 않아 회원 정보만 조회할 수 있습니다.</p></div>`:'')
  }else if(m.status==='suspended'){
   actionsHTML=caps.canManageStatus
    ?`<div class="px-adm-actions-box" data-admin-actions>
     <p class="px-adm-guide-note">분과 참여를 다시 확인했다면 이용 정지를 해제할 수 있습니다. 해제 후 기존 설정을 유지합니다.</p>
     <div class="px-mp-actions">
      <button type="button" class="px-btn-primary" data-admin-prepare="restore"${admin.submitting?' disabled':''}>${icon('rotate-ccw',16)}<span>정지 해제 검토</span></button>
     </div>
    </div>`
    :`<div class="px-adm-actions-box"><p class="px-adm-guide-note" data-admin-no-action>정지 해제 기능이 배정되지 않아 회원 정보만 조회할 수 있습니다.</p></div>`
  }

  let historySectionHTML=''
  if(caps.canViewAudit){
   const historyItems=admin.detailHistory.length
    ?admin.detailHistory.map(h=>{
     const actText=ACTION_LABEL[h.action]||h.action||'처리'
     const rText=reasonLabel(h.reason)
     let gradeLine=''
     let grantsLine=''
     if(h.action==='grade'){
      const prevG=h.previousGrade?gradeInfo(h.previousGrade).label:''
      const nextG=h.grade?gradeInfo(h.grade).label:''
      if(prevG&&nextG)gradeLine=`<p class="px-adm-history-grade" data-admin-history-grade>${esc(prevG)} → ${esc(nextG)}</p>`
      else if(nextG)gradeLine=`<p class="px-adm-history-grade" data-admin-history-grade>${esc(nextG)}</p>`
      const hGrants=normalizeGrants(h.grants)
      if(h.grade==='admin'&&hGrants.length){
       grantsLine=`<p class="px-adm-history-grants" data-admin-history-grants>배정 기능: ${esc(grantLabelsText(hGrants))}</p>`
      }else if(h.previousGrade==='admin'&&h.grade&&h.grade!=='admin'){
       grantsLine=`<p class="px-adm-history-grants" data-admin-history-grants>관리자 기능 회수</p>`
      }
     }
     return `<li class="px-adm-history-item" data-admin-history-item data-admin-history-action="${esc(h.action||'')}">
      <div class="px-adm-history-row">
       <b>${esc(actText)}</b>
       <time class="px-adm-time" datetime="${esc(h.at||'')}">${esc(formatIso(h.at))}</time>
      </div>
      ${gradeLine}
      ${grantsLine}
      ${rText?`<p class="px-adm-history-reason">${esc(rText)}</p>`:''}
     </li>`
    }).join('')
    :`<li class="px-adm-history-empty">기록된 처리 이력이 없습니다.</li>`

   historySectionHTML=`<section class="px-adm-history" aria-label="처리 이력" data-admin-history>
    <h3>처리 이력</h3>
    <ul class="px-adm-history-list">${historyItems}</ul>
   </section>`
  }

  const headingText=m.status==='pending'?'가입 신청 검토':'회원 상세 정보'
  const emailLabel=emailRevealed?'전체 이메일':'이메일'
  const detailGrantsHTML=caps.isMaster&&gKey==='admin'&&memberGrants.length
   ?`<div><dt>배정 기능</dt><dd data-admin-detail-grants><div class="px-adm-grant-chips">${memberGrants.map(k=>`<span class="px-adm-grant-chip">${esc(GRANT_LABELS[k]||k)}</span>`).join('')}</div></dd></div>`
   :''

  return `${backRow}
  <div class="px-adm-detail" data-admin-detail="${esc(m.id)}">
   <div class="px-adm-detail-head">
    <h2 class="px-adm-detail-title" tabindex="-1" data-admin-detail-heading>${headingText}</h2>
    <div class="px-adm-detail-badges">
     <span class="px-adm-grade-badge ${gMeta.cls}">${esc(gMeta.label)}</span>
     <span class="px-adm-badge ${meta.cls}" data-admin-detail-status="${esc(m.status)}">${esc(meta.label)}</span>
    </div>
   </div>
   ${feedbackHTML}
   <dl class="px-adm-dl">
    <div><dt>${emailLabel}</dt><dd><span class="px-adm-detail-email" data-admin-detail-email${emailRevealed?'':' data-admin-email-masked="true"'}>${esc(m.email)}</span>${emailRevealed?'':'<small class="px-adm-email-mask-note">승인 대기 검토 외 이메일은 가려집니다.</small>'}</dd></div>
    ${m.displayName?`<div><dt>이름</dt><dd data-admin-detail-name>${esc(m.displayName)}</dd></div>`:''}
    ${m.nickname?`<div><dt>닉네임</dt><dd data-admin-detail-nickname>${esc(m.nickname)}</dd></div>`:''}
    ${m.schoolName?`<div><dt>소속 학교</dt><dd data-admin-detail-school>${esc(m.schoolName)}${m.schoolOfficeName||m.schoolKind?` <small>${esc([m.schoolOfficeName,m.schoolKind].filter(Boolean).join(' · '))}</small>`:(m.schoolSource==='manual'?' <small>직접 입력</small>':'')}</dd></div>`:''}
    ${m.schoolLevel&&SCHOOL_LABEL[m.schoolLevel]?`<div><dt>학교급</dt><dd data-admin-detail-school-level>${esc(SCHOOL_LABEL[m.schoolLevel])}</dd></div>`:''}
    <div><dt>현재 등급</dt><dd><span class="px-adm-grade-badge ${gMeta.cls}" data-admin-detail-grade="${esc(gKey)}">${esc(gMeta.label)}</span></dd></div>
    ${detailGrantsHTML}
    <div><dt>신청 시각</dt><dd><time class="px-adm-time" datetime="${esc(m.appliedAt||'')}">${esc(formatIso(m.appliedAt))}</time></dd></div>
    ${m.decidedAt?`<div><dt>최근 처리 시각</dt><dd><time class="px-adm-time" datetime="${esc(m.decidedAt)}">${esc(formatIso(m.decidedAt))}</time></dd></div>`:''}
    ${m.reason?`<div><dt>사유</dt><dd data-admin-detail-reason>${esc(reasonLabel(m.reason))}</dd></div>`:''}
   </dl>
   ${gradeSectionHTML}
   ${actionsHTML}
   ${historySectionHTML}
  </div>`
 }

 function adminSectionHTML(st){
  return `<section class="px-mp-card px-adm-panel" data-admin-panel data-admin-view="${esc(admin.view)}">${admin.view==='detail'?adminDetailBodyHTML(st):adminListBodyHTML(st)}</section>`
 }

 function html(sectionSlug='profile',subId=''){
  const st=pxAccount.get()
  ensureAdminOwner(st.id)
  const sec=pxAccount.sectionOf(sectionSlug)
  const sid=sec[0]
  if(sid==='admin'){
   if(subId){
    if(admin.detailId!==subId||admin.view!=='detail'){
     admin.view='detail'
     admin.detailId=subId
     admin.detailMember=null
     admin.detailHistory=[]
     admin.confirmAction=''
     syncGradeDraftFromMember(null)
     admin.feedback=null
    }
   }else{
    admin.view='list'
    admin.confirmAction=''
    admin.gradeConfirm=false
    admin.gradeError=''
    admin.feedback=null
   }
  }
  const sideNav=pxAccount.sections().map(([id,label,ic])=>{
   const badge=id==='admin'&&st.pendingCount>0?`<em class="px-mp-nav-badge" data-admin-pending-badge>${st.pendingCount}</em>`:''
   return `<a href="${guideHref('mypage/'+id)}" class="px-mp-nav-link" data-mp-nav="${id}"${id===sid?' aria-current="page"':''}>${icon(ic,17)}<span>${esc(label)}</span>${badge}${icon('chevron-right',15)}</a>`
  }).join('')

  let body=''
  if(sid==='profile'){
   const presetBtns=pxAccount.PRESETS.map(([key,title])=>`<button type="button" class="px-mp-preset" data-avatar-preset="${key}" aria-pressed="${!st.avatar&&st.avatarPreset===key}" aria-label="${esc(title)} 아이콘 선택">${icon(key,18)}<span>${esc(title)}</span></button>`).join('')
   const restoreBtn=st.hasGoogleAvatar?`<button type="button" class="px-btn-secondary" data-avatar-google>Google 사진 복원</button>`:''
   body=`${accountCardHTML(st)}
   <section class="px-mp-card">
    <div class="px-mp-card-head"><h2>프로필 아이콘</h2><p>상단 메뉴, AI 채팅창, 커뮤니티 작성자 프로필에 함께 반영됩니다.</p></div>
    <div class="px-mp-avatar-row">
     <div class="px-mp-avatar-preview">${pxAccount.avatarHTML(76,'px-mp-avatar-lg')}</div>
     <div class="px-mp-avatar-controls">
      <div class="px-mp-actions">
       <label class="px-btn-primary px-mp-upload-btn">${icon('upload',16)}<span>이미지 업로드</span><input type="file" accept="image/png,image/jpeg,image/webp" data-avatar-file hidden></label>
       ${restoreBtn}
       ${st.avatar?`<button type="button" class="px-btn-secondary" data-avatar-clear>${icon('trash',16)}이미지 삭제</button>`:''}
      </div>
      <p class="px-mp-help">PNG·JPG·WebP 이미지를 올리면 160×160 정사각형으로 자동 최적화되어 저장됩니다.</p>
     </div>
    </div>
    <div class="px-mp-preset-block">
     <span class="px-mp-label">기본 아이콘 선택</span>
     <div class="px-mp-presets">${presetBtns}</div>
    </div>
   </section>
   <section class="px-mp-card">
    <div class="px-mp-card-head"><h2>기본 정보</h2><p>사용자 메뉴와 마이페이지, 게시판에 보이는 이름과 소개입니다.</p></div>
    <form class="px-mp-form" data-mp-profile-form>
     <label class="px-mp-field"><span>연결된 이메일</span><input type="email" value="${esc(st.email)}" readonly disabled></label>
     <div class="px-mp-grid2">
      <label class="px-mp-field"><span>이름</span><input type="text" name="name" maxlength="24" required value="${esc(st.name)}" placeholder="예: 김교사"></label>
      <label class="px-mp-field"><span>닉네임</span><input type="text" name="nickname" minlength="2" maxlength="24" required value="${esc(st.nickname)}" placeholder="게시판 표시 이름"></label>
     </div>
     <div class="px-mp-field" data-mp-school-slot>
      <span>소속 학교</span>
      <input type="text" readonly value="${esc(st.schoolName||'선택 안 함')}">
     </div>
     <div class="px-mp-grid2">
      <label class="px-mp-field"><span>역할 · 한 줄 소개</span><input type="text" name="role" maxlength="48" value="${esc(st.role)}" placeholder="예: 초등 수업 게임 제작"></label>
      <label class="px-mp-field"><span>학교급</span><select name="schoolLevel">${schoolOptionsHTML(st.schoolLevel)}</select></label>
     </div>
     <div class="px-mp-form-foot">
      <p class="px-mp-status" role="status" aria-live="polite"></p>
      <button type="submit" class="px-btn-primary">${icon('check',16)}변경 사항 저장</button>
     </div>
    </form>
   </section>`
  }else if(sid==='preferences'){
   const large=document.body.classList.contains('large')
   const lv=LEVEL_LABELS[st.level||'expert']||'전문가'
   body=`<section class="px-mp-card">
    <div class="px-mp-card-head">
     <div class="px-mp-head-row"><h2>학습 환경</h2><span class="px-mp-sync-pill">계정 자동 동기화</span></div>
     <p>현재 보기 수준과 가이드북 읽기 화면을 관리합니다.</p>
    </div>
    <div class="px-mp-rows">
     <div class="px-mp-row" data-mp-level-row>
      <div><b>현재 보기 수준</b><small>최초 설정으로 확정한 보기 수준입니다. 초보자·중급자 과정은 준비 중입니다.</small></div>
      <span class="px-mp-role-pill" data-mp-current-level>${esc(lv)}</span>
     </div>
     <div class="px-mp-row">
      <div><b>본문 글자 크게 보기</b><small>${large?'현재 큰 글자 모드가 켜져 있습니다.':'기본 크기로 표시하고 있습니다.'}</small></div>
      <button type="button" class="px-btn-secondary" data-mp-toggle-large aria-pressed="${large}">${large?'기본 크기로':'글자 키우기'}</button>
     </div>
     <div class="px-mp-row">
      <div><b>보관한 글</b><small>현재 ${saved.size}편의 글을 보관함에 담아 두었습니다.</small></div>
      <a href="${guideHref('saved')}" class="px-btn-secondary">보관함 열기</a>
     </div>
    </div>
   </section>`
  }else if(sid==='admin'&&st.canAdmin){
   body=adminSectionHTML(st)
  }else{
   body=`<section class="px-mp-card">
    <div class="px-mp-card-head"><h2>공용 컴퓨터와 세션 관리</h2><p>교실·실습실 공용 컴퓨터에서 사용했다면 사용 후 로그아웃하고 이 기기의 기록과 AI 대화를 함께 지우십시오.</p></div>
    <div class="px-mp-rows">
     <div class="px-mp-row">
      <div><b>학습 데이터 동기화</b><small>마지막 동기화: ${esc(formatTime(st.lastSyncedAt))}</small></div>
      <button type="button" class="px-btn-secondary" data-mp-sync>${icon('refresh-cw',15)}지금 동기화</button>
     </div>
     <div class="px-mp-row">
      <div>
       <b>로그아웃</b>
       <label class="px-mp-check"><input type="checkbox" data-mp-clear-local checked><span>이 기기에 남은 보관함·완료 확인표·읽기 기록·AI 대화도 함께 지우기</span></label>
      </div>
      <button type="button" class="px-btn-secondary" data-mp-logout-opt>${icon('log-out',15)}로그아웃</button>
     </div>
    </div>
   </section>
   <section class="px-mp-card">
    <div class="px-mp-card-head"><h2>계정 및 서버 데이터 삭제</h2><p>Play-X Studio 서버에 저장된 프로필, 세션, 보관함·완료 확인표 동기화 기록을 삭제합니다. 작성한 게시글이 있는 경우 식별 정보만 익명화됩니다.</p></div>
    <div class="px-mp-rows">
     <div class="px-mp-row">
      <div><b>회원 탈퇴</b><small>계정은 복구할 수 없습니다. 분과에 공유한 아이디어·연수 자료·게임·공지와 해당 댓글·첨부파일은 유지됩니다.</small></div>
      <button type="button" class="px-btn-danger" data-mp-delete-account>${icon('trash',15)}계정 삭제</button>
     </div>
    </div>
    <p class="px-mp-help"><a href="${publicHref('/privacy.html')}">개인정보처리방침</a> · <a href="${publicHref('/terms.html')}">이용약관</a></p>
   </section>`
  }
  return `${pageIntro('마이페이지',sec[3])}
  <div class="px-mp-layout" data-mp-section="${sid}">
   <aside class="px-mp-side" aria-label="마이페이지 섹션">
    <div class="px-mp-side-profile">
     ${pxAccount.avatarHTML(44,'px-mp-side-avatar')}
     <div><b>${esc(st.name)}</b><small>${esc(st.email||st.role)}</small></div>
    </div>
    <nav class="px-mp-nav">${sideNav}</nav>
   </aside>
   <div class="px-mp-body">${body}</div>
  </div>`
 }

 function mount(sectionSlug='profile',subId=''){
  const layout=main.querySelector('.px-mp-layout')
  if(!layout)return ()=>{}
  const st0=pxAccount.get()
  ensureAdminOwner(st0.id)
  const sec=pxAccount.sectionOf(sectionSlug)
  const sid=sec[0]
  let disposed=false
  let schoolPicker=null
  let schoolDirty=false

  if(sid==='profile'){
   const schoolSlot=layout.querySelector('[data-mp-school-slot]')
   if(schoolSlot&&pxAccount.loadProfileModal){
    pxAccount.loadProfileModal().then(pm=>{
     if(disposed||!schoolSlot.isConnected)return
     const cur=pxAccount.get()
     schoolPicker=pm.mountSchoolPicker(schoolSlot,{
      label:'소속 학교',
      hideManualLevel:true,
      initial:{
       schoolSource:cur.schoolSource,
       schoolName:cur.schoolName,
       schoolCode:cur.schoolCode,
       schoolOfficeCode:cur.schoolOfficeCode,
       schoolOfficeName:cur.schoolOfficeName,
       schoolKind:cur.schoolKind,
       schoolLevel:cur.schoolLevel
      },
      onChange(val){
       schoolDirty=true
       if(val.schoolSource==='neis'&&val.schoolLevel){
        const sel=layout.querySelector('select[name="schoolLevel"]')
        if(sel&&sel.value!==val.schoolLevel){
         sel.value=val.schoolLevel
         sel.dispatchEvent(new Event('change',{bubbles:true}))
        }
       }
      },
      onSessionExpired(){void pxAccount.verifySessionOrRedirect()}
     })
    }).catch(()=>{})
   }
  }

  function paintAdmin(focusSelector=''){
   if(disposed)return
   const panel=layout.querySelector('[data-admin-panel]')
   if(!panel)return
   const st=pxAccount.get()
   panel.dataset.adminView=admin.view
   panel.innerHTML=admin.view==='detail'?adminDetailBodyHTML(st):adminListBodyHTML(st)
   if(focusSelector){
    panel.querySelector(focusSelector)?.focus({preventScroll:true})
   }
  }

  async function loadAdminList({status=admin.status,cursor='',append=false,silent=false}={}){
   const epoch=pxAccount.epoch()
   admin.status=status
   if(append)admin.loadingMore=true
   else{
    admin.loadingList=true
    admin.listError=''
   }
   if(!silent&&admin.view==='list')paintAdmin()
   try{
    const qs=new URLSearchParams({status})
    if(cursor)qs.set('cursor',cursor)
    const r=await fetch('/api/admin/members?'+qs.toString(),{
     credentials:'same-origin',
     cache:'no-store',
     signal:AbortSignal.timeout(10000)
    })
    if(disposed||epoch!==pxAccount.epoch())return null
    const data=await r.json().catch(()=>({}))
    if(r.status===401){
     void pxAccount.verifySessionOrRedirect()
     return null
    }
    if(r.status===403){
     void pxAccount.verifySessionOrRedirect()
     admin.listError=pxAccount.apiErrorMessage(data,'관리자 권한이 없습니다.')
     admin.loadingList=false;admin.loadingMore=false
     if(!silent&&admin.view==='list')paintAdmin()
     return null
    }
    if(!r.ok)throw Error(pxAccount.apiErrorMessage(data,'회원 목록을 불러오지 못했습니다.'))
    const incoming=Array.isArray(data.members)?data.members:[]
    if(append){
     const seen=new Set(admin.members.map(m=>m.id))
     admin.members=[...admin.members,...incoming.filter(m=>!seen.has(m.id))]
    }else{
     admin.members=incoming
    }
    admin.total=Number.isFinite(Number(data.total))?Number(data.total):admin.members.length
    admin.nextCursor=typeof data.nextCursor==='string'?data.nextCursor:''
    admin.loaded=true
    admin.listError=''
    if(status==='pending'&&!cursor)pxAccount.setPendingCount(admin.total)
    return data
   }catch(err){
    if(disposed||epoch!==pxAccount.epoch())return null
    if(!append)admin.listError=err?.message||'회원 목록을 불러오지 못했습니다.'
    else say(err?.message||'추가 목록을 불러오지 못했습니다.')
    return null
   }finally{
    if(!disposed&&epoch===pxAccount.epoch()){
     admin.loadingList=false
     admin.loadingMore=false
     if(!silent&&admin.view==='list')paintAdmin()
    }
   }
  }

  async function loadAdminDetail(memberId,{keepFeedback=false,focusHeading=false}={}){
   const epoch=pxAccount.epoch()
   admin.detailId=memberId
   admin.detailLoading=true
   admin.detailError=''
   if(!keepFeedback){
    admin.feedback=null
    admin.confirmAction=''
    admin.gradeConfirm=false
    admin.gradeError=''
   }
   if(admin.view==='detail')paintAdmin()
   try{
    const r=await fetch('/api/admin/members/'+encodeURIComponent(memberId),{
     credentials:'same-origin',
     cache:'no-store',
     signal:AbortSignal.timeout(10000)
    })
    if(disposed||epoch!==pxAccount.epoch())return null
    const data=await r.json().catch(()=>({}))
    if(r.status===401){
     void pxAccount.verifySessionOrRedirect()
     return null
    }
    if(r.status===403){
     void pxAccount.verifySessionOrRedirect()
     admin.detailError=pxAccount.apiErrorMessage(data,'관리자 권한이 없습니다.')
     return null
    }
    if(!r.ok)throw Error(pxAccount.apiErrorMessage(data,'회원 상세 정보를 불러오지 못했습니다.'))
    admin.detailMember=data.member||null
    admin.detailHistory=Array.isArray(data.history)?data.history:[]
    syncGradeDraftFromMember(admin.detailMember)
    if(admin.detailMember){
     const dm=admin.detailMember
     admin.members=admin.members.map(row=>row.id===dm.id?{...row,status:dm.status,version:dm.version,decidedAt:dm.decidedAt,grade:dm.grade,grants:dm.grants,nickname:dm.nickname}:row)
    }
    return data
   }catch(err){
    if(disposed||epoch!==pxAccount.epoch())return null
    admin.detailError=err?.message||'회원 상세 정보를 불러오지 못했습니다.'
    return null
   }finally{
    if(!disposed&&epoch===pxAccount.epoch()){
     admin.detailLoading=false
     if(admin.view==='detail')paintAdmin(focusHeading?'[data-admin-detail-heading]':'')
    }
   }
  }

  async function refreshPendingCount(){
   const epoch=pxAccount.epoch()
   try{
    const r=await fetch('/api/admin/members?status=pending',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)})
    if(disposed||epoch!==pxAccount.epoch()||!r.ok)return null
    const data=await r.json().catch(()=>null)
    if(!data||disposed||epoch!==pxAccount.epoch())return null
    if(Number.isFinite(Number(data.total)))pxAccount.setPendingCount(Number(data.total))
    if(admin.status==='pending'){
     admin.members=Array.isArray(data.members)?data.members:[]
     admin.total=Number(data.total)||admin.members.length
     admin.nextCursor=typeof data.nextCursor==='string'?data.nextCursor:''
     admin.loaded=true
    }
    return data
   }catch{return null}
  }

  function openAdminDetail(memberId){
   admin.scrollY=window.scrollY
   admin.lastOpenedId=memberId
   admin.view='detail'
   admin.detailId=memberId
   admin.detailMember=null
   admin.detailHistory=[]
   admin.confirmAction=''
   syncGradeDraftFromMember(null)
   admin.feedback=null
   paintAdmin()
   void loadAdminDetail(memberId,{focusHeading:true})
  }

  function returnToAdminList(){
   const targetId=admin.lastOpenedId
   const restoreY=admin.scrollY
   admin.view='list'
   admin.confirmAction=''
   admin.gradeConfirm=false
   admin.gradeError=''
   admin.feedback=null
   if(/^#mypage\/admin\/.+/.test(location.hash)&&typeof saveVisit==='function'){
    saveVisit(history.state,guideHref('mypage/admin'))
   }
   paintAdmin()
   window.scrollTo(0,restoreY)
   const panel=layout.querySelector('[data-admin-panel]')
   const escapedId=targetId?(typeof CSS!=='undefined'&&typeof CSS.escape==='function'?CSS.escape(targetId):targetId.replace(/["\\]/g,'\\$&')):''
   const focusBtn=(escapedId&&panel?.querySelector(`[data-admin-open="${escapedId}"]`))
    ||panel?.querySelector(`[data-admin-filter="${admin.status}"]`)
   focusBtn?.focus({preventScroll:true})
   if(!admin.loaded)void loadAdminList({status:admin.status})
  }

  async function submitDecision(action){
   if(admin.submitting||!admin.detailMember)return
   const caps=adminCaps(pxAccount.get())
   if((action==='approve'||action==='reject')&&!caps.canApprove)return
   if((action==='suspend'||action==='restore')&&!caps.canManageStatus)return
   const member=admin.detailMember
   const reason=DECISION_REASON[action]??''
   const decisionId=makeDecisionId()
   const epoch=pxAccount.epoch()
   admin.submitting=true
   admin.gradeConfirm=false
   admin.feedback=null
   paintAdmin()
   try{
    const r=await fetch('/api/admin/members/'+encodeURIComponent(member.id)+'/decision',{
     method:'POST',
     credentials:'same-origin',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({action,version:member.version,decisionId,reason}),
     signal:AbortSignal.timeout(10000)
    })
    if(disposed||epoch!==pxAccount.epoch())return
    const data=await r.json().catch(()=>({}))
    if(r.status===401){
     void pxAccount.verifySessionOrRedirect()
     return
    }
    if(r.status===409){
     const srvMsg=pxAccount.apiErrorMessage(data,'')
     admin.confirmAction=''
     admin.submitting=false
     await loadAdminDetail(member.id,{keepFeedback:true})
     if(disposed||epoch!==pxAccount.epoch())return
     void loadAdminList({status:admin.status,silent:true})
     if(admin.status!=='pending')void refreshPendingCount()
     admin.feedback={
      kind:'conflict',
      title:'다른 운영자가 이미 처리했습니다.',
      message:srvMsg&&srvMsg!=='다른 운영자가 이미 처리했습니다.'?srvMsg:'최신 상태를 다시 불러왔습니다.',
      decidedAt:admin.detailMember?.decidedAt||''
     }
     paintAdmin('[data-admin-feedback]')
     return
    }
    if(!r.ok){
     admin.submitting=false
     admin.feedback={
      kind:'error',
      title:'처리를 완료하지 못했습니다.',
      message:pxAccount.apiErrorMessage(data,'요청을 처리하지 못했습니다.')
     }
     paintAdmin('[data-admin-feedback]')
     if(r.status===403)void pxAccount.verifySessionOrRedirect()
     return
    }
    if(data.member)admin.detailMember=data.member
    admin.confirmAction=''
    admin.submitting=false
    await Promise.all([
     loadAdminDetail(member.id,{keepFeedback:true}),
     loadAdminList({status:admin.status,silent:true}),
     admin.status==='pending'?Promise.resolve():refreshPendingCount()
    ])
    if(disposed||epoch!==pxAccount.epoch())return
    admin.feedback={
     kind:'success',
     title:SUCCESS_TITLE[action]||'처리했습니다.',
     message:'',
     decidedAt:data.member?.decidedAt||admin.detailMember?.decidedAt||'',
     showNextPending:true
    }
    paintAdmin('[data-admin-feedback]')
   }catch(err){
    if(disposed||epoch!==pxAccount.epoch())return
    admin.submitting=false
    admin.feedback={
     kind:'error',
     title:'처리를 완료하지 못했습니다.',
     message:err?.message||'네트워크 연결을 확인한 뒤 다시 시도해 주십시오.'
    }
    paintAdmin('[data-admin-feedback]')
   }
  }

  async function submitGradeChange(){
   if(admin.submitting||!admin.detailMember)return
   const st=pxAccount.get()
   const caps=adminCaps(st)
   const member=admin.detailMember
   if(!caps.canManageRole||member.status!=='approved'||member.id===st.id||normalizeGrade(member.grade)==='master')return
   const targetGrade=ASSIGNABLE_GRADES.includes(admin.gradeDraft)?admin.gradeDraft:''
   if(!targetGrade)return
   const targetGrants=targetGrade==='admin'?normalizeGrants(admin.grantsDraft).sort():[]
   if(targetGrade==='admin'&&targetGrants.length===0){
    admin.gradeConfirm=false
    admin.gradeError='관리자 등급을 지정하려면 맡길 기능을 1개 이상 선택해 주십시오.'
    paintAdmin('[data-admin-grade-validation]')
    return
   }
   const decisionId=makeDecisionId()
   const epoch=pxAccount.epoch()
   admin.submitting=true
   admin.gradeError=''
   admin.feedback=null
   paintAdmin()
   try{
    const r=await fetch('/api/admin/members/'+encodeURIComponent(member.id)+'/grade',{
     method:'POST',
     credentials:'same-origin',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({grade:targetGrade,grants:targetGrants,version:member.version,decisionId}),
     signal:AbortSignal.timeout(10000)
    })
    if(disposed||epoch!==pxAccount.epoch())return
    const data=await r.json().catch(()=>({}))
    if(r.status===401){
     void pxAccount.verifySessionOrRedirect()
     return
    }
    if(r.status===409){
     const srvMsg=pxAccount.apiErrorMessage(data,'')
     admin.gradeConfirm=false
     admin.submitting=false
     await loadAdminDetail(member.id,{keepFeedback:true})
     if(disposed||epoch!==pxAccount.epoch())return
     void loadAdminList({status:admin.status,silent:true})
     admin.feedback={
      kind:'conflict',
      title:'다른 운영자가 이미 변경했습니다.',
      message:srvMsg&&srvMsg!=='다른 운영자가 이미 변경했습니다.'?srvMsg:'최신 회원 등급과 버전을 다시 불러왔습니다.',
      decidedAt:admin.detailMember?.decidedAt||'',
      showNextPending:false
     }
     paintAdmin('[data-admin-feedback]')
     return
    }
    if(!r.ok){
     admin.submitting=false
     admin.feedback={
      kind:'error',
      title:'등급을 변경하지 못했습니다.',
      message:pxAccount.apiErrorMessage(data,'요청을 처리하지 못했습니다.'),
      showNextPending:false
     }
     paintAdmin('[data-admin-feedback]')
     if(r.status===403)void pxAccount.verifySessionOrRedirect()
     return
    }
    if(data.member){
     admin.detailMember=data.member
     syncGradeDraftFromMember(data.member)
    }
    admin.gradeConfirm=false
    admin.submitting=false
    await Promise.all([
     loadAdminDetail(member.id,{keepFeedback:true}),
     loadAdminList({status:admin.status,silent:true})
    ])
    if(disposed||epoch!==pxAccount.epoch())return
    const nextMeta=gradeInfo(data.member?.grade||admin.detailMember?.grade||targetGrade)
    admin.feedback={
     kind:'success',
     title:data.duplicate?'이미 같은 등급으로 반영되었습니다.':`${nextMeta.label} 등급으로 변경했습니다.`,
     message:'대상 회원의 기존 로그인 세션이 종료되었습니다. 다시 로그인하면 새 등급과 권한이 적용됩니다.',
     decidedAt:data.member?.decidedAt||admin.detailMember?.decidedAt||'',
     showNextPending:false
    }
    paintAdmin('[data-admin-feedback]')
   }catch(err){
    if(disposed||epoch!==pxAccount.epoch())return
    admin.submitting=false
    admin.feedback={
     kind:'error',
     title:'등급을 변경하지 못했습니다.',
     message:err?.message||'네트워크 연결을 확인한 뒤 다시 시도해 주십시오.',
     showNextPending:false
    }
    paintAdmin('[data-admin-feedback]')
   }
  }

  async function openNextPending(){
   const currentId=admin.detailMember?.id||admin.detailId
   const localNext=admin.members.find(m=>m.status==='pending'&&m.id!==currentId)
   if(localNext){
    openAdminDetail(localNext.id)
    return
   }
   const data=await refreshPendingCount()
   if(disposed)return
   const list=Array.isArray(data?.members)?data.members:[]
   const next=list.find(m=>m.id!==currentId)
   if(next){
    admin.status='pending'
    openAdminDetail(next.id)
   }else{
    admin.status='pending'
    returnToAdminList()
   }
  }

  if(sid==='admin'&&st0.canAdmin){
   if(subId){
    admin.view='detail'
    void loadAdminDetail(subId,{focusHeading:true})
   }else if(admin.view==='detail'&&admin.detailId){
    void loadAdminDetail(admin.detailId)
   }else{
    admin.view='list'
    void loadAdminList({status:admin.status})
   }
  }

  const onKeyDown=e=>{
   if(sid!=='admin'||admin.view!=='detail'||e.key!=='Escape')return
   if(typeof modal!=='undefined'&&modal?.open)return
   if(pxAccount.isOpen()||window.PXGuideChat?.isOpen?.())return
   e.preventDefault()
   if(admin.gradeConfirm){
    admin.gradeConfirm=false
    paintAdmin('[data-admin-grade-prepare]')
    return
   }
   if(admin.confirmAction){
    const prev=admin.confirmAction
    admin.confirmAction=''
    paintAdmin(`[data-admin-prepare="${prev}"]`)
    return
   }
   returnToAdminList()
  }

  const onChange=async e=>{
   const gradeRadio=e.target.closest('[data-admin-grade-radio]')
   if(gradeRadio){
    if(admin.submitting)return
    const next=gradeRadio.dataset.adminGradeRadio
    if(ASSIGNABLE_GRADES.includes(next)){
     admin.gradeDraft=next
     admin.gradeConfirm=false
     admin.gradeError=''
     paintAdmin(`[data-admin-grade-radio="${next}"]`)
    }
    return
   }
   const grantCheck=e.target.closest('[data-admin-grant-check]')
   if(grantCheck){
    if(admin.submitting)return
    const key=grantCheck.dataset.adminGrantCheck
    if(Object.hasOwn(GRANT_LABELS,key)){
     const next=new Set(normalizeGrants(admin.grantsDraft))
     if(grantCheck.checked)next.add(key)
     else next.delete(key)
     admin.grantsDraft=DELEGATABLE_GRANTS.map(([k])=>k).filter(k=>next.has(k))
     admin.gradeConfirm=false
     admin.gradeError=''
     paintAdmin(`[data-admin-grant-check="${key}"]`)
    }
    return
   }
   const input=e.target.closest('[data-avatar-file]')
   if(!input||!input.files?.[0])return
   const file=input.files[0]
   if(file.size>5*1024*1024){say('5MB 이하의 이미지를 선택해 주십시오.');input.value='';return}
   try{
    const dataUrl=await resizeAvatar(file)
    await pxAccount.updateProfile({avatar:dataUrl})
    say('프로필 아이콘을 변경했습니다.')
    pathNow='';render()
   }catch(err){
    say(err?.message||'이미지 파일을 처리하지 못했습니다.')
   }
  }

  const onClick=async e=>{
   const filterBtn=e.target.closest('[data-admin-filter]')
   if(filterBtn){
    const nextStatus=filterBtn.dataset.adminFilter
    if(nextStatus&&ADMIN_FILTERS.some(([k])=>k===nextStatus)){
     admin.view='list'
     admin.members=[]
     admin.nextCursor=''
     admin.loaded=false
     admin.listError=''
     admin.lastOpenedId=''
     admin.scrollY=0
     void loadAdminList({status:nextStatus})
    }
    return
   }
   if(e.target.closest('[data-admin-refresh]')||e.target.closest('[data-admin-retry]')){
    admin.loaded=false
    void loadAdminList({status:admin.status})
    return
   }
   if(e.target.closest('[data-admin-more]')){
    if(admin.nextCursor&&!admin.loadingMore){
     void loadAdminList({status:admin.status,cursor:admin.nextCursor,append:true})
    }
    return
   }
   const openBtn=e.target.closest('[data-admin-open]')
   if(openBtn){
    openAdminDetail(openBtn.dataset.adminOpen)
    return
   }
   if(e.target.closest('[data-admin-back]')){
    returnToAdminList()
    return
   }
   if(e.target.closest('[data-admin-detail-retry]')){
    if(admin.detailId)void loadAdminDetail(admin.detailId)
    return
   }
   const prepBtn=e.target.closest('[data-admin-prepare]')
   if(prepBtn){
    const act=prepBtn.dataset.adminPrepare
    const caps=adminCaps(pxAccount.get())
    const allowed=(act==='reject'&&caps.canApprove)||((act==='suspend'||act==='restore')&&caps.canManageStatus)
    if(CONFIRM_COPY[act]&&allowed){
     admin.gradeConfirm=false
     admin.confirmAction=act
     admin.feedback=null
     paintAdmin(`[data-admin-action="${act}"]`)
    }
    return
   }
   if(e.target.closest('[data-admin-cancel-confirm]')){
    const prev=admin.confirmAction
    admin.confirmAction=''
    paintAdmin(prev?`[data-admin-prepare="${prev}"]`:'[data-admin-detail-heading]')
    return
   }
   if(e.target.closest('[data-admin-grade-prepare]')){
    if(admin.submitting||!admin.detailMember)return
    const caps=adminCaps(pxAccount.get())
    if(!caps.canManageRole||admin.detailMember.status!=='approved')return
    const draftGrade=ASSIGNABLE_GRADES.includes(admin.gradeDraft)?admin.gradeDraft:normalizeGrade(admin.detailMember.grade)
    if(draftGrade==='admin'&&normalizeGrants(admin.grantsDraft).length===0){
     admin.gradeError='관리자 등급을 지정하려면 맡길 기능을 1개 이상 선택해 주십시오.'
     paintAdmin('[data-admin-grade-validation]')
     return
    }
    if(!hasGradeChanges(admin.detailMember))return
    admin.confirmAction=''
    admin.gradeError=''
    admin.gradeConfirm=true
    admin.feedback=null
    paintAdmin('[data-admin-grade-submit]')
    return
   }
   if(e.target.closest('[data-admin-grade-cancel]')){
    admin.gradeConfirm=false
    paintAdmin('[data-admin-grade-prepare]')
    return
   }
   if(e.target.closest('[data-admin-grade-submit]')){
    void submitGradeChange()
    return
   }
   const actBtn=e.target.closest('[data-admin-action]')
   if(actBtn){
    void submitDecision(actBtn.dataset.adminAction)
    return
   }
   if(e.target.closest('[data-admin-next-pending]')){
    void openNextPending()
    return
   }
   if(e.target.closest('[data-mp-clear-error]')){
    pxAccount.clearError()
    pathNow='';render()
    return
   }
   if(e.target.closest('[data-mp-sync]')){
    const ok=await pxAccount.syncNow()
    say(ok?'학습 데이터를 동기화했습니다.':'동기화에 실패했습니다. 네트워크를 확인해 주십시오.')
    pathNow='';render()
    return
   }
   if(e.target.closest('[data-mp-logout-opt]')){
    const clearLocal=Boolean(layout.querySelector('[data-mp-clear-local]')?.checked)
    await pxAccount.logout(clearLocal)
    return
   }
   const preset=e.target.closest('[data-avatar-preset]')
   if(preset){
    try{
     await pxAccount.updateProfile({avatar:'',avatarPreset:preset.dataset.avatarPreset})
     say('프로필 아이콘을 변경했습니다.')
     pathNow='';render()
    }catch(err){say(err?.message||'프로필 아이콘을 변경하지 못했습니다.')}
    return
   }
   if(e.target.closest('[data-avatar-google]')){
    try{
     await pxAccount.updateProfile({restoreGoogleAvatar:true})
     say('Google 프로필 사진으로 복원했습니다.')
     pathNow='';render()
    }catch(err){say(err?.message||'프로필 사진을 복원하지 못했습니다.')}
    return
   }
   if(e.target.closest('[data-avatar-clear]')){
    try{
     await pxAccount.updateProfile({avatar:''})
     say('프로필 이미지를 삭제하고 기본 아이콘으로 되돌렸습니다.')
     pathNow='';render()
    }catch(err){say(err?.message||'프로필 이미지를 삭제하지 못했습니다.')}
    return
   }
   if(e.target.closest('[data-mp-toggle-large]')){
    const large=document.body.classList.toggle('large')
    saveStore('large',large)
    pxAccount.scheduleSync()
    say(large?'본문 글자를 키웠습니다.':'기본 글자 크기입니다.')
    pathNow='';render()
    return
   }
   const delBtn=e.target.closest('[data-mp-delete-account]')
   if(delBtn){
    if(delBtn.dataset.sure){
     delBtn.disabled=true
     try{await pxAccount.deleteAccount()}
     catch(err){delBtn.disabled=false;say(err?.message||'계정을 삭제하지 못했습니다.')}
    }else{
     delBtn.dataset.sure='1'
     delBtn.textContent='한 번 더 누르면 영구 삭제'
    }
   }
  }

  const onSubmit=async e=>{
   const pForm=e.target.closest('[data-mp-profile-form]')
   if(!pForm)return
   e.preventDefault()
   const fd=new FormData(pForm)
   const name=String(fd.get('name')||'').trim()
   const role=String(fd.get('role')||'').trim()
   const patch={name,role}
   if(fd.has('nickname'))patch.nickname=String(fd.get('nickname')||'').trim()
   if(fd.has('schoolLevel'))patch.schoolLevel=String(fd.get('schoolLevel')||'')
   const status=pForm.querySelector('.px-mp-status')
   const submitBtn=pForm.querySelector('button[type="submit"]')
   if(schoolPicker&&schoolDirty){
    const sv=schoolPicker.getValue()
    if(sv.schoolSource==='neis'&&sv.valid){
     patch.schoolSource=sv.schoolSource
     patch.schoolName=sv.schoolName
     patch.schoolCode=sv.schoolCode
     patch.schoolOfficeCode=sv.schoolOfficeCode
     patch.schoolKind=sv.schoolKind
    }else if(sv.schoolSource==='manual'){
     if(sv.schoolName.length<2){
      if(status){status.className='px-mp-status is-error';status.textContent='소속 학교 또는 기관명을 2자 이상 입력해 주세요.'}
      return
     }
     patch.schoolSource='manual'
     patch.schoolName=sv.schoolName
     patch.schoolCode=''
     patch.schoolOfficeCode=''
     patch.schoolKind=''
    }
   }
   if(!name){if(status)status.textContent='이름을 입력해 주십시오.';return}
   if(submitBtn)submitBtn.disabled=true
   try{
    await pxAccount.updateProfile(patch)
    if(status){status.className='px-mp-status';status.textContent='프로필 정보를 저장했습니다.'}
    say('프로필 정보를 저장했습니다.')
    const sideB=layout.querySelector('.px-mp-side-profile b')
    if(sideB)sideB.textContent=name
   }catch(err){
    if(status){status.className='px-mp-status is-error';status.textContent=err?.message||'저장에 실패했습니다.'}
    say(err?.message||'프로필을 저장하지 못했습니다.')
   }finally{
    if(submitBtn)submitBtn.disabled=false
   }
  }

  layout.addEventListener('change',onChange)
  layout.addEventListener('click',onClick)
  layout.addEventListener('submit',onSubmit)
  document.addEventListener('keydown',onKeyDown)
  window.PXPop?.enhanceAll?.(layout)
  return ()=>{
   disposed=true
   schoolPicker?.destroy?.()
   window.PXPop?.destroy?.('mypage')
   layout.removeEventListener('change',onChange)
   layout.removeEventListener('click',onClick)
   layout.removeEventListener('submit',onSubmit)
   document.removeEventListener('keydown',onKeyDown)
  }
 }
 return {html,mount}
})()
