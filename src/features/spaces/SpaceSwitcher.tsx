import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from './useSpace'
import { btnGhost } from '../../components/ui'


export default function SpaceSwitcher({ stacked = false }: { stacked?: boolean }) {
  const { spaces, space, setSpaceId } = useSpace()
  const qc = useQueryClient()


  const create = useMutation({
    mutationFn: async (name: string) => {
      const { data, error } = await supabase.rpc('create_shared_space', {
        p_name: name,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ['spaces'] })
      setSpaceId(id)
    },
    onError: (e) => alert('Не получилось создать: ' + e.message),
  })


  function handleCreate() {
    const name = window.prompt('Название общего бюджета', 'Наше')
    if (name) create.mutate(name)
  }


  return (
    <div className={`flex gap-2 ${stacked ? 'flex-col' : 'items-center'}`}>
      <select
        value={space.id}
        onChange={(e) => setSpaceId(e.target.value)}
        aria-label="Выбрать личное пространство или общий бюджет"
        className="min-h-12 min-w-0 flex-1 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-semibold text-slate-900"
      >
        {spaces.map((s) => (
          <option key={s.id} value={s.id}>
            {s.type === 'personal' ? '👤' : '👥'} {s.name}
          </option>
        ))}
      </select>
      <button
        onClick={handleCreate}
        disabled={create.isPending}
        className={`${btnGhost} shrink-0`}
      >
        + Общее
      </button>
    </div>
  )
}