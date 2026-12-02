// markdown.js — lightweight LeetCode HTML -> Markdown converter.
// Handles the common tags LeetCode uses in problem statements.

function decodeEntities(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ");
}

function escapeMd(s) {
  return s
    .replace(/\|/g, "\\|")
    .replace(/\n{3,}/g, "\n\n");
}

// Convert a single DOM-ish node tree (we parse with DOMParser in caller).
function walk(node) {
  if (node.nodeType === 3) return decodeEntities(node.textContent);
  if (node.nodeType !== 1) return "";

  const tag = node.tagName.toLowerCase();
  const kids = () => Array.from(node.childNodes).map(walk).join("");

  switch (tag) {
    case "br":
      return "\n";
    case "hr":
      return "\n---\n";
    case "p":
    case "div":
      return `\n\n${kids()}\n\n`;
    case "strong":
    case "b":
      return `**${kids()}**`;
    case "em":
    case "i":
      return `*${kids()}*`;
    case "code": {
      // Inline if no newline, else block
      const text = decodeEntities(node.textContent);
      return text.includes("\n") ? `\n\`\`\`\n${text}\n\`\`\`\n` : `\`${text}\``;
    }
    case "pre": {
      const inner = decodeEntities(node.textContent).replace(/^\n+|\n+$/g, "");
      return `\n\`\`\`\n${inner}\n\`\`\`\n`;
    }
    case "sup":
      return `^${kids()}^`;
    case "sub":
      return `~${kids()}~`;
    case "a": {
      const href = node.getAttribute("href") || "";
      const text = kids();
      return href ? `[${text}](${href})` : text;
    }
    case "ul":
      return `\n${Array.from(node.children)
        .map((li) => `- ${walk(li).trim()}`)
        .join("\n")}\n`;
    case "ol":
      return `\n${Array.from(node.children)
        .map((li, i) => `${i + 1}. ${walk(li).trim()}`)
        .join("\n")}\n`;
    case "li":
      return kids();
    case "h1": return `\n# ${kids()}\n`;
    case "h2": return `\n## ${kids()}\n`;
    case "h3": return `\n### ${kids()}\n`;
    case "h4": return `\n#### ${kids()}\n`;
    case "blockquote": return `\n> ${kids().trim().replace(/\n/g, "\n> ")}\n`;
    case "img": {
      const alt = node.getAttribute("alt") || "";
      const src = node.getAttribute("src") || "";
      return `![${alt}](${src})`;
    }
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
    default:
      return kids();
  }
}

export function htmlToMarkdown(html) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  let md = walk(doc.body.firstChild);
  md = escapeMd(md)
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return md;
}

// Extract example blocks from the LeetCode content. LeetCode wraps examples
// in <pre><strong>Example 1:</strong> ... </pre>. We return a clean array.
export function extractExamples(html) {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pres = Array.from(doc.querySelectorAll("pre"));
  return pres.map((pre, i) => {
    const text = decodeEntities(pre.textContent).trim();
    return { label: `Example ${i + 1}`, body: text };
  });
}
