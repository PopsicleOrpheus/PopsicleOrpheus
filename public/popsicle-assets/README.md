# Asset della barra

Metti qui i file con questi nomi: sostituiscono i disegni e i suoni provvisori.
Se un file manca, la barra usa quello provvisorio, senza errori. I file si leggono all'avvio della barra: con `./popsicle dev` basta riaprire l'app (o ricaricare), con `./popsicle run` vengono inclusi nella build.

## `icons/` — SVG (consigliato) o PNG

| File           | Dove                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `mic.svg`      | pulsante microfono (mascotte)                                                                                        |
| `mic-face.svg` | microfono con la faccia (opzione "Faccia sul microfono"); per animarlo usa le classi `pb-head`, `pb-eye`, `pb-mouth` |
| `bullets.svg`  | modalità bullet point                                                                                                |
| `map.svg`      | modalità schema (mappa)                                                                                              |
| `clean.svg`    | modalità pulisci                                                                                                     |
| `summary.svg`  | modalità riassunto                                                                                                   |
| `folder.svg`   | registrazioni                                                                                                        |
| `history.svg`  | cronologia                                                                                                           |
| `settings.svg` | impostazioni                                                                                                         |
| `mini.svg`     | barra mini (solo microfono)                                                                                          |
| `full.svg`     | barra intera                                                                                                         |
| `collapse.svg` | nascondi barra                                                                                                       |
| `expand.svg`   | linguetta (mostra barra)                                                                                             |

- Ogni icona può essere `nome.svg` o `nome.png` (se ci sono entrambi vince l'SVG). PNG: quadrato, sfondo trasparente, almeno 256×256; non prende il colore delle impostazioni.
- SVG: `viewBox` quadrato (es. `0 0 24 24`), niente `width`/`height` fissi.
- Le parti che devono prendere il colore "Icone" delle impostazioni usano `fill="currentColor"` o `stroke="currentColor"`; i colori scritti nel file restano fissi (va bene per la mascotte).

## `sounds/` — `.wav`, `.mp3` o `.m4a`

| File           | Quando                                                 |
| -------------- | ------------------------------------------------------ |
| `press`        | click su un pulsante                                   |
| `toggle`       | modalità che resta accesa (bullet…)                    |
| `grow`         | la barra si allarga (mini → intera, linguetta → barra) |
| `shrink`       | la barra si stringe o si nasconde                      |
| `note-open`    | si apre il blocco note                                 |
| `note-close`   | si chiude il blocco note                               |
| `record-start` | inizia la registrazione                                |
| `record-stop`  | finisce la registrazione                               |

- Brevi (sotto 300 ms), senza silenzio all'inizio, volume normalizzato.
