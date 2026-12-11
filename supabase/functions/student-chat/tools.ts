import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0'

// Read-only tools for the student assistant. Every read goes through an RPC that is
// scoped to the signed-in student (auth.uid()), using the caller's own JWT, so the
// model can never choose another student. There are no write tools: propose_booking
// only returns a proposal, and the browser books it after the student presses "Book Class".
type Row = Record<string, unknown>
export type ChatSource = { label: string; href: string }
export type ChatAction = { kind: 'book_class'; event_id: string; class_type: string; date: string; label: string }
type ToolContext = { client: SupabaseClient; sources: ChatSource[]; actions: ChatAction[]; signal: AbortSignal }
const MAX_ACTIONS = 3
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE_SIZE = 20

function object(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid data response')
  return value as Row
}

function pick(value: unknown, keys: string[]) {
  if (value === null || value === undefined) return null
  const row = object(value)
  return Object.fromEntries(keys.filter(key => row[key] !== undefined).map(key => [key, row[key]]))
}

function offset(value: unknown) {
  if (value === undefined) return 0
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 10_000) throw new Error('Invalid page offset')
  return Number(value)
}

function range(args: Row) {
  const date = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use YYYY-MM-DD dates')
    const parsed = new Date(`${value}T00:00:00Z`)
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error('Invalid date')
    return value
  }
  const from = date(args.from_date)
  const to = date(args.to_date)
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000
  if (days <= 0 || days > 62) throw new Error('Use a date range of 1–62 days; to_date is exclusive')
  return { from, to }
}

function page(items: unknown[], start: number) {
  const slice = items.slice(start, start + PAGE_SIZE)
  return { items: slice, total: items.length, offset: start, next_offset: start + slice.length < items.length ? start + slice.length : null }
}

const singaporeDay = (iso: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(iso))

// Hide grading reporting times until HQ releases them, as the instructor tools do.
function reportingTime(row: Row) {
  const today = singaporeDay(new Date().toISOString())
  return typeof row.reporting_release_on === 'string' && row.reporting_release_on <= today ? row.reporting_time ?? null : null
}

function session(value: unknown) {
  const row = object(value)
  const capacity = typeof row.capacity === 'number' ? row.capacity : null
  const occupied = typeof row.occupied === 'number' ? row.occupied : null
  return {
    ...pick(row, ['id', 'name', 'starts_at', 'ends_at', 'status', 'class_type', 'centre', 'instructor', 'booked', 'waitlisted', 'attendance_status']),
    level: row.description ?? null,
    spots_left: capacity !== null && occupied !== null ? Math.max(0, capacity - occupied) : null,
    make_up_class: Boolean(row.moved_from_event_id),
  }
}

const string = (description: string) => ({ type: 'string', description })
const pagination = { offset: { type: 'integer', minimum: 0, maximum: 10_000, description: 'Use next_offset to read the next page. Default 0.' } }
function tool(name: string, description: string, properties: Row, required: string[]) {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } }
}

export const chatTools = [
  tool('get_my_overview', 'Read the signed-in student’s dashboard summary: current belt, next belt, progress towards the next grading (sessions and months done vs required, fee paid), classes booked, attendance counts, open gradings and their next booked class.', {}, []),
  tool('get_my_classes', 'Read class sessions in a date range: the student’s own bookings, waitlist places and attendance, plus other scheduled classes they could book (only the next 120 days). Includes spots_left. Paginated.', {
    from_date: string('Inclusive date in Asia/Singapore, YYYY-MM-DD.'),
    to_date: string('Exclusive date in Asia/Singapore, YYYY-MM-DD. At most 62 days after from_date.'),
    booked_only: { type: 'boolean', description: 'true to return only classes the student booked or is waitlisted for. Default false.' },
    ...pagination,
  }, ['from_date', 'to_date']),
  tool('get_my_bookings', 'List the signed-in student’s booked and waitlisted classes. when=upcoming lists future ones soonest first; when=past lists past ones newest first with attendance_status (present, late, absent, excused, or null for unmarked). Paginated.', {
    when: { type: 'string', enum: ['upcoming', 'past'] }, ...pagination,
  }, ['when']),
  tool('get_my_credits', 'Read the signed-in student’s class credit balance, whether they have unlimited classes, whether the membership is active, the membership type, and the next batch of credits that will expire.', {}, []),
  tool('get_my_grading_readiness', 'Check each requirement for the signed-in student’s next grade: actual vs required and whether it is met.', {}, []),
  tool('propose_booking', 'Offer ONE class for the student to book. Use when the student asks to book or enrol in a class: first find the class with get_my_classes, then pass its id. This does NOT book anything; it shows the student a link to the class and a Book Class button. Never say the class was booked.', {
    event_id: string('The class id from get_my_classes.'),
  }, ['event_id']),
  tool('get_my_gradings', 'List upcoming gradings the signed-in student can apply for (date, deadline, centre, target grade, whether already applied) and their own grading applications with status and amount paid.', {}, []),
]

export async function runTool(name: string, input: unknown, context: ToolContext): Promise<unknown> {
  const definition = chatTools.find(item => item.function.name === name)
  if (!definition) return { error: 'Unknown tool. Only the listed read-only tools are available.' }
  let args: Row
  try {
    args = object(input)
    const allowed = Object.keys(definition.function.parameters.properties)
    if (Object.keys(args).some(key => !allowed.includes(key))) throw new Error('Unexpected tool argument')
    for (const key of definition.function.parameters.required) if (!(key in args)) throw new Error(`Missing ${key}`)
    offset(args.offset)
    if (name === 'get_my_classes') {
      range(args)
      if (args.booked_only !== undefined && typeof args.booked_only !== 'boolean') throw new Error('booked_only must be true or false')
    }
    if (name === 'get_my_bookings' && args.when !== 'upcoming' && args.when !== 'past') throw new Error('when must be upcoming or past')
    if (name === 'propose_booking' && (typeof args.event_id !== 'string' || !uuidPattern.test(args.event_id))) throw new Error('Use a class id from get_my_classes')
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid tool arguments' }
  }

  const { client, sources, signal } = context
  const addSource = (label: string, href: string) => {
    if (!sources.some(source => source.href === href)) sources.push({ label, href })
  }
  const rpc = async (rpcName: string) => {
    const { data, error } = await client.rpc(rpcName).abortSignal(signal)
    if (error || data === null) throw new Error('Database read failed')
    return data
  }
  const schedule = async () => {
    const data = object(await rpc('student_class_schedule'))
    if (!data.linked) return null
    if (!Array.isArray(data.sessions)) throw new Error('Invalid schedule response')
    return data.sessions.map(object)
  }
  const unlinked = { unavailable: 'This account has no student membership record yet. The student can apply for a membership first.' }

  if (name === 'get_my_overview') {
    const data = object(await rpc('student_dashboard_summary'))
    if (!data.linked) return unlinked
    addSource('Dashboard', '/dashboard')
    return pick(data, ['belt', 'next_belt', 'requirements', 'counts', 'next_class'])
  }

  if (name === 'get_my_classes') {
    const sessions = await schedule()
    if (!sessions) return unlinked
    const { from, to } = range(args)
    const items = sessions.filter(row => typeof row.starts_at === 'string'
      && singaporeDay(row.starts_at) >= from && singaporeDay(row.starts_at) < to
      && (args.booked_only !== true || row.booked === true || row.waitlisted === true))
    addSource('Classes', '/classes')
    return { ...page(items.map(session), offset(args.offset)), timezone: 'Asia/Singapore', from_date: from, to_date_exclusive: to,
      note: 'Unbooked classes are only listed for the next 120 days.' }
  }

  if (name === 'get_my_bookings') {
    const sessions = await schedule()
    if (!sessions) return unlinked
    const now = Date.now()
    const upcoming = args.when === 'upcoming'
    const items = sessions
      .filter(row => (row.booked === true || row.waitlisted === true) && typeof row.starts_at === 'string'
        && (upcoming ? Date.parse(String(row.ends_at ?? row.starts_at)) > now : Date.parse(String(row.ends_at ?? row.starts_at)) <= now))
      .sort((a, b) => (upcoming ? 1 : -1) * (Date.parse(String(a.starts_at)) - Date.parse(String(b.starts_at))))
    addSource('My timetable', '/timetable')
    return { when: args.when, ...page(items.map(session), offset(args.offset)), timezone: 'Asia/Singapore' }
  }

  if (name === 'propose_booking') {
    if (context.actions.length >= MAX_ACTIONS) return { error: `At most ${MAX_ACTIONS} classes can be offered per reply.` }
    if (context.actions.some(action => action.event_id === args.event_id)) return { error: 'This class is already offered.' }
    const sessions = await schedule()
    if (!sessions) return unlinked
    const row = sessions.find(item => item.id === args.event_id)
    if (!row || typeof row.starts_at !== 'string') return { error: 'Class not found. Find it with get_my_classes first.' }
    const className = typeof row.name === 'string' ? row.name : 'Class'
    if (row.booked === true) return { error: `The student is already booked into this ${className} class.` }
    if (row.status !== 'scheduled' || row.capacity === null || row.capacity === undefined) return { error: 'This class is cancelled or not open for booking.' }
    if (Date.parse(row.starts_at) <= Date.now()) return { error: 'This class has already started, so it cannot be booked.' }
    if (typeof row.capacity === 'number' && typeof row.occupied === 'number' && row.occupied >= row.capacity) {
      return { error: 'This class is full. The student can join the waitlist from the Classes page.' }
    }
    const date = singaporeDay(row.starts_at)
    const when = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(row.starts_at))
    const centre = typeof row.centre === 'string' ? ` · ${row.centre}` : ''
    const action: ChatAction = {
      kind: 'book_class', event_id: String(row.id), class_type: String(row.class_type ?? className).slice(0, 80), date,
      label: `${className} · ${when}${centre}`.slice(0, 120),
    }
    context.actions.push(action)
    return { proposed: action.label, note: 'Not booked yet. Tell the student to press Book Class below to confirm; booking uses 1 class credit unless they have unlimited classes.' }
  }

  if (name === 'get_my_credits') {
    const summary = object(await rpc('my_credit_summary'))
    const { data: account, error } = await client.rpc('my_credit_account').abortSignal(signal).maybeSingle()
    if (error) throw new Error('Database read failed')
    addSource('Class credits', '/student/credits')
    return {
      ...pick(summary, ['credits', 'unlimited', 'active']),
      expiring: pick(summary.expiring, ['credits', 'expiresAt']),
      membership_type: account ? object(account).membership_type ?? null : null,
    }
  }

  if (name === 'get_my_grading_readiness') {
    const rows = await rpc('my_grading_readiness')
    if (!Array.isArray(rows)) throw new Error('Invalid readiness response')
    addSource('Grading requirements', '/grading/requirements')
    if (!rows.length) return { next_grade: null, note: 'No next grade found: the student may have no membership record yet or already holds the highest grade on their track.' }
    const first = object(rows[0])
    return {
      next_grade: first.target_grade_label ?? null, track: first.track ?? null,
      all_met: rows.every(row => object(row).met === true),
      requirements: rows.slice(0, 20).map(row => pick(row, ['label', 'actual', 'required', 'met'])),
    }
  }

  // get_my_gradings
  const opportunities = await rpc('my_grading_opportunities')
  const applications = await rpc('my_grading_applications')
  if (!Array.isArray(opportunities) || !Array.isArray(applications)) throw new Error('Invalid grading response')
  addSource('Grading applications', '/grading')
  return {
    upcoming_gradings: opportunities.slice(0, 20).map(value => {
      const row = object(value)
      return { ...pick(row, ['name', 'grading_date', 'application_deadline', 'centre_name', 'venue_address', 'target_grade', 'applied']), reporting_time: reportingTime(row) }
    }),
    my_applications: applications.slice(0, 20).map(value => {
      const row = object(value)
      return { ...pick(row, ['target_grade_id', 'grading_date', 'status', 'payment_confirmed_at']),
        amount_paid: typeof row.amount_paid_cents === 'number' ? `$${(row.amount_paid_cents / 100).toFixed(2)}` : null }
    }),
    timezone: 'Asia/Singapore',
  }
}
