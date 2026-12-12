import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const rootDir = process.cwd()
const androidDir = path.join(rootDir, 'android')
const builtApkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')
const downloadDir = path.join(rootDir, 'public', 'downloads')
const publicApkPath = path.join(downloadDir, 'FrontCrewTrack.apk')

function run(command, args, cwd = rootDir) {
  execFileSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })
}

run('pnpm', ['run', 'android:sync'])

if (process.platform === 'win32') {
  run('cmd.exe', ['/c', 'gradlew.bat', 'assembleDebug'], androidDir)
} else {
  run('./gradlew', ['assembleDebug'], androidDir)
}

if (!existsSync(builtApkPath)) {
  throw new Error(`Expected built APK was not found at ${builtApkPath}`)
}

mkdirSync(downloadDir, { recursive: true })
copyFileSync(builtApkPath, publicApkPath)
console.log(`Updated downloadable APK at ${publicApkPath}`)
