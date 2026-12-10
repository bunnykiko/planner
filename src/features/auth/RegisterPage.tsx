import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from './useAuth'
import { translateAuthError } from './errors'
import AuthLayout from './AuthLayout'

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
      email,
      password,
      options: {
        data: { display_name: name },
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
        <p className="text-slate-600">
          Мы отправили письмо на <b>{email}</b>. Перейдите по ссылке из письма, чтобы
          подтвердить регистрацию, а потом войдите.
        </p>
        <Link
          to="/login"
          className="mt-4 block text-center text-indigo-600 hover:underline"
        >
          Перейти ко входу
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Регистрация">
      <form onSubmit={handleSubmit} className="space-y-4">
        <input
          type="text"
          required
          placeholder="Как вас зовут"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
        />
        <input
          type="email"
          required
          placeholder="Почта"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
        />
        <input
          type="password"
          required
          minLength={6}
          placeholder="Пароль (минимум 6 символов)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
        />

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-indigo-600 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {submitting ? 'Создаём…' : 'Создать аккаунт'}
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-slate-600">
        Уже есть аккаунт?{' '}
        <Link to="/login" className="text-indigo-600 hover:underline">
          Войти
        </Link>
      </p>
    </AuthLayout>
  )
}