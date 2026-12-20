# Stanze del Freezer fatte di immagini

Generate da Paolo in ChatGPT con il pacchetto di prompt delle stanze (22–23 nov): 1536 × 1024, inquadratura frontale, pavimento al 64% dell'altezza, porte ai bordi. Ogni stanza in due versioni, **A** e **B**: la stanzetta scelta dal tasto Stanza decide anche la versione della stanza dei premi e della sala giochi.

| File                                   | Cosa                                                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `room-<stanza>-<ora>-<A/B>.avif`       | le stanzette: `sea` (salotto), `city`, `studio`, `cabin`, `igloo`, `cyber`, `space`; ore `day`, `sunset`, `night` (quelle che ci sono) |
| `room-<stanza>-<ora>-<A/B>-front.avif` | la seduta ritagliata dalla stessa immagine, da mettere davanti a Popsicle (non per la città: Popsicle siede sul letto)                 |
| `room-rewards-<A/B>.avif`              | la stanza dei premi                                                                                                                    |
| `room-games-<A/B>.avif`                | la sala giochi                                                                                                                         |

- Tutto in **AVIF** (qualità 0,65, 23 nov): 4 MB in tutto invece dei 21 dei JPEG e PNG, senza differenza a occhio; i ritagli tengono la trasparenza. Si fanno dai PNG originali di Paolo con `scripts/freezer-room.swift`:
  - `swift scripts/freezer-room.swift room <immagine.png> <room-…-A.avif>` per la stanza;
  - `swift scripts/freezer-room.swift seat <immagine.png> <room-…-A-front.avif> 760 860 380 520 1150 1024` per la seduta: la ritaglia con il riconoscimento dei soggetti di macOS (Vision) e scrive dove va, da mettere in `COZY`.
- Dove vanno le sedute, i riquadri da toccare e il posto di Popsicle stanno in `src/popsicle/freezer/house/scenes.ts` (`COZY`, `SIDES`), in pixel dell'immagine.
- Quale immagine è A e quale B l'ha deciso Giacomo guardandole (A: tappeti intrecciati, poltrone chiare; B: tappeti geometrici): per scambiarle basta rinominare i file.
- Una stanza nuova: stessi nomi, le due righe sopra, le sue misure in `scenes.ts`.
- Mentre le immagini di una stanza si caricano (la prima apertura, una stanza nuova scelta), la casetta la copre di brina con un fiocco che gira, e la brina si scioglie quando sono pronte (`whenReady` in `House.tsx`, `.hs-frost`).
