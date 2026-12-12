import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

// Возвращает { id пользователя: имя }
export function useMembers(spaceId: string) {
  return useQuery({
    queryKey: ['members', spaceId],
    queryFn: async () => {
      const { data: members, error } = await supabase
        .from('space_members')
        .select('user_id')
        .eq('space_id', spaceId)
      if (error) throw error

      const ids = (members ?? []).map((m) => m.user_id as string)
      const { data: profiles, error: e2 } = await supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', ids)
      if (e2) throw e2

      const result: Record<string, string> = {}
      for (const p of profiles ?? []) {
        result[p.id as string] = (p.display_name as string) || 'Без имени'
      }
      return result
    },
  })
}