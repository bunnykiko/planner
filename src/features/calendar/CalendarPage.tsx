import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSpace } from '../spaces/useSpace'
import { card, btnSmall, emptyBox } from '../../components/ui'
import Icon from '../../components/Icon'
import { PageTitle, CardHead, Tile } from '../../components/blocks'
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

function signed(n: number): string {
  return `${n > 0 ? '+' : ''}${formatMoney(n)}`
}

const subHead = 'mb-1.5 text-xs font-bold uppercase tracking-wide sb-muted'
const rowFlex = 'flex items-center gap-3'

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

  const rawTitle = new Date(year, month, 1)
    .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    .replace(' г.', '')
  const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1)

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
  const dayTxs = day?.txs ?? []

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
    <div className="space-y-4" data-section="calendar">
      <PageTitle title="Календарь" hint="Выплаты, платежи, задачи и операции — всё по дням" />

      {error && (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
          Не удалось загрузить данные: {(error as Error).message}
        </p>
      )}

      {/* Итоги месяца */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="wallet" value={formatMoney(totals.income)} label="Доходы" color="mint" />
        <Tile icon="receipt" value={formatMoney(totals.expense)} label="Расходы" color="pink" />
        <Tile icon="clock" value={signed(totals.planned)} label="Запланировано" color="cream" />
        <Tile
          icon="calendar"
          value={signed(totals.balance)}
          label="Итог месяца"
          color="lavender"
        />
      </div>

      {/* Сетка месяца */}
      <section data-section="calendar" className={`${card} space-y-3`}>
        <CardHead
          icon="calendar"
          title={title}
          action={
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => goMonth(-1)}
                className={btnSmall}
                aria-label="Предыдущий месяц"
              >
                <Icon name="chevronLeft" className="h-4 w-4" />
              </button>
              <button onClick={goToday} className={btnSmall}>
                Сегодня
              </button>
              <button
                onClick={() => goMonth(1)}
                className={btnSmall}
                aria-label="Следующий месяц"
              >
                <Icon name="chevronRight" className="h-4 w-4" />
              </button>
            </div>
          }
        />

        <div className="-mx-1 sm:mx-0">
          <div className="mb-1.5 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w, i) => (
              <div
                key={w}
                className={`text-center text-xs font-bold ${
                  i >= 5 ? 'text-rose-500' : 'sb-muted'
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
                  className="flex min-h-14 flex-col items-stretch rounded-2xl p-1 text-left sm:min-h-24 sm:p-1.5"
                  style={{
                    background: isSelected ? 'var(--soft-2)' : 'var(--soft)',
                    boxShadow: isSelected ? '0 0 0 2px var(--accent)' : undefined,
                  }}
                >
                  <span
                    className={`text-sm font-bold ${
                      isToday
                        ? 'inline-flex h-6 w-6 items-center justify-center self-start rounded-full text-white'
                        : 'pl-1'
                    }`}
                    style={isToday ? { background: 'var(--accent)' } : undefined}
                  >
                    {d}
                  </span>

                  {info && (
                    <>
                      {/* Телефон: цветные точки */}
                      <span className="mt-1 flex flex-wrap gap-1 pl-1 sm:hidden">
                        {info.pays.length > 0 && (
                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                        )}
                        {info.debts.length > 0 && (
                          <span className="h-2 w-2 rounded-full bg-violet-600" />
                        )}
                        {info.openTasks > 0 && (
                          <span className="h-2 w-2 rounded-full bg-blue-500" />
                        )}
                        {info.income > 0 && (
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        )}
                        {info.expense > 0 && (
                          <span className="h-2 w-2 rounded-full bg-rose-500" />
                        )}
                      </span>

                      {/* Компьютер: подробные подписи */}
                      <span className="mt-0.5 hidden min-w-0 flex-col gap-px text-xs leading-tight sm:flex">
                        {info.pays.map((p, idx) => (
                          <span
                            key={idx}
                            className="flex min-w-0 items-center gap-1 font-semibold text-amber-700"
                          >
                            <Icon name="briefcase" className="h-3 w-3 shrink-0" />
                            <span className="truncate">{p.title}</span>
                          </span>
                        ))}
                        {info.debts.map((x) => (
                          <span
                            key={x.debtId}
                            className={`flex min-w-0 items-center gap-1 font-semibold ${
                              x.status === 'overdue' ? 'text-rose-600' : 'text-violet-700'
                            }`}
                          >
                            <Icon name="bank" className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {x.name}
                              {x.status === 'paid' ? ' ✓' : ''}
                            </span>
                          </span>
                        ))}
                        {info.openTasks > 0 && (
                          <span className="font-semibold text-blue-600">● {info.openTasks}</span>
                        )}
                        {info.planned !== 0 && (
                          <span className="sb-muted">
                            {info.planned > 0 ? '+' : '−'}
                            {short(info.planned)}
                          </span>
                        )}
                        {info.income > 0 && (
                          <span className="font-semibold text-emerald-600">
                            +{short(info.income)}
                          </span>
                        )}
                        {info.expense > 0 && (
                          <span className="font-semibold text-rose-600">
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
        <div className="space-y-1 text-xs sb-muted">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {isPersonal && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> зарплата
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-violet-600" /> платёж по долгу
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-blue-500" /> задачи
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> доход
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> расход
            </span>
          </p>
          <p>Нажмите на день, чтобы увидеть подробности ниже.</p>
        </div>
      </section>

      {/* Выбранный день */}
      <section data-section="calendar" className={`${card} space-y-4`}>
        <CardHead
          icon="clock"
          title={formatDate(selected)}
          hint={selected === todayKey ? 'сегодня' : undefined}
          action={
            <Link to="/tasks" className="sb-link inline-flex items-center gap-1 text-sm font-bold">
              К задачам
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
          }
        />

        {isLoading && <p className="text-sm sb-muted">Загрузка…</p>}

        {!isLoading &&
          dayTasks.length === 0 &&
          dayPays.length === 0 &&
          dayDebts.length === 0 &&
          dayTxs.length === 0 && <div className={emptyBox}>В этот день ничего нет</div>}

        {dayPays.length > 0 && (
          <div>
            <h3 className={subHead}>По графику</h3>
            <ul className="space-y-2">
              {dayPays.map((p, idx) => (
                <li key={idx} className={`sb-row ${rowFlex}`}>
                  <span className="sb-chip sb-chip-sm">
                    <Icon name="briefcase" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.title}</div>
                    <div className="text-xs sb-muted">день выплаты</div>
                  </div>
                  {p.amount != null && (
                    <span className="whitespace-nowrap text-right font-bold text-emerald-600">
                      +{formatMoney(p.amount)}
                      <span className="block text-xs font-normal sb-muted">ожидается</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {dayDebts.length > 0 && (
          <div>
            <h3 className={subHead}>Платежи по долгам</h3>
            <ul className="space-y-2">
              {dayDebts.map((x) => (
                <li key={x.debtId} className={`sb-row ${rowFlex}`}>
                  <span className="sb-chip sb-chip-sm">
                    <Icon name="bank" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{x.name}</div>
                    {x.status === 'paid' && (
                      <div className="text-xs font-semibold text-emerald-700">✓ оплачено</div>
                    )}
                    {x.status === 'overdue' && (
                      <div className="text-xs font-semibold text-rose-600">
                        просрочено ·{' '}
                        <Link to="/debts" className="sb-link">
                          Оплатить
                        </Link>
                      </div>
                    )}
                    {x.status === 'upcoming' && (
                      <div className="text-xs sb-muted">
                        ждёт оплаты ·{' '}
                        <Link to="/debts" className="sb-link font-semibold">
                          Оплатить
                        </Link>
                      </div>
                    )}
                  </div>
                  {x.amount != null && (
                    <span
                      className={`whitespace-nowrap font-bold ${
                        x.status === 'paid' ? 'sb-muted' : 'text-rose-600'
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
            <h3 className={subHead}>Задачи</h3>
            <ul className="space-y-2">
              {dayTasks.map((t) => (
                <li key={t.id} className={`sb-row ${rowFlex}`}>
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                      t.is_done ? 'border-transparent text-white' : ''
                    }`}
                    style={
                      t.is_done
                        ? { background: 'var(--accent)' }
                        : { borderColor: 'var(--line)', background: 'var(--surface)' }
                    }
                  >
                    {t.is_done && <Icon name="check" className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className={t.is_done ? 'sb-muted line-through' : 'font-semibold'}>
                      {t.title}
                    </span>
                    {t.due_time && (
                      <span className="ml-2 text-xs sb-muted">{t.due_time.slice(0, 5)}</span>
                    )}
                  </div>
                  {t.amount != null && t.amount_type && (
                    <span
                      className={`whitespace-nowrap text-right font-bold ${
                        t.is_done
                          ? 'sb-muted'
                          : t.amount_type === 'income'
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                      }`}
                    >
                      {t.amount_type === 'income' ? '+' : '−'}
                      {formatMoney(t.amount)}
                      {!t.is_done && (
                        <span className="block text-xs font-normal sb-muted">план</span>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {dayTxs.length > 0 && (
          <div>
            <h3 className={subHead}>Расходы и доходы</h3>
            <ul className="space-y-2">
              {dayTxs.map((x) => (
                <li key={x.id} className={`sb-row ${rowFlex}`}>
                  <span className="sb-chip sb-chip-sm">
                    <Icon
                      name={
                        x.type === 'income' ? 'wallet' : x.type === 'expense' ? 'receipt' : 'arrowRight'
                      }
                      className="h-4 w-4"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{txLabel(x)}</div>
                    <div className="truncate text-xs sb-muted">
                      {names?.wallets.get(x.wallet_id) ?? '—'}
                      {x.note ? ` · ${x.note}` : ''}
                      {x.is_contribution ? ' · взнос' : ''}
                    </div>
                  </div>
                  <span
                    className={`whitespace-nowrap font-bold ${
                      x.type === 'income'
                        ? 'text-emerald-600'
                        : x.type === 'expense'
                          ? 'text-rose-600'
                          : 'sb-muted'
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
          <div className="border-t pt-3 text-sm" style={{ borderColor: 'var(--line)' }}>
            Итого за день:{' '}
            <span className="font-bold text-emerald-600">+{formatMoney(day.income)}</span>{' '}
            <span className="font-bold text-rose-600">−{formatMoney(day.expense)}</span>
          </div>
        )}
      </section>

      {/* Настройка зарплаты: только в личном бюджете */}
      {isPersonal && <PaySettings spaceId={space.id} />}
    </div>
  )
}