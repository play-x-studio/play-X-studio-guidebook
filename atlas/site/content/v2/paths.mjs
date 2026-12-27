// 9개 분야의 계정 연동 러닝패스 정본입니다.
// h: 저장 형식 태그(바꾸면 기존 진행 기록과 분리됩니다) · lockOrder: 앞 단계를 마쳐야 다음 단계가 열리는지
// n: 분야 안의 영구 번호입니다. 진행 기록이 n으로 저장되므로 지우거나 다시 매기지 않고, 새 단계는 끝 번호 다음에 붙입니다.
// id: 단계 이름표(/^[a-z][a-z0-9-]*$/) · go: 이어서 읽을 글 id · opt: 선택 단계(분야 완료 판정에서 빠집니다)
// 길이: goal 32 · title 14 · done 48 (한글 1, 그 밖의 글자·공백·기호 0.55, 합계 올림)
// done은 예와 아니요로 판정할 수 있는 결과물 문장으로 씁니다.
export const PATH_BUDGET={goal:32,title:14,done:48}

export const learningPaths={
 basics:{h:'lp1',lockOrder:true,goal:'작은 수업 게임 한 판을 공개까지 완성합니다',steps:[
  {n:0,id:'plan-three-lines',title:'만들 것 3줄로 정하기',done:'한 판의 시작, 성공, 실패를 한 문장씩 적은 기획 메모가 있습니다.',go:['scope','prd','vibe']},
  {n:1,id:'setup-env',title:'작업 환경 준비',done:'고친 게임을 명령 하나로 실행할 수 있고, 지침 파일을 저장했습니다.',go:['aitool','harness','context']},
  {n:2,id:'first-request',title:'한 동작 요청하기',done:'대상, 조건, 결과, 확인 방법을 담은 요청으로 동작 하나를 더했습니다.',go:['request','prototype','slice','showing']},
  {n:3,id:'play-check',title:'직접 눌러 확인하기',done:'첫 실행, 일부러 실패, 다시 시작을 눌러 확인표 5항목을 채웠습니다.',go:['playcheck','diffcheck']},
  {n:4,id:'save-point',title:'저장 시점 남기기',done:'돌아갈 커밋이 하나 이상 있고, 되돌리기를 한 번 실행했습니다.',go:['git','debug','stuck']},
  {n:5,id:'safe-publish',title:'공개 전 점검',done:'공개 파일에 API 키와 학생 정보가 없고, 다음 작업 1개를 적었습니다.',go:['safecheck','handoff']}
 ]},
 design:{h:'lp1',lockOrder:false,goal:'한 판의 규칙과 시점을 문장으로 정합니다',steps:[
  {n:0,id:'pick-loop',title:'반복 행동 정하기',done:'학생이 한 판에서 반복할 행동을 동사 하나로 적었습니다.',go:['loop','introgenre']},
  {n:1,id:'pick-genre',title:'장르 고르기',done:'반복 행동에 맞는 장르 하나를 골라 기획 메모에 적었습니다.',go:['introgenre','platformer','puzzle','defense','rhythm']},
  {n:2,id:'win-lose',title:'승패 조건 적기',done:'이기는 조건과 지는 조건을 예와 아니요로 판정할 수 있게 적었습니다.',go:['scope','loop']},
  {n:3,id:'pick-view',title:'시점 정하기',done:'위에서 볼지 옆에서 볼지, 카메라가 따라갈지를 정해 적었습니다.',go:['topdown','projection','follow']},
  {n:4,id:'depth-order',title:'앞뒤 가림 표현',done:'캐릭터가 나무 뒤로 들어가면 가려지는 장면이 실행됩니다.',go:['depth','iso','billboard'],opt:true},
  {n:5,id:'parallax-bg',title:'원근 배경 넣기',done:'먼 배경이 가까운 배경보다 느리게 움직이는 화면이 실행됩니다.',go:['parallax'],opt:true}
 ]},
 mechanics:{h:'lp1',lockOrder:false,goal:'조작부터 점수까지 한 판이 돌아가게 합니다',steps:[
  {n:0,id:'input',title:'터치와 마우스 입력',done:'터치와 마우스에서 같은 버튼이 같은 동작을 합니다.',go:['pointer']},
  {n:1,id:'collision',title:'충돌 판정 넣기',done:'물체마다 닿으면 멈출지 통과할지가 정해져 있고 그대로 동작합니다.',go:['collision','body','step']},
  {n:2,id:'state-flow',title:'시작부터 결과까지',done:'시작, 게임, 결과 화면이 이어지고 다시 하기를 누르면 점수가 0입니다.',go:['state','sceneflow']},
  {n:3,id:'feedback-score',title:'반응과 점수',done:'맞히거나 놓치면 소리나 효과가 바로 나오고 점수가 남습니다.',go:['feedback','scoring']},
  {n:4,id:'jump-assist',title:'점프 보정',done:'발판 끝에서 조금 늦게 눌러도 점프가 됩니다.',go:['jump'],opt:true},
  {n:5,id:'enemy-wave',title:'적과 난이도',done:'적이 벽을 돌아 쫓아오고, 판마다 나타나는 간격이 달라집니다.',go:['astar','wave','seed'],opt:true}
 ]},
 art:{h:'lp1',lockOrder:false,goal:'그림과 소리를 이용 조건까지 챙겨 넣어요',steps:[
  {n:0,id:'image-format',title:'그림 파일 고르기',done:'버튼, 배경, 캐릭터 그림의 저장 형식을 각각 정해 적었습니다.',go:['raster','svg','pixel']},
  {n:1,id:'free-assets',title:'무료 자료 가져오기',done:'쓴 그림, 효과음, 글꼴의 출처와 이용 조건을 한 목록에 적었습니다.',go:['kenney','freesound','hangulfont']},
  {n:2,id:'motion-sound',title:'움직임과 소리',done:'캐릭터 동작 하나와 효과음 하나가 게임 안에서 재생됩니다.',go:['sprites','audio','easing']},
  {n:3,id:'ai-assets',title:'AI 그림 점검',done:'AI로 만든 그림마다 서비스 이용 조건과 상업 이용 여부를 적었습니다.',go:['imageai','tripo','meshy'],opt:true},
  {n:4,id:'model-import',title:'3D 모형 넣기',done:'내보낸 GLB 모형이 게임에서 무늬와 부품이 빠짐없이 보입니다.',go:['glb','blender','uv','mesh'],opt:true}
 ]},
 engine:{h:'lp1',lockOrder:false,goal:'맞는 도구를 골라 첫 장면을 실행합니다',steps:[
  {n:0,id:'pick-engine',title:'도구 갈래 고르기',done:'설치형 엔진, 블록 도구, 웹 라이브러리 중 하나를 골라 적었습니다.',go:['unity','godot','entry','phaser']},
  {n:1,id:'hello-scene',title:'첫 장면 띄우기',done:'고른 도구에서 도형 하나가 움직이는 장면이 실행됩니다.',go:['phaser','godot','scratch']},
  {n:2,id:'add-physics',title:'물리 붙이기',done:'물체가 떨어져 바닥에 닿으면 멈추는 장면이 실행됩니다.',go:['arcade','matter','rapier']},
  {n:3,id:'web3d-scene',title:'웹 3D 장면',done:'브라우저에서 입체 모형 하나를 끌어 돌려 볼 수 있습니다.',go:['three','babylon','reactthreefiber'],opt:true},
  {n:4,id:'story-game',title:'이야기 게임',done:'선택에 따라 결말이 둘 이상으로 갈리는 이야기 게임이 열립니다.',go:['twine','renpy'],opt:true}
 ]},
 frontend:{h:'lp1',lockOrder:false,goal:'어느 기기에서나 잘 보이는 화면을 만들어요',steps:[
  {n:0,id:'ui-basics',title:'화면 기본 배치',done:'폭 360px 화면에서 버튼이 잘리지 않고, 누르는 칸이 44px 이상입니다.',go:['webui','responsive']},
  {n:1,id:'reduced-motion',title:'움직임 줄이기',done:'기기의 동작 줄이기 설정을 켜면 큰 움직임이 멈춥니다.',go:['motionpref']},
  {n:2,id:'pick-library',title:'UI 라이브러리 고르기',done:'바뀌는 값이 화면에 바로 보이는 점수판 부품 하나를 만들었습니다.',go:['react','vue','svelte']},
  {n:3,id:'auto-test',title:'자동 시험 붙이기',done:'점수 계산 시험 하나가 명령 한 번으로 통과합니다.',go:['vitest','playwright'],opt:true},
  {n:4,id:'typed-build',title:'타입 검사와 빌드',done:'TypeScript 검사와 빌드가 오류 없이 끝납니다.',go:['typescript','vite'],opt:true}
 ]},
 platform:{h:'lp1',lockOrder:false,goal:'학생 기기에 맞는 형식으로 전달합니다',steps:[
  {n:0,id:'pick-delivery',title:'전달 형식 정하기',done:'웹 주소, PC 설치 파일, 모바일 앱 중 하나를 골라 적었습니다.',go:['pwa','tauri','capacitor']},
  {n:1,id:'pwa-install',title:'홈 화면 설치',done:'태블릿 홈 화면에 설치하고 인터넷을 끊어도 첫 화면이 열립니다.',go:['pwa']},
  {n:2,id:'desktop-build',title:'PC 설치 파일',done:'교실 PC에서 설치 파일을 실행하면 앱이 열립니다.',go:['tauri','electron']},
  {n:3,id:'ai-builder',title:'AI 앱 빌더 시험',done:'글로 설명해 만든 시험 앱이 공개 주소로 열립니다.',go:['appbuilder'],opt:true},
  {n:4,id:'mobile-app',title:'모바일 앱 설치',done:'Android 기기에 설치 파일을 깔면 앱이 열립니다.',go:['capacitor','flutter','expo'],opt:true}
 ]},
 backend:{h:'lp1',lockOrder:false,goal:'기록을 안전하게 저장하고 나눠 봅니다',steps:[
  {n:0,id:'pick-storage',title:'저장 위치 정하기',done:'기록을 이 기기, 서버, 실시간 공유 중 어디에 둘지 정해 적었습니다.',go:['local','serverapi','baas','sync']},
  {n:1,id:'local-save',title:'이 기기에 저장',done:'새로 고침해도 최고 점수가 남아 있습니다.',go:['local']},
  {n:2,id:'login-data',title:'로그인과 기록',done:'두 계정으로 로그인했을 때 서로의 기록이 보이지 않습니다.',go:['baas','supabase','firebase']},
  {n:3,id:'server-check',title:'서버 점수 검사',done:'서버가 같은 판의 점수를 두 번 받아도 한 번만 반영합니다.',go:['api','hono','serverapi'],opt:true},
  {n:4,id:'realtime-room',title:'실시간 방',done:'두 기기가 같은 방에서 같은 차례와 점수를 봅니다.',go:['colyseus','durableobjects','socketio'],opt:true}
 ]},
 deploy:{h:'lp1',lockOrder:false,goal:'링크 하나로 공개하고 비용을 관리해요',steps:[
  {n:0,id:'first-deploy',title:'첫 공개 주소',done:'완성 파일을 올렸고, 새 창에서 공개 주소가 열립니다.',go:['deploy','workersstatic','githubpages','netlify']},
  {n:1,id:'preview-check',title:'공개 전 미리보기',done:'임시 주소에서 바뀐 화면을 확인한 뒤 정식 주소에 반영했습니다.',go:['vercel','netlify']},
  {n:2,id:'secret-env',title:'비밀값 분리',done:'API 키가 공개 코드에 없고 환경 변수로만 들어갑니다.',go:['api','cloudflareworkers']},
  {n:3,id:'first-function',title:'함수 하나 올리기',done:'요청을 보내면 답하는 함수가 공개 주소에서 실행됩니다.',go:['faas','cloudflareworkers','lambda'],opt:true},
  {n:4,id:'managed-server',title:'서버 운영 맡기기',done:'계속 켜 둘 서버 앱이 관리형 서비스에서 실행됩니다.',go:['paas','render','railway'],opt:true},
  {n:5,id:'cost-check',title:'요금 확인',done:'쓰는 서비스마다 무료 한도와 넘었을 때의 요금을 표로 적었습니다.',go:['iaas','paas','faas'],opt:true}
 ]}
}
