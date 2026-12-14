import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { useSpaceMembers, type SpaceMember } from '../spaces/useSpaceMembers'
import { useWallets, type Wallet } from '../wallets/useWallets'
import { useGoalContributions, useGoals, type Goal, type GoalContribution } from './hooks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'

const COLORS = [
  'bg-indigo-500',
  'bg-pink-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-sky-500',
]

function friendlyError(message: string): string {
  if (message.includes('not enough in goal')) {
    return 'Нельзя забрать больше, чем вы вложили в эту цель'
  }
  if (message.includes('wallets must differ')) {
    return 'Выберите два разных кошелька'
  }
  return message
}

/* ---------- Подпись над полем ---------- */

function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-base font-medium text-slate-800">{text}</span>
      {children}
    </label>
  )
}

function ErrorBox({ text }: { text: string }) {
  return <p className="rounded-xl bg-rose-50 p-3 text-base text-rose-700">{text}</p>
}

const hintLink = 'font-medium text-indigo-700 underline underline-offset-2'

/* ---------- Карточка цели ---------- */

function GoalCard({
  goal,
  contribs,
  members,
  fromWallets,
  toWallets,
}: {
  goal: Goal
  contribs: GoalContribution[]
  members: SpaceMember[]
  fromWallets: Wallet[] // откуда вносим (в общем: мои личные)
  toWallets: Wallet[] // куда вносим (кошельки текущего пространства)
}) {
  const { space } = useSpace()
  const { user } = useAuth()
  const qc = useQueryClient()
  const shared = space.type === 'shared'

  const [mode, setMode] = useState<null | 'add' | 'take'>(null)
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [takeFromId, setTakeFromId] = useState('')
  const [takeToId, setTakeToId] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')

  // --- внести ---
  const from = fromId || fromWallets[0]?.id || ''
  // в личном пространстве перевод «в тот же кошелёк» не имеет смысла
  const toOptions = shared ? toWallets : toWallets.filter((w) => w.id !== from)
  const to = toOptions.find((w) => w.id === toId)?.id ?? toOptions[0]?.id ?? ''

  // --- забрать ---
  const takeFromOptions = toWallets
  const takeFrom =
    takeFromOptions.find((w) => w.id === takeFromId)?.id ?? takeFromOptions[0]?.id ?? ''
  const takeToOptions = shared ? fromWallets : fromWallets.filter((w) => w.id !== takeFrom)
  const takeTo =
    takeToOptions.find((w) => w.id === takeToId)?.id ?? takeToOptions[0]?.id ?? ''

  const saved = contribs.reduce((s, c) => s + c.amount, 0)
  const left = Math.max(goal.target_amount - saved, 0)
  const pct = Math.max(Math.min(Math.round((saved / goal.target_amount) * 100), 100), 0)
  const base = Math.max(goal.target_amount, saved)

  const people = members.map((m, i) => ({
    id: m.user_id,
    name: m.name,
    color: COLORS[i % COLORS.length],
    amount: contribs
      .filter((c) => c.user_id === m.user_id)
      .reduce((s, c) => s + c.amount, 0),
  }))

  // сколько можно забрать: в общей цели только своё, в личной всё накопленное
  const myAmount = people.find((p) => p.id === user?.id)?.amount ?? 0
  const canTake = Math.max(shared ? myAmount : saved, 0)

  let hint = ''
  if (goal.deadline && left > 0) {
    const days = Math.ceil(
      (new Date(goal.deadline + 'T00:00:00').getTime() -
        new Date(today() + 'T00:00:00').getTime()) /
        86400000,
    )
    if (days < 0) {
      hint = 'Срок прошёл'
    } else {
      const months = Math.max(1, Math.ceil(days / 30))
      hint = `До ${formatDate(goal.deadline)} осталось дней: ${days}. Нужно откладывать примерно ${formatMoney(Math.ceil(left / months))} в месяц${shared ? ' вместе' : ''}.`
    }
  }

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['wallets'] }),
      qc.invalidateQueries({ queryKey: ['transactions'] }),
      qc.invalidateQueries({ queryKey: ['contributions', space.id] }),
      qc.invalidateQueries({ queryKey: ['goal-contribs', space.id] }),
      qc.invalidateQueries({ queryKey: ['calendar'] }),
    ])
  }

  const contribute = useMutation({
    mutationFn: async (value: number) => {
      if (shared) {
        const { error } = await supabase.rpc('contribute_to_shared', {
          p_from_wallet: from,
          p_to_wallet: to,
          p_amount: value,
          p_date: today(),
          p_note: `Цель: ${goal.name}`,
          p_goal_id: goal.id,
        })
        if (error) throw error
      } else {
        // личная цель: перевод между своими кошельками с привязкой к цели
        const { error } = await supabase.from('transactions').insert({
          space_id: space.id,
          type: 'transfer',
          wallet_id: from,
          to_wallet_id: to,
          amount: value,
          date: today(),
          note: `Цель: ${goal.name}`,
          goal_id: goal.id,
        })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await refresh()
      setAmount('')
      setMode(null)
    },
    onError: (e) => setError(friendlyError(e.message)),
  })

  const withdraw = useMutation({
    mutationFn: async (value: number) => {
      const { error } = await supabase.rpc('withdraw_from_goal', {
        p_goal_id: goal.id,
        p_from_wallet: takeFrom,
        p_to_wallet: takeTo,
        p_amount: value,
        p_date: today(),
        p_note: `Из цели: ${goal.name}`,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await refresh()
      setAmount('')
      setMode(null)
    },
    onError: (e) => setError(friendlyError(e.message)),
  })

  const archive = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('savings_goals')
        .update({ is_archived: true })
        .eq('id', goal.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['goals', space.id] }),
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function toggle(next: 'add' | 'take') {
    setError('')
    setAmount('')
    setMode(mode === next ? null : next)
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!from || !to) {
      setError('Выберите оба кошелька')
      return
    }
    contribute.mutate(value)
  }

  function handleTakeSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (value > canTake) {
      setError(`Можно забрать не больше ${formatMoney(canTake)}`)
      return
    }
    if (!takeFrom || !takeTo) {
      setError('Выберите оба кошелька')
      return
    }
    withdraw.mutate(value)
  }

  function handleArchive() {
    if (
      confirm(
        `Убрать цель «${goal.name}» из списка?\n\nВнесённые деньги и операции останутся на месте, пропадёт только сама цель.`,
      )
    ) {
      archive.mutate()
    }
  }

  const panel = 'mt-4 space-y-4 rounded-2xl bg-slate-50 p-4'
  const note = 'mt-4 rounded-2xl bg-slate-50 p-4 text-base text-slate-700'

  let formBody
  if (shared && fromWallets.length === 0) {
    formBody = (
      <p className={note}>
        Сначала добавьте кошелёк в личном пространстве: переключитесь на «Личное» вверху и
        откройте раздел «Деньги».
      </p>
    )
  } else if (shared && toWallets.length === 0) {
    formBody = (
      <p className={note}>
        В этом общем бюджете нет кошелька.{' '}
        <Link to="/wallets" className={hintLink}>
          Добавьте общий кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    formBody = (
      <p className={note}>
        Чтобы откладывать на цель, нужно минимум два кошелька: откуда и куда (например, карта и
        накопительный счёт).{' '}
        <Link to="/wallets" className={hintLink}>
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else {
    formBody = (
      <form onSubmit={handleSubmit} className={panel}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Label text="Откуда взять деньги">
            <select
              className={inputClass}
              value={from}
              onChange={(e) => setFromId(e.target.value)}
            >
              {fromWallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.balance)})
                </option>
              ))}
            </select>
          </Label>
          <Label text="Куда положить">
            <select className={inputClass} value={to} onChange={(e) => setToId(e.target.value)}>
              {toOptions.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Label>
        </div>
        <Label text="Сумма, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 5000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Label>
        {error && <ErrorBox text={error} />}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="submit" disabled={contribute.isPending} className={btnPrimary}>
            {contribute.isPending ? 'Вносим…' : '+ Внести в цель'}
          </button>
          <button type="button" onClick={() => toggle('add')} className={btnGhost}>
            Отмена
          </button>
        </div>
      </form>
    )
  }

  let takeBody
  if (canTake <= 0) {
    takeBody = (
      <p className={note}>
        {shared
          ? 'Вы пока ничего не вносили в эту цель, поэтому забирать нечего.'
          : 'В этой цели пока ничего нет.'}
      </p>
    )
  } else if (takeFromOptions.length === 0 || fromWallets.length === 0) {
    takeBody = (
      <p className={note}>
        Не хватает кошельков.{' '}
        <Link to="/wallets" className={hintLink}>
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    takeBody = (
      <p className={note}>Нужно минимум два кошелька: откуда забрать и куда положить.</p>
    )
  } else {
    takeBody = (
      <form onSubmit={handleTakeSubmit} className={panel}>
        <p className="text-base text-slate-700">
          Можно забрать до <b>{formatMoney(canTake)}</b>
          {shared ? ' (столько вы вложили в эту цель).' : '.'}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Label text="Откуда забрать">
            <select
              className={inputClass}
              value={takeFrom}
              onChange={(e) => setTakeFromId(e.target.value)}
            >
              {takeFromOptions.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.balance)})
                </option>
              ))}
            </select>
          </Label>
          <Label text="Куда положить">
            <select
              className={inputClass}
              value={takeTo}
              onChange={(e) => setTakeToId(e.target.value)}
            >
              {takeToOptions.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Label>
        </div>
        <Label text="Сумма, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 1000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Label>
        {error && <ErrorBox text={error} />}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="submit" disabled={withdraw.isPending} className={btnPrimary}>
            {withdraw.isPending ? 'Забираем…' : '− Забрать из цели'}
          </button>
          <button type="button" onClick={() => toggle('take')} className={btnGhost}>
            Отмена
          </button>
        </div>
      </form>
    )
  }

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xl font-bold text-slate-900">{goal.name}</h3>
          <p className="mt-1 text-base text-slate-600">
            Накоплено {formatMoney(saved)} из {formatMoney(goal.target_amount)}
          </p>
        </div>
        <p className="text-3xl font-bold text-indigo-600">{pct}%</p>
      </div>

      <div className="my-4 flex h-4 overflow-hidden rounded-full bg-slate-200">
        {people.map((p) => (
          <div
            key={p.id}
            className={p.color}
            style={{ width: `${(Math.max(p.amount, 0) / base) * 100}%` }}
          />
        ))}
      </div>

      {shared && (
        <ul className="space-y-2 text-base">
          {people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-slate-800">
                <span className={`inline-block h-4 w-4 shrink-0 rounded-full ${p.color}`} />
                <span>
                  {p.name}
                  {p.id === user?.id && <span className="text-slate-500"> (вы)</span>}
                </span>
              </span>
              <span className="whitespace-nowrap font-semibold text-slate-900">
                {formatMoney(p.amount)}
                {saved > 0 && (
                  <span className="ml-1 text-sm font-normal text-slate-500">
                    ({Math.round((p.amount / saved) * 100)}%)
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-lg font-semibold text-slate-800">
        {left > 0 ? `Осталось накопить: ${formatMoney(left)}` : '🎉 Цель достигнута!'}
      </p>
      {hint && <p className="mt-1 text-base text-slate-600">{hint}</p>}

      <div className="mt-5 grid gap-2 sm:flex sm:flex-wrap">
        <button onClick={() => toggle('add')} className={btnPrimary}>
          {mode === 'add' ? 'Закрыть' : '+ Внести'}
        </button>
        <button onClick={() => toggle('take')} className={btnGhost}>
          {mode === 'take' ? 'Закрыть' : '− Забрать'}
        </button>
        <button onClick={handleArchive} className={btnGhost}>
          Убрать цель
        </button>
      </div>

      {mode === 'add' && formBody}
      {mode === 'take' && takeBody}
    </div>
  )
}

/* ---------- Форма новой цели ---------- */

function AddGoalForm({ onDone }: { onDone: () => void }) {
  const { space } = useSpace()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [deadline, setDeadline] = useState('')
  const [error, setError] = useState('')

  const add = useMutation({
    mutationFn: async (v: { name: string; target_amount: number }) => {
      const { error } = await supabase.from('savings_goals').insert({
        space_id: space.id,
        name: v.name,
        target_amount: v.target_amount,
        deadline: deadline || null,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['goals', space.id] })
      setName('')
      setTarget('')
      setDeadline('')
      onDone()
    },
    onError: (e) => setError(e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('Введите название цели')
      return
    }
    const value = parseAmount(target)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму цели больше нуля')
      return
    }
    add.mutate({ name: name.trim(), target_amount: value })
  }

  return (
    <form onSubmit={handleSubmit} className={`${card} space-y-4`}>
      <h2 className="text-xl font-bold text-slate-900">Новая цель</h2>

      <Label text="На что копим">
        <input
          className={inputClass}
          placeholder={
            space.type === 'shared'
              ? 'Например: Первый взнос на квартиру'
              : 'Например: Новый ноутбук'
          }
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Label text="Сколько нужно накопить, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 100000"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </Label>
        <Label text="К какому сроку (необязательно)">
          <input
            type="date"
            className={inputClass}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </Label>
      </div>

      {error && <ErrorBox text={error} />}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={add.isPending} className={btnPrimary}>
          {add.isPending ? 'Создаём…' : 'Создать цель'}
        </button>
        <button type="button" onClick={onDone} className={btnGhost}>
          Отмена
        </button>
      </div>
    </form>
  )
}

/* ---------- Страница ---------- */

function GoalsContent() {
  const { space, spaces } = useSpace()
  const shared = space.type === 'shared'
  const personal = spaces.find((s) => s.type === 'personal')

  const [showForm, setShowForm] = useState(false)

  const { data: goals = [], isLoading, error } = useGoals(space.id)
  const { data: contribs = [] } = useGoalContributions(space.id)
  const { data: members = [] } = useSpaceMembers(space.id)
  const { data: currentAll = [] } = useWallets(space.id)
  const { data: myAll = [] } = useWallets(personal?.id ?? space.id)

  const currentWallets = currentAll.filter((w) => !w.archived)
  const myWallets = myAll.filter((w) => !w.archived)

  // общее: из моих личных в общие; личное: между кошельками текущего пространства
  const fromWallets = shared ? myWallets : currentWallets
  const toWallets = currentWallets

  const formOpen = showForm || (!isLoading && !error && goals.length === 0)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Цели</h1>
        <p className="mt-1 text-base text-slate-600">
          {shared ? '👥 Общий бюджет' : '👤 Личное'}: {space.name}.{' '}
          {shared
            ? 'Общие цели видны всем, видно и кто сколько внёс.'
            : 'Личные цели видите только вы.'}
        </p>
      </div>

      {!formOpen && (
        <button onClick={() => setShowForm(true)} className={`${btnPrimary} w-full sm:w-auto`}>
          + Новая цель
        </button>
      )}

      {formOpen && <AddGoalForm onDone={() => setShowForm(false)} />}

      {isLoading && <p className="text-base text-slate-600">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${error.message}`} />}

      {goals.map((g) => (
        <GoalCard
          key={g.id}
          goal={g}
          contribs={contribs.filter((c) => c.goal_id === g.id)}
          members={members}
          fromWallets={fromWallets}
          toWallets={toWallets}
        />
      ))}
    </div>
  )
}

export default function GoalsPage() {
  const { space } = useSpace()
  return <GoalsContent key={space.id} />
}