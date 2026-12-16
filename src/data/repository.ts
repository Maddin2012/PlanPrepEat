import type {
  ISODate,
  Ingredient,
  PlanEntry,
  PlanSlot,
  Recipe,
  ShoppingState,
} from '../domain/types.ts'

export type Unsubscribe = () => void

/**
 * Woher ein Stand kommt — aus dem Zwischenspeicher des Geräts oder vom Server.
 *
 * **Warum das die Oberfläche etwas angeht.** Firestore ruft mit eingeschaltetem
 * Zwischenspeicher sofort auf, noch bevor der Server geantwortet hat. Kennt der
 * Zwischenspeicher die Abfrage nicht, ist dieser erste Aufruf **leer** — und
 * sieht genauso aus wie „da ist wirklich nichts". Wer daraufhin Daten löscht,
 * löscht sie zu Unrecht.
 *
 * Genau das ist am 16.12. passiert: Der Aufräumer der Einkaufsliste hielt den
 * leeren ersten Aufruf für einen geleerten Essensplan und warf Martins sämtliche
 * Häkchen weg — gespeichert, auf allen Geräten.
 *
 * `fromCache` ist deshalb kein Beiwerk, sondern die Antwort auf „darf ich auf
 * diesen Stand hin etwas wegwerfen?".
 */
export interface SnapshotMeta {
  fromCache: boolean
}

/**
 * Beim Speichern eines Rezepts: `undefined` lässt ein vorhandenes Foto
 * unberührt, `null` löscht es, ein String setzt ein neues.
 */
export type PhotoUpdate = string | null | undefined

/** Ein Rezept, wie es das Formular abliefert — ohne die von der Ablage
 *  vergebenen Felder id, createdAt und updatedAt. */
export type RecipeDraft = Omit<Recipe, 'id' | 'createdAt' | 'updatedAt'>

/**
 * Die einzige Schnittstelle, über die die Oberfläche an Daten kommt.
 *
 * Dahinter steckt in der App Firestore, in Entwicklung und Tests eine
 * In-Memory-Ablage. Diese Trennung ist kein Selbstzweck: Sie hält die App
 * ohne Firebase-Projekt lauffähig, und sie ist der Punkt, an dem ein späterer
 * Umzug auf einen eigenen Server (z.B. Raspberry Pi) ansetzen würde, ohne dass
 * eine einzige Komponente angefasst werden muss.
 *
 * Alle `subscribe*`-Methoden rufen den Callback sofort mit dem aktuellen Stand
 * auf und danach bei jeder Änderung — auch bei Änderungen der anderen Person.
 */
export interface Repository {
  /** Kennung des Haushalts, dessen Daten diese Instanz bedient. */
  readonly householdId: string

  subscribeIngredients(listener: (items: Ingredient[]) => void): Unsubscribe
  saveIngredient(ingredient: Ingredient): Promise<void>

  subscribeRecipes(
    listener: (recipes: Recipe[], meta: SnapshotMeta) => void,
  ): Unsubscribe
  /** Lädt das Vollbild nach — es liegt getrennt vom Rezept, damit die
   *  Rezeptliste nicht bei jedem Öffnen Megabytes an Bildern zieht. */
  loadPhoto(recipeId: string): Promise<string | null>
  createRecipe(draft: RecipeDraft, photo: PhotoUpdate): Promise<string>
  updateRecipe(
    id: string,
    draft: RecipeDraft,
    photo: PhotoUpdate,
  ): Promise<void>
  deleteRecipe(id: string): Promise<void>

  /**
   * Die Mahlzeiten-Plätze eines Datumsbereichs, beide Enden eingeschlossen.
   *
   * Der Kalender läuft endlos, deshalb wird immer nur der gerade geladene
   * Ausschnitt abonniert — sonst zöge die App mit den Jahren jeden je
   * geplanten Tag mit sich herum.
   */
  subscribeSlots(
    from: ISODate,
    to: ISODate,
    listener: (slots: PlanSlot[], meta: SnapshotMeta) => void,
  ): Unsubscribe
  /** Leere `entries` löschen den Platz, statt ein leeres Dokument zu hinterlassen. */
  setSlot(key: string, entries: PlanEntry[]): Promise<void>

  subscribeShoppingState(
    listener: (state: ShoppingState) => void,
  ): Unsubscribe
  saveShoppingState(state: ShoppingState): Promise<void>

  /**
   * Wer im Haushalt mitisst — eine Liste von Namen.
   *
   * Sie gehört zum Haushalt und nicht zum Gerät: Wer sie auf dem einen Gerät
   * ergänzt, sieht sie auf dem anderen. Namen sind keine Anmeldung und geben
   * keine Rechte; sie hängen nur als Marke an einem Eintrag im Plan.
   */
  subscribePeople(listener: (people: string[]) => void): Unsubscribe
  savePeople(people: string[]): Promise<void>
}
