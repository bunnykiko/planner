import { Link, useLocation } from 'react-router-dom'
import { btnPrimary, btnSmall } from '../../components/ui'

const tabs = [
  { to: '/wallets', label: 'Кошельки' },
  { to: '/transactions', label: 'Расходы и доходы' },
]

export default function MoneyTabs() {
  const { pathname } = useLocation()

  return (
    <div
      data-section="money"
      className="grid grid-cols-2 gap-2"
      role="tablist"
      aria-label="Раздел «Деньги»"
    >
      {tabs.map((t) => {
        const active = pathname === t.to
        return (
          <Link
            key={t.to}
            to={t.to}
            role="tab"
            aria-selected={active}
            className={`${active ? btnPrimary : btnSmall} justify-center text-center`}
          >
            {t.label}
          </Link>
        )
      })}
    </div>
  )
}