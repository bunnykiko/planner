import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'


export type Goal = {
  id: string
  name: string
  target_amount: number
  deadline: string | null
}


export type GoalContribution = {
  goal_id: string
  user_id: string | null
  amount: number // взнос положительный, возврат из цели отрицательный
}


export function useGoals(spaceId: string) {
  return useQuery({
    queryKey: ['goals', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('savings_goals')
        .select('id, name, target_amount, deadline')
        .eq('space_id', spaceId)
        .eq('is_archived', false)
        .order('created_at')
      if (error) throw error
      return (data ?? []).map((g) => ({
        id: g.id as string,
        name: g.name as string,
        target_amount: Number(g.target_amount),
        deadline: (g.deadline as string | null) ?? null,
      })) as Goal[]
    },
  })
}


// В общем пространстве взносы это доходы, в личном это переводы между кошельками.
// Возвраты из цели (is_withdrawal) приходят со знаком минус.
export function useGoalContributions(spaceId: string) {
  return useQuery({
    queryKey: ['goal-contribs', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('goal_id, created_by, amount, type, is_withdrawal')
        .eq('space_id', spaceId)
        .in('type', ['income', 'transfer', 'expense'])
        .not('goal_id', 'is', null)
      if (error) throw error
      return (data ?? [])
        // расход с целью бывает только как возврат из цели
        .filter((t) => t.type !== 'expense' || t.is_withdrawal)
        .map((t) => ({
          goal_id: t.goal_id as string,
          user_id: (t.created_by as string | null) ?? null,
          amount: t.is_withdrawal ? -Number(t.amount) : Number(t.amount),
        })) as GoalContribution[]
    },
  })
}