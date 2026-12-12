import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import FontSizeSwitcher from './FontSizeSwitcher'
import { bottomTabs, isActive, moreItems } from './nav'

export default function BottomNav() {
  const { pathname } = useLocation()
  const { signOut } = useAuth()
  const [open, setOpen] = useState(false)

  const moreActive = open || moreItems.some((i) => isActive(pathname, i))

  return (
    <>
      {open && (
        <div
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
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white p-4 pb-28 shadow-xl">
            <h2 className="mb-2 px-2 text-lg font-bold text-slate-900">Ещё</h2>

            <nav className="flex flex-col gap-1">
              {moreItems.map((item) => {
                const active = isActive(pathname, item)
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-3 text-lg font-semibold ${
                      active
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span className="text-2xl" aria-hidden="true">
                      {item.icon}
                    </span>
                    {item.label}
                  </Link>
                )
              })}
            </nav>

            <div className="mt-4 border-t border-slate-200 pt-4">
              <p className="mb-2 px-1 text-base font-medium text-slate-700">Размер текста</p>
              <FontSizeSwitcher />
            </div>

            <button
              type="button"
              onClick={() => {
                void signOut()
              }}
              className="mt-4 min-h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-100"
            >
              Выйти
            </button>
          </div>
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Основное меню"
      >
        <div className="grid grid-cols-5">
          {bottomTabs.map((item) => {
            const active = !open && isActive(pathname, item)
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 py-2 text-xs font-semibold ${
                  active ? 'text-indigo-700' : 'text-slate-700'
                }`}
              >
                <span
                  className={`rounded-full px-4 py-0.5 text-2xl ${active ? 'bg-indigo-100' : ''}`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                {item.label}
              </Link>
            )
          })}

          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className={`flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 py-2 text-xs font-semibold ${
              moreActive ? 'text-indigo-700' : 'text-slate-700'
            }`}
          >
            <span
              className={`rounded-full px-4 py-0.5 text-2xl ${moreActive ? 'bg-indigo-100' : ''}`}
              aria-hidden="true"
            >
              ☰
            </span>
            Ещё
          </button>
        </div>
      </nav>
    </>
  )
}