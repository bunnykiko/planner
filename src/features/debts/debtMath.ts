import { daysBetween } from '../pay/payDates'

export type DebtKind = 'loan' | 'credit_card' | 'installment' | 'other'

export type Debt = {
  id: string
  space_id: string
  name: string
  kind: DebtKind
  total_amount: number // остаток основного долга на дату balance_date
  interest_rate: number | null // % годовых
  monthly_payment: number | null
  payment_day: number | null
  end_date: string | null
  is_closed: boolean
  balance_date: string
  balance_at: string
  created_at: string
  // Кредитные каникулы: платежей нет до этой даты (сама дата — первый платёж)
  holiday_until?: string | null
  // Начисляются ли проценты во время каникул
  holiday_interest?: boolean
}

export type DebtPayment = {
  id: string
  debt_id: string
  date: string
  amount: number
  wallet_id: string
  created_at: string
}

export type DebtDue = {
  debtId: string
  name: string
  date: string
  amount: number | null
  status: 'paid' | 'overdue' | 'upcoming'
}

export const KIND_LABELS: Record<DebtKind, string> = {
  loan: 'Кредит',
  credit_card: 'Кредитная карта',
  installment: 'Рассрочка',
  other: 'Другой долг',
}

export const KIND_ICONS: Record<DebtKind, string> = {
  loan: '🏦',
  credit_card: '💳',
  installment: '🛍',
  other: '📄',
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// Дата платежа в месяце (если такого числа нет, берётся последний день)
export function dueDateIn(day: number, year: number, month: number): string {
  const last = new Date(year, month + 1, 0).getDate()
  return `${year}-${pad(month + 1)}-${pad(Math.min(day, last))}`
}

export function isPaidInMonth(
  debtId: string,
  year: number,
  month: number,
  payments: DebtPayment[],
): boolean {
  const prefix = `${year}-${pad(month + 1)}`
  return payments.some((p) => p.debt_id === debtId && p.date.startsWith(prefix))
}

// Идут ли сейчас кредитные каникулы (платежи ещё не нужны)
export function isOnHoliday(debt: Debt, todayKey: string): boolean {
  return !!debt.holiday_until && todayKey < debt.holiday_until
}

// Сколько дней между датами начисляются проценты
// (если проценты на каникулах не начисляются, дни каникул не считаются)
export function accrualDays(debt: Debt, from: string, to: string): number {
  let days = Math.max(daysBetween(from, to), 0)
  const until = debt.holiday_until
  if (until && debt.holiday_interest === false && from < until) {
    const end = to < until ? to : until
    days -= Math.max(daysBetween(from, end), 0)
  }
  return Math.max(days, 0)
}

// Сколько процентов ещё накопится от сегодняшнего дня до конца каникул
export function holidayAccruedInterest(debt: Debt, balance: number, todayKey: string): number {
  if (!isOnHoliday(debt, todayKey) || debt.holiday_interest === false) return 0
  const rate = debt.interest_rate ?? 0
  const days = Math.max(daysBetween(todayKey, debt.holiday_until as string), 0)
  return round2((balance * rate * days) / 100 / 365)
}

// Остаток долга: от последней сверки минус долговая часть платежей
export function calcBalance(
  debt: Debt,
  payments: DebtPayment[],
): { balance: number; lastDate: string } {
  const rate = debt.interest_rate ?? 0
  const base = Date.parse(debt.balance_at)
  const list = payments
    .filter(
      (p) =>
        p.debt_id === debt.id &&
        (p.date > debt.balance_date ||
          (p.date === debt.balance_date && Date.parse(p.created_at) > base)),
    )
    .sort((a, b) => a.date.localeCompare(b.date))

  let balance = debt.total_amount
  let last = debt.balance_date
  for (const p of list) {
    const days = accrualDays(debt, last, p.date)
    const interest = (balance * rate * days) / 100 / 365
    const principal = Math.max(p.amount - interest, 0)
    balance = Math.max(balance - principal, 0)
    last = p.date
  }
  return { balance: round2(balance), lastDate: last }
}

// Платежи по долгам в одном месяце
export function debtDues(
  debts: Debt[],
  payments: DebtPayment[],
  year: number,
  month: number,
  todayKey: string,
): DebtDue[] {
  const out: DebtDue[] = []
  for (const d of debts) {
    if (d.is_closed || d.payment_day == null) continue
    const date = dueDateIn(d.payment_day, year, month)
    if (date < d.balance_date) continue
    if (d.holiday_until && date < d.holiday_until) continue // кредитные каникулы
    if (d.end_date && date > d.end_date) continue
    const paid = isPaidInMonth(d.id, year, month, payments)
    out.push({
      debtId: d.id,
      name: d.name,
      date,
      amount: d.monthly_payment,
      status: paid ? 'paid' : date < todayKey ? 'overdue' : 'upcoming',
    })
  }
  return out
}

// Ближайший неоплаченный платёж (в этом или двух следующих месяцах;
// при каникулах отсчёт идёт от их окончания)
export function nextDue(debt: Debt, payments: DebtPayment[], todayKey: string): DebtDue | null {
  const startKey =
    debt.holiday_until && debt.holiday_until > todayKey ? debt.holiday_until : todayKey
  const now = new Date(startKey + 'T00:00:00')
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    const due = debtDues([debt], payments, d.getFullYear(), d.getMonth(), todayKey)[0]
    if (due && due.status !== 'paid') return due
  }
  return null
}

// Прогноз погашения при ежемесячном платеже
export function estimatePayoff(
  balance: number,
  rate: number | null,
  payment: number | null,
): { months: number; interest: number } | 'never' | null {
  if (balance <= 0.005 || payment == null || payment <= 0) return null
  const r = (rate ?? 0) / 1200
  let b = balance
  let interest = 0
  let n = 0
  while (b > 0.005 && n < 600) {
    const i = b * r
    if (n === 0 && payment <= i) return 'never'
    interest += i
    const pay = Math.min(payment, b + i)
    b = b + i - pay
    n++
  }
  if (n >= 600) return 'never'
  return { months: n, interest }
}