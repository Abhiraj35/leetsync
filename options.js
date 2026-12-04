import { getSettings, setSettings, clearToken } from "./lib/storage.js";
import { getUser } from "./lib/github.js";

const $ = (id) => document.getElementById(id);

document.querySelectorAll("[data-version]").forEach((el) => {
  el.textContent = `v${chrome.runtime.getManifest().version}`;
});

function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + kind;
  setTimeout(() => (t.className = "toast " + kind), 2600);
}

async function fillForm() {
  const s = await getSettings();
  $("token").value = s.githubToken || "";
  $("repoName").value = s.repoName || "leetcode-solutions";
  $("branch").value = s.branch || "main";
  $("createRepo").checked = !!s.createRepoIfMissing;
  $("repoPrivate").checked = s.repoPrivate !== false;
  $("privacyAccepted").checked = !!s.privacyAccepted;
  $("autoPush").checked = !!s.autoPush;
  $("pushOnlyAccepted").checked = s.pushOnlyAccepted !== false;
  $("includeExamples").checked = s.includeExamples !== false;
  $("includeTags").checked = s.includeTags !== false;
  $("folderStructure").value = s.folderStructure || "numbered";
  renderUserPill(s);
}

function renderUserPill(s) {
  const pill = $("userPill");
  if (!s.githubToken || !s.githubUsername) {
    pill.style.display = "none";
    pill.innerHTML = "";
    return;
  }
  pill.style.display = "inline-flex";
  pill.className = "user-pill";
  pill.innerHTML = "";

  const img = document.createElement("img");
  img.src = `https://github.com/${s.githubUsername}.png?size=36`;
  img.alt = "";
  img.addEventListener("error", () => {
    img.style.display = "none";
  });

  const text = document.createElement("span");
  text.textContent = "Connected as ";
  const b = document.createElement("b");
  b.textContent = s.githubUsername;
  text.appendChild(b);

  pill.appendChild(img);
  pill.appendChild(text);
}

$("testBtn").addEventListener("click", async () => {
  if (!$("privacyAccepted").checked) {
    return toast("Accept the privacy disclosure before connecting.", "err");
  }
  const token = $("token").value.trim();
  if (!token) return toast("Enter a token first.", "err");
  const btn = $("testBtn");
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Testing`;
  try {
    const user = await getUser(token);
    await setSettings({ githubToken: token, githubUsername: user.login, repoOwner: user.login });
    renderUserPill({ githubToken: token, githubUsername: user.login });
    toast(`Connected as ${user.login}`, "ok");
  } catch (e) {
    toast(e.message || "Connection failed.", "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "Test";
  }
});

$("saveBtn").addEventListener("click", async () => {
  if (!$("privacyAccepted").checked) {
    return toast("Accept the privacy disclosure before saving.", "err");
  }
  const token = $("token").value.trim();
  if (token) {
    // validate / refresh username if token changed
    try {
      const user = await getUser(token);
      await setSettings({
        githubToken: token,
        githubUsername: user.login,
        repoOwner: user.login,
      });
    } catch (e) {
      return toast(e.message || "Invalid token.", "err");
    }
  }

  await setSettings({
    repoName: $("repoName").value.trim() || "leetcode-solutions",
    branch: $("branch").value.trim() || "main",
    createRepoIfMissing: $("createRepo").checked,
    repoPrivate: $("repoPrivate").checked,
    privacyAccepted: $("privacyAccepted").checked,
    autoPush: $("autoPush").checked,
    pushOnlyAccepted: $("pushOnlyAccepted").checked,
    includeExamples: $("includeExamples").checked,
    includeTags: $("includeTags").checked,
    folderStructure: $("folderStructure").value,
  });

  const s = await getSettings();
  renderUserPill(s);
  toast("Settings saved.", "ok");
});

$("resetBtn").addEventListener("click", async () => {
  if (!confirm("Disconnect GitHub and reset all settings? Your pushed solutions stay on GitHub.")) return;
  await clearToken();
  await setSettings({
    repoName: "leetcode-solutions",
    branch: "main",
    createRepoIfMissing: true,
    repoPrivate: true,
    privacyAccepted: false,
    autoPush: true,
    pushOnlyAccepted: true,
    includeExamples: true,
    includeTags: true,
    folderStructure: "numbered",
  });
  await fillForm();
  toast("Settings reset.", "ok");
});

fillForm();

// Highlight the nav link for the section currently in view.
const navLinks = Array.from(document.querySelectorAll(".options-nav a[href^='#']"));
const navSections = navLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

if ("IntersectionObserver" in window && navSections.length) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        navLinks.forEach((link) => {
          link.classList.toggle("active", link.getAttribute("href") === `#${entry.target.id}`);
        });
      });
    },
    { rootMargin: "-25% 0px -65% 0px", threshold: 0 }
  );
  navSections.forEach((section) => observer.observe(section));
}
