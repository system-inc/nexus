// Holds openInDefaultApplication to what it starts, through a Program that records it and opens nothing.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { openInDefaultApplication } from '@nexus/source/system/OpenInDefaultApplication';
import { type ProgramAdapterInterface, runWithProgram } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

Test.case('starts open on the target in the background, through the Program in effect', async function(testContext) {
    const started = Promise.withResolvers<void>();
    const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
        startInBackground: async function() {
            started.resolve();
            return { outcome: 'Success', processIdentifier: 7 };
        },
    });

    runWithProgram(program, function() {
        openInDefaultApplication('/stand-in/Report.html');
    });
    await started.promise;

    Assert.equal(program.calls.startInBackground, [['open', ['/stand-in/Report.html'], undefined]]);
});
