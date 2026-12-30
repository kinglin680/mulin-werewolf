'use strict'
const cloud = require('wx-server-sdk')
const { service } = require('./service')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const rooms = db.collection('night_rooms')
const run = service({
  async read(code) {
    const rows = await rooms.where({ _id: code }).limit(1).get()
    return rows.data[0]
  },
  async insert(state) {
    try {
      await rooms.add({ data: { _id: state.code, state, rev: 0, expiresAt: new Date(state.expires) } })
      return true
    } catch (e) {
      if (await this.read(state.code)) return false
      throw e
    }
  },
  async swap(code, rev, state) {
    const res = await rooms.where({ _id: code, rev }).update({ data: {
      rev: rev + 1, state: db.command.set(state), expiresAt: new Date(state.expires)
    } })
    return res.stats.updated === 1
  }
})
exports.main = async event => {
  try {
    return await run(event, cloud.getWXContext().OPENID)
  } catch (_) {
    // Database errors can include private fields. Never forward them to a player.
    return { error: '房间服务暂不可用，请检查环境或稍后重试' }
  }
}
