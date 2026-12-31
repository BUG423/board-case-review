'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {sample,load,analyze,run}=require('./bench')
const {read}=require('./native/read')
const {generate,workerSource,template,precheck,limits}=require('./intake')
const board=read(sample)
const fixture=name=>load(path.join(__dirname,'cases',name+'.json'))

test('约束模板不会从 PCB 反填符号、器件包络、支柱或实测值',()=>{
  const cfg=template(board.parts[0].ref)
  assert.deepEqual(cfg,{ref:'J1',pins:[],posts:[],tol:null,radiusTol:null,
    height:null,limit:null,body:null,axis:null,center:null,width:null,margin:null,
    maxWidth:null,allowShift:false,allowWiden:false})
  assert.throws(()=>precheck(board,'J1',cfg,analyze,template),/待补充/)
  assert.throws(()=>template('J1\u202eA'),/控制字符/)
})

test('预检与原生命令行一致，不接受错位号、缺测、底层或超大输入',()=>{
  for(const key of ['move','widen','blocked','control','mount','pad','tall']){
    const cfg=fixture(key),r=run(sample,cfg)
    assert.deepEqual(precheck(board,'J1',cfg,analyze,template),{
      ref:'J1',gap:r.gap,issues:r.issues.map(i=>({code:i.code,message:i.message}))
    })
  }
  const base=fixture('control')
  assert.throws(()=>precheck(board,'J1',fixture('unknown'),analyze,template),/height/)
  assert.throws(()=>precheck(board,'J2',base,analyze,template),/位号/)
  assert.throws(()=>precheck({parts:[{ref:'J1',layer:2}]},'J1',base,analyze,template),/顶层/)
  assert.throws(()=>precheck(board,'J1',{...base,posts:Array(257).fill([0,0,1])},analyze,template),/数量/)
  assert.throws(()=>precheck(board,'J1',{...base,pads:['1']},analyze,template),/约束字段/)
  assert.throws(()=>limits(new Map([['sample',{items:Array(3001).fill({type:'COMPONENT',v:{}})}]])),/3000/)
})

test('页面没有输入工程、外部依赖或文本执行入口，脚本由摘要约束',()=>{
  const page=generate()
  assert.equal(page,generate())
  assert.doesNotMatch(page,/PROBE_A|Coupon\.epcb2|\beval\s*\(|\bFunction\s*\(|innerHTML|outerHTML|fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|node:fs|\ssrc=|<iframe/i)
  assert.ok(page.includes("connect-src 'none'"))
  const scripts=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length,1)
  const script=scripts[0][1]
  assert(page.includes("script-src 'sha256-"+crypto.createHash('sha256').update(script).digest('base64')+"'"))
  assert.equal(spawnSync(process.execPath,['--check'],{input:script}).status,0)
})

// The browser module is a fixed string emitted by this repo. Input files enter
// the worker only as bytes and never become script text.
test('运行实际 Worker 内核，核对清空、无效编码、体积、同名字段与警告',()=>{
  const prelude=`
    const assert=require('node:assert/strict'),fs=require('node:fs');
    const self={postMessage(packet){self.last=packet}};
    const raw=fs.readFileSync('./native/Coupon/pcb/Coupon.epcb2','utf8');
    const cfg=fs.readFileSync('./cases/control.json','utf8');
    function submit(kind,text){
      const bytes=typeof text==='string'?new TextEncoder().encode(text).buffer:text;
      self.onmessage({data:{kind,bytes,ref:'J1',id:8}});
      return self.last
    }
  `
  const steps=`
    const loaded=submit('board',raw).result;
    assert.equal(loaded.parts[0].ref,'J1');
    assert.equal(loaded.padCenters.length,2);
    assert.equal(loaded.holes.length,2);
    assert(!JSON.stringify(loaded).includes('PROBE_A'));
    assert.equal(submit('config',cfg).result.issues.length,0);
    assert.match(submit('config','{"ref":"J1","ref":"J1"}').error,/同名/);
    assert.match(submit('config',new ArrayBuffer(131073)).error,/超出/);
    assert(submit('board',new Uint8Array([255,255]).buffer).error);
    assert(submit('config',cfg).error);
    assert.match(submit('board',new ArrayBuffer(8388609)).error,/超出/);
    const injected='</script><img src=x onerror=fail>';
    assert.equal(submit('board',raw.replace('"J1"',JSON.stringify(injected))).result.parts[0].ref,injected);
    const missingNet=raw.split('\\n').filter(l=>!l.includes('PAD_NET')).join('\\n');
    assert(submit('board',missingNet).result.warnings.length);
    assert(submit('config',cfg).result.issues.some(i=>i.code==='SCOPE_UNKNOWN'))
  `
  const result=spawnSync(process.execPath,['--input-type=commonjs'],{
    cwd:__dirname,input:prelude+'\n;(()=>{\n'+workerSource()+'\n})();\n'+steps,encoding:'utf8',timeout:10000
  })
  assert.equal(result.status,0,result.stderr)
})

test('最小 DOM 重放拖入、下载模板、切换器件、过期应答和清空',()=>{
  const page=generate()
  const ids=[...page.split('<script>')[0].matchAll(/\bid="(\w+)"/g)].map(m=>m[1])
  const script=page.match(/<script>([\s\S]*?)<\/script>/)[1]
  const prelude=`
    const assert=require('node:assert/strict');
    let job,download,activeWorker;
    class FakeNode {
      constructor(){this.events={};this.children=[];this.value=''}
      addEventListener(k,fn){this.events[k]=fn}
      setAttribute(k,v){this[k]=v}
      append(child){this.children.push(child)}
      replaceChildren(){this.children=[];this.textContent=''}
      click(){if(this.download)download=this.href;else this.events.click()}
    }
    const dom=Object.fromEntries(${JSON.stringify(ids)}.map(id=>[id,new FakeNode()]));
    const document=Object.assign(new FakeNode(),{
      getElementById:k=>dom[k],createElement:()=>new FakeNode(),createElementNS:()=>new FakeNode()
    });
    const URL={createObjectURL:blob=>blob,revokeObjectURL:()=>{}};
    const Worker=class{
      constructor(){activeWorker=this}
      postMessage(o){job=o}
      terminate(){}
    };
    const setTimeout=()=>1,clearTimeout=()=>{};
    const open=async name=>{
      const event={preventDefault(){},dataTransfer:{files:[{name,size:2,arrayBuffer:async()=>new ArrayBuffer(2)}]}};
      document.events.drop(event);
      await Promise.resolve()
    };
  `
  const checks=`
    ;(async()=>{
      const model=require('./native/read').read('./native/Coupon/pcb/Coupon.epcb2');
      const other={...model.parts[0],ref:'J2',layer:2};
      model.parts.push(other);
      model.warnings.push('<img src=x onerror=run()>');
      await open('sample.epcb2');
      assert.equal(job.kind,'board');
      activeWorker.onmessage({data:{id:job.id,kind:'board',result:model}});
      assert.equal(dom.loaded.hidden,false);
      assert.equal(dom.parts.children.length,2);
      assert(dom.notes.textContent.includes('<img'));
      assert.equal(dom.notes.children.length,0);
      assert(dom.chart.children.length>2);
      dom.template.click();
      assert.deepEqual(JSON.parse(await download.text()).posts,[]);
      await open('config.json');
      assert.equal(job.kind,'config');
      const obsolete={id:job.id,kind:'config',result:{ref:'J1',issues:[],gap:null}};
      dom.search.value='J2';dom.search.events.input();
      assert.equal(dom.config.disabled,true);
      activeWorker.onmessage({data:obsolete});
      assert.equal(dom.result.textContent,'');
      dom.clear.click();
      assert.equal(dom.loaded.hidden,true);
      assert.equal(dom.parts.children.length,0);
      assert.equal(dom.chart.children.length,0)
    })().catch(e=>{console.error(e);process.exitCode=1})
  `
  const result=spawnSync(process.execPath,['--input-type=commonjs'],{
    cwd:__dirname,input:prelude+'\n'+script+'\n'+checks,encoding:'utf8',timeout:10000
  })
  assert.equal(result.status,0,result.stderr)
})
