import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/layout/ProtectedRoute';

// Auth
import Login from './features/auth/Login';

// Vessel
import VesselLayout from './features/vessel/VesselLayout';
import VesselDashboard from './features/vessel/VesselDashboard';
import CreateDefect from './features/vessel/CreateDefect';
import MyTasks from './features/vessel/MyTasks';

// Shore
import ShoreLayout from './features/shore/ShoreLayout';
import ShoreDashboard from './features/shore/ShoreDashboard';
import ShoreTasks from './features/shore/ShoreTasks';
import ShoreHistory from './features/shore/ShoreHistory';
import ShoreVesselData from './features/shore/ShoreVesselData';
import AdminUserPanel from './features/shore/AdminUserPanel';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Login Route */}
          <Route path="/login" element={<Login />} />

          {/* VESSEL ROUTES - Updated Layout */}
          <Route path="/vessel" element={
            <ProtectedRoute allowedRoles={['VESSEL']}>
              <VesselLayout />
            </ProtectedRoute>
          }>
            {/* Dashboard serves as both overview and history */}
            <Route index element={<Navigate to="/vessel/dashboard" replace />} />
            <Route path="dashboard" element={<VesselDashboard />} />
            
            {/* My Tasks */}
            <Route path="tasks" element={<MyTasks />} />
            
            {/* Create/Edit Defect */}
            <Route path="create" element={<CreateDefect />} />
            
            {/* Redirect old history routes back to dashboard */}
            <Route path="history" element={<Navigate to="/vessel/dashboard" replace />} />
          </Route>

          {/* SHORE ROUTES (Unchanged) */}
          <Route path="/shore" element={
            <ProtectedRoute allowedRoles={['SHORE', 'ADMIN']}>
              <ShoreLayout />
            </ProtectedRoute>
          }>
            <Route index element={<Navigate to="/shore/dashboard" replace />} />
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

          {/* Default Redirect */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;