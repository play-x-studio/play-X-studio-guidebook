// 교사용 안내와 AI에 그대로 붙여 넣는 요청 예문을 구분합니다.
export const stripMarkup=s=>String(s??'').replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/`([^`\n]+)`/g,'$1')
const glyph=/[→←↔⇒⇐⚡💡🔥✅❌⚠️🎯📌👍👉⭐✨🚀💪🎉🙌①②③④⑤—–]/u
const informal=/(?:해라|하라|보라|줘라|러라|어라|아라|켜라|춰라|지 마라|눌러|켜 봐|해 봐라|해 보자|해보자|할게|하면 돼|해도 돼|했어|있어|없어|좋다|쉽다|어렵다|해봐|해 봐|해줘|해 줘|하지 마|한다|된다|이다|있다|없다|했다|하다|준다|하자|하렴|거야|이야|잖아|(?<!오)해|줘)(?=[.!?]|$)/m
const formalOrder=/(?:십시오|시기\s*바랍니다)(?=[.!?\s]|$)/
export function checkStyle(value,label,{prompt=false,article=false,plain=false}={}){
 const text=String(value??'')
 const cleaned=plain?text:stripMarkup(text)
 if(/\*\*|`/.test(cleaned))throw Error('마크업 오류 '+label+' '+text.slice(0,70))
 // 본문에 있는 메뉴 경로와 단계 구분용 화살표만 허용합니다.
 const bad=(article?text.replaceAll(' → ',' '):text).match(glyph)
 if(bad)throw Error('금지 글리프 '+label+' '+bad[0])
 const voice=cleaned.match(informal)||(!prompt&&cleaned.match(formalOrder))
 if(voice)throw Error('문체 '+label+' '+cleaned.slice(Math.max(0,voice.index-28),voice.index+14))
}

// 원고 교정 중에는 진단만 모읍니다. 엄격 모드에서도 기준이 모호한 표현은 검토 대상으로 둡니다.
export function checkClarity(value,slot,{mode='warn',prompt=false}={}){
 const hard=[],soft=[]
 const text=stripMarkup(value).trim()
 if(prompt||!text)return {hard,soft}
 const report=message=>(mode==='warn'?soft:hard).push(message)
 const sentences=text.split(/(?<=[.!?。])\s+/u)
 if(/(?:알아(?:봅니다|봐요|볼게요|보겠습니다|보세요|보아요)|살펴(?:봅니다|봐요|볼게요|보겠습니다|보세요|보아요)|배워\s*(?:봅니다|봐요)|다룹니다|소개합니다|설명합니다|정리합니다|알아두세요|확인해 봅니다|다뤄요|소개해요|정리해요|설명해요|이해해\s*봐요)(?=[.!?。]|$)/u.test(text)){
  report('메타 어미 대신 독자가 알게 될 내용을 직접 써 주세요.')
 }
 if(/(?:은|는|이란|란)\s*(?:(?:하나의|일종의|중요한|기본적인|핵심(?:적인)?)\s*)?(?:개념|기술|기능|방식|방법|과정|도구|것|요소|용어|작업)(?:입니다|이에요|예요|이다)(?=[.!?。]|$)/u.test(text)){
  report('빈 범주어 대신 무엇을 어떻게 하는지 적어 주세요.')
 }
 if(/(?:^|\s)(?:매우|아주|훨씬|다양한|강력한|효율적인|효과적인|혁신적인|획기적인|최적의|완벽한|손쉽게|효율적으로|효과적으로)(?=\s)/u.test(text)){
  soft.push('꾸밈말을 뒷받침할 비교 기준이나 예가 있는지 확인해 주세요.')
 }
 if(/(?:^|\.)lead$/.test(slot)){
  if(!/(?:입니다|이에요|예요|라고 해요|이라고 해요|말해요|뜻해요|뜻합니다|말합니다|가리켜요|가리킵니다)[.!?。]?$/u.test(sentences[0])){
   report('lead 첫 문장은 용어의 뜻을 정의해 주세요.')
  }
  if(sentences[1]&&/(?:주의|위험|경고|조심|금지|하지 마|하면 안|해서는 안|피해야|문제가 생|오류가|실패|깨질 수|잃을 수)/u.test(sentences[1])){
   report('lead 두 번째 문장의 경고는 쓰임이나 예를 설명한 뒤로 옮겨 주세요.')
  }
 }
 return {hard,soft}
}
