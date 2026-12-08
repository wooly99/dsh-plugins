import { Buffer } from 'node:buffer'
import { stat } from 'node:fs/promises'
import { extname, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

const SHA256_ID_PATTERN = /^sha256:[a-f0-9]{64}$/
const IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export const DEFAULT_MAX_INLINE_FILE_BYTES = 1024 * 1024 // 1 MiB per file
export const DEFAULT_MAX_TOTAL_INLINE_FILE_BYTES = 4 * 1024 * 1024 // 4 MiB per turn

const BINARY_EXTENSIONS = new Set([
  '.pdf', '.zip', '.gz', '.tgz', '.tar', '.7z', '.rar', '.bz2', '.xz',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif', '.tif', '.tiff',
  '.mp3', '.mp4', '.m4a', '.wav', '.ogg', '.flac', '.webm', '.mov', '.avi', '.mkv',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.wasm', '.bin', '.dat', '.class', '.jar',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  '.sqlite', '.sqlite3', '.db',
])

const MIME_BY_EXTENSION = new Map([
  ['.txt', 'text/plain'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.json', 'application/json'],
  ['.jsonl', 'application/x-ndjson'],
  ['.ndjson', 'application/x-ndjson'],
  ['.yaml', 'application/yaml'],
  ['.yml', 'application/yaml'],
  ['.toml', 'application/toml'],
  ['.xml', 'application/xml'],
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
  ['.css', 'text/css'],
  ['.csv', 'text/csv'],
  ['.tsv', 'text/tab-separated-values'],
  ['.svg', 'image/svg+xml'],
  ['.js', 'text/javascript'],
  ['.mjs', 'text/javascript'],
  ['.cjs', 'text/javascript'],
  ['.ts', 'text/typescript'],
  ['.mts', 'text/typescript'],
  ['.cts', 'text/typescript'],
  ['.jsx', 'text/jsx'],
  ['.tsx', 'text/tsx'],
  ['.py', 'text/x-python'],
  ['.sh', 'text/x-shellscript'],
  ['.ps1', 'text/x-powershell'],
  ['.sql', 'application/sql'],
  ['.pdf', 'application/pdf'],
  ['.zip', 'application/zip'],
  ['.gz', 'application/gzip'],
  ['.tar', 'application/x-tar'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.wasm', 'application/wasm'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
])

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })

/**
 * Create an Error whose own data-backed `code` and `failure` match DSH's
 * `dsh-llm/src/adapter-failure.ts` normalization without importing internal packages.
 */
export function directError(message, code = 'INVALID_REQUEST', options) {
  const safeMessage = typeof message === 'string' && message.length > 0 ? message : 'Antigravity direct request failed'
  const safeCode = typeof code === 'string' && code.length > 0 ? code : 'UNKNOWN'
  const error = new Error(safeMessage, options)
  error.name = 'AntigravityDirectError'
  error.code = safeCode
  error.failure = Object.freeze({ message: safeMessage, code: safeCode })
  return error
}

export function isRealUserMessage(message) {
  return message !== null
    && typeof message === 'object'
    && message.role === 'user'
    && typeof message.id === 'string'
    && message.id.length > 0
    && message.source !== null
    && typeof message.source === 'object'
    && message.source.kind === 'user'
    && Array.isArray(message.content)
}

export function hasUsableUserContent(messages) {
  return messages.some(message =>
    Array.isArray(message.content)
    && message.content.some(block => block?.type !== 'text' || (typeof block.text === 'string' && block.text.trim().length > 0)))
}

function guessMimeType(name, isText) {
  const ext = extname(name).toLowerCase()
  const known = MIME_BY_EXTENSION.get(ext)
  if (known !== undefined) return known
  return isText ? 'text/plain' : 'application/octet-stream'
}

function isForcedBinaryName(name) {
  return BINARY_EXTENSIONS.has(extname(name).toLowerCase())
}

function validateImageRef(ref) {
  if (ref === null || typeof ref !== 'object') {
    throw directError('Image attachment block is missing a valid DSH attachment reference.', 'UNSUPPORTED_CONTENT')
  }
  if (typeof ref.attachmentId !== 'string' || !SHA256_ID_PATTERN.test(ref.attachmentId)) {
    throw directError('Image attachment reference has an invalid attachmentId.', 'UNSUPPORTED_CONTENT')
  }
  if (typeof ref.mediaType !== 'string' || !IMAGE_MEDIA_TYPES.has(ref.mediaType)) {
    throw directError(`Unsupported image attachment mediaType "${String(ref.mediaType)}".`, 'UNSUPPORTED_CONTENT')
  }
  if (!Number.isSafeInteger(ref.bytes) || ref.bytes <= 0
    || !Number.isSafeInteger(ref.width) || ref.width <= 0
    || !Number.isSafeInteger(ref.height) || ref.height <= 0) {
    throw directError('Image attachment reference has invalid byte or dimension metadata.', 'UNSUPPORTED_CONTENT')
  }
  return ref
}

function validateFileRef(ref) {
  if (ref === null || typeof ref !== 'object') {
    throw directError('File attachment block is missing a valid DSH attachment reference.', 'UNSUPPORTED_CONTENT')
  }
  if (typeof ref.attachmentId !== 'string' || !SHA256_ID_PATTERN.test(ref.attachmentId)) {
    throw directError('File attachment reference has an invalid attachmentId.', 'UNSUPPORTED_CONTENT')
  }
  if (typeof ref.name !== 'string' || ref.name.length === 0
    || ref.name.includes('/') || ref.name.includes('\\')
    || ref.name === '.' || ref.name === '..') {
    throw directError('File attachment reference has an invalid display name.', 'UNSUPPORTED_CONTENT')
  }
  if (!Number.isSafeInteger(ref.bytes) || ref.bytes < 0) {
    throw directError(`File attachment "${ref.name}" has an invalid byte length.`, 'UNSUPPORTED_CONTENT')
  }
  return ref
}

function attachmentStoreOf(ctx) {
  return typeof ctx?.get === 'function' ? ctx.get('attachments') ?? ctx.attachments : ctx?.attachments
}

function fsServiceOf(ctx) {
  return typeof ctx?.get === 'function' ? ctx.get('fs') ?? ctx.fs : ctx?.fs
}

async function resolveVerifiedFileUri(ctx, ref, signal) {
  const attachments = attachmentStoreOf(ctx)
  if (typeof attachments?.fileHostPath !== 'function') return undefined
  let hostPath
  try {
    hostPath = attachments.fileHostPath(ref)
  } catch {
    return undefined
  }
  if (typeof hostPath !== 'string' || hostPath.length === 0 || !isAbsolute(hostPath)) return undefined
  const fsService = fsServiceOf(ctx)
  if (typeof fsService?.processPathFromHostPath === 'function') {
    const mapped = fsService.processPathFromHostPath(hostPath)
    if (typeof mapped !== 'string' || mapped.length === 0) return undefined
  }
  let info
  try {
    info = await stat(hostPath)
  } catch {
    return undefined
  }
  signal?.throwIfAborted()
  if (!info.isFile() || info.size !== ref.bytes) return undefined
  return pathToFileURL(hostPath).href
}

async function readVerifiedFileBytes(attachments, ref, maxBytes, signal) {
  if (typeof attachments?.readFileStream !== 'function') {
    throw directError(
      `Cannot read uploaded file "${ref.name}": DSH attachment file store is unavailable.`,
      'UNSUPPORTED_CONTENT',
    )
  }
  const chunks = []
  let total = 0
  try {
    for await (const chunk of attachments.readFileStream(ref, signal)) {
      signal?.throwIfAborted()
      if (!(chunk instanceof Uint8Array)) {
        throw directError(`File attachment "${ref.name}" yielded non-binary chunk data.`, 'UNSUPPORTED_CONTENT')
      }
      total += chunk.byteLength
      if (total > maxBytes || total > ref.bytes) {
        throw directError(
          `File attachment "${ref.name}" exceeded its verified byte limit (${Math.min(maxBytes, ref.bytes)} bytes).`,
          'UNSUPPORTED_CONTENT',
        )
      }
      chunks.push(chunk)
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.name === 'AntigravityDirectError') throw error
    throw directError(
      `Failed to read verified file attachment "${ref.name}": ${error instanceof Error ? error.message : String(error)}`,
      'UNSUPPORTED_CONTENT',
      { cause: error },
    )
  }
  signal?.throwIfAborted()
  if (total !== ref.bytes) {
    throw directError(
      `File attachment "${ref.name}" byte length (${total}) did not match verified reference (${ref.bytes}).`,
      'UNSUPPORTED_CONTENT',
    )
  }
  return Buffer.concat(chunks, total)
}

function tryDecodeUtf8Text(bytes, name) {
  if (isForcedBinaryName(name)) return undefined
  if (bytes.includes(0)) return undefined
  try {
    return UTF8_DECODER.decode(bytes)
  } catch {
    return undefined
  }
}

async function convertImageBlock(ctx, block, signal) {
  if (block.offloaded === true) {
    throw directError(
      'Image attachment was offloaded and cannot be forwarded to Antigravity without losing image data.',
      'UNSUPPORTED_CONTENT',
    )
  }
  const ref = validateImageRef(block.attachment)
  const attachments = attachmentStoreOf(ctx)
  if (typeof attachments?.readImage !== 'function') {
    throw directError('Cannot read uploaded image: DSH attachment store is unavailable.', 'UNSUPPORTED_CONTENT')
  }
  let stored
  try {
    stored = await attachments.readImage(ref, signal)
  } catch (error) {
    signal?.throwIfAborted()
    throw directError(
      `Failed to read verified image attachment "${ref.name ?? ref.attachmentId}": ${error instanceof Error ? error.message : String(error)}`,
      'UNSUPPORTED_CONTENT',
      { cause: error },
    )
  }
  signal?.throwIfAborted()
  if (!(stored?.data instanceof Uint8Array) || stored.data.byteLength === 0) {
    throw directError(`Verified image attachment "${ref.name ?? ref.attachmentId}" returned empty bytes.`, 'UNSUPPORTED_CONTENT')
  }
  const mimeType = stored.ref?.mediaType ?? ref.mediaType
  if (!IMAGE_MEDIA_TYPES.has(mimeType) || mimeType !== ref.mediaType || stored.data.byteLength !== ref.bytes) {
    throw directError(`Verified image attachment "${ref.name ?? ref.attachmentId}" metadata did not match its reference.`, 'UNSUPPORTED_CONTENT')
  }
  return {
    type: 'image',
    data: Buffer.from(stored.data).toString('base64'),
    mimeType,
  }
}

async function convertFileBlock(ctx, block, budget, signal) {
  const ref = validateFileRef(block.attachment)
  const attachments = attachmentStoreOf(ctx)
  if (!attachments) {
    throw directError(`Cannot resolve uploaded file "${ref.name}": DSH attachment store is unavailable.`, 'UNSUPPORTED_CONTENT')
  }

  const fitsSingleLimit = ref.bytes <= budget.maxInlineFileBytes
  const fitsTotalLimit = budget.usedInlineBytes + ref.bytes <= budget.maxTotalInlineFileBytes

  if (fitsSingleLimit && fitsTotalLimit) {
    const bytes = await readVerifiedFileBytes(attachments, ref, budget.maxInlineFileBytes, signal)
    budget.usedInlineBytes += bytes.byteLength
    const verifiedUri = await resolveVerifiedFileUri(ctx, ref, signal)
    const uri = verifiedUri ?? `dsh-attachment://${encodeURIComponent(ref.attachmentId)}/${encodeURIComponent(ref.name)}`
    const text = tryDecodeUtf8Text(bytes, ref.name)
    if (text !== undefined) {
      return {
        type: 'resource',
        resource: {
          uri,
          mimeType: guessMimeType(ref.name, true),
          text,
        },
      }
    }
    return {
      type: 'resource',
      resource: {
        uri,
        mimeType: guessMimeType(ref.name, false),
        blob: bytes.toString('base64'),
      },
    }
  }

  // Oversized file: allow only a verified local resource_link; otherwise fail closed with explicit limit.
  const verifiedUri = await resolveVerifiedFileUri(ctx, ref, signal)
  if (verifiedUri !== undefined) {
    return {
      type: 'resource_link',
      uri: verifiedUri,
      name: ref.name,
      mimeType: guessMimeType(ref.name, false),
      size: ref.bytes,
    }
  }

  const limitReason = !fitsSingleLimit
    ? `exceeds the per-file inline limit of ${budget.maxInlineFileBytes} bytes`
    : `exceeds the per-turn inline attachment limit of ${budget.maxTotalInlineFileBytes} bytes`
  throw directError(
    `Uploaded file "${ref.name}" (${ref.bytes} bytes) ${limitReason} and has no verified local file path for resource_link.`,
    'UNSUPPORTED_CONTENT',
  )
}

/**
 * Convert verified DSH `UserMessage[]` from the current turn/step into an
 * ordered ACP `ContentBlock[]` prompt array. Never reads arbitrary paths from
 * text, never drops attachments, and fails closed on any unresolvable block.
 */
export async function buildAcpPrompt(ctx, userMessages, options = {}) {
  const {
    signal,
    maxInlineFileBytes = DEFAULT_MAX_INLINE_FILE_BYTES,
    maxTotalInlineFileBytes = DEFAULT_MAX_TOTAL_INLINE_FILE_BYTES,
  } = options

  if (!Array.isArray(userMessages) || userMessages.length === 0) {
    throw directError('Antigravity direct mode requires a real user message for this turn.', 'INVALID_REQUEST')
  }
  if (!Number.isSafeInteger(maxInlineFileBytes) || maxInlineFileBytes < 0
    || !Number.isSafeInteger(maxTotalInlineFileBytes) || maxTotalInlineFileBytes < 0) {
    throw directError('Invalid inline file byte limit configuration.', 'INVALID_CONFIG')
  }

  const budget = {
    maxInlineFileBytes,
    maxTotalInlineFileBytes,
    usedInlineBytes: 0,
  }
  const prompt = []

  for (const message of userMessages) {
    signal?.throwIfAborted()
    if (!isRealUserMessage(message)) {
      throw directError('Refusing to forward non-user message to Antigravity.', 'INVALID_REQUEST')
    }
    for (const block of message.content) {
      signal?.throwIfAborted()
      if (block === null || typeof block !== 'object' || typeof block.type !== 'string') {
        throw directError('Encountered malformed content block in user submission.', 'UNSUPPORTED_CONTENT')
      }
      switch (block.type) {
        case 'text':
          if (typeof block.text !== 'string') {
            throw directError('Encountered malformed text block in user submission.', 'UNSUPPORTED_CONTENT')
          }
          if (block.text.length > 0) {
            prompt.push({ type: 'text', text: block.text })
          }
          break
        case 'image':
          prompt.push(await convertImageBlock(ctx, block, signal))
          break
        case 'file':
          prompt.push(await convertFileBlock(ctx, block, budget, signal))
          break
        default:
          throw directError(`Unsupported user content block type "${block.type}" for Antigravity direct mode.`, 'UNSUPPORTED_CONTENT')
      }
    }
  }

  const hasContent = prompt.some(block => block.type !== 'text' || block.text.trim().length > 0)
  if (!hasContent) {
    throw directError('User submission has no non-empty text or attachments to send to Antigravity.', 'INVALID_REQUEST')
  }
  return prompt
}
