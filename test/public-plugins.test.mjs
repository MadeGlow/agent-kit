import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const roles = {
  consumer: ['https://api.madeglow.com/mcp/consumer', ['search_pros', 'get_pro', 'get_availability', 'start_booking']],
  pro: ['https://mcp.madeglow.com/mcp', ['get_schedule', 'get_bookings', 'get_earnings', 'get_availability', 'get_clients']],
};
const names = Object.keys(roles).map(role => 'made-glow-' + role);
const gemini = json('gemini-extension.json').mcpServers;

test('each marketplace contains exactly the two customer plugins', () => {
  assert.deepEqual(readdirSync('plugins').sort(), names);
  assert.deepEqual(Object.keys(gemini).sort(), names);
  for (const folder of ['.agents/plugins', '.cursor-plugin', '.claude-plugin']) {
    const entries = json(folder + '/marketplace.json').plugins;
    assert.deepEqual(entries.map(p => p.name).sort(), names);
    for (const p of entries) {
      assert.equal(p.source.path ?? p.source, './plugins/' + p.name);
    }
  }
});

for (const [role, [url, tools]] of Object.entries(roles)) {
  const name = 'made-glow-' + role;
  const dir = 'plugins/' + name + '/';
  const registry = json('registry/' + role + '.json');
  test(name + ' uses one live remote, consistent version and valid schemas', () => {
    const plugin = json(dir + 'plugin.json');
    const mcp = json(dir + 'mcp.json');
    for (const [schema, data] of [['plugin', plugin], ['mcp', mcp], ['server', registry]]) {
      const Validator = schema === 'server' ? Ajv : Ajv2020;
      const validate = addFormats(new Validator({ strict: false })).compile(json('test/schemas/' + schema + '.schema.json'));
      assert.ok(validate(data), JSON.stringify(validate.errors));
    }
    assert.equal(plugin.name, name);
    assert.equal(registry.name, 'io.github.MadeGlow/' + name);
    assert.equal(registry.version, plugin.version);
    assert.equal(registry.packages, undefined);
    assert.deepEqual(registry.remotes, [{ type: 'streamable-http', url }]);
    assert.deepEqual(mcp.mcpServers, { [name]: registry.remotes[0] });
    assert.deepEqual(json(dir + '.mcp.json'), { mcpServers: { [name]: { type: 'http', url } } });
    for (const client of ['cursor', 'claude', 'codex']) {
      const manifest = json(dir + '.' + client + '-plugin/plugin.json');
      assert.equal(manifest.name, name);
      assert.equal(manifest.version, plugin.version);
      if (client === 'codex' && role === 'pro') {
        assert.deepEqual(manifest.mcpServers, { [name]: { type: 'http', url, bearer_token_env_var: 'MADEGLOW_PRO_MCP_TOKEN' } });
      } else {
        assert.equal(manifest.mcpServers ?? './.mcp.json', './.mcp.json');
      }
    }
    const expected = { httpUrl: url, includeTools: tools };
    if (role === 'pro') expected.headers = { Authorization: 'Bearer ${MADEGLOW_PRO_MCP_TOKEN}' };
    assert.deepEqual(gemini[name], expected);
  });

  test(name + ' contains only public documents, manifests and its icon', () => {
    const skills = role === 'pro' ? ['made-glow-pro', 'pro-setup', 'pro-business'] : ['made-glow-consumer', 'consumer-setup', 'find-and-book'];
    const expected = ['plugin.json', 'mcp.json', '.mcp.json', 'LICENSE', 'README.md', 'assets/icon.png',
      ...['codex', 'claude', 'cursor'].map(client => '.' + client + '-plugin/plugin.json'),
      ...skills.map(skill => 'skills/' + skill + '/SKILL.md')];
    const files = readdirSync(dir, { recursive: true }).filter(file => !lstatSync(dir + file).isDirectory());
    assert.deepEqual(files.sort(), expected.sort());
    for (const file of files) {
      assert.ok(lstatSync(dir + file).isFile());
      if (file === 'assets/icon.png') continue;
      assert.doesNotMatch(readFileSync(dir + file, 'utf8'), /\/Users\/|admin|reviewer@|mgk_|keychain|\bsecret\b|authorization:\s*bearer/i);
    }
  });
}
