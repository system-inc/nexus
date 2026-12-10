/*
 * Importing this enters Node's environment as the program's (see Environment.ts). A launcher preloads it with Node's
 * `--import`, before any module of the program evaluates, so no capability is asked before an environment is entered:
 *
 *     node --import tsx/esm --import @nexus/source/environment/EnterNodeEnvironment program.ts
 *
 * and an entry with no launcher of its own imports it first, since imports evaluate in the order they are written.
 * Importing it again does nothing.
 *
 * It enters Node's environment only when the program has entered none: a test that loads a program's entry runs in
 * the test environment its runner entered first (EnterTestEnvironment.ts), and the entry runs in that one too.
 */

// Dependencies - Nexus
import { enteredEnvironment, enterEnvironment } from '@nexus/source/environment/Environment';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';

if(enteredEnvironment() === undefined) {
    enterEnvironment(NodeEnvironment);
}
