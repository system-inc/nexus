// Dependencies - Nexus
import { Prompt } from '@nexus/source/system/standard-streams/StandardInputPrompt';

export namespace ReadLine {
    /*
     * Writes the question to standard output and answers the line typed on standard input, or empty text when the input
     * ends first, where node:readline's question waited for good. Prompt.askQuestion says which of the two it was.
     */
    export async function askQuestion(query: string): Promise<string> {
        const asked = await Prompt.askQuestion(query);
        return asked.outcome === 'Answered' ? asked.answer : '';
    }
}
