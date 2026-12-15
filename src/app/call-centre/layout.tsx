'use client'

import { usePathname } from 'next/navigation'
import { CallCentreSidebar } from '@/components/call-centre/call-centre-sidebar'

export default function CallCentreLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || ''
  // The case record page brings its own main sidebar. Keeping the module
  // rail here as well reserves a column that the fixed sidebar covers,
  // which leaves an empty gap before the page.
  const isCaseRecord = /^\/call-centre\/cases\/[^/]+$/.test(pathname)

  if (isCaseRecord) {
    return <div lang="en-GB" className="min-h-screen bg-gray-50">{children}</div>
  }

  return (
    <div lang="en-GB" className="min-h-screen bg-gray-50 lg:flex">
      <CallCentreSidebar />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
