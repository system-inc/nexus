// Holds openInDefaultApplication to what it starts, through a Program that records it and opens nothing.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { openInDefaultApplication } from '@nexus/source/system/OpenInDefaultApplication';
import { type ProgramAdapterInterface, runWithProgram } from '@nexus/source/system/Program';
import { scriptedProcess } from '@nexus/source/testing/ProgramScript';
import { Test } from '@nexus/source/testing/Test';

Test.case('starts open on the target in the background, through the Program in effect', async function(testContext) {
    const started = Promise.withResolvers<void>();
    const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
        startProcess: function(specification) {
            started.resolve();
            return scriptedProcess(specification, { processIdentifier: 7 });
        },
    });

    runWithProgram(program, function() {
        openInDefaultApplication('/stand-in/Report.html');
    });
    await started.promise;

    Assert.has(program.calls.startProcess, [
        [
            {
                command: 'open',
                commandArguments: ['/stand-in/Report.html'],
                input: 'Ignore',
                standardOutput: 'Ignore',
                standardError: 'Ignore',
                startNewSession: true,
            },
        ],
    ]);
});
