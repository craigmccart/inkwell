# Testing Inkwell

Use Node.js 22.13 or newer, npm 10 or newer and a clean checkout. Run the following from the repository root.

```sh
npm ci
npm run typecheck
npm test
npm audit --audit-level=high
npm run notices
npm run build
npm run build:edge
npm run test:e2e:install
npm run build:site
npm run test:site
npm run test:e2e
```

The site test opens the built files in Chromium, denies remote requests, exercises corrections and checks narrow layouts. The installed browser tests use disposable profiles, synthetic text and local web fixtures. No Gmail or Facebook sign-in is involved. The ordinary runs skip live inference. See [the validation record](docs/VALIDATION.md) for the difference between fixtures and live checks.

## Exercise the local model

Follow the private Ollama setup in the [README](README.md). In a different PowerShell window run the following.

```powershell
$env:INKWELL_TEST_URL = "http://127.0.0.1:11439"
$env:INKWELL_TEST_MODEL = "qwen2.5:7b-instruct"
npm.cmd run test:benchmark
$env:RUN_REAL_MODELS = "1"
npm.cmd run test:e2e -- local-model
```

The benchmark runs the qualification tests too. It fails if the requested model cannot run. The browser test loads the unpacked build through a disposable profile. Set OLLAMA_ORIGINS in the server window to the exact chrome-extension origin for that build and restart the private server. A 403 diagnostic includes the required origin. Different extraction folders have different IDs. Keep origins explicit.

## Check packaged files on Windows

Run `./scripts/package-candidate.ps1` with PowerShell 7. It generates notices, checks types, builds both targets and the site, creates ZIPs and compares extracted files by SHA-256. The output directory includes archives.json. Run the suites against each extracted folder, retaining logs outside the source tree.

```powershell
$artifacts = Get-Content -Raw -LiteralPath '<candidate directory>/archives.json' | ConvertFrom-Json
$env:INKWELL_EXTENSION_PATH = ($artifacts | Where-Object browser -eq 'chrome').extracted
npm.cmd run test:e2e
$env:INKWELL_EXTENSION_PATH = ($artifacts | Where-Object browser -eq 'edge').extracted
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm.cmd run test:e2e
npm.cmd run test:site
```

Use a fresh shell for subsequent development. Browser traces and profiles may contain test text and environment details. Keep them local. The release checklist requires separate human checks.
