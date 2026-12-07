# Building Pro Max for Apple Silicon

See [Requirements](../../README.md#requirements) for the pinned Node version and macOS tools. From this checkout, build and run the unpackaged tests in a temporary profile.

```sh
npm ci
npm run test:e2e:build:unpackaged
script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged
```

For a local production build and the guarded installer, follow [Install or update](../../README.md#install-or-update).
