import assert from 'node:assert/strict'
import test from 'node:test'
import { bookingPageHref, createStudentChatClient, studentChatActions } from '../src/lib/student/chat.ts'
import { studentChatTopics } from '../src/lib/student/chat-topics.ts'

const userId = '00000000-0000-4000-8000-000000000001'
function fixture(data, sessionUser = userId) {
  const calls = []
  const client = {
    auth: { async getSession() { return { data: { session: { user: { id: sessionUser }, access_token: 'student-token' } }, error: null } } },
    functions: { async invoke(name, settings) { calls.push([name, settings]); return { data, error: null } } },
  }
  return { calls, reply: createStudentChatClient(client) }
}

test('student chat calls student-chat with the session JWT and keeps only student page links', async () => {
  const { calls, reply } = fixture({ reply: 'You have 5 credits.', sources: [
    { label: 'Class credits', href: '/student/credits' },
    { label: 'Instructor page', href: '/instructor/students' },
    { label: 'Phish', href: 'https://evil.example' },
  ], actions: [{ kind: 'endorse_student' }] })
  const result = await reply(userId, [{ role: 'user', content: 'Credits?', extra: 'x' }], new AbortController().signal)
  assert.equal(calls[0][0], 'student-chat')
  assert.equal(calls[0][1].headers.Authorization, 'Bearer student-token')
  assert.deepEqual(calls[0][1].body.messages, [{ role: 'user', content: 'Credits?' }])
  assert.deepEqual(result.sources, [{ label: 'Class credits', href: '/student/credits' }])
  assert.deepEqual(result.actions, [])
})

test('student chat refuses when the signed-in account changed', async () => {
  const { calls, reply } = fixture({ reply: 'x', sources: [] }, 'someone-else')
  await assert.rejects(reply(userId, [{ role: 'user', content: 'Hi' }], new AbortController().signal), /account changed/)
  assert.equal(calls.length, 0)
})

test('every suggestion chip and follow-up points at a defined topic', () => {
  const { topics, starters, defaultFollowUps } = studentChatTopics
  for (const key of [...starters, ...defaultFollowUps, ...Object.values(topics).flatMap(topic => topic.followUps)]) {
    assert.ok(topics[key], `missing topic ${key}`)
  }
})

test('booking actions are validated and the class link is built locally', () => {
  const good = { kind: 'book_class', event_id: '00000000-0000-4000-8000-000000000003', class_type: 'Adults', date: '2026-12-11', label: 'Adults · Fri 11 Dec, 6:00 pm · Central' }
  const actions = studentChatActions([good, { ...good }, { ...good, event_id: 'x' }, { ...good, kind: 'endorse_student' },
    { ...good, event_id: '00000000-0000-4000-8000-000000000004', date: 'javascript:alert(1)' }])
  assert.deepEqual(actions, [{ kind: 'book_class', eventId: good.event_id, classType: 'Adults', date: '2026-12-11', label: good.label }])
  assert.equal(bookingPageHref(actions[0]), '/classes/choose?type=Adults&date=2026-12-11')
  assert.equal(bookingPageHref({ classType: 'Kids & Teens', date: '2026-12-11' }), '/classes/choose?type=Kids+%26+Teens&date=2026-12-11')
})
