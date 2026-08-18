import { typeOnly } from '@nexus/source/utilities/type/Types';
import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

/**
 * The failures the account module can report.
 *
 * Sessions, authentication, profiles, organizations, access roles and
 * entitlements. The web app branches on most of these at runtime: the sign-in
 * redirect, the re-authentication prompt, and the upgrade page are all keyed off
 * identifiers here.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const AccountModuleErrors = {
    // Authentication and session

    /**
     * A handler required a session and none resolved.
     *
     * The caller is not signed in at all, as opposed to holding a session we
     * declined, which is `AccountSessionInvalid`.
     */
    AuthenticationRequired: { statusCode: 401 },

    // A session was presented but is expired, revoked, or otherwise unusable.
    AccountSessionInvalid: { statusCode: 401 },

    /**
     * A session resolved to an account that no longer exists.
     *
     * 401 rather than 404: the credential is what failed, and answering with
     * the existence of an account would tell an unauthenticated caller
     * something about it.
     */
    AccountNotFound: { statusCode: 401 },

    /**
     * The account exists but is not active, so it is suspended, closed, or
     * otherwise barred.
     *
     * 403 rather than 401, and separate from `AccountNotFound` for that reason:
     * signing in again cannot fix it, so a client that retries authentication
     * on this one loops.
     */
    AccountNotActive: { statusCode: 403 },

    /**
     * A sensitive operation needs the session re-elevated.
     *
     * The session is valid; it is simply not fresh enough for what was asked,
     * which is why this is not `AccountSessionInvalid`.
     */
    ReauthenticationRequired: { statusCode: 403 },

    // An authentication flow was started by a caller who is already signed in.
    AlreadyAuthenticated: { statusCode: 409 },

    // A request arrived with no device identifier where one is required.
    DeviceIdentifierRequired: { statusCode: 400 },

    // No profile matches the identifier or username given.
    ProfileNotFound: { statusCode: 404 },

    // The requested username is taken.
    ProfileUsernameAlreadyExists: { statusCode: 409 },

    // Account email addresses

    // No account email matches the identifier given.
    AccountEmailAddressNotFound: { statusCode: 404 },

    /**
     * Sign-in was attempted with an email address that is not the account's
     * primary.
     *
     * A policy refusal rather than a missing record, which is why it is not
     * {@link AccountEmailAddressNotFound}: the address exists and belongs to
     * the account.
     */
    AccountEmailAddressNotPrimary: { statusCode: 403 },

    /**
     * Deleting the primary email address was refused.
     *
     * An account must keep one, so this can never succeed as asked. Naming it
     * separately is what lets a client say so rather than showing a generic
     * refusal.
     */
    AccountPrimaryEmailAddressDeletionDenied: { statusCode: 403 },

    // Accounts and sessions

    // No account matches the identifier given.
    AccountRecordNotFound: { statusCode: 404 },

    /**
     * A request carried no authentication cookie where one is required.
     *
     * Distinct from {@link AuthenticationRequired}, which is the framework
     * middleware refusing a handler: this is a service that reached for the
     * cookie itself and found none.
     */
    AuthenticationCookieMissing: { statusCode: 401 },

    /**
     * No authentication session backs the request, or the one presented is not
     * in the scope the operation requires.
     *
     * `scope` says which was expected, so a registration flow reaching a
     * sign-in-scoped session reads apart from one with no session at all.
     */
    AuthenticationSessionScopeInvalid: {
        statusCode: 401,
        data: typeOnly<{ expectedScope: string }>(),
    },

    // An operation requiring the administrator role was attempted without it.
    AdministratorRoleRequired: { statusCode: 403 },

    // No password is set on the account.
    AccountPasswordNotFound: { statusCode: 404 },

    /**
     * The password presented did not match.
     *
     * Deliberately says nothing about whether the account exists, which is why
     * it is not {@link AccountPasswordNotFound}: the two must be
     * indistinguishable to a caller probing for valid accounts.
     */
    AccountPasswordIncorrect: { statusCode: 401 },

    /**
     * A session tried to delete itself.
     *
     * Refused because the caller would be revoking the credential they are
     * using, which reads as a successful sign-out and is not one.
     */
    AccountSessionSelfDeletionDenied: { statusCode: 403 },

    /**
     * A field needed the resolved account's own session and there is none.
     *
     * Not {@link AccountSessionInvalid}, which is about the caller's own
     * credential: here the caller is authenticated and it is the account being
     * looked at that carries no session to read from.
     */
    AccountSessionNotResolvable: { statusCode: 400 },

    /**
     * An account email row points at no account.
     *
     * A broken relation rather than a missing lookup, which is why it is not
     * {@link AccountEmailAddressNotFound}: the address was found and the row
     * it belongs to is gone.
     */
    AccountEmailAddressOrphaned: { statusCode: 500 },

    /**
     * An account cannot be deleted while it solely owns organizations.
     *
     * `organizationNames` are names the caller already owns, so listing them
     * tells them nothing they did not have and saves a second round trip to
     * find out which ones need transferring.
     */
    AccountOwnsOrganizations: {
        statusCode: 422,
        data: typeOnly<{ organizationNames: readonly string[] }>(),
    },

    // Profile context

    /**
     * The session's active profile is not the kind the operation requires.
     *
     * `requiredProfileType` says which was expected, so the web app can offer
     * the right profile switch rather than a generic refusal. One identifier
     * for both directions because the remedy is the same either way: switch
     * profiles and try again.
     */
    ProfileContextInvalid: {
        statusCode: 400,
        data: typeOnly<{ requiredProfileType: string }>(),
    },

    /**
     * A profile lookup found nothing, or found something the caller is not a
     * member of.
     *
     * Deliberately merged. Splitting them would let a caller use the
     * difference to discover which profiles exist and who belongs to them.
     */
    ProfileAccessDenied: { statusCode: 403 },

    /**
     * A username was refused by validation.
     *
     * `result` says which rule refused, so a form can distinguish a taken
     * username from a malformed or forbidden one. Previously the rule's own
     * enum value was passed straight through as the error identifier, which
     * put three undeclared names on the wire.
     */
    ProfileUsernameUnavailable: {
        statusCode: 422,
        data: typeOnly<{ result: string }>(),
    },

    /**
     * An account's personal profile is missing from its loaded profiles.
     *
     * A data inconsistency rather than a refusal: every account is created
     * with one, so reaching this means the row and its profiles disagree.
     */
    AccountPersonalProfileNotFound: { statusCode: 500 },

    // Organizations

    /**
     * An operation was refused because the caller aimed it at themselves.
     *
     * Removing yourself, granting yourself roles, revoking your own roles and
     * revoking your own administrator role are one refusal: the organization
     * would be left without the actor that authorized the change, and every
     * one of them has the same remedy of asking another owner.
     */
    OrganizationSelfActionDenied: { statusCode: 422 },

    /**
     * The Owner role cannot be granted through the member and role mutations.
     *
     * Ownership moves only through the transfer flow, so that the previous
     * owner is demoted in the same transaction and an organization never has
     * two owners or none.
     */
    OrganizationOwnerRoleAssignmentDenied: { statusCode: 422 },

    /**
     * A privileged role operation was attempted by someone who is not an
     * owner.
     *
     * Separate from {@link PermissionDenied} because the caller does hold a
     * role here, an administrator one, and it is the target role rather than
     * the caller's lack of any role that refuses.
     */
    OrganizationOwnerRoleRequired: { statusCode: 403 },

    // The account is not a member of the organization the operation names.
    OrganizationMemberNotFound: { statusCode: 404 },

    // The account being added already belongs to the organization.
    OrganizationMemberAlreadyExists: { statusCode: 409 },

    /**
     * An organization would be left with no owner.
     *
     * Raised by removing the last owner and by revoking the last Owner role,
     * which are the same fact reached two ways. The remedy is to transfer
     * ownership first.
     */
    OrganizationLastOwnerRequired: { statusCode: 422 },

    /**
     * Revoking every one of a member's roles was refused.
     *
     * A member with no roles is not a member, so this asks for a removal
     * without saying so. Named separately from
     * {@link OrganizationMemberNotFound} because nothing is missing: the
     * request is well-formed and points at the wrong mutation.
     */
    OrganizationMemberRoleRevocationTooBroad: { statusCode: 422 },

    /**
     * A member does not hold the roles the operation names, or already holds
     * all of them.
     *
     * One identifier for both because a grant and a revoke are the same
     * refusal seen from either side: the requested change is already the
     * state of the world, so nothing would happen.
     */
    OrganizationMemberRolesUnchanged: { statusCode: 422 },

    /**
     * The organization role rows are missing from the database.
     *
     * A deployment fault rather than anything the caller did: organizations
     * cannot be created or transferred until the roles are seeded.
     */
    OrganizationRolesNotConfigured: { statusCode: 500 },

    // Access roles and entitlements

    // No access role matches the identifier, type, or assignment given.
    AccessRoleNotFound: { statusCode: 404 },

    // An access role already exists with the type being created or renamed to.
    AccessRoleAlreadyExists: { statusCode: 409 },

    /**
     * An administrator tried to revoke their own administrator role.
     *
     * Refused because the operation removes the authority that permitted it,
     * which would leave the caller unable to undo their own mistake.
     */
    AdministratorRoleSelfRevocationDenied: { statusCode: 422 },

    // The account already holds an active, unexpired assignment of the role.
    AccessRoleAssignmentAlreadyExists: { statusCode: 409 },

    // No entitlement matches the identifier or feature key given.
    EntitlementNotFound: { statusCode: 404 },

    // An entitlement already exists with the feature key being written.
    EntitlementAlreadyExists: { statusCode: 409 },

    // No profile entitlement matches the identifier given.
    ProfileEntitlementNotFound: { statusCode: 404 },

    // The profile already holds the entitlement being granted.
    ProfileEntitlementAlreadyExists: { statusCode: 409 },

    /**
     * A resolved account carries no email address where one is required.
     *
     * A data inconsistency rather than a refusal: an account reaching these
     * paths is expected to have one, so the row and the operation disagree.
     */
    AccountEmailAddressMissing: { statusCode: 500 },

    /**
     * The account lacks an access role the operation requires.
     *
     * Roles are assigned by an administrator, so a caller cannot resolve this
     * themselves. Distinct from `InsufficientEntitlements` for exactly that
     * reason: the remedy is support, not an upgrade.
     */
    PermissionDenied: { statusCode: 403 },

    /**
     * The account lacks a plan or membership the operation requires.
     *
     * The caller can remedy this themselves, which is what makes it worth
     * separating from `PermissionDenied`: the web app routes one to an upgrade
     * page and the other to support.
     */
    InsufficientEntitlements: { statusCode: 403 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `AccountModule.error` will not accept them.
     *
     * These were `AccountModuleLogEventsType` in `AccountModuleLog.ts` until
     * this merge, a second vocabulary naming the account module's failures for
     * the board while the list above named them for the wire.
     */

    // The account-deleted notice did not reach the customer.
    AccountDeletionEmailFailed: { data: typeOnly<{ accountId: string }>() },

    /**
     * An account being deleted had no primary email to notify.
     *
     * The code itself calls this unexpected: every account is supposed to carry
     * one, so this is a data-integrity hole surfacing at the moment the account
     * disappears and takes the evidence with it.
     */
    AccountPrimaryEmailNotFound: { data: typeOnly<{ accountId: string }>() },

    /**
     * An authentication session was refused during validation.
     *
     * Deliberate refusal, not a fault in us: the caller presented a session that
     * did not satisfy a check, and we returned null rather than proceeding.
     * `rejectionReason` is what makes this one identifier rather than seven: a
     * scope mismatch, a status mismatch, a challenge mismatch, and an
     * already-signed-in caller all fail the same way and want grouping on the
     * board, while still reading apart.
     *
     * Two of these carry real security weight. The account-id mismatch is the
     * shape a tampered cookie or a session hijack makes, and the signed-in-user
     * case is a registration attempt from inside a live session.
     */
    AuthenticationSessionRejected: { data: typeOnly<{ rejectionReason: string }>() },

    /**
     * A request that creates an authentication carried no IP address.
     *
     * Registration proceeds, but the session is recorded with no origin, so the
     * rate limiting and the abuse review that key on it have nothing to work
     * with.
     */
    AuthenticationRequestIpAddressNotFound: {},

    /**
     * The challenge picker fell through every strategy and chose at random.
     *
     * The account still gets a challenge, so nothing visibly breaks; the
     * risk-ordering the strategy exists to apply simply did not happen.
     * `pickerStage` separates the initial-challenge fallback from the
     * challenge-bank fallback.
     */
    AuthenticationChallengeSelectionFailed: { data: typeOnly<{ pickerStage: string }>() },

    // Email verification

    /**
     * No email verification exists for the session, or for the code presented.
     *
     * One identifier for both lookups because they have the same cause from the
     * caller's side: the verification they are trying to complete is not there.
     */
    EmailVerificationNotFound: { statusCode: 404 },

    /**
     * An email verification exists but has not been completed.
     *
     * 403 rather than 404: the verification is real, the caller simply has not
     * finished it, and a client that retries the lookup on this one loops.
     */
    EmailVerificationIncomplete: { statusCode: 403 },

    /**
     * An email verification exists but is no longer pending, so it cannot be
     * attempted again.
     *
     * Distinct from {@link EmailVerificationIncomplete}, which is the opposite
     * direction: that one has not been finished, this one already has.
     */
    EmailVerificationNotPending: { statusCode: 403 },
} as const satisfies BaseErrorDeclarationsType;
