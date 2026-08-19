/**
 * US State name to state code mapping
 * Covers all 50 states for normalizing user input to standard 2-letter codes
 */
export const UnitedStatesNameToCode: Record<string, string> = {
    alabama: 'AL',
    alaska: 'AK',
    arizona: 'AZ',
    arkansas: 'AR',
    california: 'CA',
    colorado: 'CO',
    connecticut: 'CT',
    delaware: 'DE',
    florida: 'FL',
    georgia: 'GA',
    hawaii: 'HI',
    idaho: 'ID',
    illinois: 'IL',
    indiana: 'IN',
    iowa: 'IA',
    kansas: 'KS',
    kentucky: 'KY',
    louisiana: 'LA',
    maine: 'ME',
    maryland: 'MD',
    massachusetts: 'MA',
    michigan: 'MI',
    minnesota: 'MN',
    mississippi: 'MS',
    missouri: 'MO',
    montana: 'MT',
    nebraska: 'NE',
    nevada: 'NV',
    'new hampshire': 'NH',
    'new jersey': 'NJ',
    'new mexico': 'NM',
    'new york': 'NY',
    'north carolina': 'NC',
    'north dakota': 'ND',
    ohio: 'OH',
    oklahoma: 'OK',
    oregon: 'OR',
    pennsylvania: 'PA',
    'rhode island': 'RI',
    'south carolina': 'SC',
    'south dakota': 'SD',
    tennessee: 'TN',
    texas: 'TX',
    utah: 'UT',
    vermont: 'VT',
    virginia: 'VA',
    washington: 'WA',
    'west virginia': 'WV',
    wisconsin: 'WI',
    wyoming: 'WY',
};

/**
 * Normalizes various state input formats to standard 2-letter state codes
 * @param state - State input (can be 2-letter code, full name, mixed case)
 * @returns Normalized 2-letter uppercase state code
 *
 * @example
 * normalizeUSStateCode('utah') // 'UT'
 * normalizeUSStateCode('UT') // 'UT'
 * normalizeUSStateCode('ut') // 'UT'
 * normalizeUSStateCode('Utah') // 'UT'
 */
export function normalizeUSStateCode(state: string): string {
    // If already a 2-letter code, uppercase it
    if(state.length === 2) {
        return state.toUpperCase();
    }

    // Try to match full state name
    const normalized = UnitedStatesNameToCode[state.toLowerCase()];
    if(normalized) {
        return normalized;
    }

    // If not found, return uppercase version of input
    return state.toUpperCase();
}
