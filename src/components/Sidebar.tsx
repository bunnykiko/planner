import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import FontSizeSwitcher from './FontSizeSwitcher'
import { isActive, sidebarItems } from './nav'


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


export default function Sidebar() {
  const { pathname } = useLocation()
  const { signOut } = useAuth()


  return (
    <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-4 lg:flex">
      <div className="px-2 pt-1 text-xl font-bold text-slate-900">📒 Планировщик</div>


      <SpaceSwitcher stacked />


      <nav className="flex flex-col gap-1" aria-label="Основное меню">
        {sidebarItems.map((item) => {
          const active = isActive(pathname, item)
          const tint = TINTS[item.to] ?? '#d9ffd4'
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-2.5 py-2 text-base font-semibold ${
                active
                  ? 'bg-slate-100 text-slate-900 ring-2 ring-slate-300'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xl"
                style={{ backgroundColor: tint }}
                aria-hidden="true"
              >
                {item.icon}
              </span>
              {item.label}
            </Link>
          )
        })}
      </nav>


      <div className="mt-auto space-y-3">
        <div>
          <p className="mb-1 px-1 text-sm font-medium text-slate-700">Текст и оформление</p>
          <FontSizeSwitcher />
        </div>
        <button
          type="button"
          onClick={() => {
            void signOut()
          }}
          className="min-h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-100"
        >
          Выйти
        </button>
      </div>
    </aside>
  )
}