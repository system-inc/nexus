// Dependencies - Nexus
import { randomFraction } from '@nexus/source/security/random/Random';

// Angle Conversion

// Function to convert an angle from degrees to radians
export function degreesToRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}

// Function to convert an angle from radians to degrees
export function radiansToDegrees(radians: number): number {
    return (radians * 180) / Math.PI;
}

// Random, drawn from the random in effect (see Random.ts), so a test's seed draws the same numbers again

// Function to return a random floating-point number in the half-open range [minimum, maximum)
export function randomRange(minimum: number, maximum: number): number {
    return minimum + randomFraction() * (maximum - minimum);
}

// Function to return a random integer in the inclusive range [minimum, maximum]
export function randomInteger(minimum: number, maximum: number): number {
    return Math.floor(minimum + randomFraction() * (maximum - minimum + 1));
}

// Clamping and Interpolation

// Function to constrain a value to the inclusive range [minimum, maximum]
export function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(maximum, value));
}

// Function to linearly interpolate between `start` and `end` by `factor` (0 = start, 1 = end)
export function lerp(start: number, end: number, factor: number): number {
    return start + (end - start) * factor;
}

// Function to map a value from the [minimum, maximum] range onto the unit interval [0, 1]
export function normalize(value: number, minimum: number, maximum: number): number {
    return (value - minimum) / (maximum - minimum);
}

// Function to remap a value from the input range [inMinimum, inMaximum] onto the output range [outMinimum, outMaximum]
export function mapRange(
    value: number,
    inMinimum: number,
    inMaximum: number,
    outMinimum: number,
    outMaximum: number,
): number {
    return lerp(outMinimum, outMaximum, normalize(value, inMinimum, inMaximum));
}

// Comparison

// Function to check whether two numbers differ by less than `threshold`, for values a rounding error left apart
export function isApproximatelyEqual(valueA: number, valueB: number, threshold = 0.00001): boolean {
    return Math.abs(valueA - valueB) < threshold;
}
