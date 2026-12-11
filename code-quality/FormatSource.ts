// Dependencies - Nexus
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { File, type FileInterface } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import { Program, type ProgramInterface } from '@nexus/source/system/Program';

/*
 * Formats a source string the way the project's gate would format the file at `filePath`, through
 * cohere: the generated artifacts (the GraphQL SDL and its metadata, drizzle.config.ts, the
 * generated schema stub, the locked migrations file) are run through this before they are written
 * or compared, so committed generated files are already formatted, and the gate and the generators
 * never fight over formatting. The drift checks compare formatted output against the formatted file.
 *
 * It used to call Prettier, which left every consuming repository, and this shelf, depending on it.
 * Cohere formats natively and matches the Prettier fork on our corpora, so the same answer comes
 * from the binary the gate already runs, and no package is imported at all: this is a process
 * spawn, which keeps the command-line shelf free of npm dependencies.
 *
 * The answer is `cohere --fix --format --stdin-filepath <filePath>`: the source in on stdin, what
 * the gate would write for that path out on stdout, nothing written to disk. Options resolve from
 * the file's own directory, as Prettier's `resolveConfig(filePath)` did.
 *
 * Finding cohere asks the file system whether a binary is there and the program capability for the
 * first one on `PATH`, and formatting runs it through the program capability, so both are handed in:
 * File and Program unless the caller gives others, as a test gives fakes that run nothing.
 */

// The capabilities formatSource reaches through, each File's or Program's when not given.
export interface FormatSourceCapabilitiesInterface {
    readonly file?: Pick<FileInterface, 'exists'>;
    readonly program?: Pick<ProgramInterface, 'findOnPath' | 'runAsynchronously'>;
}

/*
 * The cohere dispatcher's own override variable, spelled the same so one export redirects every
 * caller to the same binary. An absolute path, so what it selects is stated rather than resolved.
 */
const cohereBinaryOverrideVariable = 'COHERE_BINARY';

const cohereBinaryFileName = process.platform === 'win32' ? 'cohere.exe' : 'cohere';

// The ways formatSource refuses, each a reason a generator wrote nothing.
export type FormatSourceFailureType = 'OverrideMissing' | 'CohereNotFound' | 'CohereNotRunnable' | 'CohereFailed';

/*
 * A refusal from formatSource, named rather than a bare Error.
 *
 * Base lints this shelf with `base/no-bare-throw`, and nexus cannot raise through Base's tiers: it
 * sits beneath them. The `failure` field identifies the refusal so a generator can branch on it.
 * The message explains where cohere was looked for or what it said.
 */
export class FormatSourceError extends Error {
    public readonly failure: FormatSourceFailureType;
    override readonly name = 'FormatSourceError';

    constructor(failure: FormatSourceFailureType, message: string) {
        super(`formatSource: ${message}`);
        this.failure = failure;
    }
}

/*
 * Where the project's own cohere is, the first place looked, the way Structure's runCohere looks:
 * `pnpm add -D @system-inc/cohere` links it into node_modules/.bin. The project is the working
 * directory, where a generator is run from, as it was for Prettier.
 */
function installedCoherePath(): string {
    return Path.join(Process.workingDirectory(), 'node_modules', '.bin', cohereBinaryFileName);
}

/*
 * Finds cohere, or throws naming everywhere it looked.
 *
 * Never a fallback to returning the source as given. A generator that wrote unformatted code
 * because no formatter was found would commit churn the next gate run rewrites, wherever it ran,
 * and nothing in its output would say why. A broken override is fatal even with an install
 * sitting on `PATH`: whoever set it named the binary they want.
 */
function resolveCohereBinary(
    file: Pick<FileInterface, 'exists'>,
    program: Pick<ProgramInterface, 'findOnPath'>,
): string {
    const overridePath = EnvironmentVariables.get(cohereBinaryOverrideVariable);
    if(overridePath !== undefined && overridePath !== '') {
        if(file.exists(overridePath)) return overridePath;
        throw new FormatSourceError(
            'OverrideMissing',
            `$${cohereBinaryOverrideVariable} names ${overridePath}, which does not exist, so nothing was formatted.`,
        );
    }

    // The project's own install first, then the first cohere on `PATH`, as a shell finds it.
    const installed = installedCoherePath();
    if(file.exists(installed)) return installed;
    const onPath = program.findOnPath(cohereBinaryFileName, EnvironmentVariables.get('PATH'));
    if(onPath !== undefined) return onPath;
    throw new FormatSourceError(
        'CohereNotFound',
        `no cohere binary found, so nothing was formatted. Looked, in order: ` +
            `$${cohereBinaryOverrideVariable} (unset), ${installed}, then each directory on PATH ` +
            `(${EnvironmentVariables.get('PATH') ?? 'unset'}). ` +
            `Install it in the project with: pnpm add -D @system-inc/cohere, or put a cohere on PATH.`,
    );
}

/**
 * Format `source` as the gate would format the file at `filePath`: `cohere --fix --format` over it,
 * computed from `source` rather than the disk. The file type comes from the extension and the options
 * from the file's directory.
 *
 * Throws, with cohere's own words, when cohere is missing or fails. A source that does not parse, or
 * a file type cohere does not format, comes back as given, as the gate leaves such a file alone.
 */
export async function formatSource(
    source: string,
    filePath: string,
    capabilities: FormatSourceCapabilitiesInterface = {},
): Promise<string> {
    const file = capabilities.file ?? File;
    const program = capabilities.program ?? Program;
    const binary = resolveCohereBinary(file, program);
    // The dispatcher must not inherit its own override, or it starts itself again.
    const result = await program.runAsynchronously(binary, ['--fix', '--format', '--stdin-filepath', filePath], {
        environmentChanges: { [cohereBinaryOverrideVariable]: undefined },
        input: { text: source },
        maximumOutputBytes: Infinity,
    });
    if(result.outcome === 'Success') return result.standardOutput;
    if(result.processIdentifier === undefined) {
        throw new FormatSourceError('CohereNotRunnable', `could not run ${binary}: ${result.message}`);
    }
    throw new FormatSourceError(
        'CohereFailed',
        `${binary} exited ${result.exitCode ?? 'null'} formatting ${filePath}, so nothing was formatted: ${result.standardError.trim()}`,
    );
}
