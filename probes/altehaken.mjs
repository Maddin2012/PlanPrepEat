/**
 * Die einmalige Leerung — Martins „Erledigt (132)".
 *
 * Sein Bildschirmfoto vom 27.11. zeigte 132 abgehakte Zutaten und darüber
 * nichts:
 *
 * > „Rezept auf Plan gepackt aber keine Zutaten in der Einkaufsliste."
 *
 * Sie wurden reingepackt — nur sofort abgehakt. Die Marken stammten aus der
 * Zeit der Wochenfrist und galten nach deren Abschaffung für immer.
 *
 * Ein erster Versuch gab jeder Marke noch sieben Tage Nachfrist und lief ins
 * Leere: Die App hatte abgelaufene Marken vorher ohnehin bei jedem Speichern
 * weggeräumt, also **war keine** älter als eine Woche, und die Umstellung
 * entfernte so gut wie nichts. Deshalb jetzt der klare Schnitt.
 *
 * **Diese Probe stellt einen echten alten Stand her** — nicht einen
 * nachgebauten: Sie schreibt in die Ablage, die die App beim Start einliest,
 * und nimmt die Fassungsnummer heraus. Dann lädt sie neu und sieht nach, wo
 * die Zutaten stehen.
 */

import {
  abbruch,
  einplanen,
  pruefer,
  rezept,
  starteApp,
  zumReiter,
} from './helfer.mjs'

const { pruefe, notiz, schluss } = pruefer()
const { browser, page } = await starteApp({ pruefe })

const ABLAGE = 'rezeptbuch:probe'

/** Steht die Zutat oben bei den offenen Posten? */
const istOffen = (name) =>
  page.evaluate((gesucht) => {
    const knopf = [
      ...document.querySelectorAll('main button[aria-label$=" bearbeiten"]'),
    ].find((b) => b.getAttribute('aria-label') === `${gesucht} bearbeiten`)
    if (!knopf) return null
    const erledigt = [...document.querySelectorAll('main section')].some(
      (s) => s.textContent.includes('Erledigt (') && s.contains(knopf),
    )
    return !erledigt
  }, name)

/** Den abgelegten Einkaufszustand ansehen. */
const ablage = () =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? '{}').shopping ?? null,
    ABLAGE,
  )

/** Wie viele Zeilen trägt die Liste insgesamt? */
const zeilen = () =>
  page.evaluate(
    () =>
      document.querySelectorAll('main button[aria-label$=" bearbeiten"]').length,
  )

/**
 * Die Ablage auf eine ältere Welt zurückdrehen: Fassung heraus, Datum der
 * Marken auf `tage` zurück. Genau so sah Martins Gerät aus.
 */
async function zurueckDatieren(tage, fassung) {
  await page.evaluate(
    ([key, zurueck, version]) => {
      const alles = JSON.parse(localStorage.getItem(key))
      const datum = new Date()
      datum.setDate(datum.getDate() - zurueck)
      const iso = datum.toISOString().slice(0, 10)
      if (version === null) delete alles.shopping.rulesVersion
      else alles.shopping.rulesVersion = version
      for (const schluessel of Object.keys(alles.shopping.checked)) {
        alles.shopping.checked[schluessel] = iso
      }
      localStorage.setItem(key, JSON.stringify(alles))
    },
    [ABLAGE, tage, fassung ?? null],
  )
  await page.reload()
  await page.waitForTimeout(1400)
  await abbruch(page)
}

const abhaken = async (name) => {
  await page
    .locator('button[aria-pressed]')
    .filter({ hasText: name })
    .first()
    .click()
  await page.waitForTimeout(900)
  await abbruch(page)
}

// === Aufbau: drei Zutaten einplanen und abhaken ===========================
await rezept(page, 'Spaghetti', {
  zutaten: [
    { name: 'Nudeln', menge: 500, einheit: 'g' },
    { name: 'Zwiebeln', menge: 2, einheit: 'Stück' },
    { name: 'Olivenöl', menge: 50, einheit: 'ml' },
  ],
})
await einplanen(page, 'Spaghetti')
await zumReiter(page, 'Einkauf')

pruefe('die Zutaten stehen zuerst offen da', (await zeilen()) === 3, await zeilen())

for (const name of ['Nudeln', 'Zwiebeln', 'Olivenöl']) await abhaken(name)
pruefe('abgehakt stehen sie unten', (await istOffen('Nudeln')) === false)

const vorher = await ablage()
notiz('abgelegter Stand', {
  checked: Object.keys(vorher?.checked ?? {}).length,
  fassung: vorher?.rulesVersion,
})
pruefe('die Ablage trägt die heutige Fassung', vorher?.rulesVersion === 3,
  vorher?.rulesVersion)

// === 1 · Martins Fall: alte Häkchen, ohne Fassung =========================
await zurueckDatieren(90, null)
await zumReiter(page, 'Einkauf')

const nachher = await ablage()
notiz('nach der Leerung', {
  checked: nachher?.checked,
  fassung: nachher?.rulesVersion,
})
pruefe('alle alten Häkchen sind weg',
  Object.keys(nachher?.checked ?? {}).length === 0, nachher?.checked)
pruefe('die Zutaten stehen wieder offen oben — Martins Fall',
  (await istOffen('Nudeln')) === true && (await istOffen('Olivenöl')) === true)
pruefe('und die Fassung ist eingetragen, damit es einmalig bleibt',
  nachher?.rulesVersion === 3, nachher?.rulesVersion)

await page.screenshot({
  path: new URL('112-altehaken.png', import.meta.url).pathname,
})

// === 2 · Auch ein taufrisches Häkchen geht mit ============================
/*
 * Genau hier scheiterte der erste Versuch: Er gab jeder Marke noch sieben
 * Tage, und weil keine älter war, blieb praktisch alles stehen. Eine Marke
 * von gestern muss also ebenfalls weichen.
 */
for (const name of ['Nudeln', 'Zwiebeln', 'Olivenöl']) await abhaken(name)
await zurueckDatieren(1, null)
await zumReiter(page, 'Einkauf')

const frisch = await ablage()
notiz('gestriges Häkchen nach der Leerung', frisch?.checked)
pruefe('auch ein Häkchen von gestern ist weg',
  Object.keys(frisch?.checked ?? {}).length === 0, frisch?.checked)

// === 3 · Die Zwischenfassung wird mitgenommen =============================
/*
 * Fassung 2 („abgehakt ist abgehakt", ohne Leerung) hat einen Nachmittag
 * gelebt — auf Martins Gerät. Ohne diesen Schritt bliebe ausgerechnet sein
 * Stand liegen.
 */
for (const name of ['Nudeln', 'Zwiebeln', 'Olivenöl']) await abhaken(name)
await zurueckDatieren(30, 2)
await zumReiter(page, 'Einkauf')

const zwischen = await ablage()
notiz('Stand der Zwischenfassung nach dem Start', {
  checked: zwischen?.checked,
  fassung: zwischen?.rulesVersion,
})
pruefe('ein Stand der Fassung 2 wird ebenfalls geleert',
  Object.keys(zwischen?.checked ?? {}).length === 0, zwischen?.checked)

// === 4 · Es passiert genau einmal =========================================
/*
 * Der Kern von „abgehakt ist abgehakt": Steht die Fassung, darf kein Start
 * der Welt noch ein Häkchen wegräumen. Sonst wäre jeder Neustart ein
 * Datenverlust.
 */
await abhaken('Nudeln')
await page.reload()
await page.waitForTimeout(1400)
await abbruch(page)
await zumReiter(page, 'Einkauf')

notiz('Häkchen nach einem gewöhnlichen Neustart', (await ablage())?.checked)
pruefe('bei gesetzter Fassung überlebt ein Häkchen den Neustart',
  (await istOffen('Nudeln')) === false, await istOffen('Nudeln'))

await browser.close()
schluss()
