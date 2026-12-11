/**
 * React Native transport for client.ts: XMLHttpRequest for the upload (upload progress) and
 * fetch for small JSON calls. The file goes as a multipart part { uri, name, type }, the
 * original bytes as stored on the phone (B3: no resizing, no re-encoding).
 */
import { ApiError, type RawResponse, type Transport } from './client'

export const rnTransport: Transport = {
  upload(url, field, file, onProgress, timeoutMs, headers = {}) {
    return new Promise<RawResponse>((resolve, reject) => {
      if (!url.startsWith('http')) {
        reject(new ApiError('offline'))
        return
      }
      const xhr = new XMLHttpRequest()
      xhr.open('POST', url)
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
      xhr.timeout = timeoutMs
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(Math.min(e.loaded / e.total, 0.999))
      }
      // The upload is complete (also when no total was computable): the server is working now.
      xhr.upload.onload = () => onProgress(1)
      xhr.onload = () =>
        resolve({ status: xhr.status, body: xhr.responseText ?? '', retryAfter: xhr.getResponseHeader('retry-after') })
      xhr.onerror = () => reject(new ApiError('offline'))
      xhr.ontimeout = () => reject(new ApiError('timeout'))
      const form = new FormData()
      // React Native's FormData accepts a { uri, name, type } file part.
      form.append(field, { uri: file.uri, name: file.name, type: file.type } as unknown as Blob)
      xhr.send(form)
    })
  },

  async request(url, init, timeoutMs) {
    if (!url.startsWith('http')) throw new ApiError('offline')
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        method: init.method,
        headers: init.json === undefined ? undefined : { 'content-type': 'application/json' },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
        signal: ctrl.signal,
      })
      return { status: res.status, body: await res.text(), retryAfter: res.headers.get('retry-after') }
    } catch {
      throw new ApiError(ctrl.signal.aborted ? 'timeout' : 'offline')
    } finally {
      clearTimeout(timer)
    }
  },
}
