import React, { useEffect, useState, useRef } from 'react';
import { apiService } from '../lib/api';
import { 
  Ship, Anchor, Clock, Wrench, Activity, X, Eye, Download, Loader2, 
  LayoutDashboard, AlertCircle, CheckCircle, FileText, BarChart2, ArrowDownCircle
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import '../styles/MEPerformanceOverview.css';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ozellarLogo from '../assets/250714_OzellarMarine-Logo-Final.png';

const COLORS = {
  critical: '#ef4444', 
  warning: '#f59e0b',  
  normal: '#10b981',   
  gray: '#d1d5db',     
  noData: '#9ca3af'    
};

const STANDARD_PARAMS = [
    { key: 'pmax', label: 'Pmax' },
    { key: 'pcomp', label: 'Pcomp' },
    { key: 'scavair', label: 'ScavAir' },
    { key: 'turbospeed', label: 'Turbospeed' },
    { key: 'engspeed', label: 'EngSpeed' }, 
    { key: 'exh_t/c_inlet', label: 'Exh_T/C_inlet' },
    { key: 'exh_t/c_outlet', label: 'Exh_T/C_outlet' },
    { key: 'exh_cylinder_outlet', label: 'Exh_Cylinder_outlet' },
    { key: 'fipi', label: 'FIPI' },
    { key: 'sfoc', label: 'SFOC' },
    { key: 'foc', label: 'FOC' },
    { key: 'propeller', label: 'Propeller Margin' }
];

// --- HELPER FUNCTIONS ---

const safeFixed = (val, digits = 2) => {
  if (val === null || val === undefined || isNaN(val)) return 'N/A';
  return Number(val).toFixed(digits);
};

const getInterpolatedBaseline = (reference, paramKey, load) => {
  if (!reference || !paramKey || load == null) return null;
  if (paramKey === 'propeller') return 100.0;

  const curve = reference[paramKey];
  if (!Array.isArray(curve) || curve.length === 0) return null;
  
  const sortedCurve = [...curve].sort((a, b) => a.load - b.load);
  const exactMatch = sortedCurve.find(p => Math.abs(p.load - load) < 0.01);
  if (exactMatch) return exactMatch.value;

  if (load <= sortedCurve[0].load) return sortedCurve[0].value;
  if (load >= sortedCurve[sortedCurve.length - 1].load) return sortedCurve[sortedCurve.length - 1].value;

  for (let i = 0; i < sortedCurve.length - 1; i++) {
    const p1 = sortedCurve[i];
    const p2 = sortedCurve[i + 1];
    if (load >= p1.load && load <= p2.load) {
      return p1.value + ((p2.value - p1.value) / (p2.load - p1.load)) * (load - p1.load);
    }
  }
  return null;
};

const getLast12Months = () => {
  const months = [];
  const today = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push({
      label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), 
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    });
  }
  return months; 
};

// --- ALERT LOGIC ---
const getParamStatus = (paramName, deviationPct, absoluteDiff, actualValue) => {
  const p = paramName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const absDev = Math.abs(deviationPct);
  const absDiff = Math.abs(absoluteDiff);

  if (p.includes("fipi") || p.includes("fuelindex")) {
    if (absDiff >= 4.0) return "Critical";
    if (absDiff >= 2.0) return "Warning";
    return "Normal";
  }

  if (p.includes("propeller")) {
    if (actualValue >= 105.0) return "Critical";
    if (actualValue > 100.0) return "Warning";
    return "Normal";
  }

  const strictKeys = ["pmax", "pcomp", "scav", "turbo", "engspeed", "rpm"];
  if (strictKeys.some(key => p.includes(key))) {
    if (absDev >= 5.0) return "Critical";
    if (absDev > 3.0) return "Warning";
    return "Normal";
  }

  const relaxedKeys = ["sfoc", "foc", "exh", "temp", "cyl", "inlet", "outlet"];
  if (relaxedKeys.some(key => p.includes(key))) {
    if (absDev >= 10.0) return "Critical";
    if (absDev > 5.0) return "Warning";
    return "Normal";
  }
  
  return "Normal";
};

// --- Navigation ---
const PerformanceNav = ({ activeView, setActiveView, isDashboard = false }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const isMePerformance = location.pathname === '/me-performance';
    const isAePerformance = location.pathname === '/ae-performance';
    const isConfigActive = isDashboard && activeView === 'configuration';
    
    const handleConfigClick = () => {
        if (!isDashboard) { navigate('/dashboard'); } 
        else { setActiveView('configuration'); }
    }
    const buttonStyle = { flexGrow: 0, minWidth: '200px', maxWidth: '280px', padding: '12px 20px', fontSize: '0.95rem' };

    return (
        <div className="performance-nav-wrapper" style={{ display: 'flex', justifyContent: 'center', marginBottom: '32px', marginTop: '24px', gap: '16px' }}>
            <button className={`nav-pill-btn ${isConfigActive ? 'active-nav-btn' : ''}`} onClick={handleConfigClick} style={buttonStyle}>
                <Ship size={20} style={{marginRight: '8px'}} /> Configuration Overview
            </button>
            <button className={`nav-pill-btn ${isMePerformance ? 'active-nav-btn' : ''}`} onClick={() => navigate('/me-performance')} style={buttonStyle}>
                <Anchor size={20} style={{marginRight: '8px'}} /> ME Performance Overview
            </button>
            <button className={`nav-pill-btn ${isAePerformance ? 'active-nav-btn' : ''}`} onClick={() => navigate('/ae-performance')} style={buttonStyle}>
                <Wrench size={20} style={{marginRight: '8px'}} /> AE Performance Overview
            </button>
        </div>
    );
};

export default function MEPerformanceOverview() {
  const [loading, setLoading] = useState(true);
  const [daysElapsedData, setDaysElapsedData] = useState([]);
  const [propellerTrendData, setPropellerTrendData] = useState([]); 
  const [propellerMarginData, setPropellerMarginData] = useState([]);
  const [alertHistory, setAlertHistory] = useState({}); 
  const [error, setError] = useState(null);
  
  const [selectedVesselDetails, setSelectedVesselDetails] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false); 
  const detailsSectionRef = useRef(null);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalHeader, setModalHeader] = useState("");
  const [modalData, setModalData] = useState([]);
  const [filterStatus, setFilterStatus] = useState('ALL'); 
  const [isDownloading, setIsDownloading] = useState(false);
  const [activeView, setActiveView] = useState('me_performance'); 
  const dummySetActiveView = () => {};

  // --- PDF GENERATION ---
  const handlePdfAction = async (actionType) => {
    try {
      setIsDownloading(true);
      const safeHeader = modalHeader || "";
      const headerParts = safeHeader.split("—");
      const vesselName = headerParts[0]?.trim() || "Unknown Vessel";
      const rawDate = headerParts[1]?.trim() || new Date().toLocaleDateString();

      let statusColor = [16, 185, 129]; 
      let statusText = "NORMAL";
      const currentFilter = (filterStatus || 'NORMAL').toUpperCase();
      
      if (currentFilter === 'CRITICAL') { statusColor = [239, 68, 68]; statusText = "CRITICAL"; } 
      else if (currentFilter === 'WARNING') { statusColor = [245, 158, 11]; statusText = "WARNING"; }

      let pdfRows = modalData.filter(row => {
          const rowColor = (row.color || 'gray').toLowerCase();
          if (currentFilter === 'CRITICAL') return rowColor === 'red'; 
          if (currentFilter === 'WARNING') return rowColor === 'yellow'; 
          if (currentFilter === 'NORMAL') return rowColor === 'green' || rowColor === 'gray'; 
          return true;
      });
      pdfRows.sort((a, b) => Math.abs(b.devPct) - Math.abs(a.devPct));

      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const margin = 14;
      let currentY = 15;

      const logoWidth = 32;
      const logoHeight = 13;
      try { pdf.addImage(ozellarLogo, "PNG", margin, currentY, logoWidth, logoHeight); } catch (e) { console.warn("Logo missing"); }

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(16);
      pdf.text("ME Performance Report", pageWidth - margin, currentY + 8, { align: "right" });
      currentY += 25;

      pdf.setFillColor(249, 250, 251);
      pdf.roundedRect(margin, currentY, pageWidth - (margin * 2), 26, 3, 3, "F");
      
      pdf.setFontSize(12);
      pdf.setTextColor(17, 24, 39);
      pdf.text(vesselName, margin + 6, currentY + 8);
      
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setTextColor(107, 114, 128);
      pdf.text(`Report Period: ${rawDate}`, margin + 6, currentY + 16);
      
      const badgeW = 35;
      pdf.setFillColor(...statusColor);
      pdf.roundedRect(pageWidth - margin - badgeW - 6, currentY + 6, badgeW, 8, 2, 2, "F");
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(8);
      pdf.setFont("helvetica", "bold");
      pdf.text(statusText, pageWidth - margin - 6 - (badgeW/2), currentY + 11, { align: "center" });

      const tableColumn = ["Parameter", "Baseline", "Actual", "Diff", "Deviation %"];
      const tableRows = pdfRows.map(row => [
          row.parameter,
          safeFixed(row.baseline),
          safeFixed(row.actual),
          (row.diff >= 0 ? '+' : '') + safeFixed(row.diff),
          row.baseline ? (row.devPct >= 0 ? '+' : '') + safeFixed(row.devPct, 1) + '%' : '-'
      ]);

      autoTable(pdf, {
          startY: currentY,
          head: [tableColumn],
          body: tableRows,
          theme: 'grid',
          headStyles: { fillColor: [243, 244, 246], textColor: [55, 65, 81], fontStyle: 'bold', lineColor: [229, 231, 235], lineWidth: 0.1 },
          styles: { fontSize: 10, cellPadding: 4, lineColor: [229, 231, 235], lineWidth: 0.1 },
          didParseCell: function(data) {
              if (data.section === 'body') {
                  const rawRow = pdfRows[data.row.index];
                  if (rawRow) {
                      const color = (rawRow.color || 'gray').toLowerCase();
                      if (color === 'red') { data.cell.styles.fillColor = [254, 242, 242]; data.cell.styles.textColor = [185, 28, 28]; } 
                      else if (color === 'yellow') { data.cell.styles.fillColor = [255, 251, 235]; data.cell.styles.textColor = [180, 83, 9]; } 
                      else if (color === 'green') { data.cell.styles.fillColor = [240, 253, 244]; data.cell.styles.textColor = [21, 128, 61]; }
                      if (data.column.index === 2 || data.column.index === 4) { data.cell.styles.fontStyle = 'bold'; }
                  }
              }
          }
      });

      if (actionType === "download") { pdf.save(`${vesselName.replace(/[^a-z0-9]/gi, "_")}_${statusText}_Report.pdf`); } 
      else { window.open(pdf.output("bloburl"), "_blank"); }
    } catch (err) { console.error("PDF generation failed:", err); alert("PDF export failed."); } finally { setIsDownloading(false); }
  };

  // --- DATA FETCHING ---
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);
        const [daysResponse, marginResponse] = await Promise.all([
          apiService.getDaysElapsedOverview(),
          apiService.getPropellerMarginOverview()
        ]);
        const vessels = daysResponse.data || [];
        setDaysElapsedData(vessels);
        setPropellerMarginData(marginResponse.data || []);
        
        await fetchAlertHistory(vessels);
      } catch (err) { 
        setError(err.message || 'Failed to load performance data'); 
      } finally { 
        setLoading(false); 
      }
    };
    fetchData();
  }, []);

  // --- FETCH ALERT HISTORY (SUMMARY) ---
  const fetchAlertHistory = async (vessels) => {
    const historyMap = {};
    const monthBuckets = getLast12Months(); 
    const promises = vessels.map(async (v) => {
        try {
            const imo = v.imo_number || v.imo;
            const response = await apiService.getMEAlertHistory(imo, 24); 
            let reports = response.history || response.data || [];
            
            const processedReports = reports.map(r => {
                let counts = { Critical: 0, Warning: 0, Normal: 0 };
                
                const checkMap = [
                    { key: 'pmax', histKey: 'pmax' },
                    { key: 'pcomp', histKey: 'pcomp' },
                    { key: 'scavair', histKey: 'scav' }, 
                    { key: 'turbospeed', histKey: 'turbo_rpm' },
                    { key: 'engspeed', histKey: 'engine_rpm' }, 
                    { key: 'foc', histKey: 'foc' },
                    { key: 'sfoc', histKey: 'sfoc' },
                    { key: 'exh_cylinder_outlet', histKey: 'exh_cyl_out' },
                    { key: 'exh_t/c_inlet', histKey: 'exh_tc_in' },
                    { key: 'exh_t/c_outlet', histKey: 'exh_tc_out' },
                    { key: 'propeller', histKey: 'propeller_margin' }, 
                    { key: 'fipi', histKey: 'fuel_index' },          
                ];

                checkMap.forEach(item => {
                    const actual = r[`${item.histKey}_actual`];
                    const dev = r[`${item.histKey}_dev`];

                    let s = "Normal";
                    if (actual !== null && actual !== undefined) {
                        let baseline = actual - (dev || 0);
                        if (item.key === 'propeller') baseline = 100;
                        let devPct = 0;
                        if (baseline !== 0) devPct = (dev / baseline) * 100;
                        s = getParamStatus(item.key, devPct, dev, actual);
                        if (counts[s] !== undefined) counts[s]++;
                        else counts['Normal']++;
                    }
                });

                const maxCount = Math.max(counts.Critical, counts.Warning, counts.Normal);
                let dominantStatus = "Normal";
                if (maxCount === 0) dominantStatus = "No Data";
                else {
                    if (counts.Critical === maxCount) dominantStatus = "Critical"; 
                    else if (counts.Warning === maxCount) dominantStatus = "Warning"; 
                }

                let color = COLORS.normal;
                if (dominantStatus === 'Critical') color = COLORS.critical;
                else if (dominantStatus === 'Warning') color = COLORS.warning;
                else if (dominantStatus === 'No Data') color = COLORS.noData;
                
                const d = new Date(r.report_date);
                const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                return { ...r, status: dominantStatus, color, monthKey };
            });
            
            const timeline = monthBuckets.map(bucket => {
                const matches = processedReports.filter(r => r.monthKey === bucket.key);
                matches.sort((a, b) => new Date(a.report_date) - new Date(b.report_date));
                return { hasData: matches.length > 0, label: bucket.label, reports: matches };
            });
            processedReports.sort((a, b) => new Date(b.report_date) - new Date(a.report_date));
            historyMap[imo] = { timeline, flatReports: processedReports };
        } catch (e) {
            historyMap[v.imo_number] = { timeline: monthBuckets.map(b => ({ hasData: false, label: b.label, reports: [] })), flatReports: [] };
        }
    });
    await Promise.all(promises);
    setAlertHistory(historyMap);
  };

  const handleVesselNameClick = async (vessel) => {
    const imo = vessel.imo_number || vessel.imo;
    const data = alertHistory[imo];
    
    if (data && data.flatReports && data.flatReports.length > 0) {
        setIsDetailLoading(true);
        setSelectedVesselDetails({
            name: vessel.vessel_name,
            imo: imo,
            reports: [], 
            baselineData: {} 
        });

        setTimeout(() => {
             if (detailsSectionRef.current) detailsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);

        try {
            // 1. Fetch Baseline
            let baselineData = {};
            try {
                const baselineRes = await apiService.getMEBaselineReference(imo);
                const rawBaseline = baselineRes.baseline_data || [];
                STANDARD_PARAMS.forEach(param => {
                    const key = param.key;
                    const points = rawBaseline.filter(p => p[key]).map(p => ({ load: Number(p.load_percentage), value: Number(p[key]) })).sort((a, b) => a.load - b.load);
                    if (points.length > 0) baselineData[key] = points;
                });
            } catch (e) { console.warn("Failed baseline fetch", e); }

            // 2. Fetch Detailed Reports (ISO Data)
            const detailedReportsPromises = data.flatReports.map(async (report) => {
                try {
                    const detailRes = await apiService.getMEAlertDetails(report.report_id);
                    return { 
                        ...report, 
                        formatted_actuals: detailRes.formatted_actuals || {} 
                    };
                } catch (err) {
                    return { ...report, formatted_actuals: {} };
                }
            });

            const enrichedReports = await Promise.all(detailedReportsPromises);

            setSelectedVesselDetails({
                name: vessel.vessel_name,
                imo: imo,
                reports: enrichedReports,
                baselineData: baselineData 
            });

        } catch (e) {
            console.error("Error fetching detailed history:", e);
        } finally {
            setIsDetailLoading(false);
        }
    } else {
        console.warn("No reports found for vessel:", vessel.vessel_name);
    }
  };

  const handleDotClick = async (vesselName, summaryReport, reportTitle = "", autoDownload = false) => {
    // ... [Modal Logic same as before] ...
    const imo = summaryReport.imo_number || (daysElapsedData.find(v => v.vessel_name === vesselName)?.imo_number);

    let reportData = {};
    if (summaryReport.report_id) {
        try {
            const detailResponse = await apiService.getMEAlertDetails(summaryReport.report_id);
            reportData = detailResponse.formatted_actuals || {};
        } catch (err) {
            console.warn("Could not fetch full report details.", err);
        }
    }

    const currentLoad = Number(reportData.load_percentage) || Number(summaryReport.load_percentage) || 85; 

    let dynamicBaseline = {};
    if (imo) {
        try {
            const baselineRes = await apiService.getMEBaselineReference(imo);
            const rawBaseline = baselineRes.baseline_data || [];
            
            STANDARD_PARAMS.forEach(param => {
                const key = param.key;
                const points = rawBaseline
                    .filter(p => p[key] !== null && p[key] !== undefined)
                    .map(p => ({ load: Number(p.load_percentage), value: Number(p[key]) }))
                    .sort((a, b) => a.load - b.load);
                if (points.length > 0) dynamicBaseline[key] = points;
            });
        } catch (e) { console.warn("Could not fetch baseline", e); }
    }

    const formatted = STANDARD_PARAMS.map(param => {
        const key = param.key;
        const actual = reportData[key] !== undefined ? Number(reportData[key]) : null;
        if (actual === null) return null;

        const devKeyMapping = {
            'pmax': 'pmax_dev',
            'scavair': 'scav_dev',
            'turbospeed': 'turbo_rpm_dev',
            'sfoc': 'sfoc_dev',
            'foc': 'foc_dev',
            'pcomp': 'pcomp_dev',
            'exh_t/c_inlet': 'exh_tc_in_dev',
            'exh_t/c_outlet': 'exh_tc_out_dev',
            'exh_cylinder_outlet': 'exh_cyl_out_dev',
            'fipi': 'fuel_index_dev',
            'engspeed': 'engine_rpm_dev' 
        };

        const apiDevKey = devKeyMapping[key];
        let diff = 0;
        let baseline = null;
        let devPct = 0;

        if(apiDevKey && reportData[apiDevKey] !== undefined && reportData[apiDevKey] !== null) {
            const apiDev = Number(reportData[apiDevKey]);
            diff = apiDev;
            baseline = actual - diff;
            if(baseline !== 0) devPct = (diff / baseline) * 100;
        } 
        else if (key === 'propeller') {
             baseline = 100.0;
             diff = actual - baseline;
             if(baseline !== 0) devPct = (diff / baseline) * 100;
        }
        else {
             const interpolated = getInterpolatedBaseline(dynamicBaseline, key, currentLoad);
             if (interpolated !== null) baseline = interpolated;
             if (baseline !== null && baseline !== 0) {
                diff = actual - baseline;
                devPct = (diff / baseline) * 100;
             }
        }

        const status = getParamStatus(param.label, devPct, diff, actual);
        let rowColor = "green";
        if (status === "Critical") rowColor = "red";
        else if (status === "Warning") rowColor = "yellow";

        return { 
            parameter: param.label, baseline, actual, diff, devPct, color: rowColor 
        };
    }).filter(item => item !== null);

    setModalData(formatted);
    let strictStatus = summaryReport.status || 'Normal';
    setFilterStatus(strictStatus); 
    
    const titlePrefix = reportTitle ? `${reportTitle} — ` : '';
    setModalHeader(`${titlePrefix}${vesselName} — ${formatDate(summaryReport.report_date)} (Load: ${currentLoad.toFixed(1)}%)`);
    setIsModalOpen(true);

    if (autoDownload) {
        setTimeout(() => handlePdfAction('download'), 300);
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    try { return new Date(dateString).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }); } 
    catch { return dateString; }
  };
  const getDaysColor = (days) => {
    if (days > 60) return { bg: '#fee2e2', text: '#dc2626', dot: '#dc2626' };
    if (days > 45) return { bg: '#fef3c7', text: '#ca8a04', dot: '#ca8a04' };
    return { bg: '#d1fae5', text: '#16a34a', dot: '#16a34a' };
  };

  if (loading) return <div className="me-performance-container"><div className="loading-state-performance"><div className="loading-spinner-performance"></div><p>Loading...</p></div></div>;
  if (error) return <div className="me-performance-container"><div className="error-card-performance"><p>Error: {error}</p></div></div>;

  return (
    <div className="me-performance-container" style={{ width: '100%', padding: '20px' }}>
      <PerformanceNav activeView={activeView} setActiveView={dummySetActiveView} /> 

      <div className="me-performance-header enhanced-header" style={{ marginBottom: '24px', position: 'relative' }}>
        <div className="header-shimmer-effect" />
        <div className="header-icon-wrapper floating-icon"><Anchor size={32} /></div>
        <div className="header-text-content">
          <h1 className="me-page-title gradient-text">Main Engine Performance Overview</h1>
          <p className="me-page-subtitle">Real-time fleet monitoring • Days Elapsed & Propeller Margin Analysis</p>
        </div>
        <div className="header-stats-badge"><Activity size={20} /><span>{daysElapsedData.length} Vessels</span></div>
      </div>

      <div className="performance-cards-grid" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px', width: '100%' }}>
        {/* Propeller Margin Card */}
        <div className="performance-data-card enhanced-card" style={{ width: '100%' }}>
          <div className="card-header-enhanced">
            <div className="card-icon-badge pulsing-icon"><Anchor size={24} /></div>
            <div className="card-title-group">
              <h2 className="card-title-performance">Propeller Margin Performance</h2>
              <p className="card-description">Current propeller margin status across fleet</p>
            </div>
          </div>
          <div className="card-body-enhanced">
            <div className="performance-table-wrapper" style={{ width: '100%', overflowX: 'auto' }}>
              <table className="performance-table-modern" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '16px' }}>Vessel Name</th>
                    <th style={{ textAlign: 'left', padding: '16px' }}>Last Report Date</th>
                    <th className="text-center" style={{ padding: '16px' }}>Margin (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {propellerMarginData.map((vessel, index) => {
                    const margin = vessel.propeller_margin_percent;
                    const marginColor = margin > 105 ? '#dc2626' : margin > 100 ? '#ca8a04' : '#16a34a';
                    const marginClass = margin > 105 ? 'text-red-600 font-bold' : margin > 100 ? 'text-yellow-600 font-bold' : 'text-green-600 font-bold';
                    return (
                      <tr key={vessel.imo_number} className="table-row-enhanced" style={{ borderBottom: '1px solid #f3f4f6' }}>
                        <td className="vessel-name-col" style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div className="status-dot blinking-dot" style={{ background: marginColor }} />
                            {vessel.vessel_name}
                          </div>
                        </td>
                        <td className="date-col" style={{ padding: '12px 16px' }}>{formatDate(vessel.report_date)}</td>
                        <td className="text-center" style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
                            <span className={`margin-value ${marginClass}`}>
                              {margin !== null ? `${margin.toFixed(1)}%` : 'N/A'}
                            </span>
                            {margin !== null && (
                              <div className="margin-progress-bar">
                                <div className="margin-progress-fill" style={{ width: `${Math.min(margin, 100)}%`, background: marginColor }} />
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Alert Summary Card */}
        <div className="performance-data-card enhanced-card" style={{ width: '100%' }}>
          <div className="card-header-enhanced">
            <div className="card-icon-badge pulsing-icon"><Clock size={24} /></div>
            <div className="card-title-group">
              <h2 className="card-title-performance">Report Status - Days Elapsed</h2>
              <p className="card-description">Time since last report & 12-Month Alert History</p>
            </div>
          </div>

          <div className="card-body-enhanced" style={{ padding: '0' }}>
            <div className="performance-table-wrapper" style={{ width: '100%', overflowX: 'auto' }}>
              <table className="performance-table-modern" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #f3f4f6' }}>
                    <th style={{ 
                        position: 'sticky', left: 0, zIndex: 20, backgroundColor: '#fff',
                        width: '220px', minWidth: '220px',
                        textAlign: 'left', padding: '16px 12px 16px 24px', 
                        color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em'
                    }}>Vessel Name</th>
                    
                    <th style={{ 
                        position: 'sticky', left: '220px', zIndex: 20, backgroundColor: '#fff',
                        width: '140px', minWidth: '140px',
                        textAlign: 'left', padding: '16px 12px', 
                        color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em'
                    }}>Last Report</th>
                    
                    <th className="text-center" style={{ 
                        position: 'sticky', left: '360px', zIndex: 20, backgroundColor: '#fff',
                        width: '100px', minWidth: '100px',
                        padding: '16px 12px', 
                        color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em',
                        boxShadow: '4px 0 4px -4px rgba(0,0,0,0.05)'
                    }}>Days</th>
                    
                    <th className="text-center" style={{ 
                        minWidth: '800px', padding: '16px 24px', 
                        color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em'
                    }}>Alert Summary (Last 12 Reports)</th>
                  </tr>
                </thead>
                
                <tbody>
                  {daysElapsedData.map((vessel, index) => {
                    const colors = getDaysColor(vessel.days_elapsed);
                    const timelineData = alertHistory[vessel.imo_number]?.timeline || getLast12Months().map(b => ({ 
                        label: b.label, color: '#e5e7eb', hasData: false, reports: [] 
                    }));

                    return (
                      <tr key={vessel.imo_number} className="table-row-enhanced" style={{ borderBottom: '1px solid #f3f4f6' }}>
                        <td 
                            onClick={() => handleVesselNameClick(vessel)}
                            style={{ 
                                position: 'sticky', left: 0, zIndex: 10, backgroundColor: '#fff',
                                padding: '12px 12px 12px 24px', verticalAlign: 'middle', cursor: 'pointer'
                            }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div className="status-dot blinking-dot" style={{ background: colors.dot, width: '8px', height: '8px', flexShrink: 0 }} />
                            <span style={{ 
                                fontWeight: '600', color: '#374151', fontSize: '0.9rem', whiteSpace: 'nowrap', 
                                textDecoration: 'underline', textDecorationColor: '#e5e7eb', textUnderlineOffset: '4px' 
                            }}>
                                {vessel.vessel_name}
                            </span>
                          </div>
                        </td>
                        {/* ... Table Cols ... */}
                        <td style={{ 
                            position: 'sticky', left: '220px', zIndex: 10, backgroundColor: '#fff',
                            padding: '12px 12px', verticalAlign: 'middle', color: '#4b5563', fontSize: '0.9rem', whiteSpace: 'nowrap'
                        }}>
                          {formatDate(vessel.report_date)}
                        </td>

                        <td className="text-center" style={{ padding: '12px 12px', verticalAlign: 'middle', position: 'sticky', left: '360px', zIndex: 10, backgroundColor: '#fff', boxShadow: '4px 0 4px -4px rgba(0,0,0,0.05)' }}>
                            <span className={`days-badge animated-badge ${vessel.days_elapsed > 60 ? 'days-critical' : vessel.days_elapsed > 45 ? 'days-warning' : 'days-success'}`}
                                  style={{ minWidth: '40px', padding: '2px 8px', fontSize: '0.8rem' }}>
                                {vessel.days_elapsed}
                            </span>
                        </td>
                        
                        <td className="text-center" style={{ padding: '8px 24px', verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                                {timelineData.map((item, i) => (
                                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, height: '24px' }}>
                                        {item.hasData ? (
                                            <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                                                {item.reports.map((report, rIndex) => (
                                                    <div 
                                                        key={rIndex}
                                                        title={`${formatDate(report?.report_date)}: ${report?.status}`}
                                                        onClick={(e) => { 
                                                            e.stopPropagation(); 
                                                            if (report) {
                                                                handleDotClick(vessel.vessel_name, report);
                                                            }
                                                        }}
                                                        style={{
                                                            width: '12px', height: '12px', borderRadius: '50%',
                                                            backgroundColor: report?.color || '#e5e7eb',
                                                            border: '1px solid rgba(0,0,0,0.05)', cursor: 'pointer',
                                                            transition: 'transform 0.2s', boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                                                        }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.3)'; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                                                    />
                                                ))}
                                            </div>
                                        ) : (
                                            <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#f3f4f6' }} />
                                        )}
                                    </div>
                                ))}
                            </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* --- DETAILED ANALYSIS --- */}
        {selectedVesselDetails && (
            <div ref={detailsSectionRef} className="performance-data-card enhanced-card" style={{ width: '100%', marginTop: '16px', borderTop: '4px solid #111827' }}>
                <div className="card-header-enhanced" style={{ backgroundColor: '#f9fafb' }}>
                    <div className="card-icon-badge" style={{ backgroundColor: '#111827', color: 'white' }}><LayoutDashboard size={24} /></div>
                    <div className="card-title-group">
                        <h2 className="card-title-performance">{selectedVesselDetails.name} — Detailed History</h2>
                        <p className="card-description">
                            {isDetailLoading 
                              ? "Fetching detailed ISO corrected data..." 
                              : "Complete historical performance data (ISO Corrected Values)."}
                        </p>
                    </div>
                    <button onClick={() => setSelectedVesselDetails(null)} style={{ marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer' }}>
                        <X size={24} color="#6b7280" />
                    </button>
                </div>
                
                <div className="card-body-enhanced" style={{ padding: '0', overflowX: 'auto' }}>
                    {isDetailLoading ? (
                        <div style={{ padding: '40px', display: 'flex', justifyContent: 'center', alignItems: 'center', flexDirection: 'column', gap: '10px' }}>
                            <Loader2 className="animate-spin" size={32} color="#111827"/>
                            <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>Loading report details...</p>
                        </div>
                    ) : (
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '1600px' }}>
                            <thead style={{ backgroundColor: '#f3f4f6', position: 'sticky', top: 0, zIndex: 40 }}>
                                <tr>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: 0, zIndex: 40, backgroundColor: '#f3f4f6', width: '120px', minWidth: '120px' }}>Report Date</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: '120px', zIndex: 40, backgroundColor: '#f3f4f6', width: '110px', minWidth: '110px' }}>Actual Power</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: '230px', zIndex: 40, backgroundColor: '#f3f4f6', width: '90px', minWidth: '90px' }}>Load (%)</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: '320px', zIndex: 40, backgroundColor: '#f3f4f6', width: '120px', minWidth: '120px' }}>Status</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: '440px', zIndex: 40, backgroundColor: '#f3f4f6', width: '100px', minWidth: '100px' }}>Eng Speed</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', position: 'sticky', left: '540px', zIndex: 40, backgroundColor: '#f3f4f6', width: '140px', minWidth: '140px', textAlign: 'center', boxShadow: '4px 0 4px -4px rgba(0,0,0,0.1)' }}>Downloads</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Scav Air</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Pmax</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Pcomp</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>TC Speed</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>SFOC</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>FOC</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Exh T/C In</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Exh T/C Out</th>
                                    <th style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'center' }}>Exh Cyl Out</th>
                                </tr>
                            </thead>
                            <tbody>
                                {selectedVesselDetails.reports.map((r, i) => {
                                    const details = r.formatted_actuals || {};
                                    const power = details.power || r.shaft_power_kw || r.power_kw;
                                    const load = details.load_percentage || r.load_percentage;
                                    
                                    const rowBg = i % 2 === 0 ? '#fff' : '#fafafa';

                                    const renderParamCell = (paramKey) => {
                                       const actualVal = details[paramKey];
                                       if (actualVal === null || actualVal === undefined) {
                                           return <span style={{ color: '#9ca3af' }}>-</span>;
                                       }
                                       const actualNum = Number(actualVal);

                                       const currentLoad = load ? Number(load) : 0;
                                       let baseline = null;
                                       let devPct = 0;
                                       let diff = 0;

                                       if (paramKey === 'propeller') {
                                           baseline = 100;
                                       } else {
                                           baseline = getInterpolatedBaseline(selectedVesselDetails.baselineData, paramKey, currentLoad);
                                       }

                                       let status = "Normal";
                                       if (baseline !== null && baseline !== 0) {
                                           diff = actualNum - baseline;
                                           if (paramKey === 'propeller') devPct = diff; 
                                           else devPct = (diff / baseline) * 100;
                                           status = getParamStatus(paramKey, devPct, diff, actualNum);
                                       }

                                       let dotColor = COLORS.normal;
                                       if (status === "Critical") dotColor = COLORS.critical;
                                       else if (status === "Warning") dotColor = COLORS.warning;
                                       
                                       return (
                                            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                                                <div 
                                                    title={`${actualNum.toFixed(2)} (Dev: ${devPct.toFixed(1)}%) - ${status}`}
                                                    style={{ 
                                                        width: '12px', 
                                                        height: '12px', 
                                                        borderRadius: '50%', 
                                                        backgroundColor: dotColor,
                                                        border: '1px solid rgba(0,0,0,0.1)',
                                                        cursor: 'help',
                                                        boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                                                    }} 
                                                />
                                            </div>
                                        );
                                    };

                                    const cellStyle = { padding: '12px 16px', borderBottom: '1px solid #f3f4f6', fontSize: '0.9rem', color: '#374151', whiteSpace: 'nowrap' };
                                    const numStyle = { ...cellStyle, fontFamily: 'monospace', fontWeight: '600' };

                                    let overallColor = 'green';
                                    if(r.status === 'Critical') overallColor = 'red';
                                    else if(r.status === 'Warning') overallColor = 'yellow';
                                    const overallBadge = (c) => {
                                        if(c === 'red') return { bg: '#fee2e2', text: '#991b1b', border: '#fecaca' };
                                        if(c === 'yellow') return { bg: '#fef9c3', text: '#854d0e', border: '#fde047' };
                                        return { bg: '#dcfce7', text: '#166534', border: '#bbf7d0' };
                                    };
                                    const obStyle = overallBadge(overallColor);

                                    return (
                                        <tr key={i} style={{ backgroundColor: rowBg }}>
                                            <td style={{ ...cellStyle, fontWeight: '600', position: 'sticky', left: 0, zIndex: 30, backgroundColor: rowBg }}>{formatDate(r.report_date)}</td>
                                            <td style={{ ...numStyle, position: 'sticky', left: '120px', zIndex: 30, backgroundColor: rowBg }}>{power ? Number(power).toLocaleString() : '-'}</td>
                                            <td style={{ ...numStyle, position: 'sticky', left: '230px', zIndex: 30, backgroundColor: rowBg }}>{load ? Number(load).toFixed(1) + '%' : '-'}</td>
                                            <td style={{ ...cellStyle, position: 'sticky', left: '320px', zIndex: 30, backgroundColor: rowBg }}>
                                                <div style={{ backgroundColor: obStyle.bg, color: obStyle.text, border: `1px solid ${obStyle.border}`, padding: '4px 8px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', fontWeight: '600' }}>
                                                    {overallColor === 'green' ? <CheckCircle size={12}/> : <AlertCircle size={12}/>}
                                                    {r.status}
                                                </div>
                                            </td>
                                            <td style={{ ...cellStyle, position: 'sticky', left: '440px', zIndex: 30, backgroundColor: rowBg, padding: '12px 0' }}>
                                                {renderParamCell('engspeed')}
                                            </td>
                                            <td style={{ ...cellStyle, position: 'sticky', left: '540px', zIndex: 30, backgroundColor: rowBg, boxShadow: '4px 0 4px -4px rgba(0,0,0,0.1)', textAlign: 'center' }}>
                                                <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                                                    <div style={{display:'flex', alignItems:'center', background:'#f3f4f6', borderRadius:'4px', padding:'2px', border: '1px solid #e5e7eb'}}>
                                                        <button onClick={() => handleDotClick(selectedVesselDetails.name, r, 'Analytical Report')} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: '4px', color: '#4b5563' }}><FileText size={16} /></button>
                                                        <button onClick={() => handleDotClick(selectedVesselDetails.name, r, 'Analytical Report', true)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: '4px', color: '#2563eb', borderLeft:'1px solid #d1d5db' }}><ArrowDownCircle size={14} /></button>
                                                    </div>
                                                </div>
                                            </td>
                                            <td style={cellStyle}>{renderParamCell('scavair')}</td>
                                            <td style={cellStyle}>{renderParamCell('pmax')}</td>
                                            <td style={cellStyle}>{renderParamCell('pcomp')}</td>
                                            <td style={cellStyle}>{renderParamCell('turbospeed')}</td>
                                            <td style={cellStyle}>{renderParamCell('sfoc')}</td>
                                            <td style={cellStyle}>{renderParamCell('foc')}</td>
                                            <td style={cellStyle}>{renderParamCell('exh_t/c_inlet')}</td>
                                            <td style={cellStyle}>{renderParamCell('exh_t/c_outlet')}</td>
                                            <td style={cellStyle}>{renderParamCell('exh_cylinder_outlet')}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        )}
      </div>

      {/* --- MODAL --- */}
      {isModalOpen && (() => {
         // ... [Modal Logic same as before] ...
         if (!modalData || !Array.isArray(modalData)) return null;

        const currentFilter = (filterStatus || 'ALL').toUpperCase();

        let visibleRows = modalData.filter(row => {
            const rowColor = (row.color || 'gray').toLowerCase();
            if (currentFilter === 'CRITICAL') return rowColor === 'red'; 
            if (currentFilter === 'WARNING') return rowColor === 'yellow'; 
            if (currentFilter === 'NORMAL') return rowColor === 'green' || rowColor === 'gray'; 
            return true;
        });

        visibleRows.sort((a, b) => Math.abs(b.devPct) - Math.abs(a.devPct));

        let headerColor = '#10b981';
        if (currentFilter === 'CRITICAL') headerColor = '#ef4444';
        if (currentFilter === 'WARNING') headerColor = '#f59e0b';

        const getRowStyle = (color) => {
            switch (color) {
                case 'red': return { borderLeft: '4px solid #ef4444', bg: '#fef2f2', text: '#b91c1c' };
                case 'yellow': return { borderLeft: '4px solid #f59e0b', bg: '#fffbeb', text: '#b45309' };
                case 'green': return { borderLeft: '4px solid #10b981', bg: '#f0fdf4', text: '#15803d' };
                default: return { borderLeft: '4px solid #d1d5db', bg: '#ffffff', text: '#374151' };
            }
        };

        return (
            <div className="modal-overlay" onClick={() => setIsModalOpen(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.6)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 9999, backdropFilter: 'blur(3px)' }}>
              <div className="modal-content" onClick={e => e.stopPropagation()} style={{ width: '900px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', backgroundColor: 'white', borderRadius: '12px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', overflow: 'hidden' }}>
                <div id="pdf-content" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                    <div style={{ padding: '16px 24px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f9fafb', flexShrink: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <h2 style={{ fontSize: '1.15rem', fontWeight: '700', color: '#111827', margin: 0 }}>{modalHeader}</h2>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', color: '#374151', backgroundColor: '#fff', padding: '4px 10px', borderRadius: '20px', border: '1px solid #e5e7eb' }}>
                                <span style={{ height: '10px', width: '10px', borderRadius: '50%', backgroundColor: headerColor, display: 'inline-block' }}></span>
                                <span style={{ fontWeight: '600', textTransform: 'uppercase', fontSize: '0.8rem' }}>Status: {filterStatus}</span>
                            </div>
                        </div>
                        <button className="modal-close-btn" onClick={() => setIsModalOpen(false)} style={{ border: 'none', background: '#e5e7eb', borderRadius: '4px', cursor: 'pointer', padding: '4px', display: 'flex' }}><X size={20} color="#4b5563" /></button>
                    </div>

                    <div className="modal-scroll-area" style={{ padding: '0', overflowY: 'auto', backgroundColor: '#ffffff' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                            <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                                <tr style={{ backgroundColor: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.05em', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
                                    <th style={{ padding: '10px 24px', textAlign: 'left', fontWeight: '600' }}>Parameter</th>
                                    <th style={{ padding: '10px 24px', textAlign: 'right', fontWeight: '600' }}>Baseline</th>
                                    <th style={{ padding: '10px 24px', textAlign: 'right', fontWeight: '600' }}>Actual</th>
                                    <th style={{ padding: '10px 24px', textAlign: 'right', fontWeight: '600' }}>Δ (Diff)</th>
                                    <th style={{ padding: '10px 24px', textAlign: 'right', fontWeight: '600' }}>Deviation %</th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleRows.length > 0 ? (
                                    visibleRows.map((row, index) => {
                                        const style = getRowStyle(row.color || 'gray');
                                        const diffPrefix = row.diff >= 0 ? '+' : '';
                                        const pctPrefix = row.devPct >= 0 ? '+' : '';
                                        
                                        return (
                                            <tr key={index} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: style.bg }}>
                                                <td style={{ padding: '10px 24px', borderLeft: style.borderLeft, fontWeight: '600', color: '#1f2937' }}>{row.parameter}</td>
                                                <td style={{ padding: '10px 24px', textAlign: 'right', fontFamily: 'monospace', color: '#6b7280' }}>{safeFixed(row.baseline)}</td>
                                                <td style={{ padding: '10px 24px', textAlign: 'right', fontFamily: 'monospace', color: '#111827', fontWeight: '700' }}>{safeFixed(row.actual)}</td>
                                                <td style={{ padding: '10px 24px', textAlign: 'right', fontFamily: 'monospace', color: style.text, fontWeight: '700' }}>{diffPrefix}{safeFixed(row.diff)}</td>
                                                <td style={{ padding: '10px 24px', textAlign: 'right', fontFamily: 'monospace', color: style.text, fontWeight: '700' }}>{row.baseline ? `${pctPrefix}${safeFixed(row.devPct, 1)}%` : '-'}</td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan="5" style={{ padding: '40px', textAlign: 'center', color: '#9ca3af', fontStyle: 'italic' }}>
                                            No {filterStatus.toLowerCase()} parameters found in this report.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    <div data-html2canvas-ignore="true" style={{ padding: '16px 24px', borderTop: '1px solid #e5e7eb', display: 'flex', gap: '12px', flexShrink: 0, backgroundColor: '#fff', justifyContent: 'flex-end' }}>
                        <button onClick={() => handlePdfAction('preview')} disabled={isDownloading} style={{ backgroundColor: '#fff', color: '#374151', border: '1px solid #d1d5db', padding: '8px 16px', borderRadius: '6px', fontSize: '0.875rem', fontWeight: '500', cursor: isDownloading ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: isDownloading ? 0.7 : 1 }}>{isDownloading ? <Loader2 size={16} className="animate-spin"/> : <Eye size={16}/>} Preview PDF</button>
                        <button onClick={() => handlePdfAction('download')} disabled={isDownloading} style={{ backgroundColor: '#111827', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '0.875rem', fontWeight: '500', cursor: isDownloading ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: isDownloading ? 0.7 : 1 }}>{isDownloading ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>} Export PDF</button>
                    </div>
                </div> 
              </div>
            </div>
        );
      })()}
    </div>
  );
}