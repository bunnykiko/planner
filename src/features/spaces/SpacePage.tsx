import { useState, type FormEvent } from 'react'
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
    return 'Вы последний участник, поэтому выйти нельзя: пространство и его данные пропали бы. Сначала пригласите другого человека.'
  }
  return message
}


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
    <div className={card}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-700">Кто сколько вложил</h2>
        <div className="flex items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as 'all' | 'month')}
            className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
          >
            <option value="all">За всё время</option>
            <option value="month">За месяц</option>
          </select>
          {period === 'month' && (
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
            />
          )}
        </div>
      </div>


      {isLoading && <p className="text-slate-500">Загрузка…</p>}
      {error && <p className="text-red-600">Ошибка: {error.message}</p>}


      <ul className="space-y-4">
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
              <div className="flex items-baseline justify-between">
                <p className="font-medium text-slate-800">
                  {name}
                  {id === user?.id && (
                    <span className="text-xs text-slate-400"> (вы)</span>
                  )}
                </p>
                <p className="text-sm text-slate-500">{pct}% от всех взносов</p>
              </div>
              <div className="my-1 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-green-600">Внёс: {formatMoney(income)}</span>
                <span className="text-red-600">
                  Потратил: {formatMoney(expense)}
                </span>
              </div>
            </li>
          )
        })}
      </ul>


      <div className="mt-4 flex justify-between border-t border-slate-100 pt-3 text-sm text-slate-600">
        <span>Всего внесено: {formatMoney(totalIncome)}</span>
        <span>Всего потрачено: {formatMoney(totalExpense)}</span>
      </div>
      <p className="mt-2 text-xs text-slate-400">
        «Внёс» считается по взносам через кнопки «Внести в общий счёт» и «Внести
        в цель», за вычетом денег, которые человек забрал из целей. Процент
        показывает долю каждого во всех взносах, а не прогресс к цели.
      </p>
    </div>
  )
}


/* ---------- Внести в общий счёт ---------- */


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
    <div className={card}>
      <h2 className="mb-1 font-semibold text-slate-700">Внести в общий счёт</h2>
      <p className="mb-3 text-sm text-slate-500">
        Деньги спишутся с вашего личного кошелька и появятся на общем. Эта
        сумма попадёт в «Кто сколько вложил».
      </p>


      {mine.length === 0 ? (
        <p className="text-sm text-slate-600">
          Сначала добавьте кошелёк в личном пространстве (переключитесь на
          «Личное» вверху, вкладка «Кошельки»).
        </p>
      ) : shared.length === 0 ? (
        <p className="text-sm text-slate-600">
          В этом общем пространстве ещё нет кошелька.{' '}
          <Link to="/wallets" className="text-indigo-600 hover:underline">
            Добавьте общий кошелёк
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-500">
                С моего кошелька
              </label>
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
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">
                На общий кошелёк
              </label>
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
            </div>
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


          <input
            className={inputClass}
            placeholder="Заметка (необязательно)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />


          {error && <p className="text-sm text-red-600">{error}</p>}
          {done && <p className="text-sm text-green-600">{done} ✓</p>}


          <button type="submit" disabled={contribute.isPending} className={btnPrimary}>
            {contribute.isPending ? 'Вносим…' : 'Внести'}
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
    await navigator.clipboard.writeText(code)
    setCopied(true)
  }


  function handleLeave() {
    if (members.length <= 1) {
      alert(
        `Вы последний участник пространства «${space.name}», поэтому выйти из него нельзя: все данные пропали бы. Сначала пригласите другого человека по коду.`,
      )
      return
    }
    const msg = `Выйти из «${space.name}»? Ваши операции останутся в пространстве, но доступ к нему вы потеряете.`
    if (confirm(msg)) leave.mutate()
  }


  return (
    <>
      {personal && <ContributeBlock personalId={personal.id} />}


      <Contributions spaceId={space.id} members={members} />


      <div className={card}>
        <h2 className="mb-3 font-semibold text-slate-700">Участники</h2>
        {isLoading && <p className="text-slate-500">Загрузка…</p>}
        <ul className="divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.user_id} className="flex justify-between py-2">
              <span className="text-slate-800">
                {m.name}
                {m.user_id === user?.id && (
                  <span className="text-xs text-slate-400"> (вы)</span>
                )}
              </span>
              <span className="text-xs text-slate-500">
                {m.role === 'owner' ? 'создатель' : 'участник'}
              </span>
            </li>
          ))}
        </ul>


        <div className="mt-4 border-t border-slate-100 pt-4">
          <button
            onClick={() => invite.mutate()}
            disabled={invite.isPending}
            className={btnPrimary}
          >
            {invite.isPending ? 'Создаём…' : 'Создать код приглашения'}
          </button>


          {code && (
            <div className="mt-3 rounded-lg bg-slate-50 p-3">
              <p className="text-sm text-slate-500">
                Отправьте этот код близкому человеку. Он действует 7 дней и
                подходит один раз.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="rounded bg-white px-3 py-1.5 text-lg font-semibold tracking-wider text-slate-800">
                  {code}
                </code>
                <button onClick={copy} className={btnGhost}>
                  {copied ? 'Скопировано ✓' : 'Копировать'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>


      <div className="text-center">
        <button
          onClick={handleLeave}
          disabled={leave.isPending}
          className="text-sm text-red-600 hover:underline"
        >
          Выйти из этого пространства
        </button>
      </div>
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
    <form onSubmit={handleSubmit} className={`${card} space-y-3`}>
      <h2 className="font-semibold text-slate-700">Присоединиться по коду</h2>
      <p className="text-sm text-slate-500">
        Если вам прислали код приглашения, введите его здесь.
      </p>
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="Код приглашения"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value)}
        />
        <button type="submit" disabled={join.isPending} className={btnPrimary}>
          {join.isPending ? '…' : 'Войти'}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  )
}


/* ---------- Страница ---------- */


export default function SpacePage() {
  const { space } = useSpace()


  return (
    <div className="space-y-4">
      <div className={card}>
        <h1 className="text-xl font-bold text-slate-800">
          {space.type === 'personal' ? '👤' : '👥'} {space.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {space.type === 'personal'
            ? 'Это ваше личное пространство, данные видны только вам. Чтобы вести общий бюджет с близким человеком, нажмите «+ Общее» вверху и создайте общее пространство. Потом вернитесь сюда за кодом приглашения.'
            : 'Это общее пространство. Все участники видят его кошельки, операции и задачи. Ваше личное пространство остаётся скрытым от всех.'}
        </p>
      </div>


      {space.type === 'shared' && <SharedBlocks key={space.id} />}


      <JoinBlock />
    </div>
  )
}