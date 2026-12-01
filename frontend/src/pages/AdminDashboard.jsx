import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  ShieldAlert,
  Users,
  Activity,
  RefreshCw,
  CheckCircle2,
  Search,
  Lock,
  FileText,
  UserCheck,
  UserX,
  AlertTriangle,
} from 'lucide-react';

function formatDateTime(value) {
  if (!value) return 'Never';
  try {
    return new Date(value).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch (_) {
    return String(value);
  }
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const [activeSection, setActiveSection] = useState('farmers'); // 'farmers' | 'activity' | 'audit'
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [activities, setActivities] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [privacyNotice, setPrivacyNotice] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [activityFilter, setActivityFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [updatingUserId, setUpdatingUserId] = useState(null);

  const isAuthorizedAdmin = user && user.role === 'admin';

  const fetchAdminData = async () => {
    if (!isAuthorizedAdmin) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError('');
      const [statsRes, usersRes, activityRes, auditRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get(`/admin/users?role=${encodeURIComponent(roleFilter)}&search=${encodeURIComponent(searchTerm)}`),
        api.get(`/admin/login-activity?eventType=${encodeURIComponent(activityFilter)}&limit=100`),
        api.get('/admin/audit-logs?limit=100'),
      ]);

      if (statsRes.data?.success) setStats(statsRes.data.data);
      if (usersRes.data?.success) setUsers(usersRes.data.data || []);
      if (activityRes.data?.success) {
        setActivities(activityRes.data.data || []);
        setPrivacyNotice(activityRes.data.privacyNotice || '');
      }
      if (auditRes.data?.success) setAuditLogs(auditRes.data.data || []);
    } catch (e) {
      console.error('Failed to load admin dashboard:', e);
      setError(e.response?.data?.message || e.message || 'Unable to load authorized admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, [roleFilter, activityFilter, isAuthorizedAdmin]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-xl mx-auto p-6 mt-10 bg-white border border-red-200 rounded-3xl shadow-sm text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 mx-auto flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-slate-900">403 — Administrator Access Required</h2>
        <p className="text-xs text-slate-600">
          This portal is restricted to verified Fasal Drishti administrators. Farmer and guest accounts cannot access system records.
        </p>
      </div>
    );
  }

  const handleToggleUserStatus = async (targetUser) => {
    const uid = targetUser.id || targetUser._id;
    const nextStatus = targetUser.accountStatus === 'active' ? 'suspended' : 'active';
    setUpdatingUserId(uid);
    setStatusNotice('');
    setError('');

    try {
      const res = await api.patch(`/admin/users/${uid}/status`, { accountStatus: nextStatus });
      if (res.data?.success) {
        setUsers((prev) =>
          prev.map((u) => ((u.id || u._id) === uid ? { ...u, accountStatus: nextStatus } : u))
        );
        setStatusNotice(`Updated ${targetUser.name} status to '${nextStatus}'.`);
        const auditRes = await api.get('/admin/audit-logs?limit=100');
        if (auditRes.data?.success) setAuditLogs(auditRes.data.data || []);
      }
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to update account status.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  if (loading && !stats) {
    return (
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="h-32 bg-slate-200 animate-pulse rounded-2xl"></div>
        <div className="h-64 bg-slate-200 animate-pulse rounded-2xl"></div>
      </div>
    );
  }

  const counts = stats?.counts || {};
  const failedAttemptsCount = activities.filter(
    (a) => a.eventType === 'login_failed' || a.eventType === 'admin_login_failed' || a.eventType === 'rate_limited'
  ).length;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6 pb-24 md:pb-10">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-indigo-950 text-white p-6 rounded-3xl shadow-lg flex items-center justify-between flex-wrap gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-200 border border-purple-400/30 px-2.5 py-0.5 rounded-full">
            Verified Administrator Command
          </span>
          <h2 className="text-2xl font-black mt-2">Fasal Drishti Security & Farmer Admin</h2>
          <p className="text-xs text-purple-200/80 mt-0.5">
            Signed in as {user.name} ({user.phone}) • Server-enforced RBAC & Audit Trail
          </p>
        </div>

        <button
          onClick={fetchAdminData}
          disabled={loading}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-xs font-bold transition shadow-md disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Data</span>
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-2xl font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Real Database Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Total Users</span>
          <span className="text-xl font-black text-slate-900 mt-1 block">{counts.totalUsers ?? users.length}</span>
        </div>
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Registered Farmers</span>
          <span className="text-xl font-black text-emerald-700 mt-1 block">{counts.totalFarmers ?? 0}</span>
        </div>
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Mapped Farms/Fields</span>
          <span className="text-xl font-black text-slate-900 mt-1 block">{counts.totalFields ?? counts.totalFarms ?? 0}</span>
        </div>
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Crop Scans</span>
          <span className="text-xl font-black text-indigo-700 mt-1 block">{counts.totalAnalyses ?? 0}</span>
        </div>
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Recent Login Events</span>
          <span className="text-xl font-black text-purple-700 mt-1 block">{activities.length}</span>
        </div>
        <div className="agri-card p-3.5 bg-white border-slate-200">
          <span className="text-slate-500 block text-[10px] uppercase font-bold">Failed / Blocked Logins</span>
          <span className="text-xl font-black text-amber-700 mt-1 block">{failedAttemptsCount}</span>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setActiveSection('farmers')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeSection === 'farmers'
              ? 'bg-purple-800 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Farmer Management ({users.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('activity')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeSection === 'activity'
              ? 'bg-purple-800 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>Login Activity ({activities.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('audit')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeSection === 'audit'
              ? 'bg-purple-800 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Admin Audit Logs ({auditLogs.length})</span>
        </button>
      </div>

      {/* Section 1: Farmer Management */}
      {activeSection === 'farmers' && (
        <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-purple-700" />
              <h3 className="font-extrabold text-sm text-slate-900">Farmer & Account Registry</h3>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchAdminData()}
                  placeholder="Search name, phone, ID..."
                  className="text-xs pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="text-xs p-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
              >
                <option value="all">All Roles</option>
                <option value="farmer">Farmers</option>
                <option value="expert">Experts</option>
                <option value="admin">Admins</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-100">
                <tr>
                  <th className="py-2.5 px-3">Farmer Name & User ID</th>
                  <th className="py-2.5 px-3">Mobile Number</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Registered</th>
                  <th className="py-2.5 px-3">Last Login</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {users.map((u) => {
                  const uid = u.id || u._id;
                  const isSelf = uid === (user.id || user._id);
                  const isActive = (u.accountStatus || 'active') === 'active';
                  return (
                    <tr key={uid} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{u.name}</div>
                        <div className="text-[10px] font-mono text-slate-400">{uid}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 font-mono">{u.phone}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            u.role === 'admin'
                              ? 'bg-purple-100 text-purple-800'
                              : u.role === 'expert'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(u.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(u.lastLoginAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {u.accountStatus || 'active'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {!isSelf && (
                          <button
                            type="button"
                            disabled={updatingUserId === uid}
                            onClick={() => handleToggleUserStatus(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                              isActive
                                ? 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                            }`}
                          >
                            {isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            <span>{isActive ? 'Suspend' : 'Activate'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section 2: Login Activity */}
      {activeSection === 'activity' && (
        <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-purple-700" />
              <h3 className="font-extrabold text-sm text-slate-900">Authentication & Login Activity</h3>
            </div>

            <select
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value)}
              className="text-xs p-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
            >
              <option value="all">All Events</option>
              <option value="login_success">Successful Logins</option>
              <option value="login_failed">Failed Logins</option>
              <option value="admin_login_success">Admin Logins</option>
              <option value="admin_login_failed">Admin Failed Attempts</option>
              <option value="rate_limited">Rate Limited</option>
              <option value="register">Registrations</option>
              <option value="logout">Logouts</option>
            </select>
          </div>

          {privacyNotice && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
              <strong className="text-slate-800">Location Privacy Policy:</strong> {privacyNotice}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-100">
                <tr>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">User / Mobile</th>
                  <th className="py-2.5 px-3">Session Status</th>
                  <th className="py-2.5 px-3">Device / Browser</th>
                  <th className="py-2.5 px-3">Location / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activities.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No login activity recorded yet.
                    </td>
                  </tr>
                ) : (
                  activities.map((ev) => (
                    <tr key={ev._id || `${ev.timestamp}-${ev.phone}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(ev.timestamp)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            ev.eventType?.includes('failed') || ev.eventType === 'rate_limited'
                              ? 'bg-red-100 text-red-800'
                              : ev.eventType?.includes('admin')
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {ev.eventType}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{ev.userName || '—'}</div>
                        <div className="text-[11px] font-mono text-slate-500">{ev.phone || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3 uppercase text-[11px] font-bold text-slate-600">
                        {ev.sessionStatus || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {ev.deviceInfo?.userAgentSummary ||
                          `${ev.deviceInfo?.browser || 'Unknown'} / ${ev.deviceInfo?.os || 'Unknown'}`}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-500">
                        {ev.failureReason ? (
                          <span className="text-red-700 font-semibold">{ev.failureReason}</span>
                        ) : (
                          <span>{ev.locationNotice || 'Not collected'}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section 3: Admin Audit Logs */}
      {activeSection === 'audit' && (
        <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-purple-700" />
            <h3 className="font-extrabold text-sm text-slate-900">Administrator Access & Action Audit Trail</h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-100">
                <tr>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Administrator</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Target User</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No audit logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log._id || log.timestamp} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{log.adminName || 'Admin'}</div>
                        <div className="text-[10px] font-mono text-slate-400">{log.adminId}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-purple-800">{log.action}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{log.targetUserId || '—'}</td>
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                        {JSON.stringify(log.details || {})}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
