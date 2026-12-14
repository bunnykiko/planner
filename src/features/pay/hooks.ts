import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { PaySchedule } from './payDates'

export function usePaySchedules(spaceId: string, enabled = true) {
  return useQuery({
    queryKey: ['pay-schedules', spaceId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pay_schedules')
        .select('*')
        .eq('space_id', spaceId)
        .order('created_at')
      if (error) throw error
      return (data ?? []) as PaySchedule[]
    },
  })
}