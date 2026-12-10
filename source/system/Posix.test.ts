/*
 * Holds the POSIX capability to asking the system it runs on: Node's binding answers this host's numbers, Posix answers
 * whatever POSIX numbering the work was handed, so a simulation can hold code to another system's numbers, and an
 * environment without POSIX, the WebBrowser environment among them, refuses by name rather than answer a number it
 * doesn't have.
 */

// Dependencies - Nexus
import { environmentHold } from '@nexus/source/environment/Environment';
import { WebBrowserEnvironment } from '@nexus/source/environment/environments/WebBrowserEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import type { PosixAdapterInterface } from '@nexus/source/system/Posix';
import { Posix, runWithPosix } from '@nexus/source/system/Posix';
import { PosixNativeAdapter } from '@nexus/source/system/posix/PosixNativeAdapter';
import { Test } from '@nexus/source/testing/Test';

// Linux's numbering for the signals where it differs from macOS's, as a simulation would hand it in.
const posixLinuxAdapter: PosixAdapterInterface = {
    signalNumber: function(signal) {
        return signal === 'SIGUSR1' ? 10 : signal === 'SIGUSR2' ? 12 : PosixNativeAdapter.signalNumber(signal);
    },
    errorName: PosixNativeAdapter.errorName,
};

Test.group('PosixNativeAdapter', function() {
    Test.case('answers the numbers POSIX fixes for the signals every system shares', function() {
        Assert.equal(PosixNativeAdapter.signalNumber('SIGHUP'), 1);
        Assert.equal(PosixNativeAdapter.signalNumber('SIGINT'), 2);
        Assert.equal(PosixNativeAdapter.signalNumber('SIGKILL'), 9);
        Assert.equal(PosixNativeAdapter.signalNumber('SIGTERM'), 15);
    });

    Test.case('uses the host table for signals outside the portable set', function() {
        if(process.platform === 'darwin') {
            Assert.equal(PosixNativeAdapter.signalNumber('SIGINFO'), 29);
            Assert.throws(() => PosixNativeAdapter.signalNumber('SIGPWR'), { message: /SIGPWR/u });
        }
        else if(process.platform === 'linux') {
            Assert.true(PosixNativeAdapter.signalNumber('SIGPWR') > 0);
            Assert.throws(() => PosixNativeAdapter.signalNumber('SIGINFO'), { message: /SIGINFO/u });
        }
    });

    Test.case('names a positive errno as the system reported it', function() {
        Assert.equal(PosixNativeAdapter.errorName(2), 'ENOENT');
        Assert.equal(PosixNativeAdapter.errorName(13), 'EACCES');
    });
});

Test.group('Posix', function() {
    Test.case("answers the entered environment's numbering outside every run", function() {
        Assert.equal(Posix.signalNumber('SIGUSR1'), PosixNativeAdapter.signalNumber('SIGUSR1'));
        Assert.equal(Posix.errorName(2), 'ENOENT');
    });

    Test.case('answers the numbering a run hands in, and the one around it again after', function() {
        const inside = runWithPosix(posixLinuxAdapter, function() {
            return Posix.signalNumber('SIGUSR1');
        });
        Assert.equal(inside, 10);
        Assert.equal(Posix.signalNumber('SIGUSR1'), PosixNativeAdapter.signalNumber('SIGUSR1'));
    });

    Test.case('refuses by name in an environment without POSIX, as the WebBrowser environment is', function() {
        const hold = environmentHold();
        hold.enter(WebBrowserEnvironment);
        Assert.throws(
            function() {
                hold.answer('Posix', function(environment) {
                    return environment.posix;
                });
            },
            { message: /^Posix isn't in the WebBrowser environment/u },
        );
    });
});
