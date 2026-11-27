/**
 * Häkchen aus der Zeit der Wochenfrist dürfen keine Zutat verschlucken.
 *
 * Martin, direkt nach der Umstellung: „Es werden keine Zutaten mehr in die
 * Einkaufsliste reingepackt, wenn ich ein Rezept draufpacke."
 *
 * Sie wurden reingepackt — nur sofort abgehakt. Seine Häkchen stammten aus
 * der Zeit, als sie nach sieben Tagen verfielen; seit „abgehakt ist abgehakt"
 * galten sie für immer, und jede neu eingeplante Zutat rutschte gleich in den
 * Erledigt-Block.
 *
 * **Diese Probe stellt einen echten alten Stand her** — nicht einen
 * nachgebauten: Sie schreibt in die Ablage, die die App beim Start einliest,
 * nimmt die Fassungsnummer heraus und datiert das Häkchen zurück. Dann lädt
 * sie neu und sieht nach, wo die Zutat steht.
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

/**
 * Die Ablage auf die alte Welt zurückdrehen: Fassung raus, Häkchen zurück
 * datiert. Genau so sah Martins Gerät am Tag des Updates aus.
 */
async function zurueckDatieren(tage) {
  await page.evaluate(
    ([key, zurueck]) => {
      const alles = JSON.parse(localStorage.getItem(key))
      const datum = new Date()
      datum.setDate(datum.getDate() - zurueck)
      const iso = datum.toISOString().slice(0, 10)
      delete alles.shopping.rulesVersion
      for (const schluessel of Object.keys(alles.shopping.checked)) {
        alles.shopping.checked[schluessel] = iso
      }
      localStorage.setItem(key, JSON.stringify(alles))
    },
    [ABLAGE, tage],
  )
  await page.reload()
  await page.waitForTimeout(1200)
  await abbruch(page)
}

// === Aufbau: einplanen und abhaken =======================================
await rezept(page, 'Spaghetti', {
  zutaten: [{ name: 'Nudeln', menge: 500, einheit: 'g' }],
})
await einplanen(page, 'Spaghetti')
await zumReiter(page, 'Einkauf')

pruefe('die Zutat steht zuerst offen da', (await istOffen('Nudeln')) === true)

await page
  .locator('button[aria-pressed]')
  .filter({ hasText: 'Nudeln' })
  .first()
  .click()
await page.waitForTimeout(900)
await abbruch(page)
pruefe('abgehakt steht sie unten', (await istOffen('Nudeln')) === false)

const vorher = await ablage()
notiz('abgelegter Stand', { checked: vorher?.checked, fassung: vorher?.rulesVersion })
pruefe('die Ablage trägt die neue Fassung', vorher?.rulesVersion === 2, vorher?.rulesVersion)

// === 1 · Ein zwei Wochen altes Häkchen muss weichen ======================
await zurueckDatieren(14)
await zumReiter(page, 'Einkauf')

const nachher = await ablage()
notiz('nach der Umstellung', {
  checked: nachher?.checked,
  fassung: nachher?.rulesVersion,
})
pruefe('das alte Häkchen ist weg', Object.keys(nachher?.checked ?? {}).length === 0,
  nachher?.checked)
pruefe('die Zutat steht wieder offen oben — Martins Fall',
  (await istOffen('Nudeln')) === true, await istOffen('Nudeln'))
pruefe('und die Fassung ist eingetragen, damit es einmalig bleibt',
  nachher?.rulesVersion === 2, nachher?.rulesVersion)

await page.screenshot({
  path: new URL('112-altehaken.png', import.meta.url).pathname,
})

// === 2 · Ein frisches Häkchen überlebt die Umstellung ====================
await page
  .locator('button[aria-pressed]')
  .filter({ hasText: 'Nudeln' })
  .first()
  .click()
await page.waitForTimeout(900)
await abbruch(page)
await zurueckDatieren(1)
await zumReiter(page, 'Einkauf')

const frisch = await ablage()
notiz('frisches Häkchen nach der Umstellung', frisch?.checked)
pruefe('ein Häkchen von gestern bleibt stehen',
  Object.keys(frisch?.checked ?? {}).length === 1, frisch?.checked)
pruefe('die Zutat liegt weiter unten', (await istOffen('Nudeln')) === false)

// === 3 · Es passiert genau einmal ========================================
/*
 * Der Kern von „abgehakt ist abgehakt": Ist die Fassung einmal eingetragen,
 * darf kein Alter der Welt ein Häkchen noch wegräumen. Sonst wäre die
 * Wochenfrist durch die Hintertür zurück.
 */
await page.evaluate(
  ([key]) => {
    const alles = JSON.parse(localStorage.getItem(key))
    for (const schluessel of Object.keys(alles.shopping.checked)) {
      alles.shopping.checked[schluessel] = '2026-01-01'
    }
    localStorage.setItem(key, JSON.stringify(alles))
  },
  [ABLAGE],
)
await page.reload()
await page.waitForTimeout(1200)
await abbruch(page)
await zumReiter(page, 'Einkauf')

notiz('uraltes Häkchen bei gesetzter Fassung', (await ablage())?.checked)
pruefe('ein uraltes Häkchen bleibt stehen, sobald die Fassung sitzt',
  (await istOffen('Nudeln')) === false, await istOffen('Nudeln'))

await browser.close()
schluss()
