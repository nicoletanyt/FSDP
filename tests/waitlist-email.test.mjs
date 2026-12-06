import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('waitlist email API authenticates, ignores browser recipients and suppresses stale messages', async () => {
  const source = await readFile('supabase/functions/send-waitlist-email/handler.ts', 'utf8')
  const code = stripTypeScriptTypes(source.replace(/^import .*\n/gm, '')).replaceAll('export ', '')
  const { handleRequest } = new Function('adminClient', 'authenticate', 'gradingHeaders', 'sendStudentEmail',
    `${code}; return { handleRequest };`)(() => {}, () => {}, () => {}, () => {})
  const notice = { id: 'notice1', kind: 'joined', email: 'stored@example.com', student_name: 'Student',
    class_name: 'Adults', centre: 'AMK', starts_at: '2027-01-06T05:00:00Z',
    ends_at: '2027-01-06T06:00:00Z', current_state: true }
  const sent = []
  const outcomes = []
  const deps = {
    headers: () => ({ allowed: true, headers: {} }),
    authenticate: async () => 'owner',
    load: async owner => { assert.equal(owner, 'owner'); return [notice, { ...notice, id: 'stale', current_state: false }] },
    send: async (message, key) => { sent.push({ message, key }); return 'accepted' },
    finish: async (...args) => outcomes.push(args),
  }
  const request = () => new Request('https://example.com', { method: 'POST', body: JSON.stringify({ email: 'forged@example.com' }) })
  assert.equal((await handleRequest(request(), { ...deps, authenticate: async () => null })).status, 401)
  assert.equal(sent.length, 0)
  assert.equal((await handleRequest(new Request('https://example.com'), deps)).status, 405)
  assert.equal((await handleRequest(request(), { ...deps, headers: () => ({ allowed: false, headers: {} }) })).status, 403)
  assert.equal((await handleRequest(request(), deps)).status, 200)
  assert.equal(sent[0].message.to, 'stored@example.com')
  assert.match(sent[0].message.text, /place has not been reserved/)
  assert.match(sent[0].message.text, /AMK/)
  assert.match(sent[0].message.text, /1:00/)
  assert.deepEqual(outcomes[1], ['stale', 'superseded'])
  notice.kind = 'confirmed'
  await handleRequest(request(), deps)
  assert.match(sent[1].message.text, /booking.*confirmed/)
  assert.equal(sent[1].key, sent[0].key)
  await handleRequest(request(), { ...deps, send: async () => { throw Error('timeout') } })
  assert.ok(outcomes.some(([, outcome]) => outcome === 'failed-or-unknown'))
})

test('database queues only committed joins and bookings from waitlists and clears obsolete notices', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema student_calendar_private;
      create table public.events(id uuid primary key, centre_id uuid, name text, starts_at timestamptz, ends_at timestamptz, status text);
      create table public.students(id uuid primary key, user_id uuid, email text, first_name text, last_name text);
      create table public.centres(id uuid primary key, name text);
      create table public.class_waitlist(event_id uuid, student_id uuid, primary key(event_id,student_id));
      create table public.event_students(event_id uuid, student_id uuid, primary key(event_id,student_id));
    `)
    await db.exec(await readFile('supabase/migrations/20261206090000_waitlist_email_notifications.sql', 'utf8'))
    const event = '00000000-0000-4000-8000-000000000001'
    const student = '00000000-0000-4000-8000-000000000002'
    await db.query('insert into events(id) values ($1)', [event])
    await db.query('insert into students(id) values ($1)', [student])
    const join = 'insert into class_waitlist values ($1,$2) on conflict do nothing'
    await db.query(join, [event, student])
    await db.query(join, [event, student])
    assert.equal((await db.query('select * from waitlist_email_notifications')).rows.length, 1)
    await db.query('insert into event_students values ($1,$2)', [event, student])
    await db.query('delete from class_waitlist where event_id=$1 and student_id=$2', [event, student])
    const rows = (await db.query('select kind,processed_at from waitlist_email_notifications order by kind')).rows
    assert.equal(rows.length, 2)
    assert.equal(rows[0].kind, 'confirmed')
    assert.equal(rows[0].processed_at, null)
    assert.ok(rows[1].processed_at)
    await db.query('delete from event_students where event_id=$1 and student_id=$2', [event, student])
    await db.exec('begin')
    await db.query(join, [event, student])
    await db.exec('rollback')
    assert.equal((await db.query('select * from waitlist_email_notifications where processed_at is null')).rows.length, 0)
  } finally { await db.close() }
})
