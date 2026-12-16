import { describe, expect, it } from 'vitest'
import {
  buildShoppingList,
  hasNewDish,
  movedDishes,
  planChange,
  planPosition,
  byStoreOrder,
  collectPlanned,
  liveShoppingKeys,
  manualKey,
  mayPruneMarks,
  parseManualKey,
  pruneShoppingState,
  shoppingKey,
} from './aggregate.ts'
import { emptyShoppingState } from './types.ts'
import type { PlannedRecipe } from './aggregate.ts'
import type {
  Ingredient,
  ShoppingItem,
  PlanSlot,
  Recipe,
  RecipeItem,
  ShoppingState,
} from './types.ts'

/**
 * Ein fester Tag für alle Prüfungen. Häkchen und Streichungen verfallen nach
 * einer Woche — ohne festes „heute" hingen die Tests an der Uhr des Rechners,
 * auf dem sie laufen.
 */
const HEUTE = '2026-10-20'

function ingredient(id: string, name: string): Ingredient {
  return { id, name, defaultUnit: 'g' }
}

function recipe(
  id: string,
  name: string,
  servings: number,
  items: RecipeItem[],
): Recipe {
  return {
    id,
    name,
    servings,
    minutes: 0,
    steps: '',
    items,
    createdAt: 0,
    updatedAt: 0,
  }
}

/**
 * Ein Rezept auf einen Platz im Plan legen.
 *
 * Jeder Aufruf bekommt von selbst einen **eigenen** Platz. Das ist für die
 * meisten Tests gleichgültig, aber nicht für die, die prüfen, ob ein Häkchen
 * noch gilt: Zwei Gerichte an derselben Stelle wären ein Gericht, das zweimal
 * dasteht — und das heißt etwas anderes.
 */
let platzZaehler = 0
function plan(
  recipe: Recipe,
  servings: number,
  slot = `2026-10-2${platzZaehler++ % 10}_dinner`,
  nth = 0,
): PlannedRecipe {
  return { recipe, servings, position: planPosition(slot, recipe.id, nth) }
}

const catalog = new Map<string, Ingredient>([
  ['onion', ingredient('onion', 'Zwiebeln')],
  ['milk', ingredient('milk', 'Milch')],
  ['pasta', ingredient('pasta', 'Nudeln')],
  ['salt', ingredient('salt', 'Salz')],
])

describe('manualKey / parseManualKey', () => {
  it('führt hin und wieder zurück', () => {
    expect(parseManualKey(manualKey('abc123'))).toBe('abc123')
  })

  it('lässt einen abgeleiteten Schlüssel in Ruhe', () => {
    // Daran hängt, wohin eine Änderung geschrieben wird: in den eigenen Posten
    // oder in die Mengen-Korrektur. Eine Verwechslung ginge still schief.
    expect(parseManualKey(shoppingKey('zutat-1', 'g'))).toBeNull()
    expect(parseManualKey('manual|')).toBeNull()
    expect(parseManualKey('')).toBeNull()
  })
})

describe('buildShoppingList', () => {
  it('addiert dieselbe Zutat aus mehreren Rezepten', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'onion', name: 'Zwiebeln', amount: 200, unit: 'g' },
    ])
    const b = recipe('b', 'Suppe', 2, [
      { ingredientId: 'onion', name: 'Zwiebeln', amount: 200, unit: 'g' },
    ])

    const list = buildShoppingList(
      [
        plan(a, 2),
        plan(b, 2),
      ],
      catalog,
      emptyShoppingState(),
    )

    expect(list).toHaveLength(1)
    expect(list[0].amount).toBe(400)
    expect(list[0].unit).toBe('g')
    expect(list[0].sources).toEqual(['Auflauf', 'Suppe'])
  })

  it('addiert über Einheitengrenzen hinweg, wenn die Basis dieselbe ist', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'milk', name: 'Milch', amount: 0.5, unit: 'l' },
    ])
    const b = recipe('b', 'Pudding', 2, [
      { ingredientId: 'milk', name: 'Milch', amount: 250, unit: 'ml' },
    ])

    const list = buildShoppingList(
      [
        plan(a, 2),
        plan(b, 2),
      ],
      catalog,
      emptyShoppingState(),
    )

    expect(list).toHaveLength(1)
    expect(list[0].amount).toBe(750)
    expect(list[0].unit).toBe('ml')
  })

  it('hält unterschiedliche Einheiten derselben Zutat getrennt', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'milk', name: 'Milch', amount: 500, unit: 'ml' },
      { ingredientId: 'milk', name: 'Milch', amount: 2, unit: 'el' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list).toHaveLength(2)
    expect(list.map((item) => item.unit).sort()).toEqual(['el', 'ml'])
  })

  it('rechnet auf die geplante Portionszahl hoch', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'pasta', name: 'Nudeln', amount: 250, unit: 'g' },
    ])

    const list = buildShoppingList(
      [plan(a, 5)],
      catalog,
      emptyShoppingState(),
    )

    expect(list[0].amount).toBe(625)
  })

  it('rundet Stückzahlen so auf, wie man sie kauft', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'onion', name: 'Zwiebeln', amount: 1, unit: 'stk' },
    ])

    const list = buildShoppingList(
      [plan(a, 3)],
      catalog,
      emptyShoppingState(),
    )

    // 1 Zwiebel für 2 Portionen, gekocht wird für 3 → 1,5 → aufgerundet 2.
    expect(list[0].amount).toBe(2)
  })

  it('zeigt Zutaten ohne Mengenangabe nur mit Namen', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'salt', name: 'Salz', amount: 0, unit: 'prise' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list[0].amount).toBeNull()
    expect(list[0].unit).toBeNull()
  })

  it('sortiert alphabetisch, solange nichts verschoben wurde', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'pasta', name: 'Nudeln', amount: 250, unit: 'g' },
      { ingredientId: 'onion', name: 'Zwiebeln', amount: 1, unit: 'stk' },
      { ingredientId: 'milk', name: 'Milch', amount: 200, unit: 'ml' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list.map((item) => item.name)).toEqual([
      'Milch',
      'Nudeln',
      'Zwiebeln',
    ])
  })

  it('sortiert unabhängig von Groß- und Kleinschreibung', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'x', name: 'zucker', amount: 1, unit: 'g' },
      { ingredientId: 'y', name: 'Äpfel', amount: 1, unit: 'g' },
      { ingredientId: 'z', name: 'Butter', amount: 1, unit: 'g' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list.map((item) => item.name)).toEqual(['Äpfel', 'Butter', 'zucker'])
  })

  it('nimmt den Namen aus dem Katalog, damit Umbenennungen durchschlagen', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'onion', name: 'Zwiebel', amount: 100, unit: 'g' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list[0].name).toBe('Zwiebeln')
  })

  it('fällt auf den im Rezept gespeicherten Namen zurück', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'weg', name: 'Gelöschte Zutat', amount: 100, unit: 'g' },
    ])

    const list = buildShoppingList(
      [plan(a, 2)],
      catalog,
      emptyShoppingState(),
    )

    expect(list[0].name).toBe('Gelöschte Zutat')
  })
})

describe('Reihenfolge der Einkaufsliste', () => {
  const dreierlei = recipe('a', 'Auflauf', 2, [
    { ingredientId: 'milk', name: 'Milch', amount: 200, unit: 'ml' },
    { ingredientId: 'pasta', name: 'Nudeln', amount: 250, unit: 'g' },
    { ingredientId: 'onion', name: 'Zwiebeln', amount: 100, unit: 'g' },
  ])
  const planned = [plan(dreierlei, 2)]

  const milk = shoppingKey('milk', 'ml')
  const pasta = shoppingKey('pasta', 'g')
  const onion = shoppingKey('onion', 'g')

  // In der Ladenreihenfolge steht die Zutat, nicht der Listenschlüssel.
  const platz = (...ids: string[]) => ids

  const namesOf = (state: ShoppingState) =>
    buildShoppingList(planned, catalog, state).map((item) => item.name)

  it('schiebt Abgehaktes ans Ende', () => {
    expect(
      namesOf({ ...emptyShoppingState(), checked: { [milk]: HEUTE } }),
    ).toEqual(['Nudeln', 'Zwiebeln', 'Milch'])
  })

  it('sortiert auch innerhalb der Abgehakten alphabetisch', () => {
    expect(
      namesOf({
        ...emptyShoppingState(),
        checked: { [pasta]: HEUTE, [milk]: HEUTE },
      }),
    ).toEqual(['Zwiebeln', 'Milch', 'Nudeln'])
  })

  /**
   * Martins Wunsch — und die Prüfung, die es vorher nicht gab.
   *
   * Entscheidend ist eine Ladenreihenfolge, die der alphabetischen
   * **widerspricht**. Ohne sie beweist der Test nichts: Bei leerer Runde sind
   * alle Ränge gleich, und dann sortierte schon die alte Fassung nach Namen.
   */
  describe('Abgehaktes gegen eine widersprechende Ladenreihenfolge', () => {
    // Die Runde sagt Nudeln, Zwiebeln, Milch — das Alphabet sagt Milch,
    // Nudeln, Zwiebeln.
    const runde = platz('pasta', 'onion', 'milk')

    it('folgt bei offenen Posten der Runde', () => {
      expect(namesOf({ ...emptyShoppingState(), storeOrder: runde })).toEqual([
        'Nudeln',
        'Zwiebeln',
        'Milch',
      ])
    })

    it('sortiert Abgehaktes nach dem Namen, nicht nach der Runde', () => {
      expect(
        namesOf({
          ...emptyShoppingState(),
          storeOrder: runde,
          checked: { [pasta]: HEUTE, [onion]: HEUTE, [milk]: HEUTE },
        }),
      ).toEqual(['Milch', 'Nudeln', 'Zwiebeln'])
    })

    it('hält beides auseinander, wenn nur ein Teil abgehakt ist', () => {
      // Oben die Runde, unten das Alphabet.
      expect(
        namesOf({
          ...emptyShoppingState(),
          storeOrder: runde,
          checked: { [onion]: HEUTE, [milk]: HEUTE },
        }),
      ).toEqual(['Nudeln', 'Milch', 'Zwiebeln'])
    })
  })

  it('folgt der Ladenreihenfolge', () => {
    expect(
      namesOf({
        ...emptyShoppingState(),
        storeOrder: platz('onion', 'milk', 'pasta'),
      }),
    ).toEqual(['Zwiebeln', 'Milch', 'Nudeln'])
  })

  it('gilt für eine Zutat unabhängig von ihrer Einheit', () => {
    // Der Kern der Umstellung: Gemerkt wird der Platz der *Zutat*. Sonst
    // bekäme „Milch in Litern" einen anderen Platz als „Milch in Millilitern",
    // und ein anderes Rezept schöbe sie quer durch den Laden.
    const inLitern = recipe('b', 'Suppe', 2, [
      { ingredientId: 'milk', name: 'Milch', amount: 1, unit: 'l' },
      { ingredientId: 'onion', name: 'Zwiebeln', amount: 100, unit: 'g' },
    ])
    const namen = buildShoppingList([plan(inLitern, 2)], catalog, {
      ...emptyShoppingState(),
      storeOrder: platz('milk', 'onion'),
    }).map((item) => item.name)

    expect(namen).toEqual(['Milch', 'Zwiebeln'])
  })

  it('hängt später Dazugekommenes alphabetisch hinten an', () => {
    // Nur zwei der drei Posten wurden je verschoben.
    expect(
      namesOf({ ...emptyShoppingState(), storeOrder: platz('onion', 'pasta') }),
    ).toEqual(['Zwiebeln', 'Nudeln', 'Milch'])
  })

  it('lässt das Häkchen schwerer wiegen als die Ladenreihenfolge', () => {
    // Zwiebeln stehen in der Runde ganz vorn, sind aber abgehakt.
    expect(
      namesOf({
        ...emptyShoppingState(),
        storeOrder: platz('onion', 'milk', 'pasta'),
        checked: { [onion]: HEUTE },
      }),
    ).toEqual(['Milch', 'Nudeln', 'Zwiebeln'])
  })

  it('stellt eigene Posten genauso ein wie berechnete', () => {
    const state: ShoppingState = {
      ...emptyShoppingState(),
      manual: [{ id: 'm1', name: 'Klopapier', amount: null, unit: null }],
      storeOrder: [manualKey('m1'), 'onion'],
    }
    expect(namesOf(state)).toEqual([
      'Klopapier',
      'Zwiebeln',
      'Milch',
      'Nudeln',
    ])
  })
})

describe('Nutzer-Zustand über der Liste', () => {
  const a = recipe('a', 'Auflauf', 2, [
    { ingredientId: 'onion', name: 'Zwiebeln', amount: 200, unit: 'g' },
  ])
  const planned = [plan(a, 2)]
  const onionKey = shoppingKey('onion', 'g')

  it('übernimmt Häkchen', () => {
    const state: ShoppingState = {
      ...emptyShoppingState(),
      checked: { [onionKey]: HEUTE },
    }
    expect(buildShoppingList(planned, catalog, state)[0].checked).toBe(true)
  })

  it('lässt von Hand korrigierte Mengen die berechneten überschreiben', () => {
    const state: ShoppingState = {
      ...emptyShoppingState(),
      overrides: { [onionKey]: 1000 },
    }
    const item = buildShoppingList(planned, catalog, state)[0]
    expect(item.amount).toBe(1000)
    expect(item.edited).toBe(true)
  })
})

/**
 * Die Bremse vor dem Löschen.
 *
 * Am 16.12. hat die Einkaufsliste Martins sämtliche Häkchen weggeworfen: Beim
 * Start kam der Essensplan erst leer aus dem Zwischenspeicher des Geräts, der
 * Aufräumer hielt das für einen geleerten Plan und schrieb das Ergebnis
 * zurück. Diese Tests halten fest, wann überhaupt gelöscht werden darf.
 */
describe('mayPruneMarks', () => {
  const guterBlick = {
    slotsLoading: false,
    recipesLoading: false,
    slotsSynced: true,
    recipesSynced: true,
  }

  it('erlaubt das Aufräumen, wenn alles da und echt ist', () => {
    expect(mayPruneMarks(guterBlick)).toBe(true)
  })

  it('verbietet es, solange etwas lädt', () => {
    expect(mayPruneMarks({ ...guterBlick, slotsLoading: true })).toBe(false)
    expect(mayPruneMarks({ ...guterBlick, recipesLoading: true })).toBe(false)
  })

  /** **Martins Fall.** Der Stand ist da, aber nur aus dem Gerät. */
  it('verbietet es bei einem Stand, der nur aus dem Zwischenspeicher kommt', () => {
    expect(mayPruneMarks({ ...guterBlick, slotsSynced: false })).toBe(false)
    expect(mayPruneMarks({ ...guterBlick, recipesSynced: false })).toBe(false)
  })

  /**
   * **Ein Irrtum von mir, festgehalten.** Hier stand einmal „bei leerem Plan
   * nicht aufräumen", weil ich das für einen kostenlosen zusätzlichen Schutz
   * hielt. Es kostet: Wer sein letztes Rezept aus dem Plan nimmt, fände die
   * Zutaten beim erneuten Einplanen abgehakt vor. Ein leerer Stand vom Server
   * heißt, dass der Plan leer ist — dann wird aufgeräumt.
   */
  it('erlaubt es auch bei leerem Plan, solange der Stand echt ist', () => {
    expect(mayPruneMarks(guterBlick)).toBe(true)
  })
})

describe('pruneShoppingState', () => {
  /**
   * **Die Schärfe dieser Funktion, festgehalten.** Mit leerer Schlüsselmenge
   * löscht sie alles. Das ist richtig so — aber jeder, der sie aufruft, muss
   * wissen, womit er es zu tun hat. Deshalb `mayPruneMarks` davor.
   */
  it('löscht bei leerer Schlüsselmenge jedes Häkchen', () => {
    const state: ShoppingState = {
      ...emptyShoppingState(),
      checked: { a: HEUTE, b: HEUTE, c: HEUTE },
      checkedPlan: { a: ['2026-12-16_dinner|r1|0'] },
    }
    expect(pruneShoppingState(state, new Set())).toMatchObject({
      checked: {},
      checkedPlan: {},
    })
  })

  it('räumt Zustand weg, dessen Posten aus dem Plan geflogen ist', () => {
    const state: ShoppingState = {
      checked: { [shoppingKey('onion', 'g')]: HEUTE, [manualKey('m1')]: HEUTE },
      checkedPlan: {},
      overrides: { [shoppingKey('weg', 'g')]: 5 },
      manual: [{ id: 'm1', name: 'Klopapier', amount: null, unit: null }],
      storeOrder: ['onion', 'weg', manualKey('m1')],
    }

    const pruned = pruneShoppingState(
      state,
      new Set([shoppingKey('onion', 'g')]))

    expect(pruned.checked).toEqual({
      [shoppingKey('onion', 'g')]: HEUTE,
      [manualKey('m1')]: HEUTE,
    })
    expect(pruned.overrides).toEqual({})
    expect(pruned.manual).toHaveLength(1)
  })

  it('lässt die Ladenreihenfolge in Ruhe', () => {
    // **Die Kernprobe dieses Pakets.** Vorher wurde hier zusammengestrichen,
    // was gerade nicht auf der Liste stand — und in der Woche darauf standen
    // die Tomaten wieder irgendwo. Eine Zutat behält ihren Platz im Laden,
    // ob sie diese Woche eingeplant ist oder nicht.
    const state: ShoppingState = {
      ...emptyShoppingState(),
      manual: [{ id: 'm1', name: 'Klopapier', amount: null, unit: null }],
      storeOrder: ['onion', 'weg', manualKey('m1')],
    }

    const pruned = pruneShoppingState(
      state,
      new Set([shoppingKey('onion', 'g')]))

    expect(pruned.storeOrder).toEqual(['onion', 'weg', manualKey('m1')])
  })

  it('wirft nur eigene Posten raus, die es nicht mehr gibt', () => {
    // Die kommen nicht wieder — anders als eine Zutat, die nächste Woche
    // wieder eingeplant sein kann.
    const state: ShoppingState = {
      ...emptyShoppingState(),
      manual: [],
      storeOrder: ['onion', manualKey('geloescht'), 'weg'],
    }

    const pruned = pruneShoppingState(state, new Set())
    expect(pruned.storeOrder).toEqual(['onion', 'weg'])
  })
})

describe('liveShoppingKeys', () => {
  it('nennt die Schlüssel in normalisierter Einheit', () => {
    const a = recipe('a', 'Auflauf', 2, [
      { ingredientId: 'milk', name: 'Milch', amount: 1, unit: 'l' },
    ])
    expect(liveShoppingKeys([plan(a, 2)])).toEqual(
      new Set([shoppingKey('milk', 'ml')]),
    )
  })
})

describe('collectPlanned', () => {
  const a = recipe('a', 'Auflauf', 2, [])
  const recipesById = new Map([['a', a]])

  it('zählt ein mehrfach eingeplantes Rezept auch mehrfach', () => {
    const slots: PlanSlot[] = [
      { key: '2026-08-26_lunch', entries: [{ recipeId: 'a', servings: 2 }] },
      { key: '2026-08-27_dinner', entries: [{ recipeId: 'a', servings: 4 }] },
    ]
    expect(collectPlanned(slots, recipesById)).toHaveLength(2)
  })

  it('überspringt ein zwischenzeitlich gelöschtes Rezept', () => {
    const slots: PlanSlot[] = [
      { key: '2026-08-26_lunch', entries: [{ recipeId: 'weg', servings: 2 }] },
    ]
    expect(collectPlanned(slots, recipesById)).toEqual([])
  })

  it('lässt einen freien Eintrag nicht auf die Einkaufsliste', () => {
    // „Pizza bestellen" hat keine Zutaten. Käme der Eintrag hier durch,
    // stolperte die Berechnung über ein Rezept, das es nie gab.
    const slots: PlanSlot[] = [
      {
        key: '2026-08-26_lunch',
        entries: [{ text: 'Pizza bestellen' }, { recipeId: 'a', servings: 2 }],
      },
    ]
    const planned = collectPlanned(slots, recipesById)
    expect(planned).toHaveLength(1)
    expect(planned[0].recipe.id).toBe('a')
  })
})

describe('byStoreOrder', () => {
  const posten = (key: string, name: string): ShoppingItem => ({
    key,
    name,
    amount: null,
    unit: null,
    positions: [],
    checked: false,
    edited: false,
    manual: false,
    sources: [],
  })

  const runde = byStoreOrder(['onion', 'milk'])
  const zwiebel = posten(shoppingKey('onion', 'g'), 'Zwiebeln')
  const milch = posten(shoppingKey('milk', 'ml'), 'Milch')
  const nudeln = posten(shoppingKey('pasta', 'g'), 'Nudeln')

  it('sortiert nach der Position in der Runde', () => {
    expect(runde(zwiebel, milch)).toBeLessThan(0)
    expect(runde(milch, zwiebel)).toBeGreaterThan(0)
  })

  it('stellt Bekanntes vor Unbekanntes', () => {
    expect(runde(milch, nudeln)).toBeLessThan(0)
    expect(runde(nudeln, milch)).toBeGreaterThan(0)
  })

  it('gibt bei zwei Unbekannten 0 zurück — dann entscheidet der Name', () => {
    // Nicht NaN: Unendlich minus Unendlich wäre genau das, und eine Sortierung
    // mit NaN liefert eine zufällige Reihenfolge.
    const mehl = posten(shoppingKey('flour', 'g'), 'Mehl')
    expect(runde(nudeln, mehl)).toBe(0)
  })

  it('kennt ohne Runde keine Rangfolge', () => {
    const ohne = byStoreOrder([])
    expect(ohne(zwiebel, milch)).toBe(0)
  })

  it('macht die Einheit nicht zum Unterschied', () => {
    // Die Runde merkt sich die Zutat, nicht den Listenschlüssel: Milch in ml
    // und Milch in EL haben denselben Platz im Laden.
    const milchEL = posten(shoppingKey('milk', 'el'), 'Milch')
    expect(runde(milch, milchEL)).toBe(0)
  })
})

/**
 * Martins Fall vom 25.10.: Der Wocheneinkauf war erledigt und abgehakt, dann
 * kam ein drittes One Pot Pasta in den Plan. Die Nudelmenge wuchs — das
 * Häkchen blieb, und die Zeile lag weiter unten im Erledigt-Block. Dort sieht
 * niemand nach, wenn der Einkauf als fertig gilt.
 */
describe('planChange und hasNewDish', () => {
  const a0 = planPosition('2026-10-20_dinner', 'a', 0)
  const a1 = planPosition('2026-10-21_dinner', 'a', 0)
  const b0 = planPosition('2026-10-21_dinner', 'b', 0)

  it('ohne gemerkten Stand gibt es nichts zu vergleichen', () => {
    expect(planChange(undefined, new Set([a0]))).toBeNull()
    expect(hasNewDish(null)).toBe(false)
  })

  it('nennt Dazugekommenes und Weggefallenes', () => {
    expect(planChange([a0], new Set([a1, b0]))).toEqual({
      added: [a1, b0],
      gone: [a0],
    })
  })

  it('ein anderes Rezept ist ein neues Gericht', () => {
    expect(hasNewDish(planChange([a0], new Set([a0, b0])))).toBe(true)
  })

  it('dasselbe Rezept an anderer Stelle ist ein Verschieben', () => {
    expect(hasNewDish(planChange([a0], new Set([a1])))).toBe(false)
  })

  it('verschoben **und** eines dazu bleibt ein neues Gericht', () => {
    expect(hasNewDish(planChange([a0], new Set([a1, b0])))).toBe(true)
  })

  it('nur weggefallen ist kein neues Gericht', () => {
    expect(hasNewDish(planChange([a0, b0], new Set([a0])))).toBe(false)
  })
})

/**
 * Martins Regel vom 27.11., nachdem drei Mechaniken übereinander gewachsen
 * waren und sich gegenseitig ins Gehege kamen:
 *
 * > „Wenn ich was auf den Essensplan raufpacke, packst du die Zutaten in die
 * > Einkaufsliste. Wenn ich die Sachen abstreiche, sind sie abgestrichen. […]
 * > Das ist einfach nur, dass da eine Liste ist, die ich abhaken kann."
 *
 * Kein Zeitfenster, keine Frist, nichts, was ein Häkchen von selbst aufreißt.
 */
describe('Rauf, runter — die Liste folgt dem Plan', () => {
  const nudelKey = shoppingKey('pasta', 'g')
  const nudelrezept = (id: string, name: string, gramm: number) =>
    recipe(id, name, 2, [
      { ingredientId: 'pasta', name: 'Nudeln', amount: gramm, unit: 'g' },
    ])

  it('Rezept eingeplant → Zutaten auf der Liste', () => {
    const liste = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2)],
      catalog,
      emptyShoppingState(),
    )
    expect(liste.map((item) => item.name)).toEqual(['Nudeln'])
    expect(liste[0].amount).toBe(500)
    expect(liste[0].checked).toBe(false)
  })

  it('zwei Gerichte mit derselben Zutat → eine Zeile, Mengen summiert', () => {
    const liste = buildShoppingList(
      [
        plan(nudelrezept('a', 'Spaghetti', 500), 2),
        plan(nudelrezept('b', 'Auflauf', 300), 2),
      ],
      catalog,
      emptyShoppingState(),
    )
    expect(liste).toHaveLength(1)
    expect(liste[0].amount).toBe(800)
  })

  /**
   * **Martins Forderung, zweimal gestellt:** „Ich möchte, wenn ich ein Rezept
   * in den Essensplan einpacke, dass die Zutaten in die Einkaufsliste
   * reinkommen." Also reißt ein dazugekommenes Gericht das Häkchen wieder auf.
   *
   * `checkedPlan` **muss** hier gesetzt sein, sonst beweist der Test nichts:
   * Die Regel vergleicht die gemerkten Plan-Stellen mit den heutigen, und ohne
   * gemerkte Stellen tut sie gar nichts. Genau daran ist die Gegenprobe in
   * Paket U vorbeigelaufen. So steht sie scharf — abgehakt wurde, als nur
   * Spaghetti im Plan stand, danach kamen zwei Gerichte dazu.
   */
  it('ein dazugekommenes Gericht holt die Zutat zurück nach oben', () => {
    const abgehakt = {
      ...emptyShoppingState(),
      checked: { [nudelKey]: HEUTE },
      checkedPlan: { [nudelKey]: [planPosition('2026-10-20_dinner', 'a', 0)] },
    }
    const liste = buildShoppingList(
      [
        plan(nudelrezept('a', 'Spaghetti', 500), 2, '2026-10-20_dinner'),
        plan(nudelrezept('b', 'Auflauf', 300), 2, '2026-10-21_dinner'),
        plan(nudelrezept('c', 'Lasagne', 400), 2, '2026-10-22_dinner'),
      ],
      catalog,
      abgehakt,
    )
    expect(liste[0].checked).toBe(false)
    expect(liste[0].amount).toBe(1200)
  })

  /**
   * **Die Gegenseite, ohne die das Aufreißen wieder zur Plage würde.** Ändert
   * sich am Plan nichts, bleibt das Häkchen liegen — kein Verfallsdatum, kein
   * „jede Woche steht wieder alles offen da".
   */
  it('ohne neues Gericht bleibt abgehakt abgehakt', () => {
    const abgehakt = {
      ...emptyShoppingState(),
      checked: { [nudelKey]: HEUTE },
      checkedPlan: { [nudelKey]: [planPosition('2026-10-20_dinner', 'a', 0)] },
    }
    const liste = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2, '2026-10-20_dinner')],
      catalog,
      abgehakt,
    )
    expect(liste[0].checked).toBe(true)
  })

  /**
   * **Ein verschobenes Gericht ist kein neues.** Dieselbe Rezeptkennung an
   * einem anderen Tag: `hasNewDish` paart die beiden und zählt sie nicht als
   * Zuwachs. Ob wirklich verschoben oder gegessen-und-neu-geplant, kann die
   * App nicht wissen — dafür fragt sie nach (siehe `movedDishes`).
   */
  it('ein bloß verschobenes Gericht reißt das Häkchen nicht auf', () => {
    const abgehakt = {
      ...emptyShoppingState(),
      checked: { [nudelKey]: HEUTE },
      checkedPlan: { [nudelKey]: [planPosition('2026-10-20_dinner', 'a', 0)] },
    }
    const liste = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2, '2026-10-23_dinner')],
      catalog,
      abgehakt,
    )
    expect(liste[0].checked).toBe(true)
  })

  it('kein Zeitfenster: ein Rezept in zwei Monaten zählt mit', () => {
    // Gegen den vorigen Stand rot — das Fenster endete nach acht Tagen.
    const liste = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2, '2027-01-20_dinner')],
      catalog,
      emptyShoppingState(),
    )
    expect(liste.map((item) => item.name)).toEqual(['Nudeln'])
  })

  it('und ein Rezept von vor zwei Wochen ebenso', () => {
    const liste = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2, '2026-10-06_lunch')],
      catalog,
      emptyShoppingState(),
    )
    expect(liste.map((item) => item.name)).toEqual(['Nudeln'])
  })

  it('Rezept raus → Posten weg, Häkchen mit', () => {
    const abgehakt = {
      ...emptyShoppingState(),
      checked: { [nudelKey]: HEUTE },
      checkedPlan: { [nudelKey]: ['2026-10-20_dinner|a|0'] },
    }
    // Ohne Rezept steht nichts mehr auf der Liste …
    expect(buildShoppingList([], catalog, abgehakt)).toEqual([])

    // … und das Aufräumen nimmt das Häkchen mit, damit ein später wieder
    // eingeplantes Rezept **offen** zurückkommt.
    const gekuerzt = pruneShoppingState(abgehakt, new Set())
    expect(gekuerzt.checked).toEqual({})
    expect(gekuerzt.checkedPlan).toEqual({})

    const wieder = buildShoppingList(
      [plan(nudelrezept('a', 'Spaghetti', 500), 2)],
      catalog,
      gekuerzt,
    )
    expect(wieder[0].checked).toBe(false)
  })

  it('die Rückfrage beim Verschieben bleibt', () => {
    const abgehakt = {
      ...emptyShoppingState(),
      checked: { [nudelKey]: HEUTE },
      checkedPlan: { [nudelKey]: [planPosition('2026-10-20_dinner', 'a', 0)] },
    }
    const verschoben = [
      plan(nudelrezept('a', 'Spaghetti', 500), 2, '2026-10-22_dinner'),
    ]
    expect(movedDishes(verschoben, catalog, abgehakt)).toHaveLength(1)
  })
})
