// Holds a simulation's faults to deciding from the seed alone, each decision in the trace, and each fault name to a
// stream of its own.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { SimulationFaults } from '@nexus/source/testing/SimulationFaults';
import { SimulationTrace } from '@nexus/source/testing/SimulationTrace';
import { Test } from '@nexus/source/testing/Test';

// Whether a write fails, asked count times under seed at rate.
function writeFailures(seed: number, rate: number, count: number): boolean[] {
    const faults = new SimulationFaults(seed, new SimulationTrace());
    return Array.from({ length: count }, function() {
        return faults.happens('FileSystemWriteFails', rate);
    });
}

Test.group('simulation faults', function() {
    Test.case('decide the same way for the same seed, and another way for another', function() {
        Assert.equal(writeFailures(11, 0.5, 40), writeFailures(11, 0.5, 40));
        Assert.notEqual(writeFailures(11, 0.5, 40), writeFailures(12, 0.5, 40));
    });

    Test.case('happen about as often as their rate says', function() {
        const happened = writeFailures(3, 0.25, 4000).filter(Boolean).length;
        Assert.between(happened, 850, 1150);
    });

    Test.case('never happen at rate 0 and always at rate 1', function() {
        Assert.equal(writeFailures(5, 0, 20).filter(Boolean).length, 0);
        Assert.equal(writeFailures(5, 1, 20).filter(Boolean).length, 20);
    });

    Test.case('say each decision in the trace, and leave a fault turned off out of it', function() {
        const trace = new SimulationTrace();
        const faults = new SimulationFaults(8, trace);
        faults.happens('FileSystemCrash', 0, '/never');
        faults.happens('FileSystemCrash', 1, '/always');
        faults.pick('FileSystemCrashRecovery', ['AsFlushed', 'AsWritten', 'Torn'], '/a.txt');
        faults.integerBelow('FileSystemTornLength', 1, '/a.txt');
        Assert.equal(trace.lines().length, 3);
        Assert.equal(trace.lines()[0], 'fault FileSystemCrash /always happens');
        Assert.matches(
            trace.lines()[1] ?? '',
            /^choice FileSystemCrashRecovery \/a\.txt (?:AsFlushed|AsWritten|Torn)$/u,
        );
        Assert.equal(trace.lines()[2], 'choice FileSystemTornLength /a.txt 0 of 1');
    });

    Test.case('draw each fault from a stream of its own, so turning one on moves no other', function() {
        const alone = new SimulationFaults(21, new SimulationTrace());
        const beside = new SimulationFaults(21, new SimulationTrace());
        const crashesAlone: boolean[] = [];
        const crashesBeside: boolean[] = [];
        for(let index = 0; index < 30; index++) {
            crashesAlone.push(alone.happens('FileSystemCrash', 0.3));
            beside.happens('FileSystemWritePartial', 0.5);
            crashesBeside.push(beside.happens('FileSystemCrash', 0.3));
        }
        Assert.equal(crashesBeside, crashesAlone);
    });

    Test.case('refuse a rate outside 0 to 1', function() {
        const faults = new SimulationFaults(1, new SimulationTrace());
        for(const rate of [-0.1, 1.5, Number.NaN]) {
            Assert.throws(
                function() {
                    faults.happens('FileSystemWriteFails', rate);
                },
                { name: 'RangeError' },
                String(rate),
            );
        }
    });
});
