import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import { 
  LineChart, Line, ReferenceDot, XAxis, YAxis, CartesianGrid, 
  ResponsiveContainer, Tooltip, Legend, ReferenceLine, ReferenceArea 
} from 'recharts';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import ozellarLogo from '../assets/250714_OzellarMarine-Logo-Final.png';

// =======================================================================
// MAIN ENGINE CONSTANTS
// =======================================================================

const MAIN_METRIC_MAPPING = {
  "SFOC": "sfoc_g_kwh",
  "Pmax": "max_combustion_pressure_bar",
  "Turbospeed": "turbocharger_speed_x1000_rpm",
  "EngSpeed": "engine_speed_rpm",
  "ScavAir": "scav_air_pressure_kg_cm2",
  "Exh_T/C_inlet": "exh_temp_tc_inlet_c",
  "Exh_Cylinder_outlet": "cyl_exhaust_gas_temp_outlet_c",
  "Exh_T/C_outlet": "exh_temp_tc_outlet_c",
  "FIPI": "fuel_inj_pump_index_mm",
  "FOC": "fuel_consumption_total_kg_h"
};

const MAIN_METRIC_UNITS = {
  "SFOC": "g/kWh", "Pmax": "bar", "Turbospeed": "×1000 RPM",
  "EngSpeed": "RPM", "ScavAir": "kg/cm²", "Exh_T/C_inlet": "°C",
  "Exh_Cylinder_outlet": "°C", "Exh_T/C_outlet": "°C", "FIPI": "mm", "FOC": "kg/h"
};

const MAIN_GRAPH_ORDER = [
  "SFOC", "Turbospeed", "Pmax", "EngSpeed", "ScavAir",
  "Exh_T/C_inlet", "Exh_Cylinder_outlet", "Exh_T/C_outlet", "FIPI", "FOC"
];

// =======================================================================
// UTILITY FUNCTIONS
// =======================================================================

const getMonthColor = (month) => {
  const monthColorMap = {
    '01': '#dc2626', '02': '#2563eb', '03': '#16a34a', '04': '#ca8a04',
    '05': '#9333ea', '06': '#c2410c', '07': '#059669', '08': '#7c3aed',
    '09': '#db2777', '10': '#0891b2', '11': '#65a30d', '12': '#dc2626'
  };
  if (!month) return '#dc2626';
  const monthNum = month.split('-')[1];
  return monthColorMap[monthNum] || '#dc2626';
};

const getMonthDisplayName = (month) => {
  const monthNames = {
    '01': 'Jan', '02': 'Feb', '03': 'Mar', '04': 'Apr',
    '05': 'May', '06': 'Jun', '07': 'Jul', '08': 'Aug',
    '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dec'
  };
  if (!month) return 'Unknown';
  const [year, monthNum] = month.split('-');
  return `${monthNames[monthNum] || monthNum} ${year}`;
};

const interpolateBaseline = (baselineData, targetLoad, metric) => {
  if (!baselineData || !baselineData[metric]) return null;
  const series = baselineData[metric];
  if (!series || series.length === 0) return null;
  
  const sortedSeries = series.slice().sort((a, b) => a.load - b.load);
  const exactMatch = sortedSeries.find(point => Math.abs(point.load - targetLoad) < 0.01);
  if (exactMatch) return exactMatch.value;
  
  for (let i = 0; i < sortedSeries.length - 1; i++) {
    const current = sortedSeries[i];
    const next = sortedSeries[i + 1];
    if (current.load <= targetLoad && targetLoad <= next.load) {
      const t = (targetLoad - current.load) / (next.load - current.load);
      return current.value + t * (next.value - current.value);
    }
  }
  return targetLoad <= sortedSeries[0].load ? sortedSeries[0].value : sortedSeries[sortedSeries.length - 1].value;
};

const getNiceNumber = (roughNumber) => {
  if (roughNumber <= 0) return 1;
  const exponent = Math.floor(Math.log10(roughNumber));
  const fraction = roughNumber / Math.pow(10, exponent);
  let niceFraction;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;
  return niceFraction * Math.pow(10, exponent);
};

const getYAxisDomain = (metricKey, baselineData, monthlyReports) => {
  const allValues = [];
  
  if (baselineData && baselineData[metricKey]) {
    baselineData[metricKey].forEach(point => {
      if (point.value != null && !isNaN(point.value)) allValues.push(point.value);
    });
  }
  
  if (monthlyReports && monthlyReports.length > 0) {
    monthlyReports.forEach(report => {
      if (report[metricKey] != null && !isNaN(report[metricKey])) {
        allValues.push(report[metricKey]);
      }
    });
  }
  
  if (allValues.length === 0) {
    const defaults = {
      "SFOC": [160, 200], "Pmax": [80, 140], "Turbospeed": [8, 16],
      "EngSpeed": [100, 130], "ScavAir": [1.5, 3.0],
      "Exh_T/C_inlet": [350, 450], "Exh_Cylinder_outlet": [300, 400],
      "Exh_T/C_outlet": [250, 350], "FIPI": [8, 16], "FOC": [1.5, 4.0]
    };
    return defaults[metricKey] || [0, 100];
  }
  
  const minValue = Math.min(...allValues);
  const maxValue = Math.max(...allValues);
  const range = maxValue - minValue;
  const expandedRange = range < 0.1 ? 0.1 : range;
  const padding = expandedRange * 0.15;
  
  let domainMin = minValue - padding;
  const enforcedMin = 0.0;
  domainMin = Math.max(domainMin, enforcedMin);
  
  let domainMax = maxValue + padding;
  const finalRange = domainMax - domainMin;
  const roughTickSize = finalRange / 4;
  const niceTickSize = getNiceNumber(roughTickSize);
  
  let niceDomainMin = Math.floor(domainMin / niceTickSize) * niceTickSize;
  let niceDomainMax = Math.ceil(domainMax / niceTickSize) * niceTickSize;
  
  niceDomainMin = Math.max(niceDomainMin, enforcedMin);
  
  if (niceDomainMax <= niceDomainMin) {
    niceDomainMax = niceDomainMin + niceTickSize;
  }
  
  return [niceDomainMin, niceDomainMax];
};

const getCustomTicks = (domain) => {
  const [min, max] = domain;
  const range = max - min;
  if (range <= 0) return [min, max];
  const tickInterval = getNiceNumber(range / 4);
  const ticks = [];
  let tick = Math.ceil(min / tickInterval) * tickInterval;
  while (tick <= max && ticks.length < 8) {
    ticks.push(Number(tick.toFixed(3)));
    tick += tickInterval;
  }
  if (ticks.length === 0 || ticks[0] > min) ticks.unshift(min);
  if (ticks[ticks.length - 1] < max) ticks.push(max);
  return ticks;
};

const interpolateLoadDiagramPower = (curves, targetRpm, curveKey) => {
  if (!curves || curves.length < 2 || targetRpm === null || targetRpm === undefined) return null;
  
  const targetRpmFloat = parseFloat(targetRpm);
  const sortedCurves = curves.slice().sort((a, b) => a.rpm - b.rpm);
  
  let lowerPoint = null;
  let upperPoint = null;
  
  for (let i = 0; i < sortedCurves.length; i++) {
    if (sortedCurves[i].rpm <= targetRpmFloat) {
      lowerPoint = sortedCurves[i];
    }
    if (sortedCurves[i].rpm >= targetRpmFloat) {
      upperPoint = sortedCurves[i];
      break;
    }
  }
  
  if (!lowerPoint && upperPoint) return upperPoint[curveKey];
  if (lowerPoint && !upperPoint) return lowerPoint[curveKey];
  if (lowerPoint === upperPoint) return lowerPoint[curveKey];
  
  if (lowerPoint && upperPoint) {
    const x1 = lowerPoint.rpm;
    const y1 = lowerPoint[curveKey];
    const x2 = upperPoint.rpm;
    const y2 = upperPoint[curveKey];
    
    if (x1 === x2) return y1;
    
    const interpolatedValue = y1 + (targetRpmFloat - x1) * (y2 - y1) / (x2 - x1);
    return interpolatedValue;
  }
  
  return null;
};

const getLoadDiagramYDomain = (data) => {
  if (!data || !data.propeller_curves || data.propeller_curves.length === 0) return [0, 15000];
  
  const allPowers = data.propeller_curves.flatMap(p => [p.power_service_kw, p.power_design_kw]);
  const maxFixedPower = Math.max(data.fixed_limits.mcr_power_kw, data.fixed_limits.csr_power_kw);
  const maxPointPower = data.actual_operating_point?.power_kw || 0;
  const maxValue = Math.max(...allPowers, maxFixedPower, maxPointPower);
  
  const range = maxValue - 0;
  const padding = range * 0.15;
  
  const niceDomainMax = Math.ceil((maxValue + padding) / 1000) * 1000;
  
  return [0, niceDomainMax];
};

// =======================================================================
// CHART COMPONENTS
// =======================================================================

const CustomColoredXMarker = ({ cx, cy, fill }) => (
  <g>
    <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} stroke={fill} strokeWidth={3} />
    <line x1={cx - 4} y1={cy + 4} x2={cx + 4} y2={cy - 4} stroke={fill} strokeWidth={3} />
  </g>
);

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div style={{ 
        backgroundColor: 'white', 
        padding: '12px 16px', 
        border: '2px solid #e2e8f0', 
        borderRadius: '8px',
        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
      }}>
        <p style={{ margin: '0 0 8px 0', fontWeight: '700', color: '#1e293b' }}>{`Load: ${label}%`}</p>
        {payload.map((pld, index) => (
          <p key={index} style={{ color: pld.color, margin: '4px 0', fontWeight: '600' }}>
            {`${pld.name}: ${pld.value?.toFixed(2)}`}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const CustomInlineLegend = ({ monthlyReports }) => {
  const legendItems = [
    { value: 'Shop Trial Baseline', type: 'line', color: '#ca8a04' }
  ];
  
  monthlyReports.forEach((report) => {
    legendItems.push({
      value: report.displayName || getMonthDisplayName(report.month),
      type: 'symbol',
      color: report.color
    });
  });
  
  return (
    <div style={{ display: 'flex', justifyContent: 'center', gap: '24px', padding: '16px', flexWrap: 'wrap' }}>
      {legendItems.map((item, index) => (
        <div key={index} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {item.type === 'line' ? (
            <div style={{ width: '32px', height: '3px', backgroundColor: item.color, borderRadius: '2px' }} />
          ) : (
            <span style={{ color: item.color, fontSize: '22px', fontWeight: 'bold' }}>×</span>
          )}
          <span style={{ fontSize: '14px', fontWeight: '600', color: '#475569' }}>{item.value}</span>
        </div>
      ))}
    </div>
  );
};

// =======================================================================
// MAIN COMPONENT
// =======================================================================

export default function MainEngineView({ shipId, fleet, apiService }) {
  const [timeFilter, setTimeFilter] = useState("current");
  const [monthlyReports, setMonthlyReports] = useState([]);
  const [historicalReports, setHistoricalReports] = useState([]);
  const [baseline, setBaseline] = useState({});
  const [baselineSource, setBaselineSource] = useState(null);
  const [currentReferenceMonth, setCurrentReferenceMonth] = useState(null);
  const [selectedMetric, setSelectedMetric] = useState("all");
  const [loadDiagramData, setLoadDiagramData] = useState(null);
  const [loading, setLoading] = useState(false);

  console.log('🚢 MainEngineView - shipId:', shipId, 'timeFilter:', timeFilter);

  // ✅ CRITICAL FIX: Load baseline from API with proper dependencies
  useEffect(() => {
    if (baselineSource === 'upload' || !shipId) {
      console.log('⏭️ Skipping baseline load (upload or no shipId)');
      return;
    }
    
    const ship = fleet.find(s => s.id === shipId);
    if (!ship) {
      console.log('⚠️ Ship not found in fleet');
      return;
    }
    
    const imoNumber = parseInt(ship.imo || ship.imo_number);
    if (!imoNumber) {
      console.log('⚠️ No IMO number found');
      return;
    }
    
    console.log('📡 Loading baseline for IMO:', imoNumber);
    setLoading(true);
    
    apiService.getBaseline(imoNumber)
      .then(res => {
        console.log('✅ Baseline API response received');
        if (res.baseline_data && Array.isArray(res.baseline_data)) {
          const transformedBaseline = {};
          
          Object.entries(MAIN_METRIC_MAPPING).forEach(([frontendKey, backendKey]) => {
            const points = res.baseline_data
              .filter(point => point[backendKey] !== null && point[backendKey] !== undefined)
              .map(point => ({ load: point.load_percentage, value: point[backendKey] }))
              .sort((a, b) => a.load - b.load);
            
            if (points.length > 0) {
              transformedBaseline[frontendKey] = points;
            }
          });
          
          if (Object.keys(transformedBaseline).length > 0) {
            console.log('✅ Baseline transformed:', Object.keys(transformedBaseline).length, 'metrics');
            setBaseline(transformedBaseline);
            setBaselineSource('api');
          }
        }
      })
      .catch(error => {
        console.error('❌ Failed to load baseline:', error);
      })
      .finally(() => setLoading(false));
  }, [shipId, fleet, baselineSource, apiService]);

  // ✅ CRITICAL FIX: Load historical data with proper dependency array
  const loadHistoricalData = useCallback(async () => {
    if (!shipId || timeFilter === "current") {
      console.log('⏭️ Skipping historical load (current filter or no shipId)');
      setHistoricalReports([]);
      return;
    }
    
    const ship = fleet.find(s => s.id === shipId);
    if (!ship) {
      console.log('⚠️ Ship not found for historical data');
      return;
    }
    
    const imoNumber = parseInt(ship.imo || ship.imo_number);
    if (!imoNumber) {
      console.log('⚠️ No IMO for historical data');
      return;
    }
    
    console.log('📡 Loading historical data:', timeFilter, 'for IMO:', imoNumber);
    setLoading(true);
    
    try {
      const data = await apiService.getPerformanceData(imoNumber, timeFilter, currentReferenceMonth);
      
      if (data.monthly_performance_list && data.monthly_performance_list.length > 0) {
        console.log('✅ Historical data loaded:', data.monthly_performance_list.length, 'reports');
        const transformedHistorical = data.monthly_performance_list.map(report => ({
          month: report.report_month,
          load: report.load_percentage,
          SFOC: report.sfoc_g_kwh,
          Pmax: report.max_combustion_pressure_bar,
          Turbospeed: report.turbocharger_speed_x1000_rpm,
          EngSpeed: report.engine_speed_rpm,
          ScavAir: report.scav_air_pressure_kg_cm2,
          "Exh_T/C_inlet": report.exh_temp_tc_inlet_c,
          "Exh_Cylinder_outlet": report.cyl_exhaust_gas_temp_outlet_c,
          "Exh_T/C_outlet": report.exh_temp_tc_outlet_c,
          FIPI: report.fuel_inj_pump_index_mm,
          FOC: report.fuel_consumption_total_kg_h,
          color: getMonthColor(report.report_month),
          displayName: getMonthDisplayName(report.report_month),
          report_id: report.report_id
        }));
        
        setHistoricalReports(transformedHistorical);
      } else {
        console.log('⚠️ No historical data found');
        setHistoricalReports([]);
      }
    } catch (error) {
      console.error('❌ Failed to load historical data:', error);
      setHistoricalReports([]);
    } finally {
      setLoading(false);
    }
  }, [shipId, timeFilter, currentReferenceMonth, fleet, apiService]);

  // ✅ CRITICAL FIX: Trigger historical load when dependencies change
  useEffect(() => {
    console.log('🔄 Historical data effect triggered');
    loadHistoricalData();
  }, [loadHistoricalData]);

  const allMonthlyReports = useMemo(() => {
    if (timeFilter === "current") {
      return monthlyReports;
    } else {
      const combined = [...monthlyReports, ...historicalReports];
      const uniqueByMonth = combined.reduce((acc, report) => {
        if (!acc[report.month]) {
          acc[report.month] = report;
        }
        return acc;
      }, {});
      return Object.values(uniqueByMonth).sort((a, b) => b.month.localeCompare(a.month));
    }
  }, [monthlyReports, historicalReports, timeFilter]);

  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    
    try {
      setLoading(true);
      const response = await apiService.uploadCsv(shipId, file);
      
      if (response.graph_data) {
        // Transform baseline
        const transformedBaseline = {};
        const shopTrialData = response.graph_data.shop_trial_baseline;
        
        Object.entries(MAIN_METRIC_MAPPING).forEach(([frontendKey, backendKey]) => {
          const points = shopTrialData
            .filter(point => point[backendKey] !== null && point[backendKey] !== undefined)
            .map(point => ({ load: point.load_percentage, value: point[backendKey] }))
            .sort((a, b) => a.load - b.load);
          
          if (points.length > 0) {
            transformedBaseline[frontendKey] = points;
          }
        });
        
        setBaseline(transformedBaseline);
        setBaselineSource('upload');
        
        // Load diagram data
        if (response.graph_data.engine_load_diagram_data) {
          setLoadDiagramData(response.graph_data.engine_load_diagram_data);
        }
        
        // Monthly report
        const monthlyPoint = response.graph_data.monthly_performance;
        const currentMonth = response.graph_data.report_info?.report_month || new Date().toISOString().slice(0, 7);
        
        setCurrentReferenceMonth(currentMonth);
        
        const newReport = {
          month: currentMonth,
          load: monthlyPoint.load_percentage || 0,
          color: getMonthColor(currentMonth),
          displayName: getMonthDisplayName(currentMonth)
        };
        
        Object.entries(MAIN_METRIC_MAPPING).forEach(([frontendKey, backendKey]) => {
          newReport[frontendKey] = monthlyPoint[backendKey] || null;
        });
        
        setMonthlyReports([newReport]);
        alert(response.message || '✅ Upload successful!');
      }
    } catch (error) {
      console.error('Upload failed:', error);
      alert(`❌ Upload failed: ${error.message}`);
    } finally {
      setLoading(false);
    }
  };

  const renderEngineLoadDiagram = () => {
    if (!loadDiagramData) return null;
    
    const { propeller_curves, actual_operating_point, fixed_limits } = loadDiagramData;
    const { mcr_power_kw, csr_power_kw, barred_speed_rpm_start, barred_speed_rpm_end } = fixed_limits;
    const yDomain = getLoadDiagramYDomain(loadDiagramData);
    
    const chartData = propeller_curves.map(p => ({
      rpm: p.rpm,
      power_design_kw: p.power_design_kw,
      power_service_kw: p.power_service_kw
    }));
    
    const actualRpm = actual_operating_point.rpm;
    
    return (
      <Card className="load-diagram-card" style={{ marginBottom: '20px' }}>
        <CardHeader>
          <CardTitle>Engine Load Diagram</CardTitle>
          <CardDescription>
            Operating Point on Engine Load Diagram (10% Sea Margin; Barred {barred_speed_rpm_start}-{barred_speed_rpm_end} rpm)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div style={{ width: '100%', height: '450px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ left: 60, right: 20, top: 20, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                
                {barred_speed_rpm_start && barred_speed_rpm_end && (
                  <ReferenceArea 
                    x1={barred_speed_rpm_start} 
                    x2={barred_speed_rpm_end} 
                    y1={yDomain[0]} 
                    y2={yDomain[1]} 
                    stroke="none" 
                    fill="#ffcc80" 
                    fillOpacity={0.4} 
                  />
                )}
                
                <XAxis 
                  dataKey="rpm" 
                  type="number" 
                  domain={[30, 'dataMax']} 
                  label={{ value: 'Engine Speed (rpm)', position: 'insideBottom', offset: -10 }} 
                  allowDecimals={false}
                  tickCount={10}
                />
                
                <YAxis 
                  width={70} 
                  domain={yDomain} 
                  label={{ value: 'Power (kW)', angle: -90, position: 'insideLeft', offset: 10 }} 
                  tickFormatter={(v) => v.toFixed(0)}
                />
                
                <Tooltip />
                <Legend />
                
                {mcr_power_kw && <ReferenceLine y={mcr_power_kw} stroke="#16a34a" strokeWidth={2} />}
                {csr_power_kw && <ReferenceLine y={csr_power_kw} stroke="#ca8a04" strokeWidth={2} strokeDasharray="5 5" />}
                
                <Line type="monotone" dataKey="power_design_kw" stroke="#f97316" strokeWidth={2} dot={false} name="Design Propeller" />
                <Line type="monotone" dataKey="power_service_kw" stroke="#3b82f6" strokeWidth={2} strokeDasharray="3 3" dot={false} name="Service Propeller" />
                
                {actual_operating_point.rpm && actual_operating_point.power_kw && (
                  <ReferenceDot 
                    x={actual_operating_point.rpm} 
                    y={actual_operating_point.power_kw} 
                    shape={<CustomColoredXMarker cx={0} cy={0} fill="#000000" />} 
                    fill="#000000"
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
          
          {/* Data Table */}
          <div style={{ marginTop: '20px', padding: '20px', background: '#f8fafc', borderRadius: '8px' }}>
            <h4 style={{ fontWeight: 'bold', marginBottom: '12px' }}>Engine Load Diagram Data</h4>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                  <th style={{ padding: '8px', textAlign: 'left' }}>Parameter</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Value</th>
                  <th style={{ padding: '8px', textAlign: 'left' }}>Unit</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: '8px' }}>Actual Engine Speed</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{actualRpm?.toFixed(1) || 'N/A'}</td>
                  <td style={{ padding: '8px' }}>rpm</td>
                </tr>
                <tr>
                  <td style={{ padding: '8px' }}>Actual Power</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{actual_operating_point.power_kw?.toFixed(0) || 'N/A'}</td>
                  <td style={{ padding: '8px' }}>kW</td>
                </tr>
                <tr>
                  <td style={{ padding: '8px' }}>SMCR Power</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{mcr_power_kw?.toFixed(0) || 'N/A'}</td>
                  <td style={{ padding: '8px' }}>kW</td>
                </tr>
                <tr>
                  <td style={{ padding: '8px' }}>CSR Power</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{csr_power_kw?.toFixed(0) || 'N/A'}</td>
                  <td style={{ padding: '8px' }}>kW</td>
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    );
  };

  const renderSummaryTable = () => {
    if (timeFilter !== "current") return null;
    if (!allMonthlyReports.length || !baseline || Object.keys(baseline).length === 0) return null;
    
    const currentMonthReport = allMonthlyReports[0];
    if (!currentMonthReport) return null;
    
    const load = currentMonthReport.load || 0;
    
    return (
      <Card className="summary-table-card" style={{ marginBottom: '20px' }}>
        <CardHeader>
          <CardTitle>Performance Summary @ {load}% Load - {currentMonthReport.displayName}</CardTitle>
          <CardDescription>Baseline vs Actual Performance Comparison</CardDescription>
        </CardHeader>
        <CardContent>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #ddd' }}>
                <th style={{ padding: '8px', textAlign: 'left' }}>Parameter</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Baseline</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Actual</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Δ</th>
                <th style={{ padding: '8px', textAlign: 'right' }}>Deviation %</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(MAIN_METRIC_MAPPING).map((metricKey) => {
                const unit = MAIN_METRIC_UNITS[metricKey];
                const baselineValue = interpolateBaseline(baseline, load, metricKey) ?? 0;
                const actualValue = currentMonthReport[metricKey] ?? baselineValue;
                const delta = actualValue - baselineValue;
                const deviationPercent = baselineValue !== 0 ? (delta / baselineValue) * 100 : 0;
                
                const criticalThreshold = 5;
                const mainDangerIfLow = ['Pmax', 'ScavAir', 'EngSpeed', 'Turbospeed'];
                const isDangerIfLow = mainDangerIfLow.includes(metricKey);
                
                let rowClass = '';
                let textColor = '#1e293b';
                
                if (Math.abs(deviationPercent) > criticalThreshold) {
                  if (isDangerIfLow) {
                    if (deviationPercent < -criticalThreshold) {
                      rowClass = 'error-row';
                      textColor = '#dc2626';
                    } else {
                      rowClass = 'success-row';
                      textColor = '#16a34a';
                    }
                  } else {
                    if (deviationPercent > criticalThreshold) {
                      rowClass = 'error-row';
                      textColor = '#dc2626';
                    } else {
                      rowClass = 'success-row';
                      textColor = '#16a34a';
                    }
                  }
                }
                
                return (
                  <tr key={metricKey} className={rowClass} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '8px' }}>{metricKey} (<span style={{ color: '#64748b' }}>{unit}</span>)</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{baselineValue.toFixed(2)}</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{actualValue.toFixed(2)}</td>
                    <td style={{ padding: '8px', textAlign: 'right', color: textColor, fontWeight: 'bold' }}>
                      {delta >= 0 ? '+' : ''}{delta.toFixed(2)}
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right', color: textColor, fontWeight: 'bold' }}>
                      {deviationPercent >= 0 ? '+' : ''}{deviationPercent.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    );
  };

  const renderAllCharts = () => {
    if (!baseline || Object.keys(baseline).length === 0) return null;
    
    return (
      <>
        {renderSummaryTable()}
        <div className="charts-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '20px', marginTop: '20px' }}>
          {MAIN_GRAPH_ORDER.map((metricKey) => {
            const uniqueChartDataMap = new Map();
            baseline[metricKey]?.forEach(p => {
              if (!uniqueChartDataMap.has(p.load)) {
                uniqueChartDataMap.set(p.load, { x: p.load, y: p.value });
              }
            });
            const chartData = Array.from(uniqueChartDataMap.values());
            
            const yDomain = getYAxisDomain(metricKey, { [metricKey]: baseline[metricKey] }, allMonthlyReports);
            const customTicks = getCustomTicks(yDomain);
            const unit = MAIN_METRIC_UNITS[metricKey];
            
            return (
              <Card key={metricKey} className="chart-card">
                <CardHeader>
                  <CardTitle>{metricKey}</CardTitle>
                  <CardDescription>{unit} vs Load</CardDescription>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={chartData} margin={{ left: 8, right: 8, top: 8, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis 
                        dataKey="x" 
                        type="number" 
                        domain={[0, 110]} 
                        ticks={[25, 50, 75, 100, 110]} 
                        tickFormatter={(v) => `${v}%`} 
                      />
                      <YAxis 
                        width={50} 
                        domain={yDomain} 
                        ticks={customTicks} 
                        tickFormatter={(v) => v.toFixed(1)} 
                      />
                      <Line 
                        type="monotone" 
                        dataKey="y" 
                        stroke="#ca8a04" 
                        strokeWidth={2} 
                        dot={true} 
                        name="Shop Trial Baseline" 
                      />
                      {allMonthlyReports.map((report) => (
                        <ReferenceDot
                          key={report.month}
                          x={report.load}
                          y={report[metricKey] ?? interpolateBaseline(baseline, report.load, metricKey) ?? 0}
                          shape={<CustomColoredXMarker />}
                          fill={report.color}
                        />
                      ))}
                      <Tooltip content={<CustomTooltip />} />
                      <Legend content={<CustomInlineLegend monthlyReports={allMonthlyReports} />} />
                    </LineChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </>
    );
  };

  const downloadPDF = async () => {
    let pdf;
    let fileName = 'main-engine-performance.pdf';
    const elementsToRevert = [];
    
    try {
      pdf = new jsPDF('p', 'mm', 'a4');
      const margin = 10;
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const contentWidth = pageWidth - 2 * margin;
      
      const ship = fleet.find(s => s.id === shipId);
      const shipName = ship?.name || 'Unknown Vessel';
      const reportMonth = allMonthlyReports?.[0]?.month || new Date().toISOString().slice(0, 7);
      const reportMonthFormatted = getMonthDisplayName(reportMonth);
      
      const monthPart = reportMonthFormatted.replace(/\s+/g, '');
      const vesselPart = shipName.replace(/[^a-z0-9]/gi, '_');
      fileName = `main-engine-${monthPart}-${vesselPart}.pdf`;
      
      // Temporarily resize charts
      document.querySelectorAll('.chart-card').forEach(el => {
        const oldWidth = el.style.width;
        const oldHeight = el.style.height;
        elementsToRevert.push({ el, oldWidth, oldHeight });
        el.style.width = '650px';
        el.style.height = '360px';
      });
      
      // Header
      pdf.addImage(ozellarLogo, 'PNG', margin, 10, 35, 15);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text(`Main Engine Performance Analysis Report - ${shipName}`, margin + 45, 18);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      pdf.text(`Report Month: ${reportMonthFormatted}`, margin + 45, 25);
      
      let currentY = 45;
      
      const addElementToPDF = async (element, title) => {
        const canvas = await html2canvas(element, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
        });
        
        const imgData = canvas.toDataURL('image/png');
        const imgWidth = contentWidth;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        
        const sectionHeight = imgHeight + 15;
        const availableSpace = pageHeight - currentY - margin;
        
        if (sectionHeight > availableSpace) {
          pdf.addPage();
          currentY = margin + 10;
        }
        
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(13);
        pdf.text(title, margin, currentY);
        pdf.addImage(imgData, 'PNG', margin, currentY + 5, imgWidth, imgHeight);
        
        currentY += imgHeight + 15;
        
        if (currentY > pageHeight - 40) {
          pdf.addPage();
          currentY = margin + 10;
        }
      };
      
      // Summary Table
      const summary = document.querySelector('.summary-table-card');
      if (summary) {
        const cardHeader = summary.querySelector('[class*="card-header"]');
        const originalDisplay = cardHeader ? cardHeader.style.display : null;
        if (cardHeader) cardHeader.style.display = 'none';
        
        const tableContent = summary.querySelector('[class*="card-content"]') || summary;
        await addElementToPDF(tableContent, '1. Parameter Deviations vs Baseline');
        
        if (cardHeader && originalDisplay !== null) cardHeader.style.display = originalDisplay;
      }
      
      // Load Diagram
      const loadDiagram = document.querySelector('.load-diagram-card');
      if (loadDiagram) {
        await addElementToPDF(loadDiagram, '2. Engine Load Diagram');
      }
      
      // Charts
      const charts = document.querySelectorAll('.charts-grid .chart-card');
      let index = 3;
      
      for (const chart of charts) {
        const title = chart.querySelector('[class*="card-title"]')?.textContent || 'Chart';
        await addElementToPDF(chart, `${index}. ${title} vs Load`);
        index++;
      }
      
    } catch (err) {
      console.error('PDF generation failed:', err);
      alert('❌ PDF generation failed: ' + err.message);
    } finally {
      elementsToRevert.forEach(({ el, oldWidth, oldHeight }) => {
        if (document.body.contains(el)) {
          el.style.width = oldWidth;
          el.style.height = oldHeight;
        }
      });
      
      if (pdf) {
        pdf.save(fileName);
      }
    }
  };

  if (loading && !baseline) {
    return <div style={{ padding: '20px' }}>Loading main engine data...</div>;
  }

  const series = baseline[selectedMetric] ?
    baseline[selectedMetric]
      .filter((point, index, arr) => arr.findIndex(p => p.load === point.load) === index)
      .map(p => ({ load: p.load, value: p.value })) : [];

  const deviation = useMemo(() => {
    if (selectedMetric === "all" || selectedMetric === "EngineLoadDiagram") return null;
    const currentMonthReport = allMonthlyReports[0];
    if (!currentMonthReport) return null;
    const baseAt = interpolateBaseline(baseline, currentMonthReport.load, selectedMetric);
    if (baseAt == null) return null;
    const monthlyVal = currentMonthReport[selectedMetric] ?? baseAt;
    const diff = monthlyVal - baseAt;
    const pct = (diff / baseAt) * 100;
    return { baseAt, monthlyVal, diff, pct };
  }, [baseline, allMonthlyReports, selectedMetric]);

  return (
    <div style={{ padding: '20px' }}>
      <div style={{ display: 'flex', gap: '15px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <Select value={selectedMetric} onChange={(e) => setSelectedMetric(e.target.value)} style={{ minWidth: '250px' }}>
          <option value="all">All Metrics (Grid + Summary)</option>
          {loadDiagramData && <option value="EngineLoadDiagram">Engine Load Diagram</option>}
          {Object.keys(MAIN_METRIC_MAPPING).map(metricKey => (
            <option key={metricKey} value={metricKey}>
              {metricKey} ({MAIN_METRIC_UNITS[metricKey]})
            </option>
          ))}
        </Select>

        <Select value={timeFilter} onChange={(e) => setTimeFilter(e.target.value)} style={{ minWidth: '180px' }}>
          <option value="current">Current Month</option>
          <option value="2months">Last 2 Months</option>
          <option value="3months">Last 3 Months</option>
          <option value="6months">Last 6 Months</option>
        </Select>

        <input type="file" accept=".pdf" style={{ display: 'none' }} id="monthly-pdf-upload" onChange={handleFileUpload} />
        <Button variant="outline" size="sm" onClick={() => document.getElementById('monthly-pdf-upload')?.click()}>
          Upload Monthly PDF
        </Button>
        <Button variant="secondary" size="sm" onClick={downloadPDF}>Download PDF</Button>
      </div>

      {selectedMetric === "EngineLoadDiagram" && renderEngineLoadDiagram()}
      
      {selectedMetric === "all" ? (
        <>
          {renderEngineLoadDiagram()}
          {renderAllCharts()}
        </>
      ) : selectedMetric !== "EngineLoadDiagram" ? (
        <Card>
          <CardHeader>
            <CardTitle>Baseline vs Monthly - {selectedMetric}</CardTitle>
            <CardDescription>
              {allMonthlyReports.length > 0
                ? `Showing ${allMonthlyReports.length} month(s) - ${timeFilter === "current" ? "Current month only" : timeFilter.replace('months', ' months')}`
                : "Upload monthly PDF to overlay data points"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="main-chart-container" style={{ width: '100%', height: '400px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ left: 16, right: 16, top: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis 
                    dataKey="load" 
                    type="number" 
                    domain={[0, 110]} 
                    ticks={[25, 50, 75, 100, 110]} 
                    tickFormatter={(v) => `${v}%`} 
                  />
                  <YAxis 
                    width={50} 
                    domain={getYAxisDomain(selectedMetric, baseline, allMonthlyReports)}
                    ticks={getCustomTicks(getYAxisDomain(selectedMetric, baseline, allMonthlyReports))}
                    tickFormatter={(v) => v.toFixed(1)} 
                  />
                  <Line 
                    type="monotone" 
                    dataKey="value" 
                    stroke="#ca8a04" 
                    strokeWidth={2} 
                    dot={true} 
                    name="Shop Trial Baseline" 
                  />
                  {allMonthlyReports.map((report) => (
                    <ReferenceDot
                      key={report.month}
                      x={report.load}
                      y={report[selectedMetric] ?? interpolateBaseline(baseline, report.load, selectedMetric) ?? 0}
                      shape={<CustomColoredXMarker />}
                      fill={report.color}
                    />
                  ))}
                  <Tooltip content={<CustomTooltip />} />
                  <Legend content={<CustomInlineLegend monthlyReports={allMonthlyReports} />} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px', marginTop: '20px' }}>
        <Card>
          <CardHeader>
            <CardTitle>Selected Ship</CardTitle>
            <CardDescription>{fleet.find(s => s.id === shipId)?.name}</CardDescription>
          </CardHeader>
          <CardContent>
            {allMonthlyReports[0] && selectedMetric !== "all" && selectedMetric !== "EngineLoadDiagram" ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span>Load:</span>
                  <span style={{ fontWeight: 'bold' }}>{allMonthlyReports[0].load}%</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span>{selectedMetric}:</span>
                  <span style={{ fontWeight: 'bold' }}>
                    {(allMonthlyReports[0][selectedMetric] ?? interpolateBaseline(baseline, allMonthlyReports[0].load, selectedMetric))?.toFixed(1)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Historical points:</span>
                  <span style={{ fontWeight: 'bold' }}>{allMonthlyReports.length}</span>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', color: '#999' }}>
                {selectedMetric === "all" || selectedMetric === "EngineLoadDiagram" ? "Select a specific metric to view details" : "Awaiting monthly upload..."}
              </div>
            )}
          </CardContent>
        </Card>

        {selectedMetric !== "all" && selectedMetric !== "EngineLoadDiagram" && (
          <Card>
            <CardHeader>
              <CardTitle>Deviation</CardTitle>
              <CardDescription>Difference from baseline at same load</CardDescription>
            </CardHeader>
            <CardContent>
              {deviation ? (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span>Baseline:</span>
                    <span style={{ fontWeight: 'bold' }}>{deviation.baseAt.toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span>Monthly:</span>
                    <span style={{ fontWeight: 'bold' }}>{deviation.monthlyVal.toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span>Diff:</span>
                    <span style={{ fontWeight: 'bold', color: deviation.diff >= 0 ? '#dc2626' : '#16a34a' }}>
                      {deviation.diff >= 0 ? '+' : ''}{deviation.diff.toFixed(2)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Deviation %:</span>
                    <span style={{ fontWeight: 'bold', color: deviation.pct >= 0 ? '#dc2626' : '#16a34a' }}>
                      {deviation.pct >= 0 ? '+' : ''}{deviation.pct.toFixed(2)}%
                    </span>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', color: '#999' }}>Upload a monthly PDF to see deviation</div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}