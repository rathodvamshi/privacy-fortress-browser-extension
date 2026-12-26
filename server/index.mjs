import dns from 'node:dns'
import http from 'node:http'
import { MongoClient } from 'mongodb'

const PORT = Number(process.env.PORT || 8787)
const MONGODB_URI = process.env.MONGODB_URI || ''
const DB_NAME = process.env.DB_NAME || 'privacy_fortress'
const TTL_MS = Math.max(1, Number(process.env.SESSION_TTL_MINUTES || 30)) * 60 * 1000
const ALLOWED_AI = new Set(['chatgpt', 'claude', 'gemini', 'perplexity', 'copilot'])

if (!MONGODB_URI) {
  console.error('Missing MONGODB_URI in server/.env')
  process.exit(1)
}

const client = new MongoClient(MONGODB_URI, {
  serverSelectionTimeoutMS: 8000,
  maxPoolSize: 10
})

let db
const indexed = new Set()

function colName(ai) {
  return 'pf_' + ai
}

async function getCollection(ai) {
  const name = colName(ai)
  const col = db.collection(name)
  if (!indexed.has(name)) {
    // Compound unique index: User -> Account -> Scope (global|session) -> SessionHash
    await col.createIndex(
      { userId: 1, accountHash: 1, scope: 1, sessionHash: 1 },
      { unique: true, name: 'vault_key_unique' }
    )
    // Sliding TTL index: MongoDB auto-deletes session docs once expiresAt is reached
    await col.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'session_ttl' }
    )
    indexed.add(name)
  }
  return col
}

function send(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization'
  })
  res.end(JSON.stringify(data))
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 2_000_000) throw new Error('Payload too large')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function validId(s, min = 1, max = 128) {
  return typeof s === 'string' && s.length >= min && s.length <= max && /^[\w.:-]+$/.test(s)
}

function validateBase(body) {
  const { userId, ai, accountHash } = body
  if (!validId(userId, 2, 128)) return 'Invalid userId'
  if (ai !== undefined && !ALLOWED_AI.has(ai)) return 'Unsupported AI platform'
  if (!validId(accountHash, 2, 128)) return 'Invalid accountHash'
  return null
}

function logSync(msg) {
  console.log(`[${new Date().toISOString()}] [SYNC] ${msg}`)
}
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})
  const url = new URL(req.url || '/', `http://localhost:${PORT}`)

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      await db.command({ ping: 1 })
      logSync('HEALTH ok')
      return send(res, 200, { ok: true, db: DB_NAME, ttlMinutes: TTL_MS / 60000 })
    }

    if (req.method !== 'POST') {
      logSync(`404 ${req.method} ${url.pathname}`)
      return send(res, 404, { error: 'Not found' })
    }
    const body = await readJson(req)
    const err = validateBase(body)
    if (err) {
      logSync(`400 ${url.pathname} ${err}`)
      return send(res, 400, { error: err })
    }

    const { userId, ai, accountHash, scope, sessionHash, salt, iv, ciphertext } = body

    // Delete ALL vault docs for this account across every AI collection
    if (url.pathname === '/vault/delete-account') {
      let total = 0
      for (const name of ALLOWED_AI) {
        const del = await db.collection(colName(name)).deleteMany({ userId, accountHash })
        total += del.deletedCount || 0
      }
      logSync(`DELETE_ACCOUNT total=${total}`)
      return send(res, 200, { ok: true, deletedCount: total })
    }

    if (!ALLOWED_AI.has(ai)) return send(res, 400, { error: 'Unsupported AI platform' })
    const col = await getCollection(ai)

    // Store encrypted blob (zero server-side decryption!)
    if (url.pathname === '/vault/put') {
      if (scope !== 'session' && scope !== 'global') {
        return send(res, 400, { error: 'scope must be session or global' })
      }
      if (scope === 'session' && !validId(sessionHash, 2, 128)) {
        return send(res, 400, { error: 'sessionHash required for session scope' })
      }
      if (typeof iv !== 'string' || typeof ciphertext !== 'string' || !iv || !ciphertext) {
        return send(res, 400, { error: 'Encrypted iv and ciphertext are required' })
      }

      const now = new Date()
      const filter = {
        userId,
        accountHash,
        scope,
        sessionHash: scope === 'session' ? sessionHash : null
      }
      const update = {
        $set: {
          iv,
          ciphertext,
          salt: typeof salt === 'string' ? salt : null,
          updatedAt: now,
          ...(scope === 'session' ? { expiresAt: new Date(now.getTime() + TTL_MS) } : { expiresAt: null })
        },
        $inc: { rev: 1 },
        $setOnInsert: { createdAt: now }
      }
      const result = await col.findOneAndUpdate(filter, update, {
        upsert: true,
        returnDocument: 'after',
        projection: { rev: 1, updatedAt: 1, expiresAt: 1 }
      })
      logSync(`PUT ${colName(ai)} scope=${scope} rev=${result?.rev ?? 1}`)
      return send(res, 200, { ok: true, collection: colName(ai), ...result })
    }

    // Fetch encrypted session + global blobs (decrypted ONLY in user's browser RAM)
    if (url.pathname === '/vault/get') {
      const queries = [{ userId, accountHash, scope: 'global', sessionHash: null }]
      if (validId(sessionHash, 2, 128)) {
        queries.push({ userId, accountHash, scope: 'session', sessionHash })
      }
      const docs = await col.find(
        { $or: queries },
        { projection: { _id: 0, scope: 1, sessionHash: 1, salt: 1, iv: 1, ciphertext: 1, rev: 1, updatedAt: 1, expiresAt: 1 } }
      ).toArray()
      logSync(`GET ${colName(ai)} found=${docs.length}`)
      return send(res, 200, {
        ok: true,
        global: docs.find(d => d.scope === 'global') || null,
        session: docs.find(d => d.scope === 'session') || null
      })
    }

    // Delete a single session vault or wipe all vaults for this AI + account
    if (url.pathname === '/vault/delete') {
      if (body.wipeAll === true) {
        const del = await col.deleteMany({ userId, accountHash })
        logSync(`WIPE ${colName(ai)} deleted=${del.deletedCount}`)
        return send(res, 200, { ok: true, deletedCount: del.deletedCount })
      }
      if (!validId(sessionHash, 2, 128)) {
        return send(res, 400, { error: 'sessionHash required' })
      }
      const del = await col.deleteOne({ userId, accountHash, scope: 'session', sessionHash })
      logSync(`DEL ${colName(ai)} scope=session deleted=${del.deletedCount}`)
      return send(res, 200, { ok: true, deletedCount: del.deletedCount })
    }

    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    console.error('Vault API error:', e.message)
    return send(res, 500, { error: 'Internal server error' })
  }
})

async function start() {
  try {
    await client.connect()
  } catch (err) {
    if (err?.code === 'ECONNREFUSED' && String(err?.syscall || '').includes('querySrv')) {
      dns.setServers(['8.8.8.8', '1.1.1.1'])
      await client.connect()
    } else {
      throw err
    }
  }
  db = client.db(DB_NAME)
  await db.command({ ping: 1 })
  server.listen(PORT, () => {
    console.log(`Privacy Fortress sync API listening on http://localhost:${PORT} (DB: ${DB_NAME}, TTL: ${TTL_MS / 60000}m)`)
  })
}

start().catch(err => {
  console.error('Failed to connect to MongoDB Atlas:', err.message)
  process.exit(1)
})
