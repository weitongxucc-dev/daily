import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function buildPlan({ platform, arch, rootDir }) {
  if (platform !== 'darwin' || !['arm64','x64'].includes(arch)) return { supported: false, commands: [] }
  const target = (arch === 'x64' ? 'x86_64' : arch) + '-apple-macosx15.0'
  const commands = ['Probe','Capture'].map(source => {
    const name = source.toLowerCase()
    const output = join(rootDir, '.build', name)
    const args = ['-parse-as-library', '-target', target, join(rootDir, 'src/audio', source + '.swift'), '-o', output]
    return { name, executable: '/usr/bin/swiftc', args, output }
  })
  return { supported: true, commands }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rootDir = resolve(import.meta.dirname, '..')
  const plan = buildPlan({ platform: process.platform, arch: process.arch, rootDir })
  if (!plan.supported) {
    console.error('请在支持录音的 Mac 上构建。')
    process.exitCode = 1
  } else {
    try {
      mkdirSync(join(rootDir, '.build'), { recursive: true, mode: 0o700 })
      for (const { executable, args } of plan.commands) {
        execFileSync(executable, args, { shell: false, stdio: 'pipe' })
      }
      console.log('录音组件已构建。')
    } catch {
      console.error('录音组件构建失败，请检查本机开发工具。')
      process.exitCode = 1
    }
  }
}
