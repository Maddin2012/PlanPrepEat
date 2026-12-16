import { useEffect, useMemo, useState } from 'react'
import type {
  ISODate,
  Ingredient,
  PlanSlot,
  Recipe,
  ShoppingState,
} from '../domain/types.ts'
import { emptyShoppingState } from '../domain/types.ts'
import { useRepository } from './RepositoryContext.tsx'

/**
 * Die Hooks abonnieren jeweils einen Datenbestand und werfen bei jeder Änderung
 * einen neuen Wert aus — egal ob sie vom eigenen Gerät kommt oder von der
 * anderen Person. `loading` ist true, bis der erste Stand eingetroffen ist.
 */
export interface Loaded<T> {
  data: T
  loading: boolean
}

/**
 * Ein Bestand, dem man ansieht, ob er schon einmal **echt** war.
 *
 * `loading: false` heißt nur „der erste Stand ist eingetroffen". Mit
 * Firestores Zwischenspeicher kann dieser erste Stand aus dem Gerät kommen
 * und leer sein, obwohl auf dem Server etwas liegt. `synced` wird erst wahr,
 * wenn ein Stand vom Server dabei war — und bleibt es dann (siehe
 * `SnapshotMeta`).
 *
 * Wer auf einen Bestand hin **etwas löscht**, muss `synced` abfragen. Wer ihn
 * nur anzeigt, nicht: Lieber der Stand von gestern als ein leerer Bildschirm.
 */
export interface LoadedSynced<T> extends Loaded<T> {
  synced: boolean
}

export function useIngredients(): Loaded<Ingredient[]> {
  const repository = useRepository()
  const [state, setState] = useState<Loaded<Ingredient[]>>({
    data: [],
    loading: true,
  })

  useEffect(() => {
    setState((current) => ({ ...current, loading: true }))
    return repository.subscribeIngredients((data) =>
      setState({ data, loading: false }),
    )
  }, [repository])

  return state
}

/** Der Zutatenkatalog als Nachschlagewerk nach Kennung. */
export function useIngredientMap(): Map<string, Ingredient> {
  const { data } = useIngredients()
  return useMemo(
    () => new Map(data.map((ingredient) => [ingredient.id, ingredient])),
    [data],
  )
}

export function useRecipes(): LoadedSynced<Recipe[]> {
  const repository = useRepository()
  const [state, setState] = useState<LoadedSynced<Recipe[]>>({
    data: [],
    loading: true,
    synced: false,
  })

  useEffect(() => {
    setState((current) => ({ ...current, loading: true }))
    return repository.subscribeRecipes((data, meta) =>
      setState((current) => ({
        data,
        loading: false,
        // Klebend: Einmal vom Server gesehen bleibt gesehen. Geht das Netz
        // später weg, liefert Firestore wieder aus dem Zwischenspeicher —
        // das macht den Bestand aber nicht wieder zweifelhaft.
        synced: current.synced || !meta.fromCache,
      })),
    )
  }, [repository])

  return state
}

export function useRecipeMap(): Map<string, Recipe> {
  const { data } = useRecipes()
  return useMemo(() => new Map(data.map((recipe) => [recipe.id, recipe])), [data])
}

/** Die Mahlzeiten-Plätze eines Datumsbereichs, beide Enden eingeschlossen. */
export function useSlots(from: ISODate, to: ISODate): LoadedSynced<PlanSlot[]> {
  const repository = useRepository()
  const [state, setState] = useState<LoadedSynced<PlanSlot[]>>({
    data: [],
    loading: true,
    synced: false,
  })

  useEffect(() => {
    // Beim Nachladen im Kalender nicht auf „lädt" zurückfallen — sonst
    // flackert das halbe Raster weg, obwohl das meiste schon dasteht.
    return repository.subscribeSlots(from, to, (data, meta) =>
      setState((current) => ({
        data,
        loading: false,
        synced: current.synced || !meta.fromCache,
      })),
    )
  }, [repository, from, to])

  return state
}

export function useShoppingState(): Loaded<ShoppingState> {
  const repository = useRepository()
  const [state, setState] = useState<Loaded<ShoppingState>>({
    data: emptyShoppingState(),
    loading: true,
  })

  useEffect(() => {
    return repository.subscribeShoppingState((data) =>
      setState({ data, loading: false }),
    )
  }, [repository])

  return state
}

/** Wer im Haushalt mitisst — die Namen für die Marke am Planeintrag. */
export function usePeople(): Loaded<string[]> {
  const repository = useRepository()
  const [state, setState] = useState<Loaded<string[]>>({
    data: [],
    loading: true,
  })

  useEffect(() => {
    return repository.subscribePeople((data) => setState({ data, loading: false }))
  }, [repository])

  return state
}

/** Merkt sich, ob das Gerät gerade Netz hat — für den Offline-Hinweis. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  return online
}
