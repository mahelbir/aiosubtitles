<p align="center">
  <img src="apps/client/public/logo.png" alt="AIOSubtitles" width="120" height="120">
</p>

<h1 align="center">AIOSubtitles</h1>

<p align="center">
  <strong>One Stremio subtitle addon for 15 subtitle sources.</strong>
</p>

<p align="center">
  AIOSubtitles searches every source you switch on at once, puts the subtitle that fits your video at the top of each
  language, and syncs the best few to your video on the first play.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue?style=for-the-badge" alt="License: AGPL-3.0-or-later"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D26-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 26 or newer"></a>
  <a href="docker-compose.yaml"><img src="https://img.shields.io/badge/docker-compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose"></a>
</p>

<p align="center">
  <img src="docs/images/configure-sources.png" alt="The configure page's Sources section: the 15 sources in a list, with SubDL's switch, help text and Add API key button" width="760">
</p>

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Subtitle sources](#subtitle-sources)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Self-hosting](#self-hosting)
- [Development](#development)
- [Contributing](#contributing)
- [Disclaimer](#disclaimer)
- [License](#license)
- [Acknowledgements](#acknowledgements)

## Features

- **One list from 15 sources.** Every source you leave on is searched for the same video at the same time. Duplicate
  files merge into one row, and each language gets one list, in the language order you set.
- **Best match first.** Rows are ranked against the file you are playing: its hash, its release name, the season and
  episode, and what the site says about each subtitle. Stremio picks the first row of your language, so that row is
  the one that fits. A row marked `Exact` matches the file's hash or its timing; `Close` matches its name.
- **Automatic sync.** When the video has a reference subtitle (a hash match, or a subtitle whose release name is the
  stream's file name), the best few subtitles of each language are re-timed against it. Sync fixes a constant offset,
  frame-rate drift and cut scenes. Synced rows sit at the top of their language, marked `Synced`. Sync works from
  subtitle text alone, and the addon never downloads, reads or hashes your video.
- **Several keys per source.** Store up to 10 keys or accounts per source. When one hits its limit, the next one takes
  over. A `$` on a row means that downloading it spends your own quota.
- **Shared store.** A subtitle file downloaded once is stored and served to every user. A source that needs a key
  still shows you the files other users already downloaded from it.
- **Anime.** Kitsu, MyAnimeList, AniList and AniDB ids work, and anime sites such as AnimeTosho, Jimaku and AniSub
  are asked for anime.
- **Season packs.** A row from a season pack serves the right episode from inside the archive.
- **Your rules for notes.** For hearing impaired, forced and machine translated subtitles, choose to hide them, show
  them first, rank them normally or show them last.
- **Files every player reads.** Subtitles are served as UTF-8 SRT. ASS and SSA files can keep their styling instead.
- **No account.** A configuration is an ID and a password. There is no email and no sign-up.
- **Privacy.** Nothing the server stores, caches or logs can tell which configuration watched which video. Source
  keys and account passwords are stored encrypted, and your configuration password is stored only as a hash.

## How it works

```mermaid
flowchart LR
  P["Stremio or Nuvio<br/>video id, hash, size, file name"] --> A{{"AIOSubtitles<br/>search · merge · rank · sync"}}
  A <--> S["15 subtitle sources"]
  A <--> D[("Shared store<br/>files, timing maps, search cache")]
  A --> L["One list per language<br/>synced rows, then the best match"]
```

1. The player asks for subtitles. It sends the video id and, when it knows them, the file's hash, size and name.
2. AIOSubtitles searches every source you switched on, within one deadline. A search that misses it keeps running, and
   its results show up on the next play.
3. It merges duplicates and ranks what came back. Your language order comes first, then your note rules, then the
   score.
4. When the video has a reference subtitle, it syncs the best candidates and waits for them until the list deadline. A
   sync still running then is listed as `Syncing`, and its file link waits for the sync to end.
5. In the background, it downloads a few top files and checks their content and timing, and later lists rank them on
   that too. This work spends only part of each site's rate limit and each key's quota.

## Subtitle sources

| Source              | Your key | Languages             | Content               |
| ------------------- | -------- | --------------------- | --------------------- |
| SubDL               | Required | Many                  | Movies, series        |
| SubSource           | Required | Many                  | Movies, series        |
| Wyzie               | Required | Many                  | Movies, series, anime |
| Community Subtitles | Required | 51 languages          | Movies, series        |
| AltyazıDB           | Required | Turkish               | Movies, series        |
| OpenSubtitles       | Optional | Many                  | Movies, series        |
| TheSubtitleDB       | Optional | Many                  | Movies, series        |
| BetaSeries          | Optional | French, English       | Series                |
| Jimaku              | Optional | Japanese              | Anime                 |
| AniSub              | Optional | Turkish               | Anime                 |
| OpenSubtitles v3    | None     | Many                  | Movies, series        |
| YIFY                | None     | Many                  | Movies                |
| Gestdown            | None     | Many                  | Series                |
| TVsubtitles         | None     | 24 languages          | Series                |
| AnimeTosho          | None     | Each release's tracks | Anime                 |

- **Required:** the source searches only with your key. Without one, you still get the files other users already
  downloaded from it.
- **Optional:** the source works without your key, through the server's shared keys or the site's free path. Your own
  key can add quota. OpenSubtitles searches for everyone, but only an OpenSubtitles account downloads. Without one, you
  see only the files that are free to download, plus one row that counts the ones hidden from you.
- **None:** the site offers no key.

Each source's limits are in [docs/subtitle-source-limits.md](docs/subtitle-source-limits.md), and the languages it
serves are in [docs/subtitle-source-languages.md](docs/subtitle-source-languages.md).

## Getting started

1. Open `/configure` on an AIOSubtitles server, or on [your own](#self-hosting).
2. **Sources:** every source starts switched on. Add your keys for the sources where you have one.
3. **Subtitles:** pick your languages in order, and check the sync and note settings.
4. Click **Save** and set a password. There is no password recovery, so keep your configuration ID and password
   somewhere safe. **Manage** can download a backup of your settings.
5. **Install:** click **Install in Stremio app** or **Install in Stremio Web**, or copy the manifest link into any app
   that takes Stremio addons.

To change your settings later, click **Open configuration** and enter your ID and password. After a password change,
install the addon again, because the old install link stops working.

## Configuration

The configure page has four sections.

- **Sources:** one switch for all sources, then one tab per source with its switch, your keys and each key's status.
  The help text says where to get a key and what the site's limits are. **Improve the list** lets background downloads
  for that source spend your key's quota.
- **Subtitles:**
  - **Languages:** your languages in order, and how many rows each language gets (15 by default).
  - **Automatic sync:** on by default, with 3 synced rows per language (1 to 5). The **sync helper language**, English
    by default, is searched only to find a reference subtitle and is never listed.
  - **Subtitle types:** where hearing impaired, forced and machine translated rows go.
  - **File format:** keep ASS/SSA styling. Turn on Stremio's own ASS styling setting too.
- **Install:** the manifest link and the install buttons.
- **Manage:** back up or restore your settings, change your password, or delete the configuration. A backup leaves
  out keys and passwords unless you switch them in, and never holds your configuration ID or password.

## Self-hosting

AIOSubtitles runs as one Docker image that serves both the addon and the configure page, with PostgreSQL and Valkey
beside it. You need Docker with Compose, and a domain with HTTPS, because Stremio installs addons only over HTTPS.

1. Get the code and the environment template:

   ```bash
   git clone https://github.com/mahelbir/aiosubtitles.git
   cd aiosubtitles
   cp .env.example .env
   ```

2. Set `SECRET_KEY` in `.env` to a secure random string, for example the output of `openssl rand -hex 32`. Changing it
   later locks every user out and makes every stored key unreadable, so choose it once.
3. Start it:

   ```bash
   docker compose up -d --build
   ```

   Database migrations run before the server starts.

4. Put an HTTPS reverse proxy in front of `127.0.0.1:<PORT>` and open `https://<your-domain>/configure`.

To update, run `git pull` and then `docker compose up -d --build` again.

### Behind an access gateway

The configure page and its API may sit behind a login. Stremio must still reach the player paths without one:
`/manifest.json`, `/logo.png` and everything under `/addon/`.

### Shared keys

OpenSubtitles needs an app key from the operator, and stays hidden from the page until the server has one.
TheSubtitleDB, AniSub, Jimaku and BetaSeries can also use operator keys for users who did not add their own.

On the first start the container copies `settings.json.example` into `data/storage/private/`. Copy it to
`settings.json` in the same folder and fill in your keys. The server reads the file on every call, so a new key works
without a restart. A user who adds their own key for a source uses only that key, never the shared ones.

### Environment variables

`.env.example` lists every variable. These are the ones you are most likely to change.

| Variable                       | Default | What it sets                                                                   |
| ------------------------------ | ------- | ------------------------------------------------------------------------------ |
| `SECRET_KEY`                   |         | Required. The secret behind password hashes and credential encryption          |
| `PORT`                         |         | Required. The port the server listens on, published on `127.0.0.1` only        |
| `DB_HOST`                      |         | Your own PostgreSQL in place of the bundled one; needs `DB_USER` and `DB_PASS` |
| `REDIS_HOST`                   |         | Your own Valkey or Redis in place of the bundled one                           |
| `REDIS_MAXMEMORY`              | `512mb` | The bundled Valkey's memory cap                                                |
| `SUBTITLE_SEARCH_DEADLINE`     | `7000`  | How long the list waits for the sources, in milliseconds                       |
| `SUBTITLE_LIST_DEADLINE`       | `9500`  | How long the list waits for its synced rows, in milliseconds                   |
| `SUBTITLE_SEARCH_CACHE_TTL`    | `3600`  | How long a search result is reused, in seconds; `0` turns the cache off        |
| `SUBTITLE_FILE_STORE_SIZE_MAX` | `1gb`   | The size cap of the stored subtitle files                                      |
| `SUBTITLE_SYNC_CONCURRENCY`    | `4`     | How many syncs run at the same time                                            |
| `RATE_LIMIT_*`                 |         | Request limits per IP address and per configuration                            |

## Development

You need Node.js 26 or newer, pnpm 12 and Docker.

```bash
cp .env.example .env
pnpm docker:dev
```

This starts PostgreSQL, Valkey, the API and the configure page in containers. The page opens at
`http://localhost:3000/configure` with the template's ports. Run `pnpm docker:dev` again after a dependency change.

| Path                     | What it holds                                              |
| ------------------------ | ---------------------------------------------------------- |
| `apps/api`               | The Fastify server: the addon, the configure API, the sync |
| `apps/client`            | The configure page, a Next.js static export                |
| `apps/eval`              | The offline evaluation CLI for ranking and sync            |
| `packages/subtitle-core` | Subtitle parsing, scoring and timing, with no I/O          |
| `packages/shared`        | Zod schemas and constants used by every app                |
| `packages/tooling`       | Node-only helpers: workspace paths and env loading         |

| Command          | What it does                                                  |
| ---------------- | ------------------------------------------------------------- |
| `pnpm install`   | Installs the dependencies on your machine, for tests and lint |
| `pnpm test`      | Runs every test; the API tests start PostgreSQL and Valkey    |
| `pnpm test:unit` | Runs the tests that need no database                          |
| `pnpm test:e2e`  | Runs the configure page's end-to-end tests with Playwright    |
| `pnpm lint`      | Runs ESLint                                                   |
| `pnpm format`    | Formats the code with Prettier                                |
| `pnpm eval`      | Runs the evaluation CLI                                       |

## Contributing

Report a bug or ask for a feature on the [issues page](https://github.com/mahelbir/aiosubtitles/issues/new/choose).
Before you open a pull request, run `pnpm lint` and `pnpm test`, and write commit messages in the
[Conventional Commits](https://www.conventionalcommits.org/) format.

## Disclaimer

AIOSubtitles is not affiliated with Stremio or with any subtitle site. It downloads subtitles from the sites you
switch on and stores copies to serve them to your player. Whoever runs a server is bound by the terms of every site it
calls, and is responsible for the shared keys it configures.

## License

AIOSubtitles is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE). See [NOTICE](NOTICE).

## Acknowledgements

- [Stremio](https://www.stremio.com/), and its addon SDK, whose docs define the format the addon answers in.
- The subtitle sites: [OpenSubtitles](https://www.opensubtitles.com/), [SubDL](https://subdl.com/),
  [SubSource](https://subsource.net/), [Wyzie](https://sub.wyzie.io/),
  [Stremio Community Subtitles](https://stremio-community-subtitles.top/), [AltyazıDB](https://altyazidb.com/),
  [TheSubtitleDB](https://thesubtitledb.org/), [BetaSeries](https://www.betaseries.com/),
  [Jimaku](https://jimaku.cc/), [AniSub](https://anisub.co/), [YIFY Subtitles](https://yts-subs.com/),
  [Gestdown](https://gestdown.info), [TVsubtitles](https://www.tvsubtitles.net/) and
  [AnimeTosho](https://animetosho.org/).
- [Kitsu](https://kitsu.app/), the [Kitsu anime addon's IMDb mapping](https://github.com/TheBeastLT/stremio-kitsu-anime)
  and [Fribb's anime-lists](https://github.com/Fribb/anime-lists), which map anime ids.
