// Dependencies - Nexus
import type { StrictJsonInterface } from '@nexus/source/structured-text/json/StrictJson';

export type LocaleOptions = StrictJsonInterface<{
    /**
     * The language locale to use for formatting displayed values.
     * This should be a IETF BCP 47 language tag: ISO 639 (language) + ISO 3166-1 (region)
     * example: 'en-US', 'fr-FR', 'es-ES'
     */
    languageCode?: string;

    /**
     * The timezone to use for formatting displayed values.
     * This should be a IANA timezone name.
     * example: 'America/New_York', 'Europe/London', 'Asia/Tokyo'
     */
    timezone?: string;
}>;

export const LanguageCodeUs = 'en-US';
