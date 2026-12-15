import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from './useSpace'
import { btnSmall } from '../../components/ui'
import Icon from '../../components/Icon'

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
      <div className="relative min-w-0 flex-1">
        <span className="sb-ink-accent pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2">
          <Icon name={space.type === 'personal' ? 'user' : 'users'} className="h-[1.1rem] w-[1.1rem]" />
        </span>
        <select
          value={space.id}
          onChange={(e) => setSpaceId(e.target.value)}
          aria-label="Выбрать личное пространство или общий бюджет"
          className="sb-input w-full appearance-none rounded-full bg-[var(--soft-2)] pl-10 pr-9 font-semibold"
        >
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="sb-muted pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rotate-90">
          <Icon name="chevronRight" className="h-4 w-4" />
        </span>
      </div>
      <button
        type="button"
        onClick={handleCreate}
        disabled={create.isPending}
        className={`${btnSmall} shrink-0`}
      >
        <Icon name="plus" className="h-4 w-4" />
        Общее
      </button>
    </div>
  )
}