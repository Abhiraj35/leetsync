# LeetCode GitHub Sync

A Manifest V3 Chrome extension that saves your accepted LeetCode solutions, problem descriptions, examples, and topic tags to a GitHub repository you choose.

- Auto-push accepted solutions from LeetCode
- Manual "Sync to GitHub" button on any submission
- Bulk import past solved problems (up to 50 per run)
- Organise solutions by number, slug, or difficulty
- Stores your token and settings locally in Chrome

This repository contains only the extension. There is no website or backend to run. You install it directly from the ZIP in Chrome.

---

## Install in Chrome

> Chrome, Edge, Brave, and other Chromium browsers all work the same way.

1. **Download the ZIP**
   - Get the latest `leetcode-github-sync-v*.zip` from the repository's **Releases** page, **or** click **Code → Download ZIP**.
2. **Unzip it.** Do not point Chrome at the ZIP file itself.
   - If you downloaded the release ZIP, the unzipped folder contains `manifest.json` at its top level.
   - If you downloaded the repository ZIP, open the extracted `leetcode-github-sync-main` folder. That folder contains `manifest.json`.
3. Open **`chrome://extensions`** in Chrome.
4. Turn on **Developer mode** (top-right corner).
5. Click **Load unpacked** and select the folder that contains `manifest.json`.
6. Pin the extension: click the puzzle-piece icon in the toolbar and pin **LeetCode GitHub Sync**.

**To update later:** download the new ZIP, replace the old unzipped folder, then click the **Reload** button on the extension card in `chrome://extensions`.

---

## Connect your GitHub account

The extension uses a **GitHub Personal Access Token (PAT)**. It never asks for your GitHub password.

**Recommended setup:** create the repository on GitHub first, then give the token access to only that repository.

### Option A — Fine-grained token (recommended)

1. Open **<https://github.com/settings/personal-access-tokens/new>** and sign in.
2. **Token name:** something recognisable, such as `LeetCode GitHub Sync`.
3. **Expiration:** 90 days or a custom date. You can create a new token when it expires.
4. **Resource owner:** your own account.
5. **Repository access:** choose **Only select repositories**, then select your solutions repo (for example `leetcode-solutions`). Create that repo on GitHub first if it does not exist.
6. **Repository permissions:**

   | Permission | Level | Why it is needed |
   | --- | --- | --- |
   | **Contents** | Read and write | Create and update solution files and READMEs. |
   | **Metadata** | Read-only | Required by GitHub and selected automatically. |
   | **Administration** | Read and write | **Only** if you enable "Create the repo automatically" in the extension. Skip it when the repo already exists. |

   The extension reads your GitHub username and checks repository access with the Metadata permission.

7. Click **Generate token** and copy the value. It starts with `github_pat_` and is shown only once.

> **Using "Create the repo automatically"?** Choose **All repositories** for repository access and grant **Administration: Read and write** (or **Repository creation: Read and write** if your account shows that newer permission). Creating a repo needs broader access, so creating the repo manually and keeping the token limited to that one repo is safer.

### Option B — Classic token

1. Open **<https://github.com/settings/tokens/new>**.
2. Add a note and choose an expiration.
3. Select one scope:
   - **`repo`** — needed for a **private** repository (also works for public).
   - **`public_repo`** — only if your repository is public.
4. Click **Generate token** and copy the value. It starts with `ghp_` and is shown only once.

Classic tokens grant access to every repository you can access. Prefer a fine-grained token when possible.

### Add the token to the extension

1. Click the extension icon, then **Settings** (or right-click the icon and choose **Options**).
2. Read and accept the privacy disclosure.
3. Paste the token into **Personal Access Token** and click **Test**.
4. Enter the **Repository name** (for example `leetcode-solutions`) and **Branch** (`main` by default).
5. **Create the repo automatically** is only used when the repo does not exist. If you already created it, you can leave this on or off.
6. Click **Save settings**.

Now open a LeetCode problem and submit a solution. Accepted solutions are pushed automatically when **Auto-push on submit** is on. You can also use **Bulk import** in the popup to bring older accepted submissions into your repository, up to 50 per run.

---

## Is this safe?

- **Runs locally.** There is no developer-operated backend, no analytics, no advertising, and no data selling.
- **Reads only.** The extension never submits solutions or changes anything on your LeetCode account.
- **LeetCode cookies stay in your browser.** They are read locally to make requests as you and are sent only to `leetcode.com`. They are never sent to the developer or to GitHub.
- **Your GitHub token is local.** It is stored in `chrome.storage.local` and sent only to `api.github.com`.
- **Your code goes where you choose.** Solution files are written only to the repository you select.
- **Open source.** You can review the code and build the ZIP yourself.

### Notes on LeetCode access

Import uses the same LeetCode web requests your browser uses while you are signed in. LeetCode's terms restrict automated bulk access, so the importer reads at a gentle pace and caps each run at 50 problems. Use it for your own submissions in reasonable batches. If LeetCode rate-limits you, wait a few minutes and try a smaller batch. This project is not affiliated with LeetCode.

---

## Security notes

- The token is stored in `chrome.storage.local` for this browser profile and is sent only to `api.github.com`.
- Never commit a token to a repository or share it in a screenshot.
- Revoke a token any time at **<https://github.com/settings/tokens>**.
- If a token leaks, revoke it immediately and create a new one.
- The extension has no developer-operated backend, analytics, advertising, or data-broker integration.

See [privacy.html](privacy.html) for the full privacy policy.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Invalid or expired GitHub token` | The token was revoked, expired, or copied incorrectly. Create a new one and paste the full value. |
| `GitHub denied access (403)` or `Repository not found (404)` | The token cannot access that repo. Check that the repo is included in **Only select repositories** and that **Contents** is set to **Read and write**. |
| Auto-create repo fails | Your token needs **Administration: Read and write** and **All repositories** access. The simpler fix is to create the repo on GitHub manually. |
| Nothing syncs on submit | Open Settings and confirm the privacy box is checked, a token is saved, **Auto-push on submit** is on, and the repo/branch are correct. |
| Bulk import finds nothing | Sign in to <https://leetcode.com> in the same browser profile first. |
| Extension changed but behaviour is old | Click **Reload** on the extension card in `chrome://extensions`, then refresh any open LeetCode tabs. |

---

## Permissions the extension requests

- `storage` — save settings, sync history, and logs locally.
- `notifications` — show sync success and failure messages.
- `cookies` — read your LeetCode session cookies to make authenticated LeetCode requests on your behalf.
- `https://leetcode.com/*` — read problem and submission data.
- `https://api.github.com/*` — validate the token and write files to your selected repository.

---

## Development

```bash
npm test        # run regression tests
npm run validate # check manifest references and icon sizes
npm run package  # validate, test, then build release/leetcode-github-sync-v<version>.zip
```

Load the project folder as an unpacked extension from `chrome://extensions`. After changing code, click **Reload** and reopen any LeetCode tabs.

### Publishing a new version

1. Bump `version` in `manifest.json`.
2. Run `npm run package`.
3. Create a GitHub Release and attach the new `release/leetcode-github-sync-v<version>.zip`.
4. Point users at the latest release ZIP in the install steps above.
