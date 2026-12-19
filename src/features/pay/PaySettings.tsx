import { useState, type FormEvent } from 'react'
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
import { btnGhost, btnPrimary, btnSmall, card, emptyBox, inputClass } from '../../components/ui'
import { Field } from '../../components/Modal'
import Icon from '../../components/Icon'
import { CardHead } from '../../components/blocks'
import { formatDate, formatMoney, parseAmount, today } from '../../lib/format'

const KIND_OPTIONS: { value: PayKind; label: string }[] = [
  { value: 'monthly', label: 'Раз в месяц' },
  { value: 'twice_monthly', label: 'Два раза в месяц (аванс и зарплата)' },
  { value: 'weekly', label: 'Раз в неделю' },
  { value: 'irregular', label: 'Подработки (без графика)' },
]

function ErrorBox({ text }: { text: string }) {
  return <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{text}</p>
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
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-2xl p-3"
      style={{ background: 'var(--soft)' }}
    >
      <h3 className="font-serif text-lg font-bold">
        {initial ? 'Изменить выплату' : 'Новая выплата'}
      </h3>

      <Field label="Название">
        <input
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Например: Зарплата"
        />
      </Field>

      <Field label="Как часто вы получаете деньги">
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
      </Field>

      {kind === 'weekly' && (
        <Field label="В какой день недели">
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
        </Field>
      )}

      {kind === 'monthly' && (
        <Field label="Какого числа">
          <select className={inputClass} value={day1} onChange={(e) => setDay1(e.target.value)}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
      )}

      {kind === 'twice_monthly' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Первая выплата (аванс), число">
            <select className={inputClass} value={day1} onChange={(e) => setDay1(e.target.value)}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Вторая выплата (зарплата), число">
            <select className={inputClass} value={day2} onChange={(e) => setDay2(e.target.value)}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {(kind === 'monthly' || kind === 'twice_monthly') && (
        <p className="text-xs sb-muted">
          Если в каком-то месяце нет такого числа (например, 31-го в феврале), выплата будет
          отмечена в последний день месяца.
        </p>
      )}

      {kind !== 'irregular' && (
        <div className={kind === 'twice_monthly' ? 'grid gap-3 sm:grid-cols-2' : ''}>
          <Field
            label={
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
          </Field>
          {kind === 'twice_monthly' && (
            <Field label="Сумма второй выплаты, ₽ (необязательно)">
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="Например: 30000"
                value={amount2}
                onChange={(e) => setAmount2(e.target.value)}
              />
            </Field>
          )}
        </div>
      )}

      {kind === 'irregular' && (
        <p className="text-xs sb-muted">
          Для подработок даты не нужны. Когда получите деньги, запишите их как доход в разделе
          «Расходы и доходы».
        </p>
      )}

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
    <section data-section="calendar" className={`${card} space-y-3`}>
      <CardHead
        icon="briefcase"
        title="Зарплата и график доходов"
        hint="Эти дни отметятся в календаре. Видите только вы."
      />

      {isLoading && <p className="text-sm sb-muted">Загрузка…</p>}
      {error && <ErrorBox text={`Ошибка: ${(error as Error).message}`} />}

      <ul className="space-y-2">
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
            <li key={s.id} className="sb-row space-y-2">
              <div className="flex items-start gap-3">
                <span className="sb-chip sb-chip-sm">
                  <Icon name="briefcase" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-sm sb-muted">{describeSchedule(s)}</p>
                  {s.kind !== 'irregular' && (s.amount != null || s.amount_2 != null) && (
                    <p className="text-sm font-bold text-emerald-600">
                      {s.amount != null && formatMoney(Number(s.amount))}
                      {s.kind === 'twice_monthly' &&
                        s.amount_2 != null &&
                        ` и ${formatMoney(Number(s.amount_2))}`}
                    </p>
                  )}
                  {s.kind !== 'irregular' && (
                    <p className="sb-ink-accent mt-0.5 text-sm font-semibold">
                      {next
                        ? `Ближайшая: ${formatDate(next.date)} (${daysUntilText(daysBetween(todayKey, next.date))})`
                        : 'Ближайшая дата не найдена'}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setEditing(s.id)} className={btnSmall}>
                  <Icon name="pencil" className="h-4 w-4" />
                  Изменить
                </button>
                <button
                  onClick={() => handleDelete(s)}
                  className={btnSmall}
                  style={{ color: '#e11d48' }}
                >
                  <Icon name="trash" className="h-4 w-4" />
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
        <button
          type="button"
          onClick={() => setEditing('new')}
          className={`${emptyBox} flex w-full items-center justify-center gap-1.5`}
        >
          <Icon name="plus" className="h-4 w-4" />
          {schedules.length === 0 && !isLoading ? 'Добавить первую выплату' : 'Добавить выплату'}
        </button>
      )}
    </section>
  )
}