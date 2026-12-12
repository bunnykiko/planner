import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type CalTask = {
  id: string
  title: string
  due_date: string | null
  due_time: string | null
  is_done: boolean
  amount: number | null
  amount_type: 'income' | 'expense' | null
  wallet_id: string | null
  category_id: string | null
}

export type CalTx = {
  id: string
  type: 'income' | 'expense' | 'transfer'
  amount: number
  date: string
  wallet_id: string
  to_wallet_id: string | null
  category_id: string | null
  note: string | null
  task_id: string | null
  is_contribution: boolean
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

// month: 0..11. Возвращает "ГГГГ-ММ-ДД"
export function dateKey(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`
}

function monthBounds(year: number, month: number) {
  const lastDay = new Date(year, month + 1, 0).getDate()
  return {
    from: dateKey(year, month, 1),
    to: dateKey(year, month, lastDay),
  }
}

// Задачи и операции пространства за выбранный месяц
export function useCalendarMonth(spaceId: string, year: number, month: number) {
  const { from, to } = monthBounds(year, month)

  return useQuery({
    queryKey: ['calendar', spaceId, from, to],
    queryFn: async () => {
      const [t, x] = await Promise.all([
        supabase
          .from('tasks')
          .select(
            'id, title, due_date, due_time, is_done, amount, amount_type, wallet_id, category_id',
          )
          .eq('space_id', spaceId)
          .gte('due_date', from)
          .lte('due_date', to)
          .order('due_time', { ascending: true, nullsFirst: true }),
        supabase
          .from('transactions')
          .select(
            'id, type, amount, date, wallet_id, to_wallet_id, category_id, note, task_id, is_contribution',
          )
          .eq('space_id', spaceId)
          .gte('date', from)
          .lte('date', to)
          .order('created_at', { ascending: true }),
      ])
      if (t.error) throw t.error
      if (x.error) throw x.error

      const tasks: CalTask[] = (t.data ?? []).map((r) => ({
        ...r,
        amount: r.amount == null ? null : Number(r.amount),
      })) as CalTask[]

      const transactions: CalTx[] = (x.data ?? []).map((r) => ({
        ...r,
        amount: Number(r.amount),
      })) as CalTx[]

      return { tasks, transactions }
    },
  })
}

// Названия кошельков и категорий (чтобы показывать их в списке дня)
export function useCalendarNames(spaceId: string) {
  return useQuery({
    queryKey: ['calendar-names', spaceId],
    queryFn: async () => {
      const [w, c] = await Promise.all([
        supabase.from('wallets').select('id, name').eq('space_id', spaceId),
        supabase.from('categories').select('id, name'),
      ])
      if (w.error) throw w.error
      if (c.error) throw c.error
      return {
        wallets: new Map((w.data ?? []).map((r) => [r.id as string, r.name as string])),
        categories: new Map((c.data ?? []).map((r) => [r.id as string, r.name as string])),
      }
    },
  })
}