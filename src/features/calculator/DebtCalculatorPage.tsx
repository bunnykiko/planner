import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useAuth } from '../auth/useAuth'
import { usePaySchedules } from '../pay/hooks'
import { addDays, type PaySchedule } from '../pay/payDates'
import { btnPrimary, btnSmall, card, inputClass } from '../../components/ui'
import Icon from '../../components/Icon'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { formatDate, formatMoney, today } from '../../lib/format'
import {
  calcBalance,
  dueDateIn,
  isOnHoliday,
  type Debt,
  type DebtPayment,
} from '../debts/debtMath'

type CalcDebt = {
  id: string
  name: string
  balance: number
  rate: number
  minPay: number
  holidayMonths: number // сколько месяцев подряд платить не нужно (каникулы)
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

type Living = {
  groceries: number
  housing: number
  transport: number
  connection: number
  other: number
}
type LivingInputs = Record<keyof Living, string>

const LIVING_FIELDS: { key: keyof Living; label: string; placeholder: string }[] = [
  { key: 'groceries', label: 'Продукты', placeholder: 'Например: 20000' },
  { key: 'housing', label: 'Жильё и коммуналка', placeholder: 'Например: 8000' },
  { key: 'transport', label: 'Транспорт', placeholder: 'Например: 3000' },
  { key: 'connection', label: 'Связь и интернет', placeholder: 'Например: 1000' },
  { key: 'other', label: 'Прочее обязательное', placeholder: 'Лекарства, одежда, дети…' },
]

const EMPTY_LIVING: LivingInputs = {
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

function compact(v: number): string {
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace('.', ',') + 'м'
  if (v >= 1000) return Math.round(v / 1000) + 'к'
  return String(Math.round(v))
}

// Сколько месяцев подряд (считая с этого) платить не нужно из-за каникул
function holidayMonthsOf(d: Debt, todayKey: string): number {
  if (!isOnHoliday(d, todayKey) || !d.holiday_until) return 0
  const now = new Date(todayKey + 'T00:00:00')
  const day = d.payment_day ?? 1
  let k = 0
  while (k < 120) {
    const dt = new Date(now.getFullYear(), now.getMonth() + k, 1)
    if (dueDateIn(day, dt.getFullYear(), dt.getMonth()) >= d.holiday_until) break
    k++
  }
  return k
}

// Доход в месяц по графику зарплаты (примерно)
function monthlyFromSchedule(s: PaySchedule): number {
  const a = Number(s.amount ?? 0)
  const b = Number(s.amount_2 ?? 0)
  switch (s.kind) {
    case 'weekly':
      return (a * 52) / 12
    case 'monthly':
      return a
    case 'twice_monthly':
      return a + b
    default:
      return 0
  }
}

// Прогноз по месяцам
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
  const totalMin = ordered.reduce((s, d) => s + d.minPay, 0)
  if (totalMin + extra <= 0 || ordered.length === 0) return result

  for (let m = 1; m <= MAX_MONTHS; m++) {
    // проценты (на каникулах они могут не начисляться)
    for (const d of ordered) {
      if (bal[d.id] > 0.005) {
        const frozen = m <= d.holidayMonths && !d.holidayInterest
        if (!frozen) {
          const interest = (bal[d.id] * d.rate) / 1200
          bal[d.id] += interest
          result.totalInterest += interest
        }
      }
    }

    // обязательные платежи (на каникулах их нет); освободившиеся деньги остаются в общей сумме
    let budget =
      ordered.reduce((s, d) => s + (m > d.holidayMonths ? d.minPay : 0), 0) + extra
    for (const d of ordered) {
      if (m === 1) result.firstMonth[d.id] = 0
      if (bal[d.id] > 0.005 && m > d.holidayMonths) {
        const pay = Math.min(bal[d.id], d.minPay)
        bal[d.id] -= pay
        budget -= pay
        if (m === 1) result.firstMonth[d.id] = pay
      }
    }

    // остальное — по порядку, но не на долги, которые сейчас на каникулах
    for (const d of ordered) {
      if (bal[d.id] > 0.005 && budget > 0.005 && m > d.holidayMonths) {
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  )
}

export default function DebtCalculatorPage() {
  const { space } = useSpace()
  const { user } = useAuth()
  const qc = useQueryClient()
  const spaceId = space?.id
  const isPersonal = space?.type === 'personal'

  const [extraInput, setExtraInput] = useState('')
  const [incomeInput, setIncomeInput] = useState('')
  const [orderIds, setOrderIds] = useState<string[]>([])
  const [excluded, setExcluded] = useState<string[]>([])
  const [picked, setPicked] = useState<Strategy | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [living, setLiving] = useState<LivingInputs>(EMPTY_LIVING)
  const [livingMsg, setLivingMsg] = useState('')

  const key = `debt-calc:${spaceId ?? ''}`

  // запоминаем настройки на этом устройстве
  useEffect(() => {
    if (!spaceId) return
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const s = JSON.parse(raw)
        setExtraInput(typeof s.extra === 'string' ? s.extra : '')
        setIncomeInput(typeof s.income === 'string' ? s.income : '')
        setOrderIds(Array.isArray(s.order) ? s.order : [])
        setExcluded(Array.isArray(s.excluded) ? s.excluded : [])
      } else {
        setExtraInput('')
        setIncomeInput('')
        setOrderIds([])
        setExcluded([])
      }
    } catch {
      // ничего страшного
    }
    setLoadedKey(key)
  }, [key, spaceId])

  useEffect(() => {
    if (!spaceId || loadedKey !== key) return
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ extra: extraInput, income: incomeInput, order: orderIds, excluded }),
      )
    } catch {
      // ничего страшного
    }
  }, [key, spaceId, loadedKey, extraInput, incomeInput, orderIds, excluded])

  /* ---------- Данные ---------- */

  const dataQ = useQuery({
    queryKey: ['debt-calc', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const todayKey = today()
      const d = await supabase
        .from('debts')
        .select('*')
        .eq('space_id', spaceId!)
        .eq('is_closed', false)
        .order('created_at')
      if (d.error) throw new Error(d.error.message)

      const p = await supabase
        .from('transactions')
        .select('id,debt_id,date,amount,wallet_id,created_at')
        .eq('space_id', spaceId!)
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

      const list: CalcDebt[] = rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          balance: calcBalance(row, pays).balance,
          rate: Number(row.interest_rate ?? 0),
          minPay: Number(row.monthly_payment ?? 0),
          holidayMonths: holidayMonthsOf(row, todayKey),
          holidayInterest: row.holiday_interest !== false,
          holidayUntil: isOnHoliday(row, todayKey) ? (row.holiday_until ?? null) : null,
        }))
        .filter((x) => x.balance > 0.5)
      return list
    },
  })

  const { data: schedules = [] } = usePaySchedules(spaceId ?? '', isPersonal && !!spaceId)

  // расходы на жизнь (хранятся в базе)
  const livingQ = useQuery({
    queryKey: ['living-expenses', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('living_expenses')
        .select('groceries, housing, transport, connection, other')
        .eq('space_id', spaceId!)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) return null
      return {
        groceries: Number(data.groceries),
        housing: Number(data.housing),
        transport: Number(data.transport),
        connection: Number(data.connection),
        other: Number(data.other),
      } as Living
    },
  })

  useEffect(() => {
    if (!livingQ.isSuccess) return
    const v = livingQ.data
    const f = (n: number | undefined) => (n ? String(n) : '')
    setLiving({
      groceries: f(v?.groceries),
      housing: f(v?.housing),
      transport: f(v?.transport),
      connection: f(v?.connection),
      other: f(v?.other),
    })
  }, [livingQ.isSuccess, livingQ.data, spaceId])

  // сколько в среднем тратили за последние 3 месяца (без платежей по долгам)
  const avgQ = useQuery({
    queryKey: ['living-avg', spaceId],
    enabled: !!spaceId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const from = addDays(today(), -90)
      const { data, error } = await supabase
        .from('transactions')
        .select('amount')
        .eq('space_id', spaceId!)
        .eq('type', 'expense')
        .is('debt_id', null)
        .gte('date', from)
      if (error) return null
      const rows = data ?? []
      if (rows.length === 0) return null
      return rows.reduce((s, r) => s + Number(r.amount), 0) / 3
    },
  })

  const saveLiving = useMutation({
    mutationFn: async (v: Living) => {
      if (!spaceId || !user) throw new Error('Не удалось определить пользователя')
      const { error } = await supabase.from('living_expenses').upsert(
        {
          space_id: spaceId,
          user_id: user.id,
          ...v,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'space_id,user_id' },
      )
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['living-expenses'] })
      setLivingMsg('Сохранено')
    },
    onError: (e) => setLivingMsg('Не получилось сохранить: ' + e.message),
  })

  function handleSaveLiving() {
    setLivingMsg('')
    saveLiving.mutate({
      groceries: Math.max(0, parseNum(living.groceries)),
      housing: Math.max(0, parseNum(living.housing)),
      transport: Math.max(0, parseNum(living.transport)),
      connection: Math.max(0, parseNum(living.connection)),
      other: Math.max(0, parseNum(living.other)),
    })
  }

  if (!space) return <p className="sb-muted text-sm">Загрузка…</p>
  if (dataQ.isLoading) return <p className="sb-muted text-sm">Считаем…</p>

  const debts = dataQ.data ?? []

  const title = (
    <PageTitle
      title="Калькулятор долгов"
      hint="Сколько останется после жизни и платежей, сколько вносить и какой долг закрывать первым."
    />
  )

  if (dataQ.error) {
    return (
      <div className="space-y-3">
        {title}
        <p role="alert" className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
          Не удалось загрузить долги: {(dataQ.error as Error).message}
        </p>
      </div>
    )
  }

  if (debts.length === 0) {
    return (
      <div className="space-y-3">
        {title}
        <div className={`${card} space-y-3`}>
          <p className="text-sm">
            Открытых долгов нет, считать нечего. Добавьте кредиты и долги, и калькулятор их
            подхватит.
          </p>
          <Link to="/debts" className="sb-link text-sm">
            Перейти в «Долги и кредиты»
          </Link>
        </div>
      </div>
    )
  }

  /* ---------- Расчёт ---------- */

  const inc = debts.filter((d) => !excluded.includes(d.id))
  const extra = Math.max(0, parseNum(extraInput))
  // платежи, которые нужны прямо сейчас (кредиты на каникулах не считаются)
  const minNow = inc.reduce((s, d) => s + (d.holidayMonths > 0 ? 0 : d.minPay), 0)
  const budget = minNow + extra
  const balanceTotal = inc.reduce((s, d) => s + d.balance, 0)
  const onHoliday = inc.filter((d) => d.holidayMonths > 0)

  const scheduleIncome = Math.round(schedules.reduce((s, x) => s + monthlyFromSchedule(x), 0))
  const incomeValue =
    incomeInput.trim() !== '' ? Math.max(0, parseNum(incomeInput)) : scheduleIncome
  const hasIncome = incomeValue > 0
  const livingTotal = LIVING_FIELDS.reduce((s, f) => s + Math.max(0, parseNum(living[f.key])), 0)
  const free = incomeValue - livingTotal - minNow
  const suggest = Math.max(0, Math.floor(free / 100) * 100)
  const livingAvg = avgQ.data ?? null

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
  const nameOf = (id: string) => inc.find((d) => d.id === id)?.name ?? ''
  const holidayOf = (id: string) => inc.find((d) => d.id === id)?.holidayMonths ?? 0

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
  const chipClass = (on: boolean) => `sb-btn sb-btn-sm ${on ? 'sb-btn-primary' : 'sb-btn-soft'}`

  return (
    <div className="space-y-3">
      {title}

      {/* ---------- Плитки ---------- */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="bank" color="pink" value={formatMoney(Math.round(balanceTotal))} label="Осталось выплатить" />
        <Tile icon="receipt" color="cream" value={formatMoney(Math.round(minNow))} label="Обязательные платежи" />
        <Tile
          icon="wallet"
          color="mint"
          value={hasIncome ? formatMoney(Math.round(incomeValue)) : '—'}
          label="Доход в месяц"
        />
        <Tile
          icon="target"
          color="lavender"
          value={hasIncome ? formatMoney(Math.round(free)) : '—'}
          label={free < 0 && hasIncome ? 'Не хватает' : 'Свободно на долги'}
        />
      </div>

      {/* ---------- Долги ---------- */}
      <section className={`${card} space-y-3`}>
        <CardHead
          icon="bank"
          title="Ваши долги сейчас"
          hint="уберите галочку, чтобы посмотреть расчёт без долга"
        />
        <ul className="space-y-2">
          {debts.map((d) => {
            const on = !excluded.includes(d.id)
            const weak =
              d.holidayMonths === 0 && d.minPay > 0 && d.minPay <= (d.balance * d.rate) / 1200
            return (
              <li key={d.id}>
                <label
                  className={`sb-row cursor-pointer items-start ${on ? '' : 'opacity-55'}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(d.id)}
                    className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug">{d.name}</span>
                    <span className="sb-muted block text-sm">
                      осталось {formatMoney(Math.round(d.balance))} · ставка{' '}
                      {String(d.rate).replace('.', ',')}%
                    </span>
                    <span className="block text-sm">
                      {d.holidayUntil ? (
                        <>
                          <b>Каникулы до {formatDate(d.holidayUntil)}</b>
                          {d.minPay > 0
                            ? `, потом платёж ${formatMoney(d.minPay)} в мес.`
                            : ', платёж не указан'}
                        </>
                      ) : d.minPay > 0 ? (
                        `платёж ${formatMoney(d.minPay)} в мес.`
                      ) : (
                        'платёж не указан'
                      )}
                    </span>
                    {weak && (
                      <span className="mt-1 flex items-center gap-1 text-sm text-amber-800">
                        <Icon name="alert" className="h-4 w-4 shrink-0" />
                        Платёж меньше начисляемых процентов: сам по себе долг не уменьшается.
                      </span>
                    )}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </section>

      {/* ---------- Расходы на жизнь ---------- */}
      <section className={`${card} space-y-3`}>
        <CardHead
          icon="receipt"
          title="Расходы на жизнь"
          hint="обязательные траты в месяц"
        />
        <p className="sb-muted text-sm">
          Сколько в месяц уходит на жизнь без долгов. Эти деньги калькулятор не будет отдавать на
          кредиты.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {LIVING_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder={f.placeholder}
                value={living[f.key]}
                onChange={(e) => {
                  setLivingMsg('')
                  setLiving((cur) => ({ ...cur, [f.key]: e.target.value }))
                }}
              />
            </Field>
          ))}
        </div>

        {livingAvg !== null && (
          <p className="sb-plate text-sm">
            По вашим записям за последние 3 месяца вы тратили в среднем{' '}
            <b>{formatMoney(Math.round(livingAvg))}</b> в месяц (без платежей по долгам).
            Сейчас вы указали <b>{formatMoney(Math.round(livingTotal))}</b>.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSaveLiving}
            disabled={saveLiving.isPending}
            className={btnPrimary}
          >
            {saveLiving.isPending ? 'Сохраняем…' : 'Сохранить расходы'}
          </button>
          {livingMsg && <span className="sb-muted text-sm">{livingMsg}</span>}
        </div>
      </section>

      {/* ---------- Бюджет на месяц ---------- */}
      <section className={`${card} space-y-3`}>
        <CardHead
          icon="wallet"
          title="Бюджет на месяц"
          hint="доход, жизнь, платежи и что остаётся"
        />

        <Field label="Доход в месяц, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder={
              scheduleIncome > 0 ? `Из графика: ${scheduleIncome}` : 'Например: 70000'
            }
            value={incomeInput}
            onChange={(e) => setIncomeInput(e.target.value)}
          />
        </Field>
        <p className="sb-muted -mt-1 text-sm">
          {isPersonal
            ? scheduleIncome > 0
              ? 'Подставлено из графика зарплаты. Можно вписать свою сумму, а если очистить поле, вернётся сумма из графика.'
              : 'В графике зарплаты нет суммы, поэтому впишите доход вручную.'
            : 'Впишите доход в месяц вручную.'}
        </p>

        {hasIncome ? (
          <>
            <ul className="space-y-2">
              <li className="sb-row justify-between text-sm">
                <span>Доход</span>
                <b>{formatMoney(Math.round(incomeValue))}</b>
              </li>
              <li className="sb-row justify-between text-sm">
                <span>Расходы на жизнь</span>
                <b>−{formatMoney(Math.round(livingTotal))}</b>
              </li>
              <li className="sb-row justify-between text-sm">
                <span>Обязательные платежи по долгам</span>
                <b>−{formatMoney(Math.round(minNow))}</b>
              </li>
            </ul>
            <div
              className={`rounded-2xl p-3 ${
                free >= 0 ? 'sb-alert' : 'bg-rose-50 text-rose-800'
              }`}
            >
              {free >= 0 ? (
                <>
                  <p className="text-sm">Остаётся на досрочное погашение</p>
                  <p className="font-serif text-[1.5rem] font-bold leading-tight">
                    {formatMoney(Math.round(free))}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold">
                    Не хватает {formatMoney(Math.round(-free))} в месяц
                  </p>
                  <p className="text-sm">
                    Доход меньше, чем расходы на жизнь и обязательные платежи. Проверьте суммы
                    или поговорите с банком о реструктуризации.
                  </p>
                </>
              )}
            </div>
          </>
        ) : (
          <p className="sb-muted text-sm">
            Введите доход, и здесь появится расчёт: сколько остаётся после жизни и платежей.
          </p>
        )}

        {onHoliday.length > 0 && (
          <div className="sb-plate space-y-1 text-sm">
            {onHoliday.map((d) => (
              <p key={d.id}>
                <b>{d.name}</b>: сейчас каникулы
                {d.holidayUntil ? ` до ${formatDate(d.holidayUntil)}` : ''}. Потом добавится
                платёж {d.minPay > 0 ? formatMoney(d.minPay) : '(сумма не указана)'}, и свободных
                денег станет меньше.
              </p>
            ))}
          </div>
        )}
      </section>

      {/* ---------- Сколько сверху ---------- */}
      <section className={`${card} space-y-3`}>
        <CardHead
          icon="target"
          title="Сколько добавлять сверху?"
          hint="сверх обязательных платежей"
        />
        <p className="sb-muted text-sm">
          Если по долгу маме платежа нет, эти деньги и пойдут на него (поставьте его первым в «Моём
          порядке»). Кредиты на каникулах деньги сверху не получают.
        </p>
        <Field label="Сверху в месяц, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            value={extraInput}
            onChange={(e) => setExtraInput(e.target.value)}
            placeholder="0"
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          {[0, 1000, 3000, 5000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setExtraInput(v === 0 ? '' : String(v))}
              className={chipClass(extra === v)}
            >
              {v === 0 ? '0' : formatMoney(v)}
            </button>
          ))}
          {hasIncome && suggest > 0 && (
            <button
              type="button"
              onClick={() => setExtraInput(String(suggest))}
              className={chipClass(extra === suggest)}
            >
              Всё свободное: {formatMoney(suggest)}
            </button>
          )}
        </div>
        {hasIncome && extra > Math.max(free, 0) + 1 && (
          <p className="flex items-center gap-1.5 text-sm text-amber-800">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            Это больше, чем остаётся после жизни и обязательных платежей (
            {formatMoney(Math.max(0, Math.round(free)))}).
          </p>
        )}
      </section>

      {inc.length === 0 && (
        <div className={`${card} text-sm`}>Отметьте галочкой хотя бы один долг.</div>
      )}

      {inc.length > 0 && budget <= 0 && (
        <div className={`${card} text-sm`}>
          Сейчас платежей по долгам нет (каникулы или платёж не указан), и сверху ничего не
          добавлено. Введите сумму выше, чтобы увидеть расчёт.
        </div>
      )}

      {inc.length > 0 && budget > 0 && (
        <>
          {/* ---------- Способы ---------- */}
          <section className="space-y-2.5">
            <h2 className="px-1 font-serif text-[1.15rem] font-bold">Выберите способ</h2>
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
                    className={`rounded-3xl border-2 p-4 text-left ${
                      on
                        ? 'border-[var(--accent)] bg-[var(--soft)]'
                        : 'border-transparent bg-[var(--surface)] shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold leading-snug">{c.title}</p>
                      {starred === c.id && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[0.7rem] font-bold text-amber-900">
                          Выгоднее
                        </span>
                      )}
                    </div>
                    <p className="sb-muted mt-1 text-sm">{c.hint}</p>
                    <p className="sb-muted mt-3 text-sm">Свободны через</p>
                    <p className="font-serif text-[1.25rem] font-bold leading-tight">
                      {r.months === null ? 'не получится' : monthsText(r.months)}
                    </p>
                    {r.months !== null && (
                      <>
                        <p className="sb-muted mt-2 text-sm">Проценты (переплата)</p>
                        <p className="font-serif text-[1.1rem] font-bold">
                          {formatMoney(Math.round(r.totalInterest))}
                        </p>
                        {c.id === 'custom' && Number.isFinite(extraCost) && extraCost > 1 && (
                          <p className="sb-muted mt-1 text-sm">
                            Дороже самого выгодного на {formatMoney(Math.round(extraCost))}
                          </p>
                        )}
                      </>
                    )}
                    {on && (
                      <p className="sb-ink-accent mt-2 inline-flex items-center gap-1 text-sm font-bold">
                        <Icon name="check" className="h-4 w-4" />
                        Выбрано
                      </p>
                    )}
                  </button>
                )
              })}
            </div>

            {a.months !== null && s.months !== null && (
              <p className="px-1 text-sm">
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

          {/* ---------- Мой порядок ---------- */}
          {chosen === 'custom' && (
            <section className={`${card} space-y-3`}>
              <CardHead icon="tasks" title="Ваш порядок" hint="что закрывать первым" />
              <p className="sb-muted text-sm">
                Обязательные платежи вносятся по всем долгам. Деньги сверху идут на самый верхний
                долг, а когда он закроется, на следующий.
              </p>
              <ol className="space-y-2">
                {customOrder.map((id, i) => (
                  <li key={id} className="sb-row">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold text-white">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 font-semibold">{nameOf(id)}</span>
                    <button
                      type="button"
                      aria-label="Выше"
                      disabled={i === 0}
                      onClick={() => move(id, -1)}
                      className="sb-btn sb-btn-soft sb-btn-sm"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="Ниже"
                      disabled={i === customOrder.length - 1}
                      onClick={() => move(id, 1)}
                      className="sb-btn sb-btn-soft sb-btn-sm"
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {res.months === null ? (
            <div className="sb-alert flex items-start gap-2 text-sm">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                При таких платежах долги не закроются: проценты съедают платежи. Добавьте сумму
                «сверху» или узнайте в банке, можно ли увеличить платёж.
              </p>
            </div>
          ) : (
            <>
              {/* ---------- План на месяц ---------- */}
              <section className={`${card} space-y-3`}>
                <CardHead icon="receipt" title="План на этот месяц" hint="сколько и куда внести" />
                <ul className="space-y-2">
                  {chosenOrder.map((id) => {
                    const pay = res.firstMonth[id] ?? 0
                    const hm = holidayOf(id)
                    return (
                      <li
                        key={id}
                        className={`sb-row justify-between ${
                          res.priorityId === id ? 'ring-2 ring-[var(--accent)]' : ''
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold leading-snug">{nameOf(id)}</span>
                          {hm > 0 && (
                            <span className="sb-muted block text-sm">
                              каникулы, платить не нужно
                            </span>
                          )}
                          {res.priorityId === id && (
                            <span className="sb-ink-accent block text-sm font-semibold">
                              сюда в первую очередь идут «лишние» деньги
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-serif text-[1.1rem] font-bold">
                          {formatMoney(Math.round(pay))}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-sm">
                  Всего на долги в этом месяце: <b>{formatMoney(Math.round(budget))}</b>
                </p>
                {hasIncome && (
                  <p className="sb-muted text-sm">
                    Вместе с расходами на жизнь ({formatMoney(Math.round(livingTotal))}) выходит{' '}
                    {formatMoney(Math.round(budget + livingTotal))} при доходе{' '}
                    {formatMoney(Math.round(incomeValue))}.
                  </p>
                )}
              </section>

              {/* ---------- Когда закроется ---------- */}
              <section className={`${card} space-y-3`}>
                <CardHead icon="calendar" title="Когда закроется каждый долг" hint="по порядку" />
                <ul className="space-y-2">
                  {Object.entries(res.closedAt)
                    .sort((x, y) => x[1] - y[1])
                    .map(([id, m]) => (
                      <li key={id} className="sb-row justify-between">
                        <span className="min-w-0 font-semibold">{nameOf(id)}</span>
                        <span className="shrink-0 text-right text-sm">
                          {monthLabel(m - 1)}
                          <span className="sb-muted block">через {monthsText(m)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </section>

              {/* ---------- График ---------- */}
              <section className={`${card} space-y-3`}>
                <CardHead
                  icon="calculator"
                  title="Как уменьшается общий долг"
                  hint="остаток по месяцам"
                />
                <Chart series={res.series} months={res.months} />
              </section>
            </>
          )}

          {/* ---------- А если больше ---------- */}
          <section className={`${card} space-y-3`}>
            <CardHead icon="plus" title="А если добавлять больше?" hint="что изменится" />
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
                  <li key={add} className="sb-row text-sm">
                    <span>
                      <b>+{formatMoney(add)} в месяц</b> → {text}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}

      <p className="sb-muted px-1 text-sm">
        Это приблизительный расчёт: проценты считаются раз в месяц, а банк может считать иначе.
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
              <span className="mb-1 text-xs font-bold">{compact(v)}</span>
              <div
                className={`w-full rounded-t-lg ${v > 0 ? 'bg-[var(--accent)]' : 'bg-emerald-500'}`}
                style={{ height: `${h}px` }}
              />
              <span className="sb-muted mt-1 whitespace-pre-line text-center text-xs leading-tight">
                {label(k)}
              </span>
            </div>
          )
        })}
      </div>
      <p className="sb-muted mt-3 text-sm">
        Каждый столбик — сколько всего останется выплатить к этому времени. Последний зелёный
        столбик — «долгов больше нет».
      </p>
    </div>
  )
}