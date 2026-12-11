// Holds a simulation's trace to keeping its events in order and to a hash that only the same events give.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { SimulationTrace } from '@nexus/source/testing/SimulationTrace';
import { Test } from '@nexus/source/testing/Test';

// A trace holding lines, in order.
function traceOf(lines: readonly string[]): SimulationTrace {
    const trace = new SimulationTrace();
    for(const line of lines) {
        trace.record(line);
    }
    return trace;
}

Test.group('a simulation trace', function() {
    Test.case('keeps its events in the order they happened', function() {
        Assert.equal(traceOf(['seed 1', 'step to 5 milliseconds elapsed']).lines(), [
            'seed 1',
            'step to 5 milliseconds elapsed',
        ]);
    });

    Test.case('hashes the same events the same, and other events or another order otherwise', function() {
        const hash = traceOf(['seed 1', 'fault FileSystemCrash happens']).hash();
        Assert.matches(hash, /^[0-9a-f]{64}$/u);
        Assert.equal(traceOf(['seed 1', 'fault FileSystemCrash happens']).hash(), hash);
        Assert.notEqual(traceOf(['fault FileSystemCrash happens', 'seed 1']).hash(), hash);
        Assert.notEqual(traceOf(['seed 1', 'fault FileSystemCrash passes']).hash(), hash);
        // Each line ends where it ends, so two lines never hash as the one line they would join into.
        Assert.notEqual(traceOf(['ab', 'c']).hash(), traceOf(['a', 'bc']).hash());
    });
});
