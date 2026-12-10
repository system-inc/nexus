/*
 * Importing this enters the test environment (TestEnvironment.ts) as the program's, whose TimeZone answers UTC, and
 * pins the host's zone to the same UTC, so a test that reads or prints a local time means the same on every machine.
 * Test.ts imports it first of all, and a suite runner preloads it with Node's `--import`, so it comes before every
 * module of the run.
 *
 * Importing it again does nothing. A test file that loaded a program's entry before Test.ts, so that the entry entered
 * Node's environment first, is refused here, saying so: it runs with this preloaded, as the suite runner runs it,
 * since the house's import order puts a project's modules before nexus's.
 */

// Dependencies - Nexus
import { enteredEnvironment, enterEnvironment } from '@nexus/source/environment/Environment';
import { TestEnvironment, TestTimeZone } from '@nexus/source/environment/environments/TestEnvironment';

const entered = enteredEnvironment();
if(entered !== undefined && entered.name !== TestEnvironment.name) {
    throw new Error(
        `the ${entered.name} environment was entered before the test environment, by a program's entry this test ` +
            'file loaded before Test.ts; run it with `--import @nexus/source/environment/EnterTestEnvironment`, ' +
            'as the suite runner does, so the test environment is entered before the entry',
    );
}
if(entered === undefined) {
    enterEnvironment(TestEnvironment);
    /*
     * The TimeZone capability already answers UTC here, but code that reads the host's zone without it still runs in
     * tests: Date's local getters and setters in TimeMath, DueDate, TimeSeriesProcessors and a project's own date
     * arithmetic, and Intl formatting handed no zone. Node reads TZ again each time it is set, so every date made
     * after this is in the zone a test runs in.
     */
    TestEnvironment.environmentVariables.set('TZ', TestTimeZone);
}
