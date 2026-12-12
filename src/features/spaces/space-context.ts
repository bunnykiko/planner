import { createContext } from 'react'

export type SpaceInfo = {
  id: string
  name: string
  type: 'personal' | 'shared'
}

export type SpaceContextValue = {
  spaces: SpaceInfo[]
  space: SpaceInfo // текущее выбранное пространство
  setSpaceId: (id: string) => void
}

export const SpaceContext = createContext<SpaceContextValue | null>(null)