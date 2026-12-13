# Florence

Florence is a mobile web app for care notes, cited answers and reviewed changes. FastAPI serves the [phone interface](ledger/README.md) and [connected client](florence/web/connected.js) at every screen width. Use fictional data only.

## Run locally

Follow the [Windows setup](florence/README.md#start-locally), then open [Florence](http://127.0.0.1:8748/). Create a local account or use the [isolated demo](documentation/controls.md#developer-fixtures) to explore sample records. Local SQLite stores are unencrypted. Keep the server on loopback.

No keys are needed for the offline demo. Configured voice and AI services may send data off-device and incur charges. See the [server guide](florence/README.md#optional-services) before enabling them.

## Check a change

- Run `python resources/verify.py` for the offline resource checks and [verification commands](florence/README.md#verification) for app behavior.
- Keep credentials in the process environment or ignored root `.env`. Use `.local/` for private files and `output/` for generated media. Never add real records or recordings. The [fictional forms](test%20data/README.md) are required by the app and tests.
- Review `git status --short`, `git diff --cached` and `git ls-files --cached --ignored --exclude-standard` before committing. The last command should print nothing. Review binary changes separately. With Gitleaks installed, run `gitleaks git --staged --redact` before committing and `gitleaks git --log-opts="--all" --redact` before pushing.

See the [controls](documentation/controls.md), [architecture](documentation/architecture.md), [decision log](documentation/README.md) and [contributor instructions](AGENTS.md).
