import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../features/auth/useAuth'
import { useSpace } from '../features/spaces/useSpace'
import { useWallets } from '../features/wallets/useWallets'
import WalletCard from '../features/wallets/WalletCard'
import { useTasks } from '../features/tasks/hooks'
import { usePaySchedules } from '../features/pay/hooks'
import {
  addDays,
  daysBetween,
  daysUntilText,
  nextPayDate,
  payDatesInRange,
  type PayDate,
} from '../features/pay/payDates'
import { useDebtPayments, useDebts } from '../features/debts/hooks'
import { debtDues } from '../features/debts/debtMath'
import { formatDate, formatMoney, parseAmount, today } from '../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../components/ui'

// Сколько дней после выплаты ещё напоминать «Зарплата пришла?»
const PENDING_DAYS = 3

type IncomeRow = { id: string; date: string; note: string | null; category_id: string | null }

type PayItem = {
  key: string
  title: string
  date: string
  amount: number | null
  debt: boolean
  overdue: boolean
}

export default function HomePage() {
  const { user } = useAuth()
  const { space } = useSpace()
  const qc = useQueryClient()
  const isPersonal = space.type === 'personal'

  const { data: wallets = [], isLoading } = useWallets(space.id)
  const { data: tasks = [] } = useTasks(space.id)
  const { data: schedules = [] } = usePaySchedules(space.id, isPersonal)
  const { data: debts = [] } = useDebts(space.id)
  const { data: debtPayments = [] } = useDebtPayments(space.id)

  const active = wallets.filter((w) => !w.archived)
  const total = active.reduce((s, w) => s + w.balance, 0)
  const cushion = active.filter((w) => w.is_cushion).reduce((s, w) => s + w.balance, 0)

  const name = user?.user_metadata?.display_name ?? user?.email
  const t0 = today()

  const open = tasks.filter((t) => !t.is_done)
  const overdue = open.filter((t) => t.due_date !== null && t.due_date < t0)
  const todayTasks = open
    .filter((t) => t.due_date === t0)
    .sort((a, b) => (a.due_time ?? '').localeCompare(b.due_time ?? ''))

  // ближайшие платежи: невыполненные задачи-расходы и неоплаченные платежи по долгам
  const taskPayments = open.filter(
    (t) => t.amount !== null && t.amount_type === 'expense' && t.due_date && t.due_date >= t0,
  )

  const nowD = new Date()
  const horizon = addDays(t0, 31)
  const debtItems = [0, 1]
    .flatMap((i) => {
      const d = new Date(nowD.getFullYear(), nowD.getMonth() + i, 1)
      return debtDues(debts, debtPayments, d.getFullYear(), d.getMonth(), t0)
    })
    .filter((x) => x.status !== 'paid' && x.date <= horizon)

  const payItems: PayItem[] = [
    ...taskPayments.map((t) => ({
      key: t.id,
      title: t.title,
      date: t.due_date as string,
      amount: t.amount,
      debt: false,
      overdue: false,
    })),
    ...debtItems.map((x) => ({
      key: `debt-${x.debtId}-${x.date}`,
      title: x.name,
      date: x.date,
      amount: x.amount,
      debt: true,
      overdue: x.status === 'overdue',
    })),
  ].sort((a, b) => a.date.localeCompare(b.date))

  const paymentsSum = payItems.reduce((s, p) => s + (p.amount ?? 0), 0)

  /* ---------- Зарплата ---------- */

  const windowFrom = addDays(t0, -PENDING_DAYS)

  // категория дохода «Зарплата», если есть
  const { data: salaryCategoryId = null } = useQuery({
    queryKey: ['salary-category'],
    enabled: isPersonal,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name')
        .eq('type', 'income')
      if (error) return null
      const rows = (data ?? []) as { id: string; name: string }[]
      return rows.find((c) => c.name.toLowerCase().includes('зарплат'))?.id ?? null
    },
  })

  // доходы за последние дни: чтобы понять, записана ли уже выплата
  const { data: recentIncome = [] } = useQuery({
    queryKey: ['pay-income', space.id, windowFrom],
    enabled: isPersonal && schedules.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('id, date, note, category_id')
        .eq('space_id', space.id)
        .eq('type', 'income')
        .gte('date', windowFrom)
      if (error) throw error
      return (data ?? []) as IncomeRow[]
    },
  })

  const pending: PayDate[] = isPersonal
    ? schedules
        .flatMap((s) => {
          const created = s.created_at.slice(0, 10)
          return payDatesInRange(s, windowFrom, t0).filter((p) => p.date >= created)
        })
        .filter(
          (p) =>
            !recentIncome.some(
              (x) =>
                x.date >= p.date &&
                (x.note === p.title ||
                  (salaryCategoryId !== null && x.category_id === salaryCategoryId)),
            ),
        )
        .sort((a, b) => a.date.localeCompare(b.date))
    : []

  const next = isPersonal ? nextPayDate(schedules, t0) : null

  // форма «Зарплата пришла»
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [walletId, setWalletId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState('')

  const payWalletId = active.find((w) => w.id === walletId)?.id ?? active[0]?.id ?? ''

  const receive = useMutation({
    mutationFn: async (v: { title: string; amount: number }) => {
      const { error } = await supabase.from('transactions').insert({
        space_id: space.id,
        type: 'income',
        wallet_id: payWalletId,
        amount: v.amount,
        date,
        category_id: salaryCategoryId,
        note: v.title,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['transactions'] }),
        qc.invalidateQueries({ queryKey: ['wallets'] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
        qc.invalidateQueries({ queryKey: ['pay-income'] }),
      ])
      setOpenKey(null)
      setAmount('')
    },
    onError: (e) => setError(e.message),
  })

  function openForm(p: PayDate) {
    setError('')
    setAmount(p.amount != null ? String(p.amount) : '')
    setDate(p.date)
    setOpenKey(`${p.scheduleId}-${p.date}`)
  }

  function handleReceive(e: FormEvent, p: PayDate) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!payWalletId) {
      setError('Выберите кошелёк')
      return
    }
    if (!date) {
      setError('Выберите дату')
      return
    }
    receive.mutate({ title: p.title, amount: value })
  }

  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-2xl font-bold text-slate-900">Здравствуйте, {name}!</h1>
        <p className="text-base text-slate-700">
          Сейчас открыто: {space.type === 'personal' ? '👤' : '👥'} {space.name}
        </p>
      </div>

      {/* ---------- Зарплата (только личный бюджет) ---------- */}
      {isPersonal && (
        <section className={`${card} space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-slate-900">💼 Зарплата</h2>
            <Link to="/calendar" className={`${btnGhost} flex items-center`}>
              График
            </Link>
          </div>

          {pending.map((p) => {
            const key = `${p.scheduleId}-${p.date}`
            const isOpen = openKey === key
            return (
              <div
                key={key}
                className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4"
              >
                <div>
                  <p className="text-lg font-bold text-slate-900">
                    {p.date === t0 ? 'Сегодня день выплаты' : `День выплаты был ${formatDate(p.date)}`}
                    : {p.title}
                  </p>
                  {p.amount != null && (
                    <p className="text-base text-slate-700">
                      По графику: {formatMoney(p.amount)}
                    </p>
                  )}
                </div>

                {!isOpen ? (
                  active.length === 0 ? (
                    <p className="text-base text-slate-800">
                      Чтобы записать доход, сначала{' '}
                      <Link to="/wallets" className="font-semibold text-indigo-700 underline">
                        добавьте кошелёк
                      </Link>
                      .
                    </p>
                  ) : (
                    <button
                      onClick={() => openForm(p)}
                      className={`${btnPrimary} w-full sm:w-auto`}
                    >
                      ✓ Зарплата пришла
                    </button>
                  )
                ) : (
                  <form onSubmit={(e) => handleReceive(e, p)} className="space-y-4">
                    <label className="block">
                      <span className="mb-1 block text-base font-medium text-slate-800">
                        Сколько пришло, ₽
                      </span>
                      <input
                        className={inputClass}
                        inputMode="decimal"
                        placeholder="Например: 50000"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-base font-medium text-slate-800">
                          На какой кошелёк
                        </span>
                        <select
                          className={inputClass}
                          value={payWalletId}
                          onChange={(e) => setWalletId(e.target.value)}
                        >
                          {active.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({formatMoney(w.balance)})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-base font-medium text-slate-800">
                          Дата
                        </span>
                        <input
                          type="date"
                          className={inputClass}
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </label>
                    </div>

                    {error && (
                      <p className="rounded-xl bg-rose-50 p-3 text-base text-rose-700">{error}</p>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button type="submit" disabled={receive.isPending} className={btnPrimary}>
                        {receive.isPending ? 'Записываем…' : '+ Записать доход'}
                      </button>
                      <button type="button" onClick={() => setOpenKey(null)} className={btnGhost}>
                        Отмена
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )
          })}

          {schedules.length === 0 ? (
            <p className="text-base text-slate-800">
              Укажите, когда вам платят, и здесь появится «Следующая зарплата». Настроить можно в
              разделе{' '}
              <Link to="/calendar" className="font-semibold text-indigo-700 underline">
                «Календарь»
              </Link>{' '}
              внизу страницы.
            </p>
          ) : next ? (
            <div className="rounded-2xl bg-slate-100 p-4">
              <p className="text-base text-slate-700">Следующая зарплата</p>
              <p className="text-xl font-bold text-slate-900">
                {formatDate(next.date)}, {daysUntilText(daysBetween(t0, next.date))}
              </p>
              <p className="text-base text-slate-700">
                {next.title}
                {next.amount != null && ` · ${formatMoney(next.amount)}`}
              </p>
            </div>
          ) : (
            pending.length === 0 && (
              <p className="text-base text-slate-700">
                Ближайших выплат по графику нет. Подработки записывайте как доход в разделе
                «Расходы и доходы».
              </p>
            )
          )}
        </section>
      )}

      {/* ---------- Сегодня сделать ---------- */}
      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-slate-900">Сегодня сделать</h2>
          <Link to="/tasks" className={`${btnGhost} flex items-center`}>
            Все задачи
          </Link>
        </div>

        {overdue.length > 0 && (
          <p className="text-base font-semibold text-red-600">
            ⚠ Просрочено задач: {overdue.length}
          </p>
        )}

        {todayTasks.length === 0 ? (
          <p className="text-base text-slate-700">На сегодня задач нет 🎉</p>
        ) : (
          <ul className="space-y-2">
            {todayTasks.slice(0, 5).map((t) => (
              <li
                key={t.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-l-4 border-slate-200 border-l-indigo-500 bg-white p-3"
              >
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-snug text-slate-900">{t.title}</p>
                  {t.due_time && (
                    <p className="text-base text-slate-700">🕒 {t.due_time.slice(0, 5)}</p>
                  )}
                </div>
                {t.amount !== null && (
                  <span
                    className={`shrink-0 text-lg font-bold ${
                      t.amount_type === 'income' ? 'text-green-600' : 'text-red-600'
                    }`}
                  >
                    {t.amount_type === 'income' ? '+' : '−'}
                    {formatMoney(t.amount)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {todayTasks.length > 5 && (
          <p className="text-base text-slate-700">И ещё задач: {todayTasks.length - 5}</p>
        )}
      </section>

      {/* ---------- Сколько денег ---------- */}
      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-slate-900">Сколько денег</h2>
          <Link to="/wallets" className={`${btnGhost} flex items-center`}>
            Мои деньги
          </Link>
        </div>

        {isLoading ? (
          <p className="text-base text-slate-700">Загрузка…</p>
        ) : active.length === 0 ? (
          <p className="text-base text-slate-800">
            Начните с того, чтобы{' '}
            <Link to="/wallets" className="font-semibold text-indigo-700 underline">
              добавить кошелёк
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-100 p-2">
                <p className="text-base text-slate-700">Всего</p>
                <p className="text-lg font-bold text-slate-900">{formatMoney(total)}</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-2">
                <p className="text-base text-slate-700">В подушке</p>
                <p className="text-lg font-bold text-slate-900">{formatMoney(cushion)}</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-2">
                <p className="text-base text-slate-700">Доступно</p>
                <p className="text-lg font-bold text-indigo-700">
                  {formatMoney(total - cushion)}
                </p>
              </div>
            </div>

            <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-4 pt-1 sm:-mx-5 sm:px-5">
              {active.map((w) => (
                <Link
                  key={w.id}
                  to="/wallets"
                  className="w-72 shrink-0 snap-start"
                  aria-label={`Кошелёк ${w.name}`}
                >
                  <WalletCard wallet={w} />
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      {/* ---------- Ближайшие платежи ---------- */}
      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-slate-900">Ближайшие платежи</h2>
          <Link to="/calendar" className={`${btnGhost} flex items-center`}>
            Календарь
          </Link>
        </div>

        {payItems.length === 0 ? (
          <p className="text-base text-slate-700">
            Запланированных платежей нет. Платёж можно добавить задачей с суммой («Расход») в
            разделе «Задачи» или записать кредит в разделе «Долги и кредиты».
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {payItems.slice(0, 6).map((p) => (
                <li
                  key={p.key}
                  className={`flex items-start justify-between gap-3 rounded-xl border border-l-4 border-slate-200 bg-white p-3 ${
                    p.debt ? 'border-l-violet-600' : 'border-l-red-600'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-lg font-semibold leading-snug text-slate-900">
                      {p.debt ? '🏦 ' : ''}
                      {p.title}
                    </p>
                    <p
                      className={`text-base ${p.overdue ? 'font-semibold text-red-600' : 'text-slate-700'}`}
                    >
                      {p.overdue
                        ? `⚠ Просрочен, был ${formatDate(p.date)}`
                        : `📅 ${p.date === t0 ? 'Сегодня' : formatDate(p.date)}`}
                    </p>
                    {p.debt && (
                      <Link
                        to="/debts"
                        className="text-base font-semibold text-indigo-700 underline"
                      >
                        Оплатить
                      </Link>
                    )}
                  </div>
                  {p.amount != null && (
                    <span className="shrink-0 text-lg font-bold text-red-600">
                      −{formatMoney(p.amount)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {payItems.length > 6 && (
              <p className="text-base text-slate-700">И ещё платежей: {payItems.length - 6}</p>
            )}
            <p className="text-base font-semibold text-slate-900">
              Всего запланировано: −{formatMoney(paymentsSum)}
            </p>
          </>
        )}

        <Link to="/debts" className="block text-base font-semibold text-indigo-700 underline">
          Долги и кредиты →
        </Link>
      </section>
    </div>
  )
}