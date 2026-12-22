/**
 * Membuat supabase/functions/ai-assistant/knowledge.ts dari isi bantuan aplikasi
 * (src/content/helpContent.ts), Panduan bawaan (src/content/defaultPages.ts), dan tanya jawab landing page.
 * Jalankan setelah mengubah salah satu file itu:  npm run ai:knowledge
 * Saat berjalan, Edge Function juga membaca Panduan terbit dari database (Konten Situs) sehingga perubahan
 * Panduan lewat Superadmin langsung dipakai tanpa memasang ulang fungsi.
 */
import fs from 'fs';
import path from 'path';
import { ADMIN_HELP, JUDGE_HELP, JUDGE_TIPS } from '../src/content/helpContent';
import { DEFAULT_SITE_PAGES } from '../src/content/defaultPages';
import { landingContent } from '../src/content/landing';

export function buildKnowledge(): { help: string; pages: Array<{ slug: string; title: string; body: string }> } {
  const parts: string[] = [];
  parts.push('# Bantuan per halaman (Admin / Panitia)');
  Object.values(ADMIN_HELP).forEach((h) => {
    parts.push(`## ${h.title}\n${h.intro}\n${h.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  });
  parts.push('# Bantuan per halaman (Dewan Hakim)');
  Object.values(JUDGE_HELP).forEach((h) => {
    parts.push(`## ${h.title}\n${h.intro}\n${h.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  });
  parts.push(`## Kiat Dewan Hakim\n${JUDGE_TIPS.map((t) => `- ${t.title}: ${t.body}`).join('\n')}`);
  parts.push('# Tanya jawab umum');
  landingContent.faq.items.forEach((f) => parts.push(`- ${f.question} ${f.answer}`));
  parts.push('# Fitur');
  landingContent.features.items.forEach((f) => parts.push(`- ${f.title}: ${f.body}`));
  const pages = DEFAULT_SITE_PAGES.filter((p) => p.category === 'panduan').map((p) => ({ slug: p.slug, title: p.title, body: p.bodyMd }));
  return { help: parts.join('\n\n'), pages };
}

export function renderKnowledgeModule(): string {
  const k = buildKnowledge();
  return `// File ini dibuat otomatis oleh scripts/build-ai-knowledge.ts. Jangan diubah manual; jalankan: npm run ai:knowledge
export const HELP_KNOWLEDGE = ${JSON.stringify(k.help)};

/** Panduan bawaan. Panduan terbit di database (Konten Situs) menggantikan halaman dengan slug yang sama. */
export const DEFAULT_GUIDES: Array<{ slug: string; title: string; body: string }> = ${JSON.stringify(k.pages, null, 2)};
`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const out = path.resolve(process.cwd(), 'supabase/functions/ai-assistant/knowledge.ts');
  fs.writeFileSync(out, renderKnowledgeModule());
  console.log(`Ditulis: ${path.relative(process.cwd(), out)}`);
}
