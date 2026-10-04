// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import EsLintPluginReact from 'eslint-plugin-react';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusReactPlugins } from '@nexus/code-quality/lint/NexusReactLintConfiguration';

// What createElement rows need declared, since the subject imports nothing
const reactDeclaration = 'declare const React: { createElement(...values: unknown[]): unknown };\n';

/*
 * The subject is linted as a .tsx file with type information, through the react plugin consumers load or
 * through eslint-plugin-react's own, and the message ids it reports are returned.
 */
async function reportedMessageIds(source: string, unwrapped = false): Promise<unknown[]> {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-iframe-sandbox-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', jsx: 'preserve', types: [] },
            }),
        );
        NodeFileSystem.writeFileSync(NodePath.join(directory, 'Subject.tsx'), reactDeclaration + source);
        const esLint = new TypeScriptEsLintUtilities.ESLint({
            cwd: directory,
            overrideConfigFile: true,
            overrideConfig: [
                {
                    files: ['**/*.tsx'],
                    languageOptions: {
                        parser: TypeScriptEsLint.parser,
                        parserOptions: { projectService: true, tsconfigRootDir: directory },
                    },
                    plugins: { react: unwrapped ? EsLintPluginReact : NexusReactPlugins.react },
                    rules: { 'react/iframe-missing-sandbox': 'error' },
                },
            ],
        });
        const [result] = await esLint.lintFiles(['Subject.tsx']);
        assert.ok(result, 'ESLint returned no result for the subject file');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId !== 'react/iframe-missing-sandbox';
            }),
            [],
            'the subject did not parse, or another rule spoke, so this row proves nothing',
        );
        // Read through `in`, because typescript-eslint's message type leaves out the id ESLint sets on it
        return result.messages.map(function(message): unknown {
            return 'messageId' in message ? message.messageId : undefined;
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

/*
 * The rows of cohere's TestIframeMissingSandboxIsSilentOnThePairOnlyOnACrossOriginFrame, the same sources
 * with the same verdicts, so one ruling is proved in both engines (#p67vev4, #3rxx2y9). Every row is reported
 * by eslint-plugin-react's own rule, so a quiet row is the wrapper's doing and a reporting row is one the
 * origin check must not reach. The first three quiet rows are www's real embeds with the pair added.
 */
const rows: { name: string; source: string; reports: boolean }[] = [
    {
        name: 'HomePagePodcastSection.tsx:46, a template whose head fixes the origin',
        source: `declare const featuredEpisodeYouTubeVideoId: string;
<iframe src={\`https://www.youtube-nocookie.com/embed/\${featuredEpisodeYouTubeVideoId}?rel=0\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: false,
    },
    {
        name: 'PodcastEpisodePlayer.tsx:71, the same template through a const typed string',
        source: `declare const properties: { videoId: string };
const embedSource = \`https://www.youtube-nocookie.com/embed/\${properties.videoId}?rel=0&enablejsapi=1\`;
<iframe src={embedSource} sandbox="allow-scripts allow-same-origin" />;`,
        reports: false,
    },
    {
        name: 'YouTubeEmbed.tsx:23, a template off a props member',
        source: `declare const properties: { videoId: string };
<iframe src={\`https://www.youtube-nocookie.com/embed/\${properties.videoId}?rel=0\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: false,
    },
    {
        name: 'an https literal',
        source: '<iframe src="https://player.vimeo.com/video/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'an uppercase scheme',
        source: '<iframe src="HTTPS://player.vimeo.com/video/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'a protocol relative literal',
        source: '<iframe src="//player.vimeo.com/video/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'a protocol relative literal behind leading space',
        source: '<iframe src="  //player.vimeo.com/video/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'backslashes read as slashes',
        source: '<iframe src="\\\\player.vimeo.com/video/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'a data url has an opaque origin',
        source: '<iframe src="data:text/html,hello" sandbox="allow-scripts allow-same-origin" />;',
        reports: false,
    },
    {
        name: 'a plain string proves nothing',
        source: 'declare const url: string;\n<iframe src={url} sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a template with an empty head proves nothing',
        source: `declare const base: string;
<iframe src={\`\${base}/embed\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'a lone slash head may become protocol relative',
        source: `declare const path: string;
<iframe src={\`/\${path}\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'a scheme-shaped head with no delimiter yet',
        source: `declare const rest: string;
<iframe src={\`about\${rest}\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'a union of cross-origin literals',
        source: "declare const url: 'https://a.example/' | 'https://b.example/';\n<iframe src={url} sandbox=\"allow-scripts allow-same-origin\" />;",
        reports: false,
    },
    {
        name: 'a cross-origin template literal type',
        source: `declare const url: \`https://www.youtube-nocookie.com/embed/\${string}\`;
<iframe src={url} sandbox="allow-scripts allow-same-origin" />;`,
        reports: false,
    },
    {
        name: 'a spread after a relative src may replace it',
        source: 'declare const props: {};\n<iframe src="/embed.html" {...props} sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a spread with no src may supply one',
        source: 'declare const props: {};\n<iframe {...props} sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a bare src has no readable value',
        source: '<iframe src sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'createElement with an https src',
        source: 'React.createElement("iframe", { src: "https://player.vimeo.com/video/1", sandbox: "allow-scripts allow-same-origin" });',
        reports: false,
    },
    {
        name: 'createElement with a shorthand typed cross-origin',
        source: 'declare const src: \'https://a.example/\';\nReact.createElement("iframe", { src, sandbox: "allow-scripts allow-same-origin" });',
        reports: false,
    },
    {
        name: 'createElement with a spread after src',
        source: 'declare const props: {};\nReact.createElement("iframe", { src: "/embed.html", ...props, sandbox: "allow-scripts allow-same-origin" });',
        reports: true,
    },
    {
        name: 'a relative path',
        source: '<iframe src="/embed/player.html" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a bare relative reference',
        source: '<iframe src="player.html" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a colon after text that is no scheme',
        source: '<iframe src="1x:player.html" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'an underscore is no scheme character either',
        source: '<iframe src="a_b:player.html" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a literal inside an expression container',
        source: '<iframe src={"/embed/player.html"} sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'an empty src',
        source: '<iframe src="" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'about blank inherits the parent',
        source: '<iframe src="about:blank" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'about blank in capitals',
        source: '<iframe src="ABOUT:blank" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a blob url inherits its creator',
        source: '<iframe src="blob:https://phi.health/1" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a template whose head is a relative path',
        source: `declare const id: string;
<iframe src={\`/embed/\${id}\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'srcDoc wins over a cross-origin src',
        source: '<iframe src="https://player.vimeo.com/video/1" srcDoc="<p>hi</p>" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a src after a spread is the one that renders',
        source: 'declare const props: {};\n<iframe {...props} src="/embed.html" sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'one same-origin constituent is enough',
        source: "declare const url: '/embed.html' | 'https://a.example/';\n<iframe src={url} sandbox=\"allow-scripts allow-same-origin\" />;",
        reports: true,
    },
    {
        name: 'a same-origin template literal type',
        source: `declare const url: \`/embed/\${string}\`;
<iframe src={url} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'createElement with a relative src',
        source: 'React.createElement("iframe", { src: "/embed.html", sandbox: "allow-scripts allow-same-origin" });',
        reports: true,
    },
    {
        name: 'createElement with a quoted src key',
        source: 'React.createElement("iframe", { \'src\': "/embed.html", sandbox: "allow-scripts allow-same-origin" });',
        reports: true,
    },
    {
        name: 'createElement with a shorthand typed same-origin',
        source: 'declare const src: \'/embed.html\';\nReact.createElement("iframe", { src, sandbox: "allow-scripts allow-same-origin" });',
        reports: true,
    },
    {
        name: 'createElement with srcDoc',
        source: 'React.createElement("iframe", { src: "https://a.example/", srcDoc: "<p>hi</p>", sandbox: "allow-scripts allow-same-origin" });',
        reports: true,
    },
    {
        name: 'an https template whose head stops before the host is complete',
        source: `declare const host: string;
<iframe src={\`https://\${host}/embed\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'an https template whose head stops inside the host',
        source: `declare const domain: string;
<iframe src={\`https://cdn.\${domain}/embed\`} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
    {
        name: 'a const naming a relative path',
        source: 'const embedSource = \'/embed/player.html\';\n<iframe src={embedSource} sandbox="allow-scripts allow-same-origin" />;',
        reports: true,
    },
    {
        name: 'a let holding a cross-origin template, which a later write can change',
        source: `declare const id: string;
let embedSource = \`https://www.youtube-nocookie.com/embed/\${id}\`;
embedSource = embedSource + '';
<iframe src={embedSource} sandbox="allow-scripts allow-same-origin" />;`,
        reports: true,
    },
];

void test('the scripts and same-origin pair is quiet only on a frame provably loading another origin, as in cohere', async function() {
    await Promise.all(
        rows.map(async function(row) {
            assert.deepEqual(
                await reportedMessageIds(row.source, true),
                ['invalidCombination'],
                `${row.name}: eslint-plugin-react's own rule must report the pair here, or the row proves nothing`,
            );
            assert.deepEqual(await reportedMessageIds(row.source), row.reports ? ['invalidCombination'] : [], row.name);
        }),
    );
});

void test('an invalid token and a missing sandbox still report on a cross-origin frame', async function() {
    assert.deepEqual(
        await reportedMessageIds(
            '<iframe src="https://player.vimeo.com/video/1" sandbox="allow-scripts allow-bogus" />;',
        ),
        ['invalidValue'],
    );
    assert.deepEqual(await reportedMessageIds('<iframe src="https://player.vimeo.com/video/1" />;'), [
        'attributeMissing',
    ]);
});
