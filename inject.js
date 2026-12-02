// inject.js — runs in the PAGE context (not the isolated content-script world).
// It hooks window.fetch and XMLHttpRequest to detect LeetCode submissions
// and their results, then posts the captured data to the content script.
(function () {
  if (window.__lcGithubSyncInjected) return;
  window.__lcGithubSyncInjected = true;

  const SLUG_RE = /\/problems\/([^/]+)\/?/;

  function extractSlug(url) {
    const m = url.match(SLUG_RE);
    return m ? m[1] : null;
  }

  // Announce that the hook is alive.
  window.postMessage({ source: "lc-github-sync-inject", type: "INJECT_ALIVE" }, "*");

  const pendingSubmissions = []; // { slug, code, lang, langSlug, submittedAt, submissionId }
  const emittedSubmissionIds = new Set();

  function rememberSubmission(submission) {
    pendingSubmissions.push(submission);
    if (pendingSubmissions.length > 20) pendingSubmissions.shift();
  }

  function findPendingSubmission(slug, submissionId) {
    if (submissionId) {
      const id = String(submissionId);
      return pendingSubmissions.find((item) => item.submissionId === id) ||
        pendingSubmissions
          .slice()
          .reverse()
          .find((item) => !item.submissionId && (!slug || item.slug === slug)) || null;
    }
    return pendingSubmissions
      .slice()
      .reverse()
      .find((item) => !slug || item.slug === slug) || null;
  }

  function removePendingSubmission(item) {
    const index = pendingSubmissions.indexOf(item);
    if (index >= 0) pendingSubmissions.splice(index, 1);
  }

  function emitSubmissionResult(url, result) {
    const submissionId = result?.submission_id ? String(result.submission_id) : "";
    const slug = extractSlug(url);
    const item = findPendingSubmission(slug, submissionId);
    if (!item) return;

    if (submissionId) item.submissionId = submissionId;
    if (result.state !== "SUCCESS" && result.state !== "PENDING") return;
    if (result.state === "SUCCESS" && submissionId && emittedSubmissionIds.has(submissionId)) {
      removePendingSubmission(item);
      return;
    }

    window.postMessage(
      {
        source: "lc-github-sync-inject",
        type: "SUBMISSION_RESULT",
        payload: {
          ...item,
          result: {
            state: result.state,
            statusCode: result.status_code,
            statusMsg: result.status_msg,
            runtime: result.status_runtime,
            memory: result.status_memory,
            runtimePercentile: result.runtime_percentile,
            memoryPercentile: result.memory_percentile,
            totalCorrect: result.total_correct,
            totalTestcases: result.total_testcases,
            submissionId: result.submission_id,
          },
        },
      },
      "*"
    );

    if (result.state === "SUCCESS") {
      if (submissionId) emittedSubmissionIds.add(submissionId);
      removePendingSubmission(item);
    }
  }

  // ---------- fetch hook ----------
  const originalFetch = window.fetch;
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : input?.url || "";
    const method = (init?.method || "GET").toUpperCase();

    // 1. Capture the submit request body.
    if (url.includes("/submit") && method === "POST") {
      try {
        const raw = init?.body;
        let bodyText = typeof raw === "string" ? raw : String(raw);
        let body = JSON.parse(bodyText);
        const slug = extractSlug(url) || body.question_slug || body.questionId;
        rememberSubmission({
          slug,
          code: body.typed_code || body.code || "",
          lang: body.lang || "",
          langSlug: body.lang || "",
          submittedAt: Date.now(),
        });
        window.postMessage(
          {
            source: "lc-github-sync-inject",
            type: "INJECT_LOG",
            msg: `Submit detected: slug=${slug}, lang=${body.lang}, url=${url.slice(0, 60)}`,
          },
          "*"
        );
      } catch (e) {
        window.postMessage(
          {
            source: "lc-github-sync-inject",
            type: "INJECT_LOG",
            msg: `Submit parse error: ${e.message}`,
          },
          "*"
        );
      }
    }

    const response = await originalFetch.apply(this, arguments);

    // 2. Capture the submission check result.
    if (url.includes("/check")) {
      try {
        const clone = response.clone();
        const data = await clone.json();
        if (data && data.state) {
          window.postMessage(
            {
              source: "lc-github-sync-inject",
              type: "INJECT_LOG",
              msg: `Result poll: state=${data.state}, status_code=${data.status_code}, msg=${data.status_msg}`,
            },
            "*"
          );
          emitSubmissionResult(url, data);
        }
      } catch (e) {
        // response wasn't JSON or other issue
        window.postMessage(
          {
            source: "lc-github-sync-inject",
            type: "INJECT_LOG",
            msg: `Check parse error: ${e.message} (url=${url.slice(0, 60)})`,
          },
          "*"
        );
      }
    }

    return response;
  };

  window.postMessage(
    { source: "lc-github-sync-inject", type: "INJECT_LOG", msg: "fetch hook installed" },
    "*"
  );

  // ---------- XMLHttpRequest hook (fallback) ----------
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__lcUrl = url || "";
    this.__lcMethod = (method || "GET").toUpperCase();
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (body) {
    if (this.__lcUrl && this.__lcUrl.includes("/submit") && this.__lcMethod === "POST") {
      try {
        const parsed = JSON.parse(body);
        const slug = extractSlug(this.__lcUrl) || parsed.question_slug;
        rememberSubmission({
          slug,
          code: parsed.typed_code || parsed.code || "",
          lang: parsed.lang || "",
          langSlug: parsed.lang || "",
          submittedAt: Date.now(),
        });
        window.postMessage(
          { source: "lc-github-sync-inject", type: "INJECT_LOG", msg: `XHR submit detected: slug=${slug}, lang=${parsed.lang}` },
          "*"
        );
      } catch (e) {}
    }

    this.addEventListener("load", function () {
      if (this.__lcUrl && this.__lcUrl.includes("/check")) {
        try {
          const data = JSON.parse(this.responseText);
          if (data && data.state) {
            window.postMessage(
              { source: "lc-github-sync-inject", type: "INJECT_LOG", msg: `XHR result: state=${data.state}, status=${data.status_code}` },
              "*"
            );
            emitSubmissionResult(this.__lcUrl, data);
          }
        } catch (e) {}
      }
    });

    return originalSend.call(this, body);
  };

  window.postMessage(
    { source: "lc-github-sync-inject", type: "INJECT_LOG", msg: "XHR hook installed" },
    "*"
  );
})();
