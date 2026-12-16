import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useRecipes, useSlots } from './hooks.ts'
import {
  RepositoryContext,
  type RepositoryContextValue,
} from './RepositoryContext.tsx'
import type { Repository, SnapshotMeta, Unsubscribe } from './repository.ts'
import type { PlanSlot, Recipe } from '../domain/types.ts'

/**
 * `synced` ist kein Beiwerk, sondern die Bremse vor dem Löschen.
 *
 * Am 16.12. hat die Einkaufsliste alle Häkchen weggeworfen, weil ihr Wächter
 * nur `loading` kannte — und das heißt bloß „der erste Stand ist da". Diese
 * Tests halten fest, dass die Hooks einen Stand aus dem Zwischenspeicher von
 * einem echten unterscheiden und die Antwort nicht wieder vergessen.
 */

/** Eine Ablage, bei der der Test selbst bestimmt, was wann hereinkommt. */
function steuerbareAblage() {
  let slotsRuf: ((slots: PlanSlot[], meta: SnapshotMeta) => void) | null = null
  let rezepteRuf: ((recipes: Recipe[], meta: SnapshotMeta) => void) | null = null

  const repository = {
    householdId: 'test',
    subscribeSlots: (
      _from: string,
      _to: string,
      listener: (slots: PlanSlot[], meta: SnapshotMeta) => void,
    ): Unsubscribe => {
      slotsRuf = listener
      return () => {}
    },
    subscribeRecipes: (
      listener: (recipes: Recipe[], meta: SnapshotMeta) => void,
    ): Unsubscribe => {
      rezepteRuf = listener
      return () => {}
    },
  } as unknown as Repository

  // Nur `repository` wird von diesen Hooks gebraucht; der Rest der
  // Sitzungsangaben spielt hier keine Rolle.
  const sitzung = { repository } as unknown as RepositoryContextValue

  const wrapper = ({ children }: { children: ReactNode }) => (
    <RepositoryContext.Provider value={sitzung}>
      {children}
    </RepositoryContext.Provider>
  )

  return {
    wrapper,
    sendeSlots: (slots: PlanSlot[], fromCache: boolean) =>
      act(() => slotsRuf?.(slots, { fromCache })),
    sendeRezepte: (recipes: Recipe[], fromCache: boolean) =>
      act(() => rezepteRuf?.(recipes, { fromCache })),
  }
}

const platz = (key: string): PlanSlot => ({ key, entries: [] })

describe('useSlots', () => {
  it('ein Stand aus dem Zwischenspeicher gilt nicht als echt', () => {
    const { wrapper, sendeSlots } = steuerbareAblage()
    const { result } = renderHook(() => useSlots('2026-12-16', '2027-04-15'), {
      wrapper,
    })

    expect(result.current.loading).toBe(true)
    expect(result.current.synced).toBe(false)

    // Genau der Aufruf, der den Schaden angerichtet hat: leer, aus dem Gerät.
    sendeSlots([], true)
    expect(result.current.loading).toBe(false)
    expect(result.current.synced).toBe(false)
  })

  it('erst der Stand vom Server macht ihn echt', () => {
    const { wrapper, sendeSlots } = steuerbareAblage()
    const { result } = renderHook(() => useSlots('2026-12-16', '2027-04-15'), {
      wrapper,
    })

    sendeSlots([], true)
    sendeSlots([platz('2026-12-17_lunch')], false)
    expect(result.current.synced).toBe(true)
    expect(result.current.data).toHaveLength(1)
  })

  /**
   * Im Supermarkt geht das Netz weg, und Firestore liefert wieder aus dem
   * Gerät. Das macht den Bestand nicht wieder zweifelhaft — sonst hörte das
   * Aufräumen ausgerechnet dann auf, wenn die App am meisten benutzt wird.
   */
  it('einmal echt bleibt echt, auch wenn das Netz später weggeht', () => {
    const { wrapper, sendeSlots } = steuerbareAblage()
    const { result } = renderHook(() => useSlots('2026-12-16', '2027-04-15'), {
      wrapper,
    })

    sendeSlots([platz('2026-12-17_lunch')], false)
    sendeSlots([platz('2026-12-17_lunch')], true)
    expect(result.current.synced).toBe(true)
  })
})

describe('useRecipes', () => {
  it('unterscheidet Zwischenspeicher und Server genauso', () => {
    const { wrapper, sendeRezepte } = steuerbareAblage()
    const { result } = renderHook(() => useRecipes(), { wrapper })

    sendeRezepte([], true)
    expect(result.current.synced).toBe(false)

    sendeRezepte([], false)
    expect(result.current.synced).toBe(true)
  })
})
