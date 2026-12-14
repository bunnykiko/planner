import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { Debt, DebtPayment } from './debtMath'

export function useDebts(spaceId: string) {
  return useQuery({
    queryKey: ['debts', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('debts')
        .select('*')
        .eq('space_id', spaceId)
        .order('created_at')
      if (error) throw error
      return (data ?? []).map((r) => ({
        ...r,
        total_amount: Number(r.total_amount),
        interest_rate: r.interest_rate == null ? null : Number(r.interest_rate),
        monthly_payment: r.monthly_payment == null ? null : Number(r.monthly_payment),
      })) as Debt[]
    },
  })
}

// Ключ начинается с 'transactions', поэтому обновляется вместе с операциями
export function useDebtPayments(spaceId: string) {
  return useQuery({
    queryKey: ['transactions', 'debt-payments', spaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('id, debt_id, date, amount, wallet_id, created_at')
        .eq('space_id', spaceId)
        .eq('type', 'expense')
        .not('debt_id', 'is', null)
        .order('date')
      if (error) throw error
      return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })) as DebtPayment[]
    },
  })
}