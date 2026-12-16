"use client"

import { useState, useEffect } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline"
import { EnhancedLayout } from "@/components/layout/enhanced-layout"
import { AdminDashboard } from "@/components/admin/admin-dashboard"
import LoadingSpinner from "@/components/ui/loading-spinner"

export default function SystemAdminPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [ready, setReady] = useState(false)

  const adminAllowed = Boolean(
    session?.user?.permissions?.includes("admin.access") ||
    session?.user?.permissions?.includes("full_access") ||
    (session?.user?.roles || []).some(role =>
      ["system_administrator", "administrator", "admin", "superuser"].includes(role.toLowerCase())
    )
  )

  useEffect(() => {
    if (status === "loading") return
    if (!session) {
      router.push("/auth/signin")
      return
    }
    setReady(true)
  }, [session, status, router])

  if (!ready) {
    return (
      <EnhancedLayout>
        <div className="flex items-center justify-center h-64">
          <LoadingSpinner />
        </div>
      </EnhancedLayout>
    )
  }

  if (!adminAllowed) {
    return (
      <EnhancedLayout>
        <div className="text-center py-12">
          <ExclamationTriangleIcon className="mx-auto h-12 w-12 text-orange-500" />
          <h3 className="mt-2 text-lg font-medium text-gray-900">Access Denied</h3>
          <p className="mt-1 text-sm text-gray-600">You do not have permission to access the Admin module.</p>
          <div className="mt-6">
            <Link href="/dashboard" className="inline-flex items-center px-4 py-2 rounded-md bg-orange-500 text-white">
              Go to Dashboard
            </Link>
          </div>
        </div>
      </EnhancedLayout>
    )
  }

  return (
    <EnhancedLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">System Administration</h1>
          <p className="text-gray-600">Comprehensive system management and monitoring</p>
        </div>
        <AdminDashboard />
      </div>
    </EnhancedLayout>
  )
}
