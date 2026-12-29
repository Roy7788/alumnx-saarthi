interface Property {
  type?: string | string[]
  maximum?: number
  items?: unknown
  default?: unknown
  enum?: unknown[]
}

export interface InputSchema {
  properties?: Record<string, Property>
  required?: string[]
}

const RESULT_LIMIT = 20

const isType = (p: Property, type: string) => (Array.isArray(p.type) ? p.type.includes(type) : p.type === type)

/**
 * Fills in a portal tool's inputs from its own description, so a renamed field
 * (query, keyword, resume_text...) keeps working. Returns null if the tool
 * requires something we don't have, such as an uploaded file.
 */
export function buildArguments(
  schema: InputSchema,
  values: { text: string; keywords: string[] }
): Record<string, unknown> | null {
  const properties = Object.entries(schema.properties ?? {})
  const required = new Set(schema.required ?? [])
  const args: Record<string, unknown> = {}
  let hasMain = false

  for (const [name, prop] of properties) {
    const needsFile = /url|base64|file|path/i.test(name)
    if (/^(limit|count|max|top|page_?size|num)/i.test(name) && (isType(prop, 'number') || isType(prop, 'integer'))) {
      args[name] = Math.min(RESULT_LIMIT, prop.maximum ?? RESULT_LIMIT)
    } else if (!needsFile && !prop.enum && /skill|keyword|quer|search|term|resume|cv|text|content|profile|^q$/i.test(name)) {
      if (isType(prop, 'array')) args[name] = values.keywords
      else if (isType(prop, 'string') || !prop.type) args[name] = /skill/i.test(name) ? values.keywords.join(', ') : values.text
      else continue
      hasMain = true
    }
  }

  const missing = [...required].filter((name) => !(name in args) && schema.properties?.[name]?.default === undefined)
  return hasMain && !missing.length ? args : null
}
