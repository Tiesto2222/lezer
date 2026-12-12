# LÉZERBONTÓ MR – mixed reality falrombolás Meta Quest 3-ra

WebXR-alapú mixed reality játék. A Quest 3 passthrough képén a **saját szobádat** látod. A lézerfegyverrel lyukat lőhetsz a falakba és a mennyezetbe. A lyukakon át a világűr látszik a Földdel, a Holddal, a Nappal és ellenséges drónokkal, amelyeket a lyukakon keresztül lehet kilőni.

## Fájlok

| Fájl | Szerep |
|---|---|
| `index.html` | Kezdőoldal, indítógombok, irányítás leírása |
| `main.js` | Játéklogika: falfelismerés, lyukak, törmelék, fegyverek, drónok, űr |
| `sfx.js` | Saját lézer-, becsapódás-, töltés- és robbanáshangok Web Audio API-val, hangfájlok nélkül |
| `textures.js` | Procedurálisan generált textúrák (vakolat, köd, por stb.) |
| `.nojekyll` | GitHub Pages: a fájlokat módosítás nélkül szolgálja ki |

A three.js (r160) és a Föld/Hold textúrák a jsDelivr CDN-ről töltődnek be, ezért a játékhoz internetkapcsolat kell.

## Feltöltés GitHubra és megnyitás Questen

1. A <https://github.com> oldalon hozz létre egy új, **Public** tárolót, például `lezerbonto-mr` néven.
2. Válaszd az **Add file → Upload files** lehetőséget, húzd be a ZIP-ből kibontott összes fájlt (a `.nojekyll` fájlt is), majd kattints a **Commit changes** gombra.
3. Nyisd meg a **Settings → Pages** oldalt. A *Source* legyen **Deploy from a branch**, az ág `main`, a mappa `/ (root)`. Ezután kattints a **Save** gombra.
4. Kb. 1–2 perc múlva megjelenik a cím: `https://FELHASZNÁLÓNEVED.github.io/lezerbonto-mr/`
5. A **Quest 3-on** nyisd meg ezt a címet a **Meta Quest Browserben**, majd nyomd meg a **Mixed Reality indítása** gombot.
6. Engedélyezd a **térbeli adatokhoz (spatial data)** való hozzáférést. Erre azért van szükség, hogy a játék lássa a falaidat.

## Fontos: szobabeállítás (Space Setup)

A játék a Quest által már bemért falakat és mennyezetet használja. Ha még nem állítottad be a szobát, akkor ezt kell tenned:
**Beállítások → Fizikai tér → Térbeállítás (Space Setup)** → szkenneld be a szobát, és ellenőrizd, hogy a falak, az ajtók, az ablakok és a mennyezet rajta vannak.

Ha a játék nem talál falat, az **A/X** gombbal egy virtuális falat tehetsz magad elé, és azt is szét lehet lőni.

## Irányítás

| Gomb | Funkció |
|---|---|
| Ravasz | Lézerlövés. Ha nyomva tartod, sorozatot lő. |
| Markolat (grip) | Töltött lövés: tartsd nyomva (a fegyver csöve felizzik, a hang emelkedik), majd engedd el. Nagy lyukat üt, és sok törmeléket szór. |
| A / X | Virtuális fal elhelyezése 2 m-re magad elé |
| B / Y | Minden fal helyreállítása, új kör |
| Bal kéz | A csuklódnál lévő kijelzőn látod a pontszámot, a lerombolt m²-t és a kilőtt drónokat |

Pontozás: 1 m² lerombolt fal = 100 pont, 1 kilőtt drón = 100 pont.

## Működés röviden

- **Falfelismerés:** a WebXR *plane detection* funkció adja vissza a Quest szobaadatait (falak, ajtók, ablakok, mennyezet).
- **Lyukak:** stencil-puffer maszk. A falak 1-et, a lyukak 2-t írnak a pufferbe, a külső világ pedig csak ott rajzolódik ki, ahol az érték 2. Emiatt a lyuk valódinak tűnik a passthrough képen.
- **Lyukperem:** szabálytalan, izzó szélű, lassan kihűlő, kormos perem.
- **Törmelék:** egyszerű fizika (gravitáció, pattanás a padlón), szikrák és porfelhő.
- **Hangok:** térbeli (HRTF) Web Audio, minden hang valós időben generálódik.

## Kipróbálás számítógépen

A modulok miatt a játék nem nyitható meg közvetlenül fájlként (`file://`). Indíts egy helyi szervert a mappában:

```
python -m http.server 8000
```

Ezután nyisd meg a `http://localhost:8000` címet, és válaszd az **Asztali előnézet** módot: kattints a képre, az egérrel nézel körbe, bal klikkel lősz, a jobb klikket nyomva tartva és elengedve töltött lövést adsz le, WASD-vel mozogsz, R-rel újrakezdesz.

## Hibaelhárítás

- **A gomb szürke:** a Questen HTTPS-cím kell (a GitHub Pages ilyen), és a Meta Quest Browsert használd.
- **Nincs fal, csak az A/X működik:** futtasd le újra a Space Setupot, és engedélyezd a térbeli adatok használatát (Beállítások → Adatvédelem → Térbeli adatok / az oldal engedélyei).
- **Fekete a Föld helyén:** a textúrák a CDN-ről töltődnek, ezért ellenőrizd az internetkapcsolatot.
- **Változtatás után a régi verzió jelenik meg:** frissítsd az oldalt a Quest böngészőjében, vagy várj 1–2 percet a GitHub Pages frissülésére.
