import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
// ✅ Updated: Added useAuth import from your DRS context
import { AuthProvider as DRSAuthProvider, useAuth } from './context/AuthContext'; 
import ProtectedRoute from './components/layout/ProtectedRoute';

// Imports for features
import Login from './features/auth/Login';
import VesselLayout from './features/vessel/VesselLayout';
import VesselDashboard from './features/vessel/VesselDashboard';
import CreateDefect from './features/vessel/CreateDefect';
import MyTasks from './features/vessel/MyTasks';
import ShoreLayout from './features/shore/ShoreLayout';
import ShoreDashboard from './features/shore/ShoreDashboard';
import ShoreTasks from './features/shore/ShoreTasks';
import ShoreHistory from './features/shore/ShoreHistory';
import ShoreVesselData from './features/shore/ShoreVesselData';
import AdminUserPanel from './features/shore/AdminUserPanel';

import './drs_styles.css'; 

// ... (all imports stay the same)

const DRSRedirector = () => {
  const { user, loading } = useAuth(); // This hook gets the DRS user (with the UUID)

  if (loading) return <div className="drs-scope">Loading DRS System...</div>;

  if (user) {
    // If silent login worked, redirect straight to the dashboard
    // 'ADMIN' and 'SHORE' both go to shore/dashboard in your logic
    return user.role === 'VESSEL' 
      ? <Navigate to="vessel/dashboard" replace /> 
      : <Navigate to="shore/dashboard" replace />;
  }

  // If no user found in localStorage, show the DRS-specific login
  return <Navigate to="login" replace />;
};

function DRSEntry() {
  return (
    <DRSAuthProvider>
      <div className="drs-scope">
        <Routes>
          <Route path="/" element={<DRSRedirector />} />
          <Route path="login" element={<Login />} />

          {/* VESSEL ROUTES */}
          <Route path="vessel" element={
            <ProtectedRoute allowedRoles={['VESSEL']}>
              <VesselLayout />
            </ProtectedRoute>
          }>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<VesselDashboard />} />
            <Route path="tasks" element={<MyTasks />} />
            <Route path="create" element={<CreateDefect />} />
            <Route path="history" element={<Navigate to="dashboard" replace />} />
          </Route>

          {/* SHORE ROUTES */}
          <Route path="shore" element={
            <ProtectedRoute allowedRoles={['SHORE', 'ADMIN']}>
              <ShoreLayout />
            </ProtectedRoute>
          }>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<ShoreDashboard />} />
            <Route path="vessels" element={<ShoreVesselData />} />
            <Route path="tasks" element={<ShoreTasks />} />
            <Route path="history" element={<ShoreHistory />} />
            <Route path="admin/users" element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminUserPanel />
              </ProtectedRoute>
            } />
          </Route>

          {/* ✅ CHANGE: Navigate to "" instead of "/drs" to stay relative to this sub-router */}
          <Route path="*" element={<Navigate to="" replace />} />
        </Routes>
      </div>
    </DRSAuthProvider>
  );
}

export default DRSEntry;