import { useState, type ReactNode } from 'react'
import { btnPrimary, inputClass, card } from '../../components/ui'
import Icon from '../../components/Icon'


export default function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <div
      data-section="home"
      className="app-bg flex min-h-screen items-center justify-center p-4"
    >
      <div className="w-full max-w-md">
        <div className="mb-5 text-center">
          <div
            className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-3xl text-white shadow-md"
            style={{ background: 'var(--accent)' }}
          >
            <Icon name="check" className="h-7 w-7" />
          </div>
          <p className="font-serif text-xl font-bold">Планировщик</p>
        </div>


        <div className={card}>
          <h1 className="font-serif text-[1.6rem] font-bold leading-tight">{title}</h1>
          {subtitle && <p className="sb-muted mt-1.5 text-sm">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  )
}


type FieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: string
  autoComplete?: string
  required?: boolean
  minLength?: number
}


export function AuthField({
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  hint,
  autoComplete,
  required = true,
  minLength,
}: FieldProps & { type?: 'text' | 'email' }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold">{label}</span>
      <input
        type={type}
        required={required}
        minLength={minLength}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize={type === 'email' ? 'none' : undefined}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
      {hint && <span className="sb-muted mt-1.5 block text-xs">{hint}</span>}
    </label>
  )
}


export function PasswordField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  autoComplete,
  required = true,
  minLength,
}: FieldProps) {
  const [visible, setVisible] = useState(false)


  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold">{label}</span>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClass} pr-28`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="sb-ink-accent absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs font-bold"
          style={{ background: 'var(--soft-2)' }}
        >
          {visible ? 'Скрыть' : 'Показать'}
        </button>
      </div>
      {hint && <span className="sb-muted mt-1.5 block text-xs">{hint}</span>}
    </label>
  )
}


export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700"
    >
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}


export const authButtonClass = `${btnPrimary} w-full`