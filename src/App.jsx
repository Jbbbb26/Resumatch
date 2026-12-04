import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';

const Login = lazy(() => import('./presentation/pages/Login'));
const Signup = lazy(() => import('./presentation/pages/Signup'));
const ConfirmEmailPage = lazy(() => import('./presentation/pages/ConfirmEmailPage'));
const CandidateDashboard = lazy(() => import('./presentation/pages/CandidateDashboard'));
const RecruiterDashboard = lazy(() => import('./presentation/pages/RecruiterDashboard'));
const JobDetailsPage = lazy(() => import('./presentation/pages/JobDetailsPage'));
const CompanyProfilePage = lazy(() => import('./presentation/pages/CompanyProfilePage'));
const MessagesPage = lazy(() => import('./presentation/pages/MessagesPage'));
const LegalPage = lazy(() => import('./presentation/pages/LegalPage'));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div role="status" className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-[#090e15] dark:text-slate-300">
        <span aria-hidden="true" className="mr-3 h-6 w-6 animate-spin rounded-full border-[3px] border-[#ea6036]/20 border-t-[#ea6036]" />Loading ResuMatch…</div>}>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
                 
        {/* Auth routes */}
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/confirm-email" element={<ConfirmEmailPage />} />

        {/* Role-specific Dashboards */}
        <Route path="/candidate-dashboard" element={<CandidateDashboard />} />
        <Route path="/candidate-dashboard/jobs/:jobId" element={<JobDetailsPage />} />
        {/* Short link used when a job is shared */}
        <Route path="/jobs/:jobId" element={<JobDetailsPage />} />
        <Route path="/recruiter-dashboard" element={<RecruiterDashboard />} />
        <Route path="/companies/:companyId" element={<CompanyProfilePage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/terms" element={<LegalPage type="terms" />} />
        <Route path="/privacy" element={<LegalPage type="privacy" />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
