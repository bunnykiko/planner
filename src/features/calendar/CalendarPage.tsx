import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSpace } from '../spaces/useSpace'
import { card, btnGhost } from '../../components/ui'
import { formatMoney, formatDate, today } from '../../lib/format'
import { dateKey, useCalendarMonth, useCalendarNames } from './hooks'
import type { CalTask, CalTx } from './hooks'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

type DayInfo = {
  openTasks: number
  planned: number // сумма невыполненных задач со знаком
  income: number
  expense: number
  tasks: CalTask[]
  txs: CalTx[]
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

  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [selected, setSelected] = useState<string>(todayKey)

  const { data, isLoading, error } = useCalendarMonth(space.id, year, month)
  const { data: names } = useCalendarNames(space.id)

  const byDay = useMemo(() => {
    const map = new Map<string, DayInfo>()
    const get = (d: string) => {
      let v = map.get(d)
      if (!v) {
        v = { openTasks: 0, planned: 0, income: 0, expense: 0, tasks: [], txs: [] }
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
    return map
  }, [data])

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
  const daysInMonth = new Date(year, month + 1, 0).getDate()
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
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold capitalize text-slate-900">{title}</h1>
        <div className="ml-auto flex gap-1">
          <button onClick={() => goMonth(-1)} className={btnGhost} aria-label="Предыдущий месяц">
            ←
          </button>
          <button onClick={goToday} className={btnGhost}>
            Сегодня
          </button>
          <button onClick={() => goMonth(1)} className={btnGhost} aria-label="Следующий месяц">
            →
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          Не удалось загрузить данные: {(error as Error).message}
        </p>
      )}

      {/* Итоги месяца */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className={`${card} p-3`}>
          <div className="text-xs text-slate-500">Доходы</div>
          <div className="font-semibold text-emerald-600">{formatMoney(totals.income)}</div>
        </div>
        <div className={`${card} p-3`}>
          <div className="text-xs text-slate-500">Расходы</div>
          <div className="font-semibold text-rose-600">{formatMoney(totals.expense)}</div>
        </div>
        <div className={`${card} p-3`}>
          <div className="text-xs text-slate-500">Запланировано</div>
          <div className="font-semibold text-slate-700">
            {totals.planned > 0 ? '+' : ''}
            {formatMoney(totals.planned)}
          </div>
        </div>
        <div className={`${card} p-3`}>
          <div className="text-xs text-slate-500">Итог месяца</div>
          <div
            className={`font-semibold ${totals.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}
          >
            {totals.balance > 0 ? '+' : ''}
            {formatMoney(totals.balance)}
          </div>
        </div>
      </div>

      {/* Сетка */}
      <div className={`${card} p-2 sm:p-3`}>
        <div className="mb-1 grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w, i) => (
            <div
              key={w}
              className={`text-center text-xs font-medium ${i >= 5 ? 'text-rose-400' : 'text-slate-400'}`}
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
                className={`flex min-h-16 flex-col items-stretch rounded-lg border p-1 text-left sm:min-h-24 sm:p-1.5 ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <span
                  className={`text-xs font-medium ${
                    isToday
                      ? 'inline-flex h-5 w-5 items-center justify-center self-start rounded-full bg-indigo-600 text-white'
                      : 'text-slate-700'
                  }`}
                >
                  {d}
                </span>
                {info && (
                  <span className="mt-0.5 flex flex-col text-[10px] leading-tight sm:text-xs">
                    {info.openTasks > 0 && (
                      <span className="text-indigo-600">● {info.openTasks}</span>
                    )}
                    {info.planned !== 0 && (
                      <span className="text-slate-400">
                        {info.planned > 0 ? '+' : '−'}
                        {short(info.planned)}
                      </span>
                    )}
                    {info.income > 0 && (
                      <span className="text-emerald-600">+{short(info.income)}</span>
                    )}
                    {info.expense > 0 && (
                      <span className="text-rose-600">−{short(info.expense)}</span>
                    )}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <p className="mt-2 text-[11px] text-slate-400">
          ● — невыполненные задачи · серым — запланированная сумма · зелёным и красным — фактические
          доходы и расходы
        </p>
      </div>

      {/* Выбранный день */}
      <div className={`${card} space-y-4 p-4`}>
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-slate-900">{formatDate(selected)}</h2>
          {selected === todayKey && (
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700">
              сегодня
            </span>
          )}
          <Link to="/tasks" className="ml-auto text-sm text-indigo-600 hover:underline">
            К задачам
          </Link>
        </div>

        {isLoading && <p className="text-sm text-slate-500">Загрузка…</p>}

        {!isLoading && dayTasks.length === 0 && (day?.txs.length ?? 0) === 0 && (
          <p className="text-sm text-slate-500">В этот день ничего нет.</p>
        )}

        {dayTasks.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
              Задачи
            </h3>
            <ul className="divide-y divide-slate-100">
              {dayTasks.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-2 text-sm">
                  <span className={t.is_done ? 'text-emerald-500' : 'text-slate-300'}>
                    {t.is_done ? '✓' : '○'}
                  </span>
                  <span className={t.is_done ? 'text-slate-400 line-through' : 'text-slate-800'}>
                    {t.title}
                  </span>
                  {t.due_time && (
                    <span className="text-xs text-slate-400">{t.due_time.slice(0, 5)}</span>
                  )}
                  {t.amount != null && t.amount_type && (
                    <span
                      className={`ml-auto whitespace-nowrap ${
                        t.is_done
                          ? 'text-slate-400'
                          : t.amount_type === 'income'
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                      }`}
                    >
                      {t.amount_type === 'income' ? '+' : '−'}
                      {formatMoney(t.amount)}
                      {!t.is_done && <span className="text-xs text-slate-400"> план</span>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(day?.txs.length ?? 0) > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
              Операции
            </h3>
            <ul className="divide-y divide-slate-100">
              {day!.txs.map((x) => (
                <li key={x.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate text-slate-800">{txLabel(x)}</div>
                    <div className="truncate text-xs text-slate-400">
                      {names?.wallets.get(x.wallet_id) ?? '—'}
                      {x.note ? ` · ${x.note}` : ''}
                      {x.is_contribution ? ' · взнос' : ''}
                    </div>
                  </div>
                  <span
                    className={`ml-auto whitespace-nowrap font-medium ${
                      x.type === 'income'
                        ? 'text-emerald-600'
                        : x.type === 'expense'
                          ? 'text-rose-600'
                          : 'text-slate-500'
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
          <div className="flex gap-4 border-t border-slate-100 pt-3 text-sm">
            <span className="text-slate-500">
              Итого за день:{' '}
              <span className="font-medium text-emerald-600">+{formatMoney(day.income)}</span>{' '}
              <span className="font-medium text-rose-600">−{formatMoney(day.expense)}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  )
}