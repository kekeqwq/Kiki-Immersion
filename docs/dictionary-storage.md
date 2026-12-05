# Safari dictionary storage (research, not shipped)

Kiki 2.0 puts preferences in Userscripts GM storage; an imported dictionary still lives in that site's `KikiImmersionDB`. The same database name on LingQ and YouTube does not make it shared. Upgrading 2.0 or resetting global settings does not remove those databases. Keep the original ZIP in Files/iCloud Drive as the recovery copy.

## Options without a new iPad app

- **Portable dictionary package + on-demand site cache:** Preprocess a real Yomitan ZIP into indexed or compressed shards. A durable source supplies missing shards, while IndexedDB is a disposable cache. This may achieve one setup plus recovery across sites without an App Store release; first prove how Userscripts on iPad can read the package without asking for files repeatedly. Its installed macOS 4.8.6 build has no `GM.getResourceText` / `GM.getResourceURL` or arbitrary local-file API. `@require` is for executable JS and can load a full dependency on every matching page, so it isn't a scalable plan for a large dictionary by itself.
- **Private static HTTPS host for pre-indexed shards:** A realistic prototype for testing the format and iPad memory/latency. Use CORS-compatible immutable shards, with no query-dependent server required. It is not offline after site-cache loss without a durable local copy, and hosting may not be allowed by some dictionaries' licenses. Don't publish private dictionary content or embed credentials in shard URLs.
- **GM storage as shared shard store:** Inspect the actual limit on iPad using synthetic data before deciding. Desktop Userscripts 4.8.6 declares `storage`, not `unlimitedStorage`. Its GM API deals with JSON values, not streaming binary files or indexed queries. Splitting a ZIP into keys does not remove the total quota. This is not the intended production store for large dictionaries.

A dedicated Safari Web Extension or native companion could hold one physical offline index, but that adds an iPad app distribution requirement. Do not commit to that until the no-new-app paths are tested.

## Acceptance test for a future prototype

Use a representative large ZIP on a physical iPad: prepare it once, look up the same words on two origins, quit and reopen Safari, remove only one test origin's cache, repeat while offline, and record peak memory, storage used and first/warm lookup latency. Include phrase queries, audio, and corrupt/interrupted import. Rebuilding on a second origin is not the same as sharing one database; document whichever behavior the test proves.
