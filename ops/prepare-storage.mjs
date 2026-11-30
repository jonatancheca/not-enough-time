import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const config = join(homedir(), '.config/not-enough-time')
const data = join(homedir(), '.local/share/not-enough-time')
mkdirSync(config, { recursive: true, mode: 0o700 })
mkdirSync(data, { recursive: true, mode: 0o700 })
const key = join(config, 'token.key')
if (!existsSync(key)) {
  if (existsSync(join(data, 'personal.sqlite3'))) throw new Error('Restaura la clave correspondiente a la base existente.')
  writeFileSync(key, randomBytes(32).toString('base64'), { flag: 'wx', mode: 0o600 })
}
