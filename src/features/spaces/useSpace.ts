import { useContext } from 'react'
import { SpaceContext } from './space-context'

export function useSpace() {
  const ctx = useContext(SpaceContext)
  if (!ctx) throw new Error('useSpace нужно использовать внутри SpaceProvider')
  return ctx
}