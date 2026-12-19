import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { useSpaceMembers, type SpaceMember } from '../spaces/useSpaceMembers'
import { useWallets, type Wallet } from '../wallets/useWallets'
import { useGoalContributions, useGoals, type Goal, type GoalContribution } from './hooks'
import { Field } from '../../components/Modal'
import Icon from '../../components/Icon'
import { PageTitle, CardHead, Tile } from '../../components/blocks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, btnSmall, card, emptyBox, inputClass } from '../../components/ui'

const COLORS = ['bg-pink-500', 'bg-blue-500', 'bg-amber-500', 'bg-emerald-500', 'bg-violet-500']

function friendlyError(message: string): string {
  if (message.includes('not enough in goal')) {
    return 'Нельзя забрать больше, чем вы вложили в эту цель'
  }
  if (message.includes('wallets must differ')) {
    return 'Выберите два разных кошелька'
  }
  return message
}

function ErrorBox({ text }: { text: string }) {
  return <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{text}</p>
}

const panelStyle = { background: 'var(--soft)' }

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
    amount: contribs.filter((c) => c.user_id === m.user_id).reduce((s, c) => s + c.amount, 0),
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

  const panel = 'space-y-3 rounded-2xl p-3'
  const note = 'rounded-2xl p-3 text-sm'

  let formBody: ReactNode
  if (shared && fromWallets.length === 0) {
    formBody = (
      <p className={note} style={panelStyle}>
        Сначала добавьте кошелёк в личном пространстве: переключитесь на «Личное» вверху и
        откройте раздел «Мои деньги».
      </p>
    )
  } else if (shared && toWallets.length === 0) {
    formBody = (
      <p className={note} style={panelStyle}>
        В этом общем бюджете нет кошелька.{' '}
        <Link to="/wallets" className="sb-link font-bold">
          Добавьте общий кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    formBody = (
      <p className={note} style={panelStyle}>
        Чтобы откладывать на цель, нужно минимум два кошелька: откуда и куда (например, карта и
        накопительный счёт).{' '}
        <Link to="/wallets" className="sb-link font-bold">
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else {
    formBody = (
      <form onSubmit={handleSubmit} className={panel} style={panelStyle}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Откуда взять деньги">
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
          </Field>
          <Field label="Куда положить">
            <select className={inputClass} value={to} onChange={(e) => setToId(e.target.value)}>
              {toOptions.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Сумма, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 5000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {error && <ErrorBox text={error} />}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={contribute.isPending} className={btnPrimary}>
            {contribute.isPending ? 'Вносим…' : 'Внести в цель'}
          </button>
          <button type="button" onClick={() => toggle('add')} className={btnGhost}>
            Отмена
          </button>
        </div>
      </form>
    )
  }

  let takeBody: ReactNode
  if (canTake <= 0) {
    takeBody = (
      <p className={note} style={panelStyle}>
        {shared
          ? 'Вы пока ничего не вносили в эту цель, поэтому забирать нечего.'
          : 'В этой цели пока ничего нет.'}
      </p>
    )
  } else if (takeFromOptions.length === 0 || fromWallets.length === 0) {
    takeBody = (
      <p className={note} style={panelStyle}>
        Не хватает кошельков.{' '}
        <Link to="/wallets" className="sb-link font-bold">
          Добавить кошелёк
        </Link>
        .
      </p>
    )
  } else if (!shared && fromWallets.length < 2) {
    takeBody = (
      <p className={note} style={panelStyle}>
        Нужно минимум два кошелька: откуда забрать и куда положить.
      </p>
    )
  } else {
    takeBody = (
      <form onSubmit={handleTakeSubmit} className={panel} style={panelStyle}>
        <p className="text-sm">
          Можно забрать до <b>{formatMoney(canTake)}</b>
          {shared ? ' (столько вы вложили в эту цель).' : '.'}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Откуда забрать">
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
          </Field>
          <Field label="Куда положить">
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
          </Field>
        </div>
        <Field label="Сумма, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 1000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {error && <ErrorBox text={error} />}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={withdraw.isPending} className={btnPrimary}>
            {withdraw.isPending ? 'Забираем…' : 'Забрать из цели'}
          </button>
          <button type="button" onClick={() => toggle('take')} className={btnGhost}>
            Отмена
          </button>
        </div>
      </form>
    )
  }

  return (
    <section data-section="goals" className={`${card} space-y-3`}>
      <CardHead
        icon="target"
        title={goal.name}
        hint={`Накоплено ${formatMoney(saved)} из ${formatMoney(goal.target_amount)}`}
        action={<span className="sb-ink-accent font-serif text-2xl font-bold">{pct}%</span>}
      />

      <div
        className="flex h-3 overflow-hidden rounded-full"
        style={{ background: 'var(--soft-2)' }}
      >
        {people.map((p) => (
          <div
            key={p.id}
            className={p.color}
            style={{ width: `${(Math.max(p.amount, 0) / base) * 100}%` }}
          />
        ))}
      </div>

      {shared && (
        <ul className="space-y-2">
          {people.map((p) => (
            <li key={p.id} className="sb-row flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className={`inline-block h-3 w-3 shrink-0 rounded-full ${p.color}`} />
                <span className="truncate font-semibold">
                  {p.name}
                  {p.id === user?.id && <span className="sb-muted font-normal"> (вы)</span>}
                </span>
              </span>
              <span className="whitespace-nowrap font-bold">
                {formatMoney(p.amount)}
                {saved > 0 && (
                  <span className="sb-muted ml-1 text-xs font-normal">
                    ({Math.round((p.amount / saved) * 100)}%)
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {left > 0 ? (
        <p className="font-semibold">Осталось накопить: {formatMoney(left)}</p>
      ) : (
        <p className="sb-ink-accent inline-flex items-center gap-1.5 font-bold">
          <Icon name="check" className="h-4 w-4" strokeWidth={3} />
          Цель достигнута!
        </p>
      )}
      {hint && <p className="text-sm sb-muted">{hint}</p>}

      <div className="flex flex-wrap gap-2">
        <button onClick={() => toggle('add')} className={`${btnPrimary} sb-btn-sm`}>
          <Icon name="plus" className="h-4 w-4" />
          {mode === 'add' ? 'Закрыть' : 'Внести'}
        </button>
        <button onClick={() => toggle('take')} className={btnSmall}>
          {mode === 'take' ? 'Закрыть' : '− Забрать'}
        </button>
        <button onClick={handleArchive} className={btnSmall} style={{ color: '#e11d48' }}>
          <Icon name="trash" className="h-4 w-4" />
          Убрать цель
        </button>
      </div>

      {mode === 'add' && formBody}
      {mode === 'take' && takeBody}
    </section>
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
    <form onSubmit={handleSubmit} data-section="goals" className={`${card} space-y-4`}>
      <CardHead icon="target" title="Новая цель" />

      <Field label="На что копим">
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
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Сколько нужно накопить, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 100000"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </Field>
        <Field label="К какому сроку (необязательно)">
          <input
            type="date"
            className={inputClass}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </Field>
      </div>

      {error && <ErrorBox text={error} />}

      <div className="flex flex-wrap gap-2">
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

  // сводка по всем целям
  const savedOf = (g: Goal) =>
    contribs.filter((c) => c.goal_id === g.id).reduce((s, c) => s + c.amount, 0)
  const totalSaved = goals.reduce((s, g) => s + savedOf(g), 0)
  const totalLeft = goals.reduce((s, g) => s + Math.max(g.target_amount - savedOf(g), 0), 0)
  const reached = goals.filter((g) => savedOf(g) >= g.target_amount).length

  return (
    <div className="space-y-4" data-section="goals">
      <PageTitle
        title="Цели"
        hint={`${shared ? 'Общий бюджет' : 'Личные'} · ${space.name}. ${
          shared
            ? 'Общие цели видны всем, видно и кто сколько внёс.'
            : 'Личные цели видите только вы.'
        }`}
      />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="target" value={goals.length} label="Целей" color="pink" />
        <Tile icon="wallet" value={formatMoney(totalSaved)} label="Накоплено" color="mint" />
        <Tile icon="clock" value={formatMoney(totalLeft)} label="Осталось накопить" color="cream" />
        <Tile icon="check" value={reached} label="Достигнуто" color="lavender" />
      </div>

      {formOpen && <AddGoalForm onDone={() => setShowForm(false)} />}

      {isLoading && <p className="text-sm sb-muted">Загрузка…</p>}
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

      {!formOpen && (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className={`${emptyBox} flex w-full items-center justify-center gap-1.5`}
        >
          <Icon name="plus" className="h-4 w-4" />
          Новая цель
        </button>
      )}
    </div>
  )
}

export default function GoalsPage() {
  const { space } = useSpace()
  return <GoalsContent key={space.id} />
}