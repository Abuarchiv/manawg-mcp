import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SERVER_DESCRIPTION, SERVER_ICONS } from '../src/server/build.js';
import { toolEffect } from '../src/tools/define.js';
import { TOOL_DEFS } from '../src/tools/index.js';
import { TOOLSET_NAMES, type ToolsetName } from '../src/tools/toolsets.js';

const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// The MCP Registry entry is published from server.json; a release that bumps only package.json
// would leave the registry on the old version, and the listing must match what `initialize` sends.
it('server.json carries the package version and what the server advertises', () => {
  const entry = JSON.parse(text('server.json'));
  expect(entry.version).toBe(JSON.parse(text('package.json')).version);
  expect(entry.description).toBe(SERVER_DESCRIPTION);
  expect(entry.icons).toEqual(SERVER_ICONS);
});

const GROUP_TITLES: Record<ToolsetName, string> = {
  overview: 'Overview',
  members: 'Members and invites',
  money: 'Money',
  recurring: 'Recurring costs',
  shopping: 'Shopping list',
  supplies: 'Supplies',
  chores: 'Chores',
  posts: 'Noticeboard',
  chat: 'Chat',
  calendar: 'Calendar',
};

function toolTables(): string {
  const asking = TOOL_DEFS.filter((tool) => tool.confirm).length;
  const groups = TOOLSET_NAMES.map((group) => {
    const rows = TOOL_DEFS.filter((tool) => tool.toolset === group).map(
      (tool) =>
        `| \`${tool.name}\` | ${tool.title} | ${toolEffect(tool)}${tool.confirm ? ' †' : ''} |`,
    );
    return [
      `### ${GROUP_TITLES[group]} (\`${group}\`)`,
      '',
      '| Tool | What it does | Effect |',
      '| --- | --- | --- |',
      ...rows,
    ].join('\n');
  });
  return [
    `${TOOL_DEFS.length} tools in ${TOOLSET_NAMES.length} groups. Effect is what a call does to the`,
    `flat's data. † Asks first: the server asks the user to confirm through the client (${asking} tools).`,
    ...groups.map((group) => `\n${group}`),
  ].join('\n');
}

it('docs/tools.md lists every tool as the server defines it', async () => {
  const start =
    '<!-- Generated from src/tools by test/docs-sync.test.ts: run `pnpm test -u` after changing a tool. -->';
  const end = '<!-- End of generated tools. -->';
  const doc = text('docs/tools.md');
  const generated = `${doc.slice(0, doc.indexOf(start) + start.length)}\n\n${toolTables()}\n\n${doc.slice(doc.indexOf(end))}`;

  await expect(generated).toMatchFileSnapshot('../docs/tools.md');
});

it('README quotes the tool counts', () => {
  const readme = text('README.md');
  expect(readme).toContain(`The full list of ${TOOL_DEFS.length} tools`);
  expect(readme).toContain(`(${TOOL_DEFS.filter((tool) => tool.confirm).length} tools)`);
});

it('lists every MANAWG_TOOLSETS group in the self-hosting reference', () => {
  const row =
    text('docs/self-hosting.md')
      .split('\n')
      .find((line) => line.startsWith('| `MANAWG_TOOLSETS` |')) ?? '';
  const groups = row.slice(row.indexOf('Groups:'));

  expect([...groups.matchAll(/`(\w+)`/g)].map((match) => match[1])).toEqual(TOOLSET_NAMES);
});
