import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSpace } from '../spaces/useSpace'
import { useWallets, WALLET_TYPE_LABELS, type Wallet, type WalletType } from './useWallets'
import { WALLET_COLORS, getWalletColor } from './walletColors'
import WalletCard from './WalletCard'
import MoneyTabs from './MoneyTabs'
import { Field } from '../../components/Modal'
import Icon from '../../components/Icon'
import { PageTitle, CardHead, Tile } from '../../components/blocks'
import { formatMoney, parseAmount } from '../../lib/format'
import { btnGhost, btnPrimary, btnSmall, card, emptyBox, inputClass } from '../../components/ui'

const LABEL_PRESETS = ['Дебетовая', 'Кредитная', 'Накопительная', 'Наличные']

/* ---------- Форма: создать или изменить кошелёк ---------- */

function WalletForm({ wallet, onDone }: { wallet?: Wallet; onDone: () => void }) {
  const { space } = useSpace()
  const qc = useQueryClient()
  const editing = !!wallet

  const [name, setName] = useState(wallet?.name ?? '')
  const [type, setType] = useState<WalletType>(wallet?.type ?? 'card')
  const [color, setColor] = useState(wallet?.color ?? 'green')
  const [label, setLabel] = useState(wallet?.card_label ?? '')
  const [last4, setLast4] = useState(wallet?.card_last4 ?? '')
  const [initial, setInitial] = useState('')
  const [cushion, setCushion] = useState(wallet?.is_cushion ?? false)
  const [error, setError] = useState('')

  const save = useMutation({
    mutationFn: async () => {
      const common = {
        name: name.trim(),
        type,
        color,
        card_label: label.trim() || null,
        card_last4: last4 || null,
        is_cushion: cushion,
      }
      if (wallet) {
        const { error } = await supabase.from('wallets').update(common).eq('id', wallet.id)
        if (error) throw error
      } else {
        const balance = initial.trim() === '' ? 0 : parseAmount(initial)
        const { error } = await supabase
          .from('wallets')
          .insert({ space_id: space.id, ...common, initial_balance: balance })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['wallets'] })
      onDone()
    },
    onError: (e) => setError(e.message),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('Введите название')
      return
    }
    if (last4 && last4.length !== 4) {
      setError('Последние цифры карты: ровно 4 цифры. Или оставьте поле пустым.')
      return
    }
    if (!editing && initial.trim() !== '' && !Number.isFinite(parseAmount(initial))) {
      setError('Остаток должен быть числом')
      return
    }
    save.mutate()
  }

  const previewBalance = wallet
    ? wallet.balance
    : Number.isFinite(parseAmount(initial || '0'))
      ? parseAmount(initial || '0')
      : 0

  return (
    <form onSubmit={handleSubmit} data-section="money" className={`${card} space-y-4`}>
      <CardHead icon="wallet" title={editing ? 'Изменить кошелёк' : 'Новый кошелёк'} />

      <div className="mx-auto max-w-sm">
        <WalletCard
          wallet={{
            name: name.trim() || 'Название кошелька',
            type,
            color,
            card_label: label.trim() || null,
            card_last4: last4.length === 4 ? last4 : null,
            is_cushion: cushion,
            balance: previewBalance,
          }}
        />
      </div>

      <Field label="Название">
        <input
          className={inputClass}
          placeholder="Например: Тинькофф"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      <Field label="Что это">
        <select
          className={inputClass}
          value={type}
          onChange={(e) => setType(e.target.value as WalletType)}
        >
          {(Object.keys(WALLET_TYPE_LABELS) as WalletType[]).map((t) => (
            <option key={t} value={t}>
              {WALLET_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </Field>

      <div>
        <p className="mb-1.5 text-sm font-semibold">Цвет карточки: {getWalletColor(color).name}</p>
        <div className="flex flex-wrap gap-2.5">
          {WALLET_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={c.name}
              aria-pressed={color === c.key}
              onClick={() => setColor(c.key)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-white"
              style={{
                background: `linear-gradient(135deg, ${c.from}, ${c.to})`,
                boxShadow:
                  color === c.key ? '0 0 0 2px var(--surface), 0 0 0 4px var(--ink)' : undefined,
              }}
            >
              {color === c.key && <Icon name="check" className="h-4 w-4" strokeWidth={3} />}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-sm font-semibold">Подпись на карточке</p>
        <div className="mb-2 flex flex-wrap gap-2">
          {LABEL_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setLabel(p)}
              className={label === p ? `${btnPrimary} sb-btn-sm` : btnSmall}
            >
              {p}
            </button>
          ))}
        </div>
        <input
          className={inputClass}
          placeholder="Или впишите свою подпись, например: Для отпуска"
          maxLength={30}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>

      <Field label="Последние 4 цифры карты (необязательно)">
        <input
          className={inputClass}
          inputMode="numeric"
          placeholder="4521"
          maxLength={4}
          value={last4}
          onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
      </Field>

      {!editing && (
        <Field label="Сколько денег сейчас, ₽">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="0"
            value={initial}
            onChange={(e) => setInitial(e.target.value)}
          />
        </Field>
      )}

      <label className="sb-row flex min-h-12 items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          style={{ accentColor: 'var(--accent)' }}
          checked={cushion}
          onChange={(e) => setCushion(e.target.checked)}
        />
        Входит в финансовую подушку безопасности
      </label>

      {error && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={save.isPending} className={btnPrimary}>
          {save.isPending ? 'Сохраняем…' : editing ? 'Сохранить' : 'Добавить кошелёк'}
        </button>
        <button type="button" onClick={onDone} className={btnGhost}>
          Отмена
        </button>
      </div>
    </form>
  )
}

/* ---------- Страница ---------- */

export default function WalletsPage() {
  const { space } = useSpace()
  const qc = useQueryClient()
  const { data: wallets = [], isLoading, error } = useWallets(space.id)

  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const archive = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('wallets').update({ archived: true }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wallets'] }),
    onError: (e) => alert('Ошибка: ' + e.message),
  })

  function handleArchive(id: string, walletName: string) {
    if (confirm(`Убрать кошелёк «${walletName}»? Его операции сохранятся.`)) {
      archive.mutate(id)
    }
  }

  function startAdding() {
    setEditingId(null)
    setAdding(true)
  }

  const active = wallets.filter((w) => !w.archived)
  const total = active.reduce((sum, w) => sum + w.balance, 0)
  const cushionSum = active.filter((w) => w.is_cushion).reduce((s, w) => s + w.balance, 0)
  const savingsSum = active.filter((w) => w.type === 'savings').reduce((s, w) => s + w.balance, 0)

  return (
    <div className="space-y-4" data-section="money">
      <PageTitle
        title="Мои деньги"
        hint={`${space.type === 'shared' ? 'Общий бюджет' : 'Личный бюджет'} · ${space.name}`}
      />

      <MoneyTabs />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="wallet" value={formatMoney(total)} label="Всего денег" color="mint" />
        <Tile icon="bank" value={String(active.length)} label="Кошельков и карт" color="cream" />
        <Tile icon="shield" value={formatMoney(cushionSum)} label="В подушке" color="lavender" />
        <Tile icon="target" value={formatMoney(savingsSum)} label="На накопительных" color="pink" />
      </div>

      {adding && <WalletForm onDone={() => setAdding(false)} />}

      {isLoading && <p className="text-sm sb-muted">Загрузка…</p>}
      {error && (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
          Ошибка: {error.message}
        </p>
      )}

      {!isLoading && (
        <section data-section="money" className={`${card} space-y-3`}>
          <CardHead
            icon="wallet"
            title="Кошельки и карты"
            hint="Нажмите на карточку — она наклонится"
            action={
              !adding ? (
                <button type="button" onClick={startAdding} className={`${btnPrimary} sb-btn-sm`}>
                  <Icon name="plus" className="h-4 w-4" />
                  Добавить
                </button>
              ) : undefined
            }
          />

          <div className="grid gap-4 sm:grid-cols-2">
            {active.map((w) =>
              editingId === w.id ? (
                <div key={w.id} className="sm:col-span-2">
                  <WalletForm wallet={w} onDone={() => setEditingId(null)} />
                </div>
              ) : (
                <div key={w.id} className="space-y-2">
                  <WalletCard wallet={w} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={btnSmall}
                      onClick={() => {
                        setAdding(false)
                        setEditingId(w.id)
                      }}
                    >
                      <Icon name="pencil" className="h-4 w-4" />
                      Изменить
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchive(w.id, w.name)}
                      disabled={archive.isPending}
                      className={`${btnSmall} disabled:opacity-60`}
                      style={{ color: '#e11d48' }}
                    >
                      <Icon name="trash" className="h-4 w-4" />
                      Убрать
                    </button>
                  </div>
                </div>
              ),
            )}

            {!adding && (
              <button
                type="button"
                onClick={startAdding}
                className={`${emptyBox} flex min-h-32 w-full items-center justify-center gap-1.5`}
              >
                <Icon name="plus" className="h-4 w-4" />
                {active.length === 0 ? 'Добавьте карту, счёт или наличные' : 'Новый кошелёк'}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}