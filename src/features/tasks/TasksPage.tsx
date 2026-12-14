import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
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


/* ---------- Даты ---------- */


function pad(n: number): string {
  return String(n).padStart(2, '0')
}


function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}


function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return toIso(d)
}


// Понедельник той недели, в которую попадает дата
function mondayOf(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return toIso(d)
}


// "2025-03-07" -> "пятница, 7 марта"
function dayTitle(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}


/* ---------- Всплывающее окно ---------- */


function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])


  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Закрыть"
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-8 shadow-xl sm:max-w-lg sm:rounded-3xl sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className={btnGhost}>
            Закрыть
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}


function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-base font-medium text-slate-800">{label}</span>
      {children}
    </label>
  )
}


/* ---------- Карточка задачи ---------- */


function TaskCard({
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
      qc.invalidateQueries({ queryKey: ['calendar'] }),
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
          'Вернуть задачу в невыполненные? Если по ней была записана операция, она будет удалена.',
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
      confirm(
        `Удалить задачу «${task.title}»? Вернуть её будет нельзя. Уже записанная по ней операция останется.`,
      )
    ) {
      remove.mutate()
    }
  }


  const busy = complete.isPending || reopen.isPending || remove.isPending


  const accent = task.is_done
    ? 'border-l-emerald-600 bg-slate-50'
    : overdue
      ? 'border-l-red-600 bg-white'
      : 'border-l-indigo-500 bg-white'


  return (
    <li className={`rounded-xl border border-l-4 border-slate-200 p-3 sm:p-4 ${accent}`}>
      {listName && (
        <p className="mb-0.5 text-sm font-semibold text-indigo-700">{listName}</p>
      )}


      <div className="flex items-start justify-between gap-3">
        <p
          className={`text-lg font-semibold leading-snug ${
            task.is_done ? 'text-slate-600 line-through' : 'text-slate-900'
          }`}
        >
          {task.title}
        </p>
        {task.amount !== null && (
          <span
            className={`shrink-0 text-lg font-bold ${
              task.amount_type === 'income' ? 'text-green-600' : 'text-red-600'
            }`}
          >
            {task.amount_type === 'income' ? '+' : '−'}
            {formatMoney(task.amount)}
          </span>
        )}
      </div>


      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-slate-700">
        {task.due_date && (
          <span className={overdue ? 'font-semibold text-red-600' : ''}>
            {overdue ? '⚠ Просрочено: ' : '📅 '}
            {formatDate(task.due_date)}
            {task.due_time ? `, ${task.due_time.slice(0, 5)}` : ''}
          </span>
        )}
        {task.is_done && <span className="font-semibold text-emerald-700">✓ Выполнено</span>}
        {assigneeName && (
          <span className="flex items-center gap-1.5">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-800"
              aria-hidden="true"
            >
              {assigneeName.charAt(0).toUpperCase()}
            </span>
            {assigneeName}
          </span>
        )}
      </div>


      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCheck}
          disabled={busy}
          className={
            task.is_done
              ? btnGhost
              : 'min-h-12 lg:min-h-11 rounded-xl border-2 border-emerald-700 bg-white px-5 py-2 text-base font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60'
          }
        >
          {task.is_done ? '↩ Вернуть в список' : '✓ Готово'}
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={busy}
          className="min-h-12 lg:min-h-11 rounded-xl px-3 text-base font-medium text-red-600 hover:underline disabled:opacity-60"
        >
          Удалить
        </button>
      </div>


      {confirming && !task.is_done && (
        <form onSubmit={handleConfirm} className="mt-3 space-y-3 rounded-xl bg-slate-100 p-3">
          {wallets.length === 0 ? (
            <p className="text-base text-slate-700">
              Чтобы записать операцию, нужен кошелёк в этом пространстве (раздел «Деньги»).
              Можно просто отметить задачу выполненной.
            </p>
          ) : (
            <>
              <p className="text-base text-slate-800">
                Записать {task.amount_type === 'income' ? 'доход' : 'расход'} по этой задаче?
                Сумму можно изменить, если по факту вышло иначе.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Сумма, ₽">
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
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
                <Field label="Кошелёк">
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
                </Field>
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
              </div>
            </>
          )}


          {error && <p className="text-base font-medium text-red-600">{error}</p>}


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


/* ---------- Форма новой задачи (в окне) ---------- */


function AddTaskForm({
  lists,
  defaultListId,
  defaultDate,
  members,
  onDone,
}: {
  lists: TaskList[]
  defaultListId: string
  defaultDate: string
  members: { user_id: string; name: string }[]
  onDone: () => void
}) {
  const { space } = useSpace()
  const qc = useQueryClient()
  const shared = space.type === 'shared'


  const [title, setTitle] = useState('')
  const [listId, setListId] = useState(defaultListId)
  const [dueDate, setDueDate] = useState(defaultDate)
  const [dueTime, setDueTime] = useState('')
  const [assignee, setAssignee] = useState('')
  const [withAmount, setWithAmount] = useState(false)
  const [amountType, setAmountType] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')


  const add = useMutation({
    mutationFn: async () => {
      let value: number | null = null
      if (withAmount && amount.trim() !== '') {
        value = parseAmount(amount)
        if (!Number.isFinite(value) || value <= 0) {
          throw new Error('Сумма должна быть больше нуля')
        }
      }
      const { error } = await supabase.from('tasks').insert({
        space_id: space.id,
        title: title.trim(),
        list_id: listId || null,
        due_date: dueDate || null,
        due_time: dueTime || null,
        assigned_to: assignee || null,
        amount: value,
        amount_type: value === null ? null : amountType,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['tasks', space.id] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
      ])
      onDone()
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


  const seg = (active: boolean) =>
    `min-h-12 lg:min-h-11 flex-1 rounded-xl border-2 px-3 text-base font-semibold ${
      active
        ? 'border-indigo-600 bg-indigo-600 text-white'
        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
    }`


  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Field label="Что нужно сделать?">
        <input
          className={inputClass}
          placeholder="Например: погулять с собакой"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
      </Field>


      <div className="grid grid-cols-2 gap-3">
        <Field label="Когда (дата)">
          <input
            type="date"
            className={inputClass}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </Field>
        <Field label="Время (если нужно)">
          <input
            type="time"
            className={inputClass}
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
          />
        </Field>
      </div>


      {(lists.length > 0 || shared) && (
        <div className={`grid gap-3 ${lists.length > 0 && shared ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {lists.length > 0 && (
            <Field label="Список">
              <select
                className={inputClass}
                value={listId}
                onChange={(e) => setListId(e.target.value)}
              >
                <option value="">Без списка</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {shared && (
            <Field label="Для кого">
              <select
                className={inputClass}
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
              >
                <option value="">Никому не назначена</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}


      <div className="rounded-xl bg-slate-100 p-3">
        <label className="flex min-h-12 items-center gap-3 text-base font-medium text-slate-800">
          <input
            type="checkbox"
            className="h-6 w-6 accent-indigo-600"
            checked={withAmount}
            onChange={(e) => setWithAmount(e.target.checked)}
          />
          Есть сумма (покупка или доход)
        </label>
        {withAmount && (
          <div className="mt-2 space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                className={seg(amountType === 'expense')}
                onClick={() => setAmountType('expense')}
              >
                − Расход
              </button>
              <button
                type="button"
                className={seg(amountType === 'income')}
                onClick={() => setAmountType('income')}
              >
                + Доход
              </button>
            </div>
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="Сумма, ₽"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        )}
      </div>


      {error && <p className="text-base font-medium text-red-600">{error}</p>}


      <button type="submit" disabled={add.isPending} className={`${btnPrimary} w-full`}>
        {add.isPending ? 'Сохраняем…' : 'Добавить задачу'}
      </button>
    </form>
  )
}


/* ---------- Страница ---------- */


type Tab = 'today' | 'week' | 'all'


const byDue = (a: Task, b: Task) =>
  (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
  (a.due_time ?? '').localeCompare(b.due_time ?? '')


// в списке дня сначала невыполненные, потом выполненные
const byDayOrder = (a: Task, b: Task) =>
  Number(a.is_done) - Number(b.is_done) || byDue(a, b)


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


  const [tab, setTab] = useState<Tab>('today')
  const [weekStart, setWeekStart] = useState(() => mondayOf(today()))
  const [filter, setFilter] = useState('all') // all | none | id списка
  const [onlyMine, setOnlyMine] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [adding, setAdding] = useState<null | { date: string }>(null)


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
    if (
      name &&
      confirm(`Удалить список «${name}»? Задачи из него останутся, но будут без списка.`)
    ) {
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
  const done = visible.filter((t) => t.is_done)


  function row(t: Task) {
    return (
      <TaskCard
        key={t.id}
        task={t}
        listName={filter === 'all' && t.list_id ? (listName.get(t.list_id) ?? null) : null}
        assigneeName={shared && t.assigned_to ? (memberName.get(t.assigned_to) ?? null) : null}
        wallets={activeWallets}
        categories={categories}
      />
    )
  }


  function section(title: string, tone: string, items: Task[]) {
    if (items.length === 0) return null
    return (
      <section key={title} className="space-y-2">
        <h2 className={`text-lg font-bold ${tone}`}>
          {title} · {items.length}
        </h2>
        <ul className="space-y-3">{items.map(row)}</ul>
      </section>
    )
  }


  const chip = (active: boolean) =>
    `min-h-11 rounded-full border-2 px-4 text-base font-medium ${
      active
        ? 'border-indigo-600 bg-indigo-600 text-white'
        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
    }`


  const tabBtn = (active: boolean) =>
    `min-h-12 rounded-xl border-2 px-2 text-base font-bold ${
      active
        ? 'border-indigo-600 bg-indigo-600 text-white'
        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
    }`


  // --- вкладка «Сегодня» ---
  const overdueTasks = open.filter((t) => t.due_date !== null && t.due_date < t0).sort(byDue)
  const todayTasks = open.filter((t) => t.due_date === t0).sort(byDue)
  const undatedTasks = open.filter((t) => t.due_date === null)
  const doneToday = done.filter((t) => t.due_date === t0)
  const nothingToday =
    overdueTasks.length === 0 && todayTasks.length === 0 && undatedTasks.length === 0


  // --- вкладка «Неделя» ---
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const thisWeek = mondayOf(t0)


  // --- вкладка «Все» ---
  const laterTasks = open.filter((t) => t.due_date !== null && t.due_date > t0).sort(byDue)


  return (
    <div className="space-y-4">
      <div className={`${card} space-y-4`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-slate-900">Задачи</h1>
            <p className="truncate text-base text-slate-700">
              {shared ? '👥' : '👤'} {space.name} · осталось: {open.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAdding({ date: tab === 'today' || tab === 'all' ? t0 : '' })}
            className={`${btnPrimary} shrink-0`}
          >
            + Добавить
          </button>
        </div>


        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Вид задач">
          <button
            role="tab"
            aria-selected={tab === 'today'}
            className={tabBtn(tab === 'today')}
            onClick={() => setTab('today')}
          >
            Сегодня
          </button>
          <button
            role="tab"
            aria-selected={tab === 'week'}
            className={tabBtn(tab === 'week')}
            onClick={() => setTab('week')}
          >
            Неделя
          </button>
          <button
            role="tab"
            aria-selected={tab === 'all'}
            className={tabBtn(tab === 'all')}
            onClick={() => setTab('all')}
          >
            Все
          </button>
        </div>


        <div className="flex flex-wrap items-center gap-2">
          <button className={chip(filter === 'all')} onClick={() => setFilter('all')}>
            Все списки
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


        {(shared || (filter !== 'all' && filter !== 'none')) && (
          <div className="flex flex-wrap items-center gap-4 text-base text-slate-800">
            {shared && (
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="h-6 w-6 accent-indigo-600"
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
        )}
      </div>


      {isLoading && <p className="text-base text-slate-700">Загрузка…</p>}
      {error && <p className="text-base text-red-600">Ошибка: {error.message}</p>}


      {/* ---------- Сегодня ---------- */}
      {tab === 'today' && !isLoading && (
        <div className="space-y-5">
          {nothingToday && (
            <div className={`${card} text-center`}>
              <p className="text-lg font-semibold text-slate-900">На сегодня задач нет 🎉</p>
              <p className="mt-1 text-base text-slate-700">
                Посмотрите вкладку «Неделя» или добавьте новую задачу.
              </p>
            </div>
          )}
          {section('Просрочено', 'text-red-600', overdueTasks)}
          {section('Сегодня', 'text-indigo-700', todayTasks)}
          {section('Без срока', 'text-slate-800', undatedTasks)}
          {section('Выполнено сегодня', 'text-emerald-700', doneToday)}
        </div>
      )}


      {/* ---------- Неделя ---------- */}
      {tab === 'week' && !isLoading && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 items-center gap-2">
            <button className={btnGhost} onClick={() => setWeekStart(addDays(weekStart, -7))}>
              ← Назад
            </button>
            <button
              className={btnGhost}
              onClick={() => setWeekStart(thisWeek)}
              disabled={weekStart === thisWeek}
            >
              Эта неделя
            </button>
            <button className={btnGhost} onClick={() => setWeekStart(addDays(weekStart, 7))}>
              Вперёд →
            </button>
          </div>
          <p className="text-center text-lg font-bold text-slate-900">
            {formatDate(weekStart)} – {formatDate(addDays(weekStart, 6))}
          </p>


          <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
            {weekDays.map((d) => {
              const dayTasks = visible.filter((t) => t.due_date === d).sort(byDayOrder)
              const isToday = d === t0
              return (
                <section
                  key={d}
                  className={`${card} space-y-3 ${isToday ? 'border-2 border-indigo-500' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="block text-lg font-bold text-slate-900 first-letter:uppercase">
                      {dayTitle(d)}
                      {isToday && (
                        <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-sm font-semibold text-indigo-800">
                          сегодня
                        </span>
                      )}
                    </h2>
                    <button
                      type="button"
                      className={`${btnGhost} shrink-0`}
                      onClick={() => setAdding({ date: d })}
                      aria-label={`Добавить задачу на ${dayTitle(d)}`}
                    >
                      + Добавить
                    </button>
                  </div>
                  {dayTasks.length === 0 ? (
                    <p className="text-base text-slate-600">Задач нет</p>
                  ) : (
                    <ul className="space-y-3">{dayTasks.map(row)}</ul>
                  )}
                </section>
              )
            })}
          </div>
        </div>
      )}


      {/* ---------- Все ---------- */}
      {tab === 'all' && !isLoading && (
        <div className="space-y-5">
          {open.length === 0 && (
            <div className={`${card} text-center`}>
              <p className="text-lg font-semibold text-slate-900">Невыполненных задач нет 🎉</p>
            </div>
          )}
          {section('Просрочено', 'text-red-600', overdueTasks)}
          {section('Сегодня', 'text-indigo-700', todayTasks)}
          {section('Позже', 'text-slate-800', laterTasks)}
          {section('Без срока', 'text-slate-800', undatedTasks)}


          {done.length > 0 && (
            <section className="space-y-2">
              <button
                onClick={() => setShowDone(!showDone)}
                className="min-h-12 text-lg font-bold text-slate-800"
              >
                {showDone ? '▾' : '▸'} Выполнено · {done.length}
              </button>
              {showDone && <ul className="space-y-3">{done.map(row)}</ul>}
            </section>
          )}
        </div>
      )}


      {adding && (
        <Modal title="Новая задача" onClose={() => setAdding(null)}>
          <AddTaskForm
            lists={lists}
            defaultListId={filter !== 'all' && filter !== 'none' ? filter : ''}
            defaultDate={adding.date}
            members={members}
            onDone={() => setAdding(null)}
          />
        </Modal>
      )}
    </div>
  )
}


export default function TasksPage() {
  const { space } = useSpace()
  return <TasksContent key={space.id} />
}