// An abstract class, which has a constructor but can't be constructed itself; ConcreteClass extends it.
export abstract class AbstractClass {
    constructor(public id: number) {}
    abstract abstractMethod(): void;
}
