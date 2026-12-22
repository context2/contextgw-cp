// Writes the control plane's mail templates from emails/index.html, so the gallery and what is sent are one design.
// usage: node emails/build.mjs      (from the repository root)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';

const here = new URL('.', import.meta.url);
const out = new URL('../src/cp/mail_templates/', here);
const html = readFileSync(new URL('index.html', here), 'utf8');

// The design and the messages are everything in the page's script above the part that draws the gallery
const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.indexOf('/* ---------- The page ----------'));
const { TEMPLATES, page } = vm.runInNewContext(`(() => { ${script}; return { TEMPLATES, page }; })()`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const index = {};
for (const t of TEMPLATES) {
  writeFileSync(new URL(`${t.id}.html`, out), page(t, 'auto') + '\n');
  index[t.id] = { name: t.name, group: t.group, subject: t.subject, preheader: t.preheader, sample: t.data };
}
writeFileSync(new URL('index.json', out), JSON.stringify(index, null, 2) + '\n');
console.log(`wrote ${TEMPLATES.length} templates to src/cp/mail_templates`);
