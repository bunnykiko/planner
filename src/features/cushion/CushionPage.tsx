import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { btnGhost, btnPrimary, btnSmall, card, emptyBox, inputClass } from '../../components/ui'
import { Field } from '../../components/Modal'
import Icon from '../../components/Icon'
import { PageTitle, CardHead, Tile } from '../../components/blocks'
import { formatMoney } from '../../lib/format'

type WalletRow = {
  id: string
  name: string
  type: string
  initial_balance: number | string | null
  is_cushion: boolean
}
type PayRow = {
  kind: string
  amount: number | string | null
  amount_2: number | string | null
}
type SettingsRow = {
  months: number | null
  monthly_expenses: number | string | null
}

function isoDaysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && !(m100 >= 12 && m100 <= 14)) return few
  return many
}

function monthsText(n: number): string {
  if (n > 600) return 'очень долго'
  if (n <= 1) return 'около месяца'
  if (n < 12) return `${n} ${plural(n, 'месяц', 'месяца', 'месяцев')}`
  const y = Math.floor(n / 12)
  const m = n % 12
  const yt = `${y} ${plural(y, 'год', 'года', 'лет')}`
  return m ? `${yt} ${m} мес.` : yt
}

function parseNum(s: string): number {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

function scheduleIncome(rows: PayRow[]) {
  let monthly = 0
  let pays = 0
  for (const r of rows) {
    const a = Number(r.amount ?? 0)
    if (!(a > 0)) continue
    if (r.kind === 'weekly') {
      monthly += (a * 52) / 12
      pays += 52 / 12
    } else if (r.kind === 'monthly') {
      monthly += a
      pays += 1
    } else if (r.kind === 'twice_monthly') {
      const b = Number(r.amount_2 ?? 0) > 0 ? Number(r.amount_2) : a
      monthly += a + b
      pays += 2
    }
  }
  return { monthly, perPay: pays > 0 ? monthly / pays : 0 }
}

function roundNice(x: number): number {
  return x >= 1000 ? Math.round(x / 100) * 100 : Math.round(x / 10) * 10
}

export default function CushionPage() {
  const { session } = useAuth()
  const uid = session?.user.id
  const { space } = useSpace()
  const spaceId = space?.id
  const qc = useQueryClient()

  const [message, setMessage] = useState('')
  const [monthsSel, setMonthsSel] = useState<number | null>(null)
  const [expInput, setExpInput] = useState('')
  const [showTop, setShowTop] = useState(false)
  const [topAmount, setTopAmount] = useState('')
  const [topFrom, setTopFrom] = useState('')
  const [topTo, setTopTo] = useState('')
  const [topDate, setTopDate] = useState(isoDaysAgo(0))

  // ---------- данные ----------
  const walletsQ = useQuery({
    queryKey: ['cushion', 'wallets', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('wallets')
        .select('id,name,type,initial_balance,is_cushion')
        .eq('space_id', spaceId!)
        .eq('archived', false)
        .order('created_at')
      if (error) throw new Error(error.message)
      return (data ?? []) as WalletRow[]
    },
  })
  const wallets = walletsQ.data ?? []
  const cushionWallets = wallets.filter((w) => w.is_cushion)
  const otherWallets = wallets.filter((w) => !w.is_cushion)
  const cushionIds = cushionWallets.map((w) => w.id)

  const balanceQ = useQuery({
    queryKey: ['cushion', 'balance', spaceId, cushionIds.join(',')],
    enabled: !!spaceId && cushionIds.length > 0,
    queryFn: async () => {
      const list = cushionIds.join(',')
      const { data, error } = await supabase
        .from('transactions')
        .select('wallet_id,to_wallet_id,type,amount')
        .eq('space_id', spaceId!)
        .or(`wallet_id.in.(${list}),to_wallet_id.in.(${list})`)
      if (error) throw new Error(error.message)
      let total = cushionWallets.reduce((s, w) => s + Number(w.initial_balance ?? 0), 0)
      for (const t of data ?? []) {
        const amt = Number(t.amount)
        const fromIn = cushionIds.includes(t.wallet_id)
        const toIn = !!t.to_wallet_id && cushionIds.includes(t.to_wallet_id)
        if (t.type === 'income' && fromIn) total += amt
        else if (t.type === 'expense' && fromIn) total -= amt
        else if (t.type === 'transfer') {
          if (fromIn) total -= amt
          if (toIn) total += amt
        }
      }
      return total
    },
  })
  const current = cushionIds.length > 0 ? (balanceQ.data ?? 0) : 0

  const statsQ = useQuery({
    queryKey: ['cushion', 'stats', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('type,amount,debt_id,is_contribution,is_withdrawal')
        .eq('space_id', spaceId!)
        .in('type', ['income', 'expense'])
        .gte('date', isoDaysAgo(90))
      if (error) throw new Error(error.message)

      const first = await supabase
        .from('transactions')
        .select('date')
        .eq('space_id', spaceId!)
        .order('date', { ascending: true })
        .limit(1)
      let dataDays = 0
      const firstDate = first.data?.[0]?.date as string | undefined
      if (firstDate) {
        dataDays =
          Math.round((Date.parse(isoDaysAgo(0)) - Date.parse(firstDate)) / 86400000) + 1
      }

      let expense = 0
      let income = 0
      for (const t of data ?? []) {
        const a = Number(t.amount)
        if (t.type === 'expense' && !t.debt_id && !t.is_contribution) expense += a
        if (t.type === 'income' && !t.is_contribution && !t.is_withdrawal) income += a
      }
      return { expense, income, dataDays }
    },
  })

  const debtsQ = useQuery({
    queryKey: ['cushion', 'debts', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('debts')
        .select('monthly_payment')
        .eq('space_id', spaceId!)
        .eq('is_closed', false)
      if (error) throw new Error(error.message)
      const rows = data ?? []
      return {
        count: rows.length,
        monthly: rows.reduce((s, r) => s + Number(r.monthly_payment ?? 0), 0),
      }
    },
  })

  const payQ = useQuery({
    queryKey: ['cushion', 'pay', spaceId],
    enabled: !!spaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pay_schedules')
        .select('kind,amount,amount_2')
        .eq('space_id', spaceId!)
      if (error) throw new Error(error.message)
      return (data ?? []) as PayRow[]
    },
  })

  const settingsQ = useQuery({
    queryKey: ['cushion', 'settings', spaceId, uid],
    enabled: !!spaceId && !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cushion_settings')
        .select('months,monthly_expenses')
        .eq('space_id', spaceId!)
        .eq('user_id', uid!)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data ?? null) as SettingsRow | null
    },
  })

  useEffect(() => {
    const s = settingsQ.data
    setMonthsSel(s?.months ?? null)
    setExpInput(s?.monthly_expenses ? String(Number(s.monthly_expenses)) : '')
  }, [settingsQ.data])

  // ---------- действия ----------
  const refresh = () => qc.invalidateQueries()

  const toggleCushion = useMutation({
    mutationFn: async (w: WalletRow) => {
      const { error } = await supabase
        .from('wallets')
        .update({ is_cushion: !w.is_cushion })
        .eq('id', w.id)
      if (error) throw new Error(error.message)
    },
    onSuccess: refresh,
    onError: (e: Error) => setMessage(e.message),
  })

  const createCushion = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('wallets').insert({
        space_id: spaceId,
        name: 'Подушка безопасности',
        type: 'savings',
        initial_balance: 0,
        is_cushion: true,
        created_by: uid,
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: refresh,
    onError: (e: Error) => setMessage(e.message),
  })

  const saveSettings = useMutation({
    mutationFn: async () => {
      const exp = parseNum(expInput)
      const { error } = await supabase.from('cushion_settings').upsert(
        {
          space_id: spaceId,
          user_id: uid,
          months: monthsSel,
          monthly_expenses: exp > 0 ? exp : null,
        },
        { onConflict: 'space_id,user_id' },
      )
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      setMessage('')
      refresh()
    },
    onError: (e: Error) =>
      setMessage('Не удалось сохранить: ' + e.message + ' (выполнен ли SQL для подушки?)'),
  })

  const topUp = useMutation({
    mutationFn: async (v: { amount: number; from: string; to: string }) => {
      const { error } = await supabase.from('transactions').insert({
        space_id: spaceId,
        wallet_id: v.from,
        to_wallet_id: v.to,
        type: 'transfer',
        amount: v.amount,
        date: topDate,
        note: 'Пополнение подушки безопасности',
        created_by: uid,
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      setShowTop(false)
      setTopAmount('')
      setMessage('')
      refresh()
    },
    onError: (e: Error) => setMessage(e.message),
  })

  // ---------- расчёт ----------
  if (!space) return <p className="text-sm sb-muted">Загрузка…</p>

  const loading =
    walletsQ.isLoading || statsQ.isLoading || debtsQ.isLoading || payQ.isLoading

  const stats = statsQ.data ?? { expense: 0, income: 0, dataDays: 0 }
  const debts = debtsQ.data ?? { count: 0, monthly: 0 }
  const windowDays = Math.max(30, Math.min(90, stats.dataDays))
  const ordinaryMonthly = (stats.expense * 30) / windowDays
  const recordedIncomeMonthly = (stats.income * 30) / windowDays
  const autoExpenses = ordinaryMonthly + debts.monthly

  const manualExp = Number(settingsQ.data?.monthly_expenses ?? 0)
  const useManual = manualExp > 0
  const base = useManual ? manualExp : autoExpenses

  const defaultMonths = debts.count > 0 ? 6 : 3
  const months = settingsQ.data?.months ?? defaultMonths
  const target = base * months
  const gap = Math.max(0, target - current)
  const percent = target > 0 ? Math.min(100, (current / target) * 100) : 0
  const coverage = base > 0 ? current / base : 0

  const sched = scheduleIncome(payQ.data ?? [])
  const fromSchedule = sched.monthly > 0
  const income = fromSchedule ? sched.monthly : recordedIncomeMonthly
  const free = income - base

  const options: { label: string; amount: number }[] = []
  if (free > 0 && gap > 0) {
    const levels = [
      { label: 'Спокойно', pct: 0.05 },
      { label: 'Рекомендуем', pct: 0.1 },
      { label: 'Быстрее', pct: 0.2 },
    ]
    for (const l of levels) {
      const raw = Math.min(income * l.pct, free * 0.8)
      const amount = roundNice(raw)
      if (amount > 0 && !options.some((o) => o.amount === amount)) {
        options.push({ label: l.label, amount })
      }
    }
  }

  const fromId = topFrom || otherWallets[0]?.id || ''
  const toId = topTo || cushionWallets[0]?.id || ''

  function submitTopUp() {
    const amount = parseNum(topAmount)
    if (!(amount > 0)) {
      setMessage('Введите сумму больше нуля.')
      return
    }
    if (!fromId || !toId) {
      setMessage('Выберите, откуда и куда перевести.')
      return
    }
    topUp.mutate({ amount, from: fromId, to: toId })
  }

  function openTop(amount?: number) {
    if (amount) setTopAmount(String(amount))
    setShowTop(true)
  }

  if (loading) return <p className="text-sm sb-muted">Считаем…</p>

  const coverageText =
    base > 0
      ? coverage < 0.1
        ? 'меньше недели'
        : `${coverage.toFixed(1).replace('.', ',')} мес.`
      : '—'

  return (
    <div className="space-y-4" data-section="cushion">
      <PageTitle
        title="Подушка безопасности"
        hint="Запас денег на трудные времена: потеря работы, болезнь, срочный ремонт."
      />

      {message && (
        <div role="alert" className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
          {message}
        </div>
      )}

      {cushionWallets.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Tile icon="shield" value={formatMoney(current)} label="Накоплено" color="mint" />
          <Tile
            icon="target"
            value={base > 0 ? formatMoney(Math.round(target)) : '—'}
            label={`Цель (${months} ${plural(months, 'месяц', 'месяца', 'месяцев')})`}
            color="lavender"
          />
          <Tile icon="clock" value={coverageText} label="Хватит на" color="cream" />
          <Tile
            icon="wallet"
            value={base > 0 ? formatMoney(Math.round(gap)) : '—'}
            label="Осталось собрать"
            color="pink"
          />
        </div>
      )}

      {/* Нет счёта подушки */}
      {cushionWallets.length === 0 && (
        <section data-section="cushion" className={`${card} space-y-3`}>
          <CardHead icon="shield" title="С чего начать" />
          <p className="text-sm">
            Подушке нужен отдельный счёт. Создайте новый или отметьте один из существующих внизу
            страницы.
          </p>
          <button
            type="button"
            className={`${emptyBox} flex w-full items-center justify-center gap-1.5`}
            disabled={createCushion.isPending}
            onClick={() => createCushion.mutate()}
          >
            <Icon name="plus" className="h-4 w-4" />
            Создать счёт «Подушка безопасности»
          </button>
        </section>
      )}

      {/* Накоплено и цель */}
      {cushionWallets.length > 0 && (
        <section data-section="cushion" className={`${card} space-y-3`}>
          <CardHead
            icon="shield"
            title="Сколько уже накоплено"
            hint={base > 0 ? `из ${formatMoney(Math.round(target))}` : undefined}
            action={
              base > 0 ? (
                <span className="sb-ink-accent font-serif text-2xl font-bold">
                  {Math.round(percent)}%
                </span>
              ) : undefined
            }
          />
          <p className="font-serif text-3xl font-bold">{formatMoney(current)}</p>
          {base > 0 && (
            <>
              <div
                className="h-3 w-full overflow-hidden rounded-full"
                style={{ background: 'var(--soft-2)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${percent}%`, background: 'var(--accent)' }}
                />
              </div>
              <p className="text-sm">
                Сейчас этого хватит примерно на <b>{coverageText}</b> обычной жизни. Цель:{' '}
                <b>
                  {months} {plural(months, 'месяц', 'месяца', 'месяцев')}
                </b>
                .
              </p>
              {gap === 0 && (
                <p
                  className="sb-ink-accent inline-flex items-center gap-1.5 rounded-2xl p-3 text-sm font-bold"
                  style={{ background: 'var(--soft)' }}
                >
                  <Icon name="check" className="h-4 w-4" strokeWidth={3} />
                  Подушка собрана! Теперь можно просто поддерживать её.
                </p>
              )}
            </>
          )}
        </section>
      )}

      {/* Сколько откладывать */}
      {cushionWallets.length > 0 && gap > 0 && (
        <section data-section="cushion" className={`${card} space-y-3`}>
          <CardHead icon="calendar" title="Сколько откладывать в месяц" />

          {base <= 0 && (
            <p className="text-sm">
              Пока мало данных о расходах. Записывайте траты в разделе «Расходы и доходы» или
              укажите свою сумму расходов в настройках ниже.
            </p>
          )}

          {base > 0 && income <= 0 && (
            <p className="text-sm">
              Мы не знаем ваш доход. Укажите сумму зарплаты в Календаре (внизу, «Зарплата и график
              доходов») или записывайте доходы, и мы подскажем сумму.
            </p>
          )}

          {base > 0 && income > 0 && free <= 0 && (
            <p className="text-sm">
              Сейчас расходы не меньше доходов, поэтому откладывать трудно. Начните с малого: даже
              300–500 ₽ в месяц уже создают запас. Когда появятся лишние деньги, подушка начнёт
              расти быстрее.
            </p>
          )}

          {options.length > 0 && (
            <>
              <p className="text-sm">
                После обязательных расходов у вас остаётся около{' '}
                <b>{formatMoney(Math.round(free))}</b> в месяц. Выберите, сколько из них отложить:
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {options.map((o) => {
                  const need = Math.ceil(gap / o.amount)
                  const perPay =
                    fromSchedule && sched.perPay > 0
                      ? Math.round((o.amount / sched.monthly) * sched.perPay)
                      : 0
                  return (
                    <div
                      key={o.label}
                      className="rounded-2xl p-3"
                      style={{
                        background: 'var(--soft)',
                        boxShadow:
                          o.label === 'Рекомендуем' ? '0 0 0 2px var(--accent)' : undefined,
                      }}
                    >
                      <p className="text-sm font-bold">{o.label}</p>
                      <p className="mt-1 font-serif text-2xl font-bold">
                        {formatMoney(o.amount)}
                      </p>
                      <p className="text-xs sb-muted">в месяц</p>
                      {perPay > 0 && (
                        <p className="mt-1 text-xs sb-muted">
                          примерно {formatMoney(perPay)} с каждой зарплаты
                        </p>
                      )}
                      <p className="mt-2 text-sm">
                        Подушка соберётся за <b>{monthsText(need)}</b>
                      </p>
                      <button
                        type="button"
                        className={`${btnSmall} mt-3 w-full justify-center`}
                        onClick={() => openTop(o.amount)}
                      >
                        Положить эту сумму
                      </button>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {stats.dataDays < 30 && (
            <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
              Записей о тратах пока меньше месяца, поэтому расчёт приблизительный. Чем дольше вы
              ведёте записи, тем он точнее.
            </p>
          )}
        </section>
      )}

      {/* Пополнение */}
      {cushionWallets.length > 0 && (
        <section data-section="cushion" className={`${card} space-y-3`}>
          <CardHead
            icon="plus"
            title="Пополнить подушку"
            action={
              !showTop ? (
                <button
                  type="button"
                  className={`${btnPrimary} sb-btn-sm`}
                  onClick={() => openTop()}
                >
                  <Icon name="plus" className="h-4 w-4" />
                  Положить
                </button>
              ) : undefined
            }
          />

          {showTop && (
            <div className="space-y-3">
              {otherWallets.length === 0 ? (
                <p className="text-sm">
                  Нет другого счёта, откуда можно перевести. Сначала добавьте его в «Мои деньги».
                </p>
              ) : (
                <>
                  <Field label="Сумма, ₽">
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      value={topAmount}
                      onChange={(e) => setTopAmount(e.target.value)}
                      placeholder="Например, 3000"
                    />
                  </Field>
                  <Field label="Откуда взять">
                    <select
                      className={inputClass}
                      value={fromId}
                      onChange={(e) => setTopFrom(e.target.value)}
                    >
                      {otherWallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {cushionWallets.length > 1 && (
                    <Field label="Куда положить">
                      <select
                        className={inputClass}
                        value={toId}
                        onChange={(e) => setTopTo(e.target.value)}
                      >
                        {cushionWallets.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label="Дата">
                    <input
                      type="date"
                      className={inputClass}
                      value={topDate}
                      onChange={(e) => setTopDate(e.target.value)}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={topUp.isPending}
                      onClick={submitTopUp}
                    >
                      {topUp.isPending ? 'Переводим…' : 'Положить в подушку'}
                    </button>
                    <button type="button" className={btnGhost} onClick={() => setShowTop(false)}>
                      Отмена
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Как посчитали */}
      <section data-section="cushion" className={`${card} space-y-2`}>
        <CardHead icon="calculator" title="Как мы посчитали" />
        <div>
          {useManual ? (
            <Line
              label="Ваши расходы в месяц (вы указали сами)"
              value={formatMoney(Math.round(base))}
            />
          ) : (
            <>
              <Line
                label="Обычные траты в месяц (в среднем)"
                value={formatMoney(Math.round(ordinaryMonthly))}
              />
              <Line
                label="Платежи по кредитам и долгам"
                value={formatMoney(Math.round(debts.monthly))}
              />
              <Line label="Итого нужно в месяц" value={formatMoney(Math.round(base))} bold />
            </>
          )}
          <Line
            label={
              fromSchedule
                ? 'Доход в месяц (по графику зарплаты)'
                : 'Доход в месяц (по записанным доходам)'
            }
            value={formatMoney(Math.round(income))}
          />
          <Line label="Остаётся после расходов" value={formatMoney(Math.round(free))} bold />
          <Line
            label={`Цель подушки (${months} ${plural(months, 'месяц', 'месяца', 'месяцев')})`}
            value={formatMoney(Math.round(target))}
            bold
          />
        </div>
        {debts.count > 0 && (
          <p className="text-xs sb-muted">
            Из-за кредитов мы советуем запас побольше: 6 месяцев вместо 3.
          </p>
        )}
      </section>

      {/* Настройки */}
      <section data-section="cushion" className={`${card} space-y-4`}>
        <CardHead icon="target" title="Настроить расчёт" />

        <div>
          <p className="mb-1.5 text-sm font-semibold">На сколько месяцев нужна подушка</p>
          <div className="flex flex-wrap gap-2">
            {[null, 3, 6, 9, 12].map((m) => (
              <button
                key={String(m)}
                type="button"
                onClick={() => setMonthsSel(m)}
                className={monthsSel === m ? `${btnPrimary} sb-btn-sm` : btnSmall}
              >
                {m === null ? `Само (${defaultMonths})` : m}
              </button>
            ))}
          </div>
        </div>

        <Field label="Свои расходы в месяц, ₽ (необязательно)">
          <input
            className={inputClass}
            inputMode="decimal"
            value={expInput}
            onChange={(e) => setExpInput(e.target.value)}
            placeholder="Оставьте пустым, чтобы считать автоматически"
          />
          <span className="mt-1 block text-xs sb-muted">
            Вместе с кредитами: сколько вам нужно на жизнь в месяц. Подойдёт, пока записей мало.
          </span>
        </Field>

        <button
          type="button"
          className={btnPrimary}
          disabled={saveSettings.isPending}
          onClick={() => saveSettings.mutate()}
        >
          {saveSettings.isPending ? 'Сохраняем…' : 'Сохранить настройки'}
        </button>
      </section>

      {/* Какие счета считаются подушкой */}
      {wallets.length > 0 && (
        <section data-section="cushion" className={`${card} space-y-3`}>
          <CardHead
            icon="wallet"
            title="Какие счета — это подушка"
            hint="Не отмечайте счета, которые тратите каждый день"
          />
          <ul className="space-y-2">
            {wallets.map((w) => (
              <li key={w.id} className="sb-row flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-semibold">{w.name}</span>
                <button
                  type="button"
                  disabled={toggleCushion.isPending}
                  onClick={() => toggleCushion.mutate(w)}
                  className={`shrink-0 ${w.is_cushion ? `${btnPrimary} sb-btn-sm` : btnSmall}`}
                >
                  {w.is_cushion && <Icon name="check" className="h-4 w-4" strokeWidth={3} />}
                  {w.is_cushion ? 'Это подушка' : 'Сделать подушкой'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div
      className="flex items-baseline justify-between gap-3 border-b py-2 text-sm last:border-0"
      style={{ borderColor: 'var(--line)' }}
    >
      <span className="sb-muted">{label}</span>
      <span className={bold ? 'font-bold' : 'font-semibold'}>{value}</span>
    </div>
  )
}