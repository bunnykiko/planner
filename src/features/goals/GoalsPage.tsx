import { useState, type FormEvent } from 'react'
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
  // из: кошелёк, где лежат деньги цели (в общем: общий, в личном: любой свой)
  const takeFromOptions = toWallets
  const takeFrom =
    takeFromOptions.find((w) => w.id === takeFromId)?.id ?? takeFromOptions[0]?.id ?? ''
  // в: в общем это мой личный кошелёк, в личном другой свой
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
        `Убрать цель «${goal.name}» из списка? Внесённые деньги и операции останутся.`,
      )
    ) {
      archive.mutate()
    }
  }


  let formBody
  if (shared && fromWallets.length === 0) {
    formBody = (
      <p className="mt-3 text-sm text-slate-600">
        Сначала добавьте кошелёк в личном пространстве (переключитесь на
        «Личное» вверху, вкладка «Кошельки»).
      </p>
    )
  } else if (shared && toWallets.length === 0) {
    formBody = (
      <p className="mt-3 text-sm text-slate-600">
        В этом общем пространстве нет кошелька.{' '}
        <Link to="/wallets" className="text-indigo-600 hover:underline">
          Добавьте общий кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    formBody = (
      <p className="mt-3 text-sm text-slate-600">
        Чтобы откладывать на цель, нужно минимум два кошелька: откуда и куда
        (например, карта и накопительный счёт).{' '}
        <Link to="/wallets" className="text-indigo-600 hover:underline">
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else {
    formBody = (
      <form
        onSubmit={handleSubmit}
        className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3"
      >
        <div className="grid grid-cols-2 gap-3">
          <select
            className={inputClass}
            value={from}
            onChange={(e) => setFromId(e.target.value)}
          >
            {fromWallets.map((w) => (
              <option key={w.id} value={w.id}>
                Из: {w.name} ({formatMoney(w.balance)})
              </option>
            ))}
          </select>
          <select
            className={inputClass}
            value={to}
            onChange={(e) => setToId(e.target.value)}
          >
            {toOptions.map((w) => (
              <option key={w.id} value={w.id}>
                В: {w.name}
              </option>
            ))}
          </select>
        </div>
        <input
          className={inputClass}
          inputMode="decimal"
          placeholder="Сумма, ₽"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={contribute.isPending} className={btnPrimary}>
          {contribute.isPending ? 'Вносим…' : 'Внести'}
        </button>
      </form>
    )
  }


  let takeBody
  if (canTake <= 0) {
    takeBody = (
      <p className="mt-3 text-sm text-slate-600">
        {shared
          ? 'Вы пока ничего не вносили в эту цель, поэтому забирать нечего.'
          : 'В этой цели пока ничего нет.'}
      </p>
    )
  } else if (takeFromOptions.length === 0 || fromWallets.length === 0) {
    takeBody = (
      <p className="mt-3 text-sm text-slate-600">
        Не хватает кошельков.{' '}
        <Link to="/wallets" className="text-indigo-600 hover:underline">
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    takeBody = (
      <p className="mt-3 text-sm text-slate-600">
        Нужно минимум два кошелька: откуда забрать и куда положить.
      </p>
    )
  } else {
    takeBody = (
      <form
        onSubmit={handleTakeSubmit}
        className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3"
      >
        <p className="text-sm text-slate-600">
          Можно забрать до <b>{formatMoney(canTake)}</b>
          {shared ? ' (столько вы вложили в эту цель).' : '.'}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <select
            className={inputClass}
            value={takeFrom}
            onChange={(e) => setTakeFromId(e.target.value)}
          >
            {takeFromOptions.map((w) => (
              <option key={w.id} value={w.id}>
                Из: {w.name} ({formatMoney(w.balance)})
              </option>
            ))}
          </select>
          <select
            className={inputClass}
            value={takeTo}
            onChange={(e) => setTakeToId(e.target.value)}
          >
            {takeToOptions.map((w) => (
              <option key={w.id} value={w.id}>
                В: {w.name}
              </option>
            ))}
          </select>
        </div>
        <input
          className={inputClass}
          inputMode="decimal"
          placeholder="Сумма, ₽"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={withdraw.isPending} className={btnPrimary}>
          {withdraw.isPending ? 'Забираем…' : 'Забрать'}
        </button>
      </form>
    )
  }


  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-800">{goal.name}</h3>
          <p className="text-sm text-slate-500">
            Накоплено {formatMoney(saved)} из {formatMoney(goal.target_amount)}
          </p>
        </div>
        <p className="text-2xl font-bold text-indigo-600">{pct}%</p>
      </div>


      <div className="my-3 flex h-3 overflow-hidden rounded-full bg-slate-100">
        {people.map((p) => (
          <div
            key={p.id}
            className={p.color}
            style={{ width: `${(Math.max(p.amount, 0) / base) * 100}%` }}
          />
        ))}
      </div>


      {shared && (
        <ul className="space-y-1 text-sm">
          {people.map((p) => (
            <li key={p.id} className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-slate-700">
                <span className={`inline-block h-3 w-3 rounded-full ${p.color}`} />
                {p.name}
                {p.id === user?.id && (
                  <span className="text-xs text-slate-400">(вы)</span>
                )}
              </span>
              <span className="font-medium text-slate-800">
                {formatMoney(p.amount)}
                {saved > 0 && (
                  <span className="ml-1 text-xs text-slate-400">
                    ({Math.round((p.amount / saved) * 100)}%)
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}


      <p className="mt-3 text-sm text-slate-600">
        {left > 0 ? `Осталось накопить: ${formatMoney(left)}` : '🎉 Цель достигнута!'}
      </p>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}


      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={() => toggle('add')} className={btnPrimary}>
          {mode === 'add' ? 'Закрыть' : 'Внести в цель'}
        </button>
        <button onClick={() => toggle('take')} className={btnGhost}>
          {mode === 'take' ? 'Закрыть' : 'Забрать из цели'}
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


function AddGoalForm() {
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
    <form onSubmit={handleSubmit} className={`${card} space-y-3`}>
      <h2 className="font-semibold text-slate-700">Новая цель</h2>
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
      <div className="grid grid-cols-2 gap-3">
        <input
          className={inputClass}
          inputMode="decimal"
          placeholder="Сколько накопить, ₽"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <input
          type="date"
          className={inputClass}
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
          title="Срок (необязательно)"
        />
      </div>
      <p className="text-xs text-slate-400">Срок необязателен.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={add.isPending} className={btnPrimary}>
        {add.isPending ? 'Создаём…' : 'Создать цель'}
      </button>
    </form>
  )
}


/* ---------- Страница ---------- */


function GoalsContent() {
  const { space, spaces } = useSpace()
  const shared = space.type === 'shared'
  const personal = spaces.find((s) => s.type === 'personal')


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


  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-xl font-bold text-slate-800">
          {shared ? '👥' : '👤'} Цели накоплений: {space.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {shared
            ? 'Общие цели видны всем участникам, видно и кто сколько внёс.'
            : 'Личные цели видите только вы.'}
        </p>
      </div>


      {isLoading && <p className="text-slate-500">Загрузка…</p>}
      {error && <p className="text-red-600">Ошибка: {error.message}</p>}
      {!isLoading && goals.length === 0 && (
        <div className={card}>
          <p className="text-slate-600">Целей пока нет. Создайте первую ниже.</p>
        </div>
      )}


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


      <AddGoalForm />
    </div>
  )
}


export default function GoalsPage() {
  const { space } = useSpace()
  return <GoalsContent key={space.id} />
}