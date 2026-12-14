import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useMembers } from '../spaces/useMembers'
import { useWallets, type Wallet } from '../wallets/useWallets'
import MoneyTabs from '../wallets/MoneyTabs'
import { useCategories, useTransactions } from './hooks'
import { Field, Modal } from '../../components/Modal'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'


type TxType = 'expense' | 'income' | 'transfer'


const TYPE_BUTTONS: { value: TxType; label: string }[] = [
  { value: 'expense', label: '− Расход' },
  { value: 'income', label: '+ Доход' },
  { value: 'transfer', label: '⇄ Перевод' },
]


type NewTx = {
  type: TxType
  amount: number
  wallet_id: string
  to_wallet_id: string | null
  category_id: string | null
  date: string
  note: string | null
}


function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}


function monthTitle(ym: string): string {
  return new Date(ym + '-01T00:00:00')
    .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    .replace(' г.', '')
}


/* ---------- Форма новой операции (в окне) ---------- */


function AddTxForm({
  wallets,
  categories,
  onDone,
}: {
  wallets: Wallet[]
  categories: { id: string; name: string; kind: string }[]
  onDone: () => void
}) {
  const { space } = useSpace()
  const qc = useQueryClient()


  const [type, setType] = useState<TxType>('expense')
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [error, setError] = useState('')


  // если кошелёк не выбран вручную, берём первый подходящий
  const fromId = walletId || wallets[0]?.id || ''
  const toId = toWalletId || wallets.find((w) => w.id !== fromId)?.id || ''
  const categoryOptions = categories.filter((c) => c.kind === type)


  const add = useMutation({
    mutationFn: async (v: NewTx) => {
      const { error } = await supabase.from('transactions').insert({ space_id: space.id, ...v })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['transactions'] }),
        qc.invalidateQueries({ queryKey: ['wallets'] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
      ])
      onDone()
    },
    onError: (e) => setError(e.message),
  })


  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')


    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!fromId) {
      setError('Сначала добавьте кошелёк')
      return
    }
    if (type === 'transfer' && (!toId || toId === fromId)) {
      setError('Для перевода выберите два разных кошелька')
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


  const seg = (active: boolean) =>
    `min-h-12 lg:min-h-11 flex-1 rounded-xl border-2 px-2 text-base font-semibold ${
      active
        ? 'border-indigo-600 bg-indigo-600 text-white'
        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
    }`


  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Вид операции">
        {TYPE_BUTTONS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={type === t.value}
            className={seg(type === t.value)}
            onClick={() => {
              setType(t.value)
              setCategoryId('')
            }}
          >
            {t.label}
          </button>
        ))}
      </div>


      <div className="grid grid-cols-2 gap-3">
        <Field label="Сумма, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
        </Field>
        <Field label="Дата">
          <input
            type="date"
            className={inputClass}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>


      <div className="grid grid-cols-2 gap-3">
        <Field label={type === 'transfer' ? 'Откуда' : 'Кошелёк'}>
          <select
            className={inputClass}
            value={fromId}
            onChange={(e) => setWalletId(e.target.value)}
          >
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>


        {type === 'transfer' ? (
          <Field label="Куда">
            <select
              className={inputClass}
              value={toId}
              onChange={(e) => setToWalletId(e.target.value)}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Категория">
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
          </Field>
        )}
      </div>


      <Field label="Заметка (необязательно)">
        <input
          className={inputClass}
          placeholder="Например: продукты в Пятёрочке"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>


      {error && <p className="text-base font-medium text-red-600">{error}</p>}


      <button type="submit" disabled={add.isPending} className={`${btnPrimary} w-full`}>
        {add.isPending ? 'Сохраняем…' : 'Записать'}
      </button>
    </form>
  )
}


/* ---------- Страница ---------- */


export default function TransactionsPage() {
  const { space } = useSpace()
  const qc = useQueryClient()


  const { data: wallets = [] } = useWallets(space.id)
  const { data: categories = [] } = useCategories(space.id)
  const { data: members = {} } = useMembers(space.id)


  const [month, setMonth] = useState(today().slice(0, 7))
  const { data: txs = [], isLoading, error } = useTransactions(space.id, month)
  const [adding, setAdding] = useState(false)


  const activeWallets = wallets.filter((w) => !w.archived)
  const walletName = new Map(wallets.map((w) => [w.id, w.name]))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))


  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('transactions').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['transactions'] }),
        qc.invalidateQueries({ queryKey: ['wallets'] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
      ])
    },
    onError: (e) => alert('Ошибка: ' + e.message),
  })


  const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const expense = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const balance = income - expense


  return (
    <div className="space-y-4">
      <MoneyTabs />


      <div className={`${card} space-y-4`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-slate-900">Расходы и доходы</h1>
            <p className="truncate text-base text-slate-700">
              {space.type === 'shared' ? '👥' : '👤'} {space.name}
            </p>
          </div>
          {activeWallets.length > 0 && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={`${btnPrimary} shrink-0`}
            >
              + Добавить
            </button>
          )}
        </div>


        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
          <button
            type="button"
            className={btnGhost}
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Предыдущий месяц"
          >
            ←
          </button>
          <p className="text-center text-lg font-bold capitalize text-slate-900">
            {monthTitle(month)}
          </p>
          <button
            type="button"
            className={btnGhost}
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="Следующий месяц"
          >
            →
          </button>
        </div>


        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-100 p-2">
            <p className="text-base text-slate-700">Доходы</p>
            <p className="text-lg font-bold text-green-600">+{formatMoney(income)}</p>
          </div>
          <div className="rounded-xl bg-slate-100 p-2">
            <p className="text-base text-slate-700">Расходы</p>
            <p className="text-lg font-bold text-red-600">−{formatMoney(expense)}</p>
          </div>
          <div className="rounded-xl bg-slate-100 p-2">
            <p className="text-base text-slate-700">Итог</p>
            <p
              className={`text-lg font-bold ${balance < 0 ? 'text-red-600' : 'text-slate-900'}`}
            >
              {balance > 0 ? '+' : ''}
              {formatMoney(balance)}
            </p>
          </div>
        </div>
      </div>


      {activeWallets.length === 0 && (
        <div className={card}>
          <p className="text-base text-slate-800">
            Чтобы записывать расходы и доходы, сначала{' '}
            <Link to="/wallets" className="font-semibold text-indigo-700 underline">
              добавьте кошелёк
            </Link>
            .
          </p>
        </div>
      )}


      {isLoading && <p className="text-base text-slate-700">Загрузка…</p>}
      {error && <p className="text-base text-red-600">Ошибка: {error.message}</p>}


      {!isLoading && txs.length === 0 && (
        <div className={`${card} text-center`}>
          <p className="text-lg font-semibold text-slate-900">В этом месяце записей нет</p>
        </div>
      )}


      <ul className="space-y-3">
        {txs.map((t) => {
          const title =
            t.type === 'transfer'
              ? `Перевод: ${walletName.get(t.wallet_id) ?? '?'} → ${walletName.get(t.to_wallet_id ?? '') ?? '?'}`
              : (categoryName.get(t.category_id ?? '') ?? 'Без категории')


          const details = [
            formatDate(t.date),
            t.type === 'transfer' ? null : walletName.get(t.wallet_id),
            t.note,
            space.type === 'shared' && t.created_by ? members[t.created_by] : null,
          ]
            .filter(Boolean)
            .join(' · ')


          const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''
          const tone =
            t.type === 'income'
              ? 'text-green-600'
              : t.type === 'expense'
                ? 'text-red-600'
                : 'text-slate-800'
          const accent =
            t.type === 'income'
              ? 'border-l-emerald-600'
              : t.type === 'expense'
                ? 'border-l-red-600'
                : 'border-l-slate-400'


          return (
            <li
              key={t.id}
              className={`rounded-xl border border-l-4 border-slate-200 bg-white p-3 sm:p-4 ${accent}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-snug text-slate-900">{title}</p>
                  <p className="text-base text-slate-700">{details}</p>
                </div>
                <span className={`shrink-0 text-lg font-bold ${tone}`}>
                  {sign}
                  {formatMoney(t.amount)}
                </span>
              </div>
              <div className="mt-2">
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (
                      confirm(
                        `Удалить запись «${title}» на ${formatMoney(t.amount)}? Вернуть её будет нельзя.`,
                      )
                    ) {
                      remove.mutate(t.id)
                    }
                  }}
                  className="min-h-12 rounded-xl px-1 text-base font-medium text-red-600 hover:underline disabled:opacity-60 lg:min-h-11"
                >
                  Удалить
                </button>
              </div>
            </li>
          )
        })}
      </ul>


      {adding && (
        <Modal title="Новая запись" onClose={() => setAdding(false)}>
          <AddTxForm
            wallets={activeWallets}
            categories={categories}
            onDone={() => setAdding(false)}
          />
        </Modal>
      )}
    </div>
  )
}