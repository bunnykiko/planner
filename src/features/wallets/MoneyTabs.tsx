import { Link, useLocation } from 'react-router-dom'

const tabs = [
  { to: '/wallets', label: 'Кошельки' },
  { to: '/transactions', label: 'Расходы и доходы' },
]

export default function MoneyTabs() {
  const { pathname } = useLocation()

  return (
    <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Раздел «Деньги»">
      {tabs.map((t) => {
        const active = pathname === t.to
        return (
          <Link
            key={t.to}
            to={t.to}
            role="tab"
            aria-selected={active}
            className={`flex min-h-12 items-center justify-center rounded-xl border-2 px-2 text-center text-base font-bold ${
              active
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </Link>
        )
      })}
    </div>
  )
}