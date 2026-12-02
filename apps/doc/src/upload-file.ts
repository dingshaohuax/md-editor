const uploadUrl = 'https://file-hub.dingshaohua.workers.dev/api/r2/files'
const publicBaseUrl = 'https://file-hub.dingshaohua.com'
const uploadFolder = 'md-editor/'
const maxUploadBytes = 50 * 1024 * 1024

type UploadResponse = {
  file?: { id?: string }
  error?: { message?: string }
}

export async function uploadFile(file: File, signal: AbortSignal): Promise<string> {
  if (file.size > maxUploadBytes) {
    throw new Error('文件大小不能超过 50 MiB。')
  }

  const extension = file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0].toLowerCase() ?? ''
  const name = `${crypto.randomUUID()}${extension}`
  const url = new URL(uploadUrl)
  url.searchParams.set('folder', uploadFolder)
  url.searchParams.set('name', name)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Allow-Guest': 'true', 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('无法连接 File Hub。请检查网络，并确认已开启 R2「免登录操作」。')
  }

  const data: UploadResponse | null = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(data?.error?.message || `文件上传失败（HTTP ${response.status}）。`)
  }
  const id = data?.file?.id
  if (id !== `${uploadFolder}${name}`) {
    throw new Error('File Hub 未返回有效的文件地址。')
  }

  return `${publicBaseUrl}/${id.split('/').map(encodeURIComponent).join('/')}`
}
