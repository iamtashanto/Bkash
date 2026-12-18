import fs from "node:fs";
import path from "node:path";

const name = "bKash Payment SDK";
const repository = "https://github.com/iamtashanto/Bkash";

export function sourceMetadata(siteRoot) {
  const sourceCode = {
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name,
    description:
      "Integrate bKash hosted checkout with JavaScript, TypeScript, Python, Django, FastAPI, PHP, Laravel, Go or Rust. Setup, version selection and verification.",
    url: siteRoot,
    codeRepository: repository,
    license: repository + "/blob/main/LICENSE",
    programmingLanguage: [
      "JavaScript",
      "TypeScript",
      "Python",
      "PHP",
      "Go",
      "Rust",
    ],
    runtimePlatform:
      "Node.js for direct integration and the merchant-hosted bridge",
  };
  return `<script type="application/ld+json">${JSON.stringify(sourceCode).replaceAll("<", "\\u003c")}</script>`;
}

export function analyticsTag(indexable, basePath) {
  const id = process.env.GA_MEASUREMENT_ID;
  if (!indexable || !id) return "";
  if (!/^G-[A-Z0-9]{6,20}$/.test(id))
    throw new Error("Invalid GA_MEASUREMENT_ID");
  return `<script type="module" src="${basePath}js/analytics.js" data-ga-id="${id}"></script>`;
}

export function writeLlmIndex(distDir, siteRoot, docs) {
  const entries = docs.map((doc) => {
    const route = doc.slug === "index" ? "docs/" : `docs/${doc.slug}/`;
    return `- [${doc.title}](${siteRoot}${route}): ${doc.description}`;
  });
  const text = [
    `# ${name}`,
    "",
    "> Unofficial SDKs for hosted checkout in Bangladesh. Direct JavaScript and TypeScript integration, plus private-bridge clients for Python, Django, FastAPI, PHP, Laravel, Go and Rust.",
    "",
    `- [Source code](${repository})`,
    ...entries,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(distDir, "llms.txt"), text);
}
