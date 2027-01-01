# Releasing Dodo

One-time setup (about an hour of your time, plus a few days waiting on identity checks), then every release is: bump the version, push a tag.

Start step 2 first. It's the one with a waiting period.

---

## 1. GitHub repository (15 minutes)

1. Create a **public** repository (this project's is `SpacemanSR/Dodo`, called Skitter until January 2027; GitHub forwards the old address as long as nobody creates a new `SpacemanSR/Skitter`). It has to be public for updates: installed copies check its Releases page without logging in. (If you want the code private, make a second public repo just for releases and point `repository` at that.)
2. Put the repository URL in `package.json`:
   ```json
   "repository": { "type": "git", "url": "https://github.com/<you>/gofer.git" }
   ```
3. Push this folder to it (`model/`, `node_modules/`, `release/` are ignored).
4. **Settings › Pages** › Source: *Deploy from a branch* › Branch `main`, folder `/docs`. Your privacy policy is then at `https://spacemansr.github.io/Dodo/privacy.html`.
5. Watch the first run under **Actions**. It builds unsigned, runs the tests and smoke test, and uploads a `model-lock` artifact. Download `model.lock.json` from it, commit it to the repo root. From then on every build uses exactly that model and fails if the bytes differ.

## 2. Code signing: Azure Artifact Signing (~$9.99/month)

Individual developers are eligible in the US and Canada. The identity check takes from a few hours to a few days.

1. Create an Azure account and a pay-as-you-go subscription at portal.azure.com.
2. Subscription › **Resource providers** › register `Microsoft.CodeSigning`.
3. Create an **Artifact Signing account** (search "Artifact Signing" or "Trusted Signing"). Pick a region near you (e.g. East US) and the Basic tier. Note the account name and the **Account URI** shown on its overview page (e.g. `https://eus.codesigning.azure.net/`).
4. In the account: **Identity validation** › New › *Public* › *Individual*. Complete the verification with your legal name. Wait for "Completed".
5. **Certificate profiles** › Create › *Public Trust*, using that validated identity. Note the profile name.
6. Microsoft Entra ID › **App registrations** › New registration (e.g. `gofer-signing`). Note its *Application (client) ID* and *Directory (tenant) ID*. Under **Certificates & secrets** create a client secret and copy its value.
7. Back on the signing account › **Access control (IAM)** › Add role assignment › the *Certificate Profile Signer* role (older docs call it "Trusted Signing Certificate Profile Signer") › assign it to the `gofer-signing` app.
8. In GitHub › Settings › Secrets and variables › Actions:
   - **Secrets:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`
   - **Variables:** `AZURE_SIGNING_ENDPOINT` (the Account URI), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`, `AZURE_SIGNING_PUBLISHER` (your name exactly as it appears on the certificate)

The next pipeline run signs `Dodo.exe` and the installer, and fails the build if either signature isn't valid.

What to expect: signed downloads can still show "Windows protected your PC" for the first releases. The warning fades as people install signed versions under the same identity. Keep signing every release with the same account so that reputation carries over.

## 3. Microsoft Store (no SmartScreen warning at all)

1. Create a developer account at partner.microsoft.com (individual). Check the current registration fee on the sign-up page.
2. Create a new app and **reserve the name**. "Dodo" is very likely taken, since other apps use the name; have a second choice ready. If you change it, set `productName` in `tools/build-win.js` to match.
3. Open **Product identity** and copy three values into GitHub Variables:
   - `STORE_IDENTITY_NAME` ← *Package/Identity/Name*
   - `STORE_PUBLISHER` ← *Package/Identity/Publisher* (starts with `CN=`)
   - `STORE_PUBLISHER_DISPLAY_NAME` ← *Package/Properties/PublisherDisplayName*
4. Push a tag (below). The run produces `Dodo-x.y.z-store.appx` in its artifacts. The Store signs it, so it doesn't need your certificate.
5. Start a submission:
   - **Packages:** upload the `.appx`.
   - **Privacy policy URL:** the GitHub Pages link from step 1.
   - **Age rating:** complete the questionnaire. Dodo has no user-generated content or communication, so expect the lowest rating.
   - **Restricted capability `runFullTrust`:** you'll be asked why. Answer: *"Dodo is a desktop companion that indexes the user's own documents locally and reads the active window title and cursor text through Windows UI Automation to find related files. All processing is on-device."*
   - **Store listing:** description, at least one screenshot (1366×768 or larger), and the search terms.
6. Certification usually takes one to three business days. The Store build starts with Windows through a startup task, which users can turn off in Task Manager › Startup apps, and the Store delivers its updates.

## 4. A beta for testers

A version with a dash, like `0.5.0-beta.1`, goes out as a pre-release. Testers get the next beta by itself; anyone on an older full release doesn't.

1. Merge to `main`, with the version you want in `package.json` (`npm version 0.5.0-beta.2 --no-git-tag-version` for the next one).
2. GitHub › **Actions** › **release** › **Run workflow** › branch `main` › tick **Publish** › Run. It takes about ten minutes. Publishing is the last step, so a build that fails a test never goes out.
3. First time only: **Settings › Pages** › *Deploy from a branch* › `main`, folder `/docs`. The download page is then at `https://spacemansr.github.io/Dodo/`. It finds the newest beta by itself.
4. First time only: check the repository's description still fits him.
5. Download from that page on your own PC and install it before you send anyone the link.
6. Send testers the page. Their feedback arrives under **Issues** with the label `beta`.

**To send a beta to one person without publishing it:** open the latest passing run under **Actions** and download `Dodo-beta-to-send` (you need to be signed in to GitHub). It's a zip with the installer and a read-me for them. The read-me's text is in `tools/tester-note.txt`.

## 5. Cutting a full release

Set the version without a dash, merge, then run the workflow with **Publish** ticked as above, or push a tag:

```bash
npm version 0.5.0 --no-git-tag-version
git commit -am "Dodo 0.5.0"
git tag v0.5.0
git push && git push --tags
```

The pipeline then:
- checks the tag matches `package.json`
- fetches the pinned models and verifies them
- runs the engine, findability, manners and Talk tests and the ranking quality gate (top-1 must stay ≥ 0.85)
- builds and signs the installer and portable zip
- smoke-tests and click-tests the packaged app
- checks the signatures
- builds the Store package
- publishes the GitHub Release, with `.github/release-notes.md` as its text; installed copies pick it up within six hours

Before the **first** public release, also go through `docs/test-checklist.md` on your own PC.

## Costs at a glance

| Item | Cost |
|---|---|
| GitHub (public repo, Actions, Releases, Pages) | free |
| Azure Artifact Signing | about $9.99/month |
| Microsoft Store developer account | check current fee at sign-up |
