// 빌드된 Pages Functions와 D1을 로컬에서 함께 실행합니다.
// node atlas/server/test/pages-integration.cjs <Wrangler로 컴파일한 worker.mjs> [화면 기록 폴더]
const assert = require('node:assert/strict')
const {readFileSync, readdirSync, statSync, existsSync} = require('node:fs')
const path = require('node:path')
const {createHash,generateKeyPairSync, sign, randomUUID} = require('node:crypto')
const {Miniflare, convertV4MiniflareOptions, Response: WorkerResponse} = require('miniflare')
const {chromium, webkit} = require('playwright')
const site = path.resolve('pages-v2')
const root = path.resolve('migrations/app')
const MIME = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon',
  '.json':'application/json','.webmanifest':'application/manifest+json','.glb':'model/gltf-binary'}
function serve(request) {
  let name = decodeURIComponent(new URL(request.url).pathname)
  if (/^\/(terms|privacy)$/.test(name)) name+='.html'
  if (name==='/guide') name+='/'
  if (name.endsWith('/')) name+='index.html'
  const file=path.resolve(site,'.'+name)
  if(!file.startsWith(site+path.sep)||!statSync(file,{throwIfNoEntry:false})?.isFile())return new WorkerResponse(null,{status:404})
  return new WorkerResponse(request.method==='HEAD'?null:readFileSync(file),{headers:{'Content-Type':MIME[path.extname(file)]||'application/octet-stream'}})
}

const codes = new Map()
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256',use:'sig'}
const enc=data=>Buffer.from(JSON.stringify(data)).toString('base64url')
const clientId='local-test.apps.googleusercontent.com'
async function google(request){
  if(request.url.startsWith('https://open.neis.go.kr/hub/schoolInfo')){
    const u=new URL(request.url)
    const q=u.searchParams.get('SCHUL_NM')||''
    const all=[
      {SD_SCHUL_CODE:'7010123',ATPT_OFCDC_SC_CODE:'B10',ATPT_OFCDC_SC_NM:'서울특별시교육청',SCHUL_NM:'서울중앙초등학교',SCHUL_KND_SC_NM:'초등학교',ORG_RDNMA:'서울특별시 서대문구 연희로'},
      {SD_SCHUL_CODE:'7530841',ATPT_OFCDC_SC_CODE:'J10',ATPT_OFCDC_SC_NM:'경기도교육청',SCHUL_NM:'용인초당초등학교',SCHUL_KND_SC_NM:'초등학교',ORG_RDNMA:'경기도 용인시 기흥구 동백죽전대로'}
    ].filter(s=>s.SCHUL_NM.includes(q))
    if(!all.length)return WorkerResponse.json({RESULT:{CODE:'INFO-200',MESSAGE:'해당하는 데이터가 없습니다.'}})
    return WorkerResponse.json({schoolInfo:[{head:[{list_total_count:all.length},{RESULT:{CODE:'INFO-000',MESSAGE:'정상 처리되었습니다.'}}]},{row:all}]})
  }
  if(request.url==='https://www.googleapis.com/oauth2/v3/certs')return WorkerResponse.json({keys:[jwk]})
  if(request.url!=='https://oauth2.googleapis.com/token')throw new Error('외부 연결 차단')
  const params=new URLSearchParams(await request.text())
  const code=params.get('code'), grant=codes.get(code)
  codes.delete(code)
  if(!grant)return new WorkerResponse(null,{status:400})
  const now=Math.floor(Date.now()/1000)
  const payload=enc({iss:'https://accounts.google.com',aud:clientId,iat:now-2,exp:now+300,
    email_verified:true,email:grant.sub+'@example.org',...grant})
  const prefix=enc({alg:'RS256',typ:'JWT',kid:jwk.kid})+'.'+payload
  return WorkerResponse.json({id_token:prefix+'.'+sign('RSA-SHA256',Buffer.from(prefix),privateKey).toString('base64url')})
}
function start(){
  const file=readFileSync(process.argv[2],'utf8')
  // Wrangler --outfile은 multipart 본문을 반환합니다. 기본 모듈만 있는 이 프로젝트에서 실행할 본문을 꺼냅니다.
  const script=file.startsWith('--')?file.split(file.split('\r\n')[0])[2].split('\r\n\r\n').slice(1).join('\r\n\r\n'):file
  const options={host:"127.0.0.1",port:0,verbose:false,workers:[{name:"playx",modules:true,script,scriptPath:path.resolve(process.argv[2]),modulesRoot:path.dirname(path.resolve(process.argv[2])),
    compatibilityDate:'2026-12-01',
    bindings:{AUTH_ENABLED:'1',AUTH_SECRET:randomUUID(),GOOGLE_CLIENT_ID:clientId,GOOGLE_CLIENT_SECRET:randomUUID(),
      NEIS_API_KEY:'local-test-neis-key',PUBLIC_CONTACT_EMAIL:'support@example.org'},
    d1Databases:['APP_DB'],r2Buckets:['MEDIA_BUCKET'],serviceBindings:{ASSETS:serve},outboundService:google}]}
  return new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options)
}
async function migrate(mf){
  const db=await mf.getD1Database('APP_DB')
  for(const name of readdirSync(root).sort().filter(file=>file.endsWith('.sql'))){
    let stmt=''
    for(const line of readFileSync(path.join(root,name),'utf8').split('\n')){
      if(!line.trim()||line.trim().startsWith('--'))continue
      stmt+=line+'\n'
      if(!line.trimEnd().endsWith(';')||(/^CREATE TRIGGER/i.test(stmt)&&!/^END;$/.test(line.trim())))continue
      await db.prepare(stmt).run()
      stmt=''
    }
    assert.equal(stmt,'')
  }
  return db
}

function callback(location,sub){
  const target=new URL(location)
  assert.equal(target.origin,'https://accounts.google.com')
  assert.equal(target.searchParams.get('scope'),'openid email')
  const code=randomUUID()
  codes.set(code,{sub,nonce:target.searchParams.get('nonce')})
  const cb=new URL(target.searchParams.get('redirect_uri'))
  cb.searchParams.set('state',target.searchParams.get('state'))
  cb.searchParams.set('code',code)
  return cb.href
}
module.exports={start,migrate,callback}


async function together(){
  const mf=start()
  const browsers=[]
  const failures=[]
  const shots=process.argv[3]
  let page
  async function capture(p,name){
    if(!shots||!name||existsSync(path.join(shots,name+'.png')))return
    const options={path:path.join(shots,name+'.png'),fullPage:true,caret:'initial'}
    // Playwright의 WebKit 캡처는 애니메이션 동기화용 인라인 스타일을 삽입합니다.
    // CSP를 유지하며 진단용 이미지 외의 정적 기록만 같은 크기의 별도 Chromium 탭에서 만듭니다.
    if(name==='diagnosis'||p.context().browser().browserType()===chromium)return p.screenshot(options)
    const ctx=await browsers[0].newContext({locale:'ko-KR',viewport:p.viewportSize(),
      storageState:await p.context().storageState(),reducedMotion:'reduce'})
    try{
      const copy=await ctx.newPage()
      await copy.route('**/*',r=>new URL(r.request().url()).origin===new URL(p.url()).origin?r.continue():r.abort())
      await copy.goto(p.url())
      await copy.getByRole('heading',{level:1,name:await p.locator('h1:visible').first().innerText()}).first().waitFor()
      await copy.screenshot(options)
    }finally{await ctx.close()}
  }
  try{
    const origin=(await mf.ready).origin
    const db=await migrate(mf)
    for(const [index,name] of ['first','second'].entries()){
      const digest=createHash('sha256').update('play-x:master:'+name+'@example.org').digest('base64url')
      await db.prepare('INSERT INTO studio_master_reservations(slot,email_digest) VALUES(?1,?2)').bind(index+1,digest).run()
    }
    let allowSyncConflict=false
    async function actor(engine,sub,width,height) {
      const browser=await engine.launch({headless:true})
      browsers.push(browser)
      const ctx=await browser.newContext({locale:'ko-KR',viewport:{width,height},reducedMotion:'reduce'})
      const p=await ctx.newPage()
      p.setDefaultTimeout(12000)
      p.on('pageerror',err=>failures.push(err.message))
      p.on('console',msg=>{
        if(msg.type()==='error'&&!msg.text().includes('Failed to load resource'))failures.push(new URL(p.url()).pathname+' '+msg.text().slice(0,220))
      })
      p.on('response',r=>{
        const url=new URL(r.url())
        if(allowSyncConflict&&url.pathname==='/api/auth/sync'&&r.status()===409)return
        if(r.status()>=400&&!url.pathname.startsWith('/api/ask'))failures.push(url.pathname+' '+r.status())
      })
      await ctx.route('**/*',async route=>{
        const url=new URL(route.request().url())
        if(url.origin!==origin){failures.push('외부 요청 '+url.hostname);return route.abort()}
        if(!new URL(p.url()).pathname.startsWith('/guide/')&&/^\/(?:api\/(?:ask|find)|chat\/|scripts\/|entries\/)/.test(url.pathname)){
          failures.push('공개 화면 요청 '+url.pathname)
        }
        if(url.pathname==='/api/auth/google'){
          const start=await route.fetch({maxRedirects:0})
          const destination=callback(start.headers().location,sub)
          // WebKit은 자동화 도구가 302를 직접 삽입하는 것을 허용하지 않습니다.
          assert.equal(new URL(destination).origin,origin)
          return route.fulfill({status:200,contentType:'text/html',headers:{'set-cookie':start.headers()['set-cookie']},
            body:'<meta http-equiv="refresh" content="0;url='+destination.replaceAll('&','&amp;')+'">'})
        }
        return route.continue()
      })
      return p
    }
    const master=page=await actor(chromium,'first',1440,900)
    const applicant=await actor(webkit,'teacher',390,844)
    const consent=async p=>{
      const button=p.locator('[data-do=submit]')
      await button.waitFor()
      assert.equal(await button.isDisabled(),true)
      await p.check('#agree')
      assert.equal(await button.isDisabled(),true)
      await p.check('#privacy')
      await button.click()
    }
    const noOverflow=async p=>{
      await p.evaluate(()=>document.fonts.ready)
      const dims=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
      assert.ok(dims[0]<=dims[1]+1,'가로 넘침 '+dims.join('/'))
    }
    for(const p of [master,applicant]){
      page=p
      await p.goto(origin)
      await p.waitForFunction(()=>[...document.images].every(im=>im.complete&&im.naturalWidth>0))
      await noOverflow(p)
      const buttons=await p.locator('.entry a').evaluateAll(items=>items.map(x=>[x.offsetTop,x.offsetHeight]))
      assert.deepEqual(buttons[0],buttons[1])
      assert.equal(await p.locator('.sheet').count(),6)
      await capture(p,'home-'+p.viewportSize().width)
      await p.click('#theme')
      await p.click('#library')
      await p.click('[data-card="2"]')
      await p.click('#flip')
      await p.locator('#card-2 .detail input').first().check()
      assert.match(await p.innerText('#card-2 output'),/^1 /)
      await noOverflow(p)
      await p.click('#theme')
      await p.click('#next')
      await p.keyboard.press('ArrowLeft')
      await p.click('#flip')
      assert.equal(await p.locator('#card-2 .detail input').first().isChecked(),true)
      await p.click('#flip')
    }
    for(const width of [320,480,640,768,1024,1280]){
      await applicant.setViewportSize({width,height:720})
      await noOverflow(applicant)
      assert.ok(await applicant.locator('#access').isVisible())
    }
    await applicant.setViewportSize({width:390,height:844})
    for(const url of ['/scripts/catalog.js','/entries/jump.js','/api/posts','/api/admin/members','/api/ask','/api/find']){
      const r=await applicant.request.get(origin+url)
      assert.equal(r.status(),401,url)
    }
    for(const url of ['/site.webmanifest','/icon-192.png','/icon-512.png']){
      assert.equal((await applicant.request.get(origin+url)).status(),200,url)
    }
    const policy=await applicant.request.get(origin+'/privacy')
    assert.match(await policy.text(),/mailto:support@example.org/)
    console.log('공개 카드·동의 전 접근·반응형·공개 문의처 확인')
    await applicant.click('#sign-in')
    await applicant.click('[href="/api/auth/google?intent=login"]')
    await applicant.waitForSelector('[href="#confirm"]')
    assert.equal((await db.prepare('SELECT count(*) AS n FROM users').first()).n,0)
    await applicant.click('[data-do=switch]')
    await applicant.waitForSelector('[href="/api/auth/google?intent=login"]')
    const completeProfile=async(p,{name,nickname,query,pickCode})=>{
      const dlg=p.locator('[data-profile-onboarding-modal]')
      await dlg.waitFor({state:'visible'})
      await noOverflow(p)
      if(name){await dlg.locator('[data-pm-name]').fill(name)}
      if(nickname){await dlg.locator('[data-pm-nick]').fill(nickname)}
      await dlg.locator('[data-pm-school-input]').fill(query)
      await dlg.locator(`[data-pm-pick="${pickCode}"]`).click()
      await p.waitForFunction(()=>!document.querySelector('[data-pm-submit]')?.disabled)
      const saved=p.waitForResponse(r=>r.url().endsWith('/api/onboarding/profile')&&r.request().method()==='POST')
      await dlg.locator('[data-pm-submit]').click()
      assert.equal((await saved).status(),200)
      await dlg.waitFor({state:'detached'})
    }
    await applicant.goto(origin+'/#read/jump')
    await applicant.click('#view a[href="#apply"]')
    await applicant.click('[href="/api/auth/google?intent=apply"]')
    await consent(applicant)
    await completeProfile(applicant,{name:'김교사',nickname:'김민지쌤',query:'서울중앙',pickCode:'7010123'})
    await applicant.waitForSelector('[data-do=refresh]')
    await capture(applicant,'pending')
    assert.equal((await applicant.request.get(origin+'/entries/jump.js')).status(),403)
    page=master
    await master.click('#enroll')
    await master.click('[href="/api/auth/google?intent=apply"]')
    await consent(master)
    await completeProfile(master,{name:'박운영',nickname:'운영자박',query:'용인초당',pickCode:'7530841'})
    await master.click('[data-do=start]')
    await master.waitForURL(origin+'/guide/**')
    await master.waitForSelector('[data-user-toggle]')
    assert.equal(await master.locator('[data-profile-onboarding-modal]').count(),0)
    await master.click('[data-user-toggle]')
    await master.click('[href="/guide/#mypage"]')
    await master.click('[data-mp-nav="admin"]')
    await master.waitForSelector('[data-admin-open]')
    assert.match(await master.innerText('[data-admin-panel]'),/t\*\*\*@example\.org/)
    await noOverflow(master)
    await master.waitForSelector('#pet',{state:'hidden'})
    assert.equal(await master.locator('#petHome').isVisible(),false)
    await capture(master,'admin-list')
    await master.click('[data-admin-open]')
    await master.waitForSelector('[data-admin-action=approve]')
    const detailText=await master.innerText('[data-admin-panel]')
    assert.match(detailText,/teacher@example\.org/)
    assert.match(detailText,/김교사/)
    assert.match(detailText,/서울중앙초등학교/)
    const decision=master.waitForResponse(r=>r.url().endsWith('/decision'))
    await master.click('[data-admin-action=approve]')
    assert.equal((await decision).status(),200)
    page=applicant
    if(!await applicant.locator('[data-do=start]').isVisible())await applicant.click('[data-do=refresh]')
    await applicant.waitForSelector('[data-do=start]')
    await capture(applicant,'level')
    assert.equal((await applicant.request.get(origin+'/entries/jump.js')).status(),403)
    await applicant.click('[data-do=start]')
    await applicant.waitForURL(origin+'/guide/#read/jump')
    await applicant.waitForSelector('#main h1')
    assert.equal(await applicant.locator('[data-profile-onboarding-modal]').count(),0)
    // 이미 가입된 기존 회원(profile_completed_at=NULL) 1회 모달 검증
    await db.prepare("UPDATE users SET profile_completed_at = NULL, school_name = '', school_code = '', school_source = '' WHERE email = 'teacher@example.org'").run()
    await applicant.reload()
    const existingDlg=applicant.locator('[data-profile-onboarding-modal]')
    await existingDlg.waitFor({state:'visible'})
    assert.equal(await existingDlg.locator('[data-pm-expand]').count(),1)
    await existingDlg.locator('[data-pm-school-input]').fill('용인초당')
    await existingDlg.locator('[data-pm-pick="7530841"]').click()
    const existingSaved=applicant.waitForResponse(r=>r.url().endsWith('/api/onboarding/profile')&&r.request().method()==='POST')
    await existingDlg.locator('[data-pm-submit]').click()
    assert.equal((await existingSaved).status(),200)
    await existingDlg.waitFor({state:'detached'})
    await applicant.reload()
    await applicant.waitForSelector('#main h1')
    assert.equal(await applicant.locator('[data-profile-onboarding-modal]').count(),0)
    await noOverflow(applicant)
    assert.equal((await applicant.request.get(origin+'/entries/jump.js')).status(),200)
    assert.equal((await applicant.request.get(origin+'/api/admin/members')).status(),403)
    assert.equal((await applicant.request.get(origin+'/api/ask')).status(),403)
    const proof=await applicant.getAttribute('meta[name=px-guide-token]','content')
    assert.match(proof,/^\d{13}\.[0-9a-f]{64}$/)
    assert.equal((await master.request.head(origin+'/guide/',{headers:{'X-PX-Guide':proof}})).status(),403)
    assert.equal((await applicant.request.head(origin+'/guide/',{headers:{'X-PX-Guide':proof}})).status(),204)
    await applicant.goto(origin+'/guide/#mypage/admin')
    await applicant.waitForSelector('[data-mp-nav=profile]')
    assert.equal(await applicant.locator('[data-mp-nav=admin]').count(),0)
    console.log('신청 → 운영자 상세·승인 → 한 번만 설정 → 원래 글과 회원 전용 자료 확인')
    const secondTab=await applicant.context().newPage()
    await secondTab.goto(origin+'/guide/#read/jump')
    await secondTab.waitForSelector('#main h1')
    await applicant.bringToFront()
    await applicant.click('[data-mp-nav=data]')
    await applicant.click('[data-mp-logout-opt]')
    await applicant.waitForURL(origin+'/')
    await secondTab.bringToFront()
    await secondTab.waitForURL(origin+'/',{timeout:11000})
    await secondTab.close()
    await applicant.bringToFront()
    assert.equal((await applicant.request.get(origin+'/entries/jump.js')).status(),401)
    await applicant.click('#access')
    await applicant.click('[href="/api/auth/google?intent=login"]')
    await applicant.waitForURL(origin+'/guide/**')
    await applicant.waitForSelector('[data-user-toggle]')
    const selections=await db.prepare('SELECT count(*) AS n FROM user_state WHERE level_selected_at IS NOT NULL').first()
    assert.equal(selections.n,2)
    const current=async p=>(await p.request.get(origin+'/api/auth/me')).json()
    const approved=await current(applicant)
    assert.equal(approved.user.grade,'guest')
    assert.deepEqual(approved.state.quest,{v:1})
    // 다른 기기가 먼저 기록했을 때 브라우저가 최신 진도에 자신의 작업만 다시 적용합니다.
    const remote=await applicant.request.put(origin+'/api/auth/sync',{
      headers:{Origin:origin},data:{protocol:2,owner:approved.user.id,baseVersion:approved.state.version,
        requestId:randomUUID(),ops:[{type:'set',cat:'design',h:'lp1',n:1,done:true}]}
    })
    assert.equal(remote.status(),200)
    const statuses=[]
    const observeSync=response=>{
      if(response.url()===origin+'/api/auth/sync')statuses.push(response.status())
    }
    applicant.on('response',observeSync)
    allowSyncConflict=true
    let restored
    try{
      restored=await applicant.evaluate(async()=>{
        const lp=window.PX_LEARNING_PATH
        lp.toggle('design',lp.get('design').steps[0].id,true)
        const ok=await window.PXAccount.syncNow()
        return {ok,done:lp.get('design').done,badges:lp.getBadges(),run:lp.getStreak().run}
      })
    }finally{
      allowSyncConflict=false
      applicant.off('response',observeSync)
    }
    assert.deepEqual(statuses,[409,200])
    assert.deepEqual(restored,{ok:true,done:2,badges:['first-step'],run:1})
    assert.deepEqual((await current(applicant)).state.progress.items['lp-design'].c,[0,1])
    assert.deepEqual((await current(master)).state.quest,{v:1})
    assert.equal((await current(master)).user.grade,'master')
    const path=origin+'/api/admin/members/'+approved.user.id
    const promote=async (grade,grants,version)=>master.request.post(path+'/grade',{
      headers:{Origin:origin},data:{grade,grants,version,decisionId:randomUUID()}
    })
    const loginAgain=async()=>{
      await applicant.goto(origin)
      await applicant.click('#access')
      await applicant.click('[href="/api/auth/google?intent=login"]')
      await applicant.waitForURL(origin+'/guide/**')
      await applicant.waitForSelector('[data-user-toggle]')
      return current(applicant)
    }
    const assigned=await promote('division',[],2)
    assert.equal(assigned.status(),200)
    assert.equal((await assigned.json()).member.grade,'division')
    assert.equal((await current(applicant)).stage,'guest')
    assert.equal((await loginAgain()).user.grade,'division')
    await applicant.goto(origin+'/guide/#division/ideas')
    await applicant.click('[data-comp-open]')
    assert.match(await applicant.innerText('#main'),/탈퇴 후에도 기한 없이 보관/)
    await applicant.fill('.px-dv-comp-form textarea','연구회 공유 아이디어')
    const written=applicant.waitForResponse(r=>r.url()===origin+'/api/posts'&&r.request().method()==='POST')
    await applicant.click('.px-dv-comp-form button[type=submit]')
    const idea=await written
    assert.equal(idea.status(),201)
    const ideaId=(await idea.json()).post.id
    assert.ok(ideaId)
    await applicant.goto(origin+'/guide/#division/write/training')
    await applicant.waitForSelector('[data-retention]')
    await noOverflow(applicant)
    console.log('게임 분과의 아이디어 등록 및 연수 자료 보관 안내 확인')
    assert.equal((await promote('admin',['member:approve'],2)).status(),409)
    page=master
    await master.click('[data-admin-back]')
    await master.click('[data-admin-filter=approved]')
    await master.click('[data-admin-row][data-admin-grade=division] [data-admin-open]')
    await master.locator('[data-admin-grade-radio=admin]').click()
    assert.equal(await master.locator('[data-admin-grade-prepare]').isDisabled(),true)
    await master.locator('[data-admin-grant-check="member:approve"]').click()
    await noOverflow(master)
    await capture(master,'grade-desktop')
    await master.setViewportSize({width:320,height:720})
    await noOverflow(master)
    await capture(master,'grade-mobile')
    await master.click('[data-admin-grade-prepare]')
    await master.waitForSelector('[data-admin-grade-relogin-notice]')
    const response=master.waitForResponse(r=>r.url()===path+'/grade'&&r.request().method()==='POST')
    await master.click('[data-admin-grade-submit]')
    const committed=await response
    assert.equal(committed.status(),200)
    assert.deepEqual((await committed.json()).member.grants,['member:approve'])
    await master.waitForSelector('[data-admin-grade-section][data-current-grade=admin]')
    page=applicant
    const delegated=await loginAgain()
    assert.equal(delegated.canAdmin,true)
    assert.ok(delegated.user.permissions.includes('member:approve'))
    assert.ok(!delegated.user.permissions.includes('member:manage_role'))
    assert.equal((await applicant.request.get(origin+'/api/admin/members')).status(),200)
    await applicant.goto(origin+'/guide/#mypage/admin')
    await applicant.waitForSelector('[data-admin-viewer-grants]')
    await noOverflow(applicant)
    assert.equal(await applicant.locator('[data-admin-grade-section]').count(),0)
    assert.equal((await applicant.request.post(path+'/grade',{headers:{Origin:origin},
      data:{grade:'guest',grants:[],version:4,decisionId:randomUUID()}})).status(),403)
    assert.equal((await promote('guest',[],4)).status(),200)
    assert.equal((await applicant.request.get(origin+'/api/admin/members')).status(),401)
    assert.equal((await loginAgain()).canAdmin,false)
    const after=await master.request.get(origin+'/api/posts/'+ideaId)
    assert.equal(after.status(),200)
    assert.equal((await after.json()).post.content,'연구회 공유 아이디어')
    const details=await (await master.request.get(path)).json()
    assert.equal(details.history.filter(h=>h.action==='grade').length,3)
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM studio_admin_grants').first()).n,0)
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[])
    console.log('게스트 → 분과원 → 가입 심사 관리자 → 게스트, 권한 회수와 감사 이력 확인')
    assert.deepEqual(failures,[])
    console.log('로그아웃과 재로그인, 역할 분리, 오류·외부 요청 0건')
  }catch(err){
    if(page){
      console.error('실패 지점',new URL(page.url()).pathname,new URL(page.url()).hash,
        (await page.locator('body').innerText().catch(()=>'' )).slice(0,350),failures.slice(0,6))
      await capture(page,'diagnosis')
    }
    throw err
  }finally{
    await Promise.all(browsers.map(browser=>browser.close()))
    await mf.dispose()
  }
}
if(require.main===module)together().catch(error=>{console.error(error);process.exitCode=1})
