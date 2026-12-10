/*
 * This process as Node runs it, through its `process` object: the Process every call in Process.ts asks outside every
 * run of runWithProcess, and the only code there that ends this process, reads how it was started, asks after another
 * by signal 0, changes its environment variables, or reads or moves its working directory.
 */

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import type { ProcessAdapterInterface } from '@nexus/source/system/Process';

export const ProcessNativeAdapter: ProcessAdapterInterface = {
    exit: function(exitCode) {
        return process.exit(exitCode);
    },
    /*
     * `import.meta.main` would say this, but under tsx it is undefined both as the entry and as an import, so the check
     * compares real paths instead: the script node was given and the module's own file, each resolved through symbolic
     * links, so a relative path, another working directory or a linked checkout still match. When either path can't be
     * resolved the module can't be shown to be the entry, and the answer is false, the side that runs nothing.
     */
    isEntryPoint: function(moduleUrl) {
        const entryPath = process.argv[1];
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
    environmentVariables: function() {
        return process.env;
    },
    setEnvironmentVariable: function(name, value) {
        if(value === undefined) {
            Reflect.deleteProperty(process.env, name);
        }
        else {
            process.env[name] = value;
        }
    },
    workingDirectory: function() {
        return process.cwd();
    },
    changeWorkingDirectory: function(directory) {
        process.chdir(directory);
    },
};
