"use client";

import React from "react";
import { HotelDashboardView } from "./HotelDashboardView";

export interface ToolFlowStep {
  step: number;
  name: string;
  args?: any;
  isError?: boolean;
  errorCode?: string;
  summary?: string;
  result?: any;
}

interface McpChatDataTableProps {
  payload: any;
  toolSteps?: ToolFlowStep[];
}

const tableWrapStyle: React.CSSProperties = {
  marginTop: 8,
  backgroundColor: "var(--bg-card)",
  border: "1px solid var(--border)",
  borderRadius: 7,
  overflowX: "auto",
  maxHeight: 380,
  overflowY: "auto",
};

const thStyle: React.CSSProperties = {
  padding: "9px 13px",
  textAlign: "left",
  fontSize: "0.68rem",
  fontWeight: 500,
  letterSpacing: "0.04em",
  color: "var(--text-dim)",
  borderBottom: "1px solid var(--border)",
  backgroundColor: "var(--bg-input)",
  whiteSpace: "nowrap",
  position: "sticky",
  top: 0,
  zIndex: 1,
};

const tdStyle: React.CSSProperties = {
  padding: "9px 13px",
  fontSize: "0.77rem",
  fontWeight: 400,
  color: "var(--text-secondary)",
  borderBottom: "1px solid var(--border-subtle)",
  whiteSpace: "nowrap",
  verticalAlign: "middle",
};

function renderStatusDot(value: string | null | undefined) {
  if (!value) {
    return (
      <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", fontWeight: 400, color: "var(--text-dim)" }}>
        null
      </span>
    );
  }
  const raw = String(value);
  const upper = raw.toUpperCase();
  const color =
    upper === "SUPER_ADMIN" || upper === "COMPLETED" || upper === "PAID" || upper === "AVAILABLE" || upper === "CHECKED_IN" || upper === "VIP"
      ? "var(--success-text)"
      : upper === "ADMIN" || upper === "IN_PROGRESS" || upper === "CONFIRMED" || upper === "OCCUPIED" || upper === "GOLD"
        ? "var(--info-text)"
        : upper === "PENDING" || upper === "STAFF" || upper === "CLEANING" || upper === "SILVER"
          ? "var(--warning-text)"
          : upper === "CANCELLED" || upper === "REFUNDED" || upper === "MAINTENANCE" || upper === "FAILED"
            ? "var(--danger-text)"
            : "var(--text-muted)";

  return (
    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", fontWeight: 500, color }}>
      {raw}
    </span>
  );
}

function renderNewBadge(isNew?: boolean) {
  if (!isNew) return null;
  return (
    <span
      title="Added in DB within the last 5 days"
      style={{
        marginLeft: 6,
        fontFamily: "var(--font-mono)",
        fontSize: "0.58rem",
        fontWeight: 600,
        letterSpacing: "0.05em",
        color: "var(--success-text)",
        border: "1px solid var(--success-border)",
        backgroundColor: "var(--success-bg)",
        padding: "1px 4px",
        borderRadius: 3,
        verticalAlign: "middle",
      }}
    >
      NEW
    </span>
  );
}

function renderSinglePayloadTable(payload: any): React.ReactNode {
  if (!payload || typeof payload !== "object" || payload.success === false) {
    return null;
  }

  // 1. Bookings list (`list_bookings`)
  if (Array.isArray(payload.bookings)) {
    if (payload.bookings.length === 0) {
      return (
        <div style={{ marginTop: 8, padding: "8px 10px", fontSize: "0.74rem", color: "var(--text-muted)", backgroundColor: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 6 }}>
          No matching bookings found.
        </div>
      );
    }
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Code</th>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Check-In → Check-Out</th>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Payment</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {payload.bookings.slice(0, 12).map((b: any) => (
              <tr key={b.bookingCode || b.id}>
                <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                  {b.bookingCode}
                  {renderNewBadge(b.isNew)}
                </td>
                <td style={{ ...tdStyle, color: "var(--text-main)", fontWeight: 500 }}>{b.guest || b.guestName}</td>
                <td style={{ ...tdStyle, color: "var(--text-muted)" }}>Room {b.roomNumber}</td>
                <td style={{ ...tdStyle, color: "var(--text-muted)", fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>
                  {b.checkIn} → {b.checkOut}
                </td>
                <td style={tdStyle}>{renderStatusDot(b.status || null)}</td>
                <td style={tdStyle}>{renderStatusDot(b.payment || b.paymentStatus || null)}</td>
                <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--text-main)", fontWeight: 500 }}>
                  {b.amount || `₹${b.totalAmount}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // 2. Rooms / Availability (`manage_room` list/availability)
  if (Array.isArray(payload.rooms)) {
    if (payload.rooms.length === 0) {
      return (
        <div style={{ marginTop: 8, padding: "8px 10px", fontSize: "0.74rem", color: "var(--text-muted)", backgroundColor: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 6 }}>
          No rooms available for the requested filter or date window.
        </div>
      );
    }
    const hasStayTotal = Boolean(payload.rooms[0]?.estimatedTotal);
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Type</th>
              <th style={thStyle}>Floor</th>
              <th style={thStyle}>Status</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Rate / Night</th>
              {hasStayTotal && <th style={{ ...thStyle, textAlign: "right" }}>Estimated Total</th>}
            </tr>
          </thead>
          <tbody>
            {payload.rooms.slice(0, 12).map((r: any) => (
              <tr key={r.id || r.roomNumber}>
                <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                  Room {r.roomNumber}
                  {renderNewBadge(r.isNew)}
                </td>
                <td style={tdStyle}>{r.type}</td>
                <td style={{ ...tdStyle, color: "var(--text-muted)" }}>Floor {r.floor}</td>
                <td style={tdStyle}>{renderStatusDot(r.status || null)}</td>
                <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)" }}>₹{r.pricePerNight}</td>
                {hasStayTotal && (
                  <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--text-main)", fontWeight: 500 }}>
                    {r.estimatedTotal}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // 3. Single Room created/updated (`manage_room` CREATE_ROOM / UPDATE_ROOM)
  if (payload.room) {
    const r = payload.room;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Type</th>
              <th style={thStyle}>Floor</th>
              <th style={thStyle}>Status</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Rate / Night</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                Room {r.roomNumber}
                {renderNewBadge(r.isNew)}
              </td>
              <td style={tdStyle}>{r.type}</td>
              <td style={{ ...tdStyle, color: "var(--text-muted)" }}>Floor {r.floor}</td>
              <td style={tdStyle}>{renderStatusDot(r.status || null)}</td>
              <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 500 }}>
                ₹{r.pricePerNight}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 4. Operations tasks (`manage_operation` LIST_DAILY / ALL)
  if (Array.isArray(payload.operations)) {
    if (payload.operations.length === 0) {
      return (
        <div style={{ marginTop: 8, padding: "8px 10px", fontSize: "0.74rem", color: "var(--text-muted)", backgroundColor: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 6 }}>
          No operation tasks found.
        </div>
      );
    }
    const ss = payload.statusSummary;
    return (
      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        {ss && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, padding: "6px 10px", backgroundColor: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 6, fontSize: "0.72rem", fontFamily: "var(--font-mono)" }}>
            <span style={{ color: "var(--text-muted)" }}>TOTAL {payload.totalOperations ?? payload.operations.length}</span>
            <span style={{ color: "var(--warning-text)" }}>PENDING {ss.PENDING ?? 0}</span>
            <span style={{ color: "var(--info-text)" }}>IN_PROGRESS {ss.IN_PROGRESS ?? 0}</span>
            <span style={{ color: "var(--success-text)" }}>COMPLETED {ss.COMPLETED ?? 0}</span>
          </div>
        )}
        <div style={tableWrapStyle}>
          <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={thStyle}>Date</th>
                <th style={thStyle}>Room</th>
                <th style={thStyle}>Department</th>
                <th style={thStyle}>Task</th>
                <th style={thStyle}>Guest / Booking</th>
                <th style={thStyle}>Assigned To</th>
                <th style={thStyle}>Priority</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Notes</th>
              </tr>
            </thead>
            <tbody>
              {payload.operations.slice(0, 50).map((t: any) => {
                const notes =
                  [t.yesterdayUpdate ? `Prev: ${t.yesterdayUpdate}` : "", t.issue ? `Blocker: ${t.issue}` : "", t.nextAction ? `Next: ${t.nextAction}` : ""]
                    .filter(Boolean)
                    .join(" · ") || null;
                return (
                  <tr key={t.id}>
                    <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                      {t.date || payload.date || "null"}
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>
                      Room {t.roomNumber}{t.roomType ? ` · ${t.roomType}` : ""}
                      {renderNewBadge(t.isNew)}
                    </td>
                    <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{t.department}</td>
                    <td title={t.todayTask} style={{ ...tdStyle, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-main)" }}>
                      {t.todayTask}
                    </td>
                    <td style={{ ...tdStyle, color: "var(--text-muted)" }}>
                      {t.currentGuest || "null"}
                      {t.bookingCode ? ` (${t.bookingCode})` : ""}
                    </td>
                    <td style={tdStyle}>{t.assignedStaff || "null"}</td>
                    <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--warning-text)" }}>
                      {t.priority || "null"}
                    </td>
                    <td style={tdStyle}>{renderStatusDot(t.status || null)}</td>
                    <td title={notes || undefined} style={{ ...tdStyle, maxWidth: 210, overflow: "hidden", textOverflow: "ellipsis", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                      {notes || "null"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 5. Single Operation task (`manage_operation` ASSIGN_TASK / UPDATE_TASK)
  if (payload.task) {
    const t = payload.task;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Department</th>
              <th style={thStyle}>Task</th>
              <th style={thStyle}>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>Room {t.roomNumber || t.room?.roomNumber || "—"}</td>
              <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{t.department}</td>
              <td title={t.todayTask} style={{ ...tdStyle, maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-main)" }}>
                {t.todayTask}
              </td>
              <td style={tdStyle}>{renderStatusDot(t.status || null)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 6. Users roster (`manage_user` LIST_USERS)
  if (Array.isArray(payload.users)) {
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Name</th>
              <th style={thStyle}>Email</th>
              <th style={thStyle}>Role</th>
              <th style={thStyle}>Department</th>
              <th style={thStyle}>Phone</th>
            </tr>
          </thead>
          <tbody>
            {payload.users.slice(0, 15).map((u: any) => (
              <tr key={u.id || u.email}>
                <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>
                  {u.name}
                  {renderNewBadge(u.isNew)}
                </td>
                <td style={{ ...tdStyle, color: "var(--text-muted)", fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>{u.email}</td>
                <td style={tdStyle}>{renderStatusDot(u.role || null)}</td>
                <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{u.department || "null"}</td>
                <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>{u.phone || "null"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // 7. Single User (`manage_user` CREATE_USER / UPDATE_USER)
  if (payload.user) {
    const u = payload.user;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Name</th>
              <th style={thStyle}>Email</th>
              <th style={thStyle}>Role</th>
              <th style={thStyle}>Phone</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>
                {u.name || "null"}
                {renderNewBadge(u.isNew)}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-muted)", fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>{u.email || "null"}</td>
              <td style={tdStyle}>{renderStatusDot(u.role || null)}</td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>{u.phone || "null"}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 7b. Deleted User Confirmation (`manage_user` DELETE_USER)
  if (payload.deletedUser) {
    const du = payload.deletedUser;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Action</th>
              <th style={thStyle}>Name</th>
              <th style={thStyle}>Email</th>
              <th style={thStyle}>Phone</th>
              <th style={thStyle}>Role</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", color: "var(--danger-text)", fontWeight: 500 }}>
                DELETED
              </td>
              <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>{du.name || "null"}</td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem", color: "var(--text-muted)" }}>{du.email || "null"}</td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>{du.phone || "null"}</td>
              <td style={tdStyle}>{renderStatusDot(du.role || null)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 8. Checkout Invoice (`get_booking_invoice`)
  if (payload.invoice) {
    const inv = payload.invoice;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Invoice</th>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Stay Dates</th>
              <th style={thStyle}>Nights × Rate</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Total</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Balance Due</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                {inv.invoiceNumber}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-main)", fontWeight: 500 }}>{inv.guestName}</td>
              <td style={{ ...tdStyle, color: "var(--text-muted)" }}>
                Room {inv.roomNumber} ({inv.roomType})
              </td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                {inv.checkInDate} → {inv.checkOutDate}
              </td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)" }}>
                {inv.nights}n × ₹{inv.ratePerNight}
              </td>
              <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--text-main)", fontWeight: 500 }}>
                ₹{inv.totalAmount}
              </td>
              <td
                style={{
                  ...tdStyle,
                  textAlign: "right",
                  fontFamily: "var(--font-mono)",
                  fontWeight: 500,
                  color: inv.balanceDue === 0 ? "var(--success-text)" : "var(--warning-text)",
                }}
              >
                ₹{inv.balanceDue} ({inv.paymentStatus})
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 9. Single Booking (`get_booking` / `manage_booking`)
  if (payload.booking) {
    const b = payload.booking;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Code</th>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Check-In → Check-Out</th>
              <th style={thStyle}>Booking</th>
              <th style={thStyle}>Payment</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                {b.bookingCode}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-main)", fontWeight: 500 }}>
                {b.guest?.name || b.guest || b.guestName || "—"}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-muted)" }}>
                Room {b.room?.roomNumber || b.roomNumber || "—"}{b.room?.type ? ` (${b.room.type})` : ""}
              </td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                {b.stay?.checkInDate || b.checkInDate || b.checkIn || "—"} → {b.stay?.checkOutDate || b.checkOutDate || b.checkOut || "—"}
              </td>
              <td style={tdStyle}>{renderStatusDot(b.status || null)}</td>
              <td style={tdStyle}>{renderStatusDot(b.paymentStatus || null)}</td>
              <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--text-main)", fontWeight: 500 }}>
                {typeof b.totalAmount === "number" ? `₹${b.totalAmount}` : b.totalAmount || null}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 10. Executive Hotel Dashboard / Status (`get_hotel_status` & `/dashboard`)
  if (payload.dashboard || payload.summary) {
    return <HotelDashboardView data={payload.dashboard || payload} />;
  }

  // 11. Payment Status / Record (`manage_payment`)
  if (payload.bookingCode && (payload.newPaymentStatus || payload.paymentStatus) && !payload.booking && !payload.invoice) {
    const status = payload.newPaymentStatus || payload.paymentStatus;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Booking</th>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Room</th>
              <th style={thStyle}>Payment Status</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                {payload.bookingCode}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-main)", fontWeight: 500 }}>{payload.guestName || "—"}</td>
              <td style={{ ...tdStyle, color: "var(--text-muted)" }}>Room {payload.roomNumber || "—"}</td>
              <td style={tdStyle}>{renderStatusDot(status)}</td>
              <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 500 }}>
                {typeof payload.totalAmount === "number" ? `₹${payload.totalAmount}` : "—"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 12. Guest Details / Special Request (`update_guest_details`)
  if (payload.specialRequestLogged !== undefined || (payload.guestName && payload.guestEmail && !payload.booking)) {
    const addressText = [payload.address, payload.city, payload.country].filter(Boolean).join(", ") || null;
    const prefText = payload.specialRequestLogged || payload.preferences || null;
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Booking</th>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Email / Phone</th>
              <th style={thStyle}>VIP Tier</th>
              <th style={thStyle}>City / Address</th>
              <th style={thStyle}>ID Proof</th>
              <th style={thStyle}>Preferences / Request</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                {payload.bookingCode || "null"}
              </td>
              <td style={{ ...tdStyle, color: "var(--text-main)", fontWeight: 500 }}>{payload.guestName || "null"}</td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem", color: "var(--text-muted)" }}>
                {payload.guestEmail || "null"} {payload.guestPhone ? `· ${payload.guestPhone}` : ""}
              </td>
              <td style={tdStyle}>{renderStatusDot(payload.vipTier || null)}</td>
              <td title={addressText || undefined} style={{ ...tdStyle, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}>
                {addressText || "null"}
              </td>
              <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>
                {payload.idProofType ? `${payload.idProofType}: ${payload.idProofNumber || ""}` : "null"}
              </td>
              <td title={prefText || undefined} style={{ ...tdStyle, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>
                {prefText || "null"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // 13. All Guests (`list_guests`)
  if (Array.isArray(payload.guests)) {
    if (payload.guests.length === 0) {
      return (
        <div style={{ marginTop: 8, padding: "8px 10px", fontSize: "0.74rem", color: "var(--text-muted)", backgroundColor: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 6 }}>
          No registered guests found.
        </div>
      );
    }
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Guest</th>
              <th style={thStyle}>Email / Phone</th>
              <th style={thStyle}>VIP</th>
              <th style={thStyle}>City / Address</th>
              <th style={thStyle}>ID Proof</th>
              <th style={thStyle}>Latest Stay</th>
              <th style={thStyle}>Status</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Total Paid</th>
            </tr>
          </thead>
          <tbody>
            {payload.guests.slice(0, 50).map((g: any) => {
              const b = g.latestBooking;
              const loc = [g.city, g.country].filter(Boolean).join(", ") || g.address || null;
              return (
                <tr key={g.id || g.email}>
                  <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>
                    {g.name}
                    {renderNewBadge(g.isNew)}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem", color: "var(--text-muted)" }}>
                    {g.email}{g.phone ? ` · ${g.phone}` : ""}
                  </td>
                  <td style={tdStyle}>{renderStatusDot(g.vipTier || null)}</td>
                  <td title={loc || undefined} style={{ ...tdStyle, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {loc || "null"}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>
                    {g.idProofType ? `${g.idProofType} ${g.idProofNumber || ""}` : "null"}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {b ? `${b.bookingCode} · Room ${b.roomNumber}` : "null"}
                  </td>
                  <td style={tdStyle}>
                    {renderStatusDot(b?.status || null)}
                  </td>
                  <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 500, color: "var(--text-main)" }}>
                    {typeof g.totalPaidAmount === "number" ? `₹${g.totalPaidAmount}` : "null"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // 14. SuperAdmin Staff Roster (`list_staff`)
  if (Array.isArray(payload.staff)) {
    if (payload.staff.length === 0) {
      return (
        <div style={{ marginTop: 8, padding: "8px 10px", fontSize: "0.74rem", color: "var(--text-muted)", backgroundColor: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 6 }}>
          No staff records found.
        </div>
      );
    }
    return (
      <div style={tableWrapStyle}>
        <table className="mcp-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Staff</th>
              <th style={thStyle}>Email</th>
              <th style={thStyle}>Role</th>
              <th style={thStyle}>Department</th>
              <th style={thStyle}>Phone / City</th>
              <th style={thStyle}>Tasks</th>
              <th style={thStyle}>Latest Assignment</th>
            </tr>
          </thead>
          <tbody>
            {payload.staff.map((st: any) => {
              const tl = st.taskLoad || {};
              const latestTask = st.recentTasks?.[0];
              const taskSummary = latestTask
                ? `Room ${latestTask.roomNumber}: ${latestTask.todayTask} (${latestTask.status})`
                : "—";
              return (
                <tr key={st.id || st.email}>
                  <td style={{ ...tdStyle, fontWeight: 500, color: "var(--text-main)" }}>
                    {st.name}
                    {renderNewBadge(st.isNew)}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem", color: "var(--text-muted)" }}>{st.email}</td>
                  <td style={tdStyle}>{renderStatusDot(st.role)}</td>
                  <td style={{ ...tdStyle, color: "var(--text-muted)" }}>{st.department || "—"}</td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.73rem" }}>
                    {[st.phone, st.city].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {tl.totalAssigned ?? 0} ({tl.pending ?? 0}P · {tl.inProgress ?? 0}IP · {tl.completed ?? 0}D)
                  </td>
                  <td
                    title={taskSummary}
                    style={{
                      ...tdStyle,
                      maxWidth: 250,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      color: latestTask ? "var(--text-secondary)" : "var(--text-dim)",
                    }}
                  >
                    {taskSummary}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return null;
}

/**
 * Renders structured MCP tool output inline inside chat bubbles as clean solid tables.
 * Supports single tools and multi-step tool pipelines (`Step 1 -> Step 2 -> ...`).
 */
export function McpChatDataTable({ payload, toolSteps }: McpChatDataTableProps) {
  if (Array.isArray(toolSteps) && toolSteps.length > 1) {
    return (
      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
        {/* Clean Step Pipeline Breadcrumb */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 5,
            alignItems: "center",
            padding: "6px 10px",
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border)",
            borderRadius: 6,
            fontSize: "0.7rem",
            color: "var(--text-muted)",
            fontFamily: "var(--font-mono)",
          }}
        >
          <span style={{ fontWeight: 700, color: "var(--text-main)", marginRight: 2 }}>PIPELINE</span>
          {toolSteps.map((s, idx) => (
            <React.Fragment key={`${s.step}-${s.name}`}>
              <span
                style={{
                  padding: "2px 7px",
                  borderRadius: 4,
                  backgroundColor: "var(--bg-input)",
                  border: `1px solid ${s.isError ? "var(--danger-border)" : "var(--border)"}`,
                  color: s.isError ? "var(--danger-text)" : "var(--text-main)",
                }}
              >
                {s.step}. {s.name}
              </span>
              {idx < toolSteps.length - 1 && <span style={{ color: "var(--text-dim)" }}>→</span>}
            </React.Fragment>
          ))}
        </div>

        {/* Individual Ordered Step Cards + Inline Data Tables */}
        {toolSteps.map((s) => (
          <div
            key={`step-card-${s.step}-${s.name}`}
            style={{
              padding: "9px 11px",
              backgroundColor: "var(--bg-input)",
              border: `1px solid ${s.isError ? "var(--danger-border)" : "var(--border)"}`,
              borderRadius: 6,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-main)", fontFamily: "var(--font-mono)" }}>
                Step {s.step} · {s.name}
              </span>
              <span className={`badge ${s.isError ? "badge-failed" : "badge-completed"}`}>
                {s.isError ? s.errorCode || "ERROR" : "COMPLETED"}
              </span>
            </div>
            {s.summary && (
              <div style={{ fontSize: "0.74rem", color: s.isError ? "var(--danger-text)" : "var(--text-muted)", lineHeight: "1.4" }}>
                {s.summary}
              </div>
            )}
            {s.result && !s.isError && renderSinglePayloadTable(s.result)}
          </div>
        ))}
      </div>
    );
  }

  return <>{renderSinglePayloadTable(payload)}</>;
}
