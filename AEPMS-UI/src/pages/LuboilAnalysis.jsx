import React, { useEffect, useState, useRef } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "../components/ui/Card";
import Button from "../components/ui/Button";
import PerformanceNav from "./PerformanceNav";
import apiService from "../lib/api";
import {
  Upload,
  AlertTriangle,
  CheckCircle,
  AlertCircle,
  Filter,
  Droplet,
  Activity,
  Clock,
  AlertOctagon,
  Calendar,
  ChevronUp,
  ChevronDown,
  History,
  MessageSquareText,
  FileText,
  Eye,
  X
} from "lucide-react";
import "../styles/dashboard.css"; // Reusing dashboard styles
import "../styles/luboil.css"; // Specific styles for luboil page
const LuboilAnalysis = () => {
  const [matrixData, setMatrixData] = useState(null);
  const [normalizedTable, setNormalizedTable] = useState({
    headers: [],
    rows: {},
  }); // <--- ADD THIS
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [machineryStats, setMachineryStats] = useState({
    normal: 0,
    warning: 0,
    critical: 0,
  });
  const [tableColumns, setTableColumns] = useState([]);
  const [columnLabels, setColumnLabels] = useState({});
  const [isMachineryStatsOpen, setIsMachineryStatsOpen] = useState(false);
  const [isTableOpen, setIsTableOpen] = useState(true);
  const [selectedCell, setSelectedCell] = useState(null); // Tracks { vessel, machinery, data }
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [remarksData, setRemarksData] = useState({ officer: "", office: "", status: "" });
  const [existingRemarks, setExistingRemarks] = useState({ officer: "", office: "" });
  const [showHistory, setShowHistory] = useState(false);
  const chatEndRef = useRef(null);
  const [selectedVesselName, setSelectedVesselName] = useState(null);
  const [vesselReports, setVesselReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const reportsSectionRef = useRef(null);
  const [rightPanelMode, setRightPanelMode] = useState("report");
  useEffect(() => {
    if (selectedCell && selectedCell.data) {
      const data = selectedCell.data;
      
      // Fill the inputs
      setRemarksData({
        officer: "", 
        office: "", 
        status: data.status || "Normal" 
      });

      // Store existing remarks so we append instead of overwrite
      const rawOfficer = data.officer_remarks || (data.remarks && data.remarks.officer) || "";
      const rawOffice = data.office_remarks || (data.remarks && data.remarks.office) || "";
      
      setExistingRemarks({
        officer: rawOfficer,
        office: rawOffice
      });
    }
  }, [selectedCell]);
  useEffect(() => {
    if (showHistory && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [showHistory, selectedCell]);
  useEffect(() => {
    if (selectedVesselName && reportsSectionRef.current) {
      reportsSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selectedVesselName]);

  const calculateMachineryStats = (data) => {
    if (!data || !data.data) return;

    const today = new Date();

    // Counters
    let vNormal = 0, vWarning = 0, vCritical = 0;
    let mNormal = 0, mWarning = 0, mCritical = 0;

    // Iterate Vessels
    Object.values(data.data).forEach((vessel) => {
      let vesselHasReport = false;
      let vesselWorstStatus = 'Normal'; // Start as Normal

      // Iterate Machineries
      Object.values(vessel.machineries).forEach((m) => {
        // Skip invalid/unconfigured items
        if (!m.is_configured || !m.has_report || !m.last_sample) return;

        vesselHasReport = true;

        // --- NEW LOGIC: DAYS ELAPSED ---
        const intervalMonths = (typeof m.interval === 'number' && m.interval > 0) ? m.interval : 3;
        
        // 1. Calculate Days Elapsed since last sample
        const sampleDate = new Date(m.last_sample);
        const diffTime = today - sampleDate;
        const daysElapsed = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        // 2. Define Thresholds based on Image (30 days/month assumption)
        const limitDays = intervalMonths * 30;      // e.g., 90 or 180
        const warningStart = limitDays - 30;        // e.g., 60 or 150

        // 3. Determine Status
        if (daysElapsed > limitDays) {
            // Critical: > 90 days (for 3mo) or > 180 days (for 6mo)
            mCritical++;
            vesselWorstStatus = 'Critical';
        } 
        else if (daysElapsed >= warningStart) {
            // Warning: 60-90 days (for 3mo) or 150-180 days (for 6mo)
            mWarning++;
            if (vesselWorstStatus !== 'Critical') vesselWorstStatus = 'Warning';
        } 
        else {
            // Normal: 0-60 days (for 3mo) or 0-150 days (for 6mo)
            mNormal++;
        }
      });

      // Update Vessel Level Counts
      if (vesselHasReport) {
          if (vesselWorstStatus === 'Critical') vCritical++;
          else if (vesselWorstStatus === 'Warning') vWarning++;
          else vNormal++;
      }
    });

    setStats({ normal: vNormal, warning: vWarning, critical: vCritical });
    setMachineryStats({ normal: mNormal, warning: mWarning, critical: mCritical });
  };
  
  // ... existing imports

  const GridStatusIcon = ({ color, bgColor = "transparent", size = 16 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}      // The lines represent the CURRENT status (e.g., Normal/Green)
      strokeWidth="2"     // Made slightly thicker for better visibility against colored bg
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ 
        backgroundColor: bgColor, // The background represents the PREVIOUS status (e.g., Critical/Red)
        borderRadius: "50%",
        padding: "2px" // Add padding so the grid doesn't touch the edges of the background
      }} 
    >
      {/* Outer Circle */}
      <circle cx="12" cy="12" r="10" />
      
      {/* Vertical Grid Lines */}
      <path d="M12 2v20" />
      <path d="M7 3.5v17" />
      <path d="M17 3.5v17" />
      
      {/* Horizontal Grid Lines */}
      <path d="M2 12h20" />
      <path d="M3.5 7h17" />
      <path d="M3.5 17h17" />
    </svg>
  );
  const getShortName = (name) => {
    if (!name) return "";
    const n = name.toUpperCase();

    if (n.includes("AUX") && n.includes("NO.1")) return "AE #1";
    if (n.includes("AUX") && n.includes("NO.2")) return "AE #2";
    if (n.includes("AUX") && n.includes("NO.3")) return "AE #3";
    if (n.includes("AUX") && n.includes("ENGINE")) return "AE"; // Fallback for generic AE
    if (n.includes("MAIN") && n.includes("SYSTEM")) return "ME Sys";
    if (n.includes("MAIN") && n.includes("NO.1")) return "ME #1";
    if (n.includes("MAIN") && n.includes("NO.2")) return "ME #2";
    if (n.includes("HATCH")) return "Hatch";
    if (n.includes("STEERING")) return "Steering";
    if (n.includes("STERN") && n.includes("AFT")) return "Stern Aft";
    if (n.includes("STERN") && n.includes("FWD")) return "Stern Fwd";
    if (n.includes("STERN")) return "Stern Tube";
    if (n.includes("WINDLASS") && n.includes("FWD")) return "Winch Fwd";
    if (n.includes("WINDLASS") && n.includes("AFT")) return "Winch Aft";
    if (n.includes("REMOTE")) return "RC Valve";

    // If no match, just take the first 3 letters of the first 2 words
    return name
      .split(" ")
      .slice(0, 2)
      .map((w) => w.substring(0, 4))
      .join(" ");
  };

  const processTableData = (data) => {
    if (!data || !data.data) return;
    const headers = new Set();
    const rows = {};

    Object.entries(data.data).forEach(([vessel, vData]) => {
      rows[vessel] = {};
      if (vData.machineries) {
        Object.entries(vData.machineries).forEach(([rawName, mData]) => {
          const cleanName = rawName.replace(/\s-\s\d+.*$/, '');
          headers.add(cleanName);

          // 1. Prepare History (Existing Logic)
          const currentHistoryItem = { date: mData.last_sample, status: mData.status };
          const inboundHistory = Array.isArray(mData.history) && mData.history.length > 0 
            ? mData.history 
            : [currentHistoryItem];

          // 2. Prepare Conversation Logic (Existing Logic)
          const conversationList = [];
          const uniqueTracker = new Set();

          // Helper to extract messages
          const extract_messages = (raw_text, role, default_date) => {
            if (!raw_text) return;
            const lines = raw_text.split('\n');
            
            for (const line of lines) {
              const clean = line.trim(); 
              if (!clean) continue;
              
              let msg_date_str = default_date || "1970-01-01 00:00";
              let msg_text = clean;

              // Regex matches: [DD/MM/YYYY HH:MM] Name: Message
              const match = clean.match(/^\[(.*?)\]\s*(.*)/);

              if (match) {
                const [_, datePart, textPart] = match;
                msg_text = textPart;
                try {
                    // Convert DD/MM/YYYY HH:MM to comparable format
                    const [dPart, tPart] = datePart.split(' ');
                    const [day, month, year] = dPart.split('/');
                    msg_date_str = `${year}-${month}-${day} ${tPart || '00:00'}`;
                } catch (e) {
                    msg_date_str = datePart; 
                }
              }

              const uniqueKey = `${msg_date_str}|${role}|${msg_text}`;
              if (!uniqueTracker.has(uniqueKey)) {
                uniqueTracker.add(uniqueKey);
                conversationList.push({ date: msg_date_str, role: role, message: msg_text });
              }
            }
          };

          // 3. Extract from all sources
          const officerText = mData.officer_remarks || (mData.remarks && mData.remarks.officer);
          const officeText = mData.office_remarks || (mData.remarks && mData.remarks.office);
          
          extract_messages(officerText, "Vessel", mData.last_sample);
          extract_messages(officeText, "Office", mData.last_sample);
          extract_messages(mData.status_change_log, "System", mData.last_sample);

          // Sort by Date
          conversationList.sort((a, b) => a.date.localeCompare(b.date));

          // ------------------------------------------------------------------
          // 🔥 NEW LOGIC START: Extract Previous Status from Change Log
          // ------------------------------------------------------------------
          let previousStatus = null;
          if (mData.status_change_log) {
            // Regex to find patterns like "Changed status from Critical to Normal"
            // We use matchAll to find all occurrences, then take the last one (latest change)
            const matches = [...mData.status_change_log.matchAll(/from\s+(\w+)\s+to\s+(\w+)/gi)];
            
            if (matches.length > 0) {
                const lastMatch = matches[matches.length - 1];
                const oldVal = lastMatch[1]; // e.g. Critical
                const newVal = lastMatch[2]; // e.g. Normal
                
                // Only mark it if they are actually different
                if (oldVal && newVal && oldVal.toLowerCase() !== newVal.toLowerCase()) {
                    previousStatus = oldVal;
                }
            }
          }
          // ------------------------------------------------------------------
          // 🔥 NEW LOGIC END
          // ------------------------------------------------------------------

          // 4. Merge/Create Entry
          const entryData = {
            ...mData,
            raw_machinery_name: rawName,
            conversation: conversationList,
            report_url: mData.report_url,
            previous_status: previousStatus // <--- Added here
          };

          if (rows[vessel][cleanName]) {
            const existingEntry = rows[vessel][cleanName];
            const mergedHistory = [...(existingEntry.history || []), ...inboundHistory];
            // Merge existing conversation with new extracted ones
            const mergedConversation = [...(existingEntry.conversation || []), ...conversationList]
                .sort((a,b) => a.date.localeCompare(b.date));

            const existingDate = new Date(existingEntry.last_sample?.replace(/-/g, "/"));
            const newDate = new Date(mData.last_sample?.replace(/-/g, "/"));

            if (newDate >= existingDate) {
              rows[vessel][cleanName] = { ...entryData, history: mergedHistory, conversation: mergedConversation };
            } else {
              rows[vessel][cleanName].history = mergedHistory;
              rows[vessel][cleanName].conversation = mergedConversation;
            }
          } else {
            rows[vessel][cleanName] = { ...entryData, history: inboundHistory };
          }
        });
      }
    });

    setNormalizedTable({ headers: Array.from(headers).sort(), rows: rows });
  };
  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiService.getLuboilFleetOverview();
      
      // 1. Store the Matrix Data directly
      setMatrixData(res);
      
      // 2. Store the Master Column List from Backend
      setTableColumns(res.columns || []); 
      setColumnLabels(res.column_labels || {});
      processTableData(res); 
      // 3. Calculate Stats (using the new logic below)
      calculateMachineryStats(res);
    } catch (err) {
      console.error("Failed to load luboil data", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploading(true);
    try {
      // ONLY CALL THIS ONE
      // It parses the data AND uploads to Azure 'raw' folder
      await apiService.uploadLuboilReport(file);

      // REMOVED: await apiService.uploadGeneratedReportPDF(formData); 
      // You don't need a duplicate copy in 'history' if 'raw' already has it.

      alert("✅ Report Uploaded & Processed!");
      loadData(); 
    } catch (error) {
      console.error(error);
      alert("❌ Upload Failed: " + error.message);
    } finally {
      setUploading(false);
      e.target.value = null; 
    }
  };

  // Helper for Status Icons/Colors
  const getStatusBadge = (status) => {
    const s = status.toLowerCase();
    if (s === "normal")
      return (
        <span className="status-badge status-success">
          <CheckCircle size={14} /> Normal
        </span>
      );
    if (s === "warning" || s === "attention")
      return (
        <span className="status-badge status-warning">
          <AlertTriangle size={14} /> Warning
        </span>
      );
    if (s === "critical" || s === "action")
      return (
        <span className="status-badge status-error">
          <AlertCircle size={14} /> Critical
        </span>
      );
    return <span className="status-badge status-default">{status}</span>;
  };
  // 1. Add this state for counters
  const [stats, setStats] = useState({ normal: 0, warning: 0, critical: 0 });

  // 2. Add this calculation function
  const calculateFleetStats = (data) => {
    if (!data || !data.data) return;
    let normal = 0,
      warning = 0,
      critical = 0;
    const today = new Date();

    Object.values(data.data).forEach((vessel) => {
      const dates = Object.values(vessel.machineries)
        .map((m) => m.last_sample)
        .filter((d) => d && d !== "-" && d !== "N/A")
        .map((d) => new Date(d.replace(/-/g, "/")));

      if (dates.length > 0) {
        const latestDate = new Date(Math.max(...dates));
        const diffTime = Math.abs(today - latestDate);
        const daysElapsed = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        if (daysElapsed <= 60) normal++;
        else if (daysElapsed > 60 && daysElapsed <= 90) warning++;
        else critical++;
      } else {
        critical++;
      }
    });
    setStats({ normal, warning, critical });
  };

  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const totalEquipment =
    machineryStats.normal + machineryStats.warning + machineryStats.critical;
  const getPercentage = (value) => {
    return totalEquipment > 0 ? (value / totalEquipment) * 100 : 0;
  };
  // Helper to get color code based on status string
  const getStatusColor = (status) => {
    const s = status ? status.toLowerCase() : "";
    if (s === "normal") return "#22c55e"; // Green
    if (s === "warning" || s === "attention") return "#eab308"; // Yellow
    if (s === "critical" || s === "action") return "#ef4444"; // Red
    return "#cbd5e1"; // Grey (No Data)
  };
  const filterDistinctReports = (history) => {
    if (!history || !Array.isArray(history)) return [];

    // Sort Descending (Newest -> Oldest)
    // We simply sort and return all history items without filtering by day interval
    const sorted = [...history].sort((a, b) => {
        // Handle both date formats if necessary
        const dateA = new Date(a.date || a.sample_date);
        const dateB = new Date(b.date || b.sample_date);
        return dateB - dateA;
    });

    return sorted;
  };
  const getStatusLightColor = (status) => {
    const s = status ? status.toLowerCase() : "";
    if (s === "critical" || s === "action") return "#ef4444"; // Light Red
    if (s === "warning" || s === "attention") return "#eab308"; // Light Yellow
    if (s === "normal") return "#dcfce7"; // Light Green
    return "transparent";
  };
  // --- REPLACE YOUR EXISTING StatusDots WITH THIS ---
  const StatusDots = ({ history, hasLatestRemarks, previousStatus }) => {
    const safeHistory = history && Array.isArray(history) ? history : [];
    
    // 1. Filter: Newest -> Oldest
    const distinctHistory = filterDistinctReports(safeHistory);

    // 2. Slice top 3 (Newest, Older, Oldest)
    const displaySamples = distinctHistory.slice(0, 3);

    // 3. Fill empty slots
    while (displaySamples.length < 3) {
      displaySamples.push(null);
    }

    return (
      <div
        style={{
          display: "flex",
          gap: "6px",
          justifyContent: "center",
          alignItems: "center",
          height: "24px" 
        }}
      >
        {displaySamples.map((sample, index) => {
          // Latest is the first one (Left-most)
          const isLatest = index === 0; 
          
          const statusLower = sample?.status ? sample.status.toLowerCase() : "";
          let color = "#cbd5e1"; // Default Grey
          
          if (statusLower === "normal") color = "#22c55e"; 
          else if (statusLower === "warning" || statusLower === "attention") color = "#eab308"; 
          else if (statusLower === "critical" || statusLower === "action") color = "#ef4444"; 

          // 🔥 NEW: Calculate Background color if there is a previous status
          let bgColor = "transparent";
          if (isLatest && previousStatus) {
            bgColor = getStatusLightColor(previousStatus);
          }

          let dotTooltip = sample
            ? `Date: ${sample.date || sample.sample_date}\nStatus: ${sample.status}`
            : "No Data";

          // Add note about override to tooltip
          if (isLatest && previousStatus) {
            dotTooltip += `\n⚠️ Status changed from: ${previousStatus}`;
          }

          // --- GRID BUTTON (For Latest with Notes OR Status Change) ---
          // 🔥 CHANGED: Shows if remarks exist OR if status was changed manually
          if (isLatest && (hasLatestRemarks || previousStatus)) {
            return (
              <div 
                key={index}
                title={dotTooltip + "\n📝 Contains Notes/Changes"}
                style={{ 
                    cursor: 'pointer',
                    display: 'flex', 
                    alignItems: 'center',
                    transition: 'transform 0.1s',
                }}
                onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.2)"}
                onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
              >
                {/* 
                   Pass bgColor to the icon. 
                   Stroke = Current Status. 
                   Background = Previous Status. 
                */}
                <GridStatusIcon color={color} bgColor={bgColor} size={18} />
              </div>
            );
          }

          // --- STANDARD DOTS ---
          return (
            <div
              key={index}
              title={dotTooltip}
              style={{
                width: "12px",   // Fixed size for all
                height: "12px",  // Fixed size for all
                borderRadius: "50%",
                backgroundColor: sample ? color : "#e2e8f0",
                border: "1px solid #e2e8f0",
                opacity: sample ? 1 : 0.4,
                boxShadow: isLatest ? "0 0 2px rgba(0,0,0,0.2)" : "none",
                cursor: "help",
              }}
            />
          );
        })}
      </div>
    );
  };
  const handleVesselClick = async (vesselName, imoNumber) => {
    if (!imoNumber) return alert("IMO Number not found.");

    // Close if clicking the same vessel again
    if (selectedVesselName === vesselName) {
      setSelectedVesselName(null);
      setVesselReports([]);
      return;
    }

    setSelectedVesselName(vesselName);
    setLoadingReports(true);
    setVesselReports([]); // Reset previous data

    try {
      // Calls the new backend endpoint: /api/luboil/reports/{imo}
      const res = await apiService.getLuboilReports(imoNumber);
      setVesselReports(res || []);
    } catch (error) {
      console.error("Failed to fetch reports:", error);
    } finally {
      setLoadingReports(false);
    }
  };

  return (
    <div className="dashboard-container-enhanced">
      {/* <PerformanceNav /> */}

      <div
        className="section-header-enhanced"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <h1 className="section-title-main">Lube Oil Analysis Overview</h1>
          <p className="section-subtitle">
            Fleet-wide lubrication health & sampling schedule
          </p>
        </div>

        {/* Upload Button Area */}
        <div style={{ position: "relative" }}>
          <input
            type="file"
            accept=".pdf"
            id="luboil-upload"
            style={{ display: "none" }}
            onChange={handleFileUpload}
          />
          <Button
            className="nav-pill-btn active-nav-btn"
            style={{ backgroundColor: "#2563eb", color: "white" }}
            onClick={() => document.getElementById("luboil-upload").click()}
            disabled={uploading}
          >
            <Upload size={18} style={{ marginRight: "8px" }} />
            {uploading ? "Processing..." : "Upload Report (PDF)"}
          </Button>
        </div>
      </div>
      {/* Stats Grid with Collapsible Header */}
      <Card
        className="enhanced-card"
        style={{
          marginBottom: "24px",
          border: "1px solid #e2e8f0",
          boxShadow: "0 2px 4px rgba(0,0,0,0.05)",
        }}
      >
        {/* HEADER - Forces Row Layout (Text Left, Chevron Right) */}
        <CardHeader
          onClick={() => setIsStatsOpen(!isStatsOpen)}
          style={{
            display: "flex",
            flexDirection: "row" /* <--- THIS FIXES THE ALIGNMENT */,
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            padding: "20px",
            cursor: "pointer",
            backgroundColor: "white",
            borderBottom: isStatsOpen ? "1px solid #f1f5f9" : "none",
            borderTopLeftRadius: "8px",
            borderTopRightRadius: "8px",
            transition: "background-color 0.2s",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.backgroundColor = "#f8fafc")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.backgroundColor = "white")
          }
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            {/* Icon Box */}
            <div
              style={{
                backgroundColor: "#64748b",
                borderRadius: "8px",
                width: "48px",
                height: "48px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Clock size={24} color="white" />
            </div>

            {/* Title & Subtitle */}
            <div style={{ textAlign: "left" }}>
              <CardTitle
                style={{
                  fontSize: "1.1rem",
                  color: "#0f172a",
                  marginBottom: "4px",
                  lineHeight: "1.2",
                }}
              >
                Report Status - Days Elapsed
              </CardTitle>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "#64748b" }}>
                Time since last report & 12-Month Alert History
              </p>
            </div>
          </div>

          {/* Chevron Icon - Pushed to the right */}
          <div style={{ color: "#64748b" }}>
            {isStatsOpen ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </div>
        </CardHeader>

        {/* CONTENT - The Stats Grid */}
        {isStatsOpen && (
          <CardContent
            style={{ padding: "20px", animation: "fadeIn 0.3s ease-in-out" }}
          >
            <div
              className="luboil-stats-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "16px",
              }}
            >
              {/* Green Card */}
              <div
                className="stat-card"
                style={{
                  backgroundColor: "white",
                  padding: "20px",
                  borderRadius: "8px",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
                  display: "flex",
                  alignItems: "center",
                  gap: "16px",
                  borderLeft: "5px solid #22c55e",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#dcfce7",
                    padding: "10px",
                    borderRadius: "8px",
                    color: "#16a34a",
                  }}
                >
                  <CheckCircle size={24} />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: "1.5rem",
                      fontWeight: "bold",
                      lineHeight: "1",
                      color: "#0f172a",
                    }}
                  >
                    {stats.normal}
                  </div>
                  <div
                    style={{
                      fontWeight: "600",
                      color: "#334155",
                      marginTop: "4px",
                    }}
                  >
                    Normal
                  </div>
                  {/* <div
                    style={{
                      fontSize: "0.85rem",
                      color: "#94a3b8",
                      marginTop: "2px",
                    }}
                  >
                    Report within 60 days
                  </div> */}
                </div>
              </div>

              {/* Yellow Card */}
              <div
                className="stat-card"
                style={{
                  backgroundColor: "white",
                  padding: "20px",
                  borderRadius: "8px",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
                  display: "flex",
                  alignItems: "center",
                  gap: "16px",
                  borderLeft: "5px solid #eab308",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#fef9c3",
                    padding: "10px",
                    borderRadius: "8px",
                    color: "#ca8a04",
                  }}
                >
                  <Clock size={24} />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: "1.5rem",
                      fontWeight: "bold",
                      lineHeight: "1",
                      color: "#0f172a",
                    }}
                  >
                    {stats.warning}
                  </div>
                  <div
                    style={{
                      fontWeight: "600",
                      color: "#334155",
                      marginTop: "4px",
                    }}
                  >
                    Action Required
                  </div>
                  {/* <div
                    style={{
                      fontSize: "0.85rem",
                      color: "#94a3b8",
                      marginTop: "2px",
                    }}
                  >
                    Elapsed 60-90 days
                  </div> */}
                </div>
              </div>

              {/* Red Card */}
              <div
                className="stat-card"
                style={{
                  backgroundColor: "white",
                  padding: "20px",
                  borderRadius: "8px",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
                  display: "flex",
                  alignItems: "center",
                  gap: "16px",
                  borderLeft: "5px solid #ef4444",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#fee2e2",
                    padding: "10px",
                    borderRadius: "8px",
                    color: "#dc2626",
                  }}
                >
                  <AlertOctagon size={24} />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: "1.5rem",
                      fontWeight: "bold",
                      lineHeight: "1",
                      color: "#0f172a",
                    }}
                  >
                    {stats.critical}
                  </div>
                  <div
                    style={{
                      fontWeight: "600",
                      color: "#334155",
                      marginTop: "4px",
                    }}
                  >
                    Critical
                  </div>
                  {/* <div
                    style={{
                      fontSize: "0.85rem",
                      color: "#94a3b8",
                      marginTop: "2px",
                    }}
                  >
                    Elapsed &gt; 90 days
                  </div> */}
                </div>
              </div>
            </div>
          </CardContent>
        )}
      </Card>
      <Card
        className="enhanced-card"
        style={{
          marginBottom: "24px",
          border: "1px solid #e2e8f0",
          boxShadow: "0 2px 4px rgba(0,0,0,0.05)",
        }}
      >
        {/* HEADER */}
        <CardHeader
          onClick={() => setIsMachineryStatsOpen(!isMachineryStatsOpen)}
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            padding: "20px",
            cursor: "pointer",
            backgroundColor: "white",
            borderBottom: isMachineryStatsOpen ? "1px solid #f1f5f9" : "none",
            borderTopLeftRadius: "8px",
            borderTopRightRadius: "8px",
            transition: "background-color 0.2s",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.backgroundColor = "#f8fafc")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.backgroundColor = "white")
          }
        >
          {/* Left Side: Icon & Title */}
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                backgroundColor: "#64748b",
                borderRadius: "8px",
                width: "48px",
                height: "48px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Activity size={24} color="white" />
            </div>
            <div style={{ textAlign: "left" }}>
              <CardTitle
                style={{
                  fontSize: "1.1rem",
                  color: "#0f172a",
                  marginBottom: "4px",
                  lineHeight: "1.2",
                }}
              >
                Machinery Status - Days Elapsed
              </CardTitle>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "#64748b" }}>
                Individual Equipment Health & Age
              </p>
            </div>
          </div>

          {/* Right Side: Total Count & Chevron */}
          <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
            <div style={{ textAlign: "right" }}>
              <span
                style={{
                  fontSize: "0.85rem",
                  color: "#64748b",
                  marginRight: "8px",
                }}
              >
                Total Equipment:
              </span>
              <span
                style={{
                  fontSize: "1.2rem",
                  fontWeight: "bold",
                  color: "#0f172a",
                }}
              >
                {totalEquipment}
              </span>
            </div>
            <div style={{ color: "#64748b" }}>
              <ChevronDown
                size={20}
                style={{
                  transform: isMachineryStatsOpen
                    ? "rotate(180deg)"
                    : "rotate(0deg)",
                  transition: "transform 0.3s ease-in-out",
                }}
              />
            </div>
          </div>
        </CardHeader>

        {/* CONTENT - Rows Layout */}
        {isMachineryStatsOpen && (
          <CardContent
            style={{
              padding: "20px",
              animation: "fadeIn 0.3s ease-in-out",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
            }}
          >
            {/* 1. Normal Row */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "16px",
                border: "1px solid #f1f5f9",
                borderRadius: "12px",
                backgroundColor: "white",
              }}
            >
              {/* Icon */}
              <div
                style={{
                  width: "50px",
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#dcfce7",
                    padding: "8px",
                    borderRadius: "20%",
                    color: "#16a34a",
                  }}
                >
                  <CheckCircle size={20} />
                </div>
              </div>

              {/* Text */}
              <div style={{ width: "150px", paddingLeft: "12px" }}>
                <div style={{ fontWeight: "600", color: "#334155" }}>
                  Normal
                </div>
                {/* <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  &lt; 60 Days
                </div> */}
              </div>

              {/* Progress Bar */}
              <div
                style={{
                  flex: 1,
                  height: "12px",
                  backgroundColor: "#f1f5f9",
                  borderRadius: "6px",
                  margin: "0 24px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${getPercentage(machineryStats.normal)}%`,
                    height: "100%",
                    backgroundColor: "#22c55e",
                    borderRadius: "6px",
                    transition: "width 0.5s ease-in-out",
                  }}
                ></div>
              </div>

              {/* Count */}
              <div style={{ width: "100px", textAlign: "right" }}>
                <span
                  style={{
                    fontSize: "1.2rem",
                    fontWeight: "bold",
                    color: "#0f172a",
                  }}
                >
                  {machineryStats.normal}
                </span>
                <span
                  style={{
                    fontSize: "0.8rem",
                    color: "#64748b",
                    marginLeft: "6px",
                  }}
                >
                  equipment
                </span>
              </div>
            </div>

            {/* 2. Action Required Row */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "16px",
                border: "1px solid #f1f5f9",
                borderRadius: "12px",
                backgroundColor: "white",
              }}
            >
              <div
                style={{
                  width: "50px",
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#fef9c3",
                    padding: "8px",
                    borderRadius: "20%",
                    color: "#ca8a04",
                  }}
                >
                  <Clock size={20} />
                </div>
              </div>

              <div style={{ width: "150px", paddingLeft: "12px" }}>
                <div style={{ fontWeight: "600", color: "#334155" }}>
                  Action Required
                </div>
                {/* <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  60-90 Days
                </div> */}
              </div>

              <div
                style={{
                  flex: 1,
                  height: "12px",
                  backgroundColor: "#f1f5f9",
                  borderRadius: "6px",
                  margin: "0 24px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${getPercentage(machineryStats.warning)}%`,
                    height: "100%",
                    backgroundColor: "#eab308",
                    borderRadius: "6px",
                    transition: "width 0.5s ease-in-out",
                  }}
                ></div>
              </div>

              <div style={{ width: "100px", textAlign: "right" }}>
                <span
                  style={{
                    fontSize: "1.2rem",
                    fontWeight: "bold",
                    color: "#0f172a",
                  }}
                >
                  {machineryStats.warning}
                </span>
                <span
                  style={{
                    fontSize: "0.8rem",
                    color: "#64748b",
                    marginLeft: "6px",
                  }}
                >
                  equipment
                </span>
              </div>
            </div>

            {/* 3. Critical Row */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "16px",
                border: "1px solid #f1f5f9",
                borderRadius: "12px",
                backgroundColor: "white",
              }}
            >
              <div
                style={{
                  width: "50px",
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#fee2e2",
                    padding: "8px",
                    borderRadius: "20%",
                    color: "#dc2626",
                  }}
                >
                  <AlertOctagon size={20} />
                </div>
              </div>

              <div style={{ width: "150px", paddingLeft: "12px" }}>
                <div style={{ fontWeight: "600", color: "#334155" }}>
                  Critical
                </div>
                {/* <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                  &gt; 90 Days
                </div> */}
              </div>

              <div
                style={{
                  flex: 1,
                  height: "12px",
                  backgroundColor: "#f1f5f9",
                  borderRadius: "6px",
                  margin: "0 24px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${getPercentage(machineryStats.critical)}%`,
                    height: "100%",
                    backgroundColor: "#ef4444",
                    borderRadius: "6px",
                    transition: "width 0.5s ease-in-out",
                  }}
                ></div>
              </div>

              <div style={{ width: "100px", textAlign: "right" }}>
                <span
                  style={{
                    fontSize: "1.2rem",
                    fontWeight: "bold",
                    color: "#0f172a",
                  }}
                >
                  {machineryStats.critical}
                </span>
                <span
                  style={{
                    fontSize: "0.8rem",
                    color: "#64748b",
                    marginLeft: "6px",
                  }}
                >
                  equipment
                </span>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* Main Matrix Table */}
      {/* Main Matrix Table */}
      <Card 
        className="enhanced-card" 
        style={{ 
          border: "1px solid #e2e8f0", 
          boxShadow: "0 2px 4px rgba(0,0,0,0.05)" 
        }}
      >
        {/* NEW HEADER FOR TABLE */}
        <CardHeader
          onClick={() => setIsTableOpen(!isTableOpen)}
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            padding: "20px",
            cursor: "pointer",
            backgroundColor: "white",
            borderBottom: isTableOpen ? "1px solid #f1f5f9" : "none",
            borderTopLeftRadius: "8px",
            borderTopRightRadius: "8px",
            transition: "background-color 0.2s",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#f8fafc")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "white")}
        >
           <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div style={{ backgroundColor: "#64748b", borderRadius: "8px", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Droplet size={24} color="white" />
            </div>
            <div style={{ textAlign: "left" }}>
              <CardTitle style={{ fontSize: "1.1rem", color: "#0f172a", marginBottom: "4px", lineHeight: "1.2" }}>
                Fleet Analysis Matrix
              </CardTitle>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "#64748b" }}>
                Breakdown by Vessel & Machinery
              </p>
            </div>
          </div>
          <div style={{ color: "#64748b" }}>
            <ChevronDown 
              size={20} 
              style={{ 
                transform: isTableOpen ? "rotate(180deg)" : "rotate(0deg)", 
                transition: "transform 0.3s ease-in-out" 
              }} 
            />
          </div>
        </CardHeader>

        {/* CONDITIONALLY RENDER CONTENT */}
        {isTableOpen && (
          <CardContent style={{ overflowX: "auto", padding: "0" }}>
            {loading ? (
              <div className="loading-state-enhanced">
                <div className="loading-spinner"></div>
              </div>
            ) : matrixData && matrixData.data ? (
              <table
                className="vessel-table-enhanced"
                style={{ width: "100%", borderCollapse: "collapse" }}
              >
                <thead>
                  <tr>
                    <th 
                      className="sticky-col" 
                      style={{ 
                        position: "sticky", 
                        left: 0, 
                        // 🔥 FIX 1: High Z-Index keeps it on top
                        zIndex: 50, 
                        // 🔥 FIX 2: Solid Background Color (Not Transparent)
                        backgroundColor: "#f8fafc", 
                        
                        borderRight: "1px solid #e2e8f0", 
                        textAlign: "left",
                        padding: "12px",
                        minWidth: "220px",
                        width: "220px",
                        boxShadow: "2px 0 5px -2px rgba(0,0,0,0.1)" // Optional: Adds a subtle shadow separator
                      }}
                    >
                      VESSEL NAME
                    </th>

                    {/* Map through the FIXED master list from API */}
                    {tableColumns.map((colCode) => (
                      <th key={colCode} style={{ minWidth: "100px", fontSize: "0.75rem", textAlign: "center" }}>
                        {columnLabels[colCode] || colCode}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(normalizedTable.rows).map(([vesselName, rowData]) => {
                    
                    // ----------------------------------------------------------------
                    // 🔥 1. CALCULATE ROW STATUS (Using Days Elapsed Logic)
                    // ----------------------------------------------------------------
                    let rowStatus = "Normal"; 
                    const today = new Date();
                    
                    // FIX 1: Access rowData directly (it is already the machineries object)
                    Object.values(rowData).forEach((cell) => {
                        if (!cell.is_configured || !cell.has_report || !cell.last_sample) return;

                        // Get Interval
                        const interval = (typeof cell.interval === 'number' && cell.interval > 0) ? cell.interval : 3;
                        const sampleDate = new Date(cell.last_sample);
                        
                        // Calculate Days Elapsed
                        const diffTime = today - sampleDate;
                        const daysElapsed = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                        // Define Thresholds (e.g., 3mo -> 90/60, 6mo -> 180/150)
                        const limitDays = interval * 30;      
                        const warningStart = limitDays - 30;  

                        // Logic: Critical > Warning > Normal
                        if (daysElapsed > limitDays) {
                            rowStatus = "Critical";
                        } else if (daysElapsed >= warningStart && rowStatus !== "Critical") {
                            rowStatus = "Warning";
                        }
                    });

                    // ----------------------------------------------------------------
                    // 🔥 2. DETERMINE COLORS BASED ON ROW STATUS
                    // ----------------------------------------------------------------
                    let nameBg = "white";
                    let nameText = "#0f172a"; // Default Dark Blue
                    let borderLeftColor = "transparent";

                    if (rowStatus === "Critical") {
                        nameBg = "#fee2e2"; // Light Red
                        nameText = "#991b1b"; // Dark Red
                        borderLeftColor = "#ef4444"; // Solid Red Stripe
                    } else if (rowStatus === "Warning") {
                        nameBg = "#fef9c3"; // Light Yellow
                        nameText = "#854d0e"; // Dark Yellow
                        borderLeftColor = "#eab308"; // Solid Yellow Stripe
                    }

                    // FIX 2: Get IMO from the original matrixData because rowData doesn't have it anymore
                    const vesselImo = matrixData?.data?.[vesselName]?.imo;

                    return (
                      <tr key={vesselName}>
                        {/* Vessel Name Column with DYNAMIC STATUS COLOR */}
                        <td 
                          className="sticky-col" 
                          onClick={() => handleVesselClick(vesselName, vesselImo)}
                          style={{ 
                            position: "sticky",
                            left: 0,
                            zIndex: 40,
                            backgroundColor: nameBg, 
                            color: nameText,
                            borderLeft: `0px solid ${borderLeftColor}`, 
                            borderRight: "1px solid #e2e8f0", 
                            borderBottom: "1px solid #e2e8f0",
                            cursor: "pointer", 
                            fontWeight: "bold",
                            padding: "12px",
                            minWidth: "220px",
                            width: "220px",
                            boxShadow: "2px 0 5px -2px rgba(0,0,0,0.1)"
                          }}
                        >
                            {vesselName}
                        </td>

                        {/* Machinery Columns */}
                        {tableColumns.map((colCode) => {
                            // FIX 3: Access cell directly from rowData
                            const cell = rowData[colCode];
                            
                            // --- CONDITION 1: N/A ---
                            if (!cell || !cell.is_configured) {
                                return <td key={colCode} style={{backgroundColor: "#f8fafc", color: "#cbd5e1", textAlign: "center", backgroundImage: "radial-gradient(#e2e8f0 1px, transparent 1px)", backgroundSize: "4px 4px"}}><span style={{fontSize: "0.65rem", fontStyle: "italic", opacity: 0.7}}>N/A</span></td>;
                            }
                            // --- CONDITION 2: MISSING ---
                            if (!cell.has_report) {
                                return <td key={colCode} style={{backgroundColor: "#fee2e2", textAlign: "center", border: "1px dashed #ef4444"}}><div style={{color: "#991b1b", fontSize: "0.7rem", fontWeight: "bold"}}>MISSING</div></td>;
                            }

                            // --- CONDITION 3: ACTIVE ---
                            const interval = (typeof cell.interval === 'number' && cell.interval > 0) ? cell.interval : 3;
                            const sampleDate = new Date(cell.last_sample);
                            
                            // Calculate Due Date for Display Text Only
                            const dueDate = new Date(sampleDate);
                            dueDate.setMonth(dueDate.getMonth() + interval);
                            const formattedDue = dueDate.toLocaleDateString("en-GB", { day: '2-digit', month: 'short', year: '2-digit'});
                            
                            // 🔥 Calculate Status Color based on Days Elapsed
                            const diffTime = today - sampleDate;
                            const daysElapsed = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                            
                            const limitDays = interval * 30;      // e.g. 180 days
                            const warningStart = limitDays - 30;  // e.g. 150 days

                            let badgeBg = "#dcfce7"; let badgeText = "#166534"; // Default Green
                            
                            if (daysElapsed > limitDays) { 
                                // Critical (> 180 days)
                                badgeBg = "#fee2e2"; badgeText = "#991b1b"; 
                            } 
                            else if (daysElapsed >= warningStart) { 
                                // Warning (150 - 180 days)
                                badgeBg = "#fef9c3"; badgeText = "#854d0e"; 
                            }

                            const hasRemarks = (cell.officer_remarks || cell.office_remarks);
                            const isNormal = cell.status && cell.status.toLowerCase() === "normal";

                            return (
                              <td 
                                key={colCode} 
                                onClick={() => { 
                                  // 1. Prevent opening for Normal status
                                  if (isNormal) return;

                                  // 2. Check if there is existing history/remarks
                                  const hasPriorCommunication = 
                                    (cell.conversation && cell.conversation.length > 0) || 
                                    (cell.officer_remarks && cell.officer_remarks.trim().length > 0) || 
                                    (cell.office_remarks && cell.office_remarks.trim().length > 0);

                                  // 3. Set the default view mode based on history
                                  if (hasPriorCommunication) {
                                    setRightPanelMode("history");
                                    setShowHistory(true); // Ensures scroll to bottom
                                  } else {
                                    setRightPanelMode("report");
                                  }

                                  // 4. Open Modal
                                  setSelectedCell({ vessel: vesselName, machinery: cell.raw_machinery_name, data: cell }); 
                                  setIsModalOpen(true); 
                                }}
                                style={{ 
                                    textAlign: "center", 
                                    cursor: isNormal ? "default" : "pointer", // Show default cursor if Normal
                                    transition: "0.2s" 
                                }}
                                className={isNormal ? "" : "hover:bg-slate-50"}
                              >
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                    <StatusDots 
                                        history={cell.history} 
                                        hasLatestRemarks={hasRemarks} 
                                        previousStatus={cell.previous_status} 
                                    />
                                    <span style={{ backgroundColor: badgeBg, color: badgeText, fontSize: "0.65rem", padding: "2px 6px", borderRadius: "4px", fontWeight: "600", whiteSpace: "nowrap" }}>Due: {formattedDue}</span>
                                </div>
                              </td>
                            );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div
                style={{ padding: "40px", textAlign: "center", color: "#94a3b8" }}
              >
                No Lube Oil data available. Upload a report to begin.
              </div>
            )}
          </CardContent>
        )}
      </Card>
      {selectedVesselName && (
        <Card 
            ref={reportsSectionRef}
            className="enhanced-card" 
            style={{ marginTop: "24px", border: "1px solid #e2e8f0", animation: "fadeIn 0.4s ease-out" }}
        >
            <CardHeader 
                style={{ 
                    display: "flex", 
                    flexDirection: "row",            // Force row layout
                    justifyContent: "space-between", // Push items to edges (Left vs Right)
                    alignItems: "center", 
                    backgroundColor: "#f8fafc", 
                    borderBottom: "1px solid #e2e8f0",
                    padding: "20px"                  // Match padding of other cards
                }}
            >
                {/* Left Side: Icon & Text Container */}
                <div style={{ display: "flex", alignItems: "center", gap: "16px", textAlign: "left" }}>
                    <div style={{ 
                        backgroundColor: "#3b82f6", 
                        borderRadius: "8px", 
                        width: "48px",               // Match size of other card icons (48px)
                        height: "48px", 
                        display: "flex", 
                        alignItems: "center", 
                        justifyContent: "center",
                        flexShrink: 0 
                    }}>
                        <FileText size={24} color="white" />
                    </div>
                    <div>
                        <CardTitle style={{ fontSize: "1.1rem", color: "#0f172a", marginBottom: "4px", lineHeight: "1.2" }}>
                            {selectedVesselName} - Report History
                        </CardTitle>
                        <p style={{ margin: 0, fontSize: "0.9rem", color: "#64748b" }}>
                            Raw PDF Reports available for download/preview
                        </p>
                    </div>
                </div>

                {/* Right Side: Close Button */}
                <Button 
                    onClick={() => { setSelectedVesselName(null); setVesselReports([]); }} 
                    style={{ 
                        backgroundColor: "transparent", 
                        color: "#64748b", 
                        padding: "8px", 
                        height: "auto",
                        minWidth: "auto" 
                    }}
                >
                    <X size={20} />
                </Button>
            </CardHeader>
            <CardContent style={{ padding: "0", maxHeight: "400px", overflowY: "auto" }}>
                {loadingReports ? (
                    <div className="loading-state-enhanced"><div className="loading-spinner"></div></div>
                ) : vesselReports.length > 0 ? (
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead style={{ position: "sticky", top: 0, backgroundColor: "#f1f5f9", zIndex: 1 }}>
                            <tr>
                                <th style={{ padding: "12px 24px", textAlign: "left", fontSize: "0.8rem", color: "#64748b" }}>Date</th>
                                {/* <th style={{ padding: "12px 24px", textAlign: "left", fontSize: "0.8rem", color: "#64748b" }}>File Name</th> */}
                                {/* <th style={{ padding: "12px 24px", textAlign: "left", fontSize: "0.8rem", color: "#64748b" }}>Machinery</th> */}
                                <th style={{ padding: "12px 24px", textAlign: "left", fontSize: "0.8rem", color: "#64748b" }}>luboil Report</th>
                            </tr>
                        </thead>
                        <tbody>
                            {vesselReports.map((report, idx) => (
                                <tr key={idx} style={{ borderBottom: "1px solid #f1f5f9" }}>
                                    <td style={{ padding: "12px 24px", fontSize: "0.9rem", color: "#334155" }}>{report.sample_date || "N/A"}</td>
                                    {/* <td style={{ padding: "12px 24px", fontSize: "0.9rem", color: "#334155" }}>{report.file_name}</td> */}
                                    {/* <td style={{ padding: "12px 24px", fontSize: "0.9rem", color: "#64748b" }}>{report.machinery_name}</td> */}
                                    <td style={{ padding: "12px 24px", textAlign: "left" }}>
                                        {/* Use report.report_url (if from DB) or construct blob URL if needed */}
                                        <Button 
                                            onClick={() => window.open(report.report_url || report.url, "_blank")}
                                            disabled={!report.report_url && !report.url}
                                            style={{ backgroundColor: "white", border: "1px solid #cbd5e1", color: "#2563eb", padding: "6px 12px", fontSize: "0.8rem", borderRadius: "6px", display: "inline-flex", gap: "6px", alignItems: "center" }}
                                        >
                                            <Eye size={14} /> Preview
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : (
                    <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8" }}>No reports found.</div>
                )}
            </CardContent>
        </Card>
      )}
      {/* ----------------- MODAL START ----------------- */}
      {isModalOpen && selectedCell && (
              <div
                style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: "rgba(15, 23, 42, 0.65)",
                  backdropFilter: "blur(4px)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  zIndex: 9999,
                  padding: "20px",
                }}
              >
                <div
                  style={{
                    backgroundColor: "white",
                    // 🔥 UPDATED: Use fixed width/height for "Full Container" effect
                    width: "95vw",
                    maxWidth: "1600px",
                    height: "80vh",
                    display: "flex",
                    flexDirection: "column",
                    borderRadius: "12px",
                    overflow: "hidden",
                    boxShadow: "0 25px 50px -12px rgba(0,0,0,0.25)",
                  }}
                >
                  {/* Modal Header */}
                  <div
                    style={{
                      padding: "20px 24px",
                      backgroundColor: "#fff",
                      borderBottom: "1px solid #e2e8f0",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0, fontSize: "1.1rem", color: "#0f172a", fontWeight: "700" }}>
                        {selectedCell.vessel}
                      </h3>
                      <p style={{ margin: "4px 0 0 0", fontSize: "0.85rem", color: "#64748b" }}>
                        {selectedCell.machinery} - Report Update
                      </p>
                    </div>
      
                    {/* Tab Buttons */}
                    <div style={{ display: "flex", gap: "8px" }}>
                      {selectedCell.data.report_url && (
                        <Button
                          onClick={() => {
                            setRightPanelMode("report");
                            setShowHistory(true);
                          }}
                          style={{
                            backgroundColor: rightPanelMode === "report" ? "#0f172a" : "white",
                            color: rightPanelMode === "report" ? "white" : "#64748b",
                            border: "1px solid #cbd5e1",
                            padding: "8px 16px",
                            fontSize: "0.8rem",
                            height: "36px",
                            borderRadius: "6px",
                            transition: "all 0.2s",
                            display: "flex",
                            alignItems: "center"
                          }}
                        >
                          <FileText size={16} style={{ marginRight: "8px" }} />
                          Report
                        </Button>
                      )}
      
                      <Button
                        onClick={() => {
                          setRightPanelMode("history");
                          setShowHistory(true);
                        }}
                        style={{
                          backgroundColor: rightPanelMode === "history" ? "#0f172a" : "white",
                          color: rightPanelMode === "history" ? "white" : "#64748b",
                          border: "1px solid #cbd5e1",
                          padding: "8px 16px",
                          fontSize: "0.8rem",
                          height: "36px",
                          borderRadius: "6px",
                          transition: "all 0.2s",
                          display: "flex",
                          alignItems: "center"
                        }}
                      >
                        <MessageSquareText size={16} style={{ marginRight: "8px" }} />
                        Communication
                      </Button>
                    </div>
                  </div>
      
                  {/* Modal Body (Split Layout) */}
                  <div style={{ display: "flex", flexDirection: "row", flex: 1, overflow: "hidden" }}>
                    
                    {/* LEFT SIDE: INPUTS */}
                    <div 
                      style={{ 
                        flex: "0 0 35%", // Fix width to ~35% of the large modal
                        padding: "24px", 
                        overflowY: "auto", 
                        display: "flex", 
                        flexDirection: "column", 
                        gap: "20px",
                        backgroundColor: "#fff"
                      }}
                    >
                      <div style={{ padding: "12px", backgroundColor: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
                        <label style={{ display: "block", fontSize: "0.8rem", fontWeight: "700", marginBottom: "8px", color: "#334155" }}>
                          Update Status (Clerical Error Fix)
                        </label>
                        <select
                          value={remarksData.status}
                          onChange={(e) => setRemarksData({ ...remarksData, status: e.target.value })}
                          style={{
                            width: "100%", padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1",
                            fontSize: "0.9rem", outline: "none", cursor: "pointer",
                            backgroundColor: "white", color: "#0f172a"
                          }}
                        >
                          <option value="Normal">🟢 Normal</option>
                          <option value="Warning">🟡 Warning</option>
                          <option value="Critical">🔴 Critical</option>
                        </select>
                      </div>
      
                      <div>
                        <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "8px", color: "#334155" }}>
                          Office Remarks
                        </label>
                        <textarea
                          value={remarksData.office}
                          onChange={(e) => setRemarksData({ ...remarksData, office: e.target.value })}
                          placeholder="Enter management feedback..."
                          style={{
                            width: "100%", 
                            height: "150px", // Taller text area
                            padding: "12px", 
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1", 
                            fontSize: "0.9rem", 
                            outline: "none",
                            fontFamily: "inherit", 
                            resize: "vertical",
                            backgroundColor: "#ffffff", 
                            color: "#1e293b",
                            boxShadow: "inset 0 1px 2px rgba(0,0,0,0.05)"
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "8px", color: "#334155" }}>
                          Vessel's remark
                        </label>
                        <textarea
                          value={remarksData.officer}
                          onChange={(e) => setRemarksData({ ...remarksData, officer: e.target.value })}
                          placeholder="Enter onboard observations..."
                          style={{
                            width: "100%", 
                            height: "150px", // Taller text area since we have space
                            padding: "12px", 
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1", 
                            fontSize: "0.9rem", 
                            outline: "none",
                            fontFamily: "inherit", 
                            resize: "vertical",
                            backgroundColor: "#ffffff", 
                            color: "#1e293b",
                            boxShadow: "inset 0 1px 2px rgba(0,0,0,0.05)"
                          }}
                        />
                      </div>
                    </div>
      
                    {/* RIGHT SIDE: DYNAMIC CONTENT (Report OR History) */}
                    <div
                      style={{
                        flex: 1, 
                        borderLeft: "1px solid #e2e8f0",
                        backgroundColor: rightPanelMode === "report" ? "#f8fafc" : "#efeae2",
                        display: "flex",
                        flexDirection: "column",
                        overflow: "hidden",
                        animation: "fadeIn 0.3s ease-in-out"
                      }}
                    >
                      {rightPanelMode === "report" ? (
                        // REPORT VIEW
                        <>
                          <div style={{ padding: "10px 16px", borderBottom: "1px solid #d4d4d4", backgroundColor: "#f0f2f5" }}>
                            <h4 style={{ margin: 0, fontSize: "0.8rem", color: "#54656f", fontWeight: "600" }}>
                              📄 Report Preview
                            </h4>
                          </div>
                          <div style={{ flex: 1, overflow: "hidden", padding: "8px" }}>
                            {selectedCell.data.report_url ? (
                              <iframe
                                src={selectedCell.data.report_url}
                                style={{
                                  width: "100%",
                                  height: "100%",
                                  border: "none",
                                  borderRadius: "8px",
                                  backgroundColor: "white"
                                }}
                                title="Report PDF"
                              />
                            ) : (
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "#94a3b8", textAlign: "center", padding: "20px" }}>
                                <div>
                                  <FileText size={48} style={{ opacity: 0.3, marginBottom: "12px" }} />
                                  <p style={{ margin: 0, fontSize: "0.9rem" }}>No report available</p>
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        // COMMUNICATION VIEW
                        <>
                          <div style={{ padding: "10px 16px", borderBottom: "1px solid #d4d4d4", backgroundColor: "#f0f2f5" }}>
                            <h4 style={{ margin: 0, fontSize: "0.8rem", color: "#54656f", fontWeight: "600" }}>
                              Communication Log
                            </h4>
                          </div>
                          <div style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                            {selectedCell.data.conversation && selectedCell.data.conversation.length > 0 ? (
                              [...selectedCell.data.conversation].map((msg, idx) => {
                                const isOffice = msg.role === "Office";
                                const isSystem = msg.role === "System";
      
                                if (isSystem) {
                                  return (
                                    <div key={idx} style={{ display: "flex", width: "100%", justifyContent: "center", marginBottom: "12px", marginTop: "4px" }}>
                                      <div style={{ backgroundColor: "#f1f5f9", color: "#64748b", fontSize: "0.75rem", fontWeight: "500", padding: "6px 12px", borderRadius: "12px", border: "1px solid #e2e8f0", textAlign: "center", maxWidth: "90%", display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }}>
                                        <span>{msg.message}</span>
                                        <span style={{ fontSize: "0.65rem", color: "#94a3b8", fontWeight: "400" }}>{msg.date}</span>
                                      </div>
                                    </div>
                                  );
                                }
      
                                let displayName = isOffice ? "🏢 Office" : "🚢 Vessel";
                                let displayMessage = msg.message;
                                if (msg.message && msg.message.indexOf(':') > -1 && msg.message.indexOf(':') < 20) {
                                  const splitIdx = msg.message.indexOf(':');
                                  displayName = msg.message.substring(0, splitIdx).trim();
                                  displayMessage = msg.message.substring(splitIdx + 1).trim();
                                }
      
                                return (
                                  <div key={idx} style={{ display: "flex", width: "100%", justifyContent: isOffice ? "flex-end" : "flex-start" }}>
                                    <div style={{ maxWidth: "80%", backgroundColor: isOffice ? "#d9fdd3" : "#ffffff", borderRadius: "8px", padding: "6px 10px", boxShadow: "0 1px 2px rgba(0,0,0,0.15)", position: "relative", borderTopRightRadius: isOffice ? "0" : "8px", borderTopLeftRadius: !isOffice ? "0" : "8px", display: "flex", flexDirection: "column", gap: "2px" }}>                                
                                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", width: "100%", marginBottom: "4px" }}>
                                        <span style={{ fontSize: "0.7rem", fontWeight: "bold", color: isOffice ? "#065f46" : "#d97706" }}>{displayName}</span>
                                        <span style={{ fontSize: "0.65rem", color: "rgba(0,0,0,0.45)", marginLeft: "8px", whiteSpace: "nowrap" }}>{msg.date}</span>
                                      </div>
                                      <span style={{ fontSize: "0.9rem", color: "#111b21", whiteSpace: "pre-wrap", lineHeight: "1.4" }}>{displayMessage}</span>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div style={{ textAlign: "center", color: "#54656f", fontSize: "0.85rem", marginTop: "60px", backgroundColor: "rgba(255,255,255,0.6)", padding: "10px", borderRadius: "10px", alignSelf: "center" }}>
                                <History size={24} style={{ marginBottom: "8px", opacity: 0.5 }} />
                                <p style={{ margin: 0 }}>No prior communication.</p>
                              </div>
                            )}
                            <div ref={chatEndRef} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
      
                  {/* 3. Modal Footer */}
                  <div style={{ padding: "16px 24px", backgroundColor: "white", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "flex-end", gap: "12px", flexShrink: 0 }}>
                    <Button onClick={() => setIsModalOpen(false)} style={{ backgroundColor: "#f1f5f9", color: "#475569", border: "1px solid #e2e8f0" }}>Cancel</Button>
                    <Button onClick={async () => {
                        try {
                          const now = new Date();
                          const dateStr = now.toLocaleDateString("en-GB"); 
                          const timeStr = now.toLocaleTimeString("en-GB", { hour: '2-digit', minute: '2-digit' });
                          const timestamp = `${dateStr} ${timeStr}`;
                          let userName = "Unknown";
                          try {
                            const storedUser = localStorage.getItem("user");
                            if (storedUser) {
                              const parsedUser = JSON.parse(storedUser);
                              userName = parsedUser.name || parsedUser.username || parsedUser.email || "User";
                            }
                          } catch (e) { console.warn(e); }
      
                          let finalOfficerRemarks = existingRemarks.officer || "";
                          if (remarksData.officer.trim()) {
                              finalOfficerRemarks += (finalOfficerRemarks ? "\n" : "") + `[${timestamp}] ${userName}: ${remarksData.officer}`;
                          }
      
                          let finalOfficeRemarks = existingRemarks.office || "";
                          if (remarksData.office.trim()) {
                              finalOfficeRemarks += (finalOfficeRemarks ? "\n" : "") + `[${timestamp}] ${userName}: ${remarksData.office}`;
                          }
      
                          let statusChangeMsg = null;
                          if (selectedCell.data.status !== remarksData.status) {
                              statusChangeMsg = `[${timestamp}] ${userName}: Changed status from ${selectedCell.data.status} to ${remarksData.status}`;
                          }
      
                          const payload = {
                            vessel_name: selectedCell.vessel,
                            machinery_name: selectedCell.machinery,
                            sample_date: selectedCell.data.last_sample,
                            officer_remarks: finalOfficerRemarks,
                            office_remarks: finalOfficeRemarks,
                            status: remarksData.status,
                            status_change_msg: statusChangeMsg,
                            user_name: userName
                          };
      
                          await apiService.updateLuboilRemarks(payload);
                          alert("✅ Remarks Saved!");
                          setIsModalOpen(false);
                          loadData();
                        } catch (error) {
                          alert("❌ Error: " + error.message);
                        }
                      }}
                      style={{ backgroundColor: "#10b981", color: "white", paddingLeft: "24px", paddingRight: "24px" }}
                    >
                      <CheckCircle size={18} style={{ marginRight: "8px" }} />
                      Save & Close
                    </Button>
                  </div>
                </div>
              </div>
            )}
      {/* ----------------- MODAL END ----------------- */}
    </div>
  );
};

export default LuboilAnalysis;
