/**
 * Die App darf beim Start keine Häkchen wegwerfen.
 *
 * Martin, 16.12.: „Wir haben wieder Zutaten auf der Liste stehen, die
 * eigentlich schon längst abgestrichen waren." Querbeet, so ziemlich alles —
 * und ohne dass er etwas eingeplant hatte.
 *
 * **Der Wettlauf dahinter.** Firestore ruft mit eingeschaltetem
 * Zwischenspeicher sofort auf, noch bevor der Server geantwortet hat. Kennt
 * der Zwischenspeicher die Abfrage nicht, ist dieser erste Aufruf leer. Der
 * Aufräumer der Einkaufsliste hielt das für einen geleerten Essensplan, warf
 * jedes Häkchen weg und **speicherte** das — auf allen Geräten. Kurz darauf
 * kam der echte Plan, und die Liste stand wieder offen da.
 *
 * Seit dem 27.11. beginnt die Abfrage bei **heute**, der Bereich ist also
 * jeden Tag ein anderer — und damit jeden Tag eine Abfrage, die der
 * Zwischenspeicher so noch nie beantwortet hat.
 *
 * **Diese Probe spielt genau diesen Wettlauf durch.** Über
 * `?planVerzoegert=600` liefert die Speicher-Ablage erst einen leeren Plan
 * „aus dem Zwischenspeicher" und 600 ms später den echten. Gemessen wird, ob
 * die Häkchen das überleben. Ein Wettlauf lässt sich anders im Browser nicht
 * ehrlich nachstellen, und bei genau diesem ist zweimal etwas unwiederbringlich
 * verloren gegangen.
 */

import {
  ORT,
  abbruch,
  einplanen,
  pruefer,
  rezept,
  starteApp,
  zumReiter,
} from './helfer.mjs'

const { pruefe, notiz, schluss } = pruefer()
const { browser, page } = await starteApp({ pruefe })

const ZUTATEN = ['Nudeln', 'Zwiebeln', 'Olivenöl']

/** Wie viele Zeilen trägt die Liste, und wie viele davon sind abgehakt? */
const stand = () =>
  page.evaluate(() => {
    const knoepfe = [...document.querySelectorAll('main button[aria-pressed]')]
    return {
      zeilen: document.querySelectorAll('main button[aria-label$=" bearbeiten"]')
        .length,
      abgehakt: knoepfe.filter(
        (b) => b.getAttribute('aria-pressed') === 'true',
      ).length,
    }
  })

/** Die abgelegten Häkchen direkt aus der Ablage. */
const haekchen = () =>
  page.evaluate(() =>
    Object.keys(
      JSON.parse(localStorage.getItem('rezeptbuch:probe') ?? '{}').shopping
        ?.checked ?? {},
    ),
  )

// === Aufbau: einplanen und alles abhaken ==================================
await rezept(page, 'Spaghetti', {
  zutaten: [
    { name: 'Nudeln', menge: 500, einheit: 'g' },
    { name: 'Zwiebeln', menge: 2, einheit: 'Stück' },
    { name: 'Olivenöl', menge: 50, einheit: 'ml' },
  ],
})
await einplanen(page, 'Spaghetti')
await zumReiter(page, 'Einkauf')

for (const name of ZUTATEN) {
  await page
    .locator('button[aria-pressed]')
    .filter({ hasText: name })
    .first()
    .click()
  await page.waitForTimeout(700)
}
await abbruch(page)

const vorher = await stand()
notiz('vor dem Neustart', { ...vorher, abgelegt: await haekchen() })
pruefe('alle drei Zutaten sind abgehakt', vorher.abgehakt === 3, vorher)

// === Der Wettlauf =========================================================
/*
 * Direkt auf die Einkaufsliste neu laden — genau wie Martin, der die App
 * dort aufhat. Der Plan kommt erst leer, dann echt.
 */
await page.goto(`${ORT}?planVerzoegert=600#/einkaufsliste`)
await page.waitForTimeout(400)
await abbruch(page)

// Mitten im Wettlauf: Der Plan ist noch leer, die Liste also leer. Das ist
// in Ordnung — gemessen wird, was die App in diesem Moment **wegwirft**.
const waehrend = await haekchen()
notiz('mitten im Wettlauf, abgelegte Häkchen', waehrend)
pruefe(
  'während der leere Plan ansteht, bleiben die Häkchen in der Ablage',
  waehrend.length === 3,
  waehrend,
)

await page.waitForTimeout(1400)
await abbruch(page)

const nachher = await stand()
notiz('nachdem der echte Plan da ist', {
  ...nachher,
  abgelegt: await haekchen(),
})
pruefe('die drei Zutaten stehen wieder da', nachher.zeilen === 3, nachher)
pruefe(
  'und sie sind immer noch abgehakt — Martins Fall',
  nachher.abgehakt === 3,
  nachher,
)

await page.screenshot({
  path: new URL('113-wegwerfen.png', import.meta.url).pathname,
})

// === Das Aufräumen tut aber weiter seinen Dienst ==========================
/*
 * Der Wächter darf nicht so scharf sein, dass gar nicht mehr aufgeräumt
 * wird: Nimmt man das Rezept wirklich aus dem Plan, müssen Posten **und**
 * Häkchen verschwinden. Ohne diese Prüfung wäre „nie löschen" eine grüne
 * Probe.
 */
await zumReiter(page, 'Essensplan')
await page
  .locator('button[aria-label^="Mittagessen am"]')
  .filter({ hasText: 'Spaghetti' })
  .first()
  .click()
await page.waitForTimeout(600)
await page.getByRole('button', { name: 'Vom Plan nehmen' }).first().click()
await page.waitForTimeout(500)
await page.getByRole('button', { name: 'Fertig' }).click()
await page.waitForTimeout(900)
await abbruch(page)
await zumReiter(page, 'Einkauf')
await page.waitForTimeout(600)

notiz('nachdem das Rezept wirklich aus dem Plan ist', {
  ...(await stand()),
  abgelegt: await haekchen(),
})
pruefe(
  'ein wirklich entferntes Rezept räumt seine Häkchen weiterhin weg',
  (await haekchen()).length === 0,
  await haekchen(),
)

await browser.close()
schluss()
