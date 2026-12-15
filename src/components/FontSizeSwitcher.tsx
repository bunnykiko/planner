import { useState } from 'react'
import { getFontSize, saveFontSize, type FontSize } from '../lib/fontSize'
import { getThemeMode, saveThemeMode, type ThemeMode } from '../lib/theme'
import Icon, { type IconName } from './Icon'

const sizeOptions: { value: FontSize; textClass: string; title: string }[] = [
  { value: 'normal', textClass: 'text-sm', title: 'Обычный размер текста' },
  { value: 'large', textClass: 'text-lg', title: 'Крупный текст' },
  { value: 'xlarge', textClass: 'text-2xl', title: 'Очень крупный текст' },
]

const themeOptions: { value: ThemeMode; icon: IconName; label: string; title: string }[] = [
  { value: 'light', icon: 'sun', label: 'Светлая', title: 'Светлая тема' },
  { value: 'dark', icon: 'moon', label: 'Тёмная', title: 'Тёмная тема' },
  { value: 'auto', icon: 'phone', label: 'Авто', title: 'Как настроено в телефоне' },
]

const on = 'bg-[var(--accent)] text-white shadow-sm'
const off = 'bg-[var(--soft-2)] text-[color:var(--accent-ink)] hover:bg-[var(--soft)]'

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
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Размер текста">
        {sizeOptions.map((o) => (
          <button
            key={o.value}
            type="button"
            title={o.title}
            aria-label={o.title}
            aria-pressed={size === o.value}
            onClick={() => chooseSize(o.value)}
            className={`flex min-h-11 items-center justify-center rounded-full font-bold ${o.textClass} ${
              size === o.value ? on : off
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
            className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-[0.75rem] font-bold leading-none ${
              theme === o.value ? on : off
            }`}
          >
            <Icon name={o.icon} className="h-4 w-4" />
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}