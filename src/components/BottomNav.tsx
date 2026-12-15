import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import FontSizeSwitcher from './FontSizeSwitcher'
import Icon, { type IconName } from './Icon'
import { bottomTabs, isActive, moreItems } from './nav'
import { btnGhost } from './ui'

// Значок и цвет раздела для каждого пункта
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

function lookOf(to: string): { icon: IconName; section: string } {
  return LOOK[to] ?? { icon: 'home', section: 'home' }
}

export default function BottomNav() {
  const { pathname } = useLocation()
  const { signOut } = useAuth()
  const [open, setOpen] = useState(false)

  const moreActive = open || moreItems.some((i) => isActive(pathname, i))

  return (
    <>
      {open && (
        <div
          data-section="home"
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Ещё"
        >
          <button
            type="button"
            aria-label="Закрыть"
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-[2rem] bg-white p-4 pb-24 shadow-xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" aria-hidden="true" />
            <h2 className="mb-2 px-2 font-serif text-[1.2rem] font-bold">Ещё</h2>

            <nav className="flex flex-col gap-1">
              {moreItems.map((item) => {
                const active = isActive(pathname, item)
                const look = lookOf(item.to)
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    data-section={look.section}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 text-[0.95rem] font-semibold ${
                      active
                        ? 'bg-[var(--soft)] text-[color:var(--accent-ink)]'
                        : 'hover:bg-[var(--soft-2)]'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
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

            <div className="mt-4 border-t border-slate-200 pt-4">
              <p className="sb-muted mb-2 px-1 text-sm font-semibold">Текст и оформление</p>
              <FontSizeSwitcher />
            </div>

            <button
              type="button"
              onClick={() => {
                void signOut()
              }}
              className={`${btnGhost} mt-4 w-full`}
            >
              <Icon name="logout" className="h-4 w-4" />
              Выйти
            </button>
          </div>
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(50,40,70,0.07)] lg:hidden"
        aria-label="Основное меню"
      >
        <div className="grid grid-cols-5 px-1">
          {bottomTabs.map((item) => {
            const active = !open && isActive(pathname, item)
            const look = lookOf(item.to)
            return (
              <Link
                key={item.to}
                to={item.to}
                data-section={look.section}
                onClick={() => setOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[11px] font-bold leading-tight ${
                  active ? 'text-[color:var(--accent-ink)]' : 'text-[color:var(--muted)]'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full ${
                    active ? 'bg-[var(--accent)] text-white' : ''
                  }`}
                  aria-hidden="true"
                >
                  <Icon name={look.icon} className="h-[1.2rem] w-[1.2rem]" />
                </span>
                {item.label}
              </Link>
            )
          })}

          <button
            type="button"
            data-section="home"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[11px] font-bold leading-tight ${
              moreActive ? 'text-[color:var(--accent-ink)]' : 'text-[color:var(--muted)]'
            }`}
          >
            <span
              className={`flex h-7 w-12 items-center justify-center rounded-full ${
                moreActive ? 'bg-[var(--accent)] text-white' : ''
              }`}
              aria-hidden="true"
            >
              <Icon name="menu" className="h-[1.2rem] w-[1.2rem]" />
            </span>
            Ещё
          </button>
        </div>
      </nav>
    </>
  )
}