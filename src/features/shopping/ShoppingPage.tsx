import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NO_SWIPE } from '../../lib/gesture.ts'
import { Link } from 'react-router-dom'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from '@dnd-kit/modifiers'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  useIngredientMap,
  useRecipes,
  useShoppingState,
  useSlots,
} from '../../data/hooks.ts'
import { useRepository } from '../../data/RepositoryContext.tsx'
import type {
  ManualItem,
  ShoppingItem,
  ShoppingState,
  UnitCode,
} from '../../domain/types.ts'
import type { MovedDish } from '../../domain/aggregate.ts'
import {
  buildShoppingList,
  collectPlanned,
  movedDishes,
  liveShoppingKeys,
  mayPruneMarks,
  manualKey,
  parseManualKey,
  orderKey,
  pruneShoppingState,
  reorderStore,
} from '../../domain/aggregate.ts'
import {
  clearMark,
  dropNote,
  migrateChecks,
  rememberPositions,
  setMark,
} from '../../domain/shoppingMarks.ts'
import { canonical } from '../../domain/undoHistory.ts'
import {
  clearUndo,
  isOwnEcho,
  popUndo,
  pushUndo,
  rememberEcho,
  useUndo,
} from '../../lib/undoStore.ts'
import { UNIT_LABELS, UNIT_ORDER, formatAmount } from '../../domain/units.ts'
import { formatShoppingListText } from '../../domain/exportList.ts'
import {
  CALENDAR_FUTURE_DAYS,
  MEAL_LABELS,
  WEEKDAY_LONG,
  addDays,
  fromISODate,
  parseSlotKey,
  todayISO,
} from '../../domain/planWindow.ts'
import { newId } from '../../data/ids.ts'
import { PageHeader } from '../../components/PageHeader.tsx'
import {
  Button,
  EmptyState,
  Field,
  IconButton,
  Select,
  Sheet,
  Spinner,
  TextInput,
  cx,
} from '../../components/ui.tsx'
import {
  CartIcon,
  CheckIcon,
  CloseIcon,
  GripIcon,
  PlusIcon,
  ShareIcon,
  TrashIcon,
  UndoIcon,
} from '../../components/Icons.tsx'
import { findByName, suggestNames } from '../../domain/shoppingNames.ts'
import { shareText } from '../../lib/share.ts'
import { parseAmount } from '../recipes/ingredientDraft.ts'

/**
 * Ein Platz im Plan, wie ihn Martin lesen würde: „Mittwoch, Abendbrot".
 *
 * Nur der Wochentag, kein Datum: Die Rückfrage betrifft immer die nächsten
 * Tage, und „Mittwoch" ist schneller erfasst als „26.10.".
 */
function slotLabel(key: string): string {
  const platz = parseSlotKey(key)
  if (!platz) return 'einem anderen Tag'
  const tag = WEEKDAY_LONG[fromISODate(platz.date).getDay()]
  return `${tag}, ${MEAL_LABELS[platz.meal]}`
}

export default function ShoppingPage() {
  const repository = useRepository()

  /*
   * **Ab heute, nach vorn ohne Grenze.**
   *
   * Hier standen einmal zwölf Tage — drei zurück, acht voraus. Die acht waren
   * das Ärgernis: Ein Rezept weiter vorn im Plan tauchte auf der Liste
   * schlicht nicht auf. Danach galt gar keine Grenze mehr, und das war die
   * andere Übertreibung: Ein halbes Jahr alte Gerichte standen weiter auf der
   * Liste, nichts fiel je heraus, und die Häkchen wuchsen ins Unendliche.
   *
   * Jetzt zählt, was noch kommt. Nach hinten gar nichts: Gekocht ist gekocht,
   * dafür braucht niemand mehr einzukaufen. Nach vorn so weit, wie der Plan
   * überhaupt reicht. Der Essensplan selbst bleibt davon unberührt — er zeigt
   * weiter alle vergangenen Tage, er ist Martins Gedächtnis.
   */
  const { from, to } = useMemo(() => {
    const heute = todayISO()
    return { from: heute, to: addDays(heute, CALENDAR_FUTURE_DAYS) }
  }, [])

  const {
    data: slots,
    loading: slotsLoading,
    synced: slotsSynced,
  } = useSlots(from, to)
  const {
    data: recipeList,
    loading: recipesLoading,
    synced: recipesSynced,
  } = useRecipes()
  const recipesById = useMemo(
    () => new Map(recipeList.map((recipe) => [recipe.id, recipe])),
    [recipeList],
  )
  const ingredients = useIngredientMap()
  const { data: state, loading: stateLoading } = useShoppingState()

  const [hideDone, setHideDone] = useState(false)
  const [editing, setEditing] = useState<ShoppingItem | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /**
   * Der Rückgängig-Stapel. Er liegt außerhalb dieser Seite und übersteht
   * deshalb einen Wechsel auf einen anderen Reiter — siehe `lib/undoStore.ts`.
   */
  const undoStack = useUndo()
  // Welcher Posten gerade kurz hervorgehoben wird — nach dem Versuch, ihn ein
  // zweites Mal anzulegen.
  const [highlight, setHighlight] = useState<string | null>(null)

  const planned = useMemo(
    () => collectPlanned(slots, recipesById),
    [slots, recipesById],
  )

  const items = useMemo(
    () => buildShoppingList(planned, ingredients, state),
    [planned, ingredients, state],
  )

  /**
   * Aufräumen, wenn ein Rezept aus dem Plan geflogen ist.
   *
   * „Rezept runter → Zutaten runter" gilt auch für das Häkchen: Wer ein
   * Gericht aus dem Plan nimmt und später wieder einplant, soll die Zutaten
   * **offen** vorfinden und nicht abgehakt von einem Einkauf, der längst
   * vorbei ist.
   *
   * Warum als Effekt und nicht in `update`: Dort wird schon aufgeräumt, aber
   * `update` läuft nur, wenn jemand die **Liste** anfasst. Ein Rezept nimmt
   * man im **Essensplan** aus dem Plan — da passiert hier nichts, und das
   * Häkchen blieb liegen.
   *
   * Hier läuft auch die einmalige Leerung alter Häkchen — siehe
   * `migrateChecks`. Dieselbe Schreibstelle, aber **nicht** dieselben Wächter:
   * Die Leerung hängt nicht am Essensplan und soll nicht auf ihn warten.
   *
   * **Die Wächter sind der heikle Teil, und meine waren zu schwach.** Ich habe
   * mich auf `loading` verlassen; das heißt aber nur „der erste Stand ist da",
   * nicht „der Stand stimmt". Firestore ruft mit eingeschaltetem
   * Zwischenspeicher sofort auf, und wenn der die Abfrage nicht kennt, ist
   * dieser erste Aufruf leer. Am 16.12. hat der Aufräumer das für einen
   * geleerten Essensplan gehalten und Martins sämtliche Häkchen gelöscht.
   * Was jetzt davorsteht, steht in `mayPruneMarks`.
   */
  useEffect(() => {
    if (stateLoading) return
    // Erst die Altlast, dann das Aufräumen: `migrateChecks` leert die Häkchen
    // eines alten Standes einmalig, und `pruneShoppingState` wirft alles weg,
    // dessen Rezept nicht mehr im Plan steht. Das Zweite nur, wenn der Blick
    // auf den Plan etwas taugt — sonst bleibt es beim Ersten.
    const umgestellt = migrateChecks(state)
    const sauber = mayPruneMarks({
      slotsLoading,
      recipesLoading,
      slotsSynced,
      recipesSynced,
    })
      ? pruneShoppingState(umgestellt, liveShoppingKeys(planned))
      : umgestellt
    if (canonical(sauber) === canonical(state)) return
    // Das eigene Echo anmelden, sonst hielte die Seite diese Aufräumaktion für
    // eine fremde Änderung und würfe den Rückgängig-Stapel weg.
    rememberEcho(canonical(sauber))
    void repository.saveShoppingState(sauber)
  }, [
    stateLoading,
    slotsLoading,
    recipesLoading,
    slotsSynced,
    recipesSynced,
    state,
    planned,
    repository,
  ])

  /**
   * Die Gerichte, bei denen die App nicht weiß, ob nachgekauft werden muss.
   *
   * Verschoben und „gegessen, dann neu eingeplant" sehen in den Daten gleich
   * aus. Statt zu raten — und sich dabei in der Hälfte der Fälle zu irren —
   * fragt die Liste nach. Ein neues Gericht landet dagegen ohne Rückfrage
   * oben; da ist nichts zweideutig.
   */
  const verschoben = useMemo(
    () => movedDishes(planned, ingredients, state),
    [planned, ingredients, state],
  )

  /**
   * Woraus die Vorschläge beim Tippen kommen: der Zutatenkatalog — alles, was
   * je in einem Rezept stand — und die Namen, die gerade auf der Liste stehen.
   * Der Katalog ist die eigentliche Quelle; die Liste kommt dazu, damit ein
   * eben erst von Hand getippter Posten sofort wiedergefunden wird.
   */
  const knownNames = useMemo(
    () => [
      ...[...ingredients.values()].map((zutat) => zutat.name),
      ...items.map((item) => item.name),
    ],
    [ingredients, items],
  )

  /**
   * Jede Änderung schreibt den ganzen Zustand zurück und räumt dabei auf, was
   * zu keinem Posten mehr gehört — sonst sammelten sich Häkchen von Rezepten an,
   * die längst nicht mehr im Plan stehen.
   *
   * **Hier hängt auch das Rückgängig.** Weil alles auf dieser Seite durch
   * diesen einen Trichter läuft, genügt es, davor den Stand wegzusichern. Die
   * Beschriftung sagt, was zurückgenommen würde; sie steht später in der
   * Meldung, damit man liest, was wiederhergestellt wurde.
   */
  const update = useCallback(
    (label: string, change: (current: ShoppingState) => ShoppingState) => {
      const next = pruneShoppingState(change(state), liveShoppingKeys(planned))
      pushUndo(label, state)
      rememberEcho(canonical(next))
      void repository.saveShoppingState(next)
    },
    [state, planned, repository],
  )

  /**
   * Hat jemand **anderes** die Liste geändert, fliegt der Stapel weg.
   *
   * Der Haushalt hängt an derselben Liste. Käme über die Verbindung die
   * Änderung der anderen Person an und Martin tippte danach auf Rückgängig,
   * würde er ihre Arbeit mitlöschen. Erkannt wird das daran, dass der
   * ankommende Stand nicht das eigene Echo ist.
   *
   * Im Zweifel verschwindet der Knopf, statt falsch zu handeln.
   *
   * **Solange noch geladen wird, wird nicht geurteilt.** Beim Wechsel auf
   * diesen Reiter wird die Seite neu aufgebaut und steht einen Augenblick mit
   * einem leeren Zustand da, bevor der echte eintrifft. Ohne diese Zeile hielte
   * die App diesen leeren Stand für eine fremde Änderung und würfe den Stapel
   * weg — genau der Fall, für den Martin ihn haben wollte.
   */
  useEffect(() => {
    if (stateLoading) return
    if (!isOwnEcho(canonical(state))) clearUndo()
  }, [state, stateLoading])

  /** Einen Schritt zurück. */
  const undo = useCallback(() => {
    const letzter = popUndo()
    if (!letzter) return
    rememberEcho(canonical(letzter.state))
    void repository.saveShoppingState(letzter.state)
    flash(`Rückgängig: ${letzter.label}`)
  }, [repository])

  const toggle = useCallback(
    (item: ShoppingItem) => {
      update(
        item.checked ? `${item.name} wieder offen` : `${item.name} abgehakt`,
        (current) => ({
          ...current,
          // Das Häkchen trägt den Tag, an dem es gesetzt wurde, und gilt eine
          // Woche. Wegnehmen heißt: die Marke löschen, nicht `false` hinschreiben.
          checked: item.checked
            ? clearMark(current.checked, item.key)
            : setMark(current.checked, item.key, todayISO()),
          // Dazu, welche Gerichte die Zutat gerade verlangen. Daran — und nur
          // daran — erkennt die Liste später ein **verschobenes** Gericht und
          // fragt nach. Von sich aus reißt nichts mehr ein Häkchen auf.
          checkedPlan: item.checked
            ? dropNote(current.checkedPlan, item.key)
            : rememberPositions(current.checkedPlan, item.key, item.positions),
        }),
      )
    },
    [update],
  )

  /**
   * Die Antwort auf die Rückfrage zu einem verschobenen Gericht.
   *
   * **Ja** nimmt die Häkchen seiner Zutaten weg — sie stehen wieder offen da.
   * **Nein** schreibt die gemerkten Stellen auf den heutigen Stand fort; damit
   * ist die Frage beantwortet und kommt nicht wieder. Dafür braucht es kein
   * eigenes Feld „schon gefragt": Die Frage entsteht ja gerade daraus, dass
   * gemerkter und heutiger Stand auseinandergehen.
   *
   * Beides läuft durch `update`, damit **Rückgängig** auch hier greift.
   */
  const answerMove = useCallback(
    (dish: MovedDish, wiederDrauf: boolean) => {
      const heutige = new Map(
        items.map((item) => [item.key, item.positions] as const),
      )
      update(
        wiederDrauf
          ? `${dish.name}: Zutaten wieder auf die Liste`
          : `${dish.name}: Zutaten bleiben abgehakt`,
        (current) => {
          let checked = current.checked
          let checkedPlan = current.checkedPlan
          for (const key of dish.keys) {
            if (wiederDrauf) {
              checked = clearMark(checked, key)
              checkedPlan = dropNote(checkedPlan, key)
            } else {
              checkedPlan = rememberPositions(
                checkedPlan,
                key,
                heutige.get(key) ?? [],
              )
            }
          }
          return { ...current, checked, checkedPlan }
        },
      )
      flash(
        wiederDrauf
          ? `Zutaten von ${dish.name} stehen wieder auf der Liste.`
          : `${dish.name} bleibt abgehakt.`,
      )
    },
    [items, update],
  )

  // Die Liste kommt schon sortiert an: offene zuerst, dann die abgehakten.
  const open = items.filter((item) => !item.checked)
  const done = items.filter((item) => item.checked)
  const openCount = open.length

  /**
   * Verschieben — und damit die Ladenreihenfolge fortschreiben.
   *
   * Beim ersten Mal wird die aktuelle Reihenfolge festgeschrieben; vorher ist
   * die Runde leer und alles steht alphabetisch. Abgehakte hängen hinten dran,
   * damit sie ihre Position behalten, wenn das Häkchen später wieder wegfällt.
   *
   * Gemerkt wird über `orderKey`, also je Zutat statt je Listenschlüssel — und
   * über `reorderStore`, damit Zutaten, die gerade nicht auf der Liste stehen,
   * ihren Platz behalten. Ein schlichtes Ersetzen hätte sie verloren.
   *
   * **Die abgehakten Posten fließen hier nicht ein.** Sie hingen früher hinten
   * dran, und zwar mit dem Ziel, ihre Position zu behalten — erreicht wurde das
   * Gegenteil: `reorderStore` füllt jeden sichtbaren Platz neu, also auch den
   * von Zucker, wenn man oben Mehl verschiebt. Lässt man sie weg, bleibt ihr
   * Platz unberührt, und das Verschieben ordnet nur das um, was man gerade
   * sehen und anfassen kann.
   */
  const move = useCallback(
    (fromKey: string, toKey: string) => {
      const keys = open.map((item) => item.key)
      const from = keys.indexOf(fromKey)
      const to = keys.indexOf(toKey)
      if (from === -1 || to === -1 || from === to) return

      keys.splice(to, 0, ...keys.splice(from, 1))
      const visible = [...new Set(keys.map(orderKey))]
      update('Reihenfolge geändert', (current) => ({
        ...current,
        storeOrder: reorderStore(current.storeOrder, visible),
      }))
    },
    [open, update],
  )

  /**
   * Einen eigenen Posten anlegen — nur der Name, wie in Google Notizen. Menge
   * und Einheit kommen bei Bedarf hinterher über das Antippen der Zeile.
   *
   * Er soll unten in der offenen Liste stehen, wo man ihn hingeschrieben hat.
   * Dafür wird — wie beim Verschieben auch — die aktuelle Reihenfolge in die
   * Ladenrunde geschrieben, mit dem neuen Schlüssel am Ende der offenen Posten.
   * Ab dann ist die Liste von Hand sortiert statt alphabetisch.
   */
  const addManual = useCallback(
    (name: string) => {
      /*
       * **Erst nachsehen, ob der Name schon dasteht.** Vorher wurde hier
       * bedingungslos ein neuer Posten angelegt, und aus zweimal „Avocado"
       * wurden zwei Zeilen — auch dann, wenn die erste aus einem Rezept kam:
       * Abgeleitete und eigene Posten liegen in getrennten Schlüsselräumen, der
       * Name ist das Einzige, was sie verbindet.
       *
       * Gibt es ihn schon, wird der vorhandene **wieder geöffnet**: Häkchen
       * weg, damit er aus „Erledigt" zurück nach oben kommt. Genau das ist das
       * Wiederverwenden, um das es geht.
       */
      const vorhanden = findByName(items, name)
      if (vorhanden) {
        update(`${name.trim()} wieder offen`, (current) => ({
          ...current,
          checked: clearMark(current.checked, vorhanden),
          checkedPlan: dropNote(current.checkedPlan, vorhanden),
        }))
        setHighlight(vorhanden)
        setTimeout(() => setHighlight(null), 2600)
        flash(`${name.trim()} steht schon auf der Liste.`)
        return
      }

      const entry: ManualItem = {
        id: newId(),
        name,
        amount: null,
        unit: null,
      }
      const visible = [
        ...new Set(
          [...open.map((item) => item.key), manualKey(entry.id)].map(orderKey),
        ),
      ]
      update(`${name} angelegt`, (current) => ({
        ...current,
        manual: [...current.manual, entry],
        storeOrder: reorderStore(current.storeOrder, visible),
      }))
    },
    [items, open, update],
  )

  function flash(message: string) {
    setToast(message)
    setTimeout(() => setToast(null), 2600)
  }

  /**
   * Ein Symbol für beides: `shareText` weicht auf die Zwischenablage aus, wenn
   * das Gerät keinen Teilen-Dialog hat. Auf dem Handy öffnet sich also Android,
   * am Rechner wird kopiert.
   */
  async function exportList() {
    const text = formatShoppingListText(items)
    const result = await shareText({ title: 'Einkaufsliste', text })
    if (result === 'copied') flash('Liste in die Zwischenablage kopiert.')
    else if (result === 'failed') flash('Das hat leider nicht geklappt.')
  }

  if (stateLoading) {
    return <Spinner label="Einkaufsliste wird geladen …" />
  }

  return (
    <>
      <PageHeader
        brand
        title="Einkaufsliste"
        actions={
          <IconButton
            label="Liste exportieren"
            className="bg-accent text-on-accent active:bg-accent-strong"
            onClick={() => void exportList()}
          >
            <ShareIcon className="size-5" />
          </IconButton>
        }
        below={
          // Auch bei leerer Liste: Wer seinen einzigen eigenen Posten gelöscht
          // hat, braucht den Rückgängig-Knopf gerade dann.
          items.length > 0 || undoStack.length > 0 ? (
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-xs text-ink-500">
                {items.length === 0
                  ? ''
                  : openCount === 0
                    ? 'Alles erledigt'
                    : `${openCount} von ${items.length} offen`}
              </span>

              <div className="flex shrink-0 items-center gap-3">
                {undoStack.length > 0 && (
                  // Die Beschriftung steht nicht im Knopf — bei 390 px wäre
                  // „Rückgängig: Kartoffeln abgehakt" neben allem anderen nicht
                  // unterzubringen. Sie steht in der Vorlesehilfe und nach dem
                  // Tippen in der Meldung.
                  <button
                    type="button"
                    onClick={undo}
                    aria-label={`Rückgängig: ${undoStack[0].label}`}
                    className="flex items-center gap-1 text-xs font-medium text-accent-text"
                  >
                    <UndoIcon className="size-4" />
                    Rückgängig
                  </button>
                )}
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideDone(!hideDone)}
                    className="text-xs font-medium text-accent-text"
                  >
                    {hideDone ? 'Erledigte einblenden' : 'Erledigte ausblenden'}
                  </button>
                )}
              </div>
            </div>
          ) : undefined
        }
      />

      {items.length === 0 && (
        <EmptyState
          icon={<CartIcon className="size-12" />}
          title="Die Liste ist noch leer"
          description="Plan ein paar Rezepte ein — die Zutaten landen dann automatisch hier."
          action={
            <Link to="/plan">
              <Button variant="secondary">Zum Essensplan</Button>
            </Link>
          }
        />
      )}

      {/* Die Eingabezeile steht auch bei leerer Liste da: Sonst käme man ohne
          eingeplante Rezepte gar nicht an einen eigenen Posten heran. */}
      <div className="space-y-5 px-4 pt-4 pb-6">
        {/*
          Die Rückfrage steht **oben**, vor der Liste: Sie entscheidet darüber,
          was in der Liste fehlt, und wäre weiter unten genau das, was man im
          Laden übersieht.
        */}
        {verschoben.map((dish) => (
          <div
            key={`${dish.recipeId}|${dish.from}|${dish.to}`}
            className="rounded-2xl bg-surface p-3 ring-1 ring-accent"
          >
            <p className="text-sm leading-relaxed text-ink-900">
              <span className="font-semibold">{dish.name}</span> steht jetzt am{' '}
              {slotLabel(dish.to)} statt am {slotLabel(dish.from)}. Zutaten
              wieder auf die Liste?
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button
                className="flex-1"
                onClick={() => answerMove(dish, true)}
              >
                Ja, wieder drauf
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => answerMove(dish, false)}
              >
                Nein, hab ich noch
              </Button>
            </div>
          </div>
        ))}

        <div className="space-y-2">
          <SortableList
            items={open}
            highlight={highlight}
            onMove={move}
            onToggle={toggle}
            onEdit={setEditing}
          />
          <AddItemRow onAdd={addManual} names={knownNames} />
        </div>

        {!hideDone && done.length > 0 && (
          <section>
            <h2 className="mb-1.5 px-1 text-xs font-semibold tracking-wide text-ink-400 uppercase">
              Erledigt ({done.length})
            </h2>
            <ul className="divide-y divide-clay-200/70 overflow-hidden rounded-2xl bg-surface ring-1 ring-clay-200">
              {done.map((item) => (
                <li key={item.key} className={cx(item.key === highlight && 'ring-1 ring-accent')}>
                  <ItemRow
                    item={item}
                    onToggle={() => toggle(item)}
                    onEdit={() => setEditing(item)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

      </div>

      {editing && (
        <EditItemSheet
          item={editing}
          onClose={() => setEditing(null)}
          onSave={(values) => {
            const item = editing
            const id = parseManualKey(item.key)

            update(`${item.name} geändert`, (current) =>
              // Bei einem eigenen Posten wird der Posten selbst geändert, bei
              // einem aus dem Rezept berechneten nur die Menge überschrieben.
              id
                ? {
                    ...current,
                    manual: current.manual.map((entry) =>
                      entry.id === id
                        ? {
                            ...entry,
                            name: values.name ?? entry.name,
                            amount: values.amount,
                            // Eine Einheit ohne Menge sagt nichts aus.
                            unit: values.amount === null ? null : values.unit,
                          }
                        : entry,
                    ),
                  }
                : {
                    ...current,
                    overrides: {
                      ...current.overrides,
                      [item.key]: values.amount ?? 0,
                    },
                  },
            )
            setEditing(null)
          }}
          onReset={() => {
            const key = editing.key
            update(`${editing.name} auf die berechnete Menge zurück`, (current) => {
              const { [key]: _dropped, ...rest } = current.overrides
              return { ...current, overrides: rest }
            })
            setEditing(null)
          }}
          // Nur eigene Posten lassen sich löschen; bei einer Rezeptzutat bietet
          // das Blatt den Knopf gar nicht erst an.
          onRemove={() => {
            const item = editing
            update(`${item.name} gelöscht`, (current) => ({
              ...current,
              manual: current.manual.filter(
                (entry) => manualKey(entry.id) !== item.key,
              ),
            }))
            setEditing(null)
          }}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl bg-overlay px-4 py-3 text-center text-sm text-on-overlay shadow-lg">
          {toast}
        </div>
      )}
    </>
  )
}

/**
 * Die Zeile zum Anlegen eigener Posten, nach dem Vorbild von Google Notizen.
 *
 * Ruhend steht dort nur „+ Listeneintrag". Ein Tipp macht daraus eine Zeile im
 * Zuschnitt der Liste mit Textfeld und einem X zum Verwerfen — kein Formular,
 * kein Blatt, das sich über die Liste legt. Enter legt den Posten an und öffnet
 * gleich die nächste Zeile, damit man mehrere hintereinander schreiben kann.
 */
function AddItemRow({
  onAdd,
  names,
}: {
  onAdd: (name: string) => void
  /** Woraus die Vorschläge kommen: Zutatenkatalog plus die aktuelle Liste. */
  names: string[]
}) {
  const [writing, setWriting] = useState(false)
  const [name, setName] = useState('')
  const feld = useRef<HTMLInputElement>(null)

  const vorschlaege = useMemo(() => suggestNames(names, name), [names, name])

  function open() {
    setName('')
    setWriting(true)
  }

  function discard() {
    setName('')
    setWriting(false)
  }

  /** Legt den Posten an, sofern etwas dasteht. Meldet, ob es dazu kam. */
  function commit(): boolean {
    const trimmed = name.trim()
    if (!trimmed) return false
    onAdd(trimmed)
    setName('')
    return true
  }

  if (!writing) {
    return (
      <button
        type="button"
        onClick={open}
        className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-ink-400 transition-colors active:bg-clay-100"
      >
        <PlusIcon className="size-5 shrink-0" />
        <span className="text-sm">Listeneintrag</span>
      </button>
    )
  }

  /** Einen Vorschlag übernehmen und gleich weiterschreiben können. */
  function take(vorschlag: string) {
    onAdd(vorschlag)
    setName('')
    feld.current?.focus()
  }

  return (
    <div>
    <div className="flex items-stretch overflow-hidden rounded-2xl bg-surface ring-1 ring-clay-200">
      <span className="flex items-center pl-3">
        <span className="size-6 shrink-0 rounded-md border-2 border-clay-300" />
      </span>

      <input
        autoFocus
        ref={feld}
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Listeneintrag"
        aria-label="Neuer Listeneintrag"
        className="min-w-0 flex-1 bg-transparent px-3 py-3 text-ink-900 outline-none placeholder:text-ink-400"
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            // Nach dem Anlegen bleibt der Fokus stehen, die Zeile ist wieder
            // leer — so schreibt man mehrere Posten hintereinander.
            if (!commit()) discard()
          } else if (event.key === 'Escape') {
            discard()
          }
        }}
        onBlur={() => {
          // Wegtippen zählt als Übernehmen, wenn etwas dasteht — sonst wäre das
          // Getippte weg, obwohl man es sichtbar hingeschrieben hat.
          commit()
          setWriting(false)
        }}
      />

      <button
        type="button"
        aria-label="Eintrag verwerfen"
        // Vor dem Verlassen des Feldes zuschlagen: onBlur würde sonst zuerst
        // laufen und den Posten anlegen, den dieser Knopf gerade wegwerfen soll.
        onMouseDown={(event) => event.preventDefault()}
        onClick={discard}
        className="flex shrink-0 items-center px-3 text-ink-400 transition-colors active:text-ink-600"
      >
        <CloseIcon className="size-5" />
      </button>
    </div>

      {/*
        Vorschläge aus dem Zutatenkatalog. Sie finden auch über eine
        Buchstabenfolge („AVC" → „Avocado"), was ein `<datalist>` wie im
        Rezeptformular nicht kann — deshalb steht hier eine eigene Liste.
      */}
      {vorschlaege.length > 0 && (
        <ul
          aria-label="Vorschläge"
          className="mt-1.5 flex flex-wrap gap-1.5 px-1"
        >
          {vorschlaege.map((vorschlag) => (
            <li key={vorschlag}>
              <button
                type="button"
                // Wie beim Verwerfen-Knopf: Ohne das liefe erst `onBlur` und
                // legte den halb getippten Text als eigenen Posten an.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => take(vorschlag)}
                className="min-h-9 rounded-full bg-clay-100 px-3 text-sm text-ink-700 transition-colors active:bg-clay-200"
              >
                {vorschlag}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ItemRow({
  item,
  onToggle,
  onEdit,
  handle,
}: {
  item: ShoppingItem
  onToggle: () => void
  onEdit: () => void
  /** Der Anfasser zum Verschieben, nur bei offenen Posten. */
  handle?: ReactNode
}) {
  return (
    <div className="flex items-stretch">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={item.checked}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left transition-colors active:bg-clay-50"
      >
        <span
          className={cx(
            'flex size-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
            item.checked
              ? 'border-accent bg-accent text-on-accent'
              : 'border-clay-300',
          )}
        >
          {item.checked && <CheckIcon className="size-4" strokeWidth={2.5} />}
        </span>

        <span className="min-w-0 flex-1">
          <span
            className={cx(
              'block truncate',
              item.checked ? 'text-ink-400 line-through' : 'text-ink-900',
            )}
          >
            {item.name}
          </span>
          {item.sources.length > 1 && !item.checked && (
            <span className="block truncate text-xs text-ink-400">
              {item.sources.join(' · ')}
            </span>
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={onEdit}
        aria-label={`${item.name} bearbeiten`}
        className={cx(
          'flex shrink-0 items-center gap-1 px-3 text-sm font-medium tabular-nums transition-colors active:bg-clay-50',
          item.checked ? 'text-ink-400' : 'text-ink-600',
        )}
      >
        {formatAmount(item.amount, item.unit) || '–'}
        {item.edited && (
          <span
            title="Menge von Hand geändert"
            className="size-1.5 rounded-full bg-accent"
          />
        )}
      </button>

      {handle}
    </div>
  )
}

/**
 * Der verschiebbare Teil der Liste — die offenen Posten.
 *
 * Gezogen wird ausschließlich am Anfasser rechts. Läge der Griff auf der ganzen
 * Zeile, kämen sich Wischen zum Scrollen und Ziehen zum Sortieren dauernd in
 * die Quere, und Antippen zum Abhaken gleich mit.
 */
function SortableList({
  items,
  onMove,
  highlight,
  onToggle,
  onEdit,
}: {
  items: ShoppingItem[]
  /** Der Posten, der gerade kurz hervorgehoben wird, oder `null`. */
  highlight: string | null
  onMove: (fromKey: string, toKey: string) => void
  onToggle: (item: ShoppingItem) => void
  onEdit: (item: ShoppingItem) => void
}) {
  const sensors = useSensors(
    // Erst nach ein paar Pixeln Bewegung greifen, sonst zählt schon ein
    // Antippen des Griffs als Ziehen.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  if (items.length === 0) return null

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) {
          onMove(String(active.id), String(over.id))
        }
      }}
    >
      <SortableContext
        items={items.map((item) => item.key)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="divide-y divide-clay-200/70 overflow-hidden rounded-2xl bg-surface ring-1 ring-clay-200">
          {items.map((item) => (
            <SortableRow
              key={item.key}
              item={item}
              highlight={item.key === highlight}
              onToggle={() => onToggle(item)}
              onEdit={() => onEdit(item)}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

function SortableRow({
  item,
  highlight,
  onToggle,
  onEdit,
}: {
  item: ShoppingItem
  highlight: boolean
  onToggle: () => void
  onEdit: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.key })

  return (
    <li
      ref={(element) => {
        setNodeRef(element)
        // Der wiedergefundene Posten rückt ins Bild — er kann weit unten
        // stehen, und ohne das sähe man nur die Meldung.
        if (highlight) {
          element?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        'bg-surface',
        // Die gezogene Zeile über die anderen legen, sonst verschwindet sie
        // beim Vorbeiziehen unter der Nachbarzeile.
        isDragging && 'relative z-10 shadow-lg ring-1 ring-accent',
        highlight && 'relative z-10 ring-1 ring-accent',
      )}
    >
      <ItemRow
        item={item}
        onToggle={onToggle}
        onEdit={onEdit}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            aria-label={`${item.name} verschieben`}
            // Hier wird gezogen, nicht gewischt: Ohne diese Marke wechselte
            // beim Umsortieren der Reiter.
            {...{ [NO_SWIPE]: true }}
            // touch-none verhindert, dass der Browser die Geste als Scrollen
            // beansprucht, bevor dnd-kit sie überhaupt zu sehen bekommt.
            className="flex shrink-0 touch-none items-center px-2.5 text-clay-300 transition-colors active:text-ink-500"
            {...attributes}
            {...listeners}
          >
            <GripIcon className="size-5" />
          </button>
        }
      />
    </li>
  )
}

/** Was das Blatt zurückmeldet. Wohin es gehört, entscheidet die Seite. */
interface ItemEdit {
  /** Nur bei eigenen Posten — abgeleitete tragen den Namen der Zutat. */
  name?: string
  /** null heißt „ohne Mengenangabe". */
  amount: number | null
  unit: UnitCode | null
}

/**
 * Einen Posten bearbeiten.
 *
 * Bei einem eigenen Posten steht hier alles, was er hat — Name, Menge, Einheit.
 * Das ist seit dem Wegfall des Hinzufügen-Blattes die einzige Stelle dafür: Die
 * Zeile unter der Liste legt bewusst nur den Namen an, wie in Google Notizen.
 * Bei einem aus dem Rezept berechneten Posten geht es nur um die Menge; Name
 * und Einheit kommen aus der Zutat und wären hier fehl am Platz.
 */
function EditItemSheet({
  item,
  onClose,
  onSave,
  onReset,
  onRemove,
}: {
  item: ShoppingItem
  onClose: () => void
  onSave: (values: ItemEdit) => void
  onReset: () => void
  onRemove: () => void
}) {
  const [name, setName] = useState(item.name)
  const [value, setValue] = useState(
    item.amount === null ? '' : String(item.amount).replace('.', ','),
  )
  const [unit, setUnit] = useState<UnitCode>(item.unit ?? 'stk')

  function submit() {
    const parsed = parseAmount(value)
    onSave({
      name: item.manual ? name.trim() || item.name : undefined,
      amount: parsed > 0 ? parsed : null,
      unit,
    })
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={item.name}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Abbrechen
          </Button>
          <Button className="flex-[2]" onClick={submit}>
            Übernehmen
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {item.manual && (
          <Field label="Name">
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
        )}

        {item.manual ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Menge" hint="Optional.">
              <TextInput
                inputMode="decimal"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="1"
              />
            </Field>
            <Field label="Einheit">
              <Select
                value={unit}
                onChange={(event) => setUnit(event.target.value as UnitCode)}
              >
                {UNIT_ORDER.map((entry) => (
                  <option key={entry} value={entry}>
                    {UNIT_LABELS[entry]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : (
          <Field
            label="Menge"
            hint={
              item.unit
                ? `In ${UNIT_LABELS[item.unit]}. Gilt nur für diese Einkaufsliste, das Rezept bleibt unverändert.`
                : 'Gilt nur für diese Einkaufsliste.'
            }
          >
            <TextInput
              autoFocus
              inputMode="decimal"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </Field>
        )}
      </div>

      {item.sources.length > 0 && (
        <p className="mt-4 text-xs leading-relaxed text-ink-400">
          Kommt aus: {item.sources.join(', ')}
        </p>
      )}

      <div className="mt-5 space-y-2">
        {item.edited && (
          <Button variant="secondary" block onClick={onReset}>
            Auf die berechnete Menge zurücksetzen
          </Button>
        )}
        {/*
          Löschen gibt es nur bei eigenen Posten. Eine Rezeptzutat steht auf der
          Liste, weil das Rezept im Plan steht — sie hier wegzunehmen hieße, der
          Liste zu widersprechen, statt den Plan zu ändern. Was man nicht
          braucht, hakt man ab.
        */}
        {item.manual && (
          <Button variant="ghost" block className="text-red-600" onClick={onRemove}>
            <TrashIcon className="size-5" />
            Posten löschen
          </Button>
        )}
      </div>
    </Sheet>
  )
}
