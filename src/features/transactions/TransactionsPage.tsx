import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useMembers } from '../spaces/useMembers'
import { useWallets } from '../wallets/useWallets'
import { useCategories, useTransactions } from './hooks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'

type TxType = 'expense' | 'income' | 'transfer'

const TYPE_LABELS: Record<TxType, string> = {
  expense: 'Расход',
  income: 'Доход',
  transfer: 'Перевод',
}

type NewTx = {
  type: TxType
  amount: number
  wallet_id: string
  to_wallet_id: string | null
  category_id: string | null
  date: string
  note: string | null
}

export default function TransactionsPage() {
  const { space } = useSpace()
  const qc = useQueryClient()

  const { data: wallets = [] } = useWallets(space.id)
  const { data: categories = [] } = useCategories(space.id)
  const { data: members = {} } = useMembers(space.id)

  const [month, setMonth] = useState(today().slice(0, 7))
  const { data: txs = [], isLoading, error } = useTransactions(space.id, month)

  const [type, setType] = useState<TxType>('expense')
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')

  const activeWallets = wallets.filter((w) => !w.archived)
  const walletName = new Map(wallets.map((w) => [w.id, w.name]))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))

  // если кошелёк не выбран вручную, берём первый подходящий
  const fromId = walletId || activeWallets[0]?.id || ''
  const toId =
    toWalletId || activeWallets.find((w) => w.id !== fromId)?.id || ''
  const categoryOptions = categories.filter((c) => c.kind === type)

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['transactions', space.id] }),
      qc.invalidateQueries({ queryKey: ['wallets', space.id] }),
    ])
  }

  const add = useMutation({
    mutationFn: async (v: NewTx) => {
      const { error } = await supabase
        .from('transactions')
        .insert({ space_id: space.id, ...v })
      if (error) throw error
    },
    onSuccess: async () => {
      await refresh()
      setAmount('')
      setNote('')
    },
    onError: (e) => setFormError(e.message),
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('transactions').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: refresh,
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError('')

    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setFormError('Введите сумму больше нуля')
      return
    }
    if (!fromId) {
      setFormError('Сначала добавьте кошелёк')
      return
    }
    if (type === 'transfer' && (!toId || toId === fromId)) {
      setFormError('Для перевода выберите два разных кошелька')
      return
    }

    add.mutate({
      type,
      amount: value,
      wallet_id: fromId,
      to_wallet_id: type === 'transfer' ? toId : null,
      category_id: type === 'transfer' || !categoryId ? null : categoryId,
      date,
      note: note.trim() || null,
    })
  }

  function handleDelete(id: string) {
    if (confirm('Удалить эту операцию?')) remove.mutate(id)
  }

  function changeType(t: TxType) {
    setType(t)
    setCategoryId('')
  }

  const income = txs
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0)
  const expense = txs
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0)

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-slate-700">Итоги месяца</h2>
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
          />
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-xs text-slate-500">Доходы</p>
            <p className="font-semibold text-green-600">{formatMoney(income)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Расходы</p>
            <p className="font-semibold text-red-600">{formatMoney(expense)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Итог</p>
            <p className="font-semibold text-slate-800">
              {formatMoney(income - expense)}
            </p>
          </div>
        </div>
      </div>

      {activeWallets.length === 0 ? (
        <div className={card}>
          <p className="text-slate-600">
            Чтобы добавлять операции, сначала{' '}
            <Link to="/wallets" className="text-indigo-600 hover:underline">
              добавьте кошелёк
            </Link>
            .
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={`${card} space-y-3`}>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(TYPE_LABELS) as TxType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => changeType(t)}
                className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                  type === t
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="Сумма, ₽"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <input
              type="date"
              className={inputClass}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <select
              className={inputClass}
              value={fromId}
              onChange={(e) => setWalletId(e.target.value)}
            >
              {activeWallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {type === 'transfer' ? 'Из: ' : ''}
                  {w.name}
                </option>
              ))}
            </select>

            {type === 'transfer' ? (
              <select
                className={inputClass}
                value={toId}
                onChange={(e) => setToWalletId(e.target.value)}
              >
                {activeWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    В: {w.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                className={inputClass}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Без категории</option>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <input
            className={inputClass}
            placeholder="Заметка (необязательно)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <button type="submit" disabled={add.isPending} className={btnPrimary}>
            {add.isPending ? 'Сохраняем…' : 'Добавить операцию'}
          </button>
        </form>
      )}

      <div className={card}>
        <h2 className="mb-3 font-semibold text-slate-700">Операции</h2>
        {isLoading && <p className="text-slate-500">Загрузка…</p>}
        {error && <p className="text-red-600">Ошибка: {error.message}</p>}
        {!isLoading && txs.length === 0 && (
          <p className="text-slate-500">В этом месяце операций нет.</p>
        )}
        <ul className="divide-y divide-slate-100">
          {txs.map((t) => {
            const title =
              t.type === 'transfer'
                ? `Перевод: ${walletName.get(t.wallet_id) ?? '?'} → ${walletName.get(t.to_wallet_id ?? '') ?? '?'}`
                : (categoryName.get(t.category_id ?? '') ?? 'Без категории')

            const details = [
              formatDate(t.date),
              t.type === 'transfer' ? null : walletName.get(t.wallet_id),
              t.note,
              space.type === 'shared' && t.created_by
                ? members[t.created_by]
                : null,
            ]
              .filter(Boolean)
              .join(' · ')

            const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''
            const color =
              t.type === 'income'
                ? 'text-green-600'
                : t.type === 'expense'
                  ? 'text-red-600'
                  : 'text-slate-700'

            return (
              <li key={t.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{title}</p>
                  <p className="truncate text-xs text-slate-500">{details}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className={`font-semibold ${color}`}>
                    {sign}
                    {formatMoney(t.amount)}
                  </span>
                  <button onClick={() => handleDelete(t.id)} className={btnGhost}>
                    ✕
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}