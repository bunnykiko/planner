import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useWallets, WALLET_TYPE_LABELS, type WalletType } from './useWallets'
import { formatMoney, parseAmount } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'

export default function WalletsPage() {
  const { space } = useSpace()
  const qc = useQueryClient()
  const { data: wallets = [], isLoading, error } = useWallets(space.id)

  const [name, setName] = useState('')
  const [type, setType] = useState<WalletType>('card')
  const [initial, setInitial] = useState('')
  const [cushion, setCushion] = useState(false)
  const [formError, setFormError] = useState('')

  const add = useMutation({
    mutationFn: async (v: {
      name: string
      type: WalletType
      initial_balance: number
      is_cushion: boolean
    }) => {
      const { error } = await supabase
        .from('wallets')
        .insert({ space_id: space.id, ...v })
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['wallets', space.id] })
      setName('')
      setInitial('')
      setCushion(false)
    },
    onError: (e) => setFormError(e.message),
  })

  const archive = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('wallets')
        .update({ archived: true })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wallets', space.id] }),
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError('')
    if (!name.trim()) {
      setFormError('Введите название')
      return
    }
    const balance = initial.trim() === '' ? 0 : parseAmount(initial)
    if (!Number.isFinite(balance)) {
      setFormError('Остаток должен быть числом')
      return
    }
    add.mutate({
      name: name.trim(),
      type,
      initial_balance: balance,
      is_cushion: cushion,
    })
  }

  function handleArchive(id: string, walletName: string) {
    if (confirm(`Убрать кошелёк «${walletName}»? Его операции сохранятся.`)) {
      archive.mutate(id)
    }
  }

  const active = wallets.filter((w) => !w.archived)
  const total = active.reduce((sum, w) => sum + w.balance, 0)

  return (
    <div className="space-y-4">
      <div className={card}>
        <p className="text-sm text-slate-500">Всего на кошельках ({space.name})</p>
        <p className="text-3xl font-bold text-slate-800">{formatMoney(total)}</p>
      </div>

      <div className={card}>
        <h2 className="mb-3 font-semibold text-slate-700">Мои кошельки</h2>
        {isLoading && <p className="text-slate-500">Загрузка…</p>}
        {error && <p className="text-red-600">Ошибка: {error.message}</p>}
        {!isLoading && active.length === 0 && (
          <p className="text-slate-500">Пока нет кошельков. Добавьте первый ниже.</p>
        )}
        <ul className="divide-y divide-slate-100">
          {active.map((w) => (
            <li key={w.id} className="flex items-center justify-between py-3">
              <div>
                <p className="font-medium text-slate-800">{w.name}</p>
                <p className="text-xs text-slate-500">
                  {WALLET_TYPE_LABELS[w.type]}
                  {w.is_cushion && ' · подушка безопасности'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`font-semibold ${w.balance < 0 ? 'text-red-600' : 'text-slate-800'}`}
                >
                  {formatMoney(w.balance)}
                </span>
                <button
                  onClick={() => handleArchive(w.id, w.name)}
                  className={btnGhost}
                >
                  Убрать
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={handleSubmit} className={`${card} space-y-3`}>
        <h2 className="font-semibold text-slate-700">Добавить кошелёк</h2>
        <input
          className={inputClass}
          placeholder="Название (например, Тинькофф)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <select
            className={inputClass}
            value={type}
            onChange={(e) => setType(e.target.value as WalletType)}
          >
            {(Object.keys(WALLET_TYPE_LABELS) as WalletType[]).map((t) => (
              <option key={t} value={t}>
                {WALLET_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Текущий остаток, ₽"
            value={initial}
            onChange={(e) => setInitial(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={cushion}
            onChange={(e) => setCushion(e.target.checked)}
          />
          Входит в финансовую подушку безопасности
        </label>
        {formError && <p className="text-sm text-red-600">{formError}</p>}
        <button type="submit" disabled={add.isPending} className={btnPrimary}>
          {add.isPending ? 'Добавляем…' : 'Добавить'}
        </button>
      </form>
    </div>
  )
}