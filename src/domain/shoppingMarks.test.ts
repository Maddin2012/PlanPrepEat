import { describe, expect, it } from 'vitest'
import {
  RULES_PERMANENT,
  clearMark,
  retireWeeklyMarks,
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
 * Martins Fehler vom 27.11., unmittelbar nach der Umstellung:
 *
 * > „Es werden keine Zutaten mehr in die Einkaufsliste reingepackt, wenn ich
 * > ein Rezept draufpacke."
 *
 * Sie wurden reingepackt — nur sofort abgehakt. Die Häkchen auf seinem Gerät
 * stammten aus der Zeit der Wochenfrist und galten seit der Umstellung für
 * immer. Jede neu eingeplante Zutat rutschte damit gleich in den
 * Erledigt-Block.
 */
describe('retireWeeklyMarks', () => {
  const HEUTE = '2026-11-27'
  const VORGESTERN = '2026-11-25'
  const ZWEI_WOCHEN_HER = '2026-11-13'

  const stand = (extra: Partial<ShoppingState> = {}): ShoppingState => ({
    ...emptyShoppingState(),
    // Ein Stand aus der alten Welt trägt die Fassung nicht.
    rulesVersion: undefined,
    ...extra,
  })

  it('wirft ein Häkchen weg, dessen Woche längst um ist', () => {
    const neu = retireWeeklyMarks(
      stand({ checked: { 'pasta|g': ZWEI_WOCHEN_HER } }),
      HEUTE,
    )
    expect(neu.checked).toEqual({})
    expect(neu.rulesVersion).toBe(RULES_PERMANENT)
  })

  it('lässt ein frisches Häkchen stehen — das liegt wirklich im Schrank', () => {
    const neu = retireWeeklyMarks(
      stand({ checked: { 'pasta|g': VORGESTERN } }),
      HEUTE,
    )
    expect(neu.checked).toEqual({ 'pasta|g': VORGESTERN })
  })

  it('nimmt die gemerkten Plan-Stellen des weggefallenen Häkchens mit', () => {
    const neu = retireWeeklyMarks(
      stand({
        checked: { 'pasta|g': ZWEI_WOCHEN_HER, 'onion|g': VORGESTERN },
        checkedPlan: {
          'pasta|g': ['2026-11-13_dinner|r1|0'],
          'onion|g': ['2026-11-25_dinner|r2|0'],
        },
      }),
      HEUTE,
    )
    expect(Object.keys(neu.checkedPlan)).toEqual(['onion|g'])
  })

  /**
   * **Der Kern von „abgehakt ist abgehakt".** Ein Stand, der die Fassung schon
   * trägt, wird nicht angefasst — egal wie alt die Marken sind. Ohne diese
   * Grenze wäre die Wochenfrist durch die Hintertür zurück.
   */
  it('rührt einen Stand der neuen Fassung nicht an', () => {
    const schonUmgestellt: ShoppingState = {
      ...emptyShoppingState(),
      checked: { 'pasta|g': '2026-06-01' },
      rulesVersion: RULES_PERMANENT,
    }
    expect(retireWeeklyMarks(schonUmgestellt, HEUTE)).toBe(schonUmgestellt)
  })

  it('zweimal angewendet ergibt dasselbe wie einmal', () => {
    const einmal = retireWeeklyMarks(
      stand({ checked: { a: ZWEI_WOCHEN_HER, b: VORGESTERN } }),
      HEUTE,
    )
    expect(retireWeeklyMarks(einmal, HEUTE)).toEqual(einmal)
  })
})
