/*
 * This process as Node runs it, through its `process` object: the Process every call in Process.ts asks outside every
 * run of runWithProcess, and the only code there that ends this process, replaces it with another program, reads how it
 * was started and which runtime runs it, asks after another by signal 0, reads or moves its working directory, or talks
 * to the process that started it.
 */

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import type { ProcessAdapterInterface, ProcessReplacementFailureKindType } from '@nexus/source/system/Process';
import type { ProgramProcessMessageChannelInterface } from '@nexus/source/system/ProgramTypes';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';
import { nativeMessageChannel } from '@nexus/source/system/program/NativeProgramMessageChannel';

// The shared kinds a refused replacement's code may say (SystemFailure.ts); any other reads as Other.
const replacementFailureKinds = [
    'NotFound',
    'AccessDenied',
    'NotPermitted',
    'ArgumentsTooLong',
    'NotExecutable',
    'TooManyOpen',
] as const satisfies readonly ProcessReplacementFailureKindType[];

// The channel to this process's parent, made the first time it is asked for, so every ask shares it.
let parentChannel: ProgramProcessMessageChannelInterface | undefined;

// Each spelling Node takes of `--eval` and `--print`, which run the code given in place of a script.
const evaluatedCodePattern = /^(-e|-p|-pe|--eval|--print)(=.*)?$/su;

/*
 * Where this process's arguments begin in `process.argv`: after the runtime and the script, or after the runtime alone
 * when Node was handed code to run with `--eval` or `--print`, since it then holds no script and the first argument
 * stands where the script would.
 */
function argumentsStart(): number {
    return process.execArgv.some((argument) => evaluatedCodePattern.test(argument)) ? 1 : 2;
}

export const ProcessNativeAdapter: ProcessAdapterInterface = {
    exit: function(exitCode) {
        return process.exit(exitCode);
    },
    /*
     * Node's `process.execve`, which is there from Node 22.15 and 23.5 and never on Windows; where it isn't, the
     * replacement answers Unavailable. It takes the program's arguments with its own name first, so path goes first,
     * and an environment of text alone, refusing a name whose value is unset, so those are left out here.
     *
     * Where the system refuses the program, Node 24 ends this process inside Node, printing the error's name, and a
     * later Node throws the error, the process going on as it was; that error, the one an `execve` call raised, is
     * answered as the failure it names. Anything else thrown, a TypeError for arguments Node won't take, is the
     * caller's defect and goes on up.
     */
    replaceWith: function(path, programArguments, environmentVariables) {
        if(typeof process.execve !== 'function') {
            return {
                outcome: 'Failure',
                failure: 'Unavailable',
                code: undefined,
                message:
                    "this runtime can't replace a process with another program: Node has `process.execve` from 22.15 " +
                    `and 23.5, and never on Windows, and this is Node ${process.version} on ${process.platform}`,
            };
        }
        const environment: Record<string, string> = {};
        for(const [name, value] of Object.entries(environmentVariables)) {
            if(value !== undefined) {
                environment[name] = value;
            }
        }
        try {
            // `NodeJS.ProcessEnv` may be widened by any package in the consuming project, as Next's requires
            // `NODE_ENV`, so the plain dictionary is narrowed only here, where it crosses into Node's typings, as
            // Program's native adapter does.
            return process.execve(path, [path, ...programArguments], environment as NodeJS.ProcessEnv);
        }
        catch(error) {
            if(isErrorNumberException(error) && error.syscall === 'execve' && error.code !== undefined) {
                return {
                    outcome: 'Failure',
                    failure: failureKindFromSystemNameAmong(error.code, replacementFailureKinds),
                    code: error.code,
                    message: `${path} couldn't replace this process: ${error.message}`,
                };
            }
            throw error;
        }
    },
    arguments: function() {
        return process.argv.slice(argumentsStart());
    },
    // Node resolves the script it was given to an absolute path before any module runs.
    scriptPath: function() {
        return argumentsStart() === 2 ? process.argv[1] : undefined;
    },
    /*
     * `import.meta.main` would say this, but under tsx it is undefined both as the entry and as an import, so the check
     * compares real paths instead: the script node was given and the module's own file, each resolved through symbolic
     * links, so a relative path, another working directory or a linked checkout still match. When either path can't be
     * resolved the module can't be shown to be the entry, and the answer is false, the side that runs nothing.
     */
    isEntryPoint: function(moduleUrl) {
        const entryPath = ProcessNativeAdapter.scriptPath();
        if(entryPath === undefined) {
            return false;
        }
        const entryFile = File.realPath(entryPath);
        const moduleFile = File.realPath(Path.fromFileUrl(moduleUrl));
        return (
            entryFile.outcome === 'Success' &&
            moduleFile.outcome === 'Success' &&
            entryFile.realPath === moduleFile.realPath
        );
    },
    runtimePath: function() {
        return process.execPath;
    },
    /*
     * Only a positive whole number names one process. Zero names this process's group and a negative number a group or
     * every process this user owns, so asking about them would answer for many processes at once; they answer false
     * here without asking, as does any number that isn't a process id. A process that exists but belongs to someone
     * else answers `EPERM`, and it is running, so it answers true. Only `ESRCH`, no such process, answers false;
     * anything else the system says is thrown on, since this question has no other answer.
     */
    isRunning: function(processIdentifier) {
        if(!Number.isSafeInteger(processIdentifier) || processIdentifier < 1) {
            return false;
        }
        try {
            // Signal 0 checks for the process and sends nothing.
            process.kill(processIdentifier, 0);
            return true;
        }
        catch(error) {
            if(isErrorNumberException(error) && error.code === 'EPERM') {
                return true;
            }
            if(isErrorNumberException(error) && error.code === 'ESRCH') {
                return false;
            }
            throw error;
        }
    },
    workingDirectory: function() {
        return process.cwd();
    },
    changeWorkingDirectory: function(directory) {
        process.chdir(directory);
    },
    // Node gives a process send only when it was started with a message channel.
    parentMessageChannel: function() {
        if(process.send === undefined) return undefined;
        parentChannel ??= nativeMessageChannel(process);
        return parentChannel;
    },
};
