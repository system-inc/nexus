// Dependencies - Node
import * as NodeReadline from 'node:readline';

export namespace ReadLine {
    export async function askQuestion(query: string): Promise<string> {
        const rl = NodeReadline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });

        return new Promise(function(resolve) {
            rl.question(query, function(ans) {
                rl.close();
                resolve(ans);
            });
        });
    }
}
