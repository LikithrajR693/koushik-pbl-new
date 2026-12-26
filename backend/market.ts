// Department of Consumer Affairs, Price Monitoring Division.
// Only publish entries with unambiguous units from the national tables.
export const source = 'https://fcainfoweb.nic.in/';
type Price = { name: string; retail?: number; wholesale?: number };
type Report = { date: string; prices: Price[] };
const aliases: Record<string, string[]> = {
  'Gur': ['jaggery', 'gud'], 'Atta (Wheat)': ['wheat flour'],
  'Brinjal': ['eggplant', 'baingan'], 'Tur/Arhar Dal': ['toor dal', 'tur dal', 'arhar dal'],
  'Tea Loose': ['tea'], 'Salt Pack (Iodised)': ['salt'], 'Desi Ghee': ['ghee'],
  'Gram Dal': ['chana dal'], 'Cummin Seed (whole)': ['cumin', 'jeera'],
  'Suji (whole)': ['sooji', 'rava'], 'Onion': ['onions'], 'Tomato': ['tomatoes'],
  'Potato': ['potatoes'], 'Soya Oil (Packed)': ['soybean oil'],
};
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function parseReport(html: string): Report {
  const date = (id: number) => {
    const m = html.match(new RegExp('id="lblDate' + id + '">\\s*(\\d{2})/(\\d{2})/(\\d{4})'));
    return m ? [m[3],m[2],m[1]].join('-') : '';
  };
  const day = date(1);
  if (!day || !Number.isFinite(Date.parse(day))) throw new Error('No bulletin date');
  const prices = new Map<string, Price>();
  const rows = /id="(GridView(Retail|Wholesale)Group\w+_ctl\d+_)lblCommName">\s*([^<]+)<\/span>[\s\S]{0,500}?id="\1lblPrices">\s*([\d,.]+)\s*<\/span>/gi;
  for (const [, , group, label, raw] of html.matchAll(rows)) {
    const name = label.trim();
    const retail = group.toLowerCase() === 'retail';
    if ((!retail && date(2) !== day) || /^(milk|eggs?|banana|butter)\b/i.test(name)) continue;
    const value = Number(raw.replaceAll(',', ''));
    if (!Number.isFinite(value) || value <= 0) continue;
    const row = prices.get(name) ?? { name };
    row[retail ? 'retail' : 'wholesale'] = value;
    prices.set(name, row);
  }
  if (!prices.size) throw new Error('Bulletin format changed');
  return { date: day, prices: [...prices.values()] };
}

let cached: Report | undefined;
let expires = 0;
let pending: Promise<Report | undefined> | undefined;
async function latest() {
  if (Date.now() < expires) return cached;
  if (!pending) pending = (async () => {
    try {
      const response = await fetch(source, {signal: AbortSignal.timeout(10000)});
      if (!response.ok) throw new Error('Price feed unavailable');
      cached = parseReport(await response.text());
      expires = Date.now() + 30 * 60_000;
    } catch {
      expires = Date.now() + 60_000;
    } finally {
      pending = undefined;
    }
    return cached;
  })();
  return pending;
}

export function lookup(report: Report, terms: string[]) {
  const found = new Set<Price>();
  const missing: string[] = [];
  for (const term of terms) {
    let words = ' ' + normalize(term) + ' ';
    const candidates = report.prices.flatMap(row =>
      [row.name.replace(/ *\(.+?\)/g,''), ...(aliases[row.name] ?? [])]
        .map(key => ({ key: ' ' + normalize(key) + ' ', row })));
    let matched = false;
    for (const {key, row} of candidates.sort((a,b) => b.key.length - a.key.length)) {
      if (!words.includes(key)) continue;
      found.add(row);
      matched = true;
      words = words.replaceAll(key, ' ');
    }
    if (!matched) missing.push(term);
  }
  if (!found.size) return null;
  const lines = [...found].map(row => {
    const amounts = [
      row.retail && 'retail ₹' + row.retail.toFixed(2) + '/kg',
      row.wholesale && 'wholesale ₹' + row.wholesale.toFixed(2) + '/quintal',
    ].filter(Boolean).join(' · ');
    return '- **' + row.name + '** — ' + amounts;
  });
  return {
    locationLabel: 'All India',
    reportText: [
      '## National average prices · ' + report.date,
      ...lines,
      ...(missing.length ? ['No matching national quote for ' + missing.join(', ') + '.'] : []),
      'These are commodity benchmarks. Check local rates and pack sizes before ordering. One quintal is 100 kg.',
    ].join('\n'),
    sources: [{title:'Department of Consumer Affairs · Daily prices', url:source}],
    fetchedAt: new Date().toISOString(),
    queryLabel: terms.join(', '),
  };
}

export async function nationalPrices(terms: string[]) {
  const report = await latest();
  if (!report || Date.now() - Date.parse(report.date) > 7 * 86400000) return null;
  return lookup(report, terms);
}
