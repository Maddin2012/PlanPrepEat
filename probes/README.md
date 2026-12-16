# Prüfskripte

Diese Skripte öffnen die App in einem unsichtbaren Browser, klicken sich durch
wie ein Mensch und **messen** dann nach: die tatsächlich gezeichnete
Rahmenfarbe, die Anzahl der Zeilen auf der Liste, welche Stimme an der
Sprachausgabe angekommen ist.

Das ist etwas anderes als die Tests in `src/` (`npm test`). Die prüfen das
Rechnen — „500 g plus 800 g macht 1,3 kg". Sie können nicht prüfen, ob ein
Rahmen wirklich golden **aussieht** oder ob ein Wisch funktioniert. Genau
deshalb sind zwei gemeldete Fehler durch die Tests geschlüpft und erst hier
aufgefallen.

## Laufen lassen

```
npm run probe              # alle
npm run probe -- wischen   # nur eine, Name genügt teilweise
```

Einmal je Rechner nötig, weil Playwright bewusst **nicht** in der
`package.json` der App steht (sonst lädt es der Veröffentlichungslauf jedes
Mal mit):

```
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm --prefix probes install
```

Chromium liegt schon unter `/opt/pw-browsers`, deshalb ohne Download. Fehlt
Playwright, sagt der Läufer genau diesen Befehl.

## Was der Läufer von sich aus tut

- **Er baut zuerst.** Zweimal hat eine Gegenprobe falsch grün gemeldet, weil
  eine Änderung nicht übersetzte, `dist` dadurch alt blieb und die Probe gegen
  den vorigen Stand lief. Das ist jetzt nicht mehr möglich.
- Er startet den Vorschau-Server, räumt ihn hinterher ab und **endet mit einem
  Fehlercode**, sobald eine Probe rot ist.

## Die Proben

| Datei | Worum es geht |
| --- | --- |
| `plan-heute.mjs` | Der goldene Rahmen um heute — **auch an einem belegten Feld**. Genau daran ist eine frühere Fassung dieser Probe gescheitert: Sie maß nur leere Felder. |
| `wischen.mjs` | Wischen zwischen den Reitern, mit echten Berührungen. Hier stecken zwei Browser-Eigenheiten, die man nur so trifft. |
| `vorlesen.mjs` | Vorlesen samt Stimme, Tempo und Tonhöhe — mit einer Attrappe für die Sprachausgabe, weil im Prüfbehälter keine Stimme liegt. |
| `kosmetik.mjs` | Das Wasserzeichen: gemessen **dunkler** als der Grund, damit es die Lesbarkeit nicht verschlechtern kann. Dazu die aufgeräumten Einstellungen. |
| `ohne-streichen.mjs` | Das Streichen ist fort — und daneben ist nichts kaputt: Menge ändern geht weiter, eigene Posten bleiben löschbar. |
| `rueckgaengig.mjs` | Der Rückgängig-Knopf über Häkchen, Menge, gelöschten Posten und Reiterwechsel, mit einer Messung der Kopfzeilenbreite. |
| `altehaken.mjs` | Die einmalige Leerung alter Häkchen — stellt dafür einen **echten** alten Stand in der Ablage her, statt ihn nachzubauen. Auch ein Häkchen von gestern muss weichen: Genau daran ist ein erster Versuch mit Nachfrist gescheitert. |
| `wegwerfen.mjs` | Dass die App beim Start **keine Häkchen wegwirft**, wenn der Essensplan kurz leer aussieht. Stellt den Wettlauf über `?planVerzoegert=600` echt nach — und prüft daneben, dass ein wirklich entferntes Rezept weiterhin aufgeräumt wird. Ohne das Zweite wäre „nie löschen" eine grüne Probe. |
| `liste.mjs` | Die Grundregel am Stück: Rezept rauf → Zutaten rauf, summiert; abhaken; ein drittes Gericht holt die Zutat **zurück nach oben**, ohne neues Gericht bleibt sie liegen; Rezept runter → Zutaten runter; was auf gestern liegt, fällt heraus. |
| `erledigt.mjs` | Der Erledigt-Block steht alphabetisch, während oben die geschobene Ladenreihenfolge gilt. Schiebt dafür erst eine Runde, die dem Alphabet widerspricht. |
| `verschieben.mjs` | Langes Drücken verschiebt ein Gericht — und der **kurze Tipp** geht weiter. Letzteres ist die eigentliche Prüfung: Eine zu scharfe Geste macht den Essensplan unbedienbar. |
| `verschoben.mjs` | Die Rückfrage beim Verschieben, beide Antworten — und dass „Nein" nicht beim nächsten Blick wiederkommt. |

## Beim Schreiben einer neuen Probe

`helfer.mjs` enthält das Gemeinsame — Browser, `pruefe()`, der harte Abbruch
beim Fehlerbildschirm, `rezept()`, `einplanen()`, `zumReiter()`. **Dort stehen
die Knopfnamen einmal richtig**, statt dass sie in jeder neuen Probe wieder
erraten werden müssen. Ein paar Stolpersteine, die Zeit gekostet haben:

- Das Zutatenfeld hängt an einer `datalist` und ist damit eine Auswahlliste,
  kein Textfeld — über `getByLabel` ansprechen, nicht über die Rolle.
- Die Reiterleiste heißt **„Einkauf"**, nicht „Einkaufsliste".
- Im Rezept gibt es die Reiterleiste nicht; erst „Zurück".
- Eine Listenzeile hat zwei Knöpfe: einen zum Abhaken und einen mit dem Namen
  „<Zutat> bearbeiten". Den falschen zu nehmen, hakt nur ab.
- **Zeilen zählen, nicht Textstellen.** In „Bratkartoffeln" steckt
  „Kartoffeln"; eine Textsuche über die Seite zählt doppelt.
- Ein **Wettlauf** lässt sich von außen nicht nachstellen. Dafür hat die
  Speicher-Ablage Prüfschalter, die über die Adresszeile anspringen
  (`?planVerzoegert=600` lässt den Essensplan erst leer und dann echt
  eintreffen). Das ist Testcode in der echten Quelle; er steht dort, weil
  genau an dieser Stelle zweimal etwas unwiederbringlich verloren ging.
- Für eine Gegenprobe muss die Sabotage **übersetzbar** sein. Sonst bricht
  `tsc` ab, der Läufer meldet den Baufehler — und früher lief die Probe
  stillschweigend gegen den alten Stand.
