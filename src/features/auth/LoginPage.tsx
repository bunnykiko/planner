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


export default function LoginPage() {
  const { session } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)


  if (session) return <Navigate to="/" replace />


  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    if (error) setError(translateAuthError(error.message))
    setSubmitting(false)
  }


  return (
    <AuthLayout title="Добро пожаловать!" subtitle="Войдите, чтобы открыть свой планировщик.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          label="Почта"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="name@mail.ru"
          autoComplete="email"
        />
        <PasswordField
          label="Пароль"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />


        {error && <AuthError>{error}</AuthError>}


        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting ? 'Входим…' : 'Войти'}
        </button>
      </form>


      <div className="mt-5 border-t border-[var(--line)] pt-4 text-center text-sm">
        Нет аккаунта?{' '}
        <Link to="/register" className="sb-link font-bold">
          Зарегистрироваться
        </Link>
      </div>
    </AuthLayout>
  )
}