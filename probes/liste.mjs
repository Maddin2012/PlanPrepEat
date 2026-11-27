/**
 * Die Einkaufsliste folgt dem Plan — sonst nichts.
 *
 * Martin, nachdem drei Mechaniken übereinander gewachsen waren:
 *
 * > „Wenn ich was auf den Essensplan raufpacke, packst du die Zutaten in die
 * > Einkaufsliste. Wenn ich die Sachen abstreiche, sind sie abgestrichen. […]
 * > Das ist einfach nur, dass da eine Liste ist, die ich abhaken kann."
 *
 * **Prüfung 4 ist die entscheidende:** Ein drittes Gericht mit derselben Zutat
 * holt sie zurück nach oben. Das ist Martins zweimal gestellte Forderung —
 * „Rezept einplanen, Zutaten auf die Liste". Hier stand einmal das Gegenteil:
 * Ein Zwischenstand ließ jedes Häkchen unantastbar liegen, und weil außerdem
 * keine Zeitgrenze mehr galt, wuchs die Erledigt-Liste auf 132 Posten an, die
 * jede neue Zutat verschluckten.
 *
 * **Prüfung 7** hält die Gegenseite fest: Was in der Vergangenheit liegt, ist
 * gekocht und gehört nicht mehr auf den Einkaufszettel.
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

/** Eine Zeile ausmessen — samt Stelle im Baum. */
const zeile = (name) =>
  page.evaluate((gesucht) => {
    const knopf = [
      ...document.querySelectorAll('main button[aria-label$=" bearbeiten"]'),
    ].find((b) => b.getAttribute('aria-label') === `${gesucht} bearbeiten`)
    if (!knopf) return null
    const reihe = knopf.closest('li')
    const erledigt = [...document.querySelectorAll('main section')].some(
      (s) => s.textContent.includes('Erledigt (') && s.contains(knopf),
    )
    return {
      menge: knopf.textContent.trim(),
      abgehakt:
        reihe
          .querySelector('button[aria-pressed]')
          ?.getAttribute('aria-pressed') === 'true',
      offen: !erledigt,
    }
  }, name)

/** Wie viele Zeilen die Liste insgesamt hat. */
const zeilen = () =>
  page.evaluate(
    () =>
      document.querySelectorAll('main button[aria-label$=" bearbeiten"]').length,
  )

const umhaken = async (name) => {
  await page
    .locator('button[aria-pressed]')
    .filter({ hasText: name })
    .first()
    .click()
  await page.waitForTimeout(700)
}

async function vomPlanNehmen(name, mahlzeit = 'Mittagessen') {
  await zumReiter(page, 'Essensplan')
  await page
    .locator(`button[aria-label^="${mahlzeit} am"]`)
    .filter({ hasText: name })
    .first()
    .click()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Vom Plan nehmen' }).first().click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Fertig' }).click()
  await page.waitForTimeout(800)
  await abbruch(page)
}

// === Aufbau ==============================================================
const nudeln = (menge) => [{ name: 'Nudeln', menge, einheit: 'g' }]
await rezept(page, 'Spaghetti', { zutaten: nudeln(500) })
await rezept(page, 'Auflauf', { zutaten: nudeln(300) })
await rezept(page, 'Lasagne', { zutaten: nudeln(400) })

// === 1 · Rezept rauf → Zutaten rauf ======================================
await einplanen(page, 'Spaghetti')
await zumReiter(page, 'Einkauf')

const eins = await zeile('Nudeln')
notiz('nach dem ersten Rezept', eins)
pruefe('die Zutat steht offen auf der Liste',
  eins?.offen === true && eins?.abgehakt === false, eins)
pruefe('mit der Menge des Rezepts', eins?.menge === '500 g', eins)

// === 2 · Zwei Gerichte → eine Zeile, summiert ============================
await einplanen(page, 'Auflauf')
await zumReiter(page, 'Einkauf')

const zwei = await zeile('Nudeln')
notiz('nach dem zweiten Rezept', zwei)
pruefe('es bleibt eine einzige Zeile', (await zeilen()) === 1, await zeilen())
pruefe('und die Mengen sind summiert', zwei?.menge === '800 g', zwei)

// === 3 · Abhaken =========================================================
await umhaken('Nudeln')
await abbruch(page)
const abgehakt = await zeile('Nudeln')
notiz('nach dem Abhaken', abgehakt)
pruefe('abgehakt rutscht die Zeile unter „Erledigt"',
  abgehakt?.abgehakt === true && abgehakt?.offen === false, abgehakt)

// === 4 · Ein neues Gericht holt die Zutat zurück ==========================
/*
 * Der Kern. Für die Lasagne müssen nochmal Nudeln gekauft werden — die 800 g
 * von vorhin liegen schon im Wagen.
 */
await einplanen(page, 'Lasagne')
await zumReiter(page, 'Einkauf')

const nachDrittem = await zeile('Nudeln')
notiz('nachdem ein drittes Nudelgericht dazukam', nachDrittem)
pruefe('die Zutat steht wieder offen oben — Martins Forderung',
  nachDrittem?.abgehakt === false && nachDrittem?.offen === true, nachDrittem)
pruefe('und die Menge wächst mit', nachDrittem?.menge === '1,2 kg', nachDrittem)

// === 4b · Ohne neues Gericht bleibt es liegen =============================
/*
 * Die Gegenseite. Ohne sie wäre die alte Plage zurück, bei der jede Woche
 * wieder alles offen dastand.
 */
await umhaken('Nudeln')
await abbruch(page)
await zumReiter(page, 'Essensplan')
await zumReiter(page, 'Einkauf')

const ohneNeues = await zeile('Nudeln')
notiz('abgehakt, danach nur hin- und hergeblättert', ohneNeues)
pruefe('ohne neues Gericht bleibt abgehakt abgehakt',
  ohneNeues?.abgehakt === true && ohneNeues?.offen === false, ohneNeues)
await umhaken('Nudeln')
await abbruch(page)

await page.screenshot({
  path: new URL('111-liste.png', import.meta.url).pathname,
})

// === 5 · Rezept runter → Zutaten runter ==================================
await vomPlanNehmen('Spaghetti')
await vomPlanNehmen('Auflauf')
await vomPlanNehmen('Lasagne')
await zumReiter(page, 'Einkauf')

notiz('nachdem alle Rezepte aus dem Plan sind', await zeilen())
pruefe('ohne Rezepte steht nichts mehr auf der Liste',
  (await zeile('Nudeln')) === null, await zeile('Nudeln'))

// === 6 · Und neu eingeplant steht es wieder OFFEN da =====================
await einplanen(page, 'Spaghetti')
await zumReiter(page, 'Einkauf')

const wieder = await zeile('Nudeln')
notiz('nach dem erneuten Einplanen', wieder)
pruefe('neu eingeplant steht die Zutat wieder offen da',
  wieder?.offen === true && wieder?.abgehakt === false, wieder)

// === 7 · Was in der Vergangenheit liegt, ist gekocht ======================
/*
 * Ein vergangenes Gericht gehört nicht auf den Einkaufszettel — dafür hat
 * niemand mehr einzukaufen. Über die Oberfläche lässt sich nichts in die
 * Vergangenheit legen (der Tagwähler beginnt bei heute), deshalb wird der
 * eingeplante Termin in der Ablage um einen Tag zurückgedreht. Das ist
 * derselbe Weg, den auch `altehaken.mjs` geht: ein echter Stand, kein
 * nachgebauter. Gegen den vorigen Stand ist diese Prüfung rot — der rechnete
 * dreißig Tage rückwärts mit.
 */
await page.evaluate(() => {
  const alles = JSON.parse(localStorage.getItem('rezeptbuch:probe'))
  const gestern = new Date()
  gestern.setDate(gestern.getDate() - 1)
  const iso = gestern.toISOString().slice(0, 10)
  alles.slots = alles.slots.map(([schluessel, eintraege]) => [
    `${iso}${schluessel.slice(schluessel.indexOf('_'))}`,
    eintraege,
  ])
  localStorage.setItem('rezeptbuch:probe', JSON.stringify(alles))
})
await page.reload()
await page.waitForTimeout(1400)
await abbruch(page)
await zumReiter(page, 'Einkauf')

notiz('nachdem das Gericht auf gestern liegt', {
  zeilen: await zeilen(),
  nudeln: await zeile('Nudeln'),
})
pruefe('ein vergangenes Gericht steht nicht mehr auf der Liste',
  (await zeile('Nudeln')) === null, await zeile('Nudeln'))

await browser.close()
schluss()
