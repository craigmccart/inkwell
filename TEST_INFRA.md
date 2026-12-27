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

The site test opens the built files in Chromium, blocks remote requests and exercises typing, corrections, dismissal, long samples and undo. It runs axe on each page in light and dark mode. The installed browser tests use disposable profiles, synthetic text and local web fixtures, including a Lexical editor with its own undo history. No Gmail or Facebook sign-in is involved. Ordinary runs skip live inference. See [the validation record](docs/VALIDATION.md) for the difference between fixtures and live checks.

The launcher uses Playwright’s private debugging pipe to load an unpacked build into a new browser process. It does not attach to your everyday browser. Playwright manages a temporary profile for each test and removes it on close. The test report includes the browser version. Use a current Chromium build with the [Extensions debugging protocol](https://developer.chrome.com/blog/debug-extensions-puppeteer-devtools-agents) to run the harness. The browser floor in the extension manifest is separate from the test tooling.

## Exercise the local model

Follow the private Ollama setup in the [README](README.md). In a different PowerShell window run the following.

```powershell
$env:INKWELL_TEST_URL = "http://127.0.0.1:11439"
$env:INKWELL_TEST_MODEL = "qwen2.5:7b-instruct"
npm.cmd run test:benchmark
$env:RUN_REAL_MODELS = "1"
npm.cmd run test:e2e -- local-model
```

The benchmark also runs the qualification tests. It fails if the requested model cannot run. The scorer prints one JSON record per mode for each of the three English fixtures. It checks that all 500 inputs are distinct and measures precision and recall independently on each set. The first call and subsequent median and 95th percentile are separate. To measure a cold model start, begin with a fresh private Ollama process and run the benchmark before any other inference.

The browser test loads the unpacked build through a disposable profile. Set OLLAMA_ORIGINS in the server window to the exact chrome-extension origin for that build and restart the private server. A 403 diagnostic includes the required origin. Different extraction folders have different IDs. Keep origins explicit.

## Check packaged files on Windows

Run `./scripts/package-candidate.ps1` with PowerShell 7. It generates notices, checks types, builds both targets and the site, creates ZIPs and compares extracted files by SHA-256. The output directory contains a portable SHA256SUMS.txt and a local archives.json with absolute paths. Keep the latter private. Run the suites against each extracted folder, retaining logs outside the source tree.

```powershell
$artifacts = Get-Content -Raw -LiteralPath '<candidate directory>/archives.json' | ConvertFrom-Json
$env:INKWELL_EXTENSION_PATH = ($artifacts | Where-Object browser -eq 'chrome').extracted
Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH -ErrorAction SilentlyContinue
npm.cmd run test:e2e
npm.cmd run test:site
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run test:e2e
npm.cmd run test:site
$env:INKWELL_EXTENSION_PATH = ($artifacts | Where-Object browser -eq 'edge').extracted
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm.cmd run test:e2e
npm.cmd run test:site
```

Set RUN_REAL_MODELS to 1 as above for the additional installed model test. Use a fresh shell for subsequent development. Browser traces and profiles may contain test text and environment details. Keep them local. The [release checklist](docs/RELEASE_CHECKLIST.md) includes separate human checks.
