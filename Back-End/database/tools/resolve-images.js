#!/usr/bin/env node
/**
 * Validate seed-data category files and resolve their image references to
 * real image URLs (Wikipedia / Wikimedia Commons).
 *
 * Usage:
 *   node database/tools/resolve-images.js                 # all files
 *   node database/tools/resolve-images.js world-capitals flags   # by slug
 *   node database/tools/resolve-images.js --check-only    # no network, schema only
 *
 * In each question:
 *   q_img / a_img  = English Wikipedia article title ("Eiffel Tower"),
 *                    or a file title ("File:Flag of Japan.svg"),
 *                    or "@category" (reuse the category cover image; q_img only).
 * The script writes the resolved URLs into q_image / a_image (and image for
 * the category) in the same file. Exit code 1 if any error remains.
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'seed-data');
const UA = 'ClashOfMindsSeedTool/1.0 (educational trivia project; image lookup)';
const THUMB = 800;
const PER_TIER = 12;
const TIERS = [200, 400, 600];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check-only');
const slugs = args.filter(a => !a.startsWith('--'));

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(host, params) {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '5', ...params });
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
      if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
      const json = await res.json();
      if (json.error && json.error.code === 'maxlag') { await sleep(3000); continue; }
      return json;
    } catch (e) {
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error('API request failed: ' + url.slice(0, 200));
}

const clean = u => (u ? u.split('?')[0] : null);

/** Resolve article titles -> thumbnail URL via pageimages (any license, follows redirects). */
async function resolveArticles(titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const json = await api('en.wikipedia.org', {
      action: 'query', prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: String(THUMB),
      pilicense: 'any', redirects: '1', titles: batch.join('|'),
    });
    const q = json.query || {};
    const alias = new Map(); // final title -> [original titles]
    const fwd = new Map(batch.map(t => [t, t]));
    for (const n of q.normalized || []) for (const [k, v] of fwd) if (v === n.from) fwd.set(k, n.to);
    for (const r of q.redirects || []) for (const [k, v] of fwd) if (v === r.from) fwd.set(k, r.to);
    for (const [orig, fin] of fwd) { if (!alias.has(fin)) alias.set(fin, []); alias.get(fin).push(orig); }
    for (const p of q.pages || []) {
      const url = p.missing || p.invalid ? null : clean(p.thumbnail && p.thumbnail.source);
      const info = { url, missing: !!(p.missing || p.invalid), file: p.pageimage || '' };
      for (const orig of alias.get(p.title) || []) out.set(orig, info);
    }
    await sleep(150);
  }
  return out;
}

/** Resolve File: titles via Commons, falling back to en.wikipedia (non-free files). */
async function resolveFiles(titles) {
  const out = new Map();
  for (const host of ['commons.wikimedia.org', 'en.wikipedia.org']) {
    const todo = titles.filter(t => !(out.get(t) || {}).url);
    for (let i = 0; i < todo.length; i += 50) {
      const batch = todo.slice(i, i + 50);
      const json = await api(host, {
        action: 'query', prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(THUMB), redirects: '1', titles: batch.join('|'),
      });
      const q = json.query || {};
      const fwd = new Map(batch.map(t => [t, t]));
      for (const n of q.normalized || []) for (const [k, v] of fwd) if (v === n.from) fwd.set(k, n.to);
      for (const r of q.redirects || []) for (const [k, v] of fwd) if (v === r.from) fwd.set(k, r.to);
      const byTitle = new Map((q.pages || []).map(p => [p.title, p]));
      for (const [orig, fin] of fwd) {
        const p = byTitle.get(fin);
        const ii = p && p.imageinfo && p.imageinfo[0];
        const url = ii ? clean(ii.thumburl || ii.url) : null;
        if (url || !out.has(orig)) out.set(orig, { url, missing: !url, file: fin.replace(/^File:/, '') });
      }
      await sleep(150);
    }
  }
  return out;
}

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z0-9]/;
const STOP = new Set(['the', 'and', 'of', 'in', 'on', 'a', 'an', 'to', 'de', 'la', 'el', 'al', 'les', 'for', 'with', 'from', 'by', 'its', 'his', 'her', 'their', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'year', 'years', 'city', 'king', 'team', 'club', 'house', 'world', 'national', 'flag', 'river', 'lake', 'mount', 'mountain', 'island', 'islands', 'republic', 'united', 'states', 'north', 'south', 'east', 'west', 'great', 'new', 'old', 'first', 'second', 'third']);
const tokens = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w));

function validate(data, file) {
  const errors = [];
  const warnings = [];
  // "ولا كلمة" charades categories: images are local cards in Front-End/public/wala
  // (built from the word cards + QR template). Only the structure is checked here.
  if (data.type === 'charades') {
    for (const k of ['slug', 'section', 'name_ar', 'name_en', 'image']) if (!data[k]) errors.push(`category field "${k}" missing`);
    const counts = { 200: 0, 400: 0, 600: 0 };
    (data.questions || []).forEach((q, i) => {
      if (!TIERS.includes(q.points)) errors.push(`#${i + 1}: points must be 200/400/600`); else counts[q.points]++;
      for (const k of ['q_ar', 'q_en', 'a_ar', 'a_en', 'q_image', 'a_image']) if (!q[k]) errors.push(`#${i + 1}: "${k}" missing`);
    });
    for (const t of TIERS) if (counts[t] < 6) errors.push(`only ${counts[t]} cards worth ${t} (need at least 6)`);
    if (path.basename(file, '.json') !== data.slug) errors.push(`file name must equal slug "${data.slug}"`);
    return { errors, warnings };
  }
  const req = ['slug', 'section', 'name_ar', 'name_en', 'description_ar', 'description_en', 'image_wiki'];
  for (const k of req) if (!data[k] || typeof data[k] !== 'string') errors.push(`category field "${k}" missing`);
  if (!Array.isArray(data.questions)) { errors.push('questions must be an array'); return { errors, warnings }; }
  const counts = { 200: 0, 400: 0, 600: 0 };
  const seenQ = new Set();
  data.questions.forEach((q, i) => {
    const id = `#${i + 1} (${q.points})`;
    if (!TIERS.includes(q.points)) errors.push(`${id}: points must be 200/400/600`);
    else counts[q.points]++;
    for (const k of ['q_ar', 'q_en', 'a_ar', 'a_en', 'q_img', 'a_img']) {
      if (!q[k] || typeof q[k] !== 'string' || !q[k].trim()) errors.push(`${id}: "${k}" missing`);
    }
    if (q.q_ar && !ARABIC.test(q.q_ar)) errors.push(`${id}: q_ar has no Arabic text`);
    if (q.a_ar && !ARABIC.test(q.a_ar) && !/^[\d\s.,%:+\-–/()]+$/.test(q.a_ar) && !/^[A-Z0-9\-+#. ]{1,12}$/.test(q.a_ar)) warnings.push(`${id}: a_ar has no Arabic text ("${q.a_ar}")`);
    if (q.q_en && ARABIC.test(q.q_en)) errors.push(`${id}: q_en contains Arabic`);
    if (q.a_en && ARABIC.test(q.a_en)) errors.push(`${id}: a_en contains Arabic`);
    if (q.q_img && q.q_img === q.a_img) errors.push(`${id}: q_img and a_img are identical`);
    if (q.a_img === '@category') errors.push(`${id}: a_img cannot be @category`);
    const key = (q.q_en || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seenQ.has(key)) errors.push(`${id}: duplicate question "${q.q_en}"`);
    seenQ.add(key);
  });
  for (const t of TIERS) if (counts[t] < PER_TIER) errors.push(`only ${counts[t]} questions worth ${t} (need ${PER_TIER})`);
  if (data.slug && path.basename(file, '.json') !== data.slug) errors.push(`file name must equal slug "${data.slug}"`);
  return { errors, warnings };
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(DATA_DIR, '_manifest.json'), 'utf8'));
  const sectionSlugs = new Set(manifest.sections.map(s => s.slug));
  let files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json') && !f.startsWith('_'));
  if (slugs.length) files = files.filter(f => slugs.includes(path.basename(f, '.json')));
  if (!files.length) { console.error('No matching files.'); process.exit(1); }

  let totalErr = 0, totalWarn = 0;
  for (const f of files) {
    const fp = path.join(DATA_DIR, f);
    let data;
    try { data = JSON.parse(fs.readFileSync(fp, 'utf8')); }
    catch (e) { console.log(`\n✖ ${f}: invalid JSON — ${e.message}`); totalErr++; continue; }

    const { errors, warnings } = validate(data, fp);
    if (data.section && !sectionSlugs.has(data.section)) errors.push(`unknown section "${data.section}"`);

    if (!checkOnly && data.type !== 'charades' && Array.isArray(data.questions)) {
      const refs = new Set([data.image_wiki]);
      for (const q of data.questions) { refs.add(q.q_img); refs.add(q.a_img); }
      refs.delete('@category'); refs.delete(undefined); refs.delete('');
      const direct = [...refs].filter(t => /^(https?:\/\/|\/)/.test(t)); // direct image URLs and site paths (/q/...) are used as-is
      direct.forEach(t => refs.delete(t));
      const all = [...refs];
      const fileRefs = all.filter(t => /^(File|Image):/i.test(t)).map(t => t.replace(/^Image:/i, 'File:'));
      const artRefs = all.filter(t => !/^(File|Image):/i.test(t));
      const resolved = new Map([...(await resolveArticles(artRefs)), ...(await resolveFiles(fileRefs)), ...direct.map(t => [t, { url: t, file: t.split('/').pop() }])]);
      const get = t => resolved.get(/^Image:/i.test(t) ? t.replace(/^Image:/i, 'File:') : t) || { url: null, missing: true };

      const cat = get(data.image_wiki);
      if (!cat.url) errors.push(`category image_wiki "${data.image_wiki}" → ${cat.missing ? 'page not found' : 'page has no image'}`);
      data.image = cat.url || '';

      data.questions.forEach((q, i) => {
        const id = `#${i + 1} (${q.points})`;
        const qi = q.q_img === '@category' ? cat : get(q.q_img);
        const ai = get(q.a_img);
        if (!qi.url) errors.push(`${id} q_img "${q.q_img}" → ${qi.missing ? 'page not found' : 'page has no image'}`);
        if (!ai.url) errors.push(`${id} a_img "${q.a_img}" → ${ai.missing ? 'page not found' : 'page has no image'}`);
        if (qi.url && ai.url && qi.url === ai.url) errors.push(`${id}: question image and answer image resolve to the same picture`);
        // Leak heuristic: answer words appearing in the question image's file name.
        if (qi.url) {
          const fileName = decodeURIComponent(qi.file || qi.url.split('/').pop()).toLowerCase();
          const qWords = new Set(tokens(q.q_en));
          const leak = tokens(q.a_en).filter(w => !qWords.has(w) && fileName.includes(w));
          if (leak.length) warnings.push(`${id}: question image "${fileName}" may reveal the answer (${leak.join(', ')})`);
        }
        q.q_image = qi.url || '';
        q.a_image = ai.url || '';
      });
      fs.writeFileSync(fp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    }

    totalErr += errors.length; totalWarn += warnings.length;
    const mark = errors.length ? '✖' : '✔';
    console.log(`\n${mark} ${f}: ${data.questions ? data.questions.length : 0} questions, ${errors.length} errors, ${warnings.length} warnings`);
    errors.forEach(e => console.log('   ERROR  ' + e));
    warnings.forEach(w => console.log('   WARN   ' + w));
  }
  console.log(`\nDone: ${files.length} file(s), ${totalErr} error(s), ${totalWarn} warning(s).`);
  process.exit(totalErr ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
