// SuperAdminPanel.jsx - COMPLETE REDESIGN
// Replace your entire SuperAdminPanel.jsx with this code

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { apiService } from '../lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Label from '../components/ui/Label';
import { 
  Users, Building2, UserCheck, UserX, UserPlus, X, Lock, 
  LayoutDashboard, Calendar, Shield,Database, Upload, FileBarChart 
} from 'lucide-react';

export default function SuperAdminPanel() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [organizations, setOrganizations] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncConfig, setSyncConfig] = useState({
    engineType: 'mainEngine',
    file: null,
    imoNumber: ''
  });
  const [syncing, setSyncing] = useState(false);
  
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    role: 'user',
    page_permissions: {
      '/dashboard': false,
      '/performance': false,
      '/fleet': false,
    }
  });

  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    if (!user || user.role !== 'superuser') {
      navigate('/dashboard');
      return;
    }
    loadData();
  }, [user, navigate]);

  const loadData = async () => {
    setLoading(true);
    setError('');
    
    try {
      const [orgsRes, usersRes, summaryRes] = await Promise.all([
        apiService.getOrganizations().catch(e => ({ organizations: [] })),
        apiService.getUsers().catch(e => ({ users: [] })),
        apiService.getSummary().catch(e => ({ summary: {} }))
      ]);
      
      setOrganizations(orgsRes.organizations || []);
      setAllUsers(usersRes.users || []);
      setSummary(summaryRes.summary || {});
      
    } catch (err) {
      setError(`Failed to load data: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleActivateClick = (userId) => {
    const userToActivate = allUsers.find(u => u.id === userId);
      setSelectedUser({
        ...userToActivate,
        role: userToActivate.role || 'user',
        permissions: userToActivate.permissions || {
          '/dashboard': false,
          '/performance': false,
          '/fleet': false
        }
      });
      setShowPermissionModal(true);
    };

  const handleActivateWithPermissions = async (e) => {
    e.preventDefault();
    
    if (!selectedUser) return;
    
    try {
      // First activate the user
      await apiService.activateUser(selectedUser.id, selectedUser.role);
      
      // Then update permissions
      const endpoint_permissions = {};
      Object.entries(selectedUser.permissions || {}).forEach(([page, allowed]) => {
        if (allowed) {
          const endpointPath = page === '/dashboard' ? '/api/dashboard/kpis' : `/api${page}/`;
          endpoint_permissions[endpointPath] = true;
        }
      });
      
      if (Object.keys(endpoint_permissions).length > 0) {
        await apiService.updateUserPermissions(selectedUser.id, endpoint_permissions);
      }
      
      alert('✅ User activated with permissions!');
      setShowPermissionModal(false);
      setSelectedUser(null);
      loadData();
    } catch (err) {
      alert(`❌ Error: ${err.message}`);
    }
  };

  const handleUpdatePermissions = async (e) => {
    e.preventDefault();
    
    if (!selectedUser) return;
    
    try {
      const endpoint_permissions = {};
      Object.entries(selectedUser.permissions || {}).forEach(([page, allowed]) => {
        if (allowed) {
          const endpointPath = page === '/dashboard' ? '/api/dashboard/kpis' : `/api${page}/`;
          endpoint_permissions[endpointPath] = true;
        }
      });
      
      await apiService.updateUserPermissions(selectedUser.id, endpoint_permissions);
      
      alert('✅ Permissions updated!');
      setShowPermissionModal(false);
      setSelectedUser(null);
      loadData();
    } catch (err) {
      alert(`❌ Error: ${err.message}`);
    }
  };

  const handleDeactivate = async (userId) => {
    if (!confirm('Are you sure you want to deactivate this user?')) return;

    try {
      await apiService.deactivateUser(userId);
      alert('✅ User deactivated!');
      loadData();
    } catch (err) {
      alert(`❌ Error: ${err.message}`);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    
    if (!newUser.name || !newUser.email || !newUser.password) {
      alert('Please fill all required fields');
      return;
    }

    try {
      const endpoint_permissions = {};
      if (newUser.page_permissions['/dashboard']) {
        endpoint_permissions['/api/dashboard/kpis'] = true;
      }
      if (newUser.page_permissions['/performance']) {
        endpoint_permissions['/api/performance/'] = true;
        endpoint_permissions['/performance/history'] = true;
      }
      if (newUser.page_permissions['/fleet']) {
        endpoint_permissions['/api/fleet/'] = true;
      }

      // Object.entries(newUser.page_permissions).forEach(([page, allowed]) => {
      //   if (allowed) {
      //     const endpointPath = page === '/dashboard' ? '/api/dashboard/kpis' : `/api${page}/`;
      //     endpoint_permissions[endpointPath] = true;
      //   }
      // });

      await apiService.createLocalUserWithPerms({
        name: newUser.name,
        email: newUser.email,
        password: newUser.password,
        role: newUser.role,
        endpoint_permissions
      });
      
      alert('✅ User created successfully!');
      setNewUser({
        name: '',
        email: '',
        password: '',
        role: 'user',
        page_permissions: {
          '/dashboard': false,
          '/performance': false,
          '/fleet': false,
        }
      });
      loadData();
    } catch (err) {
      alert(`❌ Error: ${err.message}`);
    }
  };

  const togglePagePermission = (page) => {
    setNewUser(prev => ({
      ...prev,
      page_permissions: {
        ...prev.page_permissions,
        [page]: !prev.page_permissions[page]
      }
    }));
  };

  const toggleUserPermission = (page) => {
    setSelectedUser(prev => ({
      ...prev,
      permissions: {
        ...(prev.permissions || {}),
        [page]: !(prev.permissions || {})[page]
      }
    }));
  };

  const handleEditPermissions = (userObj) => {
    setSelectedUser({
      ...userObj,
      permissions: userObj.permissions || {
        '/dashboard': false,
        '/performance': false,
        '/fleet': false
      }
    });
    setShowPermissionModal(true);
  };

  if (loading) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        height: '100vh',
        fontSize: '18px',
        color: '#666'
      }}>
        Loading Super Admin Panel...
      </div>
    );
  }

  const pendingUsers = allUsers.filter(u => !u.is_active);
  const activeUsers = allUsers.filter(u => u.is_active);
  const localUsers = allUsers.filter(u => u.auth_type === 'local');
  const microsoftUsers = allUsers.filter(u => u.auth_type === 'microsoft');
  const handleDataSync = async (e) => {
    e.preventDefault();

    // 1. File Validation
    if (!syncConfig.file) {
      alert("Please select an Excel or PDF file.");
      return;
    }

    // 2. IMO Number Validation (Only required for Shop Trials tab)
    if (activeTab === 'shop-trials') {
        if (!syncConfig.imoNumber || syncConfig.imoNumber.trim() === '') {
            alert("⚠️ Please enter the Vessel IMO Number.");
            return;
        }
    }

    // 3. Label Logic for Confirmation Dialog
    let typeLabel = "Unknown";
    if (syncConfig.engineType === 'mainEngine') typeLabel = 'Main Engine Data';
    else if (syncConfig.engineType === 'auxiliaryEngine') typeLabel = 'Auxiliary Engine Data';
    else if (syncConfig.engineType === 'luboilConfig') typeLabel = 'Lube Oil Configuration';
    else if (syncConfig.engineType === 'shopTrialData') typeLabel = 'Main Engine Shop Trial';
    else if (syncConfig.engineType === 'aeShopTrialData') typeLabel = 'Aux Engine Shop Trial';

    // 4. Confirmation
    if (!confirm(`⚠️ Are you sure you want to sync/overwrite the ${typeLabel} database with this file?`)) {
        return;
    }

    setSyncing(true);
    try {
      let res;

      // 5. API Routing
      if (activeTab === 'shop-trials') {
          // Call the Baseline Endpoint -> Pass File, Type, AND IMO Number
          res = await apiService.adminUploadBaseline(
              syncConfig.file, 
              syncConfig.engineType, 
              syncConfig.imoNumber
          );
      } else {
          // Call the Standard Data Sync Endpoint (Logs/Config)
          res = await apiService.adminDataSync(
              syncConfig.file, 
              syncConfig.engineType
          );
          setShowSyncModal(false); // Close modal only for standard Data Sync
      }

      alert(res.message);
      
      // 6. Reset State
      // Clear file and IMO number, but keep the selected engine type
      setSyncConfig(prev => ({ 
          ...prev, 
          file: null, 
          imoNumber: '' 
      }));
      
    } catch (err) {
      console.error(err);
      alert(`❌ Sync Failed: ${err.response?.data?.detail || err.message}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ 
      display: 'flex', 
      height: 'calc(100vh - 80px)', 
      backgroundColor: '#f5f5f5' 
    }}>
      {/* Sidebar */}
      <div style={{
        width: '280px',
        backgroundColor: '#1e293b',
        color: 'white',
        padding: '2rem 0',
        display: 'flex',
        flexDirection: 'column'
      }}>
        <div style={{ padding: '0 1.5rem', marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
            🛡️ Super Admin
          </h2>
          <p style={{ fontSize: '0.875rem', color: '#94a3b8' }}>
            System-wide control
          </p>
        </div>

        <nav style={{ flex: 1 }}>
          <NavButton 
            icon={<LayoutDashboard size={20} />} 
            label="Dashboard" 
            active={activeTab === 'dashboard'} 
            onClick={() => setActiveTab('dashboard')} 
          />
          <NavButton 
            icon={<Users size={20} />} 
            label="All Users" 
            active={activeTab === 'all-users'} 
            onClick={() => setActiveTab('all-users')} 
          />
          <NavButton 
            icon={<UserPlus size={20} />} 
            label="Create User" 
            active={activeTab === 'create-user'} 
            onClick={() => setActiveTab('create-user')} 
          />
          <NavButton 
            icon={<UserCheck size={20} />} 
            label="Pending Requests" 
            badge={pendingUsers.length} 
            active={activeTab === 'pending'} 
            onClick={() => setActiveTab('pending')} 
          />
          <NavButton 
            icon={<Building2 size={20} />} 
            label="Organizations" 
            active={activeTab === 'organizations'} 
            onClick={() => setActiveTab('organizations')} 
          />
          <NavButton 
            icon={<Database size={20} />} 
            label="Data Sync" 
            active={false} // Always false (it's a modal, not a tab)
            onClick={() => setShowSyncModal(true)} 
          />
          <NavButton 
            icon={<FileBarChart size={20} />} 
            label="Shop Trials" 
            active={activeTab === 'shop-trials'} 
            onClick={() => {
              setSyncConfig({ engineType: 'shopTrialData', file: null }); // Reset to default
              setActiveTab('shop-trials');
            }} 
          />
        </nav>

        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #334155' }}>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={loadData} 
            style={{ width: '100%', color: 'white', borderColor: '#475569' }}
          >
            🔄 Refresh Data
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, padding: '2rem', overflowY: 'auto' }}>
        {error && (
          <div style={{
            padding: '1rem',
            backgroundColor: '#fee',
            border: '1px solid #fcc',
            borderRadius: '8px',
            marginBottom: '1rem',
            color: '#c33'
          }}>
            {error}
          </div>
        )}

        {/* Dashboard Tab */}
        {activeTab === 'dashboard' && (
          <>
            <h1 style={{ fontSize: '2rem', fontWeight: 'bold', marginBottom: '2rem' }}>
              Dashboard Overview
            </h1>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '1.5rem'
            }}>
              <SummaryCard 
                icon={<Building2 size={24} style={{ color: '#3b82f6' }} />} 
                title="Organizations" 
                value={organizations.length} 
              />
              <SummaryCard 
                icon={<Users size={24} style={{ color: '#10b981' }} />} 
                title="Total Users" 
                value={summary?.total_users || allUsers.length} 
              />
              <SummaryCard 
                icon={<UserCheck size={24} style={{ color: '#10b981' }} />} 
                title="Active Users" 
                value={summary?.active_users || activeUsers.length} 
                color="#10b981" 
              />
              <SummaryCard 
                icon={<UserX size={24} style={{ color: '#f59e0b' }} />} 
                title="Pending" 
                value={summary?.pending_users || pendingUsers.length} 
                color="#f59e0b" 
              />
              <SummaryCard 
                icon={<Shield size={24} style={{ color: '#8b5cf6' }} />} 
                title="Local Users" 
                value={localUsers.length} 
                color="#8b5cf6" 
              />
              <SummaryCard 
                icon={<Users size={24} style={{ color: '#06b6d4' }} />} 
                title="Microsoft Users" 
                value={microsoftUsers.length} 
                color="#06b6d4" 
              />
            </div>
          </>
        )}

        {/* All Users Tab */}
        {activeTab === 'all-users' && (
          <Card>
            <CardHeader>
              <CardTitle>All Active Users</CardTitle>
            </CardHeader>
            <CardContent>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Name</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Email</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Organization</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Role</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Auth Type</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Created</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeUsers.map(u => (
                      <tr key={u.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '12px 8px', fontWeight: 500 }}>{u.name}</td>
                        <td style={{ padding: '12px 8px', color: '#6b7280' }}>{u.email}</td>
                        <td style={{ padding: '12px 8px' }}>{u.organization}</td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{
                            padding: '4px 12px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            fontWeight: 500,
                            backgroundColor: u.role === 'superuser' ? '#c7d2fe' : u.role === 'admin' ? '#dbeafe' : '#f3f4f6',
                            color: u.role === 'superuser' ? '#4338ca' : u.role === 'admin' ? '#1e40af' : '#374151'
                          }}>
                            {u.role}
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{
                            padding: '4px 12px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            backgroundColor: u.auth_type === 'microsoft' ? '#e0f2fe' : '#fef3c7',
                            color: u.auth_type === 'microsoft' ? '#0369a1' : '#92400e'
                          }}>
                            {u.auth_type}
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px', fontSize: '12px', color: '#6b7280' }}>
                          {u.created_at ? new Date(u.created_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <Button 
                              size="sm" 
                              variant="outline" 
                              onClick={() => handleEditPermissions(u)}
                              style={{ fontSize: '12px', padding: '4px 8px' }}
                            >
                              <Lock size={14} /> Permissions
                            </Button>
                            <Button 
                              size="sm" 
                              variant="outline" 
                              onClick={() => handleDeactivate(u.id)}
                              style={{ fontSize: '12px', padding: '4px 8px' }}
                            >
                              Deactivate
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Create User Tab */}
        {activeTab === 'create-user' && (
          <Card style={{ maxWidth: '800px', margin: '0 auto' }}>
            <CardHeader>
              <CardTitle>Create New User</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <Label htmlFor="name">Full Name *</Label>
                    <Input 
                      id="name" 
                      value={newUser.name} 
                      onChange={(e) => setNewUser(prev => ({ ...prev, name: e.target.value }))} 
                      required 
                    />
                  </div>
                  <div>
                    <Label htmlFor="email">Email *</Label>
                    <Input 
                      id="email" 
                      type="email" 
                      value={newUser.email} 
                      onChange={(e) => setNewUser(prev => ({ ...prev, email: e.target.value }))} 
                      required 
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="password">Password *</Label>
                  <Input 
                    id="password" 
                    type="password" 
                    value={newUser.password} 
                    onChange={(e) => setNewUser(prev => ({ ...prev, password: e.target.value }))} 
                    required 
                  />
                  <p style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                    Password will be securely hashed with bcrypt
                  </p>
                </div>

                <div>
                  <Label htmlFor="role">Role</Label>
                  <select 
                    id="role" 
                    value={newUser.role} 
                    onChange={(e) => setNewUser(prev => ({ ...prev, role: e.target.value }))} 
                    style={{
                      width: '100%', 
                      padding: '8px', 
                      borderRadius: '4px', 
                      border: '1px solid #d1d5db'
                    }}
                  >
                    <option value="user">User</option>
                    <option value="technical">Technical</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <Label>Page Access Permissions</Label>
                  <p style={{ fontSize: '12px', color: '#6b7280', marginBottom: '0.5rem' }}>
                    Select which pages this user can access
                  </p>
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.75rem',
                    padding: '1rem',
                    backgroundColor: '#f9fafb',
                    borderRadius: '8px',
                    border: '1px solid #e5e7eb'
                  }}>
                    {Object.keys(newUser.page_permissions).map(page => (
                      <label 
                        key={page} 
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.75rem',
                          cursor: 'pointer',
                          padding: '0.75rem',
                          borderRadius: '6px',
                          backgroundColor: newUser.page_permissions[page] ? '#dbeafe' : 'white',
                          border: '1px solid #e5e7eb',
                          transition: 'all 0.2s'
                        }}
                      >
                        <input 
                          type="checkbox" 
                          checked={newUser.page_permissions[page]} 
                          onChange={() => togglePagePermission(page)} 
                          style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                        />
                        <div>
                          <div style={{ fontWeight: 500, fontSize: '14px', textTransform: 'capitalize' }}>
                            {page.replace('/', '')} Page
                          </div>
                          <div style={{ fontSize: '12px', color: '#6b7280' }}>
                            Access to {page.replace('/', '')} section
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <Button type="submit" style={{ width: '100%', padding: '12px' }}>
                  <UserPlus size={18} style={{ marginRight: '0.5rem' }} />
                  Create User
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Pending Requests Tab */}
        {activeTab === 'pending' && (
          <Card>
            <CardHeader>
              <CardTitle>Pending User Requests</CardTitle>
              <p style={{ fontSize: '14px', color: '#6b7280', marginTop: '0.5rem' }}>
                Users who attempted Microsoft SSO login but are not yet activated
              </p>
            </CardHeader>
            <CardContent>
              {pendingUsers.length === 0 ? (
                <div style={{ 
                  textAlign: 'center', 
                  padding: '3rem', 
                  color: '#6b7280',
                  backgroundColor: '#f9fafb',
                  borderRadius: '8px'
                }}>
                  <UserCheck size={48} style={{ margin: '0 auto 1rem', opacity: 0.3 }} />
                  <p style={{ fontSize: '16px', fontWeight: 500 }}>No pending requests</p>
                  <p style={{ fontSize: '14px', marginTop: '0.5rem' }}>
                    All users have been processed
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Name</th>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Email</th>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Organization</th>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Auth Type</th>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Created Date</th>
                        <th style={{ padding: '12px 8px', fontWeight: 600 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingUsers.map(u => (
                        <tr key={u.id} style={{ 
                          borderBottom: '1px solid #e5e7eb', 
                          backgroundColor: '#fef3c7' 
                        }}>
                          <td style={{ padding: '12px 8px', fontWeight: 500 }}>{u.name}</td>
                          <td style={{ padding: '12px 8px', color: '#6b7280' }}>{u.email}</td>
                          <td style={{ padding: '12px 8px' }}>{u.organization}</td>
                          <td style={{ padding: '12px 8px' }}>
                            <span style={{
                              padding: '4px 12px',
                              borderRadius: '12px',
                              fontSize: '12px',
                              backgroundColor: u.auth_type === 'microsoft' ? '#e0f2fe' : '#fef3c7',
                              color: u.auth_type === 'microsoft' ? '#0369a1' : '#92400e'
                            }}>
                              {u.auth_type}
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '12px', color: '#6b7280' }}>
                            <Calendar size={14} style={{ display: 'inline', marginRight: '4px' }} />
                            {u.created_at ? new Date(u.created_at).toLocaleDateString() : 'N/A'}
                          </td>
                          <td style={{ padding: '12px 8px' }}>
                            <Button 
                              size="sm" 
                              onClick={() => handleActivateClick(u.id)}
                              style={{ fontSize: '12px', padding: '6px 12px' }}
                            >
                              <Lock size={14} style={{ marginRight: '0.25rem' }} />
                              Activate & Set Permissions
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Organizations Tab */}
        {activeTab === 'organizations' && (
          <Card>
            <CardHeader>
              <CardTitle>Organizations</CardTitle>
            </CardHeader>
            <CardContent>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Name</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Domain</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Total Users</th>
                      <th style={{ padding: '12px 8px', fontWeight: 600 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {organizations.map(org => (
                      <tr key={org.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '12px 8px', fontWeight: 500 }}>{org.name}</td>
                        <td style={{ padding: '12px 8px', color: '#6b7280', fontFamily: 'monospace' }}>
                          {org.domain}
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{
                            padding: '4px 12px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            backgroundColor: '#f3f4f6',
                            fontWeight: 500
                          }}>
                            {org.user_count || 0} users
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          {org.is_active ? (
                            <span style={{ color: '#16a34a', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '4px' }}>
                              ✅ Active
                            </span>
                          ) : (
                            <span style={{ color: '#dc2626', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '4px' }}>
                              ❌ Inactive
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
        {/* SHOP TRIALS TAB - FLAT LAYOUT (NO CARD) */}
        {activeTab === 'shop-trials' && (
          <div style={{ maxWidth: '800px', margin: '0 auto' }}> {/* Left aligned, reasonable max width */}
             
             {/* Page Header */}
             <div style={{ marginBottom: '2rem' }}>
               <h1 style={{ fontSize: '2rem', fontWeight: 'bold', marginBottom: '0.5rem', color: '#1e293b' }}>
                 Shop Trial Baselines
               </h1>
               <p style={{ color: '#64748b', fontSize: '1rem' }}>
                 Upload initial Shop Trial Excel files to establish performance baselines for Main or Auxiliary Engines.
               </p>
             </div>

             {/* Form Section */}
             <form onSubmit={handleDataSync} style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
               
               {/* Engine Type Selection */}
               <div>
                   <Label style={{ marginBottom: '0.5rem', display: 'block', fontSize: '0.95rem', fontWeight: 600 }}>
                     Select Engine Type
                   </Label>
                   <select 
                     style={{ 
                       width: '100%', 
                       padding: '12px', 
                       borderRadius: '6px', 
                       border: '1px solid #cbd5e1', 
                       backgroundColor: 'white',
                       fontSize: '0.95rem',
                       color: '#1e293b' 
                     }}
                     value={syncConfig.engineType}
                     onChange={(e) => setSyncConfig(prev => ({ ...prev, engineType: e.target.value, file: null }))} // Clear file on change
                   >
                     <option value="shopTrialData">Main Engine Shop Trial (Excel .xlsx)</option>
                     <option value="aeShopTrialData">Auxiliary Engine Shop Trial (PDF .pdf)</option>
                   </select>
               </div>
               <div>
                <Label style={{ marginBottom: '0.5rem', display: 'block', fontSize: '0.95rem', fontWeight: 600 }}>
                  Vessel IMO Number
                </Label>
                <Input
                  type="text"
                  placeholder="e.g. 9481219"
                  value={syncConfig.imoNumber}
                  onChange={(e) => setSyncConfig(prev => ({ ...prev, imoNumber: e.target.value }))}
                  required
                  style={{ backgroundColor: 'white' }}
                />
                <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>
                  Required to link this shop trial data to the correct vessel.
                </p>
              </div>

               {/* File Upload Area */}
               <div>
                 <Label style={{ marginBottom: '0.5rem', display: 'block', fontSize: '0.95rem', fontWeight: 600 }}>
                   {syncConfig.engineType === 'aeShopTrialData' ? 'Upload Shop Trial PDF' : 'Upload Shop Trial Excel'}
                 </Label>
                 <div style={{ 
                   border: '2px dashed #cbd5e1', 
                   padding: '3rem', 
                   textAlign: 'center', 
                   borderRadius: '8px', 
                   cursor: 'pointer', 
                   backgroundColor: syncConfig.file ? '#f0f9ff' : 'white', 
                   borderColor: syncConfig.file ? '#0ea5e9' : '#cbd5e1',
                   position: 'relative',
                   transition: 'all 0.2s'
                 }}>
                   <input 
                     type="file" 
                     // 🔥 DYNAMIC ACCEPT: Checks if AE is selected, then allows PDF, else Excel
                     accept={syncConfig.engineType === 'aeShopTrialData' ? ".pdf" : ".xlsx, .xls"}
                     onChange={(e) => setSyncConfig(prev => ({ ...prev, file: e.target.files[0] }))}
                     style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                   />
                   <Upload size={32} style={{ margin: '0 auto', color: syncConfig.file ? '#0ea5e9' : '#94a3b8', marginBottom: '12px' }} />
                   {syncConfig.file ? (
                     <div>
                       <p style={{ fontSize: '1rem', fontWeight: '600', color: '#0f172a', margin: 0 }}>
                         {syncConfig.file.name}
                       </p>
                       <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>
                         {(syncConfig.file.size / 1024).toFixed(2)} KB
                       </p>
                     </div>
                   ) : (
                     <div>
                        <p style={{ fontSize: '1rem', color: '#475569', margin: 0, fontWeight: 500 }}>
                          Click to browse or drag file here
                        </p>
                        <p style={{ fontSize: '0.85rem', color: '#94a3b8', marginTop: '4px' }}>
                          {syncConfig.engineType === 'aeShopTrialData' ? 'Supports .pdf files' : 'Supports .xlsx and .xls files'}
                        </p>
                     </div>
                   )}
                 </div>
               </div>

               {/* Action Buttons (Keep existing) */}
               <div style={{ display: 'flex', gap: '1rem', paddingTop: '1rem' }}>
                 <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => setSyncConfig({ engineType: 'shopTrialData', file: null })} 
                    disabled={syncing}
                    style={{ backgroundColor: 'white' }}
                 >
                    Reset
                 </Button>
                 <Button 
                    type="submit" 
                    disabled={syncing || !syncConfig.file}
                    style={{ minWidth: '150px', backgroundColor: '#8b5cf6', borderColor: '#8b5cf6', color: 'white' }}
                 >
                    {syncing ? (
                      <>
                        <span className="spinner" style={{ marginRight: '8px' }}>⏳</span> Processing...
                      </>
                    ) : (
                      <>
                        <Upload size={18} style={{ marginRight: '8px' }} /> Upload Baseline
                      </>
                    )}
                 </Button>
               </div>
             </form>
          </div>
        )}
      </div>

      {/* Permission Modal */}
      {showPermissionModal && selectedUser && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000
        }}>
          <Card style={{ width: '600px', maxWidth: '90%', maxHeight: '90vh', overflow: 'auto' }}>
            <CardHeader>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <CardTitle>
                  {selectedUser.is_active ? 'Edit Permissions' : 'Activate User & Set Permissions'} - {selectedUser.name}
                </CardTitle>
                <button 
                  onClick={() => { 
                    setShowPermissionModal(false); 
                    setSelectedUser(null); 
                  }} 
                  style={{
                    background: 'none', 
                    border: 'none', 
                    cursor: 'pointer', 
                    padding: '4px',
                    color: '#6b7280'
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <form 
                onSubmit={selectedUser.is_active ? handleUpdatePermissions : handleActivateWithPermissions} 
                style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
              >
                {!selectedUser.is_active && (
                  <div>
                    <Label htmlFor="role">Assign Role</Label>
                    <select 
                      id="role" 
                      value={selectedUser.role || 'user'} 
                      onChange={(e) => setSelectedUser(prev => ({ ...prev, role: e.target.value }))} 
                      style={{
                        width: '100%', 
                        padding: '8px', 
                        borderRadius: '4px', 
                        border: '1px solid #d1d5db'
                      }}
                    >
                      <option value="user">User</option>
                      <option value="technical">Technical</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                )}

                <div>
                  <Label>Page Access Permissions</Label>
                  <p style={{ fontSize: '12px', color: '#6b7280', marginBottom: '0.5rem' }}>
                    Select which pages this user can access
                  </p>
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.75rem',
                    padding: '1rem',
                    backgroundColor: '#f9fafb',
                    borderRadius: '8px',
                    border: '1px solid #e5e7eb'
                  }}>
                    {['/dashboard', '/performance', '/fleet'].map(page => (
                      <label 
                        key={page} 
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.75rem',
                          cursor: 'pointer',
                          padding: '0.75rem',
                          borderRadius: '6px',
                          backgroundColor: (selectedUser.permissions || {})[page] ? '#dbeafe' : 'white',
                          border: '1px solid #e5e7eb',
                          transition: 'all 0.2s'
                        }}
                      >
                        <input 
                          type="checkbox" 
                          checked={(selectedUser.permissions || {})[page] || false} 
                          onChange={() => toggleUserPermission(page)} 
                          style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                        />
                        <div>
                          <div style={{ fontWeight: 500, fontSize: '14px', textTransform: 'capitalize' }}>
                            {page.replace('/', '')} Page
                          </div>
                          <div style={{ fontSize: '12px', color: '#6b7280' }}>
                            Access to {page.replace('/', '')} section
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div style={{ 
                  display: 'flex', 
                  gap: '0.5rem', 
                  justifyContent: 'flex-end', 
                  paddingTop: '1rem',
                  borderTop: '1px solid #e5e7eb'
                }}>
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => { 
                      setShowPermissionModal(false); 
                      setSelectedUser(null); 
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit">
                    {selectedUser.is_active ? 'Update Permissions' : 'Activate User'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
      {showSyncModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
        }}>
          <Card style={{ width: '450px', maxWidth: '90%' }}>
            <CardHeader>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Database size={20} color="#0ea5e9" />
                  <CardTitle>System Data Sync</CardTitle>
                </div>
                <button onClick={() => setShowSyncModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                  <X size={20} />
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDataSync} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div style={{ padding: '0.75rem', backgroundColor: '#f0f9ff', borderRadius: '6px', border: '1px solid #bae6fd', fontSize: '0.9rem', color: '#0369a1' }}>
                  Upload Excel (.xlsx) to directly sync Shop Trial or Monthly data tables.
                </div>
                <div>
                  <Label>Data Type</Label>
                  <select 
                    style={{ width: '100%', padding: '0.5rem', borderRadius: '4px', border: '1px solid #e2e8f0', marginTop: '0.5rem', backgroundColor: 'white', color: '#0f172a' }}
                    value={syncConfig.engineType}
                    onChange={(e) => setSyncConfig(prev => ({ ...prev, engineType: e.target.value }))}
                  >
                    <option value="mainEngine">Main Engine Data</option>
                    <option value="auxiliaryEngine">Auxiliary Engine Data</option>
                    <option value="luboilConfig">Lube Oil Configuration</option> 
                  </select>
                </div>
                <div>
                  <Label>Excel File</Label>
                  <div style={{ marginTop: '0.5rem', border: '2px dashed #cbd5e1', padding: '1.5rem', textAlign: 'center', borderRadius: '6px', cursor: 'pointer', position: 'relative', backgroundColor: '#f8fafc' }}>
                    <input 
                      type="file" 
                      accept=".xlsx, .xls"
                      onChange={(e) => setSyncConfig(prev => ({ ...prev, file: e.target.files[0] }))}
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                    />
                    <Upload size={24} style={{ margin: '0 auto', color: '#64748b', marginBottom: '8px' }} />
                    <p style={{ fontSize: '0.9rem', color: '#475569', margin: 0 }}>
                      {syncConfig.file ? <strong>{syncConfig.file.name}</strong> : "Click to select file"}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
                  <Button type="button" variant="outline" onClick={() => setShowSyncModal(false)} disabled={syncing}>Cancel</Button>
                  <Button type="submit" disabled={syncing}>{syncing ? 'Syncing...' : 'Start Sync'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

// Helper Components
function NavButton({ icon, label, badge, active, onClick }) {
  return (
    <button 
      onClick={onClick} 
      style={{
        width: '100%',
        padding: '1rem 1.5rem',
        textAlign: 'left',
        backgroundColor: active ? '#3b82f6' : 'transparent',
        border: 'none',
        color: 'white',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        fontSize: '0.95rem',
        transition: 'background-color 0.2s'
      }}
      onMouseEnter={(e) => {
        if (!active) e.target.style.backgroundColor = '#334155';
      }}
      onMouseLeave={(e) => {
        if (!active) e.target.style.backgroundColor = 'transparent';
      }}
    >
      {icon}
      {label}
      {badge > 0 && (
        <span style={{
          marginLeft: 'auto',
          backgroundColor: '#f59e0b',
          color: 'white',
          padding: '0.25rem 0.5rem',
          borderRadius: '9999px',
          fontSize: '0.75rem',
          fontWeight: 'bold',
          minWidth: '24px',
          textAlign: 'center'
        }}>
          {badge}
        </span>
      )}
    </button>
  );
}

function SummaryCard({ icon, title, value, color }) {
  return (
    <Card>
      <CardHeader>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {icon}
          <CardTitle style={{ fontSize: '14px' }}>{title}</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <p style={{ 
          fontSize: '2.5rem', 
          fontWeight: 'bold', 
          color: color || 'inherit',
          margin: 0 
        }}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}