# LeetCode GitHub Sync

LeetCode GitHub Sync is a Manifest V3 Chrome extension that saves accepted LeetCode solutions, problem descriptions, examples, and tags to a GitHub repository you choose.

## What it needs

You need a signed in LeetCode account and a GitHub personal access token with repository Contents read and write permission. The extension stores settings locally in Chrome and sends LeetCode data only to LeetCode and your selected GitHub repository.

## Local development

```bash
npm test
npm run validate
npm run package
```

Load the project folder as an unpacked extension from `chrome://extensions`. After changing code, click Reload and reopen any LeetCode tabs.

## Privacy

The in product policy is in [privacy.html](privacy.html). Before Chrome Web Store submission, host that policy at a public HTTPS URL and enter the URL in the Developer Dashboard.

## Release status

Use [PUBLISHING.md](PUBLISHING.md) for the Chrome Web Store release checklist. The package command creates a zip under `release/` after validation and tests pass.
