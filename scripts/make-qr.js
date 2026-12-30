#!/usr/bin/env node
'use strict'
const fs = require('fs')
const path = require('path')
const QR = require('../web/qr')

const input = (process.argv[2] || '').trim()
if (!/^https?:\/\/.+/i.test(input)) {
  console.error('用法：node scripts/make-qr.js <你的永久网址>')
  process.exit(1)
}

const targetUrl = input.replace(/\/+$/, '') + '/?auto=1'
const matrix = QR.buildMatrix(targetUrl)
if (!matrix) {
  console.error('网址过长，无法生成二维码（请控制在 100 字符以内）')
  process.exit(1)
}

const n = matrix.length
const quiet = 4
const total = n + quiet * 2
const qrSize = 560
const cell = qrSize / total
const qrX = (760 - qrSize) / 2
const qrY = 200

let rects = ''
for (let r = 0; r < n; r++) {
  for (let c = 0; c < n; c++) {
    if (matrix[r][c]) {
      const x = (qrX + (c + quiet) * cell).toFixed(2)
      const y = (qrY + (r + quiet) * cell).toFixed(2)
      const w = (cell + 0.08).toFixed(2)
      rects += `<rect x="${x}" y="${y}" width="${w}" height="${w}"/>`
    }
  }
}

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const posterSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="760" height="940" viewBox="0 0 760 940">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#17313d"/>
      <stop offset="100%" stop-color="#0c1821"/>
    </linearGradient>
  </defs>
  <rect width="760" height="940" rx="36" fill="url(#bg)"/>
  <rect x="20" y="20" width="720" height="900" rx="26" fill="none" stroke="#a78857" stroke-width="2" opacity="0.65"/>
  <text x="380" y="96" text-anchor="middle" fill="#f3ecdc" font-family="'Songti SC', 'Noto Serif SC', serif" font-size="56" font-weight="700" letter-spacing="12">暮 林</text>
  <text x="380" y="148" text-anchor="middle" fill="#edc98d" font-family="-apple-system, 'PingFang SC', sans-serif" font-size="24" letter-spacing="3">狼人杀首夜助手 · 扫码直接进入游戏</text>
  <rect x="${qrX - 12}" y="${qrY - 12}" width="${qrSize + 24}" height="${qrSize + 24}" rx="20" fill="#f7f2e7" stroke="#edc98d" stroke-width="4"/>
  <g fill="#0c1821">${rects}</g>
  <text x="380" y="828" text-anchor="middle" fill="#d9e4df" font-family="-apple-system, 'PingFang SC', sans-serif" font-size="22">手机相机或微信扫一扫，自动加入当前房间</text>
  <text x="380" y="870" text-anchor="middle" fill="#8ca4ac" font-family="ui-monospace, Menlo, monospace" font-size="16">${esc(targetUrl)}</text>
</svg>
`

const outPath = path.join(__dirname, '..', '暮林-永久二维码.svg')
fs.writeFileSync(outPath, posterSvg, 'utf8')
console.log(`✅ 永久二维码海报已生成：${outPath}`)
console.log(`   扫码目标：${targetUrl}`)
