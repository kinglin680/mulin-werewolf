(function (root) {
  'use strict'

  // Minimal ISO/IEC 18004 QR Code encoder (Byte mode, EC Level M, Versions 1-6).
  const VERSIONS = [
    null,
    { size: 21, data: 16, blocks: 1, ec: 10, align: [] },
    { size: 25, data: 28, blocks: 1, ec: 16, align: [6, 18] },
    { size: 29, data: 44, blocks: 1, ec: 26, align: [6, 22] },
    { size: 33, data: 64, blocks: 2, ec: 18, align: [6, 26] },
    { size: 37, data: 86, blocks: 2, ec: 24, align: [6, 30] },
    { size: 41, data: 108, blocks: 4, ec: 16, align: [6, 34] }
  ]

  // GF(256) with primitive polynomial 0x11d
  const EXP = new Uint8Array(512)
  const LOG = new Uint8Array(256)
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]
  }

  function rsGenerator(degree) {
    let poly = [1]
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0)
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j]
        next[j + 1] ^= gfMul(poly[j], EXP[i])
      }
      poly = next
    }
    return poly
  }

  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount)
    const out = data.concat(new Array(ecCount).fill(0))
    for (let i = 0; i < data.length; i++) {
      const factor = out[i]
      if (factor !== 0) {
        for (let j = 0; j < gen.length; j++) {
          out[i + j] ^= gfMul(gen[j], factor)
        }
      }
    }
    return out.slice(data.length)
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str))
    return Array.from(Buffer.from(str, 'utf8'))
  }

  function encodeData(bytes, spec) {
    const bits = []
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
    }
    pushBits(0b0100, 4) // Byte mode
    pushBits(bytes.length, 8)
    for (const b of bytes) pushBits(b, 8)

    const capBits = spec.data * 8
    const term = Math.min(4, capBits - bits.length)
    pushBits(0, term)
    while (bits.length % 8 !== 0) bits.push(0)

    const codewords = []
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
      codewords.push(byte)
    }
    const pad = [0xec, 0x11]
    for (let i = 0; codewords.length < spec.data; i++) codewords.push(pad[i & 1])

    const blockSize = spec.data / spec.blocks
    const dataBlocks = []
    const ecBlocks = []
    for (let b = 0; b < spec.blocks; b++) {
      const slice = codewords.slice(b * blockSize, (b + 1) * blockSize)
      dataBlocks.push(slice)
      ecBlocks.push(rsEncode(slice, spec.ec))
    }

    const interleaved = []
    for (let i = 0; i < blockSize; i++) {
      for (let b = 0; b < spec.blocks; b++) interleaved.push(dataBlocks[b][i])
    }
    for (let i = 0; i < spec.ec; i++) {
      for (let b = 0; b < spec.blocks; b++) interleaved.push(ecBlocks[b][i])
    }
    return interleaved
  }

  function formatBits(mask) {
    // EC level M = 00
    const data = mask & 7
    let rem = data << 10
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10)
    }
    return ((data << 10) | rem) ^ 0x5412
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ]

  function penalty(m) {
    const n = m.length
    let score = 0
    for (let r = 0; r < n; r++) {
      let run = 1
      for (let c = 1; c < n; c++) {
        if (m[r][c] === m[r][c - 1]) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1
      for (let r = 1; r < n; r++) {
        if (m[r][c] === m[r - 1][c]) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = m[r][c]
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3
      }
    }
    return score
  }

  function buildMatrix(text) {
    const bytes = utf8Bytes(text)
    let version = 0
    for (let v = 1; v < VERSIONS.length; v++) {
      if (bytes.length <= VERSIONS[v].data - 2) {
        version = v
        break
      }
    }
    if (!version) return null
    const spec = VERSIONS[version]
    const n = spec.size
    const base = Array.from({ length: n }, () => new Int8Array(n).fill(-1))
    const fixed = Array.from({ length: n }, () => new Uint8Array(n))

    const set = (r, c, val) => {
      if (r < 0 || r >= n || c < 0 || c >= n) return
      base[r][c] = val ? 1 : 0
      fixed[r][c] = 1
    }

    const finder = (tr, tc) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6
          const dark = inBox && (
            r === 0 || r === 6 || c === 0 || c === 6 ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4)
          )
          set(tr + r, tc + c, dark)
        }
      }
    }
    finder(0, 0)
    finder(0, n - 7)
    finder(n - 7, 0)

    // Alignment patterns
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (fixed[r][c]) continue
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
            set(r + dr, c + dc, dark)
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
      set(6, i, i % 2 === 0)
      set(i, 6, i % 2 === 0)
    }

    // Dark module & reserve format info
    set(4 * version + 9, 8, 1)
    for (let i = 0; i < 9; i++) {
      if (!fixed[8][i]) fixed[8][i] = 1
      if (!fixed[i][8]) fixed[i][8] = 1
    }
    for (let i = 0; i < 8; i++) {
      fixed[8][n - 1 - i] = 1
      fixed[n - 1 - i][8] = 1
    }

    const codewords = encodeData(bytes, spec)
    const dataBits = []
    for (const cw of codewords) {
      for (let i = 7; i >= 0; i--) dataBits.push((cw >> i) & 1)
    }

    // Place data bits in zig-zag columns
    let idx = 0
    let upward = true
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5
      for (let step = 0; step < n; step++) {
        const r = upward ? n - 1 - step : step
        for (let offset = 0; offset < 2; offset++) {
          const c = right - offset
          if (!fixed[r][c]) {
            base[r][c] = idx < dataBits.length ? dataBits[idx++] : 0
          }
        }
      }
      upward = !upward
    }

    // Try all 8 masks and pick the lowest penalty
    let best = null
    let bestScore = Infinity
    for (let mask = 0; mask < 8; mask++) {
      const m = base.map((row, r) => row.map((val, c) =>
        fixed[r][c] ? val : (MASKS[mask](r, c) ? val ^ 1 : val)
      ))
      const fmt = formatBits(mask)
      for (let i = 0; i < 6; i++) {
        const bit = (fmt >> (14 - i)) & 1
        m[8][i] = bit
        m[n - 1 - i][8] = bit
      }
      m[8][7] = (fmt >> 8) & 1
      m[8][8] = (fmt >> 7) & 1
      m[7][8] = (fmt >> 6) & 1
      m[n - 7][8] = (fmt >> 8) & 1
      m[8][n - 8] = (fmt >> 7) & 1
      m[8][n - 7] = (fmt >> 6) & 1
      for (let i = 0; i < 6; i++) {
        const bit = (fmt >> (5 - i)) & 1
        m[5 - i][8] = bit
        m[8][n - 6 + i] = bit
      }
      const s = penalty(m)
      if (s < bestScore) {
        bestScore = s
        best = m
      }
    }
    return best
  }

  function toSvg(text, quiet = 4) {
    const m = buildMatrix(text)
    if (!m) return ''
    const n = m.length
    const total = n + quiet * 2
    let d = ''
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (m[r][c]) d += `M${c + quiet},${r + quiet}h1v1h-1z`
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="房间二维码"><rect width="${total}" height="${total}" fill="#f7f2e7"/><path d="${d}" fill="#0c1821"/></svg>`
  }

  const api = { buildMatrix, toSvg }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MulinQR = api
})(typeof window !== 'undefined' ? window : globalThis)
