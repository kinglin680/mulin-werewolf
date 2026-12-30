const { test } = require('node:test')
const assert = require('node:assert/strict')
const { simulation } = require('./room')
const { deck } = require('../cloudfunctions/night/game')
const { lineup, present, tracks } = require('../miniprogram/pages/table/presentation')

const id = i => 'account_' + i
async function setup(n = 12, selfSave = true, bothLive = true, fixed = true) {
  const sim = simulation()
  const code = (await sim.run({ op:'create', n, selfSave, bothLive }, id(1))).room.code
  const state = () => sim.rows.get(code).state
  let counter = 0
  const send = async (seat, op = 'sync', fields = {}) =>
    sim.run({ op, code, step:state().step, id:'m' + (++counter), ...fields }, id(seat))
  const all = op => Promise.all(Array.from({ length:n }, (_,i) => send(i+1, op)))
  const next = async () => {
    sim.advance(state().deadline - sim.now())
    return (await send(1)).room
  }
  const start = async () => {
    const joined = await all('join')
    assert.equal(new Set(joined.map(x=>x.room.me)).size,n)
    assert.equal((await send(1,'start')).room.phase,'cards')
    // Deterministic seats only for role-specific fixtures. The production deal is unmodified.
    if (fixed) state().cards = deck(n)
    const ready = await all('ready')
    assert.ok(ready.every(x=>x.room))
    assert.equal(state().phase,n>=12?'guard':'wolf')
  }
  const act = (seat, kind, target) => send(seat,'act',{kind,target})
  return { sim, code, send, all, next, start, state, act }
}

for (let n = 6; n <= 15; n++) test(n + ' seats: parallel enter, real deal, timeouts, offline election, finish',async () => {
  const { start, state, send, all, next } = await setup(n,true,true,false)
  await start()
  const r = state()
  assert.deepEqual(r.cards.slice().sort(),deck(n).sort())
  assert.equal(r.cards.length,n)
  assert.equal(r.rules.bothLive,n>=12 ? true : null)
  assert.equal(r.cards.filter(x=>x==='wolf').length, [2,2,3,3,3,4,4,4,5,5][n-6])
  assert.equal(lineup(n).includes('守卫'),n>=12)
  assert.equal(lineup(n).includes('白痴'),n===13 || n===15)
  for (const [i,res] of (await all('sync')).entries()) {
    assert.equal(res.room.role, r.cards[i])
    assert.equal(res.room.host,i===0)
    assert.doesNotMatch(JSON.stringify(res.room),/account_|"cards"|"actions"|"users"/)
    if (i) assert.deepEqual(tracks(res.room),[])
  }
  if(n>=12) assert.equal((await next()).phase,'wolf')
  assert.equal(state().deadline - (await send(1)).room.now,45000)
  assert.equal((await next()).phase,'witch')
  assert.equal((await next()).phase,'seer')
  assert.equal((await next()).phase,'election')
  assert.ok((await send(2,'announce',{target:2})).error)
  for(const result of await all('sync')) assert.ok(!('deaths' in result.room))
  const result = await send(1,'announce',{target:0})
  assert.deepEqual(result.room.deaths,[])
  assert.deepEqual(tracks(result.room),['peace'])
  assert.equal(result.room.sheriff,0)
  assert.ok((await send(1,'announce',{target:3})).error)
  for(const result of await all('sync')) {
    assert.equal(result.room.phase,'done')
    assert.ok(!('role' in result.room))
  }
  assert.deepEqual(state().actions,[])
  assert.deepEqual(state().cards,[])
})
test('only enrolled accounts see a room, seating, leave, reconnect, lock and expiry',async ()=>{
  const {send,sim,state}=await setup(6)
  assert.ok((await send(2)).error)
  assert.equal((await send(2,'join')).room.me,2)
  assert.equal((await send(2,'move',{target:6})).room.me,6)
  assert.equal((await send(2,'join')).room.me,6)
  assert.ok((await send(1,'move',{target:6})).error)
  assert.ok((await send(1,'start')).error)
  assert.equal((await send(2,'leave')).left,true)
  assert.ok((await send(2)).error)
  for(let i=2;i<=6;i++) await send(i,'join')
  assert.ok((await send(7,'join')).error)
  assert.ok((await send(2,'start')).error)
  const first = (await send(1,'start')).room
  assert.equal((await send(1,'join')).room.role,first.role)
  assert.ok((await send(1,'move',{target:4})).error)
  assert.ok((await send(1,'leave')).error)
  assert.equal(state().phase,'cards')
  sim.advance(21600000)
  assert.ok((await send(1)).error)
})
test('host closes lobby, rooms keep separate rule settings',async ()=>{
  const {sim,send,state}=await setup(12,true,false)
  const other = await sim.run({op:'create',n:12,selfSave:false,bothLive:true},id(2))
  assert.notDeepEqual(other.room.rules,state().rules)
  assert.ok((await sim.run({op:'sync', code:other.room.code},id(1))).error)
  await send(2,'join')
  await send(1,'leave')
  assert.ok((await send(2)).error)
})
// 12-player fixture: 1-4 wolves, 5 seer, 6 witch, 7 hunter, 8 guard
for (const selfSave of [true,false]) for (const bothLive of [true,false]) {
  test('witch bitten and guarded, selfSave='+selfSave+', bothLive='+bothLive,async ()=>{
    const {start,send,act,next,state}=await setup(12,selfSave,bothLive)
    await start()
    assert.ok((await act(8,'protect',6)).room)
    await next()
    assert.deepEqual((await send(1)).room.pack,[1,2,3,4])
    assert.ok((await act(1,'bite',2)).error)
    await act(1,'bite',6)
    await next()
    const v = (await send(6)).room
    assert.equal(v.bite,6)
    assert.equal(present(v).canSave,selfSave)
    assert.equal((await send(2)).room.bite,undefined)
    const res = await act(6,'save',6)
    assert.equal(!!res.room,selfSave)
    if(!selfSave) {
      assert.equal((await send(6)).room.submitted,false)
      await act(6,'pass')
    }
    assert.ok((await act(6,'poison',9)).error)
    await next()
    assert.ok((await act(5,'inspect',5)).error)
    const inspected = await act(5,'inspect',1)
    assert.deepEqual(inspected.room.inspection,{seat:1,wolf:true})
    assert.equal((await send(1)).room.inspection,undefined)
    await next()
    assert.deepEqual(state().deaths,selfSave && !bothLive ? [6] : [])
  })
}
for (const [name,guard,votes,med,target,expected] of [
  ['tie no kill',0,[9,10],'pass',null,[]],
  ['poison overrides guard',8,[9,9,11],'poison',8,[8,9]],
  ['bite plus poison deduplicated',0,[7],'poison',7,[7]],
  ['guard alone',9,[9],'pass',null,[]],
  ['can save another when self save disabled',0,[9],'save',9,[]],
  ['bite alone',10,[9],'pass',null,[9]]
]) test(name,async()=>{
  const {start,act,next,send}=await setup(12,false,false)
  await start()
  if(guard) await act(8,'protect',guard)
  await next()
  await Promise.all(votes.map((t,i)=>act(i+1,'bite',t)))
  await next()
  assert.ok((await act(6,med,target)).room)
  await next();await next()
  const v=(await send(1,'announce',{target:9})).room
  assert.deepEqual(v.deaths,expected)
})
test('host and elected sheriff die, no early disclosure, once-only ballot and result',async()=>{
  const {start,act,next,send,state,all}=await setup()
  await start()
  assert.ok((await act(2,'protect',1)).error)
  await next()
  const req = {kind:'bite',target:10,id:'repeated'}
  const votes = await Promise.all(Array.from({length:10},()=>send(2,'act',req)))
  assert.ok(votes.every(x=>x.room.submitted))
  assert.equal(state().actions.length,1)
  assert.ok((await act(2,'bite',11)).error)
  await next()
  await act(6,'poison',1)
  await next(); await next()
  for (const { room } of await all('sync')) {
    assert.equal(room.phase,'election')
    assert.deepEqual(room.occupied,Array(12).fill(true))
    assert.ok(!('deaths' in room) && !('bite' in room))
  }
  const done=await send(1,'announce',{target:10})
  assert.deepEqual(done.room.deaths,[1,10])
  assert.deepEqual(tracks(done.room),['report','seat1','seat10','end'])
})
test('stale requests and long disconnect never skip the next active role', async()=>{
  const {sim,state,start,send}=await setup()
  await start()
  const old=state().step
  sim.advance(90000)
  const res=await send(8,'act',{kind:'protect',target:3})
  assert.ok(res.late)
  assert.equal(state().deadline-sim.now(),45000)
  assert.ok((await send(1,'act',{step:old,kind:'bite',target:5})).error)
  assert.equal(state().actions.length,0)
})
test('invalid room size, rule types, missing identity',async()=>{
  const {run}=simulation()
  for (const data of [{n:5},{n:16},{n:12,bothLive:'false'},{n:7.2}]) {
    assert.ok((await run({op:'create',selfSave:true,...data},id(1))).error)
  }
  assert.ok((await run({op:'create',n:6,selfSave:true},null)).error)
})

test('invalid ballot, role targets and non-room inputs fail without consuming actions',async()=>{
  const {send,sim,start,state,next}=await setup()
  for(const code of [null,'12345',123456,'000000','ABC123']) {
    assert.ok((await sim.run({code,op:'join'},'other')).error)
  }
  await start()
  for(const target of [null,0,'3',1.5,13,-1]) assert.ok((await send(8,'act',{target,kind:'protect'})).error)
  assert.equal(state().actions.length,0)
  for(let i=0;i<4;i++) await next()
  assert.ok((await send(1,'announce',{target:13})).error)
  assert.equal(state().phase,'election')
})
