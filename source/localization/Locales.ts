// Type - Locale
export interface LocaleInterface {
    code: string;
    displayName: string; // Native name of the language
    englishName: string; // English name of the language
    countryCode: string; // Primary country code for flag display
}

// Locales - comprehensive locale data
// Each entry maps a locale code to its native display name, English name, and primary country code
export const Locales: Record<string, LocaleInterface> = {
    af: { code: 'af', displayName: 'Afrikaans', englishName: 'Afrikaans', countryCode: 'ZA' },
    am: { code: 'am', displayName: 'አማርኛ', englishName: 'Amharic', countryCode: 'ET' },
    ar: { code: 'ar', displayName: 'العربية', englishName: 'Arabic', countryCode: 'SA' },
    az: { code: 'az', displayName: 'Azərbaycan', englishName: 'Azerbaijani', countryCode: 'AZ' },
    be: { code: 'be', displayName: 'Беларуская', englishName: 'Belarusian', countryCode: 'BY' },
    bg: { code: 'bg', displayName: 'Български', englishName: 'Bulgarian', countryCode: 'BG' },
    bn: { code: 'bn', displayName: 'বাংলা', englishName: 'Bengali', countryCode: 'BD' },
    bs: { code: 'bs', displayName: 'Bosanski', englishName: 'Bosnian', countryCode: 'BA' },
    ca: { code: 'ca', displayName: 'Català', englishName: 'Catalan', countryCode: 'ES' },
    ckb: { code: 'ckb', displayName: 'کوردی', englishName: 'Kurdish (Sorani)', countryCode: 'IQ' },
    cs: { code: 'cs', displayName: 'Čeština', englishName: 'Czech', countryCode: 'CZ' },
    cy: { code: 'cy', displayName: 'Cymraeg', englishName: 'Welsh', countryCode: 'GB' },
    da: { code: 'da', displayName: 'Dansk', englishName: 'Danish', countryCode: 'DK' },
    de: { code: 'de', displayName: 'Deutsch', englishName: 'German', countryCode: 'DE' },
    el: { code: 'el', displayName: 'Ελληνικά', englishName: 'Greek', countryCode: 'GR' },
    en: { code: 'en', displayName: 'English', englishName: 'English', countryCode: 'US' },
    es: { code: 'es', displayName: 'Español', englishName: 'Spanish', countryCode: 'ES' },
    et: { code: 'et', displayName: 'Eesti', englishName: 'Estonian', countryCode: 'EE' },
    eu: { code: 'eu', displayName: 'Euskara', englishName: 'Basque', countryCode: 'ES' },
    fa: { code: 'fa', displayName: 'فارسی', englishName: 'Persian', countryCode: 'IR' },
    fi: { code: 'fi', displayName: 'Suomi', englishName: 'Finnish', countryCode: 'FI' },
    fr: { code: 'fr', displayName: 'Français', englishName: 'French', countryCode: 'FR' },
    ga: { code: 'ga', displayName: 'Gaeilge', englishName: 'Irish', countryCode: 'IE' },
    gl: { code: 'gl', displayName: 'Galego', englishName: 'Galician', countryCode: 'ES' },
    gu: { code: 'gu', displayName: 'ગુજરાતી', englishName: 'Gujarati', countryCode: 'IN' },
    ha: { code: 'ha', displayName: 'Hausa', englishName: 'Hausa', countryCode: 'NG' },
    he: { code: 'he', displayName: 'עברית', englishName: 'Hebrew', countryCode: 'IL' },
    hi: { code: 'hi', displayName: 'हिन्दी', englishName: 'Hindi', countryCode: 'IN' },
    hr: { code: 'hr', displayName: 'Hrvatski', englishName: 'Croatian', countryCode: 'HR' },
    hu: { code: 'hu', displayName: 'Magyar', englishName: 'Hungarian', countryCode: 'HU' },
    hy: { code: 'hy', displayName: 'Հայերեն', englishName: 'Armenian', countryCode: 'AM' },
    id: { code: 'id', displayName: 'Bahasa Indonesia', englishName: 'Indonesian', countryCode: 'ID' },
    is: { code: 'is', displayName: 'Íslenska', englishName: 'Icelandic', countryCode: 'IS' },
    it: { code: 'it', displayName: 'Italiano', englishName: 'Italian', countryCode: 'IT' },
    ja: { code: 'ja', displayName: '日本語', englishName: 'Japanese', countryCode: 'JP' },
    ka: { code: 'ka', displayName: 'ქართული', englishName: 'Georgian', countryCode: 'GE' },
    kk: { code: 'kk', displayName: 'Қазақ', englishName: 'Kazakh', countryCode: 'KZ' },
    km: { code: 'km', displayName: 'ខ្មែរ', englishName: 'Khmer', countryCode: 'KH' },
    kn: { code: 'kn', displayName: 'ಕನ್ನಡ', englishName: 'Kannada', countryCode: 'IN' },
    ko: { code: 'ko', displayName: '한국어', englishName: 'Korean', countryCode: 'KR' },
    ky: { code: 'ky', displayName: 'Кыргызча', englishName: 'Kyrgyz', countryCode: 'KG' },
    lo: { code: 'lo', displayName: 'ລາວ', englishName: 'Lao', countryCode: 'LA' },
    lt: { code: 'lt', displayName: 'Lietuvių', englishName: 'Lithuanian', countryCode: 'LT' },
    lv: { code: 'lv', displayName: 'Latviešu', englishName: 'Latvian', countryCode: 'LV' },
    mk: { code: 'mk', displayName: 'Македонски', englishName: 'Macedonian', countryCode: 'MK' },
    ml: { code: 'ml', displayName: 'മലയാളം', englishName: 'Malayalam', countryCode: 'IN' },
    mn: { code: 'mn', displayName: 'Монгол', englishName: 'Mongolian', countryCode: 'MN' },
    mr: { code: 'mr', displayName: 'मराठी', englishName: 'Marathi', countryCode: 'IN' },
    ms: { code: 'ms', displayName: 'Bahasa Melayu', englishName: 'Malay', countryCode: 'MY' },
    mt: { code: 'mt', displayName: 'Malti', englishName: 'Maltese', countryCode: 'MT' },
    my: { code: 'my', displayName: 'မြန်မာ', englishName: 'Burmese', countryCode: 'MM' },
    ne: { code: 'ne', displayName: 'नेपाली', englishName: 'Nepali', countryCode: 'NP' },
    nl: { code: 'nl', displayName: 'Nederlands', englishName: 'Dutch', countryCode: 'NL' },
    no: { code: 'no', displayName: 'Norsk', englishName: 'Norwegian', countryCode: 'NO' },
    pa: { code: 'pa', displayName: 'ਪੰਜਾਬੀ', englishName: 'Punjabi', countryCode: 'IN' },
    pl: { code: 'pl', displayName: 'Polski', englishName: 'Polish', countryCode: 'PL' },
    ps: { code: 'ps', displayName: 'پښتو', englishName: 'Pashto', countryCode: 'AF' },
    pt: { code: 'pt', displayName: 'Português', englishName: 'Portuguese', countryCode: 'PT' },
    'pt-BR': {
        code: 'pt-BR',
        displayName: 'Português (Brasil)',
        englishName: 'Portuguese (Brazil)',
        countryCode: 'BR',
    },
    ro: { code: 'ro', displayName: 'Română', englishName: 'Romanian', countryCode: 'RO' },
    ru: { code: 'ru', displayName: 'Русский', englishName: 'Russian', countryCode: 'RU' },
    si: { code: 'si', displayName: 'සිංහල', englishName: 'Sinhala', countryCode: 'LK' },
    sd: { code: 'sd', displayName: 'سنڌي', englishName: 'Sindhi', countryCode: 'PK' },
    sk: { code: 'sk', displayName: 'Slovenčina', englishName: 'Slovak', countryCode: 'SK' },
    sl: { code: 'sl', displayName: 'Slovenščina', englishName: 'Slovenian', countryCode: 'SI' },
    so: { code: 'so', displayName: 'Soomaali', englishName: 'Somali', countryCode: 'SO' },
    sq: { code: 'sq', displayName: 'Shqip', englishName: 'Albanian', countryCode: 'AL' },
    sr: { code: 'sr', displayName: 'Српски', englishName: 'Serbian', countryCode: 'RS' },
    sv: { code: 'sv', displayName: 'Svenska', englishName: 'Swedish', countryCode: 'SE' },
    sw: { code: 'sw', displayName: 'Kiswahili', englishName: 'Swahili', countryCode: 'TZ' },
    ta: { code: 'ta', displayName: 'தமிழ்', englishName: 'Tamil', countryCode: 'IN' },
    te: { code: 'te', displayName: 'తెలుగు', englishName: 'Telugu', countryCode: 'IN' },
    th: { code: 'th', displayName: 'ไทย', englishName: 'Thai', countryCode: 'TH' },
    tl: { code: 'tl', displayName: 'Filipino', englishName: 'Filipino', countryCode: 'PH' },
    tr: { code: 'tr', displayName: 'Türkçe', englishName: 'Turkish', countryCode: 'TR' },
    uk: { code: 'uk', displayName: 'Українська', englishName: 'Ukrainian', countryCode: 'UA' },
    ug: { code: 'ug', displayName: 'ئۇيغۇرچە', englishName: 'Uyghur', countryCode: 'CN' },
    ur: { code: 'ur', displayName: 'اردو', englishName: 'Urdu', countryCode: 'PK' },
    uz: { code: 'uz', displayName: 'Oʻzbek', englishName: 'Uzbek', countryCode: 'UZ' },
    vi: { code: 'vi', displayName: 'Tiếng Việt', englishName: 'Vietnamese', countryCode: 'VN' },
    zh: { code: 'zh', displayName: '中文', englishName: 'Chinese', countryCode: 'CN' },
    'zh-TW': { code: 'zh-TW', displayName: '中文 (繁體)', englishName: 'Chinese Traditional', countryCode: 'TW' },
    zu: { code: 'zu', displayName: 'isiZulu', englishName: 'Zulu', countryCode: 'ZA' },
};

// Function to get a locale by code
export function getLocaleByCode(localeCode: string): LocaleInterface | undefined {
    return Locales[localeCode];
}

// Function to get display name for a locale
export function getLocaleDisplayName(localeCode: string): string {
    return Locales[localeCode]?.displayName ?? localeCode;
}

// Function to get English name for a locale
export function getLocaleEnglishName(localeCode: string): string {
    return Locales[localeCode]?.englishName ?? localeCode;
}

// Function to get country code for a locale
export function getLocaleCountryCode(localeCode: string): string | undefined {
    return Locales[localeCode]?.countryCode;
}

// Function to get display names for a set of locale codes
export function getLocaleDisplayNames(localeCodes: readonly string[]): Record<string, string> {
    const result: Record<string, string> = {};
    for(const code of localeCodes) {
        result[code] = Locales[code]?.displayName ?? code;
    }
    return result;
}

// Function to get English names for a set of locale codes
export function getLocaleEnglishNames(localeCodes: readonly string[]): Record<string, string> {
    const result: Record<string, string> = {};
    for(const code of localeCodes) {
        result[code] = Locales[code]?.englishName ?? code;
    }
    return result;
}

// Function to get country codes for a set of locale codes
export function getLocaleCountryCodes(localeCodes: readonly string[]): Record<string, string> {
    const result: Record<string, string> = {};
    for(const code of localeCodes) {
        const countryCode = Locales[code]?.countryCode;
        if(countryCode) {
            result[code] = countryCode;
        }
    }
    return result;
}

// RTL locale detection
const rtlLocales = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ckb', 'ug']);

export function isRtlLocale(localeCode: string): boolean {
    return rtlLocales.has(localeCode);
}
