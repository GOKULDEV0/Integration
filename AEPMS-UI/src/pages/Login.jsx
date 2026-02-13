import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom'; // Restored Link
import { useAuth } from '../hooks/useAuth';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Label from '../components/ui/Label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import Checkbox from '../components/ui/Checkbox';
import '../styles/auth.css';
import axios from 'axios';
import login_img from '../assets/login_img.png';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { loginLocal, loginWithMicrosoft, isAuthenticated, user } = useAuth();

  // Auto-navigate if already authenticated
  useEffect(() => {
    console.log('Login - Auth check:', { isAuthenticated, user });
    if (isAuthenticated && user) {
      console.log('User already authenticated, navigating to dashboard...');
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  useEffect(() => {
    // Add a specific class to the body when on the login page
    document.body.classList.add('auth-body');

    // Cleanup: Remove the class when leaving the login page
    return () => {
      document.body.classList.remove('auth-body');
    };
  }, []);

  /**
   * SECURITY HELPER: 
   * Wipes any existing DRS credentials before a new login attempt.
   */
  const clearGhostSessions = () => {
    localStorage.removeItem('drs_token');
    localStorage.removeItem('drs_user');
    console.log('Security: Ghost sessions cleared.');
  };

  /**
   * SSO HELPER:
   * Performs the background login to the DRS Backend (Port 8001)
   */
  const performSilentDRSLogin = async (userEmail, userPassword) => {
    try {
      console.log('Attempting silent DRS login for SSO...');
      const drsResponse = await axios.post('http://localhost:8001/api/v1/login/access-token', {
        username: userEmail,
        password: userPassword
      });

      if (drsResponse.data) {
        const data = drsResponse.data;
        const drsUserData = {
          id: data.id,                // UUID from DRS Database
          name: data.full_name,
          email: data.email,
          role: data.role,
          job_title: data.job_title,
          assignedVessels: data.assigned_vessels
        };

        localStorage.setItem('drs_token', data.access_token);
        localStorage.setItem('drs_user', JSON.stringify(drsUserData));
        console.log('DRS SSO Successful: UUID captured.');
      }
    } catch (drsErr) {
      console.warn('DRS SSO failed. Manual login will be required in the DRS tab.', drsErr);
    }
  };

  const handleLocalLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    // 1. Clear old data for security
    clearGhostSessions();

    try {
      console.log('Starting local login...');
      
      // 2. Main Login (Port 5000)
      const result = await loginLocal(email, password, remember);
      console.log('Local login successful:', result);
      
      // 3. Silent SSO Login (Port 8001)
      await performSilentDRSLogin(email, password);

      // 4. Final Navigation
      navigate('/dashboard', { replace: true });
    } catch (err) {
      console.error('Local login error:', err);
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleMicrosoftLogin = async () => {
    setError('');
    setLoading(true);

    // Clear old data for security
    clearGhostSessions();

    try {
      console.log('Starting Microsoft SSO login...');
      const result = await loginWithMicrosoft();
      console.log('Microsoft SSO login successful:', result);
      
      // Navigate after small delay
      setTimeout(() => {
        navigate('/dashboard', { replace: true });
      }, 100);
      
    } catch (err) {
      console.error('Microsoft SSO error:', err);
      if (err.errorCode === 'popup_window_error') {
        setError('Popup was blocked. Please allow popups for this site.');
      } else if (err.errorCode === 'user_cancelled') {
        setError('Login was cancelled.');
      } else {
        setError(err.message || 'Microsoft login failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-visual">
        <img src={login_img} alt="Container ship at sea" className="auth-image" />
        <div className="auth-overlay" />
        <div className="auth-caption">
          <p className="auth-caption-subtitle">Ship Engine Performance Console</p>
          <h3 className="auth-caption-title">Secure access to your fleet analytics</h3>
        </div>
      </div>

      <div className="auth-form-panel">
        <Card className="auth-card">
          <CardHeader>
            <CardTitle>Welcome back</CardTitle>
            <CardDescription>Sign in to monitor your main engine performance</CardDescription>
          </CardHeader>
          <CardContent>
            {error && <div className="error-message">{error}</div>}

            <Button onClick={handleMicrosoftLogin} disabled={loading} className="microsoft-sso-button" type="button">
              <svg width="21" height="21" viewBox="0 0 21 21" fill="none">
                <rect x="1" y="1" width="9" height="9" fill="#F25022"/>
                <rect x="11" y="1" width="9" height="9" fill="#7FBA00"/>
                <rect x="1" y="11" width="9" height="9" fill="#00A4EF"/>
                <rect x="11" y="11" width="9" height="9" fill="#FFB900"/>
              </svg>
              {loading ? 'Signing in...' : 'Sign in with Microsoft'}
            </Button>

            <div className="auth-divider"><span>or continue with email</span></div>

            <form onSubmit={handleLocalLogin} className="auth-form">
              <div className="form-field">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" placeholder="demo@shipengine.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" disabled={loading} />
              </div>
              <div className="form-field">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" disabled={loading} />
              </div>
              <div className="checkbox-field">
                <Checkbox id="remember" checked={remember} onChange={setRemember} disabled={loading} />
                <Label htmlFor="remember" className="checkbox-label">Remember me</Label>
              </div>
              <Button type="submit" className="auth-submit" disabled={loading}>
                {loading ? "Signing in..." : "Sign in"}
              </Button>
            </form>
            
            {/* Restored the demo credentials box from your original code */}
            <div className="demo-credentials" style={{ 
              marginTop: '1rem', 
              padding: '0.75rem', 
              backgroundColor: '#f0f9ff', 
              borderRadius: '0.5rem',
              fontSize: '0.875rem',
              color: '#0369a1'
            }}>
              {/* Add your demo notes here if needed */}
            </div>
            
            {/* Restored the Register link section (commented as per your original) */}
            {/* <p className="auth-link">
              Don't have an account? <Link to="/register" className="auth-link-text">Register</Link>
            </p> */}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}