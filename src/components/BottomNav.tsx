import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import FontSizeSwitcher from './FontSizeSwitcher'
import { bottomTabs, isActive, moreItems } from './nav'


// Цвет значка каждого пункта (совпадает с цветом раздела)
const TINTS: Record<string, string> = {
  '/': '#d9ffd4',
  '/tasks': '#d6ebff',
  '/calendar': '#e6ddff',
  '/wallets': '#fff0c2',
  '/transactions': '#fff0c2',
  '/debts': '#ffdde1',
  '/calculator': '#ffe3cc',
  '/cushion': '#cdf5ef',
  '/goals': '#fbdcf3',
  '/space': '#dcefc9',
}
const MORE_TINT = '#e3e8e4'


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
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white p-4 pb-24 shadow-xl">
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
                    className={`flex items-center gap-3 rounded-xl px-2.5 py-2 text-base font-semibold ${
                      active
                        ? 'bg-slate-100 text-slate-900 ring-2 ring-slate-300'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl"
                      style={{ backgroundColor: TINTS[item.to] ?? MORE_TINT }}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                    {item.label}
                  </Link>
                )
              })}
            </nav>


            <div className="mt-4 border-t border-slate-200 pt-4">
              <p className="mb-2 px-1 text-sm font-medium text-slate-700">Текст и оформление</p>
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
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[12px] leading-tight font-semibold ${
                  active ? 'text-slate-900' : 'text-slate-600'
                }`}
              >
                <span
                  className={`flex h-8 w-12 items-center justify-center rounded-full text-xl ${
                    active ? 'ring-2 ring-slate-400' : ''
                  }`}
                  style={{ backgroundColor: TINTS[item.to] ?? MORE_TINT }}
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
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[12px] leading-tight font-semibold ${
              moreActive ? 'text-slate-900' : 'text-slate-600'
            }`}
          >
            <span
              className={`flex h-8 w-12 items-center justify-center rounded-full text-xl ${
                moreActive ? 'ring-2 ring-slate-400' : ''
              }`}
              style={{ backgroundColor: MORE_TINT }}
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