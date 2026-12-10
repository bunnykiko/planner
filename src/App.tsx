import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'

export default function App() {
  const [status, setStatus] = useState('Проверяю подключение к Supabase...')

  useEffect(() => {
    supabase.auth.getSession().then(({ error }) => {
      setStatus(error ? `Ошибка: ${error.message}` : 'Supabase подключён ✅')
    })
  }, [])

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="rounded-2xl bg-white p-8 shadow text-center">
        <h1 className="text-2xl font-bold text-slate-800">Мой планировщик</h1>
        <p className="mt-2 text-slate-600">{status}</p>
      </div>
    </div>
  )
}