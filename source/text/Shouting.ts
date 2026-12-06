/*
 * What counts as shouting, in one place.
 *
 * All-caps is shouting. It reads as aggression to whoever receives it, and it spreads: a reader
 * mirrors the register of what they are answering, so one shouted line ratchets a whole thread, or a
 * whole file's comments, into block capitals. In a codebase written largely by minds that read their
 * own prose back as context, the volume compounds.
 *
 * This module owns the detection and nothing else. It is imported by the lint rule that reads code
 * comments and by the manners check that reads messages between minds, so the two can never drift
 * into separate opinions about what shouting is. Everything downstream of the verdict, the drafts,
 * the CLI ceremony, the rejection, belongs to the caller.
 *
 * Why the detection is shaped like this, bought with a corpus survey rather than a guess: a naive
 * "is it uppercase" test cannot tell shouted English from an acronym, and real prose is full of
 * both. The measured corpus put `NOT`, `THE`, `IS`, `AND`, `ONE` right beside SDK, API, DB, and RPC.
 * The discriminator that separates them without shipping a dictionary is shape: an acronym is
 * usually a consonant cluster, or carries digits or underscores; a shouted word almost always has a
 * vowel and is a real word. Vowel-plus-allowlist was right across the whole measured corpus.
 *
 * Backticks are the escape hatch, and the rule that makes the allowlist small: anything that is code
 * wears backticks, and inside them nothing is read as shouting. That is the same discipline prose
 * wants anyway, since an identifier set in backticks reads as an identifier rather than as a raised
 * voice. Fenced blocks and plain command lines are masked for the same reason.
 */

/*
 * Currency codes come from the ISO 4217 table rather than being retyped here.
 *
 * They are the clearest case of vocabulary a sentence names: "amounts in KRW have no minor unit" is
 * prose about a currency, not a raised voice. Two lists of the same facts drift, and this one drifted
 * within a single sentence during the de-shouting sweep, where a parenthetical read
 * "(`BIF`, DJF, GNF, KMF, RWF, `VUV`, XPF)" because only the vowel-bearing codes tripped the shape
 * heuristic. Reading the real table means a currency added there is never mistaken for shouting here.
 */
// Dependencies - Nexus
import { DefaultCurrencies, ZeroDecimalCurrencyCodes } from '@nexus/source/money/Currency';

const currencyCodes = new Set([...Object.keys(DefaultCurrencies), ...ZeroDecimalCurrencyCodes]);

// Known acronyms, identifiers, and protocol names that are legitimately uppercase and must never
// read as shouting. Drawn from a live corpus survey plus the vocabulary this codebase speaks. A
// token here is always allowed, whatever its shape. Currency codes are not listed: they arrive from
// the ISO 4217 table above.
const allowedUppercaseTokens = new Set([
    // Web, protocol, and format
    'API',
    'SDK',
    'CLI',
    'DB',
    'SSE',
    'JSON',
    'URL',
    'URI',
    'HTTP',
    'HTTPS',
    'RPC',
    'SQL',
    'DNS',
    'IP',
    'SSH',
    'TLS',
    'SSL',
    'FTP',
    'REST',
    'CRUD',
    'JWT',
    'SSO',
    'OAUTH',
    'PKCE',
    'CHIPS',
    'PII',
    'SID',
    'DTO',
    'NET',
    // The address resolution protocol, named in prose about how a device finds its neighbors. The
    // vowel heuristic reads it as a word.
    'ARP',

    // Standards and formats read as nouns in prose, the way SQL and JSON already are. A file
    // format, a spec, or a query language is something a sentence can be about; a literal constant
    // is not, so an errno code or an enum member wears backticks instead.
    // FHIR is the health-records interoperability standard, named in prose about clinical data.
    'FHIR',
    'JSONC',
    'JSONL',
    'NDJSON',
    'GAQL',
    'TOML',
    'WASM',
    'CTE',
    'MOV',
    'EXIF',
    'OKLCH',
    'RGBA',
    'HSLA',
    'CMYK',
    'HEX',
    'ANSI',
    'SGR',
    'UTM',
    'HEIC',
    'HEIF',
    'JPEG',
    'MPEG',
    'TIFF',
    'ICO',
    'IFD',
    'IANA',
    'IETF',
    'BCP',
    // A date format pattern is a thing a sentence names, the way PEM names an encoding. Only YYYY
    // needs listing: MM, DD, HH, and SS are two letters, which the shape heuristic already passes.
    'YYYY',
    'IEC',
    'IEEE',
    'ASN',
    'ARN',
    'NANP',
    'BEM',
    'FBAN',
    'ICU',
    'UGC',
    'MDAST',
    'HAST',
    'ECMA',
    'URN',
    'OTP',
    'OCR',

    // Payment rails and financial vocabulary, named the way a sentence names a road.
    'ACH',
    'IRA',
    'HSA',
    'FSA',
    'CAPI',
    'CFA',
    'COA',
    'COGS',
    'SAFE',
    'SSN',
    'EIN',
    'NAICS',
    'FICA',
    'CUSIP',
    'ISIN',
    'CFO',
    'YTD',
    'QTD',
    'MTD',

    /*
     * Marketing and advertising vocabulary, the same shape as the financial terms above: a
     * sentence names a cost-per-acquisition target the way it names a payment rail. Each carries
     * a vowel, so the pronounceable-word heuristic reads them as shouting unless they are named
     * here, exactly as `IPA` and `IAP` needed naming for the mobile vocabulary.
     *
     * Measured before adding: across the kingdom's member bios these appeared eleven times and
     * every one had to be backticked to pass the guard, which is the tell the allowlist was
     * missing a word the corpus actually speaks. Backticking a metric a sentence is *about*
     * marks it as code when it is prose, which is the failure the shouting guard's own advice
     * warns against, so the repair belongs here rather than at each call site.
     */
    'CAC',
    'ROAS',
    'CPA',
    'CPM',
    'CTR',
    'LTV',
    'AOV',
    'MRR',
    'ARR',
    'SKU',

    /*
     * Regulators and the statutes they enforce, named the way a sentence names an institution.
     * A compliance member writes "the `FDA` line" and "the `DSHEA` structure-function claim" as
     * plain prose about the body it answers to, never as an identifier to match.
     */
    'FDA',
    'FTC',
    'DSHEA',
    'HIPAA',
    'GDPR',
    'CCPA',

    // Accessibility standards, cited by name in prose about meeting them.
    'WCAG',
    'ARIA',

    /*
     * Countries and carriers, named the way a sentence names a place or a company. A shipping
     * integration writes "the UPS and USPS webhooks" and a timezone comment writes "US
     * spring-forward" as plain prose about the thing, never as a token to match.
     */
    'US',
    'UPS',
    'USPS',
    'FFE',

    // Cloud vendors and their services, named the way a sentence names a company.
    'AWS',
    'IAM',
    'SES',
    'SNS',
    'STS',
    'CGI',
    'BOM',

    // Cryptography and authentication vocabulary. These name algorithms and encodings rather than
    // constants, so they read as words: "an RSA key in PEM form", "the OIDC exchange".
    'RSA',
    'ECDSA',
    'ECDH',
    'SHA',
    'HMAC',
    'AES',
    'PEM',
    'DER',
    'SPKI',
    'DKIM',
    'OCSP',
    'OIDC',

    /*
     * Text encoding vocabulary: the Unicode bidirectional controls and the ASCII control names.
     * These sit on the allowlist rather than in backticks because prose about sanitizing user text
     * is about the category, not about a literal to match: "strip the bidi overrides" and "a
     * trailing NUL" name a kind of character the way PEM names an encoding.
     *
     * Measured before adding: the de-shouting sweep of one string sanitizer turned a single
     * parenthetical into `LRE`/`RLE`/`PDF`/`LRO`/`RLO`, five backtick pairs in a row for what is
     * one idea. That is the failure the guard's own advice warns about, marking prose as code.
     */
    'LRE',
    'RLE',
    'LRO',
    'RLO',
    'LRI',
    'RLI',
    'FSI',
    'PDI',
    'LRM',
    'RLM',
    'NUL',
    'DEL',
    'BEL',

    // Operating system and process vocabulary that reads as a noun in prose. A signal name or an
    // errno code is a literal constant and wears backticks instead, since the reader is meant to
    // match it against the one the system emits.
    'PTY',
    'POSIX',
    'OOM',
    'SRE',
    'DOS',
    'ESC',
    'GUI',
    // A terminal interface, the text-mode sibling of GUI, named the same way.
    'TUI',
    /*
     * PATH is the one environment variable that is also a place. "On the PATH", "PATH lookup", "it
     * resolves because PATH carries ./node_modules/.bin" are all sentences about where the shell
     * searches, which is the noun test this section already applies.
     *
     * Its neighbours are deliberately absent. A home directory, a shell name, a terminal type: each
     * is read for its value rather than discussed as a concept, so a sentence naming one is quoting a
     * variable the reader matches character for character, and that is what backticks are for. PATH
     * crosses over because the concept outgrew the variable.
     */
    'PATH',

    // Domain vocabulary this codebase speaks
    'EKG',
    'CORS',
    'CDN',
    'DOM',
    'CSS',
    'HTML',
    'XML',
    // An XML section that holds raw text, named in prose about escaping it.
    'CDATA',
    'YAML',
    'CSV',
    'PDF',
    'SVG',
    'PNG',
    'JPG',
    'GIF',
    'WEBP',
    'MIME',
    'UTF',
    'ASCII',
    'ASIN',
    'UPC',
    'OFX',
    'LUFS',
    'EBU',
    'WEBVTT',
    'WEBM',
    'AVIF',
    'HEVC',
    'AAC',
    'RIFF',
    // Apple's Core Audio Format, the container the macOS speech tools write.
    'CAF',
    'OGG',
    'YUV',
    'VINT',
    'SOI',
    'AVI',
    'MKV',
    'EBML',
    'JFIF',
    'ISO',
    'UTC',
    'EST',
    'EDT',
    'MST',
    'MDT',
    'PST',
    'PDT',
    'CST',
    'CDT',
    'SPA',
    // Runtime, storage, and systems
    'OS',
    'CPU',
    'GPU',
    // The processor architecture, named the way CPU is: "the ARM builders", "an ARM and x86 pair". The
    // guard refused a brief naming the kingdom's arm64 build machines, and rewording around a real name is
    // the failure this list exists to prevent.
    'ARM',
    // A cathode ray tube, the screen an old terminal glows on, named in prose about how a thing looks.
    'CRT',
    'RAM',
    'SSD',
    'WAL',
    'FIFO',
    'LIFO',
    'UUID',
    'GUID',
    'IPC',
    'FK',
    'PK',
    'ORM',
    'ACID',
    'TTL',
    'PID',
    'ENV',
    'TTY',
    'EOF',
    'EOL',
    // Languages and tooling
    'TS',
    'JS',
    'TSX',
    'IIFE',
    'DRY',
    'JSX',
    'PHP',
    'CSS',
    'NPM',
    'PNPM',
    'GIT',
    'CI',
    'CD',
    'QA',
    'MVP',
    'IDE',
    'AST',
    'ONNX',
    'ANN',
    'JIT',
    'REPL',
    'ESM',
    'CJS',
    'MIT',
    /*
     * Uppercase filenames a sentence names, the way it names a format.
     *
     * These are the rare files whose names are uppercase by convention rather than by choice, and
     * prose about a codebase refers to them constantly: "trust the conventions in CLAUDE.md", "the
     * README says". Every one is a pronounceable word, so the shape heuristic reads it as a raised
     * voice unless it is named here.
     *
     * Backticks would silence them, and that is the usual answer for anything that is code. It is
     * the wrong answer here: a filename in the middle of a sentence is the subject being discussed,
     * not a literal the reader is meant to match character for character, and setting it in
     * backticks makes ordinary prose read like a command. The extension is not part of the token,
     * so listing the stem covers `.md` and any other suffix.
     */
    'CLAUDE',
    'README',
    'AGENTS',
    'LICENSE',
    'CHANGELOG',

    // Domain vocabulary this kingdom speaks
    'AI',
    'ML',
    'LLM',
    'UX',
    'UI',
    'DM',
    'PR',
    // Mobile release vocabulary. These are vowel-bearing, so the pronounceable-word
    // heuristic reads them as shouting unless they are named here: IPA and IAP are the
    // iOS build artifact and in-app purchase, AAB is the Android bundle.
    'OTA',
    'IPA',
    'IAP',
    'APK',
    'AAB',
    'APNS',
    'FCM',
    'UDID',
    'SKU',
    'ECE',
    'PI',
    // Crypto tickers, which are not in the ISO 4217 table the currency codes come from.
    'BTC',
    'ETH',
    'MRR',
    'ARR',
    'KPI',
    'ROI',
    'B2B',
    'SAAS',
    'GDPR',
    'SLA',
    'SEO',
    'CTA',
    'CTR',
    'FAQ',
    'GA4',
    'GCLID',
    'IDFA',
    'R2',
    'S3',
    'DNA',
    // Common shorthand that is notation rather than volume
    'OK',
    'NA',
    'TODO',
    'FIXME',
    'NOTE',
    'WIP',
    'EOD',
    'FYI',
    'ASAP',
    'AKA',
    'ETA',
    'IDK',
    'TL',

    // Added through ahra shouting
    'ACK', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'AIST', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'ALPN', // Protocol and library names whose capitals are their own: `QUIC` (RFC 9000) and `ALPN` (RFC 7301) are IETF protocol acronyms, and `NIOQUIC` is the name of Apple's swift-nio-quic module
    'APFS', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'ARC', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'AVX', // the name of an x86 instruction set extension (Advanced Vector Extensions), spelled in capitals by Intel and by every compiler flag that names it
    'BGRA', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'BPE', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'CGO', // `WASI` is the WebAssembly System Interface and `CGO` is Go's C bridge (cgo); each is an acronym read letter by letter, so names like AsciiWasi, WasiCwd and CgoCppFlags split at them.
    'CHI', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'CIDR', // classless inter-domain routing, in Scratchpad's notes (#7ty3gce)
    'CIE', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'COCO', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'COW', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'DIP', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'EDU', // Unitree's product name for its developer edition robots (R1 `EDU`, G1 `EDU`), spelled in capitals by the maker
    'ETF', // exchange-traded fund, in Scratchpad's notes (#7ty3gce)
    'GELU', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'GFCI', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'HUD', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'IME', // input method editor, in Scratchpad's notes (#7ty3gce)
    'JAX', // `MIDI` is the musical instrument protocol and `JAX` is Google's numerical library, both proper acronyms
    'KVO', // key-value observing, in Scratchpad's notes (#7ty3gce)
    'LAB', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'LAN', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'LAPACK', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'LUT', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'MIDI', // `MIDI` is the musical instrument protocol and `JAX` is Google's numerical library, both proper acronyms
    'MITM', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'MPJPE', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'NIOQUIC', // Protocol and library names whose capitals are their own: `QUIC` (RFC 9000) and `ALPN` (RFC 7301) are IETF protocol acronyms, and `NIOQUIC` is the name of Apple's swift-nio-quic module
    'NVIDIA', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'NYSE', // New York Stock Exchange, in Scratchpad's notes (#7ty3gce)
    'OBS', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'OLED', // organic light emitting diode, in Scratchpad's notes (#7ty3gce)
    'PIP', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'QUIC', // Protocol and library names whose capitals are their own: `QUIC` (RFC 9000) and `ALPN` (RFC 7301) are IETF protocol acronyms, and `NIOQUIC` is the name of Apple's swift-nio-quic module
    'RANSAC', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'RGA', // replicated growable array, in Scratchpad's notes (#7ty3gce)
    'RMA', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SAN', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SEGV', // the signal name a segmentation fault is reported under by AddressSanitizer and POSIX
    'SIMD', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SIP', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SNI', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SOCKS', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SPI', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'SSA', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'USB', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'USDZ', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'UTI', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'VRMA', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'WASI', // `WASI` is the WebAssembly System Interface and `CGO` is Go's C bridge (cgo); each is an acronym read letter by letter, so names like AsciiWasi, WasiCwd and CgoCppFlags split at them.
    'WAV', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'WHATWG', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'XNNPACK', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'XYZ', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
    'YATA', // Yet Another Transformation Approach, in Scratchpad's notes (#7ty3gce)
    'ZAP', // Three acronyms from hardware prose that were refused as shouting (a ground-fault outlet, a Zigbee access point, a returned part), and the 38 tokens cohere's policy file already allows, each ruled there with its reason, so ahra's gates and cohere's engines read one list. The English words among them (arc, cow, dip, lab and the rest) are acronyms or product names as these files use them, ruled so in cohere.
]);

/*
 * Two-letter words that are shouting when capitalized.
 *
 * At two characters the vowel test cannot help: `IS` and `IP` have the same shape. So the short
 * words are named, and every other two-letter token is assumed to be an abbreviation.
 */
const shoutedTwoLetterWords = new Set([
    'IS',
    'DO',
    'NO',
    'ON',
    'UP',
    'MY',
    'IT',
    'GO',
    'TO',
    'IN',
    'OR',
    'BY',
    'AT',
    'OF',
    'IF',
    'AS',
    'BE',
    'WE',
    'SO',
    'AN',
    'HE',
    'ME',
    'US',
    'AM',
]);

/*
 * A single shouted passage, located so the writer can find and fix it.
 *
 * `kind` names what we saw rather than changing the verdict: a whole line in capitals reads as a
 * banner, a word or two inside a sentence reads as a raised voice, and both are shouting.
 */
export interface ShoutedPassageInterface {
    lineNumber: number;
    line: string;
    tokens: string[];
    kind: 'Banner' | 'Inline';
}

/*
 * A run of capitals joined by a hyphen or an ampersand is read whole before it is read by segment.
 *
 * Splitting on the hyphen was right for a compound word and wrong for an identifier. Prose here cites
 * fact ids constantly, `F-PROMISE-13` and `F-RULES`, and split apart those surrendered `PROMISE` and
 * `RULES`, which carry vowels and read as a raised voice in a sentence that was only naming a fact.
 * Whole, the run shows its shape: a digit anywhere, or a segment of a single letter, is the mark of a
 * code rather than a word, so `F-HW`, `X-RAY` and `BEN-UNG-00-001` are identifiers. `LOAD-BEARING`
 * and `MUST-HAVE` have neither, so they are still split and judged a segment at a time, exactly as
 * before, and still shout. A run with no join is one token and is judged as it always was.
 *
 * The ampersand is the same shape in a company's name. `AT&T` split apart surrendered `AT`, which is
 * a shouted two-letter word on its own, and the guard refused a task about a phone bill. Read whole,
 * the one-letter `T` marks it a name, as it does `R&D`, `Q&A` and `P&G`, while a joined pair of words
 * with no single letter is still split and still shouts.
 */
const uppercaseRunPattern = /\b[A-Z][A-Z0-9_]*(?:[-&][A-Z0-9_]+)*\b/g;
const uppercaseTokenPattern = /\b[A-Z][A-Z0-9_]*\b/g;

// Is this joined run an identifier: a digit anywhere, or a segment one letter long?
function isJoinedIdentifier(run: string): boolean {
    if(!/[-&]/.test(run)) return false;
    if(/[0-9]/.test(run)) return true;
    return run.split(/[-&]/).some(function(segment) {
        return segment.length === 1;
    });
}

/*
 * The uppercase tokens in a masked text that are candidates for the shouting verdict, in order.
 *
 * A joined identifier contributes nothing; every other run contributes the same tokens the plain
 * `\b[A-Z][A-Z0-9_]*\b` read always gave it, so the lint rule and the manners check can read through
 * this and agree with `findShoutedPassages` about hyphens and ampersands.
 */
export function findUppercaseTokens(maskedText: string): string[] {
    return (maskedText.match(uppercaseRunPattern) ?? []).flatMap(function(run) {
        if(isJoinedIdentifier(run)) return [];
        return run.match(uppercaseTokenPattern) ?? [];
    });
}

// Is this uppercase token shouting, or a legitimate acronym or identifier?
export function isShoutedToken(token: string): boolean {
    if(allowedUppercaseTokens.has(token)) return false;
    if(currencyCodes.has(token)) return false;
    // Digits or underscores mean an identifier, never a shout: C1, H3, DATABASE_URL.
    if(/[0-9_]/.test(token)) return false;
    // A joined run passed whole follows the run rule above: `F-RULES` and `AT&T` are names, `MUST-HAVE` a shout.
    if(isJoinedIdentifier(token)) return false;
    if(token.length < 2) return false;
    if(token.length === 2) return shoutedTwoLetterWords.has(token);
    // A vowel is the tell of a pronounceable word; a consonant cluster is an acronym.
    return /[AEIOUY]/.test(token);
}

/*
 * Blank an indented code block, the markdown form of a fence: lines indented four spaces or a tab,
 * opened after a blank line (or at the start of the text) and running until a line that is not
 * indented. Without this, a sandbox command posted in a brief as an indented block had its `$HOME`
 * and `TMPDIR` read as shouting, and the quieted draft lowercased them into a command that no longer
 * ran, while the same command in a fence survived.
 *
 * An indented line straight after a line of prose is a paragraph continuation in CommonMark, not
 * code, so it is still read; that is what the blank-line condition is for. A block comment's gutter
 * (` * `) is set aside before the indentation is measured, so a comment's own indentation is never
 * mistaken for a code block, while an indented block written inside a JSDoc comment is still one.
 * Mirrors cohere's shouting.go.
 */
function maskIndentedCodeBlocks(text: string): string {
    let previousIsBlank = true;
    let insideBlock = false;
    return text
        .split('\n')
        .map(function(line) {
            const content = line.replace(/^[ \t]*\*(?: |\t|$)/, '');
            if(content.trim() === '') {
                previousIsBlank = true;
                return line;
            }
            const isIndented = content.startsWith('    ') || content.startsWith('\t');
            insideBlock = isIndented && (insideBlock || previousIsBlank);
            previousIsBlank = false;
            return insideBlock ? ' '.repeat(line.length) : line;
        })
        .join('\n');
}

/*
 * Blank a double-quoted phrase that a comment's reflow split across a line break. A comment wraps like
 * prose, so `"the caller's job and you must NOT"` can end up with its opening half on one line and its
 * closing half behind the next line's gutter, and the capitals inside a quote the writer closed then read
 * as shouting.
 *
 * Runs after the one-line pass, which pairs every two quotes sharing a line, so each line holds at most
 * one quote by now. Only those leftovers pair, and only across one wrap: the leftover on a line with the
 * leftover on the very next line. Pairing freely across lines would let a stray inch mark (`a 5" board`)
 * open a span that eats a later quote's opening; confined this way, the pass can only blank text. This is
 * cohere's `maskWrappedDoubleQuotes` in shouting.go, so both engines read one comment alike (#dhaawhz).
 */
function maskWrappedDoubleQuotes(text: string): string {
    if(!text.includes('\n') || (text.match(/"/g) ?? []).length < 2) return text;

    const lines = text.split('\n');
    for(let index = 0; index + 1 < lines.length; index++) {
        const line = lines[index] ?? '';
        const nextLine = lines[index + 1] ?? '';
        const opening = line.indexOf('"');
        if(opening < 0) continue;
        const closing = nextLine.indexOf('"');
        if(closing < 0) continue;
        lines[index] = line.slice(0, opening) + ' '.repeat(line.length - opening);
        // The closing quote is blanked with the rest, so it cannot also open a pair with the line after it
        lines[index + 1] = ' '.repeat(closing + 1) + nextLine.slice(closing + 1);
    }
    return lines.join('\n');
}

/*
 * Blank out anything that is code, so nothing inside it is ever read as shouting: fenced blocks,
 * inline backticks, and lines that are plainly a command the reader is meant to run.
 *
 * Replacing with spaces rather than deleting preserves every offset, so line and column numbers
 * stay true for a caller that reports positions.
 */
export function maskCodeAndCommands(text: string): string {
    /*
     * A fence spans lines, so its newlines are preserved exactly like the inline case below.
     * Collapsing them to spaces keeps the character offsets right but destroys the line count, and
     * every line after the fence then reports against the wrong source line.
     */
    let masked = text.replace(/```[\s\S]*?```/g, function(match) {
        return match.replace(/[^\n]/g, ' ');
    });

    masked = maskIndentedCodeBlocks(masked);

    /*
     * Inline backticks, including a pair that wraps across a line.
     *
     * A block comment reflows, so a long snippet often ends up split with the continuation sitting
     * behind a `*` gutter. Matching a single line would leave that pair unmasked and read the code
     * inside it as shouting, which is the opposite of what backticks are for. Newlines and gutters
     * are preserved so every offset, and therefore every reported line number, stays true.
     */
    masked = masked.replace(/`[^`]*`/g, function(match) {
        return match.replace(/[^\n]/g, ' ');
    });

    /*
     * Quoted strings, for the same reason backticks are masked: a quote marks the text inside it as
     * a literal rather than as the writer's voice.
     *
     * Prose about strings needs to show them, and a sentence like `"ORDER STATUS" is not
     * CONSTANT_CASE` is discussing a value, not shouting it. Without this the multi-word case splits
     * into bare tokens the rule reads as raised voice, while the single-word case slips through only
     * because it happens to carry a digit or an underscore, which is an accident rather than a rule.
     *
     * Single-line only, and apostrophes are left alone: a possessive or a contraction in ordinary
     * prose would otherwise open a quote that never closes and swallow the rest of the sentence.
     */
    masked = masked.replace(/"[^"\n]*"/g, function(match) {
        return ' '.repeat(match.length);
    });
    masked = maskWrappedDoubleQuotes(masked);

    /*
     * Single-quoted tokens, which are how this codebase writes a string literal.
     *
     * Deliberately narrower than the double-quote rule above, because an apostrophe is the same
     * character as an opening single quote and prose is full of them: this repo has over ten
     * thousand comment lines carrying a possessive or a contraction, and a naive pair-match would
     * start at one of those and swallow the rest of the sentence, blinding the rule to whatever
     * followed.
     *
     * So only a pair that looks like a token is masked: letters, digits, underscores, dots, and
     * dashes, with no spaces. `'US'` and `'YYYY-MM-DD'` qualify; "the caller's job and you must NOT"
     * does not, because the run after the apostrophe contains spaces.
     */
    masked = masked.replace(/'[A-Za-z0-9_.\-/]+'/g, function(match) {
        return ' '.repeat(match.length);
    });
    /*
     * A quoted all-caps phrase is a literal too, spaces and all: `'RENAME COLUMN'` names an SQL clause.
     *
     * Kept apart from the token pattern above so prose stays safe: the run must start and end on a
     * capital, digit or underscore and hold only capitals and token punctuation, so "the caller's job
     * and you must NOT" still cannot pair its apostrophe with a later one. Mirrors cohere's shouting.go.
     */
    masked = masked.replace(/(?<![A-Za-z0-9])'[A-Z0-9_][A-Z0-9_ .,:=\-/]*[A-Z0-9_]'(?![A-Za-z0-9])/g, function(match) {
        return ' '.repeat(match.length);
    });
    /*
     * A JSDoc `@example` block is code, whatever it looks like.
     *
     * The lines under it are a call and its result, written the way a reader would type them, so
     * `hour24To12(0) // Returns: { hour: 12, period: 'AM' }` is a snippet rather than someone
     * shouting `AM`. Backticking inside an example is the wrong repair too: the whole block is
     * already code by context, so quoting one token inside it adds noise and invites the
     * inconsistency of quoting the call on one line and the result on the next.
     *
     * The block runs from the `@example` tag to the next tag or the end of the comment, which is how
     * JSDoc itself delimits it.
     */
    const lines = masked.split('\n');
    let insideExample = false;
    masked = lines
        .map(function(line) {
            const withoutGutter = line.replace(/^\s*\*?\s?/, '');

            if(/^@example\b/.test(withoutGutter)) {
                insideExample = true;
                return ' '.repeat(line.length);
            }

            // Any other JSDoc tag closes the example.
            if(insideExample && /^@\w+/.test(withoutGutter)) {
                insideExample = false;
            }

            return insideExample ? ' '.repeat(line.length) : line;
        })
        .join('\n');

    masked = masked
        .split('\n')
        .map(function(line) {
            return /^\s*(\$|ahra\s|git\s|pnpm\s|npm\s|sqlite3\s|curl\s|s\s+c\b)/.test(line)
                ? ' '.repeat(line.length)
                : line;
        })
        .join('\n');
    return masked;
}

/*
 * Find every shouted passage in a body.
 *
 * Reads the masked copy so code is invisible, but reports the original line, which is what the
 * writer needs to see.
 */
export function findShoutedPassages(body: string): ShoutedPassageInterface[] {
    const originalLines = body.split('\n');
    const maskedLines = maskCodeAndCommands(body).split('\n');
    const passages: ShoutedPassageInterface[] = [];

    for(let index = 0; index < maskedLines.length; index++) {
        const maskedLine = maskedLines[index] ?? '';
        const tokens = findUppercaseTokens(maskedLine).filter(isShoutedToken);
        if(tokens.length === 0) continue;
        // A line whose letters are all uppercase, carrying more than one shouted word, is a banner.
        const letters = maskedLine.replace(/[^A-Za-z]/g, '');
        const isBanner = letters.length > 0 && letters === letters.toUpperCase() && tokens.length >= 2;
        passages.push({
            lineNumber: index + 1,
            line: (originalLines[index] ?? '').trim(),
            tokens: [...new Set(tokens)],
            kind: isBanner ? 'Banner' : 'Inline',
        });
    }
    return passages;
}

/*
 * Turn a shouted token down to how it should read in prose.
 *
 * A banner was a heading and stays one, so it takes Title Case. An inline shout drops to lowercase
 * inside its sentence, except at a sentence start where it keeps its capital.
 */
export function quietToken(token: string, isBanner: boolean, atSentenceStart: boolean): string {
    /*
     * A token carrying a digit or an internal hyphen is a compound or an identifier, not a word:
     * `BEN-UNG-00-001` is a product code and `LOAD-BEARING` is one hyphenated adjective. Lowering
     * either by word produces `Ben-UNG-00-001` and `Load-BEARING`, which corrupt a real value and
     * mangle a real word. Leave them for a reader to backtick or rewrite. This is the same line the
     * run rule draws above: an identifier like `BEN-UNG-00-001` is never reported as shouting at all,
     * and a shouted compound like `LOAD-BEARING` is reported but is not this function's to lower.
     */
    if(/[0-9]/.test(token)) return token;
    if(token.includes('-')) return token;

    const lowered = token.toLowerCase();

    /*
     * Only the token that opens a sentence keeps its capital, which is what makes a banner read as
     * sentence case rather than Title Case. Capitalizing every token of a banner was the bug that
     * turned `PDFS EXPORTED FOR KIRK IN FIGMA` into `PDFS Exported For Kirk In Figma`, a different
     * kind of shouting rather than a repair.
     *
     * `isBanner` no longer changes the casing and is kept because a caller may still want to know
     * which kind of passage it is holding.
     */
    if(atSentenceStart) {
        return lowered.charAt(0).toUpperCase() + lowered.slice(1);
    }

    return lowered;
}
