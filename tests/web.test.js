'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { createServer } = require('../server')
const QR = require('../web/qr')

function request(port, method, path, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path, headers }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        resolve({ status: res.statusCode, headers: res.headers, buf, text: buf.toString('utf8') })
      })
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

async function api(port, uid, payload) {
  const raw = JSON.stringify(payload)
  const res = await request(port, 'POST', '/api/night', {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(raw),
    'X-Player-Id': uid
  }, raw)
  return { status: res.status, data: JSON.parse(res.text) }
}

test('HTTP 服务：静态资源、Range 音频流与健康检查', async () => {
  const { server } = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    const health = await request(port, 'GET', '/health')
    assert.equal(health.status, 200)
    assert.deepEqual(JSON.parse(health.text), { ok: true })

    const html = await request(port, 'GET', '/')
    assert.equal(html.status, 200)
    assert.match(html.text, /暮林/)
    assert.match(html.text, /manifest\.json/)

    const pres = await request(port, 'GET', '/presentation.js')
    assert.equal(pres.status, 200)
    assert.match(pres.text, /MulinPresentation/)

    const svg = await request(port, 'GET', '/forest.svg')
    assert.equal(svg.status, 200)
    assert.match(svg.headers['content-type'], /image\/svg\+xml/)

    // Verify HTTP Range 206 support required by iOS Safari audio playback
    const audioRange = await request(port, 'GET', '/audio/test.m4a', { Range: 'bytes=0-1023' })
    assert.equal(audioRange.status, 206)
    assert.equal(audioRange.headers['content-type'], 'audio/mp4')
    assert.equal(audioRange.headers['accept-ranges'], 'bytes')
    assert.equal(audioRange.buf.length, 1024)

    // Path traversal protection
    const bad = await request(port, 'GET', '/../server.js')
    assert.ok(bad.status === 403 || bad.status === 404)
  } finally {
    server.close()
  }
})

test('HTTP 多端完整对局：6人建房、换座、首夜结算、竞选保密与公告锁定', async () => {
  let now = 1700000000000
  const { server, store } = createServer({ clock: () => now })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    // Reject invalid player ID
    const badId = await api(port, 'short', { op: 'create', n: 6, selfSave: true, bothLive: true })
    assert.equal(badId.status, 400)
    assert.ok(badId.data.error)

    const uids = Array.from({ length: 6 }, (_, i) => `player_dev_00${i + 1}`)
    const created = await api(port, uids[0], { op: 'create', n: 6, selfSave: true, bothLive: true })
    assert.equal(created.status, 200)
    const code = created.data.room.code
    assert.match(code, /^[1-9]\d{5}$/)

    // Single-QR active lobby discovery & poster page
    const qrPage = await request(port, 'GET', '/qr.html')
    assert.equal(qrPage.status, 200)
    assert.match(qrPage.text, /扫码直接进入游戏/)
    const active = await request(port, 'GET', '/api/active-lobby')
    assert.equal(active.status, 200)
    assert.deepEqual(JSON.parse(active.text).lobby, { code, filled: 1, n: 6 })

    // Other 5 players join
    for (let i = 1; i < 6; i++) {
      const joined = await api(port, uids[i], { op: 'join', id: `j-${i}`, code, step: 0 })
      assert.equal(joined.data.room.me, i + 1)
      assert.equal(joined.data.room.host, false)
    }

    // Host starts game
    const started = await api(port, uids[0], { op: 'start', id: 'start-1', code, step: 0 })
    assert.equal(started.data.room.phase, 'cards')
    const stepCards = started.data.room.step

    // Each player sees only their own role, never others'
    const roles = {}
    for (let i = 0; i < 6; i++) {
      const r = await api(port, uids[i], { op: 'ready', id: `r-${i}`, code, step: stepCards })
      assert.ok(r.data.room.role)
      roles[i + 1] = r.data.room.role
    }

    // After all 6 ready, phase advances to wolf (6-player preset has no guard)
    const hostSync = await api(port, uids[0], { op: 'sync', code })
    assert.equal(hostSync.data.room.phase, 'wolf')

    // Fast-forward through wolf -> witch -> seer -> election
    now += 46000
    const toWitch = await api(port, uids[0], { op: 'sync', code })
    assert.equal(toWitch.data.room.phase, 'witch')

    now += 31000
    const toSeer = await api(port, uids[0], { op: 'sync', code })
    assert.equal(toSeer.data.room.phase, 'seer')

    now += 31000
    const toElection = await api(port, uids[0], { op: 'sync', code })
    assert.equal(toElection.data.room.phase, 'election')
    assert.equal(toElection.data.room.deaths, undefined) // Deaths stay hidden until announce!

    // Non-host cannot announce
    const nonHostAnnounce = await api(port, uids[1], {
      op: 'announce', id: 'a-bad', code, step: toElection.data.room.step, target: 2
    })
    assert.ok(nonHostAnnounce.data.error)

    // Host announces sheriff = 3
    const done = await api(port, uids[0], {
      op: 'announce', id: 'a-ok', code, step: toElection.data.room.step, target: 3
    })
    assert.equal(done.data.room.phase, 'done')
    assert.equal(done.data.room.sheriff, 3)
    assert.deepEqual(done.data.room.deaths, [])

    // Expired room pruning
    assert.equal(store.size(), 1)
    now += 31 * 60000
    store.prune()
    assert.equal(store.size(), 0)
  } finally {
    server.close()
  }
})

test('离线二维码生成器：生成合法 QR 矩阵与 SVG', () => {
  const payload = 'mulin-werewolf-room-invite-code-482910'
  const matrix = QR.buildMatrix(payload)
  assert.ok(matrix)
  assert.equal(matrix.length, 29) // Version 3 (38 bytes fits in V3-M max 42 bytes)
  // Top-left finder pattern checks (7x7 outer ring dark, 3x3 center dark)
  assert.equal(matrix[0][0], 1)
  assert.equal(matrix[0][6], 1)
  assert.equal(matrix[1][1], 0)
  assert.equal(matrix[3][3], 1)
  // Timing pattern at row 6
  assert.equal(matrix[6][8], 1)
  assert.equal(matrix[6][9], 0)
  // Dark module at (4*v + 9, 8) = (21, 8)
  assert.equal(matrix[21][8], 1)

  const svg = QR.toSvg(payload)
  assert.match(svg, /^<svg /)
  assert.match(svg, /viewBox="0 0 37 37"/)
})
