import test from 'node:test'
import assert from 'node:assert/strict'
import { HostError, publicText } from '../src/errors.ts'

test('publicText still rejects filesystem paths, credentials and diagnostics', () => {
  const roots = ['Users','Volumes','private','tmp','home','var','etc','opt','root','System','Library',
    'Applications','usr','srv','mnt','bin','sbin','dev','proc','run']
  for (const text of [...roots.map(root => '文件在/' + root + '/sample'), '/Users/alice/.ssh/id_rsa',
    '文件在/Volumes/Data/a.db', 'file:///etc/passwd', 'file:///custom/data', 'C:\\Users\\bob\\x',
    'C:/Windows/System32', '\\\\srv\\share\\f', 'sk-1234567890', 'stderr', 'Error\n    at f (module.js:2:3)']) {
    assert.throws(() => publicText(text), HostError)
  }
})
