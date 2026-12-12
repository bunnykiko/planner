import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { SpaceContext, type SpaceInfo } from './space-context'

const STORAGE_KEY = 'current-space-id'

type Row = { spaces: SpaceInfo | null }

export default function SpaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEY),
  )

  const { data, isLoading, error } = useQuery({
    queryKey: ['spaces', user?.id],
    queryFn: async () => {
      if (!user) return []
      // только МОИ строки членства (иначе общее пространство дублируется
      // по одной записи на каждого участника)
      const { data, error } = await supabase
        .from('space_members')
        .select('spaces(id, name, type)')
        .eq('user_id', user.id)
      if (error) throw error

      const unique = new Map<string, SpaceInfo>()
      for (const r of data as unknown as Row[]) {
        if (r.spaces) unique.set(r.spaces.id, r.spaces)
      }
      const list = Array.from(unique.values())

      // личное сначала, потом общие
      list.sort((a, b) =>
        a.type === b.type
          ? a.name.localeCompare(b.name)
          : a.type === 'personal'
            ? -1
            : 1,
      )
      return list
    },
  })

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Загрузка…
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-red-600">
        Ошибка загрузки: {error.message}
      </div>
    )
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-slate-600">
        У вас пока нет пространств. Попробуйте выйти и зарегистрироваться заново.
      </div>
    )
  }

  const space = data.find((s) => s.id === selectedId) ?? data[0]

  function setSpaceId(id: string) {
    localStorage.setItem(STORAGE_KEY, id)
    setSelectedId(id)
  }

  return (
    <SpaceContext.Provider value={{ spaces: data, space, setSpaceId }}>
      {children}
    </SpaceContext.Provider>
  )
}