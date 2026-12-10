/*
 * The environments a deployment can be running in: Test, Development, Staging or Production. Named for the deployment,
 * since environment/ is the world a program runs in (Node, a browser, a Cloudflare Worker), a different question.
 *
 * Shared rather than framework-owned: a browser asking whether it is talking to staging wants the
 * same four words a worker does, and a second spelling of them is how the two drift apart.
 *
 * An unrecognized string is kept verbatim rather than rejected, so a consumer running under a name
 * this vocabulary has not learned yet still reports something true about itself.
 */
export const DeploymentEnvironmentKind = {
    Test: 'Test',
    Development: 'Development',
    Staging: 'Staging',
    Production: 'Production',
} as const;
export type DeploymentEnvironmentKindType = (typeof DeploymentEnvironmentKind)[keyof typeof DeploymentEnvironmentKind];

// A deployment's environment, read from its name in any case: a known name in its own spelling, and Development when none is given.
export class DeploymentEnvironment {
    readonly type: string;

    constructor(environment?: string) {
        let environmentType;
        if(environment) {
            switch(environment.toLowerCase()) {
                case DeploymentEnvironmentKind.Test.toLowerCase():
                    environmentType = DeploymentEnvironmentKind.Test;
                    break;
                case DeploymentEnvironmentKind.Development.toLowerCase():
                    environmentType = DeploymentEnvironmentKind.Development;
                    break;
                case DeploymentEnvironmentKind.Staging.toLowerCase():
                    environmentType = DeploymentEnvironmentKind.Staging;
                    break;
                case DeploymentEnvironmentKind.Production.toLowerCase():
                    environmentType = DeploymentEnvironmentKind.Production;
                    break;
                default:
                    environmentType = environment;
                    break;
            }
        }
        this.type = environmentType ?? DeploymentEnvironmentKind.Development;
    }

    /**
     * Check for a test environment.
     *
     * @returns true when running in test, false otherwise.
     */
    get isTest(): boolean {
        return this.type === DeploymentEnvironmentKind.Test;
    }

    /**
     * Check for a development environment.
     *
     * @returns true when running in development, false otherwise.
     */
    get isDevelopment(): boolean {
        return this.type === DeploymentEnvironmentKind.Development;
    }

    /**
     * Check for a staging environment.
     *
     * @returns true when running in staging, false otherwise.
     */
    get isStaging(): boolean {
        return this.type === DeploymentEnvironmentKind.Staging;
    }

    /**
     * Check for a production environment.
     *
     * @returns true when running in production, false otherwise.
     */
    get isProduction(): boolean {
        return this.type === DeploymentEnvironmentKind.Production;
    }
}
