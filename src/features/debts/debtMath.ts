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
    const days = Math.max(daysBetween(last, p.date), 0)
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

// Ближайший неоплаченный платёж (в этом или двух следующих месяцах)
export function nextDue(debt: Debt, payments: DebtPayment[], todayKey: string): DebtDue | null {
  const now = new Date(todayKey + 'T00:00:00')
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