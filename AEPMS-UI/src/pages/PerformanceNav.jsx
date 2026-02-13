import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Button from '../components/ui/Button'; 
import { Ship, Wrench, Anchor, Layout } from 'lucide-react';

export default function PerformanceNav() {
    const navigate = useNavigate();
    const location = useLocation();

    // --- 1. DEFINE ACTIVE STATES ---
    // Now matches the new '/configuration' path instead of '/dashboard'
    const isConfig = location.pathname === '/configuration';
    
    // Matches ME button
    const isMePerformance = location.pathname === '/me-performance';
    
    // Matches AE button
    const isAePerformance = location.pathname === '/ae-performance';
    
    // Matches the "Performance Page" button (Points to /performance route)
    const isPerformancePage = location.pathname === '/performance';

    const buttonStyle = {
        flexGrow: 0, 
        minWidth: '180px', 
        maxWidth: '250px', 
        padding: '10px 15px', 
        fontSize: '0.90rem' 
    };

    return (
        <div 
            className="kpi-grid-new performance-nav-grid" 
            style={{
                display: 'flex', 
                justifyContent: 'center', 
                flexWrap: 'wrap', 
                marginBottom: '24px', 
                gap: '12px',
                marginTop: '20px'
            }}
        >
            {/* 1. Configuration (Points to the renamed Configuration page) */}
            <Button 
                className={`nav-pill-btn ${isConfig ? 'active-nav-btn' : ''}`}
                onClick={() => navigate('/configuration')}
                style={buttonStyle}
            >
                <Ship size={18} style={{marginRight: '8px'}} />
                Configuration
            </Button>

            {/* 2. ME Performance */}
            <Button 
                className={`nav-pill-btn ${isMePerformance ? 'active-nav-btn' : ''}`}
                onClick={() => navigate('/me-performance')}
                style={buttonStyle}
            >
                <Anchor size={18} style={{marginRight: '8px'}} />
                ME Performance
            </Button>

            {/* 3. AE Performance */}
            <Button 
                className={`nav-pill-btn ${isAePerformance ? 'active-nav-btn' : ''}`}
                onClick={() => navigate('/ae-performance')}
                style={buttonStyle}
            >
                <Wrench size={18} style={{marginRight: '8px'}} />
                AE Performance
            </Button>

            {/* 4. Performance Page */}
            <Button 
                className={`nav-pill-btn ${isPerformancePage ? 'active-nav-btn' : ''}`}
                onClick={() => navigate('/performance')}
                style={buttonStyle}
            >
                <Layout size={18} style={{marginRight: '8px'}} />
                Performance Page
            </Button>
        </div>
    );
}