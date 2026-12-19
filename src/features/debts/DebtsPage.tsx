import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useWallets, type Wallet } from '../wallets/useWallets'
import { useDebtPayments, useDebts } from './hooks'
import {
  KIND_LABELS,
  calcBalance,
  estimatePayoff,
  holidayAccruedInterest,
  isOnHoliday,
  isPaidInMonth,
  nextDue,
  type Debt,
  type DebtKind,
  type DebtPayment,
} from './debtMath'
import { daysBetween } from '../pay/payDates'
import { btnGhost, btnPrimary, btnSmall, card, inputClass, rowClass } from '../../components/ui'
import Icon from '../../components/Icon'
import { CardHead, PageTitle, Tile } from '../../components/blocks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'


const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)


function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{text}</span>
      {children}
    </label>
  )
}


function ErrorBox({ text }: { text: string }) {
  return <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{text}</p>
}


function rateText(r: number | null): string {
  if (r == null) return 'ставка не указана'
  if (r === 0) return 'без процентов'
  return `${String(r).replace('.', ',')}% годовых`
}


function monthsBetween(fromKey: string, toKey: string): number {
  const y1 = Number(fromKey.slice(0, 4))
  const m1 = Number(fromKey.slice(5, 7))
  const y2 = Number(toKey.slice(0, 4))
  const m2 = Number(toKey.slice(5, 7))
  return Math.max((y2 - y1) * 12 + (m2 - m1), 0)
}


async function refreshAll(qc: ReturnType<typeof useQueryClient>) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['debts'] }),
    qc.invalidateQueries({ queryKey: ['transactions'] }),
    qc.invalidateQueries({ queryKey: ['wallets'] }),
    qc.invalidateQueries({ queryKey: ['calendar'] }),
  ])
}


/* ---------- Форма долга ---------- */


function DebtForm({
  spaceId,
  initial,
  onDone,
  embedded = false,
}: {
  spaceId: string
  initial: Debt | null
  onDone: () => void
  embedded?: boolean
}) {
  const qc = useQueryClient()
  const [name, setName] = useState(initial?.name ?? '')
  const [kind, setKind] = useState<DebtKind>(initial?.kind ?? 'loan')
  const [balance, setBalance] = useState('')
  const [rate, setRate] = useState(
    initial?.interest_rate != null ? String(initial.interest_rate).replace('.', ',') : '',
  )
  const [payment, setPayment] = useState(
    initial?.monthly_payment != null ? String(initial.monthly_payment) : '',
  )
  const [day, setDay] = useState(initial?.payment_day != null ? String(initial.payment_day) : '')
  const [endDate, setEndDate] = useState(initial?.end_date ?? '')
  const [error, setError] = useState('')


  const save = useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      if (initial) {
        const { error } = await supabase.from('debts').update(row).eq('id', initial.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('debts').insert({ space_id: spaceId, ...row })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await refreshAll(qc)
      onDone()
    },
    onError: (e) => setError(e.message),
  })


  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('Введите название, например «Кредит Сбербанк»')
      return
    }


    let total = 0
    if (!initial) {
      total = parseAmount(balance)
      if (!Number.isFinite(total) || total <= 0) {
        setError('Введите, сколько осталось выплатить (больше нуля)')
        return
      }
    }


    let rateValue: number | null = null
    if (rate.trim()) {
      rateValue = parseAmount(rate)
      if (!Number.isFinite(rateValue) || rateValue < 0 || rateValue > 100) {
        setError('Ставка должна быть от 0 до 100. Или оставьте поле пустым.')
        return
      }
    }


    let paymentValue: number | null = null
    if (payment.trim()) {
      paymentValue = parseAmount(payment)
      if (!Number.isFinite(paymentValue) || paymentValue <= 0) {
        setError('Платёж должен быть больше нуля. Или оставьте поле пустым.')
        return
      }
      if (!day) {
        setError('Выберите день месяца, когда нужно платить')
        return
      }
    }


    save.mutate({
      name: name.trim(),
      kind,
      interest_rate: rateValue,
      monthly_payment: paymentValue,
      payment_day: day ? Number(day) : null,
      end_date: endDate || null,
      ...(initial
        ? {}
        : {
            total_amount: total,
            balance_date: today(),
            balance_at: new Date().toISOString(),
          }),
    })
  }


  return (
    <form
      onSubmit={handleSubmit}
      data-section="debts"
      className={embedded ? 'space-y-3' : `${card} space-y-3`}
    >
      <h2 className="font-serif text-xl font-bold">
        {initial ? 'Изменить долг' : 'Новый долг или кредит'}
      </h2>


      <Label text="Название">
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Например: Кредит Сбербанк"
        />
      </Label>


      <Label text="Что это">
        <select
          className={inputClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as DebtKind)}
        >
          {(Object.keys(KIND_LABELS) as DebtKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </Label>


      {kind === 'credit_card' && (
        <p className="sb-muted text-sm">
          Покупки по карте приложение не видит. Раз в месяц нажимайте «Сверить с банком» и вводите
          остаток из приложения банка.
        </p>
      )}


      {!initial && (
        <Label text="Сколько осталось выплатить, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Остаток из приложения банка"
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
          />
        </Label>
      )}


      <Label text="Процентная ставка, % годовых (необязательно)">
        <input
          className={inputClass}
          inputMode="decimal"
          placeholder="Например: 18,5. Для рассрочки 0"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
      </Label>
      <p className="sb-muted -mt-1 text-xs">
        Если не знаете ставку, оставьте пустым. Тогда платежи просто вычитаются из остатка.
      </p>


      <div className="grid gap-3 sm:grid-cols-2">
        <Label text="Платёж в месяц, ₽ (необязательно)">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="Например: 15000"
            value={payment}
            onChange={(e) => setPayment(e.target.value)}
          />
        </Label>
        <Label text="Платить какого числа">
          <select className={inputClass} value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">Не указывать</option>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}-го числа
              </option>
            ))}
          </select>
        </Label>
      </div>


      <Label text="Последний платёж по договору (необязательно)">
        <input
          type="date"
          className={inputClass}
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
        />
      </Label>


      {error && <ErrorBox text={error} />}


      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={save.isPending} className={btnPrimary}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
        <button type="button" onClick={onDone} className={btnGhost}>
          Отмена
        </button>
      </div>
    </form>
  )
}


/* ---------- Карточка долга ---------- */


function DebtCard({
  debt,
  payments,
  wallets,
  categoryId,
}: {
  debt: Debt
  payments: DebtPayment[]
  wallets: Wallet[]
  categoryId: string | null
}) {
  const qc = useQueryClient()
  const todayKey = today()
  const now = new Date()


  const [mode, setMode] = useState<null | 'pay' | 'reconcile' | 'edit' | 'holiday'>(null)
  const [walletId, setWalletId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayKey)
  const [holidayDate, setHolidayDate] = useState('')
  const [holidayInterest, setHolidayInterest] = useState(true)
  const [error, setError] = useState('')


  const mine = payments.filter((p) => p.debt_id === debt.id)
  const { balance, lastDate } = calcBalance(debt, mine)
  const onHoliday = isOnHoliday(debt, todayKey)
  const holidayShift =
    onHoliday && debt.holiday_until ? monthsBetween(todayKey, debt.holiday_until) : 0
  const accrued = holidayAccruedInterest(debt, balance, todayKey, lastDate)
  const payoff = estimatePayoff(balance, debt.interest_rate, debt.monthly_payment)
  const due = debt.payment_day != null ? nextDue(debt, mine, todayKey) : null
  const paidNow =
    debt.payment_day != null &&
    isPaidInMonth(debt.id, now.getFullYear(), now.getMonth(), mine)
  const lastPayments = [...mine].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
  const wId = wallets.find((w) => w.id === walletId)?.id ?? wallets[0]?.id ?? ''


  function openMode(next: 'pay' | 'reconcile' | 'edit' | 'holiday') {
    setError('')
    if (mode === next) {
      setMode(null)
      return
    }
    if (next === 'pay') {
      setAmount(debt.monthly_payment != null ? String(debt.monthly_payment) : '')
      setDate(todayKey)
    }
    if (next === 'reconcile') setAmount('')
    if (next === 'holiday') {
      setHolidayDate(onHoliday ? (debt.holiday_until ?? '') : '')
      setHolidayInterest(debt.holiday_interest !== false)
    }
    setMode(next)
  }


  const pay = useMutation({
    mutationFn: async (value: number) => {
      const { error } = await supabase.from('transactions').insert({
        space_id: debt.space_id,
        type: 'expense',
        wallet_id: wId,
        amount: value,
        date,
        category_id: categoryId,
        debt_id: debt.id,
        note: `Платёж: ${debt.name}`,
      })
      if (error) throw error


      const after = calcBalance(debt, [
        ...mine,
        {
          id: 'new',
          debt_id: debt.id,
          date,
          amount: value,
          wallet_id: wId,
          created_at: new Date().toISOString(),
        },
      ]).balance
      if (after <= 0.005) {
        const { error: e2 } = await supabase
          .from('debts')
          .update({ is_closed: true })
          .eq('id', debt.id)
        if (e2) throw e2
      }
    },
    onSuccess: async () => {
      await refreshAll(qc)
      setMode(null)
      setAmount('')
    },
    onError: (e) => setError(e.message),
  })


  const reconcile = useMutation({
    mutationFn: async (value: number) => {
      const { error } = await supabase
        .from('debts')
        .update({
          total_amount: value,
          balance_date: todayKey,
          balance_at: new Date().toISOString(),
          is_closed: value <= 0.005,
        })
        .eq('id', debt.id)
      if (error) throw error
    },
    onSuccess: async () => {
      await refreshAll(qc)
      setMode(null)
      setAmount('')
    },
    onError: (e) => setError(e.message),
  })


  const holiday = useMutation({
    mutationFn: async (row: { holiday_until: string | null; holiday_interest: boolean }) => {
      const { error } = await supabase.from('debts').update(row).eq('id', debt.id)
      if (error) throw error
    },
    onSuccess: async () => {
      await refreshAll(qc)
      setMode(null)
    },
    onError: (e) => setError(e.message),
  })


  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('debts').delete().eq('id', debt.id)
      if (error) throw error
    },
    onSuccess: () => refreshAll(qc),
    onError: (e) => alert('Не получилось удалить: ' + e.message),
  })


  function handlePay(e: FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Введите сумму больше нуля')
      return
    }
    if (!wId) {
      setError('Выберите кошелёк')
      return
    }
    if (!date) {
      setError('Выберите дату')
      return
    }
    pay.mutate(value)
  }


  function handleReconcile(e: FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value < 0) {
      setError('Введите остаток (0, если долг выплачен)')
      return
    }
    reconcile.mutate(value)
  }


  function handleHoliday(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!holidayDate) {
      setError('Выберите дату, с которой платежи возобновятся')
      return
    }
    if (holidayDate <= todayKey) {
      setError('Дата должна быть в будущем')
      return
    }
    holiday.mutate({ holiday_until: holidayDate, holiday_interest: holidayInterest })
  }


  function cancelHoliday() {
    setError('')
    holiday.mutate({ holiday_until: null, holiday_interest: true })
  }


  function handleDelete() {
    if (
      confirm(
        `Удалить «${debt.name}»?\n\nУже записанные платежи останутся в «Расходах и доходах», но перестанут быть связаны с этим долгом.`,
      )
    ) {
      remove.mutate()
    }
  }


  // примерное деление платежа на проценты и долг
  const payValue = parseAmount(amount)
  const rate = debt.interest_rate ?? 0
  let preview = ''
  if (mode === 'pay' && rate > 0 && Number.isFinite(payValue) && payValue > 0) {
    const days = Math.max(daysBetween(lastDate, date || todayKey), 0)
    const interest = Math.min((balance * rate * days) / 100 / 365, payValue)
    preview = `Примерно ${formatMoney(Math.round(interest))} из этой суммы пойдёт на проценты, а ${formatMoney(Math.round(payValue - interest))} уменьшит долг.`
  }


  const panel = 'sb-plate space-y-3 rounded-2xl p-3'


  return (
    <section data-section="debts" className={`${card} space-y-3`}>
      <CardHead
        icon="bank"
        title={debt.name}
        hint={`${KIND_LABELS[debt.kind]} · ${rateText(debt.interest_rate)}`}
      />


      <div className="sb-plate rounded-2xl p-3">
        <p className="sb-muted text-sm">Осталось выплатить</p>
        <p className="font-serif text-3xl font-bold">{formatMoney(balance)}</p>
        <p className="sb-muted mt-1 text-xs">
          Это основной долг без начисленных на сегодня процентов. Расчёт приблизительный: если
          расходится с банком, нажмите «Сверить с банком».
        </p>
      </div>


      {onHoliday && debt.holiday_until && (
        <div className="sb-alert space-y-1 rounded-2xl p-3 text-sm">
          <p className="font-semibold">Кредитные каникулы</p>
          <p>
            Платить не нужно. Первый платёж после каникул: <b>{formatDate(debt.holiday_until)}</b>.
          </p>
          {debt.holiday_interest === false ? (
            <p>Проценты на каникулах не начисляются.</p>
          ) : accrued > 0 ? (
            <p>
              Проценты начисляются: к сегодняшнему дню набежало около{' '}
              <b>{formatMoney(Math.round(accrued))}</b>. Банк потребует их позже, это приблизительная
              оценка.
            </p>
          ) : (
            <p>Проценты на каникулах начисляются.</p>
          )}
        </div>
      )}


      {debt.monthly_payment != null && (
        <p className="text-sm">
          Платёж: <b>{formatMoney(debt.monthly_payment)}</b>
          {debt.payment_day != null && ` · ${debt.payment_day}-го числа каждого месяца`}
        </p>
      )}
      {debt.monthly_payment == null && debt.payment_day != null && (
        <p className="text-sm">Платить {debt.payment_day}-го числа каждого месяца</p>
      )}


      {!onHoliday && paidNow && (
        <p className="text-sm font-semibold text-emerald-700">✓ За этот месяц уже оплачено</p>
      )}
      {!onHoliday && due && due.status === 'overdue' && (
        <p className="text-sm font-semibold text-rose-700">
          Платёж просрочен: нужно было оплатить {formatDate(due.date)}
        </p>
      )}
      {!onHoliday && due && due.status === 'upcoming' && (
        <p className="sb-ink-accent text-sm font-semibold">
          Ближайший платёж: {formatDate(due.date)}
        </p>
      )}


      {payoff === 'never' && (
        <p className="text-sm text-rose-700">
          Ежемесячный платёж меньше начисляемых процентов, поэтому долг не уменьшается. Проверьте
          сумму платежа и ставку.
        </p>
      )}
      {payoff && payoff !== 'never' && (
        <p className="text-sm">
          Если платить {formatMoney(debt.monthly_payment ?? 0)} в месяц, долг закончится примерно
          в{' '}
          {new Date(now.getFullYear(), now.getMonth() + payoff.months + holidayShift, 1)
            .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
            .replace(' г.', '')}{' '}
          (платежей: {payoff.months}
          {holidayShift > 0 ? ', с учётом каникул' : ''}).
          {payoff.interest > 0 &&
            ` Проценты за это время: около ${formatMoney(Math.round(payoff.interest))}.`}
        </p>
      )}
      {debt.end_date && (
        <p className="sb-muted text-sm">
          По договору последний платёж: {formatDate(debt.end_date)}
        </p>
      )}


      {lastPayments.length > 0 && (
        <div>
          <p className="sb-muted mb-1 text-xs font-semibold uppercase tracking-wide">
            Последние платежи
          </p>
          <ul className="text-sm">
            {lastPayments.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-0.5">
                <span>{formatDate(p.date)}</span>
                <span className="font-semibold">−{formatMoney(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}


      <div className="flex flex-wrap gap-2">
        <button onClick={() => openMode('pay')} className={`${btnPrimary} sb-btn-sm`}>
          {mode === 'pay' ? 'Закрыть' : '+ Оплатить'}
        </button>
        <button onClick={() => openMode('holiday')} className={btnSmall}>
          {mode === 'holiday' ? 'Закрыть' : 'Кредитные каникулы'}
        </button>
        <button onClick={() => openMode('reconcile')} className={btnSmall}>
          {mode === 'reconcile' ? 'Закрыть' : 'Сверить с банком'}
        </button>
        <button onClick={() => openMode('edit')} className={btnSmall}>
          {mode === 'edit' ? 'Закрыть' : 'Изменить'}
        </button>
        <button onClick={handleDelete} className={btnSmall}>
          Удалить
        </button>
      </div>


      {mode === 'pay' &&
        (wallets.length === 0 ? (
          <p className={`${panel} text-sm`}>
            Чтобы записать платёж, сначала{' '}
            <Link to="/wallets" className="sb-link font-semibold underline">
              добавьте кошелёк
            </Link>
            .
          </p>
        ) : (
          <form onSubmit={handlePay} className={panel}>
            <Label text="Сколько заплатили, ₽">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Например: 15000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Label text="С какого кошелька">
                <select
                  className={inputClass}
                  value={wId}
                  onChange={(e) => setWalletId(e.target.value)}
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({formatMoney(w.balance)})
                    </option>
                  ))}
                </select>
              </Label>
              <Label text="Дата платежа">
                <input
                  type="date"
                  className={inputClass}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Label>
            </div>
            {preview && <p className="text-sm">{preview}</p>}
            {error && <ErrorBox text={error} />}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pay.isPending} className={btnPrimary}>
                {pay.isPending ? 'Записываем…' : 'Записать платёж'}
              </button>
              <button type="button" onClick={() => setMode(null)} className={btnGhost}>
                Отмена
              </button>
            </div>
          </form>
        ))}


      {mode === 'holiday' && (
        <form onSubmit={handleHoliday} className={panel}>
          <p className="text-sm">
            Если банк дал кредитные каникулы, укажите дату, с которой платежи снова нужно вносить.
            До этой даты платёж не будет показываться в календаре и на главной.
          </p>
          <Label text="Платежи возобновятся с даты">
            <input
              type="date"
              min={todayKey}
              className={inputClass}
              value={holidayDate}
              onChange={(e) => setHolidayDate(e.target.value)}
            />
          </Label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0"
              checked={holidayInterest}
              onChange={(e) => setHolidayInterest(e.target.checked)}
            />
            <span>
              Проценты в это время начисляются
              <span className="sb-muted block text-xs">
                Если не уверены, посмотрите договор или спросите в банке.
              </span>
            </span>
          </label>
          {error && <ErrorBox text={error} />}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={holiday.isPending} className={btnPrimary}>
              {holiday.isPending ? 'Сохраняем…' : 'Сохранить'}
            </button>
            {onHoliday && (
              <button
                type="button"
                onClick={cancelHoliday}
                disabled={holiday.isPending}
                className={btnGhost}
              >
                Отменить каникулы
              </button>
            )}
            <button type="button" onClick={() => setMode(null)} className={btnGhost}>
              Закрыть
            </button>
          </div>
        </form>
      )}


      {mode === 'reconcile' && (
        <form onSubmit={handleReconcile} className={panel}>
          <p className="text-sm">
            Откройте приложение банка и введите остаток долга оттуда. Дальше расчёт пойдёт от этого
            числа. Если долг выплачен полностью, введите 0.
          </p>
          <Label text="Остаток по данным банка, ₽">
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="Например: 250000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Label>
          {error && <ErrorBox text={error} />}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={reconcile.isPending} className={btnPrimary}>
              {reconcile.isPending ? 'Сохраняем…' : 'Сохранить остаток'}
            </button>
            <button type="button" onClick={() => setMode(null)} className={btnGhost}>
              Отмена
            </button>
          </div>
        </form>
      )}


      {mode === 'edit' && (
        <div className="sb-plate rounded-2xl p-3">
          <DebtForm
            spaceId={debt.space_id}
            initial={debt}
            embedded
            onDone={() => setMode(null)}
          />
        </div>
      )}
    </section>
  )
}


/* ---------- Погашенный долг ---------- */


function ClosedRow({ debt }: { debt: Debt }) {
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('debts').delete().eq('id', debt.id)
      if (error) throw error
    },
    onSuccess: () => refreshAll(qc),
    onError: (e) => alert('Не получилось удалить: ' + e.message),
  })


  return (
    <li className={`${rowClass} flex items-center justify-between gap-3`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="sb-chip sb-chip-sm">
          <Icon name="check" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{debt.name}</p>
          <p className="text-xs text-emerald-700">Погашен</p>
        </div>
      </div>
      <button
        onClick={() => {
          if (confirm(`Удалить «${debt.name}» из списка погашенных?`)) remove.mutate()
        }}
        className={btnSmall}
      >
        Удалить
      </button>
    </li>
  )
}


/* ---------- Страница ---------- */


function DebtsContent() {
  const { space } = useSpace()
  const { data: debts = [], isLoading, error } = useDebts(space.id)
  const { data: payments = [] } = useDebtPayments(space.id)
  const { data: allWallets = [] } = useWallets(space.id)
  const wallets = allWallets.filter((w) => !w.archived)
  const [showForm, setShowForm] = useState(false)
  const todayKey = today()


  const { data: categoryId = null } = useQuery({
    queryKey: ['debt-category'],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name')
        .eq('type', 'expense')
      if (error) return null
      const rows = (data ?? []) as { id: string; name: string }[]
      return rows.find((c) => /кредит|долг/i.test(c.name))?.id ?? null
    },
  })


  const rows = debts.map((d) => ({ debt: d, balance: calcBalance(d, payments).balance }))
  const active = rows.filter((r) => !r.debt.is_closed && r.balance > 0.005)
  const closed = rows.filter((r) => r.debt.is_closed || r.balance <= 0.005)
  const totalDebt = active.reduce((s, r) => s + r.balance, 0)
  const onHolidayCount = active.filter((r) => isOnHoliday(r.debt, todayKey)).length
  const monthly = active.reduce(
    (s, r) => s + (isOnHoliday(r.debt, todayKey) ? 0 : (r.debt.monthly_payment ?? 0)),
    0,
  )


  const formOpen = showForm || (!isLoading && !error && debts.length === 0)


  return (
    <div className="space-y-4">
      <PageTitle
        title="Долги и кредиты"
        hint={`${space.type === 'shared' ? 'Общий бюджет' : 'Личное'}: ${space.name}. Платежи отмечаются в календаре и на главной.`}
      />


      {active.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Tile icon="bank" value={formatMoney(totalDebt)} label="Осталось выплатить" color="pink" />
          <Tile
            icon="calendar"
            value={formatMoney(monthly)}
            label="Платежей в месяц"
            color="cream"
          />
          <Tile
            icon="receipt"
            value={String(active.length)}
            label="Долгов и кредитов"
            color="lavender"
          />
          <Tile icon="clock" value={String(onHolidayCount)} label="На каникулах" color="mint" />
        </div>
      )}


      {!formOpen && (
        <button onClick={() => setShowForm(true)} className={`${btnPrimary} w-full sm:w-auto`}>
          + Добавить долг или кредит
        </button>
      )}


      {formOpen && (
        <DebtForm spaceId={space.id} initial={null} onDone={() => setShowForm(false)} />
      )}


      {isLoading && <p className="sb-muted text-sm">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${(error as Error).message}`} />}


      {active.map((r) => (
        <DebtCard
          key={r.debt.id}
          debt={r.debt}
          payments={payments}
          wallets={wallets}
          categoryId={categoryId}
        />
      ))}


      {closed.length > 0 && (
        <section data-section="debts" className={`${card} space-y-3`}>
          <CardHead icon="check" title="Погашенные" />
          <ul className="space-y-2">
            {closed.map((r) => (
              <ClosedRow key={r.debt.id} debt={r.debt} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}


export default function DebtsPage() {
  const { space } = useSpace()
  return <DebtsContent key={space.id} />
}