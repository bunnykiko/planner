export function formatMoney(n: number): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n)
}

// "1 500,50" или "1500.5" -> 1500.5 (если не число, вернётся NaN)
export function parseAmount(s: string): number {
  return Number(s.replace(/\s/g, '').replace(',', '.'))
}

// Сегодняшняя дата в формате ГГГГ-ММ-ДД по местному времени
export function today(): string {
  const d = new Date()
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}

// "2025-03-07" -> "7 марта"
export function formatDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
  })
}