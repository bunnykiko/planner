export type FontSize = 'normal' | 'large' | 'xlarge'

const KEY = 'font-size'

export function getFontSize(): FontSize {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'large' || v === 'xlarge') return v
  } catch {
    // localStorage может быть недоступен, тогда берём обычный размер
  }
  return 'normal'
}

export function applyFontSize(size: FontSize) {
  document.documentElement.dataset.fontsize = size
}

export function saveFontSize(size: FontSize) {
  try {
    localStorage.setItem(KEY, size)
  } catch {
    // ничего страшного, размер просто не запомнится
  }
  applyFontSize(size)
}

// Применяем сохранённый размер сразу при загрузке сайта
applyFontSize(getFontSize())