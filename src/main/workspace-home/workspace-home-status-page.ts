import { WORKSPACE_ORIGIN } from './workspace-home-address'
import type { WorkspaceServerProblem } from './workspace-home-server'

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

// Colors, font sizes and button size are those of main.css and ui/button.tsx (outline, sm).
const STYLE = `
:root { color-scheme: light dark; --bg: #fff; --ink: #0a0a0a; --soft: #696969; --line: #e5e5e5; --hover: #f5f5f5 }
@media (prefers-color-scheme: dark) { :root { --bg: #0a0a0a; --ink: #f0f0f0; --soft: #acacac; --line: rgb(255 255 255 / 0.15); --hover: #404040 } }
body { margin: 0; height: 100vh; display: grid; place-content: center; justify-items: center; gap: 8px; text-align: center; background: var(--bg); color: var(--ink); font: 14px/1.5 Geist, -apple-system, sans-serif }
h1 { margin: 0; font-size: 15px; font-weight: 600 } p { margin: 0; max-width: 46ch; color: var(--soft); font-size: 13px }
pre { margin: 4px 0 0; max-width: 70vw; max-height: 30vh; overflow: auto; text-align: left; white-space: pre-wrap; color: var(--soft); font: 12px/1.5 'SF Mono', Menlo, monospace }
a { margin-top: 8px; height: 32px; box-sizing: border-box; padding: 0 12px; display: inline-flex; align-items: center; border: 1px solid var(--line); border-radius: 8px; color: inherit; font-size: 13px; font-weight: 500; text-decoration: none }
a:hover { background: var(--hover) } a:focus-visible { outline: 2px solid var(--soft); outline-offset: 2px }`

const PROBLEMS: Record<WorkspaceServerProblem | 'page-failed', readonly [string, string]> = {
  'not-set-up': [
    'Workspace chưa được cài',
    'App chưa biết máy chủ Workspace nằm ở đâu. Vào thư mục Workspace, chạy ./ctl start một lần rồi bấm Thử lại.'
  ],
  'port-taken': [
    'Cổng của Workspace đang bị dùng',
    `Có chương trình khác đang dùng ${WORKSPACE_ORIGIN}. Tắt nó rồi bấm Thử lại.`
  ],
  'did-not-start': [
    'Máy chủ Workspace không chạy được',
    'Phần agent của Orca vẫn dùng bình thường bằng các nút bên trái.'
  ],
  'page-failed': [
    'Không mở được trang Workspace',
    'Máy chủ có trả lời nhưng trang không tải xong. Phần agent của Orca vẫn dùng bình thường.'
  ]
}

const page = (body: string): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><html lang="vi"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Workspace</title><style>${STYLE}</style><body>${body}</body></html>`
  )}`

export const startingPage = (): string => page('<p role="status">Đang bật Workspace…</p>')

export function problemPage(problem: keyof typeof PROBLEMS, detail = ''): string {
  const [title, text] = PROBLEMS[problem]
  const said = detail ? `<pre>${escapeHtml(detail)}</pre>` : ''
  return page(
    `<h1 role="alert">${title}</h1><p>${text}</p>${said}<a href="workspace-app://retry">Thử lại</a>`
  )
}
