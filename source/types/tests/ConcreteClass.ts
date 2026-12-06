// Dependencies - Nexus
import { AbstractClass } from '@nexus/source/types/tests/AbstractClass';

// A class that extends AbstractClass, adding an argument to its constructor.
export class ConcreteClass extends AbstractClass {
    constructor(
        id: number,
        public name: string,
    ) {
        super(id);
    }
    abstractMethod(): void {
        // Implementation
    }
}
