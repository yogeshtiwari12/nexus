import { z } from "zod";
import { prisma, withDbRetry } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { BookingStatus, Role, RoomStatus, TaskStatus } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isValidIsoDate } from "./response";

export const getHotelStatusSchema = z.object({
  date: z
    .string()
    .nullish()
    .describe("Audit date YYYY-MM-DD (optional)"),
});

export type GetHotelStatusInput = z.infer<typeof getHotelStatusSchema>;

interface RawStatusRow {
  rooms: Array<{ id: string; status: string; type: string }> | null;
  bookings: Array<{
    roomId: string;
    status: string;
    paymentStatus: string;
    totalAmount: number;
    checkInStr: string;
    checkOutStr: string;
  }> | null;
  ops: Array<{
    dateStr: string;
    status: string;
    department: string;
    assignedStaffId: string | null;
  }> | null;
  users: Array<{ role: string; cnt: number }> | null;
}

export async function handleGetHotelStatus(input: GetHotelStatusInput, auth: AuthContext) {
  try {
    const perm = checkPermission(auth, [Role.SUPER_ADMIN]);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message:
            "Permission denied: Only SUPER_ADMIN is authorized to view hotel analytics and financial metrics.",
        },
        true
      );
    }

    const cleanDate = cleanOptionalString(input.date);
    if (cleanDate && !isValidIsoDate(cleanDate)) {
      return buildToolResult(
        { success: false, errorCode: "VALIDATION_ERROR", message: "date must be YYYY-MM-DD." },
        true
      );
    }

    const today = cleanDate ? new Date(cleanDate) : new Date();
    const todayStr = today.toISOString().split("T")[0];

    // Single SQL round-trip with automatic idle-socket retry
    const [row] = await withDbRetry(
      () => prisma.$queryRaw<RawStatusRow[]>`
      SELECT
        (SELECT json_agg(row_to_json(r)) FROM (
          SELECT "id", "status"::text AS "status", "type"::text AS "type" FROM "Room"
        ) r) AS rooms,
        (SELECT json_agg(row_to_json(b)) FROM (
          SELECT
            "roomId",
            "status"::text AS "status",
            "paymentStatus"::text AS "paymentStatus",
            "totalAmount"::float8 AS "totalAmount",
            to_char("checkInDate", 'YYYY-MM-DD') AS "checkInStr",
            to_char("checkOutDate", 'YYYY-MM-DD') AS "checkOutStr"
          FROM "Booking"
        ) b) AS bookings,
        (SELECT json_agg(row_to_json(o)) FROM (
          SELECT
            to_char("date", 'YYYY-MM-DD') AS "dateStr",
            "status"::text AS "status",
            "department"::text AS "department",
            "assignedStaffId"
          FROM "OperationTask"
        ) o) AS ops,
        (SELECT json_agg(row_to_json(u)) FROM (
          SELECT "role"::text AS "role", count(*)::int AS cnt FROM "User" GROUP BY "role"
        ) u) AS users
    `
    );

    const allRooms = row?.rooms || [];
    const allBookings = row?.bookings || [];
    const allOps = row?.ops || [];
    const usersByRole = row?.users || [];

    const checkedInRoomIds = new Set(
      allBookings.filter((b) => b.status === BookingStatus.CHECKED_IN).map((b) => b.roomId)
    );

    const roomStatusCounts: Record<string, number> = {
      [RoomStatus.AVAILABLE]: 0,
      [RoomStatus.OCCUPIED]: 0,
      [RoomStatus.CLEANING]: 0,
      [RoomStatus.MAINTENANCE]: 0,
    };
    const roomTypeCounts: Record<string, number> = {};

    for (const room of allRooms) {
      const effectiveStatus =
        room.status === RoomStatus.OCCUPIED || checkedInRoomIds.has(room.id)
          ? RoomStatus.OCCUPIED
          : room.status;
      roomStatusCounts[effectiveStatus] = (roomStatusCounts[effectiveStatus] || 0) + 1;
      roomTypeCounts[room.type] = (roomTypeCounts[room.type] || 0) + 1;
    }

    const totalRooms = allRooms.length;
    const occupied = roomStatusCounts[RoomStatus.OCCUPIED];
    const available = roomStatusCounts[RoomStatus.AVAILABLE];
    const cleaning = roomStatusCounts[RoomStatus.CLEANING];
    const maintenance = roomStatusCounts[RoomStatus.MAINTENANCE];
    const occupancyNum = totalRooms > 0 ? Number(((occupied / totalRooms) * 100).toFixed(1)) : 0;
    const occupancyRate = `${occupancyNum}%`;

    let todayCheckIns = 0;
    let todayCheckOuts = 0;
    const financeAmount: Record<string, number> = { PAID: 0, PENDING: 0, REFUNDED: 0 };
    const financeCount: Record<string, number> = { PAID: 0, PENDING: 0, REFUNDED: 0 };
    const bookingCounts: Record<string, number> = {
      CONFIRMED: 0,
      CHECKED_IN: 0,
      CHECKED_OUT: 0,
      CANCELLED: 0,
    };

    for (const b of allBookings) {
      if (
        b.checkInStr === todayStr &&
        (b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.CHECKED_IN)
      ) {
        todayCheckIns += 1;
      }
      if (b.checkOutStr === todayStr) {
        todayCheckOuts += 1;
      }
      bookingCounts[b.status] = (bookingCounts[b.status] || 0) + 1;
      financeAmount[b.paymentStatus] = (financeAmount[b.paymentStatus] || 0) + Number(b.totalAmount || 0);
      financeCount[b.paymentStatus] = (financeCount[b.paymentStatus] || 0) + 1;
    }

    const collectedAmount = financeAmount.PAID;
    const pendingAmount = financeAmount.PENDING;
    const refundedAmount = financeAmount.REFUNDED;
    const totalBookedRevenue = collectedAmount + pendingAmount + refundedAmount;

    let todayPendingTasks = 0;
    let totalActiveTasks = 0;
    let assignedOpsCount = 0;
    const opCounts: Record<string, number> = {
      [TaskStatus.PENDING]: 0,
      [TaskStatus.IN_PROGRESS]: 0,
      [TaskStatus.COMPLETED]: 0,
      [TaskStatus.NOT_SCHEDULED]: 0,
    };
    const deptCounts: Record<string, number> = {};

    for (const op of allOps) {
      opCounts[op.status] = (opCounts[op.status] || 0) + 1;
      deptCounts[op.department] = (deptCounts[op.department] || 0) + 1;
      if (op.assignedStaffId) assignedOpsCount += 1;
      const isPendingOrProgress = op.status === TaskStatus.PENDING || op.status === TaskStatus.IN_PROGRESS;
      if (isPendingOrProgress) {
        totalActiveTasks += 1;
        if (op.dateStr === todayStr) {
          todayPendingTasks += 1;
        }
      }
    }

    let totalGuests = 0;
    let totalStaff = 0;
    for (const u of usersByRole) {
      if (u.role === Role.GUEST) totalGuests += Number(u.cnt || 0);
      else totalStaff += Number(u.cnt || 0);
    }

    return buildToolResult({
      success: true,
      date: todayStr,
      summary: {
        totalRooms,
        occupancyRate,
        occupancyPercent: occupancyNum,
        availableRooms: available,
        occupiedRooms: occupied,
        roomsInCleaning: cleaning,
        roomsInMaintenance: maintenance,
        totalGuests,
        totalStaff,
        totalBookings: allBookings.length,
        totalOperations: allOps.length,
        assignedOperations: assignedOpsCount,
      },
      todayActivity: {
        expectedCheckIns: todayCheckIns,
        expectedCheckOuts: todayCheckOuts,
        pendingStaffTasks: todayPendingTasks,
        totalActiveTasks,
      },
      financialSummary: {
        collectedPaid: `₹${collectedAmount}`,
        pendingCollection: `₹${pendingAmount}`,
        refundedTotal: `₹${refundedAmount}`,
        collectedAmount,
        pendingAmount,
        refundedAmount,
        totalBookedRevenue,
        paymentCounts: financeCount,
      },
      analytics: {
        roomStatusBreakdown: [
          { label: "AVAILABLE", count: available },
          { label: "OCCUPIED", count: occupied },
          { label: "CLEANING", count: cleaning },
          { label: "MAINTENANCE", count: maintenance },
        ],
        roomTypeBreakdown: Object.entries(roomTypeCounts).map(([label, count]) => ({
          label,
          count,
        })),
        bookingStatusBreakdown: [
          { label: "CONFIRMED", count: bookingCounts.CONFIRMED },
          { label: "CHECKED_IN", count: bookingCounts.CHECKED_IN },
          { label: "CHECKED_OUT", count: bookingCounts.CHECKED_OUT },
          { label: "CANCELLED", count: bookingCounts.CANCELLED },
        ],
        operationsBreakdown: [
          { label: "PENDING", count: opCounts[TaskStatus.PENDING] },
          { label: "IN_PROGRESS", count: opCounts[TaskStatus.IN_PROGRESS] },
          { label: "COMPLETED", count: opCounts[TaskStatus.COMPLETED] },
          { label: "NOT_SCHEDULED", count: opCounts[TaskStatus.NOT_SCHEDULED] },
        ],
        departmentBreakdown: Object.entries(deptCounts).map(([label, count]) => ({
          label,
          count,
        })),
      },
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "STATUS_CHECK_FAILED",
        message: error.message || "Failed to calculate hotel status",
      },
      true
    );
  }
}
