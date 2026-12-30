const { present, tracks, editor, kings, gods, kinds } = require('./presentation')
const key = 'night.current'
const initial = {
  screen: 'home', ...editor(9), sizes: [6,7,8,9,10,11,12,13,14,15], selfSave: true, bothLive: true,
  code: '', resume: '', r: null, busy: false, warning: '', remaining: 0,
  selected: -1, visible: false, seen: false, covered: false, audioError: false
}
Page({
  data: { ...initial },
  onLoad() {
    this.setData({ resume: wx.getStorageSync(key) || '' })
    this.shown = true
    this.generation = 0
    this.audio = wx.createInnerAudioContext()
    this.audio.onEnded(() => this.nextTrack())
    this.audio.onError(() => { this.queue = []; this.setData({ audioError: true }) })
  },
  onShow() {
    this.shown = true
    if (this.data.r) {
      this.keepScreen()
      if (this.data.r.phase !== 'done') this.sync()
    }
  },
  onHide() {
    this.shown = false
    this.stopTimers()
    this.audio.stop()
    this.queue = []
    this.setData({ visible: false, covered: !!this.data.r })
  },
  onUnload() {
    this.shown = false
    this.generation++
    this.stopTimers()
    this.audio.destroy()
  },
  stopTimers() {
    clearTimeout(this.poll)
    clearInterval(this.timer)
  },
  keepScreen() {
    const r = this.data.r
    wx.setKeepScreenOn({ keepScreenOn: !!(r && r.host && r.phase !== 'done') })
  },
  play(list) {
    this.audio.stop()
    this.queue = list.slice()
    this.setData({ audioError: false })
    this.nextTrack()
  },
  nextTrack() {
    if (!this.shown || !this.queue.length) return
    this.audio.src = '/audio/' + this.queue.shift() + '.m4a'
    this.audio.play()
  },
  replay() {
    const r = this.data.r
    this.play(r && r.phase !== 'lobby' ? tracks(r) : ['test'])
  },
  go(e) {
    this.audio.stop()
    this.setData({ screen: e.currentTarget.dataset.to, warning: '', code: '' })
  },
  count(e) {
    const n = Number(e.currentTarget.dataset.size)
    if (n === this.data.n || !this.data.sizes.includes(n)) return
    if (!this.data.custom) return this.setData(editor(n))
    const counts = { ...this.data.counts }
    counts.villager += n - this.data.n
    if (counts.villager >= 0 && this.data.wolfTotal < n) {
      return this.setData(editor(n, counts, true))
    }
    wx.showModal({title: '当前阵容超过 ' + n + ' 人', content: '可取消后先减少身份，或改用对应人数的推荐阵容。',
      confirmText: '用推荐', success: res => { if (res.confirm) this.setData(editor(n)) } })
  },
  chooseMode(e) {
    const custom = e.currentTarget.dataset.mode === 'custom'
    if (custom !== this.data.custom) this.setData(editor(this.data.n, undefined, custom))
  },
  adjustWolf(e) {
    const { n, wolfTotal, minWolves } = this.data
    const delta = Number(e.currentTarget.dataset.delta)
    const counts = { ...this.data.counts }
    if (wolfTotal + delta < minWolves || wolfTotal + delta >= n || counts.villager < delta) return
    counts.wolf += delta
    counts.villager -= delta
    this.setData(editor(n, counts, true))
  },
  toggleRole(e) {
    const key = e.currentTarget.dataset.role
    if (!kings.includes(key) && !gods.includes(key)) return
    const counts = { ...this.data.counts }
    const pool = kings.includes(key) ? 'wolf' : 'villager'
    const delta = counts[key] ? -1 : 1
    if (counts[pool] < delta) return
    counts[pool] -= delta
    counts[key] += delta
    this.setData(editor(this.data.n, counts, true))
  },
  setting(e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }) },
  input(e) { this.setData({ code: e.detail.value }) },
  create() {
    const { n, counts, selfSave, bothLive } = this.data
    return this.send('create', { n, counts, selfSave, bothLive })
  },
  join() { return this.send('join', { code: this.data.code }) },
  resume() { return this.send('join', { code: this.data.resume }) },
  sync() { return this.send('sync') },
  ready() { if (this.data.seen) return this.send('ready') },
  copy() { wx.setClipboardData({ data: this.data.r.code }) },
  dismiss() { this.setData({ covered: false }) },
  reveal() { this.setData({ visible: true, seen: true }) },
  mask() { this.setData({ visible: false }) },
  pick(e) {
    const target = Number(e.currentTarget.dataset.id)
    if (this.data.r.phase === 'lobby') return this.send('move', { target })
    this.setData({ selected: this.data.selected === target ? -1 : target })
  },
  prompt(title, content, callback) {
    const r = this.data.r
    wx.showModal({ title, content, confirmText: '确认', confirmColor: '#906028',
      success: res => {
        if (res.confirm && this.data.r && this.data.r.code === r.code && this.data.r.step === r.step) callback()
      }
    })
  },
  start() {
    this.prompt('确认发牌？','发牌后名单和规则将锁定，请所有人先确认座号。', () => this.send('start'))
  },
  skill(e) {
    const { r, selected } = this.data
    const kind = e.currentTarget.dataset.kind || kinds[r.phase]
    const target = kind === 'save' ? r.bite : kind === 'pass' ? null : selected
    const text = kind === 'pass' ? '本轮不使用技能' : (kind === 'save' ? '救助' : this.data.verb) + ' ' + target + ' 号'
    this.prompt(text + '？','提交后不能更改。', () => this.send('act', { kind, target }))
  },
  announce() {
    const target = this.data.selected
    this.prompt(target === 0 ? '确认无人当选？' : '确认 ' + target + ' 号当选？',
      '即将向全员公布首夜结果。确认后无法修改，自动流程随即结束。', () => this.send('announce', { target }))
  },
  leave() {
    if (this.data.r.phase === 'done') return this.reset(true)
    const lobby = this.data.r.phase === 'lobby'
    this.prompt(lobby ? '离开大厅？' : '暂时离开？', lobby ?
      (this.data.r.host ? '房主离开将解散房间。' : '将释放你的座位。') :
      '计时不会暂停，可从首页回到本局。', () => lobby ? this.send('leave') : this.reset(false))
  },
  reset(forget) {
    this.generation++
    this.stopTimers()
    this.audio.stop()
    if (forget) wx.removeStorageSync(key)
    this.setData({ ...initial, seats: [], roleName: '', hint: '', pack: '', report: '',
      resume: wx.getStorageSync(key) || '' })
    this.keepScreen()
  },
  schedule() {
    this.stopTimers()
    const r = this.data.r
    if (!this.shown || !r || r.phase === 'done') return
    if (r.deadline) {
      const update = () => {
        const seconds = Math.max(0, Math.ceil((this.until - Date.now()) / 1000))
        if (seconds !== this.data.remaining) this.setData({ remaining: seconds })
      }
      update()
      this.timer = setInterval(update, 300)
    }
    const delay = r.phase === 'election' ? 3000 : 2000
    this.poll = setTimeout(() => this.sync(), delay)
  },
  display(r) {
    const old = this.data.r
    const changed = !old || old.step !== r.step || old.code !== r.code
    this.until = Date.now() + r.deadline - r.now
    const patch = { ...present(r), screen: 'room', warning: '' }
    if (changed) {
      Object.assign(patch, { visible: false, selected: -1, seen: false })
      wx.setStorageSync(key, r.code)
    }
    if (!this.shown) patch.covered = true
    this.setData(patch)
    if (changed) this.keepScreen()
    if (r.host && this.shown) {
      const announcement = r.code + '/' + r.step
      if (wx.getStorageSync('night.spoken') !== announcement) {
        this.play(tracks(r))
        wx.setStorageSync('night.spoken', announcement)
      }
    }
  },
  async send(op, values = {}) {
    const { r, busy } = this.data
    if (busy || (op === 'sync' && !r)) return
    // Foreground commands supersede a pending read. Never render an older response.
    const tag = ++this.generation
    clearTimeout(this.poll)
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
    if (op !== 'sync') this.setData({ busy: true, warning: '' })
    try {
      if (!wx.cloud) throw Error()
      const reply = await wx.cloud.callFunction({
        name: 'night', data: { op, id, code: r ? r.code : '', step: r ? r.step : 0, ...values }
      })
      if (tag !== this.generation) return
      const result = reply.result
      if (result.error) {
        if (/房间不存在|房间已解散|你不在该房间/.test(result.error) &&
            (r || values.code === this.data.resume)) this.reset(true)
        this.setData({ warning: result.error })
      } else if (result.left) this.reset(true)
      else {
        this.display(result.room)
        if (result.late) wx.showToast({ title: '本轮已截止', icon: 'none' })
      }
    } catch (_) {
      if (tag === this.generation) this.setData({ warning: '暂未同步，请检查网络和云环境后重试。' })
    } finally {
      if (tag === this.generation) {
        this.setData({ busy: false })
        this.schedule()
      }
    }
  }
})
