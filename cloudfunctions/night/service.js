'use strict'
const { randomInt } = require('crypto')
const { create, apply, view, tick, getSeat, check, RuleError } = require('./game')

// Each read returns an independent snapshot. Only compare-and-swap can commit it.
// No revision or per-player submission counters are exposed to other players.
function service(store, clock = Date.now) {
  return async function handle(input, uid) {
    try {
      check(typeof uid === 'string' && uid, '微信身份不可用')
      check(input && typeof input.op === 'string', '无效请求')
      if (input.op === 'create') {
        for (let i = 0; i < 8; i++) {
          const now = clock()
          const room = create(String(randomInt(100000, 1000000)), uid, input, now)
          if (await store.insert(room)) return { room: view(room, uid, now) }
        }
        throw new RuleError('请重试建房')
      }
      const code = input.code
      check(typeof code === 'string' && /^[1-9]\d{5}$/.test(code), '请输入六位房间码')
      for (let attempt = 0; attempt < 24; attempt++) {
        const row = await store.read(code)
        const now = clock()
        check(row && row.state.expires > now && row.state.phase !== 'closed', '房间不存在或已结束')
        const r = row.state
        const seated = !!getSeat(r, uid)
        check(seated || (input.op === 'join' && r.phase === 'lobby'), '你不在该房间')
        if (tick(r, now)) {
          // Commit the time boundary even if the triggering request arrived too late.
          if (await store.swap(code, row.rev, r)) return { room: view(r, uid, now), late: input.op === 'act' }
          continue
        }
        if (input.op === 'sync' || (input.op === 'join' && seated)) return { room: view(r, uid, now) }
        check(typeof input.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(input.id), '请求编号无效')
        const seat = getSeat(r, uid)
        if (seat && r.last && r.last[seat - 1] === input.id) return { room: view(r, uid, now) }
        apply(r, uid, input, now)
        if (!r.last) r.last = Array(r.n).fill(null)
        if (seat) r.last[seat - 1] = null
        if (input.op !== 'leave') r.last[getSeat(r, uid) - 1] = input.id
        if (await store.swap(code, row.rev, r)) {
          return input.op === 'leave' ? { left: true } : { room: view(r, uid, now) }
        }
      }
      throw new RuleError('房间较忙，请重试')
    } catch (err) {
      if (err instanceof RuleError) return { error: err.message }
      throw err
    }
  }
}
module.exports = { service }
