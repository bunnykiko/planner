import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { usePaySchedules } from './hooks'
import {
  WEEKDAY_NAMES,
  daysBetween,
  daysUntilText,
  describeSchedule,
  nextPayDate,
  type PayKind,
  type PaySchedule,
} from './payDates'
import { btnGhost, btnPrimary, card, inputClass } from '../../components/ui'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'

const KIND_OPTIONS: { value: PayKind; label: string }[] = [
  { value: 'monthly', label: 'Раз в месяц' },
  { value: 'twice_monthly', label: 'Два раза в месяц (аванс и зарплата)' },
  { value: 'weekly', label: 'Раз в неделю' },
  { value: 'irregular', label: 'Подработки (без графика)' },
]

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

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

/* ---------- Форма ---------- */

function PayForm({
  spaceId,
  initial,
  onDone,
}: {
  spaceId: string
  initial: PaySchedule | null
  onDone: () => void
}) {
  const qc = useQueryClient()
  const [title, setTitle] = useState(initial?.title ?? 'Зарплата')
  const [kind, setKind] = useState<PayKind>(initial?.kind ?? 'monthly')
  const [weekday, setWeekday] = useState(String(initial?.weekday ?? 5))
  const [day1, setDay1] = useState(String(initial?.day_of_month ?? 10))
  const [day2, setDay2] = useState(String(initial?.day_of_month_2 ?? 25))
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '')
  const [amount2, setAmount2] = useState(
    initial?.amount_2 != null ? String(initial.amount_2) : '',
  )
  const [error, setError] = useState('')

  const save = useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      if (initial) {
        const { error } = await supabase.from('pay_schedules').update(row).eq('id', initial.id)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('pay_schedules')
          .insert({ space_id: spaceId, ...row })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['pay-schedules', spaceId] })
      onDone()
    },
    onError: (e) => setError(e.message),
  })

  function readAmount(text: string): number | null | 'bad' {
    if (!text.trim()) return null
    const v = parseAmount(text)
    if (!Number.isFinite(v) || v <= 0) return 'bad'
    return v
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!title.trim()) {
      setError('Введите название, например «Зарплата»')
      return
    }

    let a1: number | null = null
    let a2: number | null = null
    if (kind !== 'irregular') {
      const r1 = readAmount(amount)
      if (r1 === 'bad') {
        setError('Сумма должна быть больше нуля. Или оставьте поле пустым.')
        return
      }
      a1 = r1
    }
    if (kind === 'twice_monthly') {
      const r2 = readAmount(amount2)
      if (r2 === 'bad') {
        setError('Сумма должна быть больше нуля. Или оставьте поле пустым.')
        return
      }
      a2 = r2
      if (day1 === day2) {
        setError('Выберите два разных числа месяца')
        return
      }
    }

    save.mutate({
      title: title.trim(),
      kind,
      weekday: kind === 'weekly' ? Number(weekday) : null,
      day_of_month: kind === 'monthly' || kind === 'twice_monthly' ? Number(day1) : null,
      day_of_month_2: kind === 'twice_monthly' ? Number(day2) : null,
      amount: a1,
      amount_2: a2,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl bg-slate-50 p-4">
      <h3 className="text-xl font-bold text-slate-900">
        {initial ? 'Изменить выплату' : 'Новая выплата'}
      </h3>

      <Label text="Название">
        <input
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Например: Зарплата"
        />
      </Label>

      <Label text="Как часто вы получаете деньги">
        <select
          className={inputClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as PayKind)}
        >
          {KIND_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Label>

      {kind === 'weekly' && (
        <Label text="В какой день недели">
          <select
            className={inputClass}
            value={weekday}
            onChange={(e) => setWeekday(e.target.value)}
          >
            {WEEKDAY_NAMES.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
        </Label>
      )}

      {kind === 'monthly' && (
        <Label text="Какого числа">
          <select className={inputClass} value={day1} onChange={(e) => setDay1(e.target.value)}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Label>
      )}

      {kind === 'twice_monthly' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Label text="Первая выплата (аванс), число">
            <select className={inputClass} value={day1} onChange={(e) => setDay1(e.target.value)}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </Label>
          <Label text="Вторая выплата (зарплата), число">
            <select className={inputClass} value={day2} onChange={(e) => setDay2(e.target.value)}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </Label>
        </div>
      )}

      {(kind === 'monthly' || kind === 'twice_monthly') && (
        <p className="text-sm text-slate-600">
          Если в каком-то месяце нет такого числа (например, 31-го в феврале), выплата будет
          отмечена в последний день месяца.
        </p>
      )}

      {kind !== 'irregular' && (
        <div className={kind === 'twice_monthly' ? 'grid gap-4 sm:grid-cols-2' : ''}>
          <Label
            text={
              kind === 'twice_monthly'
                ? 'Сумма первой выплаты, ₽ (необязательно)'
                : 'Сумма, ₽ (необязательно)'
            }
          >
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="Например: 50000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Label>
          {kind === 'twice_monthly' && (
            <Label text="Сумма второй выплаты, ₽ (необязательно)">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Например: 30000"
                value={amount2}
                onChange={(e) => setAmount2(e.target.value)}
              />
            </Label>
          )}
        </div>
      )}

      {kind === 'irregular' && (
        <p className="text-sm text-slate-600">
          Для подработок даты не нужны. Когда получите деньги, запишите их как доход в разделе
          «Расходы и доходы».
        </p>
      )}

      {error && <ErrorBox text={error} />}

      <div className="flex flex-col gap-2 sm:flex-row">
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

/* ---------- Блок со списком ---------- */

export default function PaySettings({ spaceId }: { spaceId: string }) {
  const qc = useQueryClient()
  const { data: schedules = [], isLoading, error } = usePaySchedules(spaceId)
  // null — ничего не открыто, 'new' — новая, иначе id редактируемой
  const [editing, setEditing] = useState<null | 'new' | string>(null)

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('pay_schedules').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pay-schedules', spaceId] }),
    onError: (e) => alert('Не получилось удалить: ' + e.message),
  })

  function handleDelete(s: PaySchedule) {
    if (confirm(`Удалить «${s.title}» из графика?\n\nУже записанные доходы останутся на месте.`)) {
      remove.mutate(s.id)
    }
  }

  const todayKey = today()

  return (
    <div className={`${card} space-y-4`}>
      <div>
        <h2 className="text-xl font-bold text-slate-900">💼 Зарплата и график доходов</h2>
        <p className="mt-1 text-base text-slate-600">
          Укажите, когда вам платят, и эти дни отметятся в календаре. Это видите только вы.
        </p>
      </div>

      {isLoading && <p className="text-base text-slate-600">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${(error as Error).message}`} />}

      {!isLoading && schedules.length === 0 && editing !== 'new' && (
        <p className="text-base text-slate-700">Пока ничего не настроено.</p>
      )}

      <ul className="space-y-3">
        {schedules.map((s) => {
          if (editing === s.id) {
            return (
              <li key={s.id}>
                <PayForm
                  key={s.id}
                  spaceId={spaceId}
                  initial={s}
                  onDone={() => setEditing(null)}
                />
              </li>
            )
          }
          const next = nextPayDate([s], todayKey)
          return (
            <li key={s.id} className="rounded-2xl border-2 border-slate-200 p-4">
              <p className="text-lg font-semibold text-slate-900">{s.title}</p>
              <p className="text-base text-slate-700">{describeSchedule(s)}</p>
              {s.kind !== 'irregular' && (s.amount != null || s.amount_2 != null) && (
                <p className="text-base text-slate-700">
                  {s.amount != null && formatMoney(Number(s.amount))}
                  {s.kind === 'twice_monthly' &&
                    s.amount_2 != null &&
                    ` и ${formatMoney(Number(s.amount_2))}`}
                </p>
              )}
              {s.kind !== 'irregular' && (
                <p className="mt-1 text-base font-medium text-indigo-700">
                  {next
                    ? `Ближайшая: ${formatDate(next.date)} (${daysUntilText(daysBetween(todayKey, next.date))})`
                    : 'Ближайшая дата не найдена'}
                </p>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
                <button onClick={() => setEditing(s.id)} className={btnGhost}>
                  Изменить
                </button>
                <button onClick={() => handleDelete(s)} className={btnGhost}>
                  Удалить
                </button>
              </div>
            </li>
          )
        })}
      </ul>

      {editing === 'new' ? (
        <PayForm spaceId={spaceId} initial={null} onDone={() => setEditing(null)} />
      ) : (
        <button onClick={() => setEditing('new')} className={`${btnPrimary} w-full sm:w-auto`}>
          + Добавить выплату
        </button>
      )}
    </div>
  )
}