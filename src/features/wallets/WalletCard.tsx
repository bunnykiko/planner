import { useState } from 'react'
import { formatMoney } from '../../lib/format'
import Icon from '../../components/Icon'
import { WALLET_TYPE_LABELS, type Wallet } from './useWallets'
import { getWalletColor } from './walletColors'

type CardData = Pick<
  Wallet,
  'name' | 'type' | 'color' | 'card_label' | 'card_last4' | 'is_cushion' | 'balance'
>

type Tilt = { x: number; y: number; gx: number; gy: number; active: boolean }

const REST: Tilt = { x: 0, y: 0, gx: 30, gy: 20, active: false }

export default function WalletCard({ wallet }: { wallet: CardData }) {
  const [tilt, setTilt] = useState<Tilt>(REST)
  const c = getWalletColor(wallet.color)

  function move(e: React.PointerEvent<HTMLDivElement>) {
    // если в настройках устройства отключены анимации, карточка не двигается
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    setTilt({ x: -py * 10, y: px * 14, gx: (px + 0.5) * 100, gy: (py + 0.5) * 100, active: true })
  }

  const label = wallet.card_label || WALLET_TYPE_LABELS[wallet.type]

  return (
    <div style={{ perspective: '900px' }} className="w-full">
      <div
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setTilt(REST)}
        onPointerUp={() => setTilt(REST)}
        onPointerCancel={() => setTilt(REST)}
        className="relative flex min-h-40 select-none flex-col justify-between overflow-hidden rounded-3xl p-4 text-white"
        style={{
          background: `linear-gradient(135deg, ${c.from}, ${c.to})`,
          transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
          transition: tilt.active ? 'transform 0.08s linear' : 'transform 0.35s ease-out',
          boxShadow: '0 10px 22px rgba(46, 37, 30, 0.22), 0 3px 6px rgba(46, 37, 30, 0.16)',
        }}
      >
        {/* украшения */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-white/5"
        />
        {/* блик, следующий за пальцем или курсором */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.28), transparent 55%)`,
            opacity: tilt.active ? 1 : 0.5,
            transition: 'opacity 0.3s',
          }}
        />

        <div className="relative flex items-start justify-between gap-3">
          <span className="text-sm font-semibold drop-shadow">{label}</span>
          <span
            aria-hidden="true"
            className="h-7 w-9 shrink-0 rounded-md"
            style={{
              background: 'linear-gradient(135deg, #f3d98b, #b8902f)',
              boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.2)',
            }}
          />
        </div>

        <div className="relative">
          <p className="truncate text-lg font-bold drop-shadow">{wallet.name}</p>
          {wallet.card_last4 && (
            <p className="mt-0.5 text-sm tracking-widest drop-shadow">
              •••• {wallet.card_last4}
            </p>
          )}
        </div>

        <div className="relative flex flex-wrap items-end justify-between gap-2">
          <p
            className="text-2xl font-bold drop-shadow"
            style={{ fontFamily: "'Playfair Display', serif" }}
          >
            {formatMoney(wallet.balance)}
          </p>
          {wallet.is_cushion && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/25 px-2.5 py-1 text-xs font-bold">
              <Icon name="shield" className="h-3.5 w-3.5" />
              Подушка
            </span>
          )}
        </div>
      </div>
    </div>
  )
}