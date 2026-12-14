import { useState, type ReactNode } from 'react'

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
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600 text-3xl shadow-md">
            📋
          </div>
          <p className="text-lg font-semibold text-slate-700">Планировщик</p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
          {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  )
}

const fieldClass =
  'w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-3 text-base text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100'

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
      <span className="mb-1.5 block font-medium text-slate-700">{label}</span>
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
        className={fieldClass}
      />
      {hint && <span className="mt-1.5 block text-sm text-slate-500">{hint}</span>}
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
      <span className="mb-1.5 block font-medium text-slate-700">{label}</span>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          className={fieldClass + ' pr-28'}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
        >
          {visible ? '🙈 Скрыть' : '👁 Показать'}
        </button>
      </div>
      {hint && <span className="mt-1.5 block text-sm text-slate-500">{hint}</span>}
    </label>
  )
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700"
    >
      ⚠️ {children}
    </div>
  )
}

export const authButtonClass =
  'w-full rounded-xl bg-indigo-600 px-4 py-3.5 text-lg font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60'