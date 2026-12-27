# Static demo

Run `npm ci` and `npm run build:site` from the repository root. Open `.output/site/index.html`. The source folder alone lacks the generated checker, fonts and screenshots. Use `npm run test:e2e:install` then `npm run test:site` to verify it.

The demo imports the production spelling and grammar modules and bundles the UK dictionary. It has no Ollama client or back end. Pages deployment is manual and restricted to main. Do not publish candidate packages or deploy the demo as part of PR validation.
