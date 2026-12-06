// A class whose constructor takes several arguments, one of them defaulted, and which has a method of its own.
export class ComplexClass {
    constructor(
        public name: string,
        public age: number,
        public active = true,
    ) {}

    method() {
        return `${this.name} is ${this.age} years old`;
    }
}
