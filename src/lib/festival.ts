/**
 * 27 Dec: which festival an offer is for, so its card gets matching decorations.
 * The offer name wins (English, Hindi, Hinglish words); otherwise the offer's start date.
 */
export type Festival =
  | "diwali"
  | "holi"
  | "newyear"
  | "christmas"
  | "eid"
  | "rakhi"
  | "independence"
  | "republic"
  | "navratri"
  | "ganesh"
  | "sankranti";

const WORDS: [Festival, RegExp][] = [
  ["diwali", /diwali|deepawali|deepavali|दिवाली|दीपावली|dhanteras|धनतेरस/i],
  ["holi", /holi|होली|rang/i],
  ["newyear", /new\s*year|naya\s*saal|नया\s*साल|नववर्ष|\b20\d\d\b/i],
  ["christmas", /christmas|x-?mas|क्रिसमस|santa/i],
  ["eid", /eid|ईद|ramadan|ramzan|रमज़ान|bakrid/i],
  ["rakhi", /rakhi|raksha|राखी|रक्षा/i],
  ["independence", /independence|15\s*aug|swatantr|स्वतंत्रता|आज़ादी|azadi/i],
  ["republic", /republic|26\s*jan|gantantra|गणतंत्र/i],
  ["navratri", /navratri|navaratri|नवरात्रि|durga|दुर्गा|dussehra|dasara|दशहरा/i],
  ["ganesh", /ganesh|ganpati|गणेश|गणपति/i],
  ["sankranti", /sankranti|संक्रांति|lohri|लोहड़ी|pongal|uttarayan|kite|patang/i],
];

/** Rough windows (MM-DD) used only when the name doesn't say. */
const WINDOWS: [Festival, string, string][] = [
  ["newyear", "12-27", "12-31"],
  ["newyear", "01-01", "01-07"],
  ["sankranti", "01-10", "01-16"],
  ["republic", "01-20", "01-27"],
  ["independence", "08-10", "08-16"],
  ["christmas", "12-18", "12-26"],
];

export function detectFestival(name: string, startDate?: string | null): Festival | null {
  for (const [f, re] of WORDS) if (re.test(name)) return f;
  const md = startDate?.slice(5, 10);
  if (!md) return null;
  for (const [f, from, to] of WINDOWS) if (md >= from && md <= to) return f;
  return null;
}
