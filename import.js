import { getSettings, getSyncedSlugs, markSlugSynced } from "./lib/storage.js";
import {
  fetchQuestion,
  fetchSolvedProblems,
  fetchLatestAcceptedSubmission,
  fetchSubmissionDetail,
  langInfo,
  languageSlug,
  submissionTimestamp,
  getDifficultyColor,
} from "./lib/leetcode.js";
import { htmlToMarkdown, extractExamples } from "./lib/markdown.js";
import { selectProblems } from "./lib/import-utils.js";

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

let allProblems = [];
let syncedSlugs = [];
let currentFilter = "all";
let stopRequested = false;
const MAX_IMPORT = 50;

function setStep(step) {
  document.querySelectorAll(".stepper .step").forEach((el) => {
    const n = Number(el.dataset.step);
    el.classList.toggle("active", n === step);
    el.classList.toggle("done", n < step);
  });
}

function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + kind;
  setTimeout(() => (t.className = "toast " + kind), 2600);
}

function diffClass(d) {
  return (d || "").toLowerCase();
}

// ---- Step 1: Scan ----

$("scanBtn").addEventListener("click", async () => {
  const settings = await getSettings();
  if (!settings.privacyAccepted) {
    toast("Accept the privacy disclosure in Settings before scanning.", "err");
    return;
  }
  const btn = $("scanBtn");
  const status = $("scanStatus");
  const errBox = $("scanError");
  errBox.classList.remove("show");
  btn.disabled = true;
  status.textContent = "Scanning…";

  try {
    const result = await fetchSolvedProblems((loaded, total) => {
      status.textContent = `Scanning… ${loaded} / ${total}`;
    });
    allProblems = result.questions;
    syncedSlugs = await getSyncedSlugs();

    status.textContent = `Found ${allProblems.length} solved problems. ${syncedSlugs.length} already synced.`;
    $("scanCard").style.display = "none";
    $("selectCard").style.display = "block";
    setStep(2);
    renderProblemList();
    toast(`Found ${allProblems.length} solved problems`, "ok");
  } catch (e) {
    errBox.innerHTML = `<b>Scan failed:</b> ${escapeHtml(e.message)}<br/><br/>Make sure you are logged in to <a href="https://leetcode.com" target="_blank" rel="noopener">leetcode.com</a> in this browser, then try again.`;
    errBox.classList.add("show");
    status.textContent = "Scan failed.";
  } finally {
    btn.disabled = false;
  }
});

// ---- Step 2: Select & Filter ----

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.diff;
    renderProblemList();
  });
});

$("skipSynced").addEventListener("change", renderProblemList);

$("selectAllBtn").addEventListener("click", () => {
  const boxes = Array.from(document.querySelectorAll(".problem-item input[type=checkbox]"));
  boxes.forEach((cb, index) => {
    cb.checked = index < MAX_IMPORT;
  });
  updateSummary();
  if (boxes.length > MAX_IMPORT) {
    toast(`Selected the first ${MAX_IMPORT}. Run again for more.`, "warn");
  }
});

$("selectNoneBtn").addEventListener("click", () => {
  document.querySelectorAll(".problem-item input[type=checkbox]").forEach((cb) => {
    cb.checked = false;
  });
  updateSummary();
});

function getVisibleProblems() {
  const skipSynced = $("skipSynced").checked;
  return allProblems.filter((p) => {
    if (currentFilter !== "all" && p.difficulty !== currentFilter) return false;
    if (skipSynced && syncedSlugs.includes(p.titleSlug)) return false;
    return true;
  });
}

function renderProblemList() {
  const list = $("problemList");
  const visible = getVisibleProblems();
  const skipSynced = $("skipSynced").checked;
  const totalShown = visible.length;
  const totalSynced = allProblems.filter((p) => syncedSlugs.includes(p.titleSlug)).length;

  $("selectDesc").textContent = `Found ${allProblems.length} solved problems. ${totalSynced} already synced. ${totalShown} available to import.`;

  if (!totalShown) {
    list.innerHTML = `<div class="empty" style="padding:24px; text-align:center; color:var(--text-muted); font-size:13px;">${
      skipSynced && allProblems.length > 0
        ? "All your solved problems are already synced! Uncheck \"Skip already synced\" to re-import."
        : "No problems match this filter."
    }</div>`;
    $("importBtn").disabled = true;
    $("importSummary").textContent = "";
    return;
  }

  list.innerHTML = visible
    .map((p) => {
      const isSynced = syncedSlugs.includes(p.titleSlug);
      return `
        <label class="problem-item">
          <input type="checkbox" data-slug="${escapeHtml(p.titleSlug)}" />
          <span class="badge-pill ${escapeHtml(diffClass(p.difficulty))}">${escapeHtml(p.difficulty)}</span>
          <span class="problem-number">#${escapeHtml(p.frontendId)}</span>
          <span class="problem-title">${escapeHtml(p.title)}</span>
          ${isSynced ? '<span class="problem-synced">✓ synced</span>' : ""}
        </label>
      `;
    })
    .join("");

  list.querySelectorAll(".problem-item input[type=checkbox]").forEach((cb) => {
    cb.addEventListener("change", updateSummary);
  });

  updateSummary();
}

function updateSummary() {
  const checked = document.querySelectorAll(".problem-item input[type=checkbox]:checked");
  const count = checked.length;
  $("importSummary").textContent = count
    ? `${count} selected · ${MAX_IMPORT} max per run`
    : `Select up to ${MAX_IMPORT} problems`;
  $("importBtn").disabled = count === 0 || count > MAX_IMPORT;
}

// ---- Step 3: Import ----

$("importBtn").addEventListener("click", async () => {
  const selected = Array.from(document.querySelectorAll(".problem-item input[type=checkbox]:checked"))
    .map((cb) => cb.dataset.slug);
  const selectedProblems = selectProblems(allProblems, selected);

  if (!selectedProblems.length) {
    toast("Select at least one problem to import.", "err");
    return;
  }
  if (selectedProblems.length > MAX_IMPORT) {
    toast(`Select ${MAX_IMPORT} or fewer per run.`, "err");
    return;
  }

  stopRequested = false;
  $("selectCard").style.display = "none";
  $("progressCard").style.display = "block";
  $("importLog").innerHTML = "";
  setStep(3);

  const total = selectedProblems.length;
  let success = 0;
  let failed = 0;

  $("progressDesc").textContent = `Importing ${total} solution${total === 1 ? "" : "s"}…`;

  for (let i = 0; i < total; i++) {
    if (stopRequested) {
      logLine("⏹ Import stopped by user.", "warn");
      break;
    }

    const p = selectedProblems[i];
    const progress = `${i + 1} / ${total}`;
    $("progressCount").textContent = progress;
    $("progressBar").style.width = `${((i) / total) * 100}%`;

    try {
      logLine(`⟳ #${p.frontendId} ${p.title} — fetching submission…`);

      // 1. Get latest accepted submission ID
      const sub = await fetchLatestAcceptedSubmission(p.titleSlug);
      if (!sub) {
        throw new Error("No accepted submission found.");
      }

      // 2. Fetch the full code
      const detail = await fetchSubmissionDetail(sub.id);
      if (!detail || !detail.code) {
        throw new Error("Could not fetch submission code.");
      }

      // 3. Fetch the question data (description, examples, tags)
      const question = await fetchQuestion(p.titleSlug);
      const langSlug = languageSlug(detail.lang);
      const li = langInfo(langSlug);
      const accepted = Number(detail.statusCode) === 10;

      // 4. Build the enriched payload (same shape as auto-sync)
      const enriched = {
        slug: p.titleSlug,
        title: question?.title || p.title,
        questionId: question?.questionFrontendId || question?.questionId || p.frontendId,
        difficulty: question?.difficulty || p.difficulty || "Unknown",
        tags: (question?.topicTags || []).map((t) => t.name),
        lang: detail.lang?.verboseName || li.name,
        ext: li.ext,
        code: detail.code,
        descriptionMd: question?.content ? htmlToMarkdown(question.content) : "",
        examples: question?.content ? extractExamples(question.content) : [],
        result: {
          accepted,
          statusCode: Number(detail.statusCode),
          statusMsg: accepted ? "Accepted" : `Status ${detail.statusCode}`,
          runtime: detail.runtimeDisplay,
          memory: detail.memoryDisplay,
          runtimePercentile: null,
          memoryPercentile: null,
          submissionId: parseInt(sub.id, 10),
        },
        url: `https://leetcode.com/problems/${p.titleSlug}/`,
        submittedAt: submissionTimestamp(detail.timestamp),
        difficultyColor: getDifficultyColor(question?.difficulty),
      };

      // 5. Send to background for GitHub push (manual=true bypasses settings)
      const resp = await chrome.runtime.sendMessage({
        type: "SUBMISSION_READY",
        data: enriched,
        manual: true,
      });

      if (resp && resp.ok) {
        success++;
        $("successCount").textContent = success;
        logLine(`✓ #${p.frontendId} ${p.title} → ${resp.folder}`, "ok");
        // Mark slug as synced (background also does this, but do it here too
        // in case the background's markSlugSynced races).
        await markSlugSynced(p.titleSlug);
      } else {
        failed++;
        $("failCount").textContent = failed;
        const err = resp?.error || "Unknown error";
        logLine(`✗ #${p.frontendId} ${p.title} — ${err}`, "err");
      }
    } catch (e) {
      if (e.code === "LEETCODE_STOP") {
        logLine(`⏸ ${e.message}`, "warn");
        stopRequested = true;
        $("stopBtn").disabled = true;
        $("stopBtn").textContent = "Stopped";
      } else {
        failed++;
        $("failCount").textContent = failed;
        logLine(`✗ #${p.frontendId} ${p.title} — ${e.message}`, "err");
      }
    }

    // Small delay between problems to be gentle on LeetCode + GitHub APIs
    if (i < total - 1 && !stopRequested) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  $("progressBar").style.width = "100%";
  $("progressCount").textContent = `${success + failed} / ${total}`;

  // Show done card
  $("progressCard").style.display = "none";
  $("doneCard").style.display = "block";
  setStep(4);

  const settings = await getSettings();
  const owner = settings.repoOwner || settings.githubUsername;
  $("viewRepoBtn").href = `https://github.com/${owner}/${settings.repoName}`;

  if (stopRequested) {
    $("doneDesc").textContent = `Import stopped. ${success} synced, ${failed} failed, ${total - success - failed} remaining.`;
  } else {
    $("doneDesc").textContent = `Successfully synced ${success} of ${total} solution${total === 1 ? "" : "s"} to GitHub.${failed > 0 ? ` ${failed} failed — check the log above.` : ""}`;
  }
});

$("stopBtn").addEventListener("click", () => {
  stopRequested = true;
  $("stopBtn").disabled = true;
  $("stopBtn").textContent = "Stopping…";
});

$("doneCloseBtn").addEventListener("click", (e) => {
  e.preventDefault();
  window.close();
});

// ---- Log helper ----

function logLine(text, kind = "") {
  const log = $("importLog");
  const line = document.createElement("div");
  line.className = "log-line";
  const time = new Date().toLocaleTimeString([], { hour12: false });
  const timeNode = document.createElement("span");
  timeNode.className = "log-time";
  timeNode.textContent = time;
  const textNode = document.createElement("span");
  textNode.className = `log-text${kind ? ` ${kind}` : ""}`;
  textNode.textContent = text;
  line.append(timeNode, document.createTextNode(" "), textNode);
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}

document.querySelectorAll("[data-version]").forEach((el) => {
  el.textContent = `v${chrome.runtime.getManifest().version}`;
});
setStep(1);
