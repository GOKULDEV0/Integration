import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth.jsx';
import AppHeader from './components/AppHeader';
import Configuration from './pages/Configuration.jsx'; 
import Performance from './pages/Performance';
import Fleet from './pages/Fleet';
import Login from './pages/Login';
import Register from './pages/Register';
import ErrorReporter from './components/ErrorReporter';
import './styles/global.css';
import AdminPanel from './pages/AdminPanel';
import SuperAdminPanel from './pages/SuperAdminPanel';
import AccessDenied from './pages/AccessDenied.jsx';
import MEPerformanceOverview from './pages/MEPerformanceOverview.jsx'; 
import AEPerformanceOverview from './pages/AEPerformanceOverview.jsx';
import LuboilAnalysis from './pages/LuboilAnalysis.jsx'; 
import Voyage from './pages/Voyage.jsx';

// 1. ADDED: Import the DRS sub-router
import DRSEntry from './drs_system/DRSEntry'; 

// Function to protect routes
function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? children : <Navigate to="/" />;
}

// Function to handle Admin routing
function AdminRouter() {
  const { user } = useAuth();
  
  if (user?.role === 'superuser') {
    return <SuperAdminPanel />;
  } else if (user?.role === 'admin') {
    return <AdminPanel />;
  } else {
    return <Navigate to="/configuration" />;
  }
}

function App() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="app">
      <ErrorReporter />
      <AppHeader />
      <main>
        <Routes>
          {/* --- 1. ADMIN ROUTES --- */}
          <Route 
            path="/admin" 
            element={
              <ProtectedRoute>
                <AdminRouter />
              </ProtectedRoute>
            } 
          />
          
          {/* --- 2. MAIN DASHBOARD --- */}
          <Route 
            path="/dashboard" 
            element={
              <ProtectedRoute>
                <div style={{padding: '50px', textAlign: 'center'}}>
                  <h1>Main Dashboard</h1>
                  <p>Overall website and fleet statistics will be displayed here soon.</p>
                </div>
              </ProtectedRoute>
            } 
          />

          {/* --- 3. ENGINE PERFORMANCE SECTION --- */}
          <Route 
            path="/configuration" 
            element={
              <ProtectedRoute>
                <Configuration />
              </ProtectedRoute>
            } 
          />

          <Route 
            path="/performance" 
            element={
              <ProtectedRoute>
                <Performance />
              </ProtectedRoute>
            } 
          />

          <Route 
            path="/me-performance" 
            element={
              <ProtectedRoute>
                <MEPerformanceOverview />
              </ProtectedRoute>
            } 
          />

          <Route 
            path="/ae-performance" 
            element={
              <ProtectedRoute>
                <AEPerformanceOverview />
              </ProtectedRoute>
            } 
          />

          {/* --- 4. DRS SYSTEM INTEGRATION --- */}
          {/* 
              The /* is critical: it tells React Router that anything starting 
              with /drs should be handled by the DRSEntry component.
          */}
          <Route 
            path="/drs/*" 
            element={
              <ProtectedRoute>
                <DRSEntry />
              </ProtectedRoute>
            } 
          />

          {/* --- 5. OTHER PERFORMANCE SECTIONS --- */}
          <Route 
            path="/Voyage" 
            element={
              <ProtectedRoute>
                <Voyage />
              </ProtectedRoute>
            } 
          />
          
          <Route 
            path="/luboil-analysis" 
            element={
              <ProtectedRoute>
                <LuboilAnalysis />
              </ProtectedRoute>
            } 
          />

          <Route 
            path="/fleet" 
            element={
              <ProtectedRoute>
                <Fleet />
              </ProtectedRoute>
            } 
          />

          {/* --- 6. PUBLIC ROUTES --- */}
          <Route path="/" element={isAuthenticated ? <Navigate to="/configuration" /> : <Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/access-denied" element={<AccessDenied />} />

          {/* CATCH-ALL REDIRECT */}
          <Route path="*" element={<Navigate to={isAuthenticated ? "/configuration" : "/"} />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;