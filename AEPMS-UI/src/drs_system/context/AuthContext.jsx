import React, { createContext, useState, useContext, useEffect } from 'react';
import api from '../api/axios'; // Uses your axios instance pointing to Port 8001

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // 1. Initial Load & Multi-Tab Sync
  useEffect(() => {
    const loadStoredAuth = () => {
      const storedUser = localStorage.getItem('drs_user');
      const storedToken = localStorage.getItem('drs_token');
      
      if (storedUser && storedToken) {
        setUser(JSON.parse(storedUser));
      } else {
        setUser(null);
      }
      setLoading(false);
    };

    // Load on mount
    loadStoredAuth();

    // ✅ ADDED: Listen for changes in other parts of the app
    // If the Main Performance Header triggers a logout, this context will update instantly
    const handleStorageChange = (e) => {
      if (e.key === 'drs_user' || e.key === 'drs_token') {
        loadStoredAuth();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // 2. REAL LOGIN FUNCTION (Manual fallback)
  const login = async (email, password) => {
    try {
      const response = await api.post('/login/access-token', {
        username: email,
        password: password
      });

      const data = response.data;

      // Create User Object (Handling the UUID returned from Port 8001)
      const userData = {
        id: data.id,                 // ✅ This is the DRS UUID
        name: data.full_name,
        email: data.email,
        role: data.role,             
        job_title: data.job_title,   
        assignedVessels: data.assigned_vessels 
      };

      setUser(userData);
      localStorage.setItem('drs_user', JSON.stringify(userData));
      localStorage.setItem('drs_token', data.access_token);

      return { success: true, role: data.role };

    } catch (error) {
      console.error("DRS Login Failed:", error);
      const msg = error.response?.data?.detail || "Connection Error";
      return { success: false, message: msg };
    }
  };

  // 3. Logout
  const logout = () => {
    setUser(null);
    localStorage.removeItem('drs_user');
    localStorage.removeItem('drs_token');
    
    // ✅ ADDED: Redirect specifically to the DRS landing root
    window.location.href = '/drs';
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);