import { useState } from 'react'
import { getFontSize, saveFontSize, type FontSize } from '../lib/fontSize'
import { getThemeMode, saveThemeMode, type ThemeMode } from '../lib/theme'

const sizeOptions: { value: FontSize; textClass: string; title: string }[] = [
  { value: 'normal', textClass: 'text-base', title: 'Обычный размер текста' },
  { value: 'large', textClass: 'text-xl', title: 'Крупный текст' },
  { value: 'xlarge', textClass: 'text-3xl', title: 'Очень крупный текст' },
]

const themeOptions: { value: ThemeMode; icon: string; label: string; title: string }[] = [
  { value: 'light', icon: '☀️', label: 'Светлая', title: 'Светлая тема' },
  { value: 'dark', icon: '🌙', label: 'Тёмная', title: 'Тёмная тема' },
  { value: 'auto', icon: '📱', label: 'Авто', title: 'Как настроено в телефоне' },
]

export default function FontSizeSwitcher() {
  const [size, setSize] = useState<FontSize>(getFontSize)
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode)

  function chooseSize(v: FontSize) {
    saveFontSize(v)
    setSize(v)
  }

  function chooseTheme(v: ThemeMode) {
    saveThemeMode(v)
    setTheme(v)
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Размер текста">
        {sizeOptions.map((o) => (
          <button
            key={o.value}
            type="button"
            title={o.title}
            aria-label={o.title}
            aria-pressed={size === o.value}
            onClick={() => chooseSize(o.value)}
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

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Оформление">
        {themeOptions.map((o) => (
          <button
            key={o.value}
            type="button"
            title={o.title}
            aria-label={o.title}
            aria-pressed={theme === o.value}
            onClick={() => chooseTheme(o.value)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-xl border-2 px-1 py-1.5 text-sm font-semibold ${
              theme === o.value
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <span aria-hidden="true">{o.icon}</span>
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}