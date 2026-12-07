// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { File } from '@nexus/source/file-system/File';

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
 */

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
 * sits beneath them. So the failure carries its own name, as Run.ProgramError does for a child
 * process, and `failure` says which refusal it was, so a generator can branch on it rather than on
 * the message. The message stays the diagnosis: where cohere was looked for, or what it said.
 */
export class FormatSourceError extends Error {
    override readonly name = 'FormatSourceError';

    constructor(
        public readonly failure: FormatSourceFailureType,
        message: string,
    ) {
        super(`formatSource: ${message}`);
    }
}

/*
 * Where cohere is looked for, in order, the way Structure's runCohere looks: the project's own
 * install (`pnpm add -D @system-inc/cohere` links it into node_modules/.bin), then each PATH entry.
 * The project is the working directory, where a generator is run from, as it was for Prettier.
 */
function cohereCandidatePaths(): string[] {
    const pathCandidates = (process.env.PATH ?? '')
        .split(NodePath.delimiter)
        .filter(function(pathDirectory) {
            return pathDirectory !== '';
        })
        .map(function(pathDirectory) {
            return NodePath.resolve(pathDirectory, cohereBinaryFileName);
        });
    return [
        ...new Set([NodePath.join(process.cwd(), 'node_modules', '.bin', cohereBinaryFileName), ...pathCandidates]),
    ];
}

/*
 * Finds cohere, or throws naming everywhere it looked.
 *
 * Never a fallback to returning the source as given. A generator that wrote unformatted code
 * because no formatter was found would commit churn the next gate run rewrites, wherever it ran,
 * and nothing in its output would say why. A broken override is fatal even with an install
 * sitting on PATH: whoever set it named the binary they want.
 */
function resolveCohereBinary(): string {
    const overridePath = process.env[cohereBinaryOverrideVariable];
    if(overridePath !== undefined && overridePath !== '') {
        if(File.exists(overridePath)) return overridePath;
        throw new FormatSourceError(
            'OverrideMissing',
            `$${cohereBinaryOverrideVariable} names ${overridePath}, which does not exist, so nothing was formatted.`,
        );
    }

    const candidates = cohereCandidatePaths();
    const found = candidates.find(function(candidatePath) {
        return File.exists(candidatePath);
    });
    if(found !== undefined) return found;
    throw new FormatSourceError(
        'CohereNotFound',
        `no cohere binary found, so nothing was formatted. Looked, in order: ` +
            `$${cohereBinaryOverrideVariable} (unset), ${candidates.join(', ')}. ` +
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
export function formatSource(source: string, filePath: string): Promise<string> {
    return new Promise<string>(function(resolve, reject) {
        // Resolved inside the promise, so a missing binary is a rejection the caller's await
        // receives, like every other failure here, rather than a throw at the call.
        const cohereBinaryPath = resolveCohereBinary();

        // The override is resolved and removed from the child's environment: the dispatcher honors
        // it too, and handed both the variable and the binary it names, it resolves to itself and
        // loops.
        const environment = { ...process.env };
        delete environment[cohereBinaryOverrideVariable];

        const child = NodeChildProcess.spawn(cohereBinaryPath, ['--fix', '--format', '--stdin-filepath', filePath], {
            env: environment,
            stdio: ['pipe', 'pipe', 'pipe'],
        });

        // Decoded as UTF-8 by the streams themselves, so a character split across two chunks
        // arrives whole.
        let formatted = '';
        let errorOutput = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', function(text: string) {
            formatted += text;
        });
        child.stderr.on('data', function(text: string) {
            errorOutput += text;
        });
        child.on('error', function(error) {
            reject(new FormatSourceError('CohereNotRunnable', `could not run ${cohereBinaryPath}: ${error.message}`));
        });
        child.on('close', function(code) {
            if(code !== 0) {
                reject(
                    new FormatSourceError(
                        'CohereFailed',
                        `${cohereBinaryPath} exited ${code} formatting ${filePath}, ` +
                            `so nothing was formatted: ${errorOutput.trim()}`,
                    ),
                );
                return;
            }
            resolve(formatted);
        });
        child.stdin.end(source);
    });
}
