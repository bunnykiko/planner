import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type SpaceMember = {
  user_id: string
  role: 'owner' | 'member'
  name: string
}

export function useSpaceMembers(spaceId: string) {
  return useQuery({
    queryKey: ['space-members', spaceId],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from('space_members')
        .select('user_id, role, joined_at')
        .eq('space_id', spaceId)
        .order('joined_at')
      if (error) throw error

      const ids = (rows ?? []).map((r) => r.user_id as string)
      const { data: profiles, error: e2 } = await supabase
        .from('profiles')
        .select('id, display_name')
        .in('id', ids)
      if (e2) throw e2

      const names = new Map<string, string>()
      for (const p of profiles ?? []) {
        names.set(p.id as string, (p.display_name as string) || 'Без имени')
      }

      return (rows ?? []).map((r) => ({
        user_id: r.user_id as string,
        role: r.role as 'owner' | 'member',
        name: names.get(r.user_id as string) ?? 'Без имени',
      })) as SpaceMember[]
    },
  })
}