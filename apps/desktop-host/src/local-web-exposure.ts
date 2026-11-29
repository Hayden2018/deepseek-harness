/**
 * Local fork hook: unified Desktop + Web launch support for desktop-host.
 * Parses `DSH_DESKTOP_WEB_*` environment variables into webserver CLI flags and
 * atomically publishes/removes a PID-owned JSON state file with Web entry URLs.
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'

/** Parsed Desktop Web exposure configuration and lifecycle hooks. */
export interface DesktopWebExposureController {
  /** Webserver CLI arguments forwarded to `runProfile`. */
  readonly args: string[]
  /** Remove the state file if it is still owned by this process. */
  readonly cleanup: () => Promise<void>
  /**
   * Register disposal cleanup on `ctx` and return the `process.send` callback
   * that writes the JSON state file once Electron acknowledges `ready`.
   * @param ctx - Booted Desktop profile context.
   * @param url - Local loopback base URL of the running Web server.
   * @param canPublish - Predicate reporting whether the Host may still publish.
   * @returns Callback for `process.send({ type: 'ready', ... }, callback)`.
   */
  readonly readyCallback: (ctx: Context, url: string, canPublish: () => boolean) => (error: Error | null) => void
}

interface DesktopWebStateRecord {
  readonly pid: number
  readonly ppid: number
  readonly port: number | undefined
  readonly url: string
  readonly localTokenUrl: string
  readonly tokenUrl: string
}

const WINDOWS_RENAME_TRANSIENT_CODES: ReadonlySet<string> = new Set(['EACCES', 'EBUSY', 'EPERM'])

async function writeWebStateFile(path: string, record: DesktopWebStateRecord): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const staging = `${path}.${String(process.pid)}.${randomUUID()}.tmp`
  try {
    await writeFile(staging, `${JSON.stringify(record, undefined, 2)}\n`, { mode: 0o600, flag: 'wx' })
    for (let attempt = 0; ; attempt++) {
      try { await rename(staging, path); break }
      catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code ?? ''
        if (process.platform !== 'win32' || !WINDOWS_RENAME_TRANSIENT_CODES.has(code) || attempt >= 6) throw error
      }
      await new Promise<void>((resolve) => { setTimeout(resolve, 25 * (attempt + 1)) })
    }
  } catch (error) {
    await rm(staging, { force: true })
    throw error
  }
}

async function removeOwnedWebStateFile(path: string, ownerPid: number): Promise<void> {
  let raw: string
  try { raw = await readFile(path, 'utf8') }
  catch (_readError) { /* Absent or unreadable state file during shutdown requires no removal. */ return }
  let parsed: unknown
  try { parsed = JSON.parse(raw) }
  catch (_parseError) { /* Unparsable state file cannot be verified as owned by this process. */ return }
  if (typeof parsed !== 'object' || parsed === null || !('pid' in parsed) || parsed.pid !== ownerPid) return
  try { await unlink(path) }
  catch (_unlinkError) { /* Concurrent removal during shutdown already achieved the target state. */ }
}

/**
 * Resolve `DSH_DESKTOP_WEB_*` environment overrides into a Web exposure controller.
 * When no overrides are set, `args` matches upstream's default loopback arguments
 * and state-file hooks are no-ops.
 * @param env - Process environment snapshot.
 * @returns Controller with `args`, `cleanup()`, and `readyCallback(...)`.
 */
export function createDesktopWebExposure(env: NodeJS.ProcessEnv): DesktopWebExposureController {
  const rawPort = env.DSH_DESKTOP_WEB_PORT?.trim()
  let port = '0'
  if (rawPort !== undefined && rawPort !== '') {
    const parsed = Number(rawPort)
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 65_535) {
      throw new Error(`desktop-host: DSH_DESKTOP_WEB_PORT must be an integer from 0 through 65535, got ${JSON.stringify(rawPort)}`)
    }
    port = String(parsed)
  }
  const rawPublicUrl = env.DSH_DESKTOP_WEB_PUBLIC_URL?.trim()
  const publicUrl = rawPublicUrl !== undefined && rawPublicUrl !== '' ? rawPublicUrl : undefined
  const trustedHosts = (env.DSH_DESKTOP_WEB_TRUSTED_HOSTS ?? '').split(/[\s,]+/u).filter(Boolean)
  const args = ['--no-open', '--host', '127.0.0.1', '--port', port]
  if (publicUrl !== undefined) args.push('--public-url', publicUrl)
  if (trustedHosts.length > 0) args.push('--trusted-host', ...trustedHosts)
  const rawStateFile = env.DSH_DESKTOP_WEB_STATE_FILE?.trim()
  const stateFile = rawStateFile !== undefined && rawStateFile !== '' ? rawStateFile : undefined

  const cleanup = async (): Promise<void> => {
    if (stateFile !== undefined) await removeOwnedWebStateFile(stateFile, process.pid)
  }

  const readyCallback = (ctx: Context, url: string, canPublish: () => boolean): (error: Error | null) => void => {
    if (stateFile !== undefined) {
      ctx.effect(() => () => removeOwnedWebStateFile(stateFile, process.pid), 'desktop-host: web state file')
    }
    return (error) => {
      if (error !== null) {
        console.error(error)
        return
      }
      if (stateFile === undefined || !canPublish()) return
      // Electron authenticates with its private IPC cookie and rejects query parameters on
      // `ready.url`; only the external Web launcher needs the Token provider's entry URLs.
      const entryUrl = (baseUrl: string): string => {
        const entries: WebEntryUrl[] = []
        ctx.emit(ctx.webServer, 'webserver/entry-url', baseUrl, entries)
        return entries[0]?.url ?? baseUrl
      }
      void writeWebStateFile(stateFile, {
        pid: process.pid,
        ppid: process.ppid,
        port: ctx.webServer.port,
        url,
        localTokenUrl: entryUrl(url),
        tokenUrl: entryUrl(publicUrl ?? url),
      }).catch((writeError: unknown) => { console.error(writeError) })
    }
  }

  return { args, cleanup, readyCallback }
}
