import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { authRegister } from '../auth.mjs'

export const ORIGIN = 'https://play-x-studio.pages.dev'
export const NOW = 1_800_000_000_000
const AUTH_SECRET = '0123456789abcdef0123456789abcdef'
const dir = new URL('../../../migrations/app/', import.meta.url)
const migrations = readdirSync(dir)
  .filter((name) => /^\d+.*\.sql$/.test(name))
  .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))

export class FakeD1 {
  db = new DatabaseSync(':memory:')
  version = 0
  constructor(through = Infinity) {
    this.db.exec('PRAGMA foreign_keys = ON')
    this.migrate(through)
  }
  migrate(through = Infinity) {
    for (const name of migrations) {
      const n = parseInt(name, 10)
      if (n <= this.version || n > through) continue
      this.db.exec(readFileSync(new URL(name, dir), 'utf8'))
      this.version = n
    }
  }
  prepare(sql) {
    const bind = (...values) => {
      assert.ok(values.length <= 100, 'D1 매개변수 한도')
      const args = []
      const stmt = this.db.prepare(
        sql.replace(/\?(\d*)/g, (_, i) => {
          args.push(values[i ? Number(i) - 1 : args.length])
          return '?'
        })
      )
      const all = () => {
        const results = stmt.all(...args)
        const meta = this.db.prepare('SELECT changes() AS changes').get()
        return { success: true, results, meta }
      }
      return {
        bind,
        all,
        run: all,
        first: (key) => {
          const row = stmt.get(...args) ?? null
          return key ? (row?.[key] ?? null) : row
        }
      }
    }
    return { bind, all: () => bind().all(), run: () => bind().run(), first: (key) => bind().first(key) }
  }
  async batch(commands) {
    this.db.exec('BEGIN')
    try {
      const out = commands.map((q) => q.all())
      this.db.exec('COMMIT')
      return out
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  rows(table) {
    return this.db.prepare('SELECT * FROM ' + table).all()
  }
}

export class FakeR2 {
  store = new Map()
  async put(key, value, opts = {}) {
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(await value.arrayBuffer())
    this.store.set(key, { bytes, opts })
  }
  async get(key) {
    const entry = this.store.get(key)
    if (!entry) return null
    return { body: entry.bytes, size: entry.bytes.length, httpMetadata: entry.opts.httpMetadata }
  }
  async delete(key) {
    this.store.delete(key)
  }
}

export function cookieFrom(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  const line = list.find((l) => l.startsWith('__Host-px_session='))
  assert.ok(line, '세션 쿠키가 발급되어야 합니다.')
  return line.split(';')[0]
}

export async function createUser(env, { email, name, nickname, roleId = 'member', now = NOW }) {
  const res = await authRegister(
    {
      request: new Request(`${ORIGIN}/api/auth/register`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'PlayX2026!password', name, nickname })
      }),
      env
    },
    { now }
  )
  assert.equal(res.status, 201)
  const { user } = await res.json()
  assert.equal(user.roleId, 'pending')
  if (roleId && roleId !== 'pending') approve(env.APP_DB, user.id, roleId)
  return { user, cookie: cookieFrom(res) }
}

export function setup(t, envOverrides = {}) {
  const db = new FakeD1()
  const bucket = new FakeR2()
  t.after(() => db.db.close())
  const env = {
    AUTH_ENABLED: '1',
    AUTH_SECRET,
    APP_DB: db,
    MEDIA_BUCKET: bucket,
    ...envOverrides
  }
  return { db, bucket, env }
}

export function approve(db, id, role = 'member') {
  db.db.prepare('UPDATE users SET role_id = ? WHERE id = ?').run(role, id)
  if (['moderator', 'super_admin'].includes(role)) {
    db.db.prepare('INSERT INTO admin_profiles(user_id) VALUES (?)').run(id)
  }
}

export async function fixture(t, ...roles) {
  const { db, env } = setup(t)
  const users = []
  for (const [i, roleId] of roles.entries()) {
    users.push(await createUser(env, { email: `test${i}@school.kr`, name: `교사${i}`, roleId }))
  }
  async function call(handler, index, path, method = 'GET', body, params = {}, now = NOW, extra = {}) {
    const request = new Request(ORIGIN + '/api/' + path, {
      method,
      body: JSON.stringify(body),
      headers: { Origin: ORIGIN, Cookie: users[index]?.cookie ?? '', 'Content-Type': 'application/json', ...extra }
    })
    const res = await handler(
      { request, env, params },
      {
        now,
        onError: (err) => {
          throw err
        }
      }
    )
    return { status: res.status, ...(await res.json()) }
  }
  return { db, env, users, call }
}
