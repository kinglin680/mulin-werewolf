const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { simulation } = require('./room')
const { deck } = require('../cloudfunctions/night/game')
const ui = require('../miniprogram/pages/table/presentation')
const source = fs.readFileSync(path.join(__dirname,'../miniprogram/pages/table/table.js'),'utf8')
const markup = fs.readFileSync(path.join(__dirname,'../miniprogram/pages/table/table.wxml'),'utf8')
let render
if (process.env.WXML_RENDER) {
  const scope={window:{},console}
  vm.runInNewContext(fs.readFileSync(process.env.WXML_RENDER,'utf8'),scope)
  render=scope.$gwx('./pages/table/table.wxml')
}
function player(sim, seat) {
  const storage = new Map(), audio = [], pending = []
  let page, ended
  const wx = {
    cloud: { async callFunction({name,data}) {
      assert.equal(name,'night')
      return {result:await sim.run(data,'p'+seat)}
    } },
    getStorageSync: k=>storage.get(k),
    setStorageSync: (k,v)=>storage.set(k,v),
    removeStorageSync: k=>storage.delete(k),
    setKeepScreenOn() {}, showToast() {},
    showModal(options) { options.success({confirm:true}) },
    createInnerAudioContext() {
      return {onError(){},onEnded(f){ended=f},stop(){},destroy(){},play(){audio.push(this.src);ended()}}
    }
  }
  vm.runInNewContext(source, {wx,require:()=>ui,Page:p=>{page=p},setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){}})
  page.setData = patch=>Object.assign(page.data,patch)
  const send=page.send.bind(page)
  page.send=(...args)=>{const work=send(...args);pending.push(work);return work}
  page.onLoad()
  function nodes() {
    if (!render) return []
    const flatten = node=>typeof node==='object' ? [node,...node.children.flatMap(flatten)] : []
    return flatten(render(structuredClone(page.data)))
  }
  async function fire(method,dataset={},detail={}) {
    if(render) {
      const control=nodes().find(({attr})=>attr && Object.values(attr).includes(method) &&
        Object.entries(dataset).every(([key,v])=>String(attr['data-'+key])===String(v)))
      assert.ok(control,'visible control '+method+' '+JSON.stringify(dataset)+' / '+page.data.screen+' / '+page.data.r?.phase)
      assert.ok(!control.attr.disabled,'enabled '+method)
    }
    await page[method]({currentTarget:{dataset},detail})
    await Promise.all(pending.splice(0))
    assert.equal(page.data.warning,'')
  }
  return {page,wx,audio,fire,nodes}
}
test('all WXML event bindings and audio resources exist',()=>{
  const {page}=player(simulation(),1)
  for (const match of markup.matchAll(/(?:bind|catch)\w+="(\w+)"/g)) assert.equal(typeof page[match[1]],'function',match[1])
  const audio=path.join(__dirname,'../miniprogram/audio')
  const clips=['test','cards','guard','wolf','wolfFirst','witch','seer','election','peace','report','end',
    ...Array.from({length:15},(_,i)=>'seat'+(i+1)), 'seerAfterWolf','dayAfterWitch','dayAfterWolf']
  for (const name of clips) {
    const data=fs.readFileSync(path.join(audio,name+'.m4a'))
    assert.equal(data.toString('ascii',4,8),'ftyp')
    assert.ok(data.length>5000)
  }
})
for (const n of [6,7,8,9,10,11,12,13,14,15]) test(n+' phones via Page handlers, privacy, host audio, skills and offline sheriff result',async()=>{
  const sim=simulation()
  const clients=Array.from({length:n},(_,i)=>player(sim,i+1))
  const [host,...guests]=clients
  const sync=()=>Promise.all(clients.map(p=>p.page.sync()))
  await host.fire('go',{to:'create'})
  await host.fire('count',{size:n})
  if(render) assert.equal(host.nodes().some(x=>x.attr?.['data-key']==='bothLive'),n>=12)
  await host.fire('setting',{key:'selfSave'},{value:false})
  if(n>=12) await host.fire('setting',{key:'bothLive'},{value:false})
  await host.fire('create')
  const code=host.page.data.r.code
  assert.equal(host.page.data.r.rules.selfSave,false)
  await Promise.all(guests.map(async p=>{
    await p.fire('go',{to:'join'})
    await p.fire('input',{},{value:code})
    await p.fire('join')
  }))
  await host.page.sync()
  await host.fire('start')
  // Arrange private test roles before any card is viewed.
  const cards=deck(n)
  sim.rows.get(code).state.cards=cards
  await sync()
  for(const p of clients) {
    await p.fire('reveal')
    assert.equal(p.page.data.visible,true)
    p.page.onHide()
    assert.equal(p.page.data.visible,false)
    assert.equal(p.page.data.covered,true)
    p.page.onShow()
    await p.fire('dismiss')
    await p.fire('ready')
  }
  await sync()
  const advance=async()=>{
    sim.advance(host.page.data.r.deadline-sim.now())
    await sync()
    await sync()
  }
  const skill=async (i,target,kind)=>{
    const p=clients[i]
    if(target) await p.fire('pick',{id:target})
    await p.fire('skill',kind?{kind}:{})
    assert.ok(p.page.data.r.submitted)
  }
  if(n>=12) {
    await skill(cards.indexOf('guard'),n)
    await advance()
  }
  assert.equal(host.page.data.r.phase,'wolf')
  assert.equal(host.page.data.remaining,45)
  for(const [i,role] of cards.entries()) if(role==='wolf') await skill(i,n)
  await advance()
  await skill(cards.indexOf('witch'),null,'save')
  await advance()
  await skill(cards.indexOf('seer'),1)
  assert.equal(clients[cards.indexOf('seer')].page.data.r.inspection.wolf,true)
  await advance()
  for(const p of clients) {
    assert.equal(p.page.data.r.phase,'election')
    assert.equal(p.page.data.r.deaths,undefined)
  }
  if(render) assert.ok(!guests[0].nodes().some(x=>x.attr?.bindtap==='announce'))
  await host.fire('pick',{id:0})
  await host.fire('pick',{id:n})
  await host.fire('announce')
  await sync()
  for(const p of clients) {
    const result=p.page.data.r
    assert.equal(result.sheriff,n)
    assert.deepEqual(result.deaths,n>=12?[n]:[])
    assert.equal(result.role,undefined)
  }
  const expected=['cards',...(n>=12?['guard','wolf']:['wolfFirst']),'witch','seer','election',
    ...(n>=12?['report','seat'+n,'end']:['peace'])]
  assert.deepEqual(host.audio,expected.map(t=>'/audio/'+t+'.m4a'))
  for(const p of guests) assert.equal(p.audio.length,0)
  await host.fire('leave')
  assert.equal(host.page.data.screen,'home')
})
test('lost connection shows a warning and recovers from server without a new seat',async()=>{
  const sim=simulation()
  const {wx,page}=player(sim,1)
  await page.create()
  const api=wx.cloud
  wx.cloud=null
  await page.sync()
  assert.match(page.data.warning,/未同步/)
  wx.cloud=api
  await page.sync()
  assert.equal(page.data.warning,'')
  assert.equal(page.data.r.me,1)
  assert.equal(page.data.filled,1)
})

test('host interruption does not replay stale audio, current prompt can be replayed',async()=>{
  const sim=simulation()
  const {page,audio}=player(sim,1)
  await page.create()
  const code=page.data.r.code
  for(let i=2;i<=9;i++) await sim.run({op:'join',code,id:'join'+i},'p'+i)
  await page.send('start')
  page.onHide()
  page.onShow()
  await page.sync()
  assert.deepEqual(audio,['/audio/cards.m4a'])
  page.replay()
  assert.deepEqual(audio,['/audio/cards.m4a','/audio/cards.m4a'])
})

test('quick sizes match the original decks; custom composition can be reset',async()=>{
  const {page,fire,nodes}=player(simulation(),1)
  await fire('go',{to:'create'})
  for (let n=6;n<=15;n++) {
    await fire('count',{size:n})
    assert.deepEqual(deck(n,page.data.counts),deck(n))
  }
  await fire('count',{size:9})
  await fire('chooseMode',{mode:'custom'})
  await fire('toggleRole',{role:'guard'})
  await fire('toggleRole',{role:'knight'})
  assert.equal(page.data.hasBoth,true)
  await fire('adjustWolf',{delta:-1})
  await fire('toggleRole',{role:'whiteWolfKing'})
  await fire('toggleRole',{role:'wolfKing'})
  assert.equal(page.data.counts.wolf,0)
  assert.equal(page.data.counts.villager,2)
  await fire('count',{size:10})
  assert.equal(page.data.counts.villager,3)
  await fire('toggleRole',{role:'witch'})
  if (render) assert.ok(!nodes().some(x=>x.attr?.['data-key']))
  assert.equal(page.data.hasBoth,false)
  await fire('chooseMode',{mode:'preset'})
  assert.deepEqual(page.data.counts,ui.editor(10).counts)
})

test('custom room in page: king-only pack, knight, no seer/witch, masked until announcement',async()=>{
  const sim=simulation()
  const clients=Array.from({length:6},(_,i)=>player(sim,i+1))
  const host=clients[0]
  const sync=()=>Promise.all(clients.map(p=>p.page.sync()))
  await host.fire('go',{to:'create'})
  await host.fire('count',{size:6})
  await host.fire('chooseMode',{mode:'custom'})
  for (const role of ['whiteWolfKing','wolfKing','seer','witch','knight']) await host.fire('toggleRole',{role})
  await host.fire('create')
  const code=host.page.data.r.code
  assert.equal(host.page.data.r.rules.selfSave,null)
  assert.match(host.page.data.roster,/白狼王 · 狼王/)
  assert.match(host.page.data.roster,/骑士/)
  for(const p of clients.slice(1)) await p.page.send('join',{code})
  await sync()
  await host.fire('start')
  await sync()
  const pack=clients.filter(x=>['whiteWolfKing','wolfKing'].includes(x.page.data.r.role))
  const knight=clients.find(x=>x.page.data.r.role==='knight')
  assert.equal(pack.length,2)
  assert.ok(knight)
  for(const p of clients) {
    await p.fire('reveal');await p.fire('mask');await p.fire('ready')
  }
  await sync()
  const target=knight.page.data.r.me
  assert.equal(knight.page.data.mine,false)
  assert.equal(knight.page.data.r.pack,undefined)
  for(const p of pack) {
    assert.equal(p.page.data.canAct,true)
    assert.deepEqual(p.page.data.r.pack,pack.map(x=>x.page.data.r.me))
    await p.fire('pick',{id:target})
    await p.fire('skill')
    assert.equal(p.page.data.canAct,false)
  }
  sim.advance(45000)
  await sync()
  assert.ok(clients.every(p=>p.page.data.r.phase==='election' && !p.page.data.r.deaths))
  await host.fire('pick',{id:target})
  await host.fire('announce')
  await sync()
  assert.deepEqual(host.page.data.r.deaths,[target])
  assert.deepEqual(host.audio.map(s=>s.split('/').pop()),['cards.m4a','wolfFirst.m4a','dayAfterWolf.m4a','report.m4a','seat'+target+'.m4a','end.m4a'])
})

test('15 seats, two special wolves only, rule visibility follows both roles',async()=>{
  const {page,fire,nodes}=player(simulation(),1)
  await fire('go',{to:'create'})
  await fire('count',{size:15})
  await fire('chooseMode',{mode:'custom'})
  for (let i=0;i<3;i++) await fire('adjustWolf',{delta:-1})
  for (const role of ['wolfKing','whiteWolfKing','knight']) await fire('toggleRole',{role})
  const checkOptions=(witch,both)=>{
    assert.equal(page.data.hasWitch,witch)
    assert.equal(page.data.hasBoth,both)
    if (render) {
      assert.equal(nodes().some(x=>x.attr?.['data-key']==='selfSave'),witch)
      assert.equal(nodes().some(x=>x.attr?.['data-key']==='bothLive'),both)
    }
  }
  checkOptions(true,true)
  await fire('toggleRole',{role:'guard'})
  checkOptions(true,false)
  await fire('toggleRole',{role:'witch'})
  checkOptions(false,false)
  await fire('toggleRole',{role:'guard'})
  checkOptions(false,false)
  await fire('toggleRole',{role:'witch'})
  checkOptions(true,true)
  await fire('setting',{key:'bothLive'},{value:false})
  await fire('create')
  assert.equal(page.data.r.counts.wolf,0)
  assert.equal(page.data.r.rules.bothLive,false)
  assert.equal(deck(15,page.data.r.counts).length,15)
})
