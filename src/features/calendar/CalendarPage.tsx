import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSpace } from '../spaces/useSpace'
import { card, btnGhost } from '../../components/ui'
import { formatMoney, formatDate, today } from '../../lib/format'
import { dateKey, useCalendarMonth, useCalendarNames } from './hooks'
import type { CalTask, CalTx } from './hooks'
import { usePaySchedules } from '../pay/hooks'
import { payDatesInRange, type PayDate } from '../pay/payDates'
import PaySettings from '../pay/PaySettings'
import { useDebtPayments, useDebts } from '../debts/hooks'
import { debtDues, type DebtDue } from '../debts/debtMath'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

type DayInfo = {
  openTasks: number
  planned: number // сумма невыполненных задач и неоплаченных долгов со знаком
  income: number
  expense: number
  tasks: CalTask[]
  txs: CalTx[]
  pays: PayDate[]
  debts: DebtDue[]
}

// Короткая запись суммы для клетки: 1 500 -> 1,5к
function short(n: number): string {
  const a = Math.abs(n)
  if (a < 1000) return String(Math.round(a))
  if (a >= 1_000_000) return (a / 1_000_000).toFixed(1).replace('.0', '').replace('.', ',') + 'м'
  const k = a / 1000
  return (k < 10 ? k.toFixed(1).replace('.0', '') : String(Math.round(k))).replace('.', ',') + 'к'
}

export default function CalendarPage() {
  const { space } = useSpace()
  const todayKey = today()
  const isPersonal = space.type === 'personal'

  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [selected, setSelected] = useState<string>(todayKey)

  const { data, isLoading, error } = useCalendarMonth(space.id, year, month)
  const { data: names } = useCalendarNames(space.id)
  const { data: schedules } = usePaySchedules(space.id, isPersonal)
  const { data: debts } = useDebts(space.id)
  const { data: debtPayments } = useDebtPayments(space.id)

  const daysInMonth = new Date(year, month + 1, 0).getDate()

  // Дни выплат в этом месяце
  const payDates = useMemo(() => {
    if (!schedules) return []
    const from = dateKey(year, month, 1)
    const to = dateKey(year, month, daysInMonth)
    return schedules.flatMap((s) => payDatesInRange(s, from, to))
  }, [schedules, year, month, daysInMonth])

  // Платежи по долгам в этом месяце
  const dues = useMemo(
    () => debtDues(debts ?? [], debtPayments ?? [], year, month, todayKey),
    [debts, debtPayments, year, month, todayKey],
  )

  const byDay = useMemo(() => {
    const map = new Map<string, DayInfo>()
    const get = (d: string) => {
      let v = map.get(d)
      if (!v) {
        v = {
          openTasks: 0,
          planned: 0,
          income: 0,
          expense: 0,
          tasks: [],
          txs: [],
          pays: [],
          debts: [],
        }
        map.set(d, v)
      }
      return v
    }
    for (const t of data?.tasks ?? []) {
      if (!t.due_date) continue
      const d = get(t.due_date)
      d.tasks.push(t)
      if (!t.is_done) {
        d.openTasks += 1
        if (t.amount != null && t.amount_type) {
          d.planned += t.amount_type === 'income' ? t.amount : -t.amount
        }
      }
    }
    for (const x of data?.transactions ?? []) {
      const d = get(x.date)
      d.txs.push(x)
      if (x.type === 'income') d.income += x.amount
      if (x.type === 'expense') d.expense += x.amount
    }
    for (const p of payDates) {
      get(p.date).pays.push(p)
    }
    for (const x of dues) {
      const d = get(x.date)
      d.debts.push(x)
      if (x.status !== 'paid' && x.amount != null) d.planned -= x.amount
    }
    return map
  }, [data, payDates, dues])

  const totals = useMemo(() => {
    let income = 0
    let expense = 0
    let planned = 0
    for (const d of byDay.values()) {
      income += d.income
      expense += d.expense
      planned += d.planned
    }
    return { income, expense, planned, balance: income - expense }
  }, [byDay])

  // Сетка месяца, неделя с понедельника
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const cells: (number | null)[] = [
    ...Array<null>(offset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const title = new Date(year, month, 1)
    .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    .replace(' г.', '')

  function goMonth(delta: number) {
    const d = new Date(year, month + delta, 1)
    const y = d.getFullYear()
    const m = d.getMonth()
    setYear(y)
    setMonth(m)
    const first = dateKey(y, m, 1)
    setSelected(todayKey.startsWith(first.slice(0, 7)) ? todayKey : first)
  }

  function goToday() {
    setYear(now.getFullYear())
    setMonth(now.getMonth())
    setSelected(todayKey)
  }

  const day = byDay.get(selected)
  const dayTasks = [...(day?.tasks ?? [])].sort((a, b) => Number(a.is_done) - Number(b.is_done))
  const dayPays = day?.pays ?? []
  const dayDebts = day?.debts ?? []

  function txLabel(x: CalTx): string {
    if (x.type === 'transfer') {
      const from = names?.wallets.get(x.wallet_id) ?? '—'
      const to = x.to_wallet_id ? (names?.wallets.get(x.to_wallet_id) ?? '—') : '—'
      return `${from} → ${to}`
    }
    const cat = x.category_id ? names?.categories.get(x.category_id) : null
    return cat ?? (x.type === 'income' ? 'Доход' : 'Расход')
  }

  return (
    <div className="space-y-4">
      {/* Заголовок и переключение месяцев */}
      <div className="space-y-3">
        <h1 className="text-2xl font-bold capitalize text-slate-900">{title}</h1>
        <div className="grid grid-cols-3 gap-2 sm:flex sm:max-w-md">
          <button onClick={() => goMonth(-1)} className={`${btnGhost} sm:flex-1`}>
            ← Назад
          </button>
          <button onClick={goToday} className={`${btnGhost} sm:flex-1`}>
            Сегодня
          </button>
          <button onClick={() => goMonth(1)} className={`${btnGhost} sm:flex-1`}>
            Вперёд →
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl bg-rose-50 p-3 text-base text-rose-700">
          Не удалось загрузить данные: {(error as Error).message}
        </p>
      )}

      {/* Итоги месяца */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={card}>
          <div className="text-sm text-slate-600">Доходы</div>
          <div className="mt-1 text-lg font-bold text-emerald-600">
            {formatMoney(totals.income)}
          </div>
        </div>
        <div className={card}>
          <div className="text-sm text-slate-600">Расходы</div>
          <div className="mt-1 text-lg font-bold text-rose-600">
            {formatMoney(totals.expense)}
          </div>
        </div>
        <div className={card}>
          <div className="text-sm text-slate-600">Запланировано</div>
          <div className="mt-1 text-lg font-bold text-slate-700">
            {totals.planned > 0 ? '+' : ''}
            {formatMoney(totals.planned)}
          </div>
        </div>
        <div className={card}>
          <div className="text-sm text-slate-600">Итог месяца</div>
          <div
            className={`mt-1 text-lg font-bold ${totals.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}
          >
            {totals.balance > 0 ? '+' : ''}
            {formatMoney(totals.balance)}
          </div>
        </div>
      </div>

      {/* Сетка месяца */}
      <div className={card}>
        <div className="-mx-2 sm:mx-0">
          <div className="mb-2 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w, i) => (
              <div
                key={w}
                className={`text-center text-sm font-semibold ${
                  i >= 5 ? 'text-rose-600' : 'text-slate-600'
                }`}
              >
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (d === null) return <div key={`e${i}`} />
              const key = dateKey(year, month, d)
              const info = byDay.get(key)
              const isToday = key === todayKey
              const isSelected = key === selected
              return (
                <button
                  key={key}
                  onClick={() => setSelected(key)}
                  aria-label={formatDate(key)}
                  aria-pressed={isSelected}
                  className={`flex min-h-14 flex-col items-stretch rounded-xl border-2 p-1 text-left sm:min-h-24 sm:p-1.5 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-base font-semibold ${
                      isToday
                        ? 'inline-flex h-7 w-7 items-center justify-center self-start rounded-full bg-indigo-600 text-white'
                        : 'pl-1 text-slate-800'
                    }`}
                  >
                    {d}
                  </span>

                  {info && (
                    <>
                      {/* Телефон: цветные точки */}
                      <span className="mt-1 flex flex-wrap gap-1 pl-1 sm:hidden">
                        {info.pays.length > 0 && (
                          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                        )}
                        {info.debts.length > 0 && (
                          <span className="h-2.5 w-2.5 rounded-full bg-violet-600" />
                        )}
                        {info.openTasks > 0 && (
                          <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />
                        )}
                        {info.income > 0 && (
                          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                        )}
                        {info.expense > 0 && (
                          <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                        )}
                      </span>

                      {/* Компьютер: подробные подписи */}
                      <span className="mt-0.5 hidden min-w-0 flex-col text-xs leading-tight sm:flex">
                        {info.pays.map((p, idx) => (
                          <span key={idx} className="truncate font-medium text-amber-700">
                            💼 {p.title}
                          </span>
                        ))}
                        {info.debts.map((x) => (
                          <span
                            key={x.debtId}
                            className={`truncate font-medium ${
                              x.status === 'overdue' ? 'text-rose-700' : 'text-violet-700'
                            }`}
                          >
                            🏦 {x.name}
                            {x.status === 'paid' ? ' ✓' : ''}
                          </span>
                        ))}
                        {info.openTasks > 0 && (
                          <span className="font-medium text-indigo-600">● {info.openTasks}</span>
                        )}
                        {info.planned !== 0 && (
                          <span className="text-slate-500">
                            {info.planned > 0 ? '+' : '−'}
                            {short(info.planned)}
                          </span>
                        )}
                        {info.income > 0 && (
                          <span className="font-medium text-emerald-600">
                            +{short(info.income)}
                          </span>
                        )}
                        {info.expense > 0 && (
                          <span className="font-medium text-rose-600">
                            −{short(info.expense)}
                          </span>
                        )}
                      </span>
                    </>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Подсказка */}
        <div className="mt-4 space-y-1 text-sm text-slate-600">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:hidden">
            {isPersonal && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> зарплата
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-600" /> платёж по долгу
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" /> задачи
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> доход
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> расход
            </span>
          </p>
          <p className="hidden sm:block">
            💼 — день выплаты по графику · 🏦 — платёж по долгу · ● — невыполненные задачи · серым
            — запланированная сумма · зелёным и красным — фактические доходы и расходы
          </p>
          <p>Нажмите на день, чтобы увидеть подробности ниже.</p>
        </div>
      </div>

      {/* Выбранный день */}
      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold text-slate-900">{formatDate(selected)}</h2>
          {selected === todayKey && (
            <span className="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700">
              сегодня
            </span>
          )}
          <Link
            to="/tasks"
            className="ml-auto text-base font-medium text-indigo-700 underline-offset-2 hover:underline"
          >
            К задачам →
          </Link>
        </div>

        {isLoading && <p className="text-base text-slate-600">Загрузка…</p>}

        {!isLoading &&
          dayTasks.length === 0 &&
          dayPays.length === 0 &&
          dayDebts.length === 0 &&
          (day?.txs.length ?? 0) === 0 && (
            <p className="text-base text-slate-600">В этот день ничего нет.</p>
          )}

        {dayPays.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
              По графику
            </h3>
            <ul className="divide-y divide-slate-100">
              {dayPays.map((p, idx) => (
                <li key={idx} className="flex items-center gap-3 py-3 text-base">
                  <span className="text-xl leading-6">💼</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-900">{p.title}</div>
                    <div className="text-sm text-slate-500">день выплаты</div>
                  </div>
                  {p.amount != null && (
                    <span className="whitespace-nowrap font-semibold text-emerald-600">
                      +{formatMoney(p.amount)}
                      <span className="block text-right text-xs font-normal text-slate-500">
                        ожидается
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {dayDebts.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Платежи по долгам
            </h3>
            <ul className="divide-y divide-slate-100">
              {dayDebts.map((x) => (
                <li key={x.debtId} className="flex items-center gap-3 py-3 text-base">
                  <span className="text-xl leading-6">🏦</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-900">{x.name}</div>
                    {x.status === 'paid' && (
                      <div className="text-sm font-medium text-emerald-700">✓ оплачено</div>
                    )}
                    {x.status === 'overdue' && (
                      <div className="text-sm font-medium text-rose-700">
                        просрочено ·{' '}
                        <Link to="/debts" className="underline">
                          Оплатить
                        </Link>
                      </div>
                    )}
                    {x.status === 'upcoming' && (
                      <div className="text-sm text-slate-500">
                        ждёт оплаты ·{' '}
                        <Link to="/debts" className="font-medium text-indigo-700 underline">
                          Оплатить
                        </Link>
                      </div>
                    )}
                  </div>
                  {x.amount != null && (
                    <span
                      className={`whitespace-nowrap font-semibold ${
                        x.status === 'paid' ? 'text-slate-500' : 'text-rose-600'
                      }`}
                    >
                      −{formatMoney(x.amount)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {dayTasks.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Задачи
            </h3>
            <ul className="divide-y divide-slate-100">
              {dayTasks.map((t) => (
                <li key={t.id} className="flex items-start gap-3 py-3 text-base">
                  <span
                    className={`text-xl leading-6 ${
                      t.is_done ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    {t.is_done ? '✓' : '○'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span
                      className={t.is_done ? 'text-slate-500 line-through' : 'text-slate-900'}
                    >
                      {t.title}
                    </span>
                    {t.due_time && (
                      <span className="ml-2 text-sm text-slate-500">{t.due_time.slice(0, 5)}</span>
                    )}
                  </div>
                  {t.amount != null && t.amount_type && (
                    <span
                      className={`whitespace-nowrap font-semibold ${
                        t.is_done
                          ? 'text-slate-500'
                          : t.amount_type === 'income'
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                      }`}
                    >
                      {t.amount_type === 'income' ? '+' : '−'}
                      {formatMoney(t.amount)}
                      {!t.is_done && (
                        <span className="block text-right text-xs font-normal text-slate-500">
                          план
                        </span>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(day?.txs.length ?? 0) > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Расходы и доходы
            </h3>
            <ul className="divide-y divide-slate-100">
              {day!.txs.map((x) => (
                <li key={x.id} className="flex items-center gap-3 py-3 text-base">
                  <div className="min-w-0">
                    <div className="truncate text-slate-900">{txLabel(x)}</div>
                    <div className="truncate text-sm text-slate-500">
                      {names?.wallets.get(x.wallet_id) ?? '—'}
                      {x.note ? ` · ${x.note}` : ''}
                      {x.is_contribution ? ' · взнос' : ''}
                    </div>
                  </div>
                  <span
                    className={`ml-auto whitespace-nowrap font-semibold ${
                      x.type === 'income'
                        ? 'text-emerald-600'
                        : x.type === 'expense'
                          ? 'text-rose-600'
                          : 'text-slate-600'
                    }`}
                  >
                    {x.type === 'income' ? '+' : x.type === 'expense' ? '−' : ''}
                    {formatMoney(x.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {day && (day.income > 0 || day.expense > 0) && (
          <div className="border-t border-slate-200 pt-3 text-base text-slate-700">
            Итого за день:{' '}
            <span className="font-semibold text-emerald-600">+{formatMoney(day.income)}</span>{' '}
            <span className="font-semibold text-rose-600">−{formatMoney(day.expense)}</span>
          </div>
        )}
      </div>

      {/* Настройка зарплаты: только в личном бюджете */}
      {isPersonal && <PaySettings spaceId={space.id} />}
    </div>
  )
}