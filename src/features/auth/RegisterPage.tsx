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
        <div className="mb-4 text-center text-5xl">✉️</div>
        <p className="text-slate-700">
          Мы отправили письмо на <b className="break-all">{email.trim()}</b>.
        </p>
        <ol className="mt-4 list-decimal space-y-2 pl-6 text-slate-700">
          <li>Откройте письмо.</li>
          <li>Нажмите на ссылку внутри, чтобы подтвердить почту.</li>
          <li>Вернитесь сюда и войдите.</li>
        </ol>
        <p className="mt-4 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">
          Письма нет? Загляните в папку «Спам» — иногда оно попадает туда.
        </p>
        <Link to="/login" className={authButtonClass + ' mt-6 block text-center'}>
          Перейти ко входу
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Регистрация" subtitle="Это займёт минуту.">
      <form onSubmit={handleSubmit} className="space-y-5">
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

      <div className="mt-6 border-t border-slate-200 pt-5 text-center text-slate-600">
        Уже есть аккаунт?{' '}
        <Link to="/login" className="font-semibold text-indigo-700 underline">
          Войти
        </Link>
      </div>
    </AuthLayout>
  )
}