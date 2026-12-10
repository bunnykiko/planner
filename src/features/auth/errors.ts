export function translateAuthError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials')) return 'Неверная почта или пароль'
  if (m.includes('email not confirmed')) return 'Почта не подтверждена. Проверьте письмо со ссылкой'
  if (m.includes('already registered')) return 'Пользователь с такой почтой уже зарегистрирован'
  if (m.includes('password should be at least')) return 'Пароль слишком короткий (минимум 6 символов)'
  if (m.includes('rate limit')) return 'Слишком много попыток. Подождите немного'
  return message
}