import { useState, type ComponentProps, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { useSpaceMembers } from '../spaces/useSpaceMembers'
import { useWallets, type Wallet } from '../wallets/useWallets'
import { useCategories, type Category } from '../transactions/hooks'
import { useTaskLists, useTasks, type Task, type TaskList } from './hooks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import {
  btnGhost,
  btnPrimary,
  btnSmall,
  card,
  emptyBox,
  inputClass,
  rowClass,
} from '../../components/ui'
import Icon from '../../components/Icon'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { Field, Modal } from '../../components/Modal'


type IconName = ComponentProps<typeof Icon>['name']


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


// "2025-03-07" -> "Пятница, 7 марта"
function dayTitle(iso: string): string {
  const s = new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return s.charAt(0).toUpperCase() + s.slice(1)
}


// активная пилюля — цветная, остальные — мягкие
function pill(active: boolean): string {
  return active ? `${btnPrimary} sb-btn-sm` : btnSmall
}


/* ---------- Строка задачи ---------- */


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


  return (
    <li className={`${rowClass} space-y-2`}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={handleCheck}
          disabled={busy}
          aria-label={task.is_done ? 'Вернуть в список' : 'Отметить выполненной'}
          title={task.is_done ? 'Вернуть в список' : 'Готово'}
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 disabled:opacity-60"
          style={
            task.is_done
              ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' }
              : { borderColor: 'var(--accent)' }
          }
        >
          {task.is_done && <Icon name="check" className="h-4 w-4" />}
        </button>


        <div className="min-w-0 flex-1">
          {listName && <p className="sb-ink-accent text-xs font-semibold">{listName}</p>}
          <p
            className={`font-semibold leading-snug ${task.is_done ? 'sb-muted line-through' : ''}`}
          >
            {task.title}
          </p>
          <div className="sb-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {task.due_date && (
              <span
                className={`flex items-center gap-1 ${overdue ? 'font-semibold text-rose-600' : ''}`}
              >
                <Icon name={overdue ? 'alert' : 'calendar'} className="h-3.5 w-3.5" />
                {overdue ? 'Просрочено: ' : ''}
                {formatDate(task.due_date)}
                {task.due_time ? `, ${task.due_time.slice(0, 5)}` : ''}
              </span>
            )}
            {assigneeName && (
              <span className="flex items-center gap-1">
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold"
                  style={{ background: 'var(--soft-2)' }}
                  aria-hidden="true"
                >
                  {assigneeName.charAt(0).toUpperCase()}
                </span>
                {assigneeName}
              </span>
            )}
          </div>
        </div>


        <div className="flex shrink-0 flex-col items-end gap-1">
          {task.amount !== null && (
            <span
              className={`font-serif font-bold ${
                task.amount_type === 'income' ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {task.amount_type === 'income' ? '+' : '−'}
              {formatMoney(task.amount)}
            </span>
          )}
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy}
            aria-label="Удалить задачу"
            title="Удалить"
            className="sb-muted rounded-full p-1.5 disabled:opacity-60"
          >
            <Icon name="trash" className="h-4 w-4" />
          </button>
        </div>
      </div>


      {confirming && !task.is_done && (
        <form onSubmit={handleConfirm} className="sb-plate space-y-3 rounded-2xl p-3">
          {wallets.length === 0 ? (
            <p className="text-sm">
              Чтобы записать операцию, нужен кошелёк в этом пространстве (раздел «Мои деньги»).
              Можно просто отметить задачу выполненной.
            </p>
          ) : (
            <>
              <p className="text-sm">
                Записать {task.amount_type === 'income' ? 'доход' : 'расход'} по этой задаче? Сумму
                можно изменить, если по факту вышло иначе.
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


          {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}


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


  return (
    <form onSubmit={handleSubmit} className="space-y-3">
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


      <div className="sb-plate rounded-2xl p-3">
        <label className="flex items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5"
            style={{ accentColor: 'var(--accent)' }}
            checked={withAmount}
            onChange={(e) => setWithAmount(e.target.checked)}
          />
          Есть сумма (покупка или доход)
        </label>
        {withAmount && (
          <div className="mt-3 space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                className={`${pill(amountType === 'expense')} flex-1`}
                onClick={() => setAmountType('expense')}
              >
                − Расход
              </button>
              <button
                type="button"
                className={`${pill(amountType === 'income')} flex-1`}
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


      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}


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


  function section(title: string, icon: IconName, items: Task[]) {
    if (items.length === 0) return null
    return (
      <section key={title} data-section="tasks" className={`${card} space-y-3`}>
        <CardHead icon={icon} title={title} hint={`Задач: ${items.length}`} />
        <ul className="space-y-2">{items.map(row)}</ul>
      </section>
    )
  }


  // --- вкладка «Сегодня» ---
  const overdueTasks = open.filter((t) => t.due_date !== null && t.due_date < t0).sort(byDue)
  const todayTasks = open.filter((t) => t.due_date === t0).sort(byDue)
  const undatedTasks = open.filter((t) => t.due_date === null)
  const doneToday = done.filter((t) => t.due_date === t0)
  const nothingToday =
    overdueTasks.length === 0 && todayTasks.length === 0 && undatedTasks.length === 0
  const withAmountCount = open.filter((t) => t.amount !== null).length


  // --- вкладка «Неделя» ---
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const thisWeek = mondayOf(t0)


  // --- вкладка «Все» ---
  const laterTasks = open.filter((t) => t.due_date !== null && t.due_date > t0).sort(byDue)


  const tabs: { id: Tab; label: string }[] = [
    { id: 'today', label: 'Сегодня' },
    { id: 'week', label: 'Неделя' },
    { id: 'all', label: 'Все' },
  ]


  return (
    <div className="space-y-4">
      <PageTitle
        title="Задачи"
        hint={`${shared ? 'Общий бюджет' : 'Личное'}: ${space.name} · осталось: ${open.length}`}
      />


      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="calendar" value={String(todayTasks.length)} label="На сегодня" color="mint" />
        <Tile icon="alert" value={String(overdueTasks.length)} label="Просрочено" color="pink" />
        <Tile
          icon="check"
          value={String(doneToday.length)}
          label="Выполнено сегодня"
          color="cream"
        />
        <Tile icon="wallet" value={String(withAmountCount)} label="С суммой" color="lavender" />
      </div>


      <button
        type="button"
        onClick={() => setAdding({ date: tab === 'today' || tab === 'all' ? t0 : '' })}
        className={`${btnPrimary} w-full sm:w-auto`}
      >
        + Добавить задачу
      </button>


      <section data-section="tasks" className={`${card} space-y-3`}>
        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Вид задач">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={pill(tab === t.id)}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>


        <div className="flex flex-wrap items-center gap-2">
          <button className={pill(filter === 'all')} onClick={() => setFilter('all')}>
            Все списки
          </button>
          <button className={pill(filter === 'none')} onClick={() => setFilter('none')}>
            Без списка
          </button>
          {lists.map((l) => (
            <button key={l.id} className={pill(filter === l.id)} onClick={() => setFilter(l.id)}>
              {l.name}
            </button>
          ))}
          <button onClick={handleCreateList} className={btnGhost}>
            + Список
          </button>
        </div>


        {(shared || (filter !== 'all' && filter !== 'none')) && (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {shared && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  style={{ accentColor: 'var(--accent)' }}
                  checked={onlyMine}
                  onChange={(e) => setOnlyMine(e.target.checked)}
                />
                Только назначенные мне
              </label>
            )}
            {filter !== 'all' && filter !== 'none' && (
              <button onClick={handleDeleteList} className="text-rose-600 hover:underline">
                Удалить этот список
              </button>
            )}
          </div>
        )}
      </section>


      {isLoading && <p className="sb-muted text-sm">Загрузка…</p>}
      {error && (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">Ошибка: {error.message}</p>
      )}


      {/* ---------- Сегодня ---------- */}
      {tab === 'today' && !isLoading && (
        <div className="space-y-4">
          {nothingToday && (
            <button
              type="button"
              onClick={() => setAdding({ date: t0 })}
              className={`${emptyBox} flex w-full items-center justify-center gap-2 text-sm`}
            >
              <Icon name="plus" className="h-4 w-4" />
              На сегодня задач нет. Нажмите, чтобы добавить
            </button>
          )}
          {section('Просрочено', 'alert', overdueTasks)}
          {section('Сегодня', 'calendar', todayTasks)}
          {section('Без срока', 'tasks', undatedTasks)}
          {section('Выполнено сегодня', 'check', doneToday)}
        </div>
      )}


      {/* ---------- Неделя ---------- */}
      {tab === 'week' && !isLoading && (
        <div className="space-y-4">
          <section data-section="tasks" className={`${card} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <button
                className={btnSmall}
                onClick={() => setWeekStart(addDays(weekStart, -7))}
                aria-label="Предыдущая неделя"
              >
                <Icon name="chevronLeft" className="h-4 w-4" />
              </button>
              <p className="font-serif text-lg font-bold">
                {formatDate(weekStart)} – {formatDate(addDays(weekStart, 6))}
              </p>
              <button
                className={btnSmall}
                onClick={() => setWeekStart(addDays(weekStart, 7))}
                aria-label="Следующая неделя"
              >
                <Icon name="chevronRight" className="h-4 w-4" />
              </button>
            </div>
            {weekStart !== thisWeek && (
              <button className={btnSmall} onClick={() => setWeekStart(thisWeek)}>
                Вернуться к этой неделе
              </button>
            )}
          </section>


          <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
            {weekDays.map((d) => {
              const dayTasks = visible.filter((t) => t.due_date === d).sort(byDayOrder)
              const isToday = d === t0
              return (
                <section
                  key={d}
                  data-section="tasks"
                  className={`${card} space-y-3`}
                  style={isToday ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
                >
                  <CardHead
                    icon="calendar"
                    title={dayTitle(d)}
                    hint={isToday ? 'сегодня' : undefined}
                    action={
                      dayTasks.length > 0 ? (
                        <button
                          type="button"
                          className={btnSmall}
                          onClick={() => setAdding({ date: d })}
                          aria-label={`Добавить задачу на ${dayTitle(d)}`}
                        >
                          <Icon name="plus" className="h-4 w-4" />
                        </button>
                      ) : undefined
                    }
                  />
                  {dayTasks.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setAdding({ date: d })}
                      aria-label={`Добавить задачу на ${dayTitle(d)}`}
                      className={`${emptyBox} flex w-full items-center justify-center gap-1 text-sm`}
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Задач нет
                    </button>
                  ) : (
                    <ul className="space-y-2">{dayTasks.map(row)}</ul>
                  )}
                </section>
              )
            })}
          </div>
        </div>
      )}


      {/* ---------- Все ---------- */}
      {tab === 'all' && !isLoading && (
        <div className="space-y-4">
          {open.length === 0 && (
            <button
              type="button"
              onClick={() => setAdding({ date: t0 })}
              className={`${emptyBox} flex w-full items-center justify-center gap-2 text-sm`}
            >
              <Icon name="plus" className="h-4 w-4" />
              Невыполненных задач нет. Нажмите, чтобы добавить
            </button>
          )}
          {section('Просрочено', 'alert', overdueTasks)}
          {section('Сегодня', 'calendar', todayTasks)}
          {section('Позже', 'clock', laterTasks)}
          {section('Без срока', 'tasks', undatedTasks)}


          {done.length > 0 && (
            <section data-section="tasks" className={`${card} space-y-3`}>
              <button
                type="button"
                onClick={() => setShowDone(!showDone)}
                aria-expanded={showDone}
                className="flex w-full items-center gap-2 text-left font-serif text-lg font-bold"
              >
                <Icon
                  name="chevronRight"
                  className={`h-5 w-5 transition-transform ${showDone ? 'rotate-90' : ''}`}
                />
                Выполнено · {done.length}
              </button>
              {showDone && <ul className="space-y-2">{done.map(row)}</ul>}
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