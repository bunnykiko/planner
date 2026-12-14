import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { useSpace } from '../spaces/useSpace'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'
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
  if (!space) return <p className="text-slate-600">Загрузка…</p>

  const loading =
    walletsQ.isLoading || statsQ.isLoading || debtsQ.isLoading || payQ.isLoading

  const stats = statsQ.data ?? { expense: 0, income: 0, dataDays: 0 }
  const debts = debtsQ.data ?? { count: 0, monthly: 0 }
  const window = Math.max(30, Math.min(90, stats.dataDays))
  const ordinaryMonthly = (stats.expense * 30) / window
  const recordedIncomeMonthly = (stats.income * 30) / window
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

  if (loading) return <p className="text-slate-600">Считаем…</p>

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">🛟 Подушка безопасности</h1>
        <p className="mt-1 text-slate-600">
          Запас денег на трудные времена: потеря работы, болезнь, срочный ремонт.
        </p>
      </div>

      {message && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          ⚠️ {message}
        </div>
      )}

      {/* Нет счёта подушки */}
      {cushionWallets.length === 0 && (
        <div className={`${card} space-y-4 p-5`}>
          <h2 className="text-lg font-semibold text-slate-800">С чего начать</h2>
          <p className="text-slate-700">
            Подушке нужен отдельный счёт. Создайте новый или выберите из уже существующих.
          </p>
          <button
            type="button"
            className={btnPrimary}
            disabled={createCushion.isPending}
            onClick={() => createCushion.mutate()}
          >
            + Создать счёт «Подушка безопасности»
          </button>
        </div>
      )}

      {/* Накоплено и цель */}
      {cushionWallets.length > 0 && (
        <div className={`${card} space-y-3 p-5`}>
          <h2 className="text-lg font-semibold text-slate-800">Сколько уже накоплено</h2>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-3xl font-bold text-slate-800">{formatMoney(current)}</span>
            {base > 0 && (
              <span className="text-slate-600">из {formatMoney(Math.round(target))}</span>
            )}
          </div>
          {base > 0 && (
            <>
              <div className="h-4 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-indigo-600"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="text-slate-700">
                Сейчас этого хватит примерно на{' '}
                <b>{coverage < 0.1 ? 'меньше недели' : `${coverage.toFixed(1).replace('.', ',')} мес.`}</b>{' '}
                обычной жизни. Цель: <b>{months} {plural(months, 'месяц', 'месяца', 'месяцев')}</b>.
              </p>
              {gap === 0 && (
                <p className="rounded-xl bg-emerald-50 px-4 py-3 font-medium text-emerald-800">
                  🎉 Подушка собрана! Теперь можно просто поддерживать её.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Сколько откладывать */}
      {cushionWallets.length > 0 && gap > 0 && (
        <div className={`${card} space-y-4 p-5`}>
          <h2 className="text-lg font-semibold text-slate-800">Сколько откладывать в месяц</h2>

          {base <= 0 && (
            <p className="text-slate-700">
              Пока мало данных о расходах. Записывайте траты в разделе «Расходы и доходы» или
              укажите свою сумму расходов в настройках ниже.
            </p>
          )}

          {base > 0 && income <= 0 && (
            <p className="text-slate-700">
              Мы не знаем ваш доход. Укажите сумму зарплаты в Календаре (внизу, «Зарплата и график
              доходов») или записывайте доходы, и мы подскажем сумму.
            </p>
          )}

          {base > 0 && income > 0 && free <= 0 && (
            <p className="text-slate-700">
              Сейчас расходы не меньше доходов, поэтому откладывать трудно. Начните с малого: даже
              300–500 ₽ в месяц уже создают запас. Когда появятся лишние деньги, подушка начнёт
              расти быстрее.
            </p>
          )}

          {options.length > 0 && (
            <>
              <p className="text-slate-700">
                После обязательных расходов у вас остаётся около <b>{formatMoney(Math.round(free))}</b> в
                месяц. Выберите, сколько из них отложить:
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {options.map((o) => {
                  const need = Math.ceil(gap / o.amount)
                  const perPay =
                    fromSchedule && sched.perPay > 0
                      ? Math.round((o.amount / sched.monthly) * sched.perPay)
                      : 0
                  return (
                    <div
                      key={o.label}
                      className={`rounded-2xl border-2 p-4 ${
                        o.label === 'Рекомендуем'
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <p className="font-semibold text-slate-800">{o.label}</p>
                      <p className="mt-1 text-2xl font-bold text-slate-800">
                        {formatMoney(o.amount)}
                      </p>
                      <p className="text-sm text-slate-600">в месяц</p>
                      {perPay > 0 && (
                        <p className="mt-1 text-sm text-slate-600">
                          примерно {formatMoney(perPay)} с каждой зарплаты
                        </p>
                      )}
                      <p className="mt-2 text-sm text-slate-700">
                        Подушка соберётся за <b>{monthsText(need)}</b>
                      </p>
                      <button
                        type="button"
                        className={`${btnGhost} mt-3 w-full`}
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
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Записей о тратах пока меньше месяца, поэтому расчёт приблизительный. Чем дольше вы
              ведёте записи, тем он точнее.
            </p>
          )}
        </div>
      )}

      {/* Пополнение */}
      {cushionWallets.length > 0 && (
        <div className={`${card} space-y-3 p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-800">Пополнить подушку</h2>
            {!showTop && (
              <button type="button" className={btnPrimary} onClick={() => openTop()}>
                + Положить деньги
              </button>
            )}
          </div>

          {showTop && (
            <div className="space-y-3">
              {otherWallets.length === 0 ? (
                <p className="text-slate-700">
                  Нет другого счёта, откуда можно перевести. Сначала добавьте его в «Мои деньги».
                </p>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1 block font-medium text-slate-700">Сумма, ₽</span>
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      value={topAmount}
                      onChange={(e) => setTopAmount(e.target.value)}
                      placeholder="Например, 3000"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-medium text-slate-700">Откуда взять</span>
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
                  </label>
                  {cushionWallets.length > 1 && (
                    <label className="block">
                      <span className="mb-1 block font-medium text-slate-700">Куда положить</span>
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
                    </label>
                  )}
                  <label className="block">
                    <span className="mb-1 block font-medium text-slate-700">Дата</span>
                    <input
                      type="date"
                      className={inputClass}
                      value={topDate}
                      onChange={(e) => setTopDate(e.target.value)}
                    />
                  </label>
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
        </div>
      )}

      {/* Как посчитали */}
      <div className={`${card} space-y-2 p-5`}>
        <h2 className="text-lg font-semibold text-slate-800">Как мы посчитали</h2>
        {useManual ? (
          <Line label="Ваши расходы в месяц (вы указали сами)" value={formatMoney(Math.round(base))} />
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
        {debts.count > 0 && (
          <p className="pt-1 text-sm text-slate-600">
            Из-за кредитов мы советуем запас побольше: 6 месяцев вместо 3.
          </p>
        )}
      </div>

      {/* Настройки */}
      <div className={`${card} space-y-4 p-5`}>
        <h2 className="text-lg font-semibold text-slate-800">Настроить расчёт</h2>

        <div>
          <p className="mb-2 font-medium text-slate-700">На сколько месяцев нужна подушка</p>
          <div className="flex flex-wrap gap-2">
            {[null, 3, 6, 9, 12].map((m) => (
              <button
                key={String(m)}
                type="button"
                onClick={() => setMonthsSel(m)}
                className={`rounded-xl border-2 px-4 py-2 font-medium ${
                  monthsSel === m
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {m === null ? `Само (${defaultMonths})` : m}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">
            Свои расходы в месяц, ₽ (необязательно)
          </span>
          <input
            className={inputClass}
            inputMode="decimal"
            value={expInput}
            onChange={(e) => setExpInput(e.target.value)}
            placeholder="Оставьте пустым, чтобы считать автоматически"
          />
          <span className="mt-1 block text-sm text-slate-500">
            Вместе с кредитами: сколько вам нужно на жизнь в месяц. Подойдёт, пока записей мало.
          </span>
        </label>

        <button
          type="button"
          className={btnPrimary}
          disabled={saveSettings.isPending}
          onClick={() => saveSettings.mutate()}
        >
          {saveSettings.isPending ? 'Сохраняем…' : 'Сохранить настройки'}
        </button>
      </div>

      {/* Какие счета считаются подушкой */}
      {wallets.length > 0 && (
        <div className={`${card} space-y-3 p-5`}>
          <h2 className="text-lg font-semibold text-slate-800">Какие счета — это подушка</h2>
          <p className="text-slate-600">
            Деньги на отмеченных счетах считаются подушкой. Не отмечайте счета, которые вы
            тратите каждый день.
          </p>
          <ul className="space-y-2">
            {wallets.map((w) => (
              <li
                key={w.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3"
              >
                <span className="font-medium text-slate-800">{w.name}</span>
                <button
                  type="button"
                  disabled={toggleCushion.isPending}
                  onClick={() => toggleCushion.mutate(w)}
                  className={`rounded-xl border-2 px-3 py-1.5 text-sm font-medium ${
                    w.is_cushion
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {w.is_cushion ? '✓ Это подушка' : 'Сделать подушкой'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0">
      <span className="text-slate-700">{label}</span>
      <span className={bold ? 'font-bold text-slate-800' : 'text-slate-800'}>{value}</span>
    </div>
  )
}