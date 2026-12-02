import test from "node:test";
import assert from "node:assert/strict";
import { selectProblems } from "../lib/import-utils.js";
import {
  buildSolvedProblemsRequest,
  buildSubmissionListRequest,
  buildSubmissionDetailRequest,
  fetchSolvedProblems,
} from "../lib/leetcode.js";

test("filtered bulk import selection resolves by slug, not visible row index", () => {
  const allProblems = [
    { titleSlug: "already-synced", title: "Already Synced" },
    { titleSlug: "two-sum", title: "Two Sum" },
    { titleSlug: "valid-parentheses", title: "Valid Parentheses" },
  ];

  const selected = selectProblems(allProblems, ["valid-parentheses"]);

  assert.deepEqual(selected, [allProblems[2]]);
});

test("bulk scan uses the authenticated progress query", () => {
  const request = buildSolvedProblemsRequest(100, 100);

  assert.equal(request.operationName, "userProgressQuestionList");
  assert.deepEqual(request.variables, {
    filters: { questionStatus: "SOLVED", skip: 100, limit: 100 },
  });
  assert.match(request.query, /userProgressQuestionList/);
  assert.doesNotMatch(request.query, /userProfileQuestions/);
});

test("bulk scan accepts an authenticated progress response", async () => {
  const previousChrome = globalThis.chrome;
  const previousFetch = globalThis.fetch;
  let request;

  globalThis.chrome = {
    cookies: {
      get: async ({ name }) => ({ value: name === "LEETCODE_SESSION" ? "session" : "csrf" }),
    },
  };
  globalThis.fetch = async (_url, options) => {
    request = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        data: {
          userProgressQuestionList: {
            totalNum: 1,
            questions: [{ frontendId: "1", title: "Two Sum", titleSlug: "two-sum", difficulty: "Easy" }],
          },
        },
      }),
    };
  };

  try {
    const result = await fetchSolvedProblems();
    assert.equal(result.questions[0].titleSlug, "two-sum");
    assert.equal(request.operationName, "userProgressQuestionList");
  } finally {
    globalThis.chrome = previousChrome;
    globalThis.fetch = previousFetch;
  }
});

test("submission list uses the current global GraphQL shape", () => {
  const request = buildSubmissionListRequest("two-sum");

  assert.deepEqual(request.variables, { questionSlug: "two-sum", offset: 0, limit: 20 });
  assert.doesNotMatch(request.query, /status: \$status/);
  assert.match(request.query, /questionSubmissionList\(questionSlug: \$questionSlug, offset: \$offset, limit: \$limit\)/);
});

test("submission details requests the current language and status fields", () => {
  const request = buildSubmissionDetailRequest("123");

  assert.equal(request.variables.submissionId, 123);
  assert.match(request.query, /statusCode/);
  assert.match(request.query, /runtimeDisplay/);
  assert.match(request.query, /lang \{ name verboseName \}/);
  assert.doesNotMatch(request.query, /statusDisplay/);
});
