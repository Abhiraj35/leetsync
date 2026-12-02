export function selectProblems(allProblems, checkedSlugs) {
  const bySlug = new Map(allProblems.map((problem) => [problem.titleSlug, problem]));
  return checkedSlugs.map((slug) => bySlug.get(slug)).filter(Boolean);
}
