import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import FontSizeSwitcher from './FontSizeSwitcher'
import { isActive, sidebarItems } from './nav'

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
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-3 text-base font-semibold ${
                active ? 'bg-indigo-100 text-indigo-800' : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="text-xl" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </Link>
          )
        })}
      </nav>

      <div className="mt-auto space-y-3">
        <div>
          <p className="mb-1 px-1 text-sm font-medium text-slate-700">Размер текста</p>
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