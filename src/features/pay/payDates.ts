export type PayKind = 'weekly' | 'monthly' | 'twice_monthly' | 'irregular'

export type PaySchedule = {
  id: string
  space_id: string
  user_id: string | null
  title: string
  kind: PayKind
  weekday: number | null // 1 = понедельник ... 7 = воскресенье
  day_of_month: number | null
  day_of_month_2: number | null
  amount: number | null
  amount_2: number | null
  created_at: string
}

export type PayDate = {
  date: string // YYYY-MM-DD
  title: string
  amount: number | null
  scheduleId: string
}

const WEEKLY_TEXT = [
  'Каждый понедельник',
  'Каждый вторник',
  'Каждую среду',
  'Каждый четверг',
  'Каждую пятницу',
  'Каждую субботу',
  'Каждое воскресенье',
]

export const WEEKDAY_NAMES = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
]

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function parse(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function addDays(key: string, n: number): string {
  const d = parse(key)
  d.setDate(d.getDate() + n)
  return toKey(d)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86400000)
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export function daysUntilText(n: number): string {
  if (n <= 0) return 'сегодня'
  if (n === 1) return 'завтра'
  return `через ${n} ${plural(n, 'день', 'дня', 'дней')}`
}

export function describeSchedule(s: PaySchedule): string {
  switch (s.kind) {
    case 'weekly':
      return WEEKLY_TEXT[(s.weekday ?? 1) - 1] ?? 'Раз в неделю'
    case 'monthly':
      return `${s.day_of_month}-го числа каждого месяца`
    case 'twice_monthly':
      return `${s.day_of_month}-го и ${s.day_of_month_2}-го числа каждого месяца`
    default:
      return 'Подработки, без графика'
  }
}

function num(v: number | null): number | null {
  return v == null ? null : Number(v)
}

// Выплата ли в этот день? Если да, то с какой суммой
function matchDay(s: PaySchedule, d: Date): { amount: number | null } | null {
  const dom = d.getDate()
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  switch (s.kind) {
    case 'weekly':
      return s.weekday === ((d.getDay() + 6) % 7) + 1 ? { amount: num(s.amount) } : null
    case 'monthly':
      return s.day_of_month != null && Math.min(s.day_of_month, last) === dom
        ? { amount: num(s.amount) }
        : null
    case 'twice_monthly':
      if (s.day_of_month != null && Math.min(s.day_of_month, last) === dom) {
        return { amount: num(s.amount) }
      }
      if (s.day_of_month_2 != null && Math.min(s.day_of_month_2, last) === dom) {
        return { amount: num(s.amount_2) }
      }
      return null
    default:
      return null
  }
}

// Все выплаты графика в промежутке дат (включительно)
export function payDatesInRange(s: PaySchedule, from: string, to: string): PayDate[] {
  if (s.kind === 'irregular') return []
  const out: PayDate[] = []
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const m = matchDay(s, parse(k))
    if (m) out.push({ date: k, title: s.title, amount: m.amount, scheduleId: s.id })
  }
  return out
}

// Ближайшая выплата среди всех графиков, начиная с указанной даты
export function nextPayDate(
  schedules: PaySchedule[],
  fromKey: string,
  horizonDays = 62,
): PayDate | null {
  const to = addDays(fromKey, horizonDays)
  let best: PayDate | null = null
  for (const s of schedules) {
    const first = payDatesInRange(s, fromKey, to)[0]
    if (first && (!best || first.date < best.date)) best = first
  }
  return best
}