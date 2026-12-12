import { useState } from 'react'
import { getFontSize, saveFontSize, type FontSize } from '../lib/fontSize'

const options: { value: FontSize; textClass: string; title: string }[] = [
  { value: 'normal', textClass: 'text-base', title: 'Обычный размер текста' },
  { value: 'large', textClass: 'text-xl', title: 'Крупный текст' },
  { value: 'xlarge', textClass: 'text-3xl', title: 'Очень крупный текст' },
]

export default function FontSizeSwitcher() {
  const [size, setSize] = useState<FontSize>(getFontSize)

  function choose(v: FontSize) {
    saveFontSize(v)
    setSize(v)
  }

  return (
    <div className="flex gap-2" role="group" aria-label="Размер текста">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-label={o.title}
          aria-pressed={size === o.value}
          onClick={() => choose(o.value)}
          className={`min-h-12 min-w-12 rounded-xl border-2 px-3 font-bold ${o.textClass} ${
            size === o.value
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
          }`}
        >
          А
        </button>
      ))}
    </div>
  )
}