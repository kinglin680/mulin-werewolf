const { service } = require('../cloudfunctions/night/service')
function simulation() {
  let time = 10000
  const rows = new Map()
  const run = service({
    async read(code) { return structuredClone(rows.get(code)) },
    async insert(state) {
      if (rows.has(state.code)) return false
      rows.set(state.code, { rev: 0, state })
      return true
    },
    async swap(code, rev, state) {
      if (rows.get(code).rev !== rev) return false
      rows.set(code, { rev: rev + 1, state })
      return true
    }
  }, () => time)
  return { run, rows, now: () => time, advance(ms) { time += ms } }
}
module.exports = { simulation }
