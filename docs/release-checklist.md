# Release checklist

Tasks to complete before publishing a release to winget. See the
update-notification feature in `src/lib/updateCheck.ts`.

## Version and package identity — every release

- [ ] **Keep the version in sync** across `package.json`,
      `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, and **tag the
      GitHub release as `vX.Y.Z`** on `rupprath/aom-counters`.
      `getAppVersion()` reads `tauri.conf.json`; the update check compares it
      against the GitHub release tag.

- [ ] **Keep the winget Package Identifier matching.** The app is published as
      `Rupprath.AoMCounters`. That exact string is `WINGET_PACKAGE_ID` in
      `src/lib/updateCheck.ts`, appears twice in `README.md` (the
      `winget install` and `winget upgrade` commands), and must equal the
      `PackageIdentifier` in the winget manifest submitted for the release —
      otherwise `winget upgrade --id` will not find the package. Nothing to
      change unless the identifier itself ever changes.

## Counter data — every release

- [ ] **Check the dataset against the live game patch.** `gamePatch` and
      `lastUpdated` in `src/data/counter-data.json` say what the data was last
      checked against; the strip bar shows the patch to users. Data fixes only
      reach users through an app release.
- [ ] **Run `npm test` and `npm run prove`.** The data-integrity test fails on
      a missing or unreferenced image and on a dangling id; `prove` fails if
      any recommendation is the kind of unit the enemy unit is built to kill.
- [ ] **Add any new unit screenshots** and remove those units from the
      `AWAITING_SCREENSHOT` list in `src/data/counter-data.test.ts` (see
      `public/images/README.md` for the units still waiting).

## Dependency audit — every release

- [ ] **Run `npm audit`** and review/resolve any advisories in the JS
      dependencies before building the release bundle.
- [ ] **Run `cargo audit`** (`cargo install cargo-audit` once) from
      `src-tauri/` to check the Rust dependency tree, including Tauri itself.

## Building the installers — every release

- [ ] **Build with local paths remapped.** Rust bakes the full path of every
      dependency source file into the binary, which includes the Windows user
      folder of whoever built it. In PowerShell, from the repo root:

      ```powershell
      $env:RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~"
      npm run tauri build
      ```

      Then confirm the user folder is gone (this should print nothing):

      ```powershell
      Select-String -Path src-tauri\target\release\aom-counters.exe -Pattern ([regex]::Escape($env:USERPROFILE)) -Encoding default -List
      ```

## Publishing order — every release

Installed copies ask GitHub for the **latest** release and hand the upgrade to
`winget upgrade`. If the GitHub release is marked latest before winget has the
new version, every user is told about an update that winget cannot find yet.
A winget pull request can take a week to merge, so:

- [ ] Publish the GitHub release as a **pre-release** (`gh release create
      vX.Y.Z --prerelease ...`). The installer is downloadable, but
      `/releases/latest` still answers with the previous version.
- [ ] Submit the winget manifest pointing at that installer. Take
      `InstallerSha256` from the uploaded asset, not from a local file that
      may since have been rebuilt.
- [ ] When the winget pull request is merged and `winget show
      Rupprath.AoMCounters` lists the new version, promote the release:
      `gh release edit vX.Y.Z --prerelease=false --latest`.

## Verifying before submission

- [ ] Build a release, run it, then lower the version in `tauri.conf.json` —
      the About screen should show the update card against the latest GitHub
      tag, and the strip bar should show the **Update** chip that leads to it.
- [ ] The **Update now** button only succeeds on a machine where the app was
      actually installed via winget.
