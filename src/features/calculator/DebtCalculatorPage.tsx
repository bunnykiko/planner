import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { btnPrimary, btnSmall, card, emptyBox, inputClass, rowClass } from '../../components/ui'
import Icon from '../../components/Icon'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { formatDate, formatMoney, today } from '../../lib/format'
import { calcBalance, dueDateIn, type Debt, type DebtPayment } from '../debts/debtMath'


type CalcDebt = {
  id: string
  name: string
  balance: number
  rate: number
  minPay: number
  holidayMonths: number // сколько ближайших месяцев платёж не нужен (каникулы)
  holidayInterest: boolean
  holidayUntil: string | null
}
type Strategy = 'avalanche' | 'snowball' | 'custom'
type SimResult = {
  months: number | null
  totalInterest: number
  closedAt: Record<string, number>
  firstMonth: Record<string, number>
  priorityId: string | null
  series: number[]
}


const LIVING_FIELDS = [
  { key: 'groceries', label: 'Продукты' },
  { key: 'housing', label: 'Жильё и коммуналка' },
  { key: 'transport', label: 'Транспорт' },
  { key: 'connection', label: 'Связь и интернет' },
  { key: 'other', label: 'Прочее обязательное' },
] as const
type LivingKey = (typeof LIVING_FIELDS)[number]['key']
type Living = Record<LivingKey, string>
const EMPTY_LIVING: Living = {
  groceries: '',
  housing: '',
  transport: '',
  connection: '',
  other: '',
}


const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
]
const SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const MAX_MONTHS = 600


function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && !(m100 >= 12 && m100 <= 14)) return few
  return many
}


function monthsText(n: number): string {
  if (n < 12) return `${n} ${plural(n, 'месяц', 'месяца', 'месяцев')}`
  const y = Math.floor(n / 12)
  const m = n % 12
  const yt = `${y} ${plural(y, 'год', 'года', 'лет')}`
  return m ? `${yt} ${m} мес.` : yt
}


function monthLabel(offset: number): string {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}


function parseNum(s: string): number {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}


function numToInput(v: unknown): string {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? String(n).replace('.', ',') : ''
}


function compact(v: number): string {
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace('.', ',') + 'м'
  if (v >= 1000) return Math.round(v / 1000) + 'к'
  return String(Math.round(v))
}


function dateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}


// Сколько ближайших месяцев платёж по кредиту не нужен из-за каникул
function holidayMonthsFor(row: Debt, todayKey: string): number {
  if (!row.holiday_until || todayKey >= row.holiday_until) return 0
  const day = row.payment_day ?? Number(row.holiday_until.slice(8, 10))
  const now = new Date(todayKey + 'T00:00:00')
  let n = 0
  while (n < 120) {
    const d = new Date(now.getFullYear(), now.getMonth() + n, 1)
    if (dueDateIn(day, d.getFullYear(), d.getMonth()) >= row.holiday_until) break
    n++
  }
  return n
}


// Доход в месяц по графику(ам) зарплаты
function monthlyFromSchedules(rows: Record<string, unknown>[]): number {
  let total = 0
  for (const r of rows) {
    if (r.is_active === false || r.active === false) continue
    const amount = Number(r.amount ?? 0) || 0
    const amount2 = Number(r.amount_2 ?? 0) || 0
    const words = Object.values(r).filter((v): v is string => typeof v === 'string')
    if (words.includes('weekly')) total += (amount * 52) / 12
    else if (words.includes('twice_monthly')) total += amount + amount2
    else total += amount
  }
  return Math.round(total)
}


type Stored = { extra: string; order: string[]; excluded: string[]; income: string }


function readStore(key: string): Stored {
  const empty: Stored = { extra: '', order: [], excluded: [], income: '' }
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return empty
    const s = JSON.parse(raw)
    return {
      extra: typeof s.extra === 'string' ? s.extra : '',
      order: Array.isArray(s.order) ? s.order : [],
      excluded: Array.isArray(s.excluded) ? s.excluded : [],
      income: typeof s.income === 'string' ? s.income : '',
    }
  } catch {
    return empty
  }
}


// Прогноз по месяцам (с учётом каникул)
function simulate(debts: CalcDebt[], order: string[], extra: number): SimResult {
  const result: SimResult = {
    months: null,
    totalInterest: 0,
    closedAt: {},
    firstMonth: {},
    priorityId: null,
    series: [],
  }
  const ordered = order
    .map((id) => debts.find((d) => d.id === id))
    .filter((d): d is CalcDebt => !!d)
  const bal: Record<string, number> = {}
  for (const d of ordered) bal[d.id] = d.balance
  const sum = () => ordered.reduce((s, d) => s + bal[d.id], 0)
  result.series.push(sum())
  if (ordered.reduce((s, d) => s + d.minPay, 0) + extra <= 0 || ordered.length === 0) {
    return result
  }


  for (let m = 1; m <= MAX_MONTHS; m++) {
    const active = (d: CalcDebt) => m > d.holidayMonths


    for (const d of ordered) {
      if (bal[d.id] > 0.005 && (active(d) || d.holidayInterest)) {
        const interest = (bal[d.id] * d.rate) / 1200
        bal[d.id] += interest
        result.totalInterest += interest
      }
    }


    // платежи освободившихся долгов остаются в общей сумме
    let budget = extra + ordered.reduce((s, d) => (active(d) ? s + d.minPay : s), 0)


    for (const d of ordered) {
      if (bal[d.id] > 0.005 && active(d)) {
        const pay = Math.min(bal[d.id], d.minPay)
        bal[d.id] -= pay
        budget -= pay
        if (m === 1) result.firstMonth[d.id] = pay
      }
    }
    for (const d of ordered) {
      if (bal[d.id] > 0.005 && active(d) && budget > 0.005) {
        const pay = Math.min(bal[d.id], budget)
        bal[d.id] -= pay
        budget -= pay
        if (m === 1) {
          result.firstMonth[d.id] = (result.firstMonth[d.id] ?? 0) + pay
          if (!result.priorityId && pay > 0.005) result.priorityId = d.id
        }
      }
    }
    for (const d of ordered) {
      if (bal[d.id] <= 0.005 && result.closedAt[d.id] == null) {
        result.closedAt[d.id] = m
        bal[d.id] = 0
      }
    }
    result.series.push(sum())
    if (sum() <= 0.005) {
      result.months = m
      return result
    }
  }
  return result
}


function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{text}</span>
      {children}
    </label>
  )
}


function CalcContent({ spaceId, isShared }: { spaceId: string; isShared: boolean }) {
  const qc = useQueryClient()
  const key = `debt-calc:${spaceId}`
  const [init] = useState(() => readStore(key))


  const [extraInput, setExtraInput] = useState(init.extra)
  const [orderIds, setOrderIds] = useState<string[]>(init.order)
  const [excluded, setExcluded] = useState<string[]>(init.excluded)
  const [incomeInput, setIncomeInput] = useState(init.income)
  const [picked, setPicked] = useState<Strategy | null>(null)


  const [living, setLiving] = useState<Living>(EMPTY_LIVING)
  const [savedSnap, setSavedSnap] = useState(JSON.stringify(EMPTY_LIVING))
  const [livingReady, setLivingReady] = useState(false)


  // запоминаем настройки на этом устройстве
  useEffect(() => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ extra: extraInput, order: orderIds, excluded, income: incomeInput }),
      )
    } catch {
      // ничего страшного
    }
  }, [key, extraInput, orderIds, excluded, incomeInput])


  // долги и их остатки
  const dataQ = useQuery({
    queryKey: ['debt-calc', spaceId],
    refetchOnMount: 'always',
    queryFn: async () => {
      const d = await supabase
        .from('debts')
        .select('*')
        .eq('space_id', spaceId)
        .eq('is_closed', false)
        .order('created_at')
      if (d.error) throw new Error(d.error.message)


      const p = await supabase
        .from('transactions')
        .select('id,debt_id,date,amount,wallet_id,created_at')
        .eq('space_id', spaceId)
        .eq('type', 'expense')
        .not('debt_id', 'is', null)
      if (p.error) throw new Error(p.error.message)


      const pays: DebtPayment[] = (p.data ?? []).map((r) => ({
        id: r.id,
        debt_id: r.debt_id as string,
        date: r.date,
        amount: Number(r.amount),
        wallet_id: r.wallet_id,
        created_at: r.created_at,
      }))


      const rows: Debt[] = (d.data ?? []).map(
        (r) =>
          ({
            ...r,
            total_amount: Number(r.total_amount),
            interest_rate: r.interest_rate == null ? null : Number(r.interest_rate),
            monthly_payment: r.monthly_payment == null ? null : Number(r.monthly_payment),
          }) as Debt,
      )


      const todayKey = today()
      const list: CalcDebt[] = rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          balance: calcBalance(row, pays).balance,
          rate: Number(row.interest_rate ?? 0),
          minPay: Number(row.monthly_payment ?? 0),
          holidayMonths: holidayMonthsFor(row, todayKey),
          holidayInterest: row.holiday_interest !== false,
          holidayUntil: row.holiday_until ?? null,
        }))
        .filter((x) => x.balance > 0.5)
      return list
    },
  })


  // сохранённые расходы на жизнь
  const livingQ = useQuery({
    queryKey: ['living-expenses', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('living_expenses')
        .select('*')
        .eq('space_id', spaceId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data ?? null) as Record<string, unknown> | null
    },
  })


  useEffect(() => {
    if (livingReady || !livingQ.isSuccess) return
    const row = livingQ.data
    const next: Living = { ...EMPTY_LIVING }
    if (row) for (const f of LIVING_FIELDS) next[f.key] = numToInput(row[f.key])
    setLiving(next)
    setSavedSnap(JSON.stringify(next))
    setLivingReady(true)
  }, [livingReady, livingQ.isSuccess, livingQ.data])


  // доход по графику зарплаты (только в личном бюджете)
  const payQ = useQuery({
    queryKey: ['calc-income', spaceId],
    enabled: !isShared,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pay_schedules')
        .select('*')
        .eq('space_id', spaceId)
      if (error) return 0
      return monthlyFromSchedules((data ?? []) as Record<string, unknown>[])
    },
  })


  // сколько в среднем тратили за последние 3 месяца (без платежей по долгам)
  const avgQ = useQuery({
    queryKey: ['living-avg', spaceId],
    queryFn: async () => {
      const from = new Date()
      from.setDate(from.getDate() - 90)
      const { data, error } = await supabase
        .from('transactions')
        .select('amount')
        .eq('space_id', spaceId)
        .eq('type', 'expense')
        .is('debt_id', null)
        .gte('date', dateKey(from))
      if (error) return 0
      const total = (data ?? []).reduce((s, r: { amount: unknown }) => s + Number(r.amount), 0)
      return Math.round(total / 3)
    },
  })


  const saveLiving = useMutation({
    mutationFn: async (v: Living) => {
      const row: Record<string, unknown> = {
        space_id: spaceId,
        updated_at: new Date().toISOString(),
      }
      for (const f of LIVING_FIELDS) row[f.key] = Math.max(0, parseNum(v[f.key]))
      const { error } = await supabase
        .from('living_expenses')
        .upsert(row, { onConflict: 'space_id,user_id' })
      if (error) throw new Error(error.message)
    },
    onSuccess: async (_d, v) => {
      setSavedSnap(JSON.stringify(v))
      await qc.invalidateQueries({ queryKey: ['living-expenses', spaceId] })
    },
  })


  const header = (
    <PageTitle
      title="Калькулятор долгов"
      hint="Подскажет, сколько можно вносить сверху и какой долг закрывать первым."
    />
  )


  if (dataQ.isLoading) return <p className="sb-muted text-sm">Считаем…</p>


  if (dataQ.error) {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
          Не удалось загрузить долги: {(dataQ.error as Error).message}
        </p>
      </div>
    )
  }


  const debts = dataQ.data ?? []


  if (debts.length === 0) {
    return (
      <div className="space-y-4">
        {header}
        <section data-section="calculator" className={`${card} space-y-3`}>
          <p className="text-sm">
            Открытых долгов нет, считать нечего. Добавьте кредиты и долги, и калькулятор их
            подхватит.
          </p>
          <Link to="/debts" className="sb-link text-sm font-semibold underline">
            Перейти в «Долги и кредиты»
          </Link>
        </section>
      </div>
    )
  }


  // ---------- расчёт ----------
  const inc = debts.filter((d) => !excluded.includes(d.id))
  const extra = Math.max(0, parseNum(extraInput))
  const minNow = inc.reduce((s, d) => (d.holidayMonths > 0 ? s : s + d.minPay), 0)
  const minLater = inc.reduce((s, d) => (d.holidayMonths > 0 ? s + d.minPay : s), 0)
  const budgetNow = minNow + extra
  const anyBudget = minNow + minLater + extra
  const balanceTotal = inc.reduce((s, d) => s + d.balance, 0)


  const scheduleIncome = payQ.data ?? 0
  const income = incomeInput.trim() ? Math.max(0, parseNum(incomeInput)) : scheduleIncome
  const livingTotal = LIVING_FIELDS.reduce((s, f) => s + Math.max(0, parseNum(living[f.key])), 0)
  const free = income - livingTotal - minNow
  const hasIncome = income > 0
  const dirty = JSON.stringify(living) !== savedSnap
  const avg = avgQ.data ?? 0


  const full = [
    ...orderIds.filter((id) => debts.some((d) => d.id === id)),
    ...debts.map((d) => d.id).filter((id) => !orderIds.includes(id)),
  ]
  const customOrder = full.filter((id) => inc.some((d) => d.id === id))
  const orders: Record<Strategy, string[]> = {
    avalanche: [...inc].sort((a, b) => b.rate - a.rate || a.balance - b.balance).map((d) => d.id),
    snowball: [...inc].sort((a, b) => a.balance - b.balance).map((d) => d.id),
    custom: customOrder,
  }
  const results: Record<Strategy, SimResult> = {
    avalanche: simulate(inc, orders.avalanche, extra),
    snowball: simulate(inc, orders.snowball, extra),
    custom: simulate(inc, orders.custom, extra),
  }


  const a = results.avalanche
  const s = results.snowball
  let best: 'avalanche' | 'snowball' = 'avalanche'
  if (a.months === null && s.months !== null) best = 'snowball'
  else if (a.months !== null && s.months !== null && s.totalInterest < a.totalInterest - 1)
    best = 'snowball'


  let starred: 'avalanche' | 'snowball' | null = best
  if (a.months !== null && s.months !== null) {
    if (Math.abs(a.totalInterest - s.totalInterest) <= 1 && a.months === s.months) starred = null
  } else if (a.months === null && s.months === null) {
    starred = null
  }


  const chosen: Strategy = picked ?? best
  const res = results[chosen]
  const chosenOrder = orders[chosen]
  const debtOf = (id: string) => inc.find((d) => d.id === id)
  const nameOf = (id: string) => debtOf(id)?.name ?? ''


  const diffInterest = Math.abs(a.totalInterest - s.totalInterest)
  const diffMonths = a.months !== null && s.months !== null ? Math.abs(a.months - s.months) : 0


  function move(id: string, dir: -1 | 1) {
    const vis = [...customOrder]
    const i = vis.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= vis.length) return
    ;[vis[i], vis[j]] = [vis[j], vis[i]]
    setOrderIds([...vis, ...full.filter((x) => !vis.includes(x))])
  }


  function toggle(id: string) {
    setExcluded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }


  const cards: { id: Strategy; title: string; hint: string }[] = [
    {
      id: 'avalanche',
      title: 'Сначала самый дорогой',
      hint: 'Сверху — долг с самой высокой ставкой. Переплата минимальная.',
    },
    {
      id: 'snowball',
      title: 'Сначала самый маленький',
      hint: 'Мелкие долги закрываются быстрее, платёж освобождается и идёт дальше.',
    },
    {
      id: 'custom',
      title: 'Мой порядок',
      hint: 'Вы сами решаете, что идёт первым, например долг маме.',
    },
  ]


  const addOptions = [1000, 3000, 5000]
  const ring = { boxShadow: '0 0 0 2px var(--accent)' }


  let incomeHint: string
  if (isShared) {
    incomeHint =
      'В общем бюджете зарплата не хранится, поэтому введите доход вручную (например, свою долю).'
  } else if (scheduleIncome > 0 && !incomeInput.trim()) {
    incomeHint = `Взято из графика зарплаты: ${formatMoney(scheduleIncome)} в месяц. Можно ввести свою сумму, если зарплата меняется.`
  } else if (scheduleIncome > 0) {
    incomeHint = `По графику зарплаты выходит ${formatMoney(scheduleIncome)} в месяц. Очистите поле, чтобы вернуться к этой сумме.`
  } else {
    incomeHint = 'График зарплаты не задан. Введите средний доход в месяц.'
  }


  return (
    <div className="space-y-4">
      {header}


      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile
          icon="briefcase"
          value={hasIncome ? formatMoney(Math.round(income)) : '—'}
          label="Доход в месяц"
          color="mint"
        />
        <Tile
          icon="wallet"
          value={formatMoney(Math.round(livingTotal))}
          label="Расходы на жизнь"
          color="cream"
        />
        <Tile
          icon="bank"
          value={formatMoney(Math.round(minNow))}
          label="Платежи по долгам"
          color="pink"
        />
        <Tile
          icon="check"
          value={hasIncome ? formatMoney(Math.round(Math.abs(free))) : '—'}
          label={!hasIncome ? 'Укажите доход' : free >= 0 ? 'Свободно в месяц' : 'Не хватает'}
          color="lavender"
        />
      </div>


      {/* Долги */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="bank"
          title="Ваши долги сейчас"
          hint="Уберите галочку, чтобы посмотреть расчёт без долга."
        />
        <ul className="space-y-2">
          {debts.map((d) => {
            const on = !excluded.includes(d.id)
            const onHol = d.holidayMonths > 0
            const weak = !onHol && d.minPay > 0 && d.minPay <= (d.balance * d.rate) / 1200
            return (
              <li key={d.id}>
                <label
                  className={`${rowClass} flex cursor-pointer items-start gap-3 ${on ? '' : 'opacity-60'}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(d.id)}
                    className="mt-0.5 h-5 w-5 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{d.name}</span>
                    <span className="sb-muted block text-sm">
                      осталось {formatMoney(Math.round(d.balance))} · ставка{' '}
                      {String(d.rate).replace('.', ',')}% ·{' '}
                      {d.minPay > 0 ? `платёж ${formatMoney(d.minPay)} в мес.` : 'платёж не указан'}
                    </span>
                    {onHol && d.holidayUntil && (
                      <span className="mt-1 block text-xs font-semibold text-amber-800">
                        Каникулы до {formatDate(d.holidayUntil)}: платить пока не нужно
                        {d.holidayInterest
                          ? ', проценты начисляются'
                          : ', проценты не начисляются'}
                      </span>
                    )}
                    {weak && (
                      <span className="mt-1 flex items-start gap-1 text-xs text-amber-800">
                        <Icon name="alert" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Платёж меньше начисляемых процентов: сам по себе долг не уменьшается.
                      </span>
                    )}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <div className="sb-plate rounded-2xl p-3 text-sm">
          Всего осталось: <b>{formatMoney(Math.round(balanceTotal))}</b>
          <br />
          Обязательные платежи сейчас: <b>{formatMoney(Math.round(minNow))}</b> в месяц
          {minLater > 0 && (
            <>
              <br />
              Добавится после каникул: <b>{formatMoney(Math.round(minLater))}</b> в месяц
            </>
          )}
        </div>
      </section>


      {/* Расходы на жизнь */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="wallet"
          title="Расходы на жизнь"
          hint="Сколько в месяц уходит на обязательное, кроме платежей по долгам."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {LIVING_FIELDS.map((f) => (
            <Label key={f.key} text={`${f.label}, ₽`}>
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="0"
                value={living[f.key]}
                onChange={(e) => setLiving((cur) => ({ ...cur, [f.key]: e.target.value }))}
              />
            </Label>
          ))}
        </div>
        <div className="sb-plate rounded-2xl p-3 text-sm">
          Итого расходов на жизнь: <b>{formatMoney(Math.round(livingTotal))}</b> в месяц
        </div>
        {avg > 0 && (
          <p className="sb-muted text-xs">
            Для ориентира: за последние 3 месяца вы записывали в среднем около{' '}
            <b>{formatMoney(avg)}</b> расходов в месяц (без платежей по долгам). В эту сумму
            попали и необязательные траты.
          </p>
        )}
        {livingQ.isError && (
          <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
            Не удалось загрузить сохранённые расходы: {(livingQ.error as Error).message}
          </p>
        )}
        {saveLiving.isError && (
          <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
            Не удалось сохранить: {(saveLiving.error as Error).message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={btnPrimary}
            disabled={!livingReady || !dirty || saveLiving.isPending}
            onClick={() => saveLiving.mutate(living)}
          >
            {saveLiving.isPending ? 'Сохраняем…' : 'Сохранить расходы'}
          </button>
          {livingReady && !dirty && !saveLiving.isPending && (
            <span className="sb-muted text-sm">Сохранено</span>
          )}
        </div>
      </section>


      {/* Бюджет на месяц */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="briefcase"
          title="Бюджет на месяц"
          hint="Доход минус расходы на жизнь минус обязательные платежи."
        />
        <Label text="Доход в месяц, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            value={incomeInput}
            onChange={(e) => setIncomeInput(e.target.value)}
            placeholder={scheduleIncome > 0 ? String(scheduleIncome) : '0'}
          />
        </Label>
        <p className="sb-muted text-xs">{incomeHint}</p>


        <div className="sb-plate space-y-1 rounded-2xl p-3 text-sm">
          <p className="flex justify-between gap-3">
            <span>Доход</span>
            <b>{formatMoney(Math.round(income))}</b>
          </p>
          <p className="flex justify-between gap-3">
            <span>− Расходы на жизнь</span>
            <b>{formatMoney(Math.round(livingTotal))}</b>
          </p>
          <p className="flex justify-between gap-3">
            <span>− Обязательные платежи по долгам</span>
            <b>{formatMoney(Math.round(minNow))}</b>
          </p>
        </div>


        {hasIncome ? (
          <div
            className={`rounded-2xl p-3 text-sm ${free < 0 ? 'sb-alert' : 'sb-plate'}`}
          >
            {free >= 0 ? (
              <>
                Остаётся свободно:{' '}
                <b className="font-serif text-lg">{formatMoney(Math.round(free))}</b> в месяц. Эти
                деньги можно добавлять сверху к платежам по долгам.
              </>
            ) : (
              <>
                Не хватает:{' '}
                <b className="font-serif text-lg">{formatMoney(Math.round(-free))}</b> в месяц.
                Доходов не хватает на расходы и обязательные платежи. Проверьте расходы или
                спросите в банке, можно ли уменьшить платёж.
              </>
            )}
          </div>
        ) : (
          <p className="sb-muted text-sm">Укажите доход, чтобы увидеть, сколько остаётся.</p>
        )}
        {minLater > 0 && (
          <p className="sb-muted text-xs">
            Когда закончатся кредитные каникулы, платежи вырастут на{' '}
            {formatMoney(Math.round(minLater))} в месяц. Расчёт ниже это учитывает.
          </p>
        )}
      </section>


      {/* Сколько сверху */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="plus"
          title="Сколько добавлять сверху?"
          hint="Сумма в месяц сверх обязательных платежей."
        />
        <p className="sb-muted text-xs">
          Если по долгу маме платежа нет, эти деньги и пойдут на него (поставьте его первым в «Моём
          порядке»).
        </p>
        <Label text="Сверху в месяц, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            value={extraInput}
            onChange={(e) => setExtraInput(e.target.value)}
            placeholder="0"
          />
        </Label>
        <div className="flex flex-wrap gap-2">
          {[0, 1000, 3000, 5000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setExtraInput(v === 0 ? '' : String(v))}
              className={extra === v ? `${btnPrimary} sb-btn-sm` : btnSmall}
            >
              {v === 0 ? '0' : formatMoney(v)}
            </button>
          ))}
          {free >= 1 && (
            <button
              type="button"
              onClick={() => setExtraInput(String(Math.floor(free)))}
              className={btnSmall}
            >
              Всё свободное: {formatMoney(Math.floor(free))}
            </button>
          )}
        </div>
        {hasIncome && extra > Math.max(free, 0) + 0.5 && (
          <p className="text-sm text-amber-800">
            Это больше, чем остаётся после расходов и платежей ({formatMoney(Math.max(0, Math.round(free)))}
            ). Убедитесь, что такая сумма вам по силам.
          </p>
        )}
      </section>


      {inc.length === 0 && <div className={emptyBox}>Отметьте галочкой хотя бы один долг.</div>}


      {inc.length > 0 && anyBudget <= 0 && (
        <div className={emptyBox}>
          Ни у одного долга не указан платёж, и сверху ничего не добавлено. Введите сумму выше,
          чтобы увидеть расчёт.
        </div>
      )}


      {inc.length > 0 && anyBudget > 0 && (
        <>
          {/* Способы */}
          <section data-section="calculator" className={`${card} space-y-3`}>
            <CardHead icon="target" title="Выберите способ" />
            <div className="grid gap-2.5 sm:grid-cols-3">
              {cards.map((c) => {
                const r = results[c.id]
                const on = chosen === c.id
                const cheapest = Math.min(
                  a.months === null ? Infinity : a.totalInterest,
                  s.months === null ? Infinity : s.totalInterest,
                )
                const extraCost = c.id === 'custom' ? r.totalInterest - cheapest : 0
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(c.id)}
                    style={on ? ring : undefined}
                    className="sb-plate rounded-2xl p-3 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{c.title}</p>
                      {starred === c.id && (
                        <span className="sb-chip sb-chip-sm shrink-0 px-2 text-xs font-semibold">
                          Выгоднее
                        </span>
                      )}
                    </div>
                    <p className="sb-muted mt-1 text-xs">{c.hint}</p>
                    <p className="sb-muted mt-3 text-xs">Свободны через</p>
                    <p className="font-serif text-xl font-bold">
                      {r.months === null ? 'не получится' : monthsText(r.months)}
                    </p>
                    {r.months !== null && (
                      <>
                        <p className="sb-muted mt-2 text-xs">Проценты (переплата)</p>
                        <p className="font-serif text-lg font-bold">
                          {formatMoney(Math.round(r.totalInterest))}
                        </p>
                        {c.id === 'custom' && Number.isFinite(extraCost) && extraCost > 1 && (
                          <p className="sb-muted mt-1 text-xs">
                            Дороже самого выгодного на {formatMoney(Math.round(extraCost))}
                          </p>
                        )}
                      </>
                    )}
                    {on && <p className="sb-ink-accent mt-2 text-xs font-semibold">Выбрано</p>}
                  </button>
                )
              })}
            </div>


            {a.months !== null && s.months !== null && (
              <p className="text-sm">
                {diffInterest <= 1 && diffMonths === 0
                  ? 'Оба способа дают одинаковый результат — выбирайте любой.'
                  : `Разница между способами: ${formatMoney(Math.round(diffInterest))} и ${
                      diffMonths === 0 ? 'сроки одинаковые' : monthsText(diffMonths)
                    }.${
                      diffInterest < 5000
                        ? ' Разница небольшая, поэтому можно выбрать тот способ, который вам психологически легче.'
                        : ''
                    }`}
              </p>
            )}
          </section>


          {/* Мой порядок */}
          {chosen === 'custom' && (
            <section data-section="calculator" className={`${card} space-y-3`}>
              <CardHead
                icon="tasks"
                title="Ваш порядок"
                hint="Деньги сверху идут на самый верхний долг, а когда он закроется, на следующий."
              />
              <ol className="space-y-2">
                {customOrder.map((id, i) => (
                  <li key={id} className={`${rowClass} flex items-center gap-3`}>
                    <span className="sb-chip sb-chip-sm shrink-0 font-bold">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(id)}</span>
                    <button
                      type="button"
                      aria-label="Выше"
                      disabled={i === 0}
                      onClick={() => move(id, -1)}
                      className={`${btnSmall} disabled:opacity-30`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="Ниже"
                      disabled={i === customOrder.length - 1}
                      onClick={() => move(id, 1)}
                      className={`${btnSmall} disabled:opacity-30`}
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}


          {res.months === null ? (
            <div className="sb-alert flex items-start gap-2 rounded-2xl p-3 text-sm">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                При таких платежах долги не закроются: проценты съедают платежи. Добавьте сумму
                «сверху» или узнайте в банке, можно ли увеличить платёж.
              </p>
            </div>
          ) : (
            <>
              {/* План на месяц */}
              <section data-section="calculator" className={`${card} space-y-3`}>
                <CardHead icon="calendar" title="План на этот месяц" />
                <ul className="space-y-2">
                  {chosenOrder.map((id) => {
                    const d = debtOf(id)
                    const pay = res.firstMonth[id] ?? 0
                    const onHol = !!d && d.holidayMonths > 0
                    const first = res.priorityId === id
                    return (
                      <li
                        key={id}
                        style={first ? ring : undefined}
                        className={`${rowClass} flex items-baseline justify-between gap-3`}
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold">{nameOf(id)}</span>
                          {first && (
                            <span className="sb-ink-accent block text-xs">
                              сюда в первую очередь идут «лишние» деньги
                            </span>
                          )}
                          {onHol && d && d.holidayUntil && (
                            <span className="block text-xs text-amber-800">
                              Каникулы до {formatDate(d.holidayUntil)}. Потом добавится платёж{' '}
                              {formatMoney(d.minPay)}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-serif text-lg font-bold">
                          {onHol ? '—' : formatMoney(Math.round(pay))}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-sm">
                  Всего в этом месяце: <b>{formatMoney(Math.round(budgetNow))}</b>
                </p>
              </section>


              {/* Когда закроется */}
              <section data-section="calculator" className={`${card} space-y-3`}>
                <CardHead icon="clock" title="Когда закроется каждый долг" />
                <ul className="space-y-2">
                  {Object.entries(res.closedAt)
                    .sort((x, y) => x[1] - y[1])
                    .map(([id, m]) => (
                      <li
                        key={id}
                        className={`${rowClass} flex items-baseline justify-between gap-3`}
                      >
                        <span className="min-w-0 truncate font-semibold">{nameOf(id)}</span>
                        <span className="shrink-0 text-right text-sm">
                          {monthLabel(m - 1)}
                          <span className="sb-muted block text-xs">через {monthsText(m)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </section>


              {/* Картинка */}
              <section data-section="calculator" className={`${card} space-y-3`}>
                <CardHead icon="receipt" title="Как уменьшается общий долг" />
                <Chart series={res.series} months={res.months} />
              </section>
            </>
          )}


          {/* А если больше */}
          <section data-section="calculator" className={`${card} space-y-3`}>
            <CardHead icon="arrowRight" title="А если добавлять больше?" />
            <ul className="space-y-2">
              {addOptions.map((add) => {
                const r = simulate(inc, chosenOrder, extra + add)
                let text: string
                if (r.months === null) {
                  text = 'долги всё равно не закроются'
                } else if (res.months === null) {
                  text = `долги закроются через ${monthsText(r.months)}`
                } else {
                  const earlier = res.months - r.months
                  const saved = Math.round(res.totalInterest - r.totalInterest)
                  text =
                    earlier > 0
                      ? `на ${monthsText(earlier)} раньше, на ${formatMoney(Math.max(0, saved))} меньше процентов`
                      : 'срок почти не меняется'
                }
                return (
                  <li key={add} className={`${rowClass} text-sm`}>
                    <b>+{formatMoney(add)} в месяц</b> → {text}
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}


      <p className="sb-muted text-xs">
        Это приблизительный расчёт: проценты считаются раз в месяц, а банк может считать иначе. На
        кредитных каникулах расчёт предполагает, что набежавшие проценты потом прибавляются к долгу.
        Если по договору есть штрафы за досрочное погашение, учитывайте их отдельно. Остатки
        берутся из раздела «Долги и кредиты».
      </p>
    </div>
  )
}


function Chart({ series, months }: { series: number[]; months: number }) {
  const step = Math.max(1, Math.ceil(months / 9))
  const idx: number[] = []
  for (let i = 0; i < months; i += step) idx.push(i)
  idx.push(months)
  const max = Math.max(...idx.map((i) => series[i] ?? 0), 1)
  const now = new Date()


  function label(k: number): string {
    if (k === 0) return 'сейчас'
    const d = new Date(now.getFullYear(), now.getMonth() + (k - 1), 1)
    return `${SHORT[d.getMonth()]}\n’${String(d.getFullYear()).slice(2)}`
  }


  return (
    <div>
      <div className="flex items-end gap-1.5">
        {idx.map((k) => {
          const v = series[k] ?? 0
          const h = v > 0 ? Math.max(6, (v / max) * 130) : 4
          return (
            <div key={k} className="flex min-w-0 flex-1 flex-col items-center justify-end">
              <span className="mb-1 text-[11px] font-semibold">{compact(v)}</span>
              <div
                className={`w-full rounded-t-md ${v > 0 ? '' : 'bg-emerald-500'}`}
                style={v > 0 ? { height: `${h}px`, background: 'var(--accent)' } : { height: `${h}px` }}
              />
              <span className="sb-muted mt-1 whitespace-pre-line text-center text-[11px] leading-tight">
                {label(k)}
              </span>
            </div>
          )
        })}
      </div>
      <p className="sb-muted mt-3 text-xs">
        Каждый столбик — сколько всего останется выплатить к этому времени. Последний зелёный
        столбик — «долгов больше нет».
      </p>
    </div>
  )
}


export default function DebtCalculatorPage() {
  const { space } = useSpace()
  if (!space) return <p className="sb-muted text-sm">Загрузка…</p>
  return <CalcContent key={space.id} spaceId={space.id} isShared={space.type === 'shared'} />
}