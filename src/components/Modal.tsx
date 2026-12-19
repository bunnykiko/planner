import { useEffect, type ReactNode } from 'react'
import { btnSmall } from './ui'
import Icon from './Icon'


export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])


  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Закрыть"
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-[28px] p-4 pb-8 shadow-xl sm:max-w-lg sm:rounded-[28px] sm:p-6"
        style={{ background: 'var(--surface)', color: 'var(--ink)' }}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} className={btnSmall} aria-label="Закрыть">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}


export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  )
}