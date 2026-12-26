<p align="center"><a href="README.md">English</a> · <b>Italiano</b></p>

<p align="center">
  <img src=".github/media/logo.png" width="560" alt="PopsicleOrpheus: Orpheus, un ghiacciolo nero, che canta in un microfono">
</p>

<p align="center"><b>Tu detta, Orpheus scrive.</b><br>PopsicleOrpheus è un sistema source-available completamente gratuito, di dettatura privata, pulizia del testo e registrazioni per il tuo Mac. La tua voce e tutti gli output prodotti da Orpheus restano localmente sul tuo dispositivo, mai su Internet.</p>

<p align="center">
  <a href=".github/media/video/hero.mp4"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/media/button-video-dark.svg"><img src=".github/media/button-video.svg" height="48" alt="Guarda il video"></picture></a>&nbsp;&nbsp;
  <a href="#installazione"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/media/button-download-dark.svg"><img src=".github/media/button-download.svg" height="48" alt="Scarica per Mac"></picture></a>
</p>

<p align="center">
  <a href=".github/media/video/hero.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/hero.webp"><img src=".github/media/hero.webp" width="800" alt="PopsicleOrpheus si apre: Orpheus esce dal frigo e si scioglie nella barra. Poi, a stacchi veloci: una chiamata simulata che diventa una nota con riassunto e cose da fare, Pulisci che mette in ordine una frase confusa, un elenco che diventa bullet point, una frase scritta in una mail col Wi-Fi spento e Orpheus che dice Done"></picture></a>
  <br><sub>Queste mostrate sopra sono registrazioni vere, con il Wi-Fi spento. L'apertura è a 1,5×. Clicca per il video.</sub>
</p>

<p align="center">
  <a href=".github/media/video/tour.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/tour.webp"><img src=".github/media/tour.webp" width="800" alt="Un giro di PopsicleOrpheus: la barra sulla scrivania, la barra nascosta, una dettatura nel blocco note, Orpheus sullo schermo con i tasti della barra intorno, e le impostazioni: stato e statistiche, dettatura, barra e aspetto, testo pulito con i modelli locali e i prompt, la cronologia, i modelli vocali e il sistema"></picture></a>
  <br><sub>Un giro dell'app, 1 min 41 s, senza audio. Clicca per il video.</sub>
</p>

L'app funziona con una barra orizzontale che resta sullo schermo in qualunque app tu sia, e la puoi nascondere quando ti dà fastidio, come si vede nel video. Ci sono anche il blocco note e altre funzionalità, e la barra si può trasformare in un piccolo avatar. Puoi personalizzare tutto: scorciatoie, aspetto e colori, zoom e dimensioni della barra e delle note, l'avatar. Hai le statistiche su quanto tempo risparmi, i tuoi prompt per i modelli locali, che puoi modificare, tutta la cronologia in ordine, e puoi scegliere i modelli vocali e quelli di testo.

<p align="center">
  <a href="#differenze">Differenze</a> ·
  <a href="#funzionalità">Funzionalità</a> ·
  <a href="#installazione">Installazione</a> ·
  <a href="#per-chi-sviluppa">Sviluppo</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000" alt="macOS su Apple Silicon">
  <a href="#differenze"><img src="https://img.shields.io/badge/privacy-sul%20Mac-2ea44f" alt="Privacy: tutto sul Mac"></a>
  <a href="#licenza"><img src="https://img.shields.io/badge/licenza-FSL--1.1--MIT-007ec6" alt="Licenza: FSL-1.1-MIT"></a>
</p>

> [!NOTE]
> Attualmente PopsicleOrpheus è disponibile solo per macOS.

## Uso dell'AI

Scriviamo PopsicleOrpheus con l'aiuto di agenti AI per il codice. Le idee, le scelte, le prove e la caccia ai bug sono nostre. Non siamo puristi e non ci interessa esserlo: vogliamo un'app utile, che funzioni bene ed esca in fretta. Se il codice scritto con l'AI per te è un problema, questo progetto non fa per te.

## Differenze

<table>
  <tr>
    <td valign="top" width="33%"><b>Tutto sul tuo Mac</b><br>I modelli vocali e di testo girano sul Mac. Niente account, niente server. Spegni il Wi-Fi e continua a funzionare.</td>
    <td valign="top" width="33%"><b>Chiamate senza bot</b><br>Solo l'audio dell'app della chiamata e il tuo microfono. Alla fine: riassunto, cose da fare e trascrizione intera.<br><a href="#chiamate">Chiamate →</a></td>
    <td valign="top" width="33%"><b>Parli, esce il testo finito</b><br>Pulito, a elenco, tradotto o riassunto, mentre detti.<br><a href="#pulisci-bullet-point-traduci">Riscrivere →</a></td>
  </tr>
</table>

## Funzionalità

<table>
  <tr>
    <td align="center" width="33%"><a href="#chiamate"><img src=".github/media/calls.webp" width="260" alt="Una chiamata trascritta in una nota"></a><br><b>Chiamate</b><br><sub>Trascrizione, riassunto, cose da fare</sub></td>
    <td align="center" width="33%"><a href="#pulisci-bullet-point-traduci"><img src=".github/media/clean-up.webp" width="260" alt="Una frase piena di ripetizioni e sotto la versione pulita"></a><br><b>Pulisci, bullet, traduci</b><br><sub>Parli come viene, esce in ordine</sub></td>
    <td align="center" width="33%"><a href="#detta-ovunque"><img src=".github/media/dictate-anywhere.webp" width="260" alt="Una frase dettata nella ricerca di Safari"></a><br><b>Detta ovunque</b><br><sub>Ogni app, ogni campo di testo</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><a href="#ehi-orpheus"><img src=".github/media/hey-orpheus.webp" width="260" alt="La barra diventa rossa dopo Ehi Orpheus"></a><br><b>Ehi Orpheus</b><br><sub>Senza mani</sub></td>
    <td align="center" width="33%"><a href="#blocco-note"><img src=".github/media/notepad.webp" width="260" alt="Un elenco dettato nel blocco note come bullet point"></a><br><b>Blocco note</b><br><sub>Note a voce, salvate come file</sub></td>
    <td align="center" width="33%"><a href="#orpheus-sullo-schermo"><img src=".github/media/orpheus-on-screen.webp" width="260" alt="Orpheus sulla scrivania che dice Done"></a><br><b>Orpheus sullo schermo</b><br><sub>Un amico sulla scrivania che scrive</sub></td>
  </tr>
</table>

### Chiamate

<p align="center">
  <a href=".github/media/video/calls.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/calls.webp"><img src=".github/media/calls-demo.webp" width="720" alt="Una chiamata trascritta: la nota mostra riassunto, argomenti e cose da fare, poi la trascrizione con gli orari"></picture></a>
</p>

Popsicle rileva in automatico quando entri in chiamata con il computer e ti chiede se vuoi registrarla con lui. Finita la chiamata, nel blocco note trovi il riassunto, di cosa avete parlato e le cose da fare; (transcript integrale e registrazione audio, nelle rispettive cartelle del tuo Mac, accessibili con un click dalle impostazioni) e il tasto Trascrizione mostra la chiamata parola per parola, con gli orari.

**Come:** quando Zoom, Meet, FaceTime o WhatsApp usano il microfono, la barra chiede «La trascrivo?». Oppure aggiungi il tasto Chiamata alla barra. Serve macOS 14.2. Avvisa chi è in chiamata che stai registrando.

### Pulisci, bullet point, traduci

<p align="center">
  <a href=".github/media/video/clean-up-and-bullets.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/clean-up.webp"><img src=".github/media/clean-up-demo.webp" width="720" alt="Una frase confusa incollata parola per parola; si accende Pulisci col tono Amichevole; la stessa frase esce pulita"></picture></a>
  <br><sub>Estratto di 28 s. Clicca per il video intero, anche coi bullet point.</sub>
</p>

Esprimiti come vuoi/ti viene, la funzione **Pulisci** toglie gli ehm e le ripetizioni mantenendo il contenuto di quello che dici, col tono che scegli. **Bullet point** fa di quello che dici un elenco. **Schema**, **Riassunto** e **Traduci** funzionano allo stesso modo.

**Come utilizzarli?** Accendine uno nella barra e detta. Oppure comincia col suo nome: _«Pulisci formale, …»_, _«Bullet, pane, latte, chiamare Marco»_, _«Traduci in inglese: ci vediamo domani»_.

### Detta ovunque

<p align="center">
  <a href=".github/media/video/dictate-anywhere.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/dictate-anywhere.webp"><img src=".github/media/dictate-anywhere-demo.webp" width="720" alt="Si spegne il Wi-Fi dalla barra dei menu; poi si tengono premuti Opzione e Spazio, la barra registra e trascrive, e la frase compare nella ricerca di Safari"></picture></a>
  <br><sub>Estratto di 16 s, da quando si spegne il Wi-Fi. Clicca per il video intero, anche con Mail.</sub>
</p>

La barra resta sopra tutte le app e non ti ruba mai il cursore. Parli, e il testo compare dove stavi scrivendo: Safari, Mail, Slack, ovunque ci sia un campo di testo.

**Come:** tieni premuti <kbd>⌥ Opzione</kbd> <kbd>Spazio</kbd> mentre parli e lascia. Oppure tocca una volta per iniziare e una per finire. Va bene anche un clic sul microfono della barra.

### Ehi Orpheus

<p align="center">
  <a href=".github/media/video/hey-orpheus.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/hey-orpheus.webp"><img src=".github/media/hey-orpheus-demo.webp" width="720" alt="Detto Ehi Orpheus la barra diventa rossa, si detta una frase in una mail, Orpheus, stop la chiude"></picture></a>
  <br><sub>Estratto di 15 s. Clicca per il video intero, con l'impostazione.</sub>
</p>

Di' «Ehi Orpheus», fai una pausa e parla. La barra si apre, scrive e si ferma da sola quando smetti di parlare, oppure quando dici «Orpheus, stop».

**Come:** accendi _Ascolta «Ehi Orpheus»_ in Impostazioni → Dettare → Comandi vocali. «Orpheus, stop» finisce, «Orpheus, cancella» butta via. In una chat, col testo già scritto, «Orpheus, invia» preme Invio per te.

### Blocco note

<p align="center">
  <a href=".github/media/video/notepad.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/notepad.webp"><img src=".github/media/notepad-demo.webp" width="720" alt="Un elenco dettato nel blocco note esce come bullet point"></picture></a>
  <br><sub>Estratto di 19 s. Clicca per il video intero, con lo schema.</sub>
</p>

Apri il blocco note dalla barra e le dettature finiscono lì invece che nelle altre app. Ogni nota si salva da sola, anche come file Markdown in Documenti/PopsicleOrpheus/Note. Quando il blocco note è aperto, il testo che detti finisce lì direttamente, a prescindere dalla text box sullo schermo.

**Come:** premi **Note** sulla barra e parla. I tasti in basso trasformano il testo in bullet point, schema, testo pulito, riassunto o traduzione. Quando un tasto riscrive la nota, l'originale resta finché non lo sostituisci.

### Orpheus sullo schermo

<p align="center">
  <a href=".github/media/video/orpheus-on-screen.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/orpheus-on-screen.webp"><img src=".github/media/orpheus-on-screen-demo.webp" width="720" alt="Orpheus salta fuori dalla barra, ascolta e scrive una frase in TextEdit"></picture></a>
  <br><sub>12 s. Clicca per il video.</sub>
</p>

Al posto della barra, Orpheus può anche vivere sulla tua scrivania: lo prendi, lo porti in giro, lo lasci sul Dock. Ascolta mentre detti e ti dice quando ha finito.

**Come:** tocca Orpheus a sinistra della barra. Toccalo per avere i tasti della barra. Dagli un file audio e lo trascrive, o del testo e lo pulisce, lo riassume, lo traduce o ne fa un elenco. Lo vesti nel Freezer.

## Installazione

**Ti serve** un Mac con Apple Silicon (M1 o successivo) e macOS 14 o successivo (14.2 per le chiamate).

**Scarica il DMG** dalla pagina [Releases](../../releases), aprilo e trascina PopsicleOrpheus in Applicazioni.

**Oppure dal codice:** fai un fork o clona il repository e compilalo, come spiegato in [Per chi sviluppa](#per-chi-sviluppa).

---

## Per chi sviluppa

Serve un Mac con Apple Silicon, Xcode Command Line Tools, Rust, Bun e CMake.

Per ora PopsicleOrpheus funziona solo su macOS. Se ti va di portarlo su Windows, Linux o un altro sistema, sei il benvenuto: apri una issue o una pull request.

<details>
<summary><b>Installazione e comandi</b></summary>

```bash
xcode-select --install
brew install rustup cmake oven-sh/bun/bun
rustup default stable
git clone https://github.com/PopsicleOrpheus/PopsicleOrpheus.git
cd PopsicleOrpheus
./popsicle setup
```

```bash
./popsicle setup            # controlla gli strumenti, installa le dipendenze, scarica il modello VAD, compila llama-server
./popsicle dev              # ricarica automatica (i permessi di macOS vanno al terminale)
./popsicle run              # compila l'app e la apre (i permessi vanno all'app)
./popsicle stop             # la chiude
./popsicle check            # tipi, lint, formattazione, clippy
./popsicle release          # crea il DMG, firmato e notarizzato se ci sono le chiavi di Apple
./popsicle transcribe FILE  # trascrive un WAV con l'app compilata (dopo run)
```

</details>

**Come contribuire**

- Fai un fork del repository e crea il tuo branch partendo da `dev`.
- Apri la pull request verso `dev`. Prima lancia `./popsicle check`.
- `dev` è lo sviluppo, `preview` lo staging e `main` quello che esce agli utenti. Sono tutti e tre protetti: solo noi possiamo pusharci o accettare le pull request.
- Puoi usare l'AI per la tua pull request, basta che il codice l'abbia provato tu.

Branch e pull request sono spiegati in [CONTRIBUTING.md](CONTRIBUTING.md). Le convenzioni del codice, per persone e agenti AI, sono in [AGENTS.md](AGENTS.md).

## Licenza

[FSL-1.1-MIT](LICENSE) (Functional Source License, che diventa MIT).

## Crediti

Basato su [Handy](https://github.com/cjpais/Handy) di CJ Pais. La trascrizione usa modelli vocali aperti come [Whisper](https://github.com/openai/whisper) e Parakeet. Il Testo pulito usa i modelli [Qwen](https://github.com/QwenLM) con [llama.cpp](https://github.com/ggml-org/llama.cpp).

PopsicleOrpheus è un progetto indipendente.
