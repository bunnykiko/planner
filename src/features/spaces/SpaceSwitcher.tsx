import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from './useSpace'
import { btnGhost } from '../../components/ui'

export default function SpaceSwitcher() {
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
    const name = window.prompt('Название общего пространства', 'Наше')
    if (name) create.mutate(name)
  }

  return (
    <div className="flex items-center gap-2">
      <select
        value={space.id}
        onChange={(e) => setSpaceId(e.target.value)}
        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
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
        className={btnGhost}
      >
        + Общее
      </button>
    </div>
  )
}