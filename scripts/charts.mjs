// Writes charts.json: what is popular this week and what is rated best, for
// films and series, from TMDB. The app compares the titles with what the
// provider of its user has. Only titles and years, no pictures.
//
// Needs TMDB_KEY. This product uses the TMDB API but is not endorsed or
// certified by TMDB.
import { writeFileSync } from 'node:fs';

const key = process.env.TMDB_KEY;
if (!key) throw new Error('TMDB_KEY is missing');

async function page(path, language, n, extra) {
  for (let attempt = 1; ; attempt++) {
    // Never the address in a message: the key is in it.
    const query = new URLSearchParams({ api_key: key, language, page: n, ...extra });
    const res = await fetch(`https://api.themoviedb.org/3/${path}?${query}`)
      .catch(() => null);
    if (res?.ok) return (await res.json()).results;
    if (attempt === 4) throw new Error(`${path} ${n}: ${res?.status ?? 'no connection'}`);
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}

// [count]: pages of 20 titles. [prior]: titles with few votes count for less,
// as if each had this many more votes of an average 7.
async function list(path, count, extra = {}, prior = 0) {
  const pages = Array.from({ length: count }, (_, i) => i + 1);
  const read = async (language) => {
    const all = [];
    for (const n of pages) all.push(...await page(path, language, n, extra));
    return all;
  };
  const [german, english] = await Promise.all([read('de-DE'), read('en-US')]);
  const names = new Map(english.map((e) => [e.id, e.title ?? e.name]));
  if (prior) {
    const score = (e) => (e.vote_average * e.vote_count + 7 * prior) / (e.vote_count + prior);
    german.sort((a, b) => score(b) - score(a));
  }
  const seen = new Set();
  const out = [];
  for (const e of german) {
    if (seen.has(e.id) || e.adult) continue;
    seen.add(e.id);
    const year = parseInt((e.release_date ?? e.first_air_date ?? '').slice(0, 4), 10);
    const titles = [e.title ?? e.name, e.original_title ?? e.original_name, names.get(e.id)];
    out.push({ t: [...new Set(titles.filter(Boolean))], ...(year ? { y: year } : {}) });
  }
  if (out.length < 100) throw new Error(`${path}: only ${out.length} titles`);
  return out;
}

const charts = { version: 1, updated: new Date().toISOString().slice(0, 10) };
// The best ones: enough for a „Top 250“ of what the provider has.
for (const [name, kind, votes, prior] of [['movies', 'movie', 5000, 0], ['series', 'tv', 800, 700]]) {
  charts[name] = {
    popular: await list(`trending/${kind}/week`, 15),
    // Not TMDB's own „top rated“: there a new title gets far with few votes.
    best: await list(`discover/${kind}`, 50, {
      sort_by: 'vote_average.desc',
      'vote_count.gte': votes,
    }, prior),
  };
}
writeFileSync('charts.json', JSON.stringify(charts));
for (const k of ['movies', 'series']) {
  console.log(k, charts[k].popular.length, charts[k].best.length);
}
