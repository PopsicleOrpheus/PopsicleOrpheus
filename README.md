<p align="center"><b>English</b> · <a href="README.it.md">Italiano</a></p>

<!-- Media: .github/media. The loops are silent animated WebP made from the MP4s in .github/media/video (subtitles say what happens). Social preview for Settings → General: .github/media/social-preview.png -->

<p align="center">
  <img src=".github/media/logo.png" width="560" alt="PopsicleOrpheus: Orpheus, a black ice pop, singing into a microphone">
</p>

<p align="center"><b>You talk, Orpheus writes down.</b><br>PopsicleOrpheus is a completely free, source-available system for private dictation, text cleanup and recordings for your Mac. Your voice and everything Orpheus produces stay locally on your device, never on the Internet.</p>

<p align="center">
  <a href=".github/media/video/hero.mp4"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/media/button-video-dark.svg"><img src=".github/media/button-video.svg" height="48" alt="Watch the video"></picture></a>&nbsp;&nbsp;
  <a href="#installation"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/media/button-download-dark.svg"><img src=".github/media/button-download.svg" height="48" alt="Download for Mac"></picture></a>
</p>

<p align="center">
  <a href=".github/media/video/hero.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/hero.webp"><img src=".github/media/hero.webp" width="800" alt="PopsicleOrpheus opens: Orpheus climbs out of the fridge and melts into the bar. Then, in quick cuts: a simulated call turned into a note with a summary and to-dos, Clean up tidying a rambling sentence, a list becoming bullet points, a sentence typed into an email with Wi-Fi off, and Orpheus saying Done"></picture></a>
  <br><sub>The clips shown above are real recordings, with Wi-Fi off. The opening is at 1.5×. Click for the video.</sub>
</p>

<p align="center">
  <a href=".github/media/video/tour.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/tour.webp"><img src=".github/media/tour.webp" width="800" alt="A tour of PopsicleOrpheus: the bar on the desktop, hiding it, dictating into the notepad, Orpheus on screen with the bar's keys around him, and the settings: status and stats, dictation, bar and look, clean text with local models and prompts, the history, speech models and system"></picture></a>
  <br><sub>A tour of the app, 1 min 41 s, no sound. Click for the video.</sub>
</p>

The app works through a horizontal bar that stays on screen whatever app you're in, and you can hide it when it gets in the way, as the video shows. There's also a notepad, among other features, and the bar can turn into a little avatar. You can customize everything: shortcuts, look and colors, the zoom and size of the bar and of the notes, the avatar. You get stats on how much time you save, your own prompts for the local models, which you can edit, your whole history neatly organized, and your pick of speech models and text models.

<p align="center">
  <a href="#differences">Differences</a> ·
  <a href="#functionalities">Functionalities</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#for-developers">Developers</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000" alt="macOS on Apple Silicon">
  <a href="#differences"><img src="https://img.shields.io/badge/privacy-on--device-2ea44f" alt="Privacy: on-device"></a>
  <a href="#license"><img src="https://img.shields.io/badge/license-FSL--1.1--MIT-007ec6" alt="License: FSL-1.1-MIT"></a>
</p>

> [!NOTE]
> PopsicleOrpheus is currently available only for macOS.

## AI disclosure

We build PopsicleOrpheus with AI coding agents. The ideas, the choices, the testing and the bug hunting are ours. We're not purists and don't care to be: we want an app that's useful, works well and ships fast. If AI-written code is a dealbreaker for you, this project isn't for you.

## Differences

<table>
  <tr>
    <td valign="top" width="33%"><b>All on your Mac</b><br>Speech and text models run locally. No account, no server. Turn off Wi-Fi and it keeps working.</td>
    <td valign="top" width="33%"><b>Calls without a bot</b><br>Only the call app's audio and your mic. When it ends: a summary, the to-dos and the full transcript.<br><a href="#calls">Calls →</a></td>
    <td valign="top" width="33%"><b>Speech in, finished text out</b><br>Clean up, bullet points, a translation or a summary, as you dictate.<br><a href="#clean-up-bullet-points-translate">Rewriting →</a></td>
  </tr>
</table>

## Functionalities

<table>
  <tr>
    <td align="center" width="33%"><a href="#calls"><img src=".github/media/calls.webp" width="260" alt="A call transcribed into a note"></a><br><b>Calls</b><br><sub>Transcript, summary, to-dos</sub></td>
    <td align="center" width="33%"><a href="#clean-up-bullet-points-translate"><img src=".github/media/clean-up.webp" width="260" alt="A sentence full of repeats and the clean version under it"></a><br><b>Clean up, bullets, translate</b><br><sub>Ramble in, tidy text out</sub></td>
    <td align="center" width="33%"><a href="#dictate-anywhere"><img src=".github/media/dictate-anywhere.webp" width="260" alt="A dictated sentence in the Safari search field"></a><br><b>Dictate anywhere</b><br><sub>Any app, any text field</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><a href="#hey-orpheus"><img src=".github/media/hey-orpheus.webp" width="260" alt="The bar turns red after Hey Orpheus"></a><br><b>Hey Orpheus</b><br><sub>Hands-free</sub></td>
    <td align="center" width="33%"><a href="#notepad"><img src=".github/media/notepad.webp" width="260" alt="A dictated list in the notepad as bullet points"></a><br><b>Notepad</b><br><sub>Voice notes, saved as files</sub></td>
    <td align="center" width="33%"><a href="#orpheus-on-screen"><img src=".github/media/orpheus-on-screen.webp" width="260" alt="Orpheus on the desktop saying Done"></a><br><b>Orpheus on screen</b><br><sub>A desk buddy that types</sub></td>
  </tr>
</table>

### Calls

<p align="center">
  <a href=".github/media/video/calls.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/calls.webp"><img src=".github/media/calls-demo.webp" width="720" alt="A call is transcribed: the note shows a summary, what was discussed and the to-dos, then the transcript with times"></picture></a>
</p>

Popsicle automatically detects when you join a call on your computer and asks if you want to record it with Popsicle. When the call ends, the notepad has the summary, what you talked about and the to-dos; (full transcript and audio recording, in their folders on your Mac, one click away from Settings) and the Transcript key shows the call word for word, with times.

**How:** when Zoom, Meet, FaceTime or WhatsApp starts using the mic, the bar asks “Transcribe it?”. Or add the Call key to the bar. Needs macOS 14.2. Tell people you're recording.

### Clean up, bullet points, translate

<p align="center">
  <a href=".github/media/video/clean-up-and-bullets.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/clean-up.webp"><img src=".github/media/clean-up-demo.webp" width="720" alt="A rambling sentence pasted word for word; Clean up is turned on with a Friendly tone; the same sentence comes out clean"></picture></a>
  <br><sub>28 s excerpt. Click for the full video, with bullet points.</sub>
</p>

Say it however you like/however it comes out: the **Clean up** feature takes out the ums and repeats and keeps the content of what you say, in the tone you pick. **Bullet points** turns what you say into a list. **Outline**, **Summary** and **Translate** work the same way.

**How do you use them?** Turn one on in the bar and dictate. Or start with its name: _“Clean up formal, …”_, _“Bullets, bread, milk, call Mark”_, _“Translate to Italian: see you tomorrow”_.

### Dictate anywhere

<p align="center">
  <a href=".github/media/video/dictate-anywhere.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/dictate-anywhere.webp"><img src=".github/media/dictate-anywhere-demo.webp" width="720" alt="Wi-Fi is turned off in the menu bar; then Option and Space are held, the bar records and transcribes, and the sentence appears in the Safari search field"></picture></a>
  <br><sub>16 s excerpt, from turning Wi-Fi off. Click for the full video, with Mail too.</sub>
</p>

The bar floats above every app and never takes your cursor. Talk, and the text shows up where you were typing: Safari, Mail, Slack, anything with a text field.

**How:** hold <kbd>⌥ Option</kbd> <kbd>Space</kbd> while you talk and let go. Or tap once to start and again to stop. Clicking the mic on the bar works too.

### Hey Orpheus

<p align="center">
  <a href=".github/media/video/hey-orpheus.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/hey-orpheus.webp"><img src=".github/media/hey-orpheus-demo.webp" width="720" alt="Saying Hey Orpheus turns the bar red, a sentence is dictated into an email, Orpheus, stop ends it"></picture></a>
  <br><sub>15 s excerpt. Click for the full video, with the setting.</sub>
</p>

Say “Hey Orpheus”, pause, then talk. The bar opens, writes, and stops by itself when you stop talking, or when you say “Orpheus, stop”.

**How:** turn on _Listen for “Hey Orpheus”_ in Settings → Dictate → Voice commands. “Orpheus, stop” finishes and “Orpheus, cancel” throws it away. In a chat, say “Orpheus, send” once the text is in, and it presses Enter for you.

### Notepad

<p align="center">
  <a href=".github/media/video/notepad.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/notepad.webp"><img src=".github/media/notepad-demo.webp" width="720" alt="A list dictated into the notepad comes out as bullet points"></picture></a>
  <br><sub>19 s excerpt. Click for the full video, with the outline.</sub>
</p>

Open the notepad from the bar and your dictations go there instead of into other apps. Every note saves itself, also as a Markdown file in Documents/PopsicleOrpheus/Notes. While the notepad is open, what you dictate goes straight there, whatever text box is on screen.

**How:** press **Notes** on the bar and talk. The keys at the bottom turn the text into bullet points, an outline, clean text, a summary or a translation. When a key rewrites your note, the original is kept until you replace it.

### Orpheus on screen

<p align="center">
  <a href=".github/media/video/orpheus-on-screen.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset=".github/media/posters/orpheus-on-screen.webp"><img src=".github/media/orpheus-on-screen-demo.webp" width="720" alt="Orpheus hops out of the bar onto the desktop, listens, and types a sentence into TextEdit"></picture></a>
  <br><sub>12 s. Click for the video.</sub>
</p>

Instead of the bar, Orpheus can also live on your desktop: pick him up, carry him around, drop him on the Dock. He listens while you dictate and tells you when he's done.

**How:** tap Orpheus at the left of the bar. Tap him for the bar's keys. Drop an audio file on him to get a transcript, or some text to clean it up, summarize it, translate it or make a list. Dress him up in the Freezer.

## Installation

**You need** an Apple Silicon Mac (M1 or later) with macOS 14 or later (14.2 for calls).

**Download the DMG** from [Releases](../../releases), open it and drag PopsicleOrpheus into Applications.

**Or from the source code:** fork or clone the repository and build it, as shown in [For developers](#for-developers).

---

## For developers

You need an Apple Silicon Mac, Xcode Command Line Tools, Rust, Bun and CMake.

PopsicleOrpheus runs only on macOS for now. If you'd like to bring it to Windows, Linux or another system, you're welcome to try: open an issue or a pull request.

<details>
<summary><b>Set up and commands</b></summary>

```bash
xcode-select --install
brew install rustup cmake oven-sh/bun/bun
rustup default stable
git clone https://github.com/PopsicleOrpheus/PopsicleOrpheus.git
cd PopsicleOrpheus
./popsicle setup
```

```bash
./popsicle setup            # check tools, install deps, get the VAD model, build llama-server
./popsicle dev              # hot reload (macOS permissions go to your terminal)
./popsicle run              # build the app and open it (permissions go to the app)
./popsicle stop             # quit it
./popsicle check            # types, lint, format, clippy
./popsicle release          # build the DMG, signed and notarized if Apple's keys are set
./popsicle transcribe FILE  # transcribe a WAV with the built app (after run)
```

</details>

**Contributing**

- Fork the repository and branch from `dev`.
- Open your pull request against `dev`. Run `./popsicle check` first.
- `dev` is development, `preview` is staging and `main` is what ships to users. All three are protected: only the maintainers can push to them or merge pull requests.
- Using AI for your pull request is fine, as long as you've tested the code yourself.

Branches and pull requests are in [CONTRIBUTING.md](CONTRIBUTING.md). Code conventions, for people and AI agents alike, are in [AGENTS.md](AGENTS.md).

## License

[FSL-1.1-MIT](LICENSE) (Functional Source License, MIT future license).

## Credits

Built on [Handy](https://github.com/cjpais/Handy) by CJ Pais. Transcription uses open speech models such as [Whisper](https://github.com/openai/whisper) and Parakeet. Clean text runs [Qwen](https://github.com/QwenLM) models with [llama.cpp](https://github.com/ggml-org/llama.cpp).

PopsicleOrpheus is an independent project.
