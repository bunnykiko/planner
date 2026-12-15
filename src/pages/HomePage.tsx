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
import { btnGhost, btnPrimary, btnSmall, card, emptyBox, inputClass } from '../components/ui'
import Icon from '../components/Icon'
import { CardHead, PageTitle, Tile } from '../components/blocks'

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
    <div className="space-y-3">
      <PageTitle
        title={name ? `Здравствуйте, ${name}!` : 'Здравствуйте!'}
        hint={
          <span className="inline-flex items-center gap-1.5">
            <Icon name={isPersonal ? 'user' : 'users'} className="h-4 w-4" />
            Сейчас открыто: {space.name}
          </span>
        }
      />

      {/* ---------- Плитки-сводки ---------- */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile
          icon="tasks"
          color="mint"
          value={todayTasks.length}
          label="Задач на сегодня"
          to="/tasks"
        />
        <Tile
          icon="receipt"
          color="cream"
          value={payItems.length}
          label="Платежей впереди"
          to="/calendar"
        />
        <Tile
          icon="wallet"
          color="pink"
          value={isLoading ? '…' : formatMoney(total)}
          label="Всего денег"
          to="/wallets"
        />
        {isPersonal && next ? (
          <Tile
            icon="briefcase"
            color="lavender"
            value={daysBetween(t0, next.date)}
            label="Дней до зарплаты"
            to="/calendar"
          />
        ) : (
          <Tile
            icon="shield"
            color="lavender"
            value={isLoading ? '…' : formatMoney(cushion)}
            label="В подушке"
            to="/cushion"
          />
        )}
      </div>

      {/* ---------- Зарплата (только личный бюджет) ---------- */}
      {isPersonal && (
        <section data-section="money" className={`${card} space-y-3`}>
          <CardHead
            icon="briefcase"
            title="Зарплата"
            hint="график и поступления"
            action={
              <Link to="/calendar" className={btnSmall}>
                График
              </Link>
            }
          />

          {pending.map((p) => {
            const key = `${p.scheduleId}-${p.date}`
            const isOpen = openKey === key
            return (
              <div key={key} className="sb-alert space-y-3">
                <div>
                  <p className="font-bold">
                    {p.date === t0 ? 'Сегодня день выплаты' : `День выплаты был ${formatDate(p.date)}`}
                    : {p.title}
                  </p>
                  {p.amount != null && (
                    <p className="sb-muted text-sm">По графику: {formatMoney(p.amount)}</p>
                  )}
                </div>

                {!isOpen ? (
                  active.length === 0 ? (
                    <p className="text-sm">
                      Чтобы записать доход, сначала{' '}
                      <Link to="/wallets" className="sb-link">
                        добавьте кошелёк
                      </Link>
                      .
                    </p>
                  ) : (
                    <button
                      onClick={() => openForm(p)}
                      className={`${btnPrimary} w-full sm:w-auto`}
                    >
                      <Icon name="check" className="h-4 w-4" />
                      Зарплата пришла
                    </button>
                  )
                ) : (
                  <form onSubmit={(e) => handleReceive(e, p)} className="space-y-3">
                    <label className="block">
                      <span className="mb-1 block text-sm font-semibold">Сколько пришло, ₽</span>
                      <input
                        className={inputClass}
                        inputMode="decimal"
                        placeholder="Например: 50000"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-sm font-semibold">На какой кошелёк</span>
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
                        <span className="mb-1 block text-sm font-semibold">Дата</span>
                        <input
                          type="date"
                          className={inputClass}
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </label>
                    </div>

                    {error && (
                      <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button type="submit" disabled={receive.isPending} className={btnPrimary}>
                        <Icon name="plus" className="h-4 w-4" />
                        {receive.isPending ? 'Записываем…' : 'Записать доход'}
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
            <div className="sb-plate space-y-1 text-sm">
              <p>
                Укажите, когда вам платят, и здесь появится «Следующая зарплата». Настроить можно
                в разделе{' '}
                <Link to="/calendar" className="sb-link">
                  «Календарь»
                </Link>{' '}
                внизу страницы.
              </p>
            </div>
          ) : next ? (
            <div className="sb-plate">
              <p className="sb-muted text-sm">Следующая зарплата</p>
              <p className="font-serif text-[1.2rem] font-bold leading-snug">
                {formatDate(next.date)}, {daysUntilText(daysBetween(t0, next.date))}
              </p>
              <p className="sb-muted text-sm">
                {next.title}
                {next.amount != null && ` · ${formatMoney(next.amount)}`}
              </p>
            </div>
          ) : (
            pending.length === 0 && (
              <p className="sb-muted text-sm">
                Ближайших выплат по графику нет. Подработки записывайте как доход в разделе
                «Расходы и доходы».
              </p>
            )
          )}
        </section>
      )}

      {/* ---------- Сегодня сделать ---------- */}
      <section data-section="tasks" className={`${card} space-y-3`}>
        <CardHead
          icon="tasks"
          title="Сегодня сделать"
          hint="задачи на сегодня"
          action={
            <Link to="/tasks" className={btnSmall}>
              Все задачи
            </Link>
          }
        />

        {overdue.length > 0 && (
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-600">
            <Icon name="alert" className="h-4 w-4" />
            Просрочено задач: {overdue.length}
          </p>
        )}

        {todayTasks.length === 0 ? (
          <Link to="/tasks" className={emptyBox}>
            <Icon name="plus" className="h-4 w-4" />
            На сегодня пусто — добавить задачу
          </Link>
        ) : (
          <ul className="space-y-2">
            {todayTasks.slice(0, 5).map((t) => (
              <li key={t.id} className="sb-row">
                <span className="sb-chip sb-chip-sm">
                  <Icon name={t.due_time ? 'clock' : 'tasks'} className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug">{t.title}</p>
                  {t.due_time && (
                    <p className="sb-muted text-sm">{t.due_time.slice(0, 5)}</p>
                  )}
                </div>
                {t.amount !== null && (
                  <span
                    className={`shrink-0 font-bold ${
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
          <p className="sb-muted text-sm">И ещё задач: {todayTasks.length - 5}</p>
        )}
      </section>

      {/* ---------- Сколько денег ---------- */}
      <section data-section="home" className={`${card} space-y-3`}>
        <CardHead
          icon="wallet"
          title="Сколько денег"
          hint="кошельки и карты"
          action={
            <Link to="/wallets" className={btnSmall}>
              Мои деньги
            </Link>
          }
        />

        {isLoading ? (
          <p className="sb-muted text-sm">Загрузка…</p>
        ) : active.length === 0 ? (
          <Link to="/wallets" className={emptyBox}>
            <Icon name="plus" className="h-4 w-4" />
            Добавить кошелёк
          </Link>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="sb-plate">
                <p className="sb-muted text-sm">В подушке</p>
                <p className="font-serif text-[1.15rem] font-bold">{formatMoney(cushion)}</p>
              </div>
              <div className="sb-plate">
                <p className="sb-muted text-sm">Доступно</p>
                <p className="sb-ink-accent font-serif text-[1.15rem] font-bold">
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
      <section data-section="debts" className={`${card} space-y-3`}>
        <CardHead
          icon="receipt"
          title="Ближайшие платежи"
          hint="на месяц вперёд"
          action={
            <Link to="/calendar" className={btnSmall}>
              Календарь
            </Link>
          }
        />

        {payItems.length === 0 ? (
          <div className="space-y-2">
            <Link to="/debts" className={emptyBox}>
              <Icon name="plus" className="h-4 w-4" />
              Запланированных платежей нет
            </Link>
            <p className="sb-muted text-sm">
              Платёж можно добавить задачей с суммой («Расход») в разделе «Задачи» или записать
              кредит в разделе «Долги и кредиты».
            </p>
          </div>
        ) : (
          <>
            <ul className="space-y-2">
              {payItems.slice(0, 6).map((p) => (
                <li key={p.key} className="sb-row">
                  <span className="sb-chip sb-chip-sm">
                    <Icon name={p.debt ? 'bank' : 'receipt'} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{p.title}</p>
                    <p
                      className={`inline-flex items-center gap-1 text-sm ${
                        p.overdue ? 'font-semibold text-red-600' : 'sb-muted'
                      }`}
                    >
                      <Icon name={p.overdue ? 'alert' : 'calendar'} className="h-3.5 w-3.5" />
                      {p.overdue
                        ? `Просрочен, был ${formatDate(p.date)}`
                        : p.date === t0
                          ? 'Сегодня'
                          : formatDate(p.date)}
                    </p>
                    {p.debt && (
                      <div>
                        <Link to="/debts" className="sb-link text-sm">
                          Оплатить
                        </Link>
                      </div>
                    )}
                  </div>
                  {p.amount != null && (
                    <span className="shrink-0 font-bold text-red-600">
                      −{formatMoney(p.amount)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {payItems.length > 6 && (
              <p className="sb-muted text-sm">И ещё платежей: {payItems.length - 6}</p>
            )}
            <div className="sb-plate flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">Всего запланировано</span>
              <span className="font-serif text-[1.15rem] font-bold">
                −{formatMoney(paymentsSum)}
              </span>
            </div>
          </>
        )}

        <Link to="/debts" className={`${btnGhost} w-full`}>
          Долги и кредиты
          <Icon name="arrowRight" className="h-4 w-4" />
        </Link>
      </section>
    </div>
  )
}