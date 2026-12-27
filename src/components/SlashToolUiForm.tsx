"use client";

import React, { useEffect, useState } from "react";
import { mcpCallTool } from "@/lib/mcpBrowserClient";
import { MissingFieldsModal, type MissingFieldDescriptor } from "./MissingFieldsModal";

interface SlashToolUiFormProps {
  command: string;
  toolName: string;
  description?: string;
  disabled?: boolean;
  onExecute: (toolName: string, args: Record<string, unknown>, label: string) => Promise<void>;
}

const fieldLabelStyle: React.CSSProperties = {
  fontSize: "0.7rem",
  color: "var(--text-muted)",
  fontWeight: 500,
  marginBottom: 3,
  display: "block",
};

const fieldInputStyle: React.CSSProperties = {
  width: "100%",
  backgroundColor: "var(--bg-input)",
  border: "1px solid var(--border-strong)",
  color: "var(--text-main)",
  padding: "6px 9px",
  borderRadius: 5,
  fontSize: "0.78rem",
  fontFamily: "var(--font-mono)",
  outline: "none",
};

function getDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

export function SlashToolUiForm({
  command,
  toolName,
  description,
  disabled,
  onExecute,
}: SlashToolUiFormProps) {
  const [action, setAction] = useState<string>(() => {
    switch (command) {
      case "/availablerooms":
        return "CHECK_AVAILABILITY";
      case "/managerooms":
        return "UPDATE_ROOM";
      case "/managebooking":
        return "CREATE";
      case "/manageops":
        return "ASSIGN_TASK";
      case "/payments":
        return "GET_PAYMENT_INFO";
      case "/guestdetails":
        return "SPECIAL_REQUEST";
      case "/manageusers":
        return "CREATE_USER";
      default:
        return "";
    }
  });

  const [actionSelected, setActionSelected] = useState<boolean>(() => command !== "/payments");
  const [bookingOptions, setBookingOptions] = useState<
    Array<{ bookingCode: string; guest?: string; roomNumber?: string; payment?: string; amount?: string }>
  >([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [manualBookingCode, setManualBookingCode] = useState(false);

  const [bookingCode, setBookingCode] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [roomType, setRoomType] = useState("ALL");
  const [roomStatus, setRoomStatus] = useState("AVAILABLE");
  const [floor, setFloor] = useState("");
  const [pricePerNight, setPricePerNight] = useState("");
  const [checkInDate, setCheckInDate] = useState(() => getDateOffset(1));
  const [checkOutDate, setCheckOutDate] = useState(() => getDateOffset(3));

  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestsCount, setGuestsCount] = useState("1");
  const [newStatus, setNewStatus] = useState("CHECKED_IN");
  const [paymentStatus, setPaymentStatus] = useState("PAID");

  const [date, setDate] = useState(() => getDateOffset(0));
  const [taskId, setTaskId] = useState("");
  const [department, setDepartment] = useState("HOUSEKEEPING");
  const [todayTask, setTodayTask] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [taskStatus, setTaskStatus] = useState("COMPLETED");
  const [staffEmail, setStaffEmail] = useState("");

  const [paidAmount, setPaidAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [transactionNote, setTransactionNote] = useState("");

  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newCountry, setNewCountry] = useState("");
  const [idProofType, setIdProofType] = useState("");
  const [idProofNumber, setIdProofNumber] = useState("");
  const [vipTier, setVipTier] = useState("");
  const [preferences, setPreferences] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  const [specialRequest, setSpecialRequest] = useState("");
  const [targetEmail, setTargetEmail] = useState("");
  const [targetPhone, setTargetPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("STAFF");
  const [newDepartment, setNewDepartment] = useState("HOUSEKEEPING");

  const [formError, setFormError] = useState<string | null>(null);
  const [missingModalOpen, setMissingModalOpen] = useState(false);
  const [missingFields, setMissingFields] = useState<MissingFieldDescriptor[]>([]);
  const [modalValues, setModalValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (command !== "/payments" || !actionSelected) return;
    let cancelled = false;
    const loadBookings = async () => {
      setBookingsLoading(true);
      try {
        const res = await mcpCallTool("list_bookings", {});
        const list = Array.isArray(res.payload?.bookings) ? res.payload.bookings : [];
        if (!cancelled) {
          setBookingOptions(list);
          if (list.length > 0 && !bookingCode) {
            setBookingCode(String(list[0].bookingCode || ""));
          }
        }
      } catch {
        // ignore and allow manual booking code entry
      } finally {
        if (!cancelled) setBookingsLoading(false);
      }
    };
    void loadBookings();
    return () => {
      cancelled = true;
    };
  }, [command, actionSelected]);

  const openMissingModal = (fields: MissingFieldDescriptor[]) => {
    const initial: Record<string, string> = {};
    for (const f of fields) {
      initial[f.key] = "";
    }
    setMissingFields(fields);
    setModalValues(initial);
    setMissingModalOpen(true);
  };

  const applyModalValuesAndRetry = async () => {
    const v = modalValues;
    if (v.bookingCode !== undefined) setBookingCode(v.bookingCode);
    if (v.roomNumber !== undefined) setRoomNumber(v.roomNumber);
    if (v.pricePerNight !== undefined) setPricePerNight(v.pricePerNight);
    if (v.checkInDate !== undefined) setCheckInDate(v.checkInDate);
    if (v.checkOutDate !== undefined) setCheckOutDate(v.checkOutDate);
    if (v.guestName !== undefined) setGuestName(v.guestName);
    if (v.guestEmail !== undefined) setGuestEmail(v.guestEmail);
    if (v.todayTask !== undefined) setTodayTask(v.todayTask);
    if (v.taskId !== undefined) setTaskId(v.taskId);
    if (v.specialRequest !== undefined) setSpecialRequest(v.specialRequest);
    if (v.targetEmail !== undefined) setTargetEmail(v.targetEmail);
    if (v.newName !== undefined) setNewName(v.newName);
    if (v.newPhone !== undefined) setNewPhone(v.newPhone);

    setMissingModalOpen(false);
    await submitWithOverrides(v);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitWithOverrides({});
  };

  const submitWithOverrides = async (ovr: Record<string, string>) => {
    setFormError(null);

    const val = (key: string, current: string) =>
      (ovr[key] !== undefined ? ovr[key] : current).trim();

    let args: Record<string, unknown> = {};

    if (command === "/getbooking" || command === "/invoice") {
      const code = val("bookingCode", bookingCode);
      if (!code) {
        openMissingModal([{ key: "bookingCode", label: "Booking Code", placeholder: "B001", hint: "Required" }]);
        return;
      }
      args = { bookingCode: code.toUpperCase() };
    } else if (command === "/availablerooms") {
      const cIn = val("checkInDate", checkInDate);
      const cOut = val("checkOutDate", checkOutDate);
      const missing: MissingFieldDescriptor[] = [];
      if (!cIn) missing.push({ key: "checkInDate", label: "Check-In Date", type: "date" });
      if (!cOut) missing.push({ key: "checkOutDate", label: "Check-Out Date", type: "date" });
      if (missing.length > 0) {
        openMissingModal(missing);
        return;
      }
      args = {
        action: "CHECK_AVAILABILITY",
        checkInDate: cIn,
        checkOutDate: cOut,
        ...(roomType !== "ALL" ? { type: roomType } : {}),
      };
    } else if (command === "/managerooms") {
      args = { action };
      if (action === "CHECK_AVAILABILITY") {
        args.checkInDate = val("checkInDate", checkInDate);
        args.checkOutDate = val("checkOutDate", checkOutDate);
        if (roomType !== "ALL") args.type = roomType;
      } else if (action === "LIST_ROOMS") {
        if (roomType !== "ALL") args.type = roomType;
        if (roomStatus) args.status = roomStatus;
      } else {
        const rNum = val("roomNumber", roomNumber);
        const rPrice = val("pricePerNight", pricePerNight);
        const missing: MissingFieldDescriptor[] = [];
        if (!rNum) missing.push({ key: "roomNumber", label: "Room Number", placeholder: "104" });
        if (action === "CREATE_ROOM" && !rPrice) {
          missing.push({ key: "pricePerNight", label: "Price / Night (INR)", type: "number", placeholder: "3500" });
        }
        if (missing.length > 0) {
          openMissingModal(missing);
          return;
        }
        args.roomNumber = rNum;
        if (roomType !== "ALL") args.type = roomType;
        if (roomStatus) args.status = roomStatus;
        if (floor.trim()) args.floor = Number(floor);
        if (rPrice) args.pricePerNight = Number(rPrice);
      }
    } else if (command === "/managebooking") {
      args = { action };
      if (action === "CREATE") {
        const gName = val("guestName", guestName);
        const gEmail = val("guestEmail", guestEmail);
        const rNum = val("roomNumber", roomNumber);
        const cIn = val("checkInDate", checkInDate);
        const cOut = val("checkOutDate", checkOutDate);
        const missing: MissingFieldDescriptor[] = [];
        if (!gName) missing.push({ key: "guestName", label: "Guest Name", placeholder: "Full name" });
        if (!gEmail) missing.push({ key: "guestEmail", label: "Guest Email", type: "email", placeholder: "guest@example.com" });
        if (!rNum) missing.push({ key: "roomNumber", label: "Room Number", placeholder: "101" });
        if (!cIn) missing.push({ key: "checkInDate", label: "Check-In Date", type: "date" });
        if (!cOut) missing.push({ key: "checkOutDate", label: "Check-Out Date", type: "date" });
        if (missing.length > 0) {
          openMissingModal(missing);
          return;
        }
        args.guestName = gName;
        args.guestEmail = gEmail.toLowerCase();
        if (guestPhone.trim()) args.guestPhone = guestPhone.trim();
        args.roomNumber = rNum;
        args.checkInDate = cIn;
        args.checkOutDate = cOut;
        args.guestsCount = Math.max(1, Number(guestsCount) || 1);
        args.paymentStatus = paymentStatus;
      } else {
        const code = val("bookingCode", bookingCode);
        if (!code) {
          openMissingModal([{ key: "bookingCode", label: "Booking Code", placeholder: "B001" }]);
          return;
        }
        args.bookingCode = code.toUpperCase();
        if (action === "UPDATE_STATUS") args.newStatus = newStatus;
        if (action === "MODIFY_STAY") {
          if (roomNumber.trim()) args.roomNumber = roomNumber.trim();
          if (checkInDate) args.checkInDate = checkInDate;
          if (checkOutDate) args.checkOutDate = checkOutDate;
        }
      }
    } else if (command === "/manageops") {
      args = { action };
      if (action === "ALL") {
        // Return complete operation history till date with full details & status
      } else if (action === "LIST_DAILY") {
        if (date) args.date = date;
      } else if (action === "ASSIGN_TASK") {
        const rNum = val("roomNumber", roomNumber);
        const taskDesc = val("todayTask", todayTask);
        const missing: MissingFieldDescriptor[] = [];
        if (!rNum) missing.push({ key: "roomNumber", label: "Room Number", placeholder: "101" });
        if (!taskDesc) missing.push({ key: "todayTask", label: "Task Description", placeholder: "Deep clean bathroom & AC check" });
        if (missing.length > 0) {
          openMissingModal(missing);
          return;
        }
        args.roomNumber = rNum;
        args.department = department;
        args.todayTask = taskDesc;
        args.priority = priority;
        if (staffEmail.trim()) args.staffEmail = staffEmail.trim().toLowerCase();
      } else {
        const tId = val("taskId", taskId);
        if (!tId) {
          openMissingModal([{ key: "taskId", label: "Operation Task ID (UUID)", placeholder: "Task UUID" }]);
          return;
        }
        args.taskId = tId;
        if (action === "UPDATE_TASK") args.status = taskStatus;
      }
    } else if (command === "/payments") {
      const code = val("bookingCode", bookingCode);
      if (!code) {
        openMissingModal([{ key: "bookingCode", label: "Booking Code", placeholder: "B001" }]);
        return;
      }
      args = { action, bookingCode: code.toUpperCase() };
      if (action === "UPDATE_PAYMENT_STATUS" || action === "RECORD_PAYMENT") {
        args.newPaymentStatus = paymentStatus;
        if (paidAmount.trim()) args.paidAmount = Number(paidAmount);
        if (paymentMethod.trim()) args.paymentMethod = paymentMethod.trim();
        if (transactionNote.trim()) args.transactionNote = transactionNote.trim();
      }
    } else if (command === "/guestdetails") {
      const code = val("bookingCode", bookingCode);
      const gEmail = val("guestEmail", guestEmail);
      const sReq = val("specialRequest", specialRequest);
      const missing: MissingFieldDescriptor[] = [];
      if (!code && !gEmail) {
        missing.push({ key: "bookingCode", label: "Booking Code (or fill Guest Email)", placeholder: "B001" });
        missing.push({ key: "guestEmail", label: "Guest Email", type: "email", placeholder: "guest@example.com" });
      }
      if (action === "SPECIAL_REQUEST" && !sReq) {
        missing.push({ key: "specialRequest", label: "Special Request Details", placeholder: "Extra pillows / late checkout" });
      }
      if (missing.length > 0 && ((!code && !gEmail) || (action === "SPECIAL_REQUEST" && !sReq))) {
        const toAsk = !code && !gEmail
          ? (action === "SPECIAL_REQUEST" && !sReq
              ? [
                  { key: "guestEmail", label: "Guest Email", type: "email" as const, placeholder: "guest@example.com" },
                  { key: "specialRequest", label: "Special Request", placeholder: "Extra pillows / late checkout" },
                ]
              : [{ key: "guestEmail", label: "Guest Email (or enter Booking Code)", type: "email" as const, placeholder: "guest@example.com" }])
          : [{ key: "specialRequest", label: "Special Request", placeholder: "Extra pillows / late checkout" }];
        openMissingModal(toAsk);
        return;
      }
      args = { action };
      if (code) args.bookingCode = code.toUpperCase();
      if (gEmail) args.guestEmail = gEmail.toLowerCase();
      if (action === "UPDATE_PROFILE") {
        const cName = val("newName", newName);
        const cPhone = val("newPhone", newPhone);
        if (cName) args.newName = cName;
        if (cPhone) args.newPhone = cPhone;
        if (newAddress.trim()) args.newAddress = newAddress.trim();
        if (newCity.trim()) args.newCity = newCity.trim();
        if (newCountry.trim()) args.newCountry = newCountry.trim();
        if (idProofType) args.idProofType = idProofType;
        if (idProofNumber.trim()) args.idProofNumber = idProofNumber.trim();
        if (vipTier) args.vipTier = vipTier;
        if (preferences.trim()) args.preferences = preferences.trim();
        if (emergencyContact.trim()) args.emergencyContact = emergencyContact.trim();
      } else if (action === "SPECIAL_REQUEST") {
        args.specialRequest = sReq;
        args.departmentForRequest = department;
      } else if (action === "UPDATE_GUEST_COUNT") {
        args.guestsCount = Math.max(1, Number(guestsCount) || 1);
      }
    } else if (command === "/manageusers") {
      args = { action };
      if (action === "DELETE_USER") {
        const tEmail = val("targetEmail", targetEmail);
        const tPhone = val("targetPhone", targetPhone);
        if (!tEmail && !tPhone) {
          openMissingModal([
            { key: "targetEmail", label: "User Email (or fill Phone below)", type: "email", placeholder: "user@example.com" },
            { key: "targetPhone", label: "OR Phone Number", placeholder: "+91 9876543210" },
          ]);
          return;
        }
        if (tEmail) args.targetEmail = tEmail.toLowerCase();
        if (tPhone) args.targetPhone = tPhone;
      } else if (action !== "LIST_USERS") {
        const tEmail = val("targetEmail", targetEmail);
        const nName = val("newName", newName);
        const missing: MissingFieldDescriptor[] = [];
        if (!tEmail) missing.push({ key: "targetEmail", label: "Target User Email", type: "email", placeholder: "user@example.com" });
        if (action === "CREATE_USER" && !nName) {
          missing.push({ key: "newName", label: "Full Name", placeholder: "Full name" });
        }
        if (missing.length > 0) {
          openMissingModal(missing);
          return;
        }
        args.targetEmail = tEmail.toLowerCase();
        if (nName) args.newName = nName;
        if (newPassword.trim()) args.newPassword = newPassword.trim();
        if (newRole) args.newRole = newRole;
        if (newDepartment) args.newDepartment = newDepartment;
        if (newPhone.trim()) args.newPhone = newPhone.trim();
      }
    }

    await onExecute(toolName, args, command);
  };

  return (
    <>
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      style={{
        backgroundColor: "var(--bg-input)",
        border: "1px solid var(--border-strong)",
        borderRadius: 7,
        padding: "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: "var(--font-mono)", fontWeight: 600, fontSize: "0.82rem", color: "var(--info-text)" }}>
          {command}
        </span>
        {description && (
          <span style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>{description}</span>
        )}
      </div>

      {/* /payments Step 1: Ask Action first */}
      {command === "/payments" && !actionSelected ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
            Select payment action:
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 6 }}>
            {[
              { value: "GET_PAYMENT_INFO", label: "GET_PAYMENT_INFO", hint: "Inspect payment status" },
              { value: "RECORD_PAYMENT", label: "RECORD_PAYMENT", hint: "Record amount & method" },
              { value: "UPDATE_PAYMENT_STATUS", label: "UPDATE_PAYMENT_STATUS", hint: "Set PAID / PENDING / REFUNDED" },
              { value: "REFUND", label: "REFUND", hint: "Mark booking refunded" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setAction(opt.value);
                  setActionSelected(true);
                  setFormError(null);
                }}
                style={{
                  textAlign: "left",
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: 5,
                  padding: "8px 10px",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem", fontWeight: 600, color: "var(--info-text)" }}>
                  {opt.label}
                </span>
                <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>

      {/* Action Selector when applicable */}
      {(command === "/managerooms" ||
        command === "/managebooking" ||
        command === "/manageops" ||
        command === "/payments" ||
        command === "/guestdetails" ||
        command === "/manageusers") && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
            <label style={{ ...fieldLabelStyle, marginBottom: 0 }}>Action</label>
            {command === "/payments" && (
              <button
                type="button"
                onClick={() => {
                  setActionSelected(false);
                  setFormError(null);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--info-text)",
                  fontSize: "0.7rem",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                Change Action
              </button>
            )}
          </div>
          <select value={action} onChange={(e) => setAction(e.target.value)} style={fieldInputStyle}>
            {command === "/managerooms" && (
              <>
                <option value="LIST_ROOMS">LIST_ROOMS</option>
                <option value="CHECK_AVAILABILITY">CHECK_AVAILABILITY</option>
                <option value="CREATE_ROOM">CREATE_ROOM</option>
                <option value="UPDATE_ROOM">UPDATE_ROOM</option>
              </>
            )}
            {command === "/managebooking" && (
              <>
                <option value="CREATE">CREATE</option>
                <option value="UPDATE_STATUS">UPDATE_STATUS</option>
                <option value="MODIFY_STAY">MODIFY_STAY</option>
                <option value="CANCEL">CANCEL</option>
              </>
            )}
            {command === "/manageops" && (
              <>
                <option value="ALL">ALL (All Operations Till Date)</option>
                <option value="LIST_DAILY">LIST_DAILY</option>
                <option value="ASSIGN_TASK">ASSIGN_TASK</option>
                <option value="UPDATE_TASK">UPDATE_TASK</option>
                <option value="DELETE_TASK">DELETE_TASK</option>
              </>
            )}
            {command === "/payments" && (
              <>
                <option value="GET_PAYMENT_INFO">GET_PAYMENT_INFO</option>
                <option value="UPDATE_PAYMENT_STATUS">UPDATE_PAYMENT_STATUS</option>
                <option value="RECORD_PAYMENT">RECORD_PAYMENT</option>
                <option value="REFUND">REFUND</option>
              </>
            )}
            {command === "/guestdetails" && (
              <>
                <option value="SPECIAL_REQUEST">SPECIAL_REQUEST</option>
                <option value="UPDATE_PROFILE">UPDATE_PROFILE</option>
                <option value="UPDATE_GUEST_COUNT">UPDATE_GUEST_COUNT</option>
              </>
            )}
            {command === "/manageusers" && (
              <>
                <option value="LIST_USERS">LIST_USERS</option>
                <option value="CREATE_USER">CREATE_USER</option>
                <option value="UPDATE_USER">UPDATE_USER</option>
                <option value="DELETE_USER">DELETE_USER (Email / Phone)</option>
              </>
            )}
          </select>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        {(command === "/getbooking" ||
          command === "/invoice" ||
          command === "/payments" ||
          command === "/guestdetails" ||
          (command === "/managebooking" && action !== "CREATE")) && (
          <div>
            <label style={fieldLabelStyle}>
              Booking Code{command === "/payments" && bookingsLoading ? " (loading...)" : ""}
            </label>
            {command === "/payments" && bookingOptions.length > 0 && !manualBookingCode ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <select
                  value={bookingCode}
                  onChange={(e) => {
                    if (e.target.value === "__MANUAL__") {
                      setManualBookingCode(true);
                      setBookingCode("");
                    } else {
                      setBookingCode(e.target.value);
                    }
                  }}
                  style={fieldInputStyle}
                >
                  {bookingOptions.map((b) => (
                    <option key={b.bookingCode} value={b.bookingCode}>
                      {b.bookingCode} · {b.guest || "Guest"} · Room {b.roomNumber || "—"} ({b.payment || "—"})
                    </option>
                  ))}
                  <option value="__MANUAL__">Enter booking code manually...</option>
                </select>
              </div>
            ) : (
              <input
                type="text"
                value={bookingCode}
                onChange={(e) => setBookingCode(e.target.value)}
                placeholder="Booking code (e.g. B001)"
                style={fieldInputStyle}
              />
            )}
          </div>
        )}

        {(command === "/availablerooms" ||
          (command === "/managerooms" && action === "CHECK_AVAILABILITY") ||
          (command === "/managebooking" && (action === "CREATE" || action === "MODIFY_STAY"))) && (
          <>
            <div>
              <label style={fieldLabelStyle}>Check-In Date</label>
              <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Check-Out Date</label>
              <input type="date" value={checkOutDate} onChange={(e) => setCheckOutDate(e.target.value)} style={fieldInputStyle} />
            </div>
          </>
        )}

        {((command === "/managerooms" && (action === "CREATE_ROOM" || action === "UPDATE_ROOM")) ||
          (command === "/managebooking" && (action === "CREATE" || action === "MODIFY_STAY")) ||
          (command === "/manageops" && action === "ASSIGN_TASK")) && (
          <div>
            <label style={fieldLabelStyle}>Room Number</label>
            <input type="text" value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="Room number" style={fieldInputStyle} />
          </div>
        )}

        {(command === "/availablerooms" || command === "/managerooms") && (
          <div>
            <label style={fieldLabelStyle}>Room Type</label>
            <select value={roomType} onChange={(e) => setRoomType(e.target.value)} style={fieldInputStyle}>
              <option value="ALL">All Types</option>
              <option value="STANDARD">STANDARD</option>
              <option value="DELUXE">DELUXE</option>
              <option value="SUITE">SUITE</option>
            </select>
          </div>
        )}

        {command === "/managerooms" && action !== "CHECK_AVAILABILITY" && (
          <div>
            <label style={fieldLabelStyle}>Room Status</label>
            <select value={roomStatus} onChange={(e) => setRoomStatus(e.target.value)} style={fieldInputStyle}>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="OCCUPIED">OCCUPIED</option>
              <option value="CLEANING">CLEANING</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
            </select>
          </div>
        )}

        {command === "/managerooms" && (action === "CREATE_ROOM" || action === "UPDATE_ROOM") && (
          <>
            <div>
              <label style={fieldLabelStyle}>Price / Night (INR)</label>
              <input type="number" value={pricePerNight} onChange={(e) => setPricePerNight(e.target.value)} placeholder="3000" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Floor</label>
              <input type="number" value={floor} onChange={(e) => setFloor(e.target.value)} placeholder="1" style={fieldInputStyle} />
            </div>
          </>
        )}

        {command === "/managebooking" && action === "CREATE" && (
          <>
            <div>
              <label style={fieldLabelStyle}>Guest Name</label>
              <input type="text" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Full name" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Guest Email</label>
              <input type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="guest@example.com" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Guest Phone</label>
              <input type="text" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="Optional" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Guests Count</label>
              <input type="number" min={1} value={guestsCount} onChange={(e) => setGuestsCount(e.target.value)} style={fieldInputStyle} />
            </div>
          </>
        )}

        {command === "/managebooking" && action === "UPDATE_STATUS" && (
          <div>
            <label style={fieldLabelStyle}>New Status</label>
            <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} style={fieldInputStyle}>
              <option value="CONFIRMED">CONFIRMED</option>
              <option value="CHECKED_IN">CHECKED_IN</option>
              <option value="CHECKED_OUT">CHECKED_OUT</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        )}

        {command === "/manageops" && action === "LIST_DAILY" && (
          <div>
            <label style={fieldLabelStyle}>Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={fieldInputStyle} />
          </div>
        )}

        {command === "/manageops" && action === "ASSIGN_TASK" && (
          <>
            <div>
              <label style={fieldLabelStyle}>Department</label>
              <select value={department} onChange={(e) => setDepartment(e.target.value)} style={fieldInputStyle}>
                <option value="HOUSEKEEPING">HOUSEKEEPING</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
                <option value="FRONT_DESK">FRONT_DESK</option>
                <option value="MANAGEMENT">MANAGEMENT</option>
              </select>
            </div>
            <div>
              <label style={fieldLabelStyle}>Task Description</label>
              <input type="text" value={todayTask} onChange={(e) => setTodayTask(e.target.value)} placeholder="Task details" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} style={fieldInputStyle}>
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </select>
            </div>
            <div>
              <label style={fieldLabelStyle}>Staff Email (optional)</label>
              <input type="email" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} placeholder="staff@example.com" style={fieldInputStyle} />
            </div>
          </>
        )}

        {command === "/manageops" && (action === "UPDATE_TASK" || action === "DELETE_TASK") && (
          <>
            <div>
              <label style={fieldLabelStyle}>Task ID (UUID)</label>
              <input type="text" value={taskId} onChange={(e) => setTaskId(e.target.value)} placeholder="Task UUID" style={fieldInputStyle} />
            </div>
            {action === "UPDATE_TASK" && (
              <div>
                <label style={fieldLabelStyle}>Status</label>
                <select value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)} style={fieldInputStyle}>
                  <option value="PENDING">PENDING</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>
            )}
          </>
        )}

        {((command === "/payments" && (action === "UPDATE_PAYMENT_STATUS" || action === "RECORD_PAYMENT")) ||
          (command === "/managebooking" && action === "CREATE")) && (
          <div>
            <label style={fieldLabelStyle}>Payment Status</label>
            <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} style={fieldInputStyle}>
              <option value="PAID">PAID</option>
              <option value="PENDING">PENDING</option>
              <option value="REFUNDED">REFUNDED</option>
            </select>
          </div>
        )}

        {command === "/payments" && (action === "UPDATE_PAYMENT_STATUS" || action === "RECORD_PAYMENT") && (
          <>
            <div>
              <label style={fieldLabelStyle}>Paid Amount (INR)</label>
              <input type="number" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} placeholder="Optional" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Method</label>
              <input type="text" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} placeholder="UPI / CASH / CARD" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Note / Ref</label>
              <input type="text" value={transactionNote} onChange={(e) => setTransactionNote(e.target.value)} placeholder="Optional" style={fieldInputStyle} />
            </div>
          </>
        )}

        {command === "/guestdetails" && (
          <>
            <div>
              <label style={fieldLabelStyle}>Guest Email (optional if code set)</label>
              <input type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="guest@example.com" style={fieldInputStyle} />
            </div>
            {action === "UPDATE_PROFILE" && (
              <>
                <div>
                  <label style={fieldLabelStyle}>New Name</label>
                  <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Updated name" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>New Phone</label>
                  <input type="text" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+91 9876543210" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>Address</label>
                  <input type="text" value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="Street address" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>City</label>
                  <input type="text" value={newCity} onChange={(e) => setNewCity(e.target.value)} placeholder="Delhi / Mumbai" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>Country</label>
                  <input type="text" value={newCountry} onChange={(e) => setNewCountry(e.target.value)} placeholder="India" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>ID Proof Type</label>
                  <select value={idProofType} onChange={(e) => setIdProofType(e.target.value)} style={fieldInputStyle}>
                    <option value="">Unchanged</option>
                    <option value="AADHAAR">AADHAAR</option>
                    <option value="PASSPORT">PASSPORT</option>
                    <option value="DRIVING_LICENSE">DRIVING_LICENSE</option>
                    <option value="PAN">PAN</option>
                    <option value="VOTER_ID">VOTER_ID</option>
                  </select>
                </div>
                <div>
                  <label style={fieldLabelStyle}>ID Proof Number</label>
                  <input type="text" value={idProofNumber} onChange={(e) => setIdProofNumber(e.target.value)} placeholder="Document ID" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>VIP Tier</label>
                  <select value={vipTier} onChange={(e) => setVipTier(e.target.value)} style={fieldInputStyle}>
                    <option value="">Unchanged</option>
                    <option value="STANDARD">STANDARD</option>
                    <option value="SILVER">SILVER</option>
                    <option value="GOLD">GOLD</option>
                    <option value="VIP">VIP</option>
                  </select>
                </div>
                <div>
                  <label style={fieldLabelStyle}>Preferences</label>
                  <input type="text" value={preferences} onChange={(e) => setPreferences(e.target.value)} placeholder="High floor, veg meals..." style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>Emergency Contact</label>
                  <input type="text" value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} placeholder="Name & phone" style={fieldInputStyle} />
                </div>
              </>
            )}
            {action === "SPECIAL_REQUEST" && (
              <>
                <div>
                  <label style={fieldLabelStyle}>Special Request</label>
                  <input type="text" value={specialRequest} onChange={(e) => setSpecialRequest(e.target.value)} placeholder="Request details" style={fieldInputStyle} />
                </div>
                <div>
                  <label style={fieldLabelStyle}>Department</label>
                  <select value={department} onChange={(e) => setDepartment(e.target.value)} style={fieldInputStyle}>
                    <option value="HOUSEKEEPING">HOUSEKEEPING</option>
                    <option value="FRONT_DESK">FRONT_DESK</option>
                    <option value="MAINTENANCE">MAINTENANCE</option>
                  </select>
                </div>
              </>
            )}
            {action === "UPDATE_GUEST_COUNT" && (
              <div>
                <label style={fieldLabelStyle}>Guests Count</label>
                <input type="number" min={1} value={guestsCount} onChange={(e) => setGuestsCount(e.target.value)} style={fieldInputStyle} />
              </div>
            )}
          </>
        )}

        {command === "/manageusers" && action === "DELETE_USER" && (
          <>
            <div>
              <label style={fieldLabelStyle}>Target Email (or enter Phone)</label>
              <input
                type="email"
                value={targetEmail}
                onChange={(e) => setTargetEmail(e.target.value)}
                placeholder="user@example.com"
                style={fieldInputStyle}
              />
            </div>
            <div>
              <label style={fieldLabelStyle}>OR Phone Number</label>
              <input
                type="text"
                value={targetPhone}
                onChange={(e) => setTargetPhone(e.target.value)}
                placeholder="+91 9876543210"
                style={fieldInputStyle}
              />
            </div>
          </>
        )}

        {command === "/manageusers" && (action === "CREATE_USER" || action === "UPDATE_USER") && (
          <>
            <div>
              <label style={fieldLabelStyle}>Target Email</label>
              <input type="email" value={targetEmail} onChange={(e) => setTargetEmail(e.target.value)} placeholder="user@example.com" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Name</label>
              <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Password</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Min 6 chars" style={fieldInputStyle} />
            </div>
            <div>
              <label style={fieldLabelStyle}>Role</label>
              <select value={newRole} onChange={(e) => setNewRole(e.target.value)} style={fieldInputStyle}>
                <option value="GUEST">GUEST</option>
                <option value="STAFF">STAFF</option>
                <option value="ADMIN">ADMIN</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>
            <div>
              <label style={fieldLabelStyle}>Department</label>
              <select value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} style={fieldInputStyle}>
                <option value="HOUSEKEEPING">HOUSEKEEPING</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
                <option value="FRONT_DESK">FRONT_DESK</option>
                <option value="MANAGEMENT">MANAGEMENT</option>
              </select>
            </div>
            <div>
              <label style={fieldLabelStyle}>Phone</label>
              <input type="text" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Optional" style={fieldInputStyle} />
            </div>
          </>
        )}
      </div>

      {formError && (
        <div
          style={{
            backgroundColor: "var(--danger-bg)",
            border: "1px solid var(--danger-border)",
            color: "var(--danger-text)",
            padding: "6px 9px",
            borderRadius: 4,
            fontSize: "0.75rem",
          }}
        >
          {formError}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="submit"
          disabled={disabled}
          className="btn-primary"
          style={{ padding: "6px 14px", fontSize: "0.78rem" }}
        >
          {disabled ? "Running..." : "Execute"}
        </button>
      </div>
        </>
      )}
    </form>

    <MissingFieldsModal
      open={missingModalOpen}
      command={command}
      fields={missingFields}
      values={modalValues}
      onChange={(key, v) => setModalValues((prev) => ({ ...prev, [key]: v }))}
      onConfirm={() => void applyModalValuesAndRetry()}
      onCancel={() => setMissingModalOpen(false)}
      submitting={disabled}
    />
    </>
  );
}
