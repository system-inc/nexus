/*
 * How the house starts a TypeScript program: node, with tsx's loader registered in that process so it reads
 * TypeScript, and Node's environment entered before any module of the program evaluates, so the program's capabilities
 * answer from the moment it starts. A program started this way needs no line of its own to enter an environment, since
 * its starter entered it: the environment is entered once, at the top of each process, by whoever started it.
 *
 *     Program.run(Process.runtimePath(), typeScriptProgramArguments(script, ['refresh']));
 *
 * tsx resolves from the child's working directory, as the house's checkouts each hold it, and reads the @nexus and
 * @project names through that directory's tsconfig.
 */

// Dependencies - Nexus
import { Path } from '@nexus/source/file-system/Path';

// The module whose import enters Node's environment, by its absolute path, so it is found from any working directory.
const enterNodeEnvironmentPath = Path.besideModule(import.meta, '..', 'environment', 'EnterNodeEnvironment.ts');

/*
 * The arguments node takes to run script with programArguments, the house's way: tsx's loader, then Node's environment
 * entered, then each of preloads in order, as `--import` takes them, all before the script's own modules evaluate.
 */
export function typeScriptProgramArguments(
    script: string,
    programArguments: readonly string[] = [],
    preloads: readonly string[] = [],
): string[] {
    return [
        '--import',
        'tsx/esm',
        '--import',
        enterNodeEnvironmentPath,
        ...preloads.flatMap(function(preload) {
            return ['--import', preload];
        }),
        script,
        ...programArguments,
    ];
}
