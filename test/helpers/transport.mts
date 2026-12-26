/**
 * Raw HTTP and WebSocket-upgrade requests shared by the test scripts. Not
 * `fetch`: it forbids setting `host`, so a forged authority would be dropped
 * before it left this process. The upgrade socket stays open for the echo check.
 *
 * @module @allynv/dsh-sync-remote/test/helpers/transport
 */

import { randomBytes } from 'node:crypto'
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type RequestOptions } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect as connectTcp, type Socket } from 'node:net'
import { connect as connectTls } from 'node:tls'

/** A response this module collected. */
export interface PlainResponse {
  status: number | undefined
  headers: IncomingHttpHeaders
  body: string
}

/** One request this module can send. */
export interface RequestSpec {
  host: string
  port: number
  path: string
  method?: string
  headers?: Record<string, string>
  body?: string
  /** Use TLS (and SNI). */
  secure?: boolean
  /** SNI name; omitted lets Node derive it (it refuses an IP as SNI). */
  servername?: string
  /** Destroy the request when no answer arrives in this many milliseconds. */
  timeoutMs?: number
}

/** @param spec - where and what to send. @returns the response. */
export function requestOnce(spec: RequestSpec): Promise<PlainResponse> {
  return new Promise<PlainResponse>((resolve, reject) => {
    const options: RequestOptions = {
      host: spec.host,
      port: spec.port,
      path: spec.path,
      method: spec.method ?? 'GET',
      headers: spec.headers ?? {},
    }
    const onResponse = (res: IncomingMessage): void => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    }
    const req = spec.secure === true
      ? httpsRequest(spec.servername === undefined ? options : { ...options, servername: spec.servername }, onResponse)
      : httpRequest(options, onResponse)
    if (spec.timeoutMs !== undefined) {
      req.setTimeout(spec.timeoutMs, () => { req.destroy(new Error('timed out')) })
    }
    req.on('error', reject)
    if (spec.body !== undefined) req.write(spec.body)
    req.end()
  })
}

/** One WebSocket upgrade attempt: the socket, the response head, and the key used. */
export interface UpgradeResult {
  socket: Socket
  head: string
  key: string
}

/** One WebSocket upgrade attempt to make. */
export interface UpgradeSpec {
  host: string
  port: number
  path?: string
  /** The `host` header value; may differ from the TCP host, as a real client would. */
  hostHeader: string
  origin?: string
  headers?: Record<string, string>
  secure?: boolean
  timeoutMs?: number
}

/**
 * Send a WebSocket upgrade request; the socket stays open after the head.
 * @param spec - where to connect and which request to send.
 * @returns the socket, the response head, and the key whose accept value may be verified.
 */
export function upgrade(spec: UpgradeSpec): Promise<UpgradeResult> {
  return new Promise<UpgradeResult>((resolve, reject) => {
    const socket = spec.secure === true
      ? connectTls({ host: spec.host, port: spec.port, servername: spec.host })
      : connectTcp({ host: spec.host, port: spec.port })
    const key = randomBytes(16).toString('base64')
    let settled = false
    const fail = (error: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    const timer = setTimeout(() => { fail(new Error('TIMEOUT')) }, spec.timeoutMs ?? 5_000)
    timer.unref?.()
    socket.on('error', fail)
    const send = (): void => {
      socket.write([
        `GET ${spec.path ?? '/api/remote.mux'} HTTP/1.1`,
        `host: ${spec.hostHeader}`,
        ...(spec.origin === undefined ? [] : [`origin: ${spec.origin}`]),
        ...Object.entries(spec.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
        'upgrade: websocket',
        'connection: Upgrade',
        `sec-websocket-key: ${key}`,
        'sec-websocket-version: 13',
        '',
        '',
      ].join('\r\n'))
      let buffer = ''
      socket.on('data', (chunk: Buffer) => {
        if (settled) return
        buffer += chunk.toString('latin1')
        if (!buffer.includes('\r\n\r\n')) return
        settled = true
        clearTimeout(timer)
        resolve({ socket, head: buffer, key })
      })
    }
    if (spec.secure === true) socket.once('secureConnect', send)
    else socket.once('connect', send)
  })
}
