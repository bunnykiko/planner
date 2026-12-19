import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from './useAuth'
import { translateAuthError } from './errors'
import AuthLayout, {
  AuthError,
  AuthField,
  PasswordField,
  authButtonClass,
} from './AuthLayout'
import Icon from '../../components/Icon'


export default function RegisterPage() {
  const { session } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [needConfirm, setNeedConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)


  if (session) return <Navigate to="/" replace />


  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)


    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { display_name: name.trim() },
        emailRedirectTo: window.location.origin,
      },
    })


    if (error) {
      setError(translateAuthError(error.message))
    } else if (!data.session) {
      // подтверждение почты включено — ждём, пока пользователь перейдёт по ссылке
      setNeedConfirm(true)
    }
    setSubmitting(false)
  }


  if (needConfirm) {
    return (
      <AuthLayout title="Проверьте почту">
        <div
          className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
          style={{ background: '#d9ffd4', color: '#2f7d3a' }}
        >
          <Icon name="check" className="h-7 w-7" />
        </div>
        <p className="text-center">
          Мы отправили письмо на <b className="break-all">{email.trim()}</b>.
        </p>
        <ol className="mt-4 space-y-2">
          {[
            'Откройте письмо.',
            'Нажмите на ссылку внутри, чтобы подтвердить почту.',
            'Вернитесь сюда и войдите.',
          ].map((t, i) => (
            <li key={t} className="sb-row">
              <span className="sb-chip sb-chip-sm font-serif font-bold">{i + 1}</span>
              <span className="min-w-0 flex-1 text-sm">{t}</span>
            </li>
          ))}
        </ol>
        <p className="sb-muted mt-4 rounded-2xl p-3 text-xs" style={{ background: 'var(--soft)' }}>
          Письма нет? Загляните в папку «Спам» — иногда оно попадает туда.
        </p>
        <Link to="/login" className={`${authButtonClass} mt-5`}>
          Перейти ко входу
        </Link>
      </AuthLayout>
    )
  }


  return (
    <AuthLayout title="Регистрация" subtitle="Это займёт минуту.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          label="Как вас зовут"
          value={name}
          onChange={setName}
          placeholder="Например, Мария"
          autoComplete="name"
        />
        <AuthField
          label="Почта"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="name@mail.ru"
          autoComplete="email"
        />
        <PasswordField
          label="Придумайте пароль"
          value={password}
          onChange={setPassword}
          hint="Не меньше 6 символов"
          minLength={6}
          autoComplete="new-password"
        />


        {error && <AuthError>{error}</AuthError>}


        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting ? 'Создаём…' : 'Создать аккаунт'}
        </button>
      </form>


      <div className="mt-5 border-t border-[var(--line)] pt-4 text-center text-sm">
        Уже есть аккаунт?{' '}
        <Link to="/login" className="sb-link font-bold">
          Войти
        </Link>
      </div>
    </AuthLayout>
  )
}