// Dependencies - Nexus
import type { CountryInterface, Countries } from '@nexus/source/geography/Countries';
import { getCountryByCode } from '@nexus/source/geography/Countries';
import { degreesToRadians } from '@nexus/source/numbers/Math';

// Function to calculate the Haversine distance between two geographical points
export function haversineDistanceInKilometers(
    latitudeA: number,
    longitudeA: number,
    latitudeB: number,
    longitudeB: number,
): number {
    const earthRadiusInKilometers = 6371;

    // Get the differences in latitude and longitude
    const latitudeDelta = degreesToRadians(latitudeB - latitudeA);
    const longitudeDelta = degreesToRadians(longitudeB - longitudeA);

    // Haversine formula
    const haversineValue =
        Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2) +
        Math.cos(degreesToRadians(latitudeA)) *
            Math.cos(degreesToRadians(latitudeB)) *
            Math.sin(longitudeDelta / 2) *
            Math.sin(longitudeDelta / 2);

    const angularDistanceInRadians = 2 * Math.asin(Math.sqrt(haversineValue));

    return earthRadiusInKilometers * angularDistanceInRadians;
}

// Function to get the nearest country, returning a CountryInterface object
export function getClosestAvailableCountryUsingCountryCode(
    // At least one country, stated as a tuple so the caller cannot hand over an empty list and the
    // return type can promise a country without anything to fall back on
    availableCountries: [CountryInterface, ...CountryInterface[]],
    countryCodeInput?: string, // Country code to find the closest available country (can be unsanitized)
    defaultCountryCode: keyof typeof Countries = 'US', // Default country code to use if countryCode is not found
): CountryInterface {
    /*
     * The country we measure distances from: the caller's code if it resolves, otherwise the default.
     *
     * Both can come back undefined. `defaultCountryCode` looks like a checked key, but `Countries` is
     * a `Record<string, ...>`, so `keyof typeof Countries` is just `string` and any code type-checks.
     */
    // An empty country code means unset, so the default stands in for it.
    const referenceCountry: CountryInterface | undefined =
        (countryCodeInput === undefined || countryCodeInput === '' ? undefined : getCountryByCode(countryCodeInput)) ??
        getCountryByCode(defaultCountryCode);

    // The tuple guarantees a head, so the scan below always has a country to start from
    const [firstAvailableCountry, ...remainingAvailableCountries] = availableCountries;

    // No reference means no distances to compare, so the first available country wins by default
    if(referenceCountry === undefined) {
        return firstAvailableCountry;
    }

    // Find the closest country from the availableCountries list
    let nearestCountry: CountryInterface = firstAvailableCountry;

    // Calculate initial minimum distance using the first available country
    let minimumDistance = haversineDistanceInKilometers(
        referenceCountry.latitude,
        referenceCountry.longitude,
        nearestCountry.latitude,
        nearestCountry.longitude,
    );
    // console.log('minimumDistance', minimumDistance);

    // Iterate through the rest of the available countries (starting from the second if available)
    for(const currentAvailableCountry of remainingAvailableCountries) {
        const distance = haversineDistanceInKilometers(
            referenceCountry.latitude,
            referenceCountry.longitude,
            currentAvailableCountry.latitude,
            currentAvailableCountry.longitude,
        );

        // If the current country is closer than the previously found nearest country
        if(distance < minimumDistance) {
            // console.log('New minimum distance found:', distance, currentAvailableCountry.name);

            // Update the minimum distance and set the current country as the nearest country
            minimumDistance = distance;
            nearestCountry = currentAvailableCountry;
        }

        // If the distance is zero, break the loop as we found an exact match
        if(distance === 0) {
            break;
        }
    }

    // Return the nearest country
    return nearestCountry;
}
