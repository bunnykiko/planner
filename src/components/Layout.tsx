import { Outlet } from 'react-router-dom'
import SpaceProvider from '../features/spaces/SpaceProvider'
import SpaceSwitcher from '../features/spaces/SpaceSwitcher'
import Sidebar from './Sidebar'
import BottomNav from './BottomNav'


function Shell() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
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