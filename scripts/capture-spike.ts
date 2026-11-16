// Build-order step 1: capture spike.
//   npm run spike -- <share-url> [<share-url> ...] [--headed] [--save-fixture]
// Loads each link headless on THIS machine and prints the normalized conversation.
// --save-fixture writes the rendered HTML to tests/fixtures/<provider>-live-<n>.html
// so a parser test can be written against it.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { checkShareLink } from "@/lib/urls";
import { captureShareLink, closeBrowser } from "@/capture/headless";

async function main() {
  const args = process.argv.slice(2);
  const headed = args.includes("--headed");
  const save = args.includes("--save-fixture");
  const urls = args.filter((a) => !a.startsWith("--"));
  if (urls.length === 0) {
    console.error("usage: npm run spike -- <share-url> [...] [--headed] [--save-fixture]");
    process.exit(1);
  }
  let i = 0;
  for (const raw of urls) {
    i++;
    const check = checkShareLink(raw);
    if (!check.ok) {
      console.log(`\n=== ${raw}\nREJECTED before fetch (${check.code}): ${check.message}`);
      continue;
    }
    const t0 = Date.now();
    const out = await captureShareLink(check.provider, check.url, { headed });
    console.log(`\n=== ${check.url} (${check.provider}, ${Date.now() - t0} ms)`);
    if (!out.ok) {
      console.log(`FAILED: ${out.code} - ${out.detail}`);
      continue;
    }
    console.log(`parser ${out.parserVersion}, title: ${JSON.stringify(out.result.title)}, ${out.result.messages.length} messages`);
    for (const [n, m] of out.result.messages.entries()) {
      const preview = m.text.length > 300 ? m.text.slice(0, 300) + " …" : m.text;
      console.log(`\n--- [${n}] ${m.role}${m.placeholders.length ? " " + JSON.stringify(m.placeholders) : ""}\n${preview}`);
    }
    if (save) {
      const file = path.join("tests", "fixtures", `${check.provider}-live-${i}.html`);
      writeFileSync(file, out.html, "utf8");
      console.log(`\nsaved fixture: ${file}  (review it for personal info before committing)`);
    }
  }
  await closeBrowser();
}

main().catch(async (e) => {
  console.error(e);
  await closeBrowser();
  process.exit(1);
});
