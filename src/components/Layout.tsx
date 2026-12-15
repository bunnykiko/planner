import { Outlet, useLocation } from 'react-router-dom'
import SpaceProvider from '../features/spaces/SpaceProvider'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import Sidebar from './Sidebar'
import BottomNav from './BottomNav'


// Какой раздел сейчас открыт (от этого зависит пастельный цвет страницы)
function sectionOf(path: string): string {
  if (path.startsWith('/tasks')) return 'tasks'
  if (path.startsWith('/calendar')) return 'calendar'
  if (path.startsWith('/wallets') || path.startsWith('/transactions')) return 'money'
  if (path.startsWith('/debts')) return 'debts'
  if (path.startsWith('/calculator')) return 'calculator'
  if (path.startsWith('/cushion')) return 'cushion'
  if (path.startsWith('/goals')) return 'goals'
  if (path.startsWith('/space')) return 'space'
  return 'home'
}


function Shell() {
  const { pathname } = useLocation()

  return (
    <div
      data-section={sectionOf(pathname)}
      className="min-h-screen bg-slate-50 text-slate-900 lg:flex"
    >
      <Sidebar />


      <div className="flex min-w-0 flex-1 flex-col">
        {/* Шапка только на телефоне: здесь выбирают «Личное» или общий бюджет */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <SpaceSwitcher />
        </header>


        <main className="mx-auto w-full max-w-3xl flex-1 p-4 pb-28 lg:p-8 lg:pb-8">
          <Outlet />
        </main>
      </div>


      <BottomNav />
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