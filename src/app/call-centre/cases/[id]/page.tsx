'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import DashboardLayout from "@/components/layout/dashboard-layout"
import CaseHistory from "@/components/call-centre/CaseHistory"
import { PencilIcon } from '@heroicons/react/24/outline'
import { HomeBack } from '@/components/layout/home-back'

export default function CaseViewPage() {
  const router = useRouter()
  const params = useParams()
  const recordId = Array.isArray(params.id) ? params.id[0] : params.id
  const [caseData, setCaseData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>('')

  useEffect(() => {
    const fetchCaseData = async () => {
      if (!recordId) return

      let openingCall = false
      try {
        setLoading(true)
        setError('')
        setCaseData(null)

        const response = await fetch(`/api/call-centre/cases/${recordId}`)
        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Failed to fetch case data')
        }

        if (data.success && data.case) {
          if (String(data.case.isCase || '').toUpperCase() !== 'YES') {
            openingCall = true
            router.replace(`/call-centre/all-calls?call=${data.case.id}`)
            return
          }
          setCaseData(data.case)
        } else {
          throw new Error('Case data not found')
        }
      } catch (err) {
        console.error('Error fetching case:', err)
        setError(err instanceof Error ? err.message : 'Failed to load case data')
      } finally {
        if (!openingCall) {
          setLoading(false)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }
      }
    }

    fetchCaseData()
  }, [recordId, router])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading case details...</p>
        </div>
      </div>
    )
  }

  if (error || !caseData) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h3 className="mt-2 text-sm font-medium text-gray-900">
            {error || 'Case Not Found'}
          </h3>
          <p className="mt-1 text-sm text-gray-500">
            {error || 'The case could not be found.'}
          </p>
          <div className="mt-6 flex justify-center">
            <HomeBack backHref="/call-centre/case-management" backLabel="Cases" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <DashboardLayout>
      <div className="w-full px-3 py-3">
        {/* Header */}
        <div className="bg-white shadow rounded-lg mb-3">
          <div className="px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                  <HomeBack backHref="/call-centre/case-management" backLabel="Cases" />
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-gray-900 truncate">Case: {caseData.caseNumber}</h1>
                  <p className="text-xs text-gray-600">View case details and information</p>
                </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0">
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${
                ['RESOLVED', 'Resolved'].includes(caseData.status)
                  ? 'bg-emerald-100 text-emerald-800'
                  : ['CLOSED', 'Closed'].includes(caseData.status)
                  ? 'bg-gray-100 text-gray-800'
                  : ['OPEN', 'Open'].includes(caseData.status)
                  ? 'bg-green-100 text-green-800'
                  : 'bg-yellow-100 text-yellow-800'
              }`}>
                {caseData.status}
              </span>
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${
                ['High', 'HIGH'].includes(caseData.priority)
                  ? 'bg-red-100 text-red-800'
                  : ['Medium', 'MEDIUM'].includes(caseData.priority)
                  ? 'bg-yellow-100 text-yellow-800'
                  : caseData.priority
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-gray-100 text-gray-700'
              }`}>
                {caseData.priority ? `${caseData.priority} Priority` : 'Priority not set'}
              </span>
              <Link
                href={`/call-centre/cases/${recordId}/edit`}
                className="inline-flex items-center px-4 py-2 bg-blue-600 border border-transparent rounded-md shadow-sm text-sm font-medium text-white hover:bg-blue-700"
              >
                <PencilIcon className="h-4 w-4 mr-2" />
                Edit Case
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            {/* Case Information */}
            <div className="bg-white rounded-lg shadow p-3">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Case Information</h2>
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Case Number</label>
                  <p className="text-gray-900">{caseData.caseNumber}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Case Type</label>
                  <p className="text-gray-900">{caseData.caseType || caseData.purpose || 'Not set'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Assigned Officer</label>
                  <p className="text-gray-900">{caseData.assignedOfficer}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Follow-up Date</label>
                  <p className="text-gray-900">
                    {caseData.followUpDate ? new Date(caseData.followUpDate).toLocaleDateString() : 'Not scheduled'}
                  </p>
                </div>
              </div>
            </div>

            {/* Client Information */}
            <div className="bg-white rounded-lg shadow p-3">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Client Information</h2>
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Client Name</label>
                  <p className="text-gray-900">{caseData.clientName}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
                  <p className="text-gray-900">{caseData.clientPhone}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Age</label>
                  <p className="text-gray-900">{caseData.clientAge}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Gender</label>
                  <p className="text-gray-900">{caseData.clientGender}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Province</label>
                  <p className="text-gray-900">{caseData.clientProvince}</p>
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                  <p className="text-gray-900">{caseData.clientAddress}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-lg shadow p-3">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Related calls and cases</h2>
              {Array.isArray(caseData.relatedRecords) && caseData.relatedRecords.length > 0 ? (
                <ul className="space-y-2">
                  {caseData.relatedRecords.map((item: { id: string; caseNumber?: string; callNumber?: string; kind?: string; status?: string; purpose?: string; person?: string; createdAt?: string }) => (
                    <li key={item.id}>
                      <Link
                        href={item.kind === 'Case' ? `/call-centre/cases/${item.id}` : `/call-centre/all-calls?call=${item.id}`}
                        className="group flex cursor-pointer items-center justify-between gap-3 rounded-md border border-orange-200 bg-orange-50/40 px-3 py-2 text-left hover:border-orange-400 hover:bg-orange-50"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-orange-700 underline-offset-2 group-hover:underline">
                            {item.kind === 'Case'
                              ? `Case ${item.caseNumber || 'Open case'}`
                              : `Call ${item.callNumber || 'Open call'}`}
                          </span>
                          <span className="mt-1 block text-xs text-gray-600">
                            {[item.person, item.purpose, item.status, item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-orange-700">Open</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gray-500">No other calls or cases for this caller or victim.</p>
              )}
            </div>

          </div>

          <div className="bg-white rounded-lg shadow p-3 min-w-0">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">Case Details</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-900 bg-gray-50 p-2 rounded-md">{caseData.description}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Actions Taken</label>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-900 bg-gray-50 p-2 rounded-md">{caseData.actionsTaken}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Next Action Required</label>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-900 bg-gray-50 p-2 rounded-md">{caseData.nextAction}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Referrals</label>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-900 bg-gray-50 p-2 rounded-md">{caseData.referrals}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-900 bg-gray-50 p-2 rounded-md">{caseData.notes}</p>
              </div>
            </div>
          </div>

          <div className="space-y-3 min-w-0">
            <div className="bg-white rounded-lg shadow p-3">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Case Summary</h3>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Created:</span>
                  <span className="font-medium">{new Date(caseData.createdDate).toLocaleDateString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Last Updated:</span>
                  <span className="font-medium">{new Date(caseData.lastUpdated).toLocaleDateString()}</span>
                </div>
                {caseData.closedDate && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      {['RESOLVED', 'Resolved'].includes(caseData.status) ? 'Resolved:' : 'Closed:'}
                    </span>
                    <span className="font-medium">{new Date(caseData.closedDate).toLocaleDateString()}</span>
                  </div>
                )}
                <div>
                  <span className="text-gray-600">Call Purpose:</span>
                  <p className="mt-1 whitespace-pre-wrap break-words font-medium">{caseData.callPurpose}</p>
                </div>
              </div>
            </div>

            <CaseHistory caseId={recordId || ''} />
          </div>
      </div>
      </div>
    </DashboardLayout>
  )
}
