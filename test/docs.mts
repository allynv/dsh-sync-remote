import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Config } from '../src/config.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

type DocName = 'README.md' | 'CONTRIBUTING.md' | 'CHANGELOG.md'
const docNames: DocName[] = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md']

const read = (relative: string): Promise<string> => readFile(resolve(root, relative), 'utf8')
const readJson = async (relative: string): Promise<any> => JSON.parse(await read(relative))

const [[readme, contributing, changelog], pkg, client] = await Promise.all([
  Promise.all([read('README.md'), read('CONTRIBUTING.md'), read('CHANGELOG.md')]),
  readJson('package.json'),
  read('src/client.ts'),
])
const text: Record<DocName, string> = {
  'README.md': readme,
  'CONTRIBUTING.md': contributing,
  'CHANGELOG.md': changelog,
}

const scripts: Record<string, string> = pkg.scripts ?? {}
const version = String(pkg.version)

// Walk the same Schema shape the settings form uses. A leaf has no nested dict.
type SchemaLike = { dict?: Record<string, SchemaLike> }
const configKeys: string[] = []
const collectKeys = (schema: SchemaLike, prefix = ''): void => {
  for (const [key, child] of Object.entries(schema.dict ?? {})) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (child.dict !== undefined) collectKeys(child, path)
    else configKeys.push(path)
  }
}
collectKeys(Config as SchemaLike)

const requiredFields = [...client.matchAll(/path: '([^']+)'[^\n]*?required: true/g)].map(match => match[1])

let checks = 0
const failures: string[] = []

const check = async (name: string, body: () => void | Promise<void>): Promise<void> => {
  checks += 1
  try {
    await body()
    console.log(`ok ${checks} - ${name}`)
  } catch (error) {
    failures.push(name)
    const reason = error instanceof Error ? error.message : String(error)
    console.error(`not ok ${checks} - ${name}\n  ${reason}`)
  }
}

const stripFences = (markdown: string): string =>
  markdown.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, '')

await check('every relative Markdown link points at an existing file', () => {
  for (const name of docNames) {
    const markdown = stripFences(text[name])
    for (const match of markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1].replace(/^<|>$/g, '')
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue
      const file = decodeURI(target.split('#')[0] ?? '')
      assert.ok(file !== '' && existsSync(resolve(root, file)), `${name}: missing link target ${target}`)
    }
  }
})

await check('every npm command named in the docs is a real package script', () => {
  for (const name of docNames) {
    for (const match of text[name].matchAll(/npm run ([A-Za-z0-9:_-]+)/g)) {
      assert.ok(Object.hasOwn(scripts, match[1]), `${name}: npm run ${match[1]} is not a package script`)
    }
    for (const match of text[name].matchAll(/npm test\b/g)) {
      assert.ok(match[0] === 'npm test' && Object.hasOwn(scripts, 'test'), `${name}: npm test is not a package script`)
    }
  }
})

await check('README lists every config field and marks required/optional correctly', () => {
  assert.ok(configKeys.length > 0, 'no config fields found in src/config.ts')
  assert.ok(requiredFields.length > 0, 'no required fields found in src/client.ts')
  for (const field of configKeys) {
    const rows = text['README.md'].split('\n').filter(line => line.startsWith('|') && line.includes(`\`${field}\``))
    assert.ok(rows.length > 0, `README config table has no row for ${field}`)
    const row = rows.join('\n')
    if (requiredFields.includes(field)) {
      assert.ok(row.includes('必填'), `README must mark ${field} as 必填`)
      assert.ok(!row.includes('可选'), `README must not mark required ${field} as 可选`)
    } else {
      assert.ok(row.includes('可选'), `README must mark ${field} as 可选`)
      assert.ok(!row.includes('必填'), `README must not mark optional ${field} as 必填`)
    }
  }
})

await check('CONTRIBUTING YAML uses only real config fields and includes every required field', () => {
  const blocks = [...text['CONTRIBUTING.md'].matchAll(/^```yaml\n([\s\S]*?)^```/gm)].map(match => match[1])
  assert.ok(blocks.length > 0, 'CONTRIBUTING has no ```yaml block')
  const documented = new Set<string>()

  for (const block of blocks) {
    const lines = block.split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const header = /^(\s*)config:\s*$/.exec(lines[index])
      if (header === null) continue
      const baseIndent = header[1].length
      let inTunnel = false
      for (let next = index + 1; next < lines.length; next += 1) {
        const line = lines[next]
        if (line.trim() === '' || line.trim().startsWith('#')) continue
        const indent = /^(\s*)/.exec(line)?.[1].length ?? 0
        if (indent <= baseIndent) break
        const key = /^([A-Za-z][A-Za-z0-9_]*):/.exec(line.trim())?.[1]
        if (key === undefined) continue
        if (indent === baseIndent + 2) {
          inTunnel = key === 'tunnel'
          if (inTunnel) continue
          documented.add(key)
        } else if (indent === baseIndent + 4 && inTunnel) {
          documented.add(`tunnel.${key}`)
        }
      }
    }
  }

  assert.ok(documented.size > 0, 'no YAML config keys were parsed')
  for (const field of documented) {
    assert.ok(configKeys.includes(field), `CONTRIBUTING YAML uses unknown config field ${field}`)
  }
  for (const field of requiredFields) {
    assert.ok(documented.has(field), `CONTRIBUTING YAML example omits required field ${field}`)
  }
})

await check('CHANGELOG matches package version and the release workflow parser', () => {
  const headings = [...text['CHANGELOG.md'].matchAll(/^## (.+)$/gm)].map(match => match[1].trim())
  assert.ok(headings.length > 0, 'CHANGELOG has no version sections')
  const wrong = headings.filter(heading => !/^v\d+\.\d+\.\d+\b/.test(heading))
  assert.deepEqual(wrong, [], `non-version H2 headings would truncate release notes: ${wrong.join(', ')}`)

  const tags = headings.map(heading => /^v\d+\.\d+\.\d+/.exec(heading)?.[0] ?? '')
  assert.equal(new Set(tags).size, tags.length, 'CHANGELOG has duplicate version headings')
  assert.equal(tags[0], `v${version}`, `newest CHANGELOG version must be v${version}`)

  // Same extraction as .github/workflows/release.yml.
  const sections: Array<{ tag: string, title: string, body: string[] }> = []
  let current: { tag: string, title: string, body: string[] } | null = null
  for (const line of text['CHANGELOG.md'].split(/\r?\n/)) {
    const match = /^## (v\d+\.\d+\.\d+)\b\s*(.*)$/.exec(line)
    if (match !== null) {
      current = { tag: match[1], title: match[2].trim(), body: [] }
      sections.push(current)
      continue
    }
    if (current === null) continue
    if (line.startsWith('## ')) current = null
    else current.body.push(line)
  }
  assert.equal(sections.length, tags.length, 'release workflow would parse a different number of versions')
  for (const section of sections) {
    assert.ok(section.title.length > 0, `${section.tag}: empty release title`)
    assert.ok(section.body.join('\n').trim().length > 0, `${section.tag}: empty release body`)
  }
})

await check('facts that prevent misdeployment are still stated', () => {
  const mustSay: Record<'README.md' | 'CONTRIBUTING.md', string[]> = {
    'README.md': [
      '--trusted-host',
      '--public-url',
      'proxy_pass',
      'PKCS#8',
      '运行期不做巡检',
      '只能在本机',
      '不支持子路径',
      '最后一个 Passkey 也可以删除',
      '10 分钟',
      '本机必须能访问',
      '默认关闭',
    ],
    'CONTRIBUTING.md': [
      'untested',
      'local-gui',
      'forwardIn',
      'SSH 认证成功后',
      'Host',
      'Origin',
      'statusToken',
      'TOFU',
      'host-key',
      'forward-refused',
      'ClientAliveInterval',
      '测试证明过的值全部在内',
    ],
  }
  for (const [name, phrases] of Object.entries(mustSay) as Array<[keyof typeof mustSay, string[]]>) {
    for (const phrase of phrases) {
      assert.ok(text[name].includes(phrase), `${name} lost the guardrail text: ${phrase}`)
    }
  }
})

const budgets: Record<DocName, number> = {
  'README.md': 5000,
  'CONTRIBUTING.md': 11000,
  'CHANGELOG.md': 4000,
}
const sizes = Object.fromEntries(docNames.map(name => [name, text[name].replace(/\s+/g, '').length])) as Record<DocName, number>

await check('documents stay inside their non-whitespace character budgets', () => {
  for (const name of docNames) {
    assert.ok(sizes[name] <= budgets[name], `${name}: ${sizes[name]} non-whitespace chars, budget ${budgets[name]}`)
  }
})

console.log(`docs size (non-whitespace chars): ${docNames.map(name => `${name}=${sizes[name]}`).join(', ')}`)
console.log(`${checks - failures.length}/${checks} checks passed`)
if (failures.length > 0) process.exitCode = 1
