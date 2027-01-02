import React from 'react'
import { cn } from '@/lib/class-names'

/** Marks what this build adds to Orca. The Workspace page draws the same star next to its titles. */
export function OursMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      data-ours-mark=""
      className={cn('fill-violet-600 dark:fill-violet-400', className)}
    >
      <path d="M8 0l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
    </svg>
  )
}
