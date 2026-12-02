// github.js — minimal GitHub REST API v3 client for the extension.
// All methods throw Error with a helpful message on failure.

const API = "https://api.github.com";

function headers(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export async function getUser(token) {
  const res = await fetch(`${API}/user`, { headers: headers(token) });
  if (res.status === 401) throw new Error("Invalid or expired GitHub token.");
  if (!res.ok) throw new Error(`GitHub auth failed (${res.status}).`);
  return res.json();
}

export async function listRepos(token, username) {
  const res = await fetch(
    `${API}/users/${username}/repos?per_page=100&sort=updated`,
    { headers: headers(token) }
  );
  if (!res.ok) throw new Error(`Could not list repos (${res.status}).`);
  return res.json();
}

export async function repoExists(token, owner, repo) {
  const res = await fetch(`${API}/repos/${owner}/${repo}`, {
    headers: headers(token),
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Repo check failed (${res.status}).`);
  return true;
}

export async function createRepo(token, name, isPrivate) {
  const res = await fetch(`${API}/user/repos`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({
      name,
      private: isPrivate,
      auto_init: true,
      description: "My LeetCode solutions — synced automatically.",
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Could not create repo (${res.status}).`);
  }
  return res.json();
}

// Get the current SHA of a file so we can update it, or null if it doesn't exist.
async function getFileSha(token, owner, repo, path, branch) {
  const res = await fetch(
    `${API}/repos/${owner}/${repo}/contents/${encodeURIComponent(path)}?ref=${branch}`,
    { headers: headers(token) }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not check file (${res.status}).`);
  const data = await res.json();
  return data.sha || null;
}

// Create or update a single file. Returns the commit HTML url.
export async function upsertFile(token, owner, repo, path, content, branch, message) {
  const sha = await getFileSha(token, owner, repo, path, branch);
  const body = {
    message,
    content: btoa(unescape(encodeURIComponent(content))),
    branch,
  };
  if (sha) body.sha = sha;
  const res = await fetch(
    `${API}/repos/${owner}/${repo}/contents/${encodeURIComponent(path)}`,
    {
      method: "PUT",
      headers: headers(token),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Upload failed (${res.status}).`);
  }
  const data = await res.json();
  return data.commit?.html_url || "";
}

// Make sure the default branch has the root README; create it if the repo is empty.
export async function ensureReadme(token, owner, repo, branch) {
  const sha = await getFileSha(token, owner, repo, "README.md", branch);
  if (sha) return;
  const readme = [
    "# LeetCode Solutions",
    "",
    "My LeetCode solutions, synced automatically with the **LeetCode GitHub Sync** browser extension.",
    "",
    "Each problem lives in its own folder under `problems/` and contains:",
    "",
    "- `solution.<ext>` — my accepted solution",
    "- `README.md` — the problem statement, examples, constraints and tags",
    "",
    `Total problems synced: check the commit history.`,
    "",
    "## Progress",
    "",
    "| # | Problem | Difficulty | Lang |",
    "|---|---------|-----------|------|",
    "| — | _updating…_ | — | — |",
    "",
  ].join("\n");
  await upsertFile(token, owner, repo, "README.md", readme, branch, "chore: initialize readme");
}
