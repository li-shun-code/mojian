import { execFileSync } from 'node:child_process'
import console from 'node:console'
import fs from 'node:fs'
import process from 'node:process'

const pkgVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const tauriVersion = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8')).version
const cargoMatch = fs
  .readFileSync('src-tauri/Cargo.toml', 'utf8')
  .match(/^version\s*=\s*"([^"]+)"/m)
const cargoVersion = cargoMatch?.[1]

if (pkgVersion !== tauriVersion || pkgVersion !== cargoVersion) {
  console.error('Version mismatch:', { pkgVersion, tauriVersion, cargoVersion })
  process.exit(1)
}

for (const iconPath of ['src-tauri/icons/icon.ico', 'src-tauri/icons/icon.icns']) {
  if (!fs.existsSync(iconPath)) {
    console.error('Missing required Tauri icon:', iconPath)
    process.exit(1)
  }
}

const capabilities = JSON.parse(fs.readFileSync('src-tauri/capabilities/default.json', 'utf8'))
for (const perm of ['core:window:allow-close', 'core:window:allow-destroy']) {
  if (!capabilities.permissions?.includes(perm)) {
    console.error(`Missing ${perm} in src-tauri/capabilities/default.json`)
    process.exit(1)
  }
}

execFileSync('cargo', ['test', '--manifest-path', 'src-tauri/Cargo.toml'], { stdio: 'inherit' })

console.log(`release:check ok (${pkgVersion})`)
