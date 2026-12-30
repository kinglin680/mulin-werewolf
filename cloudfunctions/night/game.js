'use strict'
const { randomInt } = require('crypto')
class RuleError extends Error {}
function check(ok, msg) {
  if (!ok) throw new RuleError(msg)
}
const seconds = { guard: 30, wolf: 45, witch: 30, seer: 30 }
const wolves = ['wolf', 'whiteWolfKing', 'wolfKing']
const special = ['seer', 'witch', 'hunter', 'guard', 'idiot', 'knight']
const keys = [...wolves, ...special, 'villager']
const isWolf = role => wolves.includes(role)
const actionRole = role => isWolf(role) ? 'wolf' : role

function deck(n, counts) {
  check(Number.isInteger(n) && n >= 6 && n <= 15, '请选择 6 至 15 人')
  if (counts !== undefined) {
    check(counts && typeof counts === 'object' && !Array.isArray(counts) &&
      Object.keys(counts).every(k => keys.includes(k)), '阵容包含未知身份')
    const cards = []
    for (const key of keys) {
      const count = counts[key] === undefined ? 0 : counts[key]
      const limit = key === 'wolf' || key === 'villager' ? n : 1
      check(Number.isInteger(count) && count >= 0 && count <= limit, '身份数量无效，特殊身份每种最多一张')
      cards.push(...Array(count).fill(key))
    }
    check(cards.length === n, '身份总数必须与玩家人数相同')
    check(cards.some(isWolf) && cards.some(role => !isWolf(role)), '狼队和好人阵营都需要玩家')
    return cards
  }
  const wolfCount = n < 8 ? 2 : n < 11 ? 3 : n < 14 ? 4 : 5
  const cards = [...Array(wolfCount).fill('wolf'), 'seer', 'witch']
  if (n >= 8) cards.push('hunter')
  if (n >= 12) cards.push('guard')
  if (n === 13 || n === 15) cards.push('idiot')
  return cards.concat(Array(n - cards.length).fill('villager'))
}
function roster(cards) {
  const counts = {}
  for (const role of keys) counts[role] = cards.filter(c => c === role).length
  return counts
}
function deal(n, counts) {
  const cards = deck(n, counts)
  for (let i = n - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards
}
function validSeat(r, seat) {
  return Number.isInteger(seat) && seat >= 1 && seat <= r.n
}
function getSeat(r, uid) {
  return r.users.indexOf(uid) + 1
}
function create(code, uid, input, now) {
  const { n, selfSave, bothLive } = input
  const counts = roster(deck(n, input.counts))
  const together = counts.guard && counts.witch
  check((!counts.witch || typeof selfSave === 'boolean') &&
    (!together || typeof bothLive === 'boolean'), '请选择房间规则')
  const users = Array(n).fill(null)
  users[0] = uid
  return {
    code, n, users, host: uid, counts,
    rules: { selfSave: counts.witch ? selfSave : null, bothLive: together ? bothLive : null },
    phase: 'lobby', ready: [], cards: [], actions: [], deadline: 0, step: 0,
    expires: now + 6 * 3600000
  }
}
function transition(r, phase, now) {
  r.phase = phase
  r.step++
  r.deadline = seconds[phase] ? now + seconds[phase] * 1000 : 0
}
function bite(r) {
  const votes = Array(r.n).fill(0)
  for (const a of r.actions) if (a.kind === 'bite') votes[a.target - 1]++
  const high = Math.max(...votes)
  return high && votes.indexOf(high) === votes.lastIndexOf(high) ? votes.indexOf(high) + 1 : null
}
function settle(r) {
  const target = bite(r)
  const deaths = new Set()
  if (target) {
    const defended = r.actions.some(a => a.kind === 'protect' && a.target === target)
    const saved = r.actions.some(a => a.kind === 'save' && a.target === target)
    if ((!defended && !saved) || (defended && saved && !r.rules.bothLive)) deaths.add(target)
  }
  for (const a of r.actions) if (a.kind === 'poison') deaths.add(a.target)
  return Array.from(deaths).sort((a,b) => a-b)
}
// Only one transition per wake-up: a network gap cannot consume the next role's turn.
function tick(r, now) {
  if (!r.deadline || now < r.deadline) return false
  const order = ['guard', 'wolf', 'witch', 'seer'].filter(role =>
    role === 'wolf' || r.cards.includes(role))
  const next = order[order.indexOf(r.phase) + 1] || 'election'
  if (next === 'election') r.deaths = settle(r)
  transition(r, next, now)
  return true
}
function act(r, seat, input) {
  const { kind, target } = input
  const role = actionRole(r.cards[seat - 1])
  check(role === r.phase && seconds[role], '当前不是你的行动时间')
  check(!r.actions.some(a => a.seat === seat), '本次行动已提交')
  if (kind !== 'pass') {
    check(validSeat(r, target), '请选择有效座位')
    if (role === 'guard') check(kind === 'protect', '请选择守护对象')
    if (role === 'wolf') check(kind === 'bite' && !isWolf(r.cards[target - 1]), '请选择非狼人')
    if (role === 'seer') check(kind === 'inspect' && target !== seat, '请选择其他玩家')
    if (role === 'witch') {
      check(kind === 'save' || kind === 'poison', '请选择药水')
      if (kind === 'save') {
        check(target === bite(r), '只能救今晚被刀的玩家')
        check(target !== seat || r.rules.selfSave, '本局禁止女巫自救')
      }
    }
  }
  r.actions.push({ seat, kind, target: kind === 'pass' ? null : target })
}
// The storage adapter supplies the authenticated uid. A seat sent by the client
// is only a destination for a move or skill, never an actor.
function apply(r, uid, input, now) {
  const seat = getSeat(r, uid)
  const host = uid === r.host
  const { op, target } = input
  if (op === 'join') {
    if (seat) return
    check(r.phase === 'lobby', '房间已经开局')
    const free = r.users.indexOf(null)
    check(free !== -1, '房间已满')
    r.users[free] = uid
    return
  }
  check(seat, '你不在该房间')
  check(input.step === r.step, '阶段已更新，请同步后再试')
  if (op === 'leave' && r.phase === 'lobby') {
    if (host) transition(r, 'closed', now)
    else r.users[seat - 1] = null
  } else if (op === 'move' && r.phase === 'lobby') {
    check(validSeat(r, target) && !r.users[target - 1], '该座位不可选')
    r.users[seat - 1] = null
    r.users[target - 1] = uid
  } else if (op === 'start' && r.phase === 'lobby') {
    check(host && r.users.every(Boolean), '请房主在人齐后发牌')
    r.cards = deal(r.n, r.counts)
    transition(r, 'cards', now)
  } else if (op === 'ready' && r.phase === 'cards') {
    if (!r.ready.includes(seat)) r.ready.push(seat)
    if (r.ready.length === r.n) transition(r, r.cards.includes('guard') ? 'guard' : 'wolf', now)
  } else if (op === 'act') {
    act(r, seat, input)
  } else if (op === 'announce' && r.phase === 'election') {
    check(host, '仅限房主录入')
    check(target === 0 || validSeat(r, target), '请选择警长或无人当选')
    r.sheriff = target
    transition(r, 'done', now)
    r.cards = []
    r.actions = []
    r.ready = []
    r.expires = now + 30 * 60000
  } else throw new RuleError('当前阶段不支持该操作')
}
function view(r, uid, now) {
  const me = getSeat(r, uid)
  check(me, '你不在该房间')
  check(r.phase !== 'closed', '房间已解散')
  const v = {
    code: r.code, n: r.n, me, host: uid === r.host, rules: { ...r.rules },
    phase: r.phase, step: r.step, deadline: r.deadline, now,
    occupied: r.users.map(Boolean), counts: { ...r.counts }
  }
  if (r.phase === 'lobby') return v
  if (r.phase === 'done') return { ...v, sheriff: r.sheriff, deaths: r.deaths.slice() }
  v.role = r.cards[me - 1]
  if (r.phase === 'cards') {
    v.ready = r.ready.includes(me)
    v.count = r.ready.length
  }
  if (isWolf(v.role) && r.phase === 'wolf') {
    v.pack = r.cards.map((x, i) => isWolf(x) ? i + 1 : 0).filter(Boolean)
  }
  if (v.role === 'witch' && r.phase === 'witch') v.bite = bite(r)
  const action = r.actions.find(a => a.seat === me)
  if (actionRole(v.role) === r.phase) v.submitted = !!action
  if (action && action.kind === 'inspect') {
    v.inspection = { seat: action.target, wolf: isWolf(r.cards[action.target - 1]) }
  }
  return v
}
module.exports = { create, apply, view, tick, getSeat, deck, check, RuleError }
