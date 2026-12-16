import { cn } from '@/lib/utils'

const SAGE = 'bg-[#647B57]/15 text-[#495C3E] dark:text-[#A8C196] border-[#647B57]/35'
const GOLD = 'bg-[#C29648]/15 text-[#88621E] dark:text-[#E2BA71] border-[#C29648]/35'
const TERRA = 'bg-[#B66448]/15 text-[#8F4329] dark:text-[#E49376] border-[#B66448]/35'
const CAMEL = 'bg-[#B38253]/15 text-[#754D29] dark:text-[#DFB58C] border-[#B38253]/35'
const TAUPE = 'bg-[#7B6553]/15 text-[#5A4738] dark:text-[#C8B4A2] border-[#7B6553]/30'

const toneMap: Record<string, string> = {
  healthy: SAGE,
  low_stock: GOLD,
  out_of_stock: TERRA,
  Draft: TAUPE,
  Pending: GOLD,
  Approved: CAMEL,
  'Partially received': GOLD,
  Received: SAGE,
  Rejected: TERRA,
  Cancelled: TAUPE,
  Completed: SAGE,
  'Partially returned': GOLD,
  Returned: TERRA,
  open: GOLD,
  confirmed: SAGE,
  resolved: SAGE,
  dismissed: TAUPE,
  DEMO_MODE: GOLD,
  ARTIFACT_MODEL: SAGE,
  RULE_BASED: CAMEL,
  active: SAGE,
  inactive: TERRA,
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = toneMap[status] || CAMEL
  const text = label || status.replace(/_/g, ' ')
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize whitespace-nowrap',
        cls,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {text}
    </span>
  )
}
