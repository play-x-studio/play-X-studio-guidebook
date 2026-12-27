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
