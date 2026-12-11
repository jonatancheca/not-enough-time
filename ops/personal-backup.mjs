import { DatabaseSync } from 'node:sqlite'
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { openToken, sealToken } from '../shared/personalToken.ts'

process.umask(0o077)

const week = 7 * 86400_000
const tables = ['connection', 'channel_rule', 'hidden_video', 'cache', 'video_catalog_cache']

function readDatabase(filename) {
  const db = new DatabaseSync(filename, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=10000')
    if (db.prepare('PRAGMA application_id').get().application_id !== 0x4e455431
      || tables.some((table) => !db.prepare('SELECT 1 FROM sqlite_schema WHERE type=\'table\' AND name=?').get(table))) {
      throw new Error('El archivo no pertenece al esquema de Not Enough Time.')
    }
    db.prepare('SELECT profile, owner, generation, credential FROM connection LIMIT 0').all()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function verify(filename) {
  const db = readDatabase(filename)
  try {
    const checks = db.prepare('PRAGMA integrity_check').all()
    if (checks.length !== 1 || checks[0].integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('Falló la comprobación de integridad de la copia.')
    }
  } finally { db.close() }
}

function validateAge(filename) {
  const match = /^personal-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.(\d{3})Z\.sqlite3$/.exec(basename(filename))
  const time = match && Date.parse(match[1] + 'T' + match[2] + ':' + match[3] + ':' + match[4] + '.' + match[5] + 'Z')
  const age = Date.now() - time
  if (!time || age < 0 || age >= week) throw new Error('Nombre o antigüedad de la copia fuera de la ventana de siete días.')
}

function readCurrent(filename, snapshot) {
  const a = statSync(filename, { bigint: true })
  const b = statSync(snapshot, { bigint: true })
  if ((a.dev === b.dev && a.ino === b.ino) || basename(filename) !== 'personal.sqlite3') {
    throw new Error('La referencia debe ser la base activa independiente personal.sqlite3.')
  }
  const db = readDatabase(filename)
  try {
    const rows = db.prepare('SELECT profile, owner, generation, credential FROM connection').all()
    return new Map(rows.map((row) => [row.generation, row]))
  } finally { db.close() }
}

function confirmedProfiles(filename, config) {
  const profiles = JSON.parse(readFileSync(filename, 'utf8'))
  if (!Array.isArray(profiles) || !profiles.every((profile) => typeof profile === 'string')) throw new Error('Lista de perfiles incorrecta.')
  const confirmed = new Set(profiles)
  const key = Buffer.from(readFileSync(join(config, 'token.key'), 'utf8').trim(), 'base64')
  if (key.length !== 32) throw new Error('Clave de recuperación incorrecta.')
  const client = JSON.parse(readFileSync(join(config, 'google.json'), 'utf8'))
  const { client_id, client_secret } = client.web ?? client
  if (!client_id || !client_secret) throw new Error('Cliente OAuth incompleto.')
  return async (row) => {
    if (!confirmed.has(row.profile) || !row.credential) return undefined
    const refresh = openToken(row.credential, key)
    const result = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id, client_secret })
    })
    const reply = await result.json()
    if (result.status === 400 && reply.error === 'invalid_grant') return undefined
    if (!result.ok || !reply.access_token) throw new Error('Google no pudo verificar la autorización. Reintenta la recuperación.')
    return reply.refresh_token ? sealToken(reply.refresh_token, key) : row.credential
  }
}

async function filterProfiles(filename, credentialFor) {
  const db = new DatabaseSync(filename)
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN')
    // A snapshot cannot establish whether a separate write grant is still authorized.
    if (db.prepare('SELECT 1 FROM sqlite_schema WHERE type=? AND name=?').get('table', 'youtube_write_grant')) {
      db.exec('DELETE FROM youtube_write_grant')
    }
    const rows = db.prepare('SELECT profile, owner, generation, credential FROM connection').all()
    for (const row of rows) {
      const credential = await credentialFor(row)
      if (credential === undefined) {
        db.prepare('DELETE FROM connection WHERE owner=?').run(row.owner)
      } else {
        db.prepare('UPDATE connection SET credential=? WHERE owner=?').run(credential, row.owner)
        if (credential === null) {
          for (const table of ['cache', 'video_catalog_cache']) db.prepare('DELETE FROM ' + table + ' WHERE owner=?').run(row.owner)
        }
      }
    }
    const cutoff = Date.now() - 30 * 86400_000
    for (const table of ['cache', 'video_catalog_cache']) db.prepare('DELETE FROM ' + table + ' WHERE updated<=?').run(cutoff)
    db.exec('COMMIT; VACUUM')
    return db.prepare('SELECT COUNT(*) AS count FROM connection').get().count
  } finally { db.close() }
}

async function main([action, input, destination, mode, evidence, config, ...extra]) {
  const snapshot = action === 'snapshot' && !mode
  const current = mode === '--current' && !config
  const confirmed = mode === '--confirmed' && Boolean(config)
  const restore = action === 'restore' && evidence && (current || confirmed)
  if (!input || !destination || extra.length || !(snapshot || restore)) {
    throw new Error('Uso: snapshot BASE DIRECTORIO | restore COPIA ARCHIVO_NUEVO --current BASE_ACTIVA | restore COPIA ARCHIVO_NUEVO --confirmed LISTA_JSON CONFIG')
  }
  let output = resolve(destination)
  let credentialFor
  if (action === 'snapshot') {
    output = join(output, 'personal-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite3')
  } else {
    validateAge(input)
    verify(input)
    if (mode === '--current') {
      const current = readCurrent(evidence, input)
      credentialFor = (row) => {
        const live = current.get(row.generation)
        return live?.profile === row.profile && live.owner === row.owner ? live.credential : undefined
      }
    } else {
      credentialFor = confirmedProfiles(evidence, config)
    }
  }

  if (existsSync(output)) throw new Error('El destino ya existe. Elige un archivo nuevo.')
  const temporary = mkdtempSync(join(dirname(output), '.net-backup-'))
  try {
    const copy = join(temporary, 'copy.sqlite3')
    const source = readDatabase(input)
    try {
      source.prepare('VACUUM INTO ?').run(copy)
    } finally { source.close() }
    const profiles = credentialFor ? await filterProfiles(copy, credentialFor) : undefined
    verify(copy)
    linkSync(copy, output)
    console.log(profiles === undefined ? basename(output) : 'Restauración verificada. Perfiles recuperados: ' + profiles)
  } finally { rmSync(temporary, { recursive: true, force: true }) }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
