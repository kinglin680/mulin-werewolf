const roles = {
  wolf: ['狼人','与同伴确认身份，独立选择一名非狼人。'],
  whiteWolfKing: ['白狼王','与狼队共同选择目标。白天自爆带人由现场处理。'],
  wolfKing: ['狼王','与狼队共同选择目标。出局开枪由现场处理。'],
  knight: ['骑士','首夜无需操作，白天决斗由现场处理。'],
  witch: ['女巫','使用解药、使用毒药或不用药，三选一。'],
  guard: ['守卫','选择一人守护，可自守或空守。'],
  seer: ['预言家','查验其他一名玩家的阵营。'],
  hunter: ['猎人','首夜无需操作，开枪由现场处理。'],
  idiot: ['白痴','首夜无需操作，翻牌由现场处理。'],
  villager: ['村民','首夜无需操作，天亮后参与现场讨论。']
}
const titles = {
  lobby: '等待入座', cards: '查看身份', guard: '守卫请睁眼',
  wolf: '狼人请睁眼', witch: '女巫请睁眼', seer: '预言家请睁眼',
  election: '竞选警长', done: '天亮了'
}
const verbs = { guard: '守护', wolf: '选择', witch: '毒杀', seer: '查验' }
const kinds = { guard: 'protect', wolf: 'bite', witch: 'poison', seer: 'inspect' }
const kings = ['whiteWolfKing','wolfKing']
const gods = ['seer','witch','hunter','guard','idiot','knight']
const rosterOrder = ['wolf', ...kings, 'villager', ...gods]
const sum = (list, counts) => list.reduce((n, key) => n + counts[key], 0)
function preset(n) {
  const counts = { wolf: n < 8 ? 2 : n < 11 ? 3 : n < 14 ? 4 : 5,
    whiteWolfKing: 0, wolfKing: 0, seer: 1, witch: 1, hunter: Number(n >= 8),
    guard: Number(n >= 12), idiot: Number(n === 13 || n === 15), knight: 0 }
  counts.villager = n - counts.wolf - sum(gods, counts)
  return counts
}
function lineup(n, counts = preset(n)) {
  return rosterOrder.filter(k => counts[k]).map(k =>
    (counts[k] > 1 || k === 'wolf' || k === 'villager' ? counts[k] + ' ' : '') + roles[k][0]).join(' · ')
}
function editor(n, counts = preset(n), custom = false) {
  const wolfTotal = counts.wolf + sum(kings, counts)
  const option = key => ({
    key, label: roles[key][0], active: !!counts[key],
    disabled: !counts[key] && !(kings.includes(key) ? counts.wolf : counts.villager)
  })
  return { n, counts, custom, preview: lineup(n, counts), wolfTotal,
    minWolves: Math.max(1, sum(kings, counts)),
    wolfOptions: kings.map(option), goodOptions: gods.map(option),
    hasWitch: !!counts.witch, hasBoth: !!(counts.witch && counts.guard) }
}
function tracks(r) {
  if (!r.host || r.phase === 'lobby') return []
  if (r.phase === 'done') return r.deaths.length ?
    ['report', ...r.deaths.map(s => 'seat' + s), 'end'] : ['peace']
  const counts = r.counts || preset(r.n)
  if (r.phase === 'wolf' && !counts.guard) return ['wolfFirst']
  if (r.phase === 'seer' && !counts.witch) return ['seerAfterWolf']
  if (r.phase === 'election' && !counts.seer) return [counts.witch ? 'dayAfterWitch' : 'dayAfterWolf']
  return [r.phase]
}
function present(r) {
  const lobby = r.phase === 'lobby'
  const playing = !!r.deadline
  const mine = playing && (r.role === r.phase || (r.phase === 'wolf' && !!r.pack))
  const canAct = mine && !r.submitted
  const seats = r.occupied.map((taken, i) => {
    const id = i + 1
    const blocked = (r.pack || []).includes(id) || (r.phase === 'seer' && id === r.me)
    return {
      id, disabled: lobby ? taken : playing ? (!canAct || blocked) : !r.host,
      label: id === r.me ? '我' : lobby ? (taken ? '已入座' : '空位') : blocked ? '同伴' : ''
    }
  })
  return {
    r, seats, mine, canAct, playing, title: titles[r.phase],
    roleName: r.role ? roles[r.role][0] : '', hint: r.role ? roles[r.role][1] : '',
    verb: verbs[r.phase] || '', filled: r.occupied.filter(Boolean).length,
    pack: r.pack ? r.pack.join('、') : '',
    canSave: !!r.bite && (r.me !== r.bite || r.rules.selfSave),
    roster: lineup(r.n, r.counts),
    report: r.deaths && r.deaths.length ? r.deaths.join('、') + ' 号出局' : '平安夜'
  }
}
module.exports = { present, tracks, lineup, kinds, editor, kings, gods }
