import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type Category = {
  id: string
  name: string
  kind: 'income' | 'expense'
}

export type Transaction = {
  id: string
  wallet_id: string
  to_wallet_id: string | null
  type: 'income' | 'expense' | 'transfer'
  amount: number
  date: string
  category_id: string | null
  note: string | null
  created_by: string | null
}

export function useCategories(spaceId: string) {
  return useQuery({
    queryKey: ['categories', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, kind')
        .eq('space_id', spaceId)
        .order('name')
      if (error) throw error
      return (data ?? []) as Category[]
    },
  })
}

// month в формате "2025-03"
function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`
  const to =
    m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  return { from, to }
}

export function useTransactions(spaceId: string, month: string) {
  return useQuery({
    queryKey: ['transactions', spaceId, month],
    queryFn: async () => {
      const { from, to } = monthRange(month)
      const { data, error } = await supabase
        .from('transactions')
        .select(
          'id, wallet_id, to_wallet_id, type, amount, date, category_id, note, created_by',
        )
        .eq('space_id', spaceId)
        .gte('date', from)
        .lt('date', to)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((t) => ({
        ...t,
        amount: Number(t.amount),
      })) as Transaction[]
    },
  })
}