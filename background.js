// background.js — MV3 service worker.
// Receives enriched submissions from the content script and pushes them to GitHub.

import { getSettings, addHistory, incrementSynced, setSyncState, markSlugSynced } from "./lib/storage.js";
import { log } from "./lib/debug.js";
import * as github from "./lib/github.js";

// ---- Folder + path helpers ---------------------------------------------

function pad(n, len = 4) {
  return String(n).padStart(len, "0");
}

function safeName(s) {
  return (s || "untitled")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function buildFolderName(q, structure) {
  const slug = safeName(q.slug);
  switch (structure) {
    case "flat":
      return slug;
    case "difficulty":
      return `${(q.difficulty || "unknown").toLowerCase()}/${pad(q.questionId || 0)}-${slug}`;
    case "numbered":
    default:
      return `${pad(q.questionId || 0)}-${slug}`;
  }
}

function solutionPath(q, folder, ext) {
  return `problems/${folder}/solution.${ext}`;
}

function readmePath(q, folder) {
  return `problems/${folder}/README.md`;
}

// ---- File content builders ---------------------------------------------

function buildSolutionFile(q) {
  const header = [
    `Problem: ${q.title} (#${q.questionId})`,
    `Difficulty: ${q.difficulty}`,
    `URL: ${q.url}`,
    `Language: ${q.lang}`,
    `Runtime: ${q.result.runtime || "n/a"}${q.result.runtimePercentile ? ` (beats ${Math.round(q.result.runtimePercentile)}%)` : ""}`,
    `Memory: ${q.result.memory || "n/a"}${q.result.memoryPercentile ? ` (beats ${Math.round(q.result.memoryPercentile)}%)` : ""}`,
    `Synced: ${new Date(q.submittedAt).toISOString()}`,
  ];
  const commentPrefix =
    q.ext === "py" || q.ext === "rb" || q.ext === "sh" || q.ext === "rkt"
      ? "#"
      : q.ext === "sql" || q.ext === "hs"
      ? "--"
      : "//";

  const banner = header.map((l) => `${commentPrefix} ${l}`).join("\n");
  return `${banner}\n\n${q.code.trim()}\n`;
}

function buildReadme(q, includeExamples, includeTags) {
  const lines = [];
  lines.push(`# ${q.questionId ? pad(q.questionId) + ". " : ""}${q.title}`);
  lines.push("");
  lines.push(
    `![Difficulty](https://img.shields.io/badge/Difficulty-${encodeURIComponent(
      q.difficulty
    )}-${q.difficultyColor?.replace("#", "") || "888"})` +
      ` ![Language](https://img.shields.io/badge/Language-${encodeURIComponent(q.lang)}-blue)`
  );
  lines.push("");
  lines.push(`> Problem link: [LeetCode](${q.url})`);
  lines.push("");

  if (q.result.accepted) {
    lines.push("**Status:** Accepted ✅");
    if (q.result.runtime) lines.push(`- **Runtime:** ${q.result.runtime}${q.result.runtimePercentile ? ` — beats ${Math.round(q.result.runtimePercentile)}%` : ""}`);
    if (q.result.memory) lines.push(`- **Memory:** ${q.result.memory}${q.result.memoryPercentile ? ` — beats ${Math.round(q.result.memoryPercentile)}%` : ""}`);
    if (q.result.totalTestcases) lines.push(`- **Test cases passed:** ${q.result.totalCorrect || 0} / ${q.result.totalTestcases}`);
    lines.push("");
  } else {
    lines.push(`**Status:** ${q.result.statusMsg || "Unknown"}`);
    lines.push("");
  }

  if (q.descriptionMd) {
    lines.push("## Problem Statement");
    lines.push("");
    lines.push(q.descriptionMd);
    lines.push("");
  }

  if (includeExamples && q.examples && q.examples.length) {
    lines.push("## Examples");
    lines.push("");
    q.examples.forEach((ex) => {
      lines.push(`### ${ex.label}`);
      lines.push("");
      lines.push("```");
      lines.push(ex.body);
      lines.push("```");
      lines.push("");
    });
  }

  if (includeTags && q.tags && q.tags.length) {
    lines.push("## Topics");
    lines.push("");
    lines.push(q.tags.map((t) => `\`${t}\``).join(" "));
    lines.push("");
  }

  lines.push("## Solution");
  lines.push("");
  lines.push(`Solution file: [\`solution.${q.ext}\`](./solution.${q.ext})`);
  lines.push("");
  lines.push("```" + q.ext);
  lines.push(q.code.trim());
  lines.push("```");
  lines.push("");
  lines.push("---");
  lines.push(`_Auto-synced by the LeetCode GitHub Sync extension on ${new Date(q.submittedAt).toLocaleString()}._`);
  lines.push("");

  return lines.join("\n");
}

function buildCommitMessage(q) {
  const status = q.result.accepted ? "accepted" : q.result.statusMsg || "submitted";
  return `${q.questionId ? `solve(#${q.questionId}) ` : ""}${q.title} [${status}]`;
}

// ---- Notification helper ------------------------------------------------

async function notify(title, message, isError = false) {
  try {
    await chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title,
      message,
      priority: isError ? 2 : 1,
    });
  } catch (e) {}
}

async function setBadge(text, color = "#16a34a") {
  try {
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color });
  } catch (e) {}
}

// ---- Main message handler ----------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "CONTENT_ALIVE") {
    setBadge("ON", "#16a34a").catch(() => {});
    sendResponse({ ok: true });
    return true;
  }

  // Manual connection test from the popup.
  if (msg.type === "TEST_CONNECTION") {
    testConnection()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type !== "SUBMISSION_READY") return;

  const senderUrl = sender?.url || "";
  const fromLeetCode = senderUrl.startsWith("https://leetcode.com/");
  const fromExtension = senderUrl.startsWith(chrome.runtime.getURL(""));
  if (!fromLeetCode && !fromExtension) {
    sendResponse({ ok: false, error: "Untrusted message source." });
    return true;
  }

  handleSubmission(msg.data, msg.manual || false)
    .then((res) => sendResponse(res))
    .catch(async (err) => {
      await log("push FAILED", { error: err.message, stack: err.stack });
      // Record failure in sync state so the UI can show it.
      const sid = msg.data?.result?.submissionId;
      if (sid) {
        await setSyncState(sid, { synced: false, syncing: false, error: err.message });
      }
      await setBadge("!", "#f85149");
      await notify("LeetCode GitHub Sync — error", err.message, true);
      sendResponse({ ok: false, error: err.message });
    });
  return true; // keep channel open for async
});

// ---- Test connection ---------------------------------------------------

async function testConnection() {
  const s = await getSettings();
  if (!s.privacyAccepted) {
    return { ok: false, error: "Review and accept the privacy disclosure in Settings first." };
  }
  if (!s.githubToken) return { ok: false, error: "No GitHub token set." };

  await log("TEST_CONNECTION: getting user");
  const user = await github.getUser(s.githubToken);
  await log("TEST_CONNECTION: user ok", { login: user.login });

  const owner = s.repoOwner || user.login;
  const exists = await github.repoExists(s.githubToken, owner, s.repoName);
  await log("TEST_CONNECTION: repo check", { owner, repo: s.repoName, exists });

  return {
    ok: true,
    username: user.login,
    owner,
    repo: s.repoName,
    repoExists: exists,
    createRepoIfMissing: s.createRepoIfMissing,
    branch: s.branch,
  };
}

// ---- Main submission handler -------------------------------------------

async function handleSubmission(q, manual = false) {
  await log("handleSubmission START", {
    title: q.title,
    slug: q.slug,
    accepted: q.result.accepted,
    statusCode: q.result.statusCode,
    manual,
  });

  const settings = await getSettings();

  if (!settings.privacyAccepted) {
    await log("privacy consent missing — skipping");
    return { ok: false, error: "Review and accept the privacy disclosure in Settings before syncing." };
  }

  if (!settings.githubToken) {
    await log("no GitHub token — aborting");
    await setBadge("!", "#f59e0b");
    await notify("LeetCode GitHub Sync", "No GitHub token set. Open Settings to connect.", true);
    return { ok: false, error: "no-token" };
  }

  // Manual sync bypasses autoPush and pushOnlyAccepted checks.
  if (!manual) {
    if (!settings.autoPush) {
      await log("autoPush is OFF — skipping");
      return { ok: false, error: "auto-push disabled" };
    }
    if (settings.pushOnlyAccepted && !q.result.accepted) {
      await log("not accepted — skipping", { statusCode: q.result.statusCode, statusMsg: q.result.statusMsg });
      return { ok: false, error: "not accepted (skipped)" };
    }
  }

  // Record that we're syncing this submission (UI shows "Syncing…").
  const sid = q.result?.submissionId;
  if (sid) {
    await setSyncState(sid, { synced: false, syncing: true, title: q.title, slug: q.slug });
  }

  await setBadge("•", "#f59e0b");

  const { githubToken, repoOwner, repoName, branch, folderStructure, includeExamples, includeTags } = settings;
  const owner = repoOwner || settings.githubUsername;
  if (!owner) {
    await log("owner unknown — aborting");
    throw new Error("GitHub owner unknown. Reconnect in options.");
  }

  // Make sure the repo exists.
  let exists = false;
  try {
    exists = await github.repoExists(githubToken, owner, repoName);
    await log("repoExists check", { owner, repoName, exists });
  } catch (e) {
    await log("repoExists check failed (non-fatal)", { error: e.message });
  }
  if (!exists) {
    if (settings.createRepoIfMissing) {
      await log("creating repo", { owner, repoName, private: settings.repoPrivate });
      try {
        const created = await github.createRepo(githubToken, repoName, settings.repoPrivate);
        await log("repo created", { fullName: created.full_name });
        await new Promise((r) => setTimeout(r, 1500));
      } catch (e) {
        const msg = e.message || "";
        // Token is missing repository creation permission — give a targeted hint.
        if (msg.includes("Resource not accessible") || msg.includes("not accessible by personal access token")) {
          const hint = `Could not auto-create repo "${repoName}". Your token needs Administration: Read and write (or Repository creation) with All repositories access. The easiest fix is to create the repo manually at github.com/new, or use a classic token with the "repo" scope.`;
          await log("createRepo blocked by token permissions", { error: msg });
          throw new Error(hint);
        }
        if (msg.includes("name already exists") || msg.includes("already exists")) {
          await log("repo actually exists now (race) — continuing");
        } else {
          throw e;
        }
      }
    } else {
      throw new Error(`Repo "${repoName}" not found. Create it at github.com/new, or enable auto-create in Settings.`);
    }
  }

  // Determine the actual branch to use.
  let useBranch = branch;
  try {
    await github.ensureReadme(githubToken, owner, repoName, branch);
  } catch (e) {
    await log("ensureReadme on branch failed — trying default", { branch, error: e.message });
    const def = await getDefaultBranch(githubToken, owner, repoName);
    if (def && def !== branch) {
      useBranch = def;
      await log("switching to default branch", { useBranch });
    }
  }

  const folder = buildFolderName(q, folderStructure);
  const solPath = solutionPath(q, folder, q.ext);
  const rdPath = readmePath(q, folder);

  const solutionContent = buildSolutionFile(q);
  const readmeContent = buildReadme(q, includeExamples, includeTags);
  const commitMsg = buildCommitMessage(q);

  await log("pushing files", { folder, solPath, rdPath, useBranch, commitMsg });

  let solutionUrl = "";
  let readmeUrl = "";

  try {
    solutionUrl = await github.upsertFile(githubToken, owner, repoName, solPath, solutionContent, useBranch, commitMsg);
    await log("solution pushed", { solutionUrl });
  } catch (e) {
    await log("solution push failed on branch, trying default", { error: e.message });
    const def = await getDefaultBranch(githubToken, owner, repoName);
    if (def) {
      useBranch = def;
      solutionUrl = await github.upsertFile(githubToken, owner, repoName, solPath, solutionContent, def, commitMsg);
      await log("solution pushed on default branch", { useBranch: def, solutionUrl });
    } else {
      throw e;
    }
  }

  try {
    readmeUrl = await github.upsertFile(githubToken, owner, repoName, rdPath, readmeContent, useBranch, commitMsg);
    await log("readme pushed", { readmeUrl });
  } catch (e) {
    const msg = `Solution uploaded, but README upload failed: ${e.message}`;
    await log("readme push failed", { error: e.message, solutionUrl });
    if (sid) {
      await setSyncState(sid, {
        synced: false,
        syncing: false,
        partial: true,
        error: msg,
        url: solutionUrl,
        repoUrl: `https://github.com/${owner}/${repoName}`,
        title: q.title,
        slug: q.slug,
        folder,
      });
    }
    await setBadge("!", "#f59e0b");
    await notify("LeetCode GitHub Sync — partial", msg, true);
    return { ok: false, partial: true, error: msg, solutionUrl, folder };
  }

  await incrementSynced();
  await addHistory({
    title: q.title,
    questionId: q.questionId,
    slug: q.slug,
    difficulty: q.difficulty,
    lang: q.lang,
    accepted: q.result.accepted,
    runtime: q.result.runtime,
    memory: q.result.memory,
    url: solutionUrl || q.url,
    repoUrl: `https://github.com/${owner}/${repoName}`,
    at: Date.now(),
  });

  await setBadge("✓", "#16a34a");
  await notify(
    q.result.accepted ? `Synced: ${q.title}` : `Pushed: ${q.title}`,
    `Solution pushed to ${owner}/${repoName} → problems/${folder}/`
  );

  // Record successful sync so the on-page UI can show "Synced ✓".
  if (sid) {
    await setSyncState(sid, {
      synced: true,
      syncing: false,
      url: solutionUrl,
      repoUrl: `https://github.com/${owner}/${repoName}`,
      title: q.title,
      slug: q.slug,
      folder,
    });
  }
  // Also mark the slug as synced (for bulk import skip feature).
  await markSlugSynced(q.slug);

  await log("handleSubmission COMPLETE", { solutionUrl, readmeUrl, folder });

  setTimeout(() => setBadge("ON", "#16a34a").catch(() => {}), 4000);

  return { ok: true, solutionUrl, readmeUrl, folder };
}

async function getDefaultBranch(token, owner, repo) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.default_branch || null;
  } catch {
    return null;
  }
}

// Badge on install.
chrome.runtime.onInstalled.addListener(async () => {
  const s = await getSettings();
  await setBadge(s.githubToken ? "ON" : "!", s.githubToken ? "#16a34a" : "#f59e0b");
  await log("extension installed / updated", { hasToken: !!s.githubToken });
});
