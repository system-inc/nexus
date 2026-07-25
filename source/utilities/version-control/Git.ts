// ================================================================================================
// Git — changed-file discovery
// ================================================================================================
// Shared by base's `b` CLI and structure's `s` CLI to answer "what has changed since HEAD?"
// for the lint/format-on-changed-files commands. Pure git plumbing, no framework specifics —
// which is why it lives on the nexus floor both frameworks stand on.

import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Run a command and return its trimmed stdout.
function capture(
    command: string,
    commandArguments: string[],
    directory: string,
): string {
    const result = NodeChildProcess.spawnSync(command, commandArguments, {
        cwd: directory,
        encoding: 'utf8',
    });
    return (result.stdout ?? '').trim();
}

// Every file changed since HEAD across the repo AND its submodules: unstaged, staged, and
// untracked (git-ignored files excluded via --exclude-standard, deletions excluded via
// --diff-filter=d). Submodule paths come from .gitmodules and are prefixed so the returned
// paths are relative to `root`. Sorted + de-duplicated.
export function getChangedFiles(root: string): string[] {
    const files = new Set<string>();

    function collectFrom(directory: string, prefix: string): void {
        const changed = capture(
            'git',
            ['diff', '--name-only', '--diff-filter=d', 'HEAD'],
            directory,
        );
        const staged = capture(
            'git',
            ['diff', '--name-only', '--diff-filter=d', '--cached'],
            directory,
        );
        const untracked = capture(
            'git',
            ['ls-files', '--others', '--exclude-standard'],
            directory,
        );

        [changed, staged, untracked].forEach(function (output) {
            output
                .split('\n')
                .filter(Boolean)
                .forEach(function (file) {
                    files.add(prefix ? `${prefix}/${file}` : file);
                });
        });
    }

    collectFrom(root, '');

    const gitModulesPath = NodePath.join(root, '.gitmodules');
    if (NodeFileSystem.existsSync(gitModulesPath)) {
        const gitModules = NodeFileSystem.readFileSync(gitModulesPath, 'utf8');
        const paths = [...gitModules.matchAll(/path\s*=\s*(.+)/g)].map(
            function (matchResult) {
                return matchResult[1]!.trim();
            },
        );
        for (const subPath of paths) {
            const fullPath = NodePath.join(root, subPath);
            if (NodeFileSystem.existsSync(fullPath)) {
                collectFrom(fullPath, subPath);
            }
        }
    }

    return [...files].sort();
}
