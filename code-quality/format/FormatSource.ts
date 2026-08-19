/*
 * The one place on this shelf that reaches for a package, and the reasoning is worth stating so the
 * next person does not read it as the rule quietly eroding.
 *
 * Nexus takes no npm dependencies, because a shelf that anything imports cannot drag a Node-only
 * package into a browser bundle. Two things make this the exception rather than the first crack.
 * `prettier` here is `@system-inc/prettier`, aliased in every repository that consumes Nexus, so it
 * is part of the toolchain rather than a third party we do not control. And it sits on the
 * command-line shelf, which is Node-only by definition, so nothing browser-facing can
 * reach it by accident.
 *
 * The import below is also lazy on purpose. Merely importing a module that might format does not
 * pull Prettier's CJS to ESM shim into the graph; nothing loads it until a format actually happens.
 *
 * Formats a source string through the consuming project's own Prettier config,
 * exactly as `prettier --write <filePath>` would (including plugins like import
 * sorting). The config is resolved from the given path, never hardcoded, so base
 * stays project-agnostic.
 *
 * The motivating use is generated artifacts (the generated schema,
 * drizzle.config.ts, the GraphQL SDL): running the generator output through this
 * before it is written or compared keeps committed generated files prettier-clean,
 * so the whole-tree prettier run and the generators never fight over formatting
 * (the drift checks compare formatted-output against formatted-file). But nothing
 * here is generator-specific, so it formats any source the same way.
 */

/**
 * Format `source` exactly as `prettier --write <filePath>` would. The parser is
 * inferred from the file extension and the options come from the project's own
 * resolved Prettier configuration (or Prettier's defaults when the project has
 * none — matching what its prettier runs would do in that case too).
 *
 * Prettier is imported lazily, inside the call, so that merely importing a
 * module which *might* format (e.g. the drizzle boilerplate generator, which
 * also exports the non-formatting drift checker) does not pull Prettier's
 * heavy CJS→ESM shim into the module graph. Nothing loads it until a format
 * actually happens.
 */
export async function formatSource(source: string, filePath: string): Promise<string> {
    const prettier = await import('prettier');
    const configuration = await prettier.resolveConfig(filePath);
    return prettier.format(source, {
        ...configuration,
        filepath: filePath,
    });
}
