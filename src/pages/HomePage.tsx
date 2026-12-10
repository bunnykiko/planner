import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../features/auth/useAuth'

type MemberRow = {
  role: string
  spaces: { id: string; name: string; type: 'personal' | 'shared' }
}

export default function HomePage() {
  const { user, signOut } = useAuth()

  const { data, isLoading, error } = useQuery({
    queryKey: ['my-spaces', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('space_members')
        .select('role, spaces(id, name, type)')
      if (error) throw error
      return (data ?? []) as unknown as MemberRow[]
    },
  })

  const name = user?.user_metadata?.display_name ?? user?.email

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-xl rounded-2xl bg-white p-8 shadow">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Привет, {name}!</h1>
            <p className="text-sm text-slate-500">{user?.email}</p>
          </div>
          <button
            onClick={signOut}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
          >
            Выйти
          </button>
        </div>

        <h2 className="mt-8 mb-2 font-semibold text-slate-700">Мои пространства</h2>
        {isLoading && <p className="text-slate-500">Загрузка…</p>}
        {error && <p className="text-red-600">Ошибка: {error.message}</p>}
        <ul className="space-y-2">
          {data?.map((m) => (
            <li
              key={m.spaces.id}
              className="rounded-lg border border-slate-200 px-4 py-2 text-slate-700"
            >
              {m.spaces.name}{' '}
              <span className="text-xs text-slate-400">
                ({m.spaces.type === 'personal' ? 'личное' : 'общее'})
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}