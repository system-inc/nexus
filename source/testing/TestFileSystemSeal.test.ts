/*
 * Checks that Test.ts runs each case and its per-case hooks under the file system seal in report mode: a planted test
 * file runs in a node:test run of its own, with node's `tap` reporter, which prints what a case logged as diagnostics.
 * The planted file sits in a temporary directory, which is outside the project its run starts in, so the planted
 * file's own directory stands in for the rest of the machine.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

// A test file whose cases, and one hook, each reach the file system inside or outside what the seal allows.
const plantedSource = `
import * as NodePath from 'node:path';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

Test.group('cases', function() {
    Test.case('reads a file outside the project, which goes ahead', function() {
        const read = File.readText(import.meta.filename);
        Assert.succeeded(read);
        Assert.contains(read.text, 'Test.group');
    });

    Test.case('reads in the project and reads and writes in its temporary directory', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'Inside.txt');
        Assert.succeeded(File.write(path, 'text'));
        Assert.succeeded(File.readText(path));
        Assert.true(File.exists(NodePath.join(process.cwd(), 'package.json')));
    });

    Test.case('writes in the project, outside its temporary directories', function() {
        // The directory isn't there, so the write the seal lets go ahead fails and leaves nothing behind.
        Assert.failed(File.write(NodePath.join(process.cwd(), 'no-such-directory-of-the-seal', 'Written.txt'), 'text'));
    });
});

Test.group('hooks', function() {
    Test.beforeEach(function() {
        File.missing(NodePath.join(import.meta.dirname, 'Hook.txt'));
    });

    Test.case('runs after a hook that reads outside the project', function() {
        Assert.true(true);
    });
});
`;

// What the planted run printed, and how it ended.
interface PlantedRunInterface {
    readonly exitCode: number | null;
    readonly output: string;
}

// Writes the planted file into directory and runs it under node:test with the `tap` reporter, from the working directory.
function runPlanted(directory: string): PlantedRunInterface {
    Assert.succeeded(File.write(NodePath.join(directory, 'Planted.ts'), plantedSource));
    // Loaded as a module, as the tree's own test files are, so the planted file reads import.meta.dirname.
    Assert.succeeded(File.write(NodePath.join(directory, 'package.json'), '{ "type": "module" }\n'));
    // The run is a node:test run of its own, not a child of this one, so the variable that marks a child is left out.
    const environment = { ...process.env };
    Reflect.deleteProperty(environment, 'NODE_TEST_CONTEXT');
    const run = NodeChildProcess.spawnSync(
        process.execPath,
        ['--import', 'tsx', '--test', '--test-reporter=tap', NodePath.join(directory, 'Planted.ts')],
        { cwd: process.cwd(), env: environment, encoding: 'utf8' },
    );
    return { exitCode: run.status, output: `${run.stdout}${run.stderr}` };
}

// What one planted case came to: whether it passed, and the lines the seal said beside it, each shortened to what it
// was refused, the name of the path, and the function, so the lines read the same on every machine.
interface PlantedCaseInterface {
    readonly passed: boolean;
    readonly lines: readonly string[];
}

/*
 * Each planted case by name, read from the `tap` reporter's output, where what a case logged follows its own ok line
 * as diagnostics: "would refuse: read outside the project: /a/b/Planted.ts (File.readText, /a/b/Planted.ts:9)" reads
 * as "read outside the project: Planted.ts (File.readText)".
 */
function plantedCases(output: string): ReadonlyMap<string, PlantedCaseInterface> {
    const cases = new Map<string, { passed: boolean; lines: string[] }>();
    let current: { passed: boolean; lines: string[] } | undefined;
    for(const outputLine of output.split('\n')) {
        const line = outputLine.trim();
        const verdict = /^(not )?ok \d+ - (.+)$/u.exec(line);
        const caseName = verdict?.[2];
        if(verdict !== null && caseName !== undefined) {
            current = { passed: verdict[1] === undefined, lines: [] };
            cases.set(caseName, current);
            continue;
        }
        const refusal = /^# would refuse: (.+?): (.+) \((\S+), .+\)$/u.exec(line);
        if(refusal !== null && current !== undefined) {
            current.lines.push(`${refusal[1] ?? ''}: ${NodePath.basename(refusal[2] ?? '')} (${refusal[3] ?? ''})`);
        }
    }
    return cases;
}

Test.group('the file system seal', function() {
    Test.case(
        'logs each case and per-case hook that reaches outside what it may, and fails none of them',
        function(testContext) {
            const run = runPlanted(testContext.temporaryDirectory());

            Assert.equal(run.exitCode, 0, run.output);
            const cases = plantedCases(run.output);
            Assert.equal(
                {
                    outside: cases.get('reads a file outside the project, which goes ahead'),
                    inside: cases.get('reads in the project and reads and writes in its temporary directory'),
                    writing: cases.get('writes in the project, outside its temporary directories'),
                    hook: cases.get('runs after a hook that reads outside the project'),
                },
                {
                    outside: { passed: true, lines: ['read outside the project: Planted.ts (File.readText)'] },
                    inside: { passed: true, lines: [] },
                    writing: {
                        passed: true,
                        lines: ["write outside the case's temporary directories: Written.txt (File.write)"],
                    },
                    hook: { passed: true, lines: ['read outside the project: Hook.txt (File.missing)'] },
                },
                run.output,
            );
        },
    );
});
