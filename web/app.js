(function () {
  'use strict'
  const { present, tracks, editor, kings, gods, kinds } = window.MulinPresentation
  const QR = window.MulinQR

  const ROOM_KEY = 'mulin.current'
  const UID_KEY = 'mulin.uid'
  const SPOKEN_KEY = 'mulin.spoken'

  function safeStorageGet(k) {
    try { return localStorage.getItem(k) || '' } catch (_) { return '' }
  }
  function safeStorageSet(k, v) {
    try {
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
    } catch (_) {}
  }

  function getPlayerId() {
    let id = safeStorageGet(UID_KEY)
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
      const rand = () => Math.random().toString(36).slice(2, 10)
      id = 'p_' + Date.now().toString(36) + '_' + rand() + rand()
      safeStorageSet(UID_KEY, id)
    }
    return id
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  const playerId = getPlayerId()
  const initial = () => ({
    screen: 'home',
    ...editor(9),
    sizes: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    selfSave: true,
    bothLive: true,
    code: '',
    resume: safeStorageGet(ROOM_KEY),
    r: null,
    busy: false,
    warning: '',
    remaining: 0,
    selected: -1,
    visible: false,
    seen: false,
    covered: false,
    audioError: false,
    showQr: false,
    lanUrls: []
  })

  const state = initial()
  const appEl = document.getElementById('app')
  const modalRoot = document.getElementById('modal-root')
  const toastEl = document.getElementById('toast')

  let generation = 0
  let pollTimer = null
  let clockTimer = null
  let until = 0
  let toastTimer = null
  let wakeLock = null

  // Single reusable Audio element for iOS Safari unlock compatibility
  const audio = new Audio()
  audio.preload = 'auto'
  let audioQueue = []
  let audioUnlocked = false

  function unlockAudio() {
    if (audioUnlocked) return
    audioUnlocked = true
    try {
      audio.src = '/audio/test.m4a'
      audio.muted = true
      const p = audio.play()
      if (p && typeof p.then === 'function') {
        p.then(() => {
          audio.pause()
          audio.currentTime = 0
          audio.muted = false
        }).catch(() => {
          audio.muted = false
          audioUnlocked = false
        })
      } else {
        audio.muted = false
      }
    } catch (_) {
      audio.muted = false
      audioUnlocked = false
    }
  }

  audio.addEventListener('ended', () => nextTrack())
  audio.addEventListener('error', () => {
    audioQueue = []
    setState({ audioError: true })
  })

  function playTracks(list) {
    audio.pause()
    audio.muted = false
    audioQueue = list.slice()
    setState({ audioError: false })
    nextTrack()
  }

  function nextTrack() {
    if (document.hidden || !audioQueue.length) return
    const name = audioQueue.shift()
    audio.src = '/audio/' + name + '.m4a'
    const p = audio.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        audioQueue = []
        setState({ audioError: true })
      })
    }
  }

  function stopAudio() {
    audioQueue = []
    audio.pause()
  }

  async function updateWakeLock() {
    if (!('wakeLock' in navigator)) return
    const shouldHold = !!(state.r && state.r.host && state.r.phase !== 'done' && !document.hidden)
    try {
      if (shouldHold && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen')
        wakeLock.addEventListener('release', () => { wakeLock = null })
      } else if (!shouldHold && wakeLock) {
        await wakeLock.release()
        wakeLock = null
      }
    } catch (_) {}
  }

  function showToast(msg) {
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200)
  }

  function showModal(title, content, confirmText, onConfirm) {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-action="modal-cancel">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-title">${esc(title)}</div>
          <div class="modal-body">${esc(content)}</div>
          <div class="modal-actions">
            <button class="outline" data-action="modal-cancel">取消</button>
            <button class="primary" data-action="modal-ok">${esc(confirmText || '确认')}</button>
          </div>
        </div>
      </div>`
    const close = () => { modalRoot.innerHTML = '' }
    modalRoot.onclick = e => {
      const btn = e.target.closest('[data-action]')
      if (!btn) return
      const act = btn.dataset.action
      if (act === 'modal-cancel' && (e.target === btn || btn.tagName === 'BUTTON')) {
        close()
      } else if (act === 'modal-ok') {
        close()
        onConfirm()
      }
    }
  }

  function stopTimers() {
    clearTimeout(pollTimer)
    clearInterval(clockTimer)
  }

  function setState(patch) {
    Object.assign(state, patch)
    render()
  }

  function reset(forget) {
    generation++
    stopTimers()
    stopAudio()
    if (forget) safeStorageSet(ROOM_KEY, null)
    const lanUrls = state.lanUrls
    Object.assign(state, initial(), {
      lanUrls,
      resume: safeStorageGet(ROOM_KEY)
    })
    updateWakeLock()
    render()
  }

  function getInviteUrl(code) {
    const loc = window.location
    const isLocal = loc.hostname === 'localhost' || loc.hostname === '127.0.0.1'
    const base = isLocal && state.lanUrls.length ? state.lanUrls[0] : loc.origin
    return `${base}/?room=${code}`
  }

  function schedule() {
    stopTimers()
    const r = state.r
    if (document.hidden || !r || r.phase === 'done') return
    if (r.deadline) {
      const tickClock = () => {
        const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000))
        if (seconds !== state.remaining) {
          state.remaining = seconds
          const el = document.getElementById('clock-val')
          if (el) el.textContent = String(seconds)
          if (seconds === 0) render()
        }
      }
      tickClock()
      clockTimer = setInterval(tickClock, 300)
    }
    const delay = r.phase === 'election' ? 3000 : 2000
    pollTimer = setTimeout(() => send('sync'), delay)
  }

  function display(r) {
    const old = state.r
    const changed = !old || old.step !== r.step || old.code !== r.code
    until = Date.now() + r.deadline - r.now
    const patch = { ...present(r), screen: 'room', warning: '' }
    if (changed) {
      Object.assign(patch, { visible: false, selected: -1, seen: false })
      safeStorageSet(ROOM_KEY, r.code)
      patch.showQr = r.phase === 'lobby' && r.host
    }
    if (document.hidden) patch.covered = true
    setState(patch)
    if (changed) updateWakeLock()
    if (r.host && !document.hidden) {
      const announcement = r.code + '/' + r.step
      if (safeStorageGet(SPOKEN_KEY) !== announcement) {
        const list = tracks(r)
        if (list.length) playTracks(list)
        safeStorageSet(SPOKEN_KEY, announcement)
      }
    }
  }

  async function send(op, values = {}) {
    if (state.busy || (op === 'sync' && !state.r)) return
    const tag = ++generation
    clearTimeout(pollTimer)
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    if (op !== 'sync') setState({ busy: true, warning: '' })
    try {
      const res = await fetch('/api/night', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Player-Id': playerId
        },
        body: JSON.stringify({
          op,
          id,
          code: state.r ? state.r.code : '',
          step: state.r ? state.r.step : 0,
          ...values
        })
      })
      const result = await res.json()
      if (tag !== generation) return
      if (result.error) {
        if (/房间不存在|房间已解散|你不在该房间/.test(result.error) &&
            (state.r || values.code === state.resume)) {
          reset(true)
        }
        setState({ warning: result.error })
      } else if (result.left) {
        reset(true)
      } else {
        display(result.room)
        if (result.late) showToast('本轮已截止')
      }
    } catch (_) {
      if (tag === generation) setState({ warning: '暂未同步，请检查网络后重试。' })
    } finally {
      if (tag === generation) {
        state.busy = false
        render()
        schedule()
      }
    }
  }

  function promptGuard(title, content, cb) {
    const r = state.r
    showModal(title, content, '确认', () => {
      if (state.r && state.r.code === r.code && state.r.step === r.step) cb()
    })
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text)
        showToast(label)
        return
      }
    } catch (_) {}
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
      showToast(label)
    } catch (_) {
      showToast('复制失败，请手动长按复制')
    }
    document.body.removeChild(ta)
  }

  function renderGrid(seats) {
    return `<div class="grid">${seats.map(s => `
      <button class="seat ${state.selected === s.id ? 'chosen' : ''}" data-action="pick" data-id="${s.id}" ${state.busy || s.disabled ? 'disabled' : ''}>
        <span>${s.id}</span>
        ${s.label ? `<span class="seatlabel">${esc(s.label)}</span>` : ''}
      </button>`).join('')}</div>`
  }

  function renderHome() {
    return `
      <div class="hero">
        <img src="/forest.svg" alt="暮林" class="scene">
        <div class="brand">
          <div class="kicker">WOLF NIGHT</div>
          <div class="wordmark">暮林</div>
          <div class="tag">狼人杀 · 首夜助手</div>
        </div>
      </div>
      <div class="welcome">
        <div class="section">围坐一桌，各自入局</div>
        <div class="sub">6–15 人 · 手机扫码即玩 · 首夜语音主持</div>
        <button class="primary" data-action="go" data-to="create">创建房间</button>
        <button class="outline" data-action="go" data-to="join">输入房间码</button>
        ${state.resume ? `<button class="link" data-action="resume" ${state.busy ? 'disabled' : ''}>回到房间 ${esc(state.resume)} →</button>` : ''}
      </div>`
  }

  function renderCreate() {
    return `
      <button class="link back" data-action="go" data-to="home" ${state.busy ? 'disabled' : ''}>‹　返回</button>
      <div class="kicker">01　/　组局</div>
      <div class="heading">创建房间</div>
      <div class="panel setup">
        <div class="row"><span>玩家人数</span><span class="note">含房主 · ${state.n} 人</span></div>
        <div class="grid sizes">${state.sizes.map(sz => `
          <button class="seat ${state.n === sz ? 'chosen' : ''}" data-action="count" data-size="${sz}" ${state.busy ? 'disabled' : ''}>${sz}</button>
        `).join('')}</div>
        <div class="modes">
          <button class="${state.custom ? '' : 'active'}" data-action="mode" data-mode="preset" ${state.busy ? 'disabled' : ''}>推荐阵容</button>
          <button class="${state.custom ? 'active' : ''}" data-action="mode" data-mode="custom" ${state.busy ? 'disabled' : ''}>自定义阵容</button>
        </div>
        ${state.custom ? `
          <div class="row group">
            <div>狼队 · ${state.wolfTotal} 人<div class="note">普通狼人 ${state.counts.wolf} 人</div></div>
            <div class="row">
              <button class="adjust" aria-label="减少狼人" data-action="adjust-wolf" data-delta="-1" ${state.busy || state.wolfTotal <= state.minWolves ? 'disabled' : ''}>−</button>
              <button class="adjust" aria-label="增加狼人" data-action="adjust-wolf" data-delta="1" ${state.busy || !state.counts.villager || state.wolfTotal >= state.n - 1 ? 'disabled' : ''}>＋</button>
            </div>
          </div>
          <div class="options wolves">${state.wolfOptions.map(o => `
            <button class="option ${o.active ? 'chosen' : ''}" data-action="toggle-role" data-role="${o.key}" ${state.busy || o.disabled ? 'disabled' : ''}>${o.active ? '✓ ' : ''}${esc(o.label)}</button>
          `).join('')}</div>
          <div class="note">每名狼王替换一名普通狼人，共同参与夜间投票。</div>
          <div class="row group"><span>好人 · ${state.n - state.wolfTotal} 人</span><span class="note">村民自动补齐 ${state.counts.villager} 人</span></div>
          <div class="options">${state.goodOptions.map(o => `
            <button class="option ${o.active ? 'chosen' : ''}" data-action="toggle-role" data-role="${o.key}" ${state.busy || o.disabled ? 'disabled' : ''}>${o.active ? '✓ ' : ''}${esc(o.label)}</button>
          `).join('')}</div>
          <div class="note">点击增减身份，每种限一张。白天技能由现场处理。</div>
          ${state.wolfTotal * 2 >= state.n ? `<div class="caution">狼队人数已达到或超过好人人数。</div>` : ''}
        ` : ''}
        <div class="summary">${esc(state.preview)}</div>
      </div>
      ${state.hasWitch ? `
        <div class="panel setup">
          <div class="row">
            <div><div>女巫首夜自救</div><div class="note">${state.selfSave ? '允许自救' : '禁止自救'}</div></div>
            <label class="switch">
              <input type="checkbox" data-setting="selfSave" ${state.selfSave ? 'checked' : ''} ${state.busy ? 'disabled' : ''}>
              <span class="slider"></span>
            </label>
          </div>
          ${state.hasBoth ? `
            <div class="row divide">
              <div><div>同守同救时存活</div><div class="note">被刀玩家${state.bothLive ? '存活' : '死亡'}</div></div>
              <label class="switch">
                <input type="checkbox" data-setting="bothLive" ${state.bothLive ? 'checked' : ''} ${state.busy ? 'disabled' : ''}>
                <span class="slider"></span>
              </label>
            </div>` : ''}
        </div>` : ''}
      <button class="primary" data-action="create" ${state.busy ? 'disabled' : ''}>${state.busy ? '创建中…' : `创建 ${state.n} 人房间`}</button>
      <div class="note center">房主手机负责播报，请保持亮屏并打开音量。</div>`
  }

  function renderJoin() {
    return `
      <button class="link back" data-action="go" data-to="home" ${state.busy ? 'disabled' : ''}>‹　返回</button>
      <div class="kicker">01　/　入席</div>
      <div class="heading">加入房间</div>
      <div class="sub">向房主询问六位房间码，或扫描房主屏幕二维码，入房后可调整座位。</div>
      <input id="code-input" class="codeinput" type="tel" inputmode="numeric" maxlength="6" placeholder="000000" value="${esc(state.code)}" autocomplete="one-time-code">
      <button class="primary" data-action="join" ${state.code.length !== 6 || state.busy ? 'disabled' : ''}>${state.busy ? '加入中…' : '加入房间'}</button>`
  }

  function renderRoom() {
    const r = state.r
    const stageKicker = r.phase === 'lobby' ? '准备' : (r.phase === 'done' || r.phase === 'election') ? '首日' : '首夜'
    const inviteUrl = getInviteUrl(r.code)
    let body = ''

    if (r.phase === 'lobby') {
      const qrSvg = state.showQr && QR ? QR.toSvg(inviteUrl) : ''
      body = `
        <div class="panel">
          <div class="row"><span>房间规则</span><span class="note">${state.filled} / ${r.n} 人</span></div>
          <div class="sub">${esc(state.roster)}</div>
          ${r.counts.witch ? `<div class="rule">女巫${r.rules.selfSave ? '可以' : '不可'}自救${r.counts.guard ? `　·　同守同救${r.rules.bothLive ? '存活' : '死亡'}` : ''}</div>` : ''}
          <div class="share-actions" style="margin-top:14px">
            <button class="outline" data-action="toggle-qr">${state.showQr ? '收起二维码' : '扫码邀请好友'}</button>
            <button class="outline" data-action="copy-link">复制入房链接</button>
          </div>
          ${state.showQr ? `
            <div class="share-box">
              <div class="note">其他玩家用手机相机或微信扫码即可加入</div>
              ${qrSvg ? `<div class="qr-wrap">${qrSvg}</div>` : ''}
              <div class="share-url">${esc(inviteUrl)}</div>
            </div>` : ''}
        </div>
        <div class="note">点空位换座，按现场座次入座</div>
        ${renderGrid(state.seats)}
        ${r.host
          ? `<button class="primary" data-action="start" ${state.busy || state.filled !== r.n ? 'disabled' : ''}>${state.filled === r.n ? '锁定座位并发牌' : `还差 ${r.n - state.filled} 人`}</button>`
          : `<div class="sub center">等房主发牌</div>`}`
    } else if (r.phase === 'done') {
      body = `
        <div class="panel result">
          <div class="kicker">首夜公告</div>
          <div class="heading">${esc(state.report)}</div>
          <div>${r.sheriff ? `${r.sheriff} 号当选警长` : '无人当选警长'}</div>
          <div class="sub divide">自动流程已结束。${r.deaths.length ? '请出局玩家接管现场主持。' : '请现场自行安排后续主持。'}</div>
        </div>
        <button class="primary" data-action="leave">返回首页</button>`
    } else {
      if (r.phase === 'cards') {
        body = `
          <div class="identity ${state.visible ? 'revealed' : ''}" data-hold="card">
            <div class="sigil">✦</div>
            <div class="section">${esc(state.visible ? state.roleName : '长按查看身份')}</div>
            <div class="sub">${esc(state.visible ? state.hint : '松手后自动遮盖，请避开他人视线')}</div>
          </div>
          <button class="primary" data-action="ready" ${state.busy || !state.seen || r.ready ? 'disabled' : ''}>${r.ready ? '已确认，请闭眼' : '记住身份，准备入夜'}</button>
          <div class="note center">已确认 ${r.count} / ${r.n} 人 · 全部确认后自动入夜</div>`
      } else if (r.phase === 'election') {
        body = `
          <div class="panel">
            <div class="section">请在现场完成竞选和投票</div>
            <div class="sub">${r.host ? '仅录入最终结果。公布前可重新选择。' : '等待房主录入结果，随后公布首夜死讯。'}</div>
          </div>
          ${r.host ? `
            ${renderGrid(state.seats)}
            <button class="outline ${state.selected === 0 ? 'chosen' : ''}" data-action="pick" data-id="0">无人当选</button>
            <button class="primary" data-action="announce" ${state.busy || state.selected === -1 ? 'disabled' : ''}>确认结果并公布死讯</button>
          ` : ''}`
      } else if (!state.mine) {
        body = `
          <div class="identity waiting">
            <div class="sigil">☾</div>
            <div class="section">请保持闭眼</div>
            <div class="sub">听到自己的身份后再行动</div>
          </div>`
      } else {
        body = `
          <div class="panel">
            ${state.pack ? `<div>狼队座号　${esc(state.pack)}</div>` : ''}
            ${r.phase === 'witch' ? `<div>${r.bite ? `今晚刀口　${r.bite} 号` : '今晚无人被刀'}${r.me === r.bite && !state.canSave ? ' · 禁止自救' : ''}</div>` : ''}
            ${r.inspection ? `<div class="section">${r.inspection.seat} 号是${r.inspection.wolf ? '狼人' : '好人'}</div>` : ''}
            <div class="sub">${esc(r.submitted ? '已提交，请闭眼等待。' : state.hint)}</div>
          </div>
          ${state.canAct ? `
            ${state.canSave ? `<button class="outline" data-action="skill" data-kind="save" ${state.busy || !state.remaining ? 'disabled' : ''}>使用解药救 ${r.bite} 号</button>` : ''}
            <div class="note">${esc(state.verb)}目标</div>
            ${renderGrid(state.seats)}
            <button class="primary" data-action="skill" ${state.selected === -1 || state.busy || !state.remaining ? 'disabled' : ''}>确认${esc(state.verb)}${state.selected > 0 ? ` ${state.selected} 号` : ''}</button>
            <button class="link" data-action="skill" data-kind="pass" ${state.busy || !state.remaining ? 'disabled' : ''}>本轮跳过</button>
          ` : ''}`
      }
      if (r.phase !== 'cards') {
        const inspectHint = state.visible && r.inspection ? ` · ${r.inspection.seat} 号${r.inspection.wolf ? '狼人' : '好人'}` : ''
        body += `<div class="private ${state.visible ? 'revealed' : ''}" data-hold="card">${esc(state.visible ? state.roleName : '长按查看我的身份')}${esc(inspectHint)}</div>`
      }
    }

    return `
      <div class="row top">
        <button class="link" data-action="copy-code">房间 ${esc(r.code)}　复制</button>
        <button class="link muted" data-action="leave" ${state.busy ? 'disabled' : ''}>${r.phase === 'done' ? '返回首页' : '离开'}</button>
      </div>
      <div class="row">
        <div>
          <div class="kicker">${stageKicker}　/　我是 ${r.me} 号${r.host ? ' · 房主' : ''}</div>
          <div class="heading">${esc(state.title)}</div>
        </div>
        ${state.playing ? `<div class="clock"><span id="clock-val">${state.remaining}</span><span class="unit"> 秒</span></div>` : ''}
      </div>
      ${body}
      ${r.host ? `<button class="link" data-action="replay">${r.phase === 'lobby' ? '试播语音（解锁声音）' : '重播当前提示'}</button>` : ''}
      ${state.audioError ? `<div class="notice">语音未自动播放，请检查手机静音键或点击上方「重播当前提示」。</div>` : ''}
      ${state.covered ? `
        <div class="cover">
          <div class="section">已遮盖本局信息</div>
          <div class="sub">防止切换应用时意外暴露底牌</div>
          <button class="primary" data-action="dismiss">返回我的座位</button>
        </div>` : ''}`
  }

  function render() {
    const activeInput = document.activeElement && document.activeElement.id === 'code-input'
    const selStart = activeInput ? document.activeElement.selectionStart : null

    let html = ''
    if (state.screen === 'home') html = renderHome()
    else if (state.screen === 'create') html = renderCreate()
    else if (state.screen === 'join') html = renderJoin()
    else html = renderRoom()

    if (state.warning) {
      html += `<div class="notice" role="alert">${esc(state.warning)}</div>`
    }
    appEl.innerHTML = html

    if (activeInput && state.screen === 'join') {
      const inp = document.getElementById('code-input')
      if (inp) {
        inp.focus()
        if (selStart != null) inp.setSelectionRange(selStart, selStart)
      }
    }
  }

  // Event delegation for clicks
  appEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]')
    if (!btn || btn.disabled) return
    const action = btn.dataset.action

    if (action === 'go') {
      stopAudio()
      setState({ screen: btn.dataset.to, warning: '', code: '' })
    } else if (action === 'count') {
      const n = Number(btn.dataset.size)
      if (n === state.n || !state.sizes.includes(n)) return
      if (!state.custom) return setState(editor(n))
      const counts = { ...state.counts }
      counts.villager += n - state.n
      if (counts.villager >= 0 && state.wolfTotal < n) {
        return setState(editor(n, counts, true))
      }
      showModal(`当前阵容超过 ${n} 人`, '可取消后先减少身份，或改用对应人数的推荐阵容。', '用推荐', () => {
        setState(editor(n))
      })
    } else if (action === 'mode') {
      const custom = btn.dataset.mode === 'custom'
      if (custom !== state.custom) setState(editor(state.n, undefined, custom))
    } else if (action === 'adjust-wolf') {
      const delta = Number(btn.dataset.delta)
      const counts = { ...state.counts }
      if (state.wolfTotal + delta < state.minWolves || state.wolfTotal + delta >= state.n || counts.villager < delta) return
      counts.wolf += delta
      counts.villager -= delta
      setState(editor(state.n, counts, true))
    } else if (action === 'toggle-role') {
      const key = btn.dataset.role
      if (!kings.includes(key) && !gods.includes(key)) return
      const counts = { ...state.counts }
      const pool = kings.includes(key) ? 'wolf' : 'villager'
      const delta = counts[key] ? -1 : 1
      if (counts[pool] < delta) return
      counts[pool] -= delta
      counts[key] += delta
      setState(editor(state.n, counts, true))
    } else if (action === 'create') {
      unlockAudio()
      send('create', { n: state.n, counts: state.counts, selfSave: state.selfSave, bothLive: state.bothLive })
    } else if (action === 'join') {
      send('join', { code: state.code })
    } else if (action === 'resume') {
      send('join', { code: state.resume })
    } else if (action === 'copy-code') {
      copyText(state.r.code, '房间码已复制')
    } else if (action === 'copy-link') {
      copyText(getInviteUrl(state.r.code), '入房链接已复制')
    } else if (action === 'toggle-qr') {
      setState({ showQr: !state.showQr })
    } else if (action === 'replay') {
      unlockAudio()
      const r = state.r
      playTracks(r && r.phase !== 'lobby' ? tracks(r) : ['test'])
    } else if (action === 'pick') {
      const target = Number(btn.dataset.id)
      if (state.r.phase === 'lobby') return send('move', { target })
      setState({ selected: state.selected === target ? -1 : target })
    } else if (action === 'start') {
      unlockAudio()
      promptGuard('确认发牌？', '发牌后名单和规则将锁定，请所有人先确认座号。', () => send('start'))
    } else if (action === 'ready') {
      if (state.seen) send('ready')
    } else if (action === 'skill') {
      const r = state.r
      const kind = btn.dataset.kind || kinds[r.phase]
      const target = kind === 'save' ? r.bite : kind === 'pass' ? null : state.selected
      const text = kind === 'pass' ? '本轮不使用技能' : `${kind === 'save' ? '救助' : state.verb} ${target} 号`
      promptGuard(text + '？', '提交后不能更改。', () => send('act', { kind, target }))
    } else if (action === 'announce') {
      const target = state.selected
      promptGuard(
        target === 0 ? '确认无人当选？' : `确认 ${target} 号当选？`,
        '即将向全员公布首夜结果。确认后无法修改，自动流程随即结束。',
        () => send('announce', { target })
      )
    } else if (action === 'leave') {
      if (state.r.phase === 'done') return reset(true)
      const lobby = state.r.phase === 'lobby'
      promptGuard(
        lobby ? '离开大厅？' : '暂时离开？',
        lobby
          ? (state.r.host ? '房主离开将解散房间。' : '将释放你的座位。')
          : '计时不会暂停，可从首页回到本局。',
        () => (lobby ? send('leave') : reset(false))
      )
    } else if (action === 'dismiss') {
      setState({ covered: false })
    }
  })

  // Switches & room code input
  appEl.addEventListener('change', e => {
    const setting = e.target.dataset && e.target.dataset.setting
    if (setting) setState({ [setting]: e.target.checked })
  })

  appEl.addEventListener('input', e => {
    if (e.target.id === 'code-input') {
      const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
      if (digits !== state.code) setState({ code: digits })
    }
  })

  appEl.addEventListener('keydown', e => {
    if (e.target.id === 'code-input' && e.key === 'Enter' && state.code.length === 6 && !state.busy) {
      send('join', { code: state.code })
    }
  })

  // Touch & pointer hold-to-reveal for identity card
  function revealCard(e) {
    const card = e.target.closest('[data-hold="card"]')
    if (!card) return
    e.preventDefault()
    if (!state.visible || !state.seen) setState({ visible: true, seen: true })
  }

  function hideCard() {
    if (state.visible) setState({ visible: false })
  }

  appEl.addEventListener('pointerdown', revealCard)
  window.addEventListener('pointerup', hideCard)
  window.addEventListener('pointercancel', hideCard)
  appEl.addEventListener('contextmenu', e => {
    if (e.target.closest('[data-hold="card"]')) e.preventDefault()
  })

  // Privacy shield when switching apps or locking screen
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopTimers()
      stopAudio()
      if (state.r) setState({ visible: false, covered: true })
    } else {
      updateWakeLock()
      if (state.r && state.r.phase !== 'done') send('sync')
    }
  })

  // Fetch server LAN info & handle ?room=XXXXXX or ?auto=1 single-QR auto-join
  fetch('/api/info')
    .then(r => r.json())
    .then(info => {
      if (info && Array.isArray(info.lanUrls)) {
        state.lanUrls = info.lanUrls
        if (state.showQr) render()
      }
    })
    .catch(() => {})

  render()

  const params = new URLSearchParams(window.location.search)
  const roomParam = (params.get('room') || '').replace(/\D/g, '').slice(0, 6)
  const autoJoin = params.get('auto') === '1'
  if (roomParam || autoJoin) {
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, '', window.location.pathname)
    }
  }
  if (/^[1-9]\d{5}$/.test(roomParam)) {
    setState({ screen: 'join', code: roomParam })
    send('join', { code: roomParam })
  } else if (autoJoin) {
    if (state.resume) {
      send('join', { code: state.resume })
    } else {
      fetch('/api/active-lobby')
        .then(r => r.json())
        .then(data => {
          if (data && data.lobby && data.lobby.code) {
            setState({ screen: 'join', code: data.lobby.code })
            send('join', { code: data.lobby.code })
          }
        })
        .catch(() => {})
    }
  }
})()
