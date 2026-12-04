// leetcode.js — helpers for reading LeetCode problem data & language mapping.
// Used by the bulk import page; the content script keeps its own inlined copy.

const GRAPHQL = "https://leetcode.com/graphql/";

// Bulk import is intentionally paced. A small delay between requests is
// kinder to LeetCode, makes rate limiting less likely, and keeps the UI
// responsive.
const MIN_REQUEST_INTERVAL_MS = 900;
let lastRequestAt = 0;

export class LeetCodeStopError extends Error {
  constructor(message, { status, retryAfter } = {}) {
    super(message);
    this.name = "LeetCodeStopError";
    this.code = "LEETCODE_STOP";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRequestSlot() {
  if (!lastRequestAt) {
    lastRequestAt = Date.now();
    return;
  }
  const jitter = Math.floor(Math.random() * 250);
  const target = lastRequestAt + MIN_REQUEST_INTERVAL_MS + jitter;
  const wait = target - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

// Read a cookie for leetcode.com.
// Works on both extension pages (chrome.cookies API) and content scripts
// (document.cookie). On extension pages, document.cookie returns the
// extension's cookies (not leetcode.com's), so we MUST use chrome.cookies.
async function getCookie(name) {
  // Try chrome.cookies first (works on extension pages like import.html).
  if (typeof chrome !== "undefined" && chrome.cookies && chrome.cookies.get) {
    try {
      const cookie = await chrome.cookies.get({ url: "https://leetcode.com", name });
      if (cookie && cookie.value) return cookie.value;
    } catch (e) {}
  }
  // Fallback: document.cookie (works in content scripts running on leetcode.com).
  if (typeof document !== "undefined" && document.cookie) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    if (match) return decodeURIComponent(match[1]);
  }
  return "";
}

async function graphqlRequest(payload) {
  await waitForRequestSlot();
  const csrf = await getCookie("csrftoken");
  const res = await fetch(GRAPHQL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrftoken": csrf,
    },
    credentials: "include",
    body: JSON.stringify(payload),
  });

  if ([401, 403, 429].includes(res.status)) {
    const retryAfter = res.headers?.get?.("retry-after") || "";
    if (res.status === 401) {
      throw new LeetCodeStopError(
        "Your LeetCode session expired. Sign in to leetcode.com again, then retry.",
        { status: res.status }
      );
    }
    if (res.status === 429) {
      throw new LeetCodeStopError(
        `LeetCode is rate-limiting requests. Wait ${retryAfter ? `${retryAfter} seconds` : "a minute"} and try a smaller batch.`,
        { status: res.status, retryAfter }
      );
    }
    throw new LeetCodeStopError(
      "LeetCode refused the request (403). Make sure you are signed in, then wait a minute and try a smaller batch.",
      { status: res.status }
    );
  }

  return res;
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
    }
  }`;

export async function fetchQuestion(titleSlug) {
  const res = await graphqlRequest({
    query: QUESTION_QUERY,
    variables: { titleSlug },
    operationName: "questionData",
  });
  if (!res.ok) throw new Error(`LeetCode GraphQL failed (${res.status}).`);
  const json = await res.json();
  if (json.errors && json.errors.length) {
    throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
  }
  return json.data.question;
}

// Map LeetCode langSlug to a file extension & human name.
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

export function langInfo(langSlug) {
  return LANG_MAP[langSlug] || { ext: "txt", name: langSlug || "Unknown" };
}

export function languageSlug(lang) {
  const raw = typeof lang === "object" ? lang?.name : lang;
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function submissionTimestamp(timestamp) {
  const numeric = Number(timestamp);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(timestamp || "");
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function getDifficultyColor(d) {
  switch ((d || "").toLowerCase()) {
    case "easy": return "#00b8a3";
    case "medium": return "#ffc01e";
    case "hard": return "#ff375f";
    default: return "#888";
  }
}

// ---- Bulk import queries ----

// Fetch all problems the logged-in user has solved.
// Returns { total, questions: [{ frontendId, title, titleSlug, difficulty }] }.
// Paginates automatically (100 per page).
const SOLVED_QUERY = `
  query userProgressQuestionList($filters: UserProgressQuestionListInput) {
    userProgressQuestionList(filters: $filters) {
      totalNum
      questions {
        frontendId
        title
        titleSlug
        difficulty
      }
    }
  }`;

export function buildSolvedProblemsRequest(skip, limit) {
  return {
    query: SOLVED_QUERY,
    variables: { filters: { questionStatus: "SOLVED", skip, limit } },
    operationName: "userProgressQuestionList",
  };
}

export async function fetchSolvedProblems(onProgress) {
  const all = [];
  const pageSize = 100;
  let skip = 0;
  let total = Infinity;
  const session = await getCookie("LEETCODE_SESSION");

  if (!session) {
    throw new Error("No LeetCode session found. Open leetcode.com, sign in, and try again.");
  }

  while (skip < total) {
    const res = await graphqlRequest(buildSolvedProblemsRequest(skip, pageSize));

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = json.errors?.[0]?.message;
      throw new Error(
        detail
          ? `LeetCode GraphQL failed (${res.status}): ${detail}`
          : `LeetCode GraphQL failed (${res.status}). Check that you are logged in to leetcode.com.`
      );
    }
    if (json.errors && json.errors.length) {
      throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
    }

    const data = json.data?.userProgressQuestionList;
    if (!data) {
      throw new Error("LeetCode returned no solved problem data. Refresh leetcode.com and try again.");
    }
    total = data.totalNum;
    all.push(...data.questions);
    if (onProgress) onProgress(all.length, total);
    skip += pageSize;

    if (data.questions.length < pageSize) break;
  }

  return { total, questions: all };
}

// Fetch the latest accepted submission for a problem.
// Returns the newest accepted submission summary, or null.
const SUBMISSION_LIST_QUERY = `
  query submissionList($offset: Int!, $limit: Int!, $questionSlug: String!) {
    questionSubmissionList(questionSlug: $questionSlug, offset: $offset, limit: $limit) {
      submissions {
        id
        statusDisplay
        lang
        timestamp
      }
    }
  }`;

export function buildSubmissionListRequest(titleSlug) {
  return {
    query: SUBMISSION_LIST_QUERY,
    variables: { questionSlug: titleSlug, offset: 0, limit: 20 },
    operationName: "submissionList",
  };
}

export async function fetchLatestAcceptedSubmission(titleSlug) {
  const res = await graphqlRequest(buildSubmissionListRequest(titleSlug));

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = json.errors?.[0]?.message;
    throw new Error(
      detail
        ? `LeetCode submission list failed (${res.status}): ${detail}`
        : `LeetCode submission list failed (${res.status}).`
    );
  }
  if (json.errors && json.errors.length) {
    throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
  }

  const subs = json.data?.questionSubmissionList?.submissions || [];
  return subs.find((submission) => submission.statusDisplay === "Accepted") || null;
}

// Fetch full submission details (code + stats) by submission ID.
const SUBMISSION_DETAIL_QUERY = `
  query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      code
      timestamp
      statusCode
      runtimeDisplay
      memoryDisplay
      lang { name verboseName }
    }
  }`;

export function buildSubmissionDetailRequest(submissionId) {
  return {
    query: SUBMISSION_DETAIL_QUERY,
    variables: { submissionId: parseInt(submissionId, 10) },
    operationName: "submissionDetails",
  };
}

export async function fetchSubmissionDetail(submissionId) {
  const res = await graphqlRequest(buildSubmissionDetailRequest(submissionId));

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = json.errors?.[0]?.message;
    throw new Error(
      detail
        ? `LeetCode submission detail failed (${res.status}): ${detail}`
        : `LeetCode submission detail failed (${res.status}).`
    );
  }
  if (json.errors && json.errors.length) {
    throw new Error(json.errors[0].message || "LeetCode GraphQL error.");
  }
  return json.data.submissionDetails;
}
