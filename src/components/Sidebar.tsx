import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import FontSizeSwitcher from './FontSizeSwitcher'
import Icon, { type IconName } from './Icon'
import { isActive, sidebarItems } from './nav'
import { btnGhost } from './ui'

// Значок и цвет раздела для каждого пункта меню
const LOOK: Record<string, { icon: IconName; section: string }> = {
  '/': { icon: 'home', section: 'home' },
  '/tasks': { icon: 'tasks', section: 'tasks' },
  '/calendar': { icon: 'calendar', section: 'calendar' },
  '/wallets': { icon: 'wallet', section: 'money' },
  '/transactions': { icon: 'receipt', section: 'money' },
  '/debts': { icon: 'bank', section: 'debts' },
  '/calculator': { icon: 'calculator', section: 'calculator' },
  '/cushion': { icon: 'shield', section: 'cushion' },
  '/goals': { icon: 'target', section: 'goals' },
  '/space': { icon: 'users', section: 'space' },
}

export default function Sidebar() {
  const { pathname } = useLocation()
  const { signOut } = useAuth()

  return (
    <aside
      data-section="home"
      className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-4 lg:flex"
    >
      <div className="flex items-center gap-2.5 px-1 pt-1">
        <span className="sb-chip">
          <Icon name="check" className="h-5 w-5" strokeWidth={2.2} />
        </span>
        <span className="font-serif text-[1.25rem] font-bold leading-none">Планировщик</span>
      </div>

      <SpaceSwitcher stacked />

      <nav className="flex flex-col gap-1" aria-label="Основное меню">
        {sidebarItems.map((item) => {
          const active = isActive(pathname, item)
          const look = LOOK[item.to] ?? { icon: 'home' as IconName, section: 'home' }
          return (
            <Link
              key={item.to}
              to={item.to}
              data-section={look.section}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 text-[0.95rem] font-semibold ${
                active
                  ? 'bg-[var(--soft)] text-[color:var(--accent-ink)]'
                  : 'hover:bg-[var(--soft-2)]'
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  active
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--soft-2)] text-[color:var(--accent-ink)]'
                }`}
                aria-hidden="true"
              >
                <Icon name={look.icon} className="h-[1.1rem] w-[1.1rem]" />
              </span>
              {item.label}
            </Link>
          )
        })}
      </nav>

      <div className="mt-auto space-y-3">
        <div>
          <p className="sb-muted mb-1 px-1 text-sm font-semibold">Текст и оформление</p>
          <FontSizeSwitcher />
        </div>
        <button
          type="button"
          onClick={() => {
            void signOut()
          }}
          className={`${btnGhost} w-full`}
        >
          <Icon name="logout" className="h-4 w-4" />
          Выйти
        </button>
      </div>
    </aside>
  )
}