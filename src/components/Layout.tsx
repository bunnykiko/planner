import { NavLink, Outlet } from 'react-router-dom'
import SpaceProvider from '../features/spaces/SpaceProvider'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import { useAuth } from '../features/auth/useAuth'
import { btnGhost } from './ui'


const links = [
  { to: '/', label: 'Главная', end: true },
  { to: '/tasks', label: 'Задачи', end: false },
  { to: '/calendar', label: 'Календарь', end: false },
  { to: '/wallets', label: 'Кошельки', end: false },
  { to: '/transactions', label: 'Операции', end: false },
  { to: '/goals', label: 'Цели', end: false },
  { to: '/space', label: 'Пространство', end: false },
]


function Shell() {
  const { signOut } = useAuth()


  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3">
          <nav className="flex flex-wrap gap-1">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-medium ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <SpaceSwitcher />
            <button onClick={signOut} className={btnGhost}>
              Выйти
            </button>
          </div>
        </div>
      </header>


      <main className="mx-auto max-w-3xl p-4">
        <Outlet />
      </main>
    </div>
  )
}


export default function Layout() {
  return (
    <SpaceProvider>
      <Shell />
    </SpaceProvider>
  )
}