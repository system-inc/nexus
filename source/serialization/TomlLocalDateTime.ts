// Dependencies - Nexus
import type { JsonEncodableInterface } from '@nexus/source/serialization/Json';

// The three TOML date-time kinds that name no instant, and so decode to a TomlLocalDateTime rather than a Date.
export type TomlLocalDateTimeKindType = 'LocalDateTime' | 'LocalDate' | 'LocalTime';

/**
 * A TOML local date-time, local date or local time: a reading on a calendar or a clock with no time zone, so no
 * instant, which is why Toml.decode (Toml.ts) answers one of these for it rather than a Date, which would invent a time
 * zone. The text is the value as written, with a space or `t` between date and time made `T`, so equal values have
 * equal text: `1979-05-27T07:32:00`, `1979-05-27`, `07:32:00.999`.
 */
export class TomlLocalDateTime implements JsonEncodableInterface {
    readonly kind: TomlLocalDateTimeKindType;
    readonly text: string;

    constructor(kind: TomlLocalDateTimeKindType, text: string) {
        this.kind = kind;
        this.text = text;
    }

    toString(): string {
        return this.text;
    }

    // Encoded as its text, as a Date encodes as its own.
    toJSON(): string {
        return this.text;
    }
}
