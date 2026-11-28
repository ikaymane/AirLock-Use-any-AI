// Identifier shapes: values that are personal by their form alone, with no label next to them.
// Record numbers ("MED25315002", "BIO-4010357692"), long digit runs (accounts, device serials,
// routing numbers), card-shaped groups that fail Luhn, UUIDs, MAC addresses, GPS pairs, handles.
// Every pattern starts at a word boundary (lookbehind) and has bounded repetitions: linear.
import type { EntityType, Span } from '../../types';

const span = (start: number, end: number, type: EntityType, text: string, confidence: number): Span => ({
  start,
  end,
  type,
  value: text.slice(start, end),
  source: 'rule',
  confidence,
});

/** Standards, versions and product names that look like codes: "ISO27001", "FY2024", "RFC9110". */
const NOT_A_CODE = /^(?:ISO|IEC|EN|RFC|CVE|CWE|ASTM|DIN|IEEE|SHA|MD|UTF|FY|Q[1-4]|H[12]|CY|PCI|SOC|NIST|GDPR|ANSI|BS|NF|UN|ECE|ERC|EIP|BIP|PEP|JSR|ES|ECMA|TLS|SSL|HTTP|IPV|X|V|VER|BUILD|REV|R)$/i;
const YEARISH = /^(?:19|20)\d{2}$/;

// a code: letters/digits with up to 4 inner dashes/underscores, 6-28 characters
const CODE = /(?<![\p{L}\p{N}_.@/#:-])[A-Za-z0-9]{1,24}(?:[-_][A-Za-z0-9]{1,16}){0,4}(?![\p{L}\p{N}_@]|[.:/-][\p{L}\p{N}])/gu;

function codeOk(v: string): boolean {
  if (v.length < 6 || v.length > 28) return false;
  const digits = (v.match(/\d/g) ?? []).length;
  const letters = (v.match(/[A-Za-z]/g) ?? []).length;
  if (!letters || !digits) return false;
  const head = v.match(/^[A-Za-z]+/)?.[0] ?? '';
  if (head && NOT_A_CODE.test(head) && digits <= 6) return false;
  // hashes and short commit ids: lowercase hex only
  if (/^[0-9a-f]+$/.test(v) && (v.length === 7 || v.length === 8 || v.length >= 20)) return false;
  // a word plus a number ("python311", "windows10", "covid19") is the handle rule's business
  if (/^[a-z]{3,}\d{1,4}$/.test(v)) return false;
  // "MRN-293104", "EMP730359", "BIO-4010357692": a short upper-case prefix and 4+ digits
  // (not a standard or a period: "ISO27001", "FY2024"; not a word and a year: "AB2024")
  if (/^[A-Z]{1,6}[-_]?[A-Z]?\d{4,14}$/.test(v)) return !NOT_A_CODE.test(head) && !YEARISH.test(v.replace(/^\D+/, ''));
  // otherwise: 5+ digits mixed with letters ("MED25315002", "73LG07456", "1804SFN3B25PDUDGY")
  if (digits < 5) return false;
  // "v1.2.3-beta2024"-like strings never get here (dots excluded); plain words with a long number
  // tail are allowed: "Order12345678" is still an identifier
  return true;
}

// 9-19 digits on their own: account, routing, device (IMEI), national numbers. Not part of a decimal,
// an amount, a phone written with separators, or a longer run.
const DIGIT_RUN = /(?<![\p{L}\p{N}_.,$€£¥₹+\/-])\d{9,19}(?![\p{L}\p{N}_]|[.,]\d)/gu;
const CURRENCY_AFTER = /^\s?(?:€|\$|£|EUR|USD|GBP|MAD|DH|dhs|CHF|CAD|AUD|INR|JPY|euros?|dollars?)\b/i;

// card-shaped groups, Luhn or not: 4-4-4-1..4 and the Amex 4-6-4/5 layout
const CARD_SHAPE = /(?<![\p{N}-])(?:\d{4}([ -])\d{4}\1\d{4}\1\d{1,4}|\d{4}([ -])\d{6}\2\d{4,5})(?![\p{N}]|-\d)/gu;

const UUID = /(?<![\p{L}\p{N}-])[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?![\p{L}\p{N}-])/gu;
const MAC = /(?<![\p{L}\p{N}:-])[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}(?![\p{L}\p{N}:-])/gu;

// "40.7128 N, 74.0060 W", "34.0825, -118.3249", "(6.7180345, 62.699012)", "[45.67465, 4.932]"
const LATLNG =
  /(?<![\p{L}\p{N}.-])([-+]?\d{1,3}\.\d{2,8})[ \t]?°?[ \t]?([NS])?[ \t]{0,2}[,;][ \t]{0,2}([-+]?\d{1,3}\.\d{1,8})[ \t]?°?[ \t]?([EW])?(?![\p{L}\p{N}]|\.\d)/gu;
const GEO_CONTEXT = /(?:lat|long|lng|coord|gps|geo|location|localisation|position|located|située?|map|°)[^\n]{0,40}$/i;

function latLng(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(LATLNG)) {
    const lat = Math.abs(parseFloat(m[1]));
    const lon = Math.abs(parseFloat(m[3]));
    if (lat > 90 || lon > 180) continue;
    const decimals = Math.min(m[1].split('.')[1].length, m[3].split('.')[1].length);
    const hemis = !!(m[2] || m[4]);
    const before = text.slice(Math.max(0, m.index! - 48), m.index!);
    const bracketed = /[([]\s*$/.test(before) && /^\s*[)\]]/.test(text.slice(m.index! + m[0].length, m.index! + m[0].length + 3));
    // number pairs ("0.25, 0.50", exchange rates "1.4389, 1.4526") are not places: a hemisphere, a geo
    // word before, brackets, 5+ decimals, or 4+ decimals with a sign or a value past 30
    const signed = /-/.test(m[1] + m[3]) || lat > 30 || lon > 30;
    if (!(hemis || GEO_CONTEXT.test(before) || (bracketed && decimals >= 3) || decimals >= 5 || (decimals >= 4 && signed))) continue;
    out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.8));
  }
  return out;
}

/** Words that take a version or model number: "windows10", "python311", "covid19" are not people. */
const TECH =
  /^(?:covid|sars|windows|win|office|python|py|java|node|php|perl|ruby|ios|android|ubuntu|debian|fedora|centos|rhel|macos|osx|iphone|ipad|pixel|galaxy|note|xbox|playstation|ps|switch|wii|rtx|gtx|gt|rx|radeon|ryzen|core|intel|amd|arm|aarch|armv|x86|amd64|sha|md|utf|ucs|ipv|http|html|css|es|ecma|gpt|claude|gemini|llama|mistral|bert|t5|resnet|yolo|vgg|mp|h|av|vp|aac|flac|jpeg|png|webp|usb|hdmi|ddr|pcie|wifi|bluetooth|lte|nr|dvb|base|int|uint|float|double|long|char|byte|word|qword|utf|latin|cp|iso|ansi|win|dos|posix|unix|linux|kernel|gcc|clang|llvm|msvc|vs|vscode|sql|mysql|postgres|postgresql|oracle|redis|mongo|kafka|spark|hadoop|react|vue|angular|next|nuxt|vite|webpack|babel|ts|typescript|js|ecmascript|dotnet|net|asp|cuda|opencl|vulkan|directx|dx|opengl|gl|metal|unity|unreal|godot|minecraft|fifa|nba|pes|cod|gta|halo|doom|quake|tekken|street|mortal|top|vision|agenda|horizon|industry|web|level|layer|phase|stage|step|round|version|release|build|patch|update|sprint|quarter|year|week|day|month|room|floor|gate|platform|terminal|route|line|bus|train|flight|seat|table|item|page|chapter|section|figure|fig|tab|slide|test|case|sample|demo|beta|alpha|rc|lts|pro|max|ultra|plus|mini|lite|air|series|model|type|class|grade|tier|size|zone|area|region|district|sector|block|lot|unit|apt|suite|box|bin|pin|code|key|port|vlan|team|group|squad|batch|cohort|lab|labs)$/i;

// handles: "vaughn60", "tw_erica551", "Janice2001", "92sasiwimon.beshay", "@marco_77"
const HANDLE_DIGITS = /(?<![\p{L}\p{N}_.@\/#-])\p{L}[\p{L}_.]{2,30}?\d{2,4}(?![\p{L}\p{N}_@]|[.\/-]\p{L}|\()/gu;
const HANDLE_LEADING = /(?<![\p{L}\p{N}_.@\/#-])\d{2,4}\p{Ll}{3,20}[._]\p{Ll}{2,20}(?![\p{L}\p{N}_@]|[.\/-]\p{L}|\()/gu;
const AT_HANDLE = /(?<![\p{L}\p{N}_.@\/])@[A-Za-z][A-Za-z0-9_.]{2,29}(?![A-Za-z0-9_@\/]|\.[A-Za-z])/gu;
const NOT_AT_HANDLE = /^@(?:media|import|charset|font-face|keyframes|supports|page|layer|tailwind|apply|screen|container|property|namespace|document|viewport|param|params|returns?|throws?|type|typedef|template|override|deprecated|author|since|see|link|example|todo|fixme|interface|end|implementation|protocol|synthesize|dynamic|class|selector|objc|autoreleasepool|available|escaping|objc|state|binding|published|observed|environment|main|discardable|inlinable|testable|frozen|ts-ignore|ts-expect-error|jsx|vite|vitejs|types|babel|angular|nestjs|nuxt|vue|svelte|tanstack|remix|prisma|everyone|here|channel|all|admin|team|support|mention|component|injectable|input|output|viewchild|hostlistener|entity|column|get|post|put|delete|patch|controller|module|test|beforeeach|aftereach|transactional|autowired|bean|service|repository|value|data|getter|setter|builder|slf4j|nonnull|nullable|suppresswarnings|functionalinterface|safevarargs|inheritdoc|internal|private|public|protected|static|readonly|abstract|async|await|yield|import|export|default|extends|implements|use|include|mixin|extend|if|else|each|for|while|function|return|debug|warn|error|content|at-root|forward|python|staticmethod|classmethod|property|dataclass|pytest|app|router|api|retry|lru_cache|cache|wraps|contextmanager)$/i;

function handles(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(HANDLE_DIGITS)) {
    const v = m[0];
    const letters = v.replace(/[\d_.]+$/, '').replace(/[._].*$/, '');
    // upper-case letters + digits ("RFC9110", "ABC1234") are codes: the code rule decides
    if (v.length < 7 || TECH.test(letters) || /\.$/.test(v) || /^[A-Z]+$/.test(letters)) continue;
    // a code reference ("user_id2 = …", "obj.prop12") is not a person's handle
    const after = text.slice(m.index! + v.length, m.index! + v.length + 3);
    if (/^\s*[=(\[{]/.test(after) || /[._]{2}/.test(v)) continue;
    // "Report2024", "Q3results2025": a word and a year is not a handle
    if (/^\p{Lu}\p{Ll}+(?:19|20)\d{2}$/u.test(v) && TECH.test(letters)) continue;
    out.push(span(m.index!, m.index! + v.length, 'ID', text, 0.7));
  }
  for (const m of text.matchAll(HANDLE_LEADING)) out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.7));
  for (const m of text.matchAll(AT_HANDLE)) {
    const v = m[0].replace(/\.$/, '');
    if (NOT_AT_HANDLE.test(v)) continue;
    out.push(span(m.index!, m.index! + v.length, 'ID', text, 0.7));
  }
  return out;
}

export function detectShapes(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(CODE)) if (codeOk(m[0])) out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.75));
  for (const m of text.matchAll(DIGIT_RUN)) {
    if (CURRENCY_AFTER.test(text.slice(m.index! + m[0].length, m.index! + m[0].length + 9))) continue;
    out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.7));
  }
  for (const m of text.matchAll(CARD_SHAPE)) out.push(span(m.index!, m.index! + m[0].length, 'CARD', text, 0.75));
  for (const m of text.matchAll(UUID)) out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.8));
  for (const m of text.matchAll(MAC)) out.push(span(m.index!, m.index! + m[0].length, 'ID', text, 0.8));
  out.push(...latLng(text), ...handles(text));
  return out;
}
