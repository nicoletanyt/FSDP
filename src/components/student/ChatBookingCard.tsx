import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, CalendarPlus, Check, LoaderCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLiveStudentSchedule } from '@/lib/use-live-student-schedule'
import { bookingPageHref } from '@/lib/student/chat'
import type { StudentBookingAction } from '@/lib/student/chat'

type Phase = 'idle' | 'pending' | 'done' | 'dismissed' | 'failed'

// A class DojoGPT offered. Nothing is booked until the student presses Book Class;
// the booking then runs through the same enrol call (credit debit, server checks,
// confirmation email, cache refresh) as the Classes page.
export default function ChatBookingCard({ action }: { action: StudentBookingAction }) {
  const schedule = useLiveStudentSchedule()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const session = schedule.classes.find(item => item.id === action.eventId)
  const alreadyBooked = phase !== 'pending' && phase !== 'done' && schedule.isBooked(action.eventId)

  async function book() {
    if (phase === 'pending' || phase === 'done') return
    if (!session) {
      setError(schedule.loading ? 'Still loading your classes. Please try again in a moment.' : 'This class is no longer available to book.')
      setPhase('failed')
      return
    }
    setPhase('pending')
    setError(null)
    const failure = await schedule.enroll(session)
    if (failure) {
      setError(failure)
      setPhase('failed')
    } else {
      setPhase('done')
    }
  }

  if (phase === 'dismissed') return null

  return (
    <div data-chat-action="book_class" className="mt-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">
      <p className="font-medium [overflow-wrap:anywhere]">{action.label}</p>
      <Link
        to={bookingPageHref(action)}
        className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        View class <ArrowUpRight aria-hidden="true" className="size-3" />
      </Link>
      {phase === 'done' || alreadyBooked ? (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-muted-foreground">
          <Check aria-hidden="true" className="size-4" />
          {phase === 'done' ? 'Booked. It’s now in your timetable.' : 'You’re booked into this class.'}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">Not booked yet. Uses 1 class credit unless you have unlimited classes.</p>
          {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={book} disabled={phase === 'pending' || schedule.saving}>
              {phase === 'pending' ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <CalendarPlus aria-hidden="true" />}
              {phase === 'failed' ? 'Try again' : 'Book Class'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPhase('dismissed')} disabled={phase === 'pending'}>
              <X aria-hidden="true" /> Dismiss
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
