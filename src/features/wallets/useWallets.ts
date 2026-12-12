import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type WalletType = 'card' | 'savings' | 'cash'

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  card: 'Карта',
  savings: 'Накопительный счёт',
  cash: 'Наличные',
}

export type Wallet = {
  id: string
  name: string
  type: WalletType
  initial_balance: number
  is_cushion: boolean
  archived: boolean
  balance: number // текущий баланс (с учётом всех операций)
}

export function useWallets(spaceId: string) {
  return useQuery({
    queryKey: ['wallets', spaceId],
    queryFn: async () => {
      const [w, b] = await Promise.all([
        supabase
          .from('wallets')
          .select('*')
          .eq('space_id', spaceId)
          .order('created_at'),
        supabase
          .from('wallet_balances')
          .select('wallet_id, balance')
          .eq('space_id', spaceId),
      ])
      if (w.error) throw w.error
      if (b.error) throw b.error

      const balances = new Map<string, number>()
      for (const row of b.data ?? []) {
        balances.set(row.wallet_id as string, Number(row.balance))
      }

      return (w.data ?? []).map((x) => ({
        id: x.id as string,
        name: x.name as string,
        type: x.type as WalletType,
        initial_balance: Number(x.initial_balance),
        is_cushion: x.is_cushion as boolean,
        archived: x.archived as boolean,
        balance: balances.get(x.id as string) ?? Number(x.initial_balance),
      })) as Wallet[]
    },
  })
}