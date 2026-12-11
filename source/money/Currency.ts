/*
 * The currencies this system knows, and how to render an amount in one of them.
 *
 * The table and the formatter were separate files, which meant every caller that formatted an
 * amount imported both. A currency and the way it prints are the same subject.
 */

/*
 * Currencies — the ISO 4217 reference table: which code carries which symbol, and which currencies
 * have no minor unit at all.
 *
 * Lives beside Money.ts because `zeroDecimal` is not display trivia, it is arithmetic. A currency
 * with no minor unit (JPY, KRW) has no cents to convert to, so a payment amount for it is already
 * in its smallest unit and multiplying by 100 overcharges by 100x. That makes this table something
 * both a backend computing a charge and a frontend rendering a price must read, which is exactly
 * what belongs at the junction.
 *
 * Pure data, no imports. Projects can still inject their own pricing table over it via
 * Project.localization.currencyPrices; this is the default every project starts from.
 */

// Interface - CurrencyInterface
// Display-only currency metadata (no pricing)
export interface CurrencyInterface {
    currencyCode: string; // ISO 4217 currency code (e.g., 'USD')
    symbol: string; // Display symbol (e.g., '$', '€', '₩')
    zeroDecimal: boolean; // Whether this currency has no decimal places (e.g., KRW, JPY)
}

/*
 * A currency plus what a subscription costs in it. Lives here rather than beside a pricing
 * component because it extends CurrencyInterface, and a type and the type it extends drifting into
 * separate files is how one of them ends up with a field the other never hears about.
 *
 * `taxInclusive` is a display fact, not an arithmetic one: it says whether the number already has
 * tax in it, so a surface knows whether to print "incl. tax" beside it. It never changes the amount.
 */
export interface CurrencyPriceInterface extends CurrencyInterface {
    monthly: number; // Monthly price in local currency
    yearly: number; // Yearly price in local currency
    taxInclusive: boolean; // Whether the displayed price already includes tax
}

// Default currency metadata (ISO standard data)
// Projects can inject full pricing via StructureSettings.localization.currencyPrices
export const DefaultCurrencies: Record<string, CurrencyInterface> = {
    // Tier 1 - Major currencies
    USD: { currencyCode: 'USD', symbol: '$', zeroDecimal: false },
    EUR: { currencyCode: 'EUR', symbol: '\u20AC', zeroDecimal: false },
    KRW: { currencyCode: 'KRW', symbol: '\u20A9', zeroDecimal: true },
    BRL: { currencyCode: 'BRL', symbol: 'R$', zeroDecimal: false },
    INR: { currencyCode: 'INR', symbol: '\u20B9', zeroDecimal: false },
    GBP: { currencyCode: 'GBP', symbol: '\u00A3', zeroDecimal: false },
    VND: { currencyCode: 'VND', symbol: '\u20AB', zeroDecimal: true },
    TRY: { currencyCode: 'TRY', symbol: '\u20BA', zeroDecimal: false },
    CAD: { currencyCode: 'CAD', symbol: 'C$', zeroDecimal: false },
    PLN: { currencyCode: 'PLN', symbol: 'z\u0142', zeroDecimal: false },
    RON: { currencyCode: 'RON', symbol: 'lei', zeroDecimal: false },
    IDR: { currencyCode: 'IDR', symbol: 'Rp', zeroDecimal: false },

    // Tier 2 - High value
    AUD: { currencyCode: 'AUD', symbol: 'A$', zeroDecimal: false },
    MXN: { currencyCode: 'MXN', symbol: 'MX$', zeroDecimal: false },
    EGP: { currencyCode: 'EGP', symbol: 'E\u00A3', zeroDecimal: false },
    RUB: { currencyCode: 'RUB', symbol: '\u20BD', zeroDecimal: false },
    PKR: { currencyCode: 'PKR', symbol: 'Rs', zeroDecimal: false },
    THB: { currencyCode: 'THB', symbol: '\u0E3F', zeroDecimal: false },
    ILS: { currencyCode: 'ILS', symbol: '\u20AA', zeroDecimal: false },
    CNY: { currencyCode: 'CNY', symbol: '\u00A5', zeroDecimal: false },
    PHP: { currencyCode: 'PHP', symbol: '\u20B1', zeroDecimal: false },
    ARS: { currencyCode: 'ARS', symbol: 'AR$', zeroDecimal: false },
    COP: { currencyCode: 'COP', symbol: 'COL$', zeroDecimal: false },
    MYR: { currencyCode: 'MYR', symbol: 'RM', zeroDecimal: false },
    SAR: { currencyCode: 'SAR', symbol: 'SR', zeroDecimal: false },
    UAH: { currencyCode: 'UAH', symbol: '\u20B4', zeroDecimal: false },
    MAD: { currencyCode: 'MAD', symbol: 'MAD', zeroDecimal: false },
    BDT: { currencyCode: 'BDT', symbol: '\u09F3', zeroDecimal: false },
    HUF: { currencyCode: 'HUF', symbol: 'Ft', zeroDecimal: false },

    // Tier 3 - Medium value
    TWD: { currencyCode: 'TWD', symbol: 'NT$', zeroDecimal: false },
    CZK: { currencyCode: 'CZK', symbol: 'K\u010D', zeroDecimal: false },
    ZAR: { currencyCode: 'ZAR', symbol: 'R', zeroDecimal: false },
    CLP: { currencyCode: 'CLP', symbol: 'CL$', zeroDecimal: true },
    SEK: { currencyCode: 'SEK', symbol: 'kr', zeroDecimal: false },
    DZD: { currencyCode: 'DZD', symbol: 'DA', zeroDecimal: false },
    PEN: { currencyCode: 'PEN', symbol: 'S/', zeroDecimal: false },
    AED: { currencyCode: 'AED', symbol: 'AED', zeroDecimal: false },
    CHF: { currencyCode: 'CHF', symbol: 'CHF', zeroDecimal: false },
    SGD: { currencyCode: 'SGD', symbol: 'S$', zeroDecimal: false },
    DKK: { currencyCode: 'DKK', symbol: 'kr', zeroDecimal: false },
    JPY: { currencyCode: 'JPY', symbol: '\u00A5', zeroDecimal: true },
    HKD: { currencyCode: 'HKD', symbol: 'HK$', zeroDecimal: false },
    RSD: { currencyCode: 'RSD', symbol: 'din', zeroDecimal: false },
    NOK: { currencyCode: 'NOK', symbol: 'kr', zeroDecimal: false },
    KES: { currencyCode: 'KES', symbol: 'KSh', zeroDecimal: false },
    NGN: { currencyCode: 'NGN', symbol: '\u20A6', zeroDecimal: false },

    // Tier 4 - Long tail
    NZD: { currencyCode: 'NZD', symbol: 'NZ$', zeroDecimal: false },
    DOP: { currencyCode: 'DOP', symbol: 'RD$', zeroDecimal: false },
    LKR: { currencyCode: 'LKR', symbol: 'Rs', zeroDecimal: false },
    GEL: { currencyCode: 'GEL', symbol: '\u20BE', zeroDecimal: false },
    KZT: { currencyCode: 'KZT', symbol: '\u20B8', zeroDecimal: false },
    NPR: { currencyCode: 'NPR', symbol: 'Rs', zeroDecimal: false },
    ALL: { currencyCode: 'ALL', symbol: 'L', zeroDecimal: false },
    CRC: { currencyCode: 'CRC', symbol: '\u20A1', zeroDecimal: false },
    QAR: { currencyCode: 'QAR', symbol: 'QR', zeroDecimal: false },
    MDL: { currencyCode: 'MDL', symbol: 'L', zeroDecimal: false },
    BAM: { currencyCode: 'BAM', symbol: 'KM', zeroDecimal: false },
    MGA: { currencyCode: 'MGA', symbol: 'Ar', zeroDecimal: true },
    TZS: { currencyCode: 'TZS', symbol: 'TSh', zeroDecimal: false },
    ETB: { currencyCode: 'ETB', symbol: 'Br', zeroDecimal: false },
    MKD: { currencyCode: 'MKD', symbol: 'den', zeroDecimal: false },
    GTQ: { currencyCode: 'GTQ', symbol: 'Q', zeroDecimal: false },
    XOF: { currencyCode: 'XOF', symbol: 'CFA', zeroDecimal: true },
    PYG: { currencyCode: 'PYG', symbol: 'Gs', zeroDecimal: true },
    AOA: { currencyCode: 'AOA', symbol: 'Kz', zeroDecimal: false },
    BOB: { currencyCode: 'BOB', symbol: 'Bs', zeroDecimal: false },
    TTD: { currencyCode: 'TTD', symbol: 'TT$', zeroDecimal: false },
    UYU: { currencyCode: 'UYU', symbol: '$U', zeroDecimal: false },
    XAF: { currencyCode: 'XAF', symbol: 'FCFA', zeroDecimal: true },
    AMD: { currencyCode: 'AMD', symbol: '\u058F', zeroDecimal: false },
    UGX: { currencyCode: 'UGX', symbol: 'USh', zeroDecimal: true },
    AZN: { currencyCode: 'AZN', symbol: '\u20BC', zeroDecimal: false },
    MMK: { currencyCode: 'MMK', symbol: 'K', zeroDecimal: false },
    LBP: { currencyCode: 'LBP', symbol: 'L\u00A3', zeroDecimal: false },
    UZS: { currencyCode: 'UZS', symbol: 'so\u02BBm', zeroDecimal: false },
    KHR: { currencyCode: 'KHR', symbol: '\u17DB', zeroDecimal: false },
    YER: { currencyCode: 'YER', symbol: 'YR', zeroDecimal: false },
};

// ISO 3166-1 country code to ISO 4217 currency code mapping
export const CountryCodeToCurrencyCode: Record<string, string> = {
    // Americas
    US: 'USD',
    PR: 'USD',
    EC: 'USD',
    CA: 'CAD',
    BR: 'BRL',
    MX: 'MXN',
    AR: 'ARS',
    CO: 'COP',
    CL: 'CLP',
    PE: 'PEN',
    VE: 'USD',
    DO: 'DOP',
    GT: 'GTQ',
    CR: 'CRC',
    PY: 'PYG',
    UY: 'UYU',
    BO: 'BOB',
    HN: 'USD',
    NI: 'USD',
    SV: 'USD',
    PA: 'USD',
    TT: 'TTD',
    JM: 'USD',

    // Europe - Eurozone
    FR: 'EUR',
    DE: 'EUR',
    IT: 'EUR',
    ES: 'EUR',
    NL: 'EUR',
    BE: 'EUR',
    AT: 'EUR',
    PT: 'EUR',
    GR: 'EUR',
    FI: 'EUR',
    IE: 'EUR',
    SK: 'EUR',
    LT: 'EUR',
    LV: 'EUR',
    SI: 'EUR',
    EE: 'EUR',
    CY: 'EUR',
    LU: 'EUR',
    MT: 'EUR',
    HR: 'EUR',
    XK: 'EUR',

    // Europe - Non-Eurozone
    GB: 'GBP',
    CH: 'CHF',
    SE: 'SEK',
    NO: 'NOK',
    DK: 'DKK',
    PL: 'PLN',
    CZ: 'CZK',
    RO: 'RON',
    HU: 'HUF',
    BG: 'EUR',
    RS: 'RSD',
    BA: 'BAM',
    AL: 'ALL',
    MK: 'MKD',
    MD: 'MDL',
    UA: 'UAH',
    BY: 'USD',
    GE: 'GEL',
    AM: 'AMD',
    AZ: 'AZN',
    TR: 'TRY',
    IS: 'USD',
    ME: 'EUR',

    // Asia
    KR: 'KRW',
    JP: 'JPY',
    CN: 'CNY',
    IN: 'INR',
    ID: 'IDR',
    TH: 'THB',
    VN: 'VND',
    PH: 'PHP',
    MY: 'MYR',
    SG: 'SGD',
    TW: 'TWD',
    HK: 'HKD',
    PK: 'PKR',
    BD: 'BDT',
    LK: 'LKR',
    NP: 'NPR',
    KH: 'KHR',
    MM: 'MMK',
    KZ: 'KZT',
    UZ: 'UZS',
    MN: 'USD',
    LA: 'USD',

    // Middle East
    SA: 'SAR',
    AE: 'AED',
    IL: 'ILS',
    PS: 'ILS',
    QA: 'QAR',
    KW: 'USD',
    BH: 'USD',
    OM: 'USD',
    JO: 'USD',
    LB: 'LBP',
    IQ: 'USD',
    IR: 'USD',
    SY: 'USD',
    YE: 'YER',

    // Africa
    ZA: 'ZAR',
    NG: 'NGN',
    EG: 'EGP',
    KE: 'KES',
    MA: 'MAD',
    DZ: 'DZD',
    TN: 'USD',
    GH: 'USD',
    TZ: 'TZS',
    ET: 'ETB',
    UG: 'UGX',
    CI: 'XOF',
    CM: 'XAF',
    AO: 'AOA',
    MG: 'MGA',
    SD: 'USD',
    LY: 'USD',
    SN: 'XOF',
    RW: 'USD',
    MZ: 'USD',
    ZW: 'USD',
    ZM: 'USD',
    BW: 'USD',
    NA: 'USD',

    // Oceania
    AU: 'AUD',
    NZ: 'NZD',

    // Russia
    RU: 'RUB',
};

/*
 * Every ISO 4217 code with no minor unit, per Stripe's zero-decimal currency list
 * (https://docs.stripe.com/currencies#zero-decimal). Kept separate from DefaultCurrencies on
 * purpose, because the two lists answer different questions and forcing them into one breaks both.
 *
 * DefaultCurrencies is a display list: it drives the currency picker, so every entry needs a symbol
 * and every addition changes what a user can select. This is a correctness list: it decides whether
 * an amount gets multiplied by 100 on the way to a payment processor, and being absent from it is a
 * 100x overcharge. A currency belongs here whether or not we would ever show it in a dropdown.
 *
 * The authority is Stripe's documentation, not us. This asserts a fact about their API's behavior,
 * so re-verify against that page rather than reasoning about the currencies themselves. Seven codes
 * here (BIF, DJF, GNF, KMF, RWF, VUV, XPF) have no DefaultCurrencies entry at all, which is exactly
 * why the two lists cannot be the same list.
 */
export const ZeroDecimalCurrencyCodes = new Set([
    'BIF', // Burundian franc
    'CLP', // Chilean peso
    'DJF', // Djiboutian franc
    'GNF', // Guinean franc
    'JPY', // Japanese yen
    'KMF', // Comorian franc
    'KRW', // South Korean won
    'MGA', // Malagasy ariary
    'PYG', // Paraguayan guarani
    'RWF', // Rwandan franc
    'UGX', // Ugandan shilling
    'VND', // Vietnamese dong
    'VUV', // Vanuatu vatu
    'XAF', // Central African Coopération financière en Afrique centrale (CFA) franc
    'XOF', // West African Communauté financière africaine (CFA) franc
    'XPF', // CFP franc
]);

/**
 * Whether a currency has no minor unit, so an amount in it is already in its smallest unit.
 *
 * Case-insensitive because payment processors spell codes in lowercase on the wire while ISO and
 * our own tables spell them uppercase.
 */
export function isZeroDecimalCurrency(currencyCode: string): boolean {
    return ZeroDecimalCurrencyCodes.has(currencyCode.toUpperCase());
}

/**
 * Formats a number as USD currency, showing decimal places only when needed by default.
 * @param amount The number to format
 * @param locale Optional locale string (defaults to `en-US`)
 * @returns A formatted string (e.g., "$2,000" or "$2,000.50")
 */
export function formatCurrency(amount: number, options?: { locale?: string; minimumDecimals?: number }): string {
    return amount.toLocaleString(options?.locale ?? 'en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: options?.minimumDecimals ?? (amount % 1 !== 0 ? 2 : 0),
        maximumFractionDigits: 2,
    });
}
