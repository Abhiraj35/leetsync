// content.js — runs in the isolated world on leetcode.com/problems/*.
// SELF-CONTAINED: no dynamic imports (MV3 content scripts can't reliably
// import extension modules). All helpers are inlined below.
//
// Responsibilities:
//   1. Inject the page-context hook (inject.js) that captures submissions.
//   2. Listen for SUBMISSION_RESULT from the hook, enrich with question data,
//      and forward to the background for GitHub push.
//   3. Inject a sync-status UI next to LeetCode's "Analysis" button:
//        - "Synced ✓" (green, clickable → GitHub commit) when auto-sync succeeded
//        - "Syncing…" (yellow) while the background is pushing
//        - "Sync to GitHub" button for manual sync / retry on failure
//   4. Support manual sync: fetch the submission's code via LeetCode GraphQL
//      and send it to the background (bypasses autoPush / pushOnlyAccepted).

(function () {
  // ============ inlined debug.js ============
  const LOG_KEY = "debugLog";
  const LOG_MAX = 80;

  async function log(message, data) {
    const entry = { t: Date.now(), msg: message, data: data === undefined ? undefined : safe(data) };
    try {
      const { [LOG_KEY]: existing = [] } = await chrome.storage.local.get(LOG_KEY);
      const next = [entry, ...existing].slice(0, LOG_MAX);
      await chrome.storage.local.set({ [LOG_KEY]: next });
    } catch (e) {}
    try { console.log("[LC-Sync]", message, data === undefined ? "" : data); } catch (e) {}
  }
  function safe(v) { try { JSON.stringify(v); return v; } catch { return String(v); } }

  // ============ inlined leetcode.js ============
  const GRAPHQL = "https://leetcode.com/graphql/";

  function getCookie(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }

  const QUESTION_QUERY = `
    query questionData($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionId
        questionFrontendId
        title
        titleSlug
        content
        difficulty
        topicTags { name }
        codeSnippets { lang langSlug code }
        exampleTestcases
        sampleTestCase
        hints
        stats
      }
    }`;

  async function fetchQuestion(titleSlug) {
    const res = await fetch(GRAPHQL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrftoken": getCookie("csrftoken") },
      credentials: "include",
      body: JSON.stringify({ query: QUESTION_QUERY, variables: { titleSlug }, operationName: "questionData" }),
    });
    if (!res.ok) throw new Error(`LeetCode GraphQL failed (${res.status}).`);
    const json = await res.json();
    if (json.errors && json.errors.length) throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
    return json.data.question;
  }

  // Fetch full submission details (code, lang, runtime, memory, status) by submission ID.
  const SUBMISSION_DETAIL_QUERY = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        code
        timestamp
        statusCode
        runtimeDisplay
        memoryDisplay
        lang { name verboseName }
        question { questionId titleSlug }
      }
    }`;

  async function fetchSubmissionDetail(submissionId) {
    const res = await fetch(GRAPHQL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrftoken": getCookie("csrftoken") },
      credentials: "include",
      body: JSON.stringify({
        query: SUBMISSION_DETAIL_QUERY,
        variables: { submissionId: parseInt(submissionId, 10) },
        operationName: "submissionDetails",
      }),
    });
    if (!res.ok) throw new Error(`LeetCode submission detail failed (${res.status}).`);
    const json = await res.json();
    if (json.errors && json.errors.length) throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
    return json.data.submissionDetails;
  }

  const LANG_MAP = {
    python3: { ext: "py", name: "Python 3" },
    python: { ext: "py", name: "Python" },
    cpp: { ext: "cpp", name: "C++" },
    c: { ext: "c", name: "C" },
    java: { ext: "java", name: "Java" },
    javascript: { ext: "js", name: "JavaScript" },
    typescript: { ext: "ts", name: "TypeScript" },
    golang: { ext: "go", name: "Go" },
    rust: { ext: "rs", name: "Rust" },
    ruby: { ext: "rb", name: "Ruby" },
    php: { ext: "php", name: "PHP" },
    swift: { ext: "swift", name: "Swift" },
    kotlin: { ext: "kt", name: "Kotlin" },
    scala: { ext: "scala", name: "Scala" },
    dart: { ext: "dart", name: "Dart" },
    mysql: { ext: "sql", name: "MySQL" },
    mssql: { ext: "sql", name: "MS SQL" },
    oraclesql: { ext: "sql", name: "Oracle" },
    bash: { ext: "sh", name: "Bash" },
    racket: { ext: "rkt", name: "Racket" },
    erlang: { ext: "erl", name: "Erlang" },
    elixir: { ext: "ex", name: "Elixir" },
    haskell: { ext: "hs", name: "Haskell" },
    lua: { ext: "lua", name: "Lua" },
  };

  function langInfo(langSlug) {
    return LANG_MAP[langSlug] || { ext: "txt", name: langSlug || "Unknown" };
  }

  function languageSlug(lang) {
    const raw = typeof lang === "object" ? lang?.name : lang;
    return String(raw || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function submissionTimestamp(timestamp) {
    const numeric = Number(timestamp);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1000000000000 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(timestamp || "");
    return Number.isFinite(parsed) ? parsed : Date.now();
  }

  function getDifficultyColor(d) {
    switch ((d || "").toLowerCase()) {
      case "easy": return "#00b8a3";
      case "medium": return "#ffc01e";
      case "hard": return "#ff375f";
      default: return "#888";
    }
  }

  // ============ inlined markdown.js ============
  function decodeEntities(s) {
    return s
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'").replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");
  }
  function escapeMd(s) { return s.replace(/\|/g, "\\|").replace(/\n{3,}/g, "\n\n"); }

  function walk(node) {
    if (node.nodeType === 3) return decodeEntities(node.textContent);
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    const kids = () => Array.from(node.childNodes).map(walk).join("");
    switch (tag) {
      case "br": return "\n";
      case "hr": return "\n---\n";
      case "p": case "div": return `\n\n${kids()}\n\n`;
      case "strong": case "b": return `**${kids()}**`;
      case "em": case "i": return `*${kids()}*`;
      case "code": { const t = decodeEntities(node.textContent); return t.includes("\n") ? `\n\`\`\`\n${t}\n\`\`\`\n` : `\`${t}\``; }
      case "pre": { const i = decodeEntities(node.textContent).replace(/^\n+|\n+$/g, ""); return `\n\`\`\`\n${i}\n\`\`\`\n`; }
      case "sup": return `^${kids()}^`;
      case "sub": return `~${kids()}~`;
      case "a": { const h = node.getAttribute("href") || ""; const t = kids(); return h ? `[${t}](${h})` : t; }
      case "ul": return `\n${Array.from(node.children).map((li) => `- ${walk(li).trim()}`).join("\n")}\n`;
      case "ol": return `\n${Array.from(node.children).map((li, i) => `${i + 1}. ${walk(li).trim()}`).join("\n")}\n`;
      case "li": return kids();
      case "h1": return `\n# ${kids()}\n`;
      case "h2": return `\n## ${kids()}\n`;
      case "h3": return `\n### ${kids()}\n`;
      case "h4": return `\n#### ${kids()}\n`;
      case "blockquote": return `\n> ${kids().trim().replace(/\n/g, "\n> ")}\n`;
      case "img": { const a = node.getAttribute("alt") || ""; const s = node.getAttribute("src") || ""; return `![${a}](${s})`; }
      case "table": {
        const rows = Array.from(node.querySelectorAll("tr"));
        if (!rows.length) return kids();
        const out = rows.map((tr, i) => {
          const cells = Array.from(tr.querySelectorAll("th,td")).map((c) => walk(c).trim());
          const line = `| ${cells.join(" | ")} |`;
          if (i === 0) return `${line}\n| ${cells.map(() => "---").join(" | ")} |`;
          return line;
        });
        return `\n${out.join("\n")}\n`;
      }
      default: return kids();
    }
  }

  function htmlToMarkdown(html) {
    if (!html) return "";
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    let md = walk(doc.body.firstChild);
    md = escapeMd(md).replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").trim();
    return md;
  }

  function extractExamples(html) {
    if (!html) return [];
    const doc = new DOMParser().parseFromString(html, "text/html");
    const pres = Array.from(doc.querySelectorAll("pre"));
    return pres.map((pre, i) => ({ label: `Example ${i + 1}`, body: decodeEntities(pre.textContent).trim() }));
  }

  // ============ sync state helpers (chrome.storage directly) ============
  async function getSyncState(submissionId) {
    const { syncState = {} } = await chrome.storage.local.get("syncState");
    return syncState[String(submissionId)] || null;
  }

  async function hasPrivacyConsent() {
    const settings = await chrome.storage.local.get("privacyAccepted");
    return settings.privacyAccepted === true;
  }

  // ============ URL helpers ============
  function extractSlugFromUrl() {
    const m = location.pathname.match(/\/problems\/([^/]+)/);
    return m ? m[1] : null;
  }

  function extractSubmissionIdFromUrl() {
    const m = location.pathname.match(/\/submissions\/(\d+)/);
    return m ? m[1] : null;
  }

  // ============ on-page UI injection ============
  // Tracks the last submission captured by the inject script (for inline
  // result panels that don't have a submission ID in the URL).
  let lastCapturedSubmissionId = null;
  let lastCapturedSlug = null;

  const UI_MARKER = "lc-github-sync-ui";
  let styleInjected = false;

  function injectStyles() {
    if (styleInjected) return;
    styleInjected = true;
    const style = document.createElement("style");
    style.setAttribute("lc-sync-styles", "true");
    style.textContent = `
      .lc-sync-wrap { display: inline-flex; align-items: center; gap: 6px; margin-right: 6px; vertical-align: middle; }
      .lc-sync-pill {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 4px 10px; border-radius: 8px;
        font-size: 12px; font-weight: 600; line-height: 1;
        cursor: default; transition: background 0.2s, border-color 0.2s;
        border: 1px solid transparent; white-space: nowrap;
      }
      .lc-sync-pill.synced {
        background: rgba(46,160,67,0.15); color: #2ea043;
        border-color: rgba(46,160,67,0.35); cursor: pointer;
      }
      .lc-sync-pill.synced:hover { background: rgba(46,160,67,0.25); }
      .lc-sync-pill.syncing {
        background: rgba(255,161,22,0.15); color: #ffa116;
        border-color: rgba(255,161,22,0.35);
      }
      .lc-sync-pill.failed {
        background: rgba(248,81,73,0.12); color: #f85149;
        border-color: rgba(248,81,73,0.3);
      }
      .lc-sync-btn {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 4px 12px; border-radius: 8px;
        font-size: 12px; font-weight: 600; line-height: 1;
        background: rgba(255,161,22,0.12); color: #ffa116;
        border: 1px solid rgba(255,161,22,0.35);
        cursor: pointer; transition: background 0.2s, border-color 0.2s;
        white-space: nowrap;
      }
      .lc-sync-btn:hover { background: rgba(255,161,22,0.22); border-color: rgba(255,161,22,0.55); }
      .lc-sync-spinner {
        width: 10px; height: 10px;
        border: 1.5px solid currentColor; border-right-color: transparent;
        border-radius: 50%; display: inline-block;
        animation: lc-spin 0.7s linear infinite;
      }
      @keyframes lc-spin { to { transform: rotate(360deg); } }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Find LeetCode's "Analysis" button in the submission result card.
  function findAnalysisButton() {
    const candidates = document.querySelectorAll("button, a, div[role='button']");
    for (const el of candidates) {
      const text = (el.textContent || "").trim();
      // Match "Analysis" or "Analyze" exactly (not substrings in larger text).
      if ((text === "Analysis" || text === "Analyze") && el.offsetWidth > 0 && el.offsetWidth < 200) {
        return el;
      }
    }
    return null;
  }

  function getCurrentSubmissionId() {
    return extractSubmissionIdFromUrl() || lastCapturedSubmissionId;
  }

  function getCurrentSlug() {
    return extractSlugFromUrl() || lastCapturedSlug;
  }

  // Update an already-injected UI element based on the current sync state.
  async function refreshSyncUI(wrap) {
    const sid = getCurrentSubmissionId();
    if (!sid) return;

    const pill = wrap.querySelector(".lc-sync-pill");
    const btn = wrap.querySelector(".lc-sync-btn");
    if (!pill || !btn) return;

    const state = await getSyncState(sid);

    if (state && state.synced) {
      pill.className = "lc-sync-pill synced";
      pill.innerHTML = "\u2713 Synced";
      pill.title = "Click to view on GitHub";
      pill.onclick = () => window.open(state.url || state.repoUrl, "_blank");
      pill.style.display = "inline-flex";
      btn.style.display = "none";
    } else if (state && state.syncing) {
      pill.className = "lc-sync-pill syncing";
      pill.innerHTML = '<span class="lc-sync-spinner"></span> Syncing\u2026';
      pill.onclick = null;
      pill.style.display = "inline-flex";
      btn.style.display = "none";
    } else if (state && state.error) {
      pill.className = "lc-sync-pill failed";
      const shortErr = state.error.length > 35 ? state.error.slice(0, 35) + "\u2026" : state.error;
      pill.textContent = "\u2717 " + shortErr;
      pill.title = state.error;
      pill.onclick = null;
      pill.style.display = "inline-flex";
      btn.innerHTML = "\u21bb Retry";
      btn.style.display = "inline-flex";
    } else {
      pill.style.display = "none";
      btn.innerHTML = "\u2197 Sync to GitHub";
      btn.style.display = "inline-flex";
    }
  }

  // Inject the sync UI into a button group (next to the Analysis button).
  function injectSyncUI(buttonGroup) {
    if (!buttonGroup || buttonGroup.querySelector(`[${UI_MARKER}]`)) return;

    injectStyles();

    const wrap = document.createElement("div");
    wrap.className = "lc-sync-wrap";
    wrap.setAttribute(UI_MARKER, "true");

    const pill = document.createElement("div");
    pill.className = "lc-sync-pill";
    pill.style.display = "none";

    const btn = document.createElement("button");
    btn.className = "lc-sync-btn";
    btn.innerHTML = "\u2197 Sync to GitHub";

    btn.addEventListener("click", async () => {
      if (!(await hasPrivacyConsent())) {
        pill.className = "lc-sync-pill failed";
        pill.textContent = "! Review privacy in Settings";
        pill.title = "Open extension Settings and accept the privacy disclosure before syncing.";
        pill.style.display = "inline-flex";
        btn.style.display = "none";
        return;
      }
      const sid = getCurrentSubmissionId();
      const slug = getCurrentSlug();
      if (!sid || !slug) {
        log("manual sync: missing submissionId or slug", { sid, slug });
        return;
      }

      // Show syncing state immediately.
      pill.className = "lc-sync-pill syncing";
      pill.innerHTML = '<span class="lc-sync-spinner"></span> Syncing\u2026';
      pill.style.display = "inline-flex";
      btn.style.display = "none";

      try {
        log("manual sync: fetching submission detail", { sid });
        const detail = await fetchSubmissionDetail(sid);
        if (!detail || !detail.code) throw new Error("Could not fetch submission code from LeetCode.");

        log("manual sync: fetching question", { slug });
        const question = await fetchQuestion(slug);
        const langSlug = languageSlug(detail.lang);
        const li = langInfo(langSlug);
        const accepted = Number(detail.statusCode) === 10;

        const enriched = {
          slug,
          title: question?.title || slug,
          questionId: question?.questionFrontendId || question?.questionId || "",
          difficulty: question?.difficulty || "Unknown",
          tags: (question?.topicTags || []).map((t) => t.name),
          lang: detail.lang?.verboseName || li.name,
          langSlug,
          ext: li.ext,
          code: detail.code || "",
          descriptionMd: question?.content ? htmlToMarkdown(question.content) : "",
          examples: question?.content ? extractExamples(question.content) : [],
          hints: question?.hints || [],
          result: {
            accepted,
            statusCode: Number(detail.statusCode),
            statusMsg: accepted ? "Accepted" : `Status ${detail.statusCode}`,
            runtime: detail.runtimeDisplay,
            memory: detail.memoryDisplay,
            runtimePercentile: null,
            memoryPercentile: null,
            submissionId: parseInt(sid, 10),
          },
          url: `https://leetcode.com/problems/${slug}/`,
          submittedAt: submissionTimestamp(detail.timestamp),
          difficultyColor: getDifficultyColor(question?.difficulty),
        };

        log("manual sync: sending to background", { title: enriched.title, ext: enriched.ext });
        const resp = await chrome.runtime.sendMessage({ type: "SUBMISSION_READY", data: enriched, manual: true });

        if (resp && resp.ok) {
          log("manual sync: success", { solutionUrl: resp.solutionUrl });
          pill.className = "lc-sync-pill synced";
          pill.innerHTML = "\u2713 Synced";
          pill.title = "Click to view on GitHub";
          pill.onclick = () => window.open(resp.solutionUrl || resp.repoUrl, "_blank");
          pill.style.display = "inline-flex";
          btn.style.display = "none";
        } else {
          throw new Error(resp?.error || "Sync failed");
        }
      } catch (e) {
        log("manual sync: failed", { error: e.message });
        pill.className = "lc-sync-pill failed";
        const shortErr = e.message.length > 35 ? e.message.slice(0, 35) + "\u2026" : e.message;
        pill.textContent = "\u2717 " + shortErr;
        pill.title = e.message;
        pill.style.display = "inline-flex";
        btn.innerHTML = "\u21bb Retry";
        btn.style.display = "inline-flex";
      }
    });

    wrap.appendChild(pill);
    wrap.appendChild(btn);

    // Insert before the Analysis button so it appears to its left.
    buttonGroup.insertBefore(wrap, buttonGroup.firstChild);

    // Set initial state from stored sync state.
    refreshSyncUI(wrap);
  }

  // Debounced observer that watches for the Analysis button appearing.
  let observerTimer = null;
  function checkAndInject() {
    const analysisBtn = findAnalysisButton();
    if (analysisBtn) {
      const group = analysisBtn.parentElement;
      if (group && !group.querySelector(`[${UI_MARKER}]`)) {
        injectSyncUI(group);
      }
    }
  }

  function setupUIObserver() {
    const observer = new MutationObserver(() => {
      if (observerTimer) return;
      observerTimer = setTimeout(() => {
        observerTimer = null;
        checkAndInject();
      }, 150);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    // Also check immediately.
    checkAndInject();
  }

  // Listen for sync state changes (e.g. auto-sync completes) to update the UI.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.syncState) return;
    const wraps = document.querySelectorAll(`[${UI_MARKER}]`);
    for (const w of wraps) refreshSyncUI(w);
  });

  // Start the UI observer when the DOM is ready.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupUIObserver);
  } else {
    setupUIObserver();
  }

  // ============ main content script logic (inject + message bridge) ============

  log("content.js started (self-contained + UI injection)", { url: location.href });

  // 1. Inject the page-context script only after the user has accepted the
  // privacy disclosure.
  hasPrivacyConsent().then((consented) => {
    if (!consented) {
      log("privacy consent missing — page hook disabled");
      return;
    }
    try {
      const s = document.createElement("script");
      s.src = chrome.runtime.getURL("inject.js");
      s.onload = () => { s.remove(); log("inject.js script tag loaded"); };
      s.onerror = (e) => log("inject.js load FAILED", { error: String(e) });
      (document.head || document.documentElement).appendChild(s);
    } catch (e) {
      log("could not inject hook", { error: e.message });
    }
  });

  // 2. Listen for messages from the injected page script.
  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "lc-github-sync-inject") return;

    if (data.type === "INJECT_ALIVE") { log("inject.js is alive (page context)"); return; }
    if (data.type === "INJECT_LOG") { log("[inject] " + data.msg); return; }
    if (data.type !== "SUBMISSION_RESULT") return;

    if (!(await hasPrivacyConsent())) {
      log("submission ignored — privacy consent missing");
      return;
    }

    const payload = data.payload;
    const { slug, code, langSlug, result } = payload;

    // Track the last captured submission for the inline result UI.
    if (result.submissionId) {
      lastCapturedSubmissionId = String(result.submissionId);
    }
    lastCapturedSlug = slug;

    log("submission result received", {
      slug, langSlug, state: result.state, statusCode: result.statusCode,
      statusMsg: result.statusMsg, codeLength: code?.length || 0,
      submissionId: result.submissionId,
    });

    if (!slug || !code) { log("missing slug or code — skipping"); return; }
    if (result.state !== "SUCCESS") { log("result not SUCCESS yet — waiting", { state: result.state }); return; }

    let question = null;
    try {
      question = await fetchQuestion(slug);
      log("question fetched from LeetCode", { title: question?.title, id: question?.questionFrontendId });
    } catch (e) { log("could not fetch question", { error: e.message }); }

    const li = langInfo(langSlug);
    const descriptionMd = question?.content ? htmlToMarkdown(question.content) : "";
    const examples = question?.content ? extractExamples(question.content) : [];

    const enriched = {
      slug,
      title: question?.title || slug,
      questionId: question?.questionFrontendId || question?.questionId || "",
      difficulty: question?.difficulty || "Unknown",
      tags: (question?.topicTags || []).map((t) => t.name),
      lang: li.name,
      langSlug,
      ext: li.ext,
      code,
      descriptionMd,
      examples,
      hints: question?.hints || [],
      result: {
        accepted: result.statusCode === 10,
        statusCode: result.statusCode,
        statusMsg: result.statusMsg,
        runtime: result.runtime,
        memory: result.memory,
        runtimePercentile: result.runtimePercentile,
        memoryPercentile: result.memoryPercentile,
        totalCorrect: result.totalCorrect,
        totalTestcases: result.totalTestcases,
        submissionId: result.submissionId,
      },
      url: `https://leetcode.com/problems/${slug}/`,
      submittedAt: payload.submittedAt || Date.now(),
      difficultyColor: getDifficultyColor(question?.difficulty),
    };

    log("sending SUBMISSION_READY to background", { title: enriched.title, accepted: enriched.result.accepted, ext: enriched.ext });

    try {
      const resp = await chrome.runtime.sendMessage({ type: "SUBMISSION_READY", data: enriched });
      log("background responded", resp);
      // The storage.onChanged listener will refresh the UI pill automatically
      // when the background records the sync state.
    } catch (e) {
      log("sendMessage to background FAILED", { error: e.message });
    }
  });

  // Tell the background we're alive (badge state).
  try {
    chrome.runtime.sendMessage({ type: "CONTENT_ALIVE", url: location.href });
    log("sent CONTENT_ALIVE to background");
  } catch (e) {
    log("sendMessage CONTENT_ALIVE failed", { error: e.message });
  }
})();
