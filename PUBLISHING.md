# Chrome Web Store publishing checklist

This project is prepared as an unpacked extension. Complete these external steps before submission.

## Required account and listing work

1. Host `privacy.html` at a public HTTPS URL.
2. Replace the placeholder contact text in the hosted privacy policy.
3. Create a Chrome Web Store developer account and enable two step verification.
4. Prepare a support email or public support page.
5. Add screenshots showing Settings, the LeetCode sync status, and the import flow.
6. Use this single purpose description: “Sync accepted LeetCode solutions and selected problem details to a GitHub repository chosen by the user.”
7. Add the hosted privacy policy URL in the Developer Dashboard.
8. Declare that the extension handles LeetCode submission data, solution code, authentication cookies used for LeetCode requests, GitHub token data, and local sync history.
9. Justify permissions narrowly:
   * `storage`: local settings, history, logs, and sync state.
   * `notifications`: sync success and failure notifications.
   * `cookies`: read LeetCode session and CSRF cookies for authenticated requests.
   * LeetCode host access: read LeetCode problem and submission data.
   * GitHub API host access: validate the token and write the selected repository.

## Local release checks

Run:

```bash
npm run validate
npm test
npm run package
```

Upload the generated `release/leetcode-github-sync-v<version>.zip` file. Do not include source control folders, test files, or personal tokens.

## Manual checks before upload

1. Install the zip in a clean Chrome profile.
2. Confirm the privacy checkbox is required before syncing.
3. Confirm scan works while signed in to LeetCode.
4. Import one accepted solution and inspect both GitHub files.
5. Test wrong answers, disabled auto push, retry, filters, and stop behavior.
6. Confirm the GitHub token is never shown in debug logs or error messages.
