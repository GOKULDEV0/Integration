// pages/Register.js
import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Label from '../components/ui/Label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import '../styles/auth.css';

export default function Register() {
  const navigate = useNavigate();
  const { register, isAuthenticated } = useAuth();
  
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/');
    }
  }, [isAuthenticated, navigate]);

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    
    setLoading(true);
    
    try {
      const result = await register(name, email, password);
      if (result.success) {
        navigate("/login?registered=true");
      } else {
        const errorMap = { 
          USER_ALREADY_EXISTS: "Email already registered",
          INVALID_EMAIL: "Please enter a valid email address",
          WEAK_PASSWORD: "Password must be at least 8 characters long"
        };
        setError(errorMap[result.error] || result.error || "Registration failed");
      }
    } catch (err) {
      setError("Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <div className="auth-container">
      <div className="auth-visual">
        <img 
          src="https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/object/public/document-uploads/ship-image-1758476339093.jpg" 
          alt="Container ship entering harbor" 
          className="auth-image"
        />
        <div className="auth-overlay" />
        <div className="auth-caption">
          <p className="auth-caption-subtitle">Ship Engine Performance Console</p>
          <h3 className="auth-caption-title">Create your account</h3>
        </div>
      </div>

      <div className="auth-form-panel">
        <Card className="auth-card">
          <CardHeader>
            <CardTitle>Create account</CardTitle>
            <CardDescription>Start monitoring your fleet performance</CardDescription>
          </CardHeader>
          <CardContent>
            {error && (
              <div className="error-message">
                {error}
              </div>
            )}
            <form onSubmit={handleRegister} className="auth-form">
              <div className="form-field">
                <Label htmlFor="name">Name</Label>
                <Input 
                  id="name" 
                  value={name} 
                  onChange={(e) => setName(e.target.value)} 
                  required 
                  autoComplete="name" 
                />
              </div>
              <div className="form-field">
                <Label htmlFor="email">Email</Label>
                <Input 
                  id="email" 
                  type="email" 
                  value={email} 
                  onChange={(e) => setEmail(e.target.value)} 
                  required 
                  autoComplete="email" 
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
                  autoComplete="new-password" 
                />
              </div>
              <div className="form-field">
                <Label htmlFor="confirm">Confirm password</Label>
                <Input 
                  id="confirm" 
                  type="password" 
                  value={confirm} 
                  onChange={(e) => setConfirm(e.target.value)} 
                  required 
                  autoComplete="new-password" 
                />
              </div>
              <Button type="submit" className="auth-submit" disabled={loading}>
                {loading ? "Creating account..." : "Create account"}
              </Button>
            </form>
            <p className="auth-link">
              Already have an account? <Link to="/login" className="auth-link-text">Sign in</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}