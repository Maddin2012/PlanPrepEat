import { describe, expect, it } from 'vitest'
import { clearMark, setMark, toMarkMap } from './shoppingMarks.ts'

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
