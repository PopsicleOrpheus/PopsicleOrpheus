/*
 * The Freezer's playlists (23 Nov, picked by Giacomo and Paolo by ear):
 * free recordings put in the app, offline, in place of the made-up lo-fi.
 * Every one is in the public domain (CC0, or old enough) but one, "Piano",
 * CC BY 4.0, whose author is named in Settings → About. Files in
 * public/popsicle-assets/music/ (HE-AAC, 48 kbps), credits there in the
 * README.
 */

export type PlaylistId =
  | "piano"
  | "lively"
  | "minecraft"
  | "upbeat"
  | "lofi"
  | "chill";

export interface Track {
  file: string;
  title: string;
  artist: string;
  /** Where it was found, for the credits. */
  source: string;
  license: "CC0" | "Public domain" | "CC BY 4.0";
  seconds: number;
}

export const MUSIC_URL = "/popsicle-assets/music";

export const PLAYLISTS: { id: PlaylistId; tracks: Track[] }[] = [
  {
    id: "piano",
    tracks: [
      {
        file: "piano-01-nocturne-op-9-no-2.m4a",
        title: "Nocturne Op. 9 No. 2",
        artist: "Frank Lévy · Frédéric Chopin",
        source:
          "https://commons.wikimedia.org/wiki/File:Chopin_-_Nocturne_No._2_in_E-flat_major,_Op._9_No._2_(Frank_Levy).flac",
        license: "Public domain",
        seconds: 271,
      },
      {
        file: "piano-02-nocturne-in-c-sharp-minor-b-49.m4a",
        title: "Nocturne in C-sharp minor, B. 49",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 225,
      },
      {
        file: "piano-03-nocturne-op-27-no-2.m4a",
        title: "Nocturne Op. 27 No. 2",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 378,
      },
      {
        file: "piano-04-prelude-op-28-no-15-raindrop.m4a",
        title: "Prelude Op. 28 No. 15 'Raindrop'",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 316,
      },
      {
        file: "piano-05-berceuse-op-57.m4a",
        title: "Berceuse Op. 57",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 256,
      },
      {
        file: "piano-06-aria-goldberg-variations.m4a",
        title: "Aria (Goldberg Variations)",
        artist: "Kimiko Ishizaka · J. S. Bach",
        source:
          "https://freemusicarchive.org/music/Kimiko_Ishizaka/The_Open_Goldberg_Variations/KIMIKO_ISHIZAKA_-_Goldberg_Variations_BWV_988_-_01_-_Aria__44k-24b/",
        license: "CC0",
        seconds: 300,
      },
      {
        file: "piano-07-variation-13-goldberg.m4a",
        title: "Variation 13 (Goldberg)",
        artist: "Kimiko Ishizaka · J. S. Bach",
        source:
          "https://freemusicarchive.org/music/Kimiko_Ishizaka/The_Open_Goldberg_Variations/KIMIKO_ISHIZAKA_-_Goldberg_Variations_BWV_988_-_14_-_Variatio_13_a_2_Clav__44k-24b/",
        license: "CC0",
        seconds: 254,
      },
      {
        file: "piano-08-gymnopedie-no-1.m4a",
        title: "Gymnopédie No. 1",
        artist: "Michael Laucke · Erik Satie",
        source:
          "https://commons.wikimedia.org/wiki/File:Satie_Gymnopedie_No_1_performed_by_Michael_Laucke.flac",
        license: "Public domain",
        seconds: 172,
      },
      {
        file: "piano-09-prelude-no-1-in-c-major.m4a",
        title: "Prelude No. 1 in C major",
        artist: "Kimiko Ishizaka · J. S. Bach",
        source: "https://archive.org/details/bach-well-tempered-clavier-book-1",
        license: "Public domain",
        seconds: 163,
      },
    ],
  },
  {
    id: "lively",
    tracks: [
      {
        file: "lively-01-waltz-op-64-no-2.m4a",
        title: "Waltz Op. 64 No. 2",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 230,
      },
      {
        file: "lively-02-fantaisie-impromptu-op-66.m4a",
        title: "Fantaisie-Impromptu Op. 66",
        artist: "Musopen · Frédéric Chopin",
        source:
          "https://archive.org/details/musopen-chopin-complete-works-flac",
        license: "CC0",
        seconds: 327,
      },
    ],
  },
  {
    id: "minecraft",
    tracks: [
      {
        file: "minecraft-01-first-light-particles.m4a",
        title: "First Light Particles",
        artist: "Yoiyami",
        source:
          "https://opengameart.org/content/first-light-particles-%E2%80%93-cc0-atmospheric-pianoambient-track",
        license: "CC0",
        seconds: 132,
      },
      {
        file: "minecraft-02-yoiyami-core-theme.m4a",
        title: "Yoiyami Core Theme",
        artist: "Yoiyami",
        source:
          "https://opengameart.org/content/yoiyami-core-theme-%E2%80%93-deep-blue-ambient-piano",
        license: "CC0",
        seconds: 235,
      },
      {
        file: "minecraft-03-piano.m4a",
        title: "Piano",
        artist: "maggie.beans3696",
        source: "https://opengameart.org/content/piano-0",
        license: "CC BY 4.0",
        seconds: 105,
      },
    ],
  },
  {
    id: "upbeat",
    tracks: [
      {
        file: "upbeat-01-champ-de-tournesol.m4a",
        title: "Champ de tournesol",
        artist: "Komiku",
        source:
          "https://freemusicarchive.org/music/Komiku/Its_time_for_adventure_/Komiku_-_Its_time_for_adventure_-_03_Champ_de_tournesol/",
        license: "CC0",
        seconds: 118,
      },
      {
        file: "upbeat-02-aimer-c-est-ce-qu-il-y-a-de-plus-beau.m4a",
        title: "Aimer, c'est ce qu'il y a de plus beau",
        artist: "Monplaisir",
        source:
          "https://freemusicarchive.org/music/Monplaisir/GOOD/Monplaisir_-_GOOD_-_04_Aimer_cest_ce_quil_y_a_de_plus_beau/",
        license: "CC0",
        seconds: 173,
      },
      {
        file: "upbeat-03-pirates-libertaires.m4a",
        title: "Pirates libertaires",
        artist: "Komiku",
        source:
          "https://freemusicarchive.org/music/Komiku/Its_time_for_adventure_/Komiku_-_Its_time_for_adventure_-_12_Pirates_libertaires/",
        license: "CC0",
        seconds: 197,
      },
    ],
  },
  {
    id: "lofi",
    tracks: [
      {
        file: "lofi-01-one-night-in-france.m4a",
        title: "One Night In France",
        artist: "HoliznaCC0",
        source:
          "https://freemusicarchive.org/music/holiznacc0/public-domain-lofi/one-night-in-france-lofi-nostalgic-chill/",
        license: "CC0",
        seconds: 195,
      },
      {
        file: "lofi-02-when-time-called-me-darling.m4a",
        title: "When Time Called Me Darling",
        artist: "HoliznaCC0",
        source:
          "https://freemusicarchive.org/music/holiznacc0/public-domain-lofi/when-time-called-me-darling-lofi-relaxing-chill/",
        license: "CC0",
        seconds: 215,
      },
    ],
  },
  {
    id: "chill",
    tracks: [
      {
        file: "chill-01-first-snow.m4a",
        title: "First Snow",
        artist: "HoliznaCC0",
        source:
          "https://freemusicarchive.org/music/holiznacc0/winter-lofi/first-snowmp3/",
        license: "CC0",
        seconds: 174,
      },
    ],
  },
];
