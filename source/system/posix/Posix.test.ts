/*
 * Holds the POSIX door to asking the system it runs on: Node's binding answers this host's numbers, the door answers
 * whatever POSIX numbering the work was handed, so a simulation can hold code to another system's numbers, and an
 * environment without POSIX, as a browser's, refuses by name rather than answer a number it doesn't have.
 */

// Dependencies - Nexus
import { environmentHold } from '@nexus/source/environment/Environment';
import { BrowserEnvironment } from '@nexus/source/environment/environments/BrowserEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { NativePosix } from '@nexus/source/system/posix/NativePosix';
import type { PosixInterface } from '@nexus/source/system/posix/Posix';
import { Posix, runWithPosix } from '@nexus/source/system/posix/Posix';
import { Test } from '@nexus/source/testing/Test';

// Linux's numbering for the signals where it differs from macOS's, as a simulation would hand it in.
const linuxPosix: PosixInterface = {
    signalNumber: function(signal) {
        return signal === 'SIGUSR1' ? 10 : signal === 'SIGUSR2' ? 12 : NativePosix.signalNumber(signal);
    },
    errorName: NativePosix.errorName,
};

Test.group('NativePosix', function() {
    Test.case('answers the numbers POSIX fixes for the signals every system shares', function() {
        Assert.equal(NativePosix.signalNumber('SIGHUP'), 1);
        Assert.equal(NativePosix.signalNumber('SIGINT'), 2);
        Assert.equal(NativePosix.signalNumber('SIGKILL'), 9);
        Assert.equal(NativePosix.signalNumber('SIGTERM'), 15);
    });

    Test.case('uses the host table for signals outside the portable set', function() {
        if(process.platform === 'darwin') {
            Assert.equal(NativePosix.signalNumber('SIGINFO'), 29);
            Assert.throws(() => NativePosix.signalNumber('SIGPWR'), { message: /SIGPWR/u });
        }
        else if(process.platform === 'linux') {
            Assert.true(NativePosix.signalNumber('SIGPWR') > 0);
            Assert.throws(() => NativePosix.signalNumber('SIGINFO'), { message: /SIGINFO/u });
        }
    });

    Test.case('names a positive errno as the system reported it', function() {
        Assert.equal(NativePosix.errorName(2), 'ENOENT');
        Assert.equal(NativePosix.errorName(13), 'EACCES');
    });
});

Test.group('Posix', function() {
    Test.case("answers the entered environment's numbering outside every run", function() {
        Assert.equal(Posix.signalNumber('SIGUSR1'), NativePosix.signalNumber('SIGUSR1'));
        Assert.equal(Posix.errorName(2), 'ENOENT');
    });

    Test.case('answers the numbering a run hands in, and the one around it again after', function() {
        const inside = runWithPosix(linuxPosix, function() {
            return Posix.signalNumber('SIGUSR1');
        });
        Assert.equal(inside, 10);
        Assert.equal(Posix.signalNumber('SIGUSR1'), NativePosix.signalNumber('SIGUSR1'));
    });

    Test.case('refuses by name in an environment without POSIX, as a browser is', function() {
        const hold = environmentHold(function(line) {
            throw new Error(`the hold fell back to a native default: ${line}`);
        });
        hold.enter(BrowserEnvironment);
        Assert.throws(
            function() {
                hold.answer('Posix', function(environment) {
                    return environment.posix;
                });
            },
            { message: /^Posix isn't in the Browser environment/u },
        );
    });
});
