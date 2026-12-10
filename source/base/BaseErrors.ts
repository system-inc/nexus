// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/base/BaseErrorDeclaration';
import { BaseFaultErrors } from '@nexus/source/base/base-errors/BaseFaultErrors';
import { BaseRefusalErrors } from '@nexus/source/base/base-errors/BaseRefusalErrors';
import { BaseReportedErrors } from '@nexus/source/base/base-errors/BaseReportedErrors';

/**
 * The failures the framework itself can report.
 *
 * Routing, request validation, web sockets, the database layer, and the generic
 * shapes that belong to no single module: a lookup with no arguments, a record
 * still referenced by another, a time range the wrong way round. These are raised
 * by base's own machinery rather than by anything built on it.
 *
 * A module's failures live beside that module under `modules/`. The test is
 * whether the failure knows what a Profile or a Post is; these do not.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `BaseErrorDeclaration` for why.
 *
 * Authored in three files, by whose failure it is and who hears about it:
 * {@link BaseRefusalErrors} for what a caller sent and is told it got wrong,
 * {@link BaseReportedErrors} for what is logged with nobody waiting on an answer,
 * and {@link BaseFaultErrors} for our own source or deployment disagreeing with
 * itself. Spread here in that order, which is the order they were declared in,
 * so the composed object reads the same as when this was one literal.
 */
export const BaseErrors = {
    ...BaseRefusalErrors,
    ...BaseReportedErrors,
    ...BaseFaultErrors,
} as const satisfies BaseErrorDeclarationsType;
