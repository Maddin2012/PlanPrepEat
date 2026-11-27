import type { ISODate, ShoppingState } from './types.ts'

/**
 * Häkchen auf der Einkaufsliste.
 *
 * **Abgehakt ist abgehakt — bis ein neues Gericht die Zutat wieder braucht.**
 * Eine Marke verfällt nicht von selbst. Sie geht in genau drei Fällen: Man
 * hebt sie selbst auf; der Posten verlässt die Liste, weil sein Rezept aus
 * dem Plan genommen wurde; oder seit dem Abhaken ist eine neue Stelle im Plan
 * dazugekommen, die diese Zutat braucht (siehe `hasNewDish` in `aggregate.ts`).
 *
 * Der dritte Fall ist der, den Martin zweimal eingefordert hat: Rezept
 * einplanen → Zutaten stehen oben. Unbenutzbar war er früher nur **zusammen**
 * mit einer Wochenfrist, die daneben jede Woche ohnehin alles aufriss, Mehl
 * und Öl eingeschlossen. Die Frist ist weg und bleibt weg.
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

/**
 * Die Fassung der Regeln, unter der die Häkchen im abgelegten Stand gesetzt
 * wurden. Liegt eine kleinere Zahl ab (oder gar keine), wird einmalig
 * aufgeräumt — siehe `migrateChecks`.
 */
export const RULES_VERSION = 3

/**
 * Die Häkchen eines alten Standes einmalig wegräumen.
 *
 * **Warum.** Martins Liste zeigte „Erledigt (132)" und darüber nichts: ein
 * halbes Jahr Kochgeschichte, abgehakt und für immer festgefroren. Jedes neu
 * eingeplante Rezept brachte seine Zutaten zwar auf die Liste, aber sofort
 * abgehakt und unten im Erledigt-Block. Von oben sah es aus, als käme gar
 * nichts mehr rein.
 *
 * Zustande kam das in zwei Schritten, beide hier verursacht: Erst fiel die
 * Wochenfrist, unter der jene Marken gesetzt worden waren — ohne sie galten
 * sie unbefristet weiter. Dann fiel jede Zeitgrenze der Liste, womit nichts
 * mehr von selbst herausfiel. Ein Versuch, das mit einer letzten Siebentage-
 * Nachfrist zu heilen, griff ins Leere: Die App hatte abgelaufene Marken
 * vorher schon bei jedem Speichern weggeräumt, also **war keine** älter als
 * eine Woche, und die Umstellung entfernte so gut wie nichts.
 *
 * Deshalb hier der klare Schnitt, den Martin ausdrücklich gewählt hat: Beim
 * ersten Start sind alle Häkchen weg. Was ab heute im Plan steht, erscheint
 * offen — ein sauberer Anfang statt eines Archivs.
 *
 * Läuft gefahrlos mehrfach: Ist die Fassung eingetragen, kommt **derselbe**
 * Zustand zurück, nicht nur ein gleicher.
 */
export function migrateChecks(state: ShoppingState): ShoppingState {
  if ((state.rulesVersion ?? 1) >= RULES_VERSION) return state
  return { ...state, checked: {}, checkedPlan: {}, rulesVersion: RULES_VERSION }
}
