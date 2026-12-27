// 용어 백과의 쉬운 풀이 정본입니다. 키는 terms.json의 term과 정확히 같아야 합니다.
// like: 교실·일상 비유(20) · is: 쉬운 뜻 한두 문장(60) · when: 언제 고르는지 한 줄(40)
// tools: 대표 도구 3개 이하 · go: 이어서 읽을 글 id(없으면 '')
// 길이 단위는 COPY_BUDGET과 같습니다. 한글 1, 그 밖의 글자·공백·기호 0.55, 합계 올림.
// 문체: 비유는 명사구, 뜻은 합니다체 중심, 언제는 해요체로 적습니다. 마크업·이모지·관료체는 쓰지 않습니다.
export const COPY_BUDGET={like:20,is:60,when:40,tools:3}

export const easyTerms={
 // 바이브코딩·AI
 'Vibe Coding':{like:'말로 하는 모둠 과제 지시',is:'AI에게 원하는 동작을 말로 시키고, 직접 실행해 보며 다음 요청을 정하는 방식입니다.',when:'코드를 몰라도 수업 게임을 빨리 만들어 볼 때예요.',tools:['Claude Code','Cursor','Codex'],go:'vibe'},
 'Prompt':{like:'학습지 맨 위의 활동 안내',is:'AI에게 건네는 요청 글입니다. 대상, 조건, 결과, 확인 방법을 함께 적어요.',when:'요청 하나에 바꿀 동작 하나만 담을 때 써요.',tools:[],go:'request'},
 'Context Window':{like:'한 번에 펼쳐 보는 책상 넓이',is:'AI가 한 번에 기억하며 읽을 수 있는 글의 양입니다. 넘치면 앞 내용을 놓쳐요.',when:'대화가 길어져 앞의 규칙을 잊으면 새 창을 열어요.',tools:[],go:'context'},
 'LLM':{like:'책을 아주 많이 읽은 글쓰기 도우미',is:'많은 글과 코드를 배워 다음 말을 이어 쓰는 AI입니다. 틀린 답도 자신 있게 씁니다.',when:'AI 기능을 붙일 때 모델과 요금을 비교해요.',tools:['Claude','GPT','Gemini'],go:'api'},
 'Agent':{like:'심부름을 스스로 이어 가는 도우미',is:'목표를 받으면 파일을 읽고 고치고 실행까지 스스로 이어 가는 AI입니다.',when:'여러 파일 수정과 실행 확인까지 맡길 때 써요.',tools:['Claude Code','Codex','Cursor'],go:'harness'},
 'MVP':{like:'첫 차시 시범 수업',is:'꼭 필요한 기능만 담아 실제로 써 볼 수 있는 가장 작은 완성판입니다.',when:'기능을 더하기 전에 학생 반응부터 볼 때예요.',tools:[],go:'prototype'},
 'Prototype':{like:'종이로 먼저 만든 모형',is:'네모, 동그라미 같은 임시 도형으로 규칙과 조작감부터 시험하는 판입니다.',when:'그림을 만들기 전에 재미부터 확인할 때예요.',tools:[],go:'prototype'},
 'Acceptance Criteria':{like:'수행평가 채점 기준표',is:'기능이 끝났는지 예와 아니요로 가를 수 있게 적은 통과 조건입니다.',when:'AI에게 요청하기 전에 끝난 상태를 정할 때 써요.',tools:[],go:'prd'},
 // 프로그래밍과 협업
 'JavaScript':{like:'웹 화면을 움직이는 손',is:'버튼을 누르면 점수가 오르는 것처럼 웹 화면의 동작을 적는 언어입니다.',when:'설치 없이 브라우저에서 도는 게임을 만들 때 써요.',tools:[],go:'webui'},
 'TypeScript':{like:'맞춤법 검사가 붙은 원고지',is:'JavaScript에 값의 종류 검사를 더한 언어입니다. 실행 전에 실수를 찾아 줘요.',when:'파일이 늘어 값이 섞이는 실수가 잦을 때 골라요.',tools:['Vite','VS Code'],go:'typescript'},
 'Rust':{like:'안전장치가 단단한 공작 기계',is:'속도가 빠르고 메모리 실수를 미리 막아 주는 언어입니다. Tauri의 뒷단을 맡아요.',when:'직접 짜기보다 Tauri 설치 도구를 쓸 때 만나요.',tools:['Tauri'],go:'rust'},
 'Installer':{like:'설치 마법사 포장 상자',is:'더블클릭 한 번으로 앱 파일 복사와 바탕화면 바로가기를 끝내는 실행 파일입니다.',when:'교실 Windows PC에 퀴즈를 설치해 줄 때 써요.',tools:['Tauri','Electron'],go:'tauri'},
 'Git':{like:'날짜별로 쌓아 두는 원고 사본함',is:'파일이 바뀐 기록을 시점별로 남기고 이전 상태로 되돌리는 도구입니다.',when:'AI가 고친 뒤 망가지면 돌아갈 곳이 필요해요.',tools:['GitHub','GitHub Desktop'],go:'git'},
 'Commit':{like:'게임의 저장 지점',is:'바뀐 내용을 설명과 함께 남기는 저장 지점입니다. 언제든 이 시점으로 돌아갈 수 있어요.',when:'한 동작이 제대로 돌아가면 바로 남겨요.',tools:['Git','GitHub Desktop'],go:'git'},
 // 프런트엔드
 'HTML':{like:'학습지의 제목과 문단 칸',is:'웹 화면에 제목, 문단, 버튼 같은 뼈대를 적는 언어입니다.',when:'웹 화면에 무엇을 놓을지 정할 때 먼저 써요.',tools:[],go:'webui'},
 'CSS':{like:'학습지를 꾸미는 색연필',is:'HTML로 놓은 요소의 색, 글꼴, 여백, 배치를 정하는 언어입니다.',when:'버튼 크기나 화면 배치를 바꾸고 싶을 때 고쳐요.',tools:['Tailwind CSS'],go:'webui'},
 'React':{like:'칸만 바꿔 끼우는 게시판',is:'화면을 부품으로 나누고, 값이 바뀌면 그 부품만 다시 그리는 도구입니다.',when:'점수판과 목록처럼 바뀌는 화면이 많을 때 골라요.',tools:['Next.js','Vite'],go:'react'},
 'UI Component':{like:'여러 번 찍어 쓰는 도장',is:'버튼, 카드처럼 한 번 만들어 여러 화면에 끼워 쓰는 화면 부품입니다.',when:'같은 모양의 버튼이 여러 곳에 반복될 때 써요.',tools:['shadcn/ui','React'],go:'react'},
 'State':{like:'칠판에 적어 둔 현재 점수',is:'화면이 지금 보여 줄 값입니다. 이 값이 바뀌면 화면도 따라 바뀌어요.',when:'점수나 남은 시간이 화면에 바로 보여야 할 때예요.',tools:['Zustand'],go:'react'},
 'SSG':{like:'미리 인쇄해 둔 학습지',is:'공개 전에 모든 화면 파일을 미리 만들어 두는 방식입니다. 열 때 빠릅니다.',when:'내용이 자주 바뀌지 않는 자료집을 만들 때 골라요.',tools:['Astro','Next.js'],go:'astro'},
 'SSR':{like:'주문받고 바로 조리하는 급식',is:'열 때마다 서버가 그 사람에게 맞는 화면을 새로 만들어 보내는 방식입니다.',when:'사람마다 다른 내용을 첫 화면에 보여야 할 때예요.',tools:['Next.js','Nuxt'],go:'nextjs'},
 'Responsive Design':{like:'키에 맞춰 높이를 바꾸는 책상',is:'화면 폭에 맞춰 배치와 글자 크기를 바꾸는 설계입니다.',when:'휴대폰과 전자칠판에서 함께 열 때 꼭 챙겨요.',tools:['Tailwind CSS'],go:'responsive'},
 'Reduced Motion':{like:'멀미 나는 화면 효과 끄기',is:'기기에서 움직임 줄이기를 켠 사람에게 큰 움직임을 줄여 보여 주는 설정입니다.',when:'화면 전환이나 흔들림 효과를 넣을 때 함께 챙겨요.',tools:[],go:'motionpref'},
 // 웹·앱 플랫폼
 'Web App':{like:'주소만 알면 여는 학습지',is:'설치하지 않고 브라우저 주소로 바로 여는 프로그램입니다.',when:'학생 기기가 제각각이라 링크 하나로 나눠 줄 때예요.',tools:[],go:'pwa'},
 'PWA':{like:'홈 화면에 붙이는 웹 학습지',is:'웹 앱을 홈 화면에 설치하고, 인터넷이 끊겨도 열리게 하는 방식입니다.',when:'앱 스토어 없이 태블릿에 설치해 쓰게 할 때 골라요.',tools:['Vite PWA'],go:'pwa'},
 'Cross-platform':{like:'한 교안으로 여러 반 수업',is:'Flutter처럼 코드 하나로 Android와 iOS 앱을 함께 만드는 개발 방식입니다.',when:'여러 기기용 앱을 한 사람이 함께 맡을 때 골라요.',tools:['Flutter','React Native'],go:'flutter'},
 'Capacitor':{like:'웹 학습지를 넣는 앱 상자',is:'웹 화면을 Android, iOS 앱으로 감싸고 카메라 같은 기기 기능을 잇는 도구입니다.',when:'완성한 웹 화면을 스토어 앱으로 낼 때 골라요.',tools:['Ionic'],go:'capacitor'},
 'Native App':{like:'그 기기 전용 맞춤 교구',is:'한 운영체제의 공식 언어와 도구로 직접 만든 앱입니다. 기기 기능을 가장 잘 씁니다.',when:'한 기기에서만 쓰고 반응 속도가 중요할 때 골라요.',tools:['SwiftUI','Jetpack Compose','WinUI'],go:'swiftui'},
 'Native API':{like:'설치한 앱에만 주는 교실 열쇠',is:'운영체제가 설치된 앱에만 열어 주는 파일, 알림, 카메라 같은 기능입니다.',when:'웹만으로 안 되는 기기 기능이 필요할 때 찾아요.',tools:['Tauri','Capacitor'],go:'tauri'},
 'WebView':{like:'앱 안에 붙인 작은 창문',is:'앱 화면 안에 웹페이지를 띄우는, 운영체제에 들어 있는 브라우저입니다.',when:'웹으로 만든 화면을 앱 안에 그대로 보일 때 써요.',tools:['Tauri','Capacitor'],go:'tauri'},
 'WebView2':{like:'Windows에 든 Edge 창문',is:'Windows 앱 안에 Edge 엔진으로 웹 화면을 띄우는 구성 요소입니다.',when:'교실 Windows PC에서 앱이 안 열릴 때 확인해요.',tools:['Microsoft Edge'],go:'tauri'},
 'Tauri':{like:'가볍게 싼 도시락 가방',is:'웹 화면을 PC에 든 브라우저로 띄워 작은 설치 파일을 만드는 도구입니다.',when:'교실 PC에 가벼운 설치 파일을 나눠 줄 때 골라요.',tools:[],go:'tauri'},
 'Electron':{like:'브라우저를 통째로 챙긴 가방',is:'웹 화면을 브라우저 엔진과 함께 묶어 PC 설치 프로그램으로 만드는 도구입니다.',when:'어느 PC에서나 화면이 똑같아야 할 때 골라요.',tools:[],go:'electron'},
 'APK / AAB':{like:'앱을 담는 택배 상자 두 종류',is:'APK는 기기에 바로 까는 파일, AAB는 Play 스토어에 올리는 파일입니다.',when:'태블릿에 직접 깔지, 스토어에 낼지 정할 때예요.',tools:['Android Studio','Capacitor'],go:'capacitor'},
 'Code Signing':{like:'교장 직인을 찍은 공문',is:'설치 파일에 만든 사람의 인증서를 붙여 바뀌지 않았음을 보증하는 절차입니다.',when:'설치할 때 경고 창이 떠서 막히면 필요해요.',tools:[],go:'tauri'},
 // 백엔드·데이터
 'API':{like:'행정실 민원 창구',is:'프로그램끼리 정해진 형식으로 부탁하고 답을 받는 창구입니다.',when:'AI나 날씨처럼 바깥 서비스를 쓸 때 만나요.',tools:['Hono','FastAPI'],go:'serverapi'},
 'Database':{like:'학년 전체 출석부 창고',is:'기록을 표로 정리해 두고 필요한 것만 빠르게 찾아 꺼내는 저장소입니다.',when:'여러 학생의 점수를 한곳에 모아야 할 때 써요.',tools:['Supabase','Firebase','D1'],go:'baas'},
 'Authentication':{like:'교문에서 학생증 확인',is:'접속한 사람이 정말 그 사람인지 확인하는 과정입니다. 로그인이 대표적이에요.',when:'학생마다 자기 기록만 보게 해야 할 때 필요해요.',tools:['Supabase Auth','Firebase Auth'],go:'baas'},
 'RLS':{like:'내 사물함만 열리는 열쇠',is:'Database의 줄마다 누가 읽고 고칠 수 있는지 거는 규칙입니다.',when:'학생 기록을 브라우저에서 바로 읽게 할 때 꼭 켜요.',tools:['Supabase'],go:'baas'},
 'BaaS':{like:'빌려 쓰는 학교 행정실',is:'로그인, 기록 보관, 파일 보관 같은 서버 기능을 빌려 쓰는 서비스입니다.',when:'서버를 직접 짜지 않고 기록을 모을 때 골라요.',tools:['Supabase','Firebase','Appwrite'],go:'baas'},
 'Serverless':{like:'필요할 때만 켜는 교실 조명',is:'서버를 계속 켜 두지 않고, 요청이 올 때만 코드를 잠깐 실행하는 방식입니다.',when:'채점처럼 가끔 짧게 돌 일이 있을 때 골라요.',tools:['Cloudflare Workers','AWS Lambda'],go:'faas'},
 'Environment Variable':{like:'서랍에 따로 둔 비밀 메모',is:'코드에 직접 적지 않고 실행할 때 이름으로 불러오는 설정값입니다.',when:'API 키처럼 공개하면 안 되는 값을 둘 때 써요.',tools:[],go:'api'},
 'Pay-as-you-go':{like:'쓴 만큼 내는 수도 요금',is:'요청 수, 저장량, 실행 시간처럼 쓴 만큼 요금이 붙는 방식입니다.',when:'무료 범위를 넘으면 청구되는지 볼 때 확인해요.',tools:[],go:'api'},
 // 배포·인프라
 'Deploy':{like:'완성한 학습지 나눠 주기',is:'만든 파일을 서버에 올려 다른 사람이 주소로 쓰게 하는 일입니다.',when:'내 PC에서만 되던 게임을 학생에게 보낼 때예요.',tools:['Cloudflare Pages','Vercel','Netlify'],go:'deploy'},
 'Static Hosting':{like:'복사해 둔 학습지 배부대',is:'미리 만든 화면 파일을 요청이 오면 그대로 보내 주는 공개 방식입니다.',when:'HTML과 그림만으로 된 게임을 올릴 때 골라요.',tools:['Cloudflare Pages','GitHub Pages','Netlify'],go:'deploy'},
 'Preview Deployment':{like:'수업 전 시범 공개',is:'정식 공개 전에 바뀐 내용마다 임시 주소를 만들어 미리 보는 기능입니다.',when:'학생에게 내보내기 전에 바뀐 화면을 볼 때예요.',tools:['Vercel','Cloudflare Pages','Netlify'],go:'vercel'},
 'Cloudflare Workers':{like:'전국 곳곳의 작은 분교',is:'요청이 오면 가까운 곳에서 짧은 코드를 실행하고 화면 파일도 함께 보내는 서비스입니다.',when:'작은 서버 기능을 무료 범위에서 붙일 때 검토해요.',tools:['Hono','Wrangler'],go:'cloudflareworkers'},
 'Cold Start':{like:'아침 첫 수업의 난방 예열',is:'한동안 쉬던 서버가 다시 깨어나는 동안 첫 응답이 늦어지는 현상입니다.',when:'첫 접속만 몇 초 느릴 때 원인으로 의심해요.',tools:[],go:'render'},
 'PaaS':{like:'관리인이 있는 임대 교실',is:'코드만 올리면 실행 환경과 운영체제 관리는 서비스가 맡는 방식입니다.',when:'계속 켜 둘 서버의 관리를 맡기고 싶을 때예요.',tools:['Render','Railway','Fly.io'],go:'paas'},
 'IaaS':{like:'빈 교실을 통째로 빌리기',is:'가상 서버와 네트워크를 빌리고 설정과 보안은 직접 맡는 방식입니다.',when:'서버 설정과 점검을 맡을 사람이 있을 때만 골라요.',tools:['EC2','Lightsail','DigitalOcean'],go:'iaas'},
 'Virtual Machine':{like:'한 건물 안의 칸막이 교실',is:'실제 컴퓨터 한 대 안에서 따로 도는 가상 컴퓨터입니다.',when:'운영체제를 직접 설정할 서버가 필요할 때예요.',tools:['EC2','Lightsail'],go:'iaas'},
 'VPS':{like:'나눠 쓰는 건물의 내 방',is:'실제 서버 한 대를 나눠 만든, 나만 쓰는 가상 서버입니다.',when:'정해진 월 요금으로 서버를 빌리고 싶을 때예요.',tools:['Lightsail','DigitalOcean'],go:'iaas'},
 'Container':{like:'짐째 옮기는 이삿짐 상자',is:'앱과 실행에 필요한 것을 한 상자에 담아 어디서나 똑같이 돌게 하는 방식입니다.',when:'내 PC와 서버에서 결과가 다를 때 써요.',tools:['Docker','Cloud Run'],go:'cloudrun'},
 'Region':{like:'서버가 사는 동네',is:'클라우드 서버가 실제로 놓인 지역입니다. 멀수록 응답이 늦어집니다.',when:'학생 기록을 어느 나라에 둘지 정할 때 골라요.',tools:[],go:'iaas'},
 'SSH':{like:'서버실로 통하는 잠긴 통로',is:'멀리 있는 서버에 암호를 걸어 접속하고 명령을 내리는 방법입니다.',when:'빌린 가상 서버를 직접 설정할 때 써요.',tools:['macOS 터미널','PowerShell'],go:'iaas'},
 // 게임 개발
 'Game Engine':{like:'게임용 만능 공작 세트',is:'그리기, 물리, 입력, 소리를 한데 묶어 게임을 만들게 해 주는 도구입니다.',when:'여러 장면으로 된 게임을 편집기로 만들 때 골라요.',tools:['Godot','Unity','Unreal'],go:'unity'},
 'Component':{like:'물건에 붙이는 기능 스티커',is:'게임 물체에 움직임이나 충돌 같은 기능을 하나씩 붙이는 부품입니다.',when:'같은 기능을 여러 물체에 붙여 쓸 때예요.',tools:['Unity','Godot'],go:'unity'},
 'Scene':{like:'연극의 한 막',is:'시작 화면, 게임 판, 결과 화면처럼 물체를 묶은 한 장면입니다.',when:'화면을 바꿔도 앞 판의 값이 남을 때 나눠요.',tools:['Godot','Phaser','Unity'],go:'sceneflow'},
 'Build Target':{like:'택배를 보낼 받는 주소',is:'같은 게임을 웹, Windows, 모바일 중 어디용으로 만들지 정한 대상입니다.',when:'학생 기기에 맞는 파일을 내보낼 때 골라요.',tools:['Unity','Godot'],go:'unity'},
 'Core Loop':{like:'도입, 활동, 정리의 수업 흐름',is:'목표, 행동, 보상, 다시 하기가 이어지며 반복되는 게임의 중심 흐름입니다.',when:'한 판에서 무엇을 반복할지 정할 때 써요.',tools:[],go:'loop'},
 'Win Condition':{like:'퀴즈 대회 우승 규칙',is:'어떤 상태가 되면 한 판을 이긴 것으로 볼지 정한 기준입니다.',when:'만들기 전 성공 장면을 한 문장으로 적을 때예요.',tools:[],go:'scope'},
 'Difficulty Curve':{like:'계단식 받아쓰기 급수',is:'판이 진행될수록 적의 속도나 문제 수를 올리고 중간에 쉬는 구간을 넣는 난이도 계획입니다.',when:'처음부터 너무 어렵거나 금방 지루할 때 조정해요.',tools:[],go:'loop'},
 'Game Balance':{like:'모둠 인원을 공평하게 나누기',is:'능력, 비용, 보상을 맞춰 어느 선택도 너무 세지 않게 하는 작업입니다.',when:'한 가지 방법만 쓰면 늘 이길 때 손봐요.',tools:[],go:'loop'},
 'Tilemap':{like:'바둑판에 까는 타일 바닥',is:'작은 그림 조각을 격자에 깔아 2D 맵을 만드는 방식입니다.',when:'발판과 벽이 많은 맵을 빨리 그릴 때 써요.',tools:['Tiled','Phaser','Godot'],go:'platformer'},
 'Collider':{like:'눈에 안 보이는 범퍼',is:'물체끼리 닿았는지 판정하는 보이지 않는 테두리입니다.',when:'닿았는데 안 맞거나 멀리서 맞을 때 고쳐요.',tools:[],go:'collision'},
 'Rigid Body':{like:'중력이 붙은 공',is:'중력, 마찰, 튕김에 따라 스스로 움직이는 물리 물체입니다.',when:'떨어지고 부딪혀 구르는 장면이 필요할 때예요.',tools:['Matter.js','Rapier','Box2D'],go:'body'},
 'Delta Time':{like:'지난번 이후 흐른 초시계',is:'바로 앞 화면부터 지금까지 흐른 시간입니다. 기기마다 같은 속도로 움직이게 합니다.',when:'빠른 PC에서만 캐릭터가 빨라질 때 써요.',tools:[],go:'step'},
 'Camera Follow':{like:'주인공을 따라가는 촬영 기사',is:'주인공이 움직이면 화면이 부드럽게 따라가게 하는 카메라 설정입니다.',when:'맵이 화면보다 넓을 때 써요.',tools:['Phaser','Godot'],go:'follow'},
 'Coyote Time':{like:'발판 끝의 짧은 유예 시간',is:'발판에서 막 떨어진 직후 아주 잠깐 점프를 받아 주는 보정입니다.',when:'눌렀는데 안 뛴다는 말이 나오면 넣어요.',tools:[],go:'jump'},
 'Object Pool':{like:'돌려쓰는 체육 창고 공',is:'자주 쓰는 물체를 미리 만들어 두고 버리지 않고 다시 쓰는 방법입니다.',when:'총알이 많아지면 화면이 끊길 때 써요.',tools:[],go:'pool'},
 'SFX':{like:'정답을 알리는 종소리',is:'점프, 충돌, 정답처럼 일이 생길 때 짧게 나는 소리입니다.',when:'눌렀는지 알기 어려울 때 반응을 더해요.',tools:['Freesound','jsfxr'],go:'audio'},
 // 그래픽·렌더링
 'Sprite':{like:'자석 칠판에 붙이는 그림 카드',is:'게임 화면에 따로 놓고 움직이는 그림 한 장입니다.',when:'캐릭터나 아이템을 화면에 띄울 때 써요.',tools:['Phaser','Aseprite'],go:'sprites'},
 'Sprite Sheet':{like:'한 장에 모은 스티커 판',is:'여러 동작 그림을 한 장에 모아 둔 파일입니다. 순서대로 넘기면 움직여요.',when:'걷기, 뛰기 같은 동작을 넣을 때 써요.',tools:['Aseprite','TexturePacker'],go:'sprites'},
 'GLB':{like:'부품을 한 봉투에 담은 모형',is:'3D 모형, 표면 그림, 움직임을 파일 하나에 담는 형식입니다.',when:'웹 게임에 입체 모형을 넣을 때 골라요.',tools:['Blender','Three.js'],go:'glb'},
 'WebGL':{like:'브라우저 속 그림 전용 붓',is:'브라우저가 그래픽 칩을 써서 2D와 3D 그림을 빠르게 그리는 방법입니다.',when:'웹 게임에 그림이 많아 끊길 때 기본으로 써요.',tools:['Three.js','PixiJS','Phaser'],go:'webgl'},
 'WebGPU':{like:'새로 들여온 고급 그림 도구',is:'WebGL 다음 세대의 브라우저 그래픽 방식입니다. 그래픽 칩에 그림과 계산 작업을 함께 맡겨요.',when:'최신 기기에서 많은 물체를 그릴 때 검토해요.',tools:['Three.js','Babylon.js'],go:'webgpu'},
 'Shader':{like:'그림마다 바르는 필터',is:'그래픽 칩에서 화면 점 하나하나의 색과 위치를 계산하는 작은 프로그램입니다.',when:'빛, 물결, 흐림 같은 효과가 필요할 때예요.',tools:['Three.js','Godot'],go:'shader'},
 'Draw Call':{like:'그림마다 보내는 심부름',is:'그래픽 칩에 무언가를 그려 달라고 보내는 요청 한 번입니다. 많을수록 느려집니다.',when:'물체가 늘어 화면이 끊길 때 줄여요.',tools:[],go:'drawcall'},
 // 학교와 권리
 'Personal Information':{like:'생활기록부 속 학생 정보',is:'이름, 얼굴, 번호처럼 살아 있는 사람을 알아볼 수 있는 정보입니다.',when:'학생 이름이나 사진을 게임에 넣을지 정할 때 따져요.',tools:[],go:'safecheck'},
 'API Key Leak':{like:'교무실 열쇠를 복도에 둔 일',is:'비밀 키가 공개 코드나 저장소에 드러나는 사고입니다. 남이 내 요금으로 씁니다.',when:'공개 전에 코드에서 비밀 키를 찾아 지울 때예요.',tools:['GitHub Secret Scanning'],go:'safecheck'},
 'AI-Generated Content Copyright':{like:'받은 그림의 출처 확인',is:'AI가 만든 그림과 소리를 써도 되는지, 남의 권리를 침해하지 않는지의 문제입니다.',when:'AI 그림을 수업 게임에 넣기 전에 조건을 볼 때예요.',tools:['Tripo','Meshy'],go:'imageai'}
}
