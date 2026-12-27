// A category guessed for a payee that fills in none of its own: a new payee typed into a transaction, one imported with
// no category, or one whose category is hidden now. The person's own budget is asked first (payee rename rules, payees
// with a like name, words of the category names), then a short list of everyday kinds of spending. The guess is only
// filled in and marked Suggested on the screens; saving it writes the payee's autofill category as any save does.
import type { Category, CategoryGroup, Payee } from '../model';
import { ruleMatches } from '../changes';

/** Where the guess came from: a payee's rename rule, a payee with a like name, a category's name, a common word, or a prefilled payee's own category. */
export type GuessWhy = 'rule' | 'similar' | 'name' | 'keyword' | 'usual';

export interface CategoryGuess {
  categoryId: string;
  why: GuessWhy;
  /** The payee whose category it is, for 'rule' and 'similar'. */
  like?: string;
}

export type GuessLists = { categories: Category[]; payees: Payee[]; groups?: CategoryGroup[] };

/** Words that say nothing about the merchant: card-processor prefixes, company suffixes, filler. */
const NOISE = new Set([
  'pos',
  'sq',
  'tst',
  'sp',
  'paypal',
  'pp',
  'purchase',
  'debit',
  'credit',
  'card',
  'visa',
  'mastercard',
  'payment',
  'inc',
  'llc',
  'ltd',
  'co',
  'corp',
  'the',
  'and',
  'of',
  'www',
  'com',
]);

/** Leading words too general to say two payees are the same business when nothing else matches. */
const GENERIC = new Set([
  'shop',
  'store',
  'market',
  'cafe',
  'restaurant',
  'bar',
  'city',
  'county',
  'state',
  'bank',
  'new',
  'big',
  'little',
  'online',
  'transfer',
  'cash',
  'atm',
]);

/** Words of category names that say nothing about a payee. */
const VAGUE = new Set([
  'and',
  'the',
  'for',
  'other',
  'misc',
  'miscellaneous',
  'stuff',
  'fund',
  'money',
  'bills',
  'bill',
  'spending',
  'expenses',
  'expense',
  'savings',
  'saving',
  'general',
  'monthly',
  'everyday',
  'fun',
  'buffer',
  'emergency',
  'goals',
  'goal',
  'personal',
  'annual',
  'yearly',
  'true',
  'just',
  'fixed',
  'variable',
  'payment',
  'payments',
  'card',
  'credit',
]);

/** A name's words, lowercase and without punctuation, numbers or noise: "SQ *TRADER JOE'S #552" → trader, joes. */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/\d/.test(w) && !NOISE.has(w));
}

/** One word against another, plurals aside: groceries ≈ grocery, pets ≈ pet. */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** `words` holds `phrase` (already split) as consecutive words. */
function holds(words: string[], phrase: string[]): boolean {
  for (let i = 0; i + phrase.length <= words.length; i++) if (phrase.every((p, j) => words[i + j] === p)) return true;
  return false;
}

/**
 * Everyday kinds of spending, each with the payee words that point to it and the category names it lands on (a
 * phrase of the name, or the whole name with "="). In order: the first kind whose words the payee has, and whose name
 * one of the budget's categories has, wins. "Shop" is left out: coffee shops and barber shops are no groceries.
 */
const KINDS: { payee: string[]; category: string[] }[] = [
  {
    payee: [
      'shell',
      'bp',
      'exxon',
      'exxonmobil',
      'mobil',
      'chevron',
      'texaco',
      'citgo',
      'sunoco',
      'valero',
      'arco',
      'speedway',
      'fuel',
      'petrol',
      'gas station',
      'esso',
      'total energies',
    ],
    category: ['fuel', 'gasoline', 'petrol', 'gas', 'auto fuel'],
  },
  {
    payee: [
      'restaurant',
      'restaurants',
      'cafe',
      'coffee',
      'bistro',
      'diner',
      'pizza',
      'pizzeria',
      'burger',
      'burgers',
      'grill',
      'sushi',
      'taco',
      'tacos',
      'bakery',
      'starbucks',
      'mcdonalds',
      'chipotle',
      'dominos',
      'kfc',
      'wendys',
      'dunkin',
      'taco bell',
      'burger king',
      'chick fil a',
      'panera',
      'doordash',
      'uber eats',
      'ubereats',
      'grubhub',
      'deliveroo',
      'just eat',
      'swiggy',
      'zomato',
      'costa',
      'pret',
      'nandos',
    ],
    category: ['dining out', 'dining', 'restaurants', 'restaurant', 'eating out', 'takeout', 'take out', 'takeaway'],
  },
  {
    payee: [
      'grocery',
      'groceries',
      'supermarket',
      'supermarkt',
      'market',
      'mart',
      'aldi',
      'lidl',
      'tesco',
      'sainsburys',
      'asda',
      'morrisons',
      'waitrose',
      'kroger',
      'safeway',
      'publix',
      'costco',
      'whole foods',
      'trader joes',
      'wegmans',
      'albertsons',
      'food lion',
      'instacart',
      'bigbasket',
      'big basket',
      'dmart',
      'carrefour',
      'rewe',
      'edeka',
      'woolworths',
      'coles',
      'loblaws',
      'sobeys',
      'meijer',
      'heb',
      'sprouts',
      'hy vee',
    ],
    category: ['groceries', 'grocery', 'supermarket', '=food', 'food groceries'],
  },
  {
    payee: [
      'uber',
      'lyft',
      'taxi',
      'cab',
      'metro',
      'transit',
      'mta',
      'bart',
      'tfl',
      'train',
      'rail',
      'railway',
      'amtrak',
      'bus',
      'parking',
      'toll',
      'tolls',
      'ola',
      'bolt',
    ],
    category: [
      'transportation',
      'transport',
      'transit',
      'public transit',
      'public transport',
      'taxi',
      'rideshare',
      'commute',
      'parking',
    ],
  },
  {
    payee: [
      'electric',
      'electricity',
      'energy',
      'power',
      'utility',
      'utilities',
      'con edison',
      'edison',
      'sewer',
      'trash',
    ],
    category: ['utilities', 'utility', 'electric', 'electricity', 'energy', 'power'],
  },
  {
    payee: [
      'verizon',
      'at t',
      'att',
      'tmobile',
      't mobile',
      'sprint',
      'comcast',
      'xfinity',
      'spectrum',
      'vodafone',
      'airtel',
      'jio',
      'internet',
      'broadband',
      'wireless',
      'cellular',
      'telecom',
      'ee',
      'o2',
    ],
    category: ['internet', 'phone', 'cellphone', 'cell phone', 'mobile', 'broadband', 'wireless'],
  },
  {
    payee: [
      'netflix',
      'spotify',
      'hulu',
      'hbo',
      'youtube premium',
      'apple music',
      'audible',
      'prime video',
      'paramount',
      'peacock',
      'crunchyroll',
    ],
    category: ['streaming', 'subscriptions', 'subscription', 'music', 'entertainment'],
  },
  {
    payee: [
      'pharmacy',
      'cvs',
      'walgreens',
      'rite aid',
      'clinic',
      'hospital',
      'dental',
      'dentist',
      'doctor',
      'medical',
      'optometrist',
      'optical',
      'urgent care',
      'chemist',
    ],
    category: ['medical', 'health', 'healthcare', 'health care', 'pharmacy', 'doctor', 'dental'],
  },
  {
    payee: ['insurance', 'geico', 'allstate', 'state farm', 'progressive', 'aviva', 'liberty mutual'],
    category: ['insurance'],
  },
  { payee: ['gym', 'fitness', 'yoga', 'crossfit', 'peloton'], category: ['gym', 'fitness'] },
  {
    payee: ['petco', 'petsmart', 'pets at home', 'vet', 'veterinary', 'chewy', 'pet'],
    category: ['pets', 'pet', 'pet care', 'vet'],
  },
  {
    payee: ['home depot', 'lowes', 'ikea', 'hardware', 'b q', 'wayfair', 'menards'],
    category: ['home improvement', 'home maintenance', 'household', 'house', '=home'],
  },
  {
    payee: ['clothing', 'apparel', 'h m', 'zara', 'uniqlo', 'old navy', 'nordstrom', 'primark'],
    category: ['clothing', 'clothes', 'apparel'],
  },
  {
    payee: [
      'airline',
      'airlines',
      'airways',
      'hotel',
      'hotels',
      'airbnb',
      'expedia',
      'booking com',
      'marriott',
      'hilton',
      'hyatt',
      'ryanair',
      'easyjet',
    ],
    category: ['travel', 'vacation', 'holiday', 'holidays', 'trips'],
  },
  {
    payee: ['rent', 'landlord', 'mortgage', 'property management', 'apartments'],
    category: ['rent', 'mortgage', 'rent mortgage', 'housing'],
  },
];

const split = (phrase: string) => phrase.split(' ');

/** The categories a guess may land on: shown, not income, not a card's or debt's (named for their accounts). */
function guessable(lists: GuessLists): Category[] {
  const debt = new Set((lists.groups ?? []).filter((g) => g.debt).map((g) => g.name));
  return lists.categories.filter((c) => !c.income && !debt.has(c.group) && c.group !== 'Credit Card Payments');
}

/**
 * The category to fill in for `name` (the payee typed or picked; `payeeId` its id when it has one), or null when
 * nothing points to one clearly enough. Never income: a guess must not turn money out into money in.
 */
export function guessCategory(name: string, lists: GuessLists, payeeId: string | null = null): CategoryGuess | null {
  const words = nameWords(name);
  if (!words.length) return null;
  const cats = guessable(lists);
  const byId = new Map(cats.map((c) => [c.id, c]));
  const others = lists.payees.flatMap((p) =>
    p.id !== payeeId && p.autoFillCategoryId && byId.has(p.autoFillCategoryId)
      ? [{ ...p, fills: p.autoFillCategoryId }]
      : [],
  );

  // 1. A payee's rename rule matches the name: that payee's category.
  for (const p of others) {
    if (p.rules.some((r) => ruleMatches(r, name))) return { categoryId: p.fills, why: 'rule', like: p.name };
  }

  // 2. Payees with a like name (the same leading words, or one's words begin the other's): their categories, most of them.
  const votes = new Map<string, { n: number; like: string }>();
  let total = 0;
  for (const p of others) {
    const theirs = nameWords(p.name);
    const k = Math.min(2, words.length, theirs.length);
    if (!k || words[0].length < 3) continue;
    if (k === 1 && GENERIC.has(words[0])) continue;
    if (!words.slice(0, k).every((w, i) => w === theirs[i])) continue;
    const id = p.fills;
    const v = votes.get(id) ?? { n: 0, like: p.name };
    v.n++;
    votes.set(id, v);
    total++;
  }
  const best = [...votes.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  if (best && best[1].n / total >= 0.6) return { categoryId: best[0], why: 'similar', like: best[1].like };

  // 3. A word of exactly one category's name is in the payee's: "City Water Dept" → Water.
  const stems = new Set(words.map(stem));
  const named = cats.filter((c) => nameWords(c.name).some((w) => w.length >= 3 && !VAGUE.has(w) && stems.has(stem(w))));
  if (named.length === 1) return { categoryId: named[0].id, why: 'name' };

  // 4. A common word for a kind of spending, where the budget has a category for it.
  for (const kind of KINDS) {
    if (!kind.payee.some((w) => holds(words, split(w)))) continue;
    for (const want of kind.category) {
      const whole = want.startsWith('=');
      const phrase = split(whole ? want.slice(1) : want).map(stem);
      const hit = cats.find((c) => {
        const cw = nameWords(c.name).map(stem);
        return whole ? cw.join(' ') === phrase.join(' ') : holds(cw, phrase);
      });
      if (hit) return { categoryId: hit.id, why: 'keyword' };
    }
  }
  return null;
}

/** The words both screens show for why a category was suggested. */
export function guessReason(g: Pick<CategoryGuess, 'why' | 'like'>): string {
  switch (g.why) {
    case 'rule':
      return `Suggested: ${g.like}’s rename rule matches this payee`;
    case 'similar':
      return `Suggested: like ${g.like}`;
    case 'name':
    case 'keyword':
      return 'Suggested from the payee’s name';
    case 'usual':
      return 'Suggested from the payee’s usual category';
  }
}
