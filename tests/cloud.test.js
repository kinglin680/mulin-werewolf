const {test} = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
function fixture() {
  const rows = new Map()
  let caller, conflict = false
  const rooms = {
    async add({data}) { rows.set(data._id, structuredClone(data)) },
    where(query) {
      const row = rows.get(query._id)
      return {
        limit() { return this },
        async get() { return { data: row ? [structuredClone(row)] : [] } },
        async update({data}) {
          if (conflict) {
            conflict = false
            row.rev++
            row.state.users[1] = 'competitor'
          }
          if (query.rev !== row.rev) return { stats:{updated:0} }
          Object.assign(row,structuredClone(data))
          return {stats:{updated:1}}
        }
      }
    }
  }
  const db = {collection(name){assert.equal(name,'night_rooms');return rooms},command:{set:x=>x}}
  const cloud = {init(){},database:()=>db,getWXContext:()=>({OPENID:caller})}
  const entry = {}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../cloudfunctions/night/index.js'),'utf8'),
    {exports:entry,require:name=>name==='wx-server-sdk'?cloud:require('../cloudfunctions/night/service')})
  return {
    call(user, input){ caller=user;return entry.main(input) },
    compete(){conflict=true},
    fail(){rooms.where=()=>{throw Error('private data')}}
  }
}
test('function uses WeChat identity, retries conflicting seat writes and masks adapter errors',async()=>{
  const f=fixture()
  const created=await f.call('host',{op:'create',n:9,selfSave:true})
  const code=created.room.code
  assert.ok((await f.call(undefined,{op:'sync',code,OPENID:'host'})).error)
  assert.ok((await f.call('guest',{op:'sync',code,uid:'host'})).error)
  f.compete()
  const join=await f.call('guest',{op:'join',code,id:'g1',uid:'host'})
  assert.equal(join.room.me,3)
  assert.equal(join.room.host,false)
  assert.equal((await f.call('competitor',{op:'sync',code})).room.me,2)
  f.fail()
  assert.doesNotMatch((await f.call('guest',{op:'sync',code})).error,/private data/)
})
