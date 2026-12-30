'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { service } = require('./cloudfunctions/night/service')

const ROOT = __dirname
const WEB_DIR = path.join(ROOT, 'web')
const AUDIO_DIR = path.join(ROOT, 'miniprogram', 'audio')
const FOREST_SVG = path.join(ROOT, 'miniprogram', 'forest.svg')
const PRESENTATION_JS = path.join(ROOT, 'miniprogram', 'pages', 'table', 'presentation.js')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
}

const clone = value => JSON.parse(JSON.stringify(value))

function memoryStore(clock = Date.now) {
  const map = new Map()
  return {
    async read(code) {
      const row = map.get(code)
      return row ? { rev: row.rev, state: clone(row.state) } : undefined
    },
    async insert(state) {
      if (map.has(state.code)) return false
      map.set(state.code, { rev: 0, createdAt: clock(), state: clone(state) })
      return true
    },
    async swap(code, rev, state) {
      const row = map.get(code)
      if (!row || row.rev !== rev) return false
      map.set(code, { rev: rev + 1, createdAt: row.createdAt, state: clone(state) })
      return true
    },
    activeLobby() {
      const now = clock()
      let latest = null
      for (const row of map.values()) {
        const r = row.state
        if (r.phase !== 'lobby' || r.expires <= now) continue
        const filled = r.users.filter(Boolean).length
        if (filled >= r.n) continue
        if (!latest || row.createdAt >= latest.createdAt) {
          latest = { code: r.code, filled, n: r.n, createdAt: row.createdAt }
        }
      }
      return latest ? { code: latest.code, filled: latest.filled, n: latest.n } : null
    },
    prune() {
      const now = clock()
      for (const [code, row] of map.entries()) {
        if (row.state.expires <= now || row.state.phase === 'closed') map.delete(code)
      }
    },
    size() {
      return map.size
    }
  }
}

function getLanAddresses() {
  const nets = os.networkInterfaces()
  const list = []
  for (const name of Object.keys(nets)) {
    for (const info of nets[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        list.push(info.address)
      }
    }
  }
  return list
}

function readJsonBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on('data', chunk => {
      total += chunk.length
      if (total > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch (_) {
        reject(Object.assign(new Error('JSON 格式无效'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

function serveFile(req, res, filePath, cacheControl = 'public, max-age=300') {
  let stat
  try {
    stat = fs.statSync(filePath)
    if (!stat.isFile()) throw new Error('not file')
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME[ext] || 'application/octet-stream'
  const size = stat.size
  const range = req.headers.range

  // Support HTTP Range requests (required by iOS Safari for m4a audio playback).
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` })
      res.end()
      return
    }
    const start = match[1] ? Number(match[1]) : 0
    const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` })
      res.end()
      return
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Cache-Control': cacheControl
    })
    if (req.method === 'HEAD') return res.end()
    fs.createReadStream(filePath, { start, end }).pipe(res)
    return
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': size,
    'Cache-Control': cacheControl
  })
  if (req.method === 'HEAD') return res.end()
  fs.createReadStream(filePath).pipe(res)
}

function buildPresentationBundle() {
  const source = fs.readFileSync(PRESENTATION_JS, 'utf8')
  return `(function(root){\nconst module = { exports: {} };\nconst exports = module.exports;\n${source}\nroot.MulinPresentation = module.exports;\n})(window);\n`
}

function createServer(options = {}) {
  const clock = options.clock || Date.now
  const store = options.store || memoryStore(clock)
  const run = service(store, clock)
  const presentationBundle = buildPresentationBundle()

  const pruneTimer = setInterval(() => {
    if (typeof store.prune === 'function') store.prune()
  }, 5 * 60 * 1000)
  pruneTimer.unref()

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true })
    }

    if (req.method === 'GET' && pathname === '/api/info') {
      const addr = server.address()
      const port = addr && typeof addr === 'object' ? addr.port : Number(process.env.PORT || 3000)
      const lanUrls = getLanAddresses().map(ip => `http://${ip}:${port}`)
      const publicUrl = (process.env.PUBLIC_URL || '').replace(/\/+$/, '')
      return sendJson(res, 200, { lanUrls, port, publicUrl })
    }

    if (req.method === 'GET' && pathname === '/api/active-lobby') {
      const lobby = typeof store.activeLobby === 'function' ? store.activeLobby() : null
      return sendJson(res, 200, { lobby })
    }

    if (req.method === 'POST' && pathname === '/api/night') {
      const uid = String(req.headers['x-player-id'] || '').trim()
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(uid)) {
        return sendJson(res, 400, { error: '设备身份标识无效，请刷新页面重试' })
      }
      try {
        const body = await readJsonBody(req)
        const result = await run(body, uid)
        return sendJson(res, 200, result)
      } catch (err) {
        const status = err && err.status ? err.status : 500
        return sendJson(res, status, { error: status === 500 ? '房间服务暂不可用，请稍后重试' : err.message })
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Method Not Allowed')
      return
    }

    if (pathname === '/presentation.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Length': Buffer.byteLength(presentationBundle)
      })
      if (req.method === 'HEAD') return res.end()
      res.end(presentationBundle)
      return
    }

    if (pathname === '/forest.svg') {
      return serveFile(req, res, FOREST_SVG, 'public, max-age=86400')
    }

    if (pathname.startsWith('/audio/')) {
      const file = path.basename(pathname)
      if (!/^[a-zA-Z0-9_-]+\.m4a$/.test(file)) {
        res.writeHead(404)
        res.end('Not Found')
        return
      }
      return serveFile(req, res, path.join(AUDIO_DIR, file), 'public, max-age=86400')
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
    const resolved = path.resolve(WEB_DIR, rel)
    if (!resolved.startsWith(WEB_DIR + path.sep) && resolved !== WEB_DIR) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }
    const cache = rel.endsWith('.html') || rel.endsWith('.js') || rel.endsWith('.css')
      ? 'no-cache'
      : 'public, max-age=3600'
    return serveFile(req, res, resolved, cache)
  })

  server.on('close', () => clearInterval(pruneTimer))
  return { server, store }
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '0.0.0.0'
  const { server } = createServer()
  server.listen(port, host, () => {
    const lan = getLanAddresses()
    console.log('\n🌲 暮林 · 狼人杀首夜助手（全平台手机网页版）已启动\n')
    console.log(`  本机访问：http://localhost:${port}`)
    if (lan.length) {
      console.log('  同 Wi-Fi / 热点手机扫码或访问：')
      for (const ip of lan) console.log(`    http://${ip}:${port}`)
    }
    console.log('\n  按 Ctrl+C 停止服务。\n')
  })
}

module.exports = { createServer, memoryStore, getLanAddresses }
