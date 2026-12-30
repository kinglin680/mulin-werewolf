const test = require('node:test')
const assert = require('node:assert/strict')
const { simulation } = require('./room')
const { deck } = require('../cloudfunctions/night/game')
const { tracks } = require('../miniprogram/pages/table/presentation')

async function custom(counts) {
  const sim = simulation()
  const input = { op:'create', n:9, counts, selfSave:false, bothLive:false }
  const {room} = await sim.run(input,'P1')
  const state = () => sim.rows.get(room.code).state
  let seq = 0
  const send = (seat,op='sync',opts={})=>sim.run({
    op,code:room.code,step:state().step,id:'event'+(++seq),...opts
  },'P'+seat)
  for(let seat=2;seat<=9;seat++) {
    const view = await send(seat,'join')
    assert.deepEqual(view.room.counts,room.counts)
    assert.equal(view.room.role,undefined)
  }
  await send(1,'start',{counts:{wolf:8,villager:1}})
  assert.deepEqual([...state().cards].sort(),deck(9,counts).sort())
  for(let seat=1;seat<=9;seat++) await send(seat,'ready')
  const next=async()=>{sim.advance(state().deadline-sim.now());return (await send(1)).room}
  return {send,state,next}
}
for(let bits=0;bits<8;bits++) test('night prompts by actual roles: guard/witch/seer mask '+bits,async()=>{
  const guard=bits&1,witch=(bits>>1)&1,seer=(bits>>2)&1
  const {send,next}=await custom({guard,witch,seer,wolf:2,villager:7-guard-witch-seer})
  const clips=[]
  let r=(await send(1)).room
  assert.equal(r.rules.selfSave,witch ? false:null)
  assert.equal(r.rules.bothLive,guard && witch ? false:null)
  for(let i=0;i<5;i++){
    clips.push(...tracks(r))
    if(r.phase==='election')break
    r=await next()
  }
  assert.deepEqual(clips,[
    ...(guard?['guard','wolf']:['wolfFirst']),
    ...(witch?['witch']:[]),
    ...(seer?[witch?'seer':'seerAfterWolf']:[]),
    seer?'election':witch?'dayAfterWitch':'dayAfterWolf'
  ])
  assert.equal(r.phase,'election')
})
for (const target of ['wolfKing','whiteWolfKing','knight']) test('team visibility and seer inspection of '+target, async()=>{
  const {send,state,next}=await custom({wolf:1,whiteWolfKing:1,wolfKing:1,knight:1,seer:1,villager:4})
  const seat=key=>state().cards.indexOf(key)+1
  const wolfSeats=['wolf','wolfKing','whiteWolfKing'].map(seat).sort((a,b)=>a-b)
  for(const s of wolfSeats){
    const {room}=await send(s)
    assert.deepEqual(room.pack,wolfSeats)
    assert.ok((await send(s,'act',{kind:'bite',target:seat('whiteWolfKing')})).error)
    assert.ok((await send(s,'act',{kind:'bite',target:seat('knight')})).room.submitted)
  }
  assert.ok((await send(seat('knight'),'act',{kind:'bite',target:seat('seer')})).error)
  await next()
  const {room}=await send(seat('seer'),'act',{kind:'inspect',target:seat(target)})
  assert.equal(room.inspection.wolf,target!=='knight')
  assert.equal((await send(seat('wolf'))).room.inspection,undefined)
  await next()
  assert.deepEqual(state().deaths,[seat('knight')])
})
test('reject invalid, unknown, duplicate, mismatched and single-team decks',async()=>{
  const {run}=simulation()
  for(const counts of [null,[],{}, {wolf:2,villager:5},{wolf:6},{knight:1,villager:5},
    {wolf:1,witch:2,villager:3},{wolf:1.5,villager:4.5},{wolf:1,villager:5,mage:0},
    {wolf:2,knight:-1,villager:5},{wolfKing:2,villager:4},{wolf:'1',villager:5}]) {
    assert.ok((await run({op:'create',n:6,counts,selfSave:true,bothLive:true},'P1')).error)
  }
})
