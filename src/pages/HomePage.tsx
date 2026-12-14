import { Link } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import { useSpace } from '../features/spaces/useSpace'
import { useWallets } from '../features/wallets/useWallets'
import WalletCard from '../features/wallets/WalletCard'
import { useTasks } from '../features/tasks/hooks'
import { formatDate, formatMoney, today } from '../lib/format'
import { btnGhost, card } from '../components/ui'


export default function HomePage() {
  const { user } = useAuth()
  const { space } = useSpace()
  const { data: wallets = [], isLoading } = useWallets(space.id)
  const { data: tasks = [] } = useTasks(space.id)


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


  // ближайшие платежи: невыполненные задачи-расходы с сегодняшней или будущей датой
  const payments = open
    .filter((t) => t.amount !== null && t.amount_type === 'expense' && t.due_date && t.due_date >= t0)
    .sort(
      (a, b) =>
        (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
        (a.due_time ?? '').localeCompare(b.due_time ?? ''),
    )
  const paymentsSum = payments.reduce((s, t) => s + (t.amount ?? 0), 0)


  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-2xl font-bold text-slate-900">Здравствуйте, {name}!</h1>
        <p className="text-base text-slate-700">
          Сейчас открыто: {space.type === 'personal' ? '👤' : '👥'} {space.name}
        </p>
      </div>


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


        {payments.length === 0 ? (
          <p className="text-base text-slate-700">
            Запланированных платежей нет. Чтобы добавить, создайте задачу с суммой («Расход») в
            разделе «Задачи».
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {payments.slice(0, 5).map((t) => (
                <li
                  key={t.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-l-4 border-slate-200 border-l-red-600 bg-white p-3"
                >
                  <div className="min-w-0">
                    <p className="text-lg font-semibold leading-snug text-slate-900">{t.title}</p>
                    <p className="text-base text-slate-700">
                      📅 {t.due_date === t0 ? 'Сегодня' : formatDate(t.due_date as string)}
                    </p>
                  </div>
                  <span className="shrink-0 text-lg font-bold text-red-600">
                    −{formatMoney(t.amount ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-base font-semibold text-slate-900">
              Всего запланировано: −{formatMoney(paymentsSum)}
            </p>
          </>
        )}
      </section>
    </div>
  )
}