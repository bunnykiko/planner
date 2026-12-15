import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from './Icon'

/** Заголовок страницы: шрифт с засечками + серая подпись */
export function PageTitle({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="px-1 pb-1">
      <h1 className="font-serif text-[1.7rem] font-bold leading-tight">{title}</h1>
      {hint && <p className="sb-muted mt-0.5 text-sm">{hint}</p>}
    </div>
  )
}

/** Шапка карточки: иконка на цветной плашке + название + подпись + кнопка справа */
export function CardHead({
  icon,
  title,
  hint,
  action,
}: {
  icon: IconName
  title: string
  hint?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="sb-chip">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-[1.15rem] font-bold leading-tight">{title}</h2>
        {hint && <p className="sb-muted truncate text-sm">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

const TILE_COLORS = {
  mint: '#d9ffd4',
  cream: '#fff1c9',
  pink: '#ffdce3',
  lavender: '#e6dcff',
  blue: '#d6ebff',
  peach: '#ffe2cc',
}

export type TileColor = keyof typeof TILE_COLORS

/** Цветная плитка-сводка: иконка, крупная цифра, подпись */
export function Tile({
  icon,
  value,
  label,
  color,
  to,
}: {
  icon: IconName
  value: string | number
  label: string
  color: TileColor
  to?: string
}) {
  const style = { '--c': TILE_COLORS[color] } as CSSProperties
  const body = (
    <>
      <span className="sb-tile-ic">
        <Icon name={icon} className="h-[1.1rem] w-[1.1rem]" />
      </span>
      <p className="mt-2 truncate font-serif text-[1.3rem] font-bold leading-none lg:text-[1.5rem]">
        {value}
      </p>
      <p className="mt-1 text-[0.8rem] leading-tight opacity-75">{label}</p>
    </>
  )
  return to ? (
    <Link to={to} className="sb-tile" style={style}>
      {body}
    </Link>
  ) : (
    <div className="sb-tile" style={style}>
      {body}
    </div>
  )
}