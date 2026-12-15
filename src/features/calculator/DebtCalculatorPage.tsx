import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { card, inputClass } from '../../components/ui'
import { formatMoney } from '../../lib/format'

type DebtRow = {
  id: string
  name: string
  total_amount: number | string
  interest_rate: number | string | null
  monthly_payment: number | string | null
  balance_date: string | null
  balance_at: string | null
  created_at: string
}
type PayRow = {
  debt_id: string | null
  amount: number | string
  date: string
  created_at: string
}
type CalcDebt = {
  id: string
  name: string
  balance: number
  rate: number
  minPay: number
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

// Остаток долга: сумма на дату последней сверки минус часть платежей, пошедшая на долг
function currentBalance(d: DebtRow, pays: PayRow[]): number {
  let bal = Number(d.total_amount)
  const rate = Number(d.interest_rate ?? 0)
  const startDate = d.balance_date ?? d.created_at.slice(0, 10)
  const startAt = d.balance_at ? Date.parse(d.balance_at) : 0
  const mine = pays
    .filter(
      (p) =>
        p.debt_id === d.id &&
        p.date >= startDate &&
        (!startAt || Date.parse(p.created_at) >= startAt),
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  let prev = Date.parse(startDate)
  for (const p of mine) {
    const t = Date.parse(p.date)
    const days = Math.max(0, (t - prev) / 86400000)
    const interest = (bal * rate * days) / 100 / 365
    const principal = Math.max(0, Number(p.amount) - interest)
    bal -= principal
    prev = t
  }
  return Math.max(0, bal)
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
  const budgetTotal = ordered.reduce((s, d) => s + d.minPay, 0) + extra
  const sum = () => ordered.reduce((s, d) => s + bal[d.id], 0)
  result.series.push(sum())
  if (budgetTotal <= 0 || ordered.length === 0) return result

  for (let m = 1; m <= MAX_MONTHS; m++) {
    for (const d of ordered) {
      if (bal[d.id] > 0.005) {
        const interest = (bal[d.id] * d.rate) / 1200
        bal[d.id] += interest
        result.totalInterest += interest
      }
    }
    let budget = budgetTotal
    for (const d of ordered) {
      if (bal[d.id] > 0.005) {
        const pay = Math.min(bal[d.id], d.minPay)
        bal[d.id] -= pay
        budget -= pay
        if (m === 1) result.firstMonth[d.id] = pay
      }
    }
    for (const d of ordered) {
      if (bal[d.id] > 0.005 && budget > 0.005) {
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

export default function DebtCalculatorPage() {
  const { space } = useSpace()
  const spaceId = space?.id

  const [extraInput, setExtraInput] = useState('')
  const [orderIds, setOrderIds] = useState<string[]>([])
  const [excluded, setExcluded] = useState<string[]>([])
  const [picked, setPicked] = useState<Strategy | null>(null)
  const [loadedKey, setLoadedKey] = useState('')

  const key = `debt-calc:${spaceId ?? ''}`

  // запоминаем настройки на этом устройстве
  useEffect(() => {
    if (!spaceId) return
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const s = JSON.parse(raw)
        setExtraInput(typeof s.extra === 'string' ? s.extra : '')
        setOrderIds(Array.isArray(s.order) ? s.order : [])
        setExcluded(Array.isArray(s.excluded) ? s.excluded : [])
      } else {
        setExtraInput('')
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
      localStorage.setItem(key, JSON.stringify({ extra: extraInput, order: orderIds, excluded }))
    } catch {
      // ничего страшного
    }
  }, [key, spaceId, loadedKey, extraInput, orderIds, excluded])

  const dataQ = useQuery({
    queryKey: ['debt-calc', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const d = await supabase
        .from('debts')
        .select(
          'id,name,total_amount,interest_rate,monthly_payment,balance_date,balance_at,created_at',
        )
        .eq('space_id', spaceId!)
        .eq('is_closed', false)
        .order('created_at')
      if (d.error) throw new Error(d.error.message)
      const p = await supabase
        .from('transactions')
        .select('debt_id,amount,date,created_at')
        .eq('space_id', spaceId!)
        .eq('type', 'expense')
        .not('debt_id', 'is', null)
      if (p.error) throw new Error(p.error.message)
      const pays = (p.data ?? []) as PayRow[]
      const list: CalcDebt[] = ((d.data ?? []) as DebtRow[])
        .map((row) => ({
          id: row.id,
          name: row.name,
          balance: currentBalance(row, pays),
          rate: Number(row.interest_rate ?? 0),
          minPay: Number(row.monthly_payment ?? 0),
        }))
        .filter((x) => x.balance > 0.5)
      return list
    },
  })

  if (!space) return <p className="text-slate-600">Загрузка…</p>
  if (dataQ.isLoading) return <p className="text-slate-600">Считаем…</p>

  const debts = dataQ.data ?? []

  const header = (
    <div>
      <h1 className="text-2xl font-bold text-slate-800">🧮 Калькулятор долгов</h1>
      <p className="mt-1 text-slate-600">
        Подскажет, сколько вносить и какой долг закрывать первым.
      </p>
    </div>
  )

  if (dataQ.error) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {header}
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          ⚠️ Не удалось загрузить долги: {(dataQ.error as Error).message}
        </div>
      </div>
    )
  }

  if (debts.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {header}
        <div className={`${card} space-y-3 p-5`}>
          <p className="text-slate-700">
            Открытых долгов нет, считать нечего. Добавьте кредиты и долги, и калькулятор их
            подхватит.
          </p>
          <Link to="/debts" className="font-semibold text-indigo-700 underline">
            Перейти в «Долги и кредиты» →
          </Link>
        </div>
      </div>
    )
  }

  // ---------- расчёт ----------
  const inc = debts.filter((d) => !excluded.includes(d.id))
  const extra = Math.max(0, parseNum(extraInput))
  const minTotal = inc.reduce((s, d) => s + d.minPay, 0)
  const budget = minTotal + extra
  const balanceTotal = inc.reduce((s, d) => s + d.balance, 0)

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

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {header}

      {/* Долги */}
      <div className={`${card} space-y-3 p-5`}>
        <h2 className="text-lg font-semibold text-slate-800">Ваши долги сейчас</h2>
        <p className="text-sm text-slate-600">Уберите галочку, чтобы посмотреть расчёт без долга.</p>
        <ul className="space-y-2">
          {debts.map((d) => {
            const on = !excluded.includes(d.id)
            const weak = d.minPay > 0 && d.minPay <= (d.balance * d.rate) / 1200
            return (
              <li key={d.id}>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 px-4 py-3 ${
                    on ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50 opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(d.id)}
                    className="mt-1 h-5 w-5 shrink-0 accent-indigo-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-800">{d.name}</span>
                    <span className="block text-slate-700">
                      осталось {formatMoney(Math.round(d.balance))} · ставка{' '}
                      {String(d.rate).replace('.', ',')}% ·{' '}
                      {d.minPay > 0 ? `платёж ${formatMoney(d.minPay)} в мес.` : 'платёж не указан'}
                    </span>
                    {weak && (
                      <span className="mt-1 block text-sm text-amber-800">
                        ⚠️ Платёж меньше начисляемых процентов: сам по себе долг не уменьшается.
                      </span>
                    )}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <div className="rounded-xl bg-slate-100 px-4 py-3 text-slate-700">
          Всего осталось: <b>{formatMoney(Math.round(balanceTotal))}</b>
          <br />
          Обязательные платежи: <b>{formatMoney(Math.round(minTotal))}</b> в месяц
        </div>
      </div>

      {/* Сколько сверху */}
      <div className={`${card} space-y-3 p-5`}>
        <h2 className="text-lg font-semibold text-slate-800">Сколько можете добавлять сверху?</h2>
        <p className="text-slate-600">
          Сумма в месяц сверх обязательных платежей. Если по долгу маме платежа нет, эти деньги и
          пойдут на него (поставьте его первым в «Моём порядке»).
        </p>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">Сверху в месяц, ₽</span>
          <input
            className={inputClass}
            inputMode="decimal"
            value={extraInput}
            onChange={(e) => setExtraInput(e.target.value)}
            placeholder="0"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {[0, 1000, 3000, 5000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setExtraInput(v === 0 ? '' : String(v))}
              className={`rounded-xl border-2 px-4 py-2 font-medium ${
                extra === v
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {v === 0 ? '0' : formatMoney(v)}
            </button>
          ))}
        </div>
      </div>

      {inc.length === 0 && (
        <div className={`${card} p-5 text-slate-700`}>Отметьте галочкой хотя бы один долг.</div>
      )}

      {inc.length > 0 && budget <= 0 && (
        <div className={`${card} p-5 text-slate-700`}>
          Ни у одного долга не указан платёж, и сверху ничего не добавлено. Введите сумму выше,
          чтобы увидеть расчёт.
        </div>
      )}

      {inc.length > 0 && budget > 0 && (
        <>
          {/* Способы */}
          <div>
            <h2 className="mb-3 text-lg font-semibold text-slate-800">Выберите способ</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {cards.map((c) => {
                const r = results[c.id]
                const on = chosen === c.id
                const extraCost = c.id === 'custom' ? r.totalInterest - Math.min(a.months === null ? Infinity : a.totalInterest, s.months === null ? Infinity : s.totalInterest) : 0
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(c.id)}
                    className={`rounded-2xl border-2 p-4 text-left ${
                      on ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-800">{c.title}</p>
                      {starred === c.id && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          ⭐ Выгоднее
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{c.hint}</p>
                    <p className="mt-3 text-sm text-slate-600">Свободны через</p>
                    <p className="text-xl font-bold text-slate-800">
                      {r.months === null ? 'не получится' : monthsText(r.months)}
                    </p>
                    {r.months !== null && (
                      <>
                        <p className="mt-2 text-sm text-slate-600">Проценты (переплата)</p>
                        <p className="text-lg font-bold text-slate-800">
                          {formatMoney(Math.round(r.totalInterest))}
                        </p>
                        {c.id === 'custom' && Number.isFinite(extraCost) && extraCost > 1 && (
                          <p className="mt-1 text-sm text-slate-600">
                            Дороже самого выгодного на {formatMoney(Math.round(extraCost))}
                          </p>
                        )}
                      </>
                    )}
                    {on && <p className="mt-2 text-sm font-semibold text-indigo-700">✓ Выбрано</p>}
                  </button>
                )
              })}
            </div>

            {a.months !== null && s.months !== null && (
              <p className="mt-3 text-slate-700">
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
          </div>

          {/* Мой порядок */}
          {chosen === 'custom' && (
            <div className={`${card} space-y-3 p-5`}>
              <h2 className="text-lg font-semibold text-slate-800">Ваш порядок</h2>
              <p className="text-slate-600">
                Обязательные платежи вносятся по всем долгам. Деньги сверху идут на самый верхний
                долг, а когда он закроется, на следующий.
              </p>
              <ol className="space-y-2">
                {customOrder.map((id, i) => (
                  <li
                    key={id}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 font-bold text-white">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 font-medium text-slate-800">{nameOf(id)}</span>
                    <button
                      type="button"
                      aria-label="Выше"
                      disabled={i === 0}
                      onClick={() => move(id, -1)}
                      className="rounded-lg border-2 border-slate-300 px-3 py-1.5 font-bold text-slate-700 disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="Ниже"
                      disabled={i === customOrder.length - 1}
                      onClick={() => move(id, 1)}
                      className="rounded-lg border-2 border-slate-300 px-3 py-1.5 font-bold text-slate-700 disabled:opacity-30"
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {res.months === null ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
              ⚠️ При таких платежах долги не закроются: проценты съедают платежи. Добавьте сумму
              «сверху» или узнайте в банке, можно ли увеличить платёж.
            </div>
          ) : (
            <>
              {/* План на месяц */}
              <div className={`${card} space-y-3 p-5`}>
                <h2 className="text-lg font-semibold text-slate-800">План на этот месяц</h2>
                <ul className="space-y-2">
                  {chosenOrder.map((id) => {
                    const pay = res.firstMonth[id] ?? 0
                    return (
                      <li
                        key={id}
                        className={`flex items-baseline justify-between gap-3 rounded-xl px-4 py-3 ${
                          res.priorityId === id ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'bg-slate-50'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block font-medium text-slate-800">{nameOf(id)}</span>
                          {res.priorityId === id && (
                            <span className="block text-sm text-indigo-800">
                              ← сюда в первую очередь идут «лишние» деньги
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-lg font-bold text-slate-800">
                          {formatMoney(Math.round(pay))}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-slate-700">
                  Всего в этом месяце: <b>{formatMoney(Math.round(budget))}</b>
                </p>
              </div>

              {/* Когда закроется */}
              <div className={`${card} space-y-2 p-5`}>
                <h2 className="text-lg font-semibold text-slate-800">Когда закроется каждый долг</h2>
                <ul>
                  {Object.entries(res.closedAt)
                    .sort((x, y) => x[1] - y[1])
                    .map(([id, m]) => (
                      <li
                        key={id}
                        className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-2 last:border-0"
                      >
                        <span className="font-medium text-slate-800">{nameOf(id)}</span>
                        <span className="text-right text-slate-700">
                          {monthLabel(m - 1)}
                          <span className="block text-sm text-slate-500">через {monthsText(m)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>

              {/* Картинка */}
              <div className={`${card} space-y-3 p-5`}>
                <h2 className="text-lg font-semibold text-slate-800">Как уменьшается общий долг</h2>
                <Chart series={res.series} months={res.months} />
              </div>
            </>
          )}

          {/* А если больше */}
          <div className={`${card} space-y-3 p-5`}>
            <h2 className="text-lg font-semibold text-slate-800">А если добавлять больше?</h2>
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
                  <li key={add} className="rounded-xl bg-slate-50 px-4 py-3 text-slate-700">
                    <b className="text-slate-800">+{formatMoney(add)} в месяц</b> → {text}
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}

      <p className="text-sm text-slate-500">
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
              <span className="mb-1 text-xs font-semibold text-slate-700">{compact(v)}</span>
              <div
                className={`w-full rounded-t-md ${v > 0 ? 'bg-indigo-500' : 'bg-emerald-500'}`}
                style={{ height: `${h}px` }}
              />
              <span className="mt-1 whitespace-pre-line text-center text-xs leading-tight text-slate-600">
                {label(k)}
              </span>
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-sm text-slate-600">
        Каждый столбик — сколько всего останется выплатить к этому времени. Последний зелёный
        столбик — «долгов больше нет».
      </p>
    </div>
  )
}