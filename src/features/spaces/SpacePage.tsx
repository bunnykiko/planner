import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from './useSpace'
import { useSpaceMembers, type SpaceMember } from './useSpaceMembers'
import { useContributions } from './useContributions'
import { useWallets } from '../wallets/useWallets'
import { formatMoney, parseAmount, today } from '../../lib/format'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'

function translateInviteError(message: string): string {
  if (message.includes('invite not found')) {
    return 'Код не найден, уже использован или просрочен'
  }
  return message
}

function translateLeaveError(message: string): string {
  if (message.includes('last member')) {
    return 'Вы последний участник, поэтому выйти нельзя: общий бюджет и его данные пропали бы. Сначала пригласите другого человека.'
  }
  return message
}

/* ---------- Мелкие помощники ---------- */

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

/* ---------- Кто сколько вложил ---------- */

function Contributions({
  spaceId,
  members,
}: {
  spaceId: string
  members: SpaceMember[]
}) {
  const { user } = useAuth()
  const [period, setPeriod] = useState<'all' | 'month'>('all')
  const [month, setMonth] = useState(today().slice(0, 7))

  const { data = [], isLoading, error } = useContributions(
    spaceId,
    period === 'month' ? month : null,
  )

  const byUser = new Map(data.map((c) => [c.user_id, c]))
  const nameOf = new Map(members.map((m) => [m.user_id, m.name]))
  const ids = Array.from(
    new Set([...members.map((m) => m.user_id), ...data.map((c) => c.user_id)]),
  )
  const totalIncome = data.reduce((s, c) => s + c.income, 0)
  const totalExpense = data.reduce((s, c) => s + c.expense, 0)

  return (
    <div className={`${card} space-y-4`}>
      <h2 className="text-xl font-bold text-slate-900">Кто сколько вложил</h2>

      <div className="grid gap-3 sm:grid-cols-2">
        <Label text="За какой период">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as 'all' | 'month')}
            className={inputClass}
          >
            <option value="all">За всё время</option>
            <option value="month">За месяц</option>
          </select>
        </Label>
        {period === 'month' && (
          <Label text="Какой месяц">
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className={inputClass}
            />
          </Label>
        )}
      </div>

      {isLoading && <p className="text-base text-slate-600">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${error.message}`} />}

      <ul className="space-y-5">
        {ids.map((id) => {
          const c = byUser.get(id)
          const income = c?.income ?? 0
          const expense = c?.expense ?? 0
          const pct =
            totalIncome > 0
              ? Math.max(0, Math.min(100, Math.round((income / totalIncome) * 100)))
              : 0
          const name = nameOf.get(id) ?? 'Бывший участник'

          return (
            <li key={id}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-lg font-semibold text-slate-900">
                  {name}
                  {id === user?.id && (
                    <span className="font-normal text-slate-500"> (вы)</span>
                  )}
                </p>
                <p className="whitespace-nowrap text-base font-semibold text-indigo-700">
                  {pct}%
                </p>
              </div>
              <div className="my-2 h-3 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="space-y-0.5 text-base">
                <p className="text-emerald-700">
                  Внёс: <span className="font-semibold">{formatMoney(income)}</span>
                </p>
                <p className="text-rose-700">
                  Потратил: <span className="font-semibold">{formatMoney(expense)}</span>
                </p>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="space-y-1 border-t border-slate-200 pt-3 text-base text-slate-800">
        <p>
          Всего внесено: <span className="font-semibold">{formatMoney(totalIncome)}</span>
        </p>
        <p>
          Всего потрачено: <span className="font-semibold">{formatMoney(totalExpense)}</span>
        </p>
      </div>

      <p className="text-sm text-slate-600">
        «Внёс» считается по взносам через кнопки «Внести в общий бюджет» и «Внести в цель», за
        вычетом денег, которые человек забрал из целей. Процент показывает долю каждого во всех
        взносах, а не прогресс к цели.
      </p>
    </div>
  )
}

/* ---------- Внести в общий бюджет ---------- */

function ContributeBlock({ personalId }: { personalId: string }) {
  const { space } = useSpace()
  const qc = useQueryClient()

  const { data: myWallets = [] } = useWallets(personalId)
  const { data: sharedWallets = [] } = useWallets(space.id)

  const mine = myWallets.filter((w) => !w.archived)
  const shared = sharedWallets.filter((w) => !w.archived)

  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const from = fromId || mine[0]?.id || ''
  const to = toId || shared[0]?.id || ''

  const contribute = useMutation({
    mutationFn: async (v: { amount: number }) => {
      const { error } = await supabase.rpc('contribute_to_shared', {
        p_from_wallet: from,
        p_to_wallet: to,
        p_amount: v.amount,
        p_date: date,
        p_note: note.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: async (_d, v) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['wallets'] }),
        qc.invalidateQueries({ queryKey: ['transactions'] }),
        qc.invalidateQueries({ queryKey: ['contributions', space.id] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
      ])
      setDone(`Внесено ${formatMoney(v.amount)}`)
      setAmount('')
      setNote('')
    },
    onError: (e) => setError(e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setDone('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!from || !to) {
      setError('Выберите оба кошелька')
      return
    }
    contribute.mutate({ amount: value })
  }

  return (
    <div className={`${card} space-y-4`}>
      <div>
        <h2 className="text-xl font-bold text-slate-900">Внести в общий бюджет</h2>
        <p className="mt-1 text-base text-slate-600">
          Деньги спишутся с вашего личного кошелька и появятся на общем. Эта сумма попадёт в
          «Кто сколько вложил».
        </p>
      </div>

      {mine.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 p-4 text-base text-slate-700">
          Сначала добавьте кошелёк в личном бюджете: переключитесь на «Личное» вверху и откройте
          раздел «Деньги».
        </p>
      ) : shared.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 p-4 text-base text-slate-700">
          В этом общем бюджете ещё нет кошелька.{' '}
          <Link to="/wallets" className={hintLink}>
            Добавьте общий кошелёк
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Label text="С моего кошелька">
              <select
                className={inputClass}
                value={from}
                onChange={(e) => setFromId(e.target.value)}
              >
                {mine.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({formatMoney(w.balance)})
                  </option>
                ))}
              </select>
            </Label>
            <Label text="На общий кошелёк">
              <select
                className={inputClass}
                value={to}
                onChange={(e) => setToId(e.target.value)}
              >
                {shared.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Label text="Сумма, ₽">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Например: 5000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Label>
            <Label text="Дата">
              <input
                type="date"
                className={inputClass}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Label>
          </div>

          <Label text="Заметка (необязательно)">
            <input
              className={inputClass}
              placeholder="Например: на продукты"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Label>

          {error && <ErrorBox text={error} />}
          {done && (
            <p className="rounded-xl bg-emerald-50 p-3 text-base font-medium text-emerald-700">
              ✓ {done}
            </p>
          )}

          <button
            type="submit"
            disabled={contribute.isPending}
            className={`${btnPrimary} w-full sm:w-auto`}
          >
            {contribute.isPending ? 'Вносим…' : '+ Внести'}
          </button>
        </form>
      )}
    </div>
  )
}

/* ---------- Участники, приглашение, выход ---------- */

function SharedBlocks() {
  const { user } = useAuth()
  const { space, spaces } = useSpace()
  const qc = useQueryClient()
  const { data: members = [], isLoading } = useSpaceMembers(space.id)
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)

  const personal = spaces.find((s) => s.type === 'personal')

  const invite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('create_invite', {
        p_space_id: space.id,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: (c) => {
      setCode(c)
      setCopied(false)
    },
    onError: (e) => alert('Не получилось создать код: ' + e.message),
  })

  const leave = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('leave_space', {
        p_space_id: space.id,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['spaces'] })
    },
    onError: (e) => alert(translateLeaveError(e.message)),
  })

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      alert('Не получилось скопировать. Выделите код пальцем или мышью и скопируйте вручную.')
    }
  }

  function handleLeave() {
    if (members.length <= 1) {
      alert(
        `Вы последний участник общего бюджета «${space.name}», поэтому выйти из него нельзя: все данные пропали бы. Сначала пригласите другого человека по коду.`,
      )
      return
    }
    const msg = `Выйти из общего бюджета «${space.name}»?\n\nВаши операции останутся там, но доступ к нему вы потеряете.`
    if (confirm(msg)) leave.mutate()
  }

  return (
    <>
      {personal && <ContributeBlock personalId={personal.id} />}

      <Contributions spaceId={space.id} members={members} />

      <div className={`${card} space-y-4`}>
        <h2 className="text-xl font-bold text-slate-900">Участники</h2>
        {isLoading && <p className="text-base text-slate-600">Загрузка…</p>}
        <ul className="divide-y divide-slate-200">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center justify-between gap-3 py-3">
              <span className="text-lg text-slate-900">
                {m.name}
                {m.user_id === user?.id && <span className="text-slate-500"> (вы)</span>}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">
                {m.role === 'owner' ? 'создатель' : 'участник'}
              </span>
            </li>
          ))}
        </ul>

        <div className="border-t border-slate-200 pt-4">
          <h3 className="text-lg font-semibold text-slate-900">Пригласить близкого человека</h3>
          <p className="mt-1 text-base text-slate-600">
            Нажмите кнопку, получите код и отправьте его. Человек введёт его у себя в разделе
            «Общий бюджет».
          </p>

          <button
            onClick={() => invite.mutate()}
            disabled={invite.isPending}
            className={`${btnPrimary} mt-3 w-full sm:w-auto`}
          >
            {invite.isPending ? 'Создаём…' : 'Создать код приглашения'}
          </button>

          {code && (
            <div className="mt-4 space-y-3 rounded-2xl bg-slate-50 p-4">
              <p className="text-base text-slate-700">
                Отправьте этот код. Он действует 7 дней и подходит один раз.
              </p>
              <code className="block break-all rounded-xl border-2 border-slate-200 bg-white px-4 py-3 text-center text-xl font-bold tracking-wider text-slate-900">
                {code}
              </code>
              <button onClick={copy} className={`${btnGhost} w-full sm:w-auto`}>
                {copied ? '✓ Скопировано' : 'Копировать код'}
              </button>
            </div>
          )}
        </div>
      </div>

      <button
        onClick={handleLeave}
        disabled={leave.isPending}
        className="min-h-12 w-full rounded-xl border-2 border-rose-300 px-4 text-base font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60 sm:w-auto"
      >
        Выйти из общего бюджета
      </button>
    </>
  )
}

/* ---------- Присоединиться по коду ---------- */

function JoinBlock() {
  const { setSpaceId } = useSpace()
  const qc = useQueryClient()
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')

  const join = useMutation({
    mutationFn: async (c: string) => {
      const { data, error } = await supabase.rpc('accept_invite', { p_code: c })
      if (error) throw error
      return data as string
    },
    onSuccess: async (spaceId) => {
      await qc.invalidateQueries({ queryKey: ['spaces'] })
      setSpaceId(spaceId)
      setJoinCode('')
    },
    onError: (e) => setError(translateInviteError(e.message)),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const c = joinCode.trim().toLowerCase()
    if (!c) {
      setError('Введите код')
      return
    }
    join.mutate(c)
  }

  return (
    <form onSubmit={handleSubmit} className={`${card} space-y-4`}>
      <div>
        <h2 className="text-xl font-bold text-slate-900">Присоединиться по коду</h2>
        <p className="mt-1 text-base text-slate-600">
          Если вам прислали код приглашения, введите его здесь.
        </p>
      </div>

      <Label text="Код приглашения">
        <input
          className={inputClass}
          placeholder="Вставьте код сюда"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value)}
        />
      </Label>

      {error && <ErrorBox text={error} />}

      <button
        type="submit"
        disabled={join.isPending}
        className={`${btnPrimary} w-full sm:w-auto`}
      >
        {join.isPending ? 'Проверяем…' : 'Присоединиться'}
      </button>
    </form>
  )
}

/* ---------- Страница ---------- */

export default function SpacePage() {
  const { space } = useSpace()

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {space.type === 'personal' ? '👤' : '👥'} {space.name}
        </h1>
        <p className="mt-1 text-base text-slate-600">
          {space.type === 'personal'
            ? 'Это ваш личный бюджет, данные видны только вам. Чтобы вести общий бюджет с близким человеком, нажмите «+ Общее» вверху и создайте его. Потом вернитесь сюда за кодом приглашения.'
            : 'Это общий бюджет. Все участники видят его кошельки, операции и задачи. Ваш личный бюджет остаётся скрытым от всех.'}
        </p>
      </div>

      {space.type === 'shared' && <SharedBlocks key={space.id} />}

      <JoinBlock />
    </div>
  )
}