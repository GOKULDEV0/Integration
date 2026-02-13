// frontend/src/hooks/useTokenRenewal.jsx
import { useEffect, useRef } from 'react';
import { useMsal } from '@azure/msal-react';
import { loginRequest } from '../config/msalConfig';
import { apiService } from '../lib/api';

/**
 * Hook to automatically renew tokens before expiration
 * Add this to your main App component or AuthProvider
 */
export function useTokenRenewal() {
  const { instance, accounts } = useMsal();
  const intervalRef = useRef(null);
  const isRenewingRef = useRef(false);

  useEffect(() => {
    // Only start renewal if user is authenticated
    const token = localStorage.getItem('app_token');
    if (!token) {
      console.log('⏭️ No token found, skipping auto-renewal setup');
      return;
    }

    console.log('✅ Token auto-renewal enabled');

    // Function to check and renew token
    const checkAndRenewToken = async () => {
      // Prevent multiple simultaneous renewals
      if (isRenewingRef.current) {
        console.log('⏸️ Renewal already in progress, skipping...');
        return;
      }

      try {
        const token = localStorage.getItem('app_token');
        if (!token) {
          console.log('❌ No token found during check');
          clearInterval(intervalRef.current);
          return;
        }

        // Decode JWT to check expiry (without verification)
        const tokenParts = token.split('.');
        if (tokenParts.length !== 3) {
          console.error('❌ Invalid token format');
          return;
        }

        const payload = JSON.parse(atob(tokenParts[1]));
        const expiryTime = payload.exp * 1000; // Convert to milliseconds
        const currentTime = Date.now();
        const timeLeft = expiryTime - currentTime;
        const tenMinutes = 10 * 60 * 1000;

        console.log(`⏰ Token expires in: ${Math.round(timeLeft / 60000)} minutes`);

        // Renew if less than 10 minutes remaining
        if (timeLeft < tenMinutes && timeLeft > 0) {
          console.log('🔄 Token expiring soon, starting renewal...');
          isRenewingRef.current = true;

          const user = JSON.parse(localStorage.getItem('user'));
          
          // Check auth type
          if (user?.authType === 'microsoft') {
            await renewMicrosoftToken();
          } else {
            console.log('ℹ️ Local auth user - tokens cannot be auto-renewed');
            // For local users, you might want to show a "session expiring" warning
          }

          isRenewingRef.current = false;
        } else if (timeLeft <= 0) {
          console.log('⏱️ Token has expired');
          // Token expired, log user out
          handleExpiredToken();
        }
      } catch (error) {
        console.error('❌ Error checking token expiry:', error);
        isRenewingRef.current = false;
      }
    };

    // Renew Microsoft token
    const renewMicrosoftToken = async () => {
      try {
        console.log('🔐 Attempting silent Microsoft token renewal...');

        if (accounts.length === 0) {
          console.error('❌ No Microsoft account found');
          return;
        }

        // Silent token acquisition (no popup)
        const silentResponse = await instance.acquireTokenSilent({
          ...loginRequest,
          account: accounts[0]
        });

        console.log('✅ Microsoft token renewed silently');

        // Send new token to backend to get fresh app JWT
        const response = await apiService.microsoftSSOLogin(silentResponse.idToken);
        
        // Update stored tokens
        localStorage.setItem('app_token', response.access_token);
        localStorage.setItem('user', JSON.stringify(response.user));

        console.log('✅ Application token renewed successfully');

      } catch (error) {
        console.error('❌ Silent token renewal failed:', error);

        // If silent renewal fails, try with popup (as fallback)
        if (error.errorCode === 'interaction_required' || 
            error.errorCode === 'consent_required') {
          console.log('⚠️ User interaction required, attempting popup renewal...');
          
          try {
            const popupResponse = await instance.acquireTokenPopup(loginRequest);
            const response = await apiService.microsoftSSOLogin(popupResponse.idToken);
            
            localStorage.setItem('app_token', response.access_token);
            localStorage.setItem('user', JSON.stringify(response.user));
            
            console.log('✅ Token renewed via popup');
          } catch (popupError) {
            console.error('❌ Popup renewal also failed:', popupError);
            handleExpiredToken();
          }
        } else {
          // Other errors - might be network issues
          console.error('❌ Token renewal failed:', error.errorCode);
        }
      }
    };

    // Handle expired token
    const handleExpiredToken = () => {
      console.log('🚪 Logging out due to expired token...');
      localStorage.removeItem('app_token');
      localStorage.removeItem('user');
      window.dispatchEvent(new CustomEvent('auth:logout'));
      clearInterval(intervalRef.current);
    };

    // Check immediately on mount
    checkAndRenewToken();

    // Then check every 2 minutes
    intervalRef.current = setInterval(checkAndRenewToken, 2 * 60 * 1000);

    // Cleanup on unmount
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        console.log('🛑 Token auto-renewal stopped');
      }
    };
  }, [instance, accounts]); // Re-run if MSAL instance or accounts change

  return null; // This hook doesn't render anything
}

export default useTokenRenewal;