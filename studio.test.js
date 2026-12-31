'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const crypto=require('node:crypto')
const {analyze,run,apply,sample}=require('./bench')
const {generate,coupon,compare}=require('./studio')
const fixture=coupon()

test('离线样板内核与命令行八组输入逐字段一致',()=>{
  const {board,presets,pcb}=fixture
  assert.equal(Object.keys(presets).length,8)
  for(const c of Object.values(presets)){
    const full=run(sample,c)
    const {pcb:digest,request,...expected}=full
    assert.equal(pcb,digest)
    assert.deepEqual(compare(analyze,board,c).before,expected)
    for(const [action,patch] of Object.entries(full.candidates)){
      if(!Object.keys(patch).length){
        assert.throws(()=>compare(analyze,board,c,action),/人工核查/)
      }else{
        const {pcb,request,...revised}=apply(sample,full,action)
        assert.deepEqual(compare(analyze,board,c,action).after,revised)
      }
    }
  }
})

test('两种修订策略互相独立，切换锁定或高度后旧动作失效',()=>{
  const {board,presets}=fixture
  const input={...presets.move,allowWiden:true}
  const check=(cfg,action)=>compare(analyze,board,cfg,action)
  assert.equal(check(input,'SHIFT').after.cfg.center,15.24)
  assert.equal(check(input,'WIDEN').after.cfg.width,7.4)
  for(const cfg of [presets.blocked,presets.widen,{...input,height:null},{...input,width:6}]){
    assert.throws(()=>check(cfg,'SHIFT'),/失效/)
  }
  assert.throws(()=>check(input,'__proto__'),/失效/)
  assert.deepEqual(check({...input,width:8.4}).before.candidates,{HOLD:{}})
})

test('单文件只授权内联脚本的 SHA-256 摘要，拒绝联网、动态求值或文件导入',()=>{
  const page=generate()
  const blocks=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(blocks.length,1)
  const source=blocks[0][1]
  const digest=crypto.createHash('sha256').update(source).digest('base64')
  assert.ok(page.includes("script-src 'sha256-"+digest+"'"))
  assert.ok(page.includes("default-src 'none'"))
  assert.doesNotMatch(page,/\beval\s*\(|\bFunction\s*\(|fetch\s*\(|XMLHttpRequest|WebSocket|type="file"|<iframe|<script\s/i)
  assert.doesNotMatch(page,/\bnode:fs\b|\.innerHTML\s*=|\.outerHTML\s*=/)
  assert.ok(source.includes(fixture.pcb))
  assert.equal(page,generate())
})

// Exercise only the generated, trusted page script against a minimal DOM.
// No browser, network, temporary project or executable imports are involved.
test('交互流程对滑动、切换、回退和导出重新求值，摘要与 CLI 一致',async()=>{
  const page=generate()
  const ids=[...page.split('<script>')[0].matchAll(/\bid="([A-Za-z0-9]+)"/g)].map(m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
  const script=page.match(/<script>([\s\S]*?)<\/script>/)[1]
  const prelude=`
    const assertTest=require('node:assert/strict'), downloads={};
    class FakeNode{
      constructor(){this.listeners={};this.children=[]}
      replaceChildren(...items){this.children=items}
      append(child){this.children.push(child)}
      setAttribute(k,v){this[k]=v}
      addEventListener(k,fn){this.listeners[k]=fn}
      click(){if(this.download)downloads[this.download]=this.href;else return this.listeners.click()}
    }
    const dom=Object.fromEntries(${JSON.stringify(ids)}.map(key=>[key,new FakeNode()]));
    const document={getElementById:k=>dom[k],createElement:()=>new FakeNode(),createElementNS:()=>new FakeNode()};
    const URL={createObjectURL:blob=>blob,revokeObjectURL:()=>{}};
    const setTimeout=fn=>fn();
  `
  const steps=`
    ;(async()=>{
      assertTest.equal(dom.scenario.value,'move');
      assertTest.equal(dom.changes.children.length,1);
      dom.allowWiden.checked=true;dom.allowWiden.listeners.input();
      assertTest.equal(dom.changes.children.length,2);
      dom.changes.children[0].click();
      assertTest.equal(dom.revised.hidden,false);
      assertTest.match(dom.delta.textContent,/-0.400/);
      dom.undo.click();
      assertTest.equal(dom.revised.hidden,true);
      dom.center.value='15.24';dom.center.listeners.input();
      assertTest.equal(dom.verdict.className,'pass');
      dom.unknown.checked=true;dom.unknown.listeners.input();
      assertTest.equal(dom.height.disabled,true);
      assertTest.equal(dom.verdict.className,'fail');
      dom.scenario.value='widen';dom.scenario.listeners.change();
      dom.changes.children[0].click();
      await dom.config.click();await dom.evidence.click();await dom.report.click();
      assertTest.match(await downloads['report.html'].text(),/扩大开窗/);
      const params=JSON.parse(await downloads['coupon.json'].text());
      assertTest.equal(params.width,7.4);
      console.log(await downloads['evidence.json'].text())
    })().catch(e=>{console.error(e);process.exitCode=1})
  `
  const result=spawnSync(process.execPath,['--input-type=commonjs'],{
    input:prelude+'\n'+script+'\n'+steps,encoding:'utf8',timeout:10000
  })
  assert.equal(result.status,0,result.stderr)
  const before=run(sample,fixture.presets.widen)
  assert.deepEqual(JSON.parse(result.stdout),{before,after:apply(sample,before,'WIDEN'),action:'WIDEN'})
})
