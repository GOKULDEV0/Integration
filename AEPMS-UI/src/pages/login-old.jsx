import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Label from '../components/ui/Label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import Checkbox from '../components/ui/Checkbox';
import '../styles/auth.css';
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

  const handleLocalLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      console.log('Starting local login...');
      const result = await loginLocal(email, password, remember);
      console.log('Local login successful:', result);
      
      // Navigate after successful login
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

    try {
      console.log('Starting Microsoft SSO login...');
      const result = await loginWithMicrosoft();
      console.log('Microsoft SSO login successful:', result);
      
      // Small delay to ensure state is updated
      setTimeout(() => {
        console.log('Navigating to dashboard after SSO...');
        navigate('/dashboard', { replace: true });
      }, 100);
      
    } catch (err) {
      console.error('Microsoft SSO error:', err);
      
      // Better error messages
      if (err.errorCode === 'popup_window_error') {
        setError('Popup was blocked. Please allow popups for this site and try again.');
      } else if (err.errorCode === 'user_cancelled') {
        setError('Login was cancelled. Please try again.');
      } else {
        setError(err.message || 'Microsoft login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-visual">
        <img
          src={login_img}
          alt="Container ship at sea"
          className="auth-image"
        />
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
            {error && (
              <div className="error-message">
                {error}
              </div>
            )}

            <Button
              onClick={handleMicrosoftLogin}
              disabled={loading}
              className="microsoft-sso-button"
              type="button"
            >
              <svg width="21" height="21" viewBox="0 0 21 21" fill="none">
                <rect x="1" y="1" width="9" height="9" fill="#F25022"/>
                <rect x="11" y="1" width="9" height="9" fill="#7FBA00"/>
                <rect x="1" y="11" width="9" height="9" fill="#00A4EF"/>
                <rect x="11" y="11" width="9" height="9" fill="#FFB900"/>
              </svg>
              {loading ? 'Signing in...' : 'Sign in with Microsoft'}
            </Button>

            <div className="auth-divider">
              <span>or continue with email</span>
            </div>

            <form onSubmit={handleLocalLogin} className="auth-form">
              <div className="form-field">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="demo@shipengine.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  disabled={loading}
                />
              </div>
              <div className="form-field">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  disabled={loading}
                />
              </div>
              <div className="checkbox-field">
                <Checkbox 
                  id="remember" 
                  checked={remember} 
                  onChange={setRemember}
                  disabled={loading}
                />
                <Label htmlFor="remember" className="checkbox-label">Remember me</Label>
              </div>
              <Button type="submit" className="auth-submit" disabled={loading}>
                {loading ? "Signing in..." : "Sign in"}
              </Button>
            </form>
            
            <div className="demo-credentials" style={{ 
              marginTop: '1rem', 
              padding: '0.75rem', 
              backgroundColor: '#f0f9ff', 
              borderRadius: '0.5rem',
              fontSize: '0.875rem',
              color: '#0369a1'
            }}>
              {/* <strong>Demo credentials:</strong>
              <br />
              Email: demo@shipengine.com
              <br />
              Password: demo123 */}
            </div>
            
            {/* <p className="auth-link">
              Don't have an account? <Link to="/register" className="auth-link-text">Register</Link>
            </p> */}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}