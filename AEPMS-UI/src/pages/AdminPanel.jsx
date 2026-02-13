import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { apiService } from '../lib/api';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Label from '../components/ui/Label';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Users, UserCheck, UserX, Shield, UserPlus, X } from 'lucide-react';

export default function AdminPanel() {
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    permissions: {
      dashboard: true,
      performance: false,
      fleet: false,
      admin: false
    }
  });
  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    if (!user || user.role !== 'admin') {
      navigate('/dashboard');
      return;
    }
    loadData();
  }, [user, navigate]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [usersRes, summaryRes] = await Promise.all([
        apiService.getUsers(),
        apiService.getSummary()
      ]);
      setUsers(usersRes.users || []);
      setSummary(summaryRes.summary || {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async (userId) => {
    const role = prompt('Enter role (admin/technical/user):', 'user');
    if (!role || !['admin', 'technical', 'user'].includes(role.toLowerCase())) {
      alert('Invalid role');
      return;
    }

    try {
      await apiService.activateUser(userId, role.toLowerCase());
      alert('✅ User activated!');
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

  const handleCreateLocalUser = async (e) => {
    e.preventDefault();
    
    if (!newUser.name || !newUser.email || !newUser.password) {
      alert('Please fill all required fields');
      return;
    }

    try {
      await apiService.createLocalUser(newUser);
      alert('✅ Local user created successfully!');
      setShowCreateModal(false);
      setNewUser({
        name: '',
        email: '',
        password: '',
        permissions: {
          dashboard: true,
          performance: false,
          fleet: false,
          admin: false
        }
      });
      loadData();
    } catch (err) {
      alert(`❌ Error: ${err.message}`);
    }
  };

  const togglePermission = (page) => {
    setNewUser(prev => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [page]: !prev.permissions[page]
      }
    }));
  };

  if (loading) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <p>Loading admin panel...</p>
      </div>
    );
  }

  return (
    <div style={{ 
      padding: '2rem', 
      maxWidth: '1400px', 
      margin: '0 auto',
      backgroundColor: 'var(--background)',
      minHeight: '100vh'
    }}>
      {/* Header */}
      <div style={{ marginBottom: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '2rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
            Admin Panel
          </h1>
          <p style={{ color: 'var(--muted-foreground)' }}>
            Manage users and access control for your organization
          </p>
        </div>
        <Button onClick={() => setShowCreateModal(true)} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <UserPlus size={18} />
          Create Local User
        </Button>
      </div>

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

      {/* Summary Cards */}
      {summary && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
          gap: '1.5rem',
          marginBottom: '2rem'
        }}>
          <Card>
            <CardHeader>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Users size={24} style={{ color: '#3b82f6' }} />
                <CardTitle>Total Users</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <p style={{ fontSize: '2.5rem', fontWeight: 'bold' }}>
                {summary.total_users}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <UserCheck size={24} style={{ color: '#10b981' }} />
                <CardTitle>Active Users</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <p style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#10b981' }}>
                {summary.active_users}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <UserX size={24} style={{ color: '#f59e0b' }} />
                <CardTitle>Pending Approval</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <p style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#f59e0b' }}>
                {summary.pending_users}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Shield size={24} style={{ color: '#8b5cf6' }} />
                <CardTitle>Admins</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <p style={{ fontSize: '2.5rem', fontWeight: 'bold', color: '#8b5cf6' }}>
                {summary.roles?.admin || 0}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Users Table */}
      <Card>
        <CardHeader>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <CardTitle>User Management</CardTitle>
            <Button variant="outline" onClick={loadData} size="sm">
              🔄 Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div style={{ overflowX: 'auto' }}>
            <table style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '14px'
            }}>
              <thead>
                <tr style={{
                  borderBottom: '2px solid var(--border)',
                  textAlign: 'left'
                }}>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Name</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Email</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Organization</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Role</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Auth Type</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Status</th>
                  <th style={{ padding: '12px 8px', fontWeight: 600 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '12px 8px' }}>{u.name}</td>
                    <td style={{ padding: '12px 8px' }}>{u.email}</td>
                    <td style={{ padding: '12px 8px' }}>{u.organization}</td>
                    <td style={{ padding: '12px 8px' }}>
                      <span style={{
                        padding: '4px 12px',
                        borderRadius: '12px',
                        fontSize: '12px',
                        fontWeight: 500,
                        backgroundColor: u.role === 'admin' ? '#dbeafe' : '#f3f4f6',
                        color: u.role === 'admin' ? '#1e40af' : '#374151'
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
                    <td style={{ padding: '12px 8px' }}>
                      {u.is_active ? (
                        <span style={{ color: '#16a34a', fontWeight: 500 }}>
                          ✅ Active
                        </span>
                      ) : (
                        <span style={{ color: '#ea580c', fontWeight: 500 }}>
                          ⏳ Pending
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '12px 8px', display: 'flex', gap: '0.5rem' }}>
                      {!u.is_active ? (
                        <Button size="sm" onClick={() => handleActivate(u.id)}>
                          Activate
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => handleDeactivate(u.id)}>
                          Deactivate
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Create Local User Modal */}
      {showCreateModal && (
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
          <Card style={{ width: '500px', maxWidth: '90%' }}>
            <CardHeader>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <CardTitle>Create Local User</CardTitle>
                <button onClick={() => setShowCreateModal(false)} style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px'
                }}>
                  <X size={20} />
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateLocalUser} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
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
                
                <div>
                  <Label htmlFor="password">Password *</Label>
                  <Input
                    id="password"
                    type="password"
                    value={newUser.password}
                    onChange={(e) => setNewUser(prev => ({ ...prev, password: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <Label>Page Access Permissions</Label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                    {Object.keys(newUser.permissions).map(page => (
                      <label key={page} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input
                          type="checkbox"
                          checked={newUser.permissions[page]}
                          onChange={() => togglePermission(page)}
                        />
                        <span style={{ textTransform: 'capitalize' }}>{page}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                  <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit">
                    Create User
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}