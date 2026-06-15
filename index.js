require('dotenv').config()
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys')
const { Groq } = require('groq-sdk')
const P = require('pino')
const readline = require('readline')
const fs = require('fs')

const groq = new Groq({ apiKey: process.env.API_KEY_GROQ })
const LIMIT_BLAST = 200
const DB_FILE = 'db.json'

// ── DATABASE ──────────────────────────────
function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({
      blastTerkirim: [],
      blastHarian: { tanggal: '', jumlah: 0 }
    }))
  }
  return JSON.parse(fs.readFileSync(DB_FILE))
}
function saveDB(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db)) }

// ── LIMIT BLAST ───────────────────────────
function sisaLimit(db) {
  const hari = new Date().toLocaleDateString('id-ID')
  if (db.blastHarian.tanggal !== hari) return LIMIT_BLAST
  return LIMIT_BLAST - db.blastHarian.jumlah
}
function tambahCount(db) {
  const hari = new Date().toLocaleDateString('id-ID')
  if (db.blastHarian.tanggal !== hari) db.blastHarian = { tanggal: hari, jumlah: 0 }
  db.blastHarian.jumlah++
}

// ── AI ────────────────────────────────────
async function jawabAI(teks) {
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: 'Kamu asisten jualan online yang ramah dan persuasif. Jawab singkat dan sopan.' },
        { role: 'user', content: teks }
      ],
      temperature: 0.7,
      max_tokens: 300
    })
    return res.choices[0].message.content.trim()
  } catch {
    return '⚠️ Gangguan sesaat, coba lagi ya.'
  }
}

// ── BLAST NOMOR ───────────────────────────
async function blast(sock, nomorList, pesan, db) {
  const terkirimSet = new Set(db.blastTerkirim)
  let ok = 0, gagal = 0, skip = 0

  for (const nomor of nomorList) {
    if (sisaLimit(db) <= 0) { console.log('🚫 Limit habis'); break }
    const bersih = nomor.replace(/\D/g, '')
    if (terkirimSet.has(bersih)) { skip++; continue }
    try {
      await sock.sendMessage(`${bersih}@s.whatsapp.net`, { text: pesan })
      terkirimSet.add(bersih)
      tambahCount(db)
      ok++
      console.log(`✅ ${bersih} (${db.blastHarian.jumlah}/${LIMIT_BLAST})`)
    } catch { gagal++ }
    await new Promise(r => setTimeout(r, 3000))
  }

  db.blastTerkirim = [...terkirimSet]
  saveDB(db)
  return { ok, gagal, skip }
}

// ── BROADCAST GRUP ────────────────────────
async function broadcastGrup(sock, grupList, pesan) {
  let ok = 0, gagal = 0
  for (const id of grupList) {
    try {
      await sock.sendMessage(id, { text: pesan })
      ok++
    } catch { gagal++ }
    await new Promise(r => setTimeout(r, 2000))
  }
  return { ok, gagal }
}

// ── PAIRING CODE ──────────────────────────
async function tanyaNomor() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(r => rl.question('Nomor WA (628xxx): ', a => { rl.close(); r(a.trim()) }))
}

// ── MAIN ──────────────────────────────────
async function mulaiBot() {
  const { state, saveCreds } = await useMultiFileAuthState('sesi')
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version, auth: state,
    printQRInTerminal: false,
    logger: P({ level: 'silent' }),
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 10000,
  })

  if (!sock.authState.creds.registered) {
    const nomor = await tanyaNomor()
    setTimeout(async () => {
      const code = await sock.requestPairingCode(nomor)
      console.log(`\n🔑 PAIRING CODE: ${code}`)
      console.log('Masukkan di WA → Setelan > Perangkat Tertaut > Tautkan dengan Nomor Telepon\n')
    }, 3000)
  }

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'close') {
      const kode = lastDisconnect?.error?.output?.statusCode
      if (kode === DisconnectReason.loggedOut) console.log('🔴 Logout — hapus sesi & ulangi')
      else setTimeout(mulaiBot, 3000)
    }
    if (connection === 'open') console.log('✅ Dulz AI SIAP! Kirim !menu ke WA sendiri')
  })

  sock.ev.on('messages.upsert', async ({ type, messages }) => {
    if (type !== 'notify') return
    const m = messages[0]
    if (!m?.message) return

    const dr = m.key.remoteJid
    const dariku = m.key.fromMe
    const teks = (m.message.conversation || m.message?.extendedTextMessage?.text || '').trim()
    if (!teks) return

    const db = loadDB()

    // ═══════════════════════════
    //   ADMIN (dari WA sendiri)
    // ═══════════════════════════
    if (dariku) {

      // MENU
      if (teks === '!menu') {
        return sock.sendMessage(dr, { text: `📋 *MENU ADMIN*\n\n📤 *BLAST NOMOR:*\n!blast 628x,628y|Pesan\n!blastpromo 628x,628y\n!sisablast\n!resetblast\n\n📢 *BROADCAST GRUP:*\n!listgrup\n!broadcastgrup semua|Pesan\n!broadcastgrup ID1,ID2|Pesan\n!broadcastpromogrup semua\n\n⚙️ *LAINNYA:*\n!promo — lihat template promo` })
      }

      // LIHAT TEMPLATE PROMO
      if (teks === '!promo') {
        return sock.sendMessage(dr, { text: `🎉 *TEMPLATE PROMO*\n\n_Edit sesuai produk kamu:_\n\n🔥 PROMO SPESIAL HARI INI! 🔥\n\n✅ Produk berkualitas\n✅ Harga terjangkau\n✅ Pengiriman cepat\n\nChat sekarang sebelum kehabisan! 📲` })
      }

      // SISA LIMIT
      if (teks === '!sisablast') {
        return sock.sendMessage(dr, { text: `📊 Blast hari ini: ${db.blastHarian.jumlah || 0}/${LIMIT_BLAST}\n🔄 Sisa: ${sisaLimit(db)} nomor` })
      }

      // RESET BLAST
      if (teks === '!resetblast') {
        db.blastTerkirim = []
        db.blastHarian = { tanggal: '', jumlah: 0 }
        saveDB(db)
        return sock.sendMessage(dr, { text: '🔄 Blast direset!' })
      }

      // BLAST NOMOR
      if (teks.startsWith('!blast ')) {
        const [bag1, ...bag2] = teks.replace('!blast ', '').split('|')
        if (!bag2.length) return sock.sendMessage(dr, { text: '❌ Format: !blast 628x,628y|Pesan' })
        const nomorList = bag1.split(',').map(n => n.trim()).filter(Boolean)
        const pesan = bag2.join('|').trim()
        const sisa = sisaLimit(db)
        if (sisa <= 0) return sock.sendMessage(dr, { text: '🚫 Limit blast habis. Coba besok atau !resetblast' })
        await sock.sendMessage(dr, { text: `📤 Blast ke ${Math.min(nomorList.length, sisa)} nomor...` })
        const h = await blast(sock, nomorList.slice(0, sisa), pesan, db)
        return sock.sendMessage(dr, { text: `✅ Selesai!\n✔️ ${h.ok} terkirim\n❌ ${h.gagal} gagal\n⏭️ ${h.skip} skip\n📊 Sisa: ${sisaLimit(db)}/${LIMIT_BLAST}` })
      }

      // BLAST PROMO
      if (teks.startsWith('!blastpromo')) {
        const nomorList = teks.replace('!blastpromo', '').trim().split(',').map(n => n.trim()).filter(Boolean)
        const sisa = sisaLimit(db)
        if (sisa <= 0) return sock.sendMessage(dr, { text: '🚫 Limit blast habis.' })
        const pesan = `🔥 PROMO SPESIAL HARI INI! 🔥\n\n✅ Produk berkualitas\n✅ Harga terjangkau\n✅ Pengiriman cepat\n\nChat sekarang sebelum kehabisan! 📲`
        await sock.sendMessage(dr, { text: `📤 Blast promo ke ${Math.min(nomorList.length, sisa)} nomor...` })
        const h = await blast(sock, nomorList.slice(0, sisa), pesan, db)
        return sock.sendMessage(dr, { text: `✅ Selesai!\n✔️ ${h.ok} terkirim\n❌ ${h.gagal} gagal\n⏭️ ${h.skip} skip\n📊 Sisa: ${sisaLimit(db)}/${LIMIT_BLAST}` })
      }

      // LIST GRUP
      if (teks === '!listgrup') {
        const semua = await sock.groupFetchAllParticipating()
        const arr = Object.entries(semua)
        if (!arr.length) return sock.sendMessage(dr, { text: '❌ Bot belum masuk grup.' })
        let info = `👥 *${arr.length} GRUP*\n\n`
        arr.forEach(([id, g], i) => {
          info += `${i + 1}. *${g.subject}*\n\`${id}\`\n\n`
        })
        return sock.sendMessage(dr, { text: info })
      }

      // BROADCAST GRUP
      if (teks.startsWith('!broadcastgrup')) {
        const [target, ...pesanArr] = teks.replace('!broadcastgrup', '').trim().split('|')
        if (!pesanArr.length) return sock.sendMessage(dr, { text: '❌ Format: !broadcastgrup semua|Pesan\natau !broadcastgrup ID1,ID2|Pesan' })
        const pesan = pesanArr.join('|').trim()
        let grupList = []
        if (target.trim() === 'semua') {
          const semua = await sock.groupFetchAllParticipating()
          grupList = Object.keys(semua)
        } else {
          grupList = target.split(',').map(g => g.trim()).filter(Boolean)
        }
        await sock.sendMessage(dr, { text: `📢 Broadcast ke ${grupList.length} grup...` })
        const h = await broadcastGrup(sock, grupList, pesan)
        return sock.sendMessage(dr, { text: `✅ Selesai!\n✔️ ${h.ok} berhasil\n❌ ${h.gagal} gagal` })
      }

      // BROADCAST PROMO GRUP
      if (teks.startsWith('!broadcastpromogrup')) {
        const target = teks.replace('!broadcastpromogrup', '').trim()
        let grupList = []
        if (!target || target === 'semua') {
          const semua = await sock.groupFetchAllParticipating()
          grupList = Object.keys(semua)
        } else {
          grupList = target.split(',').map(g => g.trim()).filter(Boolean)
        }
        const pesan = `🔥 PROMO SPESIAL HARI INI! 🔥\n\n✅ Produk berkualitas\n✅ Harga terjangkah\n✅ Pengiriman cepat\n\nChat sekarang sebelum kehabisan! 📲`
        await sock.sendMessage(dr, { text: `📢 Broadcast promo ke ${grupList.length} grup...` })
        const h = await broadcastGrup(sock, grupList, pesan)
        return sock.sendMessage(dr, { text: `✅ Selesai!\n✔️ ${h.ok} berhasil\n❌ ${h.gagal} gagal` })
      }

      return
    }

    // ═══════════════════════════
    //   PELANGGAN
    // ═══════════════════════════
    if (/^(halo|hi|hello|hai|menu|start)$/i.test(teks)) {
      return sock.sendMessage(dr, {
        text: `👋 Halo *${m.pushName || 'Kak'}*!\n\nAda yang bisa dibantu? Langsung tanya aja ya 😊`
      })
    }

    const jawab = await jawabAI(teks)
    await sock.sendMessage(dr, { text: jawab })
  })
}

mulaiBot()