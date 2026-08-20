// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';

// The failures the Feedback module can report.
export const FeedbackModuleErrors = {
    // No feedback record matches the identifier given.
    FeedbackNotFound: { statusCode: 404 },
} as const satisfies BaseErrorDeclarationsType;
