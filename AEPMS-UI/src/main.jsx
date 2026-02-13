import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
// import { MsalProvider } from '@azure/msal-react';
// import { PublicClientApplication } from '@azure/msal-browser';
// import { msalConfig } from './config/msalConfig';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './hooks/useAuth';
import App from './App';
import './index.css';
const queryClient = new QueryClient();


// const msalInstance = new PublicClientApplication(msalConfig);

// Handle redirect promise
// msalInstance.handleRedirectPromise().then((response) => {
//   if (response) {
//     console.log('Redirect login successful:', response);
//   }
// }).catch((error) => {
//   console.error('Redirect error:', error);
// });
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* <MsalProvider instance={msalInstance}> */}
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
    {/* </MsalProvider> */}
  </React.StrictMode>
);
