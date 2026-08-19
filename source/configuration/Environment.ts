/*
 * The environments a deployment can be running in.
 *
 * Shared rather than framework-owned: a browser asking whether it is talking to staging wants the
 * same four words a worker does, and a second spelling of them is how the two drift apart.
 *
 * An unrecognized string is kept verbatim rather than rejected, so a consumer running under a name
 * this vocabulary has not learned yet still reports something true about itself.
 */
export const EnvironmentKind = {
    Test: 'Test',
    Development: 'Development',
    Staging: 'Staging',
    Production: 'Production',
} as const;
export type EnvironmentKindType = (typeof EnvironmentKind)[keyof typeof EnvironmentKind];

export class Environment {
    readonly type: string;

    constructor(environment?: string) {
        let environmentType;
        if(environment) {
            switch(environment.toLowerCase()) {
                case EnvironmentKind.Test.toLowerCase():
                    environmentType = EnvironmentKind.Test;
                    break;
                case EnvironmentKind.Development.toLowerCase():
                    environmentType = EnvironmentKind.Development;
                    break;
                case EnvironmentKind.Staging.toLowerCase():
                    environmentType = EnvironmentKind.Staging;
                    break;
                case EnvironmentKind.Production.toLowerCase():
                    environmentType = EnvironmentKind.Production;
                    break;
                default:
                    environmentType = environment;
                    break;
            }
        }
        this.type = environmentType ?? EnvironmentKind.Development;
    }

    /**
     * Check for a test environment.
     *
     * @returns true when running in test, false otherwise.
     */
    get isTest(): boolean {
        return this.type === EnvironmentKind.Test;
    }

    /**
     * Check for a development environment.
     *
     * @returns true when running in development, false otherwise.
     */
    get isDevelopment(): boolean {
        return this.type === EnvironmentKind.Development;
    }

    /**
     * Check for a staging environment.
     *
     * @returns true when running in staging, false otherwise.
     */
    get isStaging(): boolean {
        return this.type === EnvironmentKind.Staging;
    }

    /**
     * Check for a production environment.
     *
     * @returns true when running in production, false otherwise.
     */
    get isProduction(): boolean {
        return this.type === EnvironmentKind.Production;
    }
}
