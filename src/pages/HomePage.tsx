import { Link } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import { useSpace } from '../features/spaces/useSpace'
import { useWallets } from '../features/wallets/useWallets'
import { formatMoney } from '../lib/format'
import { card } from '../components/ui'

export default function HomePage() {
  const { user } = useAuth()
  const { space } = useSpace()
  const { data: wallets = [], isLoading } = useWallets(space.id)

  const active = wallets.filter((w) => !w.archived)
  const total = active.reduce((s, w) => s + w.balance, 0)
  const cushion = active
    .filter((w) => w.is_cushion)
    .reduce((s, w) => s + w.balance, 0)

  const name = user?.user_metadata?.display_name ?? user?.email

  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-2xl font-bold text-slate-800">Привет, {name}!</h1>
        <p className="text-sm text-slate-500">
          Сейчас открыто: {space.type === 'personal' ? '👤' : '👥'} {space.name}
        </p>
      </div>

      <div className={card}>
        {isLoading ? (
          <p className="text-slate-500">Загрузка…</p>
        ) : active.length === 0 ? (
          <p className="text-slate-600">
            Начните с того, чтобы{' '}
            <Link to="/wallets" className="text-indigo-600 hover:underline">
              добавить кошелёк
            </Link>
            .
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <p className="text-xs text-slate-500">Всего</p>
              <p className="text-lg font-bold text-slate-800">{formatMoney(total)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">В подушке</p>
              <p className="text-lg font-bold text-slate-800">{formatMoney(cushion)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Доступно</p>
              <p className="text-lg font-bold text-indigo-600">
                {formatMoney(total - cushion)}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}