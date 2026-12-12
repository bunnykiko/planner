import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type TaskList = {
  id: string
  name: string
}

export type Task = {
  id: string
  list_id: string | null
  title: string
  due_date: string | null
  due_time: string | null
  is_done: boolean
  assigned_to: string | null
  amount: number | null
  amount_type: 'income' | 'expense' | null
  created_by: string | null
}

export function useTaskLists(spaceId: string) {
  return useQuery({
    queryKey: ['task-lists', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_lists')
        .select('id, name')
        .eq('space_id', spaceId)
        .order('created_at')
      if (error) throw error
      return (data ?? []) as TaskList[]
    },
  })
}

export function useTasks(spaceId: string) {
  return useQuery({
    queryKey: ['tasks', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select(
          'id, list_id, title, due_date, due_time, is_done, assigned_to, amount, amount_type, created_by',
        )
        .eq('space_id', spaceId)
        .order('created_at', { ascending: false })
        .limit(1000)
      if (error) throw error
      return (data ?? []).map((t) => ({
        ...t,
        amount: t.amount === null ? null : Number(t.amount),
      })) as Task[]
    },
  })
}