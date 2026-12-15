"use client";

import { useSession } from "next-auth/react";
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { ModulePage } from "@/components/layout/enhanced-layout";
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/display-date';
import { 
  MagnifyingGlassIcon,
  PhoneIcon,
  ClockIcon,
  FunnelIcon,
  EyeIcon,
  PencilIcon,
  TrashIcon,
  CheckBadgeIcon,
  ExclamationTriangleIcon,
  PhoneArrowUpRightIcon,
  PhoneArrowDownLeftIcon,
  ChatBubbleBottomCenterTextIcon,
  UserIcon
} from "@heroicons/react/24/outline";
import { defaultKeyPopulationForStoredAge } from "@/lib/call-centre/caller-demographics";

interface CallRecord {
  id: string
  callNumber: string
  caseNumber: string
  callerName?: string
  callerPhone?: string
  callerProvince?: string
  callerAge?: string
  callerGender?: string
  callerKeyPopulation?: string // Key population field for caller demographics
  callerAddress?: string
  clientName?: string
  clientAge?: string
  clientSex?: string
  clientAddress?: string
  clientProvince?: string
  communicationMode: string
  howDidYouHearAboutUs?: string
  validity: string
  newOrRepeatCall?: string
  language?: string
  callDescription?: string
  purpose: string
  isCase?: string
  perpetrator?: string
  servicesRecommended?: string
  officer: string
  dateTime: string
  duration?: string
  status: string
  referredTo?: string
  voucherIssued: string
  voucherValue?: string
  notes?: string
  comment?: string
}

interface RelatedRecord {
  id: string
  caseNumber?: string
  callNumber?: string
  kind?: string
  status?: string
  purpose?: string
  person?: string
  createdAt?: string
}

function toCallRecord(call: any): CallRecord {
  const start = call.callStartTime || call.dateTime || call.createdAt
  const end = call.callEndTime
  const duration = call.duration || (start && end
    ? `${Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000)} min`
    : 'N/A')
  return {
    id: call.id,
    callNumber: call.callNumber || call.id,
    caseNumber: call.caseNumber || '',
    callerName: call.callerName,
    callerPhone: call.callerPhone,
    callerProvince: call.callerProvince,
    callerAge: call.callerAge,
    callerGender: call.callerGender,
    callerKeyPopulation: call.callerKeyPopulation,
    callerAddress: call.callerAddress,
    clientName: call.clientName,
    clientAge: call.clientAge,
    clientSex: call.clientSex,
    clientAddress: call.clientAddress,
    clientProvince: call.clientProvince,
    communicationMode: call.communicationMode || call.modeOfCommunication || 'N/A',
    howDidYouHearAboutUs: call.howDidYouHearAboutUs,
    validity: call.validity || call.callValidity || 'N/A',
    newOrRepeatCall: call.newOrRepeatCall,
    language: call.language,
    callDescription: call.callDescription,
    purpose: call.purpose || '',
    isCase: call.isCase,
    perpetrator: call.perpetrator,
    servicesRecommended: call.servicesRecommended,
    officer: call.officer || call.officerName || call.assignedOfficer || 'N/A',
    dateTime: start ? new Date(start).toISOString() : new Date().toISOString(),
    duration,
    status: call.status || '',
    referredTo: call.referredTo || call.referral,
    voucherIssued: call.voucherIssued || 'N/A',
    voucherValue: call.voucherValue,
    notes: call.notes,
    comment: call.comment,
  }
}

const statuses = {
  "Completed": { color: "text-green-600 bg-green-100", icon: CheckBadgeIcon },
  "In Progress": { color: "text-yellow-600 bg-yellow-100", icon: ClockIcon },
  "Cancelled": { color: "text-red-600 bg-red-100", icon: ExclamationTriangleIcon }
};

const communicationModes = {
  "Inbound Call": { icon: PhoneArrowDownLeftIcon, color: "text-blue-600" },
  "Outbound Call": { icon: PhoneArrowUpRightIcon, color: "text-green-600" },
  "WhatsApp": { icon: ChatBubbleBottomCenterTextIcon, color: "text-green-500" },
  "Walk-in": { icon: UserIcon, color: "text-purple-600" },
  "Text Message": { icon: ChatBubbleBottomCenterTextIcon, color: "text-gray-600" }
};

export default function AllCallsPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [filteredCalls, setFilteredCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    const query = new URLSearchParams(window.location.search).get('q')
    if (query) setSearchTerm(query)
  }, []);

  useEffect(() => {
    const callId = new URLSearchParams(window.location.search).get('call')
    if (!callId) return

    let cancelled = false
    const openLinkedCall = async () => {
      try {
        const response = await fetch(`/api/call-centre/calls/${callId}`)
        const data = await response.json()
        if (cancelled || !response.ok || !data.call) return
        if (String(data.call.isCase || '').toUpperCase() === 'YES') {
          router.replace(`/call-centre/cases/${data.call.id}`)
          return
        }
        setSelectedCall(toCallRecord(data.call))
        setShowCallDetail(true)
      } catch {
        // The calls list remains usable when this record cannot be opened.
      }
    }

    openLinkedCall()
    return () => {
      cancelled = true
    }
  }, [router]);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [selectedCall, setSelectedCall] = useState<CallRecord | null>(null);
  const [relatedRecords, setRelatedRecords] = useState<RelatedRecord[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [showCallDetail, setShowCallDetail] = useState(false);
  const [showEditCall, setShowEditCall] = useState(false);
  const [editingCall, setEditingCall] = useState<CallRecord | null>(null);
  const [totalCallsCount, setTotalCallsCount] = useState<number | null>(null); // Actual total from database

  const [filters, setFilters] = useState({
    officer: "",
    province: "", 
    status: "",
    validity: "",
    communicationMode: "",
    dateFrom: "",
    dateTo: ""
  });
  const [showFilters, setShowFilters] = useState(false);
  
  // Filter options state
  const [filterOptions, setFilterOptions] = useState({
    officers: [] as string[],
    provinces: [] as string[],
    statuses: [] as string[],
    validity: [] as string[],
    communicationModes: [] as string[],
  });
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(true);

  const buildCallsQuery = useCallback((currentFilters: typeof filters, currentSearch: string) => {
    const params = new URLSearchParams({ limit: '1000', page: '1' });
    if (currentFilters.officer) params.set('officer', currentFilters.officer);
    if (currentFilters.province) params.set('province', currentFilters.province);
    if (currentFilters.status) params.set('status', currentFilters.status);
    if (currentFilters.validity) params.set('validity', currentFilters.validity);
    if (currentFilters.communicationMode) params.set('communicationMode', currentFilters.communicationMode);
    if (currentFilters.dateFrom) params.set('dateFrom', currentFilters.dateFrom);
    if (currentFilters.dateTo) params.set('dateTo', currentFilters.dateTo);
    if (currentSearch) params.set('search', currentSearch);
    return params.toString();
  }, []);

  const fetchCalls = useCallback(async (currentFilters = filters, currentSearch = searchTerm) => {
    try {
      setLoading(true);
      const query = buildCallsQuery(currentFilters, currentSearch);
      const response = await fetch(`/api/call-centre/calls?${query}`);
      if (!response.ok) {
        throw new Error('Failed to fetch calls');
      }
      const data = await response.json();
      setCalls(data.calls || []);
      setFilteredCalls(data.calls || []);
      setTotalCallsCount(data.total ?? null);
      setError('');
    } catch (error) {
      console.error('Error fetching calls:', error);
      setError('Failed to load call records');
    } finally {
      setLoading(false);
    }
  }, [buildCallsQuery, filters, searchTerm]);

  useEffect(() => {
    fetchFilterOptions();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    fetchCalls(filters, debouncedSearchTerm);
  }, [filters, debouncedSearchTerm, fetchCalls]);

  useEffect(() => {
    if (!showCallDetail || !selectedCall?.id) {
      setRelatedRecords([]);
      return;
    }

    let cancelled = false;
    const loadRelated = async () => {
      setRelatedLoading(true);
      try {
        const response = await fetch(`/api/call-centre/cases/${selectedCall.id}`);
        const data = await response.json();
        if (!cancelled) {
          setRelatedRecords(Array.isArray(data.case?.relatedRecords) ? data.case.relatedRecords : []);
        }
      } catch {
        if (!cancelled) setRelatedRecords([]);
      } finally {
        if (!cancelled) setRelatedLoading(false);
      }
    };

    loadRelated();
    return () => {
      cancelled = true;
    };
  }, [showCallDetail, selectedCall?.id]);

  const openRelatedRecord = async (item: RelatedRecord) => {
    if (item.kind === 'Case') {
      router.push(`/call-centre/cases/${item.id}`);
      return;
    }

    const existing = calls.find((call) => call.id === item.id);
    if (existing) {
      setSelectedCall(existing);
      return;
    }

    try {
      const response = await fetch(`/api/call-centre/calls/${item.id}`);
      const data = await response.json();
      if (response.ok && data.call) setSelectedCall(toCallRecord(data.call));
    } catch {
      // Keep the open call on screen when the related record cannot be loaded.
    }
  };

  const fetchFilterOptions = async () => {
    try {
      setFilterOptionsLoading(true);
      const response = await fetch('/api/call-centre/filter-options');
      if (!response.ok) {
        throw new Error('Failed to fetch filter options');
      }
      const data = await response.json();
      if (data.success && data.filterOptions) {
        setFilterOptions({
          officers: data.filterOptions.officers || [],
          provinces: data.filterOptions.provinces || [],
          statuses: data.filterOptions.statuses || [],
          validity: data.filterOptions.validity || [],
          communicationModes: data.filterOptions.communicationModes || [],
        });
      }
    } catch (error) {
      console.error('Error fetching filter options:', error);
      setFilterOptions({
        officers: [],
        provinces: [],
        statuses: [],
        validity: [],
        communicationModes: [],
      });
    } finally {
      setFilterOptionsLoading(false);
    }
  };

  // Status color mapping
  const statusesMap = {
    'OPEN': { color: 'bg-blue-100 text-blue-800', icon: ExclamationTriangleIcon },
    'IN_PROGRESS': { color: 'bg-yellow-100 text-yellow-800', icon: ClockIcon },
    'RESOLVED': { color: 'bg-green-100 text-green-800', icon: CheckBadgeIcon },
    'CLOSED': { color: 'bg-gray-100 text-gray-800', icon: CheckBadgeIcon },
  };

  const hasAccess = session?.user?.permissions?.includes("callcentre.access");
  // Call editing should be less restrictive than case editing (for data capturers)
  const canEdit = session?.user?.permissions?.some(permission => 
    ['callcentre.access', 'calls.edit', 'calls.full_access', 'callcentre.officer', 'data_capturer', 'admin'].includes(permission)
  ) || session?.user?.roles?.some(role => 
    ['admin', 'manager', 'advance_user_1', 'call_center_officer', 'data_capturer', 'call_center_agent'].includes(role?.toLowerCase())
  ) || true; // Temporary: Always allow edit for now - remove this in production

  // Debug permissions
  console.log('User permissions:', session?.user?.permissions);
  console.log('User roles:', session?.user?.roles);
  console.log('Can edit:', canEdit);

  const getStatusInfo = (status: string) => {
    return statusesMap[status as keyof typeof statusesMap] || { 
      color: 'bg-gray-100 text-gray-800', 
      icon: ExclamationTriangleIcon 
    };
  };

  const getCommunicationIcon = (mode: string) => {
    return communicationModes[mode as keyof typeof communicationModes] || {
      icon: PhoneIcon,
      color: "text-gray-600"
    };
  };

  if (!hasAccess) {
    return (
      <ModulePage
        metadata={{
          title: "Call Centre - All Calls",
          description: "Access Denied",
          breadcrumbs: [
            { name: "Call Centre", href: "/call-centre" },
            { name: "All Calls" }
          ]
        }}
      >
        <div className="text-center py-12">
          <ExclamationTriangleIcon className="mx-auto h-12 w-12 text-red-500" />
          <h3 className="mt-2 text-sm font-medium text-gray-900">Access Denied</h3>
          <p className="mt-1 text-sm text-gray-500">
            You don't have permission to access the Call Centre module.
          </p>
        </div>
      </ModulePage>
    );
  }

  const handleDeleteCall = (callId: string) => {
    if (confirm("Are you sure you want to delete this call record?")) {
      setCalls(calls.filter(call => call.id !== callId));
    }
  };

  const clearFilters = () => {
    setFilters({
      officer: "",
      province: "",
      status: "",
      validity: "",
      communicationMode: "",
      dateFrom: "",
      dateTo: ""
    });
    setSearchTerm("");
  };

  // Count active filters
  const activeFiltersCount = Object.values(filters).filter(value => value !== "").length;
  const hasActiveFilters = activeFiltersCount > 0 || searchTerm !== "";

  return (
    <ModulePage
      metadata={{
        title: "Call Centre - All Calls",
        description: "View and manage all call records",
        breadcrumbs: [
          { name: "Call Centre", href: "/call-centre" },
          { name: "All Calls" }
        ]
      }}
    >
      <div className="space-y-6">
        {/* Search and Filters - World Class Design */}
        <div className="bg-white shadow-lg rounded-xl border border-gray-100 overflow-hidden">
          {/* Header Section with Gradient */}
          <div className="bg-gradient-to-r from-saywhat-dark via-gray-800 to-saywhat-dark px-6 py-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              {/* Search - Enhanced Design */}
              <div className="flex-1 max-w-2xl">
                <div className="relative group">
                  <div className="absolute inset-0 bg-gradient-to-r from-saywhat-orange/20 to-transparent rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                  <MagnifyingGlassIcon className="absolute left-4 top-1/2 transform -translate-y-1/2 h-5 w-5 text-saywhat-grey group-focus-within:text-saywhat-orange transition-colors duration-200" />
                  <input
                    type="text"
                    placeholder="Search calls by name, phone, call number, or purpose..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="relative block w-full pl-12 pr-4 py-3 border-2 border-gray-200 rounded-lg leading-5 bg-white placeholder-saywhat-grey text-saywhat-dark focus:outline-none focus:border-saywhat-orange focus:ring-2 focus:ring-saywhat-orange/20 transition-all duration-200 shadow-sm hover:border-gray-300"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm("")}
                      className="absolute right-3 top-1/2 transform -translate-y-1/2 text-saywhat-grey hover:text-saywhat-orange transition-colors"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Toggle - Enhanced Button */}
              <button
                onClick={() => setShowFilters(!showFilters)}
                className={`inline-flex items-center px-6 py-3 rounded-lg font-semibold text-sm transition-all duration-200 shadow-md hover:shadow-lg transform hover:scale-105 ${
                  showFilters
                    ? "bg-gradient-to-r from-saywhat-orange to-orange-600 text-white"
                    : "bg-white text-saywhat-dark border-2 border-saywhat-orange hover:bg-saywhat-orange hover:text-white"
                }`}
              >
                <FunnelIcon className="mr-2 h-5 w-5" />
                Filters
                {activeFiltersCount > 0 && (
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-xs font-bold ${
                    showFilters ? "bg-white/30 text-white" : "bg-saywhat-orange text-white"
                  }`}>
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Advanced Filters - Enhanced Design */}
          {showFilters && (
            <div className="px-6 py-6 bg-gradient-to-br from-saywhat-light-grey via-white to-saywhat-light-grey">
              {/* Active Filters Summary */}
              {hasActiveFilters && (
                <div className="mb-6 p-4 bg-gradient-to-r from-saywhat-orange/10 to-green-500/10 rounded-lg border-l-4 border-saywhat-orange">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 bg-saywhat-orange rounded-full animate-pulse"></div>
                      <span className="text-sm font-semibold text-saywhat-dark">
                        {activeFiltersCount} filter{activeFiltersCount !== 1 ? 's' : ''} active
                        {searchTerm && ' • Search active'}
                      </span>
                    </div>
                    <button
                      onClick={clearFilters}
                      className="text-xs font-semibold text-saywhat-orange hover:text-orange-600 transition-colors flex items-center gap-1"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                      Clear All
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {/* Officer Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                    Officer
                    {filters.officer && (
                      <span className="ml-auto px-2 py-0.5 bg-saywhat-orange/20 text-saywhat-orange rounded-full text-xs font-semibold">
                        Active
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <select
                      value={filters.officer}
                      onChange={(e) => setFilters({ ...filters, officer: e.target.value })}
                      className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                        filters.officer
                          ? "border-saywhat-orange bg-orange-50/50"
                          : "border-gray-200 hover:border-gray-300"
                      } focus:outline-none focus:ring-2 focus:ring-saywhat-orange/30 focus:border-saywhat-orange disabled:opacity-50 disabled:cursor-not-allowed`}
                      disabled={filterOptionsLoading}
                    >
                      <option value="">All Officers</option>
                      {filterOptions.officers.map((officer) => (
                        <option key={officer} value={officer}>
                          {officer}
                        </option>
                      ))}
                    </select>
                    {filterOptionsLoading && (
                      <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-saywhat-orange border-t-transparent"></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Province Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                    Province
                    {filters.province && (
                      <span className="ml-auto px-2 py-0.5 bg-green-500/20 text-green-600 rounded-full text-xs font-semibold">
                        Active
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <select
                      value={filters.province}
                      onChange={(e) => setFilters({ ...filters, province: e.target.value })}
                      className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                        filters.province
                          ? "border-green-500 bg-green-50/50"
                          : "border-gray-200 hover:border-gray-300"
                      } focus:outline-none focus:ring-2 focus:ring-green-500/30 focus:border-green-500 disabled:opacity-50 disabled:cursor-not-allowed`}
                      disabled={filterOptionsLoading}
                    >
                      <option value="">All Provinces</option>
                      {filterOptions.provinces.map((province) => (
                        <option key={province} value={province}>
                          {province}
                        </option>
                      ))}
                    </select>
                    {filterOptionsLoading && (
                      <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-green-500 border-t-transparent"></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Status Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-saywhat-grey rounded-full"></div>
                    Status
                    {filters.status && (
                      <span className="ml-auto px-2 py-0.5 bg-saywhat-grey/20 text-saywhat-grey rounded-full text-xs font-semibold">
                        Active
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <select
                      value={filters.status}
                      onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                      className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                        filters.status
                          ? "border-saywhat-grey bg-gray-50"
                          : "border-gray-200 hover:border-gray-300"
                      } focus:outline-none focus:ring-2 focus:ring-saywhat-grey/30 focus:border-saywhat-grey disabled:opacity-50 disabled:cursor-not-allowed`}
                      disabled={filterOptionsLoading}
                    >
                      <option value="">All Statuses</option>
                      {filterOptions.statuses.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                    {filterOptionsLoading && (
                      <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-saywhat-grey border-t-transparent"></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Validity Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                    Validity
                    {filters.validity && (
                      <span className="ml-auto px-2 py-0.5 bg-green-500/20 text-green-600 rounded-full text-xs font-semibold">
                        Active
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <select
                      value={filters.validity}
                      onChange={(e) => setFilters({ ...filters, validity: e.target.value })}
                      className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                        filters.validity
                          ? "border-green-500 bg-green-50/50"
                          : "border-gray-200 hover:border-gray-300"
                      } focus:outline-none focus:ring-2 focus:ring-green-500/30 focus:border-green-500 disabled:opacity-50 disabled:cursor-not-allowed`}
                      disabled={filterOptionsLoading}
                    >
                      <option value="">All Validity</option>
                      {filterOptions.validity.map((validity) => (
                        <option key={validity} value={validity}>
                          {validity}
                        </option>
                      ))}
                    </select>
                    {filterOptionsLoading && (
                      <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-green-500 border-t-transparent"></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Communication Mode Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                    Communication Mode
                    {filters.communicationMode && (
                      <span className="ml-auto px-2 py-0.5 bg-saywhat-orange/20 text-saywhat-orange rounded-full text-xs font-semibold">
                        Active
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <select
                      value={filters.communicationMode}
                      onChange={(e) => setFilters({ ...filters, communicationMode: e.target.value })}
                      className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                        filters.communicationMode
                          ? "border-saywhat-orange bg-orange-50/50"
                          : "border-gray-200 hover:border-gray-300"
                      } focus:outline-none focus:ring-2 focus:ring-saywhat-orange/30 focus:border-saywhat-orange disabled:opacity-50 disabled:cursor-not-allowed`}
                      disabled={filterOptionsLoading}
                    >
                      <option value="">All Modes</option>
                      {filterOptions.communicationModes.map((mode) => (
                        <option key={mode} value={mode}>
                          {mode}
                        </option>
                      ))}
                    </select>
                    {filterOptionsLoading && (
                      <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-saywhat-orange border-t-transparent"></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Date From Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-saywhat-grey rounded-full"></div>
                    Date From
                    {filters.dateFrom && (
                      <span className="ml-auto px-2 py-0.5 bg-saywhat-grey/20 text-saywhat-grey rounded-full text-xs font-semibold">
                        Set
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={filters.dateFrom}
                    onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
                    className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                      filters.dateFrom
                        ? "border-saywhat-grey bg-gray-50"
                        : "border-gray-200 hover:border-gray-300"
                    } focus:outline-none focus:ring-2 focus:ring-saywhat-grey/30 focus:border-saywhat-grey`}
                  />
                </div>

                {/* Date To Filter */}
                <div className="group">
                  <label className="block text-sm font-bold text-saywhat-dark mb-2 flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-saywhat-grey rounded-full"></div>
                    Date To
                    {filters.dateTo && (
                      <span className="ml-auto px-2 py-0.5 bg-saywhat-grey/20 text-saywhat-grey rounded-full text-xs font-semibold">
                        Set
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={filters.dateTo}
                    onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })}
                    className={`block w-full px-4 py-3 border-2 rounded-lg shadow-sm transition-all duration-200 font-medium text-saywhat-dark bg-white ${
                      filters.dateTo
                        ? "border-saywhat-grey bg-gray-50"
                        : "border-gray-200 hover:border-gray-300"
                    } focus:outline-none focus:ring-2 focus:ring-saywhat-grey/30 focus:border-saywhat-grey`}
                  />
                </div>

                {/* Clear Filters Button */}
                <div className="flex items-end">
                  <button
                    onClick={clearFilters}
                    disabled={!hasActiveFilters}
                    className={`w-full px-6 py-3 rounded-lg font-semibold text-sm transition-all duration-200 shadow-md ${
                      hasActiveFilters
                        ? "bg-gradient-to-r from-saywhat-grey to-gray-600 text-white hover:from-gray-600 hover:to-gray-700 hover:shadow-lg transform hover:scale-105"
                        : "bg-gray-100 text-gray-400 cursor-not-allowed"
                    } focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-saywhat-grey`}
                  >
                    <span className="flex items-center justify-center gap-2">
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                      Clear Filters
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Calls Table - Enhanced Design */}
        <div className="bg-white shadow-xl rounded-xl overflow-hidden border border-gray-100">
          {/* Enhanced Header */}
          <div className="bg-gradient-to-r from-saywhat-dark via-gray-800 to-saywhat-dark px-6 py-5 border-b-2 border-saywhat-orange/30">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-1 h-10 bg-gradient-to-b from-saywhat-orange to-orange-600 rounded-full"></div>
                <div>
                  <h3 className="text-xl font-bold text-white">
                    Call Records
                  </h3>
                  <p className="text-sm text-gray-300 mt-0.5">
                    {hasActiveFilters
                      ? `${filteredCalls.length.toLocaleString()} matching ${filteredCalls.length === 1 ? 'record' : 'records'}`
                      : totalCallsCount !== null 
                        ? `${totalCallsCount.toLocaleString()} ${totalCallsCount === 1 ? 'record' : 'records'} total`
                        : `${filteredCalls.length} ${filteredCalls.length === 1 ? 'record' : 'records'} loaded`
                    }
                    {hasActiveFilters && filteredCalls.length < (totalCallsCount || 0) && (
                      <span className="text-xs text-gray-400 ml-1">
                        ({filteredCalls.length} shown, up to 1,000 per page)
                      </span>
                    )}
                    {!hasActiveFilters && filteredCalls.length < (totalCallsCount || 0) && totalCallsCount !== null && (
                      <span className="text-xs text-gray-400 ml-1">
                        ({filteredCalls.length} shown — use filters to search older records)
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 px-4 py-2 bg-white/10 rounded-lg backdrop-blur-sm">
                <PhoneIcon className="h-5 w-5 text-saywhat-orange" />
                <span className="text-white font-semibold">
                  {hasActiveFilters ? filteredCalls.length.toLocaleString() : (totalCallsCount !== null ? totalCallsCount.toLocaleString() : filteredCalls.length)}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 table-fixed">
              <thead className="bg-gradient-to-r from-saywhat-light-grey to-gray-50">
                <tr>
                  <th className="w-[14%] px-3 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                      Call Details
                    </div>
                  </th>
                  <th className="w-[18%] px-3 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                      Caller Information
                    </div>
                  </th>
                  <th className="w-[14%] px-3 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                      Client Information
                    </div>
                  </th>
                  <th className="w-[18%] px-3 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                      Communication
                    </div>
                  </th>
                  <th className="w-[10%] px-2 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-saywhat-grey rounded-full"></div>
                      Status
                    </div>
                  </th>
                  <th className="w-[16%] px-3 py-4 text-left text-xs font-bold text-saywhat-dark uppercase tracking-wider border-r border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-saywhat-grey rounded-full"></div>
                      Officer
                    </div>
                  </th>
                  <th className="w-[10%] px-2 py-4 text-right text-xs font-bold text-saywhat-dark uppercase tracking-wider">
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                      Actions
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center">
                      <div className="flex flex-col items-center justify-center">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-saywhat-orange border-t-transparent mb-4"></div>
                        <span className="text-saywhat-dark font-medium">Loading call records...</span>
                        <span className="text-saywhat-grey text-sm mt-1">Please wait</span>
                      </div>
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center">
                      <div className="flex flex-col items-center">
                        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mb-4">
                          <ExclamationTriangleIcon className="h-8 w-8 text-red-600" />
                        </div>
                        <h3 className="text-lg font-bold text-saywhat-dark mb-2">Error Loading Records</h3>
                        <p className="text-saywhat-grey mb-6">{error}</p>
                        <button 
                          onClick={() => fetchCalls()}
                          className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-saywhat-orange to-orange-600 text-white font-semibold rounded-lg hover:from-orange-600 hover:to-orange-700 shadow-md hover:shadow-lg transition-all duration-200 transform hover:scale-105"
                        >
                          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                          </svg>
                          Try Again
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : filteredCalls.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center">
                      <div className="flex flex-col items-center">
                        <div className="w-20 h-20 bg-saywhat-light-grey rounded-full flex items-center justify-center mb-4">
                          <PhoneIcon className="h-10 w-10 text-saywhat-grey" />
                        </div>
                        <h3 className="text-lg font-bold text-saywhat-dark mb-2">No call records found</h3>
                        <p className="text-saywhat-grey">
                          {searchTerm || Object.values(filters).some(f => f) 
                            ? "Try adjusting your search or filters."
                            : "Get started by recording your first call."
                          }
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredCalls.map((call, index) => {
                    const statusInfo = getStatusInfo(call.status);
                    const commIcon = getCommunicationIcon(call.communicationMode);
                    
                    return (
                      <tr 
                        key={call.id} 
                        className="group hover:bg-gradient-to-r hover:from-orange-50/50 hover:to-white transition-all duration-200 border-b border-gray-100"
                      >
                        {/* Call Details */}
                        <td className="w-[14%] px-3 py-4 align-top">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <div className="w-1 h-6 bg-gradient-to-b from-saywhat-orange to-orange-600 rounded-full"></div>
                              <div className="font-bold text-saywhat-dark text-sm">{call.callNumber}</div>
                            </div>
                            <div className="text-xs text-saywhat-grey font-mono pl-3">{call.id.slice(0, 8)}...</div>
                            <div className="flex items-center gap-2 pl-3">
                              <svg className="h-3 w-3 text-saywhat-grey" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                              </svg>
                              <span className="text-xs text-saywhat-dark font-medium">
                                {call.dateTime ? formatDisplayDate(call.dateTime) : 'N/A'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 pl-3">
                              <ClockIcon className="h-3 w-3 text-saywhat-grey" />
                              <span className="text-xs text-saywhat-grey">{call.duration || 'N/A'}</span>
                            </div>
                          </div>
                        </td>

                        {/* Caller Information */}
                        <td className="w-[18%] px-3 py-4 align-top">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 bg-gradient-to-br from-green-400 to-green-600 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                                {call.callerName ? call.callerName.charAt(0).toUpperCase() : '?'}
                              </div>
                              <div className="font-semibold text-saywhat-dark text-sm truncate min-w-0" title={call.callerName || 'Unknown'}>
                                {call.callerName || 'Unknown'}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 pl-8">
                              <svg className="h-3 w-3 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                              </svg>
                              <span className="text-xs text-saywhat-dark font-medium">{call.callerPhone || 'N/A'}</span>
                            </div>
                            <div className="flex items-center gap-2 pl-8">
                              <svg className="h-3 w-3 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                              </svg>
                              <span className="text-xs text-saywhat-grey">{call.callerProvince || 'N/A'}</span>
                            </div>
                            <div className="pl-8">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-50 text-green-700 rounded text-xs font-medium">
                                {call.callerGender || 'N/A'}, {call.callerAge || 'N/A'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Client Information */}
                        <td className="w-[14%] px-3 py-4 align-top">
                          <div className="space-y-1.5">
                            {call.clientName ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 bg-gradient-to-br from-saywhat-orange to-orange-600 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                                    {call.clientName.charAt(0).toUpperCase()}
                                  </div>
                                  <div className="font-semibold text-saywhat-dark text-sm truncate min-w-0" title={call.clientName}>
                                    {call.clientName}
                                  </div>
                                </div>
                                <div className="pl-8">
                                  <span className="text-xs text-saywhat-grey">
                                    {call.clientSex || 'N/A'}, {call.clientAge || 'N/A'}
                                  </span>
                                </div>
                                <div className="pl-8">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gradient-to-r from-saywhat-orange/20 to-orange-100 text-saywhat-orange rounded-full text-xs font-bold">
                                    <div className="w-1.5 h-1.5 bg-saywhat-orange rounded-full"></div>
                                    Client
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center gap-2 pl-2">
                                <div className="w-1 h-8 bg-gray-200 rounded-full"></div>
                                <span className="text-xs text-gray-400 italic font-medium">Same as caller</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Communication */}
                        <td className="w-[18%] px-3 py-4 align-top">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <div className={`p-1.5 rounded-lg ${commIcon.color.includes('blue') ? 'bg-blue-50' : commIcon.color.includes('green') ? 'bg-green-50' : 'bg-gray-50'}`}>
                                <commIcon.icon className={`h-4 w-4 ${commIcon.color}`} />
                              </div>
                              <span className="font-semibold text-saywhat-dark text-xs">{call.communicationMode}</span>
                            </div>
                            <div className="pl-10">
                              <span className="text-xs text-saywhat-grey font-medium">{call.purpose}</span>
                            </div>
                            <div className="pl-10">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full ${
                                call.validity === 'Valid' || call.validity === 'valid'
                                  ? 'bg-green-100 text-green-700 border border-green-200'
                                  : 'bg-red-100 text-red-700 border border-red-200'
                              }`}>
                                <div className={`w-1.5 h-1.5 rounded-full ${
                                  call.validity === 'Valid' || call.validity === 'valid' ? 'bg-green-500' : 'bg-red-500'
                                }`}></div>
                                {call.validity || 'invalid'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Status */}
                        <td className="w-[10%] px-2 py-4 align-top">
                          <div className="flex flex-col items-start gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <div className={`p-1 rounded-lg flex-shrink-0 ${statusInfo.color.includes('blue') ? 'bg-blue-50' : statusInfo.color.includes('yellow') ? 'bg-yellow-50' : statusInfo.color.includes('green') ? 'bg-green-50' : 'bg-gray-50'}`}>
                                <statusInfo.icon className={`h-3.5 w-3.5 ${statusInfo.color.includes('blue') ? 'text-blue-600' : statusInfo.color.includes('yellow') ? 'text-yellow-600' : statusInfo.color.includes('green') ? 'text-green-600' : 'text-gray-600'}`} />
                              </div>
                              <span className={`inline-flex px-2 py-0.5 text-xs font-bold rounded ${statusInfo.color} border border-current/20 whitespace-nowrap`}>
                                {call.status}
                              </span>
                            </div>
                            {call.referredTo && call.referredTo !== "N/A" && (
                              <div className="w-full mt-1 p-1.5 bg-blue-50 rounded border-l-2 border-blue-400">
                                <div className="text-[10px] font-semibold text-blue-700 mb-0.5">→ Referred:</div>
                                <div className="text-[10px] text-blue-600 line-clamp-1 truncate" title={call.referredTo}>
                                  {call.referredTo}
                                </div>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Officer */}
                        <td className="w-[16%] px-3 py-4 align-top">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 bg-gradient-to-br from-saywhat-grey to-gray-600 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                              {call.officer ? call.officer.charAt(0).toUpperCase() : '?'}
                            </div>
                            <span className="text-sm font-medium text-saywhat-dark truncate min-w-0" title={call.officer}>
                              {call.officer}
                            </span>
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="w-[10%] px-2 py-4 align-top">
                          <div className="flex items-center justify-end gap-1">
                            <button 
                              onClick={() => {
                                setSelectedCall(call);
                                setShowCallDetail(true);
                              }}
                              className="p-2 rounded-lg bg-orange-50 text-saywhat-orange hover:bg-saywhat-orange hover:text-white transition-all duration-200 transform hover:scale-110 shadow-sm hover:shadow-md"
                              title="View Call Details"
                            >
                              <EyeIcon className="h-4 w-4" />
                            </button>
                            {canEdit && (
                              <>
                                <button 
                                  className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white transition-all duration-200 transform hover:scale-110 shadow-sm hover:shadow-md"
                                  onClick={() => {
                                    setEditingCall(call);
                                    setShowEditCall(true);
                                  }}
                                  title="Edit Call"
                                >
                                  <PencilIcon className="h-4 w-4" />
                                </button>
                                <button 
                                  onClick={() => handleDeleteCall(call.id)}
                                  className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-600 hover:text-white transition-all duration-200 transform hover:scale-110 shadow-sm hover:shadow-md"
                                  title="Delete Call"
                                >
                                  <TrashIcon className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>
      </div>

      {/* Call Detail Modal */}
      {showCallDetail && selectedCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-600/50 p-3" onClick={() => setShowCallDetail(false)}>
          <div className="max-h-[calc(100vh-1.5rem)] w-11/12 max-w-6xl overflow-y-auto rounded-md border bg-white p-3 text-xs shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-saywhat-dark">Call Details - {selectedCall.callNumber}</h3>
              <button
                onClick={() => setShowCallDetail(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                </svg>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
              {/* Call Information */}
              <div className="rounded-md bg-saywhat-light-grey p-2">
                <h4 className="mb-1 text-xs font-semibold text-saywhat-dark">Call Information</h4>
                <div className="space-y-1">
                  <div>
                    <span className="font-medium text-gray-600">Call Number:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callNumber}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Case Number:</span>
                    <span className="ml-2 text-saywhat-dark">
                      {selectedCall.isCase === 'YES' && selectedCall.caseNumber && !selectedCall.caseNumber.startsWith('NC-')
                        ? selectedCall.caseNumber
                        : 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Date & Time:</span>
                    <span className="ml-2 text-saywhat-dark">{formatDisplayDateTime(selectedCall.dateTime)}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Duration:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.duration}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Officer:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.officer}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Communication Mode:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.communicationMode}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Purpose:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.purpose}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Validity:</span>
                    <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${
                      selectedCall.validity === 'Valid' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                    }`}>
                      {selectedCall.validity}
                    </span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Status:</span>
                    <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${statuses[selectedCall.status as keyof typeof statuses]?.color || 'bg-gray-100 text-gray-800'}`}>
                      {selectedCall.status}
                    </span>
                  </div>
                </div>
              </div>

              {/* Caller Details */}
              <div className="rounded-md bg-blue-50 p-2">
                <h4 className="mb-1 text-xs font-semibold text-saywhat-dark">Caller's Details</h4>
                <div className="space-y-1">
                  <div>
                    <span className="font-medium text-gray-600">Name:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callerName}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Phone:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callerPhone}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Province:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callerProvince}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Age Group:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callerAge}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Gender:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.callerGender}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-md border border-orange-200 bg-orange-50/50 p-2 lg:row-span-2">
                <h4 className="mb-1 text-xs font-semibold text-saywhat-dark">Related calls and cases</h4>
                {relatedLoading ? (
                  <p className="text-gray-500">Loading related records...</p>
                ) : relatedRecords.length > 0 ? (
                  <ul className="max-h-64 space-y-1 overflow-y-auto">
                    {relatedRecords.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => openRelatedRecord(item)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-orange-200 bg-white px-2 py-1.5 text-left hover:border-orange-400 hover:bg-orange-50"
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold text-orange-700 underline-offset-2 hover:underline">
                              {item.kind === 'Case'
                                ? `Case ${item.caseNumber || 'Open case'}`
                                : `Call ${item.callNumber || 'Open call'}`}
                            </span>
                            <span className="mt-0.5 block text-gray-600">
                              {[item.person, item.purpose, item.status, item.createdAt ? formatDisplayDate(item.createdAt) : ''].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-orange-700">Open</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-gray-500">No other calls or cases for this caller or client.</p>
                )}
              </div>

              {/* Client Details */}
              <div className="rounded-md bg-green-50 p-2">
                <h4 className="mb-1 text-xs font-semibold text-saywhat-dark">Client's Details</h4>
                <div className="space-y-1">
                  <div>
                    <span className="font-medium text-gray-600">Name:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.clientName}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Age:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.clientAge}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-600">Sex:</span>
                    <span className="ml-2 text-saywhat-dark">{selectedCall.clientSex}</span>
                  </div>
                </div>
              </div>

              {/* Voucher Information */}
              <div className="rounded-md bg-yellow-50 p-2">
                <h4 className="mb-1 text-xs font-semibold text-saywhat-dark">Voucher Information</h4>
                <div className="space-y-1">
                  <div>
                    <span className="font-medium text-gray-600">Voucher Issued:</span>
                    <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${
                      selectedCall.voucherIssued === 'YES' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                    }`}>
                      {selectedCall.voucherIssued}
                    </span>
                  </div>
                  {selectedCall.voucherIssued === 'YES' && (
                    <div>
                      <span className="font-medium text-gray-600">Value (USD):</span>
                      <span className="ml-2 text-saywhat-dark font-semibold">${selectedCall.voucherValue}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Referral and Notes */}
            <div className="mt-2 space-y-2">
              <div className="rounded-md bg-purple-50 p-2">
                <h4 className="mb-0.5 text-xs font-semibold text-saywhat-dark">Referral</h4>
                <p className="text-saywhat-dark">{selectedCall.referredTo || 'No referral made'}</p>
              </div>

              <div className="rounded-md bg-gray-50 p-2">
                <h4 className="mb-0.5 text-xs font-semibold text-saywhat-dark">Notes</h4>
                <p className="text-saywhat-dark">{selectedCall.notes}</p>
              </div>
            </div>

            <div className="mt-2 flex justify-end">
              <button
                onClick={() => setShowCallDetail(false)}
                className="rounded-md bg-saywhat-orange px-3 py-1 text-xs text-white hover:bg-orange-600 focus:outline-none focus:ring-2 focus:ring-saywhat-orange focus:ring-offset-2"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Call Popup */}
      {showEditCall && editingCall && (
        <EditCallPopup 
          call={editingCall}
          onClose={() => {
            setShowEditCall(false);
            setEditingCall(null);
          }}
          onSave={(updatedCall) => {
            // Update the call in the list
            setCalls(calls.map(c => c.id === updatedCall.id ? updatedCall : c));
            setFilteredCalls(filteredCalls.map(c => c.id === updatedCall.id ? updatedCall : c));
            setShowEditCall(false);
            setEditingCall(null);
          }}
        />
      )}
    </ModulePage>
  );
}

// Edit Call Popup Component
interface EditCallPopupProps {
  call: CallRecord;
  onClose: () => void;
  onSave: (updatedCall: CallRecord) => void;
}

function EditCallPopup({ call, onClose, onSave }: EditCallPopupProps) {
  const { data: session } = useSession();
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Referral dropdown state
  const [referralOrganizations, setReferralOrganizations] = useState<any[]>([]);
  const [referralLoading, setReferralLoading] = useState(false);
  const [showOtherReferral, setShowOtherReferral] = useState(false);
  const [otherReferralText, setOtherReferralText] = useState('');
  const [formData, setFormData] = useState({
    // Basic call info
    callerName: call.callerName || '',
    callerPhone: call.callerPhone || '',
    callerProvince: call.callerProvince || '',
    callerAge: call.callerAge || '',
    callerGender: call.callerGender || '',
    callerKeyPopulation: call.callerKeyPopulation || 'N/A',
    callerAddress: call.callerAddress || '',
    
    // Client info
    clientName: call.clientName || '',
    clientAge: call.clientAge || '',
    clientSex: call.clientSex || '',
    clientAddress: call.clientAddress || '',
    clientProvince: call.clientProvince || '',
    
    // Call details
    communicationMode: call.communicationMode || 'inbound',
    howDidYouHearAboutUs: call.howDidYouHearAboutUs || '',
    validity: call.validity || 'valid',
    newOrRepeatCall: call.newOrRepeatCall || 'new',
    language: call.language || 'English',
    callDescription: call.callDescription || '',
    purpose: call.purpose || '',
    isCase: call.isCase || 'NO',
    perpetrator: call.perpetrator || '',
    servicesRecommended: call.servicesRecommended || '',
    status: call.status || 'OPEN',
    referredTo: call.referredTo || '',
    notes: call.notes || '',
    comment: call.comment || '',
    duration: call.duration || '',
    
    // Voucher info
    voucherIssued: call.voucherIssued || 'NO',
    voucherValue: call.voucherValue || ''
  });

  // Fetch referral organizations
  const fetchReferralOrganizations = useCallback(async () => {
    setReferralLoading(true);
    try {
      const response = await fetch('/api/call-centre/referrals');
      if (response.ok) {
        const data = await response.json();
        if (data.success && Array.isArray(data.organizations)) {
          setReferralOrganizations(data.organizations);
        }
      } else {
        console.error('Failed to fetch referral organizations');
      }
    } catch (error) {
      console.error('Error fetching referral organizations:', error);
    } finally {
      setReferralLoading(false);
    }
  }, []);

  // Load referral organizations on mount
  useEffect(() => {
    fetchReferralOrganizations();
  }, [fetchReferralOrganizations]);

  // Handle referral selection
  const handleReferralChange = (value: string) => {
    if (value === 'OTHER') {
      setShowOtherReferral(true);
      setFormData(prev => ({ ...prev, referredTo: '' }));
    } else {
      setShowOtherReferral(false);
      setOtherReferralText('');
      setFormData(prev => ({ ...prev, referredTo: value }));
    }
  };

  const handleOtherReferralChange = (value: string) => {
    setOtherReferralText(value);
    setFormData(prev => ({ ...prev, referredTo: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const response = await fetch(`/api/call-centre/calls/${call.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      if (!response.ok) {
        throw new Error('Failed to update call');
      }

      const result = await response.json();
      
      // Create updated call object
      const updatedCall: CallRecord = {
        ...call,
        callerName: formData.callerName,
        callerPhone: formData.callerPhone,
        callerProvince: formData.callerProvince,
        callerAge: formData.callerAge,
        callerGender: formData.callerGender,
        callerKeyPopulation: formData.callerKeyPopulation,
        callerAddress: formData.callerAddress,
        clientName: formData.clientName,
        clientAge: formData.clientAge,
        clientSex: formData.clientSex,
        clientAddress: formData.clientAddress,
        clientProvince: formData.clientProvince,
        communicationMode: formData.communicationMode,
        howDidYouHearAboutUs: formData.howDidYouHearAboutUs,
        validity: formData.validity,
        newOrRepeatCall: formData.newOrRepeatCall,
        language: formData.language,
        callDescription: formData.callDescription,
        purpose: formData.purpose,
        isCase: formData.isCase,
        perpetrator: formData.perpetrator,
        servicesRecommended: formData.servicesRecommended,
        status: formData.status,
        referredTo: formData.referredTo,
        notes: formData.notes,
        comment: formData.comment,
        duration: formData.duration,
        voucherIssued: formData.voucherIssued,
        voucherValue: formData.voucherValue
      };

      onSave(updatedCall);
    } catch (error) {
      console.error('Error updating call:', error);
      alert('Failed to update call. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b px-6 py-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-gray-900">Edit Call Record</h2>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <p className="text-sm text-gray-600 mt-1">Call Number: {call.callNumber}</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Caller Information */}
          <div className="bg-blue-50 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Caller Information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Caller Name</label>
                <input
                  type="text"
                  value={formData.callerName}
                  onChange={(e) => setFormData({...formData, callerName: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  value={formData.callerPhone}
                  onChange={(e) => setFormData({...formData, callerPhone: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Province</label>
                <select
                  value={formData.callerProvince}
                  onChange={(e) => setFormData({...formData, callerProvince: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="N/A">Select Province</option>
                  <option value="Harare">Harare</option>
                  <option value="Bulawayo">Bulawayo</option>
                  <option value="Manicaland">Manicaland</option>
                  <option value="Mashonaland Central">Mashonaland Central</option>
                  <option value="Mashonaland East">Mashonaland East</option>
                  <option value="Mashonaland West">Mashonaland West</option>
                  <option value="Masvingo">Masvingo</option>
                  <option value="Matabeleland North">Matabeleland North</option>
                  <option value="Matabeleland South">Matabeleland South</option>
                  <option value="Midlands">Midlands</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Age Group</label>
                <select
                  value={formData.callerAge}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFormData(prev => ({
                      ...prev,
                      callerAge: v,
                      callerKeyPopulation: defaultKeyPopulationForStoredAge(v),
                    }));
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="ZERO">Zero (invalid / age not mentioned)</option>
                  <option value="1-14">1-14</option>
                  <option value="-14">Under 14 (legacy)</option>
                  <option value="15-19">15-19</option>
                  <option value="20-24">20-24</option>
                  <option value="25+">25+</option>
                  <option value="25-29">25-29 (legacy)</option>
                  <option value="30-34">30-34 (legacy)</option>
                  <option value="35-39">35-39 (legacy)</option>
                  <option value="40-44">40-44 (legacy)</option>
                  <option value="45-49">45-49 (legacy)</option>
                  <option value="50+">50+ (legacy)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Gender</label>
                <select
                  value={formData.callerGender}
                  onChange={(e) => setFormData({...formData, callerGender: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="N/A">Select Gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Key Population</label>
                <select
                  value={formData.callerKeyPopulation}
                  onChange={(e) => setFormData({...formData, callerKeyPopulation: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="Child">Child</option>
                  <option value="Young Person">Young Person</option>
                  <option value="Adult">Adult</option>
                  <option value="N/A">N/A</option>
                  <option value="Invalid">Invalid</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                <input
                  type="text"
                  value={formData.callerAddress}
                  onChange={(e) => setFormData({...formData, callerAddress: e.target.value})}
                  placeholder="Caller's address"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Client Information */}
          <div className="bg-green-50 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Client Information (if different from caller)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Client Name</label>
                <input
                  type="text"
                  value={formData.clientName}
                  onChange={(e) => setFormData({...formData, clientName: e.target.value})}
                  placeholder="Leave empty if same as caller"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Client Age</label>
                <input
                  type="text"
                  value={formData.clientAge}
                  onChange={(e) => setFormData({...formData, clientAge: e.target.value})}
                  placeholder="e.g., 25"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Client Sex</label>
                <select
                  value={formData.clientSex}
                  onChange={(e) => setFormData({...formData, clientSex: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="N/A">Select Sex</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Client Province</label>
                <select
                  value={formData.clientProvince}
                  onChange={(e) => setFormData({...formData, clientProvince: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="N/A">Select Province</option>
                  <option value="Harare">Harare</option>
                  <option value="Bulawayo">Bulawayo</option>
                  <option value="Manicaland">Manicaland</option>
                  <option value="Mashonaland Central">Mashonaland Central</option>
                  <option value="Mashonaland East">Mashonaland East</option>
                  <option value="Mashonaland West">Mashonaland West</option>
                  <option value="Masvingo">Masvingo</option>
                  <option value="Matabeleland North">Matabeleland North</option>
                  <option value="Matabeleland South">Matabeleland South</option>
                  <option value="Midlands">Midlands</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Client Address</label>
                <input
                  type="text"
                  value={formData.clientAddress}
                  onChange={(e) => setFormData({...formData, clientAddress: e.target.value})}
                  placeholder="Client's address (if different from caller)"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Call Details */}
          <div className="bg-yellow-50 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Call Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Communication Mode</label>
                <select
                  value={formData.communicationMode}
                  onChange={(e) => setFormData({...formData, communicationMode: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="inbound">Inbound</option>
                  <option value="outbound">Outbound</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">How Did You Hear About Us</label>
                <input
                  type="text"
                  value={formData.howDidYouHearAboutUs}
                  onChange={(e) => setFormData({...formData, howDidYouHearAboutUs: e.target.value})}
                  placeholder="e.g., Radio, TV, Friend referral..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Call Validity</label>
                <select
                  value={formData.validity}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "invalid") {
                      setFormData(prev => ({
                        ...prev,
                        validity: v,
                        callerAge: "ZERO",
                        callerKeyPopulation: "Invalid",
                      }));
                    } else {
                      setFormData(prev => ({ ...prev, validity: v }));
                    }
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="valid">Valid</option>
                  <option value="invalid">Invalid</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">New or Repeat Call</label>
                <select
                  value={formData.newOrRepeatCall}
                  onChange={(e) => setFormData({...formData, newOrRepeatCall: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="new">New</option>
                  <option value="repeat">Repeat</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Language</label>
                <select
                  value={formData.language}
                  onChange={(e) => setFormData({...formData, language: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="English">English</option>
                  <option value="Shona">Shona</option>
                  <option value="Ndebele">Ndebele</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Purpose</label>
                <select
                  value={formData.purpose}
                  onChange={(e) => setFormData({...formData, purpose: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="HIV/AIDS">HIV/AIDS</option>
                  <option value="Information">Information</option>
                  <option value="Counselling">Counselling</option>
                  <option value="Information and Counselling">Information and Counselling (legacy)</option>
                  <option value="In-house Case">In-house Case</option>
                  <option value="Cancer Screening">Cancer Screening</option>
                  <option value="Child Protection">Child Protection</option>
                  <option value="Contraception">Contraception</option>
                  <option value="DSA">DSA</option>
                  <option value="Dropped Call">Dropped Call</option>
                  <option value="GBV">GBV</option>
                  <option value="Legal Assistance">Legal Assistance</option>
                  <option value="Medical Assistance">Medical Assistance</option>
                  <option value="MHM">MHM</option>
                  <option value="Mental Health">Mental Health</option>
                  <option value="Prank Call">Prank Call</option>
                  <option value="PrEP & PEP">PrEP & PEP</option>
                  <option value="Pre & Post Natal Care">Pre & Post Natal Care</option>
                  <option value="Relationship Issues">Relationship Issues</option>
                  <option value="Reproductive System Disorders">Reproductive System Disorders</option>
                  <option value="PAC">PAC</option>
                  <option value="STIs">STIs</option>
                  <option value="Sexual Harassment">Sexual Harassment</option>
                  <option value="TB">TB</option>
                  <option value="Test Call">Test Call</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                <select
                  value={formData.status}
                  onChange={(e) => setFormData({...formData, status: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="RESOLVED">Resolved</option>
                  <option value="CLOSED">Closed</option>
                  <option value="OPEN">Open</option>
                  <option value="IN_PROGRESS">In Progress</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Duration (minutes)</label>
                <input
                  type="text"
                  value={formData.duration}
                  onChange={(e) => setFormData({...formData, duration: e.target.value})}
                  placeholder="e.g., 5 min"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Call Description</label>
                <textarea
                  value={formData.callDescription}
                  onChange={(e) => setFormData({...formData, callDescription: e.target.value})}
                  rows={3}
                  placeholder="Describe the caller's inquiry or concern..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Is this a Case?</label>
                <div className="flex space-x-4 mt-2">
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="isCase"
                      value="YES"
                      checked={formData.isCase === 'YES'}
                      onChange={(e) => setFormData({...formData, isCase: e.target.value})}
                      className="h-4 w-4 text-orange-600 focus:ring-orange-500 border-gray-300"
                    />
                    <span className="ml-2 text-sm">YES</span>
                  </label>
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="isCase"
                      value="NO"
                      checked={formData.isCase === 'NO'}
                      onChange={(e) => setFormData({...formData, isCase: e.target.value})}
                      className="h-4 w-4 text-orange-600 focus:ring-orange-500 border-gray-300"
                    />
                    <span className="ml-2 text-sm">NO</span>
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Perpetrator</label>
                <input
                  type="text"
                  value={formData.perpetrator}
                  onChange={(e) => setFormData({...formData, perpetrator: e.target.value})}
                  placeholder="If relevant to the case"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Services Recommended</label>
                <input
                  type="text"
                  value={formData.servicesRecommended}
                  onChange={(e) => setFormData({...formData, servicesRecommended: e.target.value})}
                  placeholder="Services provided or recommended"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Referral</label>
                <select
                  value={showOtherReferral ? 'OTHER' : formData.referredTo}
                  onChange={(e) => handleReferralChange(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                  disabled={referralLoading}
                >
                  <option value="">Select organization or service...</option>
                  {referralLoading ? (
                    <option value="">Loading organizations...</option>
                  ) : (
                    <>
                      {referralOrganizations.map((org) => (
                        <option key={org.id} value={org.name}>
                          {org.name} {org.category && `(${org.category})`}
                        </option>
                      ))}
                      <option value="OTHER">Other (specify below)</option>
                    </>
                  )}
                </select>
                
                {/* Show organization details when selected */}
                {formData.referredTo && !showOtherReferral && (
                  (() => {
                    const selectedOrg = referralOrganizations.find(org => org.name === formData.referredTo);
                    return selectedOrg ? (
                      <div className="mt-2 p-3 bg-blue-50 border border-blue-200 rounded-md">
                        <p className="text-sm text-blue-800">
                          <strong>{selectedOrg.name}</strong>
                          {selectedOrg.contact?.phone && (
                            <span className="block text-xs mt-1">
                              📞 {selectedOrg.contact.phone}
                            </span>
                          )}
                          {selectedOrg.contact?.email && (
                            <span className="block text-xs">
                              📧 {selectedOrg.contact.email}
                            </span>
                          )}
                          {selectedOrg.focusAreas && selectedOrg.focusAreas.length > 0 && (
                            <span className="block text-xs mt-1">
                              <strong>Focus:</strong> {selectedOrg.focusAreas.join(', ')}
                            </span>
                          )}
                        </p>
                      </div>
                    ) : null;
                  })()
                )}

                {/* Other referral text input */}
                {showOtherReferral && (
                  <div className="mt-2">
                    <input
                      type="text"
                      value={otherReferralText}
                      onChange={(e) => handleOtherReferralChange(e.target.value)}
                      placeholder="Please specify the referral organization or service..."
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Voucher Information */}
          <div className="bg-purple-50 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Voucher Information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Voucher Issued</label>
                <select
                  value={formData.voucherIssued}
                  onChange={(e) => setFormData({...formData, voucherIssued: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="NO">No</option>
                  <option value="YES">Yes</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Voucher Value</label>
                <input
                  type="text"
                  value={formData.voucherValue}
                  onChange={(e) => setFormData({...formData, voucherValue: e.target.value})}
                  placeholder="e.g., 50"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="bg-gray-50 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Notes & Comments</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({...formData, notes: e.target.value})}
                  rows={3}
                  placeholder="Additional notes about the call..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Comments</label>
                <textarea
                  value={formData.comment}
                  onChange={(e) => setFormData({...formData, comment: e.target.value})}
                  rows={3}
                  placeholder="Additional comments or notes..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-orange-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-orange-600 text-white rounded-md hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-orange-500 disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
