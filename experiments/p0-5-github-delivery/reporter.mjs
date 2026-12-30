// Structured Node test events keep failure counts independent of terminal formatting.
export default async function* report(events) {
  const passed = []
  const failed = []
  for await (const { type, data } of events) {
    if (type === 'test:pass') passed.push(data.name)
    if (type === 'test:fail') failed.push(data.name)
  }
  yield JSON.stringify({ passed, failed })
}
