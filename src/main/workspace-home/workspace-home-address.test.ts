import { describe, expect, it } from 'vitest'
import { readWorkspaceLink } from './workspace-home-address'

const SESSION = '11111111-2222-4333-8444-555555555555'

describe('readWorkspaceLink', () => {
  it('keeps only the exact Workspace address as a page', () => {
    expect(readWorkspaceLink('http://127.0.0.1:4870/#/inbox')).toEqual({ kind: 'page' })
    for (const other of [
      'http://127.0.0.1:4871/',
      'https://127.0.0.1:4870/',
      'http://localhost:4870/'
    ]) {
      expect(readWorkspaceLink(other).kind).toBe('external')
    }
  })

  it('opens web links outside and refuses everything else', () => {
    expect(readWorkspaceLink('https://example.com/a')).toEqual({
      kind: 'external',
      url: 'https://example.com/a'
    })
    for (const bad of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'orca://pair?code=1',
      'http://127.0.0.1:4870@example.com/',
      'data:text/html,hi',
      'not a link'
    ]) {
      expect(readWorkspaceLink(bad)).toEqual({ kind: 'refused' })
    }
  })

  it('reads an agent only with both its workspace and its pane', () => {
    const link = (query: string) => readWorkspaceLink(`workspace-app://agent?${query}`)
    expect(link(`worktree=repo%3A%3A%2Fcode&pane=tab%3A${SESSION}`)).toEqual({
      kind: 'agent',
      worktreeId: 'repo::/code',
      paneKey: `tab:${SESSION}`,
      isChat: false
    })
    expect(link('worktree=a')).toEqual({ kind: 'refused' })
    expect(link(`worktree=a&pane=${'x'.repeat(5000)}`)).toEqual({ kind: 'refused' })
    expect(readWorkspaceLink('workspace-app://delete?worktree=a&pane=b')).toEqual({
      kind: 'refused'
    })
  })
})
