import { execFileSync } from 'node:child_process'
import console from 'node:console'
import fs from 'node:fs'
import process from 'node:process'

const VERSION_FILES = [
  'package.json',
  'package-lock.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'src-tauri/tauri.conf.json',
]

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!match) return null
  return match.slice(1).map(Number)
}

function resolveNextVersion(current, target) {
  if (!target) throw new Error('Usage: npm run release -- <patch|minor|major|x.y.z> [--bump-only] [--smoke]')
  if (parseSemver(target)) return target
  const parts = parseSemver(current)
  if (!parts) throw new Error(`Invalid current version in package.json: ${current}`)
  const [major, minor, patch] = parts
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`
  if (target === 'minor') return `${major}.${minor + 1}.0`
  if (target === 'major') return `${major + 1}.0.0`
  throw new Error(`Invalid release target "${target}". Use patch, minor, major, or x.y.z.`)
}

function replaceVersion(filePath, pattern, replacement) {
  const raw = fs.readFileSync(filePath, 'utf8')
  if (!pattern.test(raw)) throw new Error(`Could not locate mojian version entry in ${filePath}`)
  fs.writeFileSync(filePath, raw.replace(pattern, replacement), 'utf8')
}

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' && command.endsWith('.cmd') })
}

const args = process.argv.slice(2)
const bumpOnly = args.includes('--bump-only')
const withSmoke = args.includes('--smoke')
const target = args.find((arg) => !arg.startsWith('--'))

const currentVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const nextVersion = resolveNextVersion(currentVersion, target)

if (nextVersion !== currentVersion) {
  replaceVersion('package.json', /("name":\s*"mojian",\r?\n\s*"version":\s*")[^"]+(")/, `$1${nextVersion}$2`)
  replaceVersion('package-lock.json', /^(\s*"name":\s*"mojian",\r?\n\s*"version":\s*")[^"]+(")/m, `$1${nextVersion}$2`)
  replaceVersion('package-lock.json', /("":\s*\{\r?\n\s*"name":\s*"mojian",\r?\n\s*"version":\s*")[^"]+(")/, `$1${nextVersion}$2`)
  replaceVersion('src-tauri/tauri.conf.json', /("productName":\s*"Mojian",\r?\n\s*"version":\s*")[^"]+(")/, `$1${nextVersion}$2`)
  replaceVersion('src-tauri/Cargo.toml', /^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m, `$1${nextVersion}$2`)
  replaceVersion('src-tauri/Cargo.lock', /(\[\[package\]\]\r?\nname = "mojian"\r?\nversion = ")[^"]+(")/, `$1${nextVersion}$2`)
  console.log(`Updated version: ${currentVersion} -> ${nextVersion}`)
} else {
  console.log(`Version is already ${nextVersion}`)
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
if (withSmoke) run(npmCmd, ['run', 'smoke:tauri'])
run(npmCmd, ['run', 'release:check'])

if (!bumpOnly) {
  run('git', ['add', ...VERSION_FILES])
  run('git', ['commit', '-m', `chore: release v${nextVersion}`])
  run('git', ['tag', `v${nextVersion}`])
  run('git', ['push', 'origin', 'main', `v${nextVersion}`])
  console.log(`Released v${nextVersion}`)
}
