export type WalletColorOption = {
  key: string
  name: string
  from: string
  to: string
}

// Все цвета достаточно тёмные, чтобы белый текст на них читался чётко
export const WALLET_COLORS: WalletColorOption[] = [
  { key: 'terracotta', name: 'Терракотовый', from: '#c2552a', to: '#7a2e12' },
  { key: 'green', name: 'Зелёный', from: '#2f7d5b', to: '#154a35' },
  { key: 'blue', name: 'Синий', from: '#2f6db5', to: '#163f73' },
  { key: 'burgundy', name: 'Бордовый', from: '#a02c46', to: '#5e1226' },
  { key: 'purple', name: 'Фиолетовый', from: '#7a4fb5', to: '#42226f' },
  { key: 'graphite', name: 'Графитовый', from: '#4b4f58', to: '#23262c' },
  { key: 'gold', name: 'Золотистый', from: '#9a6a10', to: '#5e3f05' },
  { key: 'teal', name: 'Бирюзовый', from: '#17837f', to: '#0b4a48' },
]

export function getWalletColor(key: string | null | undefined): WalletColorOption {
  return WALLET_COLORS.find((c) => c.key === key) ?? WALLET_COLORS[0]
}