import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {assemble} from '../content/library.mjs'

const root=new URL('../../../pages-v2/',import.meta.url)
const source=file=>JSON.parse(readFileSync(new URL('../content/'+file,import.meta.url),'utf8'))
function assignment(file,prefix){
 const text=readFileSync(new URL(file,root),'utf8')
 assert(text.startsWith(prefix)&&text.endsWith(';'),file+' 형식 오류')
 return JSON.parse(text.slice(prefix.length,-1))
}
const {items,versus}=assemble()
const practice=source('v2/practice.json'),notes=source('fieldnotes.json')
assert(items.length>=185,'원고 수 감소')
assert.deepEqual(readdirSync(new URL('entries/',root)).sort(),items.map(o=>o.id+'.js').sort())
let links=0,prompts=0
for(const o of items){
 const id=o.id
 const entry=assignment('entries/'+id+'.js','PX_PAGES.'+id+'=')
 // howto.traps·done, extras.trapsDetail, prompt·project.prompt 등 중첩 필드 전체를 대조합니다.
 const {refs,...fields}=JSON.parse(JSON.stringify(o))
 if(practice[id])fields.practice=practice[id]
 if(notes[id])fields.caseStudy=notes[id]
 for(const [key,value] of Object.entries(fields))assert.deepEqual(entry[key],value,id+'.'+key)
 const urls=rows=>[...new Set(rows.map(r=>r[1]))].sort()
 const expected=urls([...refs,...(practice[id]?[practice[id].ref]:[]),...(notes[id]?.refs||[])])
 assert.deepEqual(urls(entry.refs),expected,id+'.refs')
 links+=expected.length
 prompts+=[fields.practice,fields,fields.project].filter(x=>x?.prompt).length
}
const pairs=assignment('scripts/versus.js','window.PX_VERSUS=')
assert(Object.keys(versus).length>0)
assert.deepEqual(pairs,versus,'비교 원고 및 srcA·srcB 불일치')
console.log('무손실 검사 통과',{entries:items.length,links,prompts,pairs:Object.keys(pairs).length})
