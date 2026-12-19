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
import { btnPrimary, btnSmall, card, inputClass, rowClass } from '../../components/ui'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { Field } from '../../components/Modal'
import Icon from '../../components/Icon'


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


function ErrorBox({ text }: { text: string }) {
  return <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{text}</p>
}


const soft = { background: 'var(--soft)' }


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
    <section data-section="space" className={`${card} space-y-3`}>
      <CardHead icon="users" title="Кто сколько вложил" />


      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setPeriod('all')}
          className={period === 'all' ? `${btnPrimary} sb-btn-sm` : btnSmall}
        >
          За всё время
        </button>
        <button
          type="button"
          onClick={() => setPeriod('month')}
          className={period === 'month' ? `${btnPrimary} sb-btn-sm` : btnSmall}
        >
          За месяц
        </button>
      </div>


      {period === 'month' && (
        <Field label="Какой месяц">
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className={inputClass}
          />
        </Field>
      )}


      {isLoading && <p className="sb-muted text-sm">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${error.message}`} />}


      <ul className="space-y-2">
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
            <li key={id} className="rounded-2xl p-3" style={soft}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-bold">
                  {name}
                  {id === user?.id && <span className="sb-muted font-normal"> (вы)</span>}
                </p>
                <p className="sb-ink-accent whitespace-nowrap font-serif text-lg font-bold">
                  {pct}%
                </p>
              </div>
              <div
                className="my-2 h-2.5 overflow-hidden rounded-full"
                style={{ background: 'var(--soft-2)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${pct}%`, background: 'var(--accent)' }}
                />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
                <p className="text-emerald-700">
                  Внёс: <span className="font-bold">{formatMoney(income)}</span>
                </p>
                <p className="text-rose-700">
                  Потратил: <span className="font-bold">{formatMoney(expense)}</span>
                </p>
              </div>
            </li>
          )
        })}
      </ul>


      <div className="flex flex-wrap gap-x-5 gap-y-0.5 text-sm">
        <p>
          Всего внесено: <span className="font-bold">{formatMoney(totalIncome)}</span>
        </p>
        <p>
          Всего потрачено: <span className="font-bold">{formatMoney(totalExpense)}</span>
        </p>
      </div>


      <p className="sb-muted text-xs">
        «Внёс» считается по взносам через кнопки «Внести в общий бюджет» и «Внести в цель», за
        вычетом денег, которые человек забрал из целей. Процент показывает долю каждого во всех
        взносах, а не прогресс к цели.
      </p>
    </section>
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
    <section data-section="space" className={`${card} space-y-3`}>
      <CardHead
        icon="wallet"
        title="Внести в общий бюджет"
        hint="Деньги спишутся с вашего личного кошелька и появятся на общем. Эта сумма попадёт в «Кто сколько вложил»."
      />


      {mine.length === 0 ? (
        <p className="rounded-2xl p-3 text-sm" style={soft}>
          Сначала добавьте кошелёк в личном бюджете: переключитесь на «Личное» вверху и откройте
          раздел «Мои деньги».
        </p>
      ) : shared.length === 0 ? (
        <p className="rounded-2xl p-3 text-sm" style={soft}>
          В этом общем бюджете ещё нет кошелька.{' '}
          <Link to="/wallets" className="sb-link">
            Добавьте общий кошелёк
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl p-3" style={soft}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="С моего кошелька">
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
            </Field>
            <Field label="На общий кошелёк">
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
            </Field>
          </div>


          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Сумма, ₽">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Например: 5000"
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


          <Field label="Заметка (необязательно)">
            <input
              className={inputClass}
              placeholder="Например: на продукты"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>


          {error && <ErrorBox text={error} />}
          {done && (
            <p className="flex items-center gap-1.5 rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">
              <Icon name="check" className="h-4 w-4" />
              {done}
            </p>
          )}


          <button
            type="submit"
            disabled={contribute.isPending}
            className={`${btnPrimary} w-full sm:w-auto`}
          >
            <Icon name="plus" className="h-4 w-4" />
            {contribute.isPending ? 'Вносим…' : 'Внести'}
          </button>
        </form>
      )}
    </section>
  )
}


/* ---------- Участники, приглашение, выход ---------- */


function SharedBlocks() {
  const { user } = useAuth()
  const { space, spaces } = useSpace()
  const qc = useQueryClient()
  const { data: members = [], isLoading } = useSpaceMembers(space.id)
  const { data: allContrib = [] } = useContributions(space.id, null)
  const { data: sharedWallets = [] } = useWallets(space.id)
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)


  const personal = spaces.find((s) => s.type === 'personal')


  const totalIncome = allContrib.reduce((s, c) => s + c.income, 0)
  const totalExpense = allContrib.reduce((s, c) => s + c.expense, 0)
  const onWallets = sharedWallets
    .filter((w) => !w.archived)
    .reduce((s, w) => s + w.balance, 0)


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
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="users" value={String(members.length)} label="Участников" color="lavender" />
        <Tile icon="plus" value={formatMoney(totalIncome)} label="Внесено всего" color="mint" />
        <Tile icon="receipt" value={formatMoney(totalExpense)} label="Потрачено всего" color="pink" />
        <Tile icon="wallet" value={formatMoney(onWallets)} label="На общих кошельках" color="cream" />
      </div>


      {personal && <ContributeBlock personalId={personal.id} />}


      <Contributions spaceId={space.id} members={members} />


      <section data-section="space" className={`${card} space-y-3`}>
        <CardHead icon="user" title="Участники" />
        {isLoading && <p className="sb-muted text-sm">Загрузка…</p>}
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.user_id} className={rowClass}>
              <span className="sb-chip sb-chip-sm">
                <Icon name="user" className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate font-bold">
                {m.name}
                {m.user_id === user?.id && <span className="sb-muted font-normal"> (вы)</span>}
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                style={{ background: 'var(--soft-2)' }}
              >
                {m.role === 'owner' ? 'создатель' : 'участник'}
              </span>
            </li>
          ))}
        </ul>


        <div className="space-y-3 rounded-2xl p-3" style={soft}>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide sb-muted">
              Пригласить близкого человека
            </h3>
            <p className="mt-1 text-sm">
              Нажмите кнопку, получите код и отправьте его. Человек введёт его у себя в разделе
              «Общий бюджет».
            </p>
          </div>


          <button
            type="button"
            onClick={() => invite.mutate()}
            disabled={invite.isPending}
            className={`${btnPrimary} w-full sm:w-auto`}
          >
            <Icon name="plus" className="h-4 w-4" />
            {invite.isPending ? 'Создаём…' : 'Создать код приглашения'}
          </button>


          {code && (
            <div className="space-y-2">
              <p className="text-sm">Отправьте этот код. Он действует 7 дней и подходит один раз.</p>
              <code className="block break-all rounded-2xl border-2 border-dashed border-[var(--line)] bg-white px-4 py-3 text-center text-lg font-bold tracking-wider">
                {code}
              </code>
              <button type="button" onClick={copy} className={`${btnSmall} w-full sm:w-auto`}>
                {copied && <Icon name="check" className="h-4 w-4" />}
                {copied ? 'Скопировано' : 'Копировать код'}
              </button>
            </div>
          )}
        </div>
      </section>


      <button
        type="button"
        onClick={handleLeave}
        disabled={leave.isPending}
        className={`${btnSmall} w-full sm:w-auto`}
        style={{ color: '#e11d48' }}
      >
        <Icon name="logout" className="h-4 w-4" />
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
    <section data-section="space" className={`${card} space-y-3`}>
      <CardHead
        icon="users"
        title="Присоединиться по коду"
        hint="Если вам прислали код приглашения, введите его здесь."
      />


      <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl p-3" style={soft}>
        <Field label="Код приглашения">
          <input
            className={inputClass}
            placeholder="Вставьте код сюда"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
          />
        </Field>


        {error && <ErrorBox text={error} />}


        <button
          type="submit"
          disabled={join.isPending}
          className={`${btnPrimary} w-full sm:w-auto`}
        >
          {join.isPending ? 'Проверяем…' : 'Присоединиться'}
        </button>
      </form>
    </section>
  )
}


/* ---------- Страница ---------- */


export default function SpacePage() {
  const { space } = useSpace()


  return (
    <div className="space-y-4" data-section="space">
      <PageTitle
        title={space.name}
        hint={
          space.type === 'personal'
            ? 'Это ваш личный бюджет, данные видны только вам. Чтобы вести общий бюджет с близким человеком, нажмите «+ Общее» вверху и создайте его. Потом вернитесь сюда за кодом приглашения.'
            : 'Это общий бюджет. Все участники видят его кошельки, операции и задачи. Ваш личный бюджет остаётся скрытым от всех.'
        }
      />


      {space.type === 'shared' && <SharedBlocks key={space.id} />}


      <JoinBlock />
    </div>
  )
}