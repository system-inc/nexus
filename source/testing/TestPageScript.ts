// Dependencies - Node
import * as NodeVirtualMachine from 'node:vm';

// Compiles the JavaScript shipped by a page. Reuse the same globals object to run scripts in the same test page.
export class TestPageScript {
    private readonly script: NodeVirtualMachine.Script;

    constructor(source: string, filename?: string) {
        this.script = new NodeVirtualMachine.Script(source, { filename });
    }

    // Runs with the test's own built-ins when comparisons depend on shared prototypes.
    runInTestRealm(): unknown {
        return this.script.runInThisContext();
    }

    run(globals: object = {}): unknown {
        return this.script.runInNewContext(globals);
    }
}
