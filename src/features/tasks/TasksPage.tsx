import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { useSpaceMembers } from '../spaces/useSpaceMembers'
import { useWallets, type Wallet } from '../wallets/useWallets'
import { useCategories, type Category } from '../transactions/hooks'
import { useTaskLists, useTasks, type Task, type TaskList } from './hooks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'

/* ---------- Одна задача ---------- */

function TaskRow({
  task,
  listName,
  assigneeName,
  wallets,
  categories,
}: {
  task: Task
  listName: string | null
  assigneeName: string | null
  wallets: Wallet[]
  categories: Category[]
}) {
  const { space } = useSpace()
  const qc = useQueryClient()

  const [confirming, setConfirming] = useState(false)
  const [walletId, setWalletId] = useState('')
  const [amount, setAmount] = useState(task.amount !== null ? String(task.amount) : '')
  const [date, setDate] = useState(today())
  const [categoryId, setCategoryId] = useState('')
  const [error, setError] = useState('')

  const wallet = walletId || wallets[0]?.id || ''
  const categoryOptions = categories.filter((c) => c.kind === task.amount_type)
  const overdue = !task.is_done && task.due_date !== null && task.due_date < today()

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['tasks', space.id] }),
      qc.invalidateQueries({ queryKey: ['wallets'] }),
      qc.invalidateQueries({ queryKey: ['transactions'] }),
    ])
  }

  const complete = useMutation({
    mutationFn: async (v: {
      wallet: string | null
      amount: number | null
      date: string
      category: string | null
    }) => {
      const { error } = await supabase.rpc('complete_task', {
        p_task_id: task.id,
        p_wallet_id: v.wallet,
        p_amount: v.amount,
        p_date: v.date,
        p_category_id: v.category,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await refresh()
      setConfirming(false)
    },
    onError: (e) => setError(e.message),
  })

  const reopen = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('reopen_task', { p_task_id: task.id })
      if (error) throw error
    },
    onSuccess: refresh,
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('tasks').delete().eq('id', task.id)
      if (error) throw error
    },
    onSuccess: refresh,
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function handleCheck() {
    setError('')
    if (task.is_done) {
      if (
        confirm(
          'Вернуть задачу в невыполненные? Если по ней была создана операция, она будет удалена.',
        )
      ) {
        reopen.mutate()
      }
      return
    }
    if (task.amount !== null) {
      setConfirming(!confirming)
      return
    }
    complete.mutate({ wallet: null, amount: null, date: today(), category: null })
  }

  function handleConfirm(e: FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!wallet) {
      setError('Выберите кошелёк')
      return
    }
    complete.mutate({
      wallet,
      amount: value,
      date,
      category: categoryId || null,
    })
  }

  function handleDelete() {
    if (
      confirm(`Удалить задачу «${task.title}»? Уже созданная по ней операция останется.`)
    ) {
      remove.mutate()
    }
  }

  const busy = complete.isPending || reopen.isPending || remove.isPending

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <button
          onClick={handleCheck}
          disabled={busy}
          aria-label="Отметить выполненной"
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm ${
            task.is_done
              ? 'border-emerald-500 bg-emerald-500 text-white'
              : 'border-slate-300 hover:border-indigo-500'
          }`}
        >
          {task.is_done ? '✓' : ''}
        </button>

        <div className="min-w-0 flex-1">
          <p
            className={`font-medium ${
              task.is_done ? 'text-slate-400 line-through' : 'text-slate-800'
            }`}
          >
            {task.title}
          </p>
          <p className="flex flex-wrap gap-x-3 text-xs text-slate-500">
            {listName && <span>📋 {listName}</span>}
            {task.due_date && (
              <span className={overdue ? 'text-red-600' : ''}>
                📅 {formatDate(task.due_date)}
                {task.due_time ? `, ${task.due_time.slice(0, 5)}` : ''}
              </span>
            )}
            {assigneeName && <span>👤 {assigneeName}</span>}
          </p>
        </div>

        {task.amount !== null && (
          <span
            className={`shrink-0 font-semibold ${
              task.amount_type === 'income' ? 'text-green-600' : 'text-red-600'
            }`}
          >
            {task.amount_type === 'income' ? '+' : '−'}
            {formatMoney(task.amount)}
          </span>
        )}

        <button onClick={handleDelete} disabled={busy} className={btnGhost}>
          ✕
        </button>
      </div>

      {confirming && !task.is_done && (
        <form
          onSubmit={handleConfirm}
          className="ml-9 mt-3 space-y-3 rounded-lg bg-slate-50 p-3"
        >
          {wallets.length === 0 ? (
            <p className="text-sm text-slate-600">
              Чтобы записать операцию, нужен кошелёк в этом пространстве (вкладка
              «Кошельки»). Или просто отметьте задачу выполненной.
            </p>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                Записать {task.amount_type === 'income' ? 'доход' : 'расход'} по
                этой задаче? Сумму можно изменить, если по факту вышло иначе.
              </p>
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
                  value={wallet}
                  onChange={(e) => setWalletId(e.target.value)}
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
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
              </div>
            </>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex flex-wrap gap-2">
            {wallets.length > 0 && (
              <button type="submit" disabled={busy} className={btnPrimary}>
                {busy ? 'Сохраняем…' : 'Выполнено и записать'}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                complete.mutate({
                  wallet: null,
                  amount: null,
                  date: today(),
                  category: null,
                })
              }
              className={btnGhost}
            >
              Просто выполнено
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={btnGhost}>
              Отмена
            </button>
          </div>
        </form>
      )}
    </li>
  )
}

/* ---------- Форма новой задачи ---------- */

function AddTaskForm({
  lists,
  defaultListId,
  members,
}: {
  lists: TaskList[]
  defaultListId: string
  members: { user_id: string; name: string }[]
}) {
  const { space } = useSpace()
  const qc = useQueryClient()
  const shared = space.type === 'shared'

  const [title, setTitle] = useState('')
  const [listId, setListId] = useState<string | null>(null) // null = как в фильтре
  const [details, setDetails] = useState(false)
  const [dueDate, setDueDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [assignee, setAssignee] = useState('')
  const [amountType, setAmountType] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')

  const selectedList = listId ?? defaultListId

  const add = useMutation({
    mutationFn: async () => {
      const value = amount.trim() === '' ? null : parseAmount(amount)
      if (value !== null && (!Number.isFinite(value) || value <= 0)) {
        throw new Error('Сумма должна быть больше нуля')
      }
      const { error } = await supabase.from('tasks').insert({
        space_id: space.id,
        title: title.trim(),
        list_id: selectedList || null,
        due_date: dueDate || null,
        due_time: dueTime || null,
        assigned_to: assignee || null,
        amount: value,
        amount_type: value === null ? null : amountType,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['tasks', space.id] })
      setTitle('')
      setAmount('')
      setDueDate('')
      setDueTime('')
    },
    onError: (e) => setError(e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!title.trim()) {
      setError('Введите название задачи')
      return
    }
    add.mutate()
  }

  return (
    <form onSubmit={handleSubmit} className={`${card} space-y-3`}>
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="Новая задача, например: погулять с собакой"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" disabled={add.isPending} className={btnPrimary}>
          {add.isPending ? '…' : 'Добавить'}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setDetails(!details)}
        className="text-sm text-indigo-600 hover:underline"
      >
        {details ? 'Скрыть подробности' : 'Подробнее: срок, список, сумма'}
      </button>

      {details && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              className={inputClass}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <input
              type="time"
              className={inputClass}
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
            />
          </div>

          <div className={`grid gap-3 ${shared ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <select
              className={inputClass}
              value={selectedList}
              onChange={(e) => setListId(e.target.value)}
            >
              <option value="">Без списка</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {shared && (
              <select
                className={inputClass}
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
              >
                <option value="">Никому не назначена</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    Для: {m.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <select
              className={inputClass}
              value={amountType}
              onChange={(e) => setAmountType(e.target.value as 'expense' | 'income')}
            >
              <option value="expense">Расход</option>
              <option value="income">Доход</option>
            </select>
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="Сумма, ₽ (необязательно)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  )
}

/* ---------- Страница ---------- */

const byDue = (a: Task, b: Task) =>
  (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
  (a.due_time ?? '').localeCompare(b.due_time ?? '')

function TasksContent() {
  const { space } = useSpace()
  const { user } = useAuth()
  const qc = useQueryClient()
  const shared = space.type === 'shared'

  const { data: lists = [] } = useTaskLists(space.id)
  const { data: tasks = [], isLoading, error } = useTasks(space.id)
  const { data: wallets = [] } = useWallets(space.id)
  const { data: categories = [] } = useCategories(space.id)
  const { data: members = [] } = useSpaceMembers(space.id)

  const [filter, setFilter] = useState('all') // all | none | id списка
  const [onlyMine, setOnlyMine] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const activeWallets = wallets.filter((w) => !w.archived)
  const listName = new Map(lists.map((l) => [l.id, l.name]))
  const memberName = new Map(members.map((m) => [m.user_id, m.name]))

  const createList = useMutation({
    mutationFn: async (name: string) => {
      const { data, error } = await supabase
        .from('task_lists')
        .insert({ space_id: space.id, name })
        .select('id')
        .single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ['task-lists', space.id] })
      setFilter(id)
    },
    onError: (e) => alert('Не получилось создать список: ' + e.message),
  })

  const deleteList = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('task_lists').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      setFilter('all')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['task-lists', space.id] }),
        qc.invalidateQueries({ queryKey: ['tasks', space.id] }),
      ])
    },
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function handleCreateList() {
    const name = window.prompt('Название списка', 'Покупки')
    if (name && name.trim()) createList.mutate(name.trim())
  }

  function handleDeleteList() {
    const name = listName.get(filter)
    if (name && confirm(`Удалить список «${name}»? Задачи из него останутся, но будут без списка.`)) {
      deleteList.mutate(filter)
    }
  }

  const visible = tasks.filter((t) => {
    if (filter === 'none' && t.list_id !== null) return false
    if (filter !== 'all' && filter !== 'none' && t.list_id !== filter) return false
    if (onlyMine && t.assigned_to !== user?.id) return false
    return true
  })

  const t0 = today()
  const open = visible.filter((t) => !t.is_done)
  const groups = [
    {
      title: 'Просрочено',
      tone: 'text-red-600',
      items: open.filter((t) => t.due_date !== null && t.due_date < t0).sort(byDue),
    },
    {
      title: 'Сегодня',
      tone: 'text-indigo-600',
      items: open.filter((t) => t.due_date === t0).sort(byDue),
    },
    {
      title: 'Позже',
      tone: 'text-slate-700',
      items: open.filter((t) => t.due_date !== null && t.due_date > t0).sort(byDue),
    },
    {
      title: 'Без срока',
      tone: 'text-slate-700',
      items: open.filter((t) => t.due_date === null),
    },
  ].filter((g) => g.items.length > 0)

  const done = visible.filter((t) => t.is_done)

  function row(t: Task) {
    return (
      <TaskRow
        key={t.id}
        task={t}
        listName={filter === 'all' && t.list_id ? (listName.get(t.list_id) ?? null) : null}
        assigneeName={
          shared && t.assigned_to ? (memberName.get(t.assigned_to) ?? null) : null
        }
        wallets={activeWallets}
        categories={categories}
      />
    )
  }

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${
      active
        ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
        : 'border-slate-300 text-slate-600 hover:bg-slate-50'
    }`

  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-xl font-bold text-slate-800">
          {shared ? '👥' : '👤'} Задачи: {space.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Осталось невыполненных: {tasks.filter((t) => !t.is_done).length}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={chip(filter === 'all')} onClick={() => setFilter('all')}>
            Все
          </button>
          <button className={chip(filter === 'none')} onClick={() => setFilter('none')}>
            Без списка
          </button>
          {lists.map((l) => (
            <button
              key={l.id}
              className={chip(filter === l.id)}
              onClick={() => setFilter(l.id)}
            >
              {l.name}
            </button>
          ))}
          <button onClick={handleCreateList} className={btnGhost}>
            + Список
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-slate-600">
          {shared && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={onlyMine}
                onChange={(e) => setOnlyMine(e.target.checked)}
              />
              Только назначенные мне
            </label>
          )}
          {filter !== 'all' && filter !== 'none' && (
            <button onClick={handleDeleteList} className="text-red-600 hover:underline">
              Удалить этот список
            </button>
          )}
        </div>
      </div>

      <AddTaskForm
        key={space.id}
        lists={lists}
        defaultListId={filter !== 'all' && filter !== 'none' ? filter : ''}
        members={members}
      />

      {isLoading && <p className="text-slate-500">Загрузка…</p>}
      {error && <p className="text-red-600">Ошибка: {error.message}</p>}

      {!isLoading && open.length === 0 && (
        <div className={card}>
          <p className="text-slate-600">Невыполненных задач нет 🎉</p>
        </div>
      )}

      {groups.map((g) => (
        <div key={g.title} className={card}>
          <h2 className={`mb-1 font-semibold ${g.tone}`}>
            {g.title} · {g.items.length}
          </h2>
          <ul className="divide-y divide-slate-100">{g.items.map(row)}</ul>
        </div>
      ))}

      {done.length > 0 && (
        <div className={card}>
          <button
            onClick={() => setShowDone(!showDone)}
            className="font-semibold text-slate-700"
          >
            {showDone ? '▾' : '▸'} Выполнено · {done.length}
          </button>
          {showDone && <ul className="mt-1 divide-y divide-slate-100">{done.map(row)}</ul>}
        </div>
      )}
    </div>
  )
}

export default function TasksPage() {
  const { space } = useSpace()
  return <TasksContent key={space.id} />
}