// frontend/src/hooks/useAuth.jsx - UPDATED VERSION
import { createContext, useContext, useState, useEffect } from 'react';
import { useMsal } from '@azure/msal-react';
import { loginRequest } from '../config/msalConfig';
import { apiService } from '../lib/api';
import { useTokenRenewal } from './useTokenRenewal'; // NEW IMPORT

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { instance } = useMsal();
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  // ⭐ ADD THIS LINE - Enable auto-renewal
  useTokenRenewal();

  useEffect(() => {
    const initAuth = async () => {
      console.log('🔍 Initializing authentication...');
      const token = localStorage.getItem('app_token');
      const savedUser = localStorage.getItem('user');

      if (token && savedUser) {
        try {
          // Check if token is still valid
          const tokenParts = token.split('.');
          if (tokenParts.length === 3) {
            const payload = JSON.parse(atob(tokenParts[1]));
            const expiryTime = payload.exp * 1000;
            const currentTime = Date.now();

            if (currentTime < expiryTime) {
              // Token still valid
              const userData = JSON.parse(savedUser);
              console.log('✅ Found valid saved session:', userData.email);
              setUser(userData);
              setIsAuthenticated(true);
            } else {
              // Token expired
              console.log('⏱️ Saved token expired, clearing...');
              localStorage.removeItem('app_token');
              localStorage.removeItem('user');
            }
          }
        } catch (error) {
          console.error('❌ Failed to parse user data:', error);
          localStorage.removeItem('app_token');
          localStorage.removeItem('user');
        }
      } else {
        console.log('ℹ️ No saved authentication found');
      }
      setLoading(false);
    };

    initAuth();

    const handleLogout = () => {
      console.log('🚪 Logout event received');
      setUser(null);
      setIsAuthenticated(false);
    };

    window.addEventListener('auth:logout', handleLogout);
    return () => window.removeEventListener('auth:logout', handleLogout);
  }, []);

  const loginWithMicrosoft = async () => {
    try {
      console.log('🚀 Starting Microsoft SSO login...');
      
      const loginResponse = await instance.loginPopup(loginRequest);  
      console.log('✅ MSAL login successful:', {
        account: loginResponse.account.username,
        idToken: loginResponse.idToken ? 'Present' : 'Missing'
      });
      
      const idToken = loginResponse.idToken;
      if (!idToken) {
        throw new Error('No ID token received from Microsoft');
      }

      console.log('📡 Sending token to backend...');
      const response = await apiService.microsoftSSOLogin(idToken);
      console.log('✅ Backend authentication successful:', response);

      localStorage.setItem('app_token', response.access_token);
      localStorage.setItem('user', JSON.stringify(response.user));
      console.log('💾 User data saved to localStorage');

      setUser({
  ...response.user,
  role: response.user.role || 'user'
});
      setIsAuthenticated(true);
      console.log('✅ Auth state updated successfully');

      return { success: true, user: response.user };
    } catch (error) {
      console.error('❌ Microsoft SSO login failed:', error);
      
      localStorage.removeItem('app_token');
      localStorage.removeItem('user');
      setUser(null);
      setIsAuthenticated(false);
      
      throw error;
    }
  };

  const loginLocal = async (email, password, rememberMe = false) => {
    try {
      console.log('🔒 Starting local login for:', email);
      
      const response = await apiService.localLogin(email, password);
      console.log('✅ Local login successful:', response);

      localStorage.setItem('app_token', response.access_token);
      localStorage.setItem('user', JSON.stringify(response.user));

      if (rememberMe) {
        localStorage.setItem('remember_me', 'true');
      }

      setUser(response.user);
      setIsAuthenticated(true);
      console.log('✅ Local auth state updated');

      return { success: true, user: response.user };
    } catch (error) {
      console.error('❌ Local login failed:', error);
      
      localStorage.removeItem('app_token');
      localStorage.removeItem('user');
      setUser(null);
      setIsAuthenticated(false);
      
      throw error;
    }
  };

  const logout = async () => {
    try {
      console.log('Logging out...');
      
      if (user?.authType === 'microsoft') {
        console.log('Clearing Microsoft session...');
        
        const currentAccounts = instance.getAllAccounts();
        
        currentAccounts.forEach(account => {
          instance.setActiveAccount(null);
        });
        
        if (currentAccounts.length > 0) {
          await instance.logoutPopup({
            account: currentAccounts[0],
          });
        }
      }
      
      await apiService.logout();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      localStorage.removeItem('app_token');
      localStorage.removeItem('user');
      localStorage.removeItem('remember_me');
      setUser(null);
      setIsAuthenticated(false);
      console.log('Logout complete');
    }
  };

  useEffect(() => {
    console.log('📄 Auth state changed:', { 
      isAuthenticated, 
      user: user?.email || 'None',
      loading 
    });
  }, [isAuthenticated, user, loading]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        loading,
        loginWithMicrosoft,
        loginLocal,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
// Inside your handleMicrosoftLogin function in Login.jsx
const handleMicrosoftLogin = async () => {
  setLoading(true);
  setError('');

  try {
    const result = await loginWithMicrosoft();
    
    if (result.success) {
      console.log('✅ Login successful, redirecting...');
      navigate('/dashboard');
    }
  } catch (err) {
    console.error('❌ Login error:', err);
    
    // ✅ Show user-friendly error messages
    if (err.message.includes('pending approval') || err.message.includes('contact your administrator')) {
      setError(err.message);
    } else if (err.message.includes('popup_window_error')) {
      setError('Popup was blocked. Please allow popups for this site and try again.');
    } else if (err.message.includes('user_cancelled')) {
      setError('Login was cancelled. Please try again.');
    } else {
      setError(err.message || 'Login failed. Please try again.');
    }
  } finally {
    setLoading(false);
  }
};