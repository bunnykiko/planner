export type NavItem = {
  to: string
  label: string
  icon: string
  paths: string[] // при каких адресах пункт считается активным
}


// Нижняя панель на телефоне
export const bottomTabs: NavItem[] = [
  { to: '/', label: 'Главная', icon: '🏠', paths: ['/'] },
  { to: '/tasks', label: 'Задачи', icon: '✅', paths: ['/tasks'] },
  { to: '/calendar', label: 'Календарь', icon: '📅', paths: ['/calendar'] },
  { to: '/wallets', label: 'Деньги', icon: '💰', paths: ['/wallets', '/transactions'] },
]


// Раздел «Ещё» на телефоне
export const moreItems: NavItem[] = [
  { to: '/debts', label: 'Долги и кредиты', icon: '🏦', paths: ['/debts'] },
  { to: '/calculator', label: 'Калькулятор долгов', icon: '🧮', paths: ['/calculator'] },
  { to: '/cushion', label: 'Подушка безопасности', icon: '🛟', paths: ['/cushion'] },
  { to: '/goals', label: 'Цели', icon: '🎯', paths: ['/goals'] },
  { to: '/space', label: 'Общий бюджет', icon: '👥', paths: ['/space'] },
]


// Боковое меню на компьютере
export const sidebarItems: NavItem[] = [
  { to: '/', label: 'Главная', icon: '🏠', paths: ['/'] },
  { to: '/tasks', label: 'Задачи', icon: '✅', paths: ['/tasks'] },
  { to: '/calendar', label: 'Календарь', icon: '📅', paths: ['/calendar'] },
  { to: '/wallets', label: 'Мои деньги', icon: '💰', paths: ['/wallets'] },
  { to: '/transactions', label: 'Расходы и доходы', icon: '🧾', paths: ['/transactions'] },
  { to: '/debts', label: 'Долги и кредиты', icon: '🏦', paths: ['/debts'] },
  { to: '/calculator', label: 'Калькулятор долгов', icon: '🧮', paths: ['/calculator'] },
  { to: '/cushion', label: 'Подушка безопасности', icon: '🛟', paths: ['/cushion'] },
  { to: '/goals', label: 'Цели', icon: '🎯', paths: ['/goals'] },
  { to: '/space', label: 'Общий бюджет', icon: '👥', paths: ['/space'] },
]


export function isActive(pathname: string, item: NavItem): boolean {
  return item.paths.some((p) =>
    p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(p + '/'),
  )
}