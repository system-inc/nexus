import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';

// The failures the system log module can report.
export const SystemLogModuleErrors = {
    // No system log issue matches the identifier given.
    SystemLogIssueNotFound: { statusCode: 404, data: null },
} as const satisfies BaseErrorDeclarationsType;
