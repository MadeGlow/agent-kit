// Kit-level checks: manifests against their official schemas, skills against
// the Agent Skills spec and against what madeglow.com publishes, and the
// facts that must agree across files. Run: npm run test:kit (node --test).
//
// Schemas are vendored in test/schemas/ (fetched 2026-12-05) so the suite
// runs offline:
//   server.schema.json  https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json
//   plugin.schema.json  https://agent-plugins.org/schemas/1.0.0/plugin.schema.json
//   mcp.schema.json     https://agent-plugins.org/schemas/1.0.0/mcp.schema.json
//
// Checks that compare against the Made Glow monorepo (website/...) run only
// when that checkout is present and are reported as skipped otherwise, so
// they never pass silently in the standalone public repo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MONOREPO_WEBSITE = join(KIT, '..', 'website');
const IN_MONOREPO = existsSync(join(MONOREPO_WEBSITE, 'well-known', 'agent-skills'));
const NOT_IN_MONOREPO = IN_MONOREPO ? false : 'needs the Made Glow monorepo (website/) next to agent-kit/';

const read = (...p) => readFileSync(join(KIT, ...p), 'utf8');
const json = (...p) => JSON.parse(read(...p));

const plugin = json('plugin.json');
const mcp = json('mcp.json');
const server = json('server.json');
const mcpPkg = json('packages', 'mcp', 'package.json');
const sdkPkg = json('packages', 'sdk', 'package.json');

const MCP_URL = 'https://api.madeglow.com/mcp/consumer';
const REPO_URL = 'https://github.com/MadeGlow/agent-kit';

function validator(Klass, schemaFile) {
  const ajv = new Klass({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv.compile(json('test', 'schemas', schemaFile));
}

function assertValid(validate, data, label) {
  const ok = validate(data);
  assert.ok(ok, `${label} fails its schema:\n${JSON.stringify(validate.errors, null, 2)}`);
}

// ------------------------------------------------------------- manifests

test('plugin.json is a valid Agent Plugins 1.0.0 manifest', () => {
  assertValid(validator(Ajv2020, 'plugin.schema.json'), plugin, 'plugin.json');
  assert.equal(plugin.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(plugin.repository, REPO_URL);
});

test('mcp.json is valid, points at the public server, and carries no credentials', () => {
  assertValid(validator(Ajv2020, 'mcp.schema.json'), mcp, 'mcp.json');
  const servers = Object.values(mcp.mcpServers);
  assert.ok(servers.length > 0);
  assert.equal(mcp.mcpServers['made-glow']?.url, MCP_URL);
  for (const s of servers) {
    assert.equal(s.headers, undefined, 'the public server needs no headers; never put a token here');
    assert.equal(s.env, undefined, 'no env (secrets) in a public manifest');
  }
});

test('server.json is a valid MCP Registry entry for both the hosted server and the npm package', () => {
  assertValid(validator(Ajv, 'server.schema.json'), server, 'server.json');
  assert.equal(server.name, 'com.madeglow/discovery', 'domain namespace com.madeglow/* (verified by madeglow.com)');
  assert.ok(server.description.length <= 100, `description is ${server.description.length} chars; the registry allows 100`);
  assert.equal(server.repository.url, REPO_URL);
  assert.deepEqual(server.remotes, [{ type: 'streamable-http', url: MCP_URL }]);

  const [pkg, ...rest] = server.packages;
  assert.equal(rest.length, 0);
  assert.equal(pkg.registryType, 'npm');
  assert.equal(pkg.identifier, mcpPkg.name);
  assert.equal(pkg.version, mcpPkg.version, 'bump server.json packages[0].version with packages/mcp/package.json');
  assert.deepEqual(pkg.transport, { type: 'stdio' });
});

// ---------------------------------------------------------- npm packages

test('@madeglow/mcp meets the registry and orank rules for an npm MCP server', () => {
  // MCP Registry: package.json mcpName must equal server.json name.
  assert.equal(mcpPkg.mcpName, server.name);
  // orank "Listed in MCP registries": "mcp" in the name, a bin for npx, the site as homepage.
  assert.match(mcpPkg.name, /mcp/);
  const [binName, binPath] = Object.entries(mcpPkg.bin ?? {})[0] ?? [];
  assert.ok(binName, 'needs a bin entry so npx can start it');
  assert.ok(existsSync(join(KIT, 'packages', 'mcp', binPath)), `bin ${binPath} exists`);
  assert.match(read('packages', 'mcp', binPath), /^#!\/usr\/bin\/env node\n/, 'bin starts with a node shebang');
  assert.equal(new URL(mcpPkg.homepage).hostname, 'madeglow.com');
  assert.equal(mcpPkg.repository.url, `git+${REPO_URL}.git`);
  assert.equal(mcpPkg.repository.directory, 'packages/mcp');
  assert.equal(mcpPkg.publishConfig?.access, 'public', 'scoped packages publish as restricted without this');
  assert.ok(mcpPkg.files.includes('README.md') && existsSync(join(KIT, 'packages', 'mcp', 'README.md')));
});

test('@madeglow/sdk names its official repo and site (orank SDK + CLI checks)', () => {
  assert.equal(sdkPkg.name, '@madeglow/sdk');
  assert.equal(sdkPkg.repository.url, `git+${REPO_URL}.git`);
  assert.equal(sdkPkg.repository.directory, 'packages/sdk');
  assert.equal(new URL(sdkPkg.homepage).hostname, 'madeglow.com');
  assert.equal(sdkPkg.bin?.madeglow, './dist/cli.js', 'the CLI command is `madeglow`');
  assert.equal(sdkPkg.publishConfig?.access, 'public');
});

// ---------------------------------------------------------------- skills

const SKILL_DIRS = readdirSync(join(KIT, 'skills')).filter((d) => statSync(join(KIT, 'skills', d)).isDirectory());
const ALLOWED_FRONTMATTER = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, 'SKILL.md starts with YAML frontmatter');
  const fields = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  return fields;
}

test('the kit ships the two published skills', () => {
  assert.deepEqual(SKILL_DIRS.sort(), ['made-glow', 'made-glow-booking-cost']);
});

for (const dir of SKILL_DIRS) {
  test(`skills/${dir}/SKILL.md follows the Agent Skills spec`, () => {
    const fm = frontmatter(read('skills', dir, 'SKILL.md'));
    assert.equal(fm.name, dir, 'name must match the parent directory');
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'lowercase letters, digits and single hyphens');
    assert.ok(fm.name.length <= 64);
    assert.ok(fm.description && fm.description.length <= 1024, 'description is 1-1024 characters');
    for (const key of Object.keys(fm)) assert.ok(ALLOWED_FRONTMATTER.has(key), `unknown frontmatter field ${key}`);
  });

  test(`skills/${dir}/SKILL.md is byte-identical to what madeglow.com publishes`, { skip: NOT_IN_MONOREPO }, () => {
    const published = readFileSync(join(MONOREPO_WEBSITE, 'well-known', 'agent-skills', dir, 'SKILL.md'), 'utf8');
    assert.equal(
      read('skills', dir, 'SKILL.md'),
      published,
      `skills/${dir}/SKILL.md drifted. The website copy is the source: cp website/well-known/agent-skills/${dir}/SKILL.md agent-kit/skills/${dir}/SKILL.md`,
    );
  });
}

// ---------------------------------------------------- docs vs live server

test('README, AGENTS.md and the npm README name exactly the live MCP tools', { skip: NOT_IN_MONOREPO }, () => {
  const card = JSON.parse(readFileSync(join(MONOREPO_WEBSITE, 'well-known', 'mcp', 'server-card.json'), 'utf8'));
  const live = card.tools.map((t) => t.name).sort();
  assert.equal(card.serverUrl, MCP_URL, 'the kit points at the server this card describes');
  for (const file of ['README.md', 'AGENTS.md', join('packages', 'mcp', 'README.md')]) {
    const text = read(file);
    const named = [...new Set([...text.matchAll(/`((?:search|get|start)_[a-z_]+)`/g)].map((m) => m[1]))].sort();
    assert.deepEqual(named, live, `${file} names tools the server does not have, or misses one`);
  }
});

// --------------------------------------------------------- repo hygiene

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'schemas']);
function* textFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* textFiles(full);
    else if (/\.(md|json|mjs|js|ts|ya?ml|txt)$|^\.cursorrules$|^LICENSE$/.test(entry.name) && entry.name !== 'package-lock.json') yield full;
  }
}

test('no file points at the retired repo or package names', () => {
  const retired = [
    [/MadeGlow\/agent-skills/, 'MadeGlow/agent-skills (now MadeGlow/agent-kit)'],
    [/MadeGlow\/madeglow-js/, 'MadeGlow/madeglow-js (now packages/sdk in MadeGlow/agent-kit)'],
    [/npm (?:install|i) madeglow(?![-\w/])/, 'npm install madeglow (now @madeglow/sdk)'],
    [/npmjs\.com\/package\/madeglow(?![-\w/])/, 'npmjs.com/package/madeglow (now @madeglow/sdk)'],
    [/npx (?:-y )?madeglow(?![-\w/])/, 'npx madeglow (now npx -y @madeglow/sdk)'],
  ];
  const hits = [];
  for (const file of textFiles(KIT)) {
    if (file.endsWith('kit.test.mjs')) continue;
    const text = readFileSync(file, 'utf8');
    for (const [re, label] of retired) if (re.test(text)) hits.push(`${relative(KIT, file)}: ${label}`);
  }
  assert.deepEqual(hits, []);
});

test('no private key material anywhere in the kit', () => {
  for (const file of textFiles(KIT)) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /-----BEGIN [A-Z ]*PRIVATE KEY-----/, relative(KIT, file));
  }
});
