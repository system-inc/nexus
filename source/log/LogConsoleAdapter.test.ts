// Holds the page's log to the console method each level goes to, with its values as they are, run in a child whose
// console the script replaces, since this process's console is the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

Test.group('LogConsoleAdapter', function() {
    Test.case('hands each level to its own console method, the values as they are', function() {
        const adapterModule = Path.join(import.meta.dirname, 'LogConsoleAdapter.ts');
        // Each console method the script replaces writes its name and whether it was handed the very object logged.
        const script =
            `import { LogConsoleAdapter } from ${encodeJson(adapterModule)};\n` +
            'const detail = { attempt: 2 };\n' +
            "for(const method of ['error', 'warn', 'log', 'info', 'debug']) {\n" +
            '    console[method] = function(...values) {\n' +
            "        process.stdout.write(method + ' ' + values.length + ' ' + String(values[1] === detail) + '\\n');\n" +
            '    };\n' +
            '}\n' +
            "LogConsoleAdapter.say('Error', ['failed', detail]);\n" +
            "LogConsoleAdapter.say('Warning', ['declined', detail]);\n" +
            "LogConsoleAdapter.say('Information', ['done', detail]);\n" +
            "LogConsoleAdapter.say('Debug', ['looked', detail]);\n";
        const result = Program.run(Process.runtimePath(), ['--import', 'tsx', '--input-type=module', '--eval', script]);

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'error 2 true\nwarn 2 true\nlog 2 true\ndebug 2 true\n');
    });
});
