import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useWallets, WALLET_TYPE_LABELS, type Wallet, type WalletType } from './useWallets'
import { WALLET_COLORS, getWalletColor } from './walletColors'
import WalletCard from './WalletCard'
import MoneyTabs from './MoneyTabs'
import { Field } from '../../components/Modal'
import { formatMoney, parseAmount } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'


const LABEL_PRESETS = ['Дебетовая', 'Кредитная', 'Накопительная', 'Наличные']


/* ---------- Форма: создать или изменить кошелёк ---------- */


function WalletForm({ wallet, onDone }: { wallet?: Wallet; onDone: () => void }) {
  const { space } = useSpace()
  const qc = useQueryClient()
  const editing = !!wallet


  const [name, setName] = useState(wallet?.name ?? '')
  const [type, setType] = useState<WalletType>(wallet?.type ?? 'card')
  const [color, setColor] = useState(wallet?.color ?? 'terracotta')
  const [label, setLabel] = useState(wallet?.card_label ?? '')
  const [last4, setLast4] = useState(wallet?.card_last4 ?? '')
  const [initial, setInitial] = useState('')
  const [cushion, setCushion] = useState(wallet?.is_cushion ?? false)
  const [error, setError] = useState('')


  const save = useMutation({
    mutationFn: async () => {
      const common = {
        name: name.trim(),
        type,
        color,
        card_label: label.trim() || null,
        card_last4: last4 || null,
        is_cushion: cushion,
      }
      if (wallet) {
        const { error } = await supabase.from('wallets').update(common).eq('id', wallet.id)
        if (error) throw error
      } else {
        const balance = initial.trim() === '' ? 0 : parseAmount(initial)
        const { error } = await supabase
          .from('wallets')
          .insert({ space_id: space.id, ...common, initial_balance: balance })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['wallets'] })
      onDone()
    },
    onError: (e) => setError(e.message),
  })


  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('Введите название')
      return
    }
    if (last4 && last4.length !== 4) {
      setError('Последние цифры карты: ровно 4 цифры. Или оставьте поле пустым.')
      return
    }
    if (!editing && initial.trim() !== '' && !Number.isFinite(parseAmount(initial))) {
      setError('Остаток должен быть числом')
      return
    }
    save.mutate()
  }


  const previewBalance = wallet
    ? wallet.balance
    : Number.isFinite(parseAmount(initial || '0'))
      ? parseAmount(initial || '0')
      : 0


  return (
    <form onSubmit={handleSubmit} className={`${card} space-y-4`}>
      <h2 className="text-xl font-bold text-slate-900">
        {editing ? 'Изменить кошелёк' : 'Новый кошелёк'}
      </h2>


      <WalletCard
        wallet={{
          name: name.trim() || 'Название кошелька',
          type,
          color,
          card_label: label.trim() || null,
          card_last4: last4.length === 4 ? last4 : null,
          is_cushion: cushion,
          balance: previewBalance,
        }}
      />


      <Field label="Название">
        <input
          className={inputClass}
          placeholder="Например: Тинькофф"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>


      <Field label="Что это">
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
      </Field>


      <div>
        <p className="mb-1 text-base font-medium text-slate-800">
          Цвет карточки: {getWalletColor(color).name}
        </p>
        <div className="flex flex-wrap gap-3">
          {WALLET_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={c.name}
              aria-pressed={color === c.key}
              onClick={() => setColor(c.key)}
              className={`flex h-12 w-12 items-center justify-center rounded-full text-xl font-bold text-white ${
                color === c.key ? 'ring-4 ring-slate-900 ring-offset-2' : ''
              }`}
              style={{ background: `linear-gradient(135deg, ${c.from}, ${c.to})` }}
            >
              {color === c.key ? '✓' : ''}
            </button>
          ))}
        </div>
      </div>


      <div>
        <p className="mb-1 text-base font-medium text-slate-800">Подпись на карточке</p>
        <div className="mb-2 flex flex-wrap gap-2">
          {LABEL_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setLabel(p)}
              className={`min-h-11 rounded-full border-2 px-4 text-base font-medium ${
                label === p
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <input
          className={inputClass}
          placeholder="Или впишите свою подпись, например: Для отпуска"
          maxLength={30}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>


      <Field label="Последние 4 цифры карты (необязательно)">
        <input
          className={inputClass}
          inputMode="numeric"
          placeholder="4521"
          maxLength={4}
          value={last4}
          onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
      </Field>


      {!editing && (
        <Field label="Сколько денег сейчас, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="0"
            value={initial}
            onChange={(e) => setInitial(e.target.value)}
          />
        </Field>
      )}


      <label className="flex min-h-12 items-center gap-3 text-base font-medium text-slate-800">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0 accent-indigo-600"
          checked={cushion}
          onChange={(e) => setCushion(e.target.checked)}
        />
        Входит в финансовую подушку безопасности
      </label>


      {error && <p className="text-base font-medium text-red-600">{error}</p>}


      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={save.isPending} className={btnPrimary}>
          {save.isPending ? 'Сохраняем…' : editing ? 'Сохранить' : 'Добавить кошелёк'}
        </button>
        <button type="button" onClick={onDone} className={btnGhost}>
          Отмена
        </button>
      </div>
    </form>
  )
}


/* ---------- Страница ---------- */


export default function WalletsPage() {
  const { space } = useSpace()
  const qc = useQueryClient()
  const { data: wallets = [], isLoading, error } = useWallets(space.id)


  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)


  const archive = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('wallets').update({ archived: true }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wallets'] }),
    onError: (e) => alert('Ошибка: ' + e.message),
  })


  function handleArchive(id: string, walletName: string) {
    if (confirm(`Убрать кошелёк «${walletName}»? Его операции сохранятся.`)) {
      archive.mutate(id)
    }
  }


  const active = wallets.filter((w) => !w.archived)
  const total = active.reduce((sum, w) => sum + w.balance, 0)


  return (
    <div className="space-y-4">
      <MoneyTabs />


      <div className={card}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base text-slate-700">
              Всего денег · {space.type === 'shared' ? '👥' : '👤'} {space.name}
            </p>
            <p className="text-3xl font-bold text-slate-900">{formatMoney(total)}</p>
          </div>
          {!adding && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null)
                setAdding(true)
              }}
              className={`${btnPrimary} shrink-0`}
            >
              + Добавить
            </button>
          )}
        </div>
      </div>


      {adding && <WalletForm onDone={() => setAdding(false)} />}


      {isLoading && <p className="text-base text-slate-700">Загрузка…</p>}
      {error && <p className="text-base text-red-600">Ошибка: {error.message}</p>}


      {!isLoading && active.length === 0 && !adding && (
        <div className={`${card} text-center`}>
          <p className="text-lg font-semibold text-slate-900">Пока нет ни одного кошелька</p>
          <p className="mt-1 text-base text-slate-700">
            Добавьте карту, накопительный счёт или наличные.
          </p>
        </div>
      )}


      <div className="grid gap-6 sm:grid-cols-2">
        {active.map((w) =>
          editingId === w.id ? (
            <div key={w.id} className="sm:col-span-2">
              <WalletForm wallet={w} onDone={() => setEditingId(null)} />
            </div>
          ) : (
            <div key={w.id} className="space-y-2">
              <WalletCard wallet={w} />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => {
                    setAdding(false)
                    setEditingId(w.id)
                  }}
                >
                  ✎ Изменить
                </button>
                <button
                  type="button"
                  onClick={() => handleArchive(w.id, w.name)}
                  disabled={archive.isPending}
                  className="min-h-12 rounded-xl px-3 text-base font-medium text-red-600 hover:underline disabled:opacity-60 lg:min-h-11"
                >
                  Убрать
                </button>
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  )
}