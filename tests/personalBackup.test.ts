import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openPersonalDatabase, sealToken } from '../server/utils/personalDatabase'

const tool = resolve('ops/personal-backup.mjs')
let dir: string
let live: string
let copy: string
let output: string
let key: Buffer
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'net-backup-test-'))
  live = join(dir, 'personal.sqlite3')
  output = join(dir, 'recovered.sqlite3')
  key = randomBytes(32)
  const db = openPersonalDatabase(live)
  for (const id of ['kept', 'deleted', 'reconnected', 'revoked']) {
    db.prepare('INSERT INTO connection(profile,owner,generation,credential) VALUES(?,?,?,?)').run(id, id, id, sealToken(id, key))
    db.prepare('INSERT INTO hidden_video VALUES(?, \'video\', \'discard\')').run(id)
    db.prepare('INSERT INTO cache VALUES(?, ?, \'{}\')').run(id, Date.now())
  }
  db.close()
  copy = join(dir, execFileSync(process.execPath, [tool, 'snapshot', live, dir], { encoding: 'utf8' }).trim())
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('recupera solo generaciones vigentes y respeta revocación y rotación de credenciales', () => {
  const db = openPersonalDatabase(live)
  db.exec('DELETE FROM connection WHERE owner=\'deleted\'; UPDATE connection SET generation=\'nueva\' WHERE owner=\'reconnected\'; UPDATE connection SET credential=NULL WHERE owner=\'revoked\'; UPDATE connection SET credential=\'rotada\' WHERE owner=\'kept\'')
  db.close()
  execFileSync(process.execPath, [tool, 'restore', copy, output, '--current', live])
  const restored = new DatabaseSync(output, { readOnly: true })
  try {
    expect(restored.prepare('SELECT owner, credential FROM connection ORDER BY owner').all()).toEqual([
      { owner: 'kept', credential: 'rotada' }, { owner: 'revoked', credential: null }
    ])
    expect(restored.prepare('SELECT owner FROM cache').all()).toEqual([{ owner: 'kept' }])
    expect(restored.prepare('SELECT owner FROM hidden_video ORDER BY owner').all()).toEqual([{ owner: 'kept' }, { owner: 'revoked' }])
  } finally { restored.close() }
  expect(spawnSync(process.execPath, [tool, 'restore', copy, output, '--current', live]).status).not.toBe(0)
})

it('tras pérdida total exige confirmación y un permiso que Google todavía acepte', () => {
  const confirmations = join(dir, 'confirmed.json')
  writeFileSync(confirmations, JSON.stringify(['kept', 'revoked']))
  writeFileSync(join(dir, 'token.key'), key.toString('base64'))
  writeFileSync(join(dir, 'google.json'), JSON.stringify({ client_id: 'test', client_secret: 'test' }))
  const mock = join(dir, 'verify.mjs')
  writeFileSync(mock, `globalThis.fetch = async (url, { body }) => {
    if (url !== 'https://oauth2.googleapis.com/token') throw Error('unexpected URL')
    if (body.get('refresh_token') === 'kept') return Response.json({ access_token: 'ok' })
    if (body.get('refresh_token') === 'revoked') return Response.json({ error: 'invalid_grant' }, { status: 400 })
    throw Error('unconfirmed profile')
  }`)
  execFileSync(process.execPath, ['--import', pathToFileURL(mock).href, tool, 'restore', copy, output, '--confirmed', confirmations, dir])
  const restored = new DatabaseSync(output, { readOnly: true })
  try {
    expect(restored.prepare('SELECT owner FROM connection').all()).toEqual([{ owner: 'kept' }])
  } finally { restored.close() }
})

it('rechaza copias caducadas, dañadas o usadas como su propia referencia', () => {
  const old = join(dir, 'personal-2000-01-01T00-00-00.000Z.sqlite3')
  copyFileSync(copy, old)
  expect(spawnSync(process.execPath, [tool, 'restore', old, output, '--current', live]).status).not.toBe(0)
  expect(spawnSync(process.execPath, [tool, 'restore', copy, output, '--current', copy]).status).not.toBe(0)
  writeFileSync(copy, 'archivo incompleto')
  expect(spawnSync(process.execPath, [tool, 'restore', copy, output, '--current', live]).status).not.toBe(0)
  expect(existsSync(output)).toBe(false)
})
