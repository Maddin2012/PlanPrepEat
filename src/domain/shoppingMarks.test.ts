import { describe, expect, it } from 'vitest'
import {
  RULES_VERSION,
  clearMark,
  migrateChecks,
  setMark,
  toMarkMap,
} from './shoppingMarks.ts'
import { emptyShoppingState } from './types.ts'
import type { ShoppingState } from './types.ts'

const HEUTE = '2026-10-20'

describe('setMark und clearMark', () => {
  it('setzt und entfernt, ohne das Alte anzufassen', () => {
    const vorher: Record<string, string> = { a: '2026-10-01' }
    const mit = setMark(vorher, 'b', HEUTE)
    expect(mit).toEqual({ a: '2026-10-01', b: HEUTE })
    expect(vorher).toEqual({ a: '2026-10-01' })

    const ohne = clearMark(mit, 'a')
    expect(ohne).toEqual({ b: HEUTE })
    expect(mit.a).toBe('2026-10-01')
  })

  it('überschreibt eine vorhandene Marke mit dem neuen Tag', () => {
    expect(setMark({ a: '2026-10-01' }, 'a', HEUTE)).toEqual({ a: HEUTE })
  })

  it('verkraftet das Entfernen einer Marke, die es nicht gibt', () => {
    expect(clearMark({ a: HEUTE }, 'b')).toEqual({ a: HEUTE })
  })
})

describe('toMarkMap', () => {
  it('liest einen gespeicherten Stand', () => {
    expect(toMarkMap({ a: HEUTE, b: '2026-01-02' })).toEqual({
      a: HEUTE,
      b: '2026-01-02',
    })
  })

  it('verwirft die alte Form von „removed" — eine Liste', () => {
    // Genau dadurch kommen Martins Kartoffeln zurück.
    expect(toMarkMap(['zutat-kartoffeln|stk'])).toEqual({})
  })

  it('verwirft die alte Form von „checked" — true', () => {
    expect(toMarkMap({ a: true, b: false })).toEqual({})
  })

  it('wirft einzelne krumme Einträge weg, nicht den ganzen Stand', () => {
    expect(toMarkMap({ gut: HEUTE, krumm: 'gestern', zahl: 7 })).toEqual({
      gut: HEUTE,
    })
  })

  it('verkraftet alles, was kein Objekt ist', () => {
    expect(toMarkMap(null)).toEqual({})
    expect(toMarkMap(undefined)).toEqual({})
    expect(toMarkMap('a')).toEqual({})
    expect(toMarkMap(7)).toEqual({})
  })
})

/**
 * Martins Bildschirmfoto vom 27.11.: „Erledigt (132)", darüber nichts.
 *
 * > „Rezept auf Plan gepackt aber keine Zutaten in der Einkaufsliste."
 *
 * Sie wurden reingepackt — nur sofort abgehakt. Die 132 Marken stammten aus
 * der Zeit der Wochenfrist und galten nach deren Abschaffung für immer; jede
 * neu eingeplante Zutat rutschte gleich in den Erledigt-Block.
 *
 * Ein erster Versuch gab jeder Marke noch ihre sieben Tage Nachfrist. Das
 * ging ins Leere: Die App hatte abgelaufene Marken vorher ohnehin bei jedem
 * Speichern weggeräumt, also war keine älter als eine Woche. Deshalb hier
 * der klare Schnitt — **alles** weg, ohne Blick aufs Datum.
 */
describe('migrateChecks', () => {
  const ALT = '2026-11-13'
  const FAST_HEUTE = '2026-11-26'

  const stand = (extra: Partial<ShoppingState> = {}): ShoppingState => ({
    ...emptyShoppingState(),
    // Ein Stand aus der alten Welt trägt die heutige Fassung nicht.
    rulesVersion: undefined,
    ...extra,
  })

  it('räumt alle Häkchen weg und trägt die Fassung ein', () => {
    const neu = migrateChecks(
      stand({ checked: { 'pasta|g': ALT, 'onion|g': ALT, 'oil|ml': ALT } }),
    )
    expect(neu.checked).toEqual({})
    expect(neu.rulesVersion).toBe(RULES_VERSION)
  })

  /**
   * **Genau der Fall, an dem der erste Versuch scheiterte.** Ein Häkchen von
   * gestern ist nicht alt — und muss trotzdem weg, sonst bleibt von Martins
   * 132 so gut wie alles stehen.
   */
  it('räumt auch ein taufrisches Häkchen weg', () => {
    expect(migrateChecks(stand({ checked: { 'pasta|g': FAST_HEUTE } })).checked)
      .toEqual({})
  })

  it('nimmt die gemerkten Plan-Stellen mit', () => {
    const neu = migrateChecks(
      stand({
        checked: { 'pasta|g': ALT },
        checkedPlan: { 'pasta|g': ['2026-11-13_dinner|r1|0'] },
      }),
    )
    expect(neu.checkedPlan).toEqual({})
  })

  /**
   * Die Zwischenfassung 2 („abgehakt ist abgehakt", ohne Leerung) hat genau
   * einen Nachmittag gelebt — auf Martins Gerät. Sie muss mitgenommen werden.
   */
  it('nimmt auch einen Stand der Zwischenfassung mit', () => {
    const neu = migrateChecks(stand({ checked: { 'pasta|g': ALT }, rulesVersion: 2 }))
    expect(neu.checked).toEqual({})
    expect(neu.rulesVersion).toBe(RULES_VERSION)
  })

  /**
   * **Die Grenze, die alles zusammenhält.** Steht die Fassung, wird nie wieder
   * angefasst — sonst wäre jeder Start ein Datenverlust.
   */
  it('rührt einen Stand der heutigen Fassung nicht an', () => {
    const schonGeleert: ShoppingState = {
      ...emptyShoppingState(),
      checked: { 'pasta|g': '2026-06-01' },
      rulesVersion: RULES_VERSION,
    }
    expect(migrateChecks(schonGeleert)).toBe(schonGeleert)
  })

  it('zweimal angewendet ergibt dasselbe wie einmal', () => {
    const einmal = migrateChecks(stand({ checked: { a: ALT, b: FAST_HEUTE } }))
    expect(migrateChecks(einmal)).toBe(einmal)
  })

  it('lässt eigene Posten, Mengen und die Ladenreihenfolge in Ruhe', () => {
    const neu = migrateChecks(
      stand({
        checked: { 'pasta|g': ALT },
        overrides: { 'pasta|g': 750 },
        manual: [{ id: 'm1', name: 'Klopapier', amount: null, unit: null }],
        storeOrder: ['pasta', 'onion'],
      }),
    )
    expect(neu.overrides).toEqual({ 'pasta|g': 750 })
    expect(neu.manual).toHaveLength(1)
    expect(neu.storeOrder).toEqual(['pasta', 'onion'])
  })
})
