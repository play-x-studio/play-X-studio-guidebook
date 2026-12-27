// 9개 분야 러닝패스 퀘스트 맵의 비주얼·문구 정본입니다. 빌드가 scripts/quest-scenes.js 지연 청크로 내보냅니다.
// theme: 지도 제목과 완주 배지 · steps: paths.mjs의 단계 n과 1:1로 맞춥니다(순서도 같게 둡니다).
// steps 원소: n 영구 번호 · id 단계 이름표 · short 지도 라벨 · quest 할 일 · ask 완료 확인 질문 · badge 배지 · cheer 완료 응원 · icon lucide 아이콘 이름
// coordsDesktop·coordsMobile: steps 순서와 같은 [x, y] 좌표(0~100)입니다. 아래에서 위로 S자로 오르고, 선택 단계(opt)는 본선 옆 샛길에 둡니다.
// 문체: 할 일과 응원은 해요체, 제한과 수치는 합니다체로 씁니다. 이모지·화살표·관료체는 쓰지 않습니다.
const art=id=>'images/quest-'+id+'.webp'

export const questScenes={
 basics:{
  theme:{name:'첫 게임 원정',subtitle:'작은 수업 게임 한 판을 기획부터 공개까지 여섯 관문으로 완성해요.',nodeLabel:'관문',finishBadgeId:'clear-basics',finishBadge:'첫 게임 완주',finishTitle:'수업 게임 한 판을 공개까지 완성했어요',art:art('basics'),layoutPattern:'split-quest'},
  steps:[
   {n:0,id:'plan-three-lines',short:'3줄 기획',quest:'한 판의 시작, 성공, 실패를 한 문장씩 적어 기획 메모를 만들어요.',ask:'시작, 성공, 실패 문장을 예와 아니요로 판정할 수 있나요?',badgeId:'basics-plan-three-lines',badge:'3줄 기획자',cheer:'만들 것이 분명해졌어요. 이제 AI가 엉뚱한 기능을 덧붙이기 어려워요.',icon:'target'},
   {n:1,id:'setup-env',short:'작업 환경',quest:'빈 폴더와 실행 명령 하나, 15줄 안팎 지침 파일을 준비해요.',ask:'고친 게임을 명령 하나로 다시 띄울 수 있나요?',badgeId:'basics-setup-env',badge:'작업대 준비 완료',cheer:'AI가 고친 결과를 바로 실행해 볼 수 있는 작업대가 생겼어요.',icon:'wrench'},
   {n:2,id:'first-request',short:'한 동작 요청',quest:'대상, 조건, 결과, 그대로 둘 것, 확인 방법을 담아 동작 하나만 요청해요.',ask:'요청 하나에 바뀌는 동작이 하나뿐인가요?',badgeId:'basics-first-request',badge:'요청문 장인',cheer:'한 번에 한 동작씩 요청하는 습관이 가장 빠른 길이에요.',icon:'send'},
   {n:3,id:'play-check',short:'직접 확인',quest:'첫 실행, 일부러 실패, 다시 시작, 좁은 화면을 직접 눌러 확인표를 채워요.',ask:'확인표 5항목을 모두 직접 눌러 보았나요?',badgeId:'basics-play-check',badge:'꼼꼼한 검수자',cheer:'완료 답변 대신 눈으로 확인한 결과가 남았어요.',icon:'play'},
   {n:4,id:'save-point',short:'저장 시점',quest:'잘 되는 시점을 커밋으로 남기고 한 번 되돌려 봐요.',ask:'돌아갈 커밋이 있고 되돌리기를 한 번 해 보았나요?',badgeId:'basics-save-point',badge:'되돌리기 달인',cheer:'이제 실험이 실패해도 언제든 돌아올 곳이 있어요.',icon:'rotate-ccw'},
   {n:5,id:'safe-publish',short:'공개 점검',quest:'공개 파일에서 API 키와 학생 정보를 찾고, 다음 작업 1개를 적어요.',ask:'공개 파일에 비밀값과 학생 정보가 0건인가요?',badgeId:'basics-safe-publish',badge:'안전 공개 담당',cheer:'학생에게 안심하고 링크를 건넬 수 있어요.',icon:'shield-check'}
  ],
  coordsDesktop:[[24,74],[68,63],[38,51],[70,39],[30,29],[60,20]],
  coordsMobile:[[24,74],[64,62],[38,50],[68,38],[30,28],[60,20]]
 },
 design:{
  theme:{name:'규칙 설계 작업실',subtitle:'한 판에서 반복할 행동과 승패, 화면 시점을 문장으로 정해요.',nodeLabel:'설계도',finishBadgeId:'clear-design',finishBadge:'게임 설계 완주',finishTitle:'한 판의 규칙과 시점을 문장으로 정했어요',art:art('design'),layoutPattern:'filmstrip-parallax'},
  steps:[
   {n:0,id:'pick-loop',short:'반복 행동',quest:'학생이 한 판에서 반복할 행동을 동사 하나로 적어요.',ask:'반복할 행동을 동사 하나로 말할 수 있나요?',badgeId:'design-pick-loop',badge:'루프 설계자',cheer:'게임의 심장이 되는 반복 행동을 찾았어요.',icon:'repeat'},
   {n:1,id:'pick-genre',short:'장르 고르기',quest:'반복 행동에 맞는 장르 하나를 골라 기획 메모에 적어요.',ask:'고른 장르가 반복 행동과 맞아떨어지나요?',badgeId:'design-pick-genre',badge:'장르 탐험가',cheer:'행동에 어울리는 장르를 골라 규칙이 또렷해졌어요.',icon:'gamepad-2'},
   {n:2,id:'win-lose',short:'승패 조건',quest:'이기는 조건과 지는 조건을 한 문장씩 적어요.',ask:'승패 조건을 예와 아니요로 판정할 수 있나요?',badgeId:'design-win-lose',badge:'규칙 심판',cheer:'누가 해도 같은 판정이 나오는 규칙이 생겼어요.',icon:'flag'},
   {n:3,id:'pick-view',short:'시점 정하기',quest:'위에서 볼지 옆에서 볼지, 카메라가 따라갈지를 정해요.',ask:'시점과 카메라 추적 여부를 메모에 적었나요?',badgeId:'design-pick-view',badge:'카메라 감독',cheer:'학생이 게임을 바라볼 창을 정했어요.',icon:'camera'},
   {n:4,id:'depth-order',short:'앞뒤 가림',quest:'캐릭터가 나무 뒤로 들어가면 가려지는 장면을 만들어요.',ask:'나무 뒤로 들어간 캐릭터가 가려지나요?',badgeId:'design-depth-order',badge:'깊이 연출가',cheer:'평면 그림에 앞뒤가 생겼어요.',icon:'layers'},
   {n:5,id:'parallax-bg',short:'원근 배경',quest:'먼 배경은 느리게, 가까운 배경은 빠르게 흐르게 해요.',ask:'먼 배경이 가까운 배경보다 느리게 움직이나요?',badgeId:'design-parallax-bg',badge:'풍경 화가',cheer:'배경 몇 겹만으로 거리감이 살아났어요.',icon:'layers'}
  ],
  coordsDesktop:[[24,74],[72,62],[36,45],[78,35],[18,25],[52,19]],
  coordsMobile:[[24,74],[70,61],[34,45],[78,35],[18,25],[52,19]]
 },
 mechanics:{
  theme:{name:'기능 조립 공방',subtitle:'조작, 충돌, 화면 전환, 점수를 하나씩 붙여 한 판을 돌려요.',nodeLabel:'부품',finishBadgeId:'clear-mechanics',finishBadge:'기능 구현 완주',finishTitle:'조작부터 점수까지 한 판이 돌아가요',art:art('mechanics'),layoutPattern:'filmstrip-compare'},
  steps:[
   {n:0,id:'input',short:'입력',quest:'터치와 마우스에서 같은 버튼이 같은 동작을 하게 해요.',ask:'터치와 마우스로 눌렀을 때 결과가 같나요?',badgeId:'mechanics-input',badge:'입력 조율사',cheer:'어떤 기기로 눌러도 똑같이 반응해요.',icon:'pointer'},
   {n:1,id:'collision',short:'충돌 판정',quest:'물체마다 닿으면 멈출지 통과할지 정하고 그대로 동작하게 해요.',ask:'정한 대로 멈추고 통과하나요?',badgeId:'mechanics-collision',badge:'충돌 판정관',cheer:'부딪힘과 통과가 규칙대로 갈렸어요.',icon:'boxes'},
   {n:2,id:'state-flow',short:'화면 잇기',quest:'시작, 게임, 결과 화면을 잇고 다시 하기를 누르면 점수가 0이 되게 해요.',ask:'다시 하기를 누르면 점수가 0으로 돌아가나요?',badgeId:'mechanics-state-flow',badge:'흐름 설계자',cheer:'한 판이 처음부터 끝까지 이어졌어요.',icon:'workflow'},
   {n:3,id:'feedback-score',short:'반응과 점수',quest:'맞히거나 놓치면 소리나 효과가 바로 나오고 점수가 남게 해요.',ask:'맞히면 바로 반응이 오고 점수가 오르나요?',badgeId:'mechanics-feedback-score',badge:'점수판 장인',cheer:'학생이 결과를 바로 알아챌 수 있어요.',icon:'trophy'},
   {n:4,id:'jump-assist',short:'점프 보정',quest:'발판 끝에서 조금 늦게 눌러도 점프가 되게 보정해요.',ask:'발판 끝에서 늦게 눌러도 뛰나요?',badgeId:'mechanics-jump-assist',badge:'손맛 조율사',cheer:'눌렀는데 안 뛴다는 말이 줄어들어요.',icon:'sparkles'},
   {n:5,id:'enemy-wave',short:'적과 난이도',quest:'적이 벽을 돌아 쫓아오고 판마다 등장 간격이 달라지게 해요.',ask:'적이 벽을 돌아오고 간격이 판마다 달라지나요?',badgeId:'mechanics-enemy-wave',badge:'난이도 설계자',cheer:'판마다 새로운 긴장감이 생겼어요.',icon:'route'}
  ],
  coordsDesktop:[[24,74],[72,62],[36,45],[78,35],[18,25],[52,19]],
  coordsMobile:[[24,74],[70,61],[34,45],[78,35],[18,25],[52,19]]
 },
 art:{
  theme:{name:'그림과 소리 아틀리에',subtitle:'그림, 효과음, 글꼴을 이용 조건까지 챙겨 게임에 넣어요.',nodeLabel:'작품',finishBadgeId:'clear-art',finishBadge:'그림·소리 완주',finishTitle:'그림과 소리를 출처까지 챙겨 넣었어요',art:art('art'),layoutPattern:'masonry-lightbox'},
  steps:[
   {n:0,id:'image-format',short:'그림 형식',quest:'버튼, 배경, 캐릭터 그림의 저장 형식을 각각 정해요.',ask:'그림마다 저장 형식을 정해 적었나요?',badgeId:'art-image-format',badge:'형식 감별사',cheer:'확대해도 깨지지 않을 형식을 골랐어요.',icon:'image'},
   {n:1,id:'free-assets',short:'무료 자료',quest:'쓴 그림, 효과음, 글꼴의 출처와 이용 조건을 한 목록에 적어요.',ask:'가져온 자료마다 출처와 이용 조건이 적혀 있나요?',badgeId:'art-free-assets',badge:'출처 기록관',cheer:'공개해도 안심할 수 있는 자료 목록이 생겼어요.',icon:'download'},
   {n:2,id:'motion-sound',short:'움직임과 소리',quest:'캐릭터 동작 하나와 효과음 하나를 게임 안에서 재생해요.',ask:'동작과 효과음이 게임 안에서 재생되나요?',badgeId:'art-motion-sound',badge:'애니메이터',cheer:'게임에 생기와 소리가 더해졌어요.',icon:'clapperboard'},
   {n:3,id:'ai-assets',short:'AI 그림 점검',quest:'AI로 만든 그림마다 서비스 이용 조건과 상업 이용 여부를 적어요.',ask:'AI 그림마다 이용 조건을 확인해 적었나요?',badgeId:'art-ai-assets',badge:'AI 자료 검수자',cheer:'AI 그림을 써도 되는지 근거가 남았어요.',icon:'sparkles'},
   {n:4,id:'model-import',short:'3D 모형',quest:'내보낸 GLB 모형을 게임에 넣고 무늬와 부품을 확인해요.',ask:'GLB 모형의 무늬와 부품이 빠짐없이 보이나요?',badgeId:'art-model-import',badge:'모형 장인',cheer:'입체 모형이 게임 안에 자리를 잡았어요.',icon:'box'}
  ],
  coordsDesktop:[[26,74],[66,59],[30,44],[78,35],[52,19]],
  coordsMobile:[[26,74],[64,59],[28,44],[78,35],[52,19]]
 },
 engine:{
  theme:{name:'도구 고르기 격납고',subtitle:'학교 PC 환경에 맞는 엔진이나 라이브러리를 골라 첫 장면을 띄워요.',nodeLabel:'정비',finishBadgeId:'clear-engine',finishBadge:'엔진 고르기 완주',finishTitle:'맞는 도구로 첫 장면을 실행했어요',art:art('engine'),layoutPattern:'coverflow'},
  steps:[
   {n:0,id:'pick-engine',short:'도구 갈래',quest:'설치형 엔진, 블록 도구, 웹 라이브러리 중 하나를 골라 적어요.',ask:'학교 PC에서 쓸 수 있는 도구를 골랐나요?',badgeId:'engine-pick-engine',badge:'도구 선택자',cheer:'수업 환경에 맞는 도구를 정했어요.',icon:'box'},
   {n:1,id:'hello-scene',short:'첫 장면',quest:'고른 도구에서 도형 하나가 움직이는 장면을 띄워요.',ask:'도형 하나가 움직이는 장면이 실행되나요?',badgeId:'engine-hello-scene',badge:'첫 장면 연출가',cheer:'첫 장면이 움직이면 절반은 온 거예요.',icon:'play'},
   {n:2,id:'add-physics',short:'물리 붙이기',quest:'물체가 떨어져 바닥에 닿으면 멈추게 해요.',ask:'떨어진 물체가 바닥에서 멈추나요?',badgeId:'engine-add-physics',badge:'물리 실험가',cheer:'중력과 바닥이 생겼어요.',icon:'atom'},
   {n:3,id:'web3d-scene',short:'웹 3D',quest:'브라우저에서 입체 모형 하나를 끌어 돌려 보게 해요.',ask:'입체 모형을 끌어서 돌릴 수 있나요?',badgeId:'engine-web3d-scene',badge:'3D 탐험가',cheer:'브라우저 안에 입체 공간이 열렸어요.',icon:'orbit'},
   {n:4,id:'story-game',short:'이야기 게임',quest:'선택에 따라 결말이 둘 이상으로 갈리는 이야기 게임을 만들어요.',ask:'선택에 따라 결말이 갈리나요?',badgeId:'engine-story-game',badge:'이야기꾼',cheer:'학생의 선택이 이야기를 바꾸게 됐어요.',icon:'book-open'}
  ],
  coordsDesktop:[[26,74],[66,59],[30,44],[78,35],[52,19]],
  coordsMobile:[[26,74],[64,59],[28,44],[78,35],[52,19]]
 },
 frontend:{
  theme:{name:'화면 설계 도크',subtitle:'어느 기기에서나 잘 보이고 누르기 쉬운 화면을 만들어요.',nodeLabel:'화면',finishBadgeId:'clear-frontend',finishBadge:'프런트엔드 완주',finishTitle:'어느 기기에서나 잘 보이는 화면을 만들었어요',art:art('frontend'),layoutPattern:'dock-atlas'},
  steps:[
   {n:0,id:'ui-basics',short:'기본 배치',quest:'폭 360px 화면에서 버튼이 잘리지 않고 누르는 칸이 44px 이상이 되게 해요.',ask:'360px 화면에서 버튼이 잘리지 않나요?',badgeId:'frontend-ui-basics',badge:'배치 설계자',cheer:'작은 휴대폰에서도 버튼이 또렷하게 보여요.',icon:'smartphone'},
   {n:1,id:'reduced-motion',short:'움직임 줄이기',quest:'기기의 동작 줄이기 설정을 켜면 큰 움직임이 멈추게 해요.',ask:'동작 줄이기를 켜면 큰 움직임이 멈추나요?',badgeId:'frontend-reduced-motion',badge:'배려 설계자',cheer:'멀미를 느끼는 학생도 편하게 볼 수 있어요.',icon:'eye'},
   {n:2,id:'pick-library',short:'UI 라이브러리',quest:'바뀌는 값이 화면에 바로 보이는 점수판 부품 하나를 만들어요.',ask:'값이 바뀌면 점수판이 바로 바뀌나요?',badgeId:'frontend-pick-library',badge:'부품 조립가',cheer:'값과 화면이 저절로 맞춰지기 시작했어요.',icon:'refresh-cw'},
   {n:3,id:'auto-test',short:'자동 시험',quest:'점수 계산 시험 하나를 명령 한 번으로 통과시켜요.',ask:'점수 계산 시험이 명령 한 번으로 통과하나요?',badgeId:'frontend-auto-test',badge:'자동 검사관',cheer:'고칠 때마다 손으로 누르던 일을 시험이 대신해요.',icon:'file-check'},
   {n:4,id:'typed-build',short:'타입과 빌드',quest:'TypeScript 검사와 빌드를 오류 없이 끝내요.',ask:'타입 검사와 빌드가 오류 없이 끝나나요?',badgeId:'frontend-typed-build',badge:'빌드 마스터',cheer:'실행 전에 실수를 잡는 그물이 생겼어요.',icon:'package'}
  ],
  coordsDesktop:[[26,74],[66,59],[30,44],[78,35],[52,19]],
  coordsMobile:[[26,74],[64,59],[28,44],[78,35],[52,19]]
 },
 platform:{
  theme:{name:'전달 형식 정거장',subtitle:'학생 기기에 맞춰 웹 주소, 설치 파일, 모바일 앱 중 하나로 전달해요.',nodeLabel:'정거장',finishBadgeId:'clear-platform',finishBadge:'플랫폼 완주',finishTitle:'학생 기기에 맞는 형식으로 전달했어요',art:art('platform'),layoutPattern:'expandable-bento'},
  steps:[
   {n:0,id:'pick-delivery',short:'전달 형식',quest:'웹 주소, PC 설치 파일, 모바일 앱 중 하나를 골라 적어요.',ask:'학생 기기에 맞는 형식 하나를 골랐나요?',badgeId:'platform-pick-delivery',badge:'배송 설계자',cheer:'학생에게 닿을 길을 정했어요.',icon:'monitor-smartphone'},
   {n:1,id:'pwa-install',short:'홈 화면 설치',quest:'태블릿 홈 화면에 설치하고 인터넷을 끊어도 첫 화면이 열리게 해요.',ask:'인터넷을 끊어도 첫 화면이 열리나요?',badgeId:'platform-pwa-install',badge:'홈 화면 개척자',cheer:'앱 스토어 없이도 아이콘 하나로 들어와요.',icon:'smartphone'},
   {n:2,id:'desktop-build',short:'PC 설치 파일',quest:'교실 PC에서 설치 파일을 실행해 앱이 열리는지 확인해요.',ask:'교실 PC에서 설치한 앱이 열리나요?',badgeId:'platform-desktop-build',badge:'설치 파일 장인',cheer:'교실 PC에 바로 깔 수 있는 앱이 생겼어요.',icon:'monitor'},
   {n:3,id:'ai-builder',short:'AI 앱 빌더',quest:'글로 설명해 만든 시험 앱을 공개 주소로 열어 봐요.',ask:'AI 앱 빌더로 만든 앱이 공개 주소로 열리나요?',badgeId:'platform-ai-builder',badge:'말로 만드는 제작자',cheer:'설명 몇 줄로 앱 하나를 띄워 봤어요.',icon:'wand-sparkles'},
   {n:4,id:'mobile-app',short:'모바일 앱',quest:'Android 기기에 설치 파일을 깔아 앱이 열리는지 확인해요.',ask:'Android 기기에서 앱이 열리나요?',badgeId:'platform-mobile-app',badge:'모바일 개척자',cheer:'휴대전화 속 앱으로 수업 자료가 들어갔어요.',icon:'tablet-smartphone'}
  ],
  coordsDesktop:[[26,74],[66,59],[30,44],[78,35],[52,19]],
  coordsMobile:[[26,74],[64,59],[28,44],[78,35],[52,19]]
 },
 backend:{
  theme:{name:'기록 보관 기지',subtitle:'점수와 기록을 안전하게 저장하고 여러 기기에서 나눠 봐요.',nodeLabel:'보관소',finishBadgeId:'clear-backend',finishBadge:'백엔드 완주',finishTitle:'기록을 안전하게 저장하고 나눠 봤어요',art:art('backend'),layoutPattern:'hscroll-bento'},
  steps:[
   {n:0,id:'pick-storage',short:'저장 위치',quest:'기록을 이 기기, 서버, 실시간 공유 중 어디에 둘지 정해요.',ask:'기록을 둘 곳을 정해 적었나요?',badgeId:'backend-pick-storage',badge:'보관 설계자',cheer:'기록이 어디에 머물지 정했어요.',icon:'database'},
   {n:1,id:'local-save',short:'이 기기 저장',quest:'새로 고침해도 최고 점수가 남게 해요.',ask:'새로 고침한 뒤에도 최고 점수가 남아 있나요?',badgeId:'backend-local-save',badge:'기록 지킴이',cheer:'계정 없이도 기록이 이어져요.',icon:'hard-drive'},
   {n:2,id:'login-data',short:'로그인과 기록',quest:'두 계정으로 로그인해 서로의 기록이 보이지 않는지 확인해요.',ask:'다른 계정의 기록이 보이지 않나요?',badgeId:'backend-login-data',badge:'개인정보 수호자',cheer:'학생마다 자기 기록만 보게 됐어요.',icon:'lock'},
   {n:3,id:'server-check',short:'서버 검사',quest:'같은 판의 점수를 두 번 보내도 서버가 한 번만 반영하게 해요.',ask:'같은 점수를 두 번 보내도 기록이 1건인가요?',badgeId:'backend-server-check',badge:'공정한 채점관',cheer:'연타와 재전송에도 점수가 흔들리지 않아요.',icon:'server'},
   {n:4,id:'realtime-room',short:'실시간 방',quest:'두 기기가 같은 방에서 같은 차례와 점수를 보게 해요.',ask:'두 기기에 같은 차례와 점수가 보이나요?',badgeId:'backend-realtime-room',badge:'실시간 방장',cheer:'여러 학생이 한 방에서 함께 놀 수 있어요.',icon:'users'}
  ],
  coordsDesktop:[[26,74],[66,59],[30,44],[78,35],[52,19]],
  coordsMobile:[[26,74],[64,59],[28,44],[78,35],[52,19]]
 },
 deploy:{
  theme:{name:'공개 발사대',subtitle:'링크 하나로 공개하고 비밀값과 요금을 관리해요.',nodeLabel:'발사',finishBadgeId:'clear-deploy',finishBadge:'배포 완주',finishTitle:'링크 하나로 공개하고 비용까지 챙겼어요',art:art('deploy'),layoutPattern:'sticky-stack'},
  steps:[
   {n:0,id:'first-deploy',short:'첫 공개',quest:'완성 파일을 올리고 새 창에서 공개 주소를 열어 봐요.',ask:'새 창에서 공개 주소가 열리나요?',badgeId:'deploy-first-deploy',badge:'첫 발사 성공',cheer:'학생에게 보낼 링크가 생겼어요.',icon:'cloud-upload'},
   {n:1,id:'preview-check',short:'미리보기',quest:'임시 주소에서 바뀐 화면을 확인한 뒤 정식 주소에 반영해요.',ask:'임시 주소에서 확인한 뒤 반영했나요?',badgeId:'deploy-preview-check',badge:'검수 담당',cheer:'학생이 보기 전에 먼저 살펴보는 길이 생겼어요.',icon:'eye'},
   {n:2,id:'secret-env',short:'비밀값 분리',quest:'API 키를 공개 코드에서 빼고 환경 변수로만 넣어요.',ask:'공개 코드에 API 키가 0건인가요?',badgeId:'deploy-secret-env',badge:'비밀 금고지기',cheer:'키가 새어 나갈 길을 막았어요.',icon:'lock'},
   {n:3,id:'first-function',short:'함수 하나',quest:'요청을 보내면 답하는 함수를 공개 주소에 올려요.',ask:'공개 주소에서 함수가 답을 돌려주나요?',badgeId:'deploy-first-function',badge:'함수 발사 성공',cheer:'필요할 때만 깨어나는 서버 코드가 생겼어요.',icon:'zap'},
   {n:4,id:'managed-server',short:'서버 맡기기',quest:'계속 켜 둘 서버 앱을 관리형 서비스에서 실행해요.',ask:'관리형 서비스에서 서버 앱이 실행되나요?',badgeId:'deploy-managed-server',badge:'운영 위임자',cheer:'운영체제 관리는 서비스에 맡겼어요.',icon:'server-cog'},
   {n:5,id:'cost-check',short:'요금 확인',quest:'쓰는 서비스마다 무료 한도와 넘었을 때의 요금을 표로 적어요.',ask:'서비스마다 무료 한도와 초과 요금을 적었나요?',badgeId:'deploy-cost-check',badge:'예산 관리자',cheer:'갑작스러운 청구서를 걱정하지 않아도 돼요.',icon:'gauge'}
  ],
  coordsDesktop:[[24,74],[66,60],[34,46],[80,35],[20,27],[58,19]],
  coordsMobile:[[24,74],[64,60],[34,46],[80,35],[20,27],[58,19]]
 }
}
