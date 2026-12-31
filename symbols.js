'use strict'
const fs = require('node:fs')
const strict = require('./strict')
const native = require('./native/read')

const unique = xs => [...new Set(xs)]
const valid = s => typeof s==='string' && s.trim()===s && s.length>0 && !/[\x00-\x1f\x7f]/.test(s)
const number = s => valid(s) && /^[A-Za-z0-9_.+-]+$/.test(s) && /[A-Za-z0-9]/.test(s)
const mechanical = s => typeof s==='string' &&
  /^(?:(?:MP|MH|SH|SHELL|SHIELD|MOUNT(?:ING)?|CASE|MECH(?:ANICAL)?|FIX|HOLE)(?:$|[0-9 _./+-])|支架|外壳|固定|机械|定位|安装)/i.test(s)
const contact = s => typeof s==='string' && /^(?:TAB|EPAD|EXPOSED PAD|THERMAL PAD)(?:$|[0-9 _./+-])/i.test(s)
const override = k => /^(?:Pin (?:Number|Map|Swap|Mapping)|Pad Map|PIN_MAP|PIN_SWAP)$/i.test(k)
const check = (ok,msg) => { if(!ok) throw Error(msg) }
const ids = Symbol('schematic devices') // internal lookup, never serialized
function repeated(xs) {
  const seen = new Set(), dup = new Set()
  for(const x of xs) (seen.has(x) ? dup : seen).add(x)
  return [...dup]
}
function docs(input,kinds) {
  const text = input instanceof Uint8Array ? new TextDecoder('utf-8',{fatal:true}).decode(input) : input
  const index = new Map()
  let doc, n=0
  for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    n++
    const row = raw.trim()
    if(!row) continue
    const p=row.indexOf('||')
    let h,v
    try {
      if(p<2) throw Error()
      h=strict(row.slice(0,p))
      v=strict(row.slice(p+2).replace(/\|$/,''))
    } catch { throw Error('第 '+n+' 行记录格式不支持') }
    check(valid(h?.type) && v && typeof v==='object' && !Array.isArray(v),'第 '+n+' 行记录无效')
    if(h.type==='DOCHEAD') {
      check(valid(v.uuid) && valid(v.docType) && !index.has(v.uuid),'文档标识缺失或重复')
      doc={kind:v.docType,items:[],used:new Set()}
      index.set(v.uuid,doc)
    } else {
      check(doc,'缺少 DOCHEAD')
      if(!kinds.includes(doc.kind)) continue
      if(['COMPONENT','PIN','PART','ATTR'].includes(h.type)) check(valid(h.id),'图元标识缺失')
      if(valid(h.id)) {
        check(!doc.used.has(h.id),'同一文档图元标识重复')
        doc.used.add(h.id)
      }
      doc.items.push({type:h.type,id:h.id,v})
    }
  }
  return index
}
const ofType = (doc,type) => doc.items.filter(x=>x.type===type)
const meta = doc => {
  const m = doc && ofType(doc,'META')
  return m?.length===1 ? m[0].v : null
}
function attributes(doc) {
  const byParent = new Map()
  for(const {v} of ofType(doc,'ATTR')) {
    if(!byParent.has(v.parentId)) byParent.set(v.parentId,new Map())
    const fields = byParent.get(v.parentId)
    if(!fields.has(v.key)) fields.set(v.key,[])
    fields.get(v.key).push(v)
  }
  return id=>byParent.get(id) || new Map()
}
function one(fields,key) {
  const a=fields.get(key)
  return a?.length===1 ? a[0].value : undefined
}

// Resolve by local PIN id inside one symbol. Record adjacency and PAD_NET
// cannot establish ownership. A broken link makes the number set incomplete.
function inspect(symbol) {
  const fields=attributes(symbol)
  const parts=new Map(ofType(symbol,'PART').map(x=>[x.id,{pins:[],mechanical:[],contacts:[],issues:[]}]))
  const pins=new Map(ofType(symbol,'PIN').map(x=>[x.id,x.v.partId]))
  const issues=[]
  for(const {v} of ofType(symbol,'ATTR')) {
    if(!['Pin Number','Pin Name','Pin Type'].includes(v.key)) continue
    if(!pins.has(v.parentId) || (v.partId!==undefined && v.partId!==pins.get(v.parentId)))
      issues.push('PIN_OWNER_UNKNOWN')
  }
  for(const [id,part] of pins) {
    const u=parts.get(part), a=fields(id)
    if(!u) {issues.push('PIN_OWNER_UNKNOWN');continue}
    const num=one(a,'Pin Number')
    if(!number(num)) {
      u.issues.push(a.get('Pin Number')?.length>1 ? 'PIN_NUMBER_CONFLICT' : 'PIN_NUMBER_UNKNOWN')
      continue
    }
    u.pins.push(num)
    if([num,one(a,'Pin Name'),one(a,'Pin Type')].some(mechanical)) u.mechanical.push(num)
    if([num,one(a,'Pin Name')].some(contact)) u.contacts.push(num)
    if(['Pin Name','Pin Type'].some(k=>a.get(k)?.length>1)) u.issues.push('PIN_ATTRIBUTE_CONFLICT')
  }
  return {parts,issues}
}

function extract(input) {
  const d=docs(input,['SCH_PAGE','SYMBOL','DEVICE'])
  const pages=[...d.values()].filter(x=>x.kind==='SCH_PAGE')
  check(pages.length===1,'必须恰有一页 SCH_PAGE')
  const page=pages[0], instances=ofType(page,'COMPONENT'), attrs=attributes(page)
  const groups=new Map(), devices=new Map(), cache=new Map(), owners=new Map()
  const issues=[], rows=[]
  let ignored=0, unknown=0, unsafe=false
  const instanceIds=new Set(instances.map(x=>x.id))
  for(const {type,v} of page.items) {
    if(type==='PIN' || type==='PIN_SWAP' || type==='PIN_MAP' || (type==='ATTR' && override(v.key)))
      unsafe=true
    if(type==='ATTR' && ['Designator','Symbol','Device'].includes(v.key) && !instanceIds.has(v.parentId))
      issues.push('ORPHAN_COMPONENT_ATTRIBUTE')
  }
  if(unsafe) issues.push('PAGE_PIN_OVERRIDE')
  for(const {id,v} of instances) {
    const a=attrs(id), ref=one(a,'Designator'), key=one(a,'Symbol')
    const symbol=d.get(key), kind=symbol?.kind==='SYMBOL' && meta(symbol)?.docType
    if(!a.has('Designator') && !a.has('Footprint') && [18,19,20].includes(kind)) {ignored++;continue}
    if(!valid(ref) || /[?\s]/.test(ref)) {unknown++;issues.push('REFERENCE_UNKNOWN');continue}
    if(!groups.has(ref)) groups.set(ref,[])
    const uid=one(a,'Unique ID'), device=one(a,'Device')
    if(valid(uid)) {
      if(!owners.has(uid)) owners.set(uid,new Set())
      owners.get(uid).add(ref)
    }
    groups.get(ref).push({a,key,symbol,kind,part:v.partId,uid,device,overridden:
      (v.attrs!=null && (typeof v.attrs!=='object' || Array.isArray(v.attrs) || Object.keys(v.attrs).length>0)) ||
      Object.keys(v).some(k=>/^pin(?:Map|Swap|Mapping)$/i.test(k))})
  }
  if(!groups.size) issues.push('NO_REFERENCES')
  for(const [ref,g] of groups) {
    const {symbol,kind,key,device,uid}=g[0]
    const problems=[], mechanicalPins=[], contactPins=[]
    let units=[], pins=null, blocked=unsafe
    function block(code) {blocked=true;problems.push(code)}
    if(unsafe) block('PAGE_PIN_OVERRIDE')
    if(kind!==2 || !g.every(x=>x.key===key)) block('SYMBOL_UNKNOWN')
    if(g.some(x=>x.overridden || [...x.a.keys()].some(k=>override(k)))) block('INSTANCE_OVERRIDE')
    if(g.some(x=>['Channel ID','Reuse Block'].some(k=>x.a.get(k)?.some(y=>y.value!=='' && y.value!=null))))
      block('REUSED_BLOCK')
    if(g.some(x=>x.a.has('Convert to PCB') && one(x.a,'Convert to PCB')!=='yes')) block('PCB_CONVERSION_UNKNOWN')
    if(g.some(x=>x.a.get('Device')?.length>1 || x.a.get('Unique ID')?.length>1 || x.device!==device ||
      (valid(x.uid) && owners.get(x.uid).size>1))) block('IDENTITY_CONFLICT')
    devices.set(ref,{device,uid})
    const defaults=d.get(device)
    const attr=defaults?.kind==='DEVICE' && meta(defaults)?.attributes
    if(attr?.Symbol && attr.Symbol!==key) problems.push('DEVICE_SYMBOL_DIFFERS')
    if(attr && Object.keys(attr).some(override)) block('INSTANCE_OVERRIDE')
    if(!blocked) {
      if(!cache.has(key)) cache.set(key,inspect(symbol))
      const s=cache.get(key)
      if(s.parts.size>1) problems.push('MULTI_UNIT')
      if(s.issues.length) block('PIN_OWNER_UNKNOWN')
      if(g.some(x=>!s.parts.has(x.part))) block('PART_UNKNOWN')
      if(g.length!==s.parts.size || repeated(g.map(x=>x.part)).length) block('UNIT_COVERAGE_UNKNOWN')
      if(g.length>1 && (!valid(uid) || !g.every(x=>x.uid===uid) || !valid(device))) block('IDENTITY_CONFLICT')
      if(!blocked) {
        units=g.map(x=>{
          const u=s.parts.get(x.part)
          for(const code of u.issues) block(code)
          if(!u.pins.length) block('NO_NUMBERED_PINS')
          mechanicalPins.push(...u.mechanical)
          contactPins.push(...u.contacts)
          return u.issues.length || !u.pins.length ? null : u.pins
        })
        if(!blocked) pins=units.flat()
      }
    }
    const repeatedPins=repeated(pins||[])
    if(repeatedPins.length) problems.push('REPEATED_PIN')
    if(mechanicalPins.length) problems.push('MECHANICAL_CANDIDATE')
    if(contactPins.length) problems.push('CONTACT_ROLE_UNKNOWN')
    rows.push({ref,pins,units,mechanicalPins,contactPins,repeatedPins,issues:unique(problems)})
  }
  return {rows,issues:unique(issues),instances:instances.length,ignored,unknown,[ids]:devices}
}

// Independent identity evidence only. All physical PADs come from native/read.
function boardDevices(input) {
  const b=[...docs(input,['PCB']).values()].find(x=>x.kind==='PCB')
  const attrs=attributes(b), devices=new Map()
  for(const {id,v} of ofType(b,'COMPONENT')) {
    const a=attrs(id)
    const nested=v.attrs?.['Unique ID'], direct=one(a,'Unique ID')
    const conflict=a.get('Device')?.length>1 || a.get('Unique ID')?.length>1 ||
      (direct!=null && nested!=null && direct!==nested) || !!v.attrs?.['Reuse Block']
    devices.set(one(a,'Designator'),{device:one(a,'Device'),uid:nested??direct,conflict})
  }
  return devices
}
function compare(sheet,board,devices) {
  const pcb=new Map(board.parts.map(x=>[x.ref,x]))
  const sch=new Map(sheet.rows.map(x=>[x.ref,x]))
  check(pcb.size===board.parts.length && sch.size===sheet.rows.length,'重复位号')
  const issues=[...sheet.issues], rows=[]
  if(board.warnings.length) issues.push('PCB_READER_WARNING')
  for(const ref of new Set([...sch.keys(),...pcb.keys()])) {
    const s=sch.get(ref), b=pcb.get(ref), pads=b?.pads??null
    const pins=s?.pins??null, problems=[...(s?.issues||[])]
    let identity='UNKNOWN', missingPads=null, extraPads=null
    if(!s) problems.push('PCB_ONLY')
    if(!b) problems.push('SCHEMATIC_ONLY')
    if(s && b) {
      const a=sheet[ids]?.get(ref), d=devices?.get(ref)
      const both=k=>valid(a?.[k]) && valid(d?.[k])
      if(d?.conflict || both('uid') && a.uid!==d.uid) identity='IDENTITY_CONFLICT'
      else if(both('device') && a.device!==d.device) identity='DEVICE_CONFLICT'
      else if(both('device') && both('uid')) identity='INSTANCE_MATCH'
      else identity=both('device') ? 'DEVICE_ONLY' : 'REF_ONLY'
      if(identity!=='INSTANCE_MATCH') problems.push(identity)
    }
    const repeatedPads=repeated(pads||[]), mechanicalPads=(pads||[]).filter(mechanical)
    if(repeatedPads.length) problems.push('REPEATED_PAD')
    if(mechanicalPads.length) problems.push('MECHANICAL_CANDIDATE')
    if(b && (!pads.length || !pads.every(number))) problems.push('PAD_NUMBER_UNKNOWN')
    if(b && pads.length && !pads.some(n=>Object.hasOwn(b.nets,n) && valid(b.nets[n])))
      problems.push('ALL_PADS_UNASSIGNED')
    if(pins && pads?.length && pads.every(number) && !identity.endsWith('_CONFLICT')) {
      const ps=new Set(pins), bs=new Set(pads)
      missingPads=[...ps].filter(x=>!bs.has(x))
      extraPads=[...bs].filter(x=>!ps.has(x))
      if(missingPads.length) problems.push('PAD_MISSING')
      if(extraPads.length) problems.push('PAD_ROLE_UNKNOWN')
    }
    rows.push({...s,ref,identity,pins,pads,mechanicalPads,repeatedPads,missingPads,extraPads,
      issues:unique(problems),status:problems.length?'REVIEW':'MATCH'})
  }
  const counts={instances:sheet.instances,ignored:sheet.ignored,unknown:sheet.unknown,
    schematicRefs:sch.size,pcbRefs:pcb.size,review:rows.filter(x=>x.status==='REVIEW').length,
    pins:rows.reduce((n,x)=>n+(x.pins?.length||0),0),pads:rows.reduce((n,x)=>n+(x.pads?.length||0),0)}
  return {status:counts.review || issues.length?'REVIEW':'MATCH',counts,issues,pcbWarnings:board.warnings,rows}
}
function analyze(sch,pcb) {
  return compare(extract(sch),native.parse(pcb),boardDevices(pcb))
}
function run(schFile,pcbFile) {return analyze(fs.readFileSync(schFile),fs.readFileSync(pcbFile))}
module.exports={extract,compare,analyze,run}
if(require.main===module) {
  try {
    check(process.argv.length===4,'用法 node symbols.js 页面.esch2 电路板.epcb2')
    const result=run(process.argv[2],process.argv[3])
    console.log(JSON.stringify(result,null,2))
    process.exitCode=result.status==='MATCH'?0:2
  } catch(error) {
    console.error(error.code || error.message)
    process.exitCode=1
  }
}
