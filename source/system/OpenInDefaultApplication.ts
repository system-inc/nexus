/*
 * Open a file or URL with the macOS open command, started through the Program in effect (Program.ts), so a test handed
 * a Program of its own sees what would be opened and nothing opens. The application can keep running after this
 * process exits. Launch failures are reported as warnings because opening the result is optional.
 */

// Dependencies - Nexus
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Program } from '@nexus/source/system/Program';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';

// Opens `target` in its default application and returns at once; a failure to start warns.
export function openInDefaultApplication(target: string): void {
    void Program.startInBackground('open', [target]).then(
        function(started) {
            if(started.outcome === 'Failure') StandardError.writeLine(`Could not open ${target}: ${started.message}`);
        },
        function(error: unknown) {
            StandardError.writeLine(`Could not open ${target}: ${errorMessage(error)}`);
        },
    );
}
