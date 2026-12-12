# LÉZERBONTÓ MR – DRÓNROHAM (Meta Quest 3, mixed reality)

A Quest 3 passthrough képén a saját szobádat látod. Az egyik falon **kinyílik egy ablak**, mögötte a világűr. Az ablakon keresztül **kis támadó drónok** repülnek be a szobába. Lődd le őket lézerrel – mindegyik látványos robbanással semmisül meg. A falat közben szét is lőheted.

## Fájlok
| Fájl | Szerep |
|---|---|
| `index.html` | Kezdőoldal, indítógombok |
| `main.js` | Játéklogika: falak, ablak, drónok, robbanások, fegyverek, hullámok |
| `sfx.js` | Saját hangok Web Audio API-val (lézer, drónzümmögés, robbanás, riasztás) – hangfájlok nélkül |
| `textures.js` | Procedurális textúrák (tűz, füst, vakolat, köd) |
| `.nojekyll` | GitHub Pages beállítás |

A three.js (r160) és a Föld/Hold textúrák a jsDelivr CDN-ről töltődnek be, ezért a játékhoz internetkapcsolat kell.

## Feltöltés GitHubra
1. Hozz létre egy új **Public** tárolót, pl. `lezerbonto-mr` néven.
2. Válaszd az **Add file → Upload files** lehetőséget, és töltsd fel az összes fájlt (a `.nojekyll` fájlt is), majd **Commit changes**.
3. A **Settings → Pages** oldalon a *Source* legyen **Deploy from a branch**, az ág `main`, a mappa `/ (root)`, majd **Save**.
4. 1–2 perc múlva nyisd meg a Questen, a **Meta Quest Browserben**: `https://FELHASZNÁLÓNEVED.github.io/lezerbonto-mr/`
5. Nyomd meg a **Mixed Reality indítása** gombot, és engedélyezd a **térbeli adatok** használatát.

## Az ablak
- Ha a Quest szobabeállításában (Space Setup) **be van jelölve egy valódi ablak**, a játék azt „nyitja ki”.
- Ha nincs, a játék a **legközelebbi, előtted lévő falra** tesz egy 110 × 125 cm-es nyitott ablakot (két befelé nyitott szárny, párkány, falvastagság).
- Ha a játék egyáltalán nem talál falat, az **A/X** gomb egy virtuális falat tesz eléd, rajta az ablakkal.
- Az ablak tetején lévő lámpa pirosan villog, amikor drónok közelednek.

## Játékmenet
- A drónok **hullámokban** érkeznek (1. hullám: 5 drón, utána mindig 2-vel több, egyre gyorsabban).
- Bent a szobában körülötted köröznek, és **piros lövedékeket** lőnek rád. Mielőtt lőnek, felizzik a szemük. A lövedékek elől kitérhetsz, vagy lelőheted őket.
- Egy idő után a drón **rád veti magát** (öngyilkos támadás), ezért lődd le időben.
- **5 pajzsod** van, minden teljesített hullám után 1 visszatöltődik. Ha elfogy, a **B/Y** gombbal kezdhetsz újra.
- Pontok: drón = 100, lelőtt lövedék = 10, hullám teljesítése = 250 × a hullám sorszáma, lerombolt fal = 100 / m².
- A kint lévő drónok is lelőhetők: lőj ki az ablakon (vagy egy általad ütött lyukon) keresztül.

## Irányítás
| Gomb | Funkció |
|---|---|
| Ravasz | Lövés (nyomva tartva sorozat) |
| Markolat | Töltött lövés – tartsd nyomva, majd engedd el |
| A / X | Virtuális fal (ablakkal, ha még nincs ablak) |
| B / Y | Új játék, falak helyreállítása |
| Bal csukló | Kijelző: pajzs, hullám, pontszám |

## A robbanás rétegei
Vakító villanás és fényfelvillanás a szobában · fehérből vörösbe hűlő tűzgolyók · két lökéshullám-gyűrű · sugárirányú fénytüskék · több száz szikra, amelyek a padlón pattognak · padlóra hulló fém- és izzó szilánkok · lassan felszálló sűrű füst · többrétegű robbanáshang (reccsenés, dübörgés, mély ütés, fémes csengés, pattogás, moraj) · kontrollerrezgés.

## Kipróbálás számítógépen
A mappában indíts egy helyi szervert: `python -m http.server 8000`, majd nyisd meg a `http://localhost:8000` címet, és válaszd az **Asztali előnézet** módot. Itt a szemközti falon van az ablak. Irányítás: egér a nézéshez, bal klikk lövés, jobb klikk töltött lövés, WASD mozgás, R új játék.

## Hibaelhárítás
- **Nem jelenik meg az ablak:** futtasd le a Space Setupot (Beállítások → Fizikai tér → Térbeállítás), engedélyezd a térbeli adatokat, vagy nyomd meg az A/X gombot.
- **Szürke a gomb:** HTTPS-cím (GitHub Pages) és a Meta Quest Browser kell.
- **Régi verzió jelenik meg:** frissítsd az oldalt, vagy várj 1–2 percet a GitHub Pages frissülésére.
