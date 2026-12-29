import { requireThat } from './ledger.mjs'

const string = { type: 'string', minLength: 1 }
const strings = { type: 'array', items: string }
const object = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const choice = (...values) => ({ type: 'string', enum: values })
const check = object({
  item: string, status: choice('verified', 'conflict', 'insufficient', 'uncovered'),
  evidenceRefs: strings
})

export const tools = [
  ['ask_peer', 'Ask a peer and suspend this step', object({
    to: string, question: string, kind: choice('Consult', 'Work')
  })],
  ['read_inbox', 'Read the bound session’s questions and replies', object({ sessionId: string }, [])],
  ['reply', 'Respond to a question or submit an independent review', object({
    messageId: string, kind: choice('status', 'answer', 'verdict'), text: string,
    evidenceRefs: strings, checks: { type: 'array', items: check, minItems: 1 }
  }, ['messageId', 'kind', 'text'])],
  ['get_evidence', 'Read one scoped original by versioned reference', object({ ref: string })],
  ['submit_artifact', 'Save a draft or reopen it as a new version', object({
    artifactId: string, body: string, evidenceRefs: strings
  })],
  ['request_review', 'Hand a specific version to an independent reviewer', object({
    to: string, versionId: string
  })]
].map(([name, description, inputSchema]) => ({ name: 'daily.' + name, description, inputSchema }))

// Validate exactly the subset used by the six published schemas.
export function validate(schema, value) {
  const valid = ok => requireThat(ok, 'invalid_arguments')
  if (schema.type === 'object') {
    valid(value && typeof value === 'object' && !Array.isArray(value))
    for (const key of schema.required) valid(Object.hasOwn(value, key))
    for (const [key, item] of Object.entries(value)) {
      valid(Object.hasOwn(schema.properties, key))
      validate(schema.properties[key], item)
    }
  } else if (schema.type === 'array') {
    valid(Array.isArray(value) && value.length >= (schema.minItems ?? 0))
    for (const item of value) validate(schema.items, item)
  } else {
    valid(typeof value === 'string' && value.trim() && (!schema.enum || schema.enum.includes(value)))
  }
}
