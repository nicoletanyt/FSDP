import { adminClient, authenticate, gradingHeaders } from '../_shared/grading.ts'
import { sendStudentEmail } from '../_shared/student-emailjs.ts'

export type Notification = {
  id: string; kind: 'joined' | 'confirmed'; email: string; student_name: string
  class_name: string; centre: string; starts_at: string; ends_at: string; current_state: boolean
}

export type Dependencies = {
  headers: typeof gradingHeaders
  authenticate: typeof authenticate
  load: (userId: string) => Promise<Notification[]>
  send: typeof sendStudentEmail
  finish: (id: string, outcome: string) => Promise<void>
}

const defaults: Dependencies = {
  headers: gradingHeaders,
  authenticate,
  async load(userId) {
    const { data, error } = await adminClient().rpc('pending_waitlist_emails', { owner_id: userId })
    if (error) throw error
    return data ?? []
  },
  send: sendStudentEmail,
  async finish(id, outcome) {
    const { error } = await adminClient().from('waitlist_email_notifications')
      .update({ processed_at: new Date().toISOString(), outcome }).eq('id', id)
    if (error) throw error
  },
}

export function waitlistMessage(notice: Notification) {
  const date = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(notice.starts_at))
  const time = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit',
  })
  const confirmed = notice.kind === 'confirmed'
  return {
    to: notice.email,
    subject: confirmed ? 'Your waitlisted class booking is confirmed' : 'You have joined the class waitlist',
    text: `Hi ${notice.student_name},\n\n${confirmed
      ? 'Your booking for the class below is confirmed. You can view it in your student calendar.'
      : 'You have joined the waitlist for the class below. A place has not been reserved. When a place becomes available, please enrol through the class booking page.'}
\n\nClass: ${notice.class_name}\nDate: ${date}\nTime: ${time.format(new Date(notice.starts_at))} - ${time.format(new Date(notice.ends_at))} (Singapore time)\nDojo: ${notice.centre}\n\nAikido Shinju-Kai`,
  }
}

export async function handleRequest(request: Request, deps: Dependencies = defaults): Promise<Response> {
  let headers: Record<string, string> = {}
  try {
    const config = deps.headers(request)
    headers = config.headers
    if (!config.allowed) return Response.json({ error: 'Origin not allowed.' }, { status: 403, headers })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed.' }, { status: 405, headers })
    const userId = await deps.authenticate(request, 'student')
    if (!userId) return Response.json({ error: 'Student authentication required.' }, { status: 401, headers })

    const notices = await deps.load(userId)
    let accepted = 0
    let failed = 0
    for (const notice of notices) {
      if (!notice.current_state) {
        await deps.finish(notice.id, 'superseded')
        continue
      }
      let outcome: string
      try {
        outcome = await deps.send(waitlistMessage(notice), `waitlist/${notice.id}/v1`)
      } catch {
        // The shared sender reserves before sending. Do not resend an ambiguous provider outcome.
        outcome = 'failed-or-unknown'
      }
      await deps.finish(notice.id, outcome)
      if (outcome === 'accepted') accepted++
      else if (outcome === 'failed-or-unknown') failed++
    }
    return Response.json({ accepted, failed }, { headers })
  } catch {
    return Response.json({ error: 'Could not process waitlist emails.' }, { status: 500, headers })
  }
}
