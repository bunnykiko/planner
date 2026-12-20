import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { btnPrimary, btnSmall, card, emptyBox, inputClass, rowClass } from '../../components/ui'
import Icon, { type IconName } from '../../components/Icon'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { formatDate, formatMoney, today } from '../../lib/format'
import {
  calcBalance,
  dueDateIn,
  nextDue,
  type Debt,
  type DebtPayment,
} from '../debts/debtMath'


type CalcDebt = {
  id: string
  name: string
  balance: number
  rate: number
  minPay: number
  holidayMonths: number // сколько ближайших месяцев платёж не нужен (каникулы)
  holidayInterest: boolean
  holidayUntil: string | null
  nextDate: string | null // ближайший неоплаченный платёж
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
const WEEKS = 52 / 12 // недель в месяце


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


type Stored = {
  payout: string
  cushion: string
  share: number
  order: string[]
  excluded: string[]
}


function readStore(key: string): Stored {
  const empty: Stored = { payout: '', cushion: '', share: 100, order: [], excluded: [] }
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return empty
    const s = JSON.parse(raw)
    const share = Number(s.share)
    return {
      payout: typeof s.payout === 'string' ? s.payout : '',
      cushion: typeof s.cushion === 'string' ? s.cushion : '',
      share: Number.isFinite(share) && share >= 0 && share <= 100 ? share : 100,
      order: Array.isArray(s.order) ? s.order : [],
      excluded: Array.isArray(s.excluded) ? s.excluded : [],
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


function PlanRow({
  icon,
  title,
  sub,
  amount,
  ring,
}: {
  icon: IconName
  title: string
  sub?: string
  amount: string
  ring?: boolean
}) {
  return (
    <li
      className={`${rowClass} flex items-center gap-3`}
      style={ring ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
    >
      <span className="sb-chip sb-chip-sm shrink-0">
        <Icon name={icon} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {sub && <span className="sb-muted block text-xs">{sub}</span>}
      </span>
      <span className="shrink-0 font-serif text-lg font-bold">{amount}</span>
    </li>
  )
}


function CalcContent({ spaceId }: { spaceId: string }) {
  const qc = useQueryClient()
  const key = `debt-calc:${spaceId}`
  const [init] = useState(() => readStore(key))


  const [payoutInput, setPayoutInput] = useState(init.payout)
  const [cushionInput, setCushionInput] = useState(init.cushion)
  const [share, setShare] = useState(init.share)
  const [orderIds, setOrderIds] = useState<string[]>(init.order)
  const [excluded, setExcluded] = useState<string[]>(init.excluded)
  const [picked, setPicked] = useState<Strategy | null>(null)


  const [living, setLiving] = useState<Living>(EMPTY_LIVING)
  const [savedSnap, setSavedSnap] = useState(JSON.stringify(EMPTY_LIVING))
  const [livingReady, setLivingReady] = useState(false)


  // запоминаем настройки на этом устройстве
  useEffect(() => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          payout: payoutInput,
          cushion: cushionInput,
          share,
          order: orderIds,
          excluded,
        }),
      )
    } catch {
      // ничего страшного
    }
  }, [key, payoutInput, cushionInput, share, orderIds, excluded])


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
          nextDate: nextDue(row, pays, todayKey)?.date ?? null,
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
      hint="Введите, сколько пришло: калькулятор разложит выплату на жизнь, подушку и платежи по кредитам."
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
  const minNow = inc.reduce((s, d) => (d.holidayMonths > 0 ? s : s + d.minPay), 0)
  const minLater = inc.reduce((s, d) => (d.holidayMonths > 0 ? s + d.minPay : s), 0)
  const balanceTotal = inc.reduce((s, d) => s + d.balance, 0)


  const livingTotal = LIVING_FIELDS.reduce((s, f) => s + Math.max(0, parseNum(living[f.key])), 0)
  const dirty = JSON.stringify(living) !== savedSnap
  const avg = avgQ.data ?? 0


  // Раскладка одной выплаты. Порядок: жизнь → обязательные платежи → подушка → остаток
  const payout = Math.max(0, Math.round(parseNum(payoutInput)))
  const livingWeek = Math.round(livingTotal / WEEKS)
  const cushionWeek = Math.max(0, Math.round(parseNum(cushionInput)))


  const weekShare = (d: CalcDebt) =>
    d.holidayMonths > 0 ? 0 : Math.min(Math.round(d.balance), Math.round(d.minPay / WEEKS))
  const mandBase = inc.reduce((s, d) => s + weekShare(d), 0)


  const livingAlloc = Math.min(payout, livingWeek)
  const rem1 = payout - livingAlloc
  const mandBy: Record<string, number> = {}
  for (const d of inc) {
    mandBy[d.id] =
      mandBase > 0 && rem1 < mandBase ? Math.floor((weekShare(d) * rem1) / mandBase) : weekShare(d)
  }
  const mandAlloc = Object.values(mandBy).reduce((s, x) => s + x, 0)
  const rem2 = rem1 - mandAlloc
  const cushionAlloc = Math.min(rem2, cushionWeek)
  const rem3 = rem2 - cushionAlloc
  const toDebts = Math.floor((rem3 * share) / 100)
  const short = Math.max(0, livingWeek + mandBase - payout)


  function allocate(order: string[]): { by: Record<string, number>; total: number } {
    let left = toDebts
    const by: Record<string, number> = {}
    for (const id of order) {
      const d = inc.find((x) => x.id === id)
      if (!d || d.holidayMonths > 0) continue
      const cap = Math.max(0, Math.floor(d.balance) - (mandBy[id] ?? 0))
      const pay = Math.min(left, cap)
      if (pay > 0) {
        by[id] = pay
        left -= pay
      }
    }
    return { by, total: toDebts - left }
  }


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


  // сколько сверху получается в месяц, если каждую неделю приходит столько же
  const extra = (allocate(orders.avalanche).total * 52) / 12
  const anyBudget = minNow + minLater + extra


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


  const plan = allocate(chosenOrder)
  const keep = rem3 - plan.total
  const firstId = chosenOrder.find((id) => (plan.by[id] ?? 0) > 0)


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


  return (
    <div className="space-y-4">
      {header}


      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile
          icon="briefcase"
          value={payout > 0 ? formatMoney(payout) : '—'}
          label="Пришло"
          color="mint"
        />
        <Tile
          icon="wallet"
          value={formatMoney(livingAlloc + cushionAlloc)}
          label="Жизнь и подушка"
          color="cream"
        />
        <Tile
          icon="bank"
          value={formatMoney(mandAlloc + plan.total)}
          label="На долги"
          color="pink"
        />
        <Tile
          icon="check"
          value={formatMoney(keep)}
          label="Остаётся вам"
          color="lavender"
        />
      </div>


      {/* Сколько пришло */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="briefcase"
          title="Пришла выплата"
          hint="Введите, сколько пришло сегодня. Сумма может быть любой."
        />
        <Label text="Сколько пришло, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            value={payoutInput}
            onChange={(e) => setPayoutInput(e.target.value)}
            placeholder="Например: 10000"
          />
        </Label>
        <div className="flex flex-wrap gap-2">
          {[3000, 5000, 10000, 15000, 20000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setPayoutInput(String(v))}
              className={payout === v ? `${btnPrimary} sb-btn-sm` : btnSmall}
            >
              {formatMoney(v)}
            </button>
          ))}
        </div>


        <Label text="Подушка безопасности с каждой выплаты, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            value={cushionInput}
            onChange={(e) => setCushionInput(e.target.value)}
            placeholder="0"
          />
        </Label>
        <div className="flex flex-wrap gap-2">
          {[0, 500, 1000, 2000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setCushionInput(v === 0 ? '' : String(v))}
              className={cushionWeek === v ? `${btnPrimary} sb-btn-sm` : btnSmall}
            >
              {v === 0 ? 'Не откладывать' : formatMoney(v)}
            </button>
          ))}
        </div>


        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide sb-muted">
            Сколько остатка отдать долгам
          </p>
          <div className="flex flex-wrap gap-2">
            {[100, 75, 50, 25, 0].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setShare(v)}
                className={share === v ? `${btnPrimary} sb-btn-sm` : btnSmall}
              >
                {v}%
              </button>
            ))}
          </div>
          <p className="sb-muted mt-1.5 text-xs">
            Остаток — это то, что осталось после жизни, обязательных платежей и подушки. Часть,
            которую вы не отдаёте долгам, остаётся вам.
          </p>
        </div>
      </section>


      {/* Раскладка */}
      <section data-section="calculator" className={`${card} space-y-3`}>
        <CardHead
          icon="receipt"
          title="Куда отдать эту выплату"
          hint="Сначала жизнь и платежи по долгам, потом подушка, потом остаток."
        />


        {payout <= 0 ? (
          <div className={emptyBox}>Введите, сколько пришло, и всё разложится по местам.</div>
        ) : (
          <>
            {short > 0 && (
              <div className="sb-alert flex items-start gap-2 rounded-2xl p-3 text-sm">
                <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Не хватает <b>{formatMoney(short)}</b> на жизнь и обязательные платежи по
                  долгам. С каждой выплаты нужно минимум{' '}
                  <b>{formatMoney(livingWeek + mandBase)}</b>.
                </p>
              </div>
            )}


            <ul className="space-y-2">
              <PlanRow
                icon="wallet"
                title="Жизнь"
                sub={
                  livingWeek === 0
                    ? 'расходы на жизнь не заполнены, заполните ниже'
                    : livingAlloc < livingWeek
                      ? `нужно ${formatMoney(livingWeek)}, не хватило`
                      : 'продукты, жильё, транспорт, связь'
                }
                amount={formatMoney(livingAlloc)}
              />
              {cushionWeek > 0 && (
                <PlanRow
                  icon="shield"
                  title="Подушка безопасности"
                  sub={
                    cushionAlloc < cushionWeek
                      ? `хотели ${formatMoney(cushionWeek)}, не хватило`
                      : undefined
                  }
                  amount={formatMoney(cushionAlloc)}
                />
              )}
              {chosenOrder.map((id) => {
                const d = debtOf(id)
                if (!d) return null
                const onHol = d.holidayMonths > 0
                const mand = mandBy[id] ?? 0
                const more = plan.by[id] ?? 0
                const parts: string[] = []
                if (onHol && d.holidayUntil) {
                  parts.push(`каникулы до ${formatDate(d.holidayUntil)}`)
                } else {
                  if (mand > 0) parts.push(`обязательно ${formatMoney(mand)}`)
                  if (more > 0) parts.push(`сверху ${formatMoney(more)}`)
                  if (d.minPay > 0 && d.nextDate) {
                    parts.push(`платёж ${formatMoney(d.minPay)} до ${formatDate(d.nextDate)}`)
                  } else if (d.minPay <= 0) {
                    parts.push('платёж не указан')
                  }
                }
                return (
                  <PlanRow
                    key={id}
                    icon="bank"
                    title={d.name}
                    sub={parts.join(' · ')}
                    amount={onHol ? '—' : formatMoney(mand + more)}
                    ring={firstId === id}
                  />
                )
              })}
              <PlanRow
                icon="check"
                title="Остаётся вам"
                sub={rem3 > 0 && share < 100 ? 'на что захотите' : undefined}
                amount={formatMoney(keep)}
              />
            </ul>


            <p className="text-sm">
              Всего раскладывается: <b>{formatMoney(payout)}</b>
            </p>
            <p className="sb-muted text-xs">
              Платежи по кредитам бывают раз в месяц, поэтому с каждой недельной выплаты
              откладывается примерно четверть платежа (платёж × 12 ÷ 52). Эти деньги лучше держать
              отдельно до даты платежа. Расходы на жизнь считаются так же: месячная сумма ÷ 4,33.
              Если денег мало, подушка уменьшается первой, платежи по долгам не трогаются.
            </p>
          </>
        )}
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
          <br />
          С каждой недельной выплаты на это уходит около <b>{formatMoney(livingWeek)}</b>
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


      {inc.length === 0 && <div className={emptyBox}>Отметьте галочкой хотя бы один долг.</div>}


      {inc.length > 0 && anyBudget <= 0 && (
        <div className={emptyBox}>
          Ни у одного долга не указан платёж, и сверху ничего не откладывается. Введите выплату
          выше, чтобы увидеть прогноз.
        </div>
      )}


      {inc.length > 0 && anyBudget > 0 && (
        <>
          {/* Способы */}
          <section data-section="calculator" className={`${card} space-y-3`}>
            <CardHead
              icon="target"
              title="Выберите способ"
              hint="От способа зависит, на какой долг идут деньги «сверху» и в каком порядке они закрываются."
            />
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
            <p className="sb-muted text-xs">
              Прогноз считается так, будто каждую неделю приходит столько же, сколько вы ввели
              выше.
              {extra > 0 && (
                <>
                  {' '}
                  Сверху к обязательным платежам при этом уходит около{' '}
                  {formatMoney(Math.round(extra))} в месяц.
                </>
              )}
            </p>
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
                При таких платежах долги не закроются: проценты съедают платежи. Отдайте долгам
                больше остатка или узнайте в банке, можно ли увеличить платёж.
              </p>
            </div>
          ) : (
            <>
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
            <CardHead icon="arrowRight" title="А если отдавать больше?" />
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
  return <CalcContent key={space.id} spaceId={space.id} />
}