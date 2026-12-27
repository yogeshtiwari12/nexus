"use client";

import React, { useState } from "react";

interface BreakdownItem {
  label: string;
  count: number;
}

export interface HotelDashboardData {
  date?: string | null;
  summary?: Record<string, any> | null;
  todayActivity?: Record<string, any> | null;
  financialSummary?: Record<string, any> | null;
  analytics?: Record<string, any> | null;
  toolsCalledCount?: number | null;
  toolsExecuted?: Array<{ name: string; durationMs?: number; isError?: boolean }> | null;
  rooms?: any[] | null;
  bookings?: any[] | null;
  operations?: any[] | null;
  guests?: any[] | null;
  staff?: any[] | null;
}

function buildPieSlices(
  segments: Array<{ label: string; value: number; color: string }>,
  radius: number
) {
  const total = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const circ = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return {
    total,
    circ,
    slices: segments.map((seg) => {
      const val = Math.max(0, seg.value);
      const frac = total > 0 ? val / total : 0;
      const dashLen = frac * circ;
      const dashOffset = -offsetAcc;
      offsetAcc += dashLen;
      return {
        ...seg,
        pct: total > 0 ? Math.round(frac * 100) : 0,
        dashLen,
        dashOffset,
      };
    }),
  };
}

function SvgRadarChart({
  axes,
  hoveredIdx,
  onHover,
}: {
  axes: Array<{ label: string; fullName: string; pct: number }>;
  hoveredIdx: number | null;
  onHover: (idx: number | null) => void;
}) {
  const cx = 110;
  const cy = 78;
  const maxR = 47;
  const n = axes.length;

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / n - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
      labelX: cx + Math.cos(angle) * (maxR + 10),
      labelY: cy + Math.sin(angle) * (maxR + 11),
    };
  };

  const ringLevels = [0.33, 0.66, 1];
  const dataPoints = axes.map((ax, i) => pointAt(i, Math.min(1, Math.max(0, ax.pct / 100))));
  const dataPolygon = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <svg
      viewBox="0 0 220 156"
      style={{ width: "100%", height: 142, display: "block" }}
      onMouseLeave={() => onHover(null)}
    >
      {ringLevels.map((lvl) => {
        const pts = axes
          .map((_, i) => {
            const p = pointAt(i, lvl);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(" ");
        return (
          <polygon
            key={lvl}
            points={pts}
            fill="none"
            stroke="#243247"
            strokeWidth={lvl === 1 ? "1.1" : "0.8"}
            strokeDasharray={lvl === 1 ? undefined : "2 2"}
          />
        );
      })}

      {axes.map((ax, i) => {
        const edge = pointAt(i, 1);
        const isHot = hoveredIdx === i;
        return (
          <line
            key={ax.label}
            x1={cx}
            y1={cy}
            x2={edge.x}
            y2={edge.y}
            stroke={isHot ? "#22d3ee" : "#243247"}
            strokeWidth={isHot ? "1.2" : "0.85"}
          />
        );
      })}

      <polygon
        points={dataPolygon}
        fill="rgba(16, 185, 129, 0.22)"
        stroke="#22d3ee"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />

      {axes.map((ax, i) => {
        const pt = dataPoints[i];
        const lbl = pointAt(i, 1);
        const anchor = Math.abs(lbl.labelX - cx) < 10 ? "middle" : lbl.labelX > cx ? "start" : "end";
        const isHot = hoveredIdx === i;
        return (
          <g
            key={ax.label}
            style={{ cursor: "pointer" }}
            onMouseEnter={() => onHover(i)}
          >
            <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
            <circle
              cx={pt.x}
              cy={pt.y}
              r={isHot ? "4.3" : "2.8"}
              fill={isHot ? "#22d3ee" : "#10b981"}
              stroke="#06090d"
              strokeWidth="1.1"
            />
            <text
              x={lbl.labelX}
              y={lbl.labelY}
              textAnchor={anchor}
              dominantBaseline="middle"
              fill={isHot ? "#f1f5f9" : "#94a3b8"}
              fontSize={isHot ? "9.2" : "8.5"}
              fontWeight={isHot ? "600" : "400"}
              fontFamily="monospace"
            >
              {ax.label} {Math.round(ax.pct)}%
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function SvgVerticalColumnChart({
  items,
  palette,
  hoveredIdx,
  onHover,
}: {
  items: BreakdownItem[];
  palette: Record<string, string>;
  hoveredIdx: number | null;
  onHover: (idx: number | null) => void;
}) {
  const maxVal = Math.max(1, ...items.map((x) => x.count));
  const chartW = 240;
  const chartH = 124;
  const padX = 14;
  const baseLineY = 96;
  const maxBarH = 68;
  const colSlot = (chartW - padX * 2) / Math.max(1, items.length);
  const barW = Math.min(24, colSlot * 0.54);

  const shortMap: Record<string, string> = {
    CONFIRMED: "CONF",
    CHECKED_IN: "IN",
    CHECKED_OUT: "OUT",
    CANCELLED: "CANC",
  };

  return (
    <svg
      viewBox={`0 0 ${chartW} ${chartH}`}
      style={{ width: "100%", maxHeight: 132, height: "auto", display: "block" }}
      onMouseLeave={() => onHover(null)}
    >
      {[0.5, 1].map((frac) => {
        const y = baseLineY - maxBarH * frac;
        return (
          <line
            key={frac}
            x1={padX}
            y1={y}
            x2={chartW - padX}
            y2={y}
            stroke="#182230"
            strokeWidth="0.8"
            strokeDasharray="3 3"
          />
        );
      })}

      <line x1={padX} y1={baseLineY} x2={chartW - padX} y2={baseLineY} stroke="#283548" strokeWidth="1" />

      {items.map((item, idx) => {
        const barH = item.count > 0 ? Math.max(5, (item.count / maxVal) * maxBarH) : 2;
        const slotX = padX + idx * colSlot;
        const x = slotX + (colSlot - barW) / 2;
        const y = baseLineY - barH;
        const color = palette[item.label] || "#22d3ee";
        const shortLabel = shortMap[item.label] || item.label.slice(0, 5);
        const isHot = hoveredIdx === idx;
        return (
          <g
            key={item.label}
            style={{ cursor: "pointer" }}
            onMouseEnter={() => onHover(idx)}
          >
            <rect x={slotX} y={10} width={colSlot} height={baseLineY + 18} fill="transparent" />
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={3}
              fill={item.count > 0 ? color : "#1e293b"}
              fillOpacity={isHot ? 1 : hoveredIdx !== null ? 0.45 : item.count > 0 ? 0.88 : 0.6}
              stroke={isHot ? "#f8fafc" : "none"}
              strokeWidth={isHot ? "0.9" : "0"}
            />
            <text
              x={x + barW / 2}
              y={y - 5}
              textAnchor="middle"
              fill={isHot ? "#ffffff" : "#e2e8f0"}
              fontSize={isHot ? "10.5" : "9.5"}
              fontWeight="600"
              fontFamily="monospace"
            >
              {item.count}
            </text>
            <text
              x={x + barW / 2}
              y={baseLineY + 14}
              textAnchor="middle"
              fill={isHot ? "#e2e8f0" : "#7b8aa1"}
              fontSize="8.5"
              fontFamily="monospace"
            >
              {shortLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CompactMetricCard({
  title,
  items,
  colorMap,
}: {
  title: string;
  items: BreakdownItem[];
  colorMap?: Record<string, string>;
}) {
  return (
    <div
      style={{
        backgroundColor: "var(--bg-input)",
        border: "1px solid var(--border)",
        borderRadius: 6,
        padding: "8px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <div
        style={{
          fontSize: "0.64rem",
          fontFamily: "var(--font-mono)",
          color: "var(--text-dim)",
          textTransform: "uppercase",
          letterSpacing: "0.04em",
          paddingBottom: 3,
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        {title}
      </div>
      {items.map((item) => (
        <div
          key={item.label}
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 6,
            fontFamily: "var(--font-mono)",
            fontSize: "0.69rem",
          }}
        >
          <span
            style={{
              color: colorMap?.[item.label] || "var(--text-secondary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {item.label}
          </span>
          <span style={{ color: "var(--text-main)", fontWeight: 500, flexShrink: 0 }}>{item.count}</span>
        </div>
      ))}
    </div>
  );
}

export function HotelDashboardView({ data }: { data: HotelDashboardData }) {
  const [hoveredPie, setHoveredPie] = useState<number | null>(null);
  const [hoveredRadar, setHoveredRadar] = useState<number | null>(null);
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  const s = data.summary || null;
  const act = data.todayActivity || null;
  const fin = data.financialSummary || null;
  const ana = data.analytics || null;

  const roomsList = Array.isArray(data.rooms) ? data.rooms : null;
  const bookingsList = Array.isArray(data.bookings) ? data.bookings : null;
  const opsList = Array.isArray(data.operations) ? data.operations : null;
  const guestsList = Array.isArray(data.guests) ? data.guests : null;
  const staffList = Array.isArray(data.staff) ? data.staff : null;

  const totalRooms = s?.totalRooms ?? roomsList?.length ?? null;
  const checkedInRoomNums = new Set(
    (bookingsList || []).filter((b) => b?.status === "CHECKED_IN" && b?.roomNumber).map((b) => b.roomNumber)
  );
  const occupiedRooms =
    s?.occupiedRooms ??
    (roomsList
      ? roomsList.filter((r) => r.status === "OCCUPIED" || checkedInRoomNums.has(r.roomNumber)).length
      : null);
  const availableRooms =
    s?.availableRooms ??
    (roomsList
      ? roomsList.filter((r) => r.status === "AVAILABLE" && !checkedInRoomNums.has(r.roomNumber)).length
      : null);
  const occPct =
    typeof s?.occupancyPercent === "number"
      ? s.occupancyPercent
      : typeof occupiedRooms === "number" && typeof totalRooms === "number" && totalRooms > 0
        ? Number(((occupiedRooms / totalRooms) * 100).toFixed(1))
        : null;

  const parseBookingAmt = (b: any) =>
    Number(b?.totalAmount ?? String(b?.amount || "").replace(/[^\d.]/g, "")) || 0;

  const paidNum = typeof fin?.collectedAmount === "number"
    ? fin.collectedAmount
    : bookingsList
      ? bookingsList.filter((b) => (b.payment || b.paymentStatus) === "PAID").reduce((sum, b) => sum + parseBookingAmt(b), 0)
      : null;
  const pendNum = typeof fin?.pendingAmount === "number"
    ? fin.pendingAmount
    : bookingsList
      ? bookingsList.filter((b) => (b.payment || b.paymentStatus) === "PENDING").reduce((sum, b) => sum + parseBookingAmt(b), 0)
      : null;
  const refNum = typeof fin?.refundedAmount === "number"
    ? fin.refundedAmount
    : bookingsList
      ? bookingsList.filter((b) => (b.payment || b.paymentStatus) === "REFUNDED").reduce((sum, b) => sum + parseBookingAmt(b), 0)
      : null;
  const totalRev =
    typeof fin?.totalBookedRevenue === "number"
      ? fin.totalBookedRevenue
      : typeof paidNum === "number" && typeof pendNum === "number" && typeof refNum === "number"
        ? paidNum + pendNum + refNum
        : null;

  const roomStatusItems: BreakdownItem[] | null = Array.isArray(ana?.roomStatusBreakdown)
    ? ana.roomStatusBreakdown
    : roomsList
      ? ["AVAILABLE", "OCCUPIED", "CLEANING", "MAINTENANCE"].map((st) => ({
          label: st,
          count: roomsList.filter((r) => {
            const eff = r.status === "OCCUPIED" || checkedInRoomNums.has(r.roomNumber) ? "OCCUPIED" : r.status;
            return eff === st;
          }).length,
        }))
      : null;

  const roomTypeItems: BreakdownItem[] | null = Array.isArray(ana?.roomTypeBreakdown)
    ? ana.roomTypeBreakdown
    : roomsList
      ? Array.from(new Set(roomsList.map((r) => r.type).filter(Boolean))).map((tp) => ({
          label: String(tp),
          count: roomsList.filter((r) => r.type === tp).length,
        }))
      : null;

  const bookingItems: BreakdownItem[] | null = Array.isArray(ana?.bookingStatusBreakdown)
    ? ana.bookingStatusBreakdown
    : bookingsList
      ? ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"].map((st) => ({
          label: st,
          count: bookingsList.filter((b) => b.status === st).length,
        }))
      : null;

  const opsItems: BreakdownItem[] | null = Array.isArray(ana?.operationsBreakdown)
    ? ana.operationsBreakdown
    : opsList
      ? ["PENDING", "IN_PROGRESS", "COMPLETED", "NOT_SCHEDULED"].map((st) => ({
          label: st,
          count: opsList.filter((o) => o.status === st).length,
        }))
      : null;

  const deptItems: BreakdownItem[] | null = Array.isArray(ana?.departmentBreakdown)
    ? ana.departmentBreakdown
    : opsList
      ? Array.from(new Set(opsList.map((o) => o.department).filter(Boolean))).map((dp) => ({
          label: String(dp),
          count: opsList.filter((o) => o.department === dp).length,
        }))
      : null;

  const hasFinancialPie = typeof totalRev === "number" && totalRev > 0;
  const pieRadius = 33;
  const pieData = hasFinancialPie
    ? buildPieSlices(
        [
          { label: "Paid", value: paidNum || 0, color: "#10b981" },
          { label: "Pending", value: pendNum || 0, color: "#f59e0b" },
          { label: "Refund", value: refNum || 0, color: "#ef4444" },
        ],
        pieRadius
      )
    : buildPieSlices(
        (roomStatusItems || []).map((r) => ({
          label: r.label,
          value: r.count,
          color:
            r.label === "AVAILABLE"
              ? "#10b981"
              : r.label === "OCCUPIED"
                ? "#22d3ee"
                : r.label === "CLEANING"
                  ? "#f59e0b"
                  : "#ef4444",
        })),
        pieRadius
      );

  const totalOpsCount = s?.totalOperations ?? opsItems?.reduce((sum, x) => sum + x.count, 0) ?? 0;
  const completedOpsCount = opsItems?.find((x) => x.label === "COMPLETED")?.count ?? 0;
  const assignedOpsCount =
    s?.assignedOperations ?? (opsList ? opsList.filter((o) => Boolean(o.assignedStaff)).length : 0);
  const checkedInCount = bookingItems?.find((x) => x.label === "CHECKED_IN")?.count ?? 0;
  const confirmedCount = bookingItems?.find((x) => x.label === "CONFIRMED")?.count ?? 0;
  const activeBookingDenom = checkedInCount + confirmedCount;

  const radarAxes = [
    { label: "Occ", fullName: "Occupancy", pct: typeof occPct === "number" ? occPct : 0 },
    { label: "Paid", fullName: "Revenue Paid", pct: totalRev && paidNum !== null ? (paidNum / totalRev) * 100 : 0 },
    { label: "Free", fullName: "Rooms Free", pct: totalRooms && availableRooms !== null ? (availableRooms / totalRooms) * 100 : 0 },
    { label: "Ops", fullName: "Ops Completed", pct: totalOpsCount > 0 ? (completedOpsCount / totalOpsCount) * 100 : 0 },
    { label: "In", fullName: "Checked-In", pct: activeBookingDenom > 0 ? (checkedInCount / activeBookingDenom) * 100 : 0 },
    { label: "Asgn", fullName: "Tasks Assigned", pct: totalOpsCount > 0 ? (assignedOpsCount / totalOpsCount) * 100 : 0 },
  ];

  const totalGuests = s?.totalGuests ?? guestsList?.length ?? null;
  const totalStaff = s?.totalStaff ?? staffList?.length ?? null;
  const totalBookings = s?.totalBookings ?? bookingsList?.length ?? null;
  const activeOpsTotal =
    act?.totalActiveTasks ??
    (opsItems ? (opsItems.find((x) => x.label === "PENDING")?.count ?? 0) + (opsItems.find((x) => x.label === "IN_PROGRESS")?.count ?? 0) : null);

  const compactCardStyle: React.CSSProperties = {
    backgroundColor: "var(--bg-input)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    padding: "8px 10px",
  };

  return (
    <div
      style={{
        marginTop: 6,
        backgroundColor: "var(--bg-card)",
        border: "1px solid var(--border)",
        borderRadius: 7,
        padding: 10,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {/* Compact Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          paddingBottom: 5,
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", color: "var(--text-muted)" }}>
          DASHBOARD · {data.date || "null"}
        </span>
        {typeof data.toolsCalledCount === "number" && (
          <span
            title={data.toolsExecuted?.map((t) => `${t.name} (${t.durationMs ?? 0}ms)`).join(", ")}
            style={{ fontFamily: "var(--font-mono)", fontSize: "0.69rem", color: "var(--success-text)" }}
          >
            {data.toolsCalledCount} MCP tools called
          </span>
        )}
      </div>

      {/* Compact 4-Card KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 7 }}>
        <div style={compactCardStyle}>
          <div style={{ fontSize: "0.61rem", color: "var(--text-dim)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>
            Occupancy
          </div>
          <div style={{ fontSize: "0.98rem", fontWeight: 600, fontFamily: "var(--font-mono)", color: "var(--success-text)", marginTop: 2 }}>
            {occPct !== null ? `${occPct}%` : "null"}
          </div>
          <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)", marginTop: 1 }}>
            {occupiedRooms !== null && totalRooms !== null ? `${occupiedRooms} / ${totalRooms} rooms` : "null"}
          </div>
        </div>

        <div style={compactCardStyle}>
          <div style={{ fontSize: "0.61rem", color: "var(--text-dim)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>
            Collected Paid
          </div>
          <div style={{ fontSize: "0.98rem", fontWeight: 600, fontFamily: "var(--font-mono)", color: "var(--text-main)", marginTop: 2 }}>
            {paidNum !== null ? `₹${paidNum}` : "null"}
          </div>
          <div style={{ fontSize: "0.65rem", color: "var(--warning-text)", fontFamily: "var(--font-mono)", marginTop: 1 }}>
            Due: {pendNum !== null ? `₹${pendNum}` : "null"}
          </div>
        </div>

        <div style={compactCardStyle}>
          <div style={{ fontSize: "0.61rem", color: "var(--text-dim)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>
            Bookings
          </div>
          <div style={{ fontSize: "0.98rem", fontWeight: 600, fontFamily: "var(--font-mono)", color: "var(--info-text)", marginTop: 2 }}>
            {totalBookings !== null ? totalBookings : "null"}
          </div>
          <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)", marginTop: 1 }}>
            {checkedInCount} in · {confirmedCount} conf
          </div>
        </div>

        <div style={compactCardStyle}>
          <div style={{ fontSize: "0.61rem", color: "var(--text-dim)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>
            Active Ops
          </div>
          <div style={{ fontSize: "0.98rem", fontWeight: 600, fontFamily: "var(--font-mono)", color: "var(--text-main)", marginTop: 2 }}>
            {activeOpsTotal !== null ? activeOpsTotal : "null"}
          </div>
          <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)", marginTop: 1 }}>
            Guests {totalGuests ?? "null"} · Staff {totalStaff ?? "null"}
          </div>
        </div>
      </div>

      {/* Compact 3-Column Visual Charts Row (Pie + Radar + Column Bar) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(215px, 1fr))", gap: 7, alignItems: "stretch" }}>
        {/* 1. Pie / Donut */}
        <div style={{ ...compactCardStyle, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.64rem", fontFamily: "var(--font-mono)", color: "var(--text-dim)", textTransform: "uppercase" }}>
            <span>{hasFinancialPie ? "Revenue Mix (Pie)" : "Room Mix (Pie)"}</span>
            <span style={{ color: hoveredPie !== null ? "var(--info-text)" : "var(--text-dim)" }}>
              {hoveredPie !== null && pieData.slices[hoveredPie]
                ? `${pieData.slices[hoveredPie].label} · ${pieData.slices[hoveredPie].pct}%`
                : hasFinancialPie
                  ? `₹${totalRev}`
                  : `${totalRooms ?? 0}`}
            </span>
          </div>
          <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 14, padding: "4px 2px" }}>
            <svg width="92" height="92" viewBox="0 0 92 92" style={{ flexShrink: 0 }} onMouseLeave={() => setHoveredPie(null)}>
              <circle cx="46" cy="46" r={pieRadius} fill="none" stroke="#182230" strokeWidth="11" />
              {pieData.total > 0 &&
                pieData.slices.map((sl, idx) =>
                  sl.dashLen > 0 ? (
                    <circle
                      key={sl.label}
                      cx="46"
                      cy="46"
                      r={pieRadius}
                      fill="none"
                      stroke={sl.color}
                      strokeWidth={hoveredPie === idx ? "13.5" : "11"}
                      strokeOpacity={hoveredPie === null || hoveredPie === idx ? 1 : 0.45}
                      strokeDasharray={`${sl.dashLen} ${pieData.circ - sl.dashLen}`}
                      strokeDashoffset={sl.dashOffset}
                      transform="rotate(-90 46 46)"
                      style={{ cursor: "pointer", transition: "stroke-width 0.12s ease, stroke-opacity 0.12s ease" }}
                      onMouseEnter={() => setHoveredPie(idx)}
                    />
                  ) : null
                )}
              <text x="46" y="45" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="600" fontFamily="monospace">
                {hoveredPie !== null && pieData.slices[hoveredPie]
                  ? `${pieData.slices[hoveredPie].pct}%`
                  : hasFinancialPie
                    ? `${pieData.slices[0]?.pct ?? 0}%`
                    : `${occPct ?? 0}%`}
              </text>
              <text x="46" y="56" textAnchor="middle" fill="#64748b" fontSize="6.5" fontFamily="monospace">
                {hoveredPie !== null && pieData.slices[hoveredPie]
                  ? pieData.slices[hoveredPie].label.toUpperCase()
                  : hasFinancialPie
                    ? "PAID"
                    : "OCC"}
              </text>
            </svg>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1, minWidth: 0 }}>
              {pieData.slices.map((sl, idx) => (
                <div
                  key={sl.label}
                  onMouseEnter={() => setHoveredPie(idx)}
                  onMouseLeave={() => setHoveredPie(null)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.7rem",
                    cursor: "pointer",
                    opacity: hoveredPie === null || hoveredPie === idx ? 1 : 0.55,
                  }}
                >
                  <span style={{ color: sl.color }}>{sl.label}</span>
                  <span style={{ color: "var(--text-main)" }}>
                    {hasFinancialPie ? `₹${sl.value}` : sl.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Radar Chart */}
        <div style={{ ...compactCardStyle, display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.64rem", fontFamily: "var(--font-mono)", color: "var(--text-dim)", textTransform: "uppercase" }}>
            <span>Health Radar</span>
            <span style={{ color: hoveredRadar !== null ? "var(--info-text)" : "var(--text-dim)" }}>
              {hoveredRadar !== null && radarAxes[hoveredRadar]
                ? `${radarAxes[hoveredRadar].fullName}: ${Math.round(radarAxes[hoveredRadar].pct)}%`
                : "Hover axis"}
            </span>
          </div>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <SvgRadarChart axes={radarAxes} hoveredIdx={hoveredRadar} onHover={setHoveredRadar} />
          </div>
        </div>

        {/* 3. Column Chart */}
        {bookingItems && (
          <div style={{ ...compactCardStyle, display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.64rem", fontFamily: "var(--font-mono)", color: "var(--text-dim)", textTransform: "uppercase" }}>
              <span>Booking Lifecycle</span>
              <span style={{ color: hoveredBar !== null ? "var(--info-text)" : "var(--text-dim)" }}>
                {hoveredBar !== null && bookingItems[hoveredBar]
                  ? `${bookingItems[hoveredBar].label}: ${bookingItems[hoveredBar].count}`
                  : `${bookingItems.reduce((a, b) => a + b.count, 0)} Total`}
              </span>
            </div>
            <div style={{ flex: 1, display: "flex", alignItems: "center" }}>
              <SvgVerticalColumnChart
                items={bookingItems}
                hoveredIdx={hoveredBar}
                onHover={setHoveredBar}
                palette={{
                  CONFIRMED: "#22d3ee",
                  CHECKED_IN: "#10b981",
                  CHECKED_OUT: "#94a3b8",
                  CANCELLED: "#ef4444",
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Compact Domain Breakdown Row (4 Small Clean Cards) */}
      <div className="mcp-section-line" style={{ margin: "2px 0" }}>Domain Breakdown</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 7 }}>
        {roomStatusItems && (
          <CompactMetricCard
            title="Rooms"
            items={roomStatusItems}
            colorMap={{
              AVAILABLE: "var(--success-text)",
              OCCUPIED: "var(--info-text)",
              CLEANING: "var(--warning-text)",
              MAINTENANCE: "var(--danger-text)",
            }}
          />
        )}
        {roomTypeItems && <CompactMetricCard title="Categories" items={roomTypeItems} />}
        {opsItems && (
          <CompactMetricCard
            title="Operations"
            items={opsItems}
            colorMap={{
              COMPLETED: "var(--success-text)",
              IN_PROGRESS: "var(--info-text)",
              PENDING: "var(--warning-text)",
              NOT_SCHEDULED: "var(--text-dim)",
            }}
          />
        )}
        {deptItems && <CompactMetricCard title="Departments" items={deptItems} />}
      </div>
    </div>
  );
}
