import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type Contribution = {
  user_id: string
  income: number
  expense: number
}

type Row = { user_id: string; income: string | number; expense: string | number }

// month в формате "2025-03" или null (за всё время)
export function useContributions(spaceId: string, month: string | null) {
  return useQuery({
    queryKey: ['contributions', spaceId, month],
    queryFn: async () => {
      let from: string | null = null
      let to: string | null = null
      if (month) {
        const [y, m] = month.split('-').map(Number)
        from = `${month}-01`
        to =
          m === 12
            ? `${y + 1}-01-01`
            : `${y}-${String(m + 1).padStart(2, '0')}-01`
      }

      const { data, error } = await supabase.rpc('space_contributions', {
        p_space_id: spaceId,
        p_from: from,
        p_to: to,
      })
      if (error) throw error

      return ((data ?? []) as Row[]).map((r) => ({
        user_id: r.user_id,
        income: Number(r.income),
        expense: Number(r.expense),
      })) as Contribution[]
    },
  })
}