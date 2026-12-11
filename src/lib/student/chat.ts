import type { SupabaseClient } from '@supabase/supabase-js'
// Type-only import: erased at runtime, so this module also loads in plain Node tests.
import type { ChatSource, ChatTurn } from '../instructor/chat'

/** A class DojoGPT offered. Nothing is booked until the student presses Book Class. */
export type StudentBookingAction = { kind: 'book_class'; eventId: string; classType: string; date: string; label: string }
export type StudentChatReply = { reply: string; sources: ChatSource[]; actions: StudentBookingAction[] }

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function studentChatActions(value: unknown): StudentBookingAction[] {
  if (!Array.isArray(value)) return []
  const actions: StudentBookingAction[] = []
  for (const item of value.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const label = typeof row.label === 'string' ? row.label.trim() : ''
    const classType = typeof row.class_type === 'string' ? row.class_type.trim() : ''
    if (row.kind !== 'book_class' || !label || label.length > 120 || !classType || classType.length > 80
      || typeof row.event_id !== 'string' || !uuidPattern.test(row.event_id)
      || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue
    if (actions.some(action => action.eventId === row.event_id)) continue
    actions.push({ kind: 'book_class', eventId: row.event_id, classType, date: row.date, label })
  }
  return actions
}

/** The booking page for that class type, opened on the class's day. Built here, never taken from the model. */
export function bookingPageHref(action: Pick<StudentBookingAction, 'classType' | 'date'>) {
  return `/classes/choose?${new URLSearchParams({ type: action.classType, date: action.date })}`
}

// Only known student pages are rendered as links, never URLs suggested by a model.
const sourcePattern = /^\/(?:dashboard|classes|timetable|student\/credits|grading(?:\/requirements)?)$/

// Same history limits as the instructor chat: recent turns only, within the
// edge function's request size. The server never trusts client history as facts.
function chatHistory(messages: ChatTurn[]): ChatTurn[] {
  const turns = messages.map(({ role, content }) => ({ role, content: content.slice(0, 4000) })).slice(-19)
  while (turns.length > 1 && (turns.reduce((length, turn) => length + turn.content.length, 0) > 16_000
    || new TextEncoder().encode(JSON.stringify({ messages: turns })).length > 28_000)) turns.shift()
  return turns
}

export function createStudentChatClient(client: Pick<SupabaseClient, 'auth' | 'functions'>) {
  return async (expectedUserId: string, messages: ChatTurn[], signal: AbortSignal): Promise<StudentChatReply> => {
    signal.throwIfAborted()
    const { data: { session }, error: sessionError } = await client.auth.getSession()
    if (sessionError || !session || session.user.id !== expectedUserId) throw new Error('Your account changed or session expired. Please sign in again.')
    signal.throwIfAborted()
    const { data, error } = await client.functions.invoke('student-chat', {
      body: { messages: chatHistory(messages) }, signal,
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
    signal.throwIfAborted()
    if (error) {
      if (error.context instanceof Response) {
        const body = await error.context.json().catch(() => null)
        if (typeof body?.error === 'string' && body.error.length < 500) throw new Error(body.error)
      }
      throw new Error('Unable to reach DojoGPT. Check your connection and try again.')
    }
    if (!data || typeof data.reply !== 'string' || !data.reply.trim() || data.reply.length > 12_000 || !Array.isArray(data.sources)) {
      throw new Error('The chat returned an invalid reply. Please retry.')
    }
    const sources: ChatSource[] = data.sources.filter((source: ChatSource) => source && typeof source.label === 'string'
      && source.label.length <= 200 && typeof source.href === 'string'
      && sourcePattern.test(source.href)).slice(0, 10)
    return { reply: data.reply, sources, actions: studentChatActions(data.actions) }
  }
}
