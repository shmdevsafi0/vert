import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import ContactWidget from "./components/ContactWidget";
import OfflineSyncProvider from "./components/OfflineSyncProvider";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import RequireAuth from "./components/RequireAuth";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";
import OfflineAccess from "./pages/OfflineAccess";
import SignUp from "./pages/SignUp";
import Dashboard from "./pages/Dashboard";
import Reports from "./pages/Reports";
import ReportView from "./pages/ReportView";
import Account from "./pages/Account";
import About from "./pages/About";
import Contact from "./pages/Contact";
import SyncCache from "./pages/SyncCache";
import NouveauDocument from "./pages/NouveauDocument";
import NouveauDocumentQada from "./pages/NouveauDocumentQada";
import MesDocuments from "./pages/MesDocuments";
import Hierarchy from "./pages/Hierarchy";
import AddReport from "./pages/AddReport";
import ReportSuccess from "./pages/ReportSuccess";
import PendingRegistrations from "./pages/PendingRegistrations";
import AttendanceScanGate from "./components/AttendanceScanGate";

const App = () => (
  <BrowserRouter>
    <Toaster />
    <ContactWidget />
    <OfflineSyncProvider />
    <Routes>
      <Route path="/" element={<Index />} />
      <Route path="/login" element={<Login />} />
      <Route path="/offline-access" element={<OfflineAccess />} />
      <Route path="/signup" element={<SignUp />} />
      <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/account" element={<RequireAuth chefOnly><Account /></RequireAuth>} />
      <Route path="/reports" element={<RequireAuth allowOfflineAccess><Reports /></RequireAuth>} />
      <Route path="/reports/:reportId" element={<RequireAuth><ReportView /></RequireAuth>} />
      <Route path="/add-report" element={<RequireAuth><AddReport /></RequireAuth>} />
      <Route path="/report-success" element={<RequireAuth><ReportSuccess /></RequireAuth>} />
      <Route path="/nouveau-document" element={<RequireAuth><NouveauDocument /></RequireAuth>} />
      <Route path="/nouveau-document-qada" element={<RequireAuth><NouveauDocumentQada /></RequireAuth>} />
      <Route path="/mes-documents" element={<RequireAuth><MesDocuments /></RequireAuth>} />
      <Route path="/hierarchy" element={<RequireAuth><Hierarchy /></RequireAuth>} />
      <Route path="/sync-cache" element={<RequireAuth allowOfflineAccess><SyncCache /></RequireAuth>} />
      <Route path="/pending-registrations" element={<RequireAuth><PendingRegistrations /></RequireAuth>} />
      <Route path="/attendance-scan" element={<RequireAuth><AttendanceScanGate /></RequireAuth>} />
      <Route path="/about" element={<About />} />
      <Route path="/contact" element={<Contact />} />
      {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  </BrowserRouter>
);

export default App;
