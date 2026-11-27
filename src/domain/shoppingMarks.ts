import type { ISODate } from './types.ts'

/**
 * Häkchen auf der Einkaufsliste.
 *
 * **Abgehakt ist abgehakt.** Eine Marke gilt, bis man sie selbst aufhebt oder
 * der Posten die Liste verlässt, weil sein Rezept aus dem Plan genommen wurde.
 * Sie verfällt nicht von selbst.
 *
 * Hier stand einmal eine Wochenfrist, und daneben wuchsen zwei weitere Regeln,
 * die ein Häkchen wieder aufreißen konnten. Zusammen sorgten sie dafür, dass
 * jede Woche wieder alles offen dastand — Mehl und Öl eingeschlossen. Alle
 * drei sind weg. Was bleibt, ist eine Liste, die man abhaken kann.
 *
 * Das abgelegte **Datum** bleibt trotzdem stehen: Es kostet nichts, sagt im
 * Zweifel, wann abgehakt wurde, und so muss kein Stand auf einem Gerät
 * umgeschrieben werden.
 */

/** Schlüssel der Einkaufsliste → der Tag, an dem die Marke gesetzt wurde. */
export type MarkMap = Record<string, ISODate>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Ist der Posten abgehakt?
 *
 * Ein Nachsehen, keine Rechnung. Früher stand hier ein Datumsvergleich mit
 * allem, was dazugehört — Uhren, die auseinanderlaufen, Marken aus der
 * Zukunft, Fristen. Das ist alles weg.
 */
export function isChecked(marks: MarkMap, key: string): boolean {
  return typeof marks[key] === 'string'
}

/** Eine Marke setzen. Die übergebene Sammlung bleibt unberührt. */
export function setMark(marks: MarkMap, key: string, today: ISODate): MarkMap {
  return { ...marks, [key]: today }
}

/** Eine Marke wieder loswerden. */
export function clearMark(marks: MarkMap, key: string): MarkMap {
  const { [key]: _weg, ...rest } = marks
  return rest
}

/**
 * Einen gelesenen Stand auf die Form der Marken bringen.
 *
 * Nimmt nur `{ schlüssel: 'JJJJ-MM-TT' }` an. Was kein Datum ist, fliegt raus:
 * Ein Stand aus einer älteren Fassung oder ein halb geschriebenes Dokument
 * darf die Liste nicht in einen Zustand bringen, den niemand erklären kann.
 * Der betroffene Posten steht dann wieder offen da — die harmlose Richtung.
 */
export function toMarkMap(value: unknown): MarkMap {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {}
  }
  const result: MarkMap = {}
  for (const [key, set] of Object.entries(value as Record<string, unknown>)) {
    if (typeof set === 'string' && ISO_DATE.test(set)) result[key] = set
  }
  return result
}

/**
 * Eine Notiz zum Häkchen loswerden — das Häkchen geht gerade mit weg.
 *
 * Einer für beide Begleiter (Menge und Plan-Stellen): Es ist derselbe
 * Handgriff, und zwei Fassungen davon liefen irgendwann auseinander.
 */
export function dropNote<T>(
  notes: Record<string, T>,
  key: string,
): Record<string, T> {
  if (!(key in notes)) return notes
  const { [key]: _weg, ...rest } = notes
  return rest
}

/**
 * Die Stellen im Plan merken, die diese Zutat beim Abhaken verlangt haben.
 *
 * **Eine leere Liste wird nicht abgelegt.** Sie wäre nicht dasselbe wie „nichts
 * gemerkt": Nichts gemerkt lässt ein Häkchen in Ruhe, eine leere Liste hieße
 * „damals stand kein Gericht dahinter" — dann sähe jedes Gericht wie neu aus.
 * Eigene Posten hängen an keinem Rezept und landen deshalb hier nie.
 */
export function rememberPositions(
  plan: Record<string, string[]>,
  key: string,
  positions: readonly string[],
): Record<string, string[]> {
  if (positions.length === 0) return dropNote(plan, key)
  return { ...plan, [key]: [...positions] }
}
