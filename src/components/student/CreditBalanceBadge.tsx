import { Coins } from 'lucide-react'
import { Link } from 'react-router'
import { cn } from 'cn'
import {
  creditBalanceLabel,
  type StudentCreditAccount,
} from '@/hooks/use-student-credits'

/**
 * The student's spendable credits, shown beside the profile avatar.
 * It is a link to the top-up page, with the full balance in its accessible name.
 */
export default function CreditBalanceBadge({
  account,
  compact = false,
  className,
}: {
  account: StudentCreditAccount
  /** Icon + number only, for the phone navbar. */
  compact?: boolean
  className?: string
}) {
  const { credits, unlimited, loading, error } = account
  const label = creditBalanceLabel(account)
  const value = loading
    ? '…'
    : error
      ? '—'
      : unlimited
        ? compact ? '∞' : 'Unlimited'
        : String(credits)

  return (
    <Link
      to="/student/credits"
      aria-label={`Credit balance: ${label}. View credits and top up.`}
      aria-busy={loading || undefined}
      title={error || 'View credits and top up'}
      className={cn(
        'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-3 text-sm font-semibold whitespace-nowrap text-primary outline-none ring-primary/20 transition-[background-color,box-shadow,transform] duration-150 select-none hover:bg-primary/15 hover:ring-2 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.97] motion-reduce:transition-none',
        compact && 'min-h-11 gap-1 px-2.5 lg:min-h-10',
        className,
      )}
    >
      <Coins aria-hidden="true" className="size-4 shrink-0" />
      <span
        aria-hidden="true"
        className={cn('tabular-nums', loading && 'animate-pulse motion-reduce:animate-none')}
      >
        {value}
      </span>
      {!compact && !loading && !error && !unlimited && (
        <span aria-hidden="true" className="font-medium">
          {credits === 1 ? 'credit' : 'credits'}
        </span>
      )}
    </Link>
  )
}
